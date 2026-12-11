import { expect, test } from '@jest/globals';
import { clearAccount, dropSyncedHistory, folderRows, forgetUser, listFolders, listParts, noteNetwork, readPart, rememberUser, removeFolder, removePart, salvageAccount, saveFolder, savePart, summaries } from '@/service/desk';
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
