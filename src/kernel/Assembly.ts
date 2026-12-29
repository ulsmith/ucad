import { Body, CadDocument, Instance, Mesh, Parameters, Placement } from '@/types/model';
import { identityPlacement, composePlacements, isIdentityPlacement } from '@/kernel/placementMath';
import { RebuildError } from '@/kernel/RebuildError';

export function isAssembly(document: CadDocument | null | undefined): boolean {
	return document?.kind === 'assembly';
}

export function createAssembly(id: string, name = 'Assembly'): CadDocument {
	return {
		id,
		name,
		kind: 'assembly',
		kernel: 'opencascade',
		version: 1,
		parameters: { width: 0, depth: 0, thickness: 0, hole: 0, fillet: 0 },
		features: [],
		bodies: [],
		instances: [],
		topology: { faces: [], edges: [] },
		mesh: { positions: [], indices: [], groups: [] },
		layer: { z: 0, loops: [] },
		print: { layerHeight: 0.2, lineWidth: 0.45, walls: 2, infill: 3 },
		slice: { dirty: false, stamp: '', layers: [] },
		updated: new Date().toISOString(),
	};
}

/** Copy the solid meshes from a part or a nested assembly. An empty source is allowed, so it can be inserted before it has a shape. */
export function copyInstanceBodies(source: CadDocument): Body[] {
	if (isAssembly(source)) return flattenAssembly(source);
	const bodies = (source.bodies || []).filter((body) => body.mesh?.indices?.length);
	return bodies.map((body) => ({
		id: body.id,
		name: body.name,
		features: [...body.features],
		placement: { ...body.placement },
		mesh: cloneMesh(body.mesh as Mesh),
		...(body.colour ? { colour: body.colour } : {}),
	}));
}

/** Solids from an assembly, with each nested pose already applied. */
function flattenAssembly(source: CadDocument): Body[] {
	const rows: Body[] = [];
	for (const instance of source.instances || []) {
		for (const body of instance.bodies || []) {
			if (!body.mesh?.indices?.length) continue;
			const colour = instance.colour || body.colour;
			rows.push({
				id: `${instance.id}:${body.id}`,
				name: body.name || instance.name,
				features: [],
				placement: composePlacements(instance.placement, body.placement),
				mesh: cloneMesh(body.mesh as Mesh),
				...(colour ? { colour } : {}),
			});
		}
	}
	return rows;
}

/** True when `source` is `targetId`, or an assembly that holds that assembly at any depth. */
export async function holdsAssembly(
	source: CadDocument,
	targetId: string,
	read: (id: string) => Promise<CadDocument | null> = async () => null,
	seen?: Set<string>,
): Promise<boolean> {
	if (source.id === targetId) return true;
	if (!isAssembly(source)) return false;
	const walked = seen || new Set<string>();
	if (walked.has(source.id)) return false;
	walked.add(source.id);
	for (const instance of source.instances || []) {
		if (instance.source === targetId) return true;
		const nested = await read(instance.source);
		if (nested && await holdsAssembly(nested, targetId, read, walked)) return true;
	}
	return false;
}

/** The part tree at the version copied into the assembly. The part file stays the source. */
export function copyInstanceTree(source: CadDocument): {
	features: CadDocument['features'];
	folders: { id: string; name: string }[];
	parameters: Parameters;
	muted?: string[];
	rollback?: string;
} {
	return {
		features: structuredClone(source.features || []),
		folders: structuredClone(source.folders || []),
		// A spread loses the required parameter names because Parameters also allows any number.
		parameters: { ...source.parameters } as Parameters,
		...(source.muted?.length ? { muted: [...source.muted] } : {}),
		...(source.rollback ? { rollback: source.rollback } : {}),
	};
}

export function nextInstanceId(document: CadDocument): string {
	let highest = 0;
	for (const instance of document.instances || []) {
		const match = /^part-(\d+)$/.exec(instance.id);
		if (match) highest = Math.max(highest, Number(match[1]));
	}
	return `part-${highest + 1}`;
}

