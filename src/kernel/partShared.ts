import { CadDocument, ExtrudeFeature, Feature, PrimitiveFeature, SketchFeature } from '@/types/model';
import { bodyOf } from '@/kernel/Migrate';
import { partTree } from '@/kernel/partTree';
import { isPrimitive } from '@/kernel/Graph';
export function freeName(document: CadDocument, base: string): string {
	const taken = new Set(document.features.map((item) => item.name).filter(Boolean));
	if (!taken.has(base)) return base;
	let number = 2;
	while (taken.has(`${base} ${number}`)) number += 1;
	return `${base} ${number}`;
}

export function trimTarget(document: CadDocument, target?: string): { body: CadDocument['bodies'][number]; solid?: Feature; cut?: Feature } | undefined {
	const body = (target && document.bodies.find((item) => item.id === target))
		|| (target && bodyOf(document, target))
		|| [...document.bodies].reverse().find((item) => item.features.some((id) => roundable(document.features.find((feature) => feature.id === id))));
	if (!body) return undefined;
	const features = body.features.map((id) => document.features.find((feature) => feature.id === id)).filter((feature): feature is Feature => !!feature);
	const solid = [...features].reverse().find((feature) => roundable(feature));
	const cut = [...features].reverse().find((feature) => feature.type === 'hole' || feature.type === 'cut');
	return { body, solid, cut };
}

export function roundable(feature: Feature | undefined): feature is Feature {
	if (!feature) return false;
	if (feature.type === 'diff' || feature.type === 'intersect') return true;
	if (feature.type === 'extrude') return feature.mode !== 'tool';
	return isPrimitive(feature) && feature.mode !== 'tool';
}

export type CompoundFeature = Extract<Feature, { type: 'diff' | 'intersect' | 'merge' }>;

export function isCompound(feature: Feature | undefined): feature is CompoundFeature {
	return !!feature && (feature.type === 'diff' || feature.type === 'intersect' || feature.type === 'merge');
}

export function listedTools(feature: CompoundFeature): string[] {
	const extra = (feature.tools || []).filter((id) => id && id !== feature.tool);
	return feature.tool ? [feature.tool, ...extra] : extra;
}

export function adoptTool(feature: CompoundFeature, id: string): void {
	const tools = listedTools(feature);
	if (!tools.includes(id)) tools.push(id);
	feature.tool = tools[0];
	feature.tools = tools;
}

export function compoundAncestor(document: CadDocument, id: string): CompoundFeature | undefined {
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

export function placeHost(document: CadDocument, into: string): { body: CadDocument['bodies'][number]; compound?: CompoundFeature } | undefined {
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

export function indexBefore(body: CadDocument['bodies'][number], id: string): number {
	const index = body.features.indexOf(id);
	return index < 0 ? body.features.length : index;
}

export function shiftSketch(feature: SketchFeature, dx: number, dy: number): void {
	if (!dx && !dy) return;
	for (const point of feature.points) {
		point.x += dx;
		point.y += dy;
	}
}

export function nextBodyId(document: CadDocument): string {
	const used = new Set(document.bodies.map((body) => body.id));
	let number = 1;
	while (used.has(`body-${number}`)) number += 1;
	return `body-${number}`;
}

export function isSolidFeature(feature: Feature): feature is ExtrudeFeature | PrimitiveFeature {
	return feature.type === 'extrude' || isPrimitive(feature);
}

export function nextFeatureId(document: CadDocument, prefix: string): string {
	const ids = new Set(document.features.map((feature) => feature.id));
	let number = 1;
	while (ids.has(`${prefix}-${number}`)) number += 1;
	return `${prefix}-${number}`;
}
