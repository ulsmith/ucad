import { draw, makeVertex, measureDistanceBetween, Plane, FaceFinder } from 'replicad';
import type { Point2D } from 'replicad';
import { oc, noteFits } from './geometryState';

import { point3, markJoined, shownSolids, shapedPiece, dropShape } from './geometryShared';
import { booleanSolid, compoundOf } from './geometryMesh';

/** Keeps a trim just inside the far side of the face. An exact fit is refused by the modeller. */
export function capAmount(wanted, room) {
	const asked = Number(wanted);

	if (!(asked > 0)) return asked;

	if (!Number.isFinite(room)) return asked;

	const cap = Math.round((room - 0.05) * 1000) / 1000;

	if (!(cap >= 0.05)) return Math.min(asked, 0.05);

	if (asked <= cap) return asked;

	return cap;
}

/** The widest round or chamfer this edge can take before it runs into another edge of the same face. */
export function edgeRoom(solid, edge) {
	let probe = null;
	try {
		const faces = solid.faces.filter((face) => face.edges.some((item) => item.isSame(edge)));
		const mid = edge.pointAt(0.5);
		probe = makeVertex([mid.x, mid.y, mid.z]);
		let limit = Infinity;
		for (const face of faces) {
			let across = Infinity;
			let beside = Infinity;
			const sides = sideRuns(face, edge);
			for (const run of sides) {
				if (run.width > 0.08 && run.width < beside) beside = run.width;
			}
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
				if (joined) continue;
				if (sides.some((run) => run.edges.some((item) => item.isSame(other)))) continue;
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
export function leavingRoom(edge, other) {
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

	return cornerRoom(edge, shared, far);
}

/** Perpendicular distance from this edge to a point reached from one of its corners. */
function cornerRoom(edge, shared, far) {
	const ends = edgeEnds(edge);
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

/** Straight runs that leave this edge, including a side split into collinear pieces. */
function sideRuns(face, edge) {
	const runs = [];
	for (const other of face.edges) {
		if (other.isSame(edge)) continue;
		if (edge.geomType === 'CIRCLE' && other.geomType === 'CIRCLE') {
			const left = circleSpec(edge);
			const right = circleSpec(other);
			if (left && right && sameCircle(left, right)) continue;
		}
		const width = leavingRoom(edge, other);
		if (!(width > 0.08)) continue;
		const chain = [other];
		let cursor = other;
		for (let guard = 0; guard < face.edges.length; guard++) {
			const next = straightNext(face, edge, chain, cursor);
			if (!next) break;
			chain.push(next);
			cursor = next;
		}
		const shared = sharedCorner(edge, other);
		const far = chainFar(chain, edge);
		const reach = shared && far ? cornerRoom(edge, shared, far) : width;
		runs.push({ edges: chain, width: reach > 0.08 ? reach : width });
	}
	return runs;
}

/** The next line on this face that keeps going straight from the end of the side. */
function straightNext(face, edge, chain, cursor) {

	if (cursor.geomType !== 'LINE') return null;

	const far = chainFar(chain, edge);

	if (!far) return null;

	for (const other of face.edges) {
		if (other.isSame(edge) || other.geomType !== 'LINE') continue;
		if (chain.some((item) => item.isSame(other))) continue;
		if (!edgeEnds(other).some((tip) => closePoint(tip, far))) continue;
		if (!sameRun(cursor, other)) continue;
		return other;
	}
	return null;
}

/** The corner where this side meets the edge being rounded. */
function sharedCorner(edge, other) {
	const ends = edgeEnds(edge);
	const tips = edgeEnds(other);
	return ends.find((end) => tips.some((tip) => closePoint(end, tip))) || null;
}

/** The far end of a side run, away from the edge being rounded. */
function chainFar(chain, edge) {
	const last = chain[chain.length - 1];
	const previous = chain.length > 1 ? chain[chain.length - 2] : edge;
	const ends = edgeEnds(last);
	const prev = edgeEnds(previous);
	return ends.find((end) => !prev.some((tip) => closePoint(end, tip))) || null;
}

/** True when two points sit on the same corner. */
function closePoint(left, right) {
	return Math.hypot(left[0] - right[0], left[1] - right[1], left[2] - right[2]) < 0.05;
}

/** True when two lines run the same way. */
function sameRun(left, right) {
	const a = edgeEnds(left);
	const b = edgeEnds(right);
	const dir = (ends) => {
		const step = [ends[1][0] - ends[0][0], ends[1][1] - ends[0][1], ends[1][2] - ends[0][2]];
		const span = Math.hypot(step[0], step[1], step[2]) || 1;
		return [step[0] / span, step[1] / span, step[2] / span];
	};
	const da = dir(a);
	const db = dir(b);
	return Math.abs(da[0] * db[0] + da[1] * db[1] + da[2] * db[2]) > 0.985;
}

/** True when the modeller refused the size, rather than losing the edge itself. */
export function sizeFailure(error) {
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
export function pickedEdges(solid, picks, label, cap = true) {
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
export function closedEdge(edge) {
	const ends = edgeEnds(edge);
	return Math.hypot(ends[0][0] - ends[1][0], ends[0][1] - ends[1][1], ends[0][2] - ends[1][2]) < 0.05;
}

/** The replicad size for one pick: one number, two radii, or two chamfer distances. */
export function trimConfig(solid, edge, pick, label, closed) {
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
export function pickSize(row) {
	return Math.max(Number(row.amount) || 0, Number(row.amount2) || 0);
}

/** Scales both sizes of a pick so a taper or a pair of chamfer faces keeps its proportion. */
export function scaledPick(row, size) {
	const from = pickSize(row);
	const scale = from > 0 ? size / from : 1;
	return {
		...row,
		amount: Math.round(Number(row.amount) * scale * 1000) / 1000,
		...(row.amount2 == null ? {} : { amount2: Math.round(Number(row.amount2) * scale * 1000) / 1000 }),
	};
}

/** Lowers one edge until the trim builds, leaving the other edges at their own sizes. */
export function relaxTrim(base, step, picks, label) {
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
export function scaleTrim(base, step, picks, label) {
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
export function circleRun(edges, seed) {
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

export function circleSpec(edge) {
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

export function sameCircle(a, b) {
	if (Math.abs(a.radius - b.radius) > 0.02) return false;
	if (Math.hypot(a.center[0] - b.center[0], a.center[1] - b.center[1], a.center[2] - b.center[2]) > 0.05) return false;
	const dot = Math.abs(a.axis[0] * b.axis[0] + a.axis[1] * b.axis[1] + a.axis[2] * b.axis[2]);
	return dot > 0.999;
}

export function edgeEnds(edge) {
	const start = edge.startPoint;
	const end = edge.endPoint;
	return [[start.x, start.y, start.z], [end.x, end.y, end.z]];
}

export function followsPick(edge, pick) {
	if (edge.geomType !== 'LINE') return false;
	const tangent = edge.tangentAt(0.5);
	const length = Math.hypot(tangent.x, tangent.y, tangent.z) || 1;
	const along = Math.hypot(pick.along[0], pick.along[1], pick.along[2]) || 1;
	return Math.abs((tangent.x * pick.along[0] + tangent.y * pick.along[1] + tangent.z * pick.along[2]) / (length * along)) > 0.98;
}

export function alignScore(edge, pick) {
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

/** Trims one solid when several sit side by side. A joined solid, including a merge, is trimmed whole. */
export function componentOf(value, index) {
	if (!value) return 0;
	if (typeof value.x === 'number') return index === 0 ? value.x : index === 1 ? value.y : value.z;
	return Number(value[index]) || 0;
}

export function faceOnOpening(face, point, normal) {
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

export function openingFinder(point, normal) {
	const finder = new FaceFinder();
	(finder as unknown as { filters: ((value: { element: unknown }) => boolean)[] }).filters.push(({ element }) => faceOnOpening(element, point, normal));
	return finder;
}

/** Degrees from start to end, turning counter-clockwise. A full turn is 360. */
export function wedgeSpan(start, end) {
	const raw = Number(end) - Number(start);
	if (!Number.isFinite(raw)) return 0;
	if (Math.abs(raw) >= 360) return 360;
	return ((raw % 360) + 360) % 360;
}

/** The solid a trim replaced, walked back to the part that is still shown. */
export function shownOwner(tools, name) {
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

export function axisFrame(axis) {
	if (axis === 'x') return { dir: [1, 0, 0], u: [0, 1, 0] };
	if (axis === 'y') return { dir: [0, 1, 0], u: [0, 0, 1] };
	return { dir: [0, 0, 1], u: [1, 0, 0] };
}

export function sectorDrawing(radius, startDeg, spanDeg) {
	const start = (startDeg * Math.PI) / 180;
	const span = (spanDeg * Math.PI) / 180;
	const steps = Math.max(2, Math.ceil(Math.abs(spanDeg) / 6));
	const at = (turn): Point2D => [Math.cos(turn) * radius, Math.sin(turn) * radius];
	let pen = draw([0, 0]).lineTo(at(start));
	for (let step = 1; step <= steps; step += 1) pen = pen.lineTo(at(start + (span * step) / steps));
	return pen.close();
}

/** A pie large enough to cut the solid. The pivot shifts the axis off the middle. */
export function wedgeCutter(solid, axis, start, span, pivot) {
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
export function applySlice(solid, step, tools) {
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
export function applyShell(solid, step, tools) {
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

export function applyTrim(solid, step, tools, label) {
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
