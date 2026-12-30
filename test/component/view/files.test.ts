/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { packDocument } from '@/kernel/meshPack';
import { rememberHandle } from '@/service/desk';
import { forgetComputerDirectory, forgetDiskPath, rememberComputerDirectory, rememberDiskPath, writeDiskText } from '@/service/disk';
import { rememberDriveFile } from '@/service/drive';
import { forgetHome, rememberHome, setMode, setOnline } from '@/service/mode';
import { writeOpenTabs } from '@/component/view/workspace-lib';
import { directory, file } from '../../fixtures/directoryHandle.ts';
import { guestPage, seedCube, settled, until } from '../../fixtures/page.ts';

test('files open, save, rename, and close a part on this computer', async () => {
	const page = await guestPage();
	const root = directory({ kind: 'directory', name: 'Home', kids: new Map() });
	try {
		await rememberComputerDirectory(root);
		await page.refreshComputer();
		const document = await seedCube(page);
		await writeDiskText('', document.name, JSON.stringify({ cad: 1, name: document.name, document }));
		rememberDiskPath(document.id, `${document.name}.cad.json`);
		expect(page.documentTabs().length).toBeGreaterThan(0);
		page.rememberKind(document.id, 'part');
		expect(page.tabKind(document.id)).toBe('part');
		expect(page.tabKind('missing')).toBe('part');
		page.tabMark(document.id);
		page.tabMark('missing');
		page.touchPart();
		page.touchPart();
		page.noteSaved(document.id);
		page.applyShown(document as never);
		page.renameFile('');
		page.renameFile(document.name);
		page.renameFile('Renamed block');
		await settled(page);
		page.recentEntries();
		await page.fillRecentSizes();
		page.menu = 'file';
		await page.fillRecentSizes();
		expect(page.keepsFileMeshes(document.id)).toBe(false);
		await page.fileDocument(document.id);
		const saved = await page.localPartText(document.id, document.name);
		expect(saved.includes('\n')).toBe(false);
		expect(JSON.parse(saved).document.id).toBe(document.id);
		await page.saveFile();
		await settled(page);
		page.beginOpen();
		page.beginSaveAs();
		await settled(page);
		page.fileAsk = 'open';
		page.chooseFileSource('cloud');
		page.chooseFileSource('drive');
		page.fileAsk = 'save-as';
		page.chooseFileSource('local');
		await settled(page);
		page.fileAsk = 'open';
		page.chooseFileSource('local');
		await settled(page);
		page.filePlace = 'computer';
		page.computerAccess = 'unsupported';
		await page.saveHere();
		page.computerAccess = 'prompt';
		await page.saveHere();
		page.saveAsName = '';
		page.fileIntent = 'save';
		await page.saveHere();
		const empty = new File([''], 'empty.cad.json', { type: 'application/json' });
		await page.readComputerFile(empty);
		const bad = new File(['not-json'], 'bad.cad.json', { type: 'application/json' });
		await page.readComputerFile(bad);
		const opened = new File([JSON.stringify({ cad: 1, name: 'Hook', document })], 'Hook.cad.json', { type: 'application/json' });
		await page.readComputerFile(opened);
		await settled(page);
		const stl = new File(['solid'], 'part.stl', { type: 'model/stl' });
		await page.readComputerFile(stl);
		const input = page.shadowRoot?.querySelector('input.computer') as HTMLInputElement | null;
		if (input) {
			Object.defineProperty(input, 'files', { configurable: true, value: [] });
			await page.loadComputer({ target: input } as unknown as Event);
			Object.defineProperty(input, 'files', { configurable: true, value: [opened] });
			await page.loadComputer({ target: input } as unknown as Event);
		}
		await page.pickComputer();
		await page.copyToAccount(document.id);
		await page.copyToComputer(document.id);
		await page.moveToAccount(document.id);
		await page.moveToComputer(document.id);
		await page.diskDocument(`${document.name}.cad.json`).catch(() => undefined);
		await page.persistPartDisk(document.id);
		await page.refreshComputer();
		try {
			await page.keepComputer(page.document?.name || document.name, '');
		} catch (error) {
			page.error = (error as Error).message;
		}
		try {
			await page.saveCopyToComputer('Copy block');
		} catch (error) {
			page.error = (error as Error).message;
		}
		await settled(page);
		const first = page.document?.id || document.id;
		page.onAction({ detail: { action: 'new' } });
		await settled(page);
		page.orderTabs([page.document?.id || '', first]);
		page.orderTabs([page.document?.id || '', first]);
		await page.openTab('');
		await page.openTab(page.document?.id || '');
		await page.openTab(first);
		await settled(page);
		page.closeAsk = first;
		expect(page.closeAskName()).toBeTruthy();
		await page.closeTab(first);
		await page.closeTab(first, true);
		await settled(page);
		await page.restoreOpenPart('');
		await page.restoreOpenPart('missing');
		await page.fetchOpenPart('');
		await page.ensureHome('');
		await page.ensureHome(first);
		await page.loadComputerPart('missing');
		await page.loadDrivePart('missing');
		await page.restoreTabs([{ id: 'missing', name: 'Gone' }, { id: first, name: 'Kept' }], first);
		await page.restoreTabsNow([{ id: first, name: 'Kept' }], first);
		page.markTabLoading('');
		page.markTabLoading(first);
		page.markTabLoading(first);
		expect(page.documentTabs().some((tab: { loading?: boolean }) => tab.loading)).toBe(true);
		page.clearTabLoading(first);
		page.user = { guest: true, id: 'guest' };
		await page.restoreTabsNow([{ id: 'cloud-1', name: 'Cloud' }], 'cloud-1');
		page.releaseView();
		page.closeAskName();
		expect(page.status || page.error).toBeTruthy();
	} finally {
		await settled(page);
		page.remove();
	}
});

