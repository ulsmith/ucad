import { makeBox, cast } from 'replicad';
import { oc } from './geometryState';

import { dropShape } from './geometryShared';
import { extrudePiece } from './geometryDraw';
import { booleanSolid } from './geometryMesh';

export function sheetFrame(step) {

	if (step.frame?.x && step.frame?.y && step.frame?.normal) return { origin: step.frame.origin || [0, 0, 0], x: step.frame.x, y: step.frame.y, normal: step.frame.normal };
	if (step.plane === 'YZ') return { origin: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], normal: [1, 0, 0] };
	if (step.plane === 'XZ') return { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], normal: [0, -1, 0] };
	return { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] };
}

export function bendPoint(frame, x, y, z) {
	const origin = frame.origin;
	return [
		origin[0] + frame.x[0] * x + frame.y[0] * y + frame.normal[0] * z,
		origin[1] + frame.x[1] * x + frame.y[1] * y + frame.normal[1] * z,
		origin[2] + frame.x[2] * x + frame.y[2] * y + frame.normal[2] * z,
	];
}

export function placeOnFrame(shape, frame) {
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

/** Folds the free side. A radius of 0.2 mm or more is a cylindrical bend around the inside face. */
export function foldOnce(solid, frame, bend, thickness) {
	const radius = Number(bend.radius) || 0;
	const angle = Number(bend.angle) || 0;
	if (!(radius >= 0.2) || Math.abs(angle) < 0.2) return sharpFold(solid, frame, bend, thickness);
	return radiusedFold(solid, frame, bend, thickness, radius, angle);
}

export function sharpFold(solid, frame, bend, thickness) {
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

export function radiusedFold(solid, frame, bend, thickness, radius, angle) {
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

export function curlStrip(strip, frame, at, thickness, radius, angle, allowance) {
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

export function clipSheet(solid, frame, minX, maxX, thickness) {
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

export function neutralPoint(frame, x, thickness) {
	return bendPoint(frame, x, 0, thickness * 0.5);
}

/** A point on the mid-thickness of the bend, `radians` around from the flat. */
export function arcNeutral(frame, at, thickness, radius, angle, radians) {
	const sign = angle >= 0 ? 1 : -1;
	const neutral = radius + thickness * 0.5;
	const centerZ = sign > 0 ? thickness + radius : -radius;
	const x = at + neutral * Math.sin(Math.abs(radians));
	const z = centerZ - sign * neutral * Math.cos(Math.abs(radians));
	return bendPoint(frame, x, 0, z);
}

export function sheetPiece(step) {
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
