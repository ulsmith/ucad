/** @jest-environment jsdom */
import { beforeEach, expect, test } from '@jest/globals';
import {
	beginDriveAccess,
	clearDriveToken,
	documentForDriveFile,
	driveConfigured,
	driveFileFor,
	driveFolderFor,
	driveFolderName,
	driveFolderParent,
	driveSignedIn,
	ensureDriveHome,
	ensureDriveScripts,
	forgetDriveFile,
	forgetDriveHome,
	knownDriveHome,
	makeDriveFolder,
	moveDriveEntry,
	pickDriveFile,
	pickDriveFolder,
	readDriveText,
	rememberDriveFile,
	rememberDriveHome,
	removeDrive,
	removeDriveFolder,
	renameDriveEntry,
	scanDrive,
	writeDriveBytes,
	writeDriveText,
} from '@/service/drive';

type DriveEnv = {
	VITE_GOOGLE_CLIENT_ID: string;
	VITE_GOOGLE_API_KEY: string;
	VITE_GOOGLE_APP_ID: string;
};

const env = (globalThis as typeof globalThis & { __cadEnv: DriveEnv }).__cadEnv;

type StoredFile = { id: string; name: string; mimeType: string; parents: string[]; body: string; modifiedTime: string };

const files = new Map<string, StoredFile>();
let nextId = 1;

function enableDrive() {
	env.VITE_GOOGLE_CLIENT_ID = 'client.apps.googleusercontent.com';
	env.VITE_GOOGLE_API_KEY = 'key';
	env.VITE_GOOGLE_APP_ID = '123';
}

function disableDrive() {
	env.VITE_GOOGLE_CLIENT_ID = '';
	env.VITE_GOOGLE_API_KEY = '';
	env.VITE_GOOGLE_APP_ID = '';
}

function reply(body: unknown, status = 200) {
	const text = typeof body === 'string' ? body : JSON.stringify(body);
	return {
		ok: status >= 200 && status < 300,
		status,
		text: async () => text,
		json: async () => (typeof body === 'string' ? JSON.parse(text) : body),
	};
}

beforeEach(() => {
	localStorage.clear();
	sessionStorage.clear();
	clearDriveToken();
	files.clear();
	nextId = 1;
	disableDrive();
	files.set('home', { id: 'home', name: 'Cad', mimeType: 'application/vnd.google-apps.folder', parents: [], body: '', modifiedTime: '2026-01-01T00:00:00.000Z' });
	const driveFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = new URL(String(input));
		const method = (init?.method || 'GET').toUpperCase();
		const auth = new Headers(init?.headers).get('Authorization') || '';
		if (auth === 'Bearer expired') return reply('no', 401);
		if (url.pathname === '/drive/v3/files' && method === 'GET') {
			const query = url.searchParams.get('q') || '';
			const parent = /'([^']+)' in parents/.exec(query)?.[1] || '';
			const listed = [...files.values()].filter((file) => file.parents.includes(parent)).map((file) => ({
				id: file.id,
				name: file.name,
				mimeType: file.mimeType,
				modifiedTime: file.modifiedTime,
				size: String(file.body.length),
			}));
			return reply({ files: listed });
		}
		const media = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
		if (media && url.searchParams.get('alt') === 'media') {
			const file = files.get(decodeURIComponent(media[1]));
			return file ? reply(file.body) : reply('missing', 404);
		}
		if (media && method === 'GET') {
			const file = files.get(decodeURIComponent(media[1]));
			return file ? reply({ id: file.id, parents: file.parents, name: file.name }) : reply('missing', 404);
		}
		if (media && method === 'PATCH' && !url.pathname.includes('/upload/')) {
			const file = files.get(decodeURIComponent(media[1]));
			if (!file) return reply('missing', 404);
			if (init?.body) {
				const body = JSON.parse(String(init.body)) as { name?: string };
				if (body.name) file.name = body.name;
			}
			const add = url.searchParams.get('addParents');
			const remove = url.searchParams.get('removeParents');
			if (add) file.parents = [add];
			if (remove) file.parents = file.parents.filter((parent) => parent !== remove);
			return reply({ id: file.id, name: file.name, parents: file.parents });
		}
		if (media && method === 'DELETE') {
			files.delete(decodeURIComponent(media[1]));
			return reply('', 204);
		}
		if (url.pathname === '/drive/v3/files' && method === 'POST') {
			const body = JSON.parse(String(init?.body || '{}')) as { name: string; mimeType: string; parents: string[] };
			const id = `id-${nextId++}`;
			files.set(id, { id, name: body.name, mimeType: body.mimeType, parents: body.parents, body: '', modifiedTime: '2026-01-02T00:00:00.000Z' });
			return reply({ id, name: body.name });
		}
		if (url.pathname.startsWith('/upload/drive/v3/files')) {
			const text = init?.body instanceof Blob ? await new Promise<string>((resolve, reject) => {
				const reader = new FileReader();
				reader.onload = () => resolve(String(reader.result || ''));
				reader.onerror = () => reject(reader.error);
				reader.readAsText(init.body as Blob);
			}) : String(init?.body || '');
			const name = /"name":"([^"]+)"/.exec(text)?.[1] || 'Part.cad.json';
			const parents = /"parents":\["([^"]+)"\]/.exec(text)?.[1];
			const payload = text.split('application/json')[2]?.split('\r\n--')[0]?.replace(/^\r\n\r\n/, '') || text;
			const existing = /\/files\/([^?]+)/.exec(url.pathname)?.[1];
			if (existing) {
				const file = files.get(decodeURIComponent(existing));
				if (!file) return reply('missing', 404);
				file.name = name;
				file.body = payload;
				return reply({ id: file.id });
			}
			const id = `id-${nextId++}`;
			files.set(id, { id, name, mimeType: 'application/json', parents: parents ? [parents] : ['home'], body: payload, modifiedTime: '2026-01-02T00:00:00.000Z' });
			return reply({ id });
		}
		return reply('nope', 500);
	}) as typeof fetch;
	globalThis.fetch = driveFetch;
	window.fetch = driveFetch;
});

