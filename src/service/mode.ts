export type Person = { id: string; email: string; name: string; guest?: boolean };

export type DeskName = 'guest' | 'account';

let mode: DeskName = 'guest';
let online = typeof navigator === 'undefined' ? true : navigator.onLine;
let listener: ((online: boolean) => void) | null = null;

export type FileHome = 'computer' | 'account' | 'drive';

const HOMES = 'cad-homes';
let homes: Map<string, FileHome> | null = null;

function homeMap(): Map<string, FileHome> {
	if (homes) return homes;
	homes = new Map();
	try {
		const parsed = JSON.parse(localStorage.getItem(HOMES) || '{}') as Record<string, unknown>;
		if (parsed && typeof parsed === 'object') {
			for (const [id, home] of Object.entries(parsed)) {
				if (id && (home === 'computer' || home === 'account' || home === 'drive')) homes.set(id, home);
			}
		}
	} catch {
		homes = new Map();
	}
	return homes;
}

function writeHomes() {
	const record: Record<string, FileHome> = {};
	for (const [id, home] of homeMap()) record[id] = home;
	try {
		localStorage.setItem(HOMES, JSON.stringify(record));
	} catch {
		// A private window can refuse storage. The part still opens for this visit.
	}
}

/** Where this part is stored. A computer part stays a file even while an account is signed in. */
export function rememberHome(id: string, home: FileHome) {
	if (!id) return;
	const map = homeMap();
	map.delete(id);
	map.set(id, home);
	while (map.size > 200) {
		const oldest = map.keys().next().value;
		if (!oldest) break;
		map.delete(oldest);
	}
	writeHomes();
}

export function knownHome(id: string): FileHome | null {
	return homeMap().get(id) || null;
}

export function forgetHome(id: string) {
	homeMap().delete(id);
	writeHomes();
	markSaved(id);
}

const UNSAVED = 'cad-unsaved';
const DIRTY = 'cad-dirty';

function storedIds(key: string): string[] {
	try {
		const parsed = JSON.parse(localStorage.getItem(key) || '[]');
		return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
	} catch {
		return [];
	}
}

function rememberId(key: string, id: string) {
	if (!id) return;
	const ids = storedIds(key);
	if (ids.includes(id)) return;
	localStorage.setItem(key, JSON.stringify([...ids, id].slice(-200)));
}

function forgetId(key: string, id: string) {
	const ids = storedIds(key);
	if (ids.includes(id)) localStorage.setItem(key, JSON.stringify(ids.filter((item) => item !== id)));
}

/** A new part asks for a name and place on its first Save, even though an account part already sits in the library. */
export function markUnsaved(id: string) {
	rememberId(UNSAVED, id);
}

/** The part has changed since the last Save. The tab keeps its cloud or disk icon and draws it faint. */
export function markDirty(id: string) {
	rememberId(DIRTY, id);
}

export function isDirty(id: string): boolean {
	return storedIds(DIRTY).includes(id);
}

export function markSaved(id: string) {
	forgetId(UNSAVED, id);
	forgetId(DIRTY, id);
}

export function isUnsaved(id: string): boolean {
	return storedIds(UNSAVED).includes(id);
}

/** A cloud address is set. An empty VITE_API_URL keeps the app on local files. */
export function apiConfigured(): boolean {
	return String(import.meta.env.VITE_API_URL || '').trim().length > 0;
}

/** Signed in and the API can be reached. Guest and offline edits stay on this computer. */
export function cloud(): boolean {
	return apiConfigured() && mode === 'account' && online;
}

export function deskName(): DeskName {
	return mode;
}

export function isGuest(): boolean {
	return mode === 'guest';
}

export function isOnline(): boolean {
	return online;
}

export function setMode(next: DeskName) {
	mode = next;
}

export function setOnline(next: boolean) {
	if (online === next) return;
	online = next;
	listener?.(next);
}

export function onConnectivity(fn: (online: boolean) => void) {
	listener = fn;
}

export function guestPerson(): Person {
	return { id: 'guest', email: '', name: 'Guest', guest: true };
}

export function servesLocal(path: string): boolean {
	return !path.startsWith('/session') && !path.startsWith('/account') && !path.startsWith('/oauth');
}

export function networkError(error: unknown): boolean {
	return typeof (error as { status?: number }).status !== 'number';
}
