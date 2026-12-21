import { roundMeasure } from '@/kernel/measure';
import { arcCrown as bendCrown, sagittaOf as bendSagitta, storedBias as bendStored } from '@/kernel/arcBend';
import { curveLength } from '@/kernel/curve';
import { CadDocument, Feature, SketchEntity, SketchItem, SketchPoint } from '@/types/document';

/**
 * Sketch items are the parts a sketch is made of. Their sizes live in parameters named
 * `${sketch}.${item}.${field}`, and the server lays out their points and lines from those sizes.
 * This mirrors that layout so an edit shows straight away.
 */

export type ItemField = [field: string, label: string, unit: string, hint?: string];

const fields: Record<string, ItemField[]> = {
	line: [['x1', 'Start X', 'mm'], ['y1', 'Start Y', 'mm'], ['x2', 'End X', 'mm'], ['y2', 'End Y', 'mm']],
	arc: [['x1', 'Start X', 'mm'], ['y1', 'Start Y', 'mm'], ['x2', 'End X', 'mm'], ['y2', 'End Y', 'mm'], ['bulge', 'Bulge', 'mm'], ['bias', 'Bias', '%', '0% is a uniform arc. Negative pulls the bulge toward the start, positive toward the end.']],
	circle: [['x', 'Centre X', 'mm'], ['y', 'Centre Y', 'mm'], ['radius', 'Radius', 'mm']],
	rectangle: [['x', 'Centre X', 'mm'], ['y', 'Centre Y', 'mm'], ['width', 'Width', 'mm'], ['height', 'Height', 'mm'], ['angle', 'Angle', '°']],
	polygon: [['x', 'Centre X', 'mm'], ['y', 'Centre Y', 'mm'], ['radius', 'Radius', 'mm'], ['sides', 'Sides', ''], ['angle', 'Angle', '°']],
	text: [['x', 'X', 'mm'], ['y', 'Y', 'mm'], ['size', 'Size', 'mm']],
};

const kindNames: Record<string, string> = {
	line: 'Line',
	curve: 'Curve',
	arc: 'Arc',
	circle: 'Circle',
	rectangle: 'Rectangle',
	polygon: 'Polygon',
	text: 'Text',
	merge: 'Merge',
	diff: 'Diff',
	intersect: 'Intersect',
};

export function itemFields(kind: string, count = 2): ItemField[] {
	if (kind !== 'curve') return fields[kind] || [];
	const total = Math.min(32, Math.max(2, Math.round(count) || 2));
	const rows: ItemField[] = [];
	for (let index = 0; index < total; index++) {
		rows.push([`x${index}`, `Point ${index + 1} X`, 'mm'], [`y${index}`, `Point ${index + 1} Y`, 'mm']);
	}
	return rows;
}

export function itemKey(sketchId: string, itemId: string, field: string): string {
	return `${sketchId}.${itemId}.${field}`;
}

export function itemRef(sketchId: string, itemId: string): string {
	return `${sketchId}:${itemId}`;
}

export function parseItemRef(ref: string): { sketch: string; item: string } | null {
	const parts = String(ref || '').split(':');
	if (parts.some((part) => !part || part.includes('.'))) return null;
	if (parts.length === 2) return { sketch: parts[0], item: parts[1] };
	if (parts.length === 3) return { sketch: `${parts[0]}:${parts[1]}`, item: parts[2] };
	return null;
}

export function findItem(document: CadDocument | null | undefined, ref: string): { sketch: Feature; item: SketchItem } | null {
	const parsed = parseItemRef(ref);
	if (!parsed || !document) return null;
	const sketch = document.features.find((feature) => feature.id === parsed.sketch && feature.type === 'sketch');
	const item = sketch?.items?.find((entry) => entry.id === parsed.item);
	return sketch && item ? { sketch, item } : null;
}

/** A constraint row id. The hash keeps it apart from a sketch item ref. */
export function constraintRef(sketchId: string, constraintId: string): string {
	return `${sketchId}#${constraintId}`;
}

/** Splits a constraint row id back into the sketch and the constraint. */
export function parseConstraintRef(ref: string): { sketch: string; constraint: string } | null {
	const text = String(ref || '');
	const at = text.indexOf('#');
	if (at < 1) return null;
	const sketch = text.slice(0, at);
	const constraint = text.slice(at + 1);
	if (!sketch || !constraint || constraint.includes('#')) return null;
	return { sketch, constraint };
}