test('Drive stays off until the public Google values are set', async () => {
	expect(driveConfigured()).toBe(false);
	expect(await beginDriveAccess()).toBe('cancel');
	await ensureDriveScripts();
	enableDrive();
	expect(driveConfigured()).toBe(true);
});

test('a Drive home folder and file link are remembered', () => {
	expect(knownDriveHome()).toBeNull();
	expect(ensureDriveHome()).toEqual({ id: 'root', name: 'My Drive' });
	expect(knownDriveHome()).toEqual({ id: 'root', name: 'My Drive' });
	forgetDriveHome();
	rememberDriveHome({ id: '', name: 'Cad' });
	expect(knownDriveHome()).toBeNull();
	rememberDriveHome({ id: 'home', name: 'Cad' });
	expect(knownDriveHome()).toEqual({ id: 'home', name: 'Cad' });
	rememberDriveFile('', 'file-1', '');
	rememberDriveFile('part-1', 'file-1', 'folder-1');
	expect(driveFileFor('part-1')).toBe('file-1');
	expect(driveFolderFor('part-1')).toBe('folder-1');
	expect(documentForDriveFile('file-1')).toBe('part-1');
	rememberDriveFile('part-2', 'file-1', '');
	expect(driveFileFor('part-1')).toBe('');
	forgetDriveFile('part-2');
	expect(driveFileFor('part-2')).toBe('');
	forgetDriveHome();
	expect(knownDriveHome()).toBeNull();
	localStorage.setItem('cad-drive-home', '{');
	expect(knownDriveHome()).toBeNull();
});