test('restore shows every saved tab before the parts have finished loading', async () => {
	const page = await guestPage();
	try {
		const document = await seedCube(page);
		rememberDiskPath(document.id, `${document.name}.cad.json`);
		rememberHome(document.id, 'computer');
		const held = page.fetchOpenPart.bind(page);
		const waits: ((value: typeof document | null) => void)[] = [];
		page.fetchOpenPart = () => new Promise((resolve) => { waits.push(resolve); });
		const pending = page.restoreTabsNow([{ id: 'slow-1', name: 'Slow' }, { id: document.id, name: document.name }], document.id);
		await settled(page);
		expect((page.tabs as { id: string; name: string }[]).map((tab) => tab.name)).toEqual(['Slow', document.name]);
		expect(page.loadingTabs).toEqual(['slow-1', document.id]);
		expect(page.documentTabs().every((tab: { loading?: boolean }) => tab.loading)).toBe(true);
		expect(waits.length).toBe(1);
		waits[0](document);
		await settled(page);
		expect(waits.length).toBe(2);
		expect(page.loadingTabs).toEqual(['slow-1']);
		waits[1](null);
		await pending;
		expect(page.loadingTabs).toEqual([]);
		expect((page.tabs as { id: string }[]).map((tab) => tab.id)).toEqual(['slow-1', document.id]);
		expect(page.failedTabs).toEqual(['slow-1']);
		expect(page.documentTabs().find((tab: { id: string; failed?: boolean }) => tab.id === 'slow-1')?.failed).toBe(true);
		await page.closeTab('slow-1', true);
		page.fetchOpenPart = held;
	} finally {
		await settled(page);
		page.remove();
	}
});

test('restore leaves a part opened while the saved tabs are still loading', async () => {
	const page = await guestPage();
	try {
		const document = await seedCube(page);
		const held = page.fetchOpenPart.bind(page);
		const waits: ((value: typeof document | null) => void)[] = [];
		page.fetchOpenPart = () => new Promise((resolve) => { waits.push(resolve); });
		const pending = page.restoreTabsNow([{ id: document.id, name: document.name }], document.id);
		await settled(page);
		page.onAction({ detail: { action: 'new' } });
		await until(() => page.document?.id && page.document.id !== document.id);
		const created = page.document?.id || '';
		expect(created).toBeTruthy();
		waits[0](document);
		await pending;
		expect(page.document?.id).toBe(created);
		expect(page.document?.features || []).toEqual([]);
		page.fetchOpenPart = held;
	} finally {
		await settled(page);
		page.remove();
	}
});

