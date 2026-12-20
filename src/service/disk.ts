import { forgetHandle, handleFor, rememberHandle } from '@/service/desk';

const ROOT = '__computer_root__';
const LINKS = 'cad-disk-links';

export type DiskFile = {
	id: string;
	name: string;
	folder: string;
	updated: string;
	kind: 'part' | 'assembly';
	file: string;
	bytes?: number;
};

export type DiskFolder = { id: string; name: string; parent: string };

export type ComputerListing = {
	name: string;
	path: string;
	here: string;
	documents: string;
	kind: 'disk' | 'browser';
	access: 'ready' | 'prompt' | 'denied';
	files: DiskFile[];
	folders: DiskFolder[];
};

type DirectoryHandle = FileSystemDirectoryHandle;
type AnyHandle = FileSystemHandle & { move?: (name: string | FileSystemDirectoryHandle, next?: string) => Promise<void> };
type Permissioned = DirectoryHandle & {
	queryPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState>;
	requestPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState>;
};

let linked: DirectoryHandle | null | undefined;
let diskStart = '';
const diskDocuments = '';
let picking = false;
let pickFailure = '';

/** Join a folder and a name. A folder of `/` is the top of this computer. */
export function diskChild(folder: string, name: string): string {
	if (!folder || folder === '/') return folder === '/' ? `/${name}` : name;
	return `${folder.replace(/[/\\]+$/, '')}/${name}`;
}

export function computerPickFailure(): string {
	return pickFailure;
}

/** Whether this browser can open the system folder window. */
export function canPickComputerDirectory(): boolean {
	return typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
}

const DISK_MISSING = 'This computer\'s folders are available when Cad is open on that computer.';

async function linkedDirectory(): Promise<DirectoryHandle | null> {
	if (linked !== undefined) return linked;
	const handle = await handleFor(ROOT);
	linked = handle && (handle as FileSystemHandle).kind === 'directory' ? handle as unknown as DirectoryHandle : null;
	return linked;
}

export async function computerDirectory(): Promise<DirectoryHandle | null> {
	return linkedDirectory();
}

/** Documents is chosen in the system save and open windows. */
export async function useDocumentsDirectory(): Promise<boolean> {
	return false;
}

export async function rememberComputerDirectory(handle: DirectoryHandle): Promise<void> {
	linked = handle;
	diskStart = '';
	writeLinks({});
	await rememberHandle(ROOT, handle as unknown as FileSystemFileHandle);
}

export async function forgetComputerDirectory(): Promise<void> {
	linked = null;
	diskStart = '';
	writeLinks({});
	await forgetHandle(ROOT);
}

/** Ask again for a folder chosen earlier. Starts at once so it stays inside the click. */
export function requestCachedPermission(): Promise<boolean> | null {
	const dir = linked as Permissioned | null | undefined;
	if (!dir) return null;
	if (!dir.requestPermission) return Promise.resolve(true);
	return dir.requestPermission({ mode: 'readwrite' }).then((state) => state === 'granted', () => false);
}

export async function chooseComputerDirectory(): Promise<DirectoryHandle | 'cancel' | null> {
	if (!canPickComputerDirectory()) return null;
	if (picking) {
		pickFailure = 'A folder window is already open. Close it, then try again.';
		return null;
	}
	picking = true;
	pickFailure = '';
	try {
		const picker = (window as unknown as { showDirectoryPicker?: (options: { mode: 'readwrite'; id: string }) => Promise<DirectoryHandle> }).showDirectoryPicker;
		if (!picker) return null;
		pickFailure = '';
		const handle = await picker({ mode: 'readwrite', id: 'cad-home' });
		await rememberComputerDirectory(handle);
		diskStart = '';
		return handle;
	} catch (error) {
		if ((error as { name?: string }).name === 'AbortError') return 'cancel';
		pickFailure = 'The folder window did not open. Click Choose folder again.';
		return null;
	} finally {
		picking = false;
	}
}

async function permissionOf(dir: DirectoryHandle): Promise<'granted' | 'prompt' | 'denied'> {
	const query = (dir as Permissioned).queryPermission;
	if (!query) return 'granted';
	const state = await query.call(dir, { mode: 'readwrite' });
	return state === 'granted' || state === 'denied' ? state : 'prompt';
}

export async function requestComputerPermission(): Promise<boolean> {
	const pending = requestCachedPermission();
	return pending ? pending : true;
}

function cleanName(name: string, fallback: string): string {
	const cleaned = name.trim().replace(/[\\/]+/g, '-').replace(/^\.+/, '').slice(0, 120);
	return cleaned || fallback;
}

export function cadFileName(name: string): string {
	const cleaned = cleanName(name, 'Part');
	return cleaned.toLowerCase().endsWith('.cad.json') ? cleaned : `${cleaned}.cad.json`;
}

