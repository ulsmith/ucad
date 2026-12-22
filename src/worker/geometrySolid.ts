import {
	draw,
	drawCircle,
	drawEllipse,
	sketchHelix,
	makeBox,
	makeCylinder,
	makeSphere,
} from 'replicad';
import type { Point2D } from 'replicad';
import { primitiveCache, withTiming } from './geometryState';

import { asSketch, stepHash } from './geometryShared';
import { booleanSolid, copySolid } from './geometryMesh';

/** Geometry-only key so identical screws at different poses share one kernel build. */
export function primitiveKey(step) {
	const copy = { ...step, meshRev: 3 };
	delete copy.name;
	delete copy.x;
	delete copy.y;
	delete copy.z;
	delete copy.rx;
	delete copy.ry;
	delete copy.rz;
	delete copy.mode;
	delete copy.inputs;
	return stepHash(copy);
}

export function makePrimitive(step) {
	if (step.shape === 'cube') {
		const width = step.width ?? 20;
		const depth = step.depth ?? 20;
		const height = step.height ?? 20;
		return makeBox([0, 0, 0], [width, depth, height]);
	}
	if (step.shape === 'cylinder') return makeRoundBar(step.radius ?? 10, ovalReach(step, step.radius ?? 10), step.height ?? 20);
	// A sphere that sits exactly on the bed shares that face with a box. Open CASCADE then builds an invalid fuse.
	if (step.shape === 'sphere') return makeRoundBall(step.radius ?? 12, ovalReach(step, step.radius ?? 12));
	if (step.shape === 'cone') return loftCone(coneRing(step.radius, 12), coneRing(ovalReach(step, step.radius ?? 12), 12), coneRing(step.inner, 0), coneRing(step.oval ? (step.innerY ?? step.inner) : step.inner, 0), step.height ?? 20);
	if (step.shape === 'tube') return cutOvalBore(makeRoundBar(step.radius ?? 12, ovalReach(step, step.radius ?? 12), step.height ?? 20), step.inner ?? 8, step.oval ? (step.innerY ?? step.inner ?? 8) : (step.inner ?? 8), step.height ?? 20);
	if (step.shape === 'torus') return revolveRing(step.radius ?? 16, step.inner ?? 5);
	if (step.shape === 'prism') return polygonPrism(step.radius ?? 12, step.sides ?? 6, step.height ?? 20);
	if (step.shape === 'pyramid') return polygonPyramid(step.radius ?? 12, step.sides ?? 4, step.height ?? 20);
	if (step.shape === 'thread') return cachedThread(step);
	throw new Error(`Unknown shape ${step.shape}`);
}

/** Build a thread once per size; callers always get a copy they can place and own. */
export function cachedThread(step) {
	const key = primitiveKey(step);
	let entry = primitiveCache.get(key);
	if (!entry) {
		const solid = withTiming('threadMs', () => makeThread(step));
		entry = { solid };
		primitiveCache.set(key, entry);
	}
	return copySolid(entry.solid);
}

export function checkThread(radius, height, pitch, depth, starts) {
	if (!(radius >= 0.4)) throw new Error('A thread needs a radius of at least 0.4 mm');
	if (!(pitch >= 0.2) || pitch > radius) throw new Error('Pitch has to be between 0.2 mm and the radius');
	if (!(starts >= 1 && starts <= 4)) throw new Error('A thread can have 1 to 4 starts');
	if (starts <= 1) {
		if (!(height >= pitch * 2)) throw new Error('A thread has to be at least two pitches long');
	} else if (!(height >= pitch * (starts + 1))) throw new Error('A multi-start thread needs a longer screw');
	if (!(depth >= 0.08) || depth > radius * 0.45) throw new Error('Cut depth has to stay under half the radius');
}

