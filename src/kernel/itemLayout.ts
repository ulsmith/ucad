import {
	Parameters,
	SketchComboKind,
	SketchEntity,
	SketchFeature,
	SketchItem,
	SketchPoint,
	SketchShapeKind,
} from '@/types/model';
import { RebuildError } from '@/kernel/RebuildError';
import { loopArc, storedBias } from '@/kernel/arcBend';
import { curveSamples } from '@/kernel/curve';
import { textLetters } from '@/kernel/textOutline';

/**
 * Sketch items are the parts a sketch is made of: lines, curves, arcs, circles, rectangles, polygons, text, and
 * 2D merges, diffs and intersects of them. Each shape keeps its sizes as parameters named
 * `${sketch}.${item}.${field}`, and its points and entities are laid out from those parameters.
 * A curve keeps one parameter pair per handle, `x0` `y0` then `x1` `y1`, and the count on the item.
 * Text keeps the letters on the item, and x, y, and size as parameters. x and y are the left end of the baseline.
 */

import type { ShapeItem } from './itemShared';
import {
	fields,
	isCombo,
	itemKey,
	closedItem,
	readField,
	sidesOf,
	ownedBy,
	rotate,
	round,
} from './itemShared';
import { curveHandles, curveLengthOf } from './itemEdit';

export type LoopPoint = { x: number; y: number; sagitta?: number; bias?: number };

export type Region =
	| { loop: LoopPoint[] }
	| { circle: { x: number; y: number; radius: number } }
	| { op: SketchComboKind; target: Region; tools: Region[] };

/** Item sizes are kept to 0.01 mm, so ends closer than this count as joined. */
export const WELD = 0.02;

export function usesItems(sketch: SketchFeature): boolean {
	return Array.isArray(sketch.items);
}

export function itemFields(kind: SketchShapeKind, count = 2): string[] {
	if (kind === 'curve') return curveFieldNames(count);
	if (kind === 'text') return ['x', 'y', 'size'];
	return fields[kind];
}

export function curveFieldNames(count: number): string[] {
	const total = Math.min(32, Math.max(2, Math.round(count) || 2));
	const names: string[] = [];
	for (let index = 0; index < total; index++) names.push(`x${index}`, `y${index}`);
	return names;
}

/** Point ids that should move with this one: ends held by a coincident constraint. */
export function joinedPointIds(sketch: SketchFeature, pointId: string): string[] {
	const start = sketch.points.find((entry) => entry.id === pointId);
	if (!start) return [pointId];
	const ids = new Set<string>([pointId]);
	const queue = [pointId];
	while (queue.length) {
		const id = queue.pop() as string;
		for (const constraint of sketch.constraints) {
			if (constraint.type !== 'coincident' || constraint.at) continue;
			const other = constraint.a === id ? constraint.b : constraint.b === id ? constraint.a : '';
			if (!other || ids.has(other)) continue;
			ids.add(other);
			queue.push(other);
		}
	}
	return [...ids];
}

export function itemOwning(sketch: SketchFeature, geometryId: string): SketchItem | undefined {
	return (sketch.items || []).find((item) => !isCombo(item) && ownedBy(item.id, geometryId));
}

export function layoutItems(sketch: SketchFeature, parameters: Parameters): void {
	if (!usesItems(sketch)) return;
	const shapes = (sketch.items || []).filter((item): item is ShapeItem => !isCombo(item));
	const owned = (id: string) => shapes.some((item) => ownedBy(item.id, id));
	const pinned = new Set(sketch.points.filter((entry) => entry.fixed).map((entry) => entry.id));
	const points: SketchPoint[] = sketch.points.filter((entry) => !owned(entry.id));
	const entities: SketchEntity[] = sketch.entities.filter((entry) => !owned(entry.id));
	for (const item of shapes) {
		const made = shapeGeometry(sketch, item, parameters);
		points.push(...made.points.map((entry) => (pinned.has(entry.id) ? { ...entry, fixed: true } : entry)));
		entities.push(...made.entities);
	}
	sketch.points = points;
	sketch.entities = entities;
}

/** Rectangles and polygons keep their shape while the sketch solves. Lines, arcs and circles take part. */
export function rigidPointIds(sketch: SketchFeature): Set<string> {
	const ids = new Set<string>();
	for (const entry of sketch.points) {
		const owner = itemOwning(sketch, entry.id);
		if (owner && rigid(owner)) ids.add(entry.id);
	}
	return ids;
}