/** A new insert sits on the origin, at the centre of the assembly. */
export function seatInstance(document: CadDocument): Placement {
	void document;
	return identityPlacement();
}

/** Flatten instances into display bodies with composed world placements. */
export function assemblyBodies(document: CadDocument): Body[] {
	const rows: Body[] = [];
	for (const instance of document.instances || []) {
		for (const body of instance.bodies || []) {
			if (!body.mesh?.indices?.length) continue;
			const colour = instance.colour || body.colour;
			rows.push({
				id: `${instance.id}:${body.id}`,
				name: body.name || instance.name,
				features: [],
				placement: composePlacements(instance.placement, body.placement),
				mesh: body.mesh,
				...(colour ? { colour } : {}),
			});
		}
	}
	return rows;
}

export function instancePlacementOf(document: CadDocument, instanceId: string, placement: Partial<Placement>): Placement {
	const instance = document.instances?.find((item) => item.id === instanceId);
	const current = instance?.placement;
	return {
		x: Number.isFinite(placement.x) ? Number(placement.x) : current?.x || 0,
		y: Number.isFinite(placement.y) ? Number(placement.y) : current?.y || 0,
		z: Number.isFinite(placement.z) ? Number(placement.z) : current?.z || 0,
		rx: Number.isFinite(placement.rx) ? Number(placement.rx) : current?.rx || 0,
		ry: Number.isFinite(placement.ry) ? Number(placement.ry) : current?.ry || 0,
		rz: Number.isFinite(placement.rz) ? Number(placement.rz) : current?.rz || 0,
	};
}

export function buildInstance(document: CadDocument, source: CadDocument, id?: string, name?: string): Instance {
	if (source.id === document.id) throw new RebuildError('An assembly cannot insert itself');
	const instanceId = id || nextInstanceId(document);
	if ((document.instances || []).some((item) => item.id === instanceId)) throw new RebuildError('That part is already listed');
	return {
		id: instanceId,
		name: (name || source.name || 'Part').trim().slice(0, 120) || 'Part',
		source: source.id,
		version: source.version,
		placement: seatInstance(document),
		bodies: copyInstanceBodies(source),
		...copyInstanceTree(source),
	};
}

/** Puts one inserted part ahead of `before`, or last when `before` is empty. */
export function orderInstances(document: CadDocument, id: string, before: string): CadDocument {
	const instances = document.instances || [];
	const moving = instances.find((item) => item.id === id);
	if (!moving) throw new RebuildError('Inserted part not found');
	const rest = instances.filter((item) => item.id !== id);
	if (before && !rest.some((item) => item.id === before)) throw new RebuildError('Drop onto a part');
	const index = before ? rest.findIndex((item) => item.id === before) : rest.length;
	const next = [...rest];
	next.splice(index, 0, moving);
	if (next.length === instances.length && next.every((item, place) => item.id === instances[place].id)) return document;
	document.instances = next;
	return document;
}

export function refreshInstance(instance: Instance, source: CadDocument): Instance {
	const tree = copyInstanceTree(source);
	const next: Instance = {
		...instance,
		name: instance.name || source.name,
		source: source.id,
		version: source.version,
		bodies: copyInstanceBodies(source),
		features: tree.features,
		folders: tree.folders,
		parameters: tree.parameters,
	};
	if (tree.muted) next.muted = tree.muted;
	else delete next.muted;
	if (tree.rollback) next.rollback = tree.rollback;
	else delete next.rollback;
	return next;
}

function cloneMesh(mesh: Mesh): Mesh {
	return {
		positions: Array.from(mesh.positions),
		indices: Array.from(mesh.indices),
		groups: mesh.groups ? mesh.groups.map((group) => ({ ...group })) : undefined,
		parts: mesh.parts ? mesh.parts.map((part) => ({ ...part })) : undefined,
	};
}

export { isIdentityPlacement, composePlacements };
