import { isPrimitive } from '@/kernel/Graph';
import { roundMeasure } from '@/kernel/measure';
import { bodyOf } from '@/kernel/Migrate';
import { RebuildError } from '@/kernel/RebuildError';
import { prismBounds } from '@/kernel/shapeAnchor';
import { namedSketchFrame, posedSketchFrame } from '@/kernel/sketchPose';
import type { CadDocument, Feature, Parameters, SketchFeature, SolidConstraint } from '@/types/model';

type Box = { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number };
type Axis = 'x' | 'y' | 'z';

/** Adds or removes a solid constraint, then leaves the rebuild to place the second solid. */
export function applyTie(document: CadDocument, op: { id?: string; kind?: SolidConstraint['type']; a?: string; b?: string; remove?: boolean }): CadDocument {
	if (document.kind === 'assembly') throw new RebuildError('Open a part to constrain its solids');

	if (op.remove) {
		dropTie(document, String(op.id || ''));

		return document;
	}

	const kind = op.kind;
	const a = String(op.a || '');

	if (!kind || !a) throw new RebuildError('Pick a solid to constrain');

	requireTieSolid(document, a);

	if (kind === 'lock') {
		const pose = poseOf(document, a);
		const id = nextTieId(document);
		const record: SolidConstraint = { id, type: 'lock', a, x: `${id}.x`, y: `${id}.y`, z: `${id}.z` };
		document.parameters[record.x] = pose.x;
		document.parameters[record.y] = pose.y;
		document.parameters[record.z] = pose.z;
		document.constraints = [...(document.constraints || []), record];

		return document;
	}

	const b = String(op.b || '');

	if (!b || b === a) throw new RebuildError('Pick two solids. The first one stays.');

	requireTieSolid(document, b);

	if (kind === 'concentric') {
		requireRound(document, a);
		requireRound(document, b);
	}

	const id = nextTieId(document);

	if (kind === 'flush' || kind === 'offset') {
		const axis = facingAxis(document, a, b);
		if (kind === 'flush') document.constraints = [...(document.constraints || []), { id, type: 'flush', a, b, axis }];
		else {
			const value = `${id}.gap`;
			document.parameters[value] = roundMeasure(Math.max(0, gapOn(solidBox(document, a), solidBox(document, b), axis)));
			document.constraints = [...(document.constraints || []), { id, type: 'offset', a, b, axis, value }];
		}

		return document;
	}

	document.constraints = [...(document.constraints || []), { id, type: kind, a, b }];

	return document;
}

/** Drops ties that named a removed solid, and the numbers those ties owned. */
export function dropTiesFor(document: CadDocument, ids: Set<string>): void {
	const kept: SolidConstraint[] = [];
	for (const tie of document.constraints || []) {
		if (ids.has(tie.a) || (tie.type !== 'lock' && ids.has(tie.b))) {
			forgetTie(document, tie);
			continue;
		}
		kept.push(tie);
	}
	if (kept.length) document.constraints = kept;
	else delete document.constraints;
}

/** True when a lock holds this solid. */
export function solidLocked(document: CadDocument, id: string): boolean {
	return (document.constraints || []).some((tie) => tie.type === 'lock' && tie.a === id);
}

/** Places tied solids after the sketches have solved. Solids named in `drive` stay, and the others follow. */
export function solveSolids(document: CadDocument, drive: string[] = []): CadDocument {
	dropTiesFor(document, missingIds(document));
	const ties = document.constraints || [];

	if (!ties.length) return document;

	if (!drive.length) {
		for (let pass = 0; pass < 4; pass += 1) {
			for (const tie of ties) applyOne(document, tie);
		}

		return document;
	}

	const held = new Set(drive);
	for (const tie of ties) {
		if (tie.type !== 'lock') continue;
		applyOne(document, tie);
		held.add(tie.a);
	}
	for (let pass = 0; pass < 4; pass += 1) {
		for (const tie of ties) {
			if (tie.type === 'lock') continue;
			if (!held.has(tie.a) && !held.has(tie.b) && !solidLocked(document, tie.a) && !solidLocked(document, tie.b)) continue;
			followTie(document, tie, held);
		}
	}
	for (const tie of ties) {
		if (tie.type === 'lock') continue;
		if (held.has(tie.a) || held.has(tie.b) || solidLocked(document, tie.a) || solidLocked(document, tie.b)) continue;
		applyOne(document, tie);
		held.add(tie.a);
		held.add(tie.b);
	}

	return document;
}