test('Drive lists, saves, and opens the files uCad created', async () => {
	enableDrive();
	forgetDriveHome();
	expect(await scanDrive()).toEqual({ name: 'My Drive', id: 'root', here: '', access: 'signed-out', files: [], folders: [] });
	rememberDriveHome({ id: 'home', name: 'Cad' });
	expect(await scanDrive()).toEqual({ name: 'Cad', id: 'home', here: '', access: 'signed-out', files: [], folders: [] });
	sessionStorage.setItem('cad-drive-token', JSON.stringify({ token: 'tok', until: Date.now() + 60_000 }));
	expect(driveSignedIn()).toBe(true);
	const folder = await makeDriveFolder('', 'Jobs');
	expect(driveFolderName(folder)).toBe('Jobs');
	expect(driveFolderParent(folder)).toBe('');
	const text = JSON.stringify({ cad: 1, name: 'Bracket', document: { kind: 'part', features: [] } });
	const file = await writeDriveText('', 'Bracket', text);
	await writeDriveText('', 'Bracket', text, file);
	await writeDriveBytes('', 'Bracket.stl', 'solid', 'model/stl');
	files.set('note', { id: 'note', name: 'notes.txt', mimeType: 'text/plain', parents: ['home'], body: 'x', modifiedTime: '2026-01-01T00:00:00.000Z' });
	files.set('plain', { id: 'plain', name: 'plain.json', mimeType: 'application/json', parents: ['home'], body: '{"no":true}', modifiedTime: '2026-01-01T00:00:00.000Z' });
	const listed = await scanDrive();
	expect(listed?.folders.map((item) => item.name)).toEqual(['Jobs']);
	expect(listed?.files.map((item) => item.name)).toEqual(['Bracket']);
	expect(await readDriveText(file)).toContain('Bracket');
	await renameDriveEntry(file, 'Hook', true);
	await renameDriveEntry(folder, 'Work', false);
	await moveDriveEntry(file, folder);
	const nested = await scanDrive(folder);
	expect(nested?.files[0]?.name).toBe('Hook');
	await removeDrive(file);
	const part = JSON.stringify({ cad: 1, document: { kind: 'assembly', instances: [] } });
	const kept = await writeDriveText(folder, 'Rig', part);
	rememberDriveFile('rig', kept, folder);
	expect(await removeDriveFolder(folder)).toEqual(['rig']);
});

test('Google sign-in and the Drive picker can finish or cancel', async () => {
	enableDrive();
	rememberDriveHome({ id: 'home', name: '' });
	expect(knownDriveHome()?.name).toBe('Google Drive');
	let folderParent = '';
	const view = {
		setIncludeFolders() { return view; },
		setSelectFolderEnabled() { return view; },
		setMimeTypes() { return view; },
		setParent(id: string) {
			folderParent = id;
			return view;
		},
	};
	let picked: Record<string, unknown> = { action: 'picked', docs: [{ id: 'home', name: 'Cad' }] };
	(window as unknown as { google: unknown; gapi: unknown }).google = {
		accounts: {
			oauth2: {
				initTokenClient: (options: { callback: string }) => {
					const client = {
						callback: () => undefined,
						requestAccessToken: () => client.callback({ access_token: 'fresh', expires_in: 120 }),
					};
					void options;
					return client;
				},
			},
		},
		picker: {
			DocsView: function DocsView() { return view; },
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
					callback: () => undefined,
					build() {
						return {
							setVisible() {
								builder.callback({ action: 'loaded' });
								builder.callback(picked);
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
	(window as unknown as { gapi: unknown }).gapi = { load: (_name: string, done: { callback: () => void }) => done.callback() };
	expect(await beginDriveAccess()).toBe('fresh');
	expect(await pickDriveFolder()).toEqual({ id: 'home', name: 'Cad' });
	expect(folderParent).toBe('root');
	picked = { action: 'cancel' };
	expect(await pickDriveFile()).toBe('cancel');
	(window as unknown as { google: { accounts: { oauth2: { initTokenClient: () => { callback: (response: { error?: string }) => void; requestAccessToken: () => void } } } } }).google.accounts.oauth2.initTokenClient = () => {
		const client = {
			callback: () => undefined,
			requestAccessToken: () => client.callback({ error: 'popup_closed_by_user' }),
		};
		return client;
	};
	clearDriveToken();
	expect(await beginDriveAccess()).toBe('cancel');
});

test('an expired Drive token asks the user to sign in again', async () => {
	enableDrive();
	rememberDriveHome({ id: 'home', name: 'Cad' });
	sessionStorage.setItem('cad-drive-token', JSON.stringify({ token: 'expired', until: Date.now() + 60_000 }));
	await expect(scanDrive()).rejects.toThrow('Google Drive sign-in expired');
	expect(driveSignedIn()).toBe(false);
});

test('Drive storage and a failed request still report the problem', async () => {
	const setItem = Storage.prototype.setItem;
	Storage.prototype.setItem = () => { throw new Error('blocked'); };
	try {
		rememberDriveHome({ id: 'home', name: 'Cad' });
	} finally {
		Storage.prototype.setItem = setItem;
	}
	enableDrive();
	sessionStorage.setItem('cad-drive-token', JSON.stringify({ token: 'live', until: Date.now() + 60_000 }));
	globalThis.fetch = (async () => ({ ok: false, status: 500, text: async () => 'nope' })) as unknown as typeof fetch;
	await expect(scanDrive()).rejects.toThrow(/nope|Drive/);
});
