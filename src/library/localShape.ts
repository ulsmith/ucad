import { Body, CadDocument, Feature, MeshData } from '@/types/document';
import { absorbBodyPlacement } from '@/kernel/compoundMove';
import { applyMatrix, poseDelta, shiftMesh } from '@/kernel/recipeShift';
import { bodyFolder as folderOf, eyeLocked, eyeOf, nodeHidden, partTree, viewOf } from '@/kernel/partTree';
import { closedFeatureIds } from '@/kernel/carry';

const shapeDefaults: Record<string, Record<string, number>> = {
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

export function isDroppedShape(command: string): boolean {
	return Object.prototype.hasOwnProperty.call(shapeDefaults, command);
}

/** A solid that can be dragged on its own: a dropped primitive, or a modify solid. */
export function isMovableSolid(type: string): boolean {
	return isDroppedShape(type) || type === 'extrude' || type === 'sheet' || type === 'import' || type === 'loft' || type === 'revolve' || type === 'sweep' || type === 'diff' || type === 'intersect';
}

function isResultSolid(type: string): boolean {
	return type === 'fillet' || type === 'chamfer' || type === 'shell' || type === 'slice' || type === 'diff' || type === 'intersect' || type === 'merge' || type === 'loft' || type === 'revolve' || type === 'sweep';
}

/** A part Merge, Diff, or Intersect can use: a dropped solid, or the result sitting on one. */
export function isCombinable(type: string): boolean {
	return isDroppedShape(type) || type === 'extrude' || type === 'sheet' || type === 'import' || isResultSolid(type);
}

/** The solid a combine uses. A round, chamfer, shell, or slice stands in for the part it changed. */
export function combineId(features: Feature[], id: string): string {
	const feature = features.find((item) => item.id === id);
	if (!feature) return '';
	let current = feature.id;
	if (feature.type !== 'fillet' && feature.type !== 'chamfer' && feature.type !== 'shell' && feature.type !== 'slice') {
		const trim = features.find((item) => (item.type === 'fillet' || item.type === 'chamfer' || item.type === 'shell') && String(item.type === 'shell' ? item.face : item.edge || '').split('.')[0] === id);
		if (trim) current = trim.id;
		else if (!isCombinable(feature.type)) return '';
	}
	const seen = new Set<string>();
	let moved = true;
	while (moved) {
		moved = false;
		for (const item of features) {
			if (item.type !== 'slice' || item.target !== current || seen.has(item.id)) continue;
			seen.add(item.id);
			current = item.id;
			moved = true;
		}
	}
	return current;
}

/** How many movable solids share this feature's body. */
export function solidMates(document: CadDocument, featureId: string): number {
	const body = document.bodies?.find((item) => item.features.includes(featureId));
	if (!body) return 0;
	return body.features.filter((id) => isMovableSolid(document.features.find((item) => item.id === id)?.type || '')).length;
}

type GhostPose = { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number };

/** Triangles of one solid, shifted back to where it sat before its own move. */
export function featureGhost(mesh: MeshData | null | undefined, featureId: string, pose: GhostPose): MeshData | null {
	return groupGhost(mesh, [featureId], pose);
}

/** Triangles of several solids, shifted back by one shared move. A merge has no triangles of its own. */
export function groupGhost(mesh: MeshData | null | undefined, featureIds: string[], pose: GhostPose): MeshData | null {
	if (!mesh?.indices?.length || !mesh.positions?.length || !featureIds.length) return null;
	const wanted = new Set(featureIds);
	const groups = (mesh.groups || []).filter((group) => wanted.has(String(group.id || '').split('.')[0]));
	if (!groups.length) return null;
	const source: number[] = [];
	for (const group of groups) {
		for (let index = group.start; index < group.start + group.count; index++) source.push(Number(mesh.indices[index]));
	}
	const map = new Map<number, number>();
	const positions: number[] = [];
	const indices: number[] = [];
	for (const vertex of source) {
		let slot = map.get(vertex);
		if (slot === undefined) {
			slot = positions.length / 3;
			map.set(vertex, slot);
			const point = unpose(Number(mesh.positions[vertex * 3]), Number(mesh.positions[vertex * 3 + 1]), Number(mesh.positions[vertex * 3 + 2]), pose);
			positions.push(point[0], point[1], point[2]);
		}
		indices.push(slot);
	}
	const name = featureIds[0] || 'group';
	return { positions, indices, groups: [{ id: `${name}.body`, start: 0, count: indices.length }] };
}

function spin(a: number, b: number, degrees: number): [number, number] {
	const radians = (degrees * Math.PI) / 180;
	const c = Math.cos(radians);
	const s = Math.sin(radians);
	return [a * c - b * s, a * s + b * c];
}

function unpose(x: number, y: number, z: number, pose: GhostPose): [number, number, number] {
	let px = x - (pose.x || 0);
	let py = y - (pose.y || 0);
	let pz = z - (pose.z || 0);
	if (pose.rz) [px, py] = spin(px, py, -pose.rz);
	if (pose.ry) {
		const [nz, nx] = spin(pz, px, -pose.ry);
		pz = nz;
		px = nx;
	}
	if (pose.rx) [py, pz] = spin(py, pz, -pose.rx);
	return [px, py, pz];
}

/** Rigid matrix from one pose to the next. */
export function poseShift(from: GhostPose, to: GhostPose): number[] {
	return poseDelta(from, to);
}

/** Moves the named solids by a rigid matrix and leaves the rest of the mesh. */
export function shiftPlacedMesh(mesh: MeshData | null | undefined, featureIds: string[], matrix: number[]): MeshData | null {
	if (!mesh?.indices?.length || !mesh.positions?.length || !featureIds.length) return mesh || null;
	const wanted = new Set(featureIds);
	const groups = (mesh.groups || []).filter((group) => wanted.has(String(group.id || '').split('.')[0]));
	const parts = (mesh.parts || []).filter((part) => wanted.has(part.id));
	if (!groups.length && !parts.length) {
		const names = new Set((mesh.groups || []).map((group) => String(group.id || '').split('.')[0]).filter(Boolean));
		if ([...names].some((name) => !wanted.has(name))) return mesh;
		return shiftMesh(mesh, matrix) as MeshData;
	}
	const moved = new Set<number>();
	const take = (start: number, count: number) => {
		const end = Math.min(start + count, mesh.indices.length);
		for (let index = Math.max(0, start); index < end; index++) moved.add(Number(mesh.indices[index]));
	};
	for (const group of groups) take(group.start, group.count);
	for (const part of parts) take(part.start, part.count);
	const positions = mesh.positions.slice();
	for (const vertex of moved) {
		const point = applyMatrix(matrix, [positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]]);
		positions[vertex * 3] = point[0];
		positions[vertex * 3 + 1] = point[1];
		positions[vertex * 3 + 2] = point[2];
	}
	return { ...mesh, positions };
}

