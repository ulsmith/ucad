import { cadFileName } from '@/service/disk';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const HOME = 'cad-drive-home';
const LINKS = 'cad-drive-links';
const TOKEN = 'cad-drive-token';
const FOLDER = 'application/vnd.google-apps.folder';

export type DriveFile = {
	id: string;
	name: string;
	folder: string;
	updated: string;
	kind: 'part' | 'assembly';
	file: string;
	bytes?: number;
};

export type DriveFolder = { id: string; name: string; parent: string };

export type DriveListing = {
	name: string;
	id: string;
	here: string;
	access: 'ready' | 'signed-out';
	files: DriveFile[];
	folders: DriveFolder[];
};

export type DriveHome = { id: string; name: string };

type DriveLink = { file: string; folder: string };

type GooglePicker = {
	DocsView: new (id?: string) => DriveView;
	ViewId: { FOLDERS: string; DOCS: string };
	PickerBuilder: new () => DrivePickerBuilder;
	Action: { PICKED: string; CANCEL: string };
	Response: { ACTION: string; DOCUMENTS: string };
	Document: { ID: string; NAME: string };
};

type DriveView = {
	setIncludeFolders: (on: boolean) => DriveView;
	setSelectFolderEnabled: (on: boolean) => DriveView;
	setMimeTypes: (types: string) => DriveView;
	setParent: (id: string) => DriveView;
};

type DrivePickerBuilder = {
	addView: (view: DriveView) => DrivePickerBuilder;
	setOAuthToken: (token: string) => DrivePickerBuilder;
	setDeveloperKey: (key: string) => DrivePickerBuilder;
	setAppId: (id: string) => DrivePickerBuilder;
	setTitle: (title: string) => DrivePickerBuilder;
	setCallback: (fn: (data: Record<string, unknown>) => void) => DrivePickerBuilder;
	build: () => { setVisible: (on: boolean) => void };
};

type TokenClient = {
	callback: (response: { access_token?: string; expires_in?: number; error?: string }) => void;
	requestAccessToken: (options: { prompt: string }) => void;
};

const folderIndex = new Map<string, DriveFolder>();
let token = '';
let tokenUntil = 0;
let loading: Promise<void> | null = null;

