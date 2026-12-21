import { CadDocument, ExtrudeFeature, Feature, Parameters, PrimitiveFeature, PrimitiveType, SheetFeature, SketchFeature, SketchFrame } from '@/types/model';
import { bodyOf, ensureBodies } from '@/kernel/Migrate';
import { identityPlacement } from '@/kernel/placementMath';
import { absorbBodyPlacement, carryGroupPoses } from '@/kernel/compoundMove';
import { partTree } from '@/kernel/partTree';
import { closedFeatureIds } from '@/kernel/carry';
import { earlierFeatures, isPrimitive } from '@/kernel/Graph';
import { RebuildError } from '@/kernel/RebuildError';
import { sealProfile } from '@/kernel/Sketch';
import { layoutItems, sketchRegions, usesItems } from '@/kernel/SketchItems';

export type PartCommand = {
	command: 'sketch' | 'extrude' | 'cut' | 'revolve' | 'sweep' | 'loft' | 'fillet' | 'chamfer' | 'shell' | 'slice' | 'sheet' | 'bend' | 'flat' | 'pattern' | 'mirror' | 'diff' | 'merge' | 'intersect' | 'circular' | 'box' | 'cube' | 'cylinder' | 'sphere' | 'cone' | 'tube' | 'torus' | 'prism' | 'pyramid' | 'thread';
	plane?: 'xy' | 'xz' | 'yz' | 'face';
	frame?: SketchFrame;
	distance?: number;
	radius?: number;
	extent?: 'one' | 'both' | 'face';
	until?: string;
	toward?: [number, number, number];
	target?: string;
	tool?: string;
	tools?: string[];
	into?: string;
	mode?: 'new' | 'fuse' | 'tool';
	count?: number;
	spacing?: number;
	direction?: 'x' | 'y' | 'z';
	mirror?: 'yz' | 'xz';
	face?: string;
	sketch?: string;
	sketches?: string[];
	guide?: string;
};

export function createBlank(id: string, name = 'Part'): CadDocument {
	return {
		id,
		name,
		kernel: 'opencascade',
		version: 1,
		parameters: { width: 0, depth: 0, thickness: 0, hole: 0, fillet: 0 },
		features: [],
		bodies: [],
		topology: { faces: [], edges: [] },
		mesh: { positions: [], indices: [], groups: [] },
		layer: { z: 0, loops: [] },
		print: { layerHeight: 0.2, lineWidth: 0.45, walls: 2, infill: 3 },
		updated: new Date().toISOString(),
	};
}

export function applyCommand(document: CadDocument, command: PartCommand): CadDocument {
	ensureBodies(document);
	const before = new Set(document.features.map((feature) => feature.id));
	if (command.command === 'sketch') addSketch(document, command.plane || 'xy', command.frame);
	else if (command.command === 'box') {
		addRectangle(document, -20, -15, 20, 15);
		extrudeSketch(document, command.distance ?? 10, 'new');
	} else if (isShapeCommand(command.command)) addPrimitive(document, command.command, command.distance, command.radius, command.into);
	else if (command.command === 'extrude') extrudeSketch(document, command.distance ?? 10, command.mode, command.extent, command.until, command.toward, command.sketch);
	else if (command.command === 'cut') cutCircle(document);
	else if (command.command === 'revolve') revolveSketch(document);
	else if (command.command === 'sweep') sweepSketch(document, command.radius ?? 3, command.sketches);
	else if (command.command === 'loft') loftSketches(document, command.distance ?? 16, command.sketches, command.guide);
	else if (command.command === 'fillet') filletRim(document, command.radius ?? 1, command.target);
	else if (command.command === 'chamfer') chamferCrest(document, command.distance ?? 1, command.target);
	else if (command.command === 'shell') shellSolid(document, command.distance, command.face, command.target);
	else if (command.command === 'slice') addSlice(document, command.target, command.direction);
	else if (command.command === 'sheet') addSheet(document, command.distance ?? 2, command.sketch);
	else if (command.command === 'bend') addBend(document, command.target);
	else if (command.command === 'flat') toggleFlat(document, command.target);
	else if (command.command === 'pattern') patternFeature(document, command.count ?? 2, command.spacing ?? 16, command.direction || 'x');
	else if (command.command === 'circular') patternFeature(document, command.count ?? 4, command.spacing ?? 90, 'z');
	else if (command.command === 'mirror') mirrorFeature(document, command.mirror || 'yz');
	else if (command.command === 'diff') diffSolids(document, command.target, command.tool, command.tools);
	else if (command.command === 'intersect') intersectSolids(document, command.target, command.tool, command.tools);
	else if (command.command === 'merge') mergeSolids(document, command.target, command.tool, command.tools);
	for (const feature of document.features) {
		if (!before.has(feature.id)) attachFeature(document, feature.id, command.into);
	}
	return document;
}

function addSketch(document: CadDocument, plane: 'xy' | 'xz' | 'yz' | 'face', frame?: SketchFrame): SketchFeature {
	if (plane === 'face' && !frame) throw new RebuildError('Pick a face to sketch on');
	const id = nextFeatureId(document, 'sketch');
	const sketch: SketchFeature = {
		id,
		type: 'sketch',
		plane,
		points: [{ id: 'origin', x: 0, y: 0, fixed: true }],
		entities: [],
		constraints: [],
		profiles: [{ id: 'outer', role: 'outer', entities: [] }],
		items: [],
	};
	if (frame) sketch.frame = frame;
	document.features.push(sketch);
	return sketch;
}

function addRectangle(document: CadDocument, x1: number, y1: number, x2: number, y2: number): SketchFeature {
	const sketch = addSketch(document, 'xy');
	delete sketch.items;
	const left = Math.min(x1, x2);
	const right = Math.max(x1, x2);
	const bottom = Math.min(y1, y2);
	const top = Math.max(y1, y2);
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
	sketch.profiles[0].entities = ['bottom', 'right', 'top', 'left'];
	document.parameters.width = Math.round((right - left) * 100) / 100;
	document.parameters.depth = Math.round((top - bottom) * 100) / 100;
	return sketch;
}

function extrudeSketch(document: CadDocument, distance: number, mode?: 'new' | 'fuse' | 'tool', extent?: 'one' | 'both' | 'face', until?: string, toward?: [number, number, number], sketchId?: string): ExtrudeFeature {
	for (const feature of document.features) if (feature.type === 'sketch') sealProfile(feature);
	const asked = sketchId ? document.features.find((feature): feature is SketchFeature => feature.type === 'sketch' && feature.id === sketchId) : undefined;
	const shaped = (item: SketchFeature) => closed(item, document.parameters) || circled(item);
	const sketch = (asked && shaped(asked) ? asked : undefined) || lastSketch(document, shaped);
	if (!sketch) throw new RebuildError('Draw a closed profile before extruding');
	if (extent === 'face' && !until) throw new RebuildError('Pick a flat face to extrude to');
	const id = nextFeatureId(document, 'extrude');
	const joined = document.features.some((feature) => (feature.type === 'extrude' || isPrimitive(feature)) && feature.mode !== 'tool');
	const feature: ExtrudeFeature = { id, type: 'extrude', sketch: sketch.id, distance: id, mode: mode || (joined ? 'fuse' : 'new') };
	if (extent === 'both' || extent === 'face') feature.extent = extent;
	if (extent === 'face' && until) feature.until = until;
	if (extent === 'face' && toward) feature.toward = toward;
	document.parameters[id] = distance;
	document.features.push(feature);
	return feature;
}

function cutCircle(document: CadDocument): void {
	const found = lastCircle(document);
	if (!found) throw new RebuildError('Draw a circle to cut');
	const solid = lastFeature(document, (feature): feature is ExtrudeFeature | PrimitiveFeature => isSolidFeature(feature) && feature.mode !== 'tool');
	if (!solid) throw new RebuildError('Cut needs a solid');
	const face = solid.type === 'sphere' || solid.type === 'torus' ? `${solid.id}.body` : `${solid.id}.end`;
	const id = nextFeatureId(document, 'cut');
	document.features.push({ id, type: 'cut', face, profile: found.circle.id, sketch: found.sketch.id });
}

function revolveSketch(document: CadDocument): void {
	const sketch = lastSketch(document, (item) => closed(item, document.parameters));
	if (!sketch) throw new RebuildError('Draw a closed profile before revolving');
	document.features.push({ id: nextFeatureId(document, 'revolve'), type: 'revolve', sketch: sketch.id, axis: 'z', plane: 'xz' });
}

function sweepSketch(document: CadDocument, radius: number, asked?: string[]): void {
	const sketches = document.features.filter((feature): feature is SketchFeature => feature.type === 'sketch');
	for (const sketch of sketches) if (usesItems(sketch)) layoutItems(sketch, document.parameters);
	const chosen = (asked || []).map((id) => sketches.find((sketch) => sketch.id === id)).filter((sketch): sketch is SketchFeature => !!sketch);
	const profiles = (chosen.some((sketch) => closed(sketch, document.parameters)) ? chosen : sketches).filter((sketch) => closed(sketch, document.parameters));
	const paths = (chosen.some((sketch) => openPath(sketch, document.parameters)) ? chosen : sketches).filter((sketch) => openPath(sketch, document.parameters));
	if (profiles.length && paths.length) {
		const id = nextFeatureId(document, 'sweep');
		document.features.push({ id, type: 'sweep', sketch: paths[paths.length - 1].id, profile: profiles[profiles.length - 1].id });
		return;
	}
	const path = paths[paths.length - 1] || lastSketch(document, (item) => item.entities.some((entity) => entity.type === 'line' || entity.type === 'arc' || entity.type === 'curve'));
	if (!path) {
		if (profiles.length) throw new RebuildError('Draw a path, then sweep the profile along it');
		throw new RebuildError('Draw a path before sweeping');
	}
	const id = nextFeatureId(document, 'sweep');
	document.parameters[id] = radius;
	document.features.push({ id, type: 'sweep', sketch: path.id, radius: id });
}

function loftSketches(document: CadDocument, distance: number, asked?: string[], guideId?: string): void {
	for (const feature of document.features) if (feature.type === 'sketch') sealProfile(feature);
	const closedSketches = document.features.filter((feature): feature is SketchFeature => feature.type === 'sketch' && closed(feature, document.parameters));
	const openSketches = document.features.filter((feature): feature is SketchFeature => feature.type === 'sketch' && openPath(feature, document.parameters));
	const askedIds = asked || [];
	const askedOpen = askedIds.map((id) => openSketches.find((sketch) => sketch.id === id)).filter((sketch): sketch is SketchFeature => !!sketch);
	if (!guideId && askedOpen.length > 1) throw new RebuildError('A loft takes one guide rail');
	const guide = openSketches.find((sketch) => sketch.id === guideId) || askedOpen[0];
	if (guideId && !guide) throw new RebuildError('A guide rail has to be an open path');
	const chosen = askedIds.map((id) => closedSketches.find((sketch) => sketch.id === id)).filter((sketch): sketch is SketchFeature => !!sketch);
	const sketches = chosen.length >= 2 ? chosen.slice(0, 8) : closedSketches.slice(-2);
	if (sketches.length < 2) throw new RebuildError('A loft needs two closed profiles');
	const id = nextFeatureId(document, 'loft');
	document.parameters[id] = distance;
	const feature: { id: string; type: 'loft'; sketches: string[]; distance: string; guide?: string } = { id, type: 'loft', sketches: sketches.map((sketch) => sketch.id), distance: id };
	if (guide && !sketches.some((sketch) => sketch.id === guide.id)) feature.guide = guide.id;
	document.features.push(feature);
}

