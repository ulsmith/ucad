import { cast, measureVolume } from 'replicad';
import { placementMatrix } from '@/kernel/placementMath';
import {
	oc,
	primitiveCache,
	parts,
	shapes,
	made,
	IDLE_MS,
	MESH_JOIN,
	nowMs,
	resetTimings,
	takeTimings,
	withTimingAsync,
	resetFits,
	takeFits,
	bumpMade,
} from './geometryState';

declare const process: {
	stdout?: { write: (...args: unknown[]) => boolean };
};

import { emptyCatalog, localGC, stepHash, shapeKey, deleteShape } from './geometryShared';
import { applyStep } from './geometryStep';
import { meshOf, booleanSolid, meshResult, copySolid, compoundOf } from './geometryMesh';
import { recipeShift, sameMatrix, shiftMesh } from '@/kernel/recipeShift';

export type ToolMap = Map<any, any> & { joined?: boolean };

export function stepNames(recipe) {
	return (recipe?.steps || []).map((step) => step.name || '');
}

/** A shared solid keeps the face names of whoever built it first. Hand this body its own names. */
export function relabelMesh(mesh, from, to) {
	if (!mesh || !from || from.length !== to.length) return mesh;
	if (from.every((name, index) => name === to[index])) return mesh;
	const pairs = from
		.map((name, index) => [name, to[index]])
		.filter(([fromName, toName]) => fromName && toName && fromName !== toName);
	pairs.sort((left, right) => right[0].length - left[0].length);
	const rename = (id) => {
		if (!id) return id;
		for (const [fromName, toName] of pairs) {
			if (id === fromName || id.startsWith(`${fromName}.`)) return toName + id.slice(fromName.length);
		}
		return id;
	};
	return {
		...mesh,
		groups: (mesh.groups || []).map((group) => ({ ...group, id: rename(group.id) })),
		...(mesh.parts ? { parts: mesh.parts.map((part) => ({ ...part, id: rename(part.id) })) } : {}),
	};
}

export function recipeKey(recipe) {
	return `${MESH_JOIN}.` + recipe.steps.map(shapeKey).join('.');
}

export function userId(partId, bodyId) {
	return `${partId}\0${bodyId}`;
}

export function releaseUser(partId, bodyId) {
	const part = parts.get(partId);
	const slot = part?.bodies.get(bodyId);
	if (!slot?.key) return;
	part.bodies.delete(bodyId);
	const shape = shapes.get(slot.key);
	if (!shape) return;
	shape.users.delete(userId(partId, bodyId));
	if (shape.users.size) return;
	disposeEntry(shape);
	shapes.delete(slot.key);
}

export function disposeTail(previous, start, built) {
	const keep = new Set(built.steps.filter(Boolean));
	const seen = new Set(keep);
	for (let index = start; index < previous.steps.length; index++) deleteShape(previous.steps[index], seen);
	for (const tool of previous.tools.values()) {
		if ((tool.stepIndex ?? 0) >= start) deleteShape(tool.piece, seen);
	}
	deleteShape(previous.solid, seen);
}

export function partOf(id) {
	let part = parts.get(id);
	if (!part) {
		part = { bodies: new Map(), used: 0 };
		parts.set(id, part);
	}
	part.used = Date.now();
	return part;
}

export function disposeList(shapes) {
	const seen = new Set();
	for (const shape of shapes) deleteShape(shape, seen);
}

export function disposeEntry(entry) {
	if (!entry) return;
	const seen = new Set();
	for (const shape of entry.steps || []) deleteShape(shape, seen);
	if (entry.tools) {
		for (const tool of entry.tools.values()) {
			deleteShape(tool.piece, seen);
			for (const temp of tool.temps || []) deleteShape(temp, seen);
		}
	}
	for (const temp of entry.temps || []) deleteShape(temp, seen);
	deleteShape(entry.solid, seen);
}

export function prefixLength(previous, hashes, requested) {
	if (!previous?.catalogSnaps || !previous.tools) return 0;
	const cap = Math.min(previous.hashes.length, previous.steps.length, previous.catalogSnaps.length, hashes.length);
	let length = 0;
	while (length < cap && previous.hashes[length] === hashes[length] && previous.steps[length]) length += 1;
	if (Number.isFinite(requested)) length = Math.min(length, Math.max(0, requested));
	return length;
}