test('switching tabs marks the tab being opened as loading', async () => {
	const page = await guestPage();
	try {
		const first = await seedCube(page);
		page.onAction({ detail: { action: 'new' } });
		await settled(page);
		const second = page.document?.id || '';
		expect(second).not.toBe(first.id);
		const held = page.flushWork.bind(page);
		let release: (() => void) | null = null;
		page.flushWork = () => new Promise<void>((resolve) => { release = resolve; });
		const pending = page.openTab(first.id);
		await settled(page);
		expect(page.loadingTabs).toContain(first.id);
		expect(page.documentTabs().find((tab: { id: string; loading?: boolean }) => tab.id === first.id)?.loading).toBe(true);
		release?.();
		await pending;
		expect(page.loadingTabs).toEqual([]);
		page.flushWork = held;
		for (const tab of [...(page.tabs as { id: string }[])]) await page.closeTab(tab.id, true);
	} finally {
		await settled(page);
		page.remove();
	}
});

test('switching tabs keeps unsaved work on a part opened from a file', async () => {
	const page = await guestPage();
	try {
		const document = await seedCube(page);
		await writeDiskText('', document.name, JSON.stringify({ cad: 1, name: document.name, document }));
		rememberDiskPath(document.id, `${document.name}.cad.json`);
		rememberHome(document.id, 'computer');
		page.renameFile('Edited block');
		await settled(page);
		expect(page.document?.name).toBe('Edited block');
		page.onAction({ detail: { action: 'new' } });
		await settled(page);
		expect(page.document?.id).not.toBe(document.id);
		await page.openTab(document.id);
		await settled(page);
		expect(page.document?.id).toBe(document.id);
		expect(page.document?.name).toBe('Edited block');
		for (const tab of [...(page.tabs as { id: string }[])]) await page.closeTab(tab.id, true);
	} finally {
		await settled(page);
		page.remove();
	}
});

test('files close other tabs and close every tab, asking when a tab is unsaved', async () => {
	const page = await guestPage();
	try {
		const first = await seedCube(page);
		page.onAction({ detail: { action: 'new' } });
		await settled(page);
		const second = page.document?.id || '';
		expect((page.tabs as { id: string }[]).map((tab) => tab.id)).toEqual([first.id, second]);
		await page.closeOtherTabs(first.id);
		await settled(page);
		expect((page.tabs as { id: string }[]).map((tab) => tab.id)).toEqual([first.id]);
		expect(page.document?.id).toBe(first.id);
		page.onAction({ detail: { action: 'new' } });
		await settled(page);
		await page.openTab(first.id);
		await settled(page);
		page.touchPart();
		await page.closeAllTabs();
		await settled(page);
		expect(page.closeAsk).toBe(first.id);
		page.dismissCloseAsk();
		expect(page.closeAsk).toBe('');
		expect((page.tabs as { id: string }[]).length).toBe(2);
		await page.closeAllTabs();
		await settled(page);
		expect(page.closeAsk).toBe(first.id);
		await page.closeTab(first.id, true);
		await settled(page);
		expect(page.tabs).toEqual([]);
		expect(page.document).toBeNull();
		await page.closeOtherTabs('');
		await page.closeOtherTabs('missing');
		await page.closeAllTabs();
		await settled(page);
		expect(page.status).toBe('No part open');
	} finally {
		await settled(page);
		page.remove();
	}
});

type DriveEnv = { VITE_API_URL: string; VITE_GOOGLE_CLIENT_ID: string; VITE_GOOGLE_API_KEY: string; VITE_GOOGLE_APP_ID: string };
type StoredDrive = { id: string; name: string; mimeType: string; parents: string[]; body: string };

/** A JSON reply the account API can read. */
function jsonReply(body: unknown, status = 200) {
	const text = typeof body === 'string' ? body : JSON.stringify(body);
	return {
		ok: status >= 200 && status < 300,
		status,
		statusText: status === 200 ? 'OK' : 'Error',
		headers: { get: () => 'application/json' },
		text: async () => text,
		json: async () => (typeof body === 'string' ? JSON.parse(text) : body),
	};
}

/** Turn on the public Drive keys for this visit. */
function enableDrive(env: DriveEnv) {
	env.VITE_GOOGLE_CLIENT_ID = 'client.apps.googleusercontent.com';
	env.VITE_GOOGLE_API_KEY = 'key';
	env.VITE_GOOGLE_APP_ID = '123';
}

