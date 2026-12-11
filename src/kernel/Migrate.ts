import { Body, CadDocument, DiffFeature, ExtrudeFeature, Feature, PrimitiveFeature } from '@/types/model';
import { isPrimitive } from '@/kernel/Graph';
import { identityPlacement } from '@/kernel/placementMath';
import { cornerShift } from '@/kernel/shapeAnchor';

export function ensureBodies(document: CadDocument): { document: CadDocument; changed: boolean } {
	document.version = document.version || 1;
	if (!document.features.length) {
		const had = Array.isArray(document.bodies);
		document.bodies = document.bodies || [];
		return { document, changed: !had };
	}
	if (Array.isArray(document.bodies) && document.bodies.length > 0) return { document, changed: false };
	if (onlyPrimitives(document)) {
		splitPrimitives(document);
		return { document, changed: true };
	}
	if (splitDiff(document)) return { document, changed: true };
	document.bodies = [{ id: 'body-1', features: document.features.map((feature) => feature.id), placement: identityPlacement() }];
	return { document, changed: true };
}

/** Keeps cubes that were built around their centre visually in place once the corner becomes the origin. */
export function anchorCorners(document: CadDocument): void {
	for (const feature of document.features) {
		if (feature.type !== 'cube') continue;
		const mark = `${feature.id}.anchored`;
		if (document.parameters[mark]) continue;
		const width = Number(document.parameters[feature.width || '']) || 20;
		const depth = Number(document.parameters[feature.depth || '']) || 20;
		shiftAxis(document, feature, 'x', -width / 2);
		shiftAxis(document, feature, 'y', -depth / 2);
		document.parameters[mark] = 1;
	}
}

/** A polygon prism is placed on the centre its radius is measured from. Corner-referenced prisms move their position so the solid stays put. */
export function centerPrisms(document: CadDocument): void {
	for (const feature of document.features) {
		if (feature.type !== 'prism') continue;
		const mark = `${feature.id}.centered`;
		if (document.parameters[mark]) continue;
		if (document.parameters[`${feature.id}.anchored`]) {
			const shift = cornerShift(Number(document.parameters[feature.radius || '']) || 12, Number(document.parameters[feature.sides || '']) || 6);
			shiftAxis(document, feature, 'x', -shift.x);
			shiftAxis(document, feature, 'y', -shift.y);
		}
		document.parameters[mark] = 1;
	}
}

/** A cone has a radius at each end. An older cone comes to a point, so its top radius is 0. */
export function coneEnds(document: CadDocument): void {
	for (const feature of document.features) {
		if (feature.type !== 'cone' || feature.inner) continue;
		const key = `${feature.id}.inner`;
		feature.inner = key;
		if (document.parameters[key] === undefined) document.parameters[key] = 0;
	}
}

function shiftAxis(document: CadDocument, feature: PrimitiveFeature, axis: 'x' | 'y', delta: number): void {
	if (!delta) return;
	const ref = feature[axis];
	if (ref) {
		document.parameters[ref] = (Number(document.parameters[ref]) || 0) + delta;
		return;
	}
	const key = `${feature.id}.${axis}`;
	feature[axis] = key;
	document.parameters[key] = delta;
}

export function bodyOf(document: CadDocument, featureId: string): Body | undefined {
	return document.bodies.find((body) => body.features.includes(featureId));
}

const blockingJoin = new Set(['diff', 'intersect', 'fillet', 'chamfer', 'shell', 'slice', 'pattern', 'mirror', 'sweep', 'hole', 'cut', 'revolve']);

function isLooseSolid(feature: Feature): feature is PrimitiveFeature | ExtrudeFeature {
	if (isPrimitive(feature)) return feature.mode !== 'tool';
	if (feature.type === 'extrude') return feature.mode !== 'tool';
	return false;
}

/** A loft is its own piece too, so it counts towards a body that keeps its solids apart. */
function pieceCount(features: Feature[]): number {
	return features.filter((feature) => isLooseSolid(feature) || feature.type === 'loft').length;
}

export function separateLooseSolids(document: CadDocument): boolean {
	if (!document.bodies?.length) return false;
	const used = new Set(document.bodies.map((body) => body.id));
	const freshId = () => {
		let number = 1;
		while (used.has(`body-${number}`)) number += 1;
		const id = `body-${number}`;
		used.add(id);
		return id;
	};
	const next: Body[] = [];
	let changed = false;
	for (const body of document.bodies) {
		const pieces = loosePieces(document, body);
		if (!pieces) {
			next.push(body);
			continue;
		}
		changed = true;
		pieces.forEach((ids, index) => {
			for (const id of ids) {
				const feature = document.features.find((item) => item.id === id);
				if (feature && (isPrimitive(feature) || feature.type === 'extrude') && feature.mode === 'fuse') feature.mode = 'new';
			}
			next.push({
				id: index === 0 ? body.id : freshId(),
				name: index === 0 ? body.name : undefined,
				features: ids,
				placement: { ...body.placement },
				...(index === 0 && body.colour ? { colour: body.colour } : {}),
			});
		});
	}
	if (!changed) return false;
	document.bodies = next;
	document.mesh = { positions: [], indices: [], groups: [] };
	return true;
}

