import {
	CadDocument,
	HoleFeature,
	SketchConstraint,
	SketchEdit,
	SketchEntity,
	SketchFeature,
	SketchLine,
	SketchPoint,
} from '@/types/model';
import { RebuildError } from '@/kernel/RebuildError';
import {
	addShape,
	addText,
	adoptItems,
	combineItems,
	dragItemPoint,
	insertCurvePoint,
	itemizeLoose,
	itemOwning,
	joinedPointIds,
	layoutItems,
	mirrorItems,
	offsetItem,
	orderItem,
	releaseItem,
	removeItem,
	rigid,
	setText,
	shiftItems,
	trimLineItem,
	turnItem,
	usesItems,
	WELD,
} from '@/kernel/SketchItems';
import { arcCrown, arcPath, sagittaOf as bendSagitta, storedBias } from '@/kernel/arcBend';
import { curveSamples } from '@/kernel/curve';
import { sealProfile } from './sketchLoop';
import { chain, point, requireEntity, requireCircle, centered, constraintUses } from './sketchShared';

export function sketchReady(document: CadDocument): boolean {
	const sketch = document.features.find((feature) => feature.type === 'sketch');
	return Boolean(sketch && sketch.type === 'sketch' && sketch.points?.length);
}

export function defaultSketch(width: number, depth: number, hole: number, holeX = 0, holeY = 0) {
	const hw = width / 2;
	const hd = depth / 2;
	const points: SketchPoint[] = [
		{ id: 'origin', x: 0, y: 0, fixed: true },
		{ id: 'sw', x: -hw, y: -hd },
		{ id: 'se', x: hw, y: -hd },
		{ id: 'ne', x: hw, y: hd },
		{ id: 'nw', x: -hw, y: hd },
		{ id: 'hole', x: holeX, y: holeY },
	];
	const entities: SketchEntity[] = [
		{ id: 'bottom', type: 'line', a: 'sw', b: 'se' },
		{ id: 'right', type: 'line', a: 'se', b: 'ne' },
		{ id: 'top', type: 'line', a: 'ne', b: 'nw' },
		{ id: 'left', type: 'line', a: 'nw', b: 'sw' },
		{ id: 'circle-1', type: 'circle', center: 'hole', radius: hole / 2 },
	];
	const constraints: SketchConstraint[] = [
		{ id: 'h-bottom', type: 'horizontal', line: 'bottom' },
		{ id: 'h-top', type: 'horizontal', line: 'top' },
		{ id: 'v-left', type: 'vertical', line: 'left' },
		{ id: 'v-right', type: 'vertical', line: 'right' },
		{ id: 'd-width', type: 'distance', a: 'sw', b: 'se', value: 'width' },
		{ id: 'd-depth', type: 'distance', a: 'se', b: 'ne', value: 'depth' },
		{ id: 'center', type: 'coincident', a: 'sw', b: 'ne', at: 'origin' },
		{ id: 'd-hole', type: 'distance', a: 'circle-1', value: 'hole' },
	];
	return {
		points,
		entities,
		constraints,
		profiles: [
			{ id: 'outer', role: 'outer' as const, entities: ['bottom', 'right', 'top', 'left'] },
			{ id: 'hole-profile', role: 'hole' as const, entities: ['circle-1'] },
		],
	};
}

export function ensureSketch(document: CadDocument): CadDocument {
	if (sketchReady(document)) return document;
	if (!document.features.some((feature) => feature.type === 'sketch' || feature.type === 'hole')) return document;
	const hole = document.features.find((feature) => feature.type === 'hole');
	const legacy = hole as { x?: number; y?: number; face?: string; id?: string } | undefined;
	const sketch = defaultSketch(document.parameters.width, document.parameters.depth, document.parameters.hole, legacy?.x || 0, legacy?.y || 0);
	const features = document.features.map((feature) => {
		if (feature.type === 'sketch') return { id: feature.id, type: 'sketch' as const, plane: 'xy' as const, ...sketch };
		if (feature.type === 'hole') return { id: feature.id, type: 'hole' as const, face: feature.face || 'extrude-1.end', profile: 'circle-1' };
		return feature;
	});
	return { ...document, features };
}