export async function runSteps(recipe, start, previous) {
	return withTimingAsync('stepsMs', async () => {
		resetFits();
		const tools: ToolMap = new Map();
		const prefixShapes = new Set();
		if (previous && start > 0) {
			for (let index = 0; index < start; index++) {
				if (previous.steps[index]) prefixShapes.add(previous.steps[index]);
			}
			for (const [name, tool] of previous.tools) {
				if ((tool.stepIndex ?? 0) < start) tools.set(name, tool);
			}
			if (previous.tools.joined) tools.joined = true;
		}
		const catalog = previous && start > 0 ? structuredClone(previous.catalogSnaps[start - 1]) : emptyCatalog();
		let solid = previous && start > 0 ? previous.steps[start - 1] : null;
		const steps = previous && start > 0 ? previous.steps.slice(0, start) : [];
		const catalogSnaps = previous && start > 0 ? previous.catalogSnaps.slice(0, start) : [];
		const created = [];
		const ran = [];
		for (let index = start; index < recipe.steps.length; index++) {
			const known = new Set(tools.keys());
			try {
				solid = await applyStep(solid, recipe.steps[index], tools, catalog);
			} catch (error) {
				disposeList(created);
				const message = error instanceof Error ? error.message : String(error);
				throw new Error(`${recipe.steps[index].name}: ${message}`, { cause: error });
			}
			for (const [name, tool] of tools) {
				if (!known.has(name) || tool.stepIndex === undefined) tool.stepIndex = index;
				if (tool.piece && !prefixShapes.has(tool.piece)) created.push(tool.piece);
			}
			if (solid && !prefixShapes.has(solid)) created.push(solid);
			steps.push(solid);
			catalogSnaps.push(structuredClone(catalog));
			ran.push(recipe.steps[index].name);
		}
		if (!solid) {
			disposeList(created);
			const last = recipe.steps[recipe.steps.length - 1];
			throw new Error(last?.op === 'intersect' ? 'Intersect needs the parts to overlap' : 'The part has no solid');
		}
		return { hashes: recipe.steps.map(stepHash), steps, solid, catalog, catalogSnaps, tools, created, ran };
	});
}

export function dropPart(partId) {
	const part = parts.get(partId);
	if (!part) return { bodies: [] };
	for (const bodyId of [...part.bodies.keys()]) releaseUser(partId, bodyId);
	parts.delete(partId);
	return { bodies: [] };
}

export function clearPrimitiveCache() {
	for (const entry of primitiveCache.values()) {
		try {
			entry.solid?.delete?.();
		} catch {
			/* Cache entry may already be gone. */
		}
	}
	primitiveCache.clear();
}

export function dropIdle(olderThan) {
	const cutoff = Number.isFinite(olderThan) ? olderThan : Date.now() - IDLE_MS;
	const dropped = [];
	for (const [id, part] of parts) {
		if (part.used <= cutoff) {
			dropPart(id);
			dropped.push(id);
		}
	}
	if (dropped.length && !parts.size) clearPrimitiveCache();
	return { bodies: [], dropped };
}

export function touchPart(partId) {
	const part = parts.get(partId);
	if (part) part.used = Date.now();
	return { bodies: [] };
}

export function heapBytes() {
	return oc.HEAP8 ? oc.HEAP8.length : 0;
}

export function cacheStats() {
	let kept = 0;
	for (const shape of shapes.values()) if (shape.users.size) kept += 1;
	return { bodies: [], heap: heapBytes(), kept, made };
}

export function placeSolid(shape, placement) {
	const matrix = placementMatrix(placement || {});
	const identity = matrix[0] === 1 && matrix[5] === 1 && matrix[10] === 1
		&& !matrix[1] && !matrix[2] && !matrix[3] && !matrix[4] && !matrix[6] && !matrix[7] && !matrix[8] && !matrix[9] && !matrix[11];
	if (identity) return shape;
	return placeMatrix(shape, matrix);
}