export function loosenFusedGroups(document: CadDocument): boolean {
	let changed = false;
	for (const body of document.bodies || []) {
		if (body.merged) continue;
		const features = body.features
			.map((id) => document.features.find((feature) => feature.id === id))
			.filter((feature): feature is Feature => !!feature);
		if (features.some((feature) => blockingJoin.has(feature.type))) continue;
		const solids = features.filter(isLooseSolid);
		if (pieceCount(features) < 2) continue;
		if (!body.joined && !solids.some((feature) => feature.mode === 'fuse')) continue;
		for (const solid of solids) {
			if ((isPrimitive(solid) || solid.type === 'extrude') && solid.mode === 'fuse') solid.mode = 'new';
		}
		body.joined = false;
		body.kept = true;
		delete body.hash;
		delete body.stepHashes;
		delete body.mesh;
		changed = true;
	}
	if (changed) document.mesh = { positions: [], indices: [], groups: [] };
	return changed;
}

export function refreshApartMeshes(document: CadDocument): boolean {
	let changed = false;
	for (const body of document.bodies || []) {
		if (body.merged || body.meshRev === 4 || !body.kept) continue;
		const features = body.features
			.map((id) => document.features.find((feature) => feature.id === id))
			.filter((feature): feature is Feature => !!feature);
		if (features.some((feature) => blockingJoin.has(feature.type))) continue;
		if (pieceCount(features) < 2) continue;
		delete body.hash;
		delete body.stepHashes;
		delete body.mesh;
		changed = true;
	}
	if (changed) document.mesh = { positions: [], indices: [], groups: [] };
	return changed;
}

/** Faces left unnamed, or a diff whose result was never named, are built again so selection can find the whole solid. */
export function refreshFaceLabels(document: CadDocument): boolean {
	let changed = false;
	for (const body of document.bodies || []) {
		if (body.labelRev === 5) continue;
		const groups = body.mesh?.groups || [];
		const blank = groups.some((group) => !group.id);
		const unnamedCut = body.features.some((id) => {
			const feature = document.features.find((item) => item.id === id);
			if (!feature || (feature.type !== 'diff' && feature.type !== 'intersect')) return false;
			const prefix = `${feature.id}.`;
			return !groups.some((group) => group.id === feature.id || String(group.id || '').startsWith(prefix));
		});
		body.labelRev = 5;
		if (!blank && !unnamedCut) continue;
		delete body.hash;
		delete body.stepHashes;
		delete body.mesh;
		changed = true;
	}
	if (changed) document.mesh = { positions: [], indices: [], groups: [] };
	return changed;
}

function loosePieces(document: CadDocument, body: Body): string[][] | null {
	if (body.joined || body.kept || body.merged) return null;
	const features = body.features
		.map((id) => document.features.find((feature) => feature.id === id))
		.filter((feature): feature is Feature => !!feature);
	if (features.some((feature) => blockingJoin.has(feature.type) || feature.type === 'loft')) return null;
	const solids = features.filter(isLooseSolid);
	if (solids.length < 2) return null;
	const claimed = new Set<string>();
	const pieces: string[][] = [];
	for (const solid of solids) {
		const ids = [solid.id];
		claimed.add(solid.id);
		if (solid.type === 'extrude' && body.features.includes(solid.sketch)) {
			ids.unshift(solid.sketch);
			claimed.add(solid.sketch);
		}
		pieces.push(ids);
	}
	const rest = body.features.filter((id) => !claimed.has(id));
	if (rest.length) pieces.push(rest);
	return pieces;
}

export function crossBodyDiff(document: CadDocument): DiffFeature | undefined {
	return document.features.find((feature): feature is DiffFeature => feature.type === 'diff' && document.bodies.some((body) => body.id === feature.target) && document.bodies.some((body) => body.id === feature.tool));
}

function onlyPrimitives(document: CadDocument): boolean {
	return document.features.every((feature) => isPrimitive(feature) && feature.mode !== 'tool');
}

function splitPrimitives(document: CadDocument): void {
	document.bodies = document.features.map((feature, index) => {
		const placement = identityPlacement();
		if (isPrimitive(feature)) {
			if (feature.x) placement.x = Number(document.parameters[feature.x]) || 0;
			if (feature.y) placement.y = Number(document.parameters[feature.y]) || 0;
			if (feature.z) placement.z = Number(document.parameters[feature.z]) || 0;
			if (feature.x) delete document.parameters[feature.x];
			if (feature.y) delete document.parameters[feature.y];
			if (feature.z) delete document.parameters[feature.z];
			delete feature.x;
			delete feature.y;
			delete feature.z;
			feature.mode = 'new';
		}
		return { id: `body-${index + 1}`, features: [feature.id], placement };
	});
}

