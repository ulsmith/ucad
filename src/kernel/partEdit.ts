import { CadDocument, Feature, PrimitiveFeature } from '@/types/model';
import { bodyOf, ensureBodies } from '@/kernel/Migrate';
import { carryGroupPoses } from '@/kernel/compoundMove';
import { partTree } from '@/kernel/partTree';
import { earlierFeatures, isPrimitive } from '@/kernel/Graph';
import { RebuildError } from '@/kernel/RebuildError';
import { sliceable } from './partCommand';
import type { CompoundFeature } from './partShared';
import {
	isCompound,
	listedTools,
	adoptTool,
	placeHost,
	indexBefore,
	shiftSketch,
	isSolidFeature,
} from './partShared';
import { linkedFeatures } from './partCopy';

export function detachFromCompounds(document: CadDocument, moved: string[], keep?: string): void {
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
export function assignMembers(feature: CompoundFeature, next: string[]): void {
	feature.target = next[0];
	feature.tool = next[1] || next[0];
	const rest = next.filter((id) => id !== feature.target);
	if (rest.length) feature.tools = rest;
	else delete feature.tools;
}

export function compoundInCluster(document: CadDocument, featureId: string, cluster: string[]): CompoundFeature | undefined {
	return document.features.find((feature): feature is CompoundFeature => cluster.includes(feature.id) && isCompound(feature) && (feature.target === featureId || listedTools(feature).includes(featureId)));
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

export function orderBodies(document: CadDocument, bodyId: string, before: string): CadDocument {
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

export function compoundParent(document: CadDocument, id: string): CompoundFeature | undefined {
	const parentId = (partTree(document).parent as Map<string, string>).get(id) || '';
	const parent = document.features.find((item) => item.id === parentId);
	return isCompound(parent) ? parent : undefined;
}

export function memberIds(feature: CompoundFeature): string[] {
	const ids: string[] = [];
	const push = (id?: string) => {
		if (id && id !== feature.id && !ids.includes(id)) ids.push(id);
	};
	push(feature.target);
	push(feature.tool);
	for (const id of feature.tools || []) push(id);
	return ids;
}

export function reorderMembers(feature: CompoundFeature, featureId: string, before: string): void {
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
export function carriedSteps(document: CadDocument, ids: string[], featureId: string): string[] {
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

export function takeBody(document: CadDocument, bodyId: string, ids: Set<string>, dropped: Set<string>): void {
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
export function liftFeature(document: CadDocument, id: string, removed: Set<string>): void {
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
export function heldParts(document: CadDocument, feature: Feature): string[] {
	if (isCompound(feature)) return operandsOf(feature);
	const edged = (feature.type === 'fillet' || feature.type === 'chamfer') && (!!feature.edges?.length || String(feature.edge || '').endsWith('.edge'));
	if (feature.type !== 'shell' && feature.type !== 'slice' && !edged) return [];
	return [...(partTree(document).children.get(feature.id) || [])];
}

export function swapOperand(feature: CompoundFeature, id: string, held: string[]): void {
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

export function setTools(feature: CompoundFeature, tools: string[]): void {
	feature.tool = tools[0] || '';
	if (tools.length > 1) feature.tools = tools;
	else delete feature.tools;
}

/** A merge needs two parts. A diff or intersect needs its target and a tool. */
export function hollowCompound(feature: CompoundFeature): boolean {
	const tools = listedTools(feature);
	if (feature.type === 'merge') return (feature.target ? 1 : 0) + tools.length < 2;
	return !feature.target || !tools.length;
}

/** A round, chamfer, shell, hole or cut on a removed part moves to the part under it. */
export function retarget(document: CadDocument, feature: Feature, id: string, main: string | undefined): boolean {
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

export function operandsOf(feature: Feature): string[] {
	if (isCompound(feature)) return [feature.target, ...listedTools(feature)].filter(Boolean);
	return [];
}

export function dropEmptied(document: CadDocument, before: Map<string, number>): void {
	const referenced = new Set<string>();
	for (const feature of document.features) {
		if (feature.type === 'diff' || feature.type === 'intersect') {
			referenced.add(feature.target);
			referenced.add(feature.tool);
		}
	}
	document.bodies = document.bodies.filter((body) => body.features.length > 0 || referenced.has(body.id) || !before.get(body.id));
}

export function addOffset(document: CadDocument, feature: PrimitiveFeature, dx: number, dy: number, dz: number): void {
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

/** The dragged step, the steps nested under it, and a later step that uses one of them. A merge that only lists the step stays where it is. */
export function memberMoveIds(document: CadDocument, featureId: string): string[] {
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

export function clusterIds(document: CadDocument, featureId: string): string[] {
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

export function linkedRefs(feature: Feature): string[] {
	const refs = linkedFeatures(feature).map((ref) => ref.split('.')[0]);
	const record = feature as Feature & { edge?: string; face?: string };
	if (record.edge) refs.push(record.edge.split('.')[0]);
	if (record.face) refs.push(record.face.split('.')[0]);
	return refs;
}

export function refersTo(feature: Feature, ids: Set<string>): boolean {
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

export function toolOf(document: CadDocument, featureId: string): boolean {
	return document.features.some((feature) => isCompound(feature) && (feature.target === featureId || listedTools(feature).includes(featureId)));
}