/** Places a solid with a row-major 3×4 matrix. */
export function placeMatrix(shape, matrix) {
	const identity = matrix[0] === 1 && matrix[5] === 1 && matrix[10] === 1
		&& !matrix[1] && !matrix[2] && !matrix[3] && !matrix[4] && !matrix[6] && !matrix[7] && !matrix[8] && !matrix[9] && !matrix[11];
	if (identity) return shape;
	const trsf = new oc.gp_Trsf_1();
	trsf.SetValues(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5], matrix[6], matrix[7], matrix[8], matrix[9], matrix[10], matrix[11]);
	const builder = new oc.BRepBuilderAPI_Transform_2(shape.wrapped, trsf, true);
	try {
		return cast(builder.Shape());
	} finally {
		builder.delete();
		trsf.delete();
	}
}

/** True when the cached solid can follow a pose-only recipe change. */
function shiftFrom(previous, recipe, named) {
	const before = named || previous?.recipe;
	if (!previous?.solid || !before) return null;
	const matrix = recipeShift(before, recipe);
	if (!matrix || sameMatrix(matrix, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0])) return null;
	return matrix;
}

/** Keep a body's own recipe, even when the solid is shared under another name. */
function keepRecipe(recipe) {
	return structuredClone(recipe);
}

export async function stepText(solid) {
	const [, cleanup] = localGC();
	try {
		return await quiet(() => solid.blobSTEP().text());
	} finally {
		cleanup();
	}
}

export function groupSteps(steps) {
	const list = steps || [];
	const claimed = new Set();
	for (const step of list) for (const id of step.inputs || []) claimed.add(id);
	const roots = list.filter((step) => step.name && !claimed.has(step.name));
	if (roots.length <= 1) return [{ id: roots[0]?.name || list[list.length - 1]?.name || '', steps: list }];
	const subtree = (id, into) => {
		if (!id || into.has(id)) return;
		into.add(id);
		const step = list.find((item) => item.name === id);
		for (const child of step?.inputs || []) subtree(child, into);
	};
	return roots.map((root) => {
		const want = new Set();
		subtree(root.name, want);
		return { id: root.name, steps: list.filter((step) => want.has(step.name)) };
	});
}

export function tagPart(mesh, id) {
	if (!mesh || !id) return mesh;
	return { ...mesh, parts: [{ id, start: 0, count: mesh.indices?.length || 0 }] };
}

/** Joins separately meshed roots into one body mesh, keeping each root's triangle range. */
export function packParts(items) {
	const positions = [];
	const indices = [];
	const groups = [];
	const parts = [];
	for (const item of items) {
		const mesh = item.mesh;
		if (!mesh?.indices?.length) continue;
		const vertex = positions.length / 3;
		const start = indices.length;
		for (const value of mesh.positions) positions.push(value);
		for (const index of mesh.indices) indices.push(index + vertex);
		for (const group of mesh.groups || []) groups.push({ id: group.id, start: group.start + start, count: group.count });
		parts.push({ id: item.id, start, count: mesh.indices.length });
	}
	return { positions, indices, groups, parts };
}

export async function buildRecipe(recipe) {
	const groups = groupSteps(recipe?.steps);
	if (groups.length > 1) {
		const made = [];
		try {
			const items = [];
			for (const group of groups) {
				const built = await runSteps({ steps: group.steps }, 0, null);
				made.push(built);
				items.push({ id: group.id, mesh: meshResult(built, { steps: group.steps }) });
			}
			const mesh = packParts(items);
			const copies = made.map((item) => copySolid(item.solid));
			let compound = null;
			try {
				compound = compoundOf(copies);
				const step = await stepText(compound);
				return { ...mesh, step };
			} finally {
				disposeList([compound, ...copies]);
			}
		} finally {
			for (const built of made) disposeEntry(built);
		}
	}
	const built = await runSteps(recipe, 0, null);
	try {
		const mesh = tagPart(meshResult(built, recipe), groups[0].id);
		const step = await stepText(built.solid);
		return { ...mesh, step };
	} finally {
		disposeEntry(built);
	}
}

