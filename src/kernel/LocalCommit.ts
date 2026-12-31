import { Body, CadDocument, Mesh, Op, PlacementInput, PrintSettings, Pull, SketchEdit, SketchFeature } from '@/types/model';
import { applyOp, arranges, changesGeometry, inverse, placementOf } from '@/kernel/Ops';
import { createBlank, PartCommand } from '@/kernel/Part';
import { assemblyBodies, buildInstance, createAssembly, holdsAssembly, isAssembly, refreshInstance } from '@/kernel/Assembly';
import { copyKept } from '@/kernel/meshCopy';
import { crossBodyDiff, ensureBodies } from '@/kernel/Migrate';
import { applyPoint, composePlacements, identityPlacement, isIdentityPlacement } from '@/kernel/placementMath';
import { compoundBodies } from '@/kernel/Geometry';
import { compoundDocument, createBlend, createBracket, createHook, createPlate, fuseDocument, meshToStl, RebuildError, rebuild, refillAssemblyMeshes, shownBody, sliceMesh, solidPlan } from '@/kernel/Plate';
import { itemOwning } from '@/kernel/SketchItems';

export class CommitError extends Error {
	status: number;

	constructor(message: string, status = 400) {
		super(message);
		this.name = 'CommitError';
		this.status = status;
	}
}

export type StoredOp = { version: number; op: Op; undo: Op };

export type CommitResult = {
	stored: CadDocument;
	reply: CadDocument;
	recorded: StoredOp[];
	note?: string;
};

const labels = { plate: 'Plate', bracket: 'Bracket', hook: 'Hook', blend: 'Blend', blank: 'Part', assembly: 'Assembly' };
const makers = { plate: createPlate, bracket: createBracket, hook: createHook, blend: createBlend, blank: createBlank, assembly: createAssembly };

export function partName(name: string | undefined, fallback: string): string {
	const label = (name || '').trim().slice(0, 120);
	return label || fallback;
}

export async function makePart(id: string, name: string | undefined, kind: keyof typeof makers = 'blank'): Promise<CadDocument> {
	const document = makers[kind](id, partName(name, labels[kind]));
	if (kind === 'assembly') return document;
	return rebuilt(document, document.version || 1);
}

export async function importSolid(id: string, solid: { format: 'stl' | 'step'; data: string }, name?: string): Promise<CadDocument> {
	const label = partName(name, solid.format === 'step' ? 'STEP' : 'STL');
	const document = createBlank(id, label);
	document.features.push({ id: 'import-1', type: 'import', name: solid.format === 'step' ? 'STEP' : 'STL', format: solid.format, data: solid.data });
	document.bodies.push({ id: 'body-1', features: ['import-1'], placement: identityPlacement() });
	try {
		return await rebuilt(document, 1);
	} catch (error) {
		const message = error instanceof Error ? error.message : '';
		throw new CommitError(message.replace(/^import-1: /, '') || `Could not read that ${solid.format === 'step' ? 'STEP' : 'STL'} file`, 400);
	}
}

export async function importPart(id: string, raw: unknown, name?: string): Promise<CadDocument> {
	const source = fileDocument(raw);
	if (!source) throw new CommitError('That file is not a Cad part', 400);
	const label = partName(name || String(source.name || ''), 'Part');
	const blank = createBlank(id, label);
	const kept = Number(source.version);
	const version = Number.isFinite(kept) && kept >= 1 ? kept : 1;
	const document = ensureBodies({
		...blank,
		...source,
		id,
		name: label,
		kernel: 'opencascade',
		version,
		updated: new Date().toISOString(),
	} as CadDocument).document;
	// An assembly shows copied part meshes. There is no feature tree to rebuild here.
	// A file that saved the tree without triangles is rebuilt from that tree.
	if (isAssembly(document)) {
		document.kind = 'assembly';
		document.instances = document.instances || [];
		document.version = version;
		clearSlice(document);
		await refillAssemblyMeshes(document);
		return document;
	}
	try {
		const built = await rebuilt(document, version);
		built.id = id;
		built.name = label;
		return built;
	} catch (error) {
		if (error instanceof CommitError) throw error;
		throw new CommitError('That file is not a Cad part', 400);
	}
}