function filletRim(document: CadDocument, radius: number, target?: string): void {
	const found = trimTarget(document, target);
	const cut = found?.cut;
	const solid = found?.solid;
	if (cut && solid?.type === 'extrude' && found && found.body.features.indexOf(cut.id) > found.body.features.indexOf(solid.id)) {
		const id = nextFeatureId(document, 'fillet');
		document.parameters[id] = radius;
		document.features.push({ id, type: 'fillet', edge: `${cut.id}.rim`, radius: id });
		return;
	}
	if (!found?.solid) throw new RebuildError('Round needs a solid');
	const id = nextFeatureId(document, 'fillet');
	document.parameters[id] = radius;
	document.features.push({ id, type: 'fillet', name: 'Round', edge: `${found.solid.id}.edge`, radius: id });
	found.body.features.push(id);
}

function shellSolid(document: CadDocument, wall: number | undefined, face?: string, target?: string): void {
	const askedId = face?.split('.')[0] || target;
	const asked = askedId ? document.features.find((feature) => feature.id === askedId) : undefined;
	const solid = shellSource(document, asked) || trimTarget(document, asked?.id || target)?.solid;
	if (!solid || (solid.type !== 'extrude' && !isPrimitive(solid))) throw new RebuildError('Shell needs a solid');
	if (solid.type === 'sphere' || solid.type === 'torus') throw new RebuildError('Shell opens a flat face. This shape has none.');
	const role = String(face || '').endsWith('.start') ? 'start' : 'end';
	const span = shellSpan(solid, document.parameters);
	const tightest = tightestTrim(document, solid.id);
	const room = tightest > 0 ? tightest / 2 : 2;
	const chosen = wall && wall > 0 ? wall : Math.min(2, span > 0 ? span / 4 : 2, room);
	if (!(chosen > 0) || (span > 0 && chosen >= span / 2)) throw new RebuildError('The wall has to be thinner than the solid');
	if (tightest > 0 && chosen >= tightest) throw new RebuildError('The wall has to be thinner than the round');
	const id = nextFeatureId(document, 'shell');
	document.parameters[id] = Math.round(chosen * 100) / 100;
	document.features.push({ id, type: 'shell', name: freeName(document, 'Shell'), face: `${solid.id}.${role}`, wall: id });
	const body = bodyOf(document, solid.id);
	if (body && !body.features.includes(id)) body.features.push(id);
}

/** Cuts a wedge out of the solid on screen. A later slice cuts whatever the earlier one left. */
function addSlice(document: CadDocument, target?: string, axis?: 'x' | 'y' | 'z'): void {
	const asked = sliceAsked(document, target);
	if (!asked) throw new RebuildError('Slice needs a solid');
	const tip = sliceTip(document, asked);
	const id = nextFeatureId(document, 'slice');
	const start = `${id}.start`;
	const end = `${id}.end`;
	document.parameters[start] = 0;
	document.parameters[end] = 90;
	document.parameters[`${id}.axis`] = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
	document.parameters[`${id}.px`] = 0;
	document.parameters[`${id}.py`] = 0;
	document.parameters[`${id}.pz`] = 0;
	document.features.push({ id, type: 'slice', name: freeName(document, 'Slice'), target: tip.id, start, end });
	const body = bodyOf(document, tip.id);
	if (body && !body.features.includes(id)) body.features.push(id);
}

function sliceAsked(document: CadDocument, target?: string): Feature | undefined {
	const id = target?.split('.')[0];
	if (id) {
		const body = document.bodies.find((item) => item.id === id);
		if (body) {
			const found = [...featuresOn(document, body)].reverse().find((feature) => sliceable(feature));
			if (found) return found;
		}
		const feature = document.features.find((item) => item.id === id);
		if (sliceable(feature)) return feature;
	}
	for (const body of [...document.bodies].reverse()) {
		const found = [...featuresOn(document, body)].reverse().find((feature) => sliceable(feature));
		if (found) return found;
	}
	return [...document.features].reverse().find((feature) => sliceable(feature));
}

function featuresOn(document: CadDocument, body: CadDocument['bodies'][number]): Feature[] {
	return body.features.map((featureId) => document.features.find((feature) => feature.id === featureId)).filter((feature): feature is Feature => !!feature);
}

function sliceable(feature: Feature | undefined): feature is Feature {
	if (!feature) return false;
	if (feature.type === 'slice' || feature.type === 'shell' || feature.type === 'fillet' || feature.type === 'chamfer') return true;
	if (feature.type === 'diff' || feature.type === 'intersect' || feature.type === 'merge') return true;
	if (feature.type === 'loft' || feature.type === 'revolve' || feature.type === 'sweep' || feature.type === 'sheet' || feature.type === 'import') return true;
	if (feature.type === 'extrude') return feature.mode !== 'tool';
	return isPrimitive(feature) && feature.mode !== 'tool';
}

/** The solid a later slice should cut: the one on screen, then any slice already taken from it. */
function sliceTip(document: CadDocument, start: Feature): Feature {
	const tree = partTree(document);
	let cursor = start.id;
	const climbed = new Set<string>();
	while (!climbed.has(cursor)) {
		climbed.add(cursor);
		const parent = (tree.parent as Map<string, string>).get(cursor);
		if (!parent) break;
		const next = document.features.find((item) => item.id === parent);
		if (!sliceable(next)) break;
		cursor = parent;
	}
	let tip = document.features.find((item) => item.id === cursor) || start;
	const seen = new Set<string>();
	let moved = true;
	while (moved) {
		moved = false;
		for (const item of document.features) {
			if (item.type !== 'slice' || item.target !== tip.id || seen.has(item.id)) continue;
			seen.add(item.id);
			tip = item;
			moved = true;
		}
	}
	return tip;
}

function addSheet(document: CadDocument, thickness: number, sketchId?: string): void {
	for (const feature of document.features) if (feature.type === 'sketch') sealProfile(feature);
	const asked = sketchId ? document.features.find((feature): feature is SketchFeature => feature.type === 'sketch' && feature.id === sketchId) : undefined;
	const sketch = (asked && closed(asked, document.parameters) ? asked : undefined) || lastSketch(document, (item) => closed(item, document.parameters));
	if (!sketch) throw new RebuildError('Draw a closed profile before making a sheet');
	const id = nextFeatureId(document, 'sheet');
	const key = `${id}.thickness`;
	document.parameters[key] = thickness > 0 ? Math.round(thickness * 100) / 100 : 2;
	document.features.push({ id, type: 'sheet', name: freeName(document, 'Sheet'), sketch: sketch.id, thickness: key, bends: [] });
}

function addBend(document: CadDocument, target?: string): void {
	const sheet = findSheet(document, target);
	const span = sketchSpan(sheetSketch(document, sheet), document.parameters);
	const at = Math.round(((span.min + span.max) / 2) * 100) / 100;
	const thickness = Number(document.parameters[sheet.thickness]) || 0;
	if (!(span.max - span.min > thickness * 2)) throw new RebuildError('The sheet is too narrow to bend');
	let number = sheet.bends.length + 1;
	let id = `${sheet.id}.b${number}`;
	while (sheet.bends.some((bend) => bend.id === id)) {
		number += 1;
		id = `${sheet.id}.b${number}`;
	}
	document.parameters[`${id}.at`] = at;
	document.parameters[`${id}.angle`] = 90;
	document.parameters[`${id}.radius`] = Math.round((Number(document.parameters[sheet.thickness]) || 1) * 100) / 100;
	sheet.bends = [...sheet.bends, { id, at: `${id}.at`, angle: `${id}.angle`, radius: `${id}.radius` }];
	if (sheet.flat) sheet.flat = false;
}

function toggleFlat(document: CadDocument, target?: string): void {
	const sheet = findSheet(document, target);
	sheet.flat = !sheet.flat;
}

function findSheet(document: CadDocument, target?: string): SheetFeature {
	const asked = target ? document.features.find((feature): feature is SheetFeature => feature.type === 'sheet' && feature.id === target) : undefined;
	const sheet = asked || lastFeature(document, (feature): feature is SheetFeature => feature.type === 'sheet');
	if (!sheet || sheet.type !== 'sheet') throw new RebuildError('Make a sheet before bending it');
	return sheet;
}

function sheetSketch(document: CadDocument, sheet: SheetFeature): SketchFeature {
	const sketch = document.features.find((feature): feature is SketchFeature => feature.type === 'sketch' && feature.id === sheet.sketch);
	if (!sketch) throw new RebuildError('The sheet has lost its sketch');
	return sketch;
}

function sketchSpan(sketch: SketchFeature, parameters: Parameters): { min: number; max: number } {
	if (usesItems(sketch)) layoutItems(sketch, parameters);
	const used = new Set<string>();
	for (const entity of sketch.entities) {
		if (entity.type === 'line' || entity.type === 'arc' || entity.type === 'curve') {
			used.add(entity.a);
			used.add(entity.b);
			if (entity.type === 'curve') for (const id of entity.points) used.add(id);
		}
		if (entity.type === 'circle') used.add(entity.center);
	}
	const xs = sketch.points.filter((point) => used.has(point.id)).map((point) => point.x);
	if (xs.length < 2) throw new RebuildError('The sheet sketch needs a width to bend across');
	return { min: Math.min(...xs), max: Math.max(...xs) };
}

function shellSource(document: CadDocument, feature: Feature | undefined): Feature | undefined {
	if (!feature) return undefined;
	if (feature.type === 'extrude' || isPrimitive(feature)) return feature;
	const ownerId = feature.type === 'fillet' || feature.type === 'chamfer'
		? String(feature.edge || '').split('.')[0]
		: feature.type === 'shell'
			? String(feature.face || '').split('.')[0]
			: '';
	const owner = ownerId ? document.features.find((item) => item.id === ownerId) : undefined;
	return shellSource(document, owner);
}

function tightestTrim(document: CadDocument, solidId: string): number {
	let tightest = 0;
	for (const feature of document.features) {
		if (feature.type !== 'fillet' && feature.type !== 'chamfer') continue;
		if (String(feature.edge || '').split('.')[0] !== solidId) continue;
		const picks = feature.edges || [];
		const amounts = picks.length
			? picks.flatMap((edge) => [Number(document.parameters[edge.amount]), edge.amount2 ? Number(document.parameters[edge.amount2]) : 0])
			: [Number(document.parameters[feature.type === 'fillet' ? feature.radius : feature.distance])];
		for (const amount of amounts) {
			if (amount > 0 && (!tightest || amount < tightest)) tightest = amount;
		}
	}
	return tightest;
}

function shellSpan(feature: Feature, parameters: CadDocument['parameters']): number {
	if (feature.type === 'extrude') return Number(parameters[feature.distance]) || 0;
	if (!isPrimitive(feature)) return 0;
	const values = [feature.width, feature.depth, feature.height, feature.radius]
		.map((key) => (key ? Number(parameters[key]) : 0))
		.filter((value) => value > 0);
	return values.length ? Math.min(...values) : 0;
}

