import { Body, CadDocument, EdgePick, ExtrudeFeature, Feature, Instance, Mesh, MeshGroup, Parameters, PatternFeature, SketchFeature, SketchFrame } from '@/types/model';
import { affectedFeatures, earlierFeatures, isPrimitive } from '@/kernel/Graph';
import { buildBodies, buildBody, compoundBodies, EdgeStep, formatGeometryTimings, fuseBodies, geometryTimings, resetGeometryAsked, SolidRecipe, SolidStep } from '@/kernel/Geometry';
import { anchorCorners, centerPrisms, coneEnds, crossBodyDiff, ensureBodies, loosenFusedGroups, recordMerges, refreshApartMeshes, refreshFaceLabels, separateLooseSolids, treeModel } from '@/kernel/Migrate';
import { identityPlacement, placementMatrix } from '@/kernel/placementMath';
import { carryGroupPoses } from '@/kernel/compoundMove';
import { keepsApart } from '@/kernel/solidPieces';
import { partTree } from '@/kernel/partTree';
import { roundMeasure } from '@/kernel/measure';
import { posedSketchFrame, sketchNormal } from '@/kernel/sketchPose';
import { RebuildError } from '@/kernel/RebuildError';
import { withDependents } from '@/kernel/Part';
import { defaultSketch, ensureSketch, plateLoop, sketchPath, solveSketch } from '@/kernel/Sketch';
import { solveSolids } from '@/kernel/Tie';
import { regionLoop, sketchRegions, usesItems } from '@/kernel/SketchItems';

const RIB_WALL = 8;
const LOFT_TOP = 0.55;

export { RebuildError };

export function createPlate(id: string, name = 'Plate'): CadDocument {
	return {
		id,
		name,
		kernel: 'opencascade',
		version: 1,
		parameters: { width: 80, depth: 50, thickness: 4, hole: 5.2, fillet: 1 },
		bodies: [{ id: 'body-1', features: ['sketch-1', 'extrude-1', 'hole-1', 'fillet-1'], placement: identityPlacement() }],
		features: [
			{ id: 'sketch-1', type: 'sketch', plane: 'xy', ...defaultSketch(80, 50, 5.2) },
			{ id: 'extrude-1', type: 'extrude', sketch: 'sketch-1', distance: 'thickness' },
			{ id: 'hole-1', type: 'hole', face: 'extrude-1.end', profile: 'circle-1' },
			{ id: 'fillet-1', type: 'fillet', edge: 'hole-1.rim', radius: 'fillet' },
		],
		topology: { faces: [], edges: [] },
		mesh: { positions: [], indices: [] },
		layer: { z: 0, loops: [] },
		print: { layerHeight: 0.2, lineWidth: 0.45, walls: 2, infill: 3 },
		updated: new Date().toISOString(),
	};
}

export function createBracket(id: string, name = 'Bracket'): CadDocument {
	const width = 80;
	const depth = 50;
	const hole = 4;
	return {
		id,
		name,
		kernel: 'opencascade',
		version: 1,
		parameters: { width, depth, thickness: 4, hole, fillet: 1, rib: 18, chamfer: 1, spacing: 16 },
		bodies: [{ id: 'body-1', features: ['sketch-1', 'extrude-1', 'sketch-2', 'extrude-2', 'sketch-3', 'revolve-1', 'cut-1', 'pattern-1', 'mirror-1', 'chamfer-1'], placement: identityPlacement() }],
		features: [
			{ id: 'sketch-1', type: 'sketch', plane: 'xy', ...defaultSketch(width, depth, hole, 16, -12) },
			{ id: 'extrude-1', type: 'extrude', sketch: 'sketch-1', distance: 'thickness' },
			{ id: 'sketch-2', type: 'sketch', plane: 'xy', ...ribSketch(width, depth) },
			{ id: 'extrude-2', type: 'extrude', sketch: 'sketch-2', distance: 'rib' },
			{ id: 'sketch-3', type: 'sketch', plane: 'xz', ...bossSketch() },
			{ id: 'revolve-1', type: 'revolve', sketch: 'sketch-3', axis: 'z', plane: 'xz' },
			{ id: 'cut-1', type: 'cut', face: 'extrude-1.end', profile: 'circle-1', sketch: 'sketch-1' },
			{ id: 'pattern-1', type: 'pattern', feature: 'cut-1', count: 2, spacing: 'spacing', direction: 'x' },
			{ id: 'mirror-1', type: 'mirror', feature: 'pattern-1', plane: 'yz' },
			{ id: 'chamfer-1', type: 'chamfer', edge: 'extrude-2.crest', distance: 'chamfer' },
		],
		topology: { faces: [], edges: [] },
		mesh: { positions: [], indices: [] },
		layer: { z: 0, loops: [] },
		print: { layerHeight: 0.2, lineWidth: 0.45, walls: 2, infill: 3 },
		updated: new Date().toISOString(),
	};
}

export function createHook(id: string, name = 'Hook'): CadDocument {
	const width = 56;
	const thickness = 18;
	const hole = 6;
	return {
		id,
		name,
		kernel: 'opencascade',
		version: 1,
		parameters: { width, depth: 20, thickness, hole, fillet: 1 },
		bodies: [{ id: 'body-1', features: ['sketch-1', 'sweep-1'], placement: identityPlacement() }],
		features: [
			{ id: 'sketch-1', type: 'sketch', plane: 'xz', ...hookSketch(width, thickness) },
			{ id: 'sweep-1', type: 'sweep', sketch: 'sketch-1', radius: 'hole' },
		],
		topology: { faces: [], edges: [] },
		mesh: { positions: [], indices: [] },
		layer: { z: 0, loops: [] },
		print: { layerHeight: 0.2, lineWidth: 0.45, walls: 2, infill: 3 },
		updated: new Date().toISOString(),
	};
}

export function createBlend(id: string, name = 'Blend'): CadDocument {
	const width = 40;
	const depth = 30;
	const thickness = 16;
	return {
		id,
		name,
		kernel: 'opencascade',
		version: 1,
		parameters: { width, depth, thickness, hole: 4, fillet: 1 },
		bodies: [{ id: 'body-1', features: ['sketch-1', 'sketch-2', 'loft-1'], placement: identityPlacement() }],
		features: [
			{ id: 'sketch-1', type: 'sketch', plane: 'xy', ...rectangleSketch(width, depth) },
			{ id: 'sketch-2', type: 'sketch', plane: 'xy', ...rectangleSketch(width * LOFT_TOP, depth * LOFT_TOP, 't') },
			{ id: 'loft-1', type: 'loft', sketches: ['sketch-1', 'sketch-2'], distance: 'thickness' },
		],
		topology: { faces: [], edges: [] },
		mesh: { positions: [], indices: [] },
		layer: { z: 0, loops: [] },
		print: { layerHeight: 0.2, lineWidth: 0.45, walls: 2, infill: 3 },
		updated: new Date().toISOString(),
	};
}

export function pullFace(document: CadDocument, pull: { face: string; distance: number }): CadDocument {
	if (!Number.isFinite(pull.distance) || pull.distance <= 0) throw new RebuildError('Pull distance has to be a positive number');
	if (!pull.face.endsWith('.end')) throw new RebuildError(`Cannot pull ${pull.face}`);
	const id = pull.face.slice(0, -'.end'.length);
	const feature = document.features.find((item) => item.id === id);
	if (!feature || (feature.type !== 'extrude' && !(isPrimitive(feature) && feature.height))) throw new RebuildError(`Cannot pull ${pull.face}`);
	if (feature.type === 'extrude') document.parameters[feature.distance] = roundMeasure(pull.distance);
	else if (isPrimitive(feature) && feature.height) {
		const base = feature.z ? Number(document.parameters[feature.z]) || 0 : 0;
		document.parameters[feature.height] = Math.max(0.4, roundMeasure(pull.distance - base));
	}
	return document;
}

let lastHits: string[] = [];

export function rebuildHits(): string[] {
	return lastHits.slice();
}