/** Put a Drive token, picker, and in-memory files behind fetch. */
function stubDrive(heldFetch: typeof fetch, files: Map<string, StoredDrive>, pick: { id: string; name: string }) {
	sessionStorage.setItem('cad-drive-token', JSON.stringify({ token: 'tok', until: Date.now() + 60_000 }));
	const driveView = {
		setIncludeFolders() { return driveView; },
		setSelectFolderEnabled() { return driveView; },
		setMimeTypes() { return driveView; },
		setParent() { return driveView; },
	};
	(window as unknown as { google: unknown }).google = {
		accounts: { oauth2: { initTokenClient: () => ({ callback: () => undefined, requestAccessToken: () => undefined }) } },
		picker: {
			DocsView: function DocsView() { return driveView; },
			ViewId: { FOLDERS: 'folders', DOCS: 'docs' },
			PickerBuilder: function PickerBuilder() {
				const builder = {
					addView() { return builder; },
					setOAuthToken() { return builder; },
					setDeveloperKey() { return builder; },
					setAppId() { return builder; },
					setTitle() { return builder; },
					setCallback(fn: (data: Record<string, unknown>) => void) {
						builder.callback = fn;
						return builder;
					},
					callback: (() => undefined) as (data: Record<string, unknown>) => void,
					build() {
						return {
							setVisible() {
								builder.callback({ action: 'picked', docs: [{ id: pick.id, name: pick.name }] });
							},
						};
					},
				};
				return builder;
			},
			Action: { PICKED: 'picked', CANCEL: 'cancel' },
			Response: { ACTION: 'action', DOCUMENTS: 'docs' },
			Document: { ID: 'id', NAME: 'name' },
		},
	};
	let nextId = 1;
	const reply = (body: unknown, status = 200, type = 'application/json') => {
		const bytes = ArrayBuffer.isView(body) ? new Uint8Array(body.buffer, body.byteOffset, body.byteLength) : new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body));
		const text = typeof body === 'string' ? body : ArrayBuffer.isView(body) ? '' : JSON.stringify(body);
		return {
			ok: status >= 200 && status < 300,
			status,
			statusText: status === 200 ? 'OK' : 'Error',
			headers: { get: (name: string) => name.toLowerCase() === 'content-type' ? type : null },
			text: async () => text,
			json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
			arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
		};
	};
	return (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		if (url === '/mock-file' || url.endsWith('/mock-file')) return heldFetch(input);
		if (url.includes('googleapis.com') || url.includes('/upload/drive/')) {
			const parsed = new URL(url);
			const method = (init?.method || 'GET').toUpperCase();
			if (parsed.searchParams.get('alt') === 'media') {
				const id = decodeURIComponent(parsed.pathname.split('/').pop() || '');
				return reply(files.get(id)?.body || '', files.has(id) ? 200 : 404, 'text/plain');
			}
			if (parsed.pathname === '/drive/v3/files' && method === 'GET') {
				const parent = /'([^']+)' in parents/.exec(parsed.searchParams.get('q') || '')?.[1] || '';
				return reply({ files: [...files.values()].filter((item) => item.parents.includes(parent)).map((item) => ({ id: item.id, name: item.name, mimeType: item.mimeType, modifiedTime: '2026-01-01T00:00:00.000Z', size: String(item.body.length) })) });
			}
			if (parsed.pathname.startsWith('/upload/drive/')) {
				const text = init?.body instanceof Blob
					? await new Promise<string>((resolve, reject) => {
						const reader = new FileReader();
						reader.onload = () => resolve(String(reader.result || ''));
						reader.onerror = () => reject(reader.error);
						reader.readAsText(init.body as Blob);
					})
					: String(init?.body || '');
				const name = /"name":"([^"]+)"/.exec(text)?.[1] || 'Part.cad.json';
				const existing = /\/files\/([^?]+)/.exec(parsed.pathname)?.[1];
				const payload = text.split('application/json').pop()?.split('\r\n--')[0]?.replace(/^\r\n\r\n/, '') || text;
				if (existing) {
					const current = files.get(decodeURIComponent(existing));
					if (current) {
						current.name = name;
						current.body = payload;
						return reply({ id: current.id });
					}
				}
				const id = `drive-${nextId++}`;
				files.set(id, { id, name, mimeType: 'application/json', parents: ['root'], body: payload });
				return reply({ id });
			}
			const media = /^\/drive\/v3\/files\/([^/]+)$/.exec(parsed.pathname);
			if (media && method === 'GET') {
				const current = files.get(decodeURIComponent(media[1]));
				return current ? reply({ id: current.id, name: current.name, parents: current.parents }) : reply('missing', 404);
			}
			if (media && method === 'PATCH') {
				const current = files.get(decodeURIComponent(media[1]));
				if (!current) return reply('missing', 404);
				if (init?.body) {
					const body = JSON.parse(String(init.body)) as { name?: string };
					if (body.name) current.name = body.name;
				}
				const add = parsed.searchParams.get('addParents');
				if (add) current.parents = [add];
				return reply({ id: current.id, name: current.name, parents: current.parents });
			}
			if (media && method === 'DELETE') {
				files.delete(decodeURIComponent(media[1]));
				return reply('', 204);
			}
			if (parsed.pathname === '/drive/v3/files' && method === 'POST') {
				const body = JSON.parse(String(init?.body || '{}')) as { name: string; mimeType: string; parents: string[] };
				const id = `drive-${nextId++}`;
				files.set(id, { id, name: body.name, mimeType: body.mimeType, parents: body.parents || ['root'], body: '' });
				return reply({ id, name: body.name });
			}
			return reply('nope', 500);
		}
		return heldFetch(input, init);
	}) as typeof fetch;
}

