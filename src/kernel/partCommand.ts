import {
	CadDocument,
	ExtrudeFeature,
	Feature,
	Parameters,
	PrimitiveFeature,
	PrimitiveType,
	SheetFeature,
	SketchFeature,
	SketchFrame,
} from '@/types/model';
import { bodyOf, ensureBodies } from '@/kernel/Migrate';
import { identityPlacement } from '@/kernel/placementMath';
import { absorbBodyPlacement } from '@/kernel/compoundMove';
import { partTree } from '@/kernel/partTree';
import { isPrimitive } from '@/kernel/Graph';
import { RebuildError } from '@/kernel/RebuildError';
import { sealProfile } from '@/kernel/Sketch';
import { layoutItems, sketchRegions, usesItems } from '@/kernel/SketchItems';
import {
	freeName,
	trimTarget,
	adoptTool,
	placeHost,
	indexBefore,
	shiftSketch,
	nextBodyId,
	isSolidFeature,
	nextFeatureId,
} from './partShared';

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

export function addSketch(document: CadDocument, plane: 'xy' | 'xz' | 'yz' | 'face', frame?: SketchFrame): SketchFeature {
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

export function addRectangle(document: CadDocument, x1: number, y1: number, x2: number, y2: number): SketchFeature {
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

export function extrudeSketch(document: CadDocument, distance: number, mode?: 'new' | 'fuse' | 'tool', extent?: 'one' | 'both' | 'face', until?: string, toward?: [number, number, number], sketchId?: string): ExtrudeFeature {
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

export function cutCircle(document: CadDocument): void {
	const found = lastCircle(document);
	if (!found) throw new RebuildError('Draw a circle to cut');
	const solid = lastFeature(document, (feature): feature is ExtrudeFeature | PrimitiveFeature => isSolidFeature(feature) && feature.mode !== 'tool');
	if (!solid) throw new RebuildError('Cut needs a solid');
	const face = solid.type === 'sphere' || solid.type === 'torus' ? `${solid.id}.body` : `${solid.id}.end`;
	const id = nextFeatureId(document, 'cut');
	document.features.push({ id, type: 'cut', face, profile: found.circle.id, sketch: found.sketch.id });
}

export function revolveSketch(document: CadDocument): void {
	const sketch = lastSketch(document, (item) => closed(item, document.parameters));
	if (!sketch) throw new RebuildError('Draw a closed profile before revolving');
	document.features.push({ id: nextFeatureId(document, 'revolve'), type: 'revolve', sketch: sketch.id, axis: 'z', plane: 'xz' });
}

export function sweepSketch(document: CadDocument, radius: number, asked?: string[]): void {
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

export function loftSketches(document: CadDocument, distance: number, asked?: string[], guideId?: string): void {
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

export function filletRim(document: CadDocument, radius: number, target?: string): void {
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

export function shellSolid(document: CadDocument, wall: number | undefined, face?: string, target?: string): void {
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
export function addSlice(document: CadDocument, target?: string, axis?: 'x' | 'y' | 'z'): void {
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

export function sliceAsked(document: CadDocument, target?: string): Feature | undefined {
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

export function featuresOn(document: CadDocument, body: CadDocument['bodies'][number]): Feature[] {
	return body.features.map((featureId) => document.features.find((feature) => feature.id === featureId)).filter((feature): feature is Feature => !!feature);
}

export function sliceable(feature: Feature | undefined): feature is Feature {
	if (!feature) return false;
	if (feature.type === 'slice' || feature.type === 'shell' || feature.type === 'fillet' || feature.type === 'chamfer') return true;
	if (feature.type === 'diff' || feature.type === 'intersect' || feature.type === 'merge') return true;
	if (feature.type === 'loft' || feature.type === 'revolve' || feature.type === 'sweep' || feature.type === 'sheet' || feature.type === 'import') return true;
	if (feature.type === 'extrude') return feature.mode !== 'tool';
	return isPrimitive(feature) && feature.mode !== 'tool';
}

/** The solid a later slice should cut: the one on screen, then any slice already taken from it. */
export function sliceTip(document: CadDocument, start: Feature): Feature {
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

export function addSheet(document: CadDocument, thickness: number, sketchId?: string): void {
	for (const feature of document.features) if (feature.type === 'sketch') sealProfile(feature);
	const asked = sketchId ? document.features.find((feature): feature is SketchFeature => feature.type === 'sketch' && feature.id === sketchId) : undefined;
	const sketch = (asked && closed(asked, document.parameters) ? asked : undefined) || lastSketch(document, (item) => closed(item, document.parameters));
	if (!sketch) throw new RebuildError('Draw a closed profile before making a sheet');
	const id = nextFeatureId(document, 'sheet');
	const key = `${id}.thickness`;
	document.parameters[key] = thickness > 0 ? Math.round(thickness * 100) / 100 : 2;
	document.features.push({ id, type: 'sheet', name: freeName(document, 'Sheet'), sketch: sketch.id, thickness: key, bends: [] });
}

export function addBend(document: CadDocument, target?: string): void {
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

export function toggleFlat(document: CadDocument, target?: string): void {
	const sheet = findSheet(document, target);
	sheet.flat = !sheet.flat;
}

export function findSheet(document: CadDocument, target?: string): SheetFeature {
	const asked = target ? document.features.find((feature): feature is SheetFeature => feature.type === 'sheet' && feature.id === target) : undefined;
	const sheet = asked || lastFeature(document, (feature): feature is SheetFeature => feature.type === 'sheet');
	if (!sheet || sheet.type !== 'sheet') throw new RebuildError('Make a sheet before bending it');
	return sheet;
}

export function sheetSketch(document: CadDocument, sheet: SheetFeature): SketchFeature {
	const sketch = document.features.find((feature): feature is SketchFeature => feature.type === 'sketch' && feature.id === sheet.sketch);
	if (!sketch) throw new RebuildError('The sheet has lost its sketch');
	return sketch;
}

export function sketchSpan(sketch: SketchFeature, parameters: Parameters): { min: number; max: number } {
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

export function shellSource(document: CadDocument, feature: Feature | undefined): Feature | undefined {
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

export function tightestTrim(document: CadDocument, solidId: string): number {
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

export function shellSpan(feature: Feature, parameters: CadDocument['parameters']): number {
	if (feature.type === 'extrude') return Number(parameters[feature.distance]) || 0;
	if (!isPrimitive(feature)) return 0;
	const values = [feature.width, feature.depth, feature.height, feature.radius]
		.map((key) => (key ? Number(parameters[key]) : 0))
		.filter((value) => value > 0);
	return values.length ? Math.min(...values) : 0;
}

export function chamferCrest(document: CadDocument, distance: number, target?: string): void {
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

export function patternFeature(document: CadDocument, count: number, spacing: number, direction: 'x' | 'y' | 'z'): void {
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

export function mirrorFeature(document: CadDocument, plane: 'yz' | 'xz'): void {
	const feature = lastFeature(document, (item): item is Feature => item.type === 'cut' || item.type === 'hole' || item.type === 'extrude' || item.type === 'revolve' || isPrimitive(item));
	if (!feature) throw new RebuildError('Mirror needs a feature');
	document.features.push({ id: nextFeatureId(document, 'mirror'), type: 'mirror', feature: feature.id, plane });
}

export function namedSolids(document: CadDocument, noun: string, targetId?: string, toolId?: string, more?: string[]): Feature[] {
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
export function operandOf(document: CadDocument, id: string): Feature | undefined {
	const feature = document.features.find((item) => item.id === id);
	if (!feature) return undefined;
	if (feature.type === 'fillet' || feature.type === 'chamfer' || feature.type === 'shell' || feature.type === 'slice') return sliceTip(document, feature);
	const trim = document.features.find((item) => (item.type === 'fillet' || item.type === 'chamfer' || item.type === 'shell') && String(item.type === 'shell' ? item.face : item.edge || '').split('.')[0] === id);
	if (trim) return sliceTip(document, trim);
	if (isOperand(feature)) return sliceTip(document, feature);
	return undefined;
}

export function isOperand(feature: Feature): boolean {
	return isSolidFeature(feature) || feature.type === 'fillet' || feature.type === 'chamfer' || feature.type === 'shell' || feature.type === 'slice' || feature.type === 'sheet' || feature.type === 'import' || feature.type === 'diff' || feature.type === 'intersect' || feature.type === 'merge' || feature.type === 'loft' || feature.type === 'revolve' || feature.type === 'sweep';
}

export function seatOperand(document: CadDocument, target: Feature, tool: Feature, mode: 'tool' | 'fuse'): void {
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

export function diffSolids(document: CadDocument, targetId?: string, toolId?: string, more?: string[]): void {
	const [target, ...tools] = namedSolids(document, 'Diff', targetId, toolId, more);
	for (const tool of tools) seatOperand(document, target, tool, 'tool');
	const diffId = nextFeatureId(document, 'diff');
	const feature: Feature = { id: diffId, type: 'diff', target: target.id, tool: tools[0].id, ...(tools.length > 1 ? { tools: tools.map((tool) => tool.id) } : {}) };
	document.features.push(feature);
	const targetBody = bodyOf(document, target.id);
	if (targetBody && !targetBody.features.includes(diffId)) targetBody.features.push(diffId);
	forgetChildEyes(document, [target.id, ...tools.map((tool) => tool.id)]);
}

export function intersectSolids(document: CadDocument, targetId?: string, toolId?: string, more?: string[]): void {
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
export function forgetChildEyes(document: CadDocument, ids: string[]): void {
	const drop = new Set(ids.filter(Boolean));
	if (!drop.size) return;
	if (document.revealed?.length) document.revealed = document.revealed.filter((id) => !drop.has(id));
	if (document.concealed?.length) document.concealed = document.concealed.filter((id) => !drop.has(id));
}

export const shapeDefaults: Record<PrimitiveType, { width?: number; depth?: number; height?: number; radius?: number; inner?: number; sides?: number; pitch?: number }> = {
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

export function isShapeCommand(command: string): command is PrimitiveType {
	return command in shapeDefaults;
}

export function addPrimitive(document: CadDocument, shape: PrimitiveType, distance?: number, radius?: number, into?: string): PrimitiveFeature {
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

export function foldBody(document: CadDocument, targetBody: CadDocument['bodies'][number], toolBody: CadDocument['bodies'][number], toolId: string, mode: 'tool' | 'fuse'): void {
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

export function bakeOffset(document: CadDocument, feature: PrimitiveFeature, dx: number, dy: number, dz: number): void {
	feature.x = `${feature.id}.x`;
	feature.y = `${feature.id}.y`;
	feature.z = `${feature.id}.z`;
	document.parameters[feature.x] = dx;
	document.parameters[feature.y] = dy;
	document.parameters[feature.z] = dz;
}

export function attachFeature(document: CadDocument, id: string, into?: string): void {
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

export function openPath(sketch: SketchFeature, parameters: Parameters): boolean {
	if (closed(sketch, parameters)) return false;
	if (usesItems(sketch)) layoutItems(sketch, parameters);
	return sketch.entities.some((entity) => entity.type === 'line' || entity.type === 'arc' || entity.type === 'curve');
}

export function closed(sketch: SketchFeature, parameters: Parameters): boolean {
	if (usesItems(sketch)) {
		layoutItems(sketch, parameters);
		return sketchRegions(sketch, parameters).length > 0;
	}
	return sketch.profiles.some((profile) => profile.role === 'outer' && profile.entities.length >= 3);
}

export function circled(sketch: SketchFeature): boolean {
	return sketch.entities.some((entity) => entity.type === 'circle');
}

export function lastSketch(document: CadDocument, accept: (sketch: SketchFeature) => boolean): SketchFeature | undefined {
	return lastFeature(document, (feature): feature is SketchFeature => feature.type === 'sketch' && accept(feature));
}

export function lastCircle(document: CadDocument): { sketch: SketchFeature; circle: { id: string } } | undefined {
	for (let index = document.features.length - 1; index >= 0; index--) {
		const feature = document.features[index];
		if (feature.type !== 'sketch') continue;
		const circle = [...feature.entities].reverse().find((entity) => entity.type === 'circle');
		if (circle) return { sketch: feature, circle };
	}
	return undefined;
}

export function lastFeature<T extends Feature>(document: CadDocument, accept: (feature: Feature) => feature is T): T | undefined {
	for (let index = document.features.length - 1; index >= 0; index--) {
		const feature = document.features[index];
		if (accept(feature)) return feature;
	}
	return undefined;
}
