import { CadDocument, Parameters, SketchComboKind, SketchConstraint, SketchEntity, SketchFeature, SketchItem, SketchPoint, SketchShapeKind } from '@/types/model';
import { RebuildError } from '@/kernel/RebuildError';
import { loopArc, storedBias } from '@/kernel/arcBend';
import { closestOnCurve, curveSamples } from '@/kernel/curve';
import { textLetters } from '@/kernel/textOutline';

/**
 * Sketch items are the parts a sketch is made of: lines, curves, arcs, circles, rectangles, polygons, text, and
 * 2D merges, diffs and intersects of them. Each shape keeps its sizes as parameters named
 * `${sketch}.${item}.${field}`, and its points and entities are laid out from those parameters.
 * A curve keeps one parameter pair per handle, `x0` `y0` then `x1` `y1`, and the count on the item.
 * Text keeps the letters on the item, and x, y, and size as parameters. x and y are the left end of the baseline.
 */

export type LoopPoint = { x: number; y: number; sagitta?: number; bias?: number };
export type Region =
	| { loop: LoopPoint[] }
	| { circle: { x: number; y: number; radius: number } }
	| { op: SketchComboKind; target: Region; tools: Region[] };

/** Item sizes are kept to 0.01 mm, so ends closer than this count as joined. */
export const WELD = 0.02;

type ShapeItem = Extract<SketchItem, { kind: SketchShapeKind }>;
type ComboItem = Extract<SketchItem, { kind: SketchComboKind }>;

const fields: Record<Exclude<SketchShapeKind, 'curve' | 'text'>, string[]> = {
	line: ['x1', 'y1', 'x2', 'y2'],
	arc: ['x1', 'y1', 'x2', 'y2', 'bulge', 'bias'],
	circle: ['x', 'y', 'radius'],
	rectangle: ['x', 'y', 'width', 'height', 'angle'],
	polygon: ['x', 'y', 'radius', 'sides', 'angle'],
};

const prefixes: Record<SketchItem['kind'], string> = {
	line: 'line',
	curve: 'curve',
	arc: 'arc',
	circle: 'circle',
	rectangle: 'rect',
	polygon: 'polygon',
	text: 'text',
	merge: 'merge',
	diff: 'diff',
	intersect: 'intersect',
};

export function usesItems(sketch: SketchFeature): boolean {
	return Array.isArray(sketch.items);
}

export function isCombo(item: SketchItem | undefined): item is ComboItem {
	return !!item && (item.kind === 'merge' || item.kind === 'diff' || item.kind === 'intersect');
}

export function itemKey(sketch: SketchFeature, itemId: string, field: string): string {
	return `${sketch.id}.${itemId}.${field}`;
}

export function itemFields(kind: SketchShapeKind, count = 2): string[] {
	if (kind === 'curve') return curveFieldNames(count);
	if (kind === 'text') return ['x', 'y', 'size'];
	return fields[kind];
}

function curveFieldNames(count: number): string[] {
	const total = Math.min(32, Math.max(2, Math.round(count) || 2));
	const names: string[] = [];
	for (let index = 0; index < total; index++) names.push(`x${index}`, `y${index}`);
	return names;
}

/** Draws into a sketch that predates items. A plate recipe sketch keeps its old behaviour. */
export function adoptItems(document: CadDocument, sketch: SketchFeature): boolean {
	if (usesItems(sketch)) return true;
	const recipe = sketch.profiles.some((profile) => profile.role === 'hole')
		|| document.features.some((feature) => (feature.type === 'cut' && feature.sketch === sketch.id) || (feature.type === 'hole' && sketch.entities.some((entity) => entity.id === feature.profile)));
	if (recipe) return false;
	sketch.items = [];
	itemizeLoose(document, sketch);
	return true;
}

export function addShape(document: CadDocument, sketch: SketchFeature, kind: SketchShapeKind, values: Record<string, number>, places = 2): ShapeItem {
	const id = nextItemId(sketch, kind);
	if (kind === 'curve') return addCurve(document, sketch, id, values, places);
	if (kind === 'text') throw new RebuildError('Text needs letters');
	const item: ShapeItem = { id, kind };
	for (const field of fields[kind]) {
		const value = Number(values[field] ?? defaultValue(field));
		document.parameters[itemKey(sketch, id, field)] = round(value, field === 'sides' ? 0 : places);
	}
	sketch.items = [...(sketch.items || []), item];
	layoutItems(sketch, document.parameters);
	joinItemEnds(sketch, item.id);
	return item;
}