export async function buildBodiesMessage(message) {
	const made = [];
	const extra = [];
	try {
		const entries = [];
		for (const recipe of message.recipes) {
			const groups = groupSteps(recipe.steps);
			const built = [];
			for (const group of groups) built.push({ id: group.id, steps: group.steps, built: await runSteps({ steps: group.steps }, 0, null) });
			for (const item of built) made.push(item.built);
			entries.push(built);
		}
		const bodies = entries.map((entry) => {
			if (message.meshBodies === false) return { positions: [], indices: [], groups: [] };
			if (entry.length === 1) return tagPart(meshResult(entry[0].built, { steps: entry[0].steps }), entry[0].id);
			return packParts(entry.map((item) => ({ id: item.id, mesh: meshResult(item.built, { steps: item.steps }) })));
		});
		const recipeSolids = entries.map((entry) => {
			if (entry.length === 1) return entry[0].built.solid;
			const copies = entry.map((item) => copySolid(item.built.solid));
			extra.push(...copies);
			const compound = compoundOf(copies);
			extra.push(compound);
			return compound;
		});
		if (!message.fuse && !message.cut) {
			let step = '';
			if (message.step && recipeSolids.length === 1) step = await stepText(recipeSolids[0]);
			return { bodies, step };
		}
		const placed = recipeSolids.map((solid, index) => placeSolid(solid, message.placements?.[index]));
		for (let index = 0; index < placed.length; index++) {
			if (placed[index] !== recipeSolids[index]) extra.push(placed[index]);
		}
		let shape = placed[0];
		const op = message.cut ? 'cut' : 'fuse';
		for (let index = 1; index < placed.length; index++) {
			const next = booleanSolid(op, shape, placed[index]);
			if (!recipeSolids.includes(shape) && shape !== placed[0]) extra.push(shape);
			shape = next;
		}
		if (!recipeSolids.includes(shape)) extra.push(shape);
		const fusedMesh = meshOf(shape, emptyCatalog());
		let step = '';
		if (message.step) step = await stepText(shape);
		let volume = 0;
		try {
			volume = measureVolume(shape);
		} catch {
			volume = 0;
		}
		return { bodies, step, fused: { ...fusedMesh, step, volume } };
	} finally {
		for (const built of made) disposeEntry(built);
		disposeList(extra);
	}
}

export async function buildRooted(message, groups) {
	const part = partOf(message.part);
	const key = recipeKey(message.recipe);
	const slot = part.bodies.get(message.body);
	const existing = shapes.get(key);
	if (existing?.solid && slot?.key === key) {
		part.used = Date.now();
		let step = '';
		if (message.step) step = await stepText(existing.solid);
		const mesh = relabelMesh(existing.mesh, existing.names, stepNames(message.recipe));
		if (slot) slot.recipe = keepRecipe(message.recipe);
		return { bodies: [mesh], step, asked: [], ran: [], fromStep: message.recipe.steps.length, heap: heapBytes(), reused: true, fitted: existing.fitted || [] };
	}
	const meshes = [];
	const solids = [];
	const asked = [];
	const ran = [];
	const fitted = [];
	for (const group of groups) {
		const recipe = { steps: group.steps };
		const built = await buildCached({ part: message.part, body: `${message.body}#${group.id}`, recipe, fromStep: group.steps.length, step: false });
		const shape = shapes.get(recipeKey(recipe));
		if (!shape?.solid) throw new Error('The part has no solid');
		solids.push(shape.solid);
		meshes.push({ id: group.id, mesh: built.bodies[0] });
		asked.push(...(built.asked || []));
		ran.push(...(built.ran || []));
		fitted.push(...(built.fitted || []));
	}
	const mesh = packParts(meshes);
	if (!mesh.indices?.length) throw new Error('The part has no solid');
	if (slot?.key && slot.key !== key) releaseUser(message.part, message.body);
	const copies = solids.map((solid) => copySolid(solid));
	const compound = compoundOf(copies);
	const id = userId(message.part, message.body);
	const previous = shapes.get(key);
	if (previous) {
		previous.users.delete(id);
		if (!previous.users.size) {
			disposeEntry(previous);
			shapes.delete(key);
		}
	}
	shapes.set(key, {
		hashes: message.recipe.steps.map(stepHash),
		names: stepNames(message.recipe),
		steps: [],
		solid: compound,
		catalog: emptyCatalog(),
		catalogSnaps: [],
		tools: new Map(),
		mesh,
		users: new Set([id]),
		temps: copies,
		fitted,
		recipe: keepRecipe(message.recipe),
	});
	part.bodies.set(message.body, { key, hashes: message.recipe.steps.map(stepHash), recipe: keepRecipe(message.recipe) });
	part.used = Date.now();
	let step = '';
	if (message.step) step = await stepText(compound);
	return { bodies: [mesh], step, asked, ran, fromStep: 0, heap: heapBytes(), fitted };
}

