import { draw, drawCircle, drawEllipse, sketchCircle, sketchHelix, makeBox, makeCylinder, makeSphere, makeVertex, measureDistanceBetween, cast, measureVolume, Plane, FaceFinder, importSTEP, importSTL } from 'replicad';
import type { PlaneName, Point, Point2D, Sketch } from 'replicad';
import { labelFace, loftBounds, planarIslands, sampleGroup } from '@/kernel/labelFace';
import { placementMatrix } from '@/kernel/placementMath';
import { keepsApart } from '@/kernel/solidPieces';
import { arcControl, arcPath, uniformArc } from '@/kernel/arcBend';

type ToolMap = Map<any, any> & { joined?: boolean };

declare const Buffer: {
	from(data: string, encoding: string): Uint8Array;
};

declare const process: {
	stdout?: { write: (...args: unknown[]) => boolean };
};

function point2(coords: number[]): Point2D {
	return [coords[0], coords[1]];
}

function point3(coords: number[]): Point {
	return [coords[0], coords[1], coords[2]];
}

/** replicad types a sketch plane as two classes. The shapes built here are one sketch. */
function asSketch(value: object): Sketch {
	return value as Sketch;
}

let oc;

export function bindOc(next) {
	oc = next;
}

/** Per-build cost counters. Reset at the start of each buildCached / fuse / compound. */
let timings = emptyTimings();
const primitiveCache = new Map();
const THREAD_MESH = { linear: 0.28, angular: 0.45 };

function emptyTimings() {
	return { threadMs: 0, booleanMs: 0, meshMs: 0, stepsMs: 0, totalMs: 0 };
}

function nowMs() {
	return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}

function resetTimings() {
	timings = emptyTimings();
}

function takeTimings(started) {
	timings.totalMs = Math.max(0, Math.round((nowMs() - started) * 10) / 10);
	for (const key of ['threadMs', 'booleanMs', 'meshMs', 'stepsMs']) timings[key] = Math.round(timings[key] * 10) / 10;
	const out = { ...timings };
	resetTimings();
	return out;
}

function withTiming(bucket, run) {
	const started = nowMs();
	try {
		return run();
	} finally {
		timings[bucket] += nowMs() - started;
	}
}

async function withTimingAsync(bucket, run) {
	const started = nowMs();
	try {
		return await run();
	} finally {
		timings[bucket] += nowMs() - started;
	}
}

function drawTo(pen, from, point) {
	if (point.sagitta && !uniformArc(point.bias)) {
		const control = arcControl(from, point, point.sagitta, point.bias);
		return pen.quadraticBezierCurveTo([point.x, point.y], [control.x, control.y]);
	}
	if (point.sagitta) return pen.sagittaArcTo([point.x, point.y], point.sagitta);
	return pen.lineTo([point.x, point.y]);
}

function drawLoop(loop) {
	let pen = draw([loop[0].x, loop[0].y]);
	for (let index = 1; index < loop.length; index++) pen = drawTo(pen, loop[index - 1], loop[index]);
	return pen.close();
}

function inputPlane(step) {
	if (step?.frame) return new Plane(step.frame.origin, step.frame.x, step.frame.normal);
	if (step?.plane === 'YZ') return 'YZ';
	if (step?.plane === 'XZ') return 'XZ';
	return 'XY';
}

function namedNormal(plane) {
	if (plane === 'YZ') return [1, 0, 0];
	if (plane === 'XZ') return [0, -1, 0];
	return [0, 0, 1];
}

function unit(vector) {
	const length = Math.hypot(vector[0] || 0, vector[1] || 0, vector[2] || 0) || 1;
	return [vector[0] / length, vector[1] / length, vector[2] / length];
}

function circleProfile(circle) {
	let profile = drawCircle(circle.radius);
	if (circle.x || circle.y) profile = profile.translate(circle.x, circle.y);
	return profile;
}

function regionDrawing(region) {
	if (region.loop) return drawLoop(region.loop);
	if (region.circle) return circleProfile(region.circle);
	return region.tools.reduce((drawing, tool) => {
		const other = regionDrawing(tool);
		if (region.op === 'merge') return drawing.fuse(other);
		if (region.op === 'diff') return drawing.cut(other);
		return drawing.intersect(other);
	}, regionDrawing(region.target));
}

function shapesDrawing(shapes) {
	const drawing = shapes.map(regionDrawing).reduce((all, next) => all.fuse(next));
	if (!drawing.innerShape || drawing.innerShape.blueprints?.length === 0) throw new Error('The sketch shapes leave nothing to extrude');
	return drawing;
}

function regionLoops(region) {
	if (region.loop) return [region.loop];
	if (region.circle) {
		const { x, y, radius } = region.circle;
		return [Array.from({ length: 32 }, (_, index) => {
			const turn = (Math.PI * 2 * index) / 32;
			return { x: x + Math.cos(turn) * radius, y: y + Math.sin(turn) * radius };
		})];
	}
	return [region.target, ...region.tools].flatMap(regionLoops);
}

function flatShift(loop, step) {
	if (!loop || step.rx || step.ry || step.rz || !(step.x || step.y)) return loop;
	const x = step.x || 0;
	const y = step.y || 0;
	return loop.map((point) => ({ ...point, x: point.x + x, y: point.y + y }));
}

function baseShift(base, step) {
	if (step.rx || step.ry || step.rz) return base;
	return (base || 0) + (step.z || 0);
}

function shiftBox(box, step) {
	if (!box || step.rx || step.ry || step.rz || !(step.x || step.y || step.z)) return box;
	const x = step.x || 0;
	const y = step.y || 0;
	const z = step.z || 0;
	return {
		...box,
		minX: box.minX + x,
		maxX: box.maxX + x,
		minY: box.minY + y,
		maxY: box.maxY + y,
		minZ: box.minZ + z,
		maxZ: box.maxZ + z,
	};
}

function extrudeEntries(step, base) {
	const lifted = baseShift(base, step);
	const inset = Math.abs(Number(step.height) || 0) * Math.tan((Math.abs(Number(step.draft) || 0) * Math.PI) / 180);
	const stamp = (entry) => (inset > 0.05 ? { ...entry, inset } : entry);
	if (step.shapes?.length) return step.shapes.flatMap(regionLoops).map((loop) => stamp({ name: step.name, height: step.height, base: lifted, loop: flatShift(loop, step) }));
	if (step.loop?.length) return [stamp({ name: step.name, height: step.height, base: lifted, loop: flatShift(step.loop, step) })];
	if (!step.circle) return [];
	const { x, y, radius } = step.circle;
	return [stamp({
		name: step.name,
		height: step.height,
		base: lifted,
		loop: flatShift([
			{ x: x - radius, y: y - radius },
			{ x: x + radius, y: y - radius },
			{ x: x + radius, y: y + radius },
			{ x: x - radius, y: y + radius },
		], step),
	})];
}