function addCurve(document: CadDocument, sketch: SketchFeature, id: string, values: Record<string, number>, places: number): ShapeItem {
	const count = Math.round(Number(values.count));
	if (!(count >= 2 && count <= 32)) throw new RebuildError('A curve needs a start and an end');
	const handles: { x: number; y: number }[] = [];
	for (let index = 0; index < count; index++) {
		const x = Number(values[`x${index}`]);
		const y = Number(values[`y${index}`]);
		if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RebuildError('A curve needs points');
		handles.push({ x, y });
	}
	if (curveLengthOf(handles) < 0.2) throw new RebuildError('Curve is too short');
	const item: ShapeItem = { id, kind: 'curve', count };
	for (let index = 0; index < count; index++) {
		document.parameters[itemKey(sketch, id, `x${index}`)] = round(handles[index].x, places);
		document.parameters[itemKey(sketch, id, `y${index}`)] = round(handles[index].y, places);
	}
	sketch.items = [...(sketch.items || []), item];
	layoutItems(sketch, document.parameters);
	joinItemEnds(sketch, item.id);
	return item;
}

/** Places a line of text. The anchor is the left end of the baseline, and size is the body height in millimetres. */
export function addText(document: CadDocument, sketch: SketchFeature, letters: string, x: number, y: number, size: number): SketchItem {
	const words = cleanLetters(letters);
	if (!(size >= 1)) throw new RebuildError('Text size has to be at least 1 mm');
	if (size > 500) throw new RebuildError('Text size has to be at most 500 mm');
	const item: SketchItem = { id: nextItemId(sketch, 'text'), kind: 'text', text: words };
	document.parameters[itemKey(sketch, item.id, 'x')] = round(x);
	document.parameters[itemKey(sketch, item.id, 'y')] = round(y);
	document.parameters[itemKey(sketch, item.id, 'size')] = round(size);
	sketch.items = [...(sketch.items || []), item];
	layoutItems(sketch, document.parameters);
	joinItemEnds(sketch, item.id);
	return item;
}

/** Replaces the letters on a text item and lays the outlines out again. */
export function setText(document: CadDocument, sketch: SketchFeature, itemId: string, letters: string): void {
	const item = (sketch.items || []).find((entry) => entry.id === itemId);
	if (!item || item.kind !== 'text') throw new RebuildError(`${itemId} is not text`);
	item.text = cleanLetters(letters);
	layoutItems(sketch, document.parameters);
}

function cleanLetters(letters: string): string {
	const trimmed = String(letters || '').replace(/\s+/g, ' ').trim();
	if (!trimmed) throw new RebuildError('Text needs letters');
	if (trimmed.length > 64) throw new RebuildError('Text can be up to 64 letters');
	return trimmed;
}

/** Drops a new handle on a curve, on the line, so the shape stays put until that handle is dragged. */
export function insertCurvePoint(document: CadDocument, sketch: SketchFeature, spot: { item: string; x: number; y: number }): void {
	const item = (sketch.items || []).find((entry) => entry.id === spot.item);
	if (!item || item.kind !== 'curve') throw new RebuildError('Click a curve to add a handle');
	if (item.count >= 32) throw new RebuildError('This curve already has 32 handles');
	const handles = curveHandles(sketch, item, document.parameters);
	const nearest = closestOnCurve(handles, spot.x, spot.y);
	if (!nearest || nearest.distance > 2) throw new RebuildError('Click the curve to add a handle');
	if (nearest.near < 0.35) throw new RebuildError('That spot already has a handle');
	const index = nearest.after + 1;
	if (index < 1 || index > item.count - 1) throw new RebuildError('Click the curve to add a handle');
	const set = (field: string, value: number) => { document.parameters[itemKey(sketch, item.id, field)] = round(value); };
	const read = (field: string) => readField(sketch, item.id, field, document.parameters);
	for (let cursor = item.count - 1; cursor >= index; cursor--) {
		set(`x${cursor + 1}`, read(`x${cursor}`));
		set(`y${cursor + 1}`, read(`y${cursor}`));
	}
	set(`x${index}`, nearest.x);
	set(`y${index}`, nearest.y);
	item.count += 1;
	layoutItems(sketch, document.parameters);
}

function curveHandles(sketch: SketchFeature, item: Extract<SketchItem, { kind: 'curve' }>, parameters: Parameters): { x: number; y: number }[] {
	return Array.from({ length: item.count }, (_, index) => ({
		x: readField(sketch, item.id, `x${index}`, parameters),
		y: readField(sketch, item.id, `y${index}`, parameters),
	}));
}

function curveLengthOf(points: { x: number; y: number }[]): number {
	let length = 0;
	for (let index = 1; index < points.length; index++) length += Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y);
	return length;
}

export function removeItem(document: CadDocument, sketch: SketchFeature, itemId: string): void {
	const items = sketch.items || [];
	const item = items.find((entry) => entry.id === itemId);
	if (!item) throw new RebuildError(`Unknown sketch item ${itemId}`);
	const doomed = new Set<string>();
	const collect = (id: string) => {
		if (doomed.has(id)) return;
		doomed.add(id);
		const found = items.find((entry) => entry.id === id);
		if (isCombo(found)) [found.target, ...found.tools].forEach(collect);
	};
	collect(itemId);
	const remaining = items.filter((entry) => !doomed.has(entry.id)).map((entry) => {
		if (!isCombo(entry)) return entry;
		return { ...entry, tools: entry.tools.filter((tool) => !doomed.has(tool)) };
	});
	sketch.items = dissolveEmpty(remaining, doomed);
	sketch.constraints = sketch.constraints.filter((constraint) => !Object.values(constraint).some((value) => typeof value === 'string' && [...doomed].some((id) => ownedBy(id, value))));
	for (const id of doomed) dropGeometry(sketch, id);
	for (const key of Object.keys(document.parameters)) {
		if ([...doomed].some((id) => key.startsWith(`${sketch.id}.${id}.`))) delete document.parameters[key];
	}
	layoutItems(sketch, document.parameters);
}