function isCompound(feature: Feature | undefined): boolean {
	return !!feature && (feature.type === 'diff' || feature.type === 'intersect' || feature.type === 'merge');
}

function listedTools(feature: Feature): string[] {
	const extra = (feature.tools || []).filter((id) => id && id !== feature.tool);
	return feature.tool ? [feature.tool, ...extra] : extra;
}

function claimCompound(document: CadDocument, compound: Feature): Feature {
	const copy: Feature = { ...compound, tools: compound.tools ? [...compound.tools] : undefined };
	const index = document.features.findIndex((item) => item.id === compound.id);
	if (index >= 0) document.features[index] = copy;
	return copy;
}

function adoptTool(document: CadDocument, compound: Feature, id: string): void {
	const feature = claimCompound(document, compound);
	const tools = listedTools(feature);
	if (!tools.includes(id)) tools.push(id);
	feature.tool = tools[0];
	feature.tools = tools;
}

export function hostOf(features: Feature[], bodies: Body[], into: string): { body: Body; compound?: Feature } | undefined {
	const parentOf = featureParents(features, bodies);
	const body = bodies.find((item) => item.id === into);
	if (body) return { body };
	const feature = features.find((item) => item.id === into);
	if (!feature) return undefined;
	if (isCompound(feature)) {
		const owner = bodies.find((item) => item.features.includes(feature.id));
		return owner ? { body: owner, compound: feature } : undefined;
	}
	const seen = new Set<string>();
	let cursor = parentOf.get(feature.id);
	while (cursor && !seen.has(cursor)) {
		seen.add(cursor);
		const parent = features.find((item) => item.id === cursor);
		if (isCompound(parent)) {
			const owner = bodies.find((item) => item.features.includes(parent.id)) || bodies.find((item) => item.features.includes(feature.id));
			return owner ? { body: owner, compound: parent } : undefined;
		}
		cursor = parentOf.get(cursor);
	}
	const owner = bodies.find((item) => item.features.includes(feature.id));
	return owner ? { body: owner } : undefined;
}

function heldBy(features: Feature[], bodies: Body[], ancestor: string, id: string): boolean {
	const parentOf = featureParents(features, bodies);
	const seen = new Set<string>();
	let cursor = id;
	while (cursor && !seen.has(cursor)) {
		seen.add(cursor);
		if (cursor === ancestor) return true;
		cursor = parentOf.get(cursor) || '';
	}
	return false;
}

export function hostId(features: Feature[], bodies: Body[], into: string): string {
	const host = hostOf(features, bodies, into);
	if (!host) return '';
	return host.compound?.id || host.body.id;
}

export function shiftChanges(features: Feature[], bodies: Body[], featureId: string, into: string): boolean {
	const host = hostOf(features, bodies, into);
	const body = bodies.find((item) => item.features.includes(featureId));
	if (!host || !body) return false;
	if (host.compound) {
		if (featureId === host.compound.id || heldBy(features, bodies, featureId, host.compound.id)) return false;
		return featureParents(features, bodies).get(featureId) !== host.compound.id;
	}
	return body.id !== host.body.id;
}

function nextId(ids: Set<string>, prefix: string): string {
	let number = 1;
	while (ids.has(`${prefix}-${number}`)) number += 1;
	return `${prefix}-${number}`;
}