function chamferCrest(document: CadDocument, distance: number, target?: string): void {
	const found = trimTarget(document, target);
	const solid = found?.solid;
	if (solid?.type === 'extrude' && solid.mode === 'fuse') {
		const id = nextFeatureId(document, 'chamfer');
		document.parameters[id] = distance;
		document.features.push({ id, type: 'chamfer', edge: `${solid.id}.crest`, distance: id });
		return;
	}
	if (!found?.solid) throw new RebuildError('Chamfer needs a solid');
	const id = nextFeatureId(document, 'chamfer');
	document.parameters[id] = distance;
	document.features.push({ id, type: 'chamfer', name: 'Chamfer', edge: `${found.solid.id}.edge`, distance: id });
	found.body.features.push(id);
}

type EdgeOp = { kind: 'fillet' | 'chamfer'; body: string; feature?: string; target?: string; at: [number, number, number]; along: [number, number, number]; amount?: number };

/** Adds a picked edge to a round or chamfer, making a new one on the body when none is named. */
export function pickEdge(document: CadDocument, op: EdgeOp): string {
	ensureBodies(document);
	const length = Math.hypot(op.along[0], op.along[1], op.along[2]);
	if (!(length > 1e-9)) throw new RebuildError('That edge has no direction');
	const named = op.feature ? document.features.find((item) => item.id === op.feature) : undefined;
	if (op.feature && !named) throw new RebuildError('Feature not found');
	if (named && named.type !== op.kind) throw new RebuildError(`${named.name || named.id} is not a ${op.kind === 'fillet' ? 'round' : 'chamfer'}`);
	const subject = trimSubject(document, op.target);
	if (named && subject) {
		const owner = String((named as Trim).edge || '').split('.')[0];
		if (subject.id !== owner) throw new RebuildError(op.kind === 'fillet' ? 'Round stays on one part' : 'Chamfer stays on one part');
	}
	const feature = (named as Trim | undefined) || addTrim(document, op);
	const picks = feature.edges || [];
	const at = op.at.map((value) => Math.round(value * 1000) / 1000) as [number, number, number];
	const along = op.along.map((value) => Math.round((value / length) * 10000) / 10000) as [number, number, number];
	if (picks.some((pick) => samePickedEdge(pick, at, along))) throw new RebuildError('That edge is already picked');
	let number = 1;
	while (picks.some((pick) => pick.id === `e${number}`)) number += 1;
	const amount = `${feature.id}.e${number}`;
	const fallback = picks.length ? document.parameters[picks[picks.length - 1].amount] : document.parameters[feature.type === 'fillet' ? feature.radius : feature.distance];
	document.parameters[amount] = op.amount ?? (Number(fallback) > 0 ? Number(fallback) : 2);
	feature.edges = [...picks, { id: `e${number}`, at, along, amount }];
	return feature.id;
}

/** True when this pick is the same edge. A corner shared with another edge is not the same edge. */
function samePickedEdge(pick: { at?: [number, number, number]; along?: [number, number, number] }, at: [number, number, number], along: [number, number, number]): boolean {

	if (!pick.at) return false;

	const gap = Math.hypot(pick.at[0] - at[0], pick.at[1] - at[1], pick.at[2] - at[2]);
	if (gap >= 0.01) return false;

	if (!pick.along) return true;

	const dot = Math.abs(pick.along[0] * along[0] + pick.along[1] * along[1] + pick.along[2] * along[2]);
	return dot > 0.9;
}

type Trim = Extract<Feature, { type: 'fillet' | 'chamfer' }>;

function addTrim(document: CadDocument, op: EdgeOp): Trim {
	const found = trimTarget(document, op.body);
	const subject = trimSubject(document, op.target) || found?.solid;
	if (!found || !subject) throw new RebuildError(op.kind === 'fillet' ? 'Round needs a solid' : 'Chamfer needs a solid');
	const id = nextFeatureId(document, op.kind);
	document.parameters[id] = op.amount ?? 2;
	const name = freeName(document, op.kind === 'fillet' ? 'Round' : 'Chamfer');
	const feature: Trim = op.kind === 'fillet'
		? { id, type: 'fillet', name, edge: `${subject.id}.edge`, radius: id, edges: [] }
		: { id, type: 'chamfer', name, edge: `${subject.id}.edge`, distance: id, edges: [] };
	document.features.push(feature);
	found.body.features.push(id);
	return feature;
}

/** The one solid a round or chamfer may trim: the part under the cursor, or the outermost merge, diff, or intersect that now holds it. */
function trimSubject(document: CadDocument, asked?: string): Feature | undefined {
	if (!asked) return undefined;

	const feature = document.features.find((item) => item.id === asked);

	if (!feature || feature.type === 'fillet' || feature.type === 'chamfer' || feature.type === 'sketch') return undefined;

	let subject: Feature | undefined;
	if (isCompound(feature)) subject = feature;
	else {
		const compound = compoundAncestor(document, feature.id);
		if (compound) subject = compound;
		else {
			if (roundable(feature)) return feature;

			return undefined;
		}
	}
	let outer = compoundAncestor(document, subject.id);
	while (outer) {
		subject = outer;
		outer = compoundAncestor(document, subject.id);
	}
	return subject;
}

/** Takes one edge off a round or chamfer. The feature goes with its last edge. */
export function dropEdge(document: CadDocument, featureId: string, edgeId: string): void {
	const feature = document.features.find((item) => item.id === featureId);
	if (!feature || (feature.type !== 'fillet' && feature.type !== 'chamfer')) throw new RebuildError('Round or chamfer not found');
	const pick = feature.edges?.find((item) => item.id === edgeId);
	if (!pick) throw new RebuildError('Edge not found');
	if ((feature.edges || []).length === 1) {
		removePart(document, 'feature', feature.id);
		return;
	}
	feature.edges = (feature.edges || []).filter((item) => item.id !== edgeId);
	delete document.parameters[pick.amount];
	if (pick.amount2) delete document.parameters[pick.amount2];
}

/** Sets how one picked edge is rounded or chamfered, and seeds the second size from the first. */
export function setEdgeMode(document: CadDocument, featureId: string, edgeId: string, mode: 'uniform' | 'edge' | 'side', flip?: boolean): void {
	const feature = document.features.find((item) => item.id === featureId);

	if (!feature || (feature.type !== 'fillet' && feature.type !== 'chamfer')) throw new RebuildError('Round or chamfer not found');

	const pick = feature.edges?.find((item) => item.id === edgeId);

	if (!pick) throw new RebuildError('Edge not found');

	if (feature.type === 'fillet' && mode === 'side') throw new RebuildError('Round uses Uniform or Edge');

	if (feature.type === 'chamfer' && mode === 'edge') throw new RebuildError('Chamfer uses Uniform or Side');

	pick.mode = mode;
	if (mode === 'uniform') {
		delete pick.flip;

		return;
	}
	if (!pick.amount2) {
		pick.amount2 = `${pick.amount}.b`;
		document.parameters[pick.amount2] = Number(document.parameters[pick.amount]) || 2;
	}
	if (flip !== undefined) pick.flip = flip;
}

function freeName(document: CadDocument, base: string): string {
	const taken = new Set(document.features.map((item) => item.name).filter(Boolean));
	if (!taken.has(base)) return base;
	let number = 2;
	while (taken.has(`${base} ${number}`)) number += 1;
	return `${base} ${number}`;
}

function trimTarget(document: CadDocument, target?: string): { body: CadDocument['bodies'][number]; solid?: Feature; cut?: Feature } | undefined {
	const body = (target && document.bodies.find((item) => item.id === target))
		|| (target && bodyOf(document, target))
		|| [...document.bodies].reverse().find((item) => item.features.some((id) => roundable(document.features.find((feature) => feature.id === id))));
	if (!body) return undefined;
	const features = body.features.map((id) => document.features.find((feature) => feature.id === id)).filter((feature): feature is Feature => !!feature);
	const solid = [...features].reverse().find((feature) => roundable(feature));
	const cut = [...features].reverse().find((feature) => feature.type === 'hole' || feature.type === 'cut');
	return { body, solid, cut };
}

function roundable(feature: Feature | undefined): feature is Feature {
	if (!feature) return false;
	if (feature.type === 'diff' || feature.type === 'intersect') return true;
	if (feature.type === 'extrude') return feature.mode !== 'tool';
	return isPrimitive(feature) && feature.mode !== 'tool';
}

function patternFeature(document: CadDocument, count: number, spacing: number, direction: 'x' | 'y' | 'z'): void {
	if (!Number.isInteger(count) || count < 2 || count > 12) throw new RebuildError('A pattern needs between 2 and 12 copies');
	if (direction === 'z') {
		const cut = lastFeature(document, (feature): feature is Feature => feature.type === 'cut' || feature.type === 'hole');
		const solid = lastFeature(document, (feature): feature is ExtrudeFeature | PrimitiveFeature => isSolidFeature(feature) && feature.mode !== 'tool');
		const cutLater = !!cut && (!solid || document.features.indexOf(cut) > document.features.indexOf(solid));
		const target = cutLater ? cut : solid;
		if (!target) throw new RebuildError('Circular pattern needs a hole or a shape');
		if (spacing <= 0 || spacing >= 360) throw new RebuildError('Circular spacing is an angle around Z');
		const id = nextFeatureId(document, 'pattern');
		document.parameters[id] = spacing;
		document.features.push({ id, type: 'pattern', feature: target.id, count, spacing: id, direction: 'z' });
		const owner = bodyOf(document, target.id);
		if (owner) owner.features.push(id);
		return;
	}
	const cut = lastFeature(document, (feature): feature is Feature => feature.type === 'cut' || feature.type === 'hole');
	if (!cut) throw new RebuildError('Pattern needs a cut');
	const id = nextFeatureId(document, 'pattern');
	document.parameters[id] = spacing;
	document.features.push({ id, type: 'pattern', feature: cut.id, count, spacing: id, direction });
}

function mirrorFeature(document: CadDocument, plane: 'yz' | 'xz'): void {
	const feature = lastFeature(document, (item): item is Feature => item.type === 'cut' || item.type === 'hole' || item.type === 'extrude' || item.type === 'revolve' || isPrimitive(item));
	if (!feature) throw new RebuildError('Mirror needs a feature');
	document.features.push({ id: nextFeatureId(document, 'mirror'), type: 'mirror', feature: feature.id, plane });
}

function namedSolids(document: CadDocument, noun: string, targetId?: string, toolId?: string, more?: string[]): Feature[] {
	ensureBodies(document);
	const named = [targetId, toolId, ...(more || [])].filter((id): id is string => !!id);
	if (named.length) {
		const chosen: Feature[] = [];
		for (const id of named) {
			const solid = operandOf(document, id);
			if (!solid) throw new RebuildError(`${noun} needs the parts you selected`);
			if (!chosen.some((feature) => feature.id === solid.id)) chosen.push(solid);
		}
		if (chosen.length < 2) throw new RebuildError(`${noun} needs two parts`);
		return chosen;
	}
	const solids = document.features.filter((feature) => isSolidFeature(feature) && feature.mode !== 'tool');
	if (solids.length < 2) throw new RebuildError(`${noun} needs two solids`);
	return [solids[solids.length - 2], solids[solids.length - 1]];
}