export async function rebuild(document: CadDocument, drive: string[] = [], settle = false): Promise<{ document: CadDocument; step: string | null; changed: string[]; note?: string }> {
	resetGeometryAsked();
	const solved = prepare(document, drive, settle);
	const parameters = solved.parameters;
	const faces: { id: string; feature: string; role: string }[] = [];
	const edges: { id: string; feature: string; role: string }[] = [];
	const meshes: Mesh[] = [];
	const changed: string[] = [];
	const hits: string[] = [];
	const single = solved.bodies.length <= 1 && !crossBodyDiff(solved);
	let step: string | null = single ? null : '';
	let rebuiltOne = false;
	lastHits = [];
	try {
		const planned = solved.bodies.map((body) => {
			const compiled = compile(bodyDocument(solved, body), parameters, solved, body.placement);
			return { body, compiled, hash: recipeHash(compiled.recipe), stepHashes: compiled.recipe.steps.map((item) => recipeHash(item)) };
		});
		const seeds: string[] = [];
		for (const item of planned) {
			const previous = item.body.stepHashes || [];
			const names = item.compiled.recipe.steps.map((entry) => entry.name);
			for (let index = 0; index < names.length; index++) {
				if (previous[index] !== item.stepHashes[index]) seeds.push(names[index]);
			}
		}
		const affected = affectedFeatures(solved.features, seeds, solved.bodies);
		for (const item of planned) {
			const { body, compiled, hash, stepHashes } = item;
			faces.push(...compiled.faces);
			edges.push(...compiled.edges);
			if (compiled.recipe.apart) body.apart = true;
			else delete body.apart;
			const names = compiled.recipe.steps.map((entry) => entry.name);
			if (!names.length) {
				body.mesh = { positions: [], indices: [], groups: [] };
				body.hash = hash;
				body.stepHashes = stepHashes;
				continue;
			}
			const previousHashes = body.stepHashes || [];
			let fromStep = 0;
			while (fromStep < previousHashes.length && fromStep < stepHashes.length && previousHashes[fromStep] === stepHashes[fromStep]) fromStep += 1;
			const earliest = names.findIndex((name) => affected.has(name));
			if (earliest >= 0) fromStep = Math.min(fromStep, earliest);
			const ranged = !!body.mesh?.parts?.length;
			const unchanged = body.hash === hash && !!body.mesh?.indices.length && ranged;
			if (unchanged && earliest < 0) {
				hits.push(body.id);
				meshes.push(body.mesh as Mesh);
				continue;
			}
			if (unchanged && fromStep >= names.length) {
				hits.push(body.id);
				meshes.push(body.mesh as Mesh);
				continue;
			}
			const built = await buildBody(solved.id, body.id, compiled.recipe, fromStep, single);
			for (const fit of built.fitted || []) {
				if (fit.key && fit.amount > 0) parameters[fit.key] = fit.amount;
			}
			const mesh = built.bodies[0];
			if (!mesh?.indices.length) throw new RebuildError('The part has no solid');
			body.mesh = { positions: mesh.positions, indices: mesh.indices, groups: mesh.groups, ...(mesh.parts?.length ? { parts: mesh.parts } : {}) };
			body.hash = hash;
			body.stepHashes = stepHashes;
			if (compiled.recipe.apart) body.meshRev = 4;
			meshes.push(body.mesh);
			changed.push(body.id);
			rebuiltOne = true;
			if (single) step = built.step || '';
		}
		lastHits = hits;
	} catch (error) {
		if (error instanceof RebuildError) throw error;
		const text = error instanceof Error ? error.message : error && typeof error === 'object' && 'message' in error ? String((error as { message?: unknown }).message || '') : '';
		throw new RebuildError(text || 'Open CASCADE rebuild failed');
	}
	const diff = crossBodyDiff(solved);
	if (diff) {
		if (rebuiltOne || !solved.mesh?.indices.length) {
			const fused = await fusePrepared(solved);
			solved.mesh = fused.mesh;
			step = fused.step || '';
		} else step = null;
	} else if (meshes.length === 1) {
		solved.mesh = meshes[0];
		if (!rebuiltOne) step = null;
	} else if (meshes.length > 1) {
		solved.mesh = packMeshes(meshes);
		step = '';
	} else {
		solved.mesh = { positions: [], indices: [], groups: [] };
		step = '';
	}
	solved.kernel = 'opencascade';
	solved.version = solved.version || 1;
	solved.parameters = parameters;
	solved.topology = { faces, edges };
	solved.layer = sectionBodies(solved, parameters);
	solved.updated = new Date().toISOString();
	const note = rebuiltOne ? formatGeometryTimings(geometryTimings()) : '';
	return { document: solved, step, changed, ...(note ? { note } : {}) };
}

/** An inserted part whose tree is here but whose triangles were not saved with the assembly. */
export function instanceLacksMesh(instance: Instance): boolean {
	const features = instance.features || [];
	if (!features.some((feature) => feature.type !== 'sketch')) return false;
	const bodies = instance.bodies || [];
	if (!bodies.length) return true;
	return bodies.some((body) => body.features.length > 0 && !body.mesh?.indices?.length);
}

/** Rebuild inserted solids from the tree copied onto the assembly. The source part file is not required. */
export async function refillAssemblyMeshes(document: CadDocument): Promise<boolean> {
	if (document.kind !== 'assembly') return false;
	let filled = false;
	for (const instance of document.instances || []) {
		if (!instanceLacksMesh(instance)) continue;
		try {
			const built = await rebuild(partFromInstance(instance));
			const meshes = new Map(built.document.bodies.map((body) => [body.id, body]));
			const sourceBodies = instance.bodies.length ? instance.bodies : built.document.bodies;
			instance.bodies = sourceBodies.map((body) => {
				const next = meshes.get(body.id);
				if (!next?.mesh?.indices?.length) return body;
				filled = true;
				return {
					...body,
					mesh: next.mesh,
					...(next.hash ? { hash: next.hash } : {}),
					...(next.stepHashes ? { stepHashes: next.stepHashes } : {}),
					...(next.apart ? { apart: true as const } : {}),
				};
			});
		} catch {
			/* One insert can fail and the rest of the assembly still opens. */
		}
	}
	return filled;
}

function partFromInstance(instance: Instance): CadDocument {
	return {
		id: instance.source || instance.id,
		name: instance.name || 'Part',
		kind: 'part',
		kernel: 'opencascade',
		version: instance.version || 1,
		parameters: { width: 0, depth: 0, thickness: 0, hole: 0, fillet: 0, ...(instance.parameters || {}) },
		features: structuredClone(instance.features || []),
		bodies: structuredClone(instance.bodies || []).map((body) => ({
			...body,
			mesh: body.mesh?.indices?.length ? body.mesh : { positions: [], indices: [], groups: [] },
		})),
		folders: structuredClone(instance.folders || []),
		...(instance.muted?.length ? { muted: [...instance.muted] } : {}),
		...(instance.rollback ? { rollback: instance.rollback } : {}),
		topology: { faces: [], edges: [] },
		mesh: { positions: [], indices: [], groups: [] },
		layer: { z: 0, loops: [] },
		print: { layerHeight: 0.2, lineWidth: 0.45, walls: 2, infill: 3 },
		updated: new Date().toISOString(),
	};
}

export async function fuseDocument(document: CadDocument): Promise<{ mesh: Mesh; step: string; volume: number }> {
	return fusePrepared(prepare(document));
}

export async function compoundDocument(document: CadDocument): Promise<{ step: string; solids: number }> {
	const prepared = prepare(document);
	const plan = fusionPlan(prepared, prepared.parameters);
	if (!plan.bodies.length) throw new RebuildError('The part has no solid');
	if (plan.cut) {
		const fused = await fusePrepared(prepared);
		return { step: fused.step, solids: 1 };
	}
	const built = await compoundBodies(prepared.id, plan.bodies, plan.placements);
	if (!built.step) throw new RebuildError('The part has no solid');
	return { step: built.step, solids: built.solids || plan.bodies.length };
}

/** Recipes and placements for every solid in a part, for an assembly STEP. */
export function solidPlan(document: CadDocument): { bodies: { id: string; recipe: SolidRecipe }[]; placements: Body['placement'][] } {
	const prepared = prepare(document);
	const plan = fusionPlan(prepared, prepared.parameters);
	return { bodies: plan.bodies, placements: plan.placements };
}

/** One body built without some of its solids, for the viewport while those solids are hidden. The stored part is left alone. */
export async function shownBody(document: CadDocument, bodyId: string, hidden: string[]): Promise<Mesh> {
	const solved = prepare(document);
	const body = solved.bodies.find((item) => item.id === bodyId);
	if (!body) throw new RebuildError('Body not found');
	const dropped = withDependents(solved, hidden.filter((id) => body.features.includes(id)));
	const kept: Body = { ...body, features: body.features.filter((id) => !dropped.has(id)) };
	const compiled = compile(bodyDocument(solved, kept), solved.parameters, solved, body.placement);
	if (!compiled.recipe.steps.length) return { positions: [], indices: [], groups: [] };
	let built;
	try {
		built = await buildBodies({ recipes: [compiled.recipe], step: false });
	} catch (error) {
		throw new RebuildError(error instanceof Error ? error.message : 'Open CASCADE rebuild failed');
	}
	const mesh = built.bodies[0];
	return { positions: mesh?.positions || [], indices: mesh?.indices || [], groups: mesh?.groups || [], ...(mesh?.parts?.length ? { parts: mesh.parts } : {}) };
}

function prepare(document: CadDocument, drive: string[] = [], settle = false): CadDocument {
	const migrated = ensureBodies(document).document;
	carryGroupPoses(migrated);
	anchorCorners(migrated);
	centerPrisms(migrated);
	coneEnds(migrated);
	if (migrated.model !== 2) {
		loosenFusedGroups(migrated);
		separateLooseSolids(migrated);
		refreshApartMeshes(migrated);
		refreshFaceLabels(migrated);
		recordMerges(migrated);
		treeModel(migrated);
	}
	const prepared = ensureSketch(migrated);
	const parameters = readParameters(prepared);
	const solved = solveSketch({ ...prepared, parameters }, drive, settle);
	solveSolids(solved, drive);
	layoutRib(solved, parameters);
	layoutSweep(solved, parameters);
	layoutLoft(solved, parameters);
	return solved;
}

async function fusePrepared(document: CadDocument): Promise<{ mesh: Mesh; step: string; volume: number }> {
	const plan = fusionPlan(document, document.parameters);
	if (!plan.bodies.length) throw new RebuildError('The part has no solid');
	let built;
	try {
		built = await fuseBodies(document.id, plan.bodies, plan.placements, plan.cut);
	} catch (error) {
		if (error instanceof RebuildError) throw error;
		throw new RebuildError(error instanceof Error ? error.message : 'Open CASCADE rebuild failed');
	}
	if (!built.fused?.indices.length) throw new RebuildError('The part has no solid');
	return {
		mesh: { positions: built.fused.positions, indices: built.fused.indices, groups: built.fused.groups },
		step: built.fused.step || built.step || '',
		volume: built.fused.volume || 0,
	};
}

function fusionPlan(document: CadDocument, parameters: Parameters): { bodies: { id: string; recipe: SolidRecipe }[]; placements: Body['placement'][]; cut: boolean } {
	const diff = crossBodyDiff(document);
	const bodies = diff
		? [document.bodies.find((body) => body.id === diff.target), document.bodies.find((body) => body.id === diff.tool)].filter((body): body is Body => !!body)
		: document.bodies;
	const planned: { id: string; recipe: SolidRecipe }[] = [];
	const placements: Body['placement'][] = [];
	for (const body of bodies) {
		const compiled = compile(bodyDocument(document, body), parameters, document, body.placement);
		if (!compiled.recipe.steps.length) continue;
		planned.push({ id: body.id, recipe: compiled.recipe });
		placements.push(body.placement);
	}
	return { bodies: planned, placements, cut: !!diff };
}