async function directoryAt(root: DirectoryHandle, folder: string, create = false): Promise<DirectoryHandle> {
	let current = root;
	for (const part of folder.split('/').filter(Boolean)) current = await current.getDirectoryHandle(part, { create });
	return current;
}

function parentOf(filePath: string): string {
	if (!filePath || filePath === '/') return filePath === '/' ? '/' : '';
	const absolute = filePath.startsWith('/');
	const bits = filePath.split('/').filter(Boolean);
	bits.pop();
	if (!bits.length) return absolute ? '/' : '';
	return `${absolute ? '/' : ''}${bits.join('/')}`;
}

function readLinks(): Record<string, string> {
	try {
		const parsed = JSON.parse(localStorage.getItem(LINKS) || '{}') as Record<string, string>;
		return parsed && typeof parsed === 'object' ? parsed : {};
	} catch {
		return {};
	}
}

function writeLinks(links: Record<string, string>) {
	localStorage.setItem(LINKS, JSON.stringify(links));
}

export function diskPathFor(id: string): string {
	return readLinks()[id] || '';
}

export function documentForDiskPath(path: string): string {
	return Object.entries(readLinks()).find(([, value]) => value === path)?.[0] || '';
}

export function rememberDiskPath(id: string, path: string) {
	const links = readLinks();
	for (const [key, value] of Object.entries(links)) if (value === path && key !== id) delete links[key];
	links[id] = path;
	writeLinks(links);
}

export function forgetDiskPath(idOrPath: string): string[] {
	const links = readLinks();
	const dropped: string[] = [];
	if (links[idOrPath]) {
		dropped.push(idOrPath);
		delete links[idOrPath];
	}
	for (const [key, value] of Object.entries(links)) {
		if (value !== idOrPath) continue;
		dropped.push(key);
		delete links[key];
	}
	writeLinks(links);
	return dropped;
}

export function forgetDiskPrefix(prefix: string): string[] {
	const links = readLinks();
	const dropped: string[] = [];
	for (const [key, value] of Object.entries(links)) {
		if (value !== prefix && !value.startsWith(`${prefix}/`)) continue;
		dropped.push(key);
		delete links[key];
	}
	writeLinks(links);
	return dropped;
}

export function retargetDiskPaths(from: string, to: string) {
	const links = readLinks();
	for (const [id, path] of Object.entries(links)) {
		if (path === from) links[id] = to;
		else if (path.startsWith(`${from}/`)) links[id] = `${to}${path.slice(from.length)}`;
	}
	writeLinks(links);
}

function stem(filename: string): string {
	return filename.replace(/\.cad\.json$/i, '').replace(/\.json$/i, '');
}

/** Byte size of a file we have written or listed. `null` means the path was missing. */
const diskSizes = new Map<string, number | null>();

export function knownDiskBytes(path: string): number | null | undefined {
	if (!path || !diskSizes.has(path)) return undefined;
	return diskSizes.get(path) ?? null;
}

export async function readDiskBytes(path: string): Promise<number | null> {
	const known = knownDiskBytes(path);
	if (known !== undefined) return known;
	try {
		const root = await computerDirectory();
		if (!root) return null;
		const bits = path.split('/').filter(Boolean);
		const name = bits.pop() || '';
		const dir = await directoryAt(root, bits.join('/'));
		const bytes = (await (await dir.getFileHandle(name)).getFile()).size;
		diskSizes.set(path, bytes);
		return bytes;
	} catch {
		diskSizes.set(path, null);
		return null;
	}
}

/** List one folder on this computer. An empty folder opens the saved starting folder. */
export async function scanComputer(folder = ''): Promise<ComputerListing | null> {
	const root = await linkedDirectory();
	if (!root) return null;
	const absolute = !!diskStart;
	const requested = absolute ? (folder.startsWith('/') ? folder : '') : folder;
	const here = absolute ? (requested || diskStart || '/') : requested;
	const label = absolute ? diskStart : root.name;
	const access = await permissionOf(root);
	if (access !== 'granted') return { name: label, path: diskStart, here, documents: diskDocuments || diskStart, kind: 'disk', access, files: [], folders: [] };
	const dir = await directoryAt(root, here);
	const files: DiskFile[] = [];
	const folders: DiskFolder[] = [];
	for await (const [name, handle] of dir.entries()) {
		if (name.startsWith('.')) continue;
		const path = diskChild(here, name);
		if (handle.kind === 'directory') {
			folders.push({ id: path, name, parent: here });
			continue;
		}
		const lower = name.toLowerCase();
		if (!lower.endsWith('.cad.json') && !lower.endsWith('.json')) continue;
		const file = await (handle as FileSystemFileHandle).getFile();
		let kind: DiskFile['kind'] = 'part';
		try {
			type Stored = { kind?: string; features?: unknown; instances?: unknown };
			const text = await file.text();
			if (!text.trim()) {
				diskSizes.set(path, file.size);
				files.push({ id: path, name: stem(name), folder: here, updated: new Date(file.lastModified).toISOString(), kind, file: '', bytes: file.size });
				continue;
			}
			const parsed = JSON.parse(text) as Stored & { cad?: number; document?: Stored };
			const document: Stored = parsed.document || parsed;
			const cad = parsed.cad === 1 || Array.isArray(document.features) || Array.isArray(document.instances);
			if (!cad) continue;
			if (document.kind === 'assembly') kind = 'assembly';
		} catch {
			continue;
		}
		diskSizes.set(path, file.size);
		files.push({ id: path, name: stem(name), folder: here, updated: new Date(file.lastModified).toISOString(), kind, file: '', bytes: file.size });
	}
	folders.sort((a, b) => a.name.localeCompare(b.name));
	files.sort((a, b) => a.name.localeCompare(b.name));
	return { name: label, path: diskStart || label, here, documents: diskDocuments || diskStart || label, kind: 'disk', access: 'ready', files, folders };
}