export function featureOp(command: PartCommand): Op {
	const named = !!command.target || !!command.tool || !!command.tools?.length;
	if (!named && command.command === 'merge') return { type: 'merge', a: '', b: '' };
	if (!named && command.command === 'diff') return { type: 'diff', a: '', b: '' };
	return { type: 'feature', command };
}

export function replyIsFull(op: Op): boolean {
	return op.type === 'feature' || op.type === 'restore' || op.type === 'merge' || op.type === 'diff' || op.type === 'duplicate' || op.type === 'paste' || op.type === 'offset' || op.type === 'shift' || op.type === 'order' || op.type === 'mute' || op.type === 'rollback' || op.type === 'remove' || op.type === 'edge' || op.type === 'unedge' || op.type === 'edgemode' || op.type === 'configurations' || op.type === 'tie';
}

/** Apply the same edits the API would, and rebuild here. `stored` is the part to keep. `reply` is what the route returns. */
export async function commitDocument(document: CadDocument, ops: Op[], expected: number, full: boolean): Promise<CommitResult> {
	if (document.version !== expected) throw new CommitError('The part changed in another tab', 409);
	const next = copyKept(document);
	const recorded: StoredOp[] = [];
	let version = expected;
	try {
		for (const op of ops) {
			const undo = inverse(op, next);
			applyOp(next, op);
			version += 1;
			recorded.push({ version, op, undo });
		}
	} catch (error) {
		throw asCommit(error);
	}
	next.version = version;
	next.updated = new Date().toISOString();
	// An assembly has no feature tree. A pivot offset is a stored number, not a rebuild.
	const storedParameters = isAssembly(next) && ops.length > 0 && ops.every((op) => op.type === 'set');
	const geometry = ops.some(changesGeometry) && !storedParameters;
	const placeOnly = ops.length === 1 && ops[0].type === 'place';
	const placeInstance = placeOnly && ops[0].type === 'place' && !!ops[0].instance;
	const arranged = ops.length > 0 && ops.every(arranges);
	let stored = next;
	let changed: string[] = [];
	let note = '';
	if (placeOnly && !placeInstance) {
		stored.layer = sectionLayer(stored);
		clearSlice(stored);
	} else if (placeInstance || arranged || !geometry) {
		clearSlice(stored);
	} else {
		if (isAssembly(stored)) throw new CommitError('An assembly has no features to rebuild', 400);
		try {
			const built = await rebuild(stored, driveOf(stored, ops), settleOf(ops));
			built.document.version = version;
			built.document.updated = next.updated;
			clearSlice(built.document);
			stored = built.document;
			changed = built.changed;
			note = built.note || '';
		} catch (error) {
			throw asCommit(error);
		}
	}
	const reply = placeOnly
		? withoutMeshes(stored)
		: full || !geometry
			? stored
			: replyChanged(stored, changed);
	return { stored, reply, recorded, ...(note ? { note } : {}) };
}

/** Undo and redo replay one stored edit and return the whole part. */
export async function replayDocument(document: CadDocument, op: Op, version: number): Promise<CadDocument> {
	const next = copyKept(document);
	try {
		applyOp(next, op);
	} catch (error) {
		throw asCommit(error);
	}
	next.version = version;
	next.updated = new Date().toISOString();
	if (op.type === 'place' || arranges(op) || !changesGeometry(op) || (op.type === 'set' && isAssembly(next))) {
		clearSlice(next);
		if (op.type === 'place') next.layer = sectionLayer(next);
		return next;
	}
	if (isAssembly(next)) {
		// An assembly stores the part meshes it shows. Replaying a saved tree, including undo, keeps those meshes.
		if (op.type === 'restore') {
			clearSlice(next);
			return next;
		}
		throw new CommitError('An assembly has no features to rebuild', 400);
	}
	return rebuilt(next, version, driveOf(next, [op]), settleOf([op]));
}