function bodyDocument(document: CadDocument, body: Body): CadDocument {
	const features = builtIds(document, body).map((id) => document.features.find((feature) => feature.id === id)).filter((feature): feature is Feature => !!feature);
	return { ...document, features };
}

/** History that still builds: up to the rollback, without a muted step or a step whose input was left out. */
function builtIds(document: CadDocument, body: Body): string[] {
	let ids = [...body.features];
	const stop = document.rollback || '';
	const at = stop ? ids.indexOf(stop) : -1;
	if (at >= 0) ids = ids.slice(0, at + 1);
	const muted = new Set(document.muted || []);
	const built: string[] = [];
	const ready = new Set<string>();
	for (const id of ids) {
		if (muted.has(id)) continue;
		const feature = document.features.find((item) => item.id === id);
		if (!feature) continue;
		const needs = earlierFeatures(feature, document.features).filter((need) => body.features.includes(need));
		if (needs.some((need) => !ready.has(need))) continue;
		built.push(id);
		ready.add(id);
	}
	return built;
}

function poseOf(feature: { x?: string; y?: string; z?: string; rx?: string; ry?: string; rz?: string }, parameters: Parameters) {
	const read = (key?: string) => (key ? Number(parameters[key]) || 0 : 0);
	const pose = { x: read(feature.x), y: read(feature.y), z: read(feature.z), rx: read(feature.rx), ry: read(feature.ry), rz: read(feature.rz) };
	if (!pose.x && !pose.y && !pose.z && !pose.rx && !pose.ry && !pose.rz) return {};
	return pose;
}

function posePoint(point: number[], pose: { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number }, direction: boolean): [number, number, number] {
	let x = point[0] || 0;
	let y = point[1] || 0;
	let z = point[2] || 0;
	const turn = (degrees: number | undefined, axis: 'x' | 'y' | 'z') => {
		if (!degrees) return;
		const rad = (degrees * Math.PI) / 180;
		const c = Math.cos(rad);
		const s = Math.sin(rad);
		if (axis === 'x') {
			const nextY = y * c - z * s;
			const nextZ = y * s + z * c;
			y = nextY;
			z = nextZ;
		} else if (axis === 'y') {
			const nextX = x * c + z * s;
			const nextZ = -x * s + z * c;
			x = nextX;
			z = nextZ;
		} else {
			const nextX = x * c - y * s;
			const nextY = x * s + y * c;
			x = nextX;
			y = nextY;
		}
	};
	turn(pose.rx, 'x');
	turn(pose.ry, 'y');
	turn(pose.rz, 'z');
	if (!direction) {
		x += pose.x || 0;
		y += pose.y || 0;
		z += pose.z || 0;
	}
	return [x, y, z];
}

function sliceAxis(parameters: Parameters, id: string): 'x' | 'y' | 'z' {
	const code = Number(parameters[`${id}.axis`]);
	if (code === 0) return 'x';
	if (code === 1) return 'y';
	return 'z';
}

/** Degrees from start to end, turning counter-clockwise. A full turn is 360. */
function wedgeSpan(start: number, end: number): number {
	const raw = end - start;
	if (!Number.isFinite(raw)) return 0;
	if (Math.abs(raw) >= 360) return 360;
	return ((raw % 360) + 360) % 360;
}

function shellLimit(feature: Feature, parameters: Parameters): number {
	if (feature.type === 'extrude') {
		const height = Number(parameters[feature.distance]) || 0;
		return feature.extent === 'both' ? height * 2 : height;
	}
	if (!isPrimitive(feature)) return 0;
	const values = [feature.width, feature.depth, feature.height, feature.radius]
		.map((key) => (key ? Number(parameters[key]) : 0))
		.filter((value) => value > 0);
	return values.length ? Math.min(...values) : 0;
}

function recipeHash(value: unknown): string {
	const text = JSON.stringify(value);
	let hash = 0x811c9dc5;
	for (let index = 0; index < text.length; index++) {
		hash ^= text.charCodeAt(index);
		hash = Math.imul(hash, 0x01000193);
	}
	return (hash >>> 0).toString(16);
}

function packMeshes(meshes: Mesh[]): Mesh {
	const positions: number[] = [];
	const indices: number[] = [];
	const groups: MeshGroup[] = [];
	for (const mesh of meshes) {
		const vertexOffset = positions.length / 3;
		const indexOffset = indices.length;
		positions.push(...mesh.positions);
		for (const index of mesh.indices) indices.push(index + vertexOffset);
		for (const group of mesh.groups || []) groups.push({ id: group.id, start: group.start + indexOffset, count: group.count });
	}
	return { positions, indices, groups };
}

function sectionBodies(document: CadDocument, parameters: Parameters): { z: number; loops: number[][][] } {
	const heights = document.features.map((feature) => featureTop(feature, parameters));
	const span = Math.max(parameters.thickness || 0, ...heights, document.print.layerHeight);
	const z = Math.min(document.print.layerHeight / 2, span / 2);
	if (crossBodyDiff(document) && document.mesh?.indices.length) return { z, loops: sliceMesh(document.mesh, z) };
	const loops: number[][][] = [];
	for (const body of document.bodies) {
		if (!body.mesh?.indices.length) continue;
		const localZ = z - (body.placement?.z || 0);
		for (const loop of sliceMesh(body.mesh, localZ)) loops.push(loop.map((point) => [point[0] + body.placement.x, point[1] + body.placement.y]));
	}
	return { z, loops };
}

type CircleSpec = { x: number; y: number; radius: number };

type Compiled = {
	recipe: SolidRecipe;
	faces: { id: string; feature: string; role: string }[];
	edges: { id: string; feature: string; role: string }[];
};

