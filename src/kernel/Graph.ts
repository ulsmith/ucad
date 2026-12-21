import type { DiffFeature, ExtrudeFeature, Feature, IntersectFeature, LoftFeature, PrimitiveFeature, RevolveFeature, SweepFeature } from '@/types/model';
import { isCombo, itemFields, itemKey } from '@/kernel/SketchItems';

const primitiveTypes = ['cube', 'cylinder', 'sphere', 'cone', 'tube', 'torus', 'prism', 'pyramid', 'thread'] as const;

/** A cube, cylinder, sphere, cone, tube, torus, prism, pyramid, or thread. */
export function isPrimitive(feature: Feature): feature is PrimitiveFeature {
	return (primitiveTypes as readonly string[]).includes(feature.type);
}

/** A solid that can sit at its own X, Y and Z inside a body. */
export function isPlacedSolid(feature: Feature): feature is PrimitiveFeature | ExtrudeFeature | LoftFeature | RevolveFeature | SweepFeature | DiffFeature | IntersectFeature {
	return isPrimitive(feature) || feature.type === 'extrude' || feature.type === 'loft' || feature.type === 'revolve' || feature.type === 'sweep' || feature.type === 'diff' || feature.type === 'intersect';
}

export type FeatureEdge = { from: string; to: string };

type BodyRef = { features: string[] };

export function featureEdges(features: Feature[], bodies: BodyRef[] = []): FeatureEdge[] {
	const known = new Set(features.map((feature) => feature.id));
	const seen = new Set<string>();
	const edges: FeatureEdge[] = [];
	const link = (from: string, to: string) => {
		if (!from || !to || from === to || !known.has(to)) return;
		if (!from.startsWith('param:') && !known.has(from)) return;
		const key = `${from}\0${to}`;
		if (seen.has(key)) return;
		seen.add(key);
		edges.push({ from, to });
	};
	const writers = new Map<string, string[]>();
	for (const feature of features) {
		for (const name of parameterWrites(feature)) {
			const list = writers.get(name) || [];
			list.push(feature.id);
			writers.set(name, list);
		}
	}
	for (const feature of features) {
		for (const input of namedInputs(feature, features)) link(input, feature.id);
		for (const name of parameterReads(feature)) {
			link(`param:${name}`, feature.id);
			for (const writer of writers.get(name) || []) link(writer, feature.id);
		}
	}
	for (const body of bodies) {
		let previous = '';
		for (const id of body.features) {
			const feature = features.find((item) => item.id === id);
			if (!feature || feature.type === 'sketch') continue;
			if (previous) link(previous, feature.id);
			previous = feature.id;
		}
	}
	return edges;
}

export function affectedFeatures(features: Feature[], seeds: string[], bodies: BodyRef[] = []): Set<string> {
	const next = new Map<string, string[]>();
	for (const edge of featureEdges(features, bodies)) {
		const list = next.get(edge.from) || [];
		list.push(edge.to);
		next.set(edge.from, list);
	}
	const seen = new Set<string>();
	const queue = [...seeds];
	while (queue.length) {
		const id = queue.shift();
		if (!id || seen.has(id)) continue;
		seen.add(id);
		for (const to of next.get(id) || []) queue.push(to);
	}
	return new Set([...seen].filter((id) => !id.startsWith('param:')));
}

export function affectedByParameters(features: Feature[], parameters: string[], bodies: BodyRef[] = []): Set<string> {
	return affectedFeatures(features, parameters.map((name) => `param:${name}`), bodies);
}

/** Feature ids that have to appear earlier in the history than this step. */
export function earlierFeatures(feature: Feature, features: Feature[]): string[] {
	const ids = namedInputs(feature, features);
	if (feature.type === 'merge' || feature.type === 'diff' || feature.type === 'intersect') ids.push(feature.target, feature.tool, ...(feature.tools || []));
	const reads = new Set(parameterReads(feature));
	for (const other of features) {
		if (other.id === feature.id) continue;
		if (parameterWrites(other).some((name) => reads.has(name))) ids.push(other.id);
	}
	return [...new Set(ids.map((id) => id.split('.')[0]).filter((id) => id && id !== feature.id))];
}