test('files restore, save, and move parts on Drive and an account', async () => {
	const env = (globalThis as typeof globalThis & { __cadEnv: DriveEnv }).__cadEnv;
	const heldFetch = globalThis.fetch;
	const root = directory({ kind: 'directory', name: 'Home', kids: new Map() });
	const files = new Map<string, StoredDrive>();
	document.body.appendChild(document.createElement('cad-files'));
	await rememberComputerDirectory(root);
	const page = await guestPage();
	try {
		const document = await seedCube(page);
		const text = JSON.stringify({ cad: 1, name: document.name, document });
		await writeDiskText('', document.name, text);
		rememberDiskPath(document.id, `${document.name}.cad.json`);
		rememberHome(document.id, 'computer');
		await page.refreshComputer();
		page.computerAccess = 'ready';
		expect(await page.restoreOpenPart(document.id)).toBe(true);
		forgetHome(document.id);
		expect(await page.ensureHome(document.id)).toBe('computer');
		forgetHome(document.id);
		forgetDiskPath(document.id);
		expect(await page.ensureHome(document.id)).toBe('computer');
		rememberDiskPath(document.id, `${document.name}.cad.json`);
		rememberHome(document.id, 'computer');
		const handleNode = { kind: 'file' as const, name: 'Handle.cad.json', text, lastModified: Date.now() };
		const handle = file(handleNode, new Map([[handleNode.name, handleNode]]));
		await rememberHandle('handle-1', handle);
		forgetHome('handle-1');
		expect(await page.loadComputerPart('handle-1')).toBeNull();
		page.chooser = true;
		page.filePlace = 'computer';
		page.shelf = '';
		await page.refreshComputer();
		page.chooser = false;
		const missing = directory({ kind: 'directory', name: 'Home', kids: new Map() }) as FileSystemDirectoryHandle & { getDirectoryHandle: () => Promise<FileSystemDirectoryHandle> };
		missing.getDirectoryHandle = async () => {
			const error = new Error('gone') as Error & { name: string };
			error.name = 'NotFoundError';
			throw error;
		};
		await rememberComputerDirectory(missing);
		page.chooser = true;
		page.filePlace = 'computer';
		page.shelf = 'Gone';
		await page.refreshComputer().catch(() => undefined);
		await rememberComputerDirectory(root);
		await page.refreshComputer();
		page.computerAccess = 'ready';
		await forgetComputerDirectory();
		await page.refreshComputer();
		await rememberComputerDirectory(root);
		await page.refreshComputer();
		page.computerAccess = 'ready';
		page.renameFile('Other name', 'missing-part');
		page.parameterTimer = window.setTimeout(() => undefined, 1000);
		page.placementTimer = window.setTimeout(() => undefined, 1000);
		page.poseTimer = window.setTimeout(() => undefined, 1000);
		page.pendingParameters = null;
		page.pendingPlacement = { 'body:body-1': { body: document.bodies?.[0]?.id, x: 0, y: 0, z: 0 } };
		page.pendingOffset = null;
		page.pendingPose = null;
		await page.flushWork();
		await settled(page);
		page.fileAsk = 'open';
		page.chooseFileSource('cloud');
		page.chooseFileSource('drive');
		(window as unknown as { showOpenFilePicker?: unknown }).showOpenFilePicker = async () => {
			const error = new Error('cancel') as Error & { name: string };
			error.name = 'AbortError';
			throw error;
		};
		await page.pickComputer();
		(window as unknown as { showOpenFilePicker?: unknown }).showOpenFilePicker = async () => [{
			kind: 'file',
			name: 'Handle.cad.json',
			getFile: async () => new File([text], 'Handle.cad.json', { type: 'application/json' }),
		}];
		await page.pickComputer();
		await settled(page);
		(window as unknown as { showOpenFilePicker?: unknown }).showOpenFilePicker = undefined;
		await page.pickComputer();
		await page.readComputerFile(new File(['solid'], 'part.stl', { type: 'model/stl' }), handle);
		await settled(page);
		const opened = new File([text], `${document.name}.cad.json`, { type: 'application/json' });
		await page.readComputerFile(opened, handle);
		await settled(page);
		page.onAction({ detail: { action: 'new-assembly' } });
		await settled(page);
		await page.openedLocal(page.document as never, true);
		page.document = document;
		page.adopt(document);
		rememberHome(document.id, 'account');
		page.user = { guest: true, id: 'guest' };
		await page.openTab(document.id, true);
		await page.saveFile();
		await page.restoreTabsNow([{ id: document.id, name: document.name }], document.id);
		page.user = { guest: true, id: 'guest' };
		writeOpenTabs('guest', [], '');
		await page.openWorkspace();
		await settled(page);

		enableDrive(env);
		const driveFetch = stubDrive(heldFetch, files, { id: 'file-1', name: `${document.name}.cad.json` });
		files.set('file-1', { id: 'file-1', name: `${document.name}.cad.json`, mimeType: 'application/json', parents: ['root'], body: text });
		globalThis.fetch = driveFetch;
		window.fetch = driveFetch;
		rememberDriveFile(document.id, 'file-1', '');
		forgetHome(document.id);
		forgetDiskPath(document.id);
		expect(await page.ensureHome(document.id)).toBe('drive');
		expect(await page.loadDrivePart(document.id)).toBeTruthy();
		rememberHome(document.id, 'drive');
		page.document = document;
		page.adopt(document);
		await page.keepDrive(document.name, '');
		await page.persistPartDisk(document.id);
		await page.saveFile();
		await settled(page);
		page.filePlace = 'drive';
		page.driveAccess = 'ready';
		page.driveFiles = [{ id: 'file-1', name: document.name }];
		page.fileIntent = 'save';
		page.saveAsName = document.name;
		await page.saveHere();
		await page.saveCopyToDrive(`${document.name} drive`);
		await settled(page);
		page.fileAsk = 'insert';
		page.chooseFileSource('drive');
		await page.showDriveFiles('open');
		await page.pickDriveOpen();
		await settled(page);

		env.VITE_API_URL = 'http://api.test';
		setMode('account');
		setOnline(true);
		page.user = { id: 'ada', guest: false, email: 'ada@example.test', name: 'Ada' };
		const packed = packDocument(page.document as never);
		const accountFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			if (url.includes('googleapis.com') || url.includes('/upload/drive/')) return driveFetch(input, init);
			if (url === '/mock-file' || url.endsWith('/mock-file')) return heldFetch(input);
			if (url.includes('/mesh')) {
				return {
					ok: true,
					status: 200,
					headers: { get: (name: string) => name.toLowerCase() === 'content-type' ? 'application/octet-stream' : null },
					arrayBuffer: async () => packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength),
					text: async () => '',
				};
			}
			if (url.includes('/documents') && (init?.method || 'GET') === 'GET') {
				return jsonReply({ documents: [{ id: document.id, name: document.name, folder: 'bin' }], folders: [{ id: 'bin', name: 'Bin' }] });
			}
			if (url.includes('/documents')) {
				return jsonReply({ ...document, id: 'cloud-copy', name: `${document.name} copy` });
			}
			if (url.includes('/folder')) return jsonReply({ ok: true });
			if ((init?.method || 'GET') === 'DELETE') return jsonReply({ ok: true });
			if (url.includes('mesh=0') && url.includes('bad-mesh')) return jsonReply(document);
			return jsonReply({ ...document, mesh: undefined });
		}) as typeof fetch;
		globalThis.fetch = accountFetch;
		window.fetch = accountFetch;
		rememberHome(document.id, 'account');
		page.documents = [{ id: document.id, name: document.name, folder: 'bin' }];
		await page.refreshDocuments();
		expect(page.tabMark(document.id).place).toBe('cloud');
		forgetHome(document.id);
		forgetDiskPath(document.id);
		page.documents = [{ id: 'listed-1', name: 'Listed' }];
		expect(await page.ensureHome('listed-1')).toBe('account');
		rememberHome(document.id, 'account');
		setMode('account');
		setOnline(true);
		page.user = { id: 'ada', guest: false, email: 'ada@example.test', name: 'Ada' };
		const loaded = await page.loadPart(document.id);
		expect(loaded.id).toBe(document.id);
		globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
			if (String(input).includes('/mesh')) {
				return {
					ok: true,
					status: 200,
					headers: { get: () => 'application/octet-stream' },
					arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
					text: async () => '',
				};
			}
			return accountFetch(input, init);
		}) as typeof fetch;
		await page.loadPart(document.id);
		globalThis.fetch = accountFetch;
		window.fetch = accountFetch;
		page.document = document;
		page.adopt(document);
		page.user = { id: 'ada', guest: false, email: 'ada@example.test', name: 'Ada' };
		setMode('account');
		await page.saveFile();
		await settled(page);
		page.documents = [{ id: document.id, name: document.name, folder: '' }];
		await page.keepAccount(document.name, 'bin');
		page.beginOpen();
		page.beginSaveAs();
		page.fileAsk = 'open';
		page.chooseFileSource('cloud');
		await settled(page);
		page.fileAsk = 'save-as';
		page.chooseFileSource('cloud');
		await settled(page);
		await page.saveAsLocal();
		await settled(page);
		page.document = document;
		rememberHome(document.id, 'account');
		page.filePlace = 'account';
		page.fileIntent = 'save';
		page.saveAsName = document.name;
		page.shelf = 'bin';
		await page.saveHere();
		page.fileIntent = 'save-as';
		await page.saveHere();
		await page.saveCopyToAccount(`${document.name} account`);
		await settled(page);
		rememberHome(document.id, 'computer');
		rememberDiskPath(document.id, `${document.name}.cad.json`);
		await writeDiskText('', document.name, text);
		page.computerFiles = [{ id: `${document.name}.cad.json`, name: document.name }];
		page.computerAccess = 'ready';
		await page.copyToAccount(document.id);
		await page.moveToAccount(`${document.name}.cad.json`);
		await settled(page);
		page.document = { ...document, id: 'cloud-copy', name: `${document.name} copy` };
		rememberHome('cloud-copy', 'account');
		page.computerAccess = 'ready';
		await page.copyToComputer('cloud-copy');
		await page.moveToComputer('cloud-copy');
		await settled(page);
		globalThis.fetch = (async () => jsonReply({ message: 'nope' }, 500)) as typeof fetch;
		await page.moveToComputer('cloud-copy');
		page.document = document;
		page.tabs = [{ id: document.id, name: document.name }];
		await page.closeTab(document.id, true);
		await settled(page);
		page.saveAsName = '';
		page.document = document;
		await page.saveHere();
		page.computerAccess = 'ready';
		page.filePlace = 'computer';
		page.fileIntent = 'save-as';
		page.saveAsName = document.name;
		page.computerFiles = [{ id: `${document.name}.cad.json`, name: document.name }];
		rememberHome(document.id, 'computer');
		rememberDiskPath(document.id, 'other.cad.json');
		await page.saveHere();
		expect(page.status || page.error).toBeTruthy();
	} finally {
		await settled(page);
		page.stopLive?.();
		page.stopSync?.();
		page.remove();
		globalThis.fetch = heldFetch;
		window.fetch = heldFetch;
		env.VITE_API_URL = '';
		env.VITE_GOOGLE_CLIENT_ID = '';
		env.VITE_GOOGLE_API_KEY = '';
		env.VITE_GOOGLE_APP_ID = '';
		sessionStorage.removeItem('cad-drive-token');
		setMode('guest');
		setOnline(true);
		await forgetComputerDirectory();
		document.querySelector('cad-files')?.remove();
	}
});