export async function buildCached(message) {
	resetTimings();
	const started = nowMs();
	const part = partOf(message.part);
	const recipe = message.recipe;
	if (!recipe?.steps?.length) throw new Error('The part has no solid');
	const groups = groupSteps(recipe.steps);
	if (groups.length > 1) {
		const rooted = await buildRooted(message, groups);
		return { ...rooted, timings: takeTimings(started) };
	}
	const key = recipeKey(recipe);
	const id = userId(message.part, message.body);
	const current = part.bodies.get(message.body);
	const shared = shapes.get(key);
	if (shared && current?.key === key) {
		part.used = Date.now();
		let step = '';
		if (message.step) step = await stepText(shared.solid);
		const mesh = relabelMesh(shared.mesh, shared.names, stepNames(recipe));
		if (current) current.recipe = keepRecipe(recipe);
		return { bodies: [mesh], step, asked: [message.body], ran: [], fromStep: recipe.steps.length, heap: heapBytes(), reused: true, timings: takeTimings(started), fitted: shared.fitted || [] };
	}
	if (shared) {
		if (current?.key) releaseUser(message.part, message.body);
		shared.users.add(id);
		const mesh = relabelMesh(shared.mesh, shared.names, stepNames(recipe));
		part.bodies.set(message.body, { key, hashes: shared.hashes, mesh, recipe: keepRecipe(recipe) });
		part.used = Date.now();
		let step = '';
		if (message.step) step = await stepText(shared.solid);
		return { bodies: [mesh], step, asked: [message.body], ran: [], fromStep: recipe.steps.length, heap: heapBytes(), reused: true, timings: takeTimings(started), fitted: shared.fitted || [] };
	}
	const previous = current?.key ? shapes.get(current.key) : null;
	const shifted = shiftFrom(previous, recipe, current?.recipe);
	if (shifted && previous?.solid) {
		const solid = placeMatrix(copySolid(previous.solid), shifted);
		const mesh = shiftMesh(relabelMesh(current?.mesh || previous.mesh, previous.names, stepNames(recipe)), shifted);
		const fitted = previous.fitted || [];
		if (current?.key) releaseUser(message.part, message.body);
		shapes.set(key, {
			hashes: recipe.steps.map(stepHash),
			names: stepNames(recipe),
			steps: [],
			solid,
			catalog: emptyCatalog(),
			catalogSnaps: [],
			tools: new Map(),
			mesh,
			users: new Set([id]),
			fitted,
			recipe: keepRecipe(recipe),
		});
		part.bodies.set(message.body, { key, hashes: recipe.steps.map(stepHash), mesh, recipe: keepRecipe(recipe) });
		part.used = Date.now();
		let step = '';
		if (message.step) step = await stepText(solid);
		return { bodies: [mesh], step, asked: [message.body], ran: [], fromStep: recipe.steps.length, heap: heapBytes(), reused: true, timings: takeTimings(started), fitted };
	}
	const sole = !!(previous && previous.users.size === 1 && previous.users.has(id));
	const start = sole && String(current?.key || '').startsWith(`${MESH_JOIN}.`) ? prefixLength(previous, recipe.steps.map(stepHash), message.fromStep) : 0;
	bumpMade();
	const built = await runSteps(recipe, start, start > 0 ? previous : null);
	try {
		const mesh = tagPart(meshResult(built, recipe), groups[0].id);
		if (!mesh.indices?.length) {
			const last = recipe.steps[recipe.steps.length - 1];
			throw new Error(last?.op === 'intersect' ? 'Intersect needs the parts to overlap' : 'The part has no solid');
		}
		let step = '';
		if (message.step) step = await stepText(built.solid);
		if (sole) {
			disposeTail(previous, start, built);
			shapes.delete(current.key);
			part.bodies.delete(message.body);
		} else if (current?.key) releaseUser(message.part, message.body);
		const fitted = takeFits();
		shapes.set(key, {
			hashes: built.hashes,
			names: stepNames(recipe),
			steps: built.steps,
			solid: built.solid,
			catalog: built.catalog,
			catalogSnaps: built.catalogSnaps,
			tools: built.tools,
			mesh,
			users: new Set([id]),
			fitted,
			recipe: keepRecipe(recipe),
		});
		part.bodies.set(message.body, { key, hashes: built.hashes, mesh, recipe: keepRecipe(recipe) });
		return { bodies: [mesh], step, asked: [message.body], ran: built.ran, fromStep: start, heap: heapBytes(), timings: takeTimings(started), fitted };
	} catch (error) {
		disposeList(built.created);
		if (error instanceof Error) throw error;
		throw new Error('Open CASCADE could not build that solid', { cause: error });
	}
}