export function editSketch(document: CadDocument, edit: SketchEdit): CadDocument {
	const next = ensureSketch(structuredClone(document));
	const sketchId = edit.sketch;
	const drawing = edit.line || edit.arc || edit.circle || edit.rectangle || edit.polygon || edit.curve || edit.text;
	const itemized = drawing ? adoptItems(next, sketchFeature(next, sketchId)) : usesItems(sketchFeature(next, sketchId));
	if (itemized) layoutItems(sketchFeature(next, sketchId), next.parameters);
	if (edit.drag) applyDrag(next, edit.drag, sketchId);
	if (edit.shift) applyShift(next, edit.shift, sketchId);
	if (itemized && drawing) drawItem(next, edit, sketchId);
	else {
		if (edit.line) applyLine(next, edit.line, sketchId);
		if (edit.arc) applyArc(next, edit.arc, sketchId);
		if (edit.circle) applyCircle(next, edit.circle, sketchId);
		if (edit.rectangle) applyRectangle(next, edit.rectangle, sketchId);
		if (edit.polygon) throw new RebuildError('Polygons need a sketch of your own. Start a new sketch first');
		if (edit.curve) throw new RebuildError('Curves need a sketch of your own. Start a new sketch first');
		if (edit.text) throw new RebuildError('Text needs a sketch of your own. Start a new sketch first');
	}
	if (edit.curvePoint) {
		const sketch = sketchFeature(next, sketchId);
		if (!usesItems(sketch)) throw new RebuildError('Curves need a sketch of your own. Start a new sketch first');
		insertCurvePoint(next, sketch, edit.curvePoint);
	}
	if (edit.trim) applyTrim(next, edit.trim, sketchId);
	if (edit.offset) applyOffset(next, edit.offset, sketchId);
	if (edit.mirror) applyMirror(next, edit.mirror, sketchId);
	if (edit.constraint) applyConstraint(next, edit.constraint, sketchId);
	if (edit.drop) dropConstraint(next, edit.drop.constraint, sketchId);
	if (edit.remove) removeItem(next, sketchFeature(next, sketchId), edit.remove.item);
	if (edit.combine) combineItems(sketchFeature(next, sketchId), edit.combine.kind, edit.combine.target, edit.combine.tools);
	if (edit.turn) turnItem(next, sketchFeature(next, sketchId), edit.turn.item, edit.turn.angle);
	if (edit.order) orderItem(sketchFeature(next, sketchId), edit.order.item, edit.order.before);
	if (edit.letters) {
		const sketch = sketchFeature(next, sketchId);
		if (!usesItems(sketch)) throw new RebuildError('Text needs a sketch of your own. Start a new sketch first');
		setText(next, sketch, edit.letters.item, edit.letters.text);
	}
	return next;
}

export function drawItem(document: CadDocument, edit: SketchEdit, sketchId?: string) {
	const sketch = sketchFeature(document, sketchId);
	if (edit.line) {
		const { x1, y1, x2, y2 } = edit.line;
		if (Math.hypot(x2 - x1, y2 - y1) < 0.2) throw new RebuildError('Line is too short');
		addShape(document, sketch, 'line', { x1, y1, x2, y2 });
	}
	if (edit.arc) {
		const { x1, y1, x2, y2 } = edit.arc;
		const { sagitta: bulge, bias } = bendOf(edit.arc);
		if (Math.abs(bulge) < 0.05) throw new RebuildError('Arc is too flat');
		addShape(document, sketch, 'arc', { x1, y1, x2, y2, bulge, bias });
	}
	if (edit.circle) {
		if (!(edit.circle.radius > 0)) throw new RebuildError('Circle radius has to be positive');
		addShape(document, sketch, 'circle', edit.circle);
	}
	if (edit.rectangle) {
		const { x1, y1, x2, y2 } = edit.rectangle;
		const width = Math.abs(x2 - x1);
		const height = Math.abs(y2 - y1);
		if (width < 0.2 || height < 0.2) throw new RebuildError('Rectangle is too small');
		addShape(document, sketch, 'rectangle', { x: (x1 + x2) / 2, y: (y1 + y2) / 2, width, height, angle: 0 });
	}
	if (edit.polygon) {
		if (!(edit.polygon.radius >= 0.1)) throw new RebuildError('Polygon is too small');
		addShape(document, sketch, 'polygon', { x: edit.polygon.x, y: edit.polygon.y, radius: edit.polygon.radius, sides: edit.polygon.sides ?? 6, angle: edit.polygon.angle ?? 0 });
	}
	if (edit.text) addText(document, sketch, edit.text.letters, edit.text.x, edit.text.y, edit.text.size);
	if (edit.curve) {
		const points = edit.curve.points;
		if (points.length < 2) throw new RebuildError('A curve needs a start and an end');
		const values: Record<string, number> = { count: points.length };
		points.forEach((handle, index) => {
			values[`x${index}`] = handle.x;
			values[`y${index}`] = handle.y;
		});
		addShape(document, sketch, 'curve', values);
	}
}