function dissolveEmpty(items: SketchItem[], doomed: Set<string>): SketchItem[] {
	return items.filter((entry) => !isCombo(entry) || (!doomed.has(entry.target) && entry.tools.length > 0));
}

export function combineItems(sketch: SketchFeature, kind: SketchComboKind, target: string, tools: string[]): ComboItem {
	const items = sketch.items || [];
	const ids = [target, ...tools];
	if (new Set(ids).size !== ids.length) throw new RebuildError('Pick different sketch items');
	const used = new Set(items.flatMap((entry) => (isCombo(entry) ? [entry.target, ...entry.tools] : [])));
	for (const id of ids) {
		const item = items.find((entry) => entry.id === id);
		if (!item) throw new RebuildError(`Unknown sketch item ${id}`);
		if (!closedItem(item)) throw new RebuildError(`${id} is not a closed shape. Merge, diff and intersect need closed shapes`);
		if (used.has(id)) throw new RebuildError(`${id} is already inside another merge, diff or intersect`);
	}
	const combo: ComboItem = { id: nextItemId(sketch, kind), kind, target, tools };
	sketch.items = [...items, combo];
	return combo;
}

/** Moves a top-level sketch item before another, or to the end when `before` is empty. */
export function orderItem(sketch: SketchFeature, itemId: string, before: string): void {
	const items = sketch.items || [];
	const nested = new Set(items.flatMap((item) => (isCombo(item) ? [item.target, ...item.tools] : [])));
	if (!items.some((item) => item.id === itemId)) throw new RebuildError('Sketch item not found');
	if (nested.has(itemId)) throw new RebuildError('A shape inside a merge, diff or intersect stays with that shape');

	if (before === itemId) return;
	if (before && (!items.some((item) => item.id === before) || nested.has(before))) throw new RebuildError('Drop onto another shape in this sketch');
	const moving = items.find((item) => item.id === itemId);
	if (!moving) throw new RebuildError('Sketch item not found');
	const rest = items.filter((item) => item.id !== itemId);
	const index = before ? rest.findIndex((item) => item.id === before) : rest.length;
	if (index < 0) throw new RebuildError('Drop onto another shape in this sketch');
	rest.splice(index, 0, moving);
	sketch.items = rest;
}

export function turnItem(document: CadDocument, sketch: SketchFeature, itemId: string, angle: number): void {
	const item = (sketch.items || []).find((entry) => entry.id === itemId);
	if (!item) throw new RebuildError(`Unknown sketch item ${itemId}`);
	if (!Number.isFinite(angle)) throw new RebuildError('Turn needs an angle');
	const pivot = itemCentre(sketch, item, document.parameters);
	rotateAbout(document, sketch, item, pivot, angle);
	layoutItems(sketch, document.parameters);
}

function rotateAbout(document: CadDocument, sketch: SketchFeature, item: SketchItem, pivot: { x: number; y: number }, angle: number): void {
	const parameters = document.parameters;
	const set = (field: string, value: number) => { parameters[itemKey(sketch, item.id, field)] = round(value); };
	const read = (field: string) => readField(sketch, item.id, field, parameters);
	const spin = (x: number, y: number) => rotate({ x, y }, pivot, angle);
	if (isCombo(item)) {
		for (const id of [item.target, ...item.tools]) {
			const operand = (sketch.items || []).find((entry) => entry.id === id);
			if (operand) rotateAbout(document, sketch, operand, pivot, angle);
		}
		return;
	}
	if (item.kind === 'line' || item.kind === 'arc') {
		const start = spin(read('x1'), read('y1'));
		const end = spin(read('x2'), read('y2'));
		set('x1', start.x);
		set('y1', start.y);
		set('x2', end.x);
		set('y2', end.y);
		return;
	}
	if (item.kind === 'curve') {
		for (let index = 0; index < item.count; index++) {
			const spun = spin(read(`x${index}`), read(`y${index}`));
			set(`x${index}`, spun.x);
			set(`y${index}`, spun.y);
		}
		return;
	}
	const centre = spin(read('x'), read('y'));
	set('x', centre.x);
	set('y', centre.y);
	if (item.kind === 'rectangle' || item.kind === 'polygon') set('angle', normalAngle(read('angle') + angle));
}