/** Moves the second solid so this tie holds, unless a lock already holds it. */
function applyOne(document: CadDocument, tie: SolidConstraint): void {
	if (tie.type === 'lock') {
		writePose(document, tie.a, {
			x: Number(document.parameters[tie.x]) || 0,
			y: Number(document.parameters[tie.y]) || 0,
			z: Number(document.parameters[tie.z]) || 0,
		});

		return;
	}

	requireTieSolid(document, tie.a);
	requireTieSolid(document, tie.b);

	if (solidLocked(document, tie.b)) return;

	moveTied(document, tie, tie.b);
}

/** Moves whichever solid is free so the edited solid can stay. A lock still wins. */
function followTie(document: CadDocument, tie: SolidConstraint, held: Set<string>): void {
	if (tie.type === 'lock') return;

	requireTieSolid(document, tie.a);
	requireTieSolid(document, tie.b);

	const lockA = solidLocked(document, tie.a);
	const lockB = solidLocked(document, tie.b);

	if (lockA && lockB) return;

	if (lockA) {
		moveTied(document, tie, tie.b);
		held.add(tie.b);

		return;
	}

	if (lockB) {
		moveTied(document, tie, tie.a);
		held.add(tie.a);

		return;
	}

	const holdA = held.has(tie.a);
	const holdB = held.has(tie.b);

	if (holdA && holdB) return;

	if (holdB && !holdA) {
		moveTied(document, tie, tie.a);
		held.add(tie.a);

		return;
	}

	if (holdA && !holdB) {
		moveTied(document, tie, tie.b);
		held.add(tie.b);

		return;
	}

	moveTied(document, tie, tie.b);
	held.add(tie.a);
	held.add(tie.b);
}

/** Slides `move` so it sits on the other solid in this tie. */
function moveTied(document: CadDocument, tie: Exclude<SolidConstraint, { type: 'lock' }>, move: string): void {
	const first = solidBox(document, tie.a);
	const second = solidBox(document, tie.b);
	const other = move === tie.a ? second : first;
	const current = move === tie.a ? first : second;

	if (tie.type === 'centre' || tie.type === 'concentric') {
		shiftSolid(document, move, centreOf(other).x - centreOf(current).x, centreOf(other).y - centreOf(current).y, 0);

		return;
	}

	const gap = tie.type === 'offset' ? Number(document.parameters[tie.value]) || 0 : 0;
	if (move === tie.b) shiftSolid(document, move, ...flushShift(first, second, tie.axis, gap));
	else shiftSolid(document, move, ...flushShift(second, first, tie.axis, gap));
}

/** How far to slide the second box so it sits flush, or at the stored gap. */
function flushShift(first: Box, second: Box, axis: Axis, gap: number): [number, number, number] {
	const a = span(first, axis);
	const b = span(second, axis);
	const plus = centreOf(second)[axis] >= centreOf(first)[axis];
	const shift = plus ? a.max + gap - b.min : a.min - gap - b.max;

	if (axis === 'x') return [shift, 0, 0];

	if (axis === 'y') return [0, shift, 0];

	return [0, 0, shift];
}

/** The axis along which the two centres are furthest apart. */
function facingAxis(document: CadDocument, a: string, b: string): Axis {
	const first = centreOf(solidBox(document, a));
	const second = centreOf(solidBox(document, b));
	const dx = Math.abs(second.x - first.x);
	const dy = Math.abs(second.y - first.y);
	const dz = Math.abs(second.z - first.z);

	if (dx >= dy && dx >= dz) return 'x';

	if (dy >= dz) return 'y';

	return 'z';
}

/** The empty space between two boxes on one axis, or zero when they overlap. */
function gapOn(first: Box, second: Box, axis: Axis): number {
	const a = span(first, axis);
	const b = span(second, axis);

	if (b.min >= a.max) return b.min - a.max;

	if (a.min >= b.max) return a.min - b.max;

	return 0;
}