/** The sketch constraint a row id names, if it is still on the part. */
export function findConstraint(document: CadDocument | null | undefined, ref: string): { sketch: Feature; constraint: NonNullable<Feature['constraints']>[number] } | null {
	const parsed = parseConstraintRef(ref);
	if (!parsed || !document) return null;
	const sketch = document.features.find((feature) => feature.id === parsed.sketch && feature.type === 'sketch');
	const constraint = sketch?.constraints?.find((entry) => entry.id === parsed.constraint);
	return sketch && constraint ? { sketch, constraint } : null;
}

/** The short name of a constraint kind. */
export function constraintLabel(type: string): string {
	const names: Record<string, string> = {
		coincident: 'Coincident',
		horizontal: 'Horizontal',
		vertical: 'Vertical',
		distance: 'Distance',
		equal: 'Equal',
		tangent: 'Tangent',
		angle: 'Angle',
		parallel: 'Parallel',
		perpendicular: 'Perpendicular',
		concentric: 'Concentric',
		lock: 'Lock',
		flush: 'Flush',
		centre: 'Centre',
		offset: 'Offset',
	};
	return names[type] || type;
}

/** The name shown on a constraint row: the kind, and the size when it has one. */
export function constraintName(constraint: { type: string; b?: string; value?: number | string }, parameters: Record<string, number> = {}): string {
	const kind = constraint.type === 'distance' && !constraint.b ? 'Diameter' : constraintLabel(constraint.type);
	if (constraint.type !== 'distance' && constraint.type !== 'angle' && constraint.type !== 'offset') return kind;
	const raw = typeof constraint.value === 'string' ? parameters[constraint.value] : constraint.value;
	if (!Number.isFinite(raw)) return kind;
	return `${kind} ${raw}${constraint.type === 'angle' ? '°' : ' mm'}`;
}

export function isCombo(item: SketchItem | undefined): boolean {
	return !!item && (item.kind === 'merge' || item.kind === 'diff' || item.kind === 'intersect');
}

export function closedItem(item: SketchItem | undefined): boolean {
	return !!item && (isCombo(item) || item.kind === 'circle' || item.kind === 'rectangle' || item.kind === 'polygon' || item.kind === 'text');
}

export function itemName(item: SketchItem): string {
	if (item.name) return item.name;
	const number = /-(\d+)$/.exec(item.id)?.[1];
	return `${kindNames[item.kind] || item.kind}${number ? ` ${number}` : ''}`;
}

export function kindName(kind: string): string {
	return kindNames[kind] || kind;
}

/** Items of a sketch that sit inside a merge, diff or intersect. */
export function nestedItems(sketch: Feature): Set<string> {
	return new Set((sketch.items || []).flatMap((item) => (isCombo(item) ? [item.target || '', ...(item.tools || [])] : [])));
}

export function ownedBy(itemId: string, geometryId: string): boolean {
	if (geometryId === `${itemId}-c`) return true;
	if (!geometryId.startsWith(`${itemId}-`)) return false;
	return /^[pe]\d+$/.test(geometryId.slice(itemId.length + 1));
}

export function itemOwning(sketch: Feature | null | undefined, geometryId: string): SketchItem | undefined {
	return (sketch?.items || []).find((item) => !isCombo(item) && ownedBy(item.id, geometryId));
}

/** Sketch items that own the geometry a constraint holds. */
export function constraintHosts(sketch: Feature, constraint: { line?: string; a?: string; b?: string; point?: string }): string[] {
	const ids: string[] = [];
	for (const geometry of [constraint.line, constraint.a, constraint.b, constraint.point]) {
		if (!geometry) continue;
		const owner = itemOwning(sketch, geometry);
		if (owner && !ids.includes(owner.id)) ids.push(owner.id);
	}
	return ids;
}

/** Constraints assigned to one sketch item. */
export function itemConstraints(sketch: Feature, itemId: string) {
	return (sketch.constraints || []).filter((constraint) => constraint.id && constraintHosts(sketch, constraint).includes(itemId));
}

export function itemPoints(sketch: Feature, itemId: string): string[] {
	return (sketch.points || []).filter((point) => ownedBy(itemId, point.id)).map((point) => point.id);
}

