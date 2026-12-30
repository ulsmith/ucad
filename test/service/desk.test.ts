import { expect, test } from '@jest/globals';
import { openDB } from 'idb';
import { cachedUser, clearAccount, dropSyncedHistory, folderRows, forgetUser, listFolders, listParts, listSummaries, noteNetwork, readPart, rememberUser, removeFolder, removePart, salvageAccount, saveFolder, savePart, summaries } from '@/service/desk';
import { createBlank } from '@/kernel/Part';

/** A guest part row with a document. */
function stored(id: string) {
	const document = createBlank(id, id);
	return {
		key: '',
		id,
		desk: 'guest' as const,
		name: id,
		folder: '',
		updated: document.updated,
		kind: 'part' as const,
		version: 1,
		serverVersion: 1,
		shared: false,
		bornLocal: true,
		document,
		history: [],
		redo: [],
	};
}


test('the desk stores parts, folders, and a signed-in person', async () => {
	await savePart(stored('desk-1'));
	await saveFolder({ key: '', id: 'folder-1', desk: 'guest', name: 'Jobs', parent: '' });
	expect((await listParts('guest')).some((part) => part.id === 'desk-1')).toBe(true);
	expect(folderRows(await listFolders('guest'))).toEqual(expect.arrayContaining([{ id: 'folder-1', name: 'Jobs', parent: '' }]));
	const summary = summaries(await listParts('guest')).find((item) => item.id === 'desk-1');
	expect(summary?.bytes).toBeGreaterThan(0);
	expect(summaries(await listParts('guest')).find((item) => item.id === 'desk-1')?.bytes).toBe(summary?.bytes);
	await rememberUser({ id: 'user-1', name: 'Ada', email: 'ada@example.com' });
	await dropSyncedHistory('desk-1', 1);
	await removeFolder('guest', 'folder-1');
	expect(await listFolders('guest')).toEqual([]);
	await removePart('guest', 'desk-1');
	expect(await readPart('guest', 'desk-1')).toBeNull();
	await forgetUser();
	const kept = await salvageAccount();
	expect(kept).toBe(0);
	await clearAccount();
});

test('an account listing replaces the cached rows', async () => {
	await noteNetwork('/documents', 'GET', {
		documents: [{ id: 'cloud-1', name: 'Cloud', updated: '2020-01-01T00:00:00.000Z', version: 3 }],
		folders: [{ id: 'cloud-folder', name: 'Shared', parent: '' }],
	});
	expect((await readPart('account', 'cloud-1'))?.name).toBe('Cloud');
	expect((await listFolders('account')).some((folder) => folder.id === 'cloud-folder')).toBe(true);
	await noteNetwork('/document/cloud-1', 'DELETE', null);
	expect(await readPart('account', 'cloud-1')).toBeNull();
});

test('account history, folders, and a cached person stay on the desk', async () => {
	await rememberUser({ id: 'user-2', name: 'Bea', email: 'bea@example.com' });
	expect((await cachedUser())?.name).toBe('Bea');
	const part = { ...stored('cloud-2'), desk: 'account' as const, bornLocal: false, folder: 'folder-2', history: [{ version: 2, op: { type: 'title' }, undo: { type: 'title' }, queueId: 5 }], redo: [{ version: 1, op: { type: 'title' }, undo: { type: 'title' }, queueId: 5 }] };
	if (part.document) part.document.folder = 'folder-2';
	await savePart(part);
	await saveFolder({ key: '', id: 'folder-2', desk: 'account', name: 'Jobs', parent: '' });
	await dropSyncedHistory('cloud-2', 5);
	expect((await readPart('account', 'cloud-2'))?.history).toEqual([]);
	await removeFolder('account', 'folder-2');
	expect((await readPart('account', 'cloud-2'))?.folder).toBe('');
	await noteNetwork('/documents', 'GET', { documents: [{ id: 'cloud-3', name: 'Keep', updated: '2020-01-01T00:00:00.000Z', version: 1 }], folders: [] });
	expect(await readPart('account', 'cloud-2')).toBeNull();
	const local = { ...stored('born-2'), desk: 'account' as const, bornLocal: true };
	await savePart(local);
	expect(await salvageAccount()).toBe(1);
	expect((await readPart('guest', 'born-2'))?.desk).toBe('guest');
	await clearAccount();
	await forgetUser();
});

test('the parts list reads summary rows and fills a missing one', async () => {
	await savePart(stored('desk-list'));
	const listed = (await listSummaries('guest')).find((item) => item.id === 'desk-list');
	expect(listed?.name).toBe('desk-list');
	expect(listed?.bytes).toBe(summaries(await listParts('guest')).find((item) => item.id === 'desk-list')?.bytes);
	const db = await openDB('cad-desk', 1);
	await db.delete('meta', 'part:guest:desk-list');
	expect((await listSummaries('guest')).find((item) => item.id === 'desk-list')?.updated).toBe(listed?.updated);
	await removePart('guest', 'desk-list');
	expect((await listSummaries('guest')).some((item) => item.id === 'desk-list')).toBe(false);
});

test('saving a part stores one copy of equal triangle lists', async () => {
	const mesh = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], groups: [] };
	const twin = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], groups: [] };
	const part = stored('desk-share');
	part.document = {
		...createBlank('desk-share', 'Share'),
		kind: 'assembly',
		instances: [
			{ id: 'part-1', name: 'A', source: 'src', version: 1, placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, bodies: [{ id: 'body-1', features: [], placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, mesh }] },
			{ id: 'part-2', name: 'B', source: 'src', version: 1, placement: { x: 10, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, bodies: [{ id: 'body-1', features: [], placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, mesh: twin }] },
		],
	};
	await savePart(part);
	const read = await readPart('guest', 'desk-share');
	expect(read?.document?.instances?.[0]?.bodies?.[0]?.mesh?.positions).toBe(read?.document?.instances?.[1]?.bodies?.[0]?.mesh?.positions);
	expect(read?.document?.instances?.[0]?.bodies?.[0]?.mesh?.indices).toEqual([0, 1, 2]);
	await removePart('guest', 'desk-share');
});

test('an account document keeps cached meshes when the reply has none', async () => {
	const mesh = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], groups: [] };
	const cached = { ...stored('cloud-4'), desk: 'account' as const, bornLocal: false, document: { ...createBlank('cloud-4', 'Cached'), mesh, bodies: [{ id: 'body-1', features: [], placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, mesh }] } };
	await savePart(cached);
	await noteNetwork('/document/cloud-4', 'GET', { id: 'cloud-4', name: 'Fresh', features: [{ id: 'cube-1', type: 'cube' }], version: 3, bodies: [{ id: 'body-1', features: ['cube-1'], placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } }] });
	expect((await readPart('account', 'cloud-4'))?.document?.bodies?.[0]?.mesh?.indices).toEqual([0, 1, 2]);
	await noteNetwork('/document/cloud-4', 'GET', {
		id: 'cloud-4',
		name: 'Fewer',
		features: [{ id: 'cube-1', type: 'cube' }],
		version: 4,
		mesh,
		bodies: [{ id: 'body-1', features: ['cube-1'], placement: { x: 1, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } }],
	});
	expect((await readPart('account', 'cloud-4'))?.name).toBe('Fewer');
	await noteNetwork('/document/cloud-5', 'GET', { id: 'cloud-5', name: 'New', features: [], version: 1, kind: 'assembly' });
	expect((await readPart('account', 'cloud-5'))?.kind).toBe('assembly');
});