/** Point ids that should move with this one: coincident partners, and ends already sitting on the same spot. */
export function joinedPointIds(sketch: SketchFeature, pointId: string): string[] {
	const start = sketch.points.find((entry) => entry.id === pointId);
	if (!start) return [pointId];
	const owner = itemOwning(sketch, pointId)?.id || '';
	const ids = new Set<string>([pointId]);
	const queue = [pointId];
	while (queue.length) {
		const id = queue.pop() as string;
		const here = sketch.points.find((entry) => entry.id === id);
		for (const constraint of sketch.constraints) {
			if (constraint.type !== 'coincident' || constraint.at) continue;
			const other = constraint.a === id ? constraint.b : constraint.b === id ? constraint.a : '';
			if (!other || ids.has(other)) continue;
			ids.add(other);
			queue.push(other);
		}
		if (!here) continue;
		for (const point of sketch.points) {
			if (ids.has(point.id)) continue;
			if (owner && itemOwning(sketch, point.id)?.id === owner) continue;
			if (Math.hypot(point.x - here.x, point.y - here.y) > 0.5) continue;
			ids.add(point.id);
			queue.push(point.id);
		}
	}
	return [...ids];
}

/** Ties a new item's ends to any other point already at that spot. */
function joinItemEnds(sketch: SketchFeature, itemId: string): void {
	const own = sketch.points.filter((point) => ownedBy(itemId, point.id));
	for (const point of own) {
		for (const other of sketch.points) {
			if (other.id === point.id || ownedBy(itemId, other.id)) continue;
			if (Math.hypot(other.x - point.x, other.y - point.y) > 0.5) continue;
			if (sketch.constraints.some((constraint) => constraint.type === 'coincident' && ((constraint.a === point.id && constraint.b === other.id) || (constraint.a === other.id && constraint.b === point.id)))) continue;
			sketch.constraints.push({ id: nextConstraintId(sketch), type: 'coincident', a: point.id, b: other.id });
		}
	}
}

/** Moves the point an item owns. Lines and arcs move that end, circles move, rectangles resize, polygons follow the corner. */
export function dragItemPoint(document: CadDocument, sketch: SketchFeature, pointId: string, x: number, y: number): boolean {
	const item = itemOwning(sketch, pointId);
	if (!item || isCombo(item)) return false;
	const parameters = document.parameters;
	const set = (field: string, value: number) => { parameters[itemKey(sketch, item.id, field)] = round(value); };
	const read = (field: string) => readField(sketch, item.id, field, parameters);
	if (item.kind === 'line' || item.kind === 'arc') {
		const end = pointId.endsWith('-p0') ? '1' : '2';
		set(`x${end}`, x);
		set(`y${end}`, y);
	} else if (item.kind === 'curve') {
		const index = Number(pointId.slice(pointId.lastIndexOf('-p') + 2));
		if (!Number.isInteger(index) || index < 0 || index >= item.count) throw new RebuildError('That point is not on the curve');
		set(`x${index}`, x);
		set(`y${index}`, y);
	} else if (item.kind === 'circle') {
		set('x', x);
		set('y', y);
	} else if (item.kind === 'text') {
		const current = sketch.points.find((entry) => entry.id === pointId);
		if (!current) return false;
		set('x', read('x') + (x - current.x));
		set('y', read('y') + (y - current.y));
	} else if (item.kind === 'rectangle') {
		const index = Number(pointId.slice(pointId.lastIndexOf('-p') + 2));
		const corners = rectangleCorners(read('x'), read('y'), read('width'), read('height'), read('angle'));
		const opposite = corners[(index + 2) % 4];
		const local = rotate({ x, y }, opposite, -read('angle'));
		const width = Math.abs(local.x - opposite.x);
		const height = Math.abs(local.y - opposite.y);
		if (width < 0.2 || height < 0.2) throw new RebuildError('Rectangle is too small');
		const centre = rotate({ x: (local.x + opposite.x) / 2, y: (local.y + opposite.y) / 2 }, opposite, read('angle'));
		set('x', centre.x);
		set('y', centre.y);
		set('width', width);
		set('height', height);
	} else {
		const index = Number(pointId.slice(pointId.lastIndexOf('-p') + 2));
		const sides = sidesOf(read('sides'));
		const radius = Math.hypot(x - read('x'), y - read('y'));
		if (radius < 0.1) throw new RebuildError('Polygon is too small');
		set('radius', radius);
		set('angle', normalAngle((Math.atan2(y - read('y'), x - read('x')) * 180) / Math.PI - (360 * index) / sides));
	}
	layoutItems(sketch, parameters);
	return true;
}

/** Moves whole items when every shifted point belongs to items. */
export function shiftItems(document: CadDocument, sketch: SketchFeature, points: { id: string; x: number; y: number }[]): boolean {
	const owners = points.map((entry) => itemOwning(sketch, entry.id));
	if (!owners.length || owners.some((owner) => !owner)) return false;
	const first = points[0];
	const before = sketch.points.find((entry) => entry.id === first.id);
	if (!before) return false;
	const dx = first.x - before.x;
	const dy = first.y - before.y;
	for (const item of new Map(owners.map((owner) => [owner!.id, owner!])).values()) moveItem(document, sketch, item, dx, dy);
	layoutItems(sketch, document.parameters);
	return true;
}