/** A round or chamfer is the solid it made. A cube under one uses that result. */
function operandOf(document: CadDocument, id: string): Feature | undefined {
	const feature = document.features.find((item) => item.id === id);
	if (!feature) return undefined;
	if (feature.type === 'fillet' || feature.type === 'chamfer' || feature.type === 'shell' || feature.type === 'slice') return sliceTip(document, feature);
	const trim = document.features.find((item) => (item.type === 'fillet' || item.type === 'chamfer' || item.type === 'shell') && String(item.type === 'shell' ? item.face : item.edge || '').split('.')[0] === id);
	if (trim) return sliceTip(document, trim);
	if (isOperand(feature)) return sliceTip(document, feature);
	return undefined;
}

function isOperand(feature: Feature): boolean {
	return isSolidFeature(feature) || feature.type === 'fillet' || feature.type === 'chamfer' || feature.type === 'shell' || feature.type === 'slice' || feature.type === 'sheet' || feature.type === 'import' || feature.type === 'diff' || feature.type === 'intersect' || feature.type === 'merge' || feature.type === 'loft' || feature.type === 'revolve' || feature.type === 'sweep';
}

function seatOperand(document: CadDocument, target: Feature, tool: Feature, mode: 'tool' | 'fuse'): void {
	const hostOf = (feature: Feature) => bodyOf(document, feature.id) || (feature.type === 'fillet' || feature.type === 'chamfer' ? bodyOf(document, String(feature.edge || '').split('.')[0]) : undefined) || (feature.type === 'shell' ? bodyOf(document, feature.face.split('.')[0]) : undefined) || (feature.type === 'slice' ? bodyOf(document, feature.target) : undefined);
	const toolBody = hostOf(tool);
	const targetBody = hostOf(target);
	if (!toolBody || !targetBody) throw new RebuildError('The part needs a body');
	if (toolBody.id !== targetBody.id) {
		foldBody(document, targetBody, toolBody, tool.id, mode);
		return;
	}
	if (isPrimitive(tool) || tool.type === 'extrude') tool.mode = mode;
}

function diffSolids(document: CadDocument, targetId?: string, toolId?: string, more?: string[]): void {
	const [target, ...tools] = namedSolids(document, 'Diff', targetId, toolId, more);
	for (const tool of tools) seatOperand(document, target, tool, 'tool');
	const diffId = nextFeatureId(document, 'diff');
	const feature: Feature = { id: diffId, type: 'diff', target: target.id, tool: tools[0].id, ...(tools.length > 1 ? { tools: tools.map((tool) => tool.id) } : {}) };
	document.features.push(feature);
	const targetBody = bodyOf(document, target.id);
	if (targetBody && !targetBody.features.includes(diffId)) targetBody.features.push(diffId);
	forgetChildEyes(document, [target.id, ...tools.map((tool) => tool.id)]);
}

function intersectSolids(document: CadDocument, targetId?: string, toolId?: string, more?: string[]): void {
	const [target, ...tools] = namedSolids(document, 'Intersect', targetId, toolId, more);
	for (const tool of tools) seatOperand(document, target, tool, 'tool');
	const id = nextFeatureId(document, 'intersect');
	const feature: Feature = { id, type: 'intersect', target: target.id, tool: tools[0].id, ...(tools.length > 1 ? { tools: tools.map((tool) => tool.id) } : {}) };
	document.features.push(feature);
	const targetBody = bodyOf(document, target.id);
	if (targetBody && !targetBody.features.includes(id)) targetBody.features.push(id);
	forgetChildEyes(document, [target.id, ...tools.map((tool) => tool.id)]);
}

export function mergeSolids(document: CadDocument, targetId?: string, toolId?: string, more?: string[]): CadDocument {
	const [target, ...tools] = namedSolids(document, 'Merge', targetId, toolId, more);
	for (const tool of tools) seatOperand(document, target, tool, 'tool');
	const body = bodyOf(document, target.id);
	if (body) {
		// Several merges become a new compound after all of them. Folding them into the first merge leaves the later ones as their own rows.
		const grouping = [target, ...tools].filter((feature) => feature.type === 'merge').length >= 2;
		const existing = grouping ? undefined : document.features.find((feature) => {
			if (feature.type !== 'merge' || !body.features.includes(feature.id)) return false;
			const members = new Set([feature.id, feature.target, feature.tool, ...(feature.tools || [])]);
			return members.has(target.id);
		});
		if (existing && existing.type === 'merge') {
			for (const tool of tools) adoptTool(existing, tool.id);
			forgetChildEyes(document, tools.map((tool) => tool.id));
		} else {
			const id = nextFeatureId(document, 'merge');
			const feature: Feature = {
				id,
				type: 'merge',
				name: 'Merge',
				target: target.id,
				tool: tools[0].id,
				...(tools.length > 1 ? { tools: tools.map((tool) => tool.id) } : {}),
			};
			document.features.push(feature);
			body.features.push(id);
			forgetChildEyes(document, [target.id, ...tools.map((tool) => tool.id)]);
		}
	}
	return document;
}

/** A new compound's children start hidden. Their eyes matter once the compound itself is hidden. */
function forgetChildEyes(document: CadDocument, ids: string[]): void {
	const drop = new Set(ids.filter(Boolean));
	if (!drop.size) return;
	if (document.revealed?.length) document.revealed = document.revealed.filter((id) => !drop.has(id));
	if (document.concealed?.length) document.concealed = document.concealed.filter((id) => !drop.has(id));
}

const shapeDefaults: Record<PrimitiveType, { width?: number; depth?: number; height?: number; radius?: number; inner?: number; sides?: number; pitch?: number }> = {
	cube: { width: 20, depth: 20, height: 20 },
	cylinder: { radius: 10, height: 20 },
	sphere: { radius: 12 },
	cone: { radius: 12, inner: 0, height: 20 },
	tube: { radius: 12, inner: 8, height: 20 },
	torus: { radius: 16, inner: 5 },
	prism: { radius: 12, sides: 6, height: 20 },
	pyramid: { radius: 12, sides: 4, height: 20 },
	thread: { radius: 5, height: 20, pitch: 1.5, depth: 0.9 },
};

function isShapeCommand(command: string): command is PrimitiveType {
	return command in shapeDefaults;
}

export function duplicateFeature(document: CadDocument, featureId: string, folder?: string, into?: string): CadDocument {
	ensureBodies(document);
	if (into) {
		pasteIntoBody(document, featureId, into);
		return document;
	}
	const owned = document.bodies.find((body) => body.id === featureId);
	if (owned) {
		duplicateBody(document, owned, folder);
		return document;
	}
	const source = document.features.find((item) => item.id === featureId);
	if (source && copiedTogether(source)) {
		duplicateGathered(document, source, folder);
		return document;
	}
	if (!source || !isPrimitive(source)) throw new RebuildError('Copy a part to paste another');
	const created = addPrimitive(document, source.type);
	for (const field of ['width', 'depth', 'height', 'radius', 'inner', 'sides', 'pitch'] as const) {
		const from = source[field];
		const to = created[field];
		if (from && to && document.parameters[from] !== undefined) document.parameters[to] = document.parameters[from];
	}
	for (const field of ['x', 'y', 'z', 'rx', 'ry', 'rz'] as const) {
		const from = source[field];
		if (!from || document.parameters[from] === undefined) continue;
		const key = `${created.id}.${field}`;
		created[field] = key;
		document.parameters[key] = document.parameters[from];
	}
	for (const suffix of ['form', 'hand', 'starts', 'px', 'py', 'pz', 'anchored', 'centered', 'oval', 'radiusY', 'innerY']) {
		const value = document.parameters[`${source.id}.${suffix}`];
		if (value !== undefined) document.parameters[`${created.id}.${suffix}`] = value;
	}
	created.name = created.id;
	if (folder) created.folder = folder;
	const sourceBody = document.bodies.find((body) => body.features.includes(source.id) && body.features[0] !== created.id);
	const copyBody = document.bodies.find((body) => body.features.includes(created.id));
	if (sourceBody && copyBody && sourceBody.id !== copyBody.id) {
		copyBody.placement = { ...sourceBody.placement };
		copyPivot(document, sourceBody.id, copyBody.id);
	}
	if (sourceBody) copyPivot(document, sourceBody.id, created.id);
	return document;
}

function copyPivot(document: CadDocument, fromId: string, toId: string): void {
	if (!fromId || !toId || fromId === toId) return;
	for (const axis of ['x', 'y', 'z']) {
		const value = document.parameters[`${fromId}.p${axis}`];
		if (value === undefined || document.parameters[`${toId}.p${axis}`] !== undefined) continue;
		document.parameters[`${toId}.p${axis}`] = value;
	}
}

function duplicateBody(document: CadDocument, body: CadDocument['bodies'][number], folder?: string): void {
	const idMap = cloneFeatures(document, body.features, folder);
	const created: CadDocument['bodies'][number] = {
		id: nextBodyId(document),
		features: body.features.flatMap((id) => {
			const next = idMap.get(id);
			return next ? [next] : [];
		}),
		placement: { ...body.placement },
	};
	if (body.name) created.name = `${body.name} copy`;
	if (body.colour) created.colour = body.colour;
	document.bodies.push(created);
	copyPivot(document, body.id, created.id);
}

function copiedTogether(feature: Feature): boolean {
	return feature.type === 'diff' || feature.type === 'intersect' || feature.type === 'merge' || feature.type === 'fillet' || feature.type === 'chamfer';
}

/** A copied diff, intersect, round, or chamfer becomes its own body, with the parts it is made from and nothing else in that body. */
function duplicateGathered(document: CadDocument, source: Feature, folder?: string): void {
	const ids = gatheredSources(document, source);
	if (!ids.length) throw new RebuildError('Copy a part to paste another');
	const idMap = cloneFeatures(document, ids, folder);
	const sourceBody = bodyOf(document, source.id);
	const createdId = nextBodyId(document);
	document.bodies.push({
		id: createdId,
		features: ids.flatMap((id) => {
			const next = idMap.get(id);
			return next ? [next] : [];
		}),
		placement: { ...(sourceBody?.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }) },
	});
	if (sourceBody) copyPivot(document, sourceBody.id, createdId);
}

function pasteIntoBody(document: CadDocument, featureId: string, into: string): void {
	const host = placeHost(document, into);
	const target = host?.body;
	if (!target) throw new RebuildError('Copy a part to paste another');
	const owned = document.bodies.find((body) => body.id === featureId);
	const source = document.features.find((item) => item.id === featureId);
	const ids = owned ? owned.features.slice() : gatheredSources(document, source);
	if (!ids.length) throw new RebuildError('Copy a part to paste another');
	const idMap = cloneFeatures(document, ids);
	const joining = !!host.compound && !!source && !owned && (!copiedTogether(source) || isCompound(source));
	if (!joining && !owned && !(source && copiedTogether(source))) loosenCopies(document, idMap);
	const created = ids.flatMap((id) => {
		const nextId = idMap.get(id);
		return nextId ? [nextId] : [];
	});
	if (joining && host.compound) seatInCompound(document, host.compound, created, source && isCompound(source) ? (idMap.get(source.id) || '') : '');
	else target.features.push(...created);
	const sourceBody = owned || bodyOf(document, featureId);
	if (sourceBody && sourceBody.id !== target.id) for (const nextId of created) copyPivot(document, sourceBody.id, nextId);
	absorbBodyPlacement(document, target);
}

