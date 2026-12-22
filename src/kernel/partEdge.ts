import { CadDocument, Feature } from '@/types/model';
import { ensureBodies } from '@/kernel/Migrate';
import { RebuildError } from '@/kernel/RebuildError';
import { freeName, trimTarget, roundable, isCompound, compoundAncestor, nextFeatureId } from './partShared';
import { removePart } from './partEdit';

export type EdgeOp = { kind: 'fillet' | 'chamfer'; body: string; feature?: string; target?: string; at: [number, number, number]; along: [number, number, number]; amount?: number };

/** Adds a picked edge to a round or chamfer, making a new one on the body when none is named. */
export function pickEdge(document: CadDocument, op: EdgeOp): string {
	ensureBodies(document);
	const length = Math.hypot(op.along[0], op.along[1], op.along[2]);
	if (!(length > 1e-9)) throw new RebuildError('That edge has no direction');
	const named = op.feature ? document.features.find((item) => item.id === op.feature) : undefined;
	if (op.feature && !named) throw new RebuildError('Feature not found');
	if (named && named.type !== op.kind) throw new RebuildError(`${named.name || named.id} is not a ${op.kind === 'fillet' ? 'round' : 'chamfer'}`);
	const subject = trimSubject(document, op.target);
	if (named && subject) {
		const owner = String((named as Trim).edge || '').split('.')[0];
		if (subject.id !== owner) throw new RebuildError(op.kind === 'fillet' ? 'Round stays on one part' : 'Chamfer stays on one part');
	}
	const feature = (named as Trim | undefined) || addTrim(document, op);
	const picks = feature.edges || [];
	const at = op.at.map((value) => Math.round(value * 1000) / 1000) as [number, number, number];
	const along = op.along.map((value) => Math.round((value / length) * 10000) / 10000) as [number, number, number];
	if (picks.some((pick) => samePickedEdge(pick, at, along))) throw new RebuildError('That edge is already picked');
	let number = 1;
	while (picks.some((pick) => pick.id === `e${number}`)) number += 1;
	const amount = `${feature.id}.e${number}`;
	const fallback = picks.length ? document.parameters[picks[picks.length - 1].amount] : document.parameters[feature.type === 'fillet' ? feature.radius : feature.distance];
	document.parameters[amount] = op.amount ?? (Number(fallback) > 0 ? Number(fallback) : 2);
	feature.edges = [...picks, { id: `e${number}`, at, along, amount }];
	return feature.id;
}

/** True when this pick is the same edge. A corner shared with another edge is not the same edge. */
export function samePickedEdge(pick: { at?: [number, number, number]; along?: [number, number, number] }, at: [number, number, number], along: [number, number, number]): boolean {

	if (!pick.at) return false;

	const gap = Math.hypot(pick.at[0] - at[0], pick.at[1] - at[1], pick.at[2] - at[2]);
	if (gap >= 0.01) return false;

	if (!pick.along) return true;

	const dot = Math.abs(pick.along[0] * along[0] + pick.along[1] * along[1] + pick.along[2] * along[2]);
	return dot > 0.9;
}

export type Trim = Extract<Feature, { type: 'fillet' | 'chamfer' }>;

export function addTrim(document: CadDocument, op: EdgeOp): Trim {
	const found = trimTarget(document, op.body);
	const subject = trimSubject(document, op.target) || found?.solid;
	if (!found || !subject) throw new RebuildError(op.kind === 'fillet' ? 'Round needs a solid' : 'Chamfer needs a solid');
	const id = nextFeatureId(document, op.kind);
	document.parameters[id] = op.amount ?? 2;
	const name = freeName(document, op.kind === 'fillet' ? 'Round' : 'Chamfer');
	const feature: Trim = op.kind === 'fillet'
		? { id, type: 'fillet', name, edge: `${subject.id}.edge`, radius: id, edges: [] }
		: { id, type: 'chamfer', name, edge: `${subject.id}.edge`, distance: id, edges: [] };
	document.features.push(feature);
	found.body.features.push(id);
	return feature;
}

/** The one solid a round or chamfer may trim: the part under the cursor, or the outermost merge, diff, or intersect that now holds it. */
export function trimSubject(document: CadDocument, asked?: string): Feature | undefined {
	if (!asked) return undefined;

	const feature = document.features.find((item) => item.id === asked);

	if (!feature || feature.type === 'fillet' || feature.type === 'chamfer' || feature.type === 'sketch') return undefined;

	let subject: Feature | undefined;
	if (isCompound(feature)) subject = feature;
	else {
		const compound = compoundAncestor(document, feature.id);
		if (compound) subject = compound;
		else {
			if (roundable(feature)) return feature;

			return undefined;
		}
	}
	let outer = compoundAncestor(document, subject.id);
	while (outer) {
		subject = outer;
		outer = compoundAncestor(document, subject.id);
	}
	return subject;
}

/** Takes one edge off a round or chamfer. The feature goes with its last edge. */
export function dropEdge(document: CadDocument, featureId: string, edgeId: string): void {
	const feature = document.features.find((item) => item.id === featureId);
	if (!feature || (feature.type !== 'fillet' && feature.type !== 'chamfer')) throw new RebuildError('Round or chamfer not found');
	const pick = feature.edges?.find((item) => item.id === edgeId);
	if (!pick) throw new RebuildError('Edge not found');
	if ((feature.edges || []).length === 1) {
		removePart(document, 'feature', feature.id);
		return;
	}
	feature.edges = (feature.edges || []).filter((item) => item.id !== edgeId);
	delete document.parameters[pick.amount];
	if (pick.amount2) delete document.parameters[pick.amount2];
}

/** Sets how one picked edge is rounded or chamfered, and seeds the second size from the first. */
export function setEdgeMode(document: CadDocument, featureId: string, edgeId: string, mode: 'uniform' | 'edge' | 'side', flip?: boolean): void {
	const feature = document.features.find((item) => item.id === featureId);

	if (!feature || (feature.type !== 'fillet' && feature.type !== 'chamfer')) throw new RebuildError('Round or chamfer not found');

	const pick = feature.edges?.find((item) => item.id === edgeId);

	if (!pick) throw new RebuildError('Edge not found');

	if (feature.type === 'fillet' && mode === 'side') throw new RebuildError('Round uses Uniform or Edge');

	if (feature.type === 'chamfer' && mode === 'edge') throw new RebuildError('Chamfer uses Uniform or Side');

	pick.mode = mode;
	if (mode === 'uniform') {
		delete pick.flip;

		return;
	}
	if (!pick.amount2) {
		pick.amount2 = `${pick.amount}.b`;
		document.parameters[pick.amount2] = Number(document.parameters[pick.amount]) || 2;
	}
	if (flip !== undefined) pick.flip = flip;
}
