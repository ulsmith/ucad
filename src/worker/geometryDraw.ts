import { draw, sketchCircle, cast, Plane } from 'replicad';
import type { PlaneName, Point2D } from 'replicad';
import { oc } from './geometryState';

import {
	point3,
	asSketch,
	drawTo,
	drawLoop,
	circleProfile,
	regionDrawing,
	worldLoop,
	rotate,
	asVec,
	circleCutter,
	placeShape,
} from './geometryShared';
import { makePrimitive } from './geometrySolid';
import { booleanSolid } from './geometryMesh';

export function point2(coords: number[]): Point2D {
	return [coords[0], coords[1]];
}

export function inputPlane(step) {
	if (step?.frame) return new Plane(step.frame.origin, step.frame.x, step.frame.normal);
	if (step?.plane === 'YZ') return 'YZ';
	if (step?.plane === 'XZ') return 'XZ';
	return 'XY';
}

export function namedNormal(plane) {
	if (plane === 'YZ') return [1, 0, 0];
	if (plane === 'XZ') return [0, -1, 0];
	return [0, 0, 1];
}

export function unit(vector) {
	const length = Math.hypot(vector[0] || 0, vector[1] || 0, vector[2] || 0) || 1;
	return [vector[0] / length, vector[1] / length, vector[2] / length];
}

export function shapesDrawing(shapes) {
	const drawing = shapes.map(regionDrawing).reduce((all, next) => all.fuse(next));
	if (!drawing.innerShape || drawing.innerShape.blueprints?.length === 0) throw new Error('The sketch shapes leave nothing to extrude');
	return drawing;
}

export function extrudePiece(step) {
	const plane = inputPlane(step);
	const normal = unit(step.normal || namedNormal(step.plane));
	const height = Math.abs(step.height);
	const taper = Number(step.draft) || 0;
	if (Math.abs(taper) > 0.05) {
		if (step.extent === 'both') return booleanSolid('fuse', draftedExtrude(step, plane, normal, height, taper, false), draftedExtrude(step, plane, normal, height, taper, true));
		return draftedExtrude(step, plane, normal, height, taper, !!step.reverse);
	}
	const span = step.extent === 'both' ? height * 2 : height;
	let piece = profileDrawing(step).sketchOnPlane(plane).extrude(span);
	const shift = step.extent === 'both' ? height : step.reverse ? height : 0;
	if (shift) piece = piece.translate(-normal[0] * shift, -normal[1] * shift, -normal[2] * shift);
	return piece;
}

export function profileDrawing(step) {
	return step.shapes?.length ? shapesDrawing(step.shapes) : step.circle ? circleProfile(step.circle) : drawLoop(step.loop);
}

export function draftedExtrude(step, plane, normal, height, degrees, flip) {
	let piece = profileDrawing(step).sketchOnPlane(plane).extrude(height);
	if (flip) piece = piece.translate(-normal[0] * height, -normal[1] * height, -normal[2] * height);
	const direction = flip ? normal.map((value) => -value) : normal;
	return draftSides(piece, direction, degrees, step.frame?.origin || [0, 0, 0]);
}

export function draftSides(piece, direction, degrees, origin) {
	const angle = (degrees * Math.PI) / 180;
	const dir = new oc.gp_Dir_4(direction[0], direction[1], direction[2]);
	const point = new oc.gp_Pnt_3(origin[0] || 0, origin[1] || 0, origin[2] || 0);
	const plane = new oc.gp_Pln_3(point, dir);
	const maker = new oc.BRepOffsetAPI_DraftAngle_2(piece.wrapped);
	const progress = new oc.Message_ProgressRange_1();
	try {
		let added = 0;
		const faces = typeof piece.faces === 'function' ? piece.faces() : piece.faces || [];
		for (const face of faces) {
			const normal = face.normalAt?.() || {};
			const nx = normal.x ?? normal[0] ?? 0;
			const ny = normal.y ?? normal[1] ?? 0;
			const nz = normal.z ?? normal[2] ?? 0;
			const dot = nx * direction[0] + ny * direction[1] + nz * direction[2];
			if (Math.abs(dot) > 0.45) continue;
			try {
				maker.Add(face.wrapped, dir, angle, plane, true);
				if (typeof maker.AddDone === 'function' && !maker.AddDone()) {
					maker.Remove(face.wrapped);
					continue;
				}
				added += 1;
			} catch {
				try { maker.Remove(face.wrapped); } catch { /* this side stays straight */ }
			}
		}
		if (!added) throw new Error('Draft could not lean those sides. Try a smaller angle.');
		maker.Build(progress);
		const shape = maker.Shape();
		if (!shape || shape.IsNull?.()) throw new Error('Draft could not lean those sides. Try a smaller angle.');
		return cast(shape);
	} catch (error) {
		if (error instanceof Error && error.message.startsWith('Draft')) throw error;
		throw new Error('Draft could not lean those sides. Try a smaller angle.', { cause: error });
	} finally {
		maker.delete?.();
		plane.delete?.();
		point.delete?.();
		dir.delete?.();
		progress.delete?.();
	}
}