/** Lines and circles that draw an item, through any merge, diff or intersect it holds. */
export function itemEntities(sketch: Feature, itemId: string, seen = new Set<string>()): string[] {
	if (seen.has(itemId)) return [];
	seen.add(itemId);
	const item = sketch.items?.find((entry) => entry.id === itemId);
	if (!item) return [];
	if (isCombo(item)) return [item.target || '', ...(item.tools || [])].flatMap((id) => itemEntities(sketch, id, seen));
	return (sketch.entities || []).filter((entity) => ownedBy(itemId, entity.id)).map((entity) => entity.id);
}

export function readField(parameters: Record<string, unknown> | undefined, sketchId: string, itemId: string, field: string): number {
	const value = Number(parameters?.[itemKey(sketchId, itemId, field)]);
	if (Number.isFinite(value)) return value;
	if (field === 'sides') return 6;
	if (field === 'radius') return 10;
	if (field === 'width' || field === 'height') return 20;
	if (field === 'bulge') return 2;
	return 0;
}

export function rectangleCorners(x: number, y: number, width: number, height: number, angle: number) {
	const centre = { x, y };
	return [
		{ x: x - width / 2, y: y - height / 2 },
		{ x: x + width / 2, y: y - height / 2 },
		{ x: x + width / 2, y: y + height / 2 },
		{ x: x - width / 2, y: y + height / 2 },
	].map((corner) => rotate(corner, centre, angle));
}

export function polygonCorners(x: number, y: number, radius: number, sides: number, angle: number) {
	const count = Math.min(64, Math.max(3, Math.round(sides) || 6));
	return Array.from({ length: count }, (_, index) => {
		const turn = ((angle + (360 * index) / count) * Math.PI) / 180;
		return { x: x + Math.cos(turn) * radius, y: y + Math.sin(turn) * radius };
	});
}

/** A copy of the sketch with item geometry rebuilt from the parameters. */
export function layoutSketch(sketch: Feature, parameters: Record<string, unknown>): Feature {
	if (!Array.isArray(sketch.items)) return sketch;
	const shapes = sketch.items.filter((item) => !isCombo(item) && item.kind !== 'text');
	const owned = (id: string) => shapes.some((item) => ownedBy(item.id, id));
	const pinned = new Set((sketch.points || []).filter((point) => point.fixed).map((point) => point.id));
	const points: SketchPoint[] = (sketch.points || []).filter((point) => !owned(point.id));
	const entities: SketchEntity[] = (sketch.entities || []).filter((entity) => !owned(entity.id));
	for (const item of shapes) {
		const made = shapeGeometry(sketch.id, item, parameters);
		if (!made) continue;
		points.push(...made.points.map((point) => (pinned.has(point.id) ? { ...point, fixed: true } : point)));
		entities.push(...made.entities);
	}
	return { ...sketch, points, entities };
}

function shapeGeometry(sketchId: string, item: SketchItem, parameters: Record<string, unknown>): { points: SketchPoint[]; entities: SketchEntity[] } | null {
	const read = (field: string) => readField(parameters, sketchId, item.id, field);
	const point = (index: number) => `${item.id}-p${index}`;
	const entity = (index: number) => `${item.id}-e${index}`;
	if (item.kind === 'line' || item.kind === 'arc') {
		const a = { id: point(0), x: read('x1'), y: read('y1') };
		const b = { id: point(1), x: read('x2'), y: read('y2') };
		if (Math.hypot(b.x - a.x, b.y - a.y) < 0.2) return null;
		const bias = bendStored(read('bias'));
		const edge: SketchEntity = item.kind === 'line'
			? { id: entity(0), type: 'line', a: a.id, b: b.id }
			: { id: entity(0), type: 'arc', a: a.id, b: b.id, sagitta: read('bulge'), ...(bias ? { bias } : {}) };
		return { points: [a, b], entities: [edge] };
	}
	if (item.kind === 'curve') {
		const count = Math.min(32, Math.max(2, Math.round(item.count || 2)));
		const handles = Array.from({ length: count }, (_, index) => ({ id: point(index), x: read(`x${index}`), y: read(`y${index}`) }));
		let length = 0;
		for (let index = 1; index < handles.length; index++) length += Math.hypot(handles[index].x - handles[index - 1].x, handles[index].y - handles[index - 1].y);
		if (length < 0.2) return null;
		return {
			points: handles,
			entities: [{ id: entity(0), type: 'curve', a: handles[0].id, b: handles[handles.length - 1].id, points: handles.map((handle) => handle.id) }],
		};
	}
	if (item.kind === 'circle') {
		const radius = read('radius');
		if (!(radius > 0.05)) return null;
		return { points: [{ id: `${item.id}-c`, x: read('x'), y: read('y') }], entities: [{ id: entity(0), type: 'circle', center: `${item.id}-c`, radius }] };
	}
	if (item.kind === 'text') return null;
	const corners = item.kind === 'rectangle'
		? rectangleCorners(read('x'), read('y'), read('width'), read('height'), read('angle'))
		: polygonCorners(read('x'), read('y'), read('radius'), read('sides'), read('angle'));
	const points = corners.map((corner, index) => ({ id: point(index), x: corner.x, y: corner.y }));
	return { points, entities: points.map((entry, index) => ({ id: entity(index), type: 'line', a: entry.id, b: points[(index + 1) % points.length].id })) };
}