/** The part the tree shows under this node, in body order so a pasted merge can claim its members. A merge can still list cubes an earlier merge already owns; those stay with that merge. */
function gatheredSources(document: CadDocument, source: Feature | undefined): string[] {
	if (!source) return [];
	const shown = partTree(document).children as Map<string, string[]>;
	const wanted = new Set<string>();
	const visit = (id: string) => {
		if (!id || wanted.has(id)) return;
		const feature = document.features.find((item) => item.id === id);
		if (!feature) return;
		wanted.add(id);
		if (isCompound(feature)) {
			for (const child of shown.get(id) || []) visit(child);
			return;
		}
		for (const ref of linkedFeatures(feature)) visit(ref);
	};
	visit(source.id);
	const body = bodyOf(document, source.id);
	const inBody = (body?.features || []).filter((id) => wanted.has(id));
	const ahead = document.features.map((item) => item.id).filter((id) => wanted.has(id) && !inBody.includes(id));
	return [...ahead, ...inBody];
}

function linkedFeatures(feature: Feature): string[] {
	const refs: string[] = [];
	const record = feature as Feature & Record<string, unknown>;
	for (const key of ['sketch', 'profile', 'feature', 'target', 'tool', 'edge'] as const) {
		const value = record[key];
		if (typeof value === 'string') refs.push(value.split('.')[0]);
	}
	if (feature.type === 'loft') {
		for (const value of feature.sketches) refs.push(value);
		if (feature.guide) refs.push(feature.guide);
	}
	if ('tools' in feature && feature.tools) for (const value of feature.tools) refs.push(value);
	return refs;
}

function cloneFeatures(document: CadDocument, featureIds: string[], folder?: string): Map<string, string> {
	const known = new Set(document.features.map((feature) => feature.id));
	const used = new Set(known);
	const idMap = new Map<string, string>();
	for (const featureId of featureIds) {
		const feature = document.features.find((item) => item.id === featureId);
		if (!feature) continue;
		idMap.set(feature.id, freshId(used, feature.type));
	}
	for (const featureId of featureIds) {
		const feature = document.features.find((item) => item.id === featureId);
		const nextId = feature && idMap.get(feature.id);
		if (!feature || !nextId) continue;
		const copy = structuredClone(feature);
		copy.id = nextId;
		rewriteFeature(copy, idMap, known);
		copy.name = nextId;
		if (folder) copy.folder = folder;
		document.features.push(copy);
	}
	copyMappedParameters(document, document, idMap);
	return idMap;
}

/** Copied rows from another part. Ids are still the source ids; paste gives them new ones. */
export type CarriedPart = {
	features: Feature[];
	parameters: Record<string, number>;
	bodies: { id: string; name?: string; colour?: string; features: string[]; placement: CadDocument['bodies'][number]['placement'] }[];
};

export function pasteCarried(document: CadDocument, carried: CarriedPart, roots: string[], folder?: string, into?: string): CadDocument {
	if (document.kind === 'assembly') throw new RebuildError('Open a part to paste into');
	ensureBodies(document);
	const source = carriedDocument(carried);
	const before = document.features.length + document.bodies.length;
	for (const id of roots) {
		const isBody = source.bodies.some((body) => body.id === id);
		if (!isBody && !source.features.some((feature) => feature.id === id)) continue;
		bringAcross(document, source, id, folder, isBody ? undefined : into);
	}
	if (document.features.length + document.bodies.length === before) throw new RebuildError('Copy a part to paste another');
	return document;
}

function carriedDocument(carried: CarriedPart): CadDocument {
	const document = createBlank('carried', 'Carried');
	document.features = structuredClone(carried.features);
	document.parameters = { ...document.parameters, ...carried.parameters };
	document.bodies = carried.bodies.map((body) => ({
		id: body.id,
		features: [...body.features],
		placement: { ...body.placement },
		...(body.name ? { name: body.name } : {}),
		...(body.colour ? { colour: body.colour } : {}),
	}));
	return document;
}

function bringAcross(target: CadDocument, source: CadDocument, featureId: string, folder?: string, into?: string): void {
	if (into) {
		pasteIntoFrom(target, source, featureId, into);
		return;
	}
	const owned = source.bodies.find((body) => body.id === featureId);
	if (owned) {
		duplicateBodyFrom(target, source, owned, folder);
		return;
	}
	const feature = source.features.find((item) => item.id === featureId);
	if (feature && isPrimitive(feature)) {
		duplicatePrimitiveFrom(target, source, feature, folder);
		return;
	}
	if (!feature) throw new RebuildError('Copy a part to paste another');
	duplicateGatheredFrom(target, source, feature, folder);
}

function duplicatePrimitiveFrom(target: CadDocument, source: CadDocument, feature: PrimitiveFeature, folder?: string): void {
	const created = addPrimitive(target, feature.type);
	copyShapeValues(target, source, feature, created);
	created.name = created.id;
	if (folder) created.folder = folder;
	const sourceBody = source.bodies.find((body) => body.features.includes(feature.id));
	const copyBody = target.bodies.find((body) => body.features.includes(created.id));
	if (sourceBody && copyBody) {
		copyBody.placement = { ...sourceBody.placement };
		copyPivotFrom(target, source, sourceBody.id, copyBody.id);
	}
	if (sourceBody) copyPivotFrom(target, source, sourceBody.id, created.id);
}

function copyShapeValues(target: CadDocument, source: CadDocument, from: PrimitiveFeature, created: PrimitiveFeature): void {
	for (const field of ['width', 'depth', 'height', 'radius', 'inner', 'sides', 'pitch'] as const) {
		const fromKey = from[field];
		const toKey = created[field];
		if (fromKey && toKey && source.parameters[fromKey] !== undefined) target.parameters[toKey] = source.parameters[fromKey];
	}
	for (const field of ['x', 'y', 'z', 'rx', 'ry', 'rz'] as const) {
		const fromKey = from[field];
		if (!fromKey || source.parameters[fromKey] === undefined) continue;
		const key = `${created.id}.${field}`;
		created[field] = key;
		target.parameters[key] = source.parameters[fromKey];
	}
	for (const suffix of ['form', 'hand', 'starts', 'px', 'py', 'pz', 'anchored', 'centered', 'oval', 'radiusY', 'innerY']) {
		const value = source.parameters[`${from.id}.${suffix}`];
		if (value !== undefined) target.parameters[`${created.id}.${suffix}`] = value;
	}
}

function duplicateBodyFrom(target: CadDocument, source: CadDocument, body: CadDocument['bodies'][number], folder?: string): void {
	const ids = closedFeatureIds(source.features, body.features, body.features);
	const idMap = cloneFrom(target, source, ids, folder);
	const created: CadDocument['bodies'][number] = {
		id: nextBodyId(target),
		features: ids.flatMap((id) => {
			const next = idMap.get(id);
			return next ? [next] : [];
		}),
		placement: { ...body.placement },
	};
	if (body.name) created.name = `${body.name} copy`;
	if (body.colour) created.colour = body.colour;
	target.bodies.push(created);
	copyPivotFrom(target, source, body.id, created.id);
}

function duplicateGatheredFrom(target: CadDocument, source: CadDocument, feature: Feature, folder?: string): void {
	const owner = bodyOf(source, feature.id);
	const ids = closedFeatureIds(source.features, gatheredSources(source, feature), owner?.features || []);
	if (!ids.length) throw new RebuildError('Copy a part to paste another');
	const idMap = cloneFrom(target, source, ids, folder);
	const createdId = nextBodyId(target);
	target.bodies.push({
		id: createdId,
		features: ids.flatMap((id) => {
			const next = idMap.get(id);
			return next ? [next] : [];
		}),
		placement: { ...(owner?.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }) },
	});
	if (owner) copyPivotFrom(target, source, owner.id, createdId);
}

function pasteIntoFrom(target: CadDocument, source: CadDocument, featureId: string, into: string): void {
	const host = placeHost(target, into);
	const destination = host?.body;
	if (!destination) throw new RebuildError('Copy a part to paste another');
	const owned = source.bodies.find((body) => body.id === featureId);
	const feature = source.features.find((item) => item.id === featureId);
	const owner = owned || (feature ? bodyOf(source, feature.id) : undefined);
	const ids = closedFeatureIds(source.features, owned ? owned.features.slice() : gatheredSources(source, feature), owner?.features || []);
	if (!ids.length) throw new RebuildError('Copy a part to paste another');
	const idMap = cloneFrom(target, source, ids);
	const joining = !!host.compound && !!feature && !owned && (!copiedTogether(feature) || isCompound(feature));
	if (!joining && !owned && !(feature && copiedTogether(feature))) loosenCopies(target, idMap);
	const created = ids.flatMap((id) => {
		const nextId = idMap.get(id);
		return nextId ? [nextId] : [];
	});
	if (joining && host.compound) seatInCompound(target, host.compound, created, feature && isCompound(feature) ? (idMap.get(feature.id) || '') : '');
	else destination.features.push(...created);
	if (owner) for (const nextId of created) copyPivotFrom(target, source, owner.id, nextId);
	absorbBodyPlacement(target, destination);
}

/** A paste into a body starts a new solid. A paste into a merge, diff, or intersect stays a member of it. */
function loosenCopies(document: CadDocument, idMap: Map<string, string>): void {
	for (const nextId of idMap.values()) {
		const copy = document.features.find((item) => item.id === nextId);
		if (copy && (isPrimitive(copy) || copy.type === 'extrude') && copy.mode && copy.mode !== 'new') copy.mode = 'new';
	}
}

function seatInCompound(document: CadDocument, compound: CompoundFeature, created: string[], rootId = ''): void {
	const body = bodyOf(document, compound.id);
	if (!body) return;
	body.features.splice(indexBefore(body, compound.id), 0, ...created);
	for (const nextId of (rootId ? [rootId] : created)) {
		const copy = document.features.find((item) => item.id === nextId);
		if (!copy) continue;
		const solid = isPrimitive(copy) || copy.type === 'extrude';
		if (solid && copy.mode) copy.mode = 'tool';
		if (solid || isCompound(copy)) adoptTool(compound, nextId);
	}
}

function cloneFrom(target: CadDocument, source: CadDocument, featureIds: string[], folder?: string): Map<string, string> {
	const known = new Set(source.features.map((feature) => feature.id));
	const used = new Set(target.features.map((feature) => feature.id));
	const idMap = new Map<string, string>();
	for (const featureId of featureIds) {
		const feature = source.features.find((item) => item.id === featureId);
		if (!feature) continue;
		idMap.set(feature.id, freshId(used, feature.type));
	}
	for (const featureId of featureIds) {
		const feature = source.features.find((item) => item.id === featureId);
		const nextId = feature && idMap.get(feature.id);
		if (!feature || !nextId) continue;
		const copy = structuredClone(feature);
		copy.id = nextId;
		rewriteFeature(copy, idMap, known);
		copy.name = nextId;
		if (folder) copy.folder = folder;
		else delete copy.folder;
		rememberConstraintParameters(target, source, feature, idMap);
		target.features.push(copy);
	}
	copyMappedParameters(target, source, idMap);
	return idMap;
}