export function rigid(item: SketchItem): boolean {
	return item.kind === 'rectangle' || item.kind === 'polygon' || item.kind === 'text';
}

/** Writes solved line, arc and circle geometry back into their item sizes. */
export function syncItems(sketch: SketchFeature, parameters: Parameters): void {
	const at = new Map(sketch.points.map((entry) => [entry.id, entry]));
	const set = (item: SketchItem, field: string, value: number) => {
		parameters[itemKey(sketch, item.id, field)] = round(value, 4);
	};
	for (const item of sketch.items || []) {
		if (isCombo(item) || rigid(item)) continue;
		const entity = sketch.entities.find((entry) => entry.id === `${item.id}-e0`);
		if (!entity) continue;
		if (entity.type === 'curve') {
			entity.points.forEach((id, index) => {
				const handle = at.get(id);
				if (!handle) return;
				set(item, `x${index}`, handle.x);
				set(item, `y${index}`, handle.y);
			});
			continue;
		}
		if (entity.type === 'circle') {
			const centre = at.get(entity.center);
			if (!centre) continue;
			set(item, 'x', centre.x);
			set(item, 'y', centre.y);
			set(item, 'radius', entity.radius);
			continue;
		}
		const a = at.get(entity.a);
		const b = at.get(entity.b);
		if (!a || !b) continue;
		set(item, 'x1', a.x);
		set(item, 'y1', a.y);
		set(item, 'x2', b.x);
		set(item, 'y2', b.y);
		if (entity.type === 'arc') {
			set(item, 'bulge', entity.sagitta);
			set(item, 'bias', entity.bias || 0);
		}
	}
}

export function shapeGeometry(sketch: SketchFeature, item: ShapeItem, parameters: Parameters): { points: SketchPoint[]; entities: SketchEntity[] } {
	const read = (field: string) => readField(sketch, item.id, field, parameters);
	const pointId = (index: number) => `${item.id}-p${index}`;
	const entityId = (index: number) => `${item.id}-e${index}`;
	if (item.kind === 'line' || item.kind === 'arc') {
		const a = { id: pointId(0), x: read('x1'), y: read('y1') };
		const b = { id: pointId(1), x: read('x2'), y: read('y2') };
		if (Math.hypot(b.x - a.x, b.y - a.y) < 0.2) throw new RebuildError(`${item.id} is too short`);
		if (item.kind === 'line') return { points: [a, b], entities: [{ id: entityId(0), type: 'line', a: a.id, b: b.id }] };
		const bulge = read('bulge');
		const sagitta = Math.abs(bulge) < 0.05 ? (bulge < 0 ? -0.05 : 0.05) : bulge;
		const bias = storedBias(read('bias'));
		return { points: [a, b], entities: [{ id: entityId(0), type: 'arc', a: a.id, b: b.id, sagitta, ...(bias ? { bias } : {}) }] };
	}
	if (item.kind === 'curve') {
		const handles = curveHandles(sketch, item, parameters);
		if (curveLengthOf(handles) < 0.2) throw new RebuildError(`${item.id} is too short`);
		const points = handles.map((handle, index) => ({ id: pointId(index), x: handle.x, y: handle.y }));
		return {
			points,
			entities: [{ id: entityId(0), type: 'curve', a: points[0].id, b: points[points.length - 1].id, points: points.map((entry) => entry.id) }],
		};
	}
	if (item.kind === 'circle') {
		const radius = read('radius');
		if (!(radius > 0.05)) throw new RebuildError(`${item.id} needs a radius above zero`);
		return {
			points: [{ id: `${item.id}-c`, x: read('x'), y: read('y') }],
			entities: [{ id: entityId(0), type: 'circle', center: `${item.id}-c`, radius }],
		};
	}
	if (item.kind === 'text') return textGeometry(item, read('x'), read('y'), read('size'));
	const corners = item.kind === 'rectangle'
		? rectangleCorners(read('x'), read('y'), read('width'), read('height'), read('angle'))
		: polygonCorners(read('x'), read('y'), read('radius'), sidesOf(read('sides')), read('angle'));
	if (item.kind === 'rectangle' && (read('width') < 0.2 || read('height') < 0.2)) throw new RebuildError(`${item.id} is too small`);
	if (item.kind === 'polygon' && read('radius') < 0.1) throw new RebuildError(`${item.id} is too small`);
	const points = corners.map((corner, index) => ({ id: pointId(index), x: corner.x, y: corner.y }));
	const entities: SketchEntity[] = points.map((entry, index) => ({ id: entityId(index), type: 'line', a: entry.id, b: points[(index + 1) % points.length].id }));
	return { points, entities };
}

