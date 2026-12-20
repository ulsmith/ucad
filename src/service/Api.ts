import { apiConfigured, cloud, deskName, knownHome, networkError, servesLocal, setOnline, type DeskName } from '@/service/mode';

function documentId(path: string): string {
	const match = /^\/document\/([^/?]+)/.exec(path.split('?')[0]);
	return match ? decodeURIComponent(match[1]) : '';
}

function computerDesk(path: string): DeskName | null {
	const id = documentId(path);
	if (!id) return null;
	const home = knownHome(id);
	return home === 'computer' || home === 'drive' ? 'guest' : null;
}

export const API = String(import.meta.env.VITE_API_URL || '').trim();

export async function api(path: string, options: { method?: string; body?: unknown } = {}) {
	if (!apiConfigured()) {
		if (!servesLocal(path)) throw new Error('No cloud API is configured.');
		const localDesk = computerDesk(path);
		const { localCall } = await import('./localApi');
		return localCall(path, options, localDesk || 'guest');
	}
	const id = documentId(path);
	if (id && knownHome(id) === 'account' && deskName() === 'guest') {
		if ((options.method || 'GET') !== 'GET') throw new Error('Sign in to save this part.');
		return apiNetwork(path, options);
	}
	const localDesk = computerDesk(path);
	if (servesLocal(path) && (!cloud() || localDesk)) {
		const { localCall } = await import('./localApi');
		return localCall(path, options, localDesk || deskName());
	}
	let data: Awaited<ReturnType<typeof apiNetwork>>;
	try {
		data = await apiNetwork(path, options);
	} catch (error) {
		if (servesLocal(path) && deskName() === 'account' && networkError(error)) {
			setOnline(false);
			const { localCall } = await import('./localApi');
			return localCall(path, options, deskName());
		}
		throw error;
	}
	if (deskName() === 'account' && servesLocal(path)) {
		try {
			const { noteNetwork } = await import('./desk');
			await noteNetwork(path, options.method || 'GET', data);
		} catch {
			// The account already has this edit. A cache miss must not apply it again.
		}
	}
	return data;
}

/** The account API, with no local fallback. Sync uses this so a queued edit is not applied twice. */
export async function apiNetwork(path: string, options: { method?: string; body?: unknown } = {}) {
	if (!apiConfigured()) throw new Error('No cloud API is configured.');
	let response: Response;
	try {
		response = await fetch(API + path, {
			method: options.method || 'GET',
			credentials: 'include',
			headers: { 'Content-Type': 'application/json' },
			body: options.body === undefined ? undefined : JSON.stringify(options.body),
		});
	} catch (error) {
		if (error instanceof TypeError) throw new Error('Cannot reach the API. It may still be starting.', { cause: error });
		throw error;
	}
	const text = await response.text();
	let data: unknown;
	try {
		data = text ? JSON.parse(text) : null;
	} catch {
		data = text;
	}
	if (!response.ok) {
		const record = data as { message?: string } | string | null;
		const message = record && typeof record === 'object' && record.message ? record.message : typeof record === 'string' ? record : response.statusText;
		const error = new Error(message || 'Request failed') as Error & { status?: number };
		error.status = response.status;
		throw error;
	}
	return data as any;
}

export async function apiBuffer(path: string) {
	if (!apiConfigured()) return null;
	if (servesLocal(path) && (!cloud() || computerDesk(path))) return null;
	let response: Response;
	try {
		response = await fetch(API + path, { credentials: 'include' });
	} catch (error) {
		if (error instanceof TypeError) return null;
		throw error;
	}
	if (!response.ok) {
		const text = await response.text();
		const error = new Error(text || response.statusText) as Error & { status?: number };
		error.status = response.status;
		throw error;
	}
	const type = response.headers.get('content-type') || '';
	if (type.includes('json')) return response.json();
	return response.arrayBuffer();
}

/** Account event stream. The caller has already checked that a cloud part is open. */
export function apiEvents(path: string, signal: AbortSignal): Promise<Response> {
	if (!apiConfigured()) throw new Error('No cloud API is configured.');
	return fetch(API + path, {
		headers: { Accept: 'text/event-stream' },
		credentials: 'include',
		signal,
	});
}

/** Account file body as text. The caller has already checked that a cloud part is open. */
export async function apiText(path: string): Promise<string> {
	if (!apiConfigured()) throw new Error('No cloud API is configured.');
	const response = await fetch(API + path, { credentials: 'include' });

	if (!response.ok) throw new Error('Download failed');

	return response.text();
}