function envValue(name: 'VITE_GOOGLE_CLIENT_ID' | 'VITE_GOOGLE_API_KEY' | 'VITE_GOOGLE_APP_ID'): string {
	if (name === 'VITE_GOOGLE_CLIENT_ID') return String(import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
	if (name === 'VITE_GOOGLE_API_KEY') return String(import.meta.env.VITE_GOOGLE_API_KEY || '').trim();
	return String(import.meta.env.VITE_GOOGLE_APP_ID || '').trim();
}

/** Drive is available when the public Google client, API key, and project number are set. */
export function driveConfigured(): boolean {
	return !!(envValue('VITE_GOOGLE_CLIENT_ID') && envValue('VITE_GOOGLE_API_KEY') && envValue('VITE_GOOGLE_APP_ID'));
}

function readJson<T>(key: string, fallback: T): T {
	try {
		const parsed = JSON.parse(localStorage.getItem(key) || 'null') as T;
		return parsed ?? fallback;
	} catch {
		return fallback;
	}
}

function writeJson(key: string, value: unknown) {
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch {
		/* A private window can refuse storage. The visit still works. */
	}
}

/** The Drive folder Open and Save start in. */
export function knownDriveHome(): DriveHome | null {
	const home = readJson<DriveHome | null>(HOME, null);
	if (!home?.id || !home.name) return null;
	return home;
}

export function rememberDriveHome(home: DriveHome) {
	if (!home.id) return;
	writeJson(HOME, { id: home.id, name: home.name || 'Google Drive' });
	folderIndex.set(home.id, { id: home.id, name: home.name || 'Google Drive', parent: '' });
}

/** Use My Drive until the user picks another folder. */
export function ensureDriveHome(): DriveHome {
	const home = knownDriveHome();

	if (home) return home;
	const next = { id: 'root', name: 'My Drive' };
	rememberDriveHome(next);
	return next;
}

export function forgetDriveHome() {
	localStorage.removeItem(HOME);
}

function linkMap(): Record<string, DriveLink> {
	const parsed = readJson<Record<string, DriveLink>>(LINKS, {});
	return parsed && typeof parsed === 'object' ? parsed : {};
}

function writeLinks(links: Record<string, DriveLink>) {
	writeJson(LINKS, links);
}

/** Drive file id for a part saved from uCad. */
export function driveFileFor(id: string): string {
	return linkMap()[id]?.file || '';
}

export function driveFolderFor(id: string): string {
	return linkMap()[id]?.folder || '';
}

export function documentForDriveFile(fileId: string): string {
	return Object.entries(linkMap()).find(([, link]) => link.file === fileId)?.[0] || '';
}

export function rememberDriveFile(id: string, file: string, folder: string) {
	if (!id || !file) return;
	const links = linkMap();
	for (const [key, link] of Object.entries(links)) if (link.file === file && key !== id) delete links[key];
	links[id] = { file, folder };
	writeLinks(links);
}

export function forgetDriveFile(id: string) {
	const links = linkMap();
	delete links[id];
	writeLinks(links);
}

function storedToken(): string {
	if (token && Date.now() < tokenUntil) return token;
	try {
		const parsed = JSON.parse(sessionStorage.getItem(TOKEN) || 'null') as { token?: string; until?: number } | null;
		if (parsed?.token && parsed.until && Date.now() < parsed.until) {
			token = parsed.token;
			tokenUntil = parsed.until;
			return token;
		}
	} catch {
		/* A blocked store just asks Google again. */
	}
	return '';
}

function keepToken(value: string, expiresIn = 3600) {
	token = value;
	tokenUntil = Date.now() + Math.max(60, expiresIn - 60) * 1000;
	try {
		sessionStorage.setItem(TOKEN, JSON.stringify({ token, until: tokenUntil }));
	} catch {
		/* The token still lives for this visit. */
	}
}

export function driveSignedIn(): boolean {
	return !!storedToken();
}

export function clearDriveToken() {
	token = '';
	tokenUntil = 0;
	try {
		sessionStorage.removeItem(TOKEN);
	} catch {
		/* Nothing else to clear. */
	}
}

function loadScript(src: string): Promise<void> {
	const found = document.querySelector(`script[src="${src}"]`);
	if (found) return Promise.resolve();
	return new Promise((resolve, reject) => {
		const script = document.createElement('script');
		script.src = src;
		script.async = true;
		script.onload = () => resolve();
		script.onerror = () => reject(new Error('Google sign-in could not load.'));
		document.head.appendChild(script);
	});
}

/** Load Google sign-in and the Drive picker once. */
export function ensureDriveScripts(): Promise<void> {
	if (!driveConfigured()) return Promise.resolve();
	if (googleApi().accounts?.oauth2 && (googleApi().picker || gapiApi().load)) return Promise.resolve();
	if (!loading) {
		loading = Promise.all([
			loadScript('https://accounts.google.com/gsi/client'),
			loadScript('https://apis.google.com/js/api.js'),
		]).then(() => undefined);
	}
	return loading;
}

function googleApi(): { accounts?: { oauth2?: { initTokenClient: (options: { client_id: string; scope: string; callback: string }) => TokenClient } }; picker?: GooglePicker } {
	return (window as unknown as { google?: { accounts?: { oauth2?: { initTokenClient: (options: { client_id: string; scope: string; callback: string }) => TokenClient } }; picker?: GooglePicker } }).google || {};
}

function gapiApi(): { load?: (name: string, done: { callback: () => void; onerror?: () => void }) => void } {
	return (window as unknown as { gapi?: { load?: (name: string, done: { callback: () => void; onerror?: () => void }) => void } }).gapi || {};
}

async function loadPicker(): Promise<GooglePicker> {
	await ensureDriveScripts();
	const ready = googleApi().picker;
	if (ready) return ready;
	const loader = gapiApi().load;
	if (!loader) throw new Error('Google Drive picker could not load.');
	await new Promise<void>((resolve, reject) => {
		loader('picker', { callback: () => resolve(), onerror: () => reject(new Error('Google Drive picker could not load.')) });
	});
	const picker = googleApi().picker;
	if (!picker) throw new Error('Google Drive picker could not load.');
	return picker;
}

/** Ask Google for a Drive token. Call this from the click that needs Drive. */
export function beginDriveAccess(): Promise<string | 'cancel'> {
	const existing = storedToken();
	if (existing) return Promise.resolve(existing);
	if (!driveConfigured()) return Promise.resolve('cancel');
	return (async () => {
		await ensureDriveScripts();
		const init = googleApi().accounts?.oauth2?.initTokenClient;
		if (!init) throw new Error('Google sign-in could not load.');
		return await new Promise<string | 'cancel'>((resolve, reject) => {
			const client = init({
				client_id: envValue('VITE_GOOGLE_CLIENT_ID'),
				scope: SCOPE,
				callback: '',
			});
			client.callback = (response) => {
				if (response.error === 'popup_closed_by_user' || response.error === 'access_denied') {
					resolve('cancel');
					return;
				}
				if (response.error || !response.access_token) {
					reject(new Error('Google Drive sign-in did not finish.'));
					return;
				}
				keepToken(response.access_token, response.expires_in || 3600);
				resolve(response.access_token);
			};
			client.requestAccessToken({ prompt: 'consent' });
		});
	})();
}

async function driveFetch(path: string, init: RequestInit = {}): Promise<Response> {
	const access = storedToken();
	if (!access) throw new Error('Sign in to Google Drive first.');
	const headers = new Headers(init.headers);
	headers.set('Authorization', `Bearer ${access}`);
	const response = await fetch(path, { ...init, headers });
	if (response.status === 401) {
		clearDriveToken();
		throw new Error('Google Drive sign-in expired. Try again.');
	}
	if (!response.ok) {
		const text = await response.text();
		throw new Error(text || 'Google Drive request failed.');
	}
	return response;
}

function parentId(folder: string): string {
	if (folder) return folder;

	return ensureDriveHome().id;
}

function stem(filename: string): string {
	return filename.replace(/\.cad\.json$/i, '').replace(/\.json$/i, '');
}

type Listed = { id: string; name: string; mimeType?: string; modifiedTime?: string; size?: string };

async function listChildren(folderId: string): Promise<Listed[]> {
	const files: Listed[] = [];
	let page = '';
	do {
		const url = new URL('https://www.googleapis.com/drive/v3/files');
		url.searchParams.set('q', `'${folderId.replace(/'/g, "\\'")}' in parents and trashed = false`);
		url.searchParams.set('fields', 'nextPageToken, files(id, name, mimeType, modifiedTime, size)');
		url.searchParams.set('pageSize', '100');
		url.searchParams.set('spaces', 'drive');
		if (page) url.searchParams.set('pageToken', page);
		const body = await (await driveFetch(url.toString())).json() as { files?: Listed[]; nextPageToken?: string };
		files.push(...(body.files || []));
		page = body.nextPageToken || '';
	} while (page);
	return files;
}

function cadKind(text: string): 'part' | 'assembly' | null {
	try {
		type Stored = { kind?: string; features?: unknown; instances?: unknown };
		const parsed = JSON.parse(text) as Stored & { cad?: number; document?: Stored };
		const document: Stored = parsed.document || parsed;
		const cad = parsed.cad === 1 || Array.isArray(document.features) || Array.isArray(document.instances);
		if (!cad) return null;
		return document.kind === 'assembly' ? 'assembly' : 'part';
	} catch {
		return null;
	}
}

/** List one Drive folder. An empty folder opens the saved home folder. */
export async function scanDrive(folder = ''): Promise<DriveListing | null> {
	const home = ensureDriveHome();
	if (!storedToken()) return { name: home.name, id: home.id, here: folder, access: 'signed-out', files: [], folders: [] };
	const here = folder || '';
	const folderId = parentId(here);
	const listed = await listChildren(folderId);
	const files: DriveFile[] = [];
	const folders: DriveFolder[] = [];
	for (const item of listed) {
		if (item.mimeType === FOLDER) {
			const row = { id: item.id, name: item.name, parent: here };
			folderIndex.set(item.id, row);
			folders.push(row);
			continue;
		}
		const lower = item.name.toLowerCase();
		if (!lower.endsWith('.cad.json') && !lower.endsWith('.json')) continue;
		const text = await readDriveText(item.id);
		const kind = cadKind(text);
		if (!kind) continue;
		files.push({
			id: item.id,
			name: stem(item.name),
			folder: here,
			updated: item.modifiedTime || new Date().toISOString(),
			kind,
			file: item.id,
			bytes: item.size ? Number(item.size) : undefined,
		});
	}
	folders.sort((a, b) => a.name.localeCompare(b.name));
	files.sort((a, b) => a.name.localeCompare(b.name));
	return { name: home.name, id: home.id, here, access: 'ready', files, folders };
}

export function driveFolderParent(id: string): string {
	return folderIndex.get(id)?.parent || '';
}

export function driveFolderName(id: string): string {
	return folderIndex.get(id)?.name || '';
}

export async function readDriveText(fileId: string): Promise<string> {
	const response = await driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`);
	return response.text();
}

async function findNamed(folderId: string, name: string): Promise<string> {
	const listed = await listChildren(folderId);
	return listed.find((item) => item.name === name && item.mimeType !== FOLDER)?.id || '';
}

function multipart(metadata: Record<string, unknown>, body: Blob, mime: string): { payload: Blob; type: string } {
	const boundary = 'cad_drive_boundary';
	const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`;
	const tail = `\r\n--${boundary}--`;
	return { payload: new Blob([head, body, tail]), type: `multipart/related; boundary=${boundary}` };
}

async function upload(fileId: string, metadata: Record<string, unknown>, body: Blob, mime: string): Promise<string> {
	const packed = multipart(metadata, body, mime);
	const url = fileId
		? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id`
		: 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id';
	const response = await driveFetch(url, {
		method: fileId ? 'PATCH' : 'POST',
		headers: { 'Content-Type': packed.type },
		body: packed.payload,
	});
	const saved = await response.json() as { id?: string };
	if (!saved.id) throw new Error('Google Drive did not save the file.');
	return saved.id;
}

/** Write a part into a Drive folder. An existing file id is updated in place. */
export async function writeDriveText(folder: string, filename: string, text: string, existingId = ''): Promise<string> {
	const parent = parentId(folder);
	const name = cadFileName(filename);
	const current = existingId || await findNamed(parent, name);
	const metadata = current ? { name } : { name, parents: [parent], mimeType: 'application/json' };
	return upload(current, metadata, new Blob([text], { type: 'application/json' }), 'application/json');
}

/** Write an export into a Drive folder. */
export async function writeDriveBytes(folder: string, filename: string, data: BlobPart, mime: string, existingId = ''): Promise<string> {
	const parent = parentId(folder);
	const name = filename.trim() || 'export';
	const current = existingId || await findNamed(parent, name);
	const metadata = current ? { name } : { name, parents: [parent], mimeType: mime };
	return upload(current, metadata, new Blob([data], { type: mime }), mime);
}

export async function makeDriveFolder(parent: string, name: string): Promise<string> {
	const folder = parentId(parent);
	const cleaned = name.trim().replace(/[\\/]+/g, '-').replace(/^\.+/, '').slice(0, 120) || 'Folder';
	const response = await driveFetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ name: cleaned, mimeType: FOLDER, parents: [folder] }),
	});
	const created = await response.json() as { id?: string; name?: string };
	if (!created.id) throw new Error('Google Drive did not create the folder.');
	folderIndex.set(created.id, { id: created.id, name: created.name || cleaned, parent });
	return created.id;
}

export async function renameDriveEntry(id: string, name: string, file: boolean): Promise<string> {
	const next = file ? cadFileName(name) : (name.trim().replace(/[\\/]+/g, '-').replace(/^\.+/, '').slice(0, 120) || 'Folder');
	await driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=id,name`, {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ name: next }),
	});
	const known = folderIndex.get(id);
	if (known) folderIndex.set(id, { ...known, name: next });
	return id;
}