// A screw is a core cylinder plus a ridge swept along a helix.
// The ridge bites into the core so the fuse is one solid. Diff that solid into a shape to cut an internal thread.
export function makeThread(step) {
	const radius = Number(step.radius ?? 5);
	const height = Number(step.height ?? 20);
	const pitch = Number(step.pitch ?? 1.5);
	const depth = Number(step.depth ?? 0.9);
	const form = threadForm(step.form);
	const starts = Math.min(4, Math.max(1, Math.round(Number(step.starts) || 1)));
	const left = Number(step.hand) < 0;
	checkThread(radius, height, pitch, depth, starts);
	const fit = threadFit(depth, radius);
	const outline = threadOutline(form, depth, pitch, fit);
	const inset = outline.reduce((half, point) => Math.max(half, Math.abs(point[1])), 0) + 0.05;
	const travel = height - inset * 2 - (starts - 1) * pitch;
	if (!(travel >= pitch * 0.5)) throw new Error('A multi-start thread needs a longer screw');
	const helixRadius = radius - depth / 2;
	const core = makeCylinder(radius - depth + fit.overlap, height, [0, 0, 0], [0, 0, 1]);
	let solid = core;
	const scraps = [core];
	try {
		for (let index = 0; index < starts; index += 1) {
			const spine = sketchHelix(pitch * starts, travel, helixRadius, [0, 0, inset + index * pitch], undefined, left);
			const ridge = spine.sweepSketch((plane) => threadProfile(plane, outline), { frenet: true, forceProfileSpineOthogonality: false });
			scraps.push(ridge);
			const fused = booleanSolid('fuse', solid, ridge, false);
			if (solid !== core) scraps.push(solid);
			solid = fused;
		}
		return solid;
	} catch (error) {
		const reason = error instanceof Error ? error.message : '';
		if (/thread|pitch|radius|depth|start/i.test(reason)) throw error;
		throw new Error(`The thread could not be built. Use a larger radius or a finer pitch (${reason || 'unknown'})`, { cause: error });
	} finally {
		for (const scrap of scraps) {
			if (scrap === solid) continue;
			try { scrap.delete(); } catch { /* The fuse already released this piece. */ }
		}
	}
}

export function threadForm(value) {
	const form = Math.round(Number(value) || 0);
	return form >= 0 && form <= 4 ? form : 0;
}

export function threadFit(depth, radius) {
	return {
		overlap: Math.min(0.15, depth * 0.2, radius * 0.05),
		rootExtra: Math.min(0.3, depth * 0.35),
		crestExtra: Math.min(0.02, depth * 0.05),
		flatExtra: Math.min(0.2, depth * 0.25),
		roundExtra: Math.min(0.16, depth * 0.2),
	};
}

export function threadOutline(form, depth, pitch, fit) {
	if (form === 0) {
		const half = pitch * 0.35;
		const root = depth / 2 + fit.rootExtra;
		return [[depth / 2 + fit.crestExtra, 0], [-root, half], [-root, -half]];
	}
	const crest = depth / 2 + fit.crestExtra;
	const root = depth / 2 + fit.flatExtra;
	const room = pitch * 0.46;
	const span = crest + root;
	if (form === 2) {
		const half = Math.min(pitch * 0.42, room);
		return [[crest, -half], [crest, half], [-root, half], [-root, -half]];
	}
	if (form === 4) {
		let radius = depth / 2 + fit.roundExtra;
		if (radius > pitch * 0.42) radius = pitch * 0.42;
		const center = crest - radius;
		const count = 10;
		const points = [];
		for (let index = 0; index < count; index += 1) {
			const angle = (Math.PI * 2 * index) / count;
			points.push([center + Math.cos(angle) * radius, Math.sin(angle) * radius]);
		}
		return points;
	}
	const crestHalf = Math.min(pitch * (form === 3 ? 0.12 : 0.16), room * 0.45);
	const lean = (degrees) => Math.tan((degrees * Math.PI) / 180) * span;
	let positive = crestHalf + lean(form === 3 ? 7 : 15);
	let negative = crestHalf + lean(form === 3 ? 45 : 15);
	const width = positive + negative;
	if (width > room * 2) {
		const scale = (room * 2) / width;
		positive *= scale;
		negative *= scale;
	}
	return [[crest, -Math.min(crestHalf, negative)], [crest, Math.min(crestHalf, positive)], [-root, positive], [-root, -negative]];
}

export function threadProfile(plane, outline) {
	const origin = plane.origin;
	const span = Math.hypot(origin.x, origin.y) || 1;
	const radial = { x: origin.x / span, y: origin.y / span, z: 0 };
	const xDir = { x: plane.xDir.x, y: plane.xDir.y, z: plane.xDir.z };
	const yDir = { x: plane.yDir.x, y: plane.yDir.y, z: plane.yDir.z };
	const onto = (world) => ({
		u: world.x * xDir.x + world.y * xDir.y + world.z * xDir.z,
		v: world.x * yDir.x + world.y * yDir.y + world.z * yDir.z,
	});
	const unit = (point) => {
		const length = Math.hypot(point.u, point.v);
		if (length < 1e-6) return null;
		return { u: point.u / length, v: point.v / length };
	};
	const out = unit(onto(radial)) || { u: 1, v: 0 };
	const up = unit(onto({ x: 0, y: 0, z: 1 })) || { u: -out.v, v: out.u };
	const at = (radialAmount, axialAmount): Point2D => [
		out.u * radialAmount + up.u * axialAmount,
		out.v * radialAmount + up.v * axialAmount,
	];
	let pen = draw(at(outline[0][0], outline[0][1]));
	for (let index = 1; index < outline.length; index += 1) pen = pen.lineTo(at(outline[index][0], outline[index][1]));
	return asSketch(pen.close().sketchOnPlane(plane));
}