/** Item refs and solid ids named by these edits. Rebuild holds those, and constrained partners follow. */
export function driveOf(document: CadDocument, ops: Op[]): string[] {
	const ids = new Set<string>();
	for (const op of ops) {
		if (op.type === 'set') addSetDrive(document, op.name, ids);
		if (op.type === 'offset') ids.add(op.feature);
		if (op.type === 'sketch') addSketchDrive(document, op.edit, ids);
		if (op.type === 'tie' && op.a && !op.remove) ids.add(op.a);
	}
	return [...ids];
}

/** A size or pose parameter names the item or solid that should drive. */
function addSetDrive(document: CadDocument, name: string, ids: Set<string>): void {
	const item = /^([^.]+)\.([^.]+)\.[^.]+$/.exec(name);
	if (item) {
		const sketch = document.features.find((feature): feature is SketchFeature => feature.id === item[1] && feature.type === 'sketch');
		if (sketch?.items?.some((entry) => entry.id === item[2])) {
			ids.add(`${sketch.id}:${item[2]}`);
			return;
		}
	}
	const solid = /^([^.]+)\./.exec(name);
	if (solid && document.features.some((feature) => feature.id === solid[1] && feature.type !== 'sketch')) ids.add(solid[1]);
}

/** A drag, shift, or turn names the sketch item that should drive. */
function addSketchDrive(document: CadDocument, edit: SketchEdit, ids: Set<string>): void {
	const sketch = document.features.find((feature): feature is SketchFeature => feature.type === 'sketch' && (!edit.sketch || feature.id === edit.sketch));

	if (!sketch) return;
	if (edit.drag) {
		const owner = itemOwning(sketch, edit.drag.point);
		if (owner) ids.add(`${sketch.id}:${owner.id}`);
	}
	if (edit.shift) {
		for (const point of edit.shift.points) {
			const owner = itemOwning(sketch, point.id);
			if (owner) ids.add(`${sketch.id}:${owner.id}`);
		}
	}
	if (edit.turn) ids.add(`${sketch.id}:${edit.turn.item}`);
	if (edit.constraint) addConstraintDrive(sketch, edit.constraint, ids);
}

/** The first pick of a new constraint is the driver. */
function addConstraintDrive(sketch: SketchFeature, constraint: NonNullable<SketchEdit['constraint']>, ids: Set<string>): void {
	const first = 'line' in constraint && constraint.line
		? constraint.line
		: 'point' in constraint && constraint.point
			? constraint.point
			: 'a' in constraint
				? constraint.a
				: '';
	const owner = first ? itemOwning(sketch, first) : undefined;

	if (owner) ids.add(`${sketch.id}:${owner.id}`);
}

/** True when a new constraint should settle, keeping sizes the constraint does not own. */
function settleOf(ops: Op[]): boolean {
	return ops.some((op) => (op.type === 'sketch' && !!op.edit.constraint) || (op.type === 'tie' && !op.remove));
}

export function updateOps(document: CadDocument, parameters: Record<string, number>, sketch?: SketchEdit, pull?: Pull, print?: Partial<PrintSettings>, placement?: PlacementInput): Op[] {
	const printing = !!print && Object.keys(print).length > 0;
	if (placement && !sketch && !pull && !printing && !Object.keys(parameters).length) {
		if (placement.instance) {
			const instance = document.instances?.find((item) => item.id === placement.instance);
			if (!instance) throw new CommitError('Inserted part not found', 404);
			return [{ type: 'place', instance: placement.instance, placement: placementOf(document, placement.instance, placement) }];
		}
		return [{ type: 'place', body: placement.body, placement: placementOf(document, placement.body || '', placement) }];
	}
	const mapped = !sketch && !pull && !printing ? placementFromParameters(document, parameters) : null;
	if (mapped?.body) return [{ type: 'place', body: mapped.body, placement: placementOf(document, mapped.body, mapped) }];
	const ops: Op[] = [];
	for (const [name, value] of Object.entries(parameters)) {
		if (typeof value === 'number' && Number.isFinite(value)) ops.push({ type: 'set', name, value });
	}
	if (sketch) ops.push({ type: 'sketch', edit: sketch });
	if (pull) ops.push({ type: 'pull', pull });
	if (printing && print) ops.push({ type: 'print', print });
	if (!ops.length) throw new CommitError('Nothing to update', 400);
	return ops;
}

