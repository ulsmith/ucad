import { beforeEach, expect, jest, test } from '@jest/globals';
import { rememberHome, setMode, setOnline } from '@/service/mode';

beforeEach(() => {
	(globalThis as typeof globalThis & { __cadEnv: { VITE_API_URL: string } }).__cadEnv.VITE_API_URL = 'http://api.test';
	setMode('guest');
	setOnline(true);
});

test('account calls use the network, and a missing cloud address refuses them', async () => {
	const { api, apiBuffer, apiEvents, apiNetwork, apiText, API } = await import('@/service/Api');
	expect(API).toBe('http://api.test');
	const fetchMock = jest.fn(async (_url: string, init?: RequestInit) => {
		if (init?.headers && (init.headers as { Accept?: string }).Accept === 'text/event-stream') return new Response('event', { status: 200 });
		if (String(_url).endsWith('/file')) return new Response('cad', { status: 200 });
		if (String(_url).endsWith('/bad')) return new Response('', { status: 500, statusText: 'nope' });
		if (String(_url).endsWith('/text-error')) return new Response('plain', { status: 400 });
		if (String(_url).endsWith('/json-error')) return new Response(JSON.stringify({ message: 'Used' }), { status: 409 });
		if (String(_url).endsWith('/raw')) return new Response('not-json', { status: 200 });
		if (String(_url).endsWith('/empty')) return new Response('', { status: 200 });
		if (String(_url).endsWith('/bin')) return new Response(new Uint8Array([1, 2]), { status: 200, headers: { 'content-type': 'application/octet-stream' } });
		if (String(_url).endsWith('/as-json')) return new Response(JSON.stringify({ ok: 1 }), { status: 200, headers: { 'content-type': 'application/json' } });
		return new Response(JSON.stringify({ ok: true }), { status: 200 });
	});
	globalThis.fetch = fetchMock as typeof fetch;
	expect(await apiNetwork('/documents', { method: 'POST', body: { name: 'A' } })).toEqual({ ok: true });
	expect(await apiNetwork('/raw')).toBe('not-json');
	expect(await apiNetwork('/empty')).toBeNull();
	await expect(apiNetwork('/json-error')).rejects.toThrow('Used');
	await expect(apiNetwork('/text-error')).rejects.toThrow('plain');
	await expect(apiNetwork('/bad')).rejects.toThrow('nope');
	globalThis.fetch = (async () => {
		throw new TypeError('offline');
	}) as typeof fetch;
	await expect(apiNetwork('/documents')).rejects.toThrow(/Cannot reach the API/);
	globalThis.fetch = (async () => {
		throw new Error('other');
	}) as typeof fetch;
	await expect(apiNetwork('/documents')).rejects.toThrow('other');

	globalThis.fetch = fetchMock as typeof fetch;
	expect(await api('/session')).toEqual({ ok: true });
	rememberHome('doc-1', 'account');
	await expect(api('/document/doc-1', { method: 'PATCH', body: {} })).rejects.toThrow(/Sign in/);
	expect(await api('/document/doc-1')).toEqual({ ok: true });
	setMode('account');
	expect(await api('/session')).toEqual({ ok: true });
	expect(await apiText('/file')).toBe('cad');
	await expect(apiText('/bad')).rejects.toThrow(/Download failed/);
	const stream = await apiEvents('/document/doc-1/live', new AbortController().signal);
	expect(stream.ok).toBe(true);
	expect(await apiBuffer('/bin')).toBeInstanceOf(ArrayBuffer);
	expect(await apiBuffer('/as-json')).toEqual({ ok: 1 });
	await expect(apiBuffer('/bad')).rejects.toThrow();
	globalThis.fetch = (async () => {
		throw new TypeError('offline');
	}) as typeof fetch;
	expect(await apiBuffer('/bin')).toBeNull();
	globalThis.fetch = (async () => {
		throw new Error('boom');
	}) as typeof fetch;
	await expect(apiBuffer('/bin')).rejects.toThrow('boom');

	(globalThis as typeof globalThis & { __cadEnv: { VITE_API_URL: string } }).__cadEnv.VITE_API_URL = '';
	const again = await import('@/service/Api');
	await expect(again.api('/session')).rejects.toThrow(/No cloud API/);
	await expect(again.apiNetwork('/session')).rejects.toThrow(/No cloud API/);
	expect(() => again.apiEvents('/live', new AbortController().signal)).toThrow(/No cloud API/);
	await expect(again.apiText('/file')).rejects.toThrow(/No cloud API/);
	expect(await again.apiBuffer('/bin')).toBeNull();
});

