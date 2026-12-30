import { openDB, type DBSchema } from 'idb';
import { shareMeshes } from '@/kernel/meshCopy';
import { dropDocumentOps, queuedOps } from '@/service/queue';
import { Person } from '@/service/mode';

export type HistoryEntry = {
	version: number;
	op: { type: string; [key: string]: unknown };
	undo: { type: string; [key: string]: unknown };
	queueId?: number;
};

export type StoredPart = {
	key: string;
	id: string;
	desk: 'guest' | 'account';
	name: string;
	folder: string;
	updated: string;
	kind: 'part' | 'assembly';
	version: number;
	serverVersion: number;
	shared: boolean;
	bornLocal: boolean;
	document: Record<string, any> | null;
	history: HistoryEntry[];
	redo: HistoryEntry[];
};

export type StoredFolder = {
	key: string;
	id: string;
	desk: 'guest' | 'account';
	name: string;
	parent: string;
};

type MetaRow = {
	id: string;
	user?: Person;
	desk?: StoredPart['desk'];
	part?: string;
	name?: string;
	folder?: string;
	updated?: string;
	kind?: StoredPart['kind'];
	version?: number;
	shared?: boolean;
	bytes?: number;
};

interface DeskDB extends DBSchema {
	parts: { key: string; value: StoredPart; indexes: { 'by-desk': string } };
	folders: { key: string; value: StoredFolder; indexes: { 'by-desk': string } };
	meta: { key: string; value: MetaRow };
	handles: { key: string; value: { id: string; handle: FileSystemFileHandle } };
}

const database = openDB<DeskDB>('cad-desk', 1, {
	upgrade(db) {
		const parts = db.createObjectStore('parts', { keyPath: 'key' });
		parts.createIndex('by-desk', 'desk');
		const folders = db.createObjectStore('folders', { keyPath: 'key' });
		folders.createIndex('by-desk', 'desk');
		db.createObjectStore('meta', { keyPath: 'id' });
		db.createObjectStore('handles', { keyPath: 'id' });
	},
});

function partKey(desk: StoredPart['desk'], id: string) {
	return `${desk}:${id}`;
}

function summaryKey(desk: StoredPart['desk'], id: string) {
	return `part:${desk}:${id}`;
}

export async function listParts(desk: StoredPart['desk']): Promise<StoredPart[]> {
	const db = await database;
	const rows = await db.getAllFromIndex('parts', 'by-desk', desk);
	return rows.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
}

/** The small rows the file list needs, without loading each part. */
export async function listSummaries(desk: StoredPart['desk']) {
	await fillSummaries(desk);
	const db = await database;
	const rows = await db.getAll('meta');
	return rows
		.filter((row) => row.desk === desk && typeof row.part === 'string')
		.map((row) => ({
			id: String(row.part),
			name: String(row.name || ''),
			updated: String(row.updated || ''),
			folder: String(row.folder || ''),
			kind: row.kind,
			version: row.version,
			shared: row.shared,
			bytes: row.bytes,
		}))
		.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
}

export async function listFolders(desk: StoredFolder['desk']): Promise<StoredFolder[]> {
	const db = await database;
	const rows = await db.getAllFromIndex('folders', 'by-desk', desk);
	return rows.sort((a, b) => a.name.localeCompare(b.name));
}

export async function readPart(desk: StoredPart['desk'], id: string): Promise<StoredPart | null> {
	const db = await database;
	return (await db.get('parts', partKey(desk, id))) || null;
}

export async function savePart(part: StoredPart): Promise<void> {
	shareMeshes(part);
	const db = await database;
	await db.put('parts', { ...part, key: partKey(part.desk, part.id) });
	await db.put('meta', summaryRow(part));
}

/** A queued edit reached the account, so a later offline undo must not replay it. */
export async function dropSyncedHistory(id: string, queueId: number): Promise<void> {
	const part = await readPart('account', id);
	if (!part) return;
	const history = (part.history || []).filter((item) => item.queueId !== queueId);
	const redo = (part.redo || []).filter((item) => item.queueId !== queueId);
	if (history.length === (part.history || []).length && redo.length === (part.redo || []).length) return;
	await savePart({ ...part, history, redo });
}

export async function removePart(desk: StoredPart['desk'], id: string, keepQueue = false): Promise<void> {
	const db = await database;
	await db.delete('parts', partKey(desk, id));
	await db.delete('meta', summaryKey(desk, id));
	if (!keepQueue) await dropDocumentOps(id);
}