test('a file open still restores when the cad file keeps its own id', async () => {
	const page = await guestPage();
	try {
		const document = await seedCube(page);
		const text = JSON.stringify({ cad: 1, name: 'Hook', document: { ...document, name: 'Hook' } });
		const handleNode = { kind: 'file' as const, name: 'Hook.cad.json', text, lastModified: Date.now() };
		const handle = file(handleNode, new Map([[handleNode.name, handleNode]]));
		await page.readComputerFile({ name: 'Hook.cad.json', text: async () => text } as File, handle);
		await settled(page);
		const id = page.document?.id || '';
		expect(id).toBe(document.id);
		const restored = await page.loadComputerPart(id);
		expect(restored?.id).toBe(id);
		expect(restored?.name).toBe('Hook');
		expect(await page.restoreOpenPart(id)).toBe(true);
		handle.getFile = async () => {
			throw new Error('The file could not be read.');
		};
		expect((await page.loadComputerPart(id))?.id).toBe(id);
	} finally {
		page.remove();
	}
});

test('a selected body can be saved as its own part', async () => {
	const page = await guestPage();
	try {
		const original = await seedCube(page);
		page.selected = '';
		page.picked = [];
		await page.saveAsPart('');
		expect(page.status).toMatch(/select/i);
		expect(page.document?.id).toBe(original.id);
		const cube = original.features.find((feature) => feature.type === 'cube');
		page.selected = cube?.id || '';
		page.picked = cube?.id ? [cube.id] : [];
		await page.saveAsPart(page.selected);
		await settled(page);
		expect(page.document?.id).not.toBe(original.id);
		expect((page.document?.bodies || []).length).toBeGreaterThan(0);
		expect(page.document?.features.some((feature) => feature.type === 'cube')).toBe(true);
		expect((page.documentTabs() as { id: string }[]).some((tab) => tab.id === original.id)).toBe(true);
		expect(page.status).toMatch(/own part/i);
	} finally {
		page.remove();
	}
});