function namedInputs(feature: Feature, features: Feature[]): string[] {
	switch (feature.type) {
		case 'extrude':
		case 'revolve':
		case 'sweep':
		case 'sheet':
			return [feature.sketch];
		case 'loft':
			return [...feature.sketches, ...(feature.guide ? [feature.guide] : [])];
		case 'hole':
			return [owner(feature.face), sketchOwning(features, feature.profile)].filter((id): id is string => !!id);
		case 'cut':
			return [owner(feature.face), feature.sketch];
		case 'fillet':
		case 'chamfer':
			return [owner(feature.edge)];
		case 'shell':
			return [owner(feature.face)];
		case 'slice':
			return [feature.target];
		case 'mirror':
		case 'pattern':
			return [feature.feature];
		case 'diff':
		case 'intersect':
			return [feature.target, feature.tool];
		default:
			return [];
	}
}

function parameterReads(feature: Feature): string[] {
	if (feature.type === 'sketch') {
		return [
			`${feature.id}.offset`,
			`${feature.id}.x`,
			`${feature.id}.y`,
			`${feature.id}.z`,
			`${feature.id}.rx`,
			`${feature.id}.ry`,
			`${feature.id}.rz`,
			...itemParameters(feature),
			...feature.constraints.flatMap((constraint) => ((constraint.type === 'distance' || constraint.type === 'angle') && typeof constraint.value === 'string' ? [constraint.value] : [])),
		];
	}
	if (feature.type === 'chamfer') return [feature.distance, ...(feature.edges || []).flatMap((pick) => (pick.amount2 ? [pick.amount, pick.amount2] : [pick.amount]))];
	if (feature.type === 'fillet') return [feature.radius, ...(feature.edges || []).flatMap((pick) => (pick.amount2 ? [pick.amount, pick.amount2] : [pick.amount]))];
	if (feature.type === 'shell') return [feature.wall];
	if (feature.type === 'slice') return [feature.start, feature.end, `${feature.id}.axis`, `${feature.id}.px`, `${feature.id}.py`, `${feature.id}.pz`];
	if (feature.type === 'sheet') return [feature.thickness, ...feature.bends.flatMap((bend) => [bend.at, bend.angle, bend.radius])];
	if (feature.type === 'extrude') return [feature.distance, `${feature.id}.draft`, ...poseNames(feature)];
	if (feature.type === 'loft') return [feature.distance, ...poseNames(feature)];
	if (feature.type === 'revolve') return poseNames(feature);
	if (feature.type === 'sweep') return [...(feature.radius ? [feature.radius] : []), ...poseNames(feature)];
	if (feature.type === 'pattern') return [feature.spacing];
	if (feature.type === 'diff' || feature.type === 'intersect') return poseNames(feature);
	if (isPrimitive(feature)) return [feature.width, feature.depth, feature.height, feature.radius, feature.inner, feature.sides, feature.x, feature.y, feature.z, feature.rx, feature.ry, feature.rz, `${feature.id}.oval`, `${feature.id}.radiusY`, `${feature.id}.innerY`].filter((name): name is string => !!name);
	return [];
}

function itemParameters(feature: Extract<Feature, { type: 'sketch' }>): string[] {
	return (feature.items || []).flatMap((item) => (isCombo(item) ? [] : itemFields(item.kind, item.kind === 'curve' ? item.count : 2).map((field) => itemKey(feature, item.id, field))));
}

function poseNames(feature: { x?: string; y?: string; z?: string; rx?: string; ry?: string; rz?: string }): string[] {
	return [feature.x, feature.y, feature.z, feature.rx, feature.ry, feature.rz].filter((name): name is string => !!name);
}

function parameterWrites(feature: Feature): string[] {
	return parameterReads(feature).filter((name) => name === feature.id || name.startsWith(`${feature.id}.`));
}

function owner(reference: string): string {
	return reference.split('.')[0];
}

function sketchOwning(features: Feature[], entityId: string): string {
	const sketch = features.find((feature) => feature.type === 'sketch' && feature.entities.some((entity) => entity.id === entityId));
	return sketch?.id || '';
}