export async function saveFolder(folder: StoredFolder): Promise<void> {
	const db = await database;
	await db.put('folders', { ...folder, key: partKey(folder.desk, folder.id) });
}

export async function removeFolder(desk: StoredFolder['desk'], id: string): Promise<void> {
	const db = await database;
	await db.delete('folders', partKey(desk, id));
	const parts = await listParts(desk);
	for (const part of parts) {
		if (part.folder !== id) continue;
		part.folder = '';
		if (part.document) part.document.folder = '';
		await savePart(part);
	}
}

export async function rememberUser(user: Person): Promise<void> {
	const db = await database;
	await db.put('meta', { id: 'user', user });
}

export async function cachedUser(): Promise<Person | null> {
	const db = await database;
	const row = await db.get('meta', 'user');
	return row?.user || null;
}

export async function forgetUser(): Promise<void> {
	const db = await database;
	await db.delete('meta', 'user');
}

export async function clearAccount(): Promise<void> {
	const parts = await listParts('account');
	for (const part of parts) await removePart('account', part.id);
	const folders = await listFolders('account');
	for (const folder of folders) await removeFolder('account', folder.id);
	await forgetUser();
}

/** Keep unsynced account parts when sign-in ends, so the work is still on this computer. */
export async function salvageAccount(): Promise<number> {
	const parts = await listParts('account');
	let kept = 0;
	for (const part of parts) {
		const pending = await queuedOps(part.id);
		if (!part.bornLocal && !pending.length) continue;
		if (!part.document) continue;
		await savePart({ ...part, desk: 'guest', bornLocal: false, serverVersion: Number(part.document.version) || 1 });
		kept += 1;
	}
	return kept;
}

export async function rememberHandle(id: string, handle: FileSystemFileHandle): Promise<void> {
	const db = await database;
	await db.put('handles', { id, handle });
}

export async function forgetHandle(id: string): Promise<void> {
	const db = await database;
	await db.delete('handles', id);
}

export async function handleFor(id: string): Promise<FileSystemFileHandle | null> {
	const db = await database;
	const row = await db.get('handles', id);
	return row?.handle || null;
}

const storedSizes = new Map<string, { updated: string; bytes: number }>();

function storedBytes(part: StoredPart): number | undefined {
	if (!part.document) return undefined;
	const updated = part.updated || '';
	const hit = storedSizes.get(part.id);
	if (hit && hit.updated === updated) return hit.bytes;
	const bytes = new TextEncoder().encode(JSON.stringify(part.document)).length;
	storedSizes.set(part.id, { updated, bytes });
	return bytes;
}

export function summaries(parts: StoredPart[]) {
	return parts.map((part) => ({
		id: part.id,
		name: part.name,
		updated: part.updated,
		folder: part.folder || '',
		kind: part.kind,
		version: part.version,
		shared: part.shared,
		bytes: storedBytes(part),
	}));
}

/** The summary row stored beside a saved part. */
function summaryRow(part: StoredPart): MetaRow {
	return {
		id: summaryKey(part.desk, part.id),
		desk: part.desk,
		part: part.id,
		name: part.name,
		folder: part.folder || '',
		updated: part.updated,
		kind: part.kind,
		version: part.version,
		shared: part.shared,
		bytes: storedBytes(part),
	};
}

/** Write summary rows for parts saved before those rows existed. */
async function fillSummaries(desk: StoredPart['desk']) {
	const db = await database;
	const keys = await db.getAllKeysFromIndex('parts', 'by-desk', desk);
	const missing: string[] = [];
	for (const key of keys) {
		const id = String(key).startsWith(`${desk}:`) ? String(key).slice(desk.length + 1) : '';

		if (!id) continue;
		const row = await db.get('meta', summaryKey(desk, id));
		if (!row?.part) missing.push(id);
	}

	if (!missing.length) return;
	for (const id of missing) {
		const part = await readPart(desk, id);
		if (part) await db.put('meta', summaryRow(part));
	}
}

export function folderRows(folders: StoredFolder[]) {
	return folders.map((folder) => ({ id: folder.id, name: folder.name, parent: folder.parent || '' }));
}