/** The world box of a solid, including its body placement. */
function solidBox(document: CadDocument, id: string): Box {
	const feature = document.features.find((item) => item.id === id);

	if (!feature) throw new RebuildError('That solid is not in this part');

	const pose = poseOf(document, id);
	const local = localBox(document, feature);

	return {
		minX: local.minX + pose.x,
		minY: local.minY + pose.y,
		minZ: local.minZ + pose.z,
		maxX: local.maxX + pose.x,
		maxY: local.maxY + pose.y,
		maxZ: local.maxZ + pose.z,
	};
}

/** The box of a solid in its own pose, before the body is placed. */
function localBox(document: CadDocument, feature: Feature): Box {
	const parameters = document.parameters;

	if (feature.type === 'cube') {
		return box(0, 0, 0, read(parameters, feature.width, 20), read(parameters, feature.depth, 20), read(parameters, feature.height, 20));
	}

	if (feature.type === 'cylinder' || feature.type === 'tube' || feature.type === 'thread') {
		const radius = read(parameters, feature.radius, 10);
		const height = read(parameters, feature.height, 20);

		return box(-radius, -radius, 0, radius, radius, height);
	}

	if (feature.type === 'sphere') {
		const radius = read(parameters, feature.radius, 12);

		return box(-radius, -radius, 0, radius, radius, radius * 2);
	}

	if (feature.type === 'cone') {
		const radius = Math.max(read(parameters, feature.radius, 12), read(parameters, feature.inner, 0));

		return box(-radius, -radius, 0, radius, radius, read(parameters, feature.height, 20));
	}

	if (feature.type === 'torus') {
		const reach = read(parameters, feature.radius, 16) + read(parameters, feature.inner, 5);
		const tube = read(parameters, feature.inner, 5);

		return box(-reach, -reach, 0, reach, reach, tube * 2);
	}

	if (feature.type === 'prism' || feature.type === 'pyramid') {
		const bounds = prismBounds(read(parameters, feature.radius, 12), read(parameters, feature.sides, feature.type === 'pyramid' ? 4 : 6));

		return box(bounds.minX, bounds.minY, 0, bounds.maxX, bounds.maxY, read(parameters, feature.height, 20));
	}

	if (feature.type === 'extrude') return extrudeBox(document, feature);

	throw new RebuildError('That solid cannot take a constraint');
}

/** The axis-aligned box of an extrude, from its sketch points and its height. */
function extrudeBox(document: CadDocument, feature: Extract<Feature, { type: 'extrude' }>): Box {
	const sketch = document.features.find((item): item is SketchFeature => item.type === 'sketch' && item.id === feature.sketch);

	if (!sketch?.points.length) throw new RebuildError('That extrude has no sketch to measure');

	const frame = posedSketchFrame(sketch, document.parameters) || namedSketchFrame(sketch.plane);
	const height = read(document.parameters, feature.distance, 10);
	const down = feature.extent === 'both' ? height : 0;
	let minX = Infinity;
	let minY = Infinity;
	let minZ = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	let maxZ = -Infinity;
	for (const point of sketch.points) {
		for (const along of [-down, height]) {
			const x = frame.origin[0] + frame.x[0] * point.x + frame.y[0] * point.y + frame.normal[0] * along;
			const y = frame.origin[1] + frame.x[1] * point.x + frame.y[1] * point.y + frame.normal[1] * along;
			const z = frame.origin[2] + frame.x[2] * point.x + frame.y[2] * point.y + frame.normal[2] * along;
			minX = Math.min(minX, x);
			minY = Math.min(minY, y);
			minZ = Math.min(minZ, z);
			maxX = Math.max(maxX, x);
			maxY = Math.max(maxY, y);
			maxZ = Math.max(maxZ, z);
		}
	}

	return { minX, minY, minZ, maxX, maxY, maxZ };
}

/** A dropped solid or an extrude that still sits square. */
function requireTieSolid(document: CadDocument, id: string): Feature {
	const feature = document.features.find((item) => item.id === id);

	if (!feature || (!isPrimitive(feature) && feature.type !== 'extrude')) throw new RebuildError('Constraints take a dropped solid or an extrude');

	const pose = poseOf(document, id);

	if (pose.rx || pose.ry || pose.rz) throw new RebuildError('Turn that solid back to square before constraining it');

	return feature;
}