export async function insertPart(
	document: CadDocument,
	source: CadDocument,
	version?: number,
	read: (id: string) => Promise<CadDocument | null> = async () => null,
): Promise<{ op: Op }> {
	if (!isAssembly(document)) throw new CommitError('Only an assembly can insert a part', 400);
	if ((version ?? document.version) !== document.version) throw new CommitError('The part changed in another tab', 409);
	const ready = await readySource(source);
	if (await holdsAssembly(ready, document.id, read)) throw new CommitError(ready.id === document.id ? 'An assembly cannot insert itself' : 'An assembly cannot contain itself', 400);
	try {
		return { op: { type: 'insert', instance: buildInstance(document, ready) } };
	} catch (error) {
		throw asCommit(error);
	}
}

export async function updateInstance(
	document: CadDocument,
	instanceId: string,
	source: CadDocument,
	version?: number,
	read: (id: string) => Promise<CadDocument | null> = async () => null,
): Promise<{ op: Op }> {
	if (!isAssembly(document)) throw new CommitError('Only an assembly can update an inserted part', 400);
	if ((version ?? document.version) !== document.version) throw new CommitError('The part changed in another tab', 409);
	const instance = document.instances?.find((item) => item.id === instanceId);
	if (!instance) throw new CommitError('Inserted part not found', 404);
	const ready = await readySource(source);
	if (await holdsAssembly(ready, document.id, read)) throw new CommitError(ready.id === document.id ? 'An assembly cannot insert itself' : 'An assembly cannot contain itself', 400);
	const next = refreshInstance(instance, ready);
	return {
		op: {
			type: 'update',
			instance: instanceId,
			source: next.source,
			version: next.version,
			name: next.name,
			bodies: next.bodies,
			features: next.features,
			folders: next.folders,
			parameters: next.parameters,
			muted: next.muted || [],
			rollback: next.rollback || '',
		},
	};
}

/** A nested assembly is copied after its missing meshes are rebuilt. The stored source file is left alone. */
async function readySource(source: CadDocument): Promise<CadDocument> {
	if (!isAssembly(source)) return source;
	const copy = copyKept(source);
	await refillAssemblyMeshes(copy);
	return copy;
}

export async function hiddenMesh(document: CadDocument, bodyId: string, hidden: string[]): Promise<Mesh> {
	try {
		return await shownBody(structuredClone(document), bodyId, hidden);
	} catch (error) {
		throw asCommit(error);
	}
}

export async function exportStl(document: CadDocument): Promise<string> {
	return meshToStl(document.name, await meshForExport(structuredClone(document)));
}

export async function exportStep(document: CadDocument, read: (id: string) => Promise<CadDocument | null> = async () => null): Promise<string> {
	const copy = structuredClone(document);
	if (isAssembly(copy)) return assemblyStep(copy, read);
	const moved = copy.bodies.some((body) => !isIdentityPlacement(body.placement));
	const single = copy.bodies.length <= 1 && !crossBodyDiff(copy) && !moved;
	if (single) {
		const built = await rebuild(copy);
		if (built.step) return built.step;
	}
	if (crossBodyDiff(copy)) return (await fuseDocument(copy)).step;
	const compound = await compoundDocument(copy);
	return compound.step;
}

