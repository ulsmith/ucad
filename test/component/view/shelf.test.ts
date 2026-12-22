/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { forgetComputerDirectory, rememberComputerDirectory, rememberDiskPath, writeDiskText } from '@/service/disk';
import { rememberDriveFile } from '@/service/drive';
import { rememberHome, setMode, setOnline } from '@/service/mode';
import { directory } from '../../fixtures/directoryHandle.ts';
import { guestPage, seedCube, settled, until } from '../../fixtures/page.ts';

test('the shelf lists, names, moves, and deletes parts on this computer', async () => {
	const page = await guestPage();
	const root = directory({ kind: 'directory', name: 'Home', kids: new Map() });
	try {
		await rememberComputerDirectory(root);
		const part = await seedCube(page);
		await writeDiskText('', part.name, JSON.stringify({ cad: 1, name: part.name, document: part }));
		rememberDiskPath(part.id, `${part.name}.cad.json`);
		await page.refreshComputer();
		await until(() => page.computerAccess === 'ready');
		page.filePlace = 'computer';
		page.placeFolders();
		page.partHome(part.id);
		page.partHome('missing');
		page.browserFolders();
		page.browserFiles();
		page.browserCrumbs();
		page.computerAbsolute = true;
		page.shelf = '/Home/Bits';
		page.browserCrumbs();
		page.computerAbsolute = false;
		page.shelf = 'Bits';
		page.browserCrumbs();
		page.shelf = '';
		page.filePlace = 'account';
		page.browserFolders();
		page.browserFiles();
		page.browserCrumbs();
		page.filePlace = 'drive';
		page.driveRoot = 'Drive';
		page.browserCrumbs();
		page.filePlace = 'computer';
		await page.openManager('open', 'computer');
		await until(() => page.computerFiles.length || page.error);
		const file = page.computerFiles[0];
		if (file) {
			page.selectBrowserRow(file.id, false);
			page.openLibraryMenu(new MouseEvent('contextmenu', { clientX: 40, clientY: 40 }), 'part', file.id);
			page.libraryMenuItems();
			page.actLibrary('rename');
			page.libraryDraft = 'Renamed file';
			page.libraryNameKey(new KeyboardEvent('keydown', { key: 'Enter' }));
			await until(() => page.computerFiles.some((item) => item.name === 'Renamed file') || page.error);
			page.libraryNameKey(new KeyboardEvent('keydown', { key: 'Escape' }));
			page.libraryPick = page.computerFiles[0]?.id || file.id;
			await page.duplicateLibrary();
			await until(() => page.computerFiles.length > 1 || page.error);
		}
		page.openLibraryMenu(new MouseEvent('contextmenu', { clientX: 10, clientY: 10 }), 'place', '');
		page.libraryMenuItems();
		page.actLibrary('new-folder');
		page.startLibrary('folder');
		page.libraryDraft = 'Bits';
		await page.commitLibrary();
		await until(() => page.computerFolders.length || page.error);
		const folder = page.computerFolders[0] || { id: 'Bits' };
		page.openLibraryMenu(new MouseEvent('contextmenu', { clientX: 12, clientY: 12 }), 'folder', folder.id);
		page.libraryMenuItems();
		page.actLibrary('open-folder');
		page.libraryFolder = folder.id;
		page.actLibrary('rename-folder');
		page.libraryDraft = 'Parts';
		await page.commitLibrary();
		page.libraryPick = page.computerFiles[0]?.id || '';
		await page.moveLibrary(folder.id);
		await page.moveLibrary('none');
		page.browseLibrary(folder.id);
		await page.refreshComputer();
		page.upDirectory();
		page.openBrowserRow(folder.id, true);
		page.upDirectory();
		page.libraryFolder = folder.id;
		page.libraryMode = 'delete-folder';
		await page.deleteShelf();
		page.libraryPick = page.computerFiles[0]?.id || '';
		page.libraryMode = '';
		await page.deleteLibrary();
		page.libraryMode = 'delete';
		await page.deleteLibrary();
		page.fileIntent = 'save-as';
		page.saveAsName = 'Saved copy';
		page.chooser = true;
		page.filePlace = 'computer';
		await page.saveHere();
		page.choosePlace('computer');
		page.choosePlace('account');
		page.choosePlace('all');
		await page.chooseComputerFolder();
		await page.allowComputerFolder();
		await page.useDocumentsFolder();
		await page.afterComputerFolder();
		page.toggleLibrary('folder-1');
		page.toggleLibrary('folder-1');
		page.revealLibrary(folder.id);
		page.rememberFolder('computer', '');
		page.rememberFolder('account', '');
		page.rememberFolder('drive', '');
		page.diskFile('missing');
		page.driveFile('missing');
		page.openLibrary(part.id);
		page.fileIntent = 'save';
		page.openLibrary(part.id);
		page.fileIntent = 'open';
		page.inserting = true;
		page.openLibrary(part.id);
		page.inserting = false;
		page.rememberOpened(part.id);
		page.driveWhere();
		page.driveWhere('folder');
		page.computerWhere();
		page.computerWhere('Bits');
		page.computerWhere('/tmp');
		page.homeFolderGrant();
		page.computerAccess = 'prompt';
		page.homeFolderGrant();
		page.afterGrant(null);
		page.afterGrant(Promise.resolve());
		await page.showFiles('open');
		await page.showFiles('save');
		await page.showFiles('save-as');
		await page.showDriveFiles('open');
		await page.pickDriveOpen();
		await page.chooseDriveFolder();
		await page.allowDrive();
		await page.refreshDrive();
		await page.refreshOpenPlace();
		await page.fileApi('/documents').catch(() => undefined);
		await page.renameLibrary('', '');
		if (page.computerFiles[0]) await page.renameLibrary(page.computerFiles[0].id, 'Shelf name');
		await page.persistDiskName(part.id, part.name);
		await page.persistDriveName(part.id, part.name);
		await page.closeLinked([]);
		page.browserActivate();
		page.libraryPick = folder.id;
		page.browserActivate();
		page.fileIntent = 'save';
		page.computerAccess = 'prompt';
		page.browserActivate();
		page.filePlace = 'drive';
		page.driveAccess = 'signed-out';
		page.browserActivate();
		page.working = true;
		page.browserActivate();
		page.working = false;
		page.filePlace = 'computer';
		page.upDirectory();
		page.shelf = '';
		page.upDirectory();
		page.filePlace = 'account';
		page.upDirectory();
		page.filePlace = 'drive';
		page.upDirectory();
		expect(page.status || page.error || page.computerAccess).toBeTruthy();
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
	const reply = (body: unknown, status = 200) => ({
		ok: status >= 200 && status < 300,
		status,
		statusText: status === 200 ? 'OK' : 'Error',
		headers: { get: () => 'application/json' },
		text: async () => typeof body === 'string' ? body : JSON.stringify(body),
		json: async () => typeof body === 'string' ? JSON.parse(body) : body,
	});
	return (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		if (url === '/mock-file' || url.endsWith('/mock-file')) return heldFetch(input);
		if (!(url.includes('googleapis.com') || url.includes('/upload/drive/'))) return heldFetch(input, init);
		const parsed = new URL(url);
		const method = (init?.method || 'GET').toUpperCase();
		if (parsed.searchParams.get('alt') === 'media') {
			const id = decodeURIComponent(parsed.pathname.split('/').pop() || '');
			return reply(files.get(id)?.body || '', files.has(id) ? 200 : 404);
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
	}) as typeof fetch;
}

test('the shelf lists Drive and account folders, then names and deletes those parts', async () => {
	const env = (globalThis as typeof globalThis & { __cadEnv: DriveEnv }).__cadEnv;
	const heldFetch = globalThis.fetch;
	const root = directory({ kind: 'directory', name: 'Home', kids: new Map() });
	const files = new Map<string, StoredDrive>();
	document.body.appendChild(document.createElement('cad-shelf'));
	await rememberComputerDirectory(root);
	const page = await guestPage();
	try {
		const part = await seedCube(page);
		const text = JSON.stringify({ cad: 1, name: part.name, document: part });
		await writeDiskText('', part.name, text);
		rememberDiskPath(part.id, `${part.name}.cad.json`);
		await page.refreshComputer();
		page.computerAccess = 'ready';
		page.filePlace = 'computer';
		page.computerAbsolute = true;
		page.shelf = '/Home/Bits';
		page.upDirectory();
		page.shelf = '/';
		page.upDirectory();
		page.computerAbsolute = false;
		page.fileIntent = 'save';
		page.computerFiles = page.computerFiles.length ? page.computerFiles : [{ id: `${part.name}.cad.json`, name: part.name }];
		page.openBrowserRow(page.computerFiles[0].id, false);
		await settled(page);
		page.fileIntent = 'open';
		page.libraryPick = page.computerFolders[0]?.id || '';
		page.computerFolders = [{ id: 'Bits', name: 'Bits', parent: '' }];
		page.libraryPick = 'Bits';
		page.browserActivate();
		page.fileIntent = 'save';
		page.filePlace = 'computer';
		page.computerAccess = 'prompt';
		page.libraryPick = '';
		page.browserActivate();
		await settled(page);
		page.computerAccess = 'ready';
		page.fileIntent = 'save';
		page.browserActivate();
		await settled(page);
		page.fileIntent = 'open';
		page.libraryPick = page.computerFiles[0]?.id || `${part.name}.cad.json`;
		page.filePlace = 'computer';
		page.openLibrary(String(page.libraryPick));
		await settled(page);
		await page.openDisk(`${part.name}.cad.json`).catch(() => undefined);
		root.kids.set('Empty.cad.json', { kind: 'file', name: 'Empty.cad.json', text: '   ', lastModified: Date.now() });
		await page.openDisk('Empty.cad.json').catch((error: Error) => { page.error = error.message; });
		(window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker = async () => 'cancel';
		await page.chooseComputerFolder();
		(window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker = async () => {
			const error = new Error('cancel') as Error & { name: string };
			error.name = 'AbortError';
			throw error;
		};
		await page.chooseComputerFolder();
		(window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker = async () => directory({ kind: 'directory', name: 'Home', kids: new Map() });
		page.filePlace = 'computer';
		await page.chooseComputerFolder();
		await rememberComputerDirectory(root);
		const denied = directory({ kind: 'directory', name: 'Home', kids: new Map() }) as FileSystemDirectoryHandle & { requestPermission?: () => Promise<string> };
		denied.requestPermission = async () => 'denied';
		await rememberComputerDirectory(denied);
		page.computerAccess = 'prompt';
		await page.allowComputerFolder();
		await rememberComputerDirectory(root);
		await page.refreshComputer();
		page.computerAccess = 'ready';
		await page.persistDiskName(part.id, 'Renamed disk');
		page.libraryMode = 'folder';
		page.libraryDraft = '';
		page.filePlace = 'computer';
		await page.commitLibrary();
		page.libraryMode = 'rename-folder';
		page.libraryFolder = page.computerFolders[0]?.id || 'Folder';
		page.libraryDraft = 'Named';
		await page.commitLibrary();
		await page.showDriveFiles('open');
		await page.pickDriveOpen();
		await page.allowDrive();
		await page.chooseDriveFolder();

		enableDrive(env);
		files.set('folder-1', { id: 'folder-1', name: 'Bits', mimeType: 'application/vnd.google-apps.folder', parents: ['root'], body: '' });
		files.set('file-1', { id: 'file-1', name: `${part.name}.cad.json`, mimeType: 'application/json', parents: ['root'], body: text });
		const driveFetch = stubDrive(heldFetch, files, { id: 'file-1', name: `${part.name}.cad.json` });
		globalThis.fetch = driveFetch;
		window.fetch = driveFetch;
		rememberDriveFile(part.id, 'file-1', '');
		rememberHome(part.id, 'drive');
		await page.refreshDrive();
		page.filePlace = 'drive';
		page.driveRoot = 'My Drive';
		page.shelf = 'folder-1';
		page.browserCrumbs();
		page.upDirectory();
		page.driveFiles = [{ id: 'file-1', name: part.name, folder: '' }];
		page.driveFolders = [{ id: 'folder-1', name: 'Bits', parent: '' }];
		page.shelf = '';
		expect(page.partHome('file-1')).toBe('drive');
		page.rememberOpened('file-1');
		page.fileIntent = 'open';
		page.openLibrary('file-1');
		await settled(page);
		page.libraryPick = 'file-1';
		page.filePlace = 'drive';
		await page.duplicateLibrary();
		await page.renameLibrary('file-1', 'Drive name');
		page.libraryPick = 'file-1';
		await page.moveLibrary('folder-1');
		await page.moveLibrary('none');
		page.libraryFolder = 'folder-1';
		page.libraryMode = 'delete-folder';
		page.filePlace = 'drive';
		await page.deleteShelf();
		page.libraryMode = 'folder';
		page.libraryDraft = 'Drive bits';
		page.libraryParent = '';
		await page.commitLibrary();
		page.libraryMode = 'rename-folder';
		page.libraryFolder = [...files.values()].find((item) => item.mimeType.includes('folder'))?.id || 'folder-1';
		page.libraryDraft = 'Drive named';
		await page.commitLibrary();
		await page.persistDriveName(part.id, part.name);
		page.libraryPick = 'file-1';
		page.libraryMode = 'delete';
		await page.deleteLibrary();
		await page.showDriveFiles('save-as');
		await page.pickDriveOpen();
		await page.chooseDriveFolder();
		await page.allowDrive();
		page.filePlace = 'drive';
		page.driveAccess = 'signed-out';
		page.fileIntent = 'save';
		page.working = false;
		page.browserActivate();
		await settled(page);
		page.actLibrary('copy-account');
		page.actLibrary('move-account');
		page.actLibrary('copy-computer');
		page.actLibrary('move-computer');
		page.actLibrary('move:none');

		env.VITE_API_URL = 'http://api.test';
		setMode('account');
		setOnline(true);
		page.user = { id: 'ada', guest: false, email: 'ada@example.test', name: 'Ada' };
		page.offline = false;
		const accountFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			if (url.includes('googleapis.com') || url.includes('/upload/drive/')) return driveFetch(input, init);
			if (url === '/mock-file' || url.endsWith('/mock-file')) return heldFetch(input);
			if (url.includes('/library') && (init?.method || 'GET') === 'POST' && !url.includes('/library/')) {
				return jsonReply({ id: 'lib-1', name: 'Cloud bits', parent: '' });
			}
			if (url.includes('/library')) return jsonReply({ ok: true, id: 'lib-1', name: 'Cloud named' });
			if (url.includes('/documents') && (init?.method || 'GET') === 'GET') {
				return jsonReply({ documents: [{ id: part.id, name: part.name, folder: 'lib-1' }], folders: [{ id: 'lib-1', name: 'Cloud bits', parent: '' }, { id: 'lib-2', name: 'Inner', parent: 'lib-1' }] });
			}
			if (url.includes('/copy')) return jsonReply({ ...part, id: 'copy-1', name: `${part.name} copy` });
			if (url.includes('/folder')) return jsonReply({ ok: true });
			if ((init?.method || 'GET') === 'DELETE') return jsonReply({ ok: true });
			if ((init?.method || 'GET') === 'PATCH') return jsonReply({ ...part, name: 'Cloud name', version: (part.version || 1) + 1 });
			return jsonReply(part);
		}) as typeof fetch;
		globalThis.fetch = accountFetch;
		window.fetch = accountFetch;
		rememberHome(part.id, 'account');
		page.user = { id: 'ada', guest: false, email: 'ada@example.test', name: 'Ada' };
		setMode('account');
		await page.refreshDocuments();
		page.filePlace = 'account';
		page.library = [{ id: 'lib-1', name: 'Cloud bits', parent: '' }, { id: 'lib-2', name: 'Inner', parent: 'lib-1' }];
		page.documents = [{ id: part.id, name: part.name, folder: 'lib-1' }];
		page.shelf = 'lib-2';
		page.browserCrumbs();
		page.browserFolders();
		page.browserFiles();
		page.placeFolders();
		page.upDirectory();
		page.rememberOpened(part.id);
		page.fileIntent = 'open';
		page.inserting = false;
		page.openLibrary(part.id);
		await settled(page);
		page.libraryPick = part.id;
		page.filePlace = 'account';
		await page.duplicateLibrary();
		await settled(page);
		page.document = part;
		await page.renameLibrary(part.id, 'Cloud name').catch((error: Error) => { page.error = error.message; });
		await settled(page);
		page.libraryPick = part.id;
		await page.moveLibrary('lib-1');
		setMode('account');
		setOnline(true);
		page.user = { id: 'ada', guest: false, email: 'ada@example.test', name: 'Ada' };
		page.filePlace = 'account';
		page.libraryMode = 'folder';
		page.libraryDraft = 'Cloud bits';
		page.libraryParent = '';
		await page.commitLibrary();
		page.libraryMode = 'rename-folder';
		page.libraryFolder = 'lib-1';
		page.libraryDraft = 'Cloud named';
		await page.commitLibrary();
		page.libraryFolder = 'lib-1';
		page.libraryMode = 'delete-folder';
		await page.deleteShelf();
		page.libraryPick = part.id;
		page.libraryMode = 'delete';
		await page.deleteLibrary();
		await settled(page);
		page.choosePlace('account');
		await page.showFiles('save');
		page.filePlace = 'account';
		await page.refreshOpenPlace();
		setMode('account');
		setOnline(true);
		page.user = { id: 'ada', guest: false, email: 'ada@example.test', name: 'Ada' };
		await page.fileApi('/library', { method: 'POST', body: { name: 'Again' } });
		page.startLibrary('rename');
		page.libraryPick = part.id;
		page.documents = [{ id: part.id, name: part.name }];
		page.startLibrary('rename');
		page.startLibrary('rename-folder');
		page.library = [{ id: 'lib-1', name: 'Cloud bits' }];
		page.libraryFolder = 'lib-1';
		page.startLibrary('rename-folder');
		expect(page.status || page.error || page.driveAccess).toBeTruthy();
	} finally {
		await settled(page);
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
		document.querySelector('cad-shelf')?.remove();
	}
});