function copyMappedParameters(target: CadDocument, source: CadDocument, idMap: Map<string, string>): void {
	for (const [key, value] of Object.entries(source.parameters)) {
		if (typeof value !== 'number' || !Number.isFinite(value)) continue;
		for (const [oldId, nextId] of idMap) {
			if (key !== oldId && !key.startsWith(`${oldId}.`)) continue;
			const nextKey = key === oldId ? nextId : `${nextId}${key.slice(oldId.length)}`;
			if (oldId === nextId && target.parameters[nextKey] !== undefined) continue;
			target.parameters[nextKey] = value;
		}
	}
}

function rememberConstraintParameters(target: CadDocument, source: CadDocument, feature: Feature, idMap: Map<string, string>): void {
	if (feature.type !== 'sketch') return;
	for (const constraint of feature.constraints) {
		if ((constraint.type !== 'distance' && constraint.type !== 'angle') || typeof constraint.value !== 'string') continue;
		const name = rewriteRef(constraint.value, idMap);
		const value = source.parameters[constraint.value];
		if (typeof value === 'number' && target.parameters[name] === undefined) target.parameters[name] = value;
	}
}

function copyPivotFrom(target: CadDocument, source: CadDocument, fromId: string, toId: string): void {
	if (!fromId || !toId) return;
	if (fromId === toId && target === source) return;
	for (const axis of ['x', 'y', 'z']) {
		const value = source.parameters[`${fromId}.p${axis}`];
		if (value === undefined || target.parameters[`${toId}.p${axis}`] !== undefined) continue;
		target.parameters[`${toId}.p${axis}`] = value;
	}
}

function rewriteFeature(copy: Feature, idMap: Map<string, string>, known: Set<string>): void {
	const members = isCompound(copy) ? { target: copy.target, tool: copy.tool, tools: copy.tools ? [...copy.tools] : undefined } : undefined;
	const fields = copy as Feature & Record<(typeof referenceFields)[number], string | undefined>;
	for (const key of referenceFields) {
		const value = fields[key];
		if (typeof value === 'string') fields[key] = rewriteRef(value, idMap);
	}
	if (copy.type === 'loft') {
		copy.sketches = copy.sketches.map((value) => rewriteRef(value, idMap));
		if (copy.guide) copy.guide = rewriteRef(copy.guide, idMap);
	}
	if (copy.type === 'sheet') {
		copy.bends = copy.bends.map((bend) => ({
			id: rewriteRef(bend.id, idMap),
			at: rewriteRef(bend.at, idMap),
			angle: rewriteRef(bend.angle, idMap),
			radius: rewriteRef(bend.radius, idMap),
		}));
	}
	if (copy.type === 'sketch') {
		copy.constraints = copy.constraints.map((constraint) => (constraint.type === 'distance' || constraint.type === 'angle') && typeof constraint.value === 'string'
			? { ...constraint, value: rewriteRef(constraint.value, idMap) }
			: constraint);
	}
	if (isCompound(copy) && copy.tools) copy.tools = copy.tools.map((value) => rewriteRef(value, idMap));
	if ((copy.type === 'fillet' || copy.type === 'chamfer') && copy.edges) {
		copy.edges = copy.edges.map((pick) => ({ ...pick, amount: rewriteRef(pick.amount, idMap), ...(pick.amount2 ? { amount2: rewriteRef(pick.amount2, idMap) } : {}) }));
	}
	if (!members || !isCompound(copy)) return;
	const keep = (id: string | undefined): string | undefined => {
		if (!id) return undefined;
		const next = idMap.get(id);
		if (next) return next;
		if (!known.has(id)) return id;
		return undefined;
	};
	const order: string[] = [];
	for (const id of [keep(members.target), keep(members.tool), ...(members.tools || []).map((id) => keep(id))]) {
		if (id && !order.includes(id)) order.push(id);
	}
	if (!order.length) {
		if (members.tools) delete copy.tools;
		return;
	}
	copy.target = order[0];
	copy.tool = order[1] || order[0];
	if (!members.tools) return;
	const rest = order.filter((id) => id !== copy.target);
	if (rest.length) copy.tools = rest;
	else delete copy.tools;
}

const referenceFields = ['width', 'depth', 'height', 'radius', 'inner', 'sides', 'pitch', 'x', 'y', 'z', 'rx', 'ry', 'rz', 'distance', 'edge', 'face', 'profile', 'feature', 'sketch', 'target', 'tool', 'spacing', 'wall', 'thickness', 'start', 'end'] as const;

function rewriteRef(value: string, idMap: Map<string, string>): string {
	const exact = idMap.get(value);
	if (exact) return exact;
	for (const [oldId, nextId] of idMap) {
		if (value.startsWith(`${oldId}.`)) return `${nextId}${value.slice(oldId.length)}`;
	}
	return value;
}

function freshId(used: Set<string>, prefix: string): string {
	let number = 1;
	while (used.has(`${prefix}-${number}`)) number += 1;
	const id = `${prefix}-${number}`;
	used.add(id);
	return id;
}

type CompoundFeature = Extract<Feature, { type: 'diff' | 'intersect' | 'merge' }>;

function isCompound(feature: Feature | undefined): feature is CompoundFeature {
	return !!feature && (feature.type === 'diff' || feature.type === 'intersect' || feature.type === 'merge');
}

function listedTools(feature: CompoundFeature): string[] {
	const extra = (feature.tools || []).filter((id) => id && id !== feature.tool);
	return feature.tool ? [feature.tool, ...extra] : extra;
}

function adoptTool(feature: CompoundFeature, id: string): void {
	const tools = listedTools(feature);
	if (!tools.includes(id)) tools.push(id);
	feature.tool = tools[0];
	feature.tools = tools;
}

function compoundAncestor(document: CadDocument, id: string): CompoundFeature | undefined {
	const parentOf = partTree(document).parent as Map<string, string>;
	const seen = new Set<string>();
	let cursor = parentOf.get(id);
	while (cursor && !seen.has(cursor)) {
		seen.add(cursor);
		const feature = document.features.find((item) => item.id === cursor);
		if (isCompound(feature)) return feature;
		cursor = parentOf.get(cursor);
	}
	return undefined;
}

function placeHost(document: CadDocument, into: string): { body: CadDocument['bodies'][number]; compound?: CompoundFeature } | undefined {
	const direct = document.bodies.find((item) => item.id === into);
	if (direct) return { body: direct };
	const feature = document.features.find((item) => item.id === into);
	if (!feature) return undefined;
	if (isCompound(feature)) {
		const owner = bodyOf(document, feature.id);
		return owner ? { body: owner, compound: feature } : undefined;
	}
	const compound = compoundAncestor(document, feature.id);
	if (compound) {
		const owner = bodyOf(document, compound.id) || bodyOf(document, feature.id);
		return owner ? { body: owner, compound } : undefined;
	}
	const owner = bodyOf(document, feature.id);
	return owner ? { body: owner } : undefined;
}

function indexBefore(body: CadDocument['bodies'][number], id: string): number {
	const index = body.features.indexOf(id);
	return index < 0 ? body.features.length : index;
}

function detachFromCompounds(document: CadDocument, moved: string[], keep?: string): void {
	const ids = new Set(moved);
	const gone = new Set<string>();
	for (const feature of document.features) {
		if (!isCompound(feature) || feature.id === keep || ids.has(feature.id)) continue;
		const members = memberIds(feature);
		const next = members.filter((id) => !ids.has(id));
		if (next.length === members.length) continue;
		if (!next.length) {
			gone.add(feature.id);
			continue;
		}
		assignMembers(feature, next);
	}
	let grew = true;
	while (grew && gone.size) {
		grew = false;
		for (const feature of document.features) {
			if (!isCompound(feature) || gone.has(feature.id)) continue;
			const members = memberIds(feature);
			const next = members.filter((id) => !gone.has(id));
			if (next.length === members.length) continue;
			if (!next.length) {
				gone.add(feature.id);
				grew = true;
				continue;
			}
			assignMembers(feature, next);
		}
	}
	if (!gone.size) return;
	document.features = document.features.filter((feature) => !gone.has(feature.id));
	for (const body of document.bodies) body.features = body.features.filter((id) => !gone.has(id));
}

/** Writes the remaining members. The first is the target and the rest are the tools. */
function assignMembers(feature: CompoundFeature, next: string[]): void {
	feature.target = next[0];
	feature.tool = next[1] || next[0];
	const rest = next.filter((id) => id !== feature.target);
	if (rest.length) feature.tools = rest;
	else delete feature.tools;
}

function compoundInCluster(document: CadDocument, featureId: string, cluster: string[]): CompoundFeature | undefined {
	return document.features.find((feature): feature is CompoundFeature => cluster.includes(feature.id) && isCompound(feature) && (feature.target === featureId || listedTools(feature).includes(featureId)));
}

function addPrimitive(document: CadDocument, shape: PrimitiveType, distance?: number, radius?: number, into?: string): PrimitiveFeature {
	ensureBodies(document);
	const id = nextFeatureId(document, shape);
	const feature: PrimitiveFeature = { id, type: shape, mode: 'new' };
	const defaults = { ...shapeDefaults[shape] };
	if (distance !== undefined && defaults.height !== undefined) defaults.height = distance;
	if (radius !== undefined && defaults.radius !== undefined) defaults.radius = radius;
	const sized = feature as PrimitiveFeature & Record<string, string>;
	for (const [field, value] of Object.entries(defaults)) {
		const key = `${id}.${field}`;
		sized[field] = key;
		document.parameters[key] = value;
	}
	document.features.push(feature);
	if (shape === 'cube') document.parameters[`${id}.anchored`] = 1;
	if (shape === 'prism' || shape === 'pyramid') document.parameters[`${id}.centered`] = 1;
	if (shape === 'thread') {
		document.parameters[`${id}.form`] = 0;
		document.parameters[`${id}.hand`] = 1;
		document.parameters[`${id}.starts`] = 1;
	}
	const host = into ? placeHost(document, into) : undefined;
	if (host?.compound) {
		feature.mode = 'tool';
		host.body.features.splice(indexBefore(host.body, host.compound.id), 0, id);
		adoptTool(host.compound, id);
		absorbBodyPlacement(document, host.body, [id]);
		return feature;
	}
	if (host) {
		host.body.features.push(id);
		absorbBodyPlacement(document, host.body, [id]);
		return feature;
	}
	document.bodies.push({ id: nextBodyId(document), features: [id], placement: identityPlacement() });
	return feature;
}