export function rectangleCorners(x: number, y: number, width: number, height: number, angle: number): { x: number; y: number }[] {
	const centre = { x, y };
	return [
		{ x: x - width / 2, y: y - height / 2 },
		{ x: x + width / 2, y: y - height / 2 },
		{ x: x + width / 2, y: y + height / 2 },
		{ x: x - width / 2, y: y + height / 2 },
	].map((corner) => rotate(corner, centre, angle));
}

export function polygonCorners(x: number, y: number, radius: number, sides: number, angle: number): { x: number; y: number }[] {
	return Array.from({ length: sides }, (_, index) => {
		const turn = ((angle + (360 * index) / sides) * Math.PI) / 180;
		return { x: x + Math.cos(turn) * radius, y: y + Math.sin(turn) * radius };
	});
}

/** The closed regions a sketch extrudes: closed items, merges, diffs and intersects, and loops of open lines and arcs. */
export function sketchRegions(sketch: SketchFeature, parameters: Parameters): Region[] {
	const items = sketch.items || [];
	const inside = new Set(items.flatMap((item) => (isCombo(item) ? [item.target, ...item.tools] : [])));
	const regions: Region[] = [];
	for (const item of items) {
		if (inside.has(item.id) || !closedItem(item)) continue;
		regions.push(itemRegion(sketch, item, parameters));
	}
	const closedOwned = (id: string) => {
		const owner = itemOwning(sketch, id);
		return !!owner && closedItem(owner);
	};
	const loose = sketch.entities.filter((entity) => !closedOwned(entity.id));
	for (const entity of loose) {
		if (entity.type !== 'circle') continue;
		const centre = sketch.points.find((entry) => entry.id === entity.center);
		if (centre) regions.push({ circle: { x: centre.x, y: centre.y, radius: entity.radius } });
	}
	regions.push(...openLoops(sketch, loose));
	return regions;
}

export function regionLoop(region: Region): LoopPoint[] {
	if ('loop' in region) return region.loop;
	if ('circle' in region) {
		const { x, y, radius } = region.circle;
		return Array.from({ length: 64 }, (_, index) => {
			const turn = (Math.PI * 2 * index) / 64;
			return { x: x + Math.cos(turn) * radius, y: y + Math.sin(turn) * radius };
		});
	}
	throw new RebuildError('A loft or revolve needs a plain closed shape, not a merge, diff or intersect');
}

export function itemRegion(sketch: SketchFeature, item: SketchItem, parameters: Parameters): Region {
	if (isCombo(item)) {
		const find = (id: string) => {
			const found = (sketch.items || []).find((entry) => entry.id === id);
			if (!found) throw new RebuildError(`Unknown sketch item ${id}`);
			return itemRegion(sketch, found, parameters);
		};
		return { op: item.kind, target: find(item.target), tools: item.tools.map(find) };
	}
	const read = (field: string) => readField(sketch, item.id, field, parameters);
	if (item.kind === 'circle') return { circle: { x: read('x'), y: read('y'), radius: read('radius') } };
	if (item.kind === 'text') return textRegion(read('x'), read('y'), read('size'), item.text);
	const corners = item.kind === 'rectangle'
		? rectangleCorners(read('x'), read('y'), read('width'), read('height'), read('angle'))
		: polygonCorners(read('x'), read('y'), read('radius'), sidesOf(read('sides')), read('angle'));
	return { loop: corners.map((corner) => ({ x: round(corner.x, 4), y: round(corner.y, 4) })) };
}