export function addShape(document: CadDocument, shape: string, into = ''): { document: CadDocument; bodyId: string; featureId: string } {
	const next: CadDocument = {
		...document,
		parameters: { ...document.parameters },
		features: [...(document.features || [])],
		bodies: (document.bodies || []).map((body) => ({ ...body, features: [...body.features] })),
	};
	const featureId = nextId(new Set(next.features.map((feature) => feature.id)), shape);
	const feature: Feature = { id: featureId, type: shape, mode: 'new' };
	for (const [field, value] of Object.entries(shapeDefaults[shape] || {})) {
		const key = `${featureId}.${field}`;
		(feature as Feature & Record<string, string>)[field] = key;
		next.parameters[key] = value;
	}
	next.features.push(feature);
	if (shape === 'cube') next.parameters[`${featureId}.anchored`] = 1;
	if (shape === 'prism' || shape === 'pyramid') next.parameters[`${featureId}.centered`] = 1;
	if (shape === 'thread') {
		next.parameters[`${featureId}.form`] = 0;
		next.parameters[`${featureId}.hand`] = 1;
		next.parameters[`${featureId}.starts`] = 1;
	}
	const host = into ? hostOf(next.features, next.bodies, into) : undefined;
	if (host?.compound) {
		feature.mode = 'tool';
		const index = host.body.features.indexOf(host.compound.id);
		host.body.features.splice(index < 0 ? host.body.features.length : index, 0, featureId);
		adoptTool(next, host.compound, featureId);
		absorbBodyPlacement(next, host.body, [featureId]);
		return { document: next, bodyId: host.body.id, featureId };
	}
	if (host) {
		host.body.features.push(featureId);
		absorbBodyPlacement(next, host.body, [featureId]);
		return { document: next, bodyId: host.body.id, featureId };
	}
	const bodyId = nextId(new Set(next.bodies.map((item) => item.id)), 'body');
	const created: Body = {
		id: bodyId,
		features: [featureId],
		placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
	};
	next.bodies = [...next.bodies, created];
	return { document: next, bodyId, featureId };
}

export function duplicateShape(document: CadDocument, featureId: string, folder = '', origin: CadDocument = document): { document: CadDocument; bodyId: string; featureId: string } | null {
	const source = origin.features.find((feature) => feature.id === featureId);
	if (!source || !isDroppedShape(source.type)) return null;
	const preview = addShape(document, source.type);
	const created = preview.document.features.find((feature) => feature.id === preview.featureId);
	if (!created) return null;
	for (const field of ['width', 'depth', 'height', 'radius', 'inner', 'sides', 'pitch'] as const) {
		const from = source[field];
		const to = created[field];
		if (from && to && origin.parameters[from] !== undefined) preview.document.parameters[to] = origin.parameters[from];
	}
	for (const field of ['x', 'y', 'z', 'rx', 'ry', 'rz'] as const) {
		const from = source[field];
		if (!from || origin.parameters[from] === undefined) continue;
		const key = `${created.id}.${field}`;
		created[field] = key;
		preview.document.parameters[key] = origin.parameters[from];
	}
	for (const suffix of ['form', 'hand', 'starts', 'px', 'py', 'pz', 'anchored', 'centered', 'oval', 'radiusY', 'innerY']) {
		const value = origin.parameters[`${source.id}.${suffix}`];
		if (value !== undefined) preview.document.parameters[`${created.id}.${suffix}`] = value;
	}
	created.name = created.id;
	if (folder) created.folder = folder;
	const sourceBody = origin.bodies?.find((body) => body.features.includes(source.id));
	const copyBody = preview.document.bodies?.find((body) => body.id === preview.bodyId);
	if (sourceBody && copyBody && (origin.id !== document.id || sourceBody.id !== copyBody.id)) {
		copyBody.placement = { ...sourceBody.placement };
		copyPivot(preview.document.parameters, sourceBody.id, copyBody.id, origin.parameters);
	}
	if (sourceBody) copyPivot(preview.document.parameters, sourceBody.id, created.id, origin.parameters);
	return preview;
}

function copyPivot(parameters: Record<string, number>, fromId: string, toId: string, from: Record<string, number> = parameters) {
	if (!fromId || !toId) return;
	if (fromId === toId && from === parameters) return;
	for (const axis of ['x', 'y', 'z']) {
		const value = from[`${fromId}.p${axis}`];
		if (value === undefined || parameters[`${toId}.p${axis}`] !== undefined) continue;
		parameters[`${toId}.p${axis}`] = value;
	}
}

