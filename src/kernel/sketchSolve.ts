import {
	CadDocument,
	ParameterName,
	Parameters,
	SketchConstraint,
	SketchEntity,
	SketchFeature,
	SketchLine,
	SketchPoint,
} from '@/types/model';
import { RebuildError } from '@/kernel/RebuildError';
import { itemOwning, layoutItems, rigid, rigidPointIds, syncItems, usesItems } from '@/kernel/SketchItems';
import { point, requireEntity, requireCircle, centered } from './sketchShared';
import { requireRound } from './sketchEdit';

export type KeepSize = { lines: { id: string; length: number }[]; circles: { id: string; radius: number }[]; arcs: { id: string; sagitta: number }[] };
export type TangentSide = Map<string, number>;
export type TangentJoin = { id: string; end: 'a' | 'b' };

/**
 * Solves each sketch. Items named in `drive` keep the sizes just edited, and the rest follow.
 * `settle` is set when a constraint was just added, so a one-line rule can still turn that line.
 */
export function solveSketch(document: CadDocument, drive: string[] = [], settle = false): CadDocument {
	const heldDrive = new Set(drive);
	for (const feature of document.features) {
		if (feature.type !== 'sketch') continue;
		const joins = tangentJoins(feature);
		layoutItems(feature, document.parameters);
		const sides = tangentSides(feature);
		const driving = [...heldDrive].some((id) => id.startsWith(`${feature.id}:`));
		if (driving) followSketch(feature, heldDrive, document.parameters, settle);
		const held = [...rigidPointIds(feature), ...drivePointIds(feature, heldDrive)].map((id) => feature.points.find((item) => item.id === id)).filter((item): item is SketchPoint => !!item && !item.fixed);
		for (const item of held) item.fixed = true;
		try {
			solveOne(feature, document.parameters, heldDrive, driving ? keepSizes(feature, heldDrive, sides) : undefined, sides);
			if (driving) joinTangentEnds(feature, joins);
			feature.free = freedomOf(feature, document.parameters);
		} finally {
			for (const item of held) item.fixed = false;
		}
		syncItems(feature, document.parameters);
	}
	return document;
}

/** Points of the items being edited, so those items stay as the driver. */
export function drivePointIds(sketch: SketchFeature, drive: Set<string>): string[] {
	const ids: string[] = [];
	for (const point of sketch.points) {
		const owner = itemOwning(sketch, point.id);
		if (owner && drive.has(`${sketch.id}:${owner.id}`)) ids.push(point.id);
	}
	return ids;
}

/** Moves slave items so each constraint holds, keeping sizes that constraint does not own. */
export function followSketch(sketch: SketchFeature, drive: Set<string>, parameters: Parameters, settle: boolean): void {

	if (!usesItems(sketch)) return;

	const held = new Set(drive);
	for (const constraint of sketch.constraints) {
		if (constraint.type !== 'lock') continue;
		if (constraint.point) holdGeometry(sketch, constraint.point, held);
		if (constraint.line) holdGeometry(sketch, constraint.line, held);
	}
	for (let pass = 0; pass < 4; pass++) {
		for (const constraint of sketch.constraints) followOne(sketch, constraint, held, drive, parameters, settle);
	}
}

/** Applies one constraint by moving the free side. */
export function followOne(sketch: SketchFeature, constraint: SketchConstraint, held: Set<string>, drive: Set<string>, parameters: Parameters, settle: boolean): void {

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
		followPair(sketch, constraint.a, constraint.b, held, drive, (slave, master) => meetPoint(sketch, slave, master));

		return;
	}
	if (constraint.type === 'distance' && constraint.b) {
		followPair(sketch, constraint.a, constraint.b, held, drive, (slave, master) => placeDistance(sketch, slave, master, measure(constraint.value, parameters)));

		return;
	}
	if (constraint.type === 'equal') {
		followPair(sketch, constraint.a, constraint.b, held, drive, (slave, master) => matchSize(sketch, slave, master));

		return;
	}
	if (constraint.type === 'parallel' || constraint.type === 'perpendicular') {
		followPair(sketch, constraint.a, constraint.b, held, drive, (slave, master) => aimLine(sketch, lineOf(sketch, slave), lineOf(sketch, master), constraint.type === 'perpendicular'));

		return;
	}
	if (constraint.type === 'angle') {
		followPair(sketch, constraint.a, constraint.b, held, drive, (slave, master) => {
			const turn = (measure(constraint.value, parameters) * Math.PI) / 180;
			const masterLine = lineOf(sketch, master);
			const slaveLine = lineOf(sketch, slave);
			const angle = slave === constraint.b ? angleOf(sketch, masterLine) + turn : angleOf(sketch, masterLine) - turn;
			aimAlong(sketch, slaveLine, Math.cos(angle), Math.sin(angle));
		});

		return;
	}
	if (constraint.type === 'concentric') {
		followPair(sketch, constraint.a, constraint.b, held, drive, (slave, master) => shareCenter(sketch, slave, master));

		return;
	}
	if (constraint.type === 'tangent') followPair(sketch, constraint.a, constraint.b, held, drive, (slave, master) => touch(sketch, slave, master));
}

