import {
	Body,
	CadDocument,
	Feature,
	Instance,
	Mesh,
	MeshGroup,
	Parameters,
	SketchFeature,
	SketchFrame,
} from '@/types/model';
import { affectedFeatures, earlierFeatures, isPrimitive } from '@/kernel/Graph';
import {
	buildBodies,
	buildBody,
	compoundBodies,
	formatGeometryTimings,
	fuseBodies,
	geometryTimings,
	resetGeometryAsked,
	SolidRecipe,
} from '@/kernel/Geometry';
import {
	anchorCorners,
	centerPrisms,
	coneEnds,
	crossBodyDiff,
	ensureBodies,
	loosenFusedGroups,
	recordMerges,
	refreshApartMeshes,
	refreshFaceLabels,
	separateLooseSolids,
	treeModel,
} from '@/kernel/Migrate';
import { carryGroupPoses } from '@/kernel/compoundMove';
import { roundMeasure } from '@/kernel/measure';
import { RebuildError } from '@/kernel/RebuildError';
import { withDependents } from '@/kernel/Part';
import { ensureSketch, solveSketch } from '@/kernel/Sketch';
import { solveSolids } from '@/kernel/Tie';
import { RIB_WALL, LOFT_TOP, namedFrame, sketchFrame } from './plateShared';
import { compile, hookPath, rectangleLoop } from './plateCompile';
import { sliceMesh } from './plateMesh';
import { copyKept } from './meshCopy';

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

export let lastHits: string[] = [];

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
			const built = await buildBody(solved.id, body.id, compiled.recipe, fromStep, false);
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

export function partFromInstance(instance: Instance): CadDocument {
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

/** The compiled recipe and reuse point the save will use for one body. */
export function bodyRecipe(document: CadDocument, bodyId: string): { id: string; recipe: SolidRecipe; fromStep: number } | null {
	const solved = prepare(copyKept(document));
	const planned = solved.bodies.map((item) => {
		const compiled = compile(bodyDocument(solved, item), solved.parameters, solved, item.placement);
		return { body: item, compiled, stepHashes: compiled.recipe.steps.map((entry) => recipeHash(entry)) };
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
	const item = planned.find((entry) => entry.body.id === bodyId);
	if (!item?.compiled.recipe.steps.length) return null;
	const names = item.compiled.recipe.steps.map((entry) => entry.name);
	const previousHashes = item.body.stepHashes || [];
	let fromStep = 0;
	while (fromStep < previousHashes.length && fromStep < item.stepHashes.length && previousHashes[fromStep] === item.stepHashes[fromStep]) fromStep += 1;
	const earliest = names.findIndex((name) => affected.has(name));
	if (earliest >= 0) fromStep = Math.min(fromStep, earliest);
	return { id: solved.id, recipe: item.compiled.recipe, fromStep };
}

export function prepare(document: CadDocument, drive: string[] = [], settle = false): CadDocument {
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

export async function fusePrepared(document: CadDocument): Promise<{ mesh: Mesh; step: string; volume: number }> {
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

export function fusionPlan(document: CadDocument, parameters: Parameters): { bodies: { id: string; recipe: SolidRecipe }[]; placements: Body['placement'][]; cut: boolean } {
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

export function bodyDocument(document: CadDocument, body: Body): CadDocument {
	const features = builtIds(document, body).map((id) => document.features.find((feature) => feature.id === id)).filter((feature): feature is Feature => !!feature);
	return { ...document, features };
}

/** History that still builds: up to the rollback, without a muted step or a step whose input was left out. */
export function builtIds(document: CadDocument, body: Body): string[] {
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

export function recipeHash(value: unknown): string {
	const text = JSON.stringify(value);
	let hash = 0x811c9dc5;
	for (let index = 0; index < text.length; index++) {
		hash ^= text.charCodeAt(index);
		hash = Math.imul(hash, 0x01000193);
	}
	return (hash >>> 0).toString(16);
}

export function packMeshes(meshes: Mesh[]): Mesh {
	const positions: number[] = [];
	const indices: number[] = [];
	const groups: MeshGroup[] = [];
	for (const mesh of meshes) {
		const vertexOffset = positions.length / 3;
		const indexOffset = indices.length;
		for (const value of mesh.positions) positions.push(value);
		for (const index of mesh.indices) indices.push(index + vertexOffset);
		for (const group of mesh.groups || []) groups.push({ id: group.id, start: group.start + indexOffset, count: group.count });
	}
	return { positions, indices, groups };
}

export function sectionBodies(document: CadDocument, parameters: Parameters): { z: number; loops: number[][][] } {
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

export function loftSpan(bottom: SketchFeature, top: SketchFeature, parameters: Parameters): { height: number; frames: [SketchFrame, SketchFrame] } | null {
	const low = sketchFrame(bottom, parameters) || namedFrame(bottom.plane);
	const high = sketchFrame(top, parameters) || namedFrame(top.plane);
	const gap = sub(high.origin, low.origin);
	const height = dot(gap, unit(low.normal));
	const coplanar = dot(unit(low.normal), unit(high.normal)) > 0.9999 && Math.abs(height) < 0.01;
	if (coplanar) return null;
	return { height: Math.abs(height) || Math.hypot(gap[0], gap[1], gap[2]), frames: [low, high] };
}

export function unit(vector: number[]): number[] {
	const length = Math.hypot(vector[0] || 0, vector[1] || 0, vector[2] || 0) || 1;
	return [vector[0] / length, vector[1] / length, vector[2] / length];
}

export function dot(a: number[], b: number[]): number {
	return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function sub(a: number[], b: number[]): number[] {
	return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function layoutSweep(document: CadDocument, parameters: Parameters) {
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

export function layoutLoft(document: CadDocument, parameters: Parameters) {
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

export function layoutRib(document: CadDocument, parameters: Parameters) {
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

export function featureTop(feature: Feature, parameters: Parameters): number {
	if (feature.type === 'extrude' || feature.type === 'loft') return Number(parameters[feature.distance]) || 0;
	if (!isPrimitive(feature)) return 0;
	const lift = feature.z ? Number(parameters[feature.z]) || 0 : 0;
	if (feature.type === 'sphere') return lift + (Number(parameters[feature.radius || '']) || 0) * 2;
	if (feature.type === 'torus') return lift + (Number(parameters[feature.inner || '']) || 0) * 2;
	return lift + (Number(parameters[feature.height || '']) || 0);
}

export function readParameters(document: CadDocument): Parameters {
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

export function referencedParameters(document: CadDocument): Set<string> {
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