export function revolveLoop(loop, plane, axis) {
	return drawLoop(loop).sketchOnPlane(plane).revolve(axis, { origin: [0, 0, 0], angle: 360 });
}

export function drawOpen(points) {
	let pen = draw([points[0].x, points[0].y]);
	for (let index = 1; index < points.length; index++) pen = drawTo(pen, points[index - 1], points[index]);
	return pen.done();
}

export function sweepPath(step) {
	const spinePlane = step.frame ? new Plane(step.frame.origin, step.frame.x, step.frame.normal) : 'XZ';
	const drawn = drawOpen(step.path);
	const spine = asSketch(spinePlane instanceof Plane ? drawn.sketchOnPlane(spinePlane) : drawn.sketchOnPlane(spinePlane as PlaneName));
	if (!step.profile) return spine.sweepSketch((plane, origin) => sketchCircle(step.radius, { plane, origin }));
	const world = worldLoop(step.profile, step.profileFrame);
	try {
		return spine.sweepSketch((plane) => loopOnPlane(plane, world), { forceProfileSpineOthogonality: false });
	} catch (error) {
		const reason = error instanceof Error ? error.message : '';
		throw new Error(`The profile could not sweep along that path (${reason || 'unknown'})`, { cause: error });
	}
}

export function loopOnPlane(plane, world) {
	const uv = world.map((point) => {
		const dx = point.x - plane.origin.x;
		const dy = point.y - plane.origin.y;
		const dz = point.z - plane.origin.z;
		return [
			dx * plane.xDir.x + dy * plane.xDir.y + dz * plane.xDir.z,
			dx * plane.yDir.x + dy * plane.yDir.y + dz * plane.yDir.z,
		];
	});
	let pen = draw(point2(uv[0]));
	for (let index = 1; index < uv.length; index++) pen = pen.lineTo(point2(uv[index]));
	return asSketch(pen.close().sketchOnPlane(plane));
}

export function loftLoops(step) {
	if (step.rail?.length >= 2 && step.sections?.length >= 2) return loftWithGuide(step);
	if (step.sections?.length >= 2) {
		const sketches = step.sections.map((section) => {
			const drawn = drawLoop(section.loop);
			if (!section.frame) return drawn.sketchOnPlane('XY', section.z || 0);
			const plane = new Plane(section.frame.origin, section.frame.x, section.frame.normal);
			return drawn.sketchOnPlane(plane);
		});
		try {
			return asSketch(sketches[0]).loftWith(sketches.slice(1).map((sketch) => asSketch(sketch)));
		} catch {
			throw new Error('The loft could not join those profiles. Space them apart.');
		}
	}
	if (step.frames) {
		const [low, high] = step.frames.map((frame) => new Plane(frame.origin, frame.x, frame.normal));
		return asSketch(drawLoop(step.bottom).sketchOnPlane(low)).loftWith(asSketch(drawLoop(step.top).sketchOnPlane(high)));
	}
	const bottom = asSketch(drawLoop(step.bottom).sketchOnPlane('XY', 0));
	const top = asSketch(drawLoop(step.top).sketchOnPlane('XY', step.height));
	return bottom.loftWith(top);
}

export function loftWithGuide(step) {
	const profiles = step.sections.map((section) => {
		const frame = section.frame || { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] };
		return resampleClosed(worldLoop(section.loop, frame).map(asVec), 24);
	});
	const rail = worldLoop(step.rail, step.railFrame).map(asVec);
	if (rail.length < 2) throw new Error('A guide rail needs an open path');
	const centers = profiles.map(centroid);
	const origin = centers[0];
	const axis = vSub(centers[centers.length - 1], origin);
	const span = vDot(axis, axis);
	const stationOf = (point) => (span < 1e-8 ? 0 : vDot(vSub(point, origin), axis) / span);
	if (stationOf(rail[0]) > stationOf(rail[rail.length - 1])) rail.reverse();
	const aligned = profiles.map((chain) => {
		const here = stationOf(centroid(chain));
		const near = rail.reduce((best, point) => (Math.abs(stationOf(point) - here) < Math.abs(stationOf(best) - here) ? point : best), rail[0]);
		return rotate(chain, closest(chain, near));
	});
	const turnOf = (points) => vCross(vSub(points[1], points[0]), vSub(points[2], points[0]));
	const reference = turnOf(aligned[0]);
	for (let index = 1; index < aligned.length; index++) {
		if (vDot(reference, turnOf(aligned[index])) < 0) aligned[index] = [aligned[index][0], ...aligned[index].slice(1).reverse()];
	}
	const bases = aligned.map((points) => ({ points, station: stationOf(centroid(points)) }));
	const interior = [];
	for (const point of rail) {
		const station = stationOf(point);
		if (station <= 0.04 || station >= 0.96) continue;
		if (bases.some((piece) => Math.abs(piece.station - station) < 0.04)) continue;
		interior.push(point);
	}
	if (!interior.length) throw new Error('The guide has to run from the first profile to the last.');
	const pieces = [...bases];
	for (const point of spread(interior, 8)) {
		const station = stationOf(point);
		let upper = bases.findIndex((piece) => piece.station >= station - 1e-6);
		if (upper <= 0) upper = 1;
		const lower = upper - 1;
		const gap = bases[upper].station - bases[lower].station || 1;
		const local = Math.min(1, Math.max(0, (station - bases[lower].station) / gap));
		const morphed = bases[lower].points.map((from, index) => vLerp(from, bases[upper].points[index], local));
		const delta = vSub(point, morphed[0]);
		const shifted = morphed.map((sample) => vAdd(sample, delta));
		pieces.push({ points: shifted, station: stationOf(centroid(shifted)) });
	}
	pieces.sort((left, right) => left.station - right.station);
	const loftPieces = (ruled) => {
		const sketches = pieces.map((piece) => sketchOnPoints(piece.points));
		try {
			return asSketch(sketches[0]).loftWith(sketches.slice(1).map((sketch) => asSketch(sketch)), { ruled });
		} catch (error) {
			for (const sketch of sketches) asSketch(sketch).delete();
			throw error;
		}
	};
	try {
		return loftPieces(false);
	} catch {
		try {
			return loftPieces(true);
		} catch {
			throw new Error('The loft could not follow that guide. Draw the rail from one profile to the next.');
		}
	}
}

