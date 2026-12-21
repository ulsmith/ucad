/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { cadFileName, canPickComputerDirectory, chooseComputerDirectory, computerDirectory, computerPickFailure, diskChild, diskFolderOf, diskPathFor, documentForDiskPath, forgetComputerDirectory, forgetDiskPath, forgetDiskPrefix, knownDiskBytes, makeDiskFolder, moveDiskEntry, readDiskBytes, readDiskText, rememberComputerDirectory, rememberDiskPath, removeDisk, removeDiskFolder, renameDiskEntry, requestCachedPermission, requestComputerPermission, retargetDiskPaths, scanComputer, useDocumentsDirectory, writeDiskText } from '@/service/disk';
import { directory } from '../fixtures/directoryHandle.ts';

test('disk paths remember which part owns a file', () => {
	expect(diskChild('/', 'a.cad.json')).toBe('/a.cad.json');
	expect(diskChild('jobs', 'a.cad.json')).toBe('jobs/a.cad.json');
	expect(diskFolderOf('jobs/a.cad.json')).toBe('jobs');
	expect(diskFolderOf('a.cad.json')).toBe('');
	expect(cadFileName('Hook')).toBe('Hook.cad.json');
	expect(cadFileName('hook.cad.json')).toBe('hook.cad.json');
	expect(cadFileName('../secret')).toBe('-secret.cad.json');
	rememberDiskPath('part-1', 'jobs/hook.cad.json');
	expect(diskPathFor('part-1')).toBe('jobs/hook.cad.json');
	expect(documentForDiskPath('jobs/hook.cad.json')).toBe('part-1');
	rememberDiskPath('part-2', 'jobs/hook.cad.json');
	expect(diskPathFor('part-1')).toBe('');
	retargetDiskPaths('jobs', 'archive');
	expect(diskPathFor('part-2')).toBe('archive/hook.cad.json');
	expect(forgetDiskPrefix('archive')).toEqual(['part-2']);
	rememberDiskPath('part-3', 'loose.cad.json');
	expect(forgetDiskPath('loose.cad.json')).toEqual(['part-3']);
	expect(computerPickFailure()).toBe('');
	expect(canPickComputerDirectory()).toBe(false);
});


test('a chosen folder can be listed, written, renamed, and removed', async () => {
	HTMLAnchorElement.prototype.click = () => undefined;
	const root = directory({ kind: 'directory', name: 'Home', kids: new Map() });
	await rememberComputerDirectory(root);
	expect(await useDocumentsDirectory()).toBe(false);
	expect(await computerDirectory()).toBe(root);
	expect(await requestComputerPermission()).toBe(true);
	expect(await requestCachedPermission()).toBe(true);
	const written = await writeDiskText('jobs', 'Hook', JSON.stringify({ cad: 1, features: [], kind: 'part' }));
	expect(written).toBe('jobs/Hook.cad.json');
	expect(knownDiskBytes(written)).toBeGreaterThan(0);
	expect(await readDiskBytes(written)).toBeGreaterThan(0);
	expect(await readDiskText(written)).toMatch(/features/);
	const shorter = await writeDiskText('jobs', 'Hook', JSON.stringify({ cad: 1, features: [] }));
	expect(await readDiskText(shorter)).toBe(JSON.stringify({ cad: 1, features: [] }));
	await expect(writeDiskText('jobs', 'Hook', '')).rejects.toThrow(/Nothing to save/);
	expect(await readDiskText(shorter)).toBe(JSON.stringify({ cad: 1, features: [] }));
	const listing = await scanComputer('jobs');
	expect(listing?.files.map((item) => item.name)).toEqual(['Hook']);
	await writeDiskText('jobs', 'Blank', JSON.stringify({ cad: 1, features: [] }));
	const jobs = await (await computerDirectory())!.getDirectoryHandle('jobs');
	const empty = await jobs.getFileHandle('Empty.cad.json', { create: true });
	expect((await empty.getFile()).size).toBe(0);
	expect((await scanComputer('jobs'))?.files.map((item) => item.name).sort()).toEqual(['Blank', 'Empty', 'Hook']);
	expect(listing?.access).toBe('ready');
	const folder = await makeDiskFolder('jobs', 'Archive');
	expect(folder).toBe('jobs/Archive');
	const renamed = await renameDiskEntry(written, 'Latch', true);
	expect(renamed).toBe('jobs/Latch.cad.json');
	const moved = await moveDiskEntry(renamed, folder);
	expect(moved).toBe('jobs/Archive/Latch.cad.json');
	await removeDisk(moved);
	expect(await readDiskBytes(moved)).toBeNull();
	expect(await removeDiskFolder(folder)).toEqual([]);
	await forgetComputerDirectory();
	await expect(writeDiskText('', 'Hook', '{}')).rejects.toThrow(/folders are available/);
	expect(await scanComputer()).toBeNull();
});

test('renaming a file to the same name leaves the path alone', async () => {
	const root = directory({ kind: 'directory', name: 'Home', kids: new Map() });
	await rememberComputerDirectory(root);
	const written = await writeDiskText('', 'Same', JSON.stringify({ cad: 1, features: [] }));
	expect(await renameDiskEntry(written, 'Same', true)).toBe(written);
	await forgetComputerDirectory();
});

test('a missing file, a stray json, and a second folder window stay refused', async () => {
	expect(requestCachedPermission()).toBeNull();
	expect(await readDiskBytes('missing.cad.json')).toBeNull();
	const root = directory({ kind: 'directory', name: 'Home', kids: new Map() });
	await rememberComputerDirectory(root);
	rememberDiskPath('part-9', 'gone.cad.json');
	expect(forgetDiskPath('part-9')).toEqual(['part-9']);
	const stray = await root.getFileHandle('notes.json', { create: true });
	const writer = await stray.createWritable();
	await writer.write(JSON.stringify({ hello: true }));
	await writer.close();
	expect((await scanComputer())?.files.map((item) => item.name)).toEqual([]);
	const picker = async () => root;
	(window as unknown as { showDirectoryPicker: typeof picker }).showDirectoryPicker = picker;
	const first = chooseComputerDirectory();
	expect(await chooseComputerDirectory()).toBeNull();
	expect(computerPickFailure()).toMatch(/already open/);
	await first;
	delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker;
	await forgetComputerDirectory();
});