/** Point ids that should move with this one: ends held by a coincident constraint. */
export function joinedPointIds(sketch: Feature, pointId: string): string[] {
	const points = sketch.points || [];
	const start = points.find((entry) => entry.id === pointId);
	if (!start) return [pointId];
	const ids = new Set<string>([pointId]);
	const queue = [pointId];
	while (queue.length) {
		const id = queue.pop() as string;
		for (const constraint of sketch.constraints || []) {
			if (constraint.type !== 'coincident' || constraint.at) continue;
			const other = constraint.a === id ? constraint.b : constraint.b === id ? constraint.a : '';
			if (!other || ids.has(other)) continue;
			ids.add(other);
			queue.push(other);
		}
	}
	return [...ids];
}

/** The sizes an item would take if one of its points were dragged, matching the server. */
export function draggedSizes(sketch: Feature, parameters: Record<string, unknown>, pointId: string, x: number, y: number): Record<string, number> | null {
	const item = itemOwning(sketch, pointId);
	if (!item) return null;
	const read = (field: string) => readField(parameters, sketch.id, item.id, field);
	const key = (field: string) => itemKey(sketch.id, item.id, field);
	if (item.kind === 'line' || item.kind === 'arc') {
		const end = pointId.endsWith('-p0') ? '1' : '2';
		return { [key(`x${end}`)]: x, [key(`y${end}`)]: y };
	}
	if (item.kind === 'curve') {
		const index = Number(pointId.slice(pointId.lastIndexOf('-p') + 2));
		return { [key(`x${index}`)]: x, [key(`y${index}`)]: y };
	}
	if (item.kind === 'circle') return { [key('x')]: x, [key('y')]: y };
	if (item.kind === 'text') {
		const current = (sketch.points || []).find((entry) => entry.id === pointId);
		if (!current) return null;
		return { [key('x')]: read('x') + (x - current.x), [key('y')]: read('y') + (y - current.y) };
	}
	const index = Number(pointId.slice(pointId.lastIndexOf('-p') + 2));
	if (item.kind === 'rectangle') {
		const angle = read('angle');
		const corners = rectangleCorners(read('x'), read('y'), read('width'), read('height'), angle);
		const opposite = corners[(index + 2) % 4];
		const local = rotate({ x, y }, opposite, -angle);
		const width = Math.abs(local.x - opposite.x);
		const height = Math.abs(local.y - opposite.y);
		if (width < 0.2 || height < 0.2) return null;
		const centre = rotate({ x: (local.x + opposite.x) / 2, y: (local.y + opposite.y) / 2 }, opposite, angle);
		return { [key('x')]: centre.x, [key('y')]: centre.y, [key('width')]: width, [key('height')]: height };
	}
	const sides = Math.min(64, Math.max(3, Math.round(read('sides')) || 6));
	const radius = Math.hypot(x - read('x'), y - read('y'));
	if (radius < 0.1) return null;
	return { [key('radius')]: radius, [key('angle')]: (Math.atan2(y - read('y'), x - read('x')) * 180) / Math.PI - (360 * index) / sides };
}

/**
 * Which way an item points, in degrees: a line or arc from start to end, a rectangle or polygon by its angle,
 * and a merge, diff or intersect by the first shape inside it that points somewhere. Circles have none.
 */