async function assemblyStep(document: CadDocument, read: (id: string) => Promise<CadDocument | null>): Promise<string> {
	const bodies: { id: string; recipe: import('@/kernel/Geometry').SolidRecipe }[] = [];
	const placements: CadDocument['bodies'][number]['placement'][] = [];
	await gatherAssemblyStep(document, identityPlacement(), '', bodies, placements, read, new Set([document.id]));
	if (!bodies.length) throw new CommitError('The assembly has no solid', 400);
	const built = await compoundBodies(document.id, bodies, placements);
	if (!built.step) throw new CommitError('The assembly has no solid', 400);
	return built.step;
}

/** Collect STEP solids from parts, walking a nested assembly when an insert is itself an assembly. */
async function gatherAssemblyStep(
	document: CadDocument,
	outer: CadDocument['bodies'][number]['placement'],
	prefix: string,
	bodies: { id: string; recipe: import('@/kernel/Geometry').SolidRecipe }[],
	placements: CadDocument['bodies'][number]['placement'][],
	read: (id: string) => Promise<CadDocument | null>,
	seen: Set<string>,
): Promise<void> {
	for (const instance of document.instances || []) {
		const found = await read(instance.source);
		const source = found ? structuredClone(found) : null;
		if (!source) throw new CommitError(`Inserted part ${instance.name} is not on this computer`, 400);
		if (Number(source.version) !== instance.version) throw new CommitError(`${instance.name || instance.id} is newer than the copy in this assembly. Update it before exporting STEP.`, 400);
		const placed = composePlacements(outer, instance.placement);
		const path = prefix ? `${prefix}:${instance.id}` : instance.id;
		if (isAssembly(source)) {
			if (seen.has(source.id) || source.id === document.id) throw new CommitError('An assembly cannot contain itself', 400);
			seen.add(source.id);
			await gatherAssemblyStep(source, placed, path, bodies, placements, read, seen);
			seen.delete(source.id);
			continue;
		}
		const plan = solidPlan(source);
		for (let index = 0; index < plan.bodies.length; index += 1) {
			bodies.push({ id: `${path}:${plan.bodies[index].id}`, recipe: plan.bodies[index].recipe });
			placements.push(composePlacements(placed, plan.placements[index]));
		}
	}
}

async function rebuilt(document: CadDocument, version: number, drive: string[] = [], settle = false): Promise<CadDocument> {
	try {
		const built = await rebuild(document, drive, settle);
		built.document.version = version;
		built.document.updated = new Date().toISOString();
		clearSlice(built.document);
		return built.document;
	} catch (error) {
		throw asCommit(error);
	}
}

function asCommit(error: unknown): CommitError {
	if (error instanceof CommitError) return error;
	if (error instanceof RebuildError) return new CommitError(error.message, 400);
	if (error instanceof Error && error.message) return new CommitError(error.message, 400);
	return new CommitError('Open CASCADE rebuild failed', 400);
}

function clearSlice(document: CadDocument): void {
	document.slice = { dirty: false, stamp: '', layers: [] };
}

function fileDocument(raw: unknown): Record<string, unknown> | null {
	if (!raw || typeof raw !== 'object') return null;
	const record = raw as Record<string, unknown>;
	const nested = record.document;
	const source = nested && typeof nested === 'object' ? nested as Record<string, unknown> : record;
	if (!Array.isArray(source.features)) return null;
	return source;
}

function replyChanged(document: CadDocument, changed: string[]): CadDocument {
	const diff = crossBodyDiff(document);
	return {
		...document,
		mesh: diff && document.mesh?.indices.length ? document.mesh : { positions: [], indices: [], groups: [] },
		bodies: document.bodies.filter((body) => changed.includes(body.id)),
	};
}

function withoutMesh(body: Body): Body {
	const next = { ...body };
	delete next.mesh;
	delete next.stepHashes;
	return next;
}

function withoutMeshes(document: CadDocument): CadDocument {
	return {
		...document,
		mesh: { positions: [], indices: [], groups: [] },
		bodies: document.bodies.map(withoutMesh),
		instances: document.instances?.map((instance) => ({
			...instance,
			bodies: instance.bodies.map(withoutMesh),
		})),
	};
}