export function duplicateCopied(document: CadDocument, id: string, folder = '', into = '', origin: CadDocument = document): { document: CadDocument; bodyId: string; featureId: string } | null {
	if (into) return pasteCopiedInto(document, id, into, origin);
	const feature = origin.features.find((item) => item.id === id);
	if (feature && isDroppedShape(feature.type)) return duplicateShape(document, id, folder, origin);
	const body = origin.bodies?.find((item) => item.id === id);
	const sources = copiedSources(origin, document, id, feature, body);
	if (!sources.length && !body) return null;
	const next: CadDocument = {
		...document,
		parameters: { ...document.parameters },
		features: [...document.features],
		bodies: [...(document.bodies || [])],
	};
	const idMap = cloneMap(next, origin, sources, folder, false);
	const bodyId = nextId(new Set((next.bodies || []).map((item) => item.id)), 'body');
	const owner = body || origin.bodies?.find((item) => item.features.includes(id));
	const created: Body = {
		id: bodyId,
		features: sources.flatMap((featureId) => {
			const fresh = idMap.get(featureId);
			return fresh ? [fresh] : [];
		}),
		placement: { ...(owner?.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }) },
		...(body?.mesh && origin.id === document.id ? { mesh: body.mesh } : {}),
	};
	if (body?.name) created.name = `${body.name} copy`;
	if (body?.colour) created.colour = body.colour;
	if (owner) copyPivot(next.parameters, owner.id, bodyId, origin.parameters);
	next.bodies = [...(next.bodies || []), created];
	return { document: next, bodyId, featureId: idMap.get(id) || bodyId };
}

function pasteCopiedInto(document: CadDocument, id: string, into: string, origin: CadDocument = document): { document: CadDocument; bodyId: string; featureId: string } | null {
	const host = hostOf(document.features, document.bodies || [], into);
	const target = host?.body;
	if (!target) return null;
	const feature = origin.features.find((item) => item.id === id);
	const owned = origin.bodies?.find((body) => body.id === id);
	const sources = copiedSources(origin, document, id, feature, owned);
	if (!sources.length) return null;
	const next: CadDocument = {
		...document,
		parameters: { ...document.parameters },
		features: [...document.features],
		bodies: (document.bodies || []).map((body) => ({ ...body, features: [...body.features], placement: { ...body.placement } })),
	};
	const joining = !!host.compound && !!feature && !owned && (!copiedTogether(feature) || isCompound(feature));
	const idMap = cloneMap(next, origin, sources, '', !joining, owned, feature);
	const created = sources.flatMap((featureId) => {
		const fresh = idMap.get(featureId);
		return fresh ? [fresh] : [];
	});
	const body = next.bodies?.find((item) => item.id === target.id);
	if (!body) return null;
	if (joining && host.compound) {
		const index = body.features.indexOf(host.compound.id);
		body.features.splice(index < 0 ? body.features.length : index, 0, ...created);
		let compound = host.compound;
		const rootId = feature && isCompound(feature) ? idMap.get(feature.id) || '' : '';
		for (const featureId of (rootId ? [rootId] : created)) {
			const copy = next.features.find((item) => item.id === featureId);
			if (!copy) continue;
			const solid = isDroppedShape(copy.type) || copy.type === 'extrude';
			if (solid && copy.mode) copy.mode = 'tool';
			if (!solid && !isCompound(copy)) continue;
			adoptTool(next, compound, featureId);
			compound = next.features.find((item) => item.id === compound.id) || compound;
		}
	} else body.features.push(...created);
	const sourceBody = owned || (origin.bodies || []).find((item) => item.features.includes(id));
	if (sourceBody && (origin.id !== document.id || sourceBody.id !== body.id)) for (const featureId of created) copyPivot(next.parameters, sourceBody.id, featureId, origin.parameters);
	absorbBodyPlacement(next, body);
	return { document: next, bodyId: body.id, featureId: idMap.get(id) || created[created.length - 1] || body.id };
}

function copiedSources(origin: CadDocument, target: CadDocument, id: string, feature: Feature | undefined, body: Body | undefined): string[] {
	const seeds = body ? body.features.slice() : gatheredSources(origin, feature);
	if (origin.id === target.id) return seeds;
	const owner = body || origin.bodies?.find((item) => item.features.includes(id));
	return closedFeatureIds(origin.features, seeds, owner?.features || []);
}

function cloneMap(next: CadDocument, origin: CadDocument, sources: string[], folder = '', loosen = false, owned?: Body, feature?: Feature): Map<string, string> {
	const used = new Set(next.features.map((item) => item.id));
	const idMap = new Map<string, string>();
	for (const featureId of sources) {
		const item = origin.features.find((entry) => entry.id === featureId);
		if (!item) continue;
		const fresh = nextId(used, item.type);
		used.add(fresh);
		idMap.set(item.id, fresh);
	}
	for (const featureId of sources) {
		const item = origin.features.find((entry) => entry.id === featureId);
		const fresh = item && idMap.get(item.id);
		if (!item || !fresh) continue;
		const copy: Feature = structuredClone(item);
		copy.id = fresh;
		copy.name = fresh;
		if (item.type === 'sketch') {
			for (const constraint of item.constraints || []) {
				if ((constraint.type !== 'distance' && constraint.type !== 'angle') || typeof constraint.value !== 'string') continue;
				const name = rewriteCopied(constraint.value, idMap);
				const value = origin.parameters[constraint.value];
				if (Number.isFinite(value) && next.parameters[name] === undefined) next.parameters[name] = value;
			}
		}
		retargetCopy(copy, idMap, knownIds(origin));
		if (folder) copy.folder = folder;
		else if (origin.id !== next.id) delete copy.folder;
		if (loosen && !owned && !(feature && copiedTogether(feature)) && (isDroppedShape(copy.type) || copy.type === 'extrude') && copy.mode && copy.mode !== 'new') copy.mode = 'new';
		next.features.push(copy);
	}
	copyMappedParameters(next.parameters, origin.parameters, idMap);
	return idMap;
}