export function holeCircle(document: CadDocument): { x: number; y: number; radius: number } {
	const sketch = sketchFeature(document);
	const hole = document.features.find((feature): feature is HoleFeature => feature.type === 'hole');
	if (!hole) throw new RebuildError('Plate needs a hole');
	const circle = sketch.entities.find((entity) => entity.id === hole.profile);
	if (!circle || circle.type !== 'circle') throw new RebuildError(`Hole profile ${hole.profile} is not a circle`);
	const center = point(sketch, circle.center);
	return { x: center.x, y: center.y, radius: circle.radius };
}

export function applyDrag(document: CadDocument, drag: { point: string; x: number; y: number }, sketchId?: string) {
	const sketch = sketchFeature(document, sketchId);
	const target = point(sketch, drag.point);
	if (target.fixed) throw new RebuildError('That point is fixed');
	if (!Number.isFinite(drag.x) || !Number.isFinite(drag.y)) throw new RebuildError('Drag needs a point on the sketch');
	if (usesItems(sketch)) {
		const ids = joinedPointIds(sketch, drag.point);
		let moved = false;
		for (const id of ids) {
			const here = sketch.points.find((entry) => entry.id === id);
			if (here?.fixed && id !== drag.point) continue;
			if (dragItemPoint(document, sketch, id, drag.x, drag.y)) moved = true;
		}
		if (moved) return;
	} else if (dragItemPoint(document, sketch, drag.point, drag.x, drag.y)) return;
	const outer = outerPointIds(sketch);
	if (outer.has(target.id) && centered(sketch)) {
		document.parameters.width = round(Math.max(0.2, Math.abs(drag.x) * 2));
		document.parameters.depth = round(Math.max(0.2, Math.abs(drag.y) * 2));
		return;
	}
	if (outer.has(target.id)) {
		const corners = [...outer].map((id) => point(sketch, id));
		const x0 = target.x;
		const y0 = target.y;
		for (const corner of corners) {
			if (Math.abs(corner.x - x0) < 1e-4) corner.x = drag.x;
			if (Math.abs(corner.y - y0) < 1e-4) corner.y = drag.y;
		}
		const xs = corners.map((corner) => corner.x);
		const ys = corners.map((corner) => corner.y);
		document.parameters.width = round(Math.max(0.2, Math.max(...xs) - Math.min(...xs)));
		document.parameters.depth = round(Math.max(0.2, Math.max(...ys) - Math.min(...ys)));
		return;
	}
	target.x = drag.x;
	target.y = drag.y;
}

export function applyShift(document: CadDocument, shift: { points: { id: string; x: number; y: number }[] }, sketchId?: string) {
	const sketch = sketchFeature(document, sketchId);
	if (shiftItems(document, sketch, shift.points)) return;
	for (const item of shift.points) {
		const target = sketch.points.find((point) => point.id === item.id);
		if (!target || target.fixed) continue;
		if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) continue;
		target.x = item.x;
		target.y = item.y;
	}
	sealProfile(sketch);
}

export function applyLine(document: CadDocument, line: { x1: number; y1: number; x2: number; y2: number }, sketchId?: string) {
	if (Math.hypot(line.x2 - line.x1, line.y2 - line.y1) < 0.2) throw new RebuildError('Line is too short');
	const sketch = sketchFeature(document, sketchId);
	const start = nearPoint(sketch, line.x1, line.y1);
	const end = nearPoint(sketch, line.x2, line.y2);
	if (start && end && start.id === end.id) throw new RebuildError('Line is too short');
	const a = start?.id || nextId('p', sketch);
	const b = end?.id || nextId('p', sketch, [a]);
	if (!start) sketch.points.push({ id: a, x: line.x1, y: line.y1 });
	if (!end) sketch.points.push({ id: b, x: line.x2, y: line.y2 });
	sketch.entities.push({ id: nextId('line', sketch), type: 'line', a, b });
	sealProfile(sketch);
}

export function nearPoint(sketch: SketchFeature, x: number, y: number, tolerance = 0.5): SketchPoint | undefined {
	let best: SketchPoint | undefined;
	let bestDistance = tolerance;
	for (const item of sketch.points) {
		const distance = Math.hypot(item.x - x, item.y - y);
		if (distance <= bestDistance) {
			best = item;
			bestDistance = distance;
		}
	}
	return best;
}