export function shiftFeature(document: CadDocument, featureId: string, into: string): CadDocument {
	ensureBodies(document);
	const before = new Map(document.bodies.map((body) => [body.id, body.features.length]));
	const source = bodyOf(document, featureId);
	if (!source) throw new RebuildError('That part is not in a body');
	const host = placeHost(document, into);
	if (!host) throw new RebuildError('Drop onto a part');
	const parentOf = partTree(document).parent as Map<string, string>;
	const joining = !!host.compound && parentOf.get(featureId) !== host.compound.id;

	if (source.id === host.body.id && !joining) return document;

	const cluster = joining ? memberMoveIds(document, featureId) : clusterIds(document, featureId);
	if (cluster.includes(into) || (host.compound && cluster.includes(host.compound.id))) throw new RebuildError('Drop onto another part');
	const dx = source.placement.x - host.body.placement.x;
	const dy = source.placement.y - host.body.placement.y;
	const dz = source.placement.z - host.body.placement.z;
	const rank = new Map(source.features.map((id, index) => [id, index]));
	const ordered = [...cluster].sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
	for (const body of document.bodies) body.features = body.features.filter((id) => !cluster.includes(id));
	const index = host.compound ? indexBefore(host.body, host.compound.id) : host.body.features.length;
	host.body.features.splice(index, 0, ...ordered);
	const placed = document.features.find((item) => item.id === featureId);
	if (host.compound && placed && (isSolidFeature(placed) || isCompound(placed))) {
		if (isSolidFeature(placed)) placed.mode = 'tool';
		if (!memberIds(host.compound).includes(placed.id)) adoptTool(host.compound, placed.id);
		detachFromCompounds(document, cluster, host.compound.id);
	} else if (placed && isSolidFeature(placed) && !compoundInCluster(document, placed.id, cluster)) {
		placed.mode = 'new';
		detachFromCompounds(document, cluster);
	}
	if (dx || dy || dz) {
		for (const id of cluster) {
			const item = document.features.find((entry) => entry.id === id);
			if (item && isPrimitive(item)) addOffset(document, item, dx, dy, dz);
			if (item?.type === 'sketch') shiftSketch(item, dx, dy);
		}
	}
	dropEmptied(document, before);
	return document;
}

function orderBodies(document: CadDocument, bodyId: string, before: string): CadDocument {
	const moving = document.bodies.find((body) => body.id === bodyId);
	if (!moving) throw new RebuildError('Body not found');
	const rest = document.bodies.filter((body) => body.id !== bodyId);
	if (before && !rest.some((body) => body.id === before)) throw new RebuildError('Drop onto a part');
	const index = before ? rest.findIndex((body) => body.id === before) : rest.length;
	const next = [...rest];
	next.splice(index, 0, moving);
	if (next.length === document.bodies.length && next.every((body, place) => body.id === document.bodies[place].id)) return document;
	document.bodies = next;
	return document;
}

function compoundParent(document: CadDocument, id: string): CompoundFeature | undefined {
	const parentId = (partTree(document).parent as Map<string, string>).get(id) || '';
	const parent = document.features.find((item) => item.id === parentId);
	return isCompound(parent) ? parent : undefined;
}

function memberIds(feature: CompoundFeature): string[] {
	const ids: string[] = [];
	const push = (id?: string) => {
		if (id && id !== feature.id && !ids.includes(id)) ids.push(id);
	};
	push(feature.target);
	push(feature.tool);
	for (const id of feature.tools || []) push(id);
	return ids;
}

function reorderMembers(feature: CompoundFeature, featureId: string, before: string): void {
	const order = memberIds(feature);
	if (!order.includes(featureId)) throw new RebuildError('Drop onto a step in this part');
	if (before && !order.includes(before)) throw new RebuildError('Drop onto a step in this part');
	const rest = order.filter((id) => id !== featureId);
	const index = before ? rest.indexOf(before) : rest.length;
	const next = [...rest];
	next.splice(index, 0, featureId);
	if (next.length === order.length && next.every((id, place) => id === order[place])) return;
	feature.target = next[0];
	feature.tool = next[1] || next[0];
	const tools = next.filter((id) => id !== feature.target);
	if (tools.length) feature.tools = tools;
	else delete feature.tools;
}

/**
 * Place one step earlier or later. `before` is the step that should follow it, or empty to run it last.
 * A body moves among the other bodies. A part shown under a merge, diff, or intersect moves among those parts.
 * Anything else moves in its body. Steps that only this one uses travel with it, so a shell keeps the solid it opens.
 */
export function orderFeature(document: CadDocument, featureId: string, before: string): CadDocument {
	ensureBodies(document);
	if (document.bodies.some((body) => body.id === featureId)) return orderBodies(document, featureId, before);
	const parent = compoundParent(document, featureId);
	const anchor = before ? compoundParent(document, before) : parent;
	if (parent && anchor?.id === parent.id && (!before || memberIds(parent).includes(before))) {
		reorderMembers(parent, featureId, before);
		return document;
	}
	const feature = document.features.find((item) => item.id === featureId);
	if (!feature) throw new RebuildError('Feature not found');
	const body = bodyOf(document, featureId);
	if (!body) throw new RebuildError('That part is not in a body');
	if (before && !body.features.includes(before)) throw new RebuildError('Drop onto a step in this part');
	const moving = carriedSteps(document, body.features, featureId);
	if (before && moving.includes(before)) return document;
	const rest = body.features.filter((id) => !moving.includes(id));
	const index = before ? rest.indexOf(before) : rest.length;
	if (index < 0) throw new RebuildError('Drop onto a step in this part');
	const next = [...rest];
	next.splice(index, 0, ...moving);
	if (next.length === body.features.length && next.every((id, place) => id === body.features[place])) return document;
	const place = new Map(next.map((id, at) => [id, at]));
	for (const id of next) {
		const step = document.features.find((item) => item.id === id);
		if (!step) continue;
		for (const need of earlierFeatures(step, document.features)) {
			if (!place.has(need) || (place.get(need) as number) < (place.get(id) as number)) continue;
			const used = document.features.find((item) => item.id === need);
			throw new RebuildError(`${step.name || step.id} has to stay after ${used?.name || need}`);
		}
	}
	body.features = next;
	const slots: number[] = [];
	document.features.forEach((item, at) => {
		if (next.includes(item.id)) slots.push(at);
	});
	const ordered = next.map((id) => document.features.find((item) => item.id === id)).filter((item): item is Feature => !!item);
	if (ordered.length === slots.length) slots.forEach((slot, at) => { document.features[slot] = ordered[at]; });
	return document;
}

/** The dragged step plus earlier steps that nothing left behind still uses, in their current order. */
function carriedSteps(document: CadDocument, ids: string[], featureId: string): string[] {
	const inBody = new Set(ids);
	const needs = new Map<string, string[]>();
	for (const id of ids) {
		const step = document.features.find((item) => item.id === id);
		needs.set(id, step ? earlierFeatures(step, document.features).filter((need) => inBody.has(need)) : []);
	}
	const moving = new Set<string>([featureId]);
	let grew = true;
	while (grew) {
		grew = false;
		for (const id of [...moving]) {
			for (const need of needs.get(id) || []) {
				if (moving.has(need)) continue;
				const shared = [...inBody].some((other) => !moving.has(other) && (needs.get(other) || []).includes(need));
				if (shared) continue;
				moving.add(need);
				grew = true;
			}
		}
	}
	return ids.filter((id) => moving.has(id));
}

/** A deleted feature leaves what sits under it in the tree. A deleted body takes everything in it. */
export function removePart(document: CadDocument, target: 'feature' | 'body', id: string): CadDocument {
	ensureBodies(document);
	const ids = new Set<string>();
	const dropped = new Set<string>();
	const before = new Map(document.bodies.map((body) => [body.id, body.features.length]));
	if (target === 'body') {
		if (!document.bodies.some((item) => item.id === id)) throw new RebuildError('Body not found');
		takeBody(document, id, ids, dropped);
	} else if (!document.features.some((feature) => feature.id === id)) throw new RebuildError('Feature not found');
	else {
		carryGroupPoses(document);
		liftFeature(document, id, ids);
	}
	const loose = new Set<string>();
	for (const feature of document.features) {
		if (!ids.has(feature.id) || !isCompound(feature)) continue;
		for (const operand of operandsOf(feature)) if (!ids.has(operand)) loose.add(operand);
	}
	document.features = document.features.filter((feature) => !ids.has(feature.id));
	for (const feature of document.features) {
		if (!isCompound(feature) || !feature.tools) continue;
		feature.tools = feature.tools.filter((toolId) => !ids.has(toolId));
	}
	for (const feature of document.features) {
		if (loose.has(feature.id) && isSolidFeature(feature) && feature.mode === 'tool' && !toolOf(document, feature.id)) feature.mode = 'new';
	}
	for (const body of document.bodies) body.features = body.features.filter((featureId) => !ids.has(featureId));
	if (document.muted?.length) document.muted = document.muted.filter((featureId) => !ids.has(featureId));
	if (document.rollback && ids.has(document.rollback)) delete document.rollback;
	document.bodies = document.bodies.filter((body) => !dropped.has(body.id));
	for (const body of document.bodies) {
		if (!body.merged || body.features.some((featureId) => document.features.find((item) => item.id === featureId)?.type === 'merge')) continue;
		delete body.merged;
		delete body.joined;
	}
	for (const key of Object.keys(document.parameters)) {
		const owner = key.includes('.') ? key.split('.')[0] : key;
		if (ids.has(owner)) delete document.parameters[key];
	}
	dropEmptied(document, before);
	return document;
}

function takeBody(document: CadDocument, bodyId: string, ids: Set<string>, dropped: Set<string>): void {
	const dropBody = (id: string) => {
		const body = document.bodies.find((item) => item.id === id);
		if (!body || dropped.has(id)) return;
		dropped.add(id);
		for (const featureId of body.features) {
			const elsewhere = document.bodies.some((item) => item.id !== id && !dropped.has(item.id) && item.features.includes(featureId));
			if (!elsewhere) takeFeature(featureId);
		}
	};
	const takeFeature = (featureId: string) => {
		if (ids.has(featureId)) return;
		const feature = document.features.find((item) => item.id === featureId);
		if (!feature) return;
		ids.add(featureId);
		for (const ref of operandsOf(feature)) {
			if (document.features.some((item) => item.id === ref)) takeFeature(ref);
			else dropBody(ref);
		}
	};
	dropBody(bodyId);
	for (const feature of document.features) {
		if ((feature.type === 'diff' || feature.type === 'intersect') && (feature.target === bodyId || feature.tool === bodyId)) ids.add(feature.id);
	}
	let grew = true;
	while (grew) {
		grew = false;
		for (const feature of document.features) {
			if (ids.has(feature.id) || !refersTo(feature, ids)) continue;
			ids.add(feature.id);
			grew = true;
		}
	}
}

/** Takes one feature out. What it held moves into its place, so the merge, diff or round above keeps the rest. */
function liftFeature(document: CadDocument, id: string, removed: Set<string>): void {
	const feature = document.features.find((item) => item.id === id);
	if (!feature || removed.has(id)) return;
	const held = heldParts(document, feature).filter((child) => !removed.has(child));
	removed.add(id);
	const gone = new Set([id]);
	for (const other of document.features) {
		if (removed.has(other.id) || !refersTo(other, gone)) continue;
		if (isCompound(other) && operandsOf(other).includes(id)) {
			swapOperand(other, id, held);
			if (hollowCompound(other)) liftFeature(document, other.id, removed);
			continue;
		}
		if (retarget(document, other, id, held[0])) continue;
		liftFeature(document, other.id, removed);
	}
}