export function itemAngle(sketch: Feature, item: SketchItem, parameters: Record<string, unknown>, seen = new Set<string>()): number | null {
	if (seen.has(item.id)) return null;
	seen.add(item.id);
	const read = (field: string) => readField(parameters, sketch.id, item.id, field);
	const tidy = (degrees: number) => roundMeasure((((degrees % 360) + 540) % 360 - 180));
	if (item.kind === 'line' || item.kind === 'arc') return tidy((Math.atan2(read('y2') - read('y1'), read('x2') - read('x1')) * 180) / Math.PI);
	if (item.kind === 'curve') {
		const last = Math.max(1, Math.round(item.count || 2) - 1);
		return tidy((Math.atan2(read(`y${last}`) - read('y0'), read(`x${last}`) - read('x0')) * 180) / Math.PI);
	}
	if (item.kind === 'rectangle' || item.kind === 'polygon') return tidy(read('angle'));
	if (!isCombo(item)) return null;
	for (const id of [item.target, ...(item.tools || [])]) {
		const operand = sketch.items?.find((entry) => entry.id === id);
		const angle = operand ? itemAngle(sketch, operand, parameters, seen) : null;
		if (angle !== null) return angle;
	}
	return null;
}

export function itemLength(sketch: Feature, item: SketchItem, parameters: Record<string, unknown>): number {
	const read = (field: string) => readField(parameters, sketch.id, item.id, field);
	if (item.kind === 'curve') {
		const count = Math.min(32, Math.max(2, Math.round(item.count || 2)));
		const handles = Array.from({ length: count }, (_, index) => ({ x: read(`x${index}`), y: read(`y${index}`) }));
		return roundMeasure(curveLength(handles));
	}
	return roundMeasure(Math.hypot(read('x2') - read('x1'), read('y2') - read('y1')));
}

/** Outline of a shape the server has not answered for yet, so it stays on screen meanwhile. */
export function draftShape(edit: Record<string, any>): { points: SketchPoint[]; entities: SketchEntity[] } | null {
	const points: SketchPoint[] = [];
	const entities: SketchEntity[] = [];
	const loop = (corners: { x: number; y: number }[]) => {
		corners.forEach((corner, index) => points.push({ id: `d${index}`, x: corner.x, y: corner.y }));
		corners.forEach((_, index) => entities.push({ id: `e${index}`, type: 'line', a: `d${index}`, b: `d${(index + 1) % corners.length}` }));
	};
	if (edit.line) {
		points.push({ id: 'd0', x: edit.line.x1, y: edit.line.y1 }, { id: 'd1', x: edit.line.x2, y: edit.line.y2 });
		entities.push({ id: 'e0', type: 'line', a: 'd0', b: 'd1' });
	} else if (edit.arc) {
		const a = { x: edit.arc.x1, y: edit.arc.y1 };
		const b = { x: edit.arc.x2, y: edit.arc.y2 };
		const through = { x: edit.arc.x3, y: edit.arc.y3 };
		const bias = Number.isFinite(edit.arc.bias) ? bendStored(edit.arc.bias) : bendCrown(a, b, through);
		points.push({ id: 'd0', x: a.x, y: a.y }, { id: 'd1', x: b.x, y: b.y });
		entities.push({ id: 'e0', type: 'arc', a: 'd0', b: 'd1', sagitta: bendSagitta(a, b, through), ...(bias ? { bias } : {}) });
	} else if (edit.curve?.points?.length >= 2) {
		const handles = edit.curve.points as { x: number; y: number }[];
		handles.forEach((handle, index) => points.push({ id: `d${index}`, x: handle.x, y: handle.y }));
		entities.push({ id: 'e0', type: 'curve', a: 'd0', b: `d${handles.length - 1}`, points: handles.map((_, index) => `d${index}`) });
	} else if (edit.circle) {
		points.push({ id: 'd0', x: edit.circle.x, y: edit.circle.y });
		entities.push({ id: 'e0', type: 'circle', center: 'd0', radius: edit.circle.radius });
	} else if (edit.rectangle) {
		const { x1, y1, x2, y2 } = edit.rectangle;
		loop([{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }]);
	} else if (edit.polygon) {
		const { x, y, radius, sides, angle } = edit.polygon;
		loop(polygonCorners(x, y, radius, sides || 6, angle || 0));
	} else return null;
	return { points, entities };
}

function rotate(point: { x: number; y: number }, pivot: { x: number; y: number }, degrees: number) {
	if (!degrees) return { x: point.x, y: point.y };
	const turn = (degrees * Math.PI) / 180;
	const cos = Math.cos(turn);
	const sin = Math.sin(turn);
	const dx = point.x - pivot.x;
	const dy = point.y - pivot.y;
	return { x: pivot.x + dx * cos - dy * sin, y: pivot.y + dx * sin + dy * cos };
}