export function meshCached(message) {
	const part = parts.get(message.part);
	const slot = part?.bodies.get(message.body);
	const shape = slot?.key ? shapes.get(slot.key) : null;
	if (!shape?.solid) throw new Error('That body is not cached');
	part.used = Date.now();
	return { bodies: [slot.mesh || shape.mesh], asked: [] };
}

export async function solidsFor(message) {
	const part = partOf(message.part);
	const solids = [];
	const asked = [];
	for (const item of message.bodies || []) {
		const key = recipeKey(item.recipe);
		const shared = shapes.get(key);
		if (shared?.solid) {
			const slot = part.bodies.get(item.id);
			if (slot?.key && slot.key !== key) releaseUser(message.part, item.id);
			shared.users.add(userId(message.part, item.id));
			part.bodies.set(item.id, { key, hashes: shared.hashes, recipe: keepRecipe(item.recipe) });
			solids.push(shared.solid);
			continue;
		}
		await buildCached({ part: message.part, body: item.id, recipe: item.recipe, step: false });
		const shape = shapes.get(key);
		if (!shape?.solid) throw new Error('The part has no solid');
		solids.push(shape.solid);
		asked.push(item.id);
	}
	if (!solids.length) throw new Error('The part has no solid');
	return { solids, asked };
}

export async function fuseCached(message) {
	const { solids, asked } = await solidsFor(message);
	const extra = [];
	const placed = solids.map((solid, index) => placeSolid(solid, message.placements?.[index]));
	for (let index = 0; index < placed.length; index++) {
		if (placed[index] !== solids[index]) extra.push(placed[index]);
	}
	let shape = placed[0];
	const op = message.cut ? 'cut' : 'fuse';
	for (let index = 1; index < placed.length; index++) {
		const next = booleanSolid(op, shape, placed[index]);
		if (!solids.includes(shape) && shape !== placed[0]) extra.push(shape);
		shape = next;
	}
	try {
		const fusedMesh = meshOf(shape, emptyCatalog());
		let step = '';
		if (message.step !== false) step = await stepText(shape);
		let volume = 0;
		try {
			volume = measureVolume(shape);
		} catch {
			volume = 0;
		}
		return { bodies: [], step, asked, fused: { ...fusedMesh, step, volume } };
	} finally {
		if (!solids.includes(shape)) extra.push(shape);
		disposeList(extra);
	}
}

export async function compoundCached(message) {
	const { solids, asked } = await solidsFor(message);
	const copies = [];
	let compound = null;
	try {
		for (let index = 0; index < solids.length; index++) copies.push(copySolid(solids[index], message.placements?.[index]));
		compound = compoundOf(copies);
		const step = await stepText(compound);
		return { bodies: [], step, asked, solids: solids.length };
	} finally {
		disposeList([compound, ...copies]);
	}
}

export async function quiet(run) {
	// Node prints the STEP report on stdout. The browser worker drops it in geometry.ts.
	const write = typeof process !== 'undefined' && process.stdout ? process.stdout.write : null;
	if (!write) return run();
	process.stdout.write = () => true;
	try {
		return await run();
	} finally {
		process.stdout.write = write;
	}
}

export async function handleGeometry(message) {
	if (message.type === 'build') return buildCached(message);
	if (message.type === 'mesh') return meshCached(message);
	if (message.type === 'fuse') return fuseCached(message);
	if (message.type === 'compound') return compoundCached(message);
	if (message.type === 'drop') return dropPart(message.part);
	if (message.type === 'idle') return dropIdle(message.olderThan);
	if (message.type === 'touch') return touchPart(message.part);
	if (message.type === 'stats') return cacheStats();
	if (message.recipes) return buildBodiesMessage(message);
	return buildRecipe(message.recipe);
}