function compile(document: CadDocument, parameters: Parameters, source?: CadDocument, host?: Body['placement']): Compiled {
	const faces: Compiled['faces'] = [];
	const edges: Compiled['edges'] = [];
	const knownFaces = new Set<string>();
	const knownEdges = new Set<string>();
	const steps: SolidStep[] = [];
	const circles = new Map<string, CircleSpec[]>();
	let base: { x: number; y: number }[] | null = null;
	let extruded = 0;

	const sketches = document.features.filter((feature): feature is SketchFeature => feature.type === 'sketch');
	for (const feature of document.features) {
		if (feature.type === 'merge') {
			rememberEdge(knownEdges, feature.id);
			const tools = feature.tools?.length ? feature.tools : [feature.tool];
			steps.push({ op: 'merge', name: feature.id, tool: feature.tool, tools, target: feature.target });
			continue;
		}
		if (feature.type === 'sketch') continue;
		if (feature.type === 'extrude') {
			const sketch = requireSketch((source || document).features.filter((item): item is SketchFeature => item.type === 'sketch'), feature.sketch);
			const itemized = usesItems(sketch);
			const shapes = itemized ? sketchRegions(sketch, parameters) : undefined;
			if (shapes && !shapes.length) throw new RebuildError(`${sketch.id} has no closed shape to extrude`);
			const circle = itemized ? undefined : sketch.entities.find((entity) => entity.type === 'circle');
			const outer = itemized ? undefined : sketch.profiles.find((profile) => profile.role === 'outer' && profile.entities.length >= 3);
			const loop = outer ? plateLoop(sketch) : [];
			if (loop.length && !base) base = loop;
			const mode = feature.mode || (extruded > 0 ? 'fuse' : 'new');
			if (mode !== 'tool') extruded += 1;
			const plane = featurePlane(sketch);
			const reach = feature.extent === 'face'
				? faceReach(source || document, parameters, sketch, feature.until || '', host || identityPlacement(), new Set([feature.id]), feature.toward)
				: { height: measureParam(parameters, feature.distance), reverse: false };
			const height = reach.height;
			const taper = Number(parameters[`${feature.id}.draft`]);
			const draft = Number.isFinite(taper) ? taper : 0;
			if (Math.abs(draft) > 60) throw new RebuildError('Draft has to stay within 60 degrees');
			steps.push({
				op: 'extrude',
				name: feature.id,
				loop,
				height,
				mode,
				plane,
				frame: sketchFrame(sketch, parameters),
				extent: feature.extent === 'both' ? 'both' : 'one',
				reverse: reach.reverse,
				normal: sketchFrame(sketch, parameters)?.normal || sketchNormal(sketch),
				circle: !outer && circle && circle.type === 'circle' ? circleOf(sketches, circle.id) : undefined,
				shapes,
				...(Math.abs(draft) > 0.05 ? { draft } : {}),
				...poseOf(feature, parameters),
			});
			if (mode !== 'tool') {
				const end = `${feature.id}.end`;
				const start = `${feature.id}.start`;
				faces.push({ id: end, feature: feature.id, role: 'end' }, { id: start, feature: feature.id, role: 'start' });
				knownFaces.add(end);
				knownFaces.add(start);
				rememberEdge(knownEdges, feature.id);
				if (mode === 'fuse') {
					const crest = `${feature.id}.crest`;
					edges.push({ id: crest, feature: feature.id, role: 'crest' });
					knownEdges.add(crest);
				}
			}
			continue;
		}
		if (feature.type === 'revolve') {
			const loop = profileLoop(requireSketch(sketches, feature.sketch), parameters);
			if (loop.some((point) => point.x <= 0)) throw new RebuildError('A revolve profile has to sit off the axis');
			steps.push({ op: 'revolve', name: feature.id, loop, plane: 'XZ', axis: [0, 0, 1], mode: 'fuse', ...poseOf(feature, parameters) });
			continue;
		}
		if (feature.type === 'hole' || feature.type === 'cut') {
			requireRecipe(feature.face, knownFaces, 'face');
			const circle = circleOf(sketches, feature.profile);
			const owner = extrudeById(document.features, feature.face.split('.')[0]);
			const height = measureParam(parameters, owner.distance);
			steps.push({ op: 'cut', name: feature.id, circle, height });
			circles.set(feature.id, [circle]);
			const wall = `${feature.id}.wall`;
			const rim = `${feature.id}.rim`;
			faces.push({ id: wall, feature: feature.id, role: 'wall' });
			edges.push({ id: rim, feature: feature.id, role: 'rim' });
			knownFaces.add(wall);
			knownEdges.add(rim);
			continue;
		}
		if (feature.type === 'pattern') {
			const spacing = measureParam(parameters, feature.spacing);
			if (!Number.isInteger(feature.count) || feature.count < 2 || feature.count > 12) {
				throw new RebuildError('A pattern needs between 2 and 12 copies');
			}
			if (feature.direction === 'z') {
				if (spacing <= 0 || spacing >= 360) throw new RebuildError('Circular spacing is an angle around Z');
				steps.push({ op: 'pattern', name: feature.id, target: feature.feature, count: feature.count, spacing, direction: 'z' });
				continue;
			}
			const source = circles.get(feature.feature);
			if (!source?.length) throw new RebuildError(`Cannot pattern ${feature.feature}`);
			if (spacing <= source[0].radius * 2) throw new RebuildError('Pattern spacing has to clear the hole');
			const made = spread(source, feature, spacing);
			circles.set(feature.id, made);
			steps.push({ op: 'pattern', name: feature.id, target: feature.feature, count: feature.count, spacing, direction: feature.direction });
			continue;
		}
		if (feature.type === 'mirror') {
			const source = circles.get(feature.feature);
			if (!source?.length) {
				const solid = document.features.find((item) => item.id === feature.feature && (item.type === 'extrude' || item.type === 'revolve' || isPrimitive(item)));
				if (!solid) throw new RebuildError(`Cannot mirror ${feature.feature}`);
			} else {
				circles.set(feature.id, source.map((circle) => (feature.plane === 'yz' ? { ...circle, x: -circle.x } : { ...circle, y: -circle.y })));
			}
			steps.push({ op: 'mirror', name: feature.id, target: feature.feature, plane: feature.plane === 'yz' ? 'YZ' : 'XZ' });
			continue;
		}
		if ((feature.type === 'fillet' || feature.type === 'chamfer') && feature.edges?.length) {
			requireRecipe(feature.edge, knownEdges, 'edge');
			const owner = feature.edge.split('.')[0];
			const picks = feature.edges.map((pick) => trimPick(pick, parameters));
			if (feature.type === 'fillet') steps.push({ op: 'fillet', name: feature.id, radius: 0, atZ: 0, picks, owner });
			else steps.push({ op: 'chamfer', name: feature.id, distance: 0, atZ: 0, picks, owner });
			continue;
		}
		if (feature.type === 'fillet') {
			requireRecipe(feature.edge, knownEdges, 'edge');
			const radius = measureParam(parameters, feature.radius);
			if (feature.edge.endsWith('.edge')) {
				const ownerFeature = document.features.find((item) => item.id === feature.edge.split('.')[0]);
				const span = ownerFeature ? trimSpan(ownerFeature, parameters) : 0;
				if (span > 0 && radius >= span / 2) throw new RebuildError('Round has to be smaller than the solid');
				steps.push({ op: 'fillet', name: feature.id, radius, atZ: 0, edges: 'all', owner: feature.edge.split('.')[0] });
				continue;
			}
			const ownerId = feature.edge.split('.')[0];
			const circle = circles.get(ownerId)?.[0];
			if (!circle) throw new RebuildError('Fillet needs the hole it trims');
			const owner = document.features.find((item) => item.id === ownerId);
			const hostId = owner && (owner.type === 'hole' || owner.type === 'cut') ? owner.face.split('.')[0] : ownerId;
			const atZ = solidHeight(document.features, hostId, parameters);
			if (radius >= atZ || radius >= circle.radius) {
				throw new RebuildError('Fillet radius has to be smaller than the thickness and half the hole');
			}
			steps.push({ op: 'fillet', name: feature.id, radius, atZ });
			continue;
		}
		if (feature.type === 'chamfer') {
			requireRecipe(feature.edge, knownEdges, 'edge');
			const distance = measureParam(parameters, feature.distance);
			if (feature.edge.endsWith('.edge')) {
				const ownerFeature = document.features.find((item) => item.id === feature.edge.split('.')[0]);
				const span = ownerFeature ? trimSpan(ownerFeature, parameters) : 0;
				if (span > 0 && distance >= span / 2) throw new RebuildError('Chamfer has to be smaller than the edge it trims');
				steps.push({ op: 'chamfer', name: feature.id, distance, atZ: 0, edges: 'all', owner: feature.edge.split('.')[0] });
				continue;
			}
			const owner = extrudeById(document.features, feature.edge.split('.')[0]);
			const atZ = measureParam(parameters, owner.distance);
			if (distance >= atZ || (owner.distance === 'rib' && distance >= RIB_WALL / 2)) throw new RebuildError('Chamfer has to be smaller than the edge it trims');
			steps.push({ op: 'chamfer', name: feature.id, distance, atZ });
			continue;
		}
		if (feature.type === 'sheet') {
			const sketch = requireSketch((source || document).features.filter((item): item is SketchFeature => item.type === 'sketch'), feature.sketch);
			const shapes = usesItems(sketch) ? sketchRegions(sketch, parameters) : undefined;
			if (shapes && !shapes.length) throw new RebuildError(`${sketch.id} has no closed shape to make a sheet`);
			const loop = profileLoop(sketch, parameters);
			if (loop.length < 3) throw new RebuildError('A sheet needs a closed profile');
			const xs = loop.map((point) => point.x);
			const min = Math.min(...xs);
			const max = Math.max(...xs);
			const span = max - min;
			const thickness = measureParam(parameters, feature.thickness);
			if (thickness >= span) throw new RebuildError('The sheet has to be thinner than the sketch');
			const bends = feature.flat ? [] : feature.bends.map((bend) => {
				const at = Number(parameters[bend.at]);
				const angle = Number(parameters[bend.angle]);
				const radius = Number(parameters[bend.radius]);
				if (!Number.isFinite(at) || at <= min + thickness * 0.25 || at >= max - thickness * 0.25) throw new RebuildError('The bend has to sit on the sheet');
				if (!Number.isFinite(angle) || Math.abs(angle) > 170) throw new RebuildError('A bend stays within 170 degrees');
				if (!Number.isFinite(radius) || radius < 0 || radius > span / 2) throw new RebuildError('The bend radius has to stay smaller than the sheet');
				return { at, angle, radius };
			});
			steps.push({
				op: 'sheet',
				name: feature.id,
				loop,
				height: thickness,
				bends,
				flat: !!feature.flat,
				shapes,
				plane: featurePlane(sketch),
				frame: sketchFrame(sketch, parameters),
				normal: sketchFrame(sketch, parameters)?.normal || sketchNormal(sketch),
			});
			faces.push({ id: `${feature.id}.body`, feature: feature.id, role: 'body' });
			continue;
		}
		if (feature.type === 'import') {
			steps.push({ op: 'import', name: feature.id, format: feature.format, data: feature.data });
			faces.push({ id: `${feature.id}.body`, feature: feature.id, role: 'body' });
			continue;
		}
		if (feature.type === 'shell') {
			requireRecipe(feature.face, knownFaces, 'face');
			const owner = document.features.find((item) => item.id === feature.face.split('.')[0]);
			if (!owner) throw new RebuildError('Shell needs the solid it opens');
			const role = feature.face.endsWith('.start') ? 'start' : 'end';
			const opening = localPlanes(source || document, parameters, owner, role, new Set());
			const plane = opening[0];
			if (!plane) throw new RebuildError('Shell opens a flat face. This shape has none.');
			const wall = measureParam(parameters, feature.wall);
			const limit = shellLimit(owner, parameters);
			if (limit > 0 && wall >= limit / 2) throw new RebuildError('The wall has to be thinner than the solid');
			const pose = poseOf(owner.type === 'extrude' || isPrimitive(owner) ? owner : {}, parameters);
			steps.push({
				op: 'shell',
				name: feature.id,
				thickness: wall,
				at: posePoint(plane.point, pose, false),
				normal: posePoint(plane.normal, pose, true),
				owner: owner.id,
			});
			continue;
		}
		if (feature.type === 'slice') {
			const owner = document.features.find((item) => item.id === feature.target);
			if (!owner) throw new RebuildError('Slice needs the solid it cuts');
			const start = Number(parameters[feature.start]);
			const end = Number(parameters[feature.end]);
			if (!Number.isFinite(start) || !Number.isFinite(end)) throw new RebuildError('Slice angles have to be numbers');
			const span = wedgeSpan(start, end);
			if (!(span > 0.05)) throw new RebuildError('The slice has to be an angle between the start and the end');
			if (span >= 359.95) throw new RebuildError('A slice stays under a full turn');
			steps.push({
				op: 'slice',
				name: feature.id,
				owner: feature.target,
				axis: sliceAxis(parameters, feature.id),
				start,
				end,
				pivot: {
					x: Number(parameters[`${feature.id}.px`]) || 0,
					y: Number(parameters[`${feature.id}.py`]) || 0,
					z: Number(parameters[`${feature.id}.pz`]) || 0,
				},
			});
			continue;
		}
		if (feature.type === 'sweep') {
			const sketch = requireSketch(sketches, feature.sketch);
			const recipe = sketch.points.some((item) => item.id === 'a');
			const path = recipe ? hookPath(parameters.width, parameters.thickness) : sketchPath(sketch);
			if (feature.profile) {
				const profile = requireSketch(sketches, feature.profile);
				const loop = profileLoop(profile, parameters);
				if (loop.length < 3) throw new RebuildError('Sweep needs a closed profile');
				const pathFrame = sketchFrame(sketch, parameters) || namedFrame(sketch.plane);
				const profileFrame = sketchFrame(profile, parameters) || namedFrame(profile.plane);
				profileFacesPath(path, pathFrame, profileFrame);
				steps.push({ op: 'sweep', name: feature.id, path, frame: pathFrame, profile: loop, profileFrame, ...poseOf(feature, parameters) });
			} else {
				const radius = measureParam(parameters, feature.radius || '');
				if (recipe && (radius < 0.8 || radius > parameters.thickness * 0.4 || radius > parameters.width * 0.15)) {
					throw new RebuildError('The swept profile has to stay smaller than the path');
				}
				steps.push({ op: 'sweep', name: feature.id, path, radius, plane: 'XZ', ...poseOf(feature, parameters) });
			}
			faces.push({ id: `${feature.id}.body`, feature: feature.id, role: 'body' });
			continue;
		}
		if (feature.type === 'loft') {
			const height = measureParam(parameters, feature.distance);
			const pool = (source || document).features.filter((item): item is SketchFeature => item.type === 'sketch');
			const bottomSketch = requireSketch(pool, feature.sketches[0]);
			const topSketch = requireSketch(pool, feature.sketches[feature.sketches.length - 1]);
			const bottom = feature.distance === 'thickness' ? rectangleLoop(parameters.width, parameters.depth) : profileLoop(bottomSketch, parameters);
			const top = feature.distance === 'thickness' ? rectangleLoop(parameters.width * LOFT_TOP, parameters.depth * LOFT_TOP) : profileLoop(topSketch, parameters);
			if (feature.distance === 'thickness' && (parameters.width < 8 || parameters.depth < 8)) throw new RebuildError('A loft needs a base wider than 8 mm');
			const rail = feature.guide && feature.distance !== 'thickness' ? railOf(requireSketch(pool, feature.guide), parameters) : undefined;
			const sections = (feature.sketches.length > 2 || rail) && feature.distance !== 'thickness'
				? feature.sketches.map((id) => {
					const sketch = requireSketch(pool, id);
					const loop = profileLoop(sketch, parameters);
					if (loop.length < 3) throw new RebuildError('A loft needs a closed profile');
					return { loop, frame: sketchFrame(sketch, parameters) || namedFrame(sketch.plane) };
				})
				: undefined;
			const span = feature.distance === 'thickness' || sections ? null : loftSpan(bottomSketch, topSketch, parameters);
			if (sections && rail) steps.push({ op: 'loft', name: feature.id, bottom, top, height, sections, rail: rail.path, railFrame: rail.frame, ...poseOf(feature, parameters) });
			else if (sections) steps.push({ op: 'loft', name: feature.id, bottom, top, height, sections, ...poseOf(feature, parameters) });
			else if (span) steps.push({ op: 'loft', name: feature.id, bottom, top, height: span.height, frames: span.frames, ...poseOf(feature, parameters) });
			else steps.push({ op: 'loft', name: feature.id, bottom, top, height, ...poseOf(feature, parameters) });
			faces.push({ id: `${feature.id}.body`, feature: feature.id, role: 'body' });
			continue;
		}
		if (feature.type === 'diff' || feature.type === 'intersect') {
			const tools = feature.tools?.length ? feature.tools : [feature.tool];
			steps.push({ op: feature.type, name: feature.id, tool: feature.tool, tools, target: feature.target });
			faces.push({ id: `${feature.id}.body`, feature: feature.id, role: 'body' });
			rememberEdge(knownEdges, feature.id);
			continue;
		}
		if (isPrimitive(feature)) {
			const width = feature.width ? measureParam(parameters, feature.width) : undefined;
			const depth = feature.depth ? measureParam(parameters, feature.depth) : undefined;
			const height = feature.height ? measureParam(parameters, feature.height) : undefined;
			const radius = feature.type === 'cone' ? coneSize(parameters, feature.radius, 12, 'Bottom radius') : feature.radius ? measureParam(parameters, feature.radius) : undefined;
			const inner = feature.type === 'cone' ? coneSize(parameters, feature.inner, 0, 'Top radius') : feature.inner ? measureParam(parameters, feature.inner) : undefined;
			const oval = (feature.type === 'cylinder' || feature.type === 'sphere' || feature.type === 'cone' || feature.type === 'tube') && Number(parameters[`${feature.id}.oval`]) > 0;
			const radiusY = !oval ? undefined : feature.type === 'cone' ? coneSize(parameters, `${feature.id}.radiusY`, radius ?? 12, 'Bottom radius Y') : positiveOr(parameters, `${feature.id}.radiusY`, radius);
			const innerY = !oval || (feature.type !== 'cone' && feature.type !== 'tube') ? undefined : feature.type === 'cone' ? coneSize(parameters, `${feature.id}.innerY`, inner ?? 0, 'Top radius Y') : positiveOr(parameters, `${feature.id}.innerY`, inner);
			if (feature.type === 'cone' && Math.max(radius ?? 0, inner ?? 0, radiusY ?? 0, innerY ?? 0) < 0.4) throw new RebuildError('A cone needs a radius of at least 0.4 mm');
			if (feature.type === 'pyramid' && (radius ?? 0) < 0.4) throw new RebuildError('A pyramid needs a radius of at least 0.4 mm');
			const sides = feature.sides ? Math.round(Number(parameters[feature.sides])) : undefined;
			if (sides !== undefined && !(sides >= 3 && sides <= 64)) throw new RebuildError(feature.type === 'pyramid' ? 'A pyramid needs 3 to 64 sides' : 'A prism needs 3 to 64 sides');
			if (feature.type === 'tube' && inner !== undefined && radius !== undefined && inner >= radius) throw new RebuildError('A tube needs a thinner wall');
			if (feature.type === 'tube' && oval && innerY !== undefined && radiusY !== undefined && innerY >= radiusY) throw new RebuildError('A tube needs a thinner wall');
			if (feature.type === 'torus' && inner !== undefined && radius !== undefined && inner >= radius) throw new RebuildError('A torus tube has to be smaller than the ring');
			const pitch = feature.pitch ? measureParam(parameters, feature.pitch) : undefined;
			const starts = feature.type === 'thread' ? threadCount(parameters[`${feature.id}.starts`]) : undefined;
			if (feature.type === 'thread') checkThread(radius, height, pitch, depth, starts);
			const mode = feature.mode || 'new';
			steps.push({
				op: 'primitive',
				name: feature.id,
				shape: feature.type,
				mode,
				width,
				depth,
				height,
				radius,
				inner,
				...(oval ? { oval: 1, radiusY, ...(innerY !== undefined ? { innerY } : {}) } : {}),
				...(pitch !== undefined ? { pitch } : {}),
				...(feature.type === 'thread' ? { form: Number(parameters[`${feature.id}.form`]) || 0, hand: Number(parameters[`${feature.id}.hand`]) < 0 ? -1 : 1, starts } : {}),
				...(sides !== undefined ? { sides } : {}),
				x: feature.x ? Number(parameters[feature.x]) || 0 : 0,
				y: feature.y ? Number(parameters[feature.y]) || 0 : 0,
				z: feature.z ? Number(parameters[feature.z]) || 0 : 0,
				rx: feature.rx ? Number(parameters[feature.rx]) || 0 : 0,
				ry: feature.ry ? Number(parameters[feature.ry]) || 0 : 0,
				rz: feature.rz ? Number(parameters[feature.rz]) || 0 : 0,
			});
			if (mode !== 'tool') {
				const cap = feature.type === 'sphere' || feature.type === 'torus' ? 'body' : 'end';
				const id = `${feature.id}.${cap}`;
				faces.push({ id, feature: feature.id, role: cap });
				knownFaces.add(id);
				rememberEdge(knownEdges, feature.id);
				if (cap === 'end') {
					knownFaces.add(`${feature.id}.start`);
					faces.push({ id: `${feature.id}.start`, feature: feature.id, role: 'start' });
				}
			}
			continue;
		}
		const leftover: never = feature;
		throw new RebuildError(`Cannot build ${(leftover as Feature).type}`);
	}

	if (base) {
		for (const group of circles.values()) {
			for (const circle of group) {
				if (!circleInside(base, circle)) throw new RebuildError('Hole has to sit inside the plate');
			}
		}
	}
	const rib = document.features.find((feature) => feature.type === 'extrude' && feature.distance === 'rib');
	if (rib && parameters.rib !== undefined && parameters.rib <= parameters.thickness) {
		throw new RebuildError('The rib has to stand above the base');
	}
	const tree = partTree(document);
	const present = new Set(steps.map((step) => step.name));
	const rooted: typeof steps = [];
	for (const step of steps) {
		const inputs = (tree.children.get(step.name) || []).filter((id: string) => present.has(id));
		if (inputs.length) (step as { inputs?: string[] }).inputs = inputs;
		if (step.op === 'diff' || step.op === 'intersect' || step.op === 'merge') {
			const tools = (step.tools || [step.tool]).filter((id): id is string => !!id && id !== step.target && present.has(id));
			const targetOk = !!step.target && present.has(step.target);
			if (step.op !== 'merge') {
				if (!targetOk || !tools.length) continue;
				step.tools = tools;
				step.tool = tools[0];
			} else {
				const members = [...(targetOk && step.target ? [step.target] : []), ...tools];
				if (!members.length) continue;
				if (!targetOk) step.target = tools[0];
				const rest = (targetOk ? tools : tools.slice(1)).filter((id) => id !== step.target);
				step.tools = rest;
				const tool = rest[0] || step.target;
				if (tool) step.tool = tool;
			}
		}
		rooted.push(step);
	}
	return { recipe: keepsApart(rooted) ? { steps: rooted, apart: true, meshRev: 4 } : { steps: rooted }, faces, edges };
}