/** Remember a successful account response so a later outage can keep editing. */
export async function noteNetwork(path: string, method: string, data: unknown): Promise<void> {
	if (method === 'DELETE' && path.startsWith('/document/')) {
		await removePart('account', path.split('?')[0].split('/')[2] || '');
		return;
	}
	if (!data || typeof data !== 'object') return;
	const record = data as { documents?: Summary[]; folders?: FolderRow[]; id?: string; features?: unknown; name?: string };
	if (Array.isArray(record.documents)) {
		await noteSummaries(record.documents, record.folders || []);
		return;
	}
	if (typeof record.id === 'string' && Array.isArray(record.features)) await absorbDocument(record as Record<string, any>);
}

type Summary = { id: string; name: string; updated: string; folder?: string; kind?: string; version?: number; shared?: boolean };
type FolderRow = { id: string; name: string; parent?: string };

async function noteSummaries(documents: Summary[], folders: FolderRow[]) {
	const seen = new Set(documents.map((item) => item.id));
	for (const item of documents) {
		const existing = await readPart('account', item.id);
		await savePart({
			key: '',
			id: item.id,
			desk: 'account',
			name: item.name,
			folder: String(item.folder || ''),
			updated: item.updated,
			kind: item.kind === 'assembly' ? 'assembly' : 'part',
			version: existing?.document?.version || Number(item.version) || 1,
			serverVersion: existing?.serverVersion || Number(item.version) || 1,
			shared: !!item.shared,
			bornLocal: existing?.bornLocal || false,
			document: existing?.document || null,
			history: existing?.history || [],
			redo: existing?.redo || [],
		});
	}
	for (const part of await listParts('account')) {
		if (seen.has(part.id) || part.bornLocal || part.history.length) continue;
		const pending = await queuedOps(part.id);
		if (pending.length) continue;
		await removePart('account', part.id);
	}
	const db = await database;
	const current = await listFolders('account');
	for (const folder of current) await db.delete('folders', folder.key);
	for (const folder of folders) {
		await saveFolder({ key: '', id: folder.id, desk: 'account', name: folder.name, parent: folder.parent || '' });
	}
}

async function absorbDocument(incoming: Record<string, any>) {
	const existing = await readPart('account', incoming.id);
	const document = mergeDocument(existing?.document || null, incoming);
	await savePart({
		key: '',
		id: incoming.id,
		desk: 'account',
		name: String(incoming.name || existing?.name || 'Part'),
		folder: existing?.folder || '',
		updated: String(incoming.updated || new Date().toISOString()),
		kind: incoming.kind === 'assembly' ? 'assembly' : 'part',
		version: Number(document.version) || 1,
		serverVersion: Number(incoming.version) || existing?.serverVersion || 1,
		shared: existing?.shared || false,
		bornLocal: existing?.bornLocal || false,
		document,
		history: existing?.history || [],
		redo: existing?.redo || [],
	});
}

function mergeDocument(cached: Record<string, any> | null, incoming: Record<string, any>) {
	if (!cached) return incoming;
	const incomingBodies = Array.isArray(incoming.bodies) ? incoming.bodies : [];
	const cachedBodies = Array.isArray(cached.bodies) ? cached.bodies : [];
	const bare = incomingBodies.every((body: { mesh?: { indices?: unknown[] } }) => !body.mesh?.indices?.length);
	if (bare) {
		const meshes = new Map(cachedBodies.map((body: { id: string; mesh?: unknown }) => [body.id, body.mesh]));
		return {
			...incoming,
			mesh: incoming.mesh?.indices?.length ? incoming.mesh : cached.mesh,
			bodies: incomingBodies.map((body: { id: string; mesh?: { indices?: unknown[] } }) => ({
				...body,
				mesh: body.mesh?.indices?.length ? body.mesh : meshes.get(body.id),
			})),
		};
	}
	if (incomingBodies.length < cachedBodies.length) {
		const map = new Map<string, Record<string, any>>(cachedBodies.map((body: Record<string, any>) => [body.id, body]));
		for (const body of incomingBodies) {
			const previous = map.get(body.id);
			map.set(body.id, body.mesh?.indices?.length || !previous ? body : { ...previous, ...body, mesh: previous.mesh });
		}
		return { ...incoming, mesh: incoming.mesh?.indices?.length ? incoming.mesh : cached.mesh, bodies: [...map.values()] };
	}
	return { ...incoming, mesh: incoming.mesh?.indices?.length ? incoming.mesh : cached.mesh };
}