export function polygonPrism(radius, sides, height) {
	const count = Math.min(64, Math.max(3, Math.round(sides) || 6));
	const corner = (index): Point2D => [Math.cos((2 * Math.PI * index) / count) * radius, Math.sin((2 * Math.PI * index) / count) * radius];
	let pen = draw(corner(0));
	for (let index = 1; index < count; index++) pen = pen.lineTo(corner(index));
	return pen.close().sketchOnPlane('XY').extrude(height);
}

/** A regular polygon lofted to a point. The tip stays 0.4 mm so the loft can close. */
export function polygonPyramid(radius, sides, height) {
	const count = Math.min(64, Math.max(3, Math.round(sides) || 4));
	const size = Number(radius) || 12;
	const rise = Number(height) || 20;
	const corner = (index, reach): Point2D => [Math.cos((2 * Math.PI * index) / count) * reach, Math.sin((2 * Math.PI * index) / count) * reach];
	const ring = (reach, z) => {
		let pen = draw(corner(0, reach));
		for (let index = 1; index < count; index++) pen = pen.lineTo(corner(index, reach));
		return asSketch(pen.close().sketchOnPlane('XY', z));
	};
	return ring(size, 0).loftWith([ring(0.4, rise)], { ruled: true });
}

export function coneRing(value, fallback) {
	const size = Number(value);
	const chosen = Number.isFinite(size) ? size : fallback;
	return chosen >= 0.4 ? chosen : 0.4;
}

/** The Y radius when Oval is on, otherwise the same as X. */
export function ovalReach(step, fallback) {
	if (!step.oval) return fallback;
	const size = Number(step.radiusY);
	return Number.isFinite(size) && size > 0 ? size : fallback;
}

/** A circle, or an ellipse when the two radii differ. */
export function roundSketch(radiusX, radiusY) {
	return Math.abs(radiusX - radiusY) < 1e-6 ? drawCircle(radiusX) : drawEllipse(radiusX, radiusY);
}

/** Cylinder, or an elliptical bar when the Y radius differs. */
export function makeRoundBar(radiusX, radiusY, height) {
	if (Math.abs(radiusX - radiusY) < 1e-6) return makeCylinder(radiusX, height, [0, 0, 0], [0, 0, 1]);
	return roundSketch(radiusX, radiusY).sketchOnPlane('XY').extrude(height);
}

/** Sphere, or an ellipsoid whose height follows the X radius. */
export function makeRoundBall(radiusX, radiusY) {
	if (Math.abs(radiusX - radiusY) < 1e-6) return makeSphere(radiusX).translateZ(radiusX + 0.01);
	return ellipsoid(radiusX, radiusY, radiusX);
}

/** Loft elliptical sections from pole to pole. The poles stay 0.05 mm so the loft can close. */
export function ellipsoid(radiusX, radiusY, radiusZ) {
	const lift = 0.01;
	const rings = [];
	const count = 24;
	for (let index = 0; index <= count; index++) {
		const z = lift + (2 * radiusZ * index) / count;
		const fromMid = z - lift - radiusZ;
		const scale = Math.sqrt(Math.max(0, 1 - (fromMid / radiusZ) ** 2));
		rings.push(asSketch(roundSketch(Math.max(0.05, radiusX * scale), Math.max(0.05, radiusY * scale)).sketchOnPlane('XY', z)));
	}
	return rings[0].loftWith(rings.slice(1));
}

export function loftCircles(bottom, top, height) {
	return asSketch(drawCircle(bottom).sketchOnPlane('XY', 0)).loftWith([asSketch(drawCircle(top).sketchOnPlane('XY', height))]);
}

/** Cone from two circles, or from two ellipses when either end is oval. */
export function loftCone(bottomX, bottomY, topX, topY, height) {
	if (Math.abs(bottomX - bottomY) < 1e-6 && Math.abs(topX - topY) < 1e-6) return loftCircles(bottomX, topX, height);
	return asSketch(roundSketch(bottomX, bottomY).sketchOnPlane('XY', 0)).loftWith([asSketch(roundSketch(topX, topY).sketchOnPlane('XY', height))]);
}

export function cutBore(wall, inner, height) {
	return wall.cut(makeCylinder(inner, height + 2, [0, 0, -1], [0, 0, 1]));
}

/** Cut a round or elliptical hole through a tube. */
export function cutOvalBore(wall, innerX, innerY, height) {
	if (Math.abs(innerX - innerY) < 1e-6) return cutBore(wall, innerX, height);
	return wall.cut(roundSketch(innerX, innerY).sketchOnPlane('XY', -1).extrude(height + 2));
}

export function revolveRing(major, tube) {
	return drawCircle(tube).translate(major, 0).sketchOnPlane('XZ').revolve([0, 0, 1], { origin: [0, 0, 0], angle: 360 }).translateZ(tube);
}