/** Concentric only takes round solids. */
function requireRound(document: CadDocument, id: string): void {
	const feature = document.features.find((item) => item.id === id);

	if (!feature || (feature.type !== 'cylinder' && feature.type !== 'tube' && feature.type !== 'cone' && feature.type !== 'sphere' && feature.type !== 'thread')) {
		throw new RebuildError('Concentric needs two round solids');
	}
}

/** World pose: the body placement plus the solid's own shift. */
function poseOf(document: CadDocument, id: string) {
	const feature = document.features.find((item) => item.id === id);
	const held = feature && (isPrimitive(feature) || feature.type === 'extrude') ? feature : undefined;
	const body = bodyOf(document, id);
	const place = body?.placement;

	return {
		x: (place?.x || 0) + read(document.parameters, held?.x),
		y: (place?.y || 0) + read(document.parameters, held?.y),
		z: (place?.z || 0) + read(document.parameters, held?.z),
		rx: (place?.rx || 0) + read(document.parameters, held?.rx),
		ry: (place?.ry || 0) + read(document.parameters, held?.ry),
		rz: (place?.rz || 0) + read(document.parameters, held?.rz),
	};
}

/** Writes a world pose as the solid's own shift inside its body. */
function writePose(document: CadDocument, id: string, pose: { x: number; y: number; z: number }): void {
	const feature = document.features.find((item) => item.id === id);

	if (!feature || (!isPrimitive(feature) && feature.type !== 'extrude')) return;

	const place = bodyOf(document, id)?.placement;
	feature.x = `${id}.x`;
	feature.y = `${id}.y`;
	feature.z = `${id}.z`;
	document.parameters[feature.x] = roundMeasure(pose.x - (place?.x || 0));
	document.parameters[feature.y] = roundMeasure(pose.y - (place?.y || 0));
	document.parameters[feature.z] = roundMeasure(pose.z - (place?.z || 0));
}

/** Slides a solid by a world shift. */
function shiftSolid(document: CadDocument, id: string, dx: number, dy: number, dz: number): void {
	if (!dx && !dy && !dz) return;

	const pose = poseOf(document, id);
	writePose(document, id, { x: pose.x + dx, y: pose.y + dy, z: pose.z + dz });
}

/** Removes one solid constraint and the numbers it owned. */
function dropTie(document: CadDocument, id: string): void {
	const found = (document.constraints || []).find((tie) => tie.id === id);

	if (!found) throw new RebuildError('That constraint is not on this part');

	forgetTie(document, found);
	const kept = (document.constraints || []).filter((tie) => tie.id !== id);

	if (kept.length) document.constraints = kept;
	else delete document.constraints;
}

/** Drops the named numbers a solid constraint owned. */
function forgetTie(document: CadDocument, tie: SolidConstraint): void {
	if (tie.type === 'offset') delete document.parameters[tie.value];

	if (tie.type === 'lock') {
		delete document.parameters[tie.x];
		delete document.parameters[tie.y];
		delete document.parameters[tie.z];
	}
}

/** Feature ids named by a tie that are no longer on the part. */
function missingIds(document: CadDocument): Set<string> {
	const known = new Set(document.features.map((feature) => feature.id));
	const gone = new Set<string>();
	for (const tie of document.constraints || []) {
		if (!known.has(tie.a)) gone.add(tie.a);

		if (tie.type !== 'lock' && !known.has(tie.b)) gone.add(tie.b);
	}

	return gone;
}

/** The next free tie id. */
function nextTieId(document: CadDocument): string {
	const taken = new Set((document.constraints || []).map((tie) => tie.id));
	let number = 1;
	while (taken.has(`tie-${number}`)) number += 1;

	return `tie-${number}`;
}

/** The middle of a box. */
function centreOf(box: Box) {
	return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2, z: (box.minZ + box.maxZ) / 2 };
}

/** The span of a box on one axis. */
function span(box: Box, axis: Axis) {
	if (axis === 'x') return { min: box.minX, max: box.maxX };

	if (axis === 'y') return { min: box.minY, max: box.maxY };

	return { min: box.minZ, max: box.maxZ };
}

/** A box from its corners. */
function box(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): Box {
	return { minX, minY, minZ, maxX, maxY, maxZ };
}

/** A named number, or the fallback when it is missing. */
function read(parameters: Parameters, key?: string, fallback = 0): number {
	if (!key) return fallback;

	const value = Number(parameters[key]);

	return Number.isFinite(value) ? value : fallback;
}
