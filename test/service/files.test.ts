/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { chooseComputerDirectory, forgetComputerDirectory } from '@/service/disk';
import { abortHeldWrite, beginDiskSave, beginExport, beginPartWrites, downloadText, dropExport, finishDiskSave, finishExport, pickCadFile, releaseFile, writeKnownFile } from '@/service/files';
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
	await abortHeldWrite('part-9');
	expect(await writeKnownFile('part-9', '{"ok":true}')).toBe('written');
	expect(await finishExport('hook.stl', 'solid', 'model/stl', await beginExport('part-9', 'hook.stl', { description: 'STL', mime: 'model/stl', extension: 'stl' }))).toBe('written');
	await releaseFile('part-9');
	expect(await writeKnownFile('part-9', '{}')).toBe('missing');
	const picked = directory({ kind: 'directory', name: 'Chosen', kids: new Map() });
	view.showDirectoryPicker = async () => picked;
	expect(await chooseComputerDirectory()).toBe(picked);
	await forgetComputerDirectory();
});

test('save opens a file while the click is active and skips a part the browser will not ask about', async () => {
	const view = window as unknown as { showSaveFilePicker?: (options: unknown) => Promise<FileSystemFileHandle> };
	let opens = 0;
	const plate = file({ kind: 'file', name: 'plate.cad.json', text: '', lastModified: 0 }, new Map());
	const asking = plate as FileSystemFileHandle & {
		queryPermission: () => Promise<PermissionState>;
		createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void>; abort: () => Promise<void> }>;
	};
	asking.queryPermission = async () => 'prompt';
	asking.createWritable = async (options?: { keepExistingData?: boolean }) => {
		opens += 1;
		expect(options?.keepExistingData).toBe(true);
		return { write: async () => undefined, truncate: async () => undefined, close: async () => undefined, abort: async () => undefined };
	};
	await rememberHandle('plate-1', plate);
	expect(await beginDiskSave('plate-1', 'plate.cad.json', false)).toBe('same');
	expect(opens).toBe(1);
	expect(await finishDiskSave('plate-1', 'plate.cad.json', '{"ok":true}', 'same')).toBe('written');
	expect(opens).toBe(1);

	const blocked = file({ kind: 'file', name: 'other.cad.json', text: '', lastModified: 0 }, new Map());
	(blocked as FileSystemFileHandle & { createWritable: () => Promise<never> }).createWritable = async () => {
		throw new DOMException("Failed to execute 'createWritable' on 'FileSystemFileHandle': User activation is required to request permissions.", 'SecurityError');
	};
	await rememberHandle('plate-2', blocked);
	expect(await writeKnownFile('plate-2', '{}')).toBe('blocked');
	expect((await beginPartWrites(['plate-2', 'missing'])).size).toBe(0);

	let allowedOpens = 0;
	const allowed = file({ kind: 'file', name: 'allowed.cad.json', text: '', lastModified: 0 }, new Map());
	const ready = allowed as FileSystemFileHandle & {
		queryPermission: () => Promise<PermissionState>;
		createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void>; abort: () => Promise<void> }>;
	};
	ready.queryPermission = async () => 'granted';
	ready.createWritable = async (options?: { keepExistingData?: boolean }) => {
		allowedOpens += 1;
		expect(options?.keepExistingData).toBe(true);
		return { write: async () => undefined, truncate: async () => undefined, close: async () => undefined, abort: async () => undefined };
	};
	await rememberHandle('plate-3', allowed);
	const opened = await beginPartWrites(['plate-3', 'plate-2']);
	expect([...opened.keys()]).toEqual(['plate-3']);
	expect(allowedOpens).toBe(1);

	Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { isActive: false } });
	try {
		let quietOpens = 0;
		const quiet = file({ kind: 'file', name: 'quiet.cad.json', text: '', lastModified: 0 }, new Map());
		const waiting = quiet as FileSystemFileHandle & { queryPermission: () => Promise<PermissionState>; createWritable: () => Promise<{ write: () => Promise<void> }> };
		waiting.queryPermission = async () => 'prompt';
		waiting.createWritable = async () => {
			quietOpens += 1;
			return { write: async () => undefined };
		};
		await rememberHandle('plate-4', quiet);
		view.showSaveFilePicker = async () => { throw Object.assign(new Error('no gesture'), { name: 'SecurityError' }); };
		expect(await beginDiskSave('plate-4', 'quiet.cad.json', false)).toBe('download');
		expect(quietOpens).toBe(0);
		expect((await beginPartWrites(['plate-4'])).size).toBe(0);
	} finally {
		Reflect.deleteProperty(navigator, 'userActivation');
	}
});

test('an Electron browser opens with the file input and saves and exports as downloads, without the file windows first', async () => {
	const view = window as unknown as { showOpenFilePicker?: unknown; showSaveFilePicker?: unknown };
	let windows = 0;
	const cancelled = async () => {
		windows += 1;
		throw Object.assign(new Error('abort'), { name: 'AbortError' });
	};
	view.showOpenFilePicker = cancelled;
	view.showSaveFilePicker = cancelled;
	Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (X11; Linux x86_64) Cursor/3.34.14 Chrome/150.0.0.0 Electron/43.8.9 Safari/537.36' });
	try {
		expect(await pickCadFile()).toBeNull();
		expect(await beginDiskSave('', 'part.cad.json', true)).toBe('download');
		expect(await beginExport('', 'hook.stl', { description: 'STL', mime: 'model/stl', extension: '.stl' })).toBe('download');
		expect(windows).toBe(0);
	} finally {
		Reflect.deleteProperty(navigator, 'userAgent');
	}
	expect(await pickCadFile()).toBe('cancel');
	expect(await beginDiskSave('', 'part.cad.json', true)).toBe('cancel');
	expect(windows).toBe(2);
});