export async function moveDriveEntry(id: string, folder: string): Promise<string> {
	const meta = await (await driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=parents`)).json() as { parents?: string[] };
	const from = (meta.parents || []).join(',');
	const to = parentId(folder);
	const url = new URL(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}`);
	url.searchParams.set('addParents', to);
	if (from) url.searchParams.set('removeParents', from);
	url.searchParams.set('fields', 'id, parents');
	await driveFetch(url.toString(), { method: 'PATCH' });
	return id;
}

export async function removeDrive(id: string): Promise<void> {
	await driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** Remove a folder and return the part ids that lived in it or below it. */
export async function removeDriveFolder(id: string): Promise<string[]> {
	const dropped: string[] = [];
	const walk = async (folderId: string) => {
		const listed = await listChildren(folderId);
		for (const item of listed) {
			if (item.mimeType === FOLDER) await walk(item.id);
			else {
				const part = documentForDriveFile(item.id);
				if (part) dropped.push(part);
			}
		}
		await removeDrive(folderId);
		folderIndex.delete(folderId);
	};
	await walk(id);
	return dropped;
}

function pickedDoc(data: Record<string, unknown>, picker: GooglePicker): { id: string; name: string } | null {
	if (data[picker.Response.ACTION] === picker.Action.CANCEL) return null;
	if (data[picker.Response.ACTION] !== picker.Action.PICKED) return null;
	const docs = data[picker.Response.DOCUMENTS] as Record<string, string>[] | undefined;
	const doc = docs?.[0];
	if (!doc?.[picker.Document.ID]) return null;
	return { id: doc[picker.Document.ID], name: doc[picker.Document.NAME] || 'Google Drive' };
}

async function showPicker(folder: boolean): Promise<{ id: string; name: string } | 'cancel'> {
	const access = storedToken() || await beginDriveAccess();
	if (access === 'cancel') return 'cancel';
	const picker = await loadPicker();
	return await new Promise((resolve) => {
		const view = folder
			? new picker.DocsView().setIncludeFolders(true).setMimeTypes(FOLDER).setSelectFolderEnabled(true).setParent('root')
			: new picker.DocsView(picker.ViewId.DOCS).setIncludeFolders(true);
		const built = new picker.PickerBuilder()
			.addView(view)
			.setOAuthToken(access)
			.setDeveloperKey(envValue('VITE_GOOGLE_API_KEY'))
			.setAppId(envValue('VITE_GOOGLE_APP_ID'))
			.setTitle(folder ? 'Choose a folder' : 'Open a file')
			.setCallback((data) => {
				const action = data[picker.Response.ACTION];
				if (action !== picker.Action.PICKED && action !== picker.Action.CANCEL) return;
				resolve(pickedDoc(data, picker) || 'cancel');
			})
			.build();
		built.setVisible(true);
	});
}

/** Let the user choose the Drive home folder. */
export async function pickDriveFolder(): Promise<DriveHome | 'cancel'> {
	const picked = await showPicker(true);
	if (picked === 'cancel') return 'cancel';
	const home = { id: picked.id, name: picked.name };
	rememberDriveHome(home);
	return home;
}

/** Let the user choose a Drive file the app may not have listed. */
export async function pickDriveFile(): Promise<{ id: string; name: string } | 'cancel'> {
	return showPicker(false);
}