function copyMappedParameters(target: Record<string, number>, source: Record<string, number>, idMap: Map<string, string>) {
	for (const [key, value] of Object.entries(source)) {
		if (!Number.isFinite(value)) continue;
		for (const [oldId, fresh] of idMap) {
			if (key !== oldId && !key.startsWith(`${oldId}.`)) continue;
			const nextKey = key === oldId ? fresh : `${fresh}${key.slice(oldId.length)}`;
			if (oldId === fresh && target[nextKey] !== undefined) continue;
			target[nextKey] = value;
		}
	}
}

/** The part the tree shows under this node. Cubes an earlier merge already owns are not part of this copy. */
function gatheredSources(document: CadDocument, feature: Feature | undefined): string[] {
	if (!feature) return [];
	const shown = partTree(document).children;
	const wanted = new Set<string>();
	const visit = (featureId: string) => {
		if (!featureId || wanted.has(featureId)) return;
		const item = document.features.find((entry) => entry.id === featureId);
		if (!item) return;
		wanted.add(featureId);
		if (isCompound(item)) {
			for (const child of shown.get(featureId) || []) visit(child);
			return;
		}
		for (const ref of linkedSources(item)) visit(ref);
	};
	visit(feature.id);
	const body = (document.bodies || []).find((entry) => entry.features.includes(feature.id));
	const inBody = (body?.features || []).filter((featureId) => wanted.has(featureId));
	const ahead = document.features.map((item) => item.id).filter((featureId) => wanted.has(featureId) && !inBody.includes(featureId));
	return [...ahead, ...inBody];
}

function copiedTogether(feature: Feature): boolean {
	return feature.type === 'diff' || feature.type === 'intersect' || feature.type === 'merge' || feature.type === 'fillet' || feature.type === 'chamfer';
}

export type CarriedCopy = {
	sourceId: string;
	roots: string[];
	features: Feature[];
	parameters: Record<string, number>;
	bodies: { id: string; name?: string; colour?: string; features: string[]; placement: Body['placement'] }[];
};

/** The rows, sizes, and bodies needed to paste this selection into a different part. */
export function carriedCopy(document: CadDocument, roots: string[]): CarriedCopy | null {
	const featureIds = new Set<string>();
	const bodyIds = new Set<string>();
	for (const id of roots) {
		const body = document.bodies?.find((item) => item.id === id);
		if (body) {
			bodyIds.add(body.id);
			for (const featureId of closedFeatureIds(document.features, body.features, body.features)) featureIds.add(featureId);
			continue;
		}
		const feature = document.features.find((item) => item.id === id);
		if (!feature) continue;
		const owner = document.bodies?.find((item) => item.features.includes(feature.id));
		if (owner) bodyIds.add(owner.id);
		const seeds = isDroppedShape(feature.type) && !copiedTogether(feature) ? [feature.id] : gatheredSources(document, feature);
		for (const featureId of closedFeatureIds(document.features, seeds, owner?.features || [])) featureIds.add(featureId);
	}
	if (!featureIds.size && !roots.some((id) => bodyIds.has(id))) return null;
	const features = document.features.filter((feature) => featureIds.has(feature.id)).map((feature) => structuredClone(feature));
	const parameters: Record<string, number> = {};
	const owned = [...featureIds, ...bodyIds];
	for (const [key, value] of Object.entries(document.parameters || {})) {
		if (!Number.isFinite(value)) continue;
		if (owned.some((id) => key === id || key.startsWith(`${id}.`))) parameters[key] = value;
	}
	for (const feature of features) {
		for (const constraint of feature.constraints || []) {
			if ((constraint.type !== 'distance' && constraint.type !== 'angle') || typeof constraint.value !== 'string') continue;
			const value = document.parameters[constraint.value];
			if (Number.isFinite(value) && parameters[constraint.value] === undefined) parameters[constraint.value] = value;
		}
	}
	const bodies = (document.bodies || []).filter((body) => bodyIds.has(body.id)).map((body) => ({
		id: body.id,
		features: [...body.features],
		placement: { x: body.placement.x, y: body.placement.y, z: body.placement.z, rx: body.placement.rx, ry: body.placement.ry, rz: body.placement.rz },
		...(body.name ? { name: body.name } : {}),
		...(body.colour ? { colour: body.colour } : {}),
	}));
	return { sourceId: document.id, roots: [...roots], features, parameters, bodies };
}

function knownIds(document: CadDocument): Set<string> {
	return new Set(document.features.map((feature) => feature.id));
}