function moveItem(document: CadDocument, sketch: SketchFeature, item: SketchItem, dx: number, dy: number): void {
	const parameters = document.parameters;
	const shift = (field: string, by: number) => {
		const key = itemKey(sketch, item.id, field);
		parameters[key] = round(readField(sketch, item.id, field, parameters) + by);
	};
	if (isCombo(item)) return;
	if (item.kind === 'line' || item.kind === 'arc') {
		shift('x1', dx);
		shift('y1', dy);
		shift('x2', dx);
		shift('y2', dy);
		return;
	}
	if (item.kind === 'curve') {
		for (let index = 0; index < item.count; index++) {
			shift(`x${index}`, dx);
			shift(`y${index}`, dy);
		}
		return;
	}
	shift('x', dx);
	shift('y', dy);
}

/** Leaves an item's points and entities as plain sketch geometry, so trim can cut them. */
export function releaseItem(document: CadDocument, sketch: SketchFeature, itemId: string): void {
	const items = sketch.items || [];
	if (items.some((entry) => isCombo(entry) && (entry.target === itemId || entry.tools.includes(itemId)))) {
		throw new RebuildError(`${itemId} is inside a merge, diff or intersect. Take it out before trimming`);
	}
	sketch.items = items.filter((entry) => entry.id !== itemId);
	for (const key of Object.keys(document.parameters)) {
		if (key.startsWith(`${sketch.id}.${itemId}.`)) delete document.parameters[key];
	}
}

/**
 * Turns loose lines, arcs and circles into items of their own. Constraints follow the geometry to
 * its new ids, and ends that shared a point stay joined by a coincident constraint.
 */
export function itemizeLoose(document: CadDocument, sketch: SketchFeature): void {
	const at = new Map(sketch.points.map((entry) => [entry.id, entry]));
	const loose = sketch.entities.filter((entity) => !itemOwning(sketch, entity.id));
	const renamed = new Map<string, string>();
	const ends = new Map<string, string[]>();
	const note = (point: string, made: string) => {
		ends.set(point, [...(ends.get(point) || []), made]);
		if (!renamed.has(point) && point !== 'origin') renamed.set(point, made);
	};
	const dropped = new Set<string>();
	for (const entity of loose) {
		sketch.entities = sketch.entities.filter((entry) => entry.id !== entity.id);
		if (entity.type === 'circle') {
			const centre = at.get(entity.center);
			if (!centre) continue;
			const made = addShape(document, sketch, 'circle', { x: centre.x, y: centre.y, radius: entity.radius }, 4);
			renamed.set(entity.id, `${made.id}-e0`);
			note(entity.center, `${made.id}-c`);
			continue;
		}
		if (entity.type === 'curve') {
			const fit = entity.points.map((id) => at.get(id)).filter((item): item is SketchPoint => !!item);
			if (fit.length < 2) {
				dropped.add(entity.id);
				continue;
			}
			const values: Record<string, number> = { count: fit.length };
			fit.forEach((handle, index) => {
				values[`x${index}`] = handle.x;
				values[`y${index}`] = handle.y;
			});
			const made = addShape(document, sketch, 'curve', values, 4);
			renamed.set(entity.id, `${made.id}-e0`);
			entity.points.forEach((id, index) => note(id, `${made.id}-p${index}`));
			continue;
		}
		const a = at.get(entity.a);
		const b = at.get(entity.b);
		if (!a || !b || Math.hypot(b.x - a.x, b.y - a.y) < 0.2) {
			dropped.add(entity.id);
			continue;
		}
		const made = entity.type === 'line'
			? addShape(document, sketch, 'line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y }, 4)
			: addShape(document, sketch, 'arc', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, bulge: entity.sagitta, bias: entity.bias || 0 }, 4);
		renamed.set(entity.id, `${made.id}-e0`);
		note(entity.a, `${made.id}-p0`);
		note(entity.b, `${made.id}-p1`);
	}
	const pinned = new Set<string>();
	for (const [old, made] of ends) {
		if (at.get(old)?.fixed) made.forEach((id) => pinned.add(id));
	}
	const kept = sketch.constraints.filter((constraint) => !Object.values(constraint).some((value) => typeof value === 'string' && dropped.has(value)));
	sketch.constraints = kept.map((constraint) => {
		const next: Record<string, unknown> = { ...constraint };
		for (const [field, value] of Object.entries(constraint)) {
			if (field !== 'id' && field !== 'type' && typeof value === 'string' && renamed.has(value)) next[field] = renamed.get(value);
		}
		return next as SketchConstraint;
	});
	for (const made of ends.values()) {
		for (const other of made.slice(1)) {
			if (sketch.constraints.some((constraint) => constraint.type === 'coincident' && ((constraint.a === made[0] && constraint.b === other) || (constraint.a === other && constraint.b === made[0])))) continue;
			sketch.constraints.push({ id: nextConstraintId(sketch), type: 'coincident', a: made[0], b: other });
		}
	}
	const used = new Set<string>();
	for (const constraint of sketch.constraints) for (const value of Object.values(constraint)) if (typeof value === 'string') used.add(value);
	for (const entity of sketch.entities) {
		if (entity.type === 'circle') used.add(entity.center);
		else if (entity.type === 'curve') for (const id of entity.points) used.add(id);
		else {
			used.add(entity.a);
			used.add(entity.b);
		}
	}
	sketch.points = sketch.points.filter((entry) => entry.id === 'origin' || used.has(entry.id) || (entry.fixed && !ends.has(entry.id)));
	for (const profile of sketch.profiles) profile.entities = profile.entities.filter((id) => sketch.entities.some((entry) => entry.id === id));
	for (const entry of sketch.points) if (pinned.has(entry.id)) entry.fixed = true;
	layoutItems(sketch, document.parameters);
	for (const entry of sketch.points) if (pinned.has(entry.id)) entry.fixed = true;
}

