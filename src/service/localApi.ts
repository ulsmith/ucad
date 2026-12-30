import '@/library/Kernel';
import { prepareFont } from '@/kernel/textOutline';
import { shellDocument } from '@/kernel/meshPack';
import {
	CommitError,
	commitDocument,
	exportStep,
	exportStl,
	featureOp,
	hiddenMesh,
	importPart,
	importSolid,
	insertPart,
	makePart,
	replayDocument,
	replyIsFull,
	updateInstance,
	updateOps,
} from '@/kernel/LocalCommit';
import type { Op } from '@/types/model';
import { dropDocumentOps, dropOp, enqueueOp } from '@/service/queue';
import { deskName, type DeskName } from '@/service/mode';
import { folderRows, listFolders, listParts, readPart, removeFolder, removePart, saveFolder, savePart, type StoredPart, summaries } from '@/service/desk';

type Call = { method?: string; body?: unknown };

const offlineFolders = 'Folders are available when you are signed in and online.';
const offlineShare = 'Sharing is available when you are signed in and online.';

export async function localCall(path: string, options: Call = {}, desk: DeskName = deskName()): Promise<any> {
	const method = (options.method || 'GET').toUpperCase();
	const url = new URL(path, 'http://cad.local');
	const name = url.pathname;
	const body = (options.body || {}) as Record<string, any>;
	try {
		if (name === '/documents' && method === 'GET') return list(desk);
		if (name === '/documents' && method === 'POST') return create(body, desk);
		if (name === '/library' && method === 'POST') return createFolder(body, desk);
		const library = /^\/library\/([^/]+)$/.exec(name);
		if (library && method === 'PATCH') return renameFolder(decodeURIComponent(library[1]), body, desk);
		if (library && method === 'DELETE') return deleteFolder(decodeURIComponent(library[1]), desk);
		const document = /^\/document\/([^/]+)(?:\/([^/]+))?$/.exec(name);
		if (!document) throw new CommitError('That request stays on the account.', 400);
		const id = decodeURIComponent(document[1]);
		const action = document[2] || '';
		if (!action && method === 'GET') return read(id, url.searchParams.get('mesh') === '0', desk);
		if (!action && method === 'PATCH') return patch(id, body, desk);
		if (!action && method === 'DELETE') return remove(id, desk);
		if (action === 'feature' && method === 'POST') return feature(id, body, desk);
		if (action === 'undo' && method === 'POST') return undo(id, desk);
		if (action === 'redo' && method === 'POST') return redo(id, desk);
		if (action === 'rebuild' && method === 'POST') return rebuild(id, desk);
		if (action === 'copy' && method === 'POST') return copy(id, body, desk);
		if (action === 'folder' && method === 'POST') return filePart(id, body, desk);
		if (action === 'insert' && method === 'POST') return insert(id, body, desk);
		if (action === 'instance' && method === 'POST') return instance(id, body, desk);
		if (action === 'shown' && method === 'POST') return shown(id, body, desk);
		if (action === 'share' && method === 'GET') return { owner: false, people: [] };
		if (action === 'share') throw new CommitError(offlineShare, 400);
		if (action === 'live') return { ok: true };
		if (action === 'stl' || action === 'step') return localText(id, action, desk);
		throw new CommitError('That request stays on the account.', 400);
	} catch (error) {
		if (error instanceof CommitError) throw error;
		const message = error instanceof Error ? error.message : 'Could not edit this part';
		const failed = new CommitError(message, 400);
		throw failed;
	}
}

export async function localText(id: string, kind: string, desk: DeskName = deskName()): Promise<string> {
	await prepareFont();
	const part = await requirePart(id, desk);
	if (kind === 'stl') return exportStl(part.document as any);
	return exportStep(part.document as any, async (sourceId) => {
		const source = await readPart(desk, sourceId);
		return (source?.document as any) || null;
	});
}

export async function uploadBornParts(send: (path: string, options: Call) => Promise<any>) {
	const moved: { from: string; to: string; document: Record<string, any> }[] = [];
	for (const part of await listParts('account')) {
		if (!part.bornLocal || !part.document) continue;
		const created = await send('/documents', {
			method: 'POST',
			body: { name: part.name, file: { cad: 1, name: part.name, document: part.document } },
		});
		await dropDocumentOps(part.id);
		await removePart('account', part.id);
		await savePart(blankRecord(created, 'account', false));
		moved.push({ from: part.id, to: created.id, document: created });
	}
	return moved;
}

export async function guestDocuments(): Promise<Record<string, any>[]> {
	const parts = await listParts('guest');
	return parts
		.map((part) => part.document)
		.filter((document): document is Record<string, any> => !!document && !!(document.features?.length || document.bodies?.length || document.instances?.length));
}