export function sketchOnPoints(points) {
	const origin = points[0];
	const toward = unit(vSub(points[1], origin));
	let normal = null;
	for (let index = 2; index < points.length; index++) {
		const trial = vCross(toward, vSub(points[index], origin));
		if (vLen(trial) > 1e-6) {
			normal = unit(trial);
			break;
		}
	}
	if (!normal) throw new Error('The loft could not follow that guide. Draw the rail from one profile to the next.');
	const yAxis = unit(vCross(normal, toward));
	const xAxis = unit(vCross(yAxis, normal));
	const plane = new Plane(point3(origin), point3(xAxis), point3(normal));
	const flat = points.map((point) => {
		const delta = vSub(point, origin);
		return { x: vDot(delta, xAxis), y: vDot(delta, yAxis) };
	});
	return drawLoop(flat).sketchOnPlane(plane);
}

export function resampleClosed(points, count) {
	const ring = [...points, points[0]];
	const lengths = [0];
	for (let index = 1; index < ring.length; index++) lengths.push(lengths[index - 1] + vLen(vSub(ring[index], ring[index - 1])));
	const total = lengths[lengths.length - 1] || 1;
	const out = [];
	for (let step = 0; step < count; step++) {
		const target = (total * step) / count;
		let index = 1;
		while (index < lengths.length - 1 && lengths[index] < target) index += 1;
		const gap = lengths[index] - lengths[index - 1] || 1;
		out.push(vLerp(ring[index - 1], ring[index], (target - lengths[index - 1]) / gap));
	}
	return out;
}

export function spread(points, count) {
	if (points.length <= count) return points;
	const out = [];
	for (let index = 0; index < count; index++) out.push(points[Math.round((index * (points.length - 1)) / (count - 1))]);
	return out;
}

export function closest(points, target) {
	let best = 0;
	let score = Infinity;
	points.forEach((point, index) => {
		const gap = vLen(vSub(point, target));
		if (gap < score) {
			score = gap;
			best = index;
		}
	});
	return best;
}

export function centroid(points) {
	const sum = points.reduce((acc, point) => vAdd(acc, point), [0, 0, 0]);
	return sum.map((value) => value / points.length);
}

export function vSub(a, b) {
	return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function vAdd(a, b) {
	return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function vDot(a, b) {
	return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function vCross(a, b) {
	return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function vLen(vector) {
	return Math.hypot(vector[0], vector[1], vector[2]);
}

export function vLerp(a, b, t) {
	return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function makePiece(tool) {
	if (tool.op === 'revolve') return revolveLoop(tool.loop, tool.plane, tool.axis);
	if (tool.op === 'primitive') return placeShape(makePrimitive(tool.primitive), tool.primitive);
	return extrudePiece(tool);
}

export function patternAround(solid, step, tools, catalog) {
	const source = tools.get(step.target);
	if (!source) throw new Error(`Cannot pattern ${step.target}`);
	if (source.kind === 'cut') {
		const circles = source.circles.map((circle) => ({ ...circle }));
		for (let index = 1; index < step.count; index++) {
			const angle = (step.spacing * index * Math.PI) / 180;
			const cos = Math.cos(angle);
			const sin = Math.sin(angle);
			for (const circle of source.circles) {
				const copy = {
					owner: step.name,
					x: circle.x * cos - circle.y * sin,
					y: circle.x * sin + circle.y * cos,
					radius: circle.radius,
				};
				solid = booleanSolid('cut', solid, circleCutter(copy, source.height));
				circles.push(copy);
				catalog.circles.push(copy);
			}
		}
		tools.set(step.name, { kind: 'cut', circles, height: source.height });
		return solid;
	}
	let result = solid;
	for (let index = 1; index < step.count; index++) {
		const copy = makePiece(source).rotate(step.spacing * index, [0, 0, 0], [0, 0, 1]);
		result = booleanSolid('fuse', result, copy);
	}
	tools.set(step.name, source);
	return result;
}