function sketchOrigin(sketch: SketchFeature, parameters: Parameters): number[] {
	const frame = sketchFrame(sketch, parameters);
	if (frame?.origin) return [...frame.origin];
	return sketch.plane === 'face' && sketch.frame?.origin ? [...sketch.frame.origin] : [0, 0, 0];
}

function railOf(sketch: SketchFeature, parameters: Parameters): { path: { x: number; y: number; sagitta?: number; bias?: number }[]; frame: SketchFrame } {
	const closed = usesItems(sketch)
		? sketchRegions(sketch, parameters).length > 0
		: sketch.profiles.some((profile) => profile.role === 'outer' && profile.entities.length >= 3);
	if (closed) throw new RebuildError('A guide rail has to be an open path');
	let path;
	try {
		path = sketchPath(sketch);
	} catch {
		throw new RebuildError('A guide rail needs an open path');
	}
	if (path.length < 2) throw new RebuildError('A guide rail needs an open path');
	return { path, frame: sketchFrame(sketch, parameters) || namedFrame(sketch.plane) };
}

function namedFrame(plane: SketchFeature['plane']): SketchFrame {
	if (plane === 'yz') return { origin: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], normal: [1, 0, 0] };
	if (plane === 'xz') return { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], normal: [0, -1, 0] };
	return { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] };
}