export async function readDiskText(path: string): Promise<string> {
	const root = await computerDirectory();
	if (!root) throw new Error(DISK_MISSING);
	const bits = path.split('/').filter(Boolean);
	const name = bits.pop() || '';
	const dir = await directoryAt(root, parentOf(path));
	const handle = await dir.getFileHandle(name);
	return (await handle.getFile()).text();
}

function placeFolder(folder: string): string {
	if (folder) return folder;
	return diskStart || '';
}

export async function writeDiskText(folder: string, filename: string, text: string): Promise<string> {
	const root = await computerDirectory();
	if (!root) throw new Error(DISK_MISSING);
	const place = placeFolder(folder);
	const dir = await directoryAt(root, place, true);
	const name = cadFileName(filename);
	const handle = await dir.getFileHandle(name, { create: true });
	const writable = await handle.createWritable({ keepExistingData: true });
	try {
		if (!text) throw new Error('Nothing to save.');

		await writable.write(text);
		await writable.truncate(new TextEncoder().encode(text).length);
		await writable.close();
	} catch (error) {
		try {
			await writable.abort();
		} catch {
			/* The browser may already have closed the stream. */
		}
		throw error;
	}
	const path = diskChild(place, name);
	diskSizes.set(path, new TextEncoder().encode(text).length);
	return path;
}

export async function removeDisk(path: string): Promise<void> {
	const root = await computerDirectory();
	if (!root) return;
	const bits = path.split('/').filter(Boolean);
	const name = bits.pop();
	if (!name) return;
	const dir = await directoryAt(root, bits.join('/'));
	await dir.removeEntry(name);
	diskSizes.delete(path);
}

export async function makeDiskFolder(parent: string, name: string): Promise<string> {
	const root = await computerDirectory();
	if (!root) throw new Error(DISK_MISSING);
	const place = placeFolder(parent);
	const folder = cleanName(name, 'Folder');
	const dir = await directoryAt(root, place, true);
	await dir.getDirectoryHandle(folder, { create: true });
	return diskChild(place, folder);
}

async function entryHandle(path: string, file: boolean): Promise<{ parent: string; handle: AnyHandle }> {
	const root = await computerDirectory();
	if (!root) throw new Error(DISK_MISSING);
	const bits = path.split('/').filter(Boolean);
	const name = bits.pop() || '';
	const parent = parentOf(path);
	const dir = await directoryAt(root, parent);
	const handle = file ? await dir.getFileHandle(name) : await dir.getDirectoryHandle(name);
	return { parent, handle: handle as AnyHandle };
}

export async function renameDiskEntry(path: string, name: string, file: boolean): Promise<string> {
	const { parent, handle } = await entryHandle(path, file);
	if (!handle.move) throw new Error('This browser cannot rename files in the folder.');
	const next = file ? cadFileName(name) : cleanName(name, 'Folder');
	await handle.move(next);
	const renamed = diskChild(parent, next);
	if (file) retargetDiskPaths(path, renamed);
	else retargetDiskPaths(path, renamed);
	return renamed;
}

export async function moveDiskEntry(path: string, folder: string): Promise<string> {
	const root = await computerDirectory();
	if (!root) throw new Error(DISK_MISSING);
	const { handle } = await entryHandle(path, true);
	if (!handle.move) throw new Error('This browser cannot move files in the folder.');
	const name = path.split('/').filter(Boolean).pop() || '';
	const dest = await directoryAt(root, folder, true);
	await handle.move(dest, name);
	const moved = diskChild(folder, name);
	retargetDiskPaths(path, moved);
	return moved;
}

export async function removeDiskFolder(path: string): Promise<string[]> {
	const root = await computerDirectory();
	if (!root) return [];
	const bits = path.split('/').filter(Boolean);
	const name = bits.pop();
	if (!name) return [];
	const dir = await directoryAt(root, bits.join('/'));
	await dir.removeEntry(name, { recursive: true });
	return forgetDiskPrefix(path);
}

export function diskFolderOf(path: string): string {
	return parentOf(path);
}