function splitDiff(document: CadDocument): boolean {
	const diff = document.features.find((feature): feature is DiffFeature => feature.type === 'diff');
	if (!diff) return false;
	const target = document.features.find((feature) => feature.id === diff.target);
	const tool = document.features.find((feature) => feature.id === diff.tool);
	if (!target || !tool) return false;
	const targetIds = cluster(document, target.id);
	const toolIds = cluster(document, tool.id).filter((id) => !targetIds.includes(id));
	document.bodies = [
		{ id: 'body-1', features: targetIds, placement: identityPlacement() },
		{ id: 'body-2', features: toolIds, placement: identityPlacement() },
	];
	diff.target = 'body-1';
	diff.tool = 'body-2';
	return true;
}

function cluster(document: CadDocument, rootId: string): string[] {
	const ids = new Set<string>([rootId]);
	let grew = true;
	while (grew) {
		grew = false;
		for (const feature of document.features) {
			if (!ids.has(feature.id) || feature.type === 'diff') continue;
			for (const id of referenced(feature)) {
				if (!ids.has(id) && document.features.some((item) => item.id === id)) {
					ids.add(id);
					grew = true;
				}
			}
		}
		for (const feature of document.features) {
			if (feature.type === 'diff' || ids.has(feature.id)) continue;
			if (referenced(feature).some((id) => ids.has(id))) {
				ids.add(feature.id);
				grew = true;
			}
		}
	}
	return document.features.map((feature) => feature.id).filter((id) => ids.has(id));
}

/** One pass onto the part tree. Primitives stop carrying a fuse mode, and a merged body that never grew a merge feature gets one. */
export function treeModel(document: CadDocument): boolean {
	if (document.model === 2) return false;
	recordMerges(document);
	const merged = new Set<string>();
	for (const feature of document.features) {
		if (feature.type !== 'merge') continue;
		merged.add(feature.target);
		if (feature.tool) merged.add(feature.tool);
		for (const id of feature.tools || []) merged.add(id);
	}
	for (const feature of document.features) {
		const mode = (feature as { mode?: string }).mode;
		if (mode !== 'fuse') continue;
		if (!isPrimitive(feature) && feature.type !== 'extrude') continue;
		if (feature.type === 'extrude' && !merged.has(feature.id)) continue;
		feature.mode = 'new';
	}
	for (const body of document.bodies || []) {
		delete body.joined;
		delete body.merged;
		delete body.kept;
		delete body.apart;
		delete body.meshRev;
		delete body.labelRev;
		delete body.hash;
		delete body.stepHashes;
		delete body.mesh;
	}
	document.mesh = { positions: [], indices: [], groups: [] };
	document.model = 2;
	return true;
}

export function recordMerges(document: CadDocument): boolean {
	let changed = false;
	for (const body of document.bodies || []) {
		if (!body.merged) continue;
		if (body.apart) {
			delete body.apart;
			changed = true;
		}
		if (document.features.some((feature) => feature.type === 'merge' && body.features.includes(feature.id))) continue;
		const solids = body.features
			.map((id) => document.features.find((feature) => feature.id === id))
			.filter((feature): feature is PrimitiveFeature | ExtrudeFeature => !!feature && isLooseSolid(feature));
		const fused = solids.filter((feature) => feature.mode === 'fuse');
		if (solids.length < 2 || !fused.length) continue;
		const target = solids.find((feature) => feature.mode !== 'fuse') || solids[0];
		const tools = solids.filter((feature) => feature.id !== target.id);
		if (!tools.length) continue;
		const used = new Set(document.features.map((feature) => feature.id));
		let number = 1;
		while (used.has(`merge-${number}`)) number += 1;
		const id = `merge-${number}`;
		document.features.push({
			id,
			type: 'merge',
			name: 'Merge',
			target: target.id,
			tool: tools[0].id,
			...(tools.length > 1 ? { tools: tools.map((feature) => feature.id) } : {}),
		});
		body.features.push(id);
		changed = true;
	}
	return changed;
}

function referenced(feature: Feature): string[] {
	const record = feature as Feature & { sketch?: string; sketches?: string[]; feature?: string; face?: string; edge?: string; profile?: string };
	const ids: string[] = [];
	if (record.sketch) ids.push(record.sketch);
	if (record.sketches) ids.push(...record.sketches);
	if (record.feature) ids.push(record.feature);
	if (record.face) ids.push(record.face.split('.')[0]);
	if (record.edge) ids.push(record.edge.split('.')[0]);
	return ids;
}
