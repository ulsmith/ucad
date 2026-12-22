import { draw, drawCircle } from 'replicad';
import type { Point, Sketch } from 'replicad';
import { loftBounds } from '@/kernel/labelFace';
import { arcControl, arcPath, uniformArc } from '@/kernel/arcBend';
export function point3(coords: number[]): Point {
	return [coords[0], coords[1], coords[2]];
}

/** replicad types a sketch plane as two classes. The shapes built here are one sketch. */
export function asSketch(value: object): Sketch {
	return value as Sketch;
}

export function drawTo(pen, from, point) {
	if (point.sagitta && !uniformArc(point.bias)) {
		const control = arcControl(from, point, point.sagitta, point.bias);
		return pen.quadraticBezierCurveTo([point.x, point.y], [control.x, control.y]);
	}
	if (point.sagitta) return pen.sagittaArcTo([point.x, point.y], point.sagitta);
	return pen.lineTo([point.x, point.y]);
}

export function drawLoop(loop) {
	let pen = draw([loop[0].x, loop[0].y]);
	for (let index = 1; index < loop.length; index++) pen = drawTo(pen, loop[index - 1], loop[index]);
	return pen.close();
}

export function circleProfile(circle) {
	let profile = drawCircle(circle.radius);
	if (circle.x || circle.y) profile = profile.translate(circle.x, circle.y);
	return profile;
}

export function regionDrawing(region) {
	if (region.loop) return drawLoop(region.loop);
	if (region.circle) return circleProfile(region.circle);
	return region.tools.reduce((drawing, tool) => {
		const other = regionDrawing(tool);
		if (region.op === 'merge') return drawing.fuse(other);
		if (region.op === 'diff') return drawing.cut(other);
		return drawing.intersect(other);
	}, regionDrawing(region.target));
}

export function regionLoops(region) {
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

export function flatShift(loop, step) {
	if (!loop || step.rx || step.ry || step.rz || !(step.x || step.y)) return loop;
	const x = step.x || 0;
	const y = step.y || 0;
	return loop.map((point) => ({ ...point, x: point.x + x, y: point.y + y }));
}

export function baseShift(base, step) {
	if (step.rx || step.ry || step.rz) return base;
	return (base || 0) + (step.z || 0);
}

export function shiftBox(box, step) {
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

export function extrudeEntries(step, base) {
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

export function worldLoop(loop, frame) {
	return flattenLoop(loop).map((point) => framePoint(frame, point));
}

export function flattenLoop(loop) {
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

export function framePoint(frame, point) {
	const origin = frame?.origin || [0, 0, 0];
	const x = frame?.x || [1, 0, 0];
	const y = frame?.y || [0, 1, 0];
	return {
		x: origin[0] + x[0] * point.x + y[0] * point.y,
		y: origin[1] + x[1] * point.x + y[1] * point.y,
		z: origin[2] + x[2] * point.x + y[2] * point.y,
	};
}

export function rotate(points, index) {
	return points.slice(index).concat(points.slice(0, index));
}

export function asVec(point) {
	return [point.x, point.y, point.z];
}

export function loftRecord(step) {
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

export function pointsBox(points) {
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

export function mergeBox(left, right) {
	return {
		minX: Math.min(left.minX, right.minX),
		minY: Math.min(left.minY, right.minY),
		minZ: Math.min(left.minZ, right.minZ),
		maxX: Math.max(left.maxX, right.maxX),
		maxY: Math.max(left.maxY, right.maxY),
		maxZ: Math.max(left.maxZ, right.maxZ),
	};
}

export function circleCutter(circle, height) {
	let profile = drawCircle(circle.radius);
	if (circle.x || circle.y) profile = profile.translate(circle.x, circle.y);
	return profile.sketchOnPlane('XY').extrude(height + 2).translateZ(-1);
}

export function placeShape(piece, step) {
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

export function markJoined(tools) {
	tools.joined = true;
}

export function shownSolids(tools) {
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

export function operandPiece(tool) {
	return tool?.piece || null;
}

/** The solid a later step should use. A round already applied to this part replaces the sharp shape. */
export function shapedPiece(tools, name) {
	if (!name) return null;
	let shaped = null;
	for (const tool of tools.values()) {
		if (tool.trimmed && tool.owner === name && tool.piece) shaped = tool.piece;
	}
	return shaped || operandPiece(tools.get(name));
}

export function dropShape(shape) {
	try {
		shape?.delete();
	} catch {
		// The solid was already released.
	}
}

export function emptyCatalog() {
	return { extrudes: [], circles: [], fillets: [], chamfers: [], revolves: [], sweeps: [], lofts: [], primitives: [] };
}

export function localGC() {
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

export function stepHash(step) {
	const text = JSON.stringify(step);
	let hash = 0x811c9dc5;
	for (let index = 0; index < text.length; index++) {
		hash ^= text.charCodeAt(index);
		hash = Math.imul(hash, 0x01000193);
	}
	return (hash >>> 0).toString(16);
}

export function shapeKey(step) {
	const copy = { ...step, meshRev: 3 };
	delete copy.name;
	return stepHash(copy);
}

export function deleteShape(shape, seen) {
	if (!shape || seen.has(shape)) return;
	seen.add(shape);
	try {
		shape.delete();
	} catch {
		// Already deleted. The cache must not keep a dangling wrapper.
	}
}
