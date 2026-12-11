/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { chooseComputerDirectory, forgetComputerDirectory } from '@/service/disk';
import { beginDiskSave, beginExport, downloadText, dropExport, finishDiskSave, finishExport, pickCadFile, releaseFile, writeKnownFile } from '@/service/files';
import { rememberHandle } from '@/service/desk';
import { directory, file } from '../fixtures/directoryHandle.ts';

test('saving falls back to a download when the browser has no file window', async () => {
	HTMLAnchorElement.prototype.click = () => undefined;
	const urls: string[] = [];
	URL.createObjectURL = () => {
		urls.push('blob:test');
		return 'blob:test';
	};
	URL.revokeObjectURL = () => undefined;
	expect(await pickCadFile()).toBeNull();
	expect(await chooseComputerDirectory()).toBeNull();
	downloadText('part.cad.json', '{}');
	expect(urls).toEqual(['blob:test']);
	const choice = await beginExport('part-1', 'hook.stl', { description: 'STL', mime: 'model/stl', extension: '.stl' });
	expect(choice).toBe('download');
	expect(await finishExport('hook.stl', 'solid', 'model/stl', choice)).toBe('download');
	expect(await finishExport('hook.stl', 'solid', 'model/stl', 'cancel')).toBe('cancel');
	await dropExport('cancel');
	const removed = { remove: async () => undefined };
	await dropExport(removed as unknown as FileSystemFileHandle);
});

test('save and export windows can write, cancel, or fall back to a download', async () => {
	const handle = file({ kind: 'file', name: 'part.cad.json', text: '', lastModified: 0 }, new Map());
	const view = window as unknown as { showOpenFilePicker?: unknown; showSaveFilePicker?: unknown };
	view.showOpenFilePicker = async () => [handle];
	expect((await pickCadFile() as { handle?: FileSystemFileHandle }).handle).toBe(handle);
	view.showOpenFilePicker = async () => { throw Object.assign(new Error('abort'), { name: 'AbortError' }); };
	expect(await pickCadFile()).toBe('cancel');
	view.showSaveFilePicker = async () => { throw Object.assign(new Error('abort'), { name: 'AbortError' }); };
	expect(await beginDiskSave('part-9', 'part.cad.json', true)).toBe('cancel');
	view.showSaveFilePicker = async () => handle;
	expect(await finishDiskSave('part-9', 'part.cad.json', '{"ok":true}', await beginDiskSave('', 'part.cad.json', true))).toBe('written');
	expect(await handle.getFile()).toBeTruthy();
	await rememberHandle('part-9', handle);
	expect(await beginDiskSave('part-9', 'part.cad.json', false)).toBe('same');
	expect(await writeKnownFile('part-9', '{"ok":true}')).toBe(true);
	expect(await finishExport('hook.stl', 'solid', 'model/stl', await beginExport('part-9', 'hook.stl', { description: 'STL', mime: 'model/stl', extension: 'stl' }))).toBe('written');
	await releaseFile('part-9');
	expect(await writeKnownFile('part-9', '{}')).toBe(false);
	const picked = directory({ kind: 'directory', name: 'Chosen', kids: new Map() });
	view.showDirectoryPicker = async () => picked;
	expect(await chooseComputerDirectory()).toBe(picked);
	await forgetComputerDirectory();
});