export function applyArc(document: CadDocument, arc: { x1: number; y1: number; x2: number; y2: number; x3: number; y3: number; bias?: number }, sketchId?: string) {
	const { sagitta, bias } = bendOf(arc);
	if (Math.abs(sagitta) < 0.05) throw new RebuildError('Arc is too flat');
	const sketch = sketchFeature(document, sketchId);
	const a = nextId('p', sketch);
	const b = nextId('p', sketch, [a]);
	sketch.points.push({ id: a, x: arc.x1, y: arc.y1 }, { id: b, x: arc.x2, y: arc.y2 });
	sketch.entities.push({ id: nextId('arc', sketch), type: 'arc', a, b, sagitta, ...(bias ? { bias } : {}) });
	sealProfile(sketch);
}

export function bendOf(arc: { x1: number; y1: number; x2: number; y2: number; x3: number; y3: number; bias?: number }) {
	const a = { x: arc.x1, y: arc.y1 };
	const b = { x: arc.x2, y: arc.y2 };
	const through = { x: arc.x3, y: arc.y3 };
	const given = arc.bias;
	const bias = typeof given === 'number' && Number.isFinite(given) ? storedBias(given) : arcCrown(a, b, through);
	return { sagitta: sagittaOf(a, b, through), bias };
}

export function applyCircle(document: CadDocument, circle: { x: number; y: number; radius: number }, sketchId?: string) {
	if (!(circle.radius > 0)) throw new RebuildError('Circle radius has to be positive');
	const sketch = sketchFeature(document, sketchId);
	const hole = document.features.find((feature): feature is HoleFeature => feature.type === 'hole');
	if (!hole) {
		const center = nextId('p', sketch);
		const id = nextId('circle', sketch);
		sketch.points.push({ id: center, x: circle.x, y: circle.y });
		sketch.entities.push({ id, type: 'circle', center, radius: circle.radius });
		return;
	}
	const existing = sketch.entities.find((entity) => entity.id === hole.profile);
	if (existing && existing.type === 'circle') {
		const center = point(sketch, existing.center);
		center.x = circle.x;
		center.y = circle.y;
		existing.radius = circle.radius;
		document.parameters.hole = round(circle.radius * 2);
		return;
	}
	const center = nextId('p', sketch);
	const id = nextId('circle', sketch);
	sketch.points.push({ id: center, x: circle.x, y: circle.y });
	sketch.entities.push({ id, type: 'circle', center, radius: circle.radius });
	sketch.constraints.push({ id: nextId('c', sketch), type: 'distance', a: id, value: 'hole' });
	const profile = sketch.profiles.find((item) => item.role === 'hole');
	if (profile) profile.entities = [id];
	else sketch.profiles.push({ id: 'hole-profile', role: 'hole', entities: [id] });
	hole.profile = id;
	document.parameters.hole = round(circle.radius * 2);
}

export function applyRectangle(document: CadDocument, rect: { x1: number; y1: number; x2: number; y2: number }, sketchId?: string) {
	const width = Math.abs(rect.x2 - rect.x1);
	const depth = Math.abs(rect.y2 - rect.y1);
	if (width < 0.2 || depth < 0.2) throw new RebuildError('Rectangle is too small');
	const sketch = sketchFeature(document, sketchId);
	const outer = sketch.profiles.find((profile) => profile.role === 'outer');
	if (!outer) throw new RebuildError('Sketch needs an outer profile');
	const outerEntities = new Set(outer.entities);
	const outerPoints = outerPointIds(sketch);
	sketch.entities = sketch.entities.filter((entity) => !outerEntities.has(entity.id));
	sketch.points = sketch.points.filter((item) => !outerPoints.has(item.id));
	sketch.constraints = sketch.constraints.filter((constraint) => !constraintUses(constraint, outerEntities, outerPoints));
	const left = Math.min(rect.x1, rect.x2);
	const right = Math.max(rect.x1, rect.x2);
	const bottom = Math.min(rect.y1, rect.y2);
	const top = Math.max(rect.y1, rect.y2);
	sketch.points.push(
		{ id: 'sw', x: left, y: bottom },
		{ id: 'se', x: right, y: bottom },
		{ id: 'ne', x: right, y: top },
		{ id: 'nw', x: left, y: top },
	);
	sketch.entities.push(
		{ id: 'bottom', type: 'line', a: 'sw', b: 'se' },
		{ id: 'right', type: 'line', a: 'se', b: 'ne' },
		{ id: 'top', type: 'line', a: 'ne', b: 'nw' },
		{ id: 'left', type: 'line', a: 'nw', b: 'sw' },
	);
	sketch.constraints.push(
		{ id: nextId('c', sketch), type: 'horizontal', line: 'bottom' },
		{ id: nextId('c', sketch), type: 'horizontal', line: 'top' },
		{ id: nextId('c', sketch), type: 'vertical', line: 'left' },
		{ id: nextId('c', sketch), type: 'vertical', line: 'right' },
		{ id: nextId('c', sketch), type: 'distance', a: 'sw', b: 'se', value: 'width' },
		{ id: nextId('c', sketch), type: 'distance', a: 'se', b: 'ne', value: 'depth' },
	);
	outer.entities = ['bottom', 'right', 'top', 'left'];
	document.parameters.width = round(width);
	document.parameters.depth = round(depth);
}

