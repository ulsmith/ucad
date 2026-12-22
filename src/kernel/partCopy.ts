import { CadDocument, Feature, PrimitiveFeature } from '@/types/model';
import { bodyOf, ensureBodies } from '@/kernel/Migrate';
import { absorbBodyPlacement } from '@/kernel/compoundMove';
import { partTree } from '@/kernel/partTree';
import { closedFeatureIds } from '@/kernel/carry';
import { isPrimitive } from '@/kernel/Graph';
import { RebuildError } from '@/kernel/RebuildError';
import { createBlank, addPrimitive } from './partCommand';
import type { CompoundFeature } from './partShared';
import { isCompound, adoptTool, placeHost, indexBefore, nextBodyId } from './partShared';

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

export function copyPivot(document: CadDocument, fromId: string, toId: string): void {
	if (!fromId || !toId || fromId === toId) return;
	for (const axis of ['x', 'y', 'z']) {
		const value = document.parameters[`${fromId}.p${axis}`];
		if (value === undefined || document.parameters[`${toId}.p${axis}`] !== undefined) continue;
		document.parameters[`${toId}.p${axis}`] = value;
	}
}

export function duplicateBody(document: CadDocument, body: CadDocument['bodies'][number], folder?: string): void {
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

export function copiedTogether(feature: Feature): boolean {
	return feature.type === 'diff' || feature.type === 'intersect' || feature.type === 'merge' || feature.type === 'fillet' || feature.type === 'chamfer';
}

/** A copied diff, intersect, round, or chamfer becomes its own body, with the parts it is made from and nothing else in that body. */
export function duplicateGathered(document: CadDocument, source: Feature, folder?: string): void {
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

export function pasteIntoBody(document: CadDocument, featureId: string, into: string): void {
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
export function gatheredSources(document: CadDocument, source: Feature | undefined): string[] {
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

export function linkedFeatures(feature: Feature): string[] {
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

export function cloneFeatures(document: CadDocument, featureIds: string[], folder?: string): Map<string, string> {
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

export function carriedDocument(carried: CarriedPart): CadDocument {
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

export function bringAcross(target: CadDocument, source: CadDocument, featureId: string, folder?: string, into?: string): void {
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

export function duplicatePrimitiveFrom(target: CadDocument, source: CadDocument, feature: PrimitiveFeature, folder?: string): void {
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

export function copyShapeValues(target: CadDocument, source: CadDocument, from: PrimitiveFeature, created: PrimitiveFeature): void {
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

export function duplicateBodyFrom(target: CadDocument, source: CadDocument, body: CadDocument['bodies'][number], folder?: string): void {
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

export function duplicateGatheredFrom(target: CadDocument, source: CadDocument, feature: Feature, folder?: string): void {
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

export function pasteIntoFrom(target: CadDocument, source: CadDocument, featureId: string, into: string): void {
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
export function loosenCopies(document: CadDocument, idMap: Map<string, string>): void {
	for (const nextId of idMap.values()) {
		const copy = document.features.find((item) => item.id === nextId);
		if (copy && (isPrimitive(copy) || copy.type === 'extrude') && copy.mode && copy.mode !== 'new') copy.mode = 'new';
	}
}

export function seatInCompound(document: CadDocument, compound: CompoundFeature, created: string[], rootId = ''): void {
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

export function cloneFrom(target: CadDocument, source: CadDocument, featureIds: string[], folder?: string): Map<string, string> {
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

export function copyMappedParameters(target: CadDocument, source: CadDocument, idMap: Map<string, string>): void {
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

export function rememberConstraintParameters(target: CadDocument, source: CadDocument, feature: Feature, idMap: Map<string, string>): void {
	if (feature.type !== 'sketch') return;
	for (const constraint of feature.constraints) {
		if ((constraint.type !== 'distance' && constraint.type !== 'angle') || typeof constraint.value !== 'string') continue;
		const name = rewriteRef(constraint.value, idMap);
		const value = source.parameters[constraint.value];
		if (typeof value === 'number' && target.parameters[name] === undefined) target.parameters[name] = value;
	}
}

export function copyPivotFrom(target: CadDocument, source: CadDocument, fromId: string, toId: string): void {
	if (!fromId || !toId) return;
	if (fromId === toId && target === source) return;
	for (const axis of ['x', 'y', 'z']) {
		const value = source.parameters[`${fromId}.p${axis}`];
		if (value === undefined || target.parameters[`${toId}.p${axis}`] !== undefined) continue;
		target.parameters[`${toId}.p${axis}`] = value;
	}
}

export function rewriteFeature(copy: Feature, idMap: Map<string, string>, known: Set<string>): void {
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

export const referenceFields = ['width', 'depth', 'height', 'radius', 'inner', 'sides', 'pitch', 'x', 'y', 'z', 'rx', 'ry', 'rz', 'distance', 'edge', 'face', 'profile', 'feature', 'sketch', 'target', 'tool', 'spacing', 'wall', 'thickness', 'start', 'end'] as const;

export function rewriteRef(value: string, idMap: Map<string, string>): string {
	const exact = idMap.get(value);
	if (exact) return exact;
	for (const [oldId, nextId] of idMap) {
		if (value.startsWith(`${oldId}.`)) return `${nextId}${value.slice(oldId.length)}`;
	}
	return value;
}

export function freshId(used: Set<string>, prefix: string): string {
	let number = 1;
	while (used.has(`${prefix}-${number}`)) number += 1;
	const id = `${prefix}-${number}`;
	used.add(id);
	return id;
}
