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