export function applyTrim(document: CadDocument, pick: { line: string; x: number; y: number }, sketchId?: string) {
	const sketch = sketchFeature(document, sketchId);
	const owner = itemOwning(sketch, pick.line);
	if (owner && owner.kind !== 'line') releaseItem(document, sketch, owner.id);
	const line = requireLine(sketch, pick.line);
	const start = point(sketch, line.a);
	const end = point(sketch, line.b);
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const span = Math.hypot(dx, dy);
	if (span < 0.2) throw new RebuildError('Line is too short');
	const cuts = crossings(sketch, line);
	if (!cuts.length) throw new RebuildError('Trim needs a crossing');
	const along = ((pick.x - start.x) * dx + (pick.y - start.y) * dy) / (span * span);
	const marks = [0, ...cuts, 1];
	let chosen = 0;
	for (let index = 0; index < marks.length - 1; index++) {
		if (along >= marks[index] - 1e-4 && along <= marks[index + 1] + 1e-4) chosen = index;
	}
	const from = marks[chosen];
	const to = marks[chosen + 1];
	if (from <= 1e-4 && to >= 1 - 1e-4) throw new RebuildError('Trim needs a crossing');
	if (owner?.kind === 'line') {
		trimLineItem(document, sketch, owner, from, to);
		return;
	}
	const shared = (id: string) => sketch.entities.some((entity) => entity.id !== line.id && (entity.type === 'circle' ? entity.center === id : entity.a === id || entity.b === id));
	const origin = { x: start.x, y: start.y };
	if (from <= 1e-4) {
		const at = { x: origin.x + dx * to, y: origin.y + dy * to };
		if (shared(line.a) || start.fixed) {
			const moved = nextId('p', sketch);
			sketch.points.push({ id: moved, ...at });
			line.a = moved;
		} else {
			start.x = at.x;
			start.y = at.y;
		}
	} else if (to >= 1 - 1e-4) {
		const at = { x: origin.x + dx * from, y: origin.y + dy * from };
		if (shared(line.b) || end.fixed) {
			const moved = nextId('p', sketch);
			sketch.points.push({ id: moved, ...at });
			line.b = moved;
		} else {
			end.x = at.x;
			end.y = at.y;
		}
	} else {
		const kept = nextId('p', sketch);
		const resumed = nextId('p', sketch, [kept]);
		const far = line.b;
		const keptAt = { x: start.x + dx * from, y: start.y + dy * from };
		const resumeAt = { x: start.x + dx * to, y: start.y + dy * to };
		sketch.points.push({ id: kept, ...keptAt }, { id: resumed, ...resumeAt });
		line.b = kept;
		const created = nextId('line', sketch);
		sketch.entities.push({ id: created, type: 'line', a: resumed, b: far });
		for (const profile of sketch.profiles) {
			const index = profile.entities.indexOf(line.id);
			if (index >= 0) profile.entities.splice(index + 1, 0, created);
		}
	}
	const left = point(sketch, line.a);
	const right = point(sketch, line.b);
	const split = from > 1e-4 && to < 1 - 1e-4;
	if (!split && Math.hypot(right.x - left.x, right.y - left.y) < 0.2) throw new RebuildError('Trim left nothing');
	if (usesItems(sketch)) itemizeLoose(document, sketch);
	else retargetDistances(sketch, document);
}

export function applyMirror(document: CadDocument, mirror: { items: string[]; axis?: string }, sketchId?: string) {
	const sketch = sketchFeature(document, sketchId);
	if (!usesItems(sketch) && !adoptItems(document, sketch)) throw new RebuildError('Mirror needs a sketch of your own. Start a new sketch first');
	mirrorItems(document, sketch, mirror.items, mirror.axis);
}