function retargetCopy(copy: Feature, idMap: Map<string, string>, known: Set<string>): void {
	const members = isCompound(copy) ? { target: copy.target, tool: copy.tool, tools: copy.tools ? [...copy.tools] : undefined } : undefined;
	for (const key of ['width', 'depth', 'height', 'radius', 'inner', 'sides', 'pitch', 'x', 'y', 'z', 'rx', 'ry', 'rz', 'distance', 'edge', 'face', 'profile', 'feature', 'sketch', 'target', 'tool', 'spacing', 'wall', 'thickness', 'guide'] as const) {
		const value = copy[key];
		if (typeof value !== 'string') continue;
		copy[key] = rewriteCopied(value, idMap);
	}
	if (copy.sketches) copy.sketches = copy.sketches.map((value) => rewriteCopied(value, idMap));
	if (copy.tools) copy.tools = copy.tools.map((value) => rewriteCopied(value, idMap));
	if (copy.edges) copy.edges = copy.edges.map((pick) => ({ ...pick, amount: rewriteCopied(pick.amount, idMap), ...(pick.amount2 ? { amount2: rewriteCopied(pick.amount2, idMap) } : {}) }));
	if (copy.bends) {
		copy.bends = copy.bends.map((bend) => ({
			...bend,
			id: rewriteCopied(bend.id, idMap),
			at: rewriteCopied(bend.at, idMap),
			angle: rewriteCopied(bend.angle, idMap),
			radius: rewriteCopied(bend.radius, idMap),
		}));
	}
	if (copy.constraints) {
		copy.constraints = copy.constraints.map((constraint) => (constraint.type === 'distance' || constraint.type === 'angle') && typeof constraint.value === 'string'
			? { ...constraint, value: rewriteCopied(constraint.value, idMap) }
			: constraint);
	}
	if (!members) return;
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

function linkedSources(feature: Feature): string[] {
	const refs: string[] = [];
	for (const key of ['sketch', 'profile', 'feature', 'target', 'tool', 'edge'] as const) {
		const value = feature[key];
		if (typeof value === 'string') refs.push(value.split('.')[0]);
	}
	for (const value of feature.sketches || []) refs.push(value);
	for (const value of feature.tools || []) refs.push(value);
	return refs;
}

function rewriteCopied(value: string, idMap: Map<string, string>): string {
	const exact = idMap.get(value);
	if (exact) return exact;
	for (const [oldId, fresh] of idMap) {
		if (value.startsWith(`${oldId}.`)) return `${fresh}${value.slice(oldId.length)}`;
	}
	return value;
}

export function primitiveRecipe(document: CadDocument, bodyId: string): { steps: Record<string, unknown>[] } | null {
	const body = document.bodies?.find((item) => item.id === bodyId);
	if (!body?.features.length) return null;
	const steps: Record<string, unknown>[] = [];
	for (const featureId of body.features) {
		const feature = document.features.find((item) => item.id === featureId);
		if (feature?.type === 'merge') continue;
		if (feature?.type === 'diff' || feature?.type === 'intersect') {
			const tools = feature.tools?.length ? feature.tools : [feature.tool];
			steps.push({ op: feature.type, name: feature.id, tool: feature.tool, tools, target: feature.target });
			continue;
		}
		if (!feature || !isDroppedShape(feature.type)) return null;
		steps.push(primitiveStep(document, feature, feature.mode || 'new'));
	}
	return { steps };
}

function primitiveStep(document: CadDocument, feature: Feature, mode: string): Record<string, unknown> {
	const number = (key?: string) => (key ? Number(document.parameters[key]) : undefined);
	const place = (key?: string) => (key ? Number(document.parameters[key]) || 0 : 0);
	return {
		op: 'primitive',
		name: feature.id,
		shape: feature.type,
		mode,
		width: number(feature.width),
		depth: number(feature.depth),
		height: number(feature.height),
		radius: number(feature.radius),
		inner: feature.type === 'cone' ? Number(document.parameters[feature.inner || `${feature.id}.inner`] ?? 0) : number(feature.inner),
		...(Number(document.parameters[`${feature.id}.oval`]) > 0 ? {
			oval: 1,
			radiusY: Number(document.parameters[`${feature.id}.radiusY`] ?? document.parameters[feature.radius || ''] ?? 0) || undefined,
			innerY: feature.type === 'cone' || feature.type === 'tube' ? Number(document.parameters[`${feature.id}.innerY`] ?? document.parameters[feature.inner || `${feature.id}.inner`] ?? 0) : undefined,
		} : {}),
		sides: number(feature.sides),
		pitch: number(feature.pitch),
		form: Number(document.parameters[`${feature.id}.form`]) || 0,
		hand: Number(document.parameters[`${feature.id}.hand`]) < 0 ? -1 : 1,
		starts: Number(document.parameters[`${feature.id}.starts`]) || 1,
		x: place(feature.x),
		y: place(feature.y),
		z: place(feature.z),
		rx: place(feature.rx),
		ry: place(feature.ry),
		rz: place(feature.rz),
	};
}

export function selectChain(features: Feature[], bodies: Body[], id: string): { id: string; name: string }[] {
	if (!id) return [];
	const parentOf = featureParents(features, bodies);
	const chain: { id: string; name: string }[] = [];
	const seen = new Set<string>();
	const push = (itemId: string) => {
		if (!itemId || seen.has(itemId)) return;
		seen.add(itemId);
		const feature = features.find((item) => item.id === itemId);
		const body = bodies.find((item) => item.id === itemId);
		chain.push({ id: itemId, name: feature?.name || body?.name || itemId });
	};
	push(id);
	let cursor = parentOf.get(id);
	while (cursor && !seen.has(cursor)) {
		push(cursor);
		cursor = parentOf.get(cursor);
	}
	const owner = bodies.find((body) => body.id === id) || bodies.find((body) => body.features.includes(id));
	if (owner) push(owner.id);
	return chain;
}

/** Same chain as selectChain, but the owning body is never the parent a click selects. */
export function parentChain(features: Feature[], bodies: Body[], id: string): { id: string; name: string }[] {
	const chain = selectChain(features, bodies, id);
	const bodyIds = new Set(bodies.map((body) => body.id));
	let topAt = -1;
	for (let index = chain.length - 1; index >= 0; index -= 1) {
		if (!bodyIds.has(chain[index].id)) {
			topAt = index;
			break;
		}
	}
	if (topAt < 0) return chain;
	const top = chain[topAt];
	return [...chain.filter((_, index) => index !== topAt), top];
}

export function featureParents(features: Feature[], bodies: Body[]): Map<string, string> {
	return partTree({ features, bodies }).parent;
}

export function bodyFolder(body: Body, features: Feature[]): string {
	return folderOf(body, features);
}

/** The one solid a body shows. Hiding it hides the body. A diff beside other solids is not that solid. */
export function resultFeatureId(body: Body, features: Feature[], parentOf: Map<string, string>): string {
	const solids = body.features.filter((id) => {
		if (parentOf.has(id)) return false;
		const type = features.find((feature) => feature.id === id)?.type;
		return !!type && type !== 'sketch';
	});
	return solids.length === 1 ? solids[0] : '';
}

/** Drops the triangles of hidden root parts. The positions stay; the indices and face groups are rebuilt. */
export function meshWithoutParts(mesh: MeshData | null | undefined, hidden: string[]): MeshData | null | undefined {
	const parts = mesh?.parts || [];
	if (!mesh?.indices?.length || !parts.length || !hidden.length) return mesh;
	const drop = new Set(hidden);
	const kept = parts.filter((part) => !drop.has(part.id));
	if (kept.length === parts.length) return mesh;
	if (!kept.length) return null;
	const indices: number[] = [];
	const groups: { id: string; start: number; count: number }[] = [];
	const next: { id: string; start: number; count: number }[] = [];
	for (const part of kept) {
		const start = indices.length;
		const end = Math.min(part.start + part.count, mesh.indices.length);
		for (let index = Math.max(0, part.start); index < end; index++) indices.push(Number(mesh.indices[index]));
		next.push({ id: part.id, start, count: indices.length - start });
		for (const group of mesh.groups || []) {
			if (group.start < part.start || group.start >= part.start + part.count) continue;
			const count = Math.min(group.count, part.start + part.count - group.start);
			groups.push({ id: group.id, start: group.start - part.start + start, count });
		}
	}
	return { positions: mesh.positions, indices, groups, parts: next };
}

/** The triangles already stored for one root. A merge is one of these ranges, so its ghost does not need a second build. */
export function partRangeMesh(mesh: MeshData | null | undefined, id: string): MeshData | null {
	const part = mesh?.parts?.find((item) => item.id === id);
	if (!part?.count || !mesh?.indices?.length) return null;
	const indices: number[] = [];
	const end = Math.min(part.start + part.count, mesh.indices.length);
	for (let index = Math.max(0, part.start); index < end; index++) indices.push(Number(mesh.indices[index]));
	if (!indices.length) return null;
	return { positions: mesh.positions, indices, groups: [{ id: `${id}.body`, start: 0, count: indices.length }] };
}

/** Drops triangles that belong to hidden solids. Undefined means the mesh is not split by feature, so the caller keeps it whole. */
export function meshWithout(mesh: MeshData | null | undefined, hidden: string[]): MeshData | null | undefined {
	if (!mesh?.indices?.length || !hidden.length) return mesh;
	const groups = mesh.groups || [];
	if (!groups.length || groups.some((group) => !group.id)) return undefined;
	const drop = new Set(hidden);
	const kept = groups.filter((group) => !drop.has(String(group.id).split('.')[0]));
	if (kept.length === groups.length) return mesh;
	if (!kept.length) return null;
	const indices: number[] = [];
	const next: { id: string; start: number; count: number }[] = [];
	for (const group of kept) {
		const start = indices.length;
		const end = Math.min(group.start + group.count, mesh.indices.length);
		for (let index = Math.max(0, group.start); index < end; index++) indices.push(Number(mesh.indices[index]));
		next.push({ id: group.id, start, count: indices.length - start });
	}
	return { positions: mesh.positions, indices, groups: next };
}

/** A member used up by a diff, intersect, fillet or chamfer. Merge members stay real solids. */
export function consumedPart(id: string, features: Feature[], bodies: Body[]): boolean {
	return eyeOf({ features, bodies }, id) === 'reveal';
}

/** Which solids of a body are hidden and which still show. An open merge draws every member. A member's own eye counts once that merge is hidden. Members of a diff, intersect, fillet or chamfer are used up by it and do not change what the body shows. */
export function bodyView(body: Body, features: Feature[], bodies: Body[], revealed: string[], concealed: string[]): { hidden: string[]; shown: string[] } {
	const found = viewOf({ features, bodies }, { revealed, concealed }).bodies.find((item) => item.id === body.id);
	return { hidden: found?.hidden || [], shown: found?.shown || [] };
}

export function partHidden(id: string, features: Feature[], bodies: Body[], revealed: string[], concealed: string[]): boolean {
	return nodeHidden({ features, bodies }, id, { revealed, concealed });
}

/** True when an open merge, diff or intersect is holding this part, so its eye cannot change. */
export function partLocked(id: string, features: Feature[], bodies: Body[], revealed: string[], concealed: string[]): boolean {
	return eyeLocked({ features, bodies }, id, { revealed, concealed });
}

export function featureRecipe(document: CadDocument, featureId: string): { steps: Record<string, unknown>[] } | null {
	const feature = document.features.find((item) => item.id === featureId);
	if (!feature || !isDroppedShape(feature.type)) return null;
	return { steps: [primitiveStep(document, feature, 'new')] };
}

function trimStep(document: CadDocument, feature: Feature): Record<string, unknown> | null {
	const owner = String(feature.edge || '').split('.')[0];
	if (!owner) return null;
	const amount = (key?: string) => (key ? Number(document.parameters[key]) || 0 : 0);
	if (feature.edges?.length) {
		const picks = feature.edges.map((pick) => ({
			id: pick.id,
			at: pick.at,
			along: pick.along,
			amount: amount(pick.amount),
			...((pick.mode === 'edge' || pick.mode === 'side') && pick.amount2 ? { mode: pick.mode, amount2: amount(pick.amount2), ...(pick.flip ? { flip: true } : {}) } : {}),
		}));
		if (feature.type === 'fillet') return { op: 'fillet', name: feature.id, radius: 0, atZ: 0, picks, owner };
		return { op: 'chamfer', name: feature.id, distance: 0, atZ: 0, picks, owner };
	}
	if (feature.type === 'fillet') return { op: 'fillet', name: feature.id, radius: amount(feature.radius), atZ: 0, edges: 'all', owner };
	return { op: 'chamfer', name: feature.id, distance: amount(feature.distance), atZ: 0, edges: 'all', owner };
}

/** Rebuild one solid on its own so a consumed member can ghost over the compound that used it up. */
export function ghostRecipe(document: CadDocument, featureId: string): { steps: Record<string, unknown>[] } | null {
	const steps: Record<string, unknown>[] = [];
	const seen = new Set<string>();
	const add = (id: string): boolean => {
		if (!id) return false;
		if (seen.has(id)) return true;
		const feature = document.features.find((item) => item.id === id);
		if (!feature) return false;
		seen.add(id);
		if (isDroppedShape(feature.type)) {
			steps.push(primitiveStep(document, feature, 'new'));
			return true;
		}
		if (feature.type === 'fillet' || feature.type === 'chamfer') {
			const owner = String(feature.edge || '').split('.')[0];
			if (!add(owner)) return false;
			const step = trimStep(document, feature);
			if (!step) return false;
			steps.push({ ...step, inputs: owner ? [owner] : [] });
			return true;
		}
		if (feature.type === 'diff' || feature.type === 'intersect' || feature.type === 'merge') {
			const tools = listedTools(feature);
			if (!add(String(feature.target || ''))) return false;
			for (const tool of tools) if (!add(tool)) return false;
			const inputs = [feature.target, ...tools].filter((item): item is string => !!item);
			steps.push({ op: feature.type, name: feature.id, tool: feature.tool, tools, target: feature.target, inputs });
			return true;
		}
		return false;
	};
	if (!add(featureId) || !steps.length) return null;
	return { steps };
}

export function bodiesForParameters(document: CadDocument, names: string[]): string[] {
		const wanted = new Set(names);
		const poseName = /^(.+)\.(?:x|y|z|rx|ry|rz|offset)$/;
		return (document.bodies || []).filter((body) => body.features.some((featureId) => {
			const feature = document.features.find((item) => item.id === featureId);
			if (!feature) return false;
			if (names.some((name) => {
				const match = poseName.exec(name);
				if (!match || match[1] !== feature.id) return false;
				return feature.type === 'sketch';
			})) return true;
			return [feature.width, feature.depth, feature.height, feature.radius, feature.inner, feature.sides, feature.x, feature.y, feature.z, feature.rx, feature.ry, feature.rz, `${feature.id}.oval`, `${feature.id}.radiusY`, `${feature.id}.innerY`].some((key) => key && wanted.has(key));
		})).map((body) => body.id);
}