function sketchFrame(sketch: SketchFeature, parameters: Parameters): SketchFrame | undefined {
	return posedSketchFrame(sketch, parameters);
}

export function loftSpan(bottom: SketchFeature, top: SketchFeature, parameters: Parameters): { height: number; frames: [SketchFrame, SketchFrame] } | null {
	const low = sketchFrame(bottom, parameters) || namedFrame(bottom.plane);
	const high = sketchFrame(top, parameters) || namedFrame(top.plane);
	const gap = sub(high.origin, low.origin);
	const height = dot(gap, unit(low.normal));
	const coplanar = dot(unit(low.normal), unit(high.normal)) > 0.9999 && Math.abs(height) < 0.01;
	if (coplanar) return null;
	return { height: Math.abs(height) || Math.hypot(gap[0], gap[1], gap[2]), frames: [low, high] };
}

function unit(vector: number[]): number[] {
	const length = Math.hypot(vector[0] || 0, vector[1] || 0, vector[2] || 0) || 1;
	return [vector[0] / length, vector[1] / length, vector[2] / length];
}

function dot(a: number[], b: number[]): number {
	return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function sub(a: number[], b: number[]): number[] {
	return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function add(a: number[], b: number[]): number[] {
	return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function scale(vector: number[], factor: number): number[] {
	return [vector[0] * factor, vector[1] * factor, vector[2] * factor];
}

function applyPoint(placement: Body['placement'] | undefined, point: number[]): number[] {
	const matrix = placementMatrix(placement);
	const x = point[0] || 0;
	const y = point[1] || 0;
	const z = point[2] || 0;
	return [
		matrix[0] * x + matrix[1] * y + matrix[2] * z + matrix[3],
		matrix[4] * x + matrix[5] * y + matrix[6] * z + matrix[7],
		matrix[8] * x + matrix[9] * y + matrix[10] * z + matrix[11],
	];
}

function unapplyPoint(placement: Body['placement'] | undefined, point: number[]): number[] {
	const matrix = placementMatrix(placement);
	const x = (point[0] || 0) - matrix[3];
	const y = (point[1] || 0) - matrix[4 + 3];
	const z = (point[2] || 0) - matrix[8 + 3];
	return [
		matrix[0] * x + matrix[4] * y + matrix[8] * z,
		matrix[1] * x + matrix[5] * y + matrix[9] * z,
		matrix[2] * x + matrix[6] * y + matrix[10] * z,
	];
}

function featureShift(feature: Feature, parameters: Parameters): Body['placement'] {
	const read = (key?: string) => key ? Number(parameters[key]) || 0 : 0;
	const record = feature as Feature & { x?: string; y?: string; z?: string; rx?: string; ry?: string; rz?: string };
	return { x: read(record.x), y: read(record.y), z: read(record.z), rx: read(record.rx), ry: read(record.ry), rz: read(record.rz) };
}

function faceReach(document: CadDocument, parameters: Parameters, sketch: SketchFeature, until: string, host: Body['placement'], stack: Set<string>, toward?: [number, number, number]): { height: number; reverse: boolean } {
	const dotAt = until.lastIndexOf('.');
	if (dotAt < 1) throw new RebuildError('Pick a flat face to extrude to');
	const featureId = until.slice(0, dotAt);
	const role = until.slice(dotAt + 1);
	const feature = document.features.find((item) => item.id === featureId);
	if (!feature) throw new RebuildError('Pick a flat face to extrude to');
	const planes = localPlanes(document, parameters, feature, role, stack);
	const owner = document.bodies.find((body) => body.features.includes(featureId));
	const placed = planes.map((plane) => {
		const shifted = applyPoint(featureShift(feature, parameters), plane.point);
		const shiftedNormal = sub(applyPoint(featureShift(feature, parameters), plane.normal), applyPoint(featureShift(feature, parameters), [0, 0, 0]));
		return {
			point: applyPoint(owner?.placement, shifted),
			normal: unit(sub(applyPoint(owner?.placement, shiftedNormal), applyPoint(owner?.placement, [0, 0, 0]))),
		};
	});
	let chosen = placed[0];
	if (placed.length > 1) {
		if (!toward) throw new RebuildError('Click the side you want the extrude to reach');
		const aim = unit(toward);
		chosen = placed.reduce((best, plane) => dot(plane.normal, aim) > dot(best.normal, aim) ? plane : best);
	}
	const point = unapplyPoint(host, chosen.point);
	const normal = unit(sub(unapplyPoint(host, add(chosen.point, chosen.normal)), unapplyPoint(host, chosen.point)));
	const direction = unit(sketchFrame(sketch, parameters)?.normal || sketchNormal(sketch));
	if (Math.abs(dot(normal, direction)) < 0.7) throw new RebuildError('That face does not face the sketch');
	const signed = dot(sub(point, sketchOrigin(sketch, parameters)), direction);
	if (Math.abs(signed) < 0.05) throw new RebuildError('That face is on the sketch');
	return { height: Math.abs(signed), reverse: signed < 0 };
}

function localPlanes(document: CadDocument, parameters: Parameters, feature: Feature, role: string, stack: Set<string>): { point: number[]; normal: number[] }[] {
	if (feature.type === 'extrude') {
		if (stack.has(feature.id)) throw new RebuildError('Those extrudes stop on each other');
		const sketch = document.features.find((item): item is SketchFeature => item.type === 'sketch' && item.id === feature.sketch);
		if (!sketch) throw new RebuildError('Pick a flat face to extrude to');
		const origin = sketchOrigin(sketch, parameters);
		const normal = unit(sketchFrame(sketch, parameters)?.normal || sketchNormal(sketch));
		const height = feature.extent === 'face'
			? faceReach(document, parameters, sketch, feature.until || '', document.bodies.find((body) => body.features.includes(feature.id))?.placement || identityPlacement(), new Set([...stack, feature.id]), feature.toward).height
			: measureParam(parameters, feature.distance);
		if (role === 'end') return [{ point: add(origin, scale(normal, height)), normal }];
		if (role === 'start') {
			const down = feature.extent === 'both';
			return [{ point: down ? add(origin, scale(normal, -height)) : origin, normal: scale(normal, -1) }];
		}
		throw new RebuildError('That face does not face the sketch');
	}
	if (!isPrimitive(feature) || feature.type === 'sphere' || feature.type === 'torus') throw new RebuildError('Extrude to a face needs a flat face');
	const width = feature.width ? measureParam(parameters, feature.width) : 20;
	const depth = feature.depth ? measureParam(parameters, feature.depth) : 20;
	const height = feature.height ? measureParam(parameters, feature.height) : 20;
	if (role === 'end') return [{ point: [0, 0, height], normal: [0, 0, 1] }];
	if (role === 'start') return [{ point: [0, 0, 0], normal: [0, 0, -1] }];
	if (role === 'side' && feature.type === 'cube') {
		return [
			{ point: [width / 2, 0, height / 2], normal: [1, 0, 0] },
			{ point: [-width / 2, 0, height / 2], normal: [-1, 0, 0] },
			{ point: [0, depth / 2, height / 2], normal: [0, 1, 0] },
			{ point: [0, -depth / 2, height / 2], normal: [0, -1, 0] },
		];
	}
	throw new RebuildError('Extrude to a face needs a flat face');
}

function featurePlane(sketch: SketchFeature): 'XY' | 'XZ' | 'YZ' | 'FACE' {
	if (sketch.plane === 'yz') return 'YZ';
	if (sketch.plane === 'xz') return 'XZ';
	if (sketch.plane === 'face') return 'FACE';
	return 'XY';
}

function spread(source: CircleSpec[], feature: PatternFeature, spacing: number): CircleSpec[] {
	const made = source.map((circle) => ({ ...circle }));
	for (let index = 1; index < feature.count; index++) {
		for (const circle of source) {
			made.push({
				x: circle.x + (feature.direction === 'x' ? spacing * index : 0),
				y: circle.y + (feature.direction === 'y' ? spacing * index : 0),
				radius: circle.radius,
			});
		}
	}
	return made;
}

function hookPath(width: number, thickness: number): { x: number; y: number; sagitta?: number }[] {
	const run = Math.max(width, 8);
	const rise = Math.max(thickness, 4);
	const sagitta = Math.round(Math.min(rise * 0.45, run * 0.16) * 100) / 100;
	return [
		{ x: 0, y: 0 },
		{ x: Math.round(run * 0.62 * 100) / 100, y: 0 },
		{ x: run, y: rise, sagitta },
	];
}

function hookSketch(width: number, thickness: number) {
	const path = hookPath(width, thickness);
	return {
		points: [
			{ id: 'a', x: path[0].x, y: path[0].y, fixed: true },
			{ id: 'b', x: path[1].x, y: path[1].y },
			{ id: 'c', x: path[2].x, y: path[2].y },
		],
		entities: [
			{ id: 'run', type: 'line' as const, a: 'a', b: 'b' },
			{ id: 'bend', type: 'arc' as const, a: 'b', b: 'c', sagitta: path[2].sagitta || 0 },
		],
		constraints: [],
		profiles: [{ id: 'path', role: 'outer' as const, entities: ['run', 'bend'] }],
	};
}

function layoutSweep(document: CadDocument, parameters: Parameters) {
	if (!document.features.some((feature) => feature.type === 'sweep')) return;
	const sketch = document.features.find((feature): feature is SketchFeature => feature.type === 'sketch' && feature.plane === 'xz');
	if (!sketch) return;
	const path = hookPath(parameters.width, parameters.thickness);
	const placed: Record<string, [number, number]> = { a: [path[0].x, path[0].y], b: [path[1].x, path[1].y], c: [path[2].x, path[2].y] };
	for (const point of sketch.points) {
		const next = placed[point.id];
		if (!next) continue;
		point.x = next[0];
		point.y = next[1];
	}
	const bend = sketch.entities.find((entity) => entity.id === 'bend');
	if (bend && bend.type === 'arc') bend.sagitta = path[2].sagitta || 0;
}

function rectangleLoop(width: number, depth: number) {
	const halfWidth = width / 2;
	const halfDepth = depth / 2;
	return [
		{ x: -halfWidth, y: -halfDepth },
		{ x: halfWidth, y: -halfDepth },
		{ x: halfWidth, y: halfDepth },
		{ x: -halfWidth, y: halfDepth },
	];
}

function rectangleSketch(width: number, depth: number, prefix = '') {
	const loop = rectangleLoop(width, depth);
	const ids = ['sw', 'se', 'ne', 'nw'].map((id) => `${prefix}${id}`);
	return {
		points: ids.map((id, index) => ({ id, x: loop[index].x, y: loop[index].y })),
		entities: [
			{ id: `${prefix}bottom`, type: 'line' as const, a: ids[0], b: ids[1] },
			{ id: `${prefix}right`, type: 'line' as const, a: ids[1], b: ids[2] },
			{ id: `${prefix}top`, type: 'line' as const, a: ids[2], b: ids[3] },
			{ id: `${prefix}left`, type: 'line' as const, a: ids[3], b: ids[0] },
		],
		constraints: [],
		profiles: [{ id: `${prefix}outer`, role: 'outer' as const, entities: [`${prefix}bottom`, `${prefix}right`, `${prefix}top`, `${prefix}left`] }],
	};
}

function layoutLoft(document: CadDocument, parameters: Parameters) {
	const loft = document.features.find((feature) => feature.type === 'loft');
	if (!loft || loft.type !== 'loft' || loft.distance !== 'thickness') return;
	const sizes = [
		[loft.sketches[0], parameters.width, parameters.depth, ''],
		[loft.sketches[1], parameters.width * LOFT_TOP, parameters.depth * LOFT_TOP, 't'],
	] as const;
	for (const [id, width, depth, prefix] of sizes) {
		const sketch = document.features.find((feature): feature is SketchFeature => feature.type === 'sketch' && feature.id === id);
		if (!sketch) continue;
		const loop = rectangleLoop(width, depth);
		const ids = ['sw', 'se', 'ne', 'nw'].map((corner) => `${prefix}${corner}`);
		ids.forEach((corner, index) => {
			const point = sketch.points.find((item) => item.id === corner);
			if (!point) return;
			point.x = loop[index].x;
			point.y = loop[index].y;
		});
	}
}

function layoutRib(document: CadDocument, parameters: Parameters) {
	const sketch = document.features.find((feature): feature is SketchFeature => feature.type === 'sketch' && feature.points.some((point) => point.id === 'rsw'));
	if (!sketch) return;
	if (parameters.depth <= RIB_WALL + 2) throw new RebuildError('Depth has to leave room for the rib');
	const halfWidth = parameters.width / 2;
	const halfDepth = parameters.depth / 2;
	const placed: Record<string, [number, number]> = {
		rsw: [-halfWidth, halfDepth - RIB_WALL],
		rse: [halfWidth, halfDepth - RIB_WALL],
		rne: [halfWidth, halfDepth],
		rnw: [-halfWidth, halfDepth],
	};
	for (const [id, xy] of Object.entries(placed)) {
		const item = sketch.points.find((point) => point.id === id);
		if (!item) throw new RebuildError('Rib sketch is missing a corner');
		item.x = xy[0];
		item.y = xy[1];
		item.fixed = true;
	}
}

function ribSketch(width: number, depth: number) {
	const halfWidth = width / 2;
	const halfDepth = depth / 2;
	const inner = halfDepth - RIB_WALL;
	return {
		points: [
			{ id: 'rsw', x: -halfWidth, y: inner, fixed: true },
			{ id: 'rse', x: halfWidth, y: inner, fixed: true },
			{ id: 'rne', x: halfWidth, y: halfDepth, fixed: true },
			{ id: 'rnw', x: -halfWidth, y: halfDepth, fixed: true },
		],
		entities: [
			{ id: 'rib-bottom', type: 'line' as const, a: 'rsw', b: 'rse' },
			{ id: 'rib-right', type: 'line' as const, a: 'rse', b: 'rne' },
			{ id: 'rib-top', type: 'line' as const, a: 'rne', b: 'rnw' },
			{ id: 'rib-left', type: 'line' as const, a: 'rnw', b: 'rsw' },
		],
		constraints: [],
		profiles: [{ id: 'rib', role: 'outer' as const, entities: ['rib-bottom', 'rib-right', 'rib-top', 'rib-left'] }],
	};
}

function bossSketch() {
	return {
		points: [
			{ id: 'b0', x: 6, y: 0, fixed: true },
			{ id: 'b1', x: 10, y: 0, fixed: true },
			{ id: 'b2', x: 10, y: 12, fixed: true },
			{ id: 'b3', x: 6, y: 12, fixed: true },
		],
		entities: [
			{ id: 'b-bottom', type: 'line' as const, a: 'b0', b: 'b1' },
			{ id: 'b-outer', type: 'line' as const, a: 'b1', b: 'b2' },
			{ id: 'b-top', type: 'line' as const, a: 'b2', b: 'b3' },
			{ id: 'b-inner', type: 'line' as const, a: 'b3', b: 'b0' },
		],
		constraints: [],
		profiles: [{ id: 'boss', role: 'outer' as const, entities: ['b-bottom', 'b-outer', 'b-top', 'b-inner'] }],
	};
}

function profileFacesPath(path: { x: number; y: number }[], pathFrame: SketchFrame, profileFrame: SketchFrame): void {
	const start = placedPoint(pathFrame, path[0]);
	const next = path.slice(1).find((point) => Math.hypot(point.x - path[0].x, point.y - path[0].y) > 0.2);
	if (!next) throw new RebuildError('Sweep needs a path');
	const tangent = unit(sub(placedPoint(pathFrame, next), start));
	const normal = unit(profileFrame.normal);
	if (Math.abs(dot(tangent, normal)) < 0.85) throw new RebuildError('Put the profile across the path');
}

function placedPoint(frame: SketchFrame, point: { x: number; y: number }): number[] {
	const origin = frame.origin || [0, 0, 0];
	return [
		origin[0] + frame.x[0] * point.x + frame.y[0] * point.y,
		origin[1] + frame.x[1] * point.x + frame.y[1] * point.y,
		origin[2] + frame.x[2] * point.x + frame.y[2] * point.y,
	];
}

function profileLoop(sketch: SketchFeature, parameters: Parameters): { x: number; y: number; sagitta?: number }[] {
	if (!usesItems(sketch)) return plateLoop(sketch);
	const region = sketchRegions(sketch, parameters)[0];
	if (!region) throw new RebuildError(`${sketch.id} has no closed shape`);
	return regionLoop(region);
}

function requireSketch(sketches: SketchFeature[], id: string): SketchFeature {
	const sketch = sketches.find((item) => item.id === id);
	if (!sketch) throw new RebuildError(`Sketch ${id} is not on this part`);
	return sketch;
}

function circleOf(sketches: SketchFeature[], id: string): CircleSpec {
	for (const sketch of sketches) {
		const circle = sketch.entities.find((entity) => entity.id === id);
		if (!circle) continue;
		if (circle.type !== 'circle') throw new RebuildError(`Profile ${id} is not a circle`);
		const center = sketch.points.find((point) => point.id === circle.center);
		if (!center) throw new RebuildError(`Profile ${id} has no center`);
		return { x: center.x, y: center.y, radius: circle.radius };
	}
	throw new RebuildError(`Profile ${id} is not a circle`);
}

function extrudeById(features: Feature[], id: string): ExtrudeFeature {
	const feature = features.find((item) => item.id === id);
	if (!feature || feature.type !== 'extrude') throw new RebuildError(`Cannot find extrude ${id}`);
	return feature;
}

function featureTop(feature: Feature, parameters: Parameters): number {
	if (feature.type === 'extrude' || feature.type === 'loft') return Number(parameters[feature.distance]) || 0;
	if (!isPrimitive(feature)) return 0;
	const lift = feature.z ? Number(parameters[feature.z]) || 0 : 0;
	if (feature.type === 'sphere') return lift + (Number(parameters[feature.radius || '']) || 0) * 2;
	if (feature.type === 'torus') return lift + (Number(parameters[feature.inner || '']) || 0) * 2;
	return lift + (Number(parameters[feature.height || '']) || 0);
}

function rememberEdge(known: Set<string>, featureId: string): void {
	known.add(`${featureId}.edge`);
}

function trimSpan(feature: Feature, parameters: Parameters): number {
	if (isPrimitive(feature)) {
		const values = [feature.width, feature.depth, feature.height, feature.radius, feature.inner]
			.map((key) => (key ? Number(parameters[key]) : 0))
			.filter((value) => value > 0);
		return values.length ? Math.min(...values) : 0;
	}
	if (feature.type === 'extrude' || feature.type === 'loft') return Number(parameters[feature.distance]) || 0;
	return 0;
}

function solidHeight(features: Feature[], id: string, parameters: Parameters): number {
	const feature = features.find((item) => item.id === id);
	if (feature?.type === 'extrude') return measureParam(parameters, feature.distance);
	if (feature && isPrimitive(feature) && feature.height) return measureParam(parameters, feature.height) + (feature.z ? Number(parameters[feature.z]) || 0 : 0);
	return parameters.thickness;
}

function threadCount(value: unknown): number {
	if (value === undefined) return 1;
	const count = Math.round(Number(value));
	if (!(count >= 1 && count <= 4)) throw new RebuildError('A thread can have 1 to 4 starts');
	return count;
}

function checkThread(radius: number | undefined, height: number | undefined, pitch: number | undefined, depth: number | undefined, starts: number | undefined): void {
	const count = starts && starts > 1 ? starts : 1;
	if (!(radius !== undefined && radius >= 0.4)) throw new RebuildError('A thread needs a radius of at least 0.4 mm');
	if (!(pitch !== undefined && pitch >= 0.2 && pitch <= radius)) throw new RebuildError('Pitch has to be between 0.2 mm and the radius');
	if (count <= 1) {
		if (!(height !== undefined && height >= pitch * 2)) throw new RebuildError('A thread has to be at least two pitches long');
	} else if (!(height !== undefined && height >= pitch * (count + 1))) throw new RebuildError('A multi-start thread needs a longer screw');
	if (!(depth !== undefined && depth >= 0.08 && depth <= radius * 0.45)) throw new RebuildError('Cut depth has to stay under half the radius');
}

/** A stored Y radius, or the matching X radius when it is missing or not positive. */
function positiveOr(parameters: Parameters, key: string, fallback: number | undefined): number | undefined {

	const value = Number(parameters[key]);

	if (parameters[key] === undefined || !Number.isFinite(value) || value <= 0) return fallback;

	return value;
}

function coneSize(parameters: Parameters, key: string | undefined, fallback: number, label: string): number {
	if (!key || parameters[key] === undefined) return fallback;
	const value = Number(parameters[key]);
	if (!Number.isFinite(value) || value < 0) throw new RebuildError(`${label} has to be zero or more`);
	return value;
}

function measureParam(parameters: Parameters, name: string): number {
	const value = Number(parameters[name]);
	if (!Number.isFinite(value) || value <= 0) throw new RebuildError(`${name} has to be a positive number`);
	return value;
}

/** One picked edge, with the second size when that edge is not uniform. */
function trimPick(pick: EdgePick, parameters: Parameters): EdgeStep {
	const row: EdgeStep = { id: pick.id, at: pick.at, along: pick.along, amount: measureParam(parameters, pick.amount), key: pick.amount };
	if ((pick.mode !== 'edge' && pick.mode !== 'side') || !pick.amount2) return row;
	row.mode = pick.mode;
	row.amount2 = measureParam(parameters, pick.amount2);
	row.key2 = pick.amount2;
	if (pick.flip) row.flip = true;
	return row;
}

function circleInside(loop: { x: number; y: number }[], circle: { x: number; y: number; radius: number }): boolean {
	for (let step = 0; step < 24; step++) {
		const angle = (Math.PI * 2 * step) / 24;
		const x = circle.x + Math.cos(angle) * (circle.radius + 0.05);
		const y = circle.y + Math.sin(angle) * (circle.radius + 0.05);
		if (!pointInPolygon(x, y, loop)) return false;
	}
	return true;
}

function pointInPolygon(x: number, y: number, loop: { x: number; y: number }[]): boolean {
	let inside = false;
	for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
		const a = loop[i];
		const b = loop[j];
		const crosses = a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y || 1e-12) + a.x;
		if (crosses) inside = !inside;
	}
	return inside;
}

function readParameters(document: CadDocument): Parameters {
	const parameters: Parameters = { ...document.parameters };
	const used = referencedParameters(document);
	for (const name of ['width', 'depth', 'thickness', 'hole', 'fillet', 'rib', 'chamfer', 'spacing'] as const) {
		if (!used.has(name)) continue;
		const value = Number(parameters[name]);
		if (!Number.isFinite(value) || value <= 0) throw new RebuildError(`${name} has to be a positive number`);
		parameters[name] = value;
	}
	if (used.has('hole') && used.has('width') && used.has('depth') && (parameters.hole >= parameters.width || parameters.hole >= parameters.depth)) {
		throw new RebuildError('Hole has to be smaller than the plate');
	}
	return parameters;
}

function referencedParameters(document: CadDocument): Set<string> {
	const names = new Set<string>();
	for (const feature of document.features) {
		if (feature.type === 'sketch') {
			for (const constraint of feature.constraints) {
				if (constraint.type === 'distance' && typeof constraint.value === 'string') names.add(constraint.value);
			}
		}
		if (feature.type === 'extrude' || feature.type === 'chamfer' || feature.type === 'loft') names.add(feature.distance);
		if (feature.type === 'fillet') names.add(feature.radius);
		if (feature.type === 'shell') names.add(feature.wall);
		if (feature.type === 'sweep' && feature.radius) names.add(feature.radius);
		if (feature.type === 'fillet' || feature.type === 'chamfer') for (const pick of feature.edges || []) {
			names.add(pick.amount);
			if (pick.amount2) names.add(pick.amount2);
		}
		if (feature.type === 'pattern') names.add(feature.spacing);
	}
	return names;
}

function requireRecipe(id: string, known: Set<string>, kind: string) {
	if (/^Face\d+$/i.test(id) || /^Edge\d+$/i.test(id)) {
		throw new RebuildError(`${id} is a kernel index. References name the feature that made them`);
	}
	if (!known.has(id)) throw new RebuildError(`Cannot resolve ${kind} ${id}`);
}

export function sliceMesh(mesh: Mesh, z: number): number[][][] {
	const segments: number[][][] = [];
	const { positions, indices } = mesh;
	for (let i = 0; i < indices.length; i += 3) {
		const points = [0, 1, 2].map((offset) => {
			const index = indices[i + offset] * 3;
			return [positions[index], positions[index + 1], positions[index + 2]];
		});
		const hits: number[][] = [];
		for (let edge = 0; edge < 3; edge++) {
			const start = points[edge];
			const end = points[(edge + 1) % 3];
			const aboveStart = start[2] - z;
			const aboveEnd = end[2] - z;
			if (aboveStart === 0 && aboveEnd === 0) continue;
			if (aboveStart === 0) hits.push(start);
			else if (aboveEnd === 0) hits.push(end);
			else if (aboveStart * aboveEnd < 0) {
				const t = aboveStart / (aboveStart - aboveEnd);
				hits.push([start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t, z]);
			}
		}
		if (hits.length >= 2 && distance(hits[0], hits[1]) > 1e-6) segments.push([hits[0], hits[1]]);
	}
	return stitch(segments);
}

function distance(a: number[], b: number[]): number {
	return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function pointKey(point: number[]): string {
	return `${point[0].toFixed(5)},${point[1].toFixed(5)}`;
}

function stitch(segments: number[][][]): number[][][] {
	const unused = segments.map((segment) => [segment[0], segment[1]]);
	const loops: number[][][] = [];
	while (unused.length) {
		const first = unused.shift();
		if (!first) break;
		const loop = [first[0], first[1]];
		let guard = 0;
		while (guard++ < 10000) {
			const end = loop[loop.length - 1];
			if (pointKey(end) === pointKey(loop[0]) && loop.length > 2) break;
			const index = unused.findIndex((segment) => pointKey(segment[0]) === pointKey(end) || pointKey(segment[1]) === pointKey(end));
			if (index < 0) break;
			const segment = unused.splice(index, 1)[0];
			loop.push(pointKey(segment[0]) === pointKey(end) ? segment[1] : segment[0]);
		}
		if (loop.length > 3) loops.push(loop.map((point) => [point[0], point[1]]));
	}
	return loops;
}

export function meshToStl(name: string, mesh: Mesh): string {
	const solid = name.replace(/[^A-Za-z0-9_-]/g, '') || 'plate';
	const lines = [`solid ${solid}`];
	const { positions, indices } = mesh;
	for (let i = 0; i < indices.length; i += 3) {
		const a = indices[i] * 3;
		const b = indices[i + 1] * 3;
		const c = indices[i + 2] * 3;
		const ux = positions[b] - positions[a];
		const uy = positions[b + 1] - positions[a + 1];
		const uz = positions[b + 2] - positions[a + 2];
		const vx = positions[c] - positions[a];
		const vy = positions[c + 1] - positions[a + 1];
		const vz = positions[c + 2] - positions[a + 2];
		let nx = uy * vz - uz * vy;
		let ny = uz * vx - ux * vz;
		let nz = ux * vy - uy * vx;
		const length = Math.hypot(nx, ny, nz) || 1;
		nx /= length;
		ny /= length;
		nz /= length;
		lines.push(`  facet normal ${nx} ${ny} ${nz}`);
		lines.push('    outer loop');
		lines.push(`      vertex ${positions[a]} ${positions[a + 1]} ${positions[a + 2]}`);
		lines.push(`      vertex ${positions[b]} ${positions[b + 1]} ${positions[b + 2]}`);
		lines.push(`      vertex ${positions[c]} ${positions[c + 1]} ${positions[c + 2]}`);
		lines.push('    endloop');
		lines.push('  endfacet');
	}
	lines.push(`endsolid ${solid}`);
	return lines.join('\n');
}