async function list(desk: DeskName) {
	return { documents: summaries(await listParts(desk)), folders: folderRows(await listFolders(desk)) };
}

async function create(body: Record<string, any>, desk: DeskName) {
	await prepareFont();
	const id = crypto.randomUUID();
	let document;
	if (body.solid) document = await importSolid(id, body.solid, body.name);
	else if (body.file !== undefined) document = await importPart(id, body.file, body.name);
	else document = await makePart(id, body.name, body.kind || 'blank');
	await savePart(blankRecord(document, desk, desk === 'account'));
	return document;
}

async function read(id: string, shell: boolean, desk: DeskName) {
	const part = await requirePart(id, desk);
	return shell ? shellDocument(part.document) : part.document;
}

async function patch(id: string, body: Record<string, any>, desk: DeskName) {
	const expected = typeof body.version === 'number' ? body.version : undefined;
	if (body.op) return edit(id, [body.op as Op], replyIsFull(body.op as Op), expected, desk);
	const part = await requirePart(id, desk);
	const parameters: Record<string, number> = {};
	for (const [name, value] of Object.entries(body.parameters || {})) {
		if (typeof value === 'number' && Number.isFinite(value)) parameters[name] = value;
	}
	const print: Record<string, number> = {};
	for (const name of ['layerHeight', 'lineWidth', 'walls', 'infill']) {
		if (body.print?.[name] !== undefined) print[name] = body.print[name];
	}
	const ops = updateOps(part.document as any, parameters, body.sketch, body.pull, Object.keys(print).length ? print : undefined, body.placement);
	return edit(id, ops, false, expected, desk);
}

async function feature(id: string, body: Record<string, any>, desk: DeskName) {
	const expected = typeof body.version === 'number' ? body.version : undefined;
	const command = { ...body };
	delete command.version;
	return edit(id, [featureOp(command as any)], true, expected, desk);
}

async function undo(id: string, desk: DeskName) {
	await prepareFont();
	const part = await requirePart(id, desk);
	const last = part.history.pop();
	if (!last) throw new CommitError('Nothing to undo', 400);
	if (last.queueId) await dropOp(last.queueId);
	const document = await replayDocument(part.document as any, last.undo as Op, last.version - 1);
	part.document = document;
	part.version = document.version;
	part.name = document.name;
	part.updated = document.updated;
	part.redo.push(last);
	await savePart(part);
	return document;
}

async function redo(id: string, desk: DeskName) {
	await prepareFont();
	const part = await requirePart(id, desk);
	const next = part.redo.pop();
	if (!next) throw new CommitError('Nothing to redo', 400);
	const document = await replayDocument(part.document as any, next.op as Op, next.version);
	let queueId: number | undefined;
	if (part.desk === 'account' && !part.bornLocal) queueId = await enqueueOp(part.id, part.serverVersion, next.op);
	part.history.push({ ...next, queueId });
	part.document = document;
	part.version = document.version;
	part.name = document.name;
	part.updated = document.updated;
	await savePart(part);
	return document;
}

async function rebuild(id: string, desk: DeskName) {
	await prepareFont();
	const part = await requirePart(id, desk);
	const { rebuild: rebuildPart } = await import('@/kernel/Plate');
	const built = await rebuildPart(part.document as any);
	built.document.version = part.document.version;
	part.document = built.document;
	part.version = built.document.version;
	part.updated = built.document.updated;
	await savePart(part);
	return built.document;
}

async function copy(id: string, body: Record<string, any>, desk: DeskName) {
	const part = await requirePart(id, desk);
	const document = structuredClone(part.document) as Record<string, any> & { id: string; name: string };
	document.id = crypto.randomUUID();
	document.name = String(body.name || `${part.name} copy`).slice(0, 120);
	document.version = 1;
	document.updated = new Date().toISOString();
	await savePart(blankRecord(document, part.desk, part.desk === 'account'));
	return document;
}

async function remove(id: string, desk: DeskName) {
	const part = await readPart(desk, id);
	if (!part) return { ok: true };
	if (part.desk === 'account' && !part.bornLocal) {
		await dropDocumentOps(id);
		await enqueueOp(id, part.serverVersion, { type: '__delete' });
		await removePart(part.desk, id, true);
		return { ok: true };
	}
	await removePart(part.desk, id);
	return { ok: true };
}

async function createFolder(body: Record<string, any>, desk: DeskName) {
	if (desk === 'account') throw new CommitError(offlineFolders, 400);
	const name = String(body.name || 'Folder').trim().slice(0, 120) || 'Folder';
	const folder = { key: '', id: crypto.randomUUID(), desk: 'guest' as const, name, parent: String(body.parent || '') };
	await saveFolder(folder);
	return { id: folder.id, name: folder.name, parent: folder.parent };
}

