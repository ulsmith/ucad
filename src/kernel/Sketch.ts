import {
	CadDocument,
	HoleFeature,
	ParameterName,
	Parameters,
	SketchArc,
	SketchConstraint,
	SketchCurve,
	SketchEdit,
	SketchEntity,
	SketchFeature,
	SketchLine,
	SketchPoint,
} from '@/types/model';
import { RebuildError } from '@/kernel/RebuildError';
import { addShape, addText, adoptItems, combineItems, dragItemPoint, insertCurvePoint, itemizeLoose, itemOwning, joinedPointIds, layoutItems, mirrorItems, offsetItem, orderItem, releaseItem, removeItem, rigid, rigidPointIds, setText, shiftItems, syncItems, trimLineItem, turnItem, usesItems, WELD } from '@/kernel/SketchItems';
import { arcCrown, arcPath, loopArc, sagittaOf as bendSagitta, storedBias } from '@/kernel/arcBend';
import { curveSamples } from '@/kernel/curve';

type LoopPoint = { x: number; y: number; sagitta?: number; bias?: number };
type Curve = SketchLine | SketchArc | SketchCurve;
type KeepSize = { lines: { id: string; length: number }[]; circles: { id: string; radius: number }[]; arcs: { id: string; sagitta: number }[] };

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