test('saving a nested assembly keeps the inserted assembly triangles', async () => {
	const page = await guestPage();
	try {
		setMode('guest');
		setOnline(true);
		page.user = { guest: true, id: 'guest' };
		page.filePlace = 'computer';
		const part = await seedCube(page);
		rememberHome(part.id, 'computer');
		page.onAction({ detail: { action: 'new-assembly' } });
		await settled(page);
		rememberHome(page.document?.id || '', 'computer');
		await page.insertPart(part.id);
		await settled(page);
		const legId = page.document?.id || '';
		const legName = page.document?.name || 'Leg';
		const legFile = { kind: 'file' as const, name: `${legName}.cad.json`, text: '', lastModified: Date.now() };
		await rememberHandle(legId, file(legFile, new Map([[legFile.name, legFile]])));
		rememberHome(legId, 'computer');
		page.onAction({ detail: { action: 'new-assembly' } });
		await settled(page);
		rememberHome(page.document?.id || '', 'computer');
		page.filePlace = 'computer';
		page.error = '';
		await page.insertPart(legId);
		await settled(page);
		expect(page.error).toBe('');
		expect(page.document?.instances?.[0]?.source).toBe(legId);
		await page.insertPart(legId);
		await settled(page);
		expect(page.document?.instances).toHaveLength(2);
		await page.persistPartDisk(legId);
		const saved = JSON.parse(legFile.text) as { document?: { kind?: string; instances?: { bodies?: { mesh?: { indices?: number[] } }[] }[] } };
		expect(saved.document?.kind).toBe('assembly');
		expect(saved.document?.instances?.[0]?.bodies?.[0]?.mesh?.indices?.length).toBeGreaterThan(0);
		const writes: string[] = [];
		const persist = page.persistPartDisk.bind(page);
		page.persistPartDisk = async (sourceId: string) => {
			writes.push(sourceId);
			await persist(sourceId);
		};
		await page.persistAssemblySources();
		expect(writes).toEqual([legId]);
		const partFile = { kind: 'file' as const, name: `${part.name}.cad.json`, text: '', lastModified: Date.now() };
		await rememberHandle(part.id, file(partFile, new Map([[partFile.name, partFile]])));
		rememberHome(part.id, 'computer');
		await page.persistPartDisk(part.id);
		const partSaved = JSON.parse(partFile.text) as { document?: { bodies?: { mesh?: { indices?: number[] } }[] } };
		expect(partSaved.document?.bodies?.[0]?.mesh?.indices?.length || 0).toBe(0);
	} finally {
		page.remove();
	}
});