/** The parts a feature holds in the tree, the one it is built on first. */
function heldParts(document: CadDocument, feature: Feature): string[] {
	if (isCompound(feature)) return operandsOf(feature);
	const edged = (feature.type === 'fillet' || feature.type === 'chamfer') && (!!feature.edges?.length || String(feature.edge || '').endsWith('.edge'));
	if (feature.type !== 'shell' && feature.type !== 'slice' && !edged) return [];
	return [...(partTree(document).children.get(feature.id) || [])];
}

function swapOperand(feature: CompoundFeature, id: string, held: string[]): void {
	const tools = listedTools(feature);
	const fresh = held.filter((child) => child !== feature.id && child !== feature.target && !tools.includes(child));
	if (feature.target === id) {
		if (feature.type === 'merge') {
			const members = [...fresh, ...tools];
			feature.target = members[0] || '';
			setTools(feature, members.slice(1));
		} else feature.target = fresh[0] || '';
		return;
	}
	setTools(feature, tools.flatMap((tool) => (tool === id ? fresh : [tool])));
}

function setTools(feature: CompoundFeature, tools: string[]): void {
	feature.tool = tools[0] || '';
	if (tools.length > 1) feature.tools = tools;
	else delete feature.tools;
}

/** A merge needs two parts. A diff or intersect needs its target and a tool. */
function hollowCompound(feature: CompoundFeature): boolean {
	const tools = listedTools(feature);
	if (feature.type === 'merge') return (feature.target ? 1 : 0) + tools.length < 2;
	return !feature.target || !tools.length;
}

/** A round, chamfer, shell, hole or cut on a removed part moves to the part under it. */
function retarget(document: CadDocument, feature: Feature, id: string, main: string | undefined): boolean {
	const base = main ? document.features.find((item) => item.id === main) : undefined;
	if (feature.type === 'slice' && feature.target === id && main && sliceable(base)) {
		feature.target = main;
		return true;
	}
	if (!main || !base) return false;
	const record = feature as Feature & { edge?: string; face?: string };
	const edge = record.edge?.split('.') || [];
	const face = record.face?.split('.') || [];
	const leans = linkedFeatures(feature).filter((ref) => ref === id).length - (edge[0] === id ? 1 : 0);
	if (leans > 0) return false;
	if (edge[0] === id && (edge[1] !== 'edge' || !(isCompound(base) || isSolidFeature(base)))) return false;
	if (edge[0] === id) record.edge = `${main}.edge`;
	if (face[0] === id) record.face = [main, ...face.slice(1)].join('.');
	return true;
}

function operandsOf(feature: Feature): string[] {
	if (isCompound(feature)) return [feature.target, ...listedTools(feature)].filter(Boolean);
	return [];
}

function dropEmptied(document: CadDocument, before: Map<string, number>): void {
	const referenced = new Set<string>();
	for (const feature of document.features) {
		if (feature.type === 'diff' || feature.type === 'intersect') {
			referenced.add(feature.target);
			referenced.add(feature.tool);
		}
	}
	document.bodies = document.bodies.filter((body) => body.features.length > 0 || referenced.has(body.id) || !before.get(body.id));
}

function foldBody(document: CadDocument, targetBody: CadDocument['bodies'][number], toolBody: CadDocument['bodies'][number], toolId: string, mode: 'tool' | 'fuse'): void {
	const dx = toolBody.placement.x - targetBody.placement.x;
	const dy = toolBody.placement.y - targetBody.placement.y;
	const dz = toolBody.placement.z - targetBody.placement.z;
	const shared = new Set(targetBody.features);
	for (const id of toolBody.features) {
		if (shared.has(id)) continue;
		const feature = document.features.find((item) => item.id === id);
		if (!feature) continue;
		if (feature.id === toolId && (isPrimitive(feature) || feature.type === 'extrude')) feature.mode = mode;
		if (feature.id === toolId && isPrimitive(feature)) bakeOffset(document, feature, dx, dy, dz);
		if (feature.type === 'sketch') shiftSketch(feature, dx, dy);
		targetBody.features.push(id);
	}
	document.bodies = document.bodies.filter((body) => body.id !== toolBody.id);
}

function addOffset(document: CadDocument, feature: PrimitiveFeature, dx: number, dy: number, dz: number): void {
	const ax = (feature.x ? Number(document.parameters[feature.x]) || 0 : 0) + dx;
	const ay = (feature.y ? Number(document.parameters[feature.y]) || 0 : 0) + dy;
	const az = (feature.z ? Number(document.parameters[feature.z]) || 0 : 0) + dz;
	feature.x = `${feature.id}.x`;
	feature.y = `${feature.id}.y`;
	feature.z = `${feature.id}.z`;
	document.parameters[feature.x] = ax;
	document.parameters[feature.y] = ay;
	document.parameters[feature.z] = az;
}

function bakeOffset(document: CadDocument, feature: PrimitiveFeature, dx: number, dy: number, dz: number): void {
	feature.x = `${feature.id}.x`;
	feature.y = `${feature.id}.y`;
	feature.z = `${feature.id}.z`;
	document.parameters[feature.x] = dx;
	document.parameters[feature.y] = dy;
	document.parameters[feature.z] = dz;
}

function shiftSketch(feature: SketchFeature, dx: number, dy: number): void {
	if (!dx && !dy) return;
	for (const point of feature.points) {
		point.x += dx;
		point.y += dy;
	}
}

function attachFeature(document: CadDocument, id: string, into?: string): void {
	if (document.bodies.some((body) => body.features.includes(id))) return;
	const host = into ? placeHost(document, into) : undefined;
	if (host) {
		host.body.features.push(id);
		return;
	}
	const last = document.bodies[document.bodies.length - 1];
	const primitive = last?.features.some((featureId) => {
		const feature = document.features.find((item) => item.id === featureId);
		return !!feature && isPrimitive(feature);
	});
	if (!last || primitive) {
		document.bodies.push({ id: nextBodyId(document), features: [id], placement: identityPlacement() });
		return;
	}
	last.features.push(id);
}

/** The dragged step, the steps nested under it, and a later step that uses one of them. A merge that only lists the step stays where it is. */
function memberMoveIds(document: CadDocument, featureId: string): string[] {
	const body = bodyOf(document, featureId);

	if (!body) return [featureId];

	const children = partTree(document).children as Map<string, string[]>;
	const owned = new Set<string>();
	const walk = (id: string) => {

		if (!id || owned.has(id)) return;

		owned.add(id);
		for (const child of children.get(id) || []) walk(child);
	};
	walk(featureId);
	let grew = true;
	while (grew) {
		grew = false;
		for (const id of body.features) {
			if (owned.has(id)) continue;
			const feature = document.features.find((item) => item.id === id);
			if (!feature || isCompound(feature)) continue;
			if (!linkedRefs(feature).some((ref) => owned.has(ref))) continue;
			owned.add(id);
			grew = true;
		}
	}

	return body.features.filter((id) => owned.has(id));
}

function clusterIds(document: CadDocument, featureId: string): string[] {
	const body = bodyOf(document, featureId);
	if (!body) return [featureId];
	const parentOf = partTree(document).parent as Map<string, string>;
	const owned = new Set<string>([featureId]);
	let grew = true;
	while (grew) {
		grew = false;
		for (const id of body.features) {
			if (owned.has(id)) continue;
			const feature = document.features.find((item) => item.id === id);
			if (!feature) continue;
			const parent = parentOf.get(id);
			const pulled = (parent && owned.has(parent)) || linkedRefs(feature).some((ref) => owned.has(ref));
			const feeds = [...owned].some((ownedId) => {
				const owner = document.features.find((item) => item.id === ownedId);
				return !!owner && linkedRefs(owner).includes(id);
			});
			if (pulled || feeds) {
				owned.add(id);
				grew = true;
			}
		}
	}
	return body.features.filter((id) => owned.has(id));
}

function linkedRefs(feature: Feature): string[] {
	const refs = linkedFeatures(feature).map((ref) => ref.split('.')[0]);
	const record = feature as Feature & { edge?: string; face?: string };
	if (record.edge) refs.push(record.edge.split('.')[0]);
	if (record.face) refs.push(record.face.split('.')[0]);
	return refs;
}

function refersTo(feature: Feature, ids: Set<string>): boolean {
	return linkedRefs(feature).some((ref) => ids.has(ref));
}

/** The ids plus every feature that leans on them, so leaving them out of a build leaves nothing pointing at a missing solid. Merges are skipped because a merge only groups its members. */
export function withDependents(document: CadDocument, ids: Iterable<string>): Set<string> {
	const out = new Set(ids);
	let grew = true;
	while (grew) {
		grew = false;
		for (const feature of document.features) {
			if (out.has(feature.id) || feature.type === 'merge' || !refersTo(feature, out)) continue;
			out.add(feature.id);
			grew = true;
		}
	}
	return out;
}

function toolOf(document: CadDocument, featureId: string): boolean {
	return document.features.some((feature) => isCompound(feature) && (feature.target === featureId || listedTools(feature).includes(featureId)));
}

function nextBodyId(document: CadDocument): string {
	const used = new Set(document.bodies.map((body) => body.id));
	let number = 1;
	while (used.has(`body-${number}`)) number += 1;
	return `body-${number}`;
}

function isSolidFeature(feature: Feature): feature is ExtrudeFeature | PrimitiveFeature {
	return feature.type === 'extrude' || isPrimitive(feature);
}

function openPath(sketch: SketchFeature, parameters: Parameters): boolean {
	if (closed(sketch, parameters)) return false;
	if (usesItems(sketch)) layoutItems(sketch, parameters);
	return sketch.entities.some((entity) => entity.type === 'line' || entity.type === 'arc' || entity.type === 'curve');
}

function closed(sketch: SketchFeature, parameters: Parameters): boolean {
	if (usesItems(sketch)) {
		layoutItems(sketch, parameters);
		return sketchRegions(sketch, parameters).length > 0;
	}
	return sketch.profiles.some((profile) => profile.role === 'outer' && profile.entities.length >= 3);
}

function circled(sketch: SketchFeature): boolean {
	return sketch.entities.some((entity) => entity.type === 'circle');
}

function lastSketch(document: CadDocument, accept: (sketch: SketchFeature) => boolean): SketchFeature | undefined {
	return lastFeature(document, (feature): feature is SketchFeature => feature.type === 'sketch' && accept(feature));
}

function lastCircle(document: CadDocument): { sketch: SketchFeature; circle: { id: string } } | undefined {
	for (let index = document.features.length - 1; index >= 0; index--) {
		const feature = document.features[index];
		if (feature.type !== 'sketch') continue;
		const circle = [...feature.entities].reverse().find((entity) => entity.type === 'circle');
		if (circle) return { sketch: feature, circle };
	}
	return undefined;
}

function lastFeature<T extends Feature>(document: CadDocument, accept: (feature: Feature) => feature is T): T | undefined {
	for (let index = document.features.length - 1; index >= 0; index--) {
		const feature = document.features[index];
		if (accept(feature)) return feature;
	}
	return undefined;
}

function nextFeatureId(document: CadDocument, prefix: string): string {
	const ids = new Set(document.features.map((feature) => feature.id));
	let number = 1;
	while (ids.has(`${prefix}-${number}`)) number += 1;
	return `${prefix}-${number}`;
}