test('a computer part stays on this computer even when a cloud address is set', async () => {
	(globalThis as typeof globalThis & { __cadEnv: { VITE_API_URL: string } }).__cadEnv.VITE_API_URL = 'http://api.test';
	const fontBytes = (await import('node:fs')).readFileSync('src/assets/fonts/LiberationSans-Regular.ttf');
	globalThis.fetch = (async (input: RequestInfo | URL) => {
		if (String(input) === '/mock-file') return new Response(fontBytes);
		throw new Error(`cloud fetch ${String(input)}`);
	}) as typeof fetch;
	setMode('account');
	const { api, apiBuffer } = await import('@/service/Api');
	const { savePart } = await import('@/service/desk');
	const { createBlank } = await import('@/kernel/Part');
	const { setGeometryTransport } = await import('@/kernel/Geometry');
	setGeometryTransport({
		connected: () => true,
		close: async () => undefined,
		post: async () => ({ bodies: [{ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], groups: [] }], step: 'STEP', timings: { totalMs: 1 } }),
	});
	const document = createBlank('disk-1', 'Disk');
	await savePart({
		key: '',
		id: document.id,
		desk: 'guest',
		name: document.name,
		folder: '',
		updated: document.updated,
		kind: 'part',
		version: 1,
		serverVersion: 1,
		shared: false,
		bornLocal: true,
		document,
		history: [],
		redo: [],
	});
	rememberHome('disk-1', 'computer');
	const loaded = await api('/document/disk-1');
	expect(loaded.id || loaded.name).toBeTruthy();
	expect(await apiBuffer('/document/disk-1/file')).toBeNull();
	setMode('guest');
});

test('an account call falls back to this computer when the network drops', async () => {
	(globalThis as typeof globalThis & { __cadEnv: { VITE_API_URL: string } }).__cadEnv.VITE_API_URL = 'http://api.test';
	const fontBytes = (await import('node:fs')).readFileSync('src/assets/fonts/LiberationSans-Regular.ttf');
	globalThis.fetch = (async (input: RequestInfo | URL) => {
		if (String(input) === '/mock-file') return new Response(fontBytes);
		throw new TypeError('offline');
	}) as typeof fetch;
	setMode('account');
	setOnline(true);
	const { api } = await import('@/service/Api');
	const { savePart } = await import('@/service/desk');
	const { createBlank } = await import('@/kernel/Part');
	const document = createBlank('cloud-local', 'Local');
	await savePart({
		key: '',
		id: document.id,
		desk: 'account',
		name: document.name,
		folder: '',
		updated: document.updated,
		kind: 'part',
		version: 1,
		serverVersion: 1,
		shared: false,
		bornLocal: false,
		document,
		history: [],
		redo: [],
	});
	const loaded = await api('/document/cloud-local');
	expect(loaded.id || loaded.name).toBeTruthy();
	setMode('guest');
	setOnline(true);
});

test('an account reply is written into the local cache', async () => {
	(globalThis as typeof globalThis & { __cadEnv: { VITE_API_URL: string } }).__cadEnv.VITE_API_URL = 'http://api.test';
	const fontBytes = (await import('node:fs')).readFileSync('src/assets/fonts/LiberationSans-Regular.ttf');
	globalThis.fetch = (async (input: RequestInfo | URL) => {
		if (String(input) === '/mock-file') return new Response(fontBytes);
		return new Response(JSON.stringify({ id: 'cloud-note', name: 'Noted', features: [], version: 2 }), { status: 200, headers: { 'content-type': 'application/json' } });
	}) as typeof fetch;
	setMode('account');
	setOnline(true);
	const { api } = await import('@/service/Api');
	const { readPart } = await import('@/service/desk');
	expect((await api('/document/cloud-note')).name).toBe('Noted');
	expect((await readPart('account', 'cloud-note'))?.name).toBe('Noted');
	setMode('guest');
});