function placementFromParameters(document: CadDocument, parameters: Record<string, number>): PlacementInput | null {
	const names = Object.keys(parameters);
	if (!names.length) return null;
	let bodyId = '';
	const next: PlacementInput = { body: '', x: 0, y: 0, z: 0 };
	for (const name of names) {
		const match = /^(.*)\.(x|y|z|rx|ry|rz)$/.exec(name);
		if (!match) return null;
		const feature = document.features.find((item) => item.id === match[1]);
		if (!feature || !('type' in feature)) return null;
		if ('x' in feature && (feature.x || feature.y || feature.z)) return null;
		const body = document.bodies.find((item) => item.features.includes(feature.id));
		if (!body) return null;
		if (bodyId && bodyId !== body.id) return null;
		bodyId = body.id;
		next.body = body.id;
		next.x = body.placement.x;
		next.y = body.placement.y;
		next.z = body.placement.z;
		next.rx = body.placement.rx;
		next.ry = body.placement.ry;
		next.rz = body.placement.rz;
	}
	if (!bodyId) return null;
	for (const name of names) {
		const axis = name.slice(name.lastIndexOf('.') + 1) as 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz';
		next[axis] = parameters[name];
	}
	return next;
}

function sectionLayer(document: CadDocument): CadDocument['layer'] {
	const z = document.layer?.z || document.print.layerHeight / 2;
	const loops: number[][][] = [];
	const bodies = isAssembly(document) ? assemblyBodies(document) : document.bodies;
	for (const body of bodies) {
		if (!body.mesh?.indices.length) continue;
		const localZ = z - body.placement.z;
		for (const loop of sliceMesh(body.mesh, localZ)) loops.push(loop.map((point) => [point[0] + body.placement.x, point[1] + body.placement.y]));
	}
	return { z, loops };
}

async function meshForExport(document: CadDocument): Promise<Mesh> {
	if (isAssembly(document)) {
		const bodies = assemblyBodies(document);
		if (!bodies.length) return { positions: [], indices: [], groups: [] };
		if (bodies.length === 1) return placeMesh(bodies[0].mesh as Mesh, bodies[0].placement);
		return joinMeshes(bodies);
	}
	const moved = document.bodies.some((body) => !isIdentityPlacement(body.placement));
	const diff = crossBodyDiff(document);
	if (diff && !moved && document.mesh?.indices.length) return document.mesh;
	if (diff) return (await fuseDocument(document)).mesh;
	const bodies = document.bodies.filter((body) => body.mesh?.indices.length);
	if (bodies.length > 1) return joinMeshes(bodies);
	if (bodies.length === 1 && moved) return placeMesh(bodies[0].mesh as Mesh, bodies[0].placement);
	if (!moved && document.mesh?.indices.length) return document.mesh;
	if (bodies.length === 1) return bodies[0].mesh as Mesh;
	return (await fuseDocument(document)).mesh;
}

function placeMesh(mesh: Mesh, placement: CadDocument['bodies'][number]['placement']): Mesh {
	if (isIdentityPlacement(placement)) return mesh;
	const positions: number[] = [];
	for (let index = 0; index < mesh.positions.length; index += 3) {
		const point = applyPoint(placement, [mesh.positions[index], mesh.positions[index + 1], mesh.positions[index + 2]]);
		positions.push(point[0], point[1], point[2]);
	}
	return { positions, indices: Array.from(mesh.indices), groups: mesh.groups };
}

function joinMeshes(bodies: CadDocument['bodies']): Mesh {
	const positions: number[] = [];
	const indices: number[] = [];
	let offset = 0;
	for (const body of bodies) {
		if (!body.mesh?.indices.length) continue;
		const placed = placeMesh(body.mesh, body.placement);
		for (const value of placed.positions) positions.push(value);
		for (const index of placed.indices) indices.push(index + offset);
		offset += placed.positions.length / 3;
	}
	return { positions, indices, groups: [] };
}