/** Turns or resizes a one-item line or circle, unless an edit is holding it. */
export function followHeldLine(sketch: SketchFeature, id: string, held: Set<string>, settle: boolean, apply: () => void): void {
	const owner = itemOwning(sketch, id);

	if (owner && rigid(owner)) return;

	if (geometryHeld(sketch, id, held) && !settle) return;

	apply();
	holdGeometry(sketch, id, held);
}

/** Moves the free side of a two-item constraint. The first pick stays when neither side is held. */
export function followPair(sketch: SketchFeature, a: string, b: string, held: Set<string>, drive: Set<string>, move: (slave: string, master: string) => void): void {
	const stuckA = geometryStuck(sketch, a, drive);
	const stuckB = geometryStuck(sketch, b, drive);
	if (stuckA && stuckB) return;

	if (stuckB && !stuckA) {
		move(a, b);
		holdGeometry(sketch, a, held);

		return;
	}

	if (stuckA && !stuckB) {
		move(b, a);
		holdGeometry(sketch, b, held);

		return;
	}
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

/** True when a drag, lock, or rigid shape is holding this point or entity still. */
export function geometryStuck(sketch: SketchFeature, geometryId: string, drive: Set<string>): boolean {
	const owner = itemOwning(sketch, geometryId);

	if (owner && rigid(owner)) return true;

	if (owner && drive.has(`${sketch.id}:${owner.id}`)) return true;

	const points = itemPoints(sketch, geometryId);
	return points.length > 0 && points.every((item) => item.fixed);
}

/** True when this point or entity belongs to a driven, locked, or rigid item. */
export function geometryHeld(sketch: SketchFeature, geometryId: string, held: Set<string>): boolean {
	const owner = itemOwning(sketch, geometryId);

	if (owner && rigid(owner)) return true;

	if (owner && held.has(`${sketch.id}:${owner.id}`)) return true;

	const points = itemPoints(sketch, geometryId);
	return points.length > 0 && points.every((item) => item.fixed);
}

/** Marks the item that owns this point or entity as already placed. */
export function holdGeometry(sketch: SketchFeature, geometryId: string, held: Set<string>): void {
	const owner = itemOwning(sketch, geometryId);
	if (owner) held.add(`${sketch.id}:${owner.id}`);
}

/** Points of the item that owns this geometry, or the point itself. */
export function itemPoints(sketch: SketchFeature, geometryId: string): SketchPoint[] {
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
export function shiftItem(sketch: SketchFeature, geometryId: string, dx: number, dy: number): boolean {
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
export function meetPoint(sketch: SketchFeature, slaveId: string, masterId: string): void {
	const slave = point(sketch, slaveId);
	const master = point(sketch, masterId);
	if (shiftItem(sketch, slaveId, master.x - slave.x, master.y - slave.y)) return;

	if (slave.fixed) return;

	slave.x = master.x;
	slave.y = master.y;
}

/** Moves the slave point so it sits at `gap` from the master. */
export function placeDistance(sketch: SketchFeature, slaveId: string, masterId: string, gap: number): void {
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
export function matchSize(sketch: SketchFeature, slaveId: string, masterId: string): void {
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
export function aimLine(sketch: SketchFeature, slave: SketchLine, master: SketchLine, square: boolean): void {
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
export function aimAlong(sketch: SketchFeature, line: SketchLine, dx: number, dy: number): void {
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
export function levelLine(sketch: SketchFeature, line: SketchLine, horizontal: boolean): void {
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
export function scaleLine(sketch: SketchFeature, line: SketchLine, length: number): void {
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
export function shareCenter(sketch: SketchFeature, slaveId: string, masterId: string): void {
	const slave = roundCenter(sketch, slaveId);
	const master = roundCenter(sketch, masterId);
	shiftItem(sketch, slaveId, master.x - slave.x, master.y - slave.y);
}

/** Moves the slave so it meets the master. Circles keep their radius. */
export function touch(sketch: SketchFeature, slaveId: string, masterId: string): void {
	const slave = requireEntity(sketch, slaveId);
	const master = requireEntity(sketch, masterId);
	if (slave.type === 'circle' && master.type === 'line') {
		sitOnLine(sketch, slave, master);
		meetCircleToLine(sketch, slave, master);

		return;
	}
	if (slave.type === 'line' && master.type === 'circle') {
		slideToCircle(sketch, slave, master);
		meetLineToCircle(sketch, slave, master);

		return;
	}
	if (slave.type === 'circle' && master.type === 'circle') sitOnCircle(sketch, slave, master);
}

/** Moves a circle centre so the circle touches the line, and keeps the radius. */
export function sitOnLine(sketch: SketchFeature, circle: Extract<SketchEntity, { type: 'circle' }>, line: SketchLine): void {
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
export function slideToCircle(sketch: SketchFeature, line: SketchLine, circle: Extract<SketchEntity, { type: 'circle' }>): void {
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

/** Where the circle centre lands on the line, as a 0–1 place along the segment. */
export function lineCirclePlace(sketch: SketchFeature, line: SketchLine, circle: Extract<SketchEntity, { type: 'circle' }>): { t: number; span: number; x: number; y: number } {
	const start = point(sketch, line.a);
	const end = point(sketch, line.b);
	const center = point(sketch, circle.center);
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const span = Math.hypot(dx, dy) || 1e-9;
	const t = ((center.x - start.x) * dx + (center.y - start.y) * dy) / (span * span);
	return { t, span, x: start.x + t * dx, y: start.y + t * dy };
}

/** Moves the free line end onto the circle when the touch point is off the segment. */
export function meetLineToCircle(sketch: SketchFeature, line: SketchLine, circle: Extract<SketchEntity, { type: 'circle' }>): void {
	const place = lineCirclePlace(sketch, line, circle);
	if (place.t >= 0 && place.t <= 1) return;

	const end = point(sketch, place.t < 0 ? line.a : line.b);
	if (end.fixed) return;

	end.x = place.x;
	end.y = place.y;
}

/** Moves the circle along the line until it meets the nearer line end. */
export function meetCircleToLine(sketch: SketchFeature, circle: Extract<SketchEntity, { type: 'circle' }>, line: SketchLine): void {
	const place = lineCirclePlace(sketch, line, circle);
	if (place.t >= 0 && place.t <= 1) return;

	const end = point(sketch, place.t < 0 ? line.a : line.b);
	shiftItem(sketch, circle.id, end.x - place.x, end.y - place.y);
}

/** True when a tangent line still misses its circle, or the touch is off the segment. */
export function lineMissesTangent(sketch: SketchFeature, line: SketchLine, sides?: TangentSide): boolean {
	const start = point(sketch, line.a);
	const end = point(sketch, line.b);
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const span = Math.hypot(dx, dy) || 1e-9;
	for (const constraint of sketch.constraints) {
		if (constraint.type !== 'tangent') continue;
		if (constraint.a !== line.id && constraint.b !== line.id) continue;
		const other = requireEntity(sketch, constraint.a === line.id ? constraint.b : constraint.a);
		if (other.type !== 'circle') continue;
		const center = point(sketch, other.center);
		const signed = ((center.y - start.y) * dx - (center.x - start.x) * dy) / span;
		const side = sides?.get(constraint.id) || Math.sign(signed) || 1;
		if (Math.abs(signed - side * other.radius) > 1e-3) return true;
		const place = lineCirclePlace(sketch, line, other);
		if (place.t < -1e-6 || place.t > 1 + 1e-6) return true;
	}
	return false;
}

/** Moves a circle so it touches the other circle, and keeps both radii. */
export function sitOnCircle(sketch: SketchFeature, slave: Extract<SketchEntity, { type: 'circle' }>, master: Extract<SketchEntity, { type: 'circle' }>): void {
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
export function keepSizes(sketch: SketchFeature, drive: Set<string>, sides?: TangentSide): KeepSize {
	const keep: KeepSize = { lines: [], circles: [], arcs: [] };
	if (!usesItems(sketch)) return keep;

	for (const entity of sketch.entities) {
		const owner = itemOwning(sketch, entity.id);

		if (owner && drive.has(`${sketch.id}:${owner.id}`)) continue;

		if (owner && rigid(owner)) continue;
		if (entity.type === 'line' && lineMissesTangent(sketch, entity, sides)) continue;
		if (entity.type === 'line') keep.lines.push({ id: entity.id, length: lengthOf(sketch, entity) });
		if (entity.type === 'circle') keep.circles.push({ id: entity.id, radius: entity.radius });
		if (entity.type === 'arc') keep.arcs.push({ id: entity.id, sagitta: entity.sagitta });
	}
	return keep;
}

export function solveOne(sketch: SketchFeature, parameters: Parameters, drive: Set<string>, keep?: KeepSize, sides?: TangentSide) {
	applyLocks(sketch);
	applyDrivers(sketch, parameters);
	const locked = placeCentered(sketch, parameters);
	try {
		const variables = collectVariables(sketch, drive);
		if (!variables.length) return;
		let lambda = 1e-2;
		let error = residualSize(sketch, parameters, keep, sides);
		for (let iteration = 0; iteration < 60; iteration++) {
			if (error < 1e-4) return;
			const { residuals, jacobian } = differentiate(sketch, parameters, variables, keep, sides);
			const step = levenberg(jacobian, residuals, lambda);
			if (!step) {
				lambda = Math.min(lambda * 4, 1e6);
				continue;
			}
			const snapshot = takeSnapshot(sketch);
			applyStep(sketch, variables, step);
			applyDrivers(sketch, parameters);
			const next = residualSize(sketch, parameters, keep, sides);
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

export function placeCentered(sketch: SketchFeature, parameters: Parameters): string[] {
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

export function applyLocks(sketch: SketchFeature) {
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

export function collectVariables(sketch: SketchFeature, drive: Set<string> = new Set()): Variable[] {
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

export type Variable = { kind: 'x'; point: string } | { kind: 'y'; point: string } | { kind: 'radius'; circle: string } | { kind: 'sagitta'; arc: string };

export function differentiate(sketch: SketchFeature, parameters: Parameters, variables: Variable[], keep?: KeepSize, sides?: TangentSide) {
	const residuals = evaluate(sketch, parameters, keep, sides);
	const jacobian = residuals.map(() => Array(variables.length).fill(0));
	const snapshot = takeSnapshot(sketch);
	for (let column = 0; column < variables.length; column++) {
		applyStep(sketch, [variables[column]], [1e-6]);
		const shifted = evaluate(sketch, parameters, keep, sides);
		for (let row = 0; row < shifted.length; row++) jacobian[row][column] = (shifted[row] - residuals[row]) / 1e-6;
		restoreSnapshot(sketch, snapshot);
	}
	return { residuals, jacobian };
}

export function evaluate(sketch: SketchFeature, parameters: Parameters, keep?: KeepSize, sides?: TangentSide): number[] {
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
		if (constraint.type === 'tangent') {
			residuals.push(tangentResidual(sketch, constraint.a, constraint.b, sides?.get(constraint.id)));
			const meet = tangentMeetResidual(sketch, constraint.a, constraint.b);
			if (meet !== null) residuals.push(meet);
		}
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

export function directionResidual(sketch: SketchFeature, aId: string, bId: string, kind: 'parallel' | 'perpendicular'): number {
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

export function freedomOf(sketch: SketchFeature, parameters: Parameters): number {
	applyLocks(sketch);
	const variables = collectVariables(sketch);
	if (!variables.length) return 0;
	const { jacobian } = differentiate(sketch, parameters, variables);
	if (!jacobian.length) return variables.length;
	return Math.max(0, variables.length - matrixRank(jacobian));
}

export function matrixRank(matrix: number[][]): number {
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

export function tangentResidual(sketch: SketchFeature, aId: string, bId: string, side?: number): number {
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
		const keep = side || Math.sign(signed) || 1;
		return signed - keep * circles[0].radius;
	}
	if (a.type === 'circle' && b.type === 'circle') {
		const ca = point(sketch, a.center);
		const cb = point(sketch, b.center);
		const distance = Math.hypot(ca.x - cb.x, ca.y - cb.y);
		const external = Math.abs(distance - (a.radius + b.radius));
		const internal = Math.abs(distance - Math.abs(a.radius - b.radius));
		if (side === 1) return external;
		if (side === -1) return internal;
		return Math.min(external, internal);
	}
	throw new RebuildError('Tangent needs a line and a circle, or two circles');
}

/** Sides each tangent is on before a move, so a solve keeps that side. */
export function tangentSides(sketch: SketchFeature): TangentSide {
	const sides: TangentSide = new Map();
	for (const constraint of sketch.constraints) {
		if (constraint.type !== 'tangent') continue;
		const a = sketch.entities.find((entity) => entity.id === constraint.a);
		const b = sketch.entities.find((entity) => entity.id === constraint.b);
		if (!a || !b) continue;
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
			sides.set(constraint.id, Math.sign(signed) || 1);
			continue;
		}
		if (a.type === 'circle' && b.type === 'circle') {
			const ca = point(sketch, a.center);
			const cb = point(sketch, b.center);
			const distance = Math.hypot(ca.x - cb.x, ca.y - cb.y);
			const external = Math.abs(distance - (a.radius + b.radius));
			const internal = Math.abs(distance - Math.abs(a.radius - b.radius));
			sides.set(constraint.id, external <= internal ? 1 : -1);
		}
	}
	return sides;
}

/** Line ends that already sit on a tangent circle, so a move can put those ends back. */
export function tangentJoins(sketch: SketchFeature): TangentJoin[] {
	const joins: TangentJoin[] = [];
	for (const constraint of sketch.constraints) {
		if (constraint.type !== 'tangent') continue;
		const a = sketch.entities.find((entity) => entity.id === constraint.a);
		const b = sketch.entities.find((entity) => entity.id === constraint.b);
		if (!a || !b) continue;
		const line = a.type === 'line' ? a : b.type === 'line' ? b : null;
		const circle = a.type === 'circle' ? a : b.type === 'circle' ? b : null;
		if (!line || !circle) continue;
		const center = point(sketch, circle.center);
		const start = point(sketch, line.a);
		const end = point(sketch, line.b);
		if (Math.abs(Math.hypot(start.x - center.x, start.y - center.y) - circle.radius) < 1e-2) joins.push({ id: constraint.id, end: 'a' });
		if (Math.abs(Math.hypot(end.x - center.x, end.y - center.y) - circle.radius) < 1e-2) joins.push({ id: constraint.id, end: 'b' });
	}
	return joins;
}

/** Puts a driven tangent line back onto the circle ends it meets. */
export function joinTangentEnds(sketch: SketchFeature, joins: TangentJoin[]): void {
	for (const join of joins) {
		const constraint = sketch.constraints.find((item) => item.id === join.id);
		if (!constraint || constraint.type !== 'tangent') continue;
		const a = requireEntity(sketch, constraint.a);
		const b = requireEntity(sketch, constraint.b);
		const line = a.type === 'line' ? a : b.type === 'line' ? b : null;
		const circle = a.type === 'circle' ? a : b.type === 'circle' ? b : null;
		if (!line || !circle) continue;
		const place = lineCirclePlace(sketch, line, circle);
		const end = point(sketch, join.end === 'a' ? line.a : line.b);
		if (end.fixed) continue;
		end.x = place.x;
		end.y = place.y;
	}
}

/** Gap along the line when the touch point is off the segment. Null when this tangent is two circles. */
export function tangentMeetResidual(sketch: SketchFeature, aId: string, bId: string): number | null {
	const a = requireEntity(sketch, aId);
	const b = requireEntity(sketch, bId);
	const line = a.type === 'line' ? a : b.type === 'line' ? b : null;
	const circle = a.type === 'circle' ? a : b.type === 'circle' ? b : null;
	if (!line || !circle) return null;

	const start = point(sketch, line.a);
	const end = point(sketch, line.b);
	const center = point(sketch, circle.center);
	const place = lineCirclePlace(sketch, line, circle);
	if (place.t >= 0 && place.t <= 1) return 0;

	const nearerFixed = place.t < 0 ? start.fixed : end.fixed;
	if (nearerFixed && center.fixed) return 0;

	return place.t < 0 ? place.t * place.span : (place.t - 1) * place.span;
}

export function levenberg(jacobian: number[][], residuals: number[], lambda: number): number[] | null {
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

export function solveLinear(matrix: number[][], values: number[]): number[] | null {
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

export function applyStep(sketch: SketchFeature, variables: Variable[], step: number[]) {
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

export function applyDrivers(sketch: SketchFeature, parameters: Parameters) {
	for (const constraint of sketch.constraints) {
		if (constraint.type !== 'distance' || constraint.b) continue;
		const entity = sketch.entities.find((item) => item.id === constraint.a);
		if (!entity || entity.type !== 'circle') continue;
		entity.radius = measure(constraint.value, parameters) / 2;
	}
}

export type Snapshot = { points: { id: string; x: number; y: number }[]; radii: { id: string; radius: number }[]; sagittas: { id: string; sagitta: number }[] };

export function takeSnapshot(sketch: SketchFeature): Snapshot {
	return {
		points: sketch.points.map((item) => ({ id: item.id, x: item.x, y: item.y })),
		radii: sketch.entities.filter((entity) => entity.type === 'circle').map((entity) => ({ id: entity.id, radius: entity.radius })),
		sagittas: sketch.entities.filter((entity) => entity.type === 'arc').map((entity) => ({ id: entity.id, sagitta: entity.sagitta })),
	};
}

export function restoreSnapshot(sketch: SketchFeature, snapshot: Snapshot) {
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

export function residualSize(sketch: SketchFeature, parameters: Parameters, keep?: KeepSize, sides?: TangentSide): number {
	return Math.max(0, ...evaluate(sketch, parameters, keep, sides).map((value) => Math.abs(value)));
}

export function lineOf(sketch: SketchFeature, id: string): SketchLine {
	const found = requireEntity(sketch, id);
	if (found.type !== 'line') throw new RebuildError(`${id} is not a line`);
	return found;
}

export function roundCenter(sketch: SketchFeature, id: string): { x: number; y: number } {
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

export function drivenCircles(sketch: SketchFeature): Set<string> {
	const ids = new Set<string>();
	for (const constraint of sketch.constraints) if (constraint.type === 'distance' && !constraint.b) ids.add(constraint.a);
	return ids;
}

export function mentionedEntities(sketch: SketchFeature): Set<string> {
	const ids = new Set<string>();
	for (const constraint of sketch.constraints) {
		if (constraint.type === 'equal' || constraint.type === 'tangent' || constraint.type === 'angle') {
			ids.add(constraint.a);
			ids.add(constraint.b);
		}
	}
	return ids;
}

export function measure(value: number | string, parameters: Parameters): number {
	if (typeof value === 'number') return value;
	const number = parameters[value as ParameterName];
	if (typeof number !== 'number' || !Number.isFinite(number)) throw new RebuildError(`Unknown dimension ${value}`);
	return number;
}

export function measureEntity(sketch: SketchFeature, id: string): number {
	const entity = requireEntity(sketch, id);
	if (entity.type === 'line') return lengthOf(sketch, entity);
	if (entity.type === 'circle') return entity.radius;
	if (entity.type === 'curve') throw new RebuildError('A curve cannot take that constraint');
	return Math.abs(entity.sagitta);
}

export function lengthOf(sketch: SketchFeature, entity: SketchLine): number {
	const a = point(sketch, entity.a);
	const b = point(sketch, entity.b);
	return Math.hypot(a.x - b.x, a.y - b.y);
}

export function angleOf(sketch: SketchFeature, entity: SketchLine): number {
	const a = point(sketch, entity.a);
	const b = point(sketch, entity.b);
	return Math.atan2(b.y - a.y, b.x - a.x);
}

export function wrap(angle: number): number {
	let value = angle;
	while (value > Math.PI) value -= Math.PI * 2;
	while (value < -Math.PI) value += Math.PI * 2;
	return value;
}