export function applyOffset(document: CadDocument, offset: { distance: number; item?: string }, sketchId?: string) {
	if (!Number.isFinite(offset.distance) || Math.abs(offset.distance) < 0.05) throw new RebuildError('Offset needs a distance');
	const sketch = sketchFeature(document, sketchId);
	if (usesItems(sketch)) {
		offsetItem(document, sketch, offset.distance, offset.item);
		return;
	}
	const outer = sketch.profiles.find((profile) => profile.role === 'outer');
	if (!outer || outer.entities.length < 3) throw new RebuildError('Offset needs a closed profile');
	const entities = outer.entities.map((id) => {
		const entity = sketch.entities.find((item) => item.id === id);
		if (!entity || entity.type === 'circle') throw new RebuildError('Offset needs straight edges');
		return entity;
	});
	const chained = chain(entities);
	if (chained.some((entity) => entity.type !== 'line')) throw new RebuildError('Offset needs straight edges');
	const corners = chained.map((entity) => point(sketch, entity.a));
	const area = signedArea(corners);
	const sign = area >= 0 ? -1 : 1;
	const moved = corners.map((_, index) => {
		const previous = corners[(index - 1 + corners.length) % corners.length];
		const current = corners[index];
		const following = corners[(index + 1) % corners.length];
		const incoming = shiftedEdge(previous, current, offset.distance, sign);
		const outgoing = shiftedEdge(current, following, offset.distance, sign);
		const hit = lineHit(incoming[0], incoming[1], outgoing[0], outgoing[1]);
		if (!hit) throw new RebuildError('Offset could not turn that corner');
		return {
			x: incoming[0].x + (incoming[1].x - incoming[0].x) * hit.t,
			y: incoming[0].y + (incoming[1].y - incoming[0].y) * hit.t,
		};
	});
	if (moved.some((corner, index) => Math.hypot(corner.x - moved[(index + 1) % moved.length].x, corner.y - moved[(index + 1) % moved.length].y) < 0.2)) {
		throw new RebuildError('Offset collapsed the profile');
	}
	corners.forEach((corner, index) => {
		corner.x = moved[index].x;
		corner.y = moved[index].y;
	});
	retargetDistances(sketch, document);
}