function nextConstraintId(sketch: SketchFeature): string {
	let index = 1;
	while (sketch.constraints.some((entry) => entry.id === `c-${index}`)) index += 1;
	return `c-${index}`;
}

/** Adds a copy of a closed item grown by the distance, or shrunk when it is negative. */
export function offsetItem(document: CadDocument, sketch: SketchFeature, distance: number, itemId?: string): ShapeItem {
	const items = sketch.items || [];
	const item = itemId
		? items.find((entry) => entry.id === itemId)
		: [...items].reverse().find((entry) => !isCombo(entry) && entry.kind !== 'line' && entry.kind !== 'arc' && entry.kind !== 'curve' && entry.kind !== 'text');
	if (!item) throw new RebuildError('Offset needs a rectangle, circle or polygon to follow');
	if (isCombo(item) || item.kind === 'line' || item.kind === 'arc' || item.kind === 'curve' || item.kind === 'text') throw new RebuildError('Offset works on rectangles, circles and polygons');
	const read = (field: string) => readField(sketch, item.id, field, document.parameters);
	if (item.kind === 'circle') {
		const radius = read('radius') + distance;
		if (radius < 0.1) throw new RebuildError('Offset collapsed the circle');
		return addShape(document, sketch, 'circle', { x: read('x'), y: read('y'), radius });
	}
	if (item.kind === 'rectangle') {
		const width = read('width') + distance * 2;
		const height = read('height') + distance * 2;
		if (width < 0.2 || height < 0.2) throw new RebuildError('Offset collapsed the rectangle');
		return addShape(document, sketch, 'rectangle', { x: read('x'), y: read('y'), width, height, angle: read('angle') });
	}
	const sides = sidesOf(read('sides'));
	const radius = read('radius') + distance / Math.cos(Math.PI / sides);
	if (radius < 0.1) throw new RebuildError('Offset collapsed the polygon');
	return addShape(document, sketch, 'polygon', { x: read('x'), y: read('y'), radius, sides, angle: read('angle') });
}

type MirrorAxis = { a: { x: number; y: number }; b: { x: number; y: number } };

/** Copies the items onto the other side of a line. With no line, that line is the vertical axis. */
export function mirrorItems(document: CadDocument, sketch: SketchFeature, itemIds: string[], axisId?: string): SketchItem[] {
	const items = sketch.items || [];
	const axis = axisId ? lineAxis(sketch, axisId, document.parameters) : { a: { x: 0, y: 0 }, b: { x: 0, y: 1 } };
	const wanted = [...new Set(itemIds.filter((id) => id && id !== axisId))];
	if (!wanted.length) throw new RebuildError('Select the shapes to mirror. Select a line with them to mirror across that line.');
	const covered = new Set<string>();
	const cover = (id: string) => {
		const item = items.find((entry) => entry.id === id);
		if (!item || !isCombo(item)) return;
		covered.add(item.target);
		for (const tool of item.tools) covered.add(tool);
		cover(item.target);
		for (const tool of item.tools) cover(tool);
	};
	for (const id of wanted) cover(id);
	const roots = wanted.filter((id) => !covered.has(id));
	if (!roots.length) throw new RebuildError('Select the shapes to mirror. Select a line with them to mirror across that line.');
	return roots.map((id) => mirrorOne(document, sketch, id, axis));
}

function lineAxis(sketch: SketchFeature, itemId: string, parameters: Parameters): MirrorAxis {
	const item = (sketch.items || []).find((entry) => entry.id === itemId);
	if (!item || item.kind !== 'line') throw new RebuildError('Mirror across a line');
	const read = (field: string) => readField(sketch, item.id, field, parameters);
	const a = { x: read('x1'), y: read('y1') };
	const b = { x: read('x2'), y: read('y2') };
	if (Math.hypot(b.x - a.x, b.y - a.y) < 0.2) throw new RebuildError('The mirror line is too short');
	return { a, b };
}