function drawItem(document: CadDocument, edit: SketchEdit, sketchId?: string) {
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

/**
 * Solves each sketch. Items named in `drive` keep the sizes just edited, and the rest follow.
 * `settle` is set when a constraint was just added, so a one-line rule can still turn that line.
 */
export function solveSketch(document: CadDocument, drive: string[] = [], settle = false): CadDocument {
	const heldDrive = new Set(drive);
	for (const feature of document.features) {
		if (feature.type !== 'sketch') continue;
		layoutItems(feature, document.parameters);
		const driving = [...heldDrive].some((id) => id.startsWith(`${feature.id}:`));
		if (driving) followSketch(feature, heldDrive, document.parameters, settle);
		const held = [...rigidPointIds(feature), ...drivePointIds(feature, heldDrive)].map((id) => feature.points.find((item) => item.id === id)).filter((item): item is SketchPoint => !!item && !item.fixed);
		for (const item of held) item.fixed = true;
		try {
			solveOne(feature, document.parameters, heldDrive, driving ? keepSizes(feature, heldDrive) : undefined);
			feature.free = freedomOf(feature, document.parameters);
		} finally {
			for (const item of held) item.fixed = false;
		}
		syncItems(feature, document.parameters);
	}
	return document;
}

/** Points of the items being edited, so those items stay as the driver. */
function drivePointIds(sketch: SketchFeature, drive: Set<string>): string[] {
	const ids: string[] = [];
	for (const point of sketch.points) {
		const owner = itemOwning(sketch, point.id);
		if (owner && drive.has(`${sketch.id}:${owner.id}`)) ids.push(point.id);
	}
	return ids;
}

/** Moves slave items so each constraint holds, keeping sizes that constraint does not own. */
function followSketch(sketch: SketchFeature, drive: Set<string>, parameters: Parameters, settle: boolean): void {

	if (!usesItems(sketch)) return;

	const held = new Set(drive);
	for (const constraint of sketch.constraints) {
		if (constraint.type !== 'lock') continue;
		if (constraint.point) holdGeometry(sketch, constraint.point, held);
		if (constraint.line) holdGeometry(sketch, constraint.line, held);
	}
	for (let pass = 0; pass < 4; pass++) {
		for (const constraint of sketch.constraints) followOne(sketch, constraint, held, parameters, settle);
	}
}

/** Applies one constraint by moving the free side. */
function followOne(sketch: SketchFeature, constraint: SketchConstraint, held: Set<string>, parameters: Parameters, settle: boolean): void {

	if (constraint.type === 'lock') return;

	if (constraint.type === 'horizontal' || constraint.type === 'vertical') {
		followHeldLine(sketch, constraint.line, held, settle, () => levelLine(sketch, lineOf(sketch, constraint.line), constraint.type === 'horizontal'));

		return;
	}
	if (constraint.type === 'distance' && !constraint.b) {
		followHeldLine(sketch, constraint.a, held, settle, () => {
			requireCircle(sketch, constraint.a).radius = measure(constraint.value, parameters) / 2;
		});

		return;
	}
	if (constraint.type === 'coincident') {
		followPair(sketch, constraint.a, constraint.b, held, (slave, master) => meetPoint(sketch, slave, master));

		return;
	}
	if (constraint.type === 'distance' && constraint.b) {
		followPair(sketch, constraint.a, constraint.b, held, (slave, master) => placeDistance(sketch, slave, master, measure(constraint.value, parameters)));

		return;
	}
	if (constraint.type === 'equal') {
		followPair(sketch, constraint.a, constraint.b, held, (slave, master) => matchSize(sketch, slave, master));

		return;
	}
	if (constraint.type === 'parallel' || constraint.type === 'perpendicular') {
		followPair(sketch, constraint.a, constraint.b, held, (slave, master) => aimLine(sketch, lineOf(sketch, slave), lineOf(sketch, master), constraint.type === 'perpendicular'));

		return;
	}
	if (constraint.type === 'angle') {
		followPair(sketch, constraint.a, constraint.b, held, (slave, master) => {
			const turn = (measure(constraint.value, parameters) * Math.PI) / 180;
			const masterLine = lineOf(sketch, master);
			const slaveLine = lineOf(sketch, slave);
			const angle = slave === constraint.b ? angleOf(sketch, masterLine) + turn : angleOf(sketch, masterLine) - turn;
			aimAlong(sketch, slaveLine, Math.cos(angle), Math.sin(angle));
		});

		return;
	}
	if (constraint.type === 'concentric') {
		followPair(sketch, constraint.a, constraint.b, held, (slave, master) => shareCenter(sketch, slave, master));

		return;
	}
	if (constraint.type === 'tangent') followPair(sketch, constraint.a, constraint.b, held, (slave, master) => touch(sketch, slave, master));
}

/** Turns or resizes a one-item line or circle, unless an edit is holding it. */
function followHeldLine(sketch: SketchFeature, id: string, held: Set<string>, settle: boolean, apply: () => void): void {
	const owner = itemOwning(sketch, id);

	if (owner && rigid(owner)) return;

	if (geometryHeld(sketch, id, held) && !settle) return;

	apply();
	holdGeometry(sketch, id, held);
}

/** Moves the free side of a two-item constraint. The first pick stays when neither side is held. */
function followPair(sketch: SketchFeature, a: string, b: string, held: Set<string>, move: (slave: string, master: string) => void): void {
	const holdA = geometryHeld(sketch, a, held);
	const holdB = geometryHeld(sketch, b, held);
	if (holdA && holdB) return;

	if (holdB && !holdA) {
		move(a, b);
		holdGeometry(sketch, a, held);

		return;
	}
	move(b, a);
	holdGeometry(sketch, a, held);
	holdGeometry(sketch, b, held);
}

/** True when this point or entity belongs to a driven, locked, or rigid item. */
function geometryHeld(sketch: SketchFeature, geometryId: string, held: Set<string>): boolean {
	const owner = itemOwning(sketch, geometryId);

	if (owner && rigid(owner)) return true;

	if (owner && held.has(`${sketch.id}:${owner.id}`)) return true;

	const points = itemPoints(sketch, geometryId);
	return points.length > 0 && points.every((item) => item.fixed);
}

/** Marks the item that owns this point or entity as already placed. */
function holdGeometry(sketch: SketchFeature, geometryId: string, held: Set<string>): void {
	const owner = itemOwning(sketch, geometryId);
	if (owner) held.add(`${sketch.id}:${owner.id}`);
}

/** Points of the item that owns this geometry, or the point itself. */
function itemPoints(sketch: SketchFeature, geometryId: string): SketchPoint[] {
	const owner = itemOwning(sketch, geometryId);

	if (!owner) {
		const found = sketch.points.find((item) => item.id === geometryId);

		if (found) return [found];

		const entity = sketch.entities.find((item) => item.id === geometryId);

		if (!entity) return [];

		if (entity.type === 'circle') return [point(sketch, entity.center)];

		if (entity.type === 'curve') return entity.points.map((id) => point(sketch, id));

		return [point(sketch, entity.a), point(sketch, entity.b)];
	}
	return sketch.points.filter((item) => itemOwning(sketch, item.id)?.id === owner.id);
}

/** Slides a whole item, unless a lock or a rigid shape holds one of its points. */
function shiftItem(sketch: SketchFeature, geometryId: string, dx: number, dy: number): boolean {
	const owner = itemOwning(sketch, geometryId);
	if (owner && rigid(owner)) return false;

	const points = itemPoints(sketch, geometryId);

	if (!points.length || points.some((item) => item.fixed)) return false;

	for (const item of points) {
		item.x += dx;
		item.y += dy;
	}
	return true;
}

/** Moves the slave point onto the master, sliding the slave item when it can. */
function meetPoint(sketch: SketchFeature, slaveId: string, masterId: string): void {
	const slave = point(sketch, slaveId);
	const master = point(sketch, masterId);
	if (shiftItem(sketch, slaveId, master.x - slave.x, master.y - slave.y)) return;

	if (slave.fixed) return;

	slave.x = master.x;
	slave.y = master.y;
}

/** Moves the slave point so it sits at `gap` from the master. */
function placeDistance(sketch: SketchFeature, slaveId: string, masterId: string, gap: number): void {
	const slave = point(sketch, slaveId);
	const master = point(sketch, masterId);
	if (slave.fixed) return;

	let dx = slave.x - master.x;
	let dy = slave.y - master.y;
	let span = Math.hypot(dx, dy);
	if (span < 1e-9) {
		dx = 1;
		dy = 0;
		span = 1;
	}
	slave.x = master.x + (dx / span) * gap;
	slave.y = master.y + (dy / span) * gap;
}

/** Makes the slave the same length, radius, or sagitta as the master. */
function matchSize(sketch: SketchFeature, slaveId: string, masterId: string): void {
	const slave = requireEntity(sketch, slaveId);
	const master = requireEntity(sketch, masterId);
	if (slave.type === 'line' && master.type === 'line') {
		scaleLine(sketch, slave, lengthOf(sketch, master));

		return;
	}
	if (slave.type === 'circle' && master.type === 'circle') {
		slave.radius = master.radius;

		return;
	}
	if (slave.type === 'arc' && master.type === 'arc') slave.sagitta = (Math.sign(slave.sagitta) || 1) * Math.abs(master.sagitta);
}

/** Turns the slave line to the master direction, or square to it, and keeps the slave length. */
function aimLine(sketch: SketchFeature, slave: SketchLine, master: SketchLine, square: boolean): void {
	const a = point(sketch, master.a);
	const b = point(sketch, master.b);
	let dx = b.x - a.x;
	let dy = b.y - a.y;
	if (square) {
		const start = point(sketch, slave.a);
		const end = point(sketch, slave.b);
		const plus = (end.x - start.x) * -dy + (end.y - start.y) * dx;
		const minus = (end.x - start.x) * dy + (end.y - start.y) * -dx;
		if (plus >= minus) {
			dx = -(b.y - a.y);
			dy = b.x - a.x;
		} else {
			dx = b.y - a.y;
			dy = -(b.x - a.x);
		}
	}
	aimAlong(sketch, slave, dx, dy);
}

/** Points a line along `dx, dy` and keeps its length. */
function aimAlong(sketch: SketchFeature, line: SketchLine, dx: number, dy: number): void {
	const start = point(sketch, line.a);
	const end = point(sketch, line.b);
	const length = Math.hypot(end.x - start.x, end.y - start.y);
	const span = Math.hypot(dx, dy) || 1;
	let ux = dx / span;
	let uy = dy / span;
	if ((end.x - start.x) * ux + (end.y - start.y) * uy < 0) {
		ux = -ux;
		uy = -uy;
	}
	if (!end.fixed) {
		end.x = start.x + ux * length;
		end.y = start.y + uy * length;

		return;
	}

	if (start.fixed) return;

	start.x = end.x - ux * length;
	start.y = end.y - uy * length;
}

/** Makes a line level or upright and keeps its length. */
function levelLine(sketch: SketchFeature, line: SketchLine, horizontal: boolean): void {
	const start = point(sketch, line.a);
	const end = point(sketch, line.b);
	const length = Math.hypot(end.x - start.x, end.y - start.y);
	if (horizontal) {
		const sign = end.x - start.x < 0 ? -1 : 1;
		if (!end.fixed) {
			end.x = start.x + sign * length;
			end.y = start.y;

			return;
		}

		if (start.fixed) return;

		start.x = end.x - sign * length;
		start.y = end.y;

		return;
	}
	const sign = end.y - start.y < 0 ? -1 : 1;
	if (!end.fixed) {
		end.x = start.x;
		end.y = start.y + sign * length;

		return;
	}

	if (start.fixed) return;

	start.x = end.x;
	start.y = end.y - sign * length;
}

/** Sets a line to `length` and keeps its direction. */
function scaleLine(sketch: SketchFeature, line: SketchLine, length: number): void {
	const start = point(sketch, line.a);
	const end = point(sketch, line.b);
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const span = Math.hypot(dx, dy);
	if (span < 1e-9) return;

	if (!end.fixed) {
		end.x = start.x + (dx / span) * length;
		end.y = start.y + (dy / span) * length;

		return;
	}

	if (start.fixed) return;

	start.x = end.x - (dx / span) * length;
	start.y = end.y - (dy / span) * length;
}

/** Slides the slave so its centre sits on the master centre, and keeps its size. */
function shareCenter(sketch: SketchFeature, slaveId: string, masterId: string): void {
	const slave = roundCenter(sketch, slaveId);
	const master = roundCenter(sketch, masterId);
	shiftItem(sketch, slaveId, master.x - slave.x, master.y - slave.y);
}

/** Moves the slave so it touches the master, and keeps both sizes. */
function touch(sketch: SketchFeature, slaveId: string, masterId: string): void {
	const slave = requireEntity(sketch, slaveId);
	const master = requireEntity(sketch, masterId);
	if (slave.type === 'circle' && master.type === 'line') {
		sitOnLine(sketch, slave, master);

		return;
	}
	if (slave.type === 'line' && master.type === 'circle') {
		slideToCircle(sketch, slave, master);

		return;
	}
	if (slave.type === 'circle' && master.type === 'circle') sitOnCircle(sketch, slave, master);
}

/** Moves a circle centre so the circle touches the line, and keeps the radius. */
function sitOnLine(sketch: SketchFeature, circle: Extract<SketchEntity, { type: 'circle' }>, line: SketchLine): void {
	const center = point(sketch, circle.center);
	if (center.fixed) return;

	const start = point(sketch, line.a);
	const end = point(sketch, line.b);
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const span = Math.hypot(dx, dy) || 1e-9;
	const signed = ((center.y - start.y) * dx - (center.x - start.x) * dy) / span;
	const side = Math.sign(signed) || 1;
	const nx = -dy / span;
	const ny = dx / span;
	const shift = side * circle.radius - signed;
	center.x += nx * shift;
	center.y += ny * shift;
}

/** Slides a line so it touches the circle, and keeps the line length and direction. */
function slideToCircle(sketch: SketchFeature, line: SketchLine, circle: Extract<SketchEntity, { type: 'circle' }>): void {
	const start = point(sketch, line.a);
	const end = point(sketch, line.b);
	const center = point(sketch, circle.center);
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const span = Math.hypot(dx, dy) || 1e-9;
	const signed = ((center.y - start.y) * dx - (center.x - start.x) * dy) / span;
	const side = Math.sign(signed) || 1;
	const nx = -dy / span;
	const ny = dx / span;
	shiftItem(sketch, line.id, nx * (signed - side * circle.radius), ny * (signed - side * circle.radius));
}

/** Moves a circle so it touches the other circle, and keeps both radii. */
function sitOnCircle(sketch: SketchFeature, slave: Extract<SketchEntity, { type: 'circle' }>, master: Extract<SketchEntity, { type: 'circle' }>): void {
	const from = point(sketch, master.center);
	const to = point(sketch, slave.center);
	let dx = to.x - from.x;
	let dy = to.y - from.y;
	let span = Math.hypot(dx, dy);
	if (span < 1e-9) {
		dx = 1;
		dy = 0;
		span = 1;
	}
	const external = slave.radius + master.radius;
	const internal = Math.abs(slave.radius - master.radius);
	const want = Math.abs(span - external) <= Math.abs(span - internal) ? external : internal;
	shiftItem(sketch, slave.id, from.x + (dx / span) * want - to.x, from.y + (dy / span) * want - to.y);
}

/** Sizes a driven solve should keep on items that are not the driver. */
function keepSizes(sketch: SketchFeature, drive: Set<string>): KeepSize {
	const keep: KeepSize = { lines: [], circles: [], arcs: [] };
	if (!usesItems(sketch)) return keep;

	for (const entity of sketch.entities) {
		const owner = itemOwning(sketch, entity.id);

		if (owner && drive.has(`${sketch.id}:${owner.id}`)) continue;

		if (owner && rigid(owner)) continue;
		if (entity.type === 'line') keep.lines.push({ id: entity.id, length: lengthOf(sketch, entity) });
		if (entity.type === 'circle') keep.circles.push({ id: entity.id, radius: entity.radius });
		if (entity.type === 'arc') keep.arcs.push({ id: entity.id, sagitta: entity.sagitta });
	}
	return keep;
}

function solveOne(sketch: SketchFeature, parameters: Parameters, drive: Set<string>, keep?: KeepSize) {
	applyLocks(sketch);
	applyDrivers(sketch, parameters);
	const locked = placeCentered(sketch, parameters);
	try {
		const variables = collectVariables(sketch, drive);
		if (!variables.length) return;
		let lambda = 1e-2;
		let error = residualSize(sketch, parameters, keep);
		for (let iteration = 0; iteration < 60; iteration++) {
			if (error < 1e-4) return;
			const { residuals, jacobian } = differentiate(sketch, parameters, variables, keep);
			const step = levenberg(jacobian, residuals, lambda);
			if (!step) {
				lambda = Math.min(lambda * 4, 1e6);
				continue;
			}
			const snapshot = takeSnapshot(sketch);
			applyStep(sketch, variables, step);
			applyDrivers(sketch, parameters);
			const next = residualSize(sketch, parameters, keep);
			if (next < error) {
				error = next;
				lambda = Math.max(lambda * 0.3, 1e-6);
			} else {
				restoreSnapshot(sketch, snapshot);
				lambda = Math.min(lambda * 4, 1e6);
			}
		}
		if (error > 1e-3) throw new RebuildError('Sketch could not solve. A constraint is fighting another one');
	} finally {
		for (const id of locked) {
			const item = sketch.points.find((point) => point.id === id);
			if (item) item.fixed = false;
		}
	}
}

function placeCentered(sketch: SketchFeature, parameters: Parameters): string[] {
	if (!centered(sketch)) return [];
	const ids = ['sw', 'se', 'ne', 'nw'];
	if (!ids.every((id) => sketch.points.some((item) => item.id === id))) return [];
	const halfWidth = parameters.width / 2;
	const halfDepth = parameters.depth / 2;
	const placed: Record<string, [number, number]> = {
		sw: [-halfWidth, -halfDepth],
		se: [halfWidth, -halfDepth],
		ne: [halfWidth, halfDepth],
		nw: [-halfWidth, halfDepth],
	};
	const locked: string[] = [];
	for (const id of ids) {
		const item = point(sketch, id);
		item.x = placed[id][0];
		item.y = placed[id][1];
		if (!item.fixed) {
			item.fixed = true;
			locked.push(id);
		}
	}
	return locked;
}

export function sealProfile(sketch: SketchFeature): void {
	if (usesItems(sketch)) return;
	weldCoincident(sketch);
	const outer = sketch.profiles.find((profile) => profile.role === 'outer');
	if (!outer || outer.entities.length >= 3) return;
	const loop = closedChain(sketch);
	if (loop) outer.entities = loop;
}

function weldCoincident(sketch: SketchFeature, tolerance = 0.5): void {
	const root = new Map<string, string>();
	const find = (id: string): string => {
		let cursor = id;
		const seen = new Set<string>();
		while (root.has(cursor) && !seen.has(cursor)) {
			seen.add(cursor);
			cursor = root.get(cursor) as string;
		}
		return cursor;
	};
	const endpoints = new Set<string>();
	for (const entity of sketch.entities) {
		if (entity.type === 'line' || entity.type === 'arc') {
			endpoints.add(entity.a);
			endpoints.add(entity.b);
		}
	}
	const candidates = sketch.points.filter((item) => endpoints.has(item.id));
	const byId = new Map(sketch.points.map((item) => [item.id, item]));
	for (let left = 0; left < candidates.length; left++) {
		for (let right = left + 1; right < candidates.length; right++) {
			const a = candidates[left];
			const b = candidates[right];
			if (Math.hypot(a.x - b.x, a.y - b.y) > tolerance) continue;
			const leftRoot = find(a.id);
			const rightRoot = find(b.id);
			if (leftRoot === rightRoot) continue;
			if (byId.get(rightRoot)?.fixed && !byId.get(leftRoot)?.fixed) root.set(leftRoot, rightRoot);
			else root.set(rightRoot, leftRoot);
		}
	}
	if (!root.size) return;
	const mapId = (id: string) => find(id);
	for (const entity of sketch.entities) {
		if (entity.type === 'circle') entity.center = mapId(entity.center);
		else if (entity.type === 'curve') {
			entity.points = entity.points.map(mapId);
			entity.a = entity.points[0];
			entity.b = entity.points[entity.points.length - 1];
		} else {
			entity.a = mapId(entity.a);
			entity.b = mapId(entity.b);
		}
	}
	const collapsed = new Set<string>();
	for (const entity of sketch.entities) if (entity.type !== 'circle' && entity.type !== 'curve' && entity.a === entity.b) collapsed.add(entity.id);
	if (collapsed.size) {
		sketch.entities = sketch.entities.filter((entity) => !collapsed.has(entity.id));
		for (const profile of sketch.profiles) profile.entities = profile.entities.filter((id) => !collapsed.has(id));
		sketch.constraints = sketch.constraints.filter((constraint) => !constraintUses(constraint, collapsed, new Set()));
	}
	const gone = new Set(sketch.points.map((item) => item.id).filter((id) => mapId(id) !== id));
	sketch.points = sketch.points.filter((item) => !gone.has(item.id));
	const references = new Set(['a', 'b', 'line', 'point', 'at']);
	for (const constraint of sketch.constraints) {
		for (const key of Object.keys(constraint) as (keyof SketchConstraint)[]) {
			const value = constraint[key];
			if (references.has(key) && typeof value === 'string' && gone.has(value)) (constraint as unknown as Record<string, string>)[key] = mapId(value);
		}
	}
}

function closedChain(sketch: SketchFeature): string[] | null {
	const curves = sketch.entities.filter((entity): entity is SketchLine | SketchArc => {
		if (entity.type !== 'line' && entity.type !== 'arc') return false;
		return entity.a !== entity.b;
	});
	if (curves.length < 3) return null;
	const joined = new Map<string, typeof curves>();
	for (const curve of curves) {
		for (const end of [curve.a, curve.b]) {
			const list = joined.get(end) || [];
			list.push(curve);
			joined.set(end, list);
		}
	}
	let best: string[] | null = null;
	for (const first of curves) {
		const chain = [first.id];
		const used = new Set([first.id]);
		let cursor = first.b;
		while (chain.length <= curves.length) {
			if (cursor === first.a && chain.length >= 3) {
				if (!best || chain.length > best.length) best = [...chain];
				break;
			}
			const next = (joined.get(cursor) || []).find((item) => !used.has(item.id));
			if (!next) break;
			used.add(next.id);
			chain.push(next.id);
			cursor = next.a === cursor ? next.b : next.a;
		}
	}
	return best;
}

export function plateLoop(sketch: SketchFeature): LoopPoint[] {
	const outer = sketch.profiles.find((profile) => profile.role === 'outer');
	if (!outer) throw new RebuildError('Sketch needs an outer profile');
	const entities = outer.entities.map((id) => {
		const entity = sketch.entities.find((item) => item.id === id);
		if (!entity || entity.type === 'circle') throw new RebuildError('The outer profile has to be lines and arcs');
		return entity;
	});
	const chained = chain(entities);
	if (chained[chained.length - 1].type !== 'line') throw new RebuildError('The last segment of the outer profile has to be a line');
	const start = point(sketch, chained[0].a);
	const loop: LoopPoint[] = [{ x: start.x, y: start.y }];
	for (const entity of chained.slice(0, -1)) loop.push(...segmentPoints(sketch, entity));
	return loop;
}

export function sketchPath(sketch: SketchFeature): LoopPoint[] {
	const entities = sketch.entities.filter((entity): entity is Curve => entity.type !== 'circle');
	if (!entities.length) throw new RebuildError('Sweep needs a path');
	const unused = entities.map((entity) => ({ ...entity }));
	const ordered: Curve[] = [unused.shift() as Curve];
	const meets = (left: string, right: string) => {
		if (left === right) return true;
		const one = point(sketch, left);
		const other = point(sketch, right);
		return Math.hypot(one.x - other.x, one.y - other.y) < WELD;
	};
	while (unused.length) {
		const end = ordered[ordered.length - 1].b;
		const index = unused.findIndex((entity) => meets(entity.a, end) || meets(entity.b, end));
		if (index < 0) break;
		const entity = unused.splice(index, 1)[0];
		if (!meets(entity.a, end)) ordered.push(reverseCurve(entity));
		else ordered.push(entity);
	}
	const start = point(sketch, ordered[0].a);
	const path: LoopPoint[] = [{ x: start.x, y: start.y }];
	for (const entity of ordered) path.push(...segmentPoints(sketch, entity));
	return path;
}

function segmentPoints(sketch: SketchFeature, entity: Curve): LoopPoint[] {
	if (entity.type === 'curve') {
		const fit = entity.points.map((id) => point(sketch, id));
		return curveSamples(fit, 16).slice(1).map((sample) => ({ x: sample.x, y: sample.y }));
	}
	const end = point(sketch, entity.b);
	return [entity.type === 'arc' ? loopArc(end, entity.sagitta, entity.bias) : { x: end.x, y: end.y }];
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

function applyDrag(document: CadDocument, drag: { point: string; x: number; y: number }, sketchId?: string) {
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

function applyShift(document: CadDocument, shift: { points: { id: string; x: number; y: number }[] }, sketchId?: string) {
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

function applyLine(document: CadDocument, line: { x1: number; y1: number; x2: number; y2: number }, sketchId?: string) {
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

function nearPoint(sketch: SketchFeature, x: number, y: number, tolerance = 0.5): SketchPoint | undefined {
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

function applyArc(document: CadDocument, arc: { x1: number; y1: number; x2: number; y2: number; x3: number; y3: number; bias?: number }, sketchId?: string) {
	const { sagitta, bias } = bendOf(arc);
	if (Math.abs(sagitta) < 0.05) throw new RebuildError('Arc is too flat');
	const sketch = sketchFeature(document, sketchId);
	const a = nextId('p', sketch);
	const b = nextId('p', sketch, [a]);
	sketch.points.push({ id: a, x: arc.x1, y: arc.y1 }, { id: b, x: arc.x2, y: arc.y2 });
	sketch.entities.push({ id: nextId('arc', sketch), type: 'arc', a, b, sagitta, ...(bias ? { bias } : {}) });
	sealProfile(sketch);
}

function bendOf(arc: { x1: number; y1: number; x2: number; y2: number; x3: number; y3: number; bias?: number }) {
	const a = { x: arc.x1, y: arc.y1 };
	const b = { x: arc.x2, y: arc.y2 };
	const through = { x: arc.x3, y: arc.y3 };
	const given = arc.bias;
	const bias = typeof given === 'number' && Number.isFinite(given) ? storedBias(given) : arcCrown(a, b, through);
	return { sagitta: sagittaOf(a, b, through), bias };
}

function applyCircle(document: CadDocument, circle: { x: number; y: number; radius: number }, sketchId?: string) {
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

function applyRectangle(document: CadDocument, rect: { x1: number; y1: number; x2: number; y2: number }, sketchId?: string) {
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

function applyTrim(document: CadDocument, pick: { line: string; x: number; y: number }, sketchId?: string) {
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

function applyMirror(document: CadDocument, mirror: { items: string[]; axis?: string }, sketchId?: string) {
	const sketch = sketchFeature(document, sketchId);
	if (!usesItems(sketch) && !adoptItems(document, sketch)) throw new RebuildError('Mirror needs a sketch of your own. Start a new sketch first');
	mirrorItems(document, sketch, mirror.items, mirror.axis);
}

function applyOffset(document: CadDocument, offset: { distance: number; item?: string }, sketchId?: string) {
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

function crossings(sketch: SketchFeature, line: SketchLine): number[] {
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

function arcCircle(a: SketchPoint, b: SketchPoint, sagitta: number): { centre: { x: number; y: number }; radius: number; arc: { a: SketchPoint; b: SketchPoint; sagitta: number } } {
	const half = Math.hypot(b.x - a.x, b.y - a.y) / 2;
	const radius = (half * half + sagitta * sagitta) / (2 * Math.abs(sagitta));
	const nx = -(b.y - a.y) / (half * 2);
	const ny = (b.x - a.x) / (half * 2);
	const reach = Math.sign(sagitta) * (Math.abs(sagitta) - radius);
	return { centre: { x: (a.x + b.x) / 2 + nx * reach, y: (a.y + b.y) / 2 + ny * reach }, radius, arc: { a, b, sagitta } };
}

function onArc(at: { x: number; y: number }, arc: { a: SketchPoint; b: SketchPoint; sagitta: number }): boolean {
	const dx = arc.b.x - arc.a.x;
	const dy = arc.b.y - arc.a.y;
	const side = (at.x - arc.a.x) * -dy + (at.y - arc.a.y) * dx;
	return Math.sign(side) === Math.sign(arc.sagitta) || Math.abs(side) < 1e-9;
}

function circleHits(start: { x: number; y: number }, end: { x: number; y: number }, centre: { x: number; y: number }, radius: number): number[] {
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

function shiftedEdge(start: SketchPoint, end: SketchPoint, distance: number, sign: number): [{ x: number; y: number }, { x: number; y: number }] {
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

function lineHit(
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

function signedArea(corners: { x: number; y: number }[]): number {
	let sum = 0;
	for (let index = 0; index < corners.length; index++) {
		const current = corners[index];
		const following = corners[(index + 1) % corners.length];
		sum += current.x * following.y - following.x * current.y;
	}
	return sum / 2;
}

function retargetDistances(sketch: SketchFeature, document: CadDocument) {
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

function applyConstraint(document: CadDocument, constraint: SketchEdit['constraint'], sketchId?: string) {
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
function dropConstraint(document: CadDocument, id: string, sketchId?: string) {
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

function applyLock(sketch: SketchFeature, constraint: { point?: string; line?: string }) {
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

function applyLocks(sketch: SketchFeature) {
	for (const constraint of sketch.constraints) {
		if (constraint.type !== 'lock') continue;
		if (constraint.point) {
			const item = sketch.points.find((point) => point.id === constraint.point);
			if (item) item.fixed = true;
		}
		if (constraint.line) {
			const line = sketch.entities.find((entity) => entity.id === constraint.line);
			if (!line || line.type !== 'line') continue;
			const start = sketch.points.find((point) => point.id === line.a);
			const end = sketch.points.find((point) => point.id === line.b);
			if (start) start.fixed = true;
			if (end) end.fixed = true;
		}
	}
}

function collectVariables(sketch: SketchFeature, drive: Set<string> = new Set()): Variable[] {
	const variables: Variable[] = [];
	for (const item of sketch.points) {
		if (item.fixed) continue;
		variables.push({ kind: 'x', point: item.id }, { kind: 'y', point: item.id });
	}
	const driven = drivenCircles(sketch);
	const heldArcs = new Set<string>();
	for (const item of sketch.items || []) {
		if (!drive.has(`${sketch.id}:${item.id}`)) continue;
		driven.add(`${item.id}-e0`);
		heldArcs.add(`${item.id}-e0`);
	}
	const mentioned = mentionedEntities(sketch);
	for (const entity of sketch.entities) {
		if (entity.type === 'circle' && !driven.has(entity.id) && mentioned.has(entity.id)) variables.push({ kind: 'radius', circle: entity.id });
		if (entity.type === 'arc' && mentioned.has(entity.id) && !heldArcs.has(entity.id)) variables.push({ kind: 'sagitta', arc: entity.id });
	}
	return variables;
}

type Variable = { kind: 'x'; point: string } | { kind: 'y'; point: string } | { kind: 'radius'; circle: string } | { kind: 'sagitta'; arc: string };

function differentiate(sketch: SketchFeature, parameters: Parameters, variables: Variable[], keep?: KeepSize) {
	const residuals = evaluate(sketch, parameters, keep);
	const jacobian = residuals.map(() => Array(variables.length).fill(0));
	const snapshot = takeSnapshot(sketch);
	for (let column = 0; column < variables.length; column++) {
		applyStep(sketch, [variables[column]], [1e-6]);
		const shifted = evaluate(sketch, parameters, keep);
		for (let row = 0; row < shifted.length; row++) jacobian[row][column] = (shifted[row] - residuals[row]) / 1e-6;
		restoreSnapshot(sketch, snapshot);
	}
	return { residuals, jacobian };
}

function evaluate(sketch: SketchFeature, parameters: Parameters, keep?: KeepSize): number[] {
	const residuals: number[] = [];
	for (const constraint of sketch.constraints) {
		if (constraint.type === 'horizontal') residuals.push(point(sketch, lineOf(sketch, constraint.line).b).y - point(sketch, lineOf(sketch, constraint.line).a).y);
		if (constraint.type === 'vertical') residuals.push(point(sketch, lineOf(sketch, constraint.line).b).x - point(sketch, lineOf(sketch, constraint.line).a).x);
		if (constraint.type === 'coincident' && constraint.at) {
			const a = point(sketch, constraint.a);
			const b = point(sketch, constraint.b);
			const at = point(sketch, constraint.at);
			residuals.push((a.x + b.x) / 2 - at.x, (a.y + b.y) / 2 - at.y);
		} else if (constraint.type === 'coincident') {
			const a = point(sketch, constraint.a);
			const b = point(sketch, constraint.b);
			residuals.push(a.x - b.x, a.y - b.y);
		}
		if (constraint.type === 'distance' && constraint.b) {
			const a = point(sketch, constraint.a);
			const b = point(sketch, constraint.b);
			residuals.push(Math.hypot(a.x - b.x, a.y - b.y) - measure(constraint.value, parameters));
		}
		if (constraint.type === 'distance' && !constraint.b) {
			const circle = requireCircle(sketch, constraint.a);
			residuals.push(circle.radius * 2 - measure(constraint.value, parameters));
		}
		if (constraint.type === 'equal') residuals.push(measureEntity(sketch, constraint.a) - measureEntity(sketch, constraint.b));
		if (constraint.type === 'angle') {
			const first = lineOf(sketch, constraint.a);
			const second = lineOf(sketch, constraint.b);
			const scale = Math.max(lengthOf(sketch, first), lengthOf(sketch, second), 1);
			residuals.push(wrap(angleOf(sketch, second) - angleOf(sketch, first) - (measure(constraint.value, parameters) * Math.PI) / 180) * scale);
		}
		if (constraint.type === 'tangent') residuals.push(tangentResidual(sketch, constraint.a, constraint.b));
		if (constraint.type === 'parallel') residuals.push(directionResidual(sketch, constraint.a, constraint.b, 'parallel'));
		if (constraint.type === 'perpendicular') residuals.push(directionResidual(sketch, constraint.a, constraint.b, 'perpendicular'));
		if (constraint.type === 'concentric') {
			const a = roundCenter(sketch, constraint.a);
			const b = roundCenter(sketch, constraint.b);
			residuals.push(a.x - b.x, a.y - b.y);
		}
	}
	if (keep) {
		for (const line of keep.lines) residuals.push(lengthOf(sketch, lineOf(sketch, line.id)) - line.length);
		for (const circle of keep.circles) residuals.push(requireCircle(sketch, circle.id).radius - circle.radius);
		for (const arc of keep.arcs) {
			const entity = requireEntity(sketch, arc.id);
			if (entity.type === 'arc') residuals.push(entity.sagitta - arc.sagitta);
		}
	}
	return residuals;
}

function directionResidual(sketch: SketchFeature, aId: string, bId: string, kind: 'parallel' | 'perpendicular'): number {
	const a = lineOf(sketch, aId);
	const b = lineOf(sketch, bId);
	const a0 = point(sketch, a.a);
	const a1 = point(sketch, a.b);
	const b0 = point(sketch, b.a);
	const b1 = point(sketch, b.b);
	const ax = a1.x - a0.x;
	const ay = a1.y - a0.y;
	const bx = b1.x - b0.x;
	const by = b1.y - b0.y;
	const al = Math.hypot(ax, ay) || 1e-9;
	const bl = Math.hypot(bx, by) || 1e-9;
	const scale = Math.max(al, bl, 1);
	if (kind === 'parallel') return ((ax / al) * (by / bl) - (ay / al) * (bx / bl)) * scale;
	return ((ax * bx + ay * by) / (al * bl)) * scale;
}

function freedomOf(sketch: SketchFeature, parameters: Parameters): number {
	applyLocks(sketch);
	const variables = collectVariables(sketch);
	if (!variables.length) return 0;
	const { jacobian } = differentiate(sketch, parameters, variables);
	if (!jacobian.length) return variables.length;
	return Math.max(0, variables.length - matrixRank(jacobian));
}

function matrixRank(matrix: number[][]): number {
	const rows = matrix.map((row) => [...row]);
	const rowCount = rows.length;
	const columnCount = rows[0]?.length || 0;
	if (!rowCount || !columnCount) return 0;
	let rank = 0;
	for (let column = 0; column < columnCount && rank < rowCount; column++) {
		let pivot = -1;
		let best = 1e-6;
		for (let row = rank; row < rowCount; row++) {
			const value = Math.abs(rows[row][column]);
			if (value > best) {
				best = value;
				pivot = row;
			}
		}
		if (pivot < 0) continue;
		[rows[rank], rows[pivot]] = [rows[pivot], rows[rank]];
		const divisor = rows[rank][column];
		for (let cell = column; cell < columnCount; cell++) rows[rank][cell] /= divisor;
		for (let row = 0; row < rowCount; row++) {
			if (row === rank) continue;
			const factor = rows[row][column];
			if (!factor) continue;
			for (let cell = column; cell < columnCount; cell++) rows[row][cell] -= factor * rows[rank][cell];
		}
		rank += 1;
	}
	return rank;
}

function tangentResidual(sketch: SketchFeature, aId: string, bId: string): number {
	const a = requireEntity(sketch, aId);
	const b = requireEntity(sketch, bId);
	const line = a.type === 'line' ? a : b.type === 'line' ? b : null;
	const circles = [a, b].filter((entity) => entity.type === 'circle');
	if (line && circles.length === 1 && circles[0].type === 'circle') {
		const center = point(sketch, circles[0].center);
		const start = point(sketch, line.a);
		const end = point(sketch, line.b);
		const dx = end.x - start.x;
		const dy = end.y - start.y;
		const span = Math.hypot(dx, dy) || 1e-9;
		const signed = ((center.y - start.y) * dx - (center.x - start.x) * dy) / span;
		const side = Math.sign(signed) || 1;
		return signed - side * circles[0].radius;
	}
	if (a.type === 'circle' && b.type === 'circle') {
		const ca = point(sketch, a.center);
		const cb = point(sketch, b.center);
		const distance = Math.hypot(ca.x - cb.x, ca.y - cb.y);
		const external = Math.abs(distance - (a.radius + b.radius));
		const internal = Math.abs(distance - Math.abs(a.radius - b.radius));
		return Math.min(external, internal);
	}
	throw new RebuildError('Tangent needs a line and a circle, or two circles');
}

function levenberg(jacobian: number[][], residuals: number[], lambda: number): number[] | null {
	const rows = jacobian.length;
	const columns = jacobian[0]?.length || 0;
	if (!columns) return [];
	const normal = Array.from({ length: columns }, () => Array(columns).fill(0));
	const rhs = Array(columns).fill(0);
	for (let row = 0; row < rows; row++) {
		for (let a = 0; a < columns; a++) {
			rhs[a] += jacobian[row][a] * residuals[row];
			for (let b = 0; b < columns; b++) normal[a][b] += jacobian[row][a] * jacobian[row][b];
		}
	}
	for (let column = 0; column < columns; column++) normal[column][column] += lambda * (Math.abs(normal[column][column]) + 1e-6);
	const step = solveLinear(normal, rhs.map((value) => -value));
	if (!step) return null;
	return step.map((value) => Math.max(-25, Math.min(25, value)));
}

function solveLinear(matrix: number[][], values: number[]): number[] | null {
	const size = values.length;
	const rows = matrix.map((row, index) => [...row, values[index]]);
	for (let column = 0; column < size; column++) {
		let pivot = column;
		for (let row = column + 1; row < size; row++) if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row;
		if (Math.abs(rows[pivot][column]) < 1e-12) return null;
		[rows[column], rows[pivot]] = [rows[pivot], rows[column]];
		const divisor = rows[column][column];
		for (let cell = column; cell <= size; cell++) rows[column][cell] /= divisor;
		for (let row = 0; row < size; row++) {
			if (row === column) continue;
			const factor = rows[row][column];
			for (let cell = column; cell <= size; cell++) rows[row][cell] -= factor * rows[column][cell];
		}
	}
	return rows.map((row) => row[size]);
}

function applyStep(sketch: SketchFeature, variables: Variable[], step: number[]) {
	variables.forEach((variable, index) => {
		if (variable.kind === 'x') point(sketch, variable.point).x += step[index];
		if (variable.kind === 'y') point(sketch, variable.point).y += step[index];
		if (variable.kind === 'radius') requireCircle(sketch, variable.circle).radius = Math.max(0.05, requireCircle(sketch, variable.circle).radius + step[index]);
		if (variable.kind === 'sagitta') {
			const arc = requireEntity(sketch, variable.arc);
			if (arc.type === 'arc') arc.sagitta += step[index];
		}
	});
}

function applyDrivers(sketch: SketchFeature, parameters: Parameters) {
	for (const constraint of sketch.constraints) {
		if (constraint.type !== 'distance' || constraint.b) continue;
		const entity = sketch.entities.find((item) => item.id === constraint.a);
		if (!entity || entity.type !== 'circle') continue;
		entity.radius = measure(constraint.value, parameters) / 2;
	}
}

type Snapshot = { points: { id: string; x: number; y: number }[]; radii: { id: string; radius: number }[]; sagittas: { id: string; sagitta: number }[] };

function takeSnapshot(sketch: SketchFeature): Snapshot {
	return {
		points: sketch.points.map((item) => ({ id: item.id, x: item.x, y: item.y })),
		radii: sketch.entities.filter((entity) => entity.type === 'circle').map((entity) => ({ id: entity.id, radius: entity.radius })),
		sagittas: sketch.entities.filter((entity) => entity.type === 'arc').map((entity) => ({ id: entity.id, sagitta: entity.sagitta })),
	};
}

function restoreSnapshot(sketch: SketchFeature, snapshot: Snapshot) {
	for (const item of snapshot.points) {
		const target = point(sketch, item.id);
		target.x = item.x;
		target.y = item.y;
	}
	for (const item of snapshot.radii) requireCircle(sketch, item.id).radius = item.radius;
	for (const item of snapshot.sagittas) {
		const arc = requireEntity(sketch, item.id);
		if (arc.type === 'arc') arc.sagitta = item.sagitta;
	}
}

function residualSize(sketch: SketchFeature, parameters: Parameters, keep?: KeepSize): number {
	return Math.max(0, ...evaluate(sketch, parameters, keep).map((value) => Math.abs(value)));
}

function chain(entities: Curve[]): Curve[] {
	if (!entities.length) throw new RebuildError('Sketch needs an outer profile');
	const unused = entities.map((entity) => ({ ...entity }));
	const ordered: Curve[] = [unused.shift() as Curve];
	while (unused.length) {
		const end = ordered[ordered.length - 1].b;
		const index = unused.findIndex((entity) => entity.a === end || entity.b === end);
		if (index < 0) throw new RebuildError('Outer profile is not a closed loop');
		const entity = unused.splice(index, 1)[0];
		if (entity.a !== end) ordered.push(reverseCurve(entity));
		else ordered.push(entity);
	}
	if (ordered[ordered.length - 1].b !== ordered[0].a) throw new RebuildError('Outer profile is not a closed loop');
	return ordered;
}

function sketchFeature(document: CadDocument, sketchId?: string): SketchFeature {
	const sketch = sketchId
		? document.features.find((feature): feature is SketchFeature => feature.type === 'sketch' && feature.id === sketchId)
		: document.features.find((feature): feature is SketchFeature => feature.type === 'sketch');
	if (!sketch || !sketch.points) throw new RebuildError('This part needs a sketch');
	return sketch;
}

function point(sketch: SketchFeature, id: string): SketchPoint {
	const found = sketch.points.find((item) => item.id === id);
	if (!found) throw new RebuildError(`Unknown point ${id}`);
	return found;
}

function requireEntity(sketch: SketchFeature, id: string): SketchEntity {
	const found = sketch.entities.find((item) => item.id === id);
	if (!found) throw new RebuildError(`Unknown sketch entity ${id}`);
	return found;
}

function requireLine(sketch: SketchFeature, id: string): SketchLine {
	const found = requireEntity(sketch, id);
	if (found.type !== 'line') throw new RebuildError(`${id} is not a line`);
	return found;
}

function lineOf(sketch: SketchFeature, id: string): SketchLine {
	const found = requireEntity(sketch, id);
	if (found.type !== 'line') throw new RebuildError(`${id} is not a line`);
	return found;
}

function requireCircle(sketch: SketchFeature, id: string) {
	const found = requireEntity(sketch, id);
	if (found.type !== 'circle') throw new RebuildError(`${id} is not a circle`);
	return found;
}

function requireRound(sketch: SketchFeature, id: string) {
	const found = requireEntity(sketch, id);
	if (found.type !== 'circle' && found.type !== 'arc') throw new RebuildError('Concentric needs a circle or an arc');
	return found;
}

function roundCenter(sketch: SketchFeature, id: string): { x: number; y: number } {
	const found = requireRound(sketch, id);
	if (found.type === 'circle') return point(sketch, found.center);
	if (found.bias) throw new RebuildError('Concentric needs a uniform arc');
	const start = point(sketch, found.a);
	const end = point(sketch, found.b);
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const span = Math.hypot(dx, dy);
	const sagitta = found.sagitta;
	if (span < 1e-6 || Math.abs(sagitta) < 1e-6) throw new RebuildError('Concentric needs a curved arc');
	const half = span / 2;
	const along = (sagitta * sagitta - half * half) / (2 * sagitta);
	return {
		x: (start.x + end.x) / 2 + (-dy / span) * along,
		y: (start.y + end.y) / 2 + (dx / span) * along,
	};
}

function outerPointIds(sketch: SketchFeature): Set<string> {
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

function centered(sketch: SketchFeature): boolean {
	return sketch.constraints.some((constraint) => constraint.type === 'coincident' && constraint.at);
}

function drivenCircles(sketch: SketchFeature): Set<string> {
	const ids = new Set<string>();
	for (const constraint of sketch.constraints) if (constraint.type === 'distance' && !constraint.b) ids.add(constraint.a);
	return ids;
}

function mentionedEntities(sketch: SketchFeature): Set<string> {
	const ids = new Set<string>();
	for (const constraint of sketch.constraints) {
		if (constraint.type === 'equal' || constraint.type === 'tangent' || constraint.type === 'angle') {
			ids.add(constraint.a);
			ids.add(constraint.b);
		}
	}
	return ids;
}

function constraintUses(constraint: SketchConstraint, entities: Set<string>, points: Set<string>): boolean {
	const values = Object.values(constraint).filter((value) => typeof value === 'string') as string[];
	return values.some((value) => entities.has(value) || points.has(value));
}

function measure(value: number | string, parameters: Parameters): number {
	if (typeof value === 'number') return value;
	const number = parameters[value as ParameterName];
	if (typeof number !== 'number' || !Number.isFinite(number)) throw new RebuildError(`Unknown dimension ${value}`);
	return number;
}

function measureEntity(sketch: SketchFeature, id: string): number {
	const entity = requireEntity(sketch, id);
	if (entity.type === 'line') return lengthOf(sketch, entity);
	if (entity.type === 'circle') return entity.radius;
	if (entity.type === 'curve') throw new RebuildError('A curve cannot take that constraint');
	return Math.abs(entity.sagitta);
}

function lengthOf(sketch: SketchFeature, entity: SketchLine): number {
	const a = point(sketch, entity.a);
	const b = point(sketch, entity.b);
	return Math.hypot(a.x - b.x, a.y - b.y);
}

function angleOf(sketch: SketchFeature, entity: SketchLine): number {
	const a = point(sketch, entity.a);
	const b = point(sketch, entity.b);
	return Math.atan2(b.y - a.y, b.x - a.x);
}

function wrap(angle: number): number {
	let value = angle;
	while (value > Math.PI) value -= Math.PI * 2;
	while (value < -Math.PI) value += Math.PI * 2;
	return value;
}

function sagittaOf(a: { x: number; y: number }, b: { x: number; y: number }, through: { x: number; y: number }): number {
	const span = Math.hypot(b.x - a.x, b.y - a.y);
	if (span < 0.2) throw new RebuildError('Arc ends have to be apart');
	return bendSagitta(a, b, through);
}

function reverseCurve(entity: Curve): Curve {
	if (entity.type === 'curve') {
		const points = [...entity.points].reverse();
		return { ...entity, points, a: points[0], b: points[points.length - 1] };
	}
	if (entity.type !== 'arc') return { ...entity, a: entity.b, b: entity.a };
	const next: SketchArc = { ...entity, a: entity.b, b: entity.a, sagitta: -entity.sagitta };
	if (next.bias) next.bias = -next.bias;
	return next;
}

function nextId(prefix: string, sketch: SketchFeature, reserved: string[] = []): string {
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

function round(value: number): number {
	return Math.round(value * 100) / 100;
}