function extrudePiece(step) {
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

function profileDrawing(step) {
	return step.shapes?.length ? shapesDrawing(step.shapes) : step.circle ? circleProfile(step.circle) : drawLoop(step.loop);
}

function draftedExtrude(step, plane, normal, height, degrees, flip) {
	let piece = profileDrawing(step).sketchOnPlane(plane).extrude(height);
	if (flip) piece = piece.translate(-normal[0] * height, -normal[1] * height, -normal[2] * height);
	const direction = flip ? normal.map((value) => -value) : normal;
	return draftSides(piece, direction, degrees, step.frame?.origin || [0, 0, 0]);
}

function draftSides(piece, direction, degrees, origin) {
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

function revolveLoop(loop, plane, axis) {
	return drawLoop(loop).sketchOnPlane(plane).revolve(axis, { origin: [0, 0, 0], angle: 360 });
}

function drawOpen(points) {
	let pen = draw([points[0].x, points[0].y]);
	for (let index = 1; index < points.length; index++) pen = drawTo(pen, points[index - 1], points[index]);
	return pen.done();
}

function sweepPath(step) {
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

function worldLoop(loop, frame) {
	return flattenLoop(loop).map((point) => framePoint(frame, point));
}

function flattenLoop(loop) {
	const flat = [{ x: loop[0].x, y: loop[0].y }];
	for (let index = 1; index < loop.length; index++) {
		const point = loop[index];
		if (point.sagitta) {
			const samples = arcPath(flat[flat.length - 1], point, point.sagitta, 16, point.bias);
			for (const sample of samples.slice(1)) flat.push({ x: sample.x, y: sample.y });
		} else flat.push({ x: point.x, y: point.y });
	}
	return flat;
}

function framePoint(frame, point) {
	const origin = frame?.origin || [0, 0, 0];
	const x = frame?.x || [1, 0, 0];
	const y = frame?.y || [0, 1, 0];
	return {
		x: origin[0] + x[0] * point.x + y[0] * point.y,
		y: origin[1] + x[1] * point.x + y[1] * point.y,
		z: origin[2] + x[2] * point.x + y[2] * point.y,
	};
}

function profileReach(step) {
	const world = worldLoop(step.profile, step.profileFrame);
	let reach = 0;
	for (const point of world) {
		const local = {
			x: point.x - (step.frame?.origin?.[0] || 0),
			y: point.y - (step.frame?.origin?.[1] || 0),
			z: point.z - (step.frame?.origin?.[2] || 0),
		};
		const dot = (axis) => local.x * (axis?.[0] || 0) + local.y * (axis?.[1] || 0) + local.z * (axis?.[2] || 0);
		const along = { x: dot(step.frame?.x), y: dot(step.frame?.y) };
		const off = dot(step.frame?.normal);
		let best = Infinity;
		for (let index = 1; index < step.path.length; index++) {
			best = Math.min(best, pointSegment(along, step.path[index - 1], step.path[index]));
		}
		reach = Math.max(reach, Math.hypot(best, off));
	}
	return reach || 1;
}

function pointSegment(point, start, end) {
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const span = dx * dx + dy * dy || 1;
	const t = Math.min(1, Math.max(0, ((point.x - start.x) * dx + (point.y - start.y) * dy) / span));
	return Math.hypot(point.x - (start.x + dx * t), point.y - (start.y + dy * t));
}

function loopOnPlane(plane, world) {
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

function loftLoops(step) {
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

function loftWithGuide(step) {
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

function sketchOnPoints(points) {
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

function resampleClosed(points, count) {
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

function spread(points, count) {
	if (points.length <= count) return points;
	const out = [];
	for (let index = 0; index < count; index++) out.push(points[Math.round((index * (points.length - 1)) / (count - 1))]);
	return out;
}

function rotate(points, index) {
	return points.slice(index).concat(points.slice(0, index));
}

function closest(points, target) {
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

function centroid(points) {
	const sum = points.reduce((acc, point) => vAdd(acc, point), [0, 0, 0]);
	return sum.map((value) => value / points.length);
}

function asVec(point) {
	return [point.x, point.y, point.z];
}

function vSub(a, b) {
	return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function vAdd(a, b) {
	return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function vDot(a, b) {
	return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function vCross(a, b) {
	return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function vLen(vector) {
	return Math.hypot(vector[0], vector[1], vector[2]);
}

function vLerp(a, b, t) {
	return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function loftRecord(step) {
	const box = step.sections?.length
		? step.sections.reduce((covered, section) => {
			const frame = section.frame || { origin: [0, 0, section.z || 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] };
			const next = loftBounds(section.loop, section.loop, [frame, frame], 0);
			if (!covered) return { low: next.low, high: next.high };
			return { low: mergeBox(covered.low, next.low), high: mergeBox(covered.high, next.high) };
		}, null)
		: loftBounds(step.bottom, step.top, step.frames, step.height);
	if (step.rail?.length >= 2) {
		const railBox = pointsBox(worldLoop(step.rail, step.railFrame));
		box.low = mergeBox(box.low, railBox);
		box.high = mergeBox(box.high, railBox);
	}
	return { name: `${step.name}.body`, low: shiftBox(box.low, step), high: shiftBox(box.high, step), height: step.height };
}

function pointsBox(points) {
	const box = { minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity };
	for (const point of points) {
		box.minX = Math.min(box.minX, point.x);
		box.minY = Math.min(box.minY, point.y);
		box.minZ = Math.min(box.minZ, point.z);
		box.maxX = Math.max(box.maxX, point.x);
		box.maxY = Math.max(box.maxY, point.y);
		box.maxZ = Math.max(box.maxZ, point.z);
	}
	if (Number.isFinite(box.minX)) return box;
	return { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
}

function mergeBox(left, right) {
	return {
		minX: Math.min(left.minX, right.minX),
		minY: Math.min(left.minY, right.minY),
		minZ: Math.min(left.minZ, right.minZ),
		maxX: Math.max(left.maxX, right.maxX),
		maxY: Math.max(left.maxY, right.maxY),
		maxZ: Math.max(left.maxZ, right.maxZ),
	};
}

function settle(piece, step) {
	if (!piece || !(step.x || step.y || step.z || step.rx || step.ry || step.rz)) return piece;
	return placeShape(piece, step);
}

function circleCutter(circle, height) {
	let profile = drawCircle(circle.radius);
	if (circle.x || circle.y) profile = profile.translate(circle.x, circle.y);
	return profile.sketchOnPlane('XY').extrude(height + 2).translateZ(-1);
}

/** Geometry-only key so identical screws at different poses share one kernel build. */
function primitiveKey(step) {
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

function makePrimitive(step) {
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
function cachedThread(step) {
	const key = primitiveKey(step);
	let entry = primitiveCache.get(key);
	if (!entry) {
		const solid = withTiming('threadMs', () => makeThread(step));
		entry = { solid };
		primitiveCache.set(key, entry);
	}
	return copySolid(entry.solid);
}

let pendingFits = [];

/** Drops round and chamfer sizes left over from an earlier build. */
function resetFits() {
	pendingFits = [];
}

/** Returns the sizes this build had to reduce, and clears them. */
function takeFits() {
	const rows = pendingFits;
	pendingFits = [];
	return rows;
}

/** Records a round or chamfer that had to be smaller than the number stored on the edge. */
function noteFits(original, used) {
	for (const pick of original || []) {
		const next = (used || []).find((row) => row.id === pick.id);
		noteFit(pick?.key, pick?.amount, next?.amount);
		noteFit(pick?.key2, pick?.amount2, next?.amount2);
	}
}

/** Records one size that had to come down. */
function noteFit(key, asked, amount) {

	if (!key) return;

	const next = Number(amount);

	if (!(next > 0) || next + 0.001 >= Number(asked)) return;
	const fit = { key, amount: next };
	const index = pendingFits.findIndex((row) => row.key === key);
	if (index >= 0) pendingFits[index] = fit;
	else pendingFits.push(fit);
}

/** Keeps a trim just inside the far side of the face. An exact fit is refused by the modeller. */
function capAmount(wanted, room) {
	const asked = Number(wanted);

	if (!(asked > 0)) return asked;

	if (!Number.isFinite(room)) return asked;

	const cap = Math.round((room - 0.05) * 1000) / 1000;

	if (!(cap >= 0.05)) return Math.min(asked, 0.05);

	if (asked <= cap) return asked;

	return cap;
}

/** The widest round or chamfer this edge can take before it runs into another edge of the same face. */
function edgeRoom(solid, edge) {
	let probe = null;
	try {
		const faces = solid.faces.filter((face) => face.edges.some((item) => item.isSame(edge)));
		const mid = edge.pointAt(0.5);
		probe = makeVertex([mid.x, mid.y, mid.z]);
		let limit = Infinity;
		for (const face of faces) {
			let across = Infinity;
			let beside = Infinity;
			for (const other of face.edges) {
				if (other.isSame(edge)) continue;
				if (edge.geomType === 'CIRCLE' && other.geomType === 'CIRCLE') {
					const left = circleSpec(edge);
					const right = circleSpec(other);
					if (left && right && sameCircle(left, right)) continue;
				}
				const ends = edgeEnds(edge);
				const tips = edgeEnds(other);
				const joined = ends.some((end) => tips.some((tip) => Math.hypot(end[0] - tip[0], end[1] - tip[1], end[2] - tip[2]) < 0.05));
				if (joined) {
					const width = leavingRoom(edge, other);
					if (width > 0.08 && width < beside) beside = width;
					continue;
				}
				const distance = measureDistanceBetween(probe, other);
				if (distance > 0.08 && distance < across) across = distance;
			}
			const faceLimit = Math.min(across, beside);
			if (faceLimit < limit) limit = faceLimit;
		}
		if (edge.geomType === 'CIRCLE') {
			const radius = circleSpec(edge)?.radius || 0;
			if (radius > 0.08) limit = Math.min(limit, radius);
		}
		return limit;
	} catch {
		return Infinity;
	} finally {
		try { probe?.delete(); } catch { /* The probe is only a measuring point. */ }
	}
}

/** How far the face runs from this edge along the edge that leaves its corner. */
function leavingRoom(edge, other) {
	const ends = edgeEnds(edge);
	const tips = edgeEnds(other);
	let shared = null;
	let far = null;
	for (const end of ends) {
		for (let index = 0; index < tips.length; index++) {
			const tip = tips[index];
			if (Math.hypot(end[0] - tip[0], end[1] - tip[1], end[2] - tip[2]) >= 0.05) continue;
			shared = end;
			far = tips[index === 0 ? 1 : 0];
		}
	}
	if (!shared || !far) return 0;

	const step = [far[0] - shared[0], far[1] - shared[1], far[2] - shared[2]];
	const span = Math.hypot(step[0], step[1], step[2]);

	if (!(span > 0.05)) return 0;

	const atStart = Math.hypot(ends[0][0] - shared[0], ends[0][1] - shared[1], ends[0][2] - shared[2]) < 0.05;
	const tangent = edge.tangentAt(atStart ? 0 : 1);
	const tangentSpan = Math.hypot(tangent.x, tangent.y, tangent.z) || 1;
	const dot = Math.abs((tangent.x * step[0] + tangent.y * step[1] + tangent.z * step[2]) / (tangentSpan * span));

	if (dot > 0.985) return 0;

	return span * Math.sqrt(Math.max(0, 1 - dot * dot));
}

/** True when the modeller refused the size, rather than losing the edge itself. */
function sizeFailure(error) {
	const message = error instanceof Error ? error.message : String(error || '');

	if (message.includes('lost edge')) return false;

	if (message.includes('no edge')) return false;

	return true;
}

/**
 * Finds the solid's edge for each pick and returns the amount to use on any edge. A pick must sit on its edge,
 * or near a parallel one when an earlier size change has moved it; otherwise the user has to pick it again.
 * `cap` pulls an amount down to the widest size that edge can take. `used` is the amount each pick settled on.
 */
function pickedEdges(solid, picks, label, cap = true) {
	const edges = solid.edges;
	const chosen = [];
	const used = [];
	picks.forEach((pick, index) => {
		const point = makeVertex(pick.at);
		let best = null;
		for (const edge of edges) {
			const distance = measureDistanceBetween(point, edge);
			if (distance > 3) continue;
			const near = distance <= 0.05;
			if (!near && !followsPick(edge, pick)) continue;
			// The seam of a circle is also the end of the straight edge. Keep the edge that runs the way the pick does.
			const score = near ? alignScore(edge, pick) : 1;
			if (!best || (near && !best.near) || (near === best.near && (score > best.score + 0.05 || (Math.abs(score - best.score) <= 0.05 && distance < best.distance)))) {
				best = { edge, distance, score, near };
			}
		}
		point.delete();
		if (!best) throw new Error(`${label} lost edge ${index + 1}. Pick it again in Properties.`);
		const room = edgeRoom(solid, best.edge);
		const amount = cap ? capAmount(pick.amount, room) : Number(pick.amount);
		const amount2 = pick.amount2 == null ? undefined : (cap ? capAmount(pick.amount2, room) : Number(pick.amount2));
		const settled = { ...pick, amount, ...(amount2 == null ? {} : { amount2 }) };
		used.push(settled);
		const run = circleRun(edges, best.edge);
		const closed = run.length > 1 || closedEdge(best.edge);
		const config = trimConfig(solid, best.edge, settled, label, closed);
		for (const edge of run) {
			if (!chosen.some((item) => item.edge.isSame(edge))) chosen.push({ edge, config });
		}
	});
	const apply = (edge) => chosen.find((item) => item.edge.isSame(edge))?.config ?? null;
	return { apply, used };
}

/** True when the edge meets itself, so a taper would have to match at the join. */
function closedEdge(edge) {
	const ends = edgeEnds(edge);
	return Math.hypot(ends[0][0] - ends[1][0], ends[0][1] - ends[1][1], ends[0][2] - ends[1][2]) < 0.05;
}

/** The replicad size for one pick: one number, two radii, or two chamfer distances. */
function trimConfig(solid, edge, pick, label, closed) {
	const amount = Number(pick.amount);
	const amount2 = Number(pick.amount2);
	if (pick.mode === 'edge' && label === 'Round' && amount2 > 0) {
		if (closed && Math.abs(amount - amount2) > 0.001) throw new Error('Round needs the same radius at both ends of a closed edge');
		const tangent = edge.tangentAt(0);
		const span = Math.hypot(tangent.x, tangent.y, tangent.z) || 1;
		const along = pick.along || [0, 0, 0];
		const reach = Math.hypot(along[0], along[1], along[2]) || 1;
		const aligned = (tangent.x * along[0] + tangent.y * along[1] + tangent.z * along[2]) / (span * reach) >= 0;
		const start = pick.flip ? amount2 : amount;
		const end = pick.flip ? amount : amount2;
		return aligned ? [start, end] : [end, start];
	}
	if (pick.mode === 'side' && label === 'Chamfer' && amount2 > 0) {
		const faces = solid.faces.filter((face) => face.edges.some((item) => item.isSame(edge)));
		faces.sort((left, right) => left.center.x - right.center.x || left.center.y - right.center.y || left.center.z - right.center.z);
		if (faces.length < 2) throw new Error('Chamfer needs two faces on that edge');
		const chosen = faces[0];
		const at = [chosen.center.x, chosen.center.y, chosen.center.z];
		return {
			distances: pick.flip ? [amount2, amount] : [amount, amount2],
			selectedFace: (finder) => finder.when(({ element }) => {
				const center = element.center;
				return Math.hypot(center.x - at[0], center.y - at[1], center.z - at[2]) < 0.05;
			}),
		};
	}
	return amount;
}

/** The larger of the two sizes on a pick, used when a trim has to shrink. */
function pickSize(row) {
	return Math.max(Number(row.amount) || 0, Number(row.amount2) || 0);
}

/** Scales both sizes of a pick so a taper or a pair of chamfer faces keeps its proportion. */
function scaledPick(row, size) {
	const from = pickSize(row);
	const scale = from > 0 ? size / from : 1;
	return {
		...row,
		amount: Math.round(Number(row.amount) * scale * 1000) / 1000,
		...(row.amount2 == null ? {} : { amount2: Math.round(Number(row.amount2) * scale * 1000) / 1000 }),
	};
}

/** Lowers one edge until the trim builds, leaving the other edges at their own sizes. */
function relaxTrim(base, step, picks, label) {
	const rows = picks.map((pick) => ({ ...pick, amount: Number(pick.amount) }));

	if (!rows.length) return null;

	const original = step.picks || [];
	let index = -1;
	for (let item = 0; item < rows.length; item++) {
		const asked = Math.max(Number(original[item]?.amount) || 0, Number(original[item]?.amount2) || 0);
		if (!(pickSize(rows[item]) + 0.001 < asked)) continue;
		if (index < 0 || pickSize(rows[item]) > pickSize(rows[index])) index = item;
	}
	if (index < 0) index = rows.reduce((best, row, item) => (pickSize(row) > pickSize(rows[best]) ? item : best), 0);
	let lo = 0.05;
	let hi = pickSize(rows[index]);
	let best = null;
	for (let count = 0; count < 8; count++) {
		const mid = Math.round(((lo + hi) / 2) * 1000) / 1000;
		if (!(mid > lo + 0.001) || !(mid < hi - 0.001)) break;
		const next = rows.map((row, item) => (item === index ? scaledPick(row, mid) : row));
		try {
			const amountOf = pickedEdges(base, next, label, false);
			const shape = step.op === 'fillet' ? base.fillet(amountOf.apply) : base.chamfer(amountOf.apply);
			if (best) dropShape(best.shape);
			best = { shape, used: next };
			lo = mid;
		} catch (error) {
			if (!sizeFailure(error)) throw error;
			hi = mid;
		}
	}
	return best;
}

/** Shrinks every edge by the same fraction when one edge alone cannot make room. */
function scaleTrim(base, step, picks, label) {
	const rows = picks.map((pick) => ({ ...pick, amount: Number(pick.amount) }));

	if (!rows.length) return null;

	let lo = 0;
	let hi = 1;
	let best = null;
	for (let count = 0; count < 8; count++) {
		const scale = (lo + hi) / 2;
		const next = rows.map((row) => scaledPick(row, pickSize(row) * scale));
		if (next.some((row) => !(row.amount >= 0.05) || (row.amount2 != null && !(row.amount2 >= 0.05)))) {
			hi = scale;
			continue;
		}
		try {
			const amountOf = pickedEdges(base, next, label, false);
			const shape = step.op === 'fillet' ? base.fillet(amountOf.apply) : base.chamfer(amountOf.apply);
			if (best) dropShape(best.shape);
			best = { shape, used: next };
			lo = scale;
		} catch (error) {
			if (!sizeFailure(error)) throw error;
			hi = scale;
		}
	}
	return best;
}

/** A circle drawn as two semicircles is still one edge. Keep every piece that meets the picked one. */
function circleRun(edges, seed) {
	const spec = circleSpec(seed);
	if (!spec) return [seed];
	const run = [seed];
	let grew = true;
	while (grew) {
		grew = false;
		const ends = run.flatMap(edgeEnds);
		for (const edge of edges) {
			if (run.some((item) => item.isSame(edge))) continue;
			const other = circleSpec(edge);
			if (!other || !sameCircle(spec, other)) continue;
			if (!edgeEnds(edge).some((end) => ends.some((point) => Math.hypot(point[0] - end[0], point[1] - end[1], point[2] - end[2]) < 0.05))) continue;
			run.push(edge);
			grew = true;
		}
	}
	return run;
}

function circleSpec(edge) {
	if (edge.geomType !== 'CIRCLE') return null;
	const adaptor = new oc.BRepAdaptor_Curve_2(edge.wrapped);
	try {
		const circle = adaptor.Circle();
		const center = circle.Location();
		const direction = circle.Axis().Direction();
		return {
			radius: circle.Radius(),
			center: [center.X(), center.Y(), center.Z()],
			axis: [direction.X(), direction.Y(), direction.Z()],
		};
	} finally {
		adaptor.delete();
	}
}

function sameCircle(a, b) {
	if (Math.abs(a.radius - b.radius) > 0.02) return false;
	if (Math.hypot(a.center[0] - b.center[0], a.center[1] - b.center[1], a.center[2] - b.center[2]) > 0.05) return false;
	const dot = Math.abs(a.axis[0] * b.axis[0] + a.axis[1] * b.axis[1] + a.axis[2] * b.axis[2]);
	return dot > 0.999;
}

function edgeEnds(edge) {
	const start = edge.startPoint;
	const end = edge.endPoint;
	return [[start.x, start.y, start.z], [end.x, end.y, end.z]];
}

function followsPick(edge, pick) {
	if (edge.geomType !== 'LINE') return false;
	const tangent = edge.tangentAt(0.5);
	const length = Math.hypot(tangent.x, tangent.y, tangent.z) || 1;
	const along = Math.hypot(pick.along[0], pick.along[1], pick.along[2]) || 1;
	return Math.abs((tangent.x * pick.along[0] + tangent.y * pick.along[1] + tangent.z * pick.along[2]) / (length * along)) > 0.98;
}

function alignScore(edge, pick) {
	const along = pick.along || [0, 0, 0];
	const length = Math.hypot(along[0], along[1], along[2]) || 1;
	let best = 0;
	const steps = edge.geomType === 'LINE' ? [0.5] : [0, 0.25, 0.5, 0.75, 1];
	const reach = Math.max(1, (edge.length || 1) / 8);
	for (const step of steps) {
		const at = edge.pointAt(step);
		const gap = Math.hypot(at.x - pick.at[0], at.y - pick.at[1], at.z - pick.at[2]);
		if (gap > reach) continue;
		const tangent = edge.tangentAt(step);
		const span = Math.hypot(tangent.x, tangent.y, tangent.z) || 1;
		best = Math.max(best, Math.abs((tangent.x * along[0] + tangent.y * along[1] + tangent.z * along[2]) / (span * length)));
	}
	return best;
}

function checkThread(radius, height, pitch, depth, starts) {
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
function makeThread(step) {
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

function threadForm(value) {
	const form = Math.round(Number(value) || 0);
	return form >= 0 && form <= 4 ? form : 0;
}

function threadFit(depth, radius) {
	return {
		overlap: Math.min(0.15, depth * 0.2, radius * 0.05),
		rootExtra: Math.min(0.3, depth * 0.35),
		crestExtra: Math.min(0.02, depth * 0.05),
		flatExtra: Math.min(0.2, depth * 0.25),
		roundExtra: Math.min(0.16, depth * 0.2),
	};
}

function threadOutline(form, depth, pitch, fit) {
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

function threadProfile(plane, outline) {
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

function polygonPrism(radius, sides, height) {
	const count = Math.min(64, Math.max(3, Math.round(sides) || 6));
	const corner = (index): Point2D => [Math.cos((2 * Math.PI * index) / count) * radius, Math.sin((2 * Math.PI * index) / count) * radius];
	let pen = draw(corner(0));
	for (let index = 1; index < count; index++) pen = pen.lineTo(corner(index));
	return pen.close().sketchOnPlane('XY').extrude(height);
}

/** A regular polygon lofted to a point. The tip stays 0.4 mm so the loft can close. */
function polygonPyramid(radius, sides, height) {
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

function coneRing(value, fallback) {
	const size = Number(value);
	const chosen = Number.isFinite(size) ? size : fallback;
	return chosen >= 0.4 ? chosen : 0.4;
}

/** The Y radius when Oval is on, otherwise the same as X. */
function ovalReach(step, fallback) {
	if (!step.oval) return fallback;
	const size = Number(step.radiusY);
	return Number.isFinite(size) && size > 0 ? size : fallback;
}

/** A circle, or an ellipse when the two radii differ. */
function roundSketch(radiusX, radiusY) {
	return Math.abs(radiusX - radiusY) < 1e-6 ? drawCircle(radiusX) : drawEllipse(radiusX, radiusY);
}

/** Cylinder, or an elliptical bar when the Y radius differs. */
function makeRoundBar(radiusX, radiusY, height) {
	if (Math.abs(radiusX - radiusY) < 1e-6) return makeCylinder(radiusX, height, [0, 0, 0], [0, 0, 1]);
	return roundSketch(radiusX, radiusY).sketchOnPlane('XY').extrude(height);
}

/** Sphere, or an ellipsoid whose height follows the X radius. */
function makeRoundBall(radiusX, radiusY) {
	if (Math.abs(radiusX - radiusY) < 1e-6) return makeSphere(radiusX).translateZ(radiusX + 0.01);
	return ellipsoid(radiusX, radiusY, radiusX);
}

/** Loft elliptical sections from pole to pole. The poles stay 0.05 mm so the loft can close. */
function ellipsoid(radiusX, radiusY, radiusZ) {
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

function loftCircles(bottom, top, height) {
	return asSketch(drawCircle(bottom).sketchOnPlane('XY', 0)).loftWith([asSketch(drawCircle(top).sketchOnPlane('XY', height))]);
}

/** Cone from two circles, or from two ellipses when either end is oval. */
function loftCone(bottomX, bottomY, topX, topY, height) {
	if (Math.abs(bottomX - bottomY) < 1e-6 && Math.abs(topX - topY) < 1e-6) return loftCircles(bottomX, topX, height);
	return asSketch(roundSketch(bottomX, bottomY).sketchOnPlane('XY', 0)).loftWith([asSketch(roundSketch(topX, topY).sketchOnPlane('XY', height))]);
}

function cutBore(wall, inner, height) {
	return wall.cut(makeCylinder(inner, height + 2, [0, 0, -1], [0, 0, 1]));
}

/** Cut a round or elliptical hole through a tube. */
function cutOvalBore(wall, innerX, innerY, height) {
	if (Math.abs(innerX - innerY) < 1e-6) return cutBore(wall, innerX, height);
	return wall.cut(roundSketch(innerX, innerY).sketchOnPlane('XY', -1).extrude(height + 2));
}

function revolveRing(major, tube) {
	return drawCircle(tube).translate(major, 0).sketchOnPlane('XZ').revolve([0, 0, 1], { origin: [0, 0, 0], angle: 360 }).translateZ(tube);
}

function placeShape(piece, step) {
	let placed = piece;
	if (step.rx) placed = placed.rotate(step.rx, [0, 0, 0], [1, 0, 0]);
	if (step.ry) placed = placed.rotate(step.ry, [0, 0, 0], [0, 1, 0]);
	if (step.rz) placed = placed.rotate(step.rz, [0, 0, 0], [0, 0, 1]);
	const x = step.x || 0;
	const y = step.y || 0;
	const z = step.z || 0;
	if (!x && !y && !z) return placed;
	return placed.translate(x, y, z);
}

function makePiece(tool) {
	if (tool.op === 'revolve') return revolveLoop(tool.loop, tool.plane, tool.axis);
	if (tool.op === 'primitive') return placeShape(makePrimitive(tool.primitive), tool.primitive);
	return extrudePiece(tool);
}

function patternAround(solid, step, tools, catalog) {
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

function markJoined(tools) {
	tools.joined = true;
}

function shownSolids(tools) {
	const replaced = new Map();
	for (const tool of tools.values()) {
		if (tool.trimmed && tool.owner && tool.piece) replaced.set(tool.owner, tool.piece);
	}
	const shapes = [];
	const seen = new Set();
	for (const [name, tool] of tools) {
		if (tool.trimmed || !tool.show) continue;
		const piece = replaced.get(name) || tool.piece;
		if (!piece || seen.has(piece)) continue;
		seen.add(piece);
		shapes.push(piece);
	}
	return shapes;
}

function operandPiece(tool) {
	return tool?.piece || null;
}

/** The solid a later step should use. A round already applied to this part replaces the sharp shape. */
function shapedPiece(tools, name) {
	if (!name) return null;
	let shaped = null;
	for (const tool of tools.values()) {
		if (tool.trimmed && tool.owner === name && tool.piece) shaped = tool.piece;
	}
	return shaped || operandPiece(tools.get(name));
}

function hideOperand(tools, name) {
	if (!name) return;
	const tool = tools.get(name);
	if (!tool) return;
	tool.show = false;
	if (tool.trimmed && tool.owner) {
		const owner = tools.get(tool.owner);
		if (owner) owner.show = false;
	}
}

/** Trims one solid when several sit side by side. A joined solid, including a merge, is trimmed whole. */
function componentOf(value, index) {
	if (!value) return 0;
	if (typeof value.x === 'number') return index === 0 ? value.x : index === 1 ? value.y : value.z;
	return Number(value[index]) || 0;
}

function faceOnOpening(face, point, normal) {
	let direction;
	try {
		direction = face.normalAt();
	} catch {
		return false;
	}
	const align = componentOf(direction, 0) * normal[0] + componentOf(direction, 1) * normal[1] + componentOf(direction, 2) * normal[2];
	if (align < 0.85) return false;
	const center = face.center;
	const distance = Math.abs(
		(componentOf(center, 0) - point[0]) * normal[0]
		+ (componentOf(center, 1) - point[1]) * normal[1]
		+ (componentOf(center, 2) - point[2]) * normal[2],
	);
	return distance < 1;
}

function openingFinder(point, normal) {
	const finder = new FaceFinder();
	(finder as unknown as { filters: ((value: { element: unknown }) => boolean)[] }).filters.push(({ element }) => faceOnOpening(element, point, normal));
	return finder;
}

/** Degrees from start to end, turning counter-clockwise. A full turn is 360. */
function wedgeSpan(start, end) {
	const raw = Number(end) - Number(start);
	if (!Number.isFinite(raw)) return 0;
	if (Math.abs(raw) >= 360) return 360;
	return ((raw % 360) + 360) % 360;
}

/** The solid a trim replaced, walked back to the part that is still shown. */
function shownOwner(tools, name) {
	let cursor = name || '';
	const seen = new Set();
	while (cursor && !seen.has(cursor)) {
		seen.add(cursor);
		const tool = tools.get(cursor);
		if (!tool?.trimmed || !tool.owner || tool.owner === cursor) return cursor;
		cursor = tool.owner;
	}
	return cursor || name;
}

function axisFrame(axis) {
	if (axis === 'x') return { dir: [1, 0, 0], u: [0, 1, 0] };
	if (axis === 'y') return { dir: [0, 1, 0], u: [0, 0, 1] };
	return { dir: [0, 0, 1], u: [1, 0, 0] };
}

function sectorDrawing(radius, startDeg, spanDeg) {
	const start = (startDeg * Math.PI) / 180;
	const span = (spanDeg * Math.PI) / 180;
	const steps = Math.max(2, Math.ceil(Math.abs(spanDeg) / 6));
	const at = (turn): Point2D => [Math.cos(turn) * radius, Math.sin(turn) * radius];
	let pen = draw([0, 0]).lineTo(at(start));
	for (let step = 1; step <= steps; step += 1) pen = pen.lineTo(at(start + (span * step) / steps));
	return pen.close();
}

/** A pie large enough to cut the solid. The pivot shifts the axis off the middle. */
function wedgeCutter(solid, axis, start, span, pivot) {
	const box = solid.boundingBox;
	const [min, max] = box.bounds;
	box.delete();
	const shift = [Number(pivot?.x) || 0, Number(pivot?.y) || 0, Number(pivot?.z) || 0];
	const center = [
		(min[0] + max[0]) / 2 + shift[0],
		(min[1] + max[1]) / 2 + shift[1],
		(min[2] + max[2]) / 2 + shift[2],
	];
	const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
	const frame = axisFrame(axis === 'x' || axis === 'y' ? axis : 'z');
	const radius = Math.hypot(size[0], size[1], size[2]) * 0.5 + Math.hypot(shift[0], shift[1], shift[2]) + 2;
	const index = frame.dir[0] ? 0 : frame.dir[1] ? 1 : 2;
	const length = Math.max(size[index], 1) + Math.abs(shift[index]) * 2 + 4;
	const plane = new Plane(point3(center), point3(frame.u), point3(frame.dir));
	let extruded = null;
	let shifted = null;
	try {
		extruded = sectorDrawing(radius, start, span).sketchOnPlane(plane).extrude(length);
		shifted = extruded.translate(-frame.dir[0] * length / 2, -frame.dir[1] * length / 2, -frame.dir[2] * length / 2);
		return shifted;
	} finally {
		if (extruded && extruded !== shifted) dropShape(extruded);
		try { plane.delete(); } catch { /* The plane was already released. */ }
	}
}

/** Cuts the wedge between start and end out of one solid. A later slice cuts what this one left. */
function applySlice(solid, step, tools) {
	const root = shownOwner(tools, step.owner);
	const shaped = shapedPiece(tools, root) || shapedPiece(tools, step.owner);
	const apart = !tools.joined && shownSolids(tools).length > 1 && !!shaped;
	const base = apart ? shaped : (solid || shaped);
	if (!base) throw new Error('Slice needs a solid');
	const span = wedgeSpan(step.start, step.end);
	if (!(span > 0.05) || span >= 359.95) throw new Error('Slice needs an open angle under a full turn');
	let cutter = null;
	let cut;
	try {
		cutter = wedgeCutter(base, step.axis, step.start, span, step.pivot);
		cut = booleanSolid('cut', base, cutter);
	} catch (error) {
		if (error instanceof Error && error.message.startsWith('Slice')) throw error;
		throw new Error('Slice could not cut that solid', { cause: error });
	} finally {
		dropShape(cutter);
	}
	tools.set(step.name, { kind: 'solid', op: 'slice', piece: cut, show: false, trimmed: true, owner: root || step.owner });
	if (!apart) return cut;
	const shapes = shownSolids(tools);
	if (shapes.length <= 1) return shapes[0] || cut;
	return compoundOf(shapes);
}

/** Opens one flat face and leaves a wall of the given thickness. */
function applyShell(solid, step, tools) {
	const owner = step.owner ? tools.get(step.owner) : null;
	const shaped = shapedPiece(tools, step.owner);
	const apart = !tools.joined && shownSolids(tools).length > 1 && !!shaped;
	const base = apart ? shaped : solid;
	if (!base) throw new Error('Shell needs a solid');
	if (!(step.thickness > 0)) throw new Error('Shell needs a wall');
	if (!openingFinder(step.at, step.normal).find(base).length) throw new Error('Shell could not find a flat face to open');
	let opened;
	try {
		opened = base.shell(step.thickness, () => openingFinder(step.at, step.normal));
	} catch (error) {
		if (error instanceof Error && error.message.startsWith('Shell')) throw error;
		throw new Error('Shell could not open that face. Try a thinner wall.', { cause: error });
	}
	if (!apart) {
		markJoined(tools);
		// The merge looks this shell up by name. Remember it, or the fused solid keeps the other part only.
		tools.set(step.name, { kind: 'solid', op: 'shell', piece: opened, show: false, owner: step.owner });
		if (owner) owner.show = false;
		return opened;
	}
	tools.set(step.name, { kind: 'solid', op: 'shell', piece: opened, show: true });
	owner.show = false;
	const shapes = shownSolids(tools);
	if (shapes.length <= 1) return shapes[0] || opened;
	return compoundOf(shapes);
}

function applyTrim(solid, step, tools, label) {
	const owner = step.owner ? tools.get(step.owner) : null;
	const apart = !tools.joined && shownSolids(tools).length > 1 && !!owner?.piece;
	const base = apart ? owner.piece : solid;
	if (!base) throw new Error(`${label} needs a solid`);
	let trimmed;
	try {
		if (step.picks?.length) {
			let used = step.picks;
			try {
				const amountOf = pickedEdges(base, step.picks, label);
				used = amountOf.used;
				trimmed = step.op === 'fillet' ? base.fillet(amountOf.apply) : base.chamfer(amountOf.apply);
			} catch (error) {
				if (!sizeFailure(error)) throw error;
				const recovered = relaxTrim(base, step, used, label) || scaleTrim(base, step, used, label);
				if (!recovered) throw error;
				trimmed = recovered.shape;
				used = recovered.used;
			}
			noteFits(step.picks, used);
		} else {
			trimmed = step.op === 'fillet' ? base.fillet(step.radius) : base.chamfer(step.distance);
		}
	} catch (error) {
		if (error instanceof Error && error.message.startsWith(label)) throw error;
		throw new Error(`${label} could not trim those edges. Try a smaller amount.`, { cause: error });
	}
	if (!apart) {
		markJoined(tools);
		// A diff is one solid, so the round replaces it. Remember that, or the mesh keeps the sharp cut.
		if (owner?.piece) tools.set(step.name, { kind: 'solid', op: step.op, piece: trimmed, show: false, trimmed: true, owner: step.owner });
		return trimmed;
	}
	tools.set(step.name, { kind: 'solid', op: step.op, piece: trimmed, show: false, trimmed: true, owner: step.owner });
	const shapes = shownSolids(tools);
	if (shapes.length <= 1) return shapes[0] || trimmed;
	return compoundOf(shapes);
}

function sheetFrame(step) {

	if (step.frame?.x && step.frame?.y && step.frame?.normal) return { origin: step.frame.origin || [0, 0, 0], x: step.frame.x, y: step.frame.y, normal: step.frame.normal };
	if (step.plane === 'YZ') return { origin: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], normal: [1, 0, 0] };
	if (step.plane === 'XZ') return { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], normal: [0, -1, 0] };
	return { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] };
}

function bendPoint(frame, x, y, z) {
	const origin = frame.origin;
	return [
		origin[0] + frame.x[0] * x + frame.y[0] * y + frame.normal[0] * z,
		origin[1] + frame.x[1] * x + frame.y[1] * y + frame.normal[1] * z,
		origin[2] + frame.x[2] * x + frame.y[2] * y + frame.normal[2] * z,
	];
}

function placeOnFrame(shape, frame) {
	const origin = frame.origin;
	const x = frame.x;
	const y = frame.y;
	const normal = frame.normal;
	const trsf = new oc.gp_Trsf_1();
	trsf.SetValues(x[0], y[0], normal[0], origin[0], x[1], y[1], normal[1], origin[1], x[2], y[2], normal[2], origin[2]);
	const builder = new oc.BRepBuilderAPI_Transform_2(shape.wrapped, trsf, true);
	try {
		return cast(builder.Shape());
	} finally {
		builder.delete();
		trsf.delete();
	}
}

function dropShape(shape) {
	try {
		shape?.delete();
	} catch {
		// The solid was already released.
	}
}

/** Folds the free side. A radius of 0.2 mm or more is a cylindrical bend around the inside face. */
function foldOnce(solid, frame, bend, thickness) {
	const radius = Number(bend.radius) || 0;
	const angle = Number(bend.angle) || 0;
	if (!(radius >= 0.2) || Math.abs(angle) < 0.2) return sharpFold(solid, frame, bend, thickness);
	return radiusedFold(solid, frame, bend, thickness, radius, angle);
}

function sharpFold(solid, frame, bend, thickness) {
	const lip = Math.max(0.35, Number(thickness) * 0.2);
	const block = makeBox([bend.at - lip, -1e4, -40], [bend.at + 1e4, 1e4, Number(thickness) + 80]);
	const cutter = placeOnFrame(block, frame);
	dropShape(block);
	let fixed;
	let free;
	try {
		fixed = booleanSolid('cut', solid, cutter);
		free = booleanSolid('intersect', solid, cutter);
	} catch {
		dropShape(cutter);
		throw new Error('The bend has to cross the sheet');
	}
	dropShape(cutter);
	const hinge = bendPoint(frame, bend.at, 0, thickness);
	let turned;
	try {
		turned = free.rotate(-bend.angle, hinge, frame.y);
	} catch {
		dropShape(fixed);
		throw new Error('The bend could not fold that sheet');
	}
	try {
		return booleanSolid('fuse', fixed, turned);
	} catch {
		throw new Error('The bend could not fold that sheet');
	} finally {
		dropShape(fixed);
		dropShape(turned);
	}
}

function radiusedFold(solid, frame, bend, thickness, radius, angle) {
	const theta = Math.abs(angle) * Math.PI / 180;
	const allowance = theta * (radius + thickness * 0.5);
	if (!(allowance > 0.3)) return sharpFold(solid, frame, bend, thickness);
	const at = Number(bend.at);
	const end = at + allowance;
	const lip = Math.max(0.12, Math.min(0.35, thickness * 0.08));
	const pending = [];
	let result = null;
	try {
		const fixed = clipSheet(solid, frame, -1e4, at + lip, thickness);
		if (!fixed) throw new Error('The bend has to cross the sheet');
		pending.push(fixed);
		const free = clipSheet(solid, frame, end - lip, 1e4, thickness);
		if (free) pending.push(free);
		const strip = clipSheet(solid, frame, at - lip, end + lip, thickness);
		if (!strip) throw new Error('The bend radius uses more of the sheet than is left');
		pending.push(strip);
		const curled = curlStrip(strip, frame, at, thickness, radius, angle, allowance);
		pending.push(curled);
		let folded = booleanSolid('fuse', fixed, curled);
		pending.push(folded);
		if (free) {
			const pivot = neutralPoint(frame, end, thickness);
			const parked = arcNeutral(frame, at, thickness, radius, angle, theta);
			const turned = free.rotate(-angle, pivot, frame.y);
			const placed = turned.translate(parked[0] - pivot[0], parked[1] - pivot[1], parked[2] - pivot[2]);
			pending.push(placed);
			folded = booleanSolid('fuse', folded, placed);
			pending.push(folded);
		}
		result = folded;
		return result;
	} catch (error) {
		if (error instanceof Error && error.message.startsWith('The bend')) throw error;
		throw new Error('The bend could not fold that sheet', { cause: error });
	} finally {
		for (const shape of pending) if (shape !== result) dropShape(shape);
	}
}

function curlStrip(strip, frame, at, thickness, radius, angle, allowance) {
	const steps = 8;
	const lip = Math.max(0.12, Math.min(0.35, thickness * 0.08));
	const pending = [];
	let result = null;
	try {
		let curled = null;
		for (let step = 0; step < steps; step += 1) {
			const s0 = (allowance * step) / steps;
			const s1 = (allowance * (step + 1)) / steps;
			const slab = clipSheet(strip, frame, at + s0 - lip, at + s1 + lip, thickness);
			if (!slab) continue;
			const mid = (s0 + s1) / 2;
			const portion = (mid / allowance) * angle;
			const from = neutralPoint(frame, at + mid, thickness);
			const target = arcNeutral(frame, at, thickness, radius, angle, (mid / allowance) * Math.abs(angle) * Math.PI / 180);
			const turned = slab.rotate(-portion, from, frame.y);
			const moved = turned.translate(target[0] - from[0], target[1] - from[1], target[2] - from[2]);
			pending.push(moved);
			if (!curled) curled = moved;
			else {
				curled = booleanSolid('fuse', curled, moved);
				pending.push(curled);
			}
		}
		if (!curled) throw new Error('The bend could not fold that sheet');
		result = curled;
		return result;
	} finally {
		for (const shape of pending) if (shape !== result) dropShape(shape);
	}
}

function clipSheet(solid, frame, minX, maxX, thickness) {
	const low = Math.min(minX, maxX);
	const high = Math.max(minX, maxX);
	const block = makeBox([low, -1e4, -40], [high, 1e4, Number(thickness) + 80]);
	const cutter = placeOnFrame(block, frame);
	dropShape(block);
	try {
		return booleanSolid('intersect', solid, cutter);
	} catch (error) {
		if (error instanceof Error && error.message.includes('overlap')) return null;
		throw error;
	} finally {
		dropShape(cutter);
	}
}

function neutralPoint(frame, x, thickness) {
	return bendPoint(frame, x, 0, thickness * 0.5);
}

/** A point on the mid-thickness of the bend, `radians` around from the flat. */
function arcNeutral(frame, at, thickness, radius, angle, radians) {
	const sign = angle >= 0 ? 1 : -1;
	const neutral = radius + thickness * 0.5;
	const centerZ = sign > 0 ? thickness + radius : -radius;
	const x = at + neutral * Math.sin(Math.abs(radians));
	const z = centerZ - sign * neutral * Math.cos(Math.abs(radians));
	return bendPoint(frame, x, 0, z);
}

function sheetPiece(step) {
	const flat = extrudePiece({ ...step, extent: 'one', reverse: false, draft: 0 });
	const bends = (step.bends || []).filter((bend) => Math.abs(Number(bend.angle)) > 0.2);
	if (step.flat || !bends.length) return flat;
	const frame = sheetFrame(step);
	let solid = flat;
	for (const bend of [...bends].sort((a, b) => b.at - a.at)) {
		const next = foldOnce(solid, frame, bend, step.height);
		if (next !== solid) dropShape(solid);
		solid = next;
	}
	return solid;
}

async function importSolid(step) {
	const decoded = Buffer.from(String(step.data || ''), 'base64');
	if (decoded.length < 16) throw new Error('That file is empty');
	const bytes = new Uint8Array(decoded.byteLength);
	bytes.set(decoded);
	const blob = new Blob([bytes]);
	const kind = step.format === 'step' ? 'STEP' : 'STL';
	try {
		return step.format === 'step' ? await importSTEP(blob) : await importSTL(blob);
	} catch {
		throw new Error(`Could not read that ${kind} file`);
	}
}

async function applyStep(solid, step, tools, catalog) {
	if (step.op === 'sheet') {
		const piece = sheetPiece(step);
		tools.set(step.name, { kind: 'solid', op: 'sheet', piece, show: true });
		if (solid) return compoundOf([solid, piece]);
		return piece;
	}
	if (step.op === 'import') {
		const piece = await importSolid(step);
		tools.set(step.name, { kind: 'solid', op: 'import', piece, show: true });
		if (solid) return compoundOf([solid, piece]);
		return piece;
	}
	if (step.op === 'extrude') {
		const piece = settle(extrudePiece(step), step);
		tools.set(step.name, { kind: 'solid', op: 'extrude', loop: step.loop, height: step.height, plane: step.plane, frame: step.frame, circle: step.circle, shapes: step.shapes, extent: step.extent, reverse: step.reverse, normal: step.normal, piece, show: step.mode !== 'tool' });
		const base = step.plane === 'XY' && step.frame ? step.frame.origin[2] : 0;
		catalog.extrudes.push(...extrudeEntries(step, base));
		if (step.mode === 'tool') return solid;
		if (solid && step.mode === 'fuse') {
			markJoined(tools);
			return booleanSolid('fuse', solid, piece);
		}
		if (solid) return compoundOf([solid, piece]);
		return piece;
	}
	if (step.op === 'revolve') {
		const piece = settle(revolveLoop(step.loop, step.plane, step.axis), step);
		tools.set(step.name, { kind: 'solid', op: 'revolve', loop: step.loop, plane: step.plane, axis: step.axis });
		const radii = step.loop.map((point) => point.x);
		const heights = step.loop.map((point) => point.y);
		catalog.revolves.push({
			name: step.name,
			minR: Math.min(...radii),
			maxR: Math.max(...radii),
			minZ: Math.min(...heights),
			maxZ: Math.max(...heights),
		});
		if (!solid) return piece;
		markJoined(tools);
		return booleanSolid('fuse', solid, piece);
	}
	if (step.op === 'cut') {
		const circle = { owner: step.name, x: step.circle.x, y: step.circle.y, radius: step.circle.radius };
		tools.set(step.name, { kind: 'cut', circles: [circle], height: step.height });
		catalog.circles.push(circle);
		markJoined(tools);
		return booleanSolid('cut', solid, circleCutter(circle, step.height));
	}
	if (step.op === 'pattern') {
		markJoined(tools);
		if (step.direction === 'z') return patternAround(solid, step, tools, catalog);
		const source = tools.get(step.target);
		if (!source || source.kind !== 'cut') throw new Error(`Cannot pattern ${step.target}`);
		const circles = source.circles.map((circle) => ({ ...circle }));
		for (let index = 1; index < step.count; index++) {
			for (const circle of source.circles) {
				const copy = {
					owner: step.name,
					x: circle.x + (step.direction === 'x' ? step.spacing * index : 0),
					y: circle.y + (step.direction === 'y' ? step.spacing * index : 0),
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
	if (step.op === 'mirror') {
		markJoined(tools);
		const source = tools.get(step.target);
		if (!source) throw new Error(`Cannot mirror ${step.target}`);
		if (source.kind === 'cut') {
			const circles = [];
			for (const circle of source.circles) {
				const copy = step.plane === 'YZ'
					? { owner: step.name, x: -circle.x, y: circle.y, radius: circle.radius }
					: { owner: step.name, x: circle.x, y: -circle.y, radius: circle.radius };
				solid = booleanSolid('cut', solid, circleCutter(copy, source.height));
				circles.push(copy);
				catalog.circles.push(copy);
			}
			tools.set(step.name, { kind: 'cut', circles, height: source.height });
			return solid;
		}
		return booleanSolid('fuse', solid, makePiece(source).mirror(step.plane));
	}
	if (step.op === 'sweep') {
		const piece = settle(sweepPath(step), step);
		catalog.sweeps.push(step.profile
			? { name: `${step.name}.body`, radius: profileReach(step), path: step.path, frame: step.frame }
			: { name: `${step.name}.body`, radius: step.radius, path: step.path });
		if (!solid) return piece;
		markJoined(tools);
		return booleanSolid('fuse', solid, piece);
	}
	if (step.op === 'loft') {
		const piece = settle(loftLoops(step), step);
		tools.set(step.name, { kind: 'solid', op: 'loft', piece, show: true });
		catalog.lofts.push(loftRecord(step));
		if (solid) return compoundOf([solid, piece]);
		return piece;
	}
	if (step.op === 'shell') return applyShell(solid, step, tools);
	if (step.op === 'slice') return applySlice(solid, step, tools);
	if ((step.op === 'fillet' || step.op === 'chamfer') && (step.picks?.length || step.edges === 'all')) {
		const label = step.op === 'fillet' ? 'Round' : 'Chamfer';
		return applyTrim(solid, step, tools, label);
	}
	if (step.op === 'fillet') {
		catalog.fillets.push({ radius: step.radius, atZ: step.atZ });
		markJoined(tools);
		return solid.fillet(step.radius, (finder) => finder.ofCurveType('CIRCLE').inPlane('XY', step.atZ));
	}
	if (step.op === 'chamfer') {
		try {
			catalog.chamfers.push({ atZ: step.atZ, distance: step.distance });
			markJoined(tools);
			return solid.chamfer(step.distance, (finder) => finder.ofCurveType('LINE').inPlane('XY', step.atZ));
		} catch (error) {
			if (error instanceof Error && (error.message.startsWith('Chamfer needs') || error.message.startsWith('Chamfer could not'))) throw error;
			throw new Error('Chamfer could not trim that edge', { cause: error });
		}
	}
	if (step.op === 'diff' || step.op === 'intersect' || step.op === 'merge') {
		const listed = Array.isArray(step.tools) ? step.tools : [step.tool];
		const names = listed.filter((name) => name && name !== step.target && shapedPiece(tools, name));
		const targetPiece = shapedPiece(tools, step.target);
		if (step.op === 'merge' && (targetPiece ? 1 : 0) + names.length < 2) {
			const onlyName = targetPiece ? step.target : names[0];
			const only = onlyName ? shapedPiece(tools, onlyName) : null;
			if (!only) throw new Error('Cannot merge');
			tools.set(step.name, { kind: 'solid', op: 'merge', piece: only, show: true });
			hideOperand(tools, onlyName);
			return only;
		}
		const local = !!targetPiece;
		const base = local ? targetPiece : solid;
		if (!base) throw new Error(`Cannot ${step.op}`);
		let next = base;
		const temps = [];
		const kind = step.op === 'diff' ? 'cut' : step.op === 'intersect' ? 'intersect' : 'fuse';
		try {
			if (names.length > 1) {
				const pieces = names.map((name) => {
					const piece = shapedPiece(tools, name);
					if (!piece) throw new Error(`Cannot ${step.op} ${name}`);
					return piece;
				});
				next = booleanSolid(kind, base, pieces);
			} else {
				for (const name of names) {
					const piece = shapedPiece(tools, name);
					if (!piece) throw new Error(`Cannot ${step.op} ${name}`);
					const cut = booleanSolid(kind, next, piece);
					if (next !== base) temps.push(next);
					next = cut;
				}
			}
		} catch (error) {
			for (const temp of temps) deleteShape(temp, new Set());
			throw error;
		}
		next = settle(next, step);
		tools.set(step.name, { kind: 'solid', op: step.op, piece: next, show: local, temps });
		if (!local) return next;
		hideOperand(tools, step.target);
		for (const name of names) hideOperand(tools, name);
		const shapes = shownSolids(tools);
		if (shapes.length <= 1) return shapes[0] || next;
		return compoundOf(shapes);
	}
	if (step.op === 'primitive') {
		const piece = placeShape(makePrimitive(step), step);
		tools.set(step.name, { kind: 'solid', op: 'primitive', piece, primitive: step, show: step.mode !== 'tool' });
		catalog.primitives.push(step);
		if (step.mode === 'tool') return solid || piece;
		if (solid && step.mode === 'fuse') {
			markJoined(tools);
			return booleanSolid('fuse', solid, piece);
		}
		if (solid) return compoundOf([solid, piece]);
		return piece;
	}
	throw new Error(`Unknown solid step ${step.op}`);
}

function emptyCatalog() {
	return { extrudes: [], circles: [], fillets: [], chamfers: [], revolves: [], sweeps: [], lofts: [], primitives: [] };
}

function localGC() {
	const cleaner = new Set<{ delete(): void }>();
	const keep = <T extends { delete(): void }>(value: T): T => {
		cleaner.add(value);
		return value;
	};
	const drop = () => {
		for (const item of cleaner) {
			try {
				item.delete();
			} catch {
				// A temp can already have been deleted by the shape that owned it.
			}
		}
		cleaner.clear();
	};
	return [keep, drop] as const;
}

const parts = new Map();
const shapes = new Map();
let made = 0;
const IDLE_MS = 5 * 60 * 1000;

function stepHash(step) {
	const text = JSON.stringify(step);
	let hash = 0x811c9dc5;
	for (let index = 0; index < text.length; index++) {
		hash ^= text.charCodeAt(index);
		hash = Math.imul(hash, 0x01000193);
	}
	return (hash >>> 0).toString(16);
}

function shapeKey(step) {
	const copy = { ...step, meshRev: 3 };
	delete copy.name;
	return stepHash(copy);
}

function stepNames(recipe) {
	return (recipe?.steps || []).map((step) => step.name || '');
}

/** A shared solid keeps the face names of whoever built it first. Hand this body its own names. */
function relabelMesh(mesh, from, to) {
	if (!mesh || !from || from.length !== to.length) return mesh;
	if (from.every((name, index) => name === to[index])) return mesh;
	const pairs = from
		.map((name, index) => [name, to[index]])
		.filter(([fromName, toName]) => fromName && toName && fromName !== toName);
	pairs.sort((left, right) => right[0].length - left[0].length);
	const rename = (id) => {
		if (!id) return id;
		for (const [fromName, toName] of pairs) {
			if (id === fromName || id.startsWith(`${fromName}.`)) return toName + id.slice(fromName.length);
		}
		return id;
	};
	return {
		...mesh,
		groups: (mesh.groups || []).map((group) => ({ ...group, id: rename(group.id) })),
		...(mesh.parts ? { parts: mesh.parts.map((part) => ({ ...part, id: rename(part.id) })) } : {}),
	};
}

const MESH_JOIN = 'join2';

function recipeKey(recipe) {
	return `${MESH_JOIN}.` + recipe.steps.map(shapeKey).join('.');
}

function userId(partId, bodyId) {
	return `${partId}\0${bodyId}`;
}

function releaseUser(partId, bodyId) {
	const part = parts.get(partId);
	const slot = part?.bodies.get(bodyId);
	if (!slot?.key) return;
	part.bodies.delete(bodyId);
	const shape = shapes.get(slot.key);
	if (!shape) return;
	shape.users.delete(userId(partId, bodyId));
	if (shape.users.size) return;
	disposeEntry(shape);
	shapes.delete(slot.key);
}

function disposeTail(previous, start, built) {
	const keep = new Set(built.steps.filter(Boolean));
	const seen = new Set(keep);
	for (let index = start; index < previous.steps.length; index++) deleteShape(previous.steps[index], seen);
	for (const tool of previous.tools.values()) {
		if ((tool.stepIndex ?? 0) >= start) deleteShape(tool.piece, seen);
	}
	deleteShape(previous.solid, seen);
}

function partOf(id) {
	let part = parts.get(id);
	if (!part) {
		part = { bodies: new Map(), used: 0 };
		parts.set(id, part);
	}
	part.used = Date.now();
	return part;
}

function deleteShape(shape, seen) {
	if (!shape || seen.has(shape)) return;
	seen.add(shape);
	try {
		shape.delete();
	} catch {
		// Already deleted. The cache must not keep a dangling wrapper.
	}
}

function disposeList(shapes) {
	const seen = new Set();
	for (const shape of shapes) deleteShape(shape, seen);
}

function disposeEntry(entry) {
	if (!entry) return;
	const seen = new Set();
	for (const shape of entry.steps || []) deleteShape(shape, seen);
	if (entry.tools) {
		for (const tool of entry.tools.values()) {
			deleteShape(tool.piece, seen);
			for (const temp of tool.temps || []) deleteShape(temp, seen);
		}
	}
	for (const temp of entry.temps || []) deleteShape(temp, seen);
	deleteShape(entry.solid, seen);
}

function prefixLength(previous, hashes, requested) {
	if (!previous?.catalogSnaps || !previous.tools) return 0;
	const cap = Math.min(previous.hashes.length, previous.steps.length, previous.catalogSnaps.length, hashes.length);
	let length = 0;
	while (length < cap && previous.hashes[length] === hashes[length] && previous.steps[length]) length += 1;
	if (Number.isFinite(requested)) length = Math.min(length, Math.max(0, requested));
	return length;
}

async function runSteps(recipe, start, previous) {
	return withTimingAsync('stepsMs', async () => {
		resetFits();
		const tools: ToolMap = new Map();
		const prefixShapes = new Set();
		if (previous && start > 0) {
			for (let index = 0; index < start; index++) {
				if (previous.steps[index]) prefixShapes.add(previous.steps[index]);
			}
			for (const [name, tool] of previous.tools) {
				if ((tool.stepIndex ?? 0) < start) tools.set(name, tool);
			}
			if (previous.tools.joined) tools.joined = true;
		}
		const catalog = previous && start > 0 ? structuredClone(previous.catalogSnaps[start - 1]) : emptyCatalog();
		let solid = previous && start > 0 ? previous.steps[start - 1] : null;
		const steps = previous && start > 0 ? previous.steps.slice(0, start) : [];
		const catalogSnaps = previous && start > 0 ? previous.catalogSnaps.slice(0, start) : [];
		const created = [];
		const ran = [];
		for (let index = start; index < recipe.steps.length; index++) {
			const known = new Set(tools.keys());
			try {
				solid = await applyStep(solid, recipe.steps[index], tools, catalog);
			} catch (error) {
				disposeList(created);
				const message = error instanceof Error ? error.message : String(error);
				throw new Error(`${recipe.steps[index].name}: ${message}`, { cause: error });
			}
			for (const [name, tool] of tools) {
				if (!known.has(name) || tool.stepIndex === undefined) tool.stepIndex = index;
				if (tool.piece && !prefixShapes.has(tool.piece)) created.push(tool.piece);
			}
			if (solid && !prefixShapes.has(solid)) created.push(solid);
			steps.push(solid);
			catalogSnaps.push(structuredClone(catalog));
			ran.push(recipe.steps[index].name);
		}
		if (!solid) {
			disposeList(created);
			const last = recipe.steps[recipe.steps.length - 1];
			throw new Error(last?.op === 'intersect' ? 'Intersect needs the parts to overlap' : 'The part has no solid');
		}
		return { hashes: recipe.steps.map(stepHash), steps, solid, catalog, catalogSnaps, tools, created, ran };
	});
}

function dropPart(partId) {
	const part = parts.get(partId);
	if (!part) return { bodies: [] };
	for (const bodyId of [...part.bodies.keys()]) releaseUser(partId, bodyId);
	parts.delete(partId);
	return { bodies: [] };
}

function clearPrimitiveCache() {
	for (const entry of primitiveCache.values()) {
		try {
			entry.solid?.delete?.();
		} catch {
			/* Cache entry may already be gone. */
		}
	}
	primitiveCache.clear();
}

function dropIdle(olderThan) {
	const cutoff = Number.isFinite(olderThan) ? olderThan : Date.now() - IDLE_MS;
	const dropped = [];
	for (const [id, part] of parts) {
		if (part.used <= cutoff) {
			dropPart(id);
			dropped.push(id);
		}
	}
	if (dropped.length && !parts.size) clearPrimitiveCache();
	return { bodies: [], dropped };
}

function touchPart(partId) {
	const part = parts.get(partId);
	if (part) part.used = Date.now();
	return { bodies: [] };
}

function heapBytes() {
	return oc.HEAP8 ? oc.HEAP8.length : 0;
}

function cacheStats() {
	let kept = 0;
	for (const shape of shapes.values()) if (shape.users.size) kept += 1;
	return { bodies: [], heap: heapBytes(), kept, made };
}

function threadMesh(catalog, step = undefined) {
	if (step?.shape === 'thread') return THREAD_MESH;
	if ((catalog?.primitives || []).some((item) => item.shape === 'thread')) return THREAD_MESH;
	return undefined;
}

function meshOf(solid, catalog, quality = undefined) {
	const linear = quality?.linear ?? 0.08;
	const angular = quality?.angular ?? 0.25;
	return withTiming('meshMs', () => meshOfTimed(solid, catalog, linear, angular));
}

/** Reads a meshed face as vertices and triangles. The viewport rebuilds normals itself. */
function faceTriangles(face, index0, register) {
	const location = register(new oc.TopLoc_Location_1());
	const triangulation = register(oc.BRep_Tool.Triangulation(face.wrapped, location, 0));
	if (!triangulation || triangulation.IsNull()) return null;
	const transform = register(location.Transformation());
	const tri = triangulation.get();
	const vertices = [];
	for (let index = 1; index <= tri.NbNodes(); index++) {
		const point = register(register(tri.Node(index)).Transformed(transform));
		vertices.push(point.X(), point.Y(), point.Z());
	}
	const trianglesIndexes = [];
	const backward = face.orientation === 'backward';
	for (let index = 1; index <= tri.NbTriangles(); index++) {
		const triangle = register(tri.Triangle(index));
		let a = triangle.Value(1);
		let b = triangle.Value(2);
		const c = triangle.Value(3);
		if (backward) {
			const swap = a;
			a = b;
			b = swap;
		}
		trianglesIndexes.push(a - 1 + index0, b - 1 + index0, c - 1 + index0);
	}
	return { vertices, trianglesIndexes };
}

function meshOfTimed(solid, catalog, linear, angular) {
	const [register, cleanup] = localGC();
	try {
		register(new oc.BRepMesh_IncrementalMesh_2(solid.wrapped, linear, false, angular, false));
		const positions = [];
		const indices = [];
		const groups = [];
		for (const face of solid.faces) {
			const tri = faceTriangles(face, positions.length / 3, register);
			if (!tri) continue;
			const start = indices.length;
			indices.push(...tri.trianglesIndexes);
			positions.push(...tri.vertices);
			const islands = planarIslands(positions, indices, start, tri.trianglesIndexes.length);
			if (islands.length > 1) {
				const rewritten = [];
				for (const island of islands) {
					for (const index of island) rewritten.push(indices[index], indices[index + 1], indices[index + 2]);
				}
				for (let index = 0; index < rewritten.length; index++) indices[start + index] = rewritten[index];
			}
			let offset = start;
			let joined = null;
			for (const island of islands) {
				const count = island.length * 3;
				const sample = sampleGroup(positions, indices, offset, count);
				const id = (sample ? labelFace(sample, catalog) : '') || soleName(catalog);
				if (joined && joined.id === id) joined.count += count;
				else {
					joined = { id, start: offset, count };
					groups.push(joined);
				}
				offset += count;
			}
		}
		return { positions, indices, groups };
	} finally {
		try {
			oc.BRepTools.Clean(solid.wrapped, true);
		} catch {
			// The cached solid stays. A later edit deletes it.
		}
		cleanup();
	}
}

function placeSolid(shape, placement) {
	const matrix = placementMatrix(placement || {});
	const identity = matrix[0] === 1 && matrix[5] === 1 && matrix[10] === 1
		&& !matrix[1] && !matrix[2] && !matrix[3] && !matrix[4] && !matrix[6] && !matrix[7] && !matrix[8] && !matrix[9] && !matrix[11];
	if (identity) return shape;
	const trsf = new oc.gp_Trsf_1();
	trsf.SetValues(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5], matrix[6], matrix[7], matrix[8], matrix[9], matrix[10], matrix[11]);
	const builder = new oc.BRepBuilderAPI_Transform_2(shape.wrapped, trsf, true);
	try {
		return cast(builder.Shape());
	} finally {
		builder.delete();
		trsf.delete();
	}
}

/** Cuts, fuses, or intersects a solid with one tool or several. Operands are set first so the result is built once. */
function booleanSolid(kind, a, b, timed = true) {
	const extras = Array.isArray(b) ? b : [b];
	const run = () => {
		const progress = new oc.Message_ProgressRange_1();
		const maker = kind === 'cut'
			? new oc.BRepAlgoAPI_Cut_1()
			: kind === 'intersect'
				? new oc.BRepAlgoAPI_Common_1()
				: new oc.BRepAlgoAPI_Fuse_1();
		const args = new oc.TopTools_ListOfShape_1();
		const tools = new oc.TopTools_ListOfShape_1();
		try {
			args.Append_1(a.wrapped);
			for (const extra of extras) tools.Append_1(extra.wrapped);
			maker.SetArguments(args);
			maker.SetTools(tools);
			maker.SetNonDestructive(true);
			maker.Build(progress);
			try {
				maker.SimplifyResult(true, true, 1e-3);
			} catch {
				// The boolean result is already built. Simplify is only a cleanup.
			}
			const shape = maker.Shape();
			if (shape.IsNull()) {
				if (kind === 'intersect') throw new Error('Intersect needs the parts to overlap');
				throw new Error('Open CASCADE could not build that solid');
			}
			return cast(shape);
		} catch (error) {
			if (error instanceof Error && error.message === 'Intersect needs the parts to overlap') throw error;
			if (kind === 'intersect') throw new Error('Intersect needs the parts to overlap', { cause: error });
			if (error instanceof Error) throw error;
			throw new Error('Open CASCADE could not build that solid', { cause: error });
		} finally {
			try { maker.delete(); } catch { /* The result is already copied. */ }
			try { progress.delete(); } catch { /* The progress range can already be gone. */ }
			try { args.delete(); } catch { /* The argument list can already be gone. */ }
			try { tools.delete(); } catch { /* The tool list can already be gone. */ }
		}
	};
	return timed ? withTiming('booleanMs', run) : run();
}

async function stepText(solid) {
	const [, cleanup] = localGC();
	try {
		return await quiet(() => solid.blobSTEP().text());
	} finally {
		cleanup();
	}
}

function soleName(catalog) {
	const busy = (catalog.extrudes?.length || 0) + (catalog.primitives?.length || 0) + (catalog.circles?.length || 0) + (catalog.fillets?.length || 0) + (catalog.chamfers?.length || 0);
	const shaped = [...(catalog.lofts || []), ...(catalog.sweeps || []), ...(catalog.revolves || [])];
	if (busy || shaped.length !== 1) return '';
	const name = String(shaped[0].name || '');
	if (!name) return '';
	return name.includes('.') ? name : `${name}.body`;
}

function namedPieces(built, recipe) {
	const pieces = [];
	const consumed = new Set();
	const trimmed = new Set();
	const trims = [];
	const slices = [];
	const cuts = [];
	const steps = recipe.steps || [];
	const byName = new Map<string, any>(steps.map((step) => [step.name, step]));
	// A later cut hides the earlier one. The earlier cut's own cubes and chamfer have to stay out of the mesh, or they fill the hollow back in.
	const swallow = (name) => {
		const step = byName.get(name);
		if (!step) return;
		const next = [];
		if (step.op === 'diff' || step.op === 'intersect' || step.op === 'merge') {
			next.push(step.target);
			const tools = Array.isArray(step.tools) && step.tools.length ? step.tools : [step.tool];
			next.push(...tools);
		} else if ((step.op === 'fillet' || step.op === 'chamfer' || step.op === 'shell' || step.op === 'slice') && step.owner) next.push(step.owner);
		for (const child of next) {
			if (!child || consumed.has(child)) continue;
			consumed.add(child);
			swallow(child);
		}
	};
	for (const step of steps) {
		if ((step.op === 'fillet' || step.op === 'chamfer') && step.owner && built.tools.get(step.name)?.trimmed) {
			trimmed.add(step.owner);
			trims.push(step);
		}
		if (step.op === 'slice' && built.tools.get(step.name)?.piece) slices.push(step);
		if (step.op !== 'diff' && step.op !== 'intersect' && step.op !== 'merge') continue;
		if (!step.target || !built.tools.get(step.name)?.show) continue;
		cuts.push(step);
		consumed.add(step.target);
		const names = Array.isArray(step.tools) && step.tools.length ? step.tools : [step.tool];
		for (const name of names) if (name) consumed.add(name);
	}
	for (const name of consumed) swallow(name);
	const sliceRoot = (step) => built.tools.get(step.name)?.owner || step.owner || '';
	const latestSlice = new Map();
	for (const step of slices) {
		const root = sliceRoot(step);
		if (root) trimmed.add(root);
		latestSlice.set(root, step);
	}
	const underSlice = new Set();
	for (const step of slices) {
		const root = sliceRoot(step);
		if (step.owner && step.owner !== root) underSlice.add(step.owner);
		if (latestSlice.get(root) !== step) underSlice.add(step.name);
	}
	for (const step of recipe.steps) {
		if (consumed.has(step.name) || trimmed.has(step.name)) continue;
		if (step.op === 'loft') {
			const solid = built.tools.get(step.name)?.piece || null;
			if (!solid) continue;
			const catalog = emptyCatalog();
			catalog.lofts.push(loftRecord(step));
			pieces.push({ name: step.name, solid, catalog, owned: false, step });
			continue;
		}
		if ((step.op !== 'primitive' && step.op !== 'extrude') || step.mode === 'tool') continue;
		const catalog = emptyCatalog();
		let solid;
		let owned = false;
		if (step.op === 'primitive' && step.shape === 'cube') {
			catalog.primitives.push(step);
			pieces.push({ name: step.name, solid: null, catalog, owned: false, step });
			continue;
		}
		if (step.op === 'primitive') {
			// Prefer the solid from runSteps so threads are not built a second time for meshing.
			solid = built.tools.get(step.name)?.piece || null;
			if (!solid) {
				solid = placeShape(makePrimitive(step), step);
				owned = true;
			}
			catalog.primitives.push(step);
		} else {
			solid = built.tools.get(step.name)?.piece || null;
			catalog.extrudes.push(...extrudeEntries(step, step.plane === 'XY' && step.frame ? step.frame.origin[2] : 0));
		}
		if (!solid) continue;
		pieces.push({ name: step.name, solid, catalog, owned, step });
	}
	for (const step of cuts) {
		if (trimmed.has(step.name)) continue;
		const solid = built.tools.get(step.name)?.piece;
		if (!solid) continue;
		pieces.push({ name: step.name, solid, catalog: emptyCatalog(), owned: false, step });
	}
	for (const step of trims) {
		if (consumed.has(step.name) || underSlice.has(step.name) || (step.owner && consumed.has(step.owner))) continue;
		const solid = built.tools.get(step.name)?.piece;
		if (!solid) continue;
		pieces.push({ name: step.name, solid, catalog: emptyCatalog(), owned: false, step });
	}
	for (const step of slices) {
		if (underSlice.has(step.name) || consumed.has(step.name)) continue;
		const solid = built.tools.get(step.name)?.piece;
		if (!solid) continue;
		pieces.push({ name: step.name, solid, catalog: emptyCatalog(), owned: false, step });
	}
	return pieces;
}

function meshCube(step) {
	const width = step.width ?? 20;
	const depth = step.depth ?? 20;
	const height = step.height ?? 20;
	const x = step.x || 0;
	const y = step.y || 0;
	const z = step.z || 0;
	const corner = (dx, dy, dz) => [x + dx, y + dy, z + dz];
	const points = [
		corner(0, 0, 0), corner(width, 0, 0), corner(width, depth, 0), corner(0, depth, 0),
		corner(0, 0, height), corner(width, 0, height), corner(width, depth, height), corner(0, depth, height),
	];
	const faces = [
		{ id: `${step.name}.side`, quad: [0, 1, 5, 4] },
		{ id: `${step.name}.side`, quad: [1, 2, 6, 5] },
		{ id: `${step.name}.side`, quad: [2, 3, 7, 6] },
		{ id: `${step.name}.side`, quad: [3, 0, 4, 7] },
		{ id: `${step.name}.start`, quad: [0, 3, 2, 1] },
		{ id: `${step.name}.end`, quad: [4, 5, 6, 7] },
	];
	const positions = [];
	const indices = [];
	const groups = [];
	for (const face of faces) {
		const start = indices.length;
		const base = positions.length / 3;
		for (const index of face.quad) positions.push(...points[index]);
		indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
		groups.push({ id: face.id, start, count: 6 });
	}
	return { positions, indices, groups };
}

/** Meshes each shown piece. A thread cut uses the coarser thread mesh, because the cut catalog is empty. */
function meshNamedPieces(pieces, recipe = undefined) {
	const positions = [];
	const indices = [];
	const groups = [];
	const threaded = (recipe?.steps || []).some((step) => step.shape === 'thread');
	for (const piece of pieces) {
		const known = threadMesh(piece.catalog, piece.step);
		const cut = piece.step?.op === 'diff' || piece.step?.op === 'intersect' || piece.step?.op === 'merge' || piece.step?.op === 'fillet' || piece.step?.op === 'chamfer' || piece.step?.op === 'shell' || piece.step?.op === 'slice';
		const mesh = piece.step?.shape === 'cube'
			? meshCube(piece.step)
			: meshOf(piece.solid, piece.catalog, known || (threaded && cut ? THREAD_MESH : undefined));
		const vertexBase = positions.length / 3;
		const indexBase = indices.length;
		positions.push(...mesh.positions);
		for (const index of mesh.indices) indices.push(index + vertexBase);
		if (piece.owned && piece.solid) {
			try {
				piece.solid.delete();
			} catch {
				// The fresh primitive was only needed for its triangles.
			}
		}
		const fallback = `${piece.name}.body`;
		if (!mesh.groups?.length) {
			groups.push({ id: fallback, start: indexBase, count: mesh.indices.length });
			continue;
		}
		for (const group of mesh.groups) {
			const id = group.id && String(group.id).startsWith(piece.name) ? group.id : fallback;
			groups.push({ id, start: group.start + indexBase, count: group.count });
		}
	}
	return { positions, indices, groups };
}

function groupSteps(steps) {
	const list = steps || [];
	const claimed = new Set();
	for (const step of list) for (const id of step.inputs || []) claimed.add(id);
	const roots = list.filter((step) => step.name && !claimed.has(step.name));
	if (roots.length <= 1) return [{ id: roots[0]?.name || list[list.length - 1]?.name || '', steps: list }];
	const subtree = (id, into) => {
		if (!id || into.has(id)) return;
		into.add(id);
		const step = list.find((item) => item.name === id);
		for (const child of step?.inputs || []) subtree(child, into);
	};
	return roots.map((root) => {
		const want = new Set();
		subtree(root.name, want);
		return { id: root.name, steps: list.filter((step) => want.has(step.name)) };
	});
}

function tagPart(mesh, id) {
	if (!mesh || !id) return mesh;
	return { ...mesh, parts: [{ id, start: 0, count: mesh.indices?.length || 0 }] };
}

function packParts(items) {
	const positions = [];
	const indices = [];
	const groups = [];
	const parts = [];
	for (const item of items) {
		const mesh = item.mesh;
		if (!mesh?.indices?.length) continue;
		const vertex = positions.length / 3;
		const start = indices.length;
		positions.push(...mesh.positions);
		for (const index of mesh.indices) indices.push(index + vertex);
		for (const group of mesh.groups || []) groups.push({ id: group.id, start: group.start + start, count: group.count });
		parts.push({ id: item.id, start, count: mesh.indices.length });
	}
	return { positions, indices, groups, parts };
}

function meshResult(built, recipe) {
	const steps = recipe?.steps || [];
	const split = !!(recipe && (recipe.apart || keepsApart(steps)));
	const cuts = steps.some((step) => (step.op === 'diff' || step.op === 'intersect') && step.target);
	if (split || cuts) {
		const pieces = namedPieces(built, recipe);
		const loneCut = pieces.length === 1 && (pieces[0].step?.op === 'diff' || pieces[0].step?.op === 'intersect');
		if ((split && pieces.length > 1) || loneCut) return meshNamedPieces(pieces, recipe);
	}
	const mesh = meshOf(built.solid, built.catalog, threadMesh(built.catalog));
	const root = steps[steps.length - 1];
	const owner = root?.owner;
	if ((root?.op === 'fillet' || root?.op === 'chamfer') && owner) {
		const groups = mesh.groups || [];
		const ids = new Set(groups.map((group) => String(group.id || '').split('.')[0]).filter(Boolean));
		const foreign = [...ids].some((id) => id !== owner && id !== root.name);
		if (!foreign && ids.has(owner)) {
			return {
				...mesh,
				groups: groups.map((group) => {
					const [feature, role] = String(group.id || '').split('.');
					if (feature && feature !== owner) return group;
					return { ...group, id: `${root.name}.${role || 'body'}` };
				}),
			};
		}
	}
	return mesh;
}

async function buildRecipe(recipe) {
	const groups = groupSteps(recipe?.steps);
	if (groups.length > 1) {
		const made = [];
		try {
			const items = [];
			for (const group of groups) {
				const built = await runSteps({ steps: group.steps }, 0, null);
				made.push(built);
				items.push({ id: group.id, mesh: meshResult(built, { steps: group.steps }) });
			}
			const mesh = packParts(items);
			const copies = made.map((item) => copySolid(item.solid));
			let compound = null;
			try {
				compound = compoundOf(copies);
				const step = await stepText(compound);
				return { ...mesh, step };
			} finally {
				disposeList([compound, ...copies]);
			}
		} finally {
			for (const built of made) disposeEntry(built);
		}
	}
	const built = await runSteps(recipe, 0, null);
	try {
		const mesh = tagPart(meshResult(built, recipe), groups[0].id);
		const step = await stepText(built.solid);
		return { ...mesh, step };
	} finally {
		disposeEntry(built);
	}
}

async function buildBodiesMessage(message) {
	const made = [];
	const extra = [];
	try {
		const entries = [];
		for (const recipe of message.recipes) {
			const groups = groupSteps(recipe.steps);
			const built = [];
			for (const group of groups) built.push({ id: group.id, steps: group.steps, built: await runSteps({ steps: group.steps }, 0, null) });
			for (const item of built) made.push(item.built);
			entries.push(built);
		}
		const bodies = entries.map((entry) => {
			if (message.meshBodies === false) return { positions: [], indices: [], groups: [] };
			if (entry.length === 1) return tagPart(meshResult(entry[0].built, { steps: entry[0].steps }), entry[0].id);
			return packParts(entry.map((item) => ({ id: item.id, mesh: meshResult(item.built, { steps: item.steps }) })));
		});
		const recipeSolids = entries.map((entry) => {
			if (entry.length === 1) return entry[0].built.solid;
			const copies = entry.map((item) => copySolid(item.built.solid));
			extra.push(...copies);
			const compound = compoundOf(copies);
			extra.push(compound);
			return compound;
		});
		if (!message.fuse && !message.cut) {
			let step = '';
			if (message.step && recipeSolids.length === 1) step = await stepText(recipeSolids[0]);
			return { bodies, step };
		}
		const placed = recipeSolids.map((solid, index) => placeSolid(solid, message.placements?.[index]));
		for (let index = 0; index < placed.length; index++) {
			if (placed[index] !== recipeSolids[index]) extra.push(placed[index]);
		}
		let shape = placed[0];
		const op = message.cut ? 'cut' : 'fuse';
		for (let index = 1; index < placed.length; index++) {
			const next = booleanSolid(op, shape, placed[index]);
			if (!recipeSolids.includes(shape) && shape !== placed[0]) extra.push(shape);
			shape = next;
		}
		if (!recipeSolids.includes(shape)) extra.push(shape);
		const fusedMesh = meshOf(shape, emptyCatalog());
		let step = '';
		if (message.step) step = await stepText(shape);
		let volume = 0;
		try {
			volume = measureVolume(shape);
		} catch {
			volume = 0;
		}
		return { bodies, step, fused: { ...fusedMesh, step, volume } };
	} finally {
		for (const built of made) disposeEntry(built);
		disposeList(extra);
	}
}

async function buildRooted(message, groups) {
	const part = partOf(message.part);
	const key = recipeKey(message.recipe);
	const slot = part.bodies.get(message.body);
	const existing = shapes.get(key);
	if (existing?.solid && slot?.key === key) {
		part.used = Date.now();
		let step = '';
		if (message.step) step = await stepText(existing.solid);
		const mesh = relabelMesh(existing.mesh, existing.names, stepNames(message.recipe));
		return { bodies: [mesh], step, asked: [], ran: [], fromStep: message.recipe.steps.length, heap: heapBytes(), reused: true, fitted: existing.fitted || [] };
	}
	const meshes = [];
	const solids = [];
	const asked = [];
	const ran = [];
	const fitted = [];
	for (const group of groups) {
		const recipe = { steps: group.steps };
		const built = await buildCached({ part: message.part, body: `${message.body}#${group.id}`, recipe, fromStep: 0, step: false });
		const shape = shapes.get(recipeKey(recipe));
		if (!shape?.solid) throw new Error('The part has no solid');
		solids.push(shape.solid);
		meshes.push({ id: group.id, mesh: built.bodies[0] });
		asked.push(...(built.asked || []));
		ran.push(...(built.ran || []));
		fitted.push(...(built.fitted || []));
	}
	const mesh = packParts(meshes);
	if (!mesh.indices?.length) throw new Error('The part has no solid');
	if (slot?.key && slot.key !== key) releaseUser(message.part, message.body);
	const copies = solids.map((solid) => copySolid(solid));
	const compound = compoundOf(copies);
	const id = userId(message.part, message.body);
	const previous = shapes.get(key);
	if (previous) {
		previous.users.delete(id);
		if (!previous.users.size) {
			disposeEntry(previous);
			shapes.delete(key);
		}
	}
	shapes.set(key, {
		hashes: message.recipe.steps.map(stepHash),
		names: stepNames(message.recipe),
		steps: [],
		solid: compound,
		catalog: emptyCatalog(),
		catalogSnaps: [],
		tools: new Map(),
		mesh,
		users: new Set([id]),
		temps: copies,
		fitted,
	});
	part.bodies.set(message.body, { key, hashes: message.recipe.steps.map(stepHash) });
	part.used = Date.now();
	let step = '';
	if (message.step) step = await stepText(compound);
	return { bodies: [mesh], step, asked, ran, fromStep: 0, heap: heapBytes(), fitted };
}

async function buildCached(message) {
	resetTimings();
	const started = nowMs();
	const part = partOf(message.part);
	const recipe = message.recipe;
	if (!recipe?.steps?.length) throw new Error('The part has no solid');
	const groups = groupSteps(recipe.steps);
	if (groups.length > 1) {
		const rooted = await buildRooted(message, groups);
		return { ...rooted, timings: takeTimings(started) };
	}
	const key = recipeKey(recipe);
	const id = userId(message.part, message.body);
	const current = part.bodies.get(message.body);
	const shared = shapes.get(key);
	if (shared && current?.key === key) {
		part.used = Date.now();
		let step = '';
		if (message.step) step = await stepText(shared.solid);
		const mesh = relabelMesh(shared.mesh, shared.names, stepNames(recipe));
		return { bodies: [mesh], step, asked: [message.body], ran: [], fromStep: recipe.steps.length, heap: heapBytes(), reused: true, timings: takeTimings(started), fitted: shared.fitted || [] };
	}
	if (shared) {
		if (current?.key) releaseUser(message.part, message.body);
		shared.users.add(id);
		const mesh = relabelMesh(shared.mesh, shared.names, stepNames(recipe));
		part.bodies.set(message.body, { key, hashes: shared.hashes, mesh });
		part.used = Date.now();
		let step = '';
		if (message.step) step = await stepText(shared.solid);
		return { bodies: [mesh], step, asked: [message.body], ran: [], fromStep: recipe.steps.length, heap: heapBytes(), reused: true, timings: takeTimings(started), fitted: shared.fitted || [] };
	}
	const previous = current?.key ? shapes.get(current.key) : null;
	const sole = !!(previous && previous.users.size === 1 && previous.users.has(id));
	const start = sole && String(current?.key || '').startsWith(`${MESH_JOIN}.`) ? prefixLength(previous, recipe.steps.map(stepHash), message.fromStep) : 0;
	made += 1;
	const built = await runSteps(recipe, start, start > 0 ? previous : null);
	try {
		const mesh = tagPart(meshResult(built, recipe), groups[0].id);
		if (!mesh.indices?.length) {
			const last = recipe.steps[recipe.steps.length - 1];
			throw new Error(last?.op === 'intersect' ? 'Intersect needs the parts to overlap' : 'The part has no solid');
		}
		let step = '';
		if (message.step) step = await stepText(built.solid);
		if (sole) {
			disposeTail(previous, start, built);
			shapes.delete(current.key);
			part.bodies.delete(message.body);
		} else if (current?.key) releaseUser(message.part, message.body);
		const fitted = takeFits();
		shapes.set(key, {
			hashes: built.hashes,
			names: stepNames(recipe),
			steps: built.steps,
			solid: built.solid,
			catalog: built.catalog,
			catalogSnaps: built.catalogSnaps,
			tools: built.tools,
			mesh,
			users: new Set([id]),
			fitted,
		});
		part.bodies.set(message.body, { key, hashes: built.hashes, mesh });
		return { bodies: [mesh], step, asked: [message.body], ran: built.ran, fromStep: start, heap: heapBytes(), timings: takeTimings(started), fitted };
	} catch (error) {
		disposeList(built.created);
		if (error instanceof Error) throw error;
		throw new Error('Open CASCADE could not build that solid', { cause: error });
	}
}

function meshCached(message) {
	const part = parts.get(message.part);
	const slot = part?.bodies.get(message.body);
	const shape = slot?.key ? shapes.get(slot.key) : null;
	if (!shape?.solid) throw new Error('That body is not cached');
	part.used = Date.now();
	return { bodies: [slot.mesh || shape.mesh], asked: [] };
}

async function solidsFor(message) {
	const part = partOf(message.part);
	const solids = [];
	const asked = [];
	for (const item of message.bodies || []) {
		const key = recipeKey(item.recipe);
		const shared = shapes.get(key);
		if (shared?.solid) {
			const slot = part.bodies.get(item.id);
			if (slot?.key && slot.key !== key) releaseUser(message.part, item.id);
			shared.users.add(userId(message.part, item.id));
			part.bodies.set(item.id, { key, hashes: shared.hashes });
			solids.push(shared.solid);
			continue;
		}
		await buildCached({ part: message.part, body: item.id, recipe: item.recipe, step: false });
		const shape = shapes.get(key);
		if (!shape?.solid) throw new Error('The part has no solid');
		solids.push(shape.solid);
		asked.push(item.id);
	}
	if (!solids.length) throw new Error('The part has no solid');
	return { solids, asked };
}

async function fuseCached(message) {
	const { solids, asked } = await solidsFor(message);
	const extra = [];
	const placed = solids.map((solid, index) => placeSolid(solid, message.placements?.[index]));
	for (let index = 0; index < placed.length; index++) {
		if (placed[index] !== solids[index]) extra.push(placed[index]);
	}
	let shape = placed[0];
	const op = message.cut ? 'cut' : 'fuse';
	for (let index = 1; index < placed.length; index++) {
		const next = booleanSolid(op, shape, placed[index]);
		if (!solids.includes(shape) && shape !== placed[0]) extra.push(shape);
		shape = next;
	}
	try {
		const fusedMesh = meshOf(shape, emptyCatalog());
		let step = '';
		if (message.step !== false) step = await stepText(shape);
		let volume = 0;
		try {
			volume = measureVolume(shape);
		} catch {
			volume = 0;
		}
		return { bodies: [], step, asked, fused: { ...fusedMesh, step, volume } };
	} finally {
		if (!solids.includes(shape)) extra.push(shape);
		disposeList(extra);
	}
}

async function compoundCached(message) {
	const { solids, asked } = await solidsFor(message);
	const copies = [];
	let compound = null;
	try {
		for (let index = 0; index < solids.length; index++) copies.push(copySolid(solids[index], message.placements?.[index]));
		compound = compoundOf(copies);
		const step = await stepText(compound);
		return { bodies: [], step, asked, solids: solids.length };
	} finally {
		disposeList([compound, ...copies]);
	}
}

function copySolid(shape, placement = undefined) {
	const matrix = placementMatrix(placement || {});
	const trsf = new oc.gp_Trsf_1();
	trsf.SetValues(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5], matrix[6], matrix[7], matrix[8], matrix[9], matrix[10], matrix[11]);
	const builder = new oc.BRepBuilderAPI_Transform_2(shape.wrapped, trsf, true);
	try {
		return cast(builder.Shape());
	} finally {
		builder.delete();
		trsf.delete();
	}
}

function compoundOf(shapes) {
	const Builder = oc.BRep_Builder || oc.TopoDS_Builder;
	const builder = new Builder();
	const compound = new oc.TopoDS_Compound();
	try {
		builder.MakeCompound(compound);
		for (const shape of shapes) builder.Add(compound, shape.wrapped);
		return cast(compound);
	} finally {
		builder.delete();
	}
}

async function quiet(run) {
	// Node prints the STEP report on stdout. The browser worker drops it in geometry.ts.
	const write = typeof process !== 'undefined' && process.stdout ? process.stdout.write : null;
	if (!write) return run();
	process.stdout.write = () => true;
	try {
		return await run();
	} finally {
		process.stdout.write = write;
	}
}


export async function handleGeometry(message) {
	if (message.type === 'build') return buildCached(message);
	if (message.type === 'mesh') return meshCached(message);
	if (message.type === 'fuse') return fuseCached(message);
	if (message.type === 'compound') return compoundCached(message);
	if (message.type === 'drop') return dropPart(message.part);
	if (message.type === 'idle') return dropIdle(message.olderThan);
	if (message.type === 'touch') return touchPart(message.part);
	if (message.type === 'stats') return cacheStats();
	if (message.recipes) return buildBodiesMessage(message);
	return buildRecipe(message.recipe);
}