function mirrorOne(document: CadDocument, sketch: SketchFeature, itemId: string, axis: MirrorAxis): SketchItem {
	const item = (sketch.items || []).find((entry) => entry.id === itemId);
	if (!item) throw new RebuildError(`Unknown sketch item ${itemId}`);
	if (isCombo(item)) {
		const target = mirrorOne(document, sketch, item.target, axis);
		const tools = item.tools.map((id) => mirrorOne(document, sketch, id, axis));
		return combineItems(sketch, item.kind, target.id, tools.map((entry) => entry.id));
	}
	const read = (field: string) => readField(sketch, item.id, field, document.parameters);
	const place = (x: number, y: number) => reflectPoint({ x, y }, axis);
	if (item.kind === 'line' || item.kind === 'arc') {
		const start = place(read('x1'), read('y1'));
		const end = place(read('x2'), read('y2'));
		const values = { x1: start.x, y1: start.y, x2: end.x, y2: end.y };
		if (item.kind === 'line') return addShape(document, sketch, 'line', values, 4);
		return addShape(document, sketch, 'arc', { ...values, bulge: -read('bulge'), bias: read('bias') }, 4);
	}
	if (item.kind === 'curve') {
		const values: Record<string, number> = { count: item.count };
		for (let index = 0; index < item.count; index++) {
			const handle = place(read(`x${index}`), read(`y${index}`));
			values[`x${index}`] = handle.x;
			values[`y${index}`] = handle.y;
		}
		return addShape(document, sketch, 'curve', values, 4);
	}
	const centre = place(read('x'), read('y'));
	if (item.kind === 'circle') return addShape(document, sketch, 'circle', { x: centre.x, y: centre.y, radius: read('radius') }, 4);
	if (item.kind === 'text') return addText(document, sketch, item.text, centre.x, centre.y, read('size'));
	const angle = reflectDegrees(read('angle'), axis);
	if (item.kind === 'rectangle') return addShape(document, sketch, 'rectangle', { x: centre.x, y: centre.y, width: read('width'), height: read('height'), angle }, 4);
	return addShape(document, sketch, 'polygon', { x: centre.x, y: centre.y, radius: read('radius'), sides: sidesOf(read('sides')), angle }, 4);
}

function reflectPoint(point: { x: number; y: number }, axis: MirrorAxis): { x: number; y: number } {
	const dx = axis.b.x - axis.a.x;
	const dy = axis.b.y - axis.a.y;
	const span = dx * dx + dy * dy;
	if (span < 1e-8) throw new RebuildError('The mirror line is too short');
	const along = ((point.x - axis.a.x) * dx + (point.y - axis.a.y) * dy) / span;
	return { x: 2 * (axis.a.x + along * dx) - point.x, y: 2 * (axis.a.y + along * dy) - point.y };
}