async function renameFolder(id: string, body: Record<string, any>, desk: DeskName) {
	if (desk === 'account') throw new CommitError(offlineFolders, 400);
	const folders = await listFolders('guest');
	const folder = folders.find((item) => item.id === id);
	if (!folder) throw new CommitError('Folder not found', 404);
	folder.name = String(body.name || folder.name).trim().slice(0, 120) || folder.name;
	await saveFolder(folder);
	return { id: folder.id, name: folder.name, parent: folder.parent };
}

async function deleteFolder(id: string, desk: DeskName) {
	if (desk === 'account') throw new CommitError(offlineFolders, 400);
	await removeFolder('guest', id);
	return { ok: true };
}

async function filePart(id: string, body: Record<string, any>, desk: DeskName) {
	if (desk === 'account') throw new CommitError(offlineFolders, 400);
	const part = await requirePart(id, desk);
	part.folder = String(body.folder || '');
	await savePart(part);
	return { ok: true };
}

async function insert(id: string, body: Record<string, any>, desk: DeskName) {
	const part = await requirePart(id, desk);
	const source = await requirePart(String(body.source || ''), desk);
	const made = await insertPart(part.document as any, source.document as any, body.version, (sourceId) => deskDocument(sourceId, desk));
	return edit(id, [made.op], true, undefined, desk, part);
}

async function instance(id: string, body: Record<string, any>, desk: DeskName) {
	const part = await requirePart(id, desk);
	const current = part.document.instances?.find((item: { id: string; source: string }) => item.id === body.instance);
	if (!current) throw new CommitError('Inserted part not found', 404);
	const source = await requirePart(String(body.source || current.source), desk);
	const made = await updateInstance(part.document as any, body.instance, source.document as any, body.version, (sourceId) => deskDocument(sourceId, desk));
	return edit(id, [made.op], true, undefined, desk, part);
}

async function shown(id: string, body: Record<string, any>, desk: DeskName) {
	await prepareFont();
	const part = await requirePart(id, desk);
	return hiddenMesh(part.document as any, String(body.body || ''), Array.isArray(body.hidden) ? body.hidden : []);
}

async function edit(id: string, ops: Op[], full: boolean, expected: number | undefined, desk: DeskName, loaded?: StoredPart) {
	await prepareFont();
	const part = loaded || await requirePart(id, desk);
	const current = Number(part.document.version) || 1;
	const result = await commitDocument(part.document as any, ops, expected ?? current, full);
	part.document = result.stored;
	part.version = result.stored.version;
	part.name = result.stored.name;
	part.updated = result.stored.updated;
	part.kind = result.stored.kind === 'assembly' ? 'assembly' : 'part';
	part.redo = [];
	for (const recorded of result.recorded) {
		let queueId: number | undefined;
		if (part.desk === 'account' && !part.bornLocal) queueId = await enqueueOp(part.id, part.serverVersion, recorded.op as { type: string });
		part.history.push({ version: recorded.version, op: recorded.op as HistoryOp, undo: recorded.undo as HistoryOp, queueId });
	}
	if (part.history.length > 100) part.history.splice(0, part.history.length - 100);
	await savePart(part);
	return result.reply;
}

type HistoryOp = { type: string; [key: string]: unknown };

async function requirePart(id: string, desk: DeskName): Promise<StoredPart & { document: Record<string, any> }> {
	const part = await readPart(desk, id);
	if (!part?.document) throw new CommitError(part ? 'Open this part once while you are online, and it stays on this computer.' : 'Document not found', part ? 400 : 404);
	return part as StoredPart & { document: Record<string, any> };
}

/** A nested insert may need another assembly file to check for a cycle. A missing file is skipped. */
async function deskDocument(id: string, desk: DeskName) {
	const part = await readPart(desk, id);
	return (part?.document as any) || null;
}

/** Load a working file into the computer desk, keeping the id stored in the file. */
export async function loadDiskPart(raw: unknown, name?: string) {
	await prepareFont();
	const source = raw && typeof raw === 'object' ? ((raw as { document?: { id?: string; name?: string } }).document || raw) as { id?: string; name?: string } : null;
	const id = typeof source?.id === 'string' && source.id ? source.id : crypto.randomUUID();
	const document = await importPart(id, raw, name || source?.name);
	await savePart(blankRecord(document, 'guest', false));
	return document;
}

function blankRecord(document: { id: string; name: string; updated?: string; version?: number; kind?: string }, desk: StoredPart['desk'], bornLocal: boolean): StoredPart {
	return {
		key: '',
		id: document.id,
		desk,
		name: document.name,
		folder: '',
		updated: document.updated || new Date().toISOString(),
		kind: document.kind === 'assembly' ? 'assembly' : 'part',
		version: document.version || 1,
		serverVersion: document.version || 1,
		shared: false,
		bornLocal,
		document,
		history: [],
		redo: [],
	};
}