export function openLoops(sketch: SketchFeature, entities: SketchEntity[]): Region[] {
	const at = new Map(sketch.points.map((entry) => [entry.id, entry]));
	const nodes: { x: number; y: number; key: string }[] = [];
	const key = (id: string) => {
		const found = at.get(id);
		if (!found) return id;
		const near = nodes.find((node) => Math.hypot(node.x - found.x, node.y - found.y) < WELD);
		if (near) return near.key;
		const made = { x: found.x, y: found.y, key: `n${nodes.length}` };
		nodes.push(made);
		return made.key;
	};
	type Edge = { entity: Extract<SketchEntity, { a: string; b: string }>; from: string; to: string };
	const edges: Edge[] = [];
	for (const entity of entities) {
		if (entity.type !== 'line' && entity.type !== 'arc' && entity.type !== 'curve') continue;
		const from = key(entity.a);
		const to = key(entity.b);
		if (from !== to) edges.push({ entity, from, to });
	}
	const touching = new Map<string, Edge[]>();
	for (const edge of edges) {
		for (const end of [edge.from, edge.to]) touching.set(end, [...(touching.get(end) || []), edge]);
	}
	const used = new Set<Edge>();
	const regions: Region[] = [];
	for (const first of edges) {
		if (used.has(first)) continue;
		const loop: LoopPoint[] = [];
		const walked: Edge[] = [];
		let cursor = first.from;
		let edge: Edge | undefined = first;
		let closed = false;
		while (edge && !used.has(edge)) {
			const ends = touching.get(cursor) || [];
			if (ends.length !== 2) break;
			used.add(edge);
			walked.push(edge);
			const forward = edge.from === cursor;
			const next = forward ? edge.to : edge.from;
			const target = at.get(forward ? edge.entity.b : edge.entity.a);
			if (!loop.length) {
				const start = at.get(forward ? edge.entity.a : edge.entity.b);
				if (start) loop.push({ x: start.x, y: start.y });
			}
			if (target) {
				if (edge.entity.type === 'curve') {
					const fit = edge.entity.points.map((id) => at.get(id)).filter((item): item is SketchPoint => !!item);
					const samples = curveSamples(fit, 16);
					const ordered = forward ? samples : [...samples].reverse();
					for (const sample of ordered.slice(1)) loop.push({ x: sample.x, y: sample.y });
				} else if (edge.entity.type === 'arc') loop.push(loopArc(target, edge.entity.sagitta, edge.entity.bias, forward));
				else loop.push({ x: target.x, y: target.y });
			}
			cursor = next;
			if (cursor === first.from) {
				closed = (touching.get(cursor) || []).length === 2;
				break;
			}
			edge = (touching.get(cursor) || []).find((candidate) => !used.has(candidate));
		}
		if (!closed || walked.length < 2) continue;
		const last = loop[loop.length - 1];
		if (last.sagitta === undefined) loop.pop();
		regions.push({ loop });
	}
	return regions;
}

export function textGeometry(item: Extract<SketchItem, { kind: 'text' }>, x: number, y: number, size: number): { points: SketchPoint[]; entities: SketchEntity[] } {
	const letters = placedLetters(item.text, x, y, size);
	const points: SketchPoint[] = [];
	const entities: SketchEntity[] = [];
	for (const letter of letters) {
		for (const loop of [letter.outer, ...letter.holes]) {
			const start = points.length;
			loop.forEach((spot, index) => points.push({ id: `${item.id}-p${start + index}`, x: spot.x, y: spot.y }));
			loop.forEach((_, index) => entities.push({
				id: `${item.id}-e${entities.length}`,
				type: 'line',
				a: `${item.id}-p${start + index}`,
				b: `${item.id}-p${start + ((index + 1) % loop.length)}`,
			}));
		}
	}
	return { points, entities };
}

export function textRegion(x: number, y: number, size: number, letters: string): Region {
	const placed = placedLetters(letters, x, y, size);
	const pieces = placed.map((letter) => {
		const outer: Region = { loop: letter.outer };
		if (!letter.holes.length) return outer;
		return { op: 'diff' as const, target: outer, tools: letter.holes.map((hole) => ({ loop: hole })) };
	});
	if (pieces.length === 1) return pieces[0];
	return { op: 'merge', target: pieces[0], tools: pieces.slice(1) };
}

export function placedLetters(letters: string, x: number, y: number, size: number) {
	if (!(size >= 1)) throw new RebuildError('Text size has to be at least 1 mm');
	if (size > 500) throw new RebuildError('Text size has to be at most 500 mm');
	const placed = textLetters(letters, x, y, size);
	if (!placed.length) throw new RebuildError('Those letters have no outline');
	return placed;
}