function reflectDegrees(degrees: number, axis: MirrorAxis): number {
	const turn = (degrees * Math.PI) / 180;
	const image = reflectPoint({ x: Math.cos(turn), y: Math.sin(turn) }, {
		a: { x: 0, y: 0 },
		b: { x: axis.b.x - axis.a.x, y: axis.b.y - axis.a.y },
	});
	return normalAngle((Math.atan2(image.y, image.x) * 180) / Math.PI);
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

/** Shortens a line item to a crossing, or splits it and adds the far piece as a new line. */
export function trimLineItem(document: CadDocument, sketch: SketchFeature, item: SketchItem, from: number, to: number): void {
	const read = (field: string) => readField(sketch, item.id, field, document.parameters);
	const start = { x: read('x1'), y: read('y1') };
	const end = { x: read('x2'), y: read('y2') };
	const along = (t: number) => ({ x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t });
	const set = (field: string, value: number) => { document.parameters[itemKey(sketch, item.id, field)] = round(value, 4); };
	const uses = (constraint: SketchConstraint, id: string) => Object.entries(constraint).some(([field, value]) => field !== 'id' && value === id);
	const head = `${item.id}-p0`;
	const tail = `${item.id}-p1`;
	if (from <= 1e-4) {
		const cut = along(to);
		set('x1', cut.x);
		set('y1', cut.y);
		sketch.constraints = sketch.constraints.filter((constraint) => !uses(constraint, head));
	} else if (to >= 1 - 1e-4) {
		const cut = along(from);
		set('x2', cut.x);
		set('y2', cut.y);
		sketch.constraints = sketch.constraints.filter((constraint) => !uses(constraint, tail));
	} else {
		const kept = along(from);
		const resumed = along(to);
		set('x2', kept.x);
		set('y2', kept.y);
		const far = addShape(document, sketch, 'line', { x1: resumed.x, y1: resumed.y, x2: end.x, y2: end.y }, 4);
		sketch.constraints = sketch.constraints.map((constraint) => {
			if (!uses(constraint, tail)) return constraint;
			const next: Record<string, unknown> = { ...constraint };
			for (const [field, value] of Object.entries(constraint)) if (field !== 'id' && value === tail) next[field] = `${far.id}-p1`;
			return next as SketchConstraint;
		});
	}
	layoutItems(sketch, document.parameters);
}

function shapeGeometry(sketch: SketchFeature, item: ShapeItem, parameters: Parameters): { points: SketchPoint[]; entities: SketchEntity[] } {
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

function itemRegion(sketch: SketchFeature, item: SketchItem, parameters: Parameters): Region {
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

function openLoops(sketch: SketchFeature, entities: SketchEntity[]): Region[] {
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

function closedItem(item: SketchItem): boolean {
	return isCombo(item) || item.kind === 'circle' || item.kind === 'rectangle' || item.kind === 'polygon' || item.kind === 'text';
}

function itemCentre(sketch: SketchFeature, item: SketchItem, parameters: Parameters): { x: number; y: number } {
	if (isCombo(item)) {
		const centres = [item.target, ...item.tools]
			.map((id) => (sketch.items || []).find((entry) => entry.id === id))
			.filter((entry): entry is SketchItem => !!entry)
			.map((entry) => itemCentre(sketch, entry, parameters));
		return { x: centres.reduce((sum, entry) => sum + entry.x, 0) / (centres.length || 1), y: centres.reduce((sum, entry) => sum + entry.y, 0) / (centres.length || 1) };
	}
	const read = (field: string) => readField(sketch, item.id, field, parameters);
	if (item.kind === 'line' || item.kind === 'arc') return { x: (read('x1') + read('x2')) / 2, y: (read('y1') + read('y2')) / 2 };
	if (item.kind === 'curve') {
		const handles = curveHandles(sketch, item, parameters);
		const count = handles.length || 1;
		return {
			x: handles.reduce((sum, handle) => sum + handle.x, 0) / count,
			y: handles.reduce((sum, handle) => sum + handle.y, 0) / count,
		};
	}
	return { x: read('x'), y: read('y') };
}

function readField(sketch: SketchFeature, itemId: string, field: string, parameters: Parameters): number {
	const value = Number(parameters[itemKey(sketch, itemId, field)]);
	return Number.isFinite(value) ? value : defaultValue(field);
}

function defaultValue(field: string): number {
	if (field === 'sides') return 6;
	if (field === 'radius') return 10;
	if (field === 'width' || field === 'height') return 20;
	if (field === 'bulge') return 2;
	if (field === 'size') return 8;
	return 0;
}

function textGeometry(item: Extract<SketchItem, { kind: 'text' }>, x: number, y: number, size: number): { points: SketchPoint[]; entities: SketchEntity[] } {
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

function textRegion(x: number, y: number, size: number, letters: string): Region {
	const placed = placedLetters(letters, x, y, size);
	const pieces = placed.map((letter) => {
		const outer: Region = { loop: letter.outer };
		if (!letter.holes.length) return outer;
		return { op: 'diff' as const, target: outer, tools: letter.holes.map((hole) => ({ loop: hole })) };
	});
	if (pieces.length === 1) return pieces[0];
	return { op: 'merge', target: pieces[0], tools: pieces.slice(1) };
}

function placedLetters(letters: string, x: number, y: number, size: number) {
	if (!(size >= 1)) throw new RebuildError('Text size has to be at least 1 mm');
	if (size > 500) throw new RebuildError('Text size has to be at most 500 mm');
	const placed = textLetters(letters, x, y, size);
	if (!placed.length) throw new RebuildError('Those letters have no outline');
	return placed;
}

function sidesOf(value: number): number {
	return Math.min(64, Math.max(3, Math.round(value) || 6));
}

function ownedBy(itemId: string, geometryId: string): boolean {
	return geometryId === `${itemId}-c` || new RegExp(`^${itemId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-[pe]\\d+$`).test(geometryId);
}

function dropGeometry(sketch: SketchFeature, itemId: string): void {
	sketch.points = sketch.points.filter((entry) => !ownedBy(itemId, entry.id));
	sketch.entities = sketch.entities.filter((entry) => !ownedBy(itemId, entry.id));
}

function nextItemId(sketch: SketchFeature, kind: SketchItem['kind']): string {
	const prefix = prefixes[kind];
	const taken = (id: string) =>
		(sketch.items || []).some((item) => item.id === id)
		|| sketch.points.some((entry) => entry.id === id || entry.id.startsWith(`${id}-`))
		|| sketch.entities.some((entry) => entry.id === id || entry.id.startsWith(`${id}-`))
		|| sketch.constraints.some((entry) => entry.id === id);
	let index = 1;
	while (taken(`${prefix}-${index}`)) index += 1;
	return `${prefix}-${index}`;
}

function rotate(point: { x: number; y: number }, pivot: { x: number; y: number }, degrees: number): { x: number; y: number } {
	if (!degrees) return { x: point.x, y: point.y };
	const turn = (degrees * Math.PI) / 180;
	const cos = Math.cos(turn);
	const sin = Math.sin(turn);
	const dx = point.x - pivot.x;
	const dy = point.y - pivot.y;
	return { x: pivot.x + dx * cos - dy * sin, y: pivot.y + dx * sin + dy * cos };
}

function normalAngle(degrees: number): number {
	const wrapped = ((degrees % 360) + 360) % 360;
	return wrapped > 180 ? wrapped - 360 : wrapped;
}

function round(value: number, places = 2): number {
	const scale = 10 ** places;
	return Math.round(value * scale) / scale;
}