export function crossings(sketch: SketchFeature, line: SketchLine): number[] {
	const start = point(sketch, line.a);
	const end = point(sketch, line.b);
	const marks: number[] = [];
	const span = Math.hypot(end.x - start.x, end.y - start.y) || 1;
	for (const entity of sketch.entities) {
		if (entity.id === line.id) continue;
		if (entity.type === 'line') {
			const from = point(sketch, entity.a);
			const to = point(sketch, entity.b);
			const slack = WELD / (Math.hypot(to.x - from.x, to.y - from.y) || 1);
			const hit = lineHit(start, end, from, to);
			if (!hit || hit.u < -slack || hit.u > 1 + slack) continue;
			marks.push(hit.t);
			continue;
		}
		if (entity.type === 'arc' && entity.bias) {
			const samples = arcPath(point(sketch, entity.a), point(sketch, entity.b), entity.sagitta, 24, entity.bias);
			for (let index = 1; index < samples.length; index++) {
				const hit = lineHit(start, end, samples[index - 1], samples[index]);
				if (!hit || hit.u < -1e-4 || hit.u > 1 + 1e-4) continue;
				marks.push(hit.t);
			}
			continue;
		}
		if (entity.type === 'curve') {
			const samples = curveSamples(entity.points.map((id) => point(sketch, id)), 16);
			for (let index = 1; index < samples.length; index++) {
				const hit = lineHit(start, end, samples[index - 1], samples[index]);
				if (!hit || hit.u < -1e-4 || hit.u > 1 + 1e-4) continue;
				marks.push(hit.t);
			}
			continue;
		}
		const curve = entity.type === 'circle'
			? { centre: point(sketch, entity.center), radius: entity.radius, arc: undefined }
			: arcCircle(point(sketch, entity.a), point(sketch, entity.b), entity.sagitta);
		for (const t of circleHits(start, end, curve.centre, curve.radius)) {
			const at = { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
			if (curve.arc && !onArc(at, curve.arc)) continue;
			marks.push(t);
		}
	}
	const edge = WELD / span;
	const inside = marks.filter((t) => t > edge && t < 1 - edge);
	return [...new Set(inside.map((value) => Math.round(value * 1e6) / 1e6))].sort((left, right) => left - right);
}

export function arcCircle(a: SketchPoint, b: SketchPoint, sagitta: number): { centre: { x: number; y: number }; radius: number; arc: { a: SketchPoint; b: SketchPoint; sagitta: number } } {
	const half = Math.hypot(b.x - a.x, b.y - a.y) / 2;
	const radius = (half * half + sagitta * sagitta) / (2 * Math.abs(sagitta));
	const nx = -(b.y - a.y) / (half * 2);
	const ny = (b.x - a.x) / (half * 2);
	const reach = Math.sign(sagitta) * (Math.abs(sagitta) - radius);
	return { centre: { x: (a.x + b.x) / 2 + nx * reach, y: (a.y + b.y) / 2 + ny * reach }, radius, arc: { a, b, sagitta } };
}

export function onArc(at: { x: number; y: number }, arc: { a: SketchPoint; b: SketchPoint; sagitta: number }): boolean {
	const dx = arc.b.x - arc.a.x;
	const dy = arc.b.y - arc.a.y;
	const side = (at.x - arc.a.x) * -dy + (at.y - arc.a.y) * dx;
	return Math.sign(side) === Math.sign(arc.sagitta) || Math.abs(side) < 1e-9;
}

export function circleHits(start: { x: number; y: number }, end: { x: number; y: number }, centre: { x: number; y: number }, radius: number): number[] {
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const fx = start.x - centre.x;
	const fy = start.y - centre.y;
	const a = dx * dx + dy * dy;
	const b = 2 * (fx * dx + fy * dy);
	const c = fx * fx + fy * fy - radius * radius;
	const disc = b * b - 4 * a * c;
	if (a < 1e-12 || disc < 0) return [];
	const root = Math.sqrt(disc);
	return [(-b - root) / (2 * a), (-b + root) / (2 * a)];
}

export function shiftedEdge(start: SketchPoint, end: SketchPoint, distance: number, sign: number): [{ x: number; y: number }, { x: number; y: number }] {
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const span = Math.hypot(dx, dy) || 1;
	const nx = (-dy / span) * distance * sign;
	const ny = (dx / span) * distance * sign;
	return [
		{ x: start.x + nx, y: start.y + ny },
		{ x: end.x + nx, y: end.y + ny },
	];
}

export function lineHit(
	start: { x: number; y: number },
	end: { x: number; y: number },
	otherStart: { x: number; y: number },
	otherEnd: { x: number; y: number },
): { t: number; u: number } | null {
	const rx = end.x - start.x;
	const ry = end.y - start.y;
	const sx = otherEnd.x - otherStart.x;
	const sy = otherEnd.y - otherStart.y;
	const denominator = rx * sy - ry * sx;
	if (Math.abs(denominator) < 1e-9) return null;
	const qx = otherStart.x - start.x;
	const qy = otherStart.y - start.y;
	return { t: (qx * sy - qy * sx) / denominator, u: (qx * ry - qy * rx) / denominator };
}

export function signedArea(corners: { x: number; y: number }[]): number {
	let sum = 0;
	for (let index = 0; index < corners.length; index++) {
		const current = corners[index];
		const following = corners[(index + 1) % corners.length];
		sum += current.x * following.y - following.x * current.y;
	}
	return sum / 2;
}

export function retargetDistances(sketch: SketchFeature, document: CadDocument) {
	for (const constraint of sketch.constraints) {
		if (constraint.type !== 'distance' || !constraint.b) continue;
		const start = sketch.points.find((item) => item.id === constraint.a);
		const end = sketch.points.find((item) => item.id === constraint.b);
		if (!start || !end) continue;
		const length = round(Math.hypot(start.x - end.x, start.y - end.y));
		if (typeof constraint.value === 'string') {
			if (document.parameters[constraint.value] !== undefined) document.parameters[constraint.value] = length;
		} else constraint.value = length;
	}
}

export function applyConstraint(document: CadDocument, constraint: SketchEdit['constraint'], sketchId?: string) {
	if (!constraint) return;
	const sketch = sketchFeature(document, sketchId);
	const geometry = Object.entries(constraint)
		.filter(([field, value]) => field !== 'type' && typeof value === 'string' && (sketch.points.some((item) => item.id === value) || sketch.entities.some((item) => item.id === value)))
		.map(([, value]) => itemOwning(sketch, value as string));
	const stiff = geometry.find((item) => item && rigid(item));
	if (stiff && geometry.every((item) => item && rigid(item))) throw new RebuildError(`${stiff.id} keeps its shape. Change it in Properties instead`);
	if (constraint.type === 'horizontal' || constraint.type === 'vertical') requireLine(sketch, constraint.line);
	if (constraint.type === 'coincident') {
		point(sketch, constraint.a);
		point(sketch, constraint.b);
	}
	if (constraint.type === 'distance' && constraint.b) {
		point(sketch, constraint.a);
		point(sketch, constraint.b);
	}
	if (constraint.type === 'distance' && !constraint.b) requireCircle(sketch, constraint.a);
	if (constraint.type === 'equal' || constraint.type === 'tangent' || constraint.type === 'angle') {
		requireEntity(sketch, constraint.a);
		requireEntity(sketch, constraint.b);
	}
	if (constraint.type === 'parallel' || constraint.type === 'perpendicular') {
		requireLine(sketch, constraint.a);
		requireLine(sketch, constraint.b);
	}
	if (constraint.type === 'concentric') {
		requireRound(sketch, constraint.a);
		requireRound(sketch, constraint.b);
	}
	if (constraint.type === 'lock') applyLock(sketch, constraint);
	const id = nextId('c', sketch);
	if ((constraint.type === 'distance' || constraint.type === 'angle') && typeof constraint.value === 'number') {
		const name = `${sketch.id}.${id}`;
		document.parameters[name] = constraint.value;
		sketch.constraints.push({ id, ...constraint, value: name });
		return;
	}
	sketch.constraints.push({ id, ...constraint });
}

/** Removes one constraint. A lock also frees the points it held, unless another lock still holds them. */
export function dropConstraint(document: CadDocument, id: string, sketchId?: string) {
	const sketch = sketchFeature(document, sketchId);
	const found = sketch.constraints.find((constraint) => constraint.id === id);

	if (!found) throw new RebuildError('That constraint is not on this sketch');

	sketch.constraints = sketch.constraints.filter((constraint) => constraint.id !== id);
	if ((found.type === 'distance' || found.type === 'angle') && typeof found.value === 'string' && found.value.startsWith(`${sketch.id}.`)) {
		delete document.parameters[found.value];
	}

	if (found.type !== 'lock') return;
	const held = new Set<string>();
	for (const constraint of sketch.constraints) {
		if (constraint.type !== 'lock') continue;
		if (constraint.point) held.add(constraint.point);
		if (!constraint.line) continue;
		const line = sketch.entities.find((entity) => entity.id === constraint.line);
		if (!line || line.type !== 'line') continue;
		held.add(line.a);
		held.add(line.b);
	}
	for (const point of sketch.points) {
		if (point.id === 'origin' || held.has(point.id)) continue;
		if (found.point === point.id || (found.line && sketch.entities.some((entity) => entity.id === found.line && entity.type === 'line' && (entity.a === point.id || entity.b === point.id)))) {
			point.fixed = false;
		}
	}
}

export function applyLock(sketch: SketchFeature, constraint: { point?: string; line?: string }) {
	if (constraint.point) {
		point(sketch, constraint.point).fixed = true;
		return;
	}
	if (constraint.line) {
		const line = requireLine(sketch, constraint.line);
		point(sketch, line.a).fixed = true;
		point(sketch, line.b).fixed = true;
		return;
	}
	throw new RebuildError('Lock needs a point or a line');
}

export function sketchFeature(document: CadDocument, sketchId?: string): SketchFeature {
	const sketch = sketchId
		? document.features.find((feature): feature is SketchFeature => feature.type === 'sketch' && feature.id === sketchId)
		: document.features.find((feature): feature is SketchFeature => feature.type === 'sketch');
	if (!sketch || !sketch.points) throw new RebuildError('This part needs a sketch');
	return sketch;
}

export function requireLine(sketch: SketchFeature, id: string): SketchLine {
	const found = requireEntity(sketch, id);
	if (found.type !== 'line') throw new RebuildError(`${id} is not a line`);
	return found;
}

export function requireRound(sketch: SketchFeature, id: string) {
	const found = requireEntity(sketch, id);
	if (found.type !== 'circle' && found.type !== 'arc') throw new RebuildError('Concentric needs a circle or an arc');
	return found;
}

export function outerPointIds(sketch: SketchFeature): Set<string> {
	const outer = sketch.profiles.find((profile) => profile.role === 'outer');
	const ids = new Set<string>();
	if (!outer) return ids;
	for (const id of outer.entities) {
		const entity = sketch.entities.find((item) => item.id === id);
		if (entity && entity.type !== 'circle') {
			ids.add(entity.a);
			ids.add(entity.b);
		}
	}
	return ids;
}

export function sagittaOf(a: { x: number; y: number }, b: { x: number; y: number }, through: { x: number; y: number }): number {
	const span = Math.hypot(b.x - a.x, b.y - a.y);
	if (span < 0.2) throw new RebuildError('Arc ends have to be apart');
	return bendSagitta(a, b, through);
}

export function nextId(prefix: string, sketch: SketchFeature, reserved: string[] = []): string {
	const taken = new Set<string>([
		...sketch.points.map((item) => item.id),
		...sketch.entities.map((item) => item.id),
		...sketch.constraints.map((item) => item.id),
		...sketch.profiles.map((item) => item.id),
		...(sketch.items || []).map((item) => item.id),
		...reserved,
	]);
	let index = 1;
	while (taken.has(`${prefix}-${index}`)) index += 1;
	return `${prefix}-${index}`;
}

export function round(value: number): number {
	return Math.round(value * 100) / 100;
}
