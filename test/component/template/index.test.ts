/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { setGeometryTransport } from '@/kernel/Geometry';
import { rememberUser } from '@/service/desk';
import { session } from '@/store/session';
import '@/component/template/index';

const mesh = { positions: [0, 0, 0, 10, 0, 0, 0, 10, 0], indices: [0, 1, 2], groups: [] as { id?: string }[] };

type Template = HTMLElement & {
	error: string;
	ready: boolean;
	consentId: string;
	returnTo: string;
	verify: () => Promise<void>;
	continueGuest: () => Promise<void>;
	submitAccount: (detail: { mode: string; email: string; password: string; name: string }) => Promise<void>;
	decide: (decision: string) => Promise<void>;
};

/** A viewport tag that draws nothing. The real view needs WebGL. */
class QuietViewport extends HTMLElement {}

/** Wait until the template has drawn the account gate or the CAD page. */
async function until(check: () => unknown) {
	const stop = Date.now() + 4000;
	while (Date.now() < stop && !check()) await new Promise((resolve) => setTimeout(resolve, 20));
}

/** Stand in for the geometry worker and the 3D view. */
function readyPage() {
	if (!customElements.get('cad-viewport')) customElements.define('cad-viewport', QuietViewport);
	setGeometryTransport({
		connected: () => true,
		close: async () => undefined,
		post: async () => ({ bodies: [mesh], step: 'STEP', fused: { ...mesh, step: 'STEP', volume: 1 }, timings: { totalMs: 1 } }),
	});
	localStorage.setItem('cad-welcome', 'off');
}

/** A JSON reply the account API can read. */
function jsonReply(body: unknown, status = 200) {
	return {
		ok: status >= 200 && status < 300,
		status,
		statusText: status === 200 ? 'OK' : 'Error',
		headers: { get: () => 'application/json' },
		text: async () => JSON.stringify(body),
		json: async () => body,
	};
}

test('the template opens the CAD page on this computer', async () => {
	readyPage();
	session.setUser(null);
	session.setSigning(false);
	session.setConsent(null);
	session.setOffline(false);
	const page = document.createElement('cad-template');
	document.body.appendChild(page);
	await until(() => page.shadowRoot?.querySelector('cad-template-workspace')?.shadowRoot?.querySelector('cad-workspace'));
	expect(page.shadowRoot?.querySelector('cad-template-workspace')?.shadowRoot?.querySelector('cad-workspace')).toBeTruthy();
	expect(page.shadowRoot?.querySelector('cad-account')).toBeFalsy();
	page.remove();
});

test('the template shows the account gate when sign-in is asked', async () => {
	readyPage();
	const env = (globalThis as typeof globalThis & { __cadEnv: { VITE_API_URL: string } }).__cadEnv;
	env.VITE_API_URL = 'http://api.test';
	const held = globalThis.fetch;
	globalThis.fetch = (async () => ({
		ok: true,
		status: 200,
		headers: { get: () => 'application/json' },
		text: async () => JSON.stringify({ user: null }),
		json: async () => ({ user: null }),
	})) as typeof fetch;
	session.setUser(null);
	session.setSigning(false);
	session.setConsent(null);
	const page = document.createElement('cad-template');
	document.body.appendChild(page);
	await until(() => page.shadowRoot?.querySelector('cad-template-workspace')?.shadowRoot?.querySelector('cad-workspace'));
	session.setUser({ id: 'guest', email: '', name: 'Guest', guest: true });
	session.setSigning(true);
	await until(() => page.shadowRoot?.textContent?.includes('Continue on this computer'));
	expect(page.shadowRoot?.querySelector('cad-account')).toBeTruthy();
	expect(page.shadowRoot?.textContent).toContain('Continue on this computer');
	page.remove();
	globalThis.fetch = held;
	session.setSigning(false);
	session.setUser(null);
	env.VITE_API_URL = '';
});

test('the template signs in, restores a cached session, and answers consent', async () => {
	readyPage();
	const env = (globalThis as typeof globalThis & { __cadEnv: { VITE_API_URL: string } }).__cadEnv;
	env.VITE_API_URL = 'http://api.test';
	const held = globalThis.fetch;
	const user = { id: 'ada', email: 'ada@example.com', name: 'Ada' };
	window.history.replaceState({}, '', '/');
	session.setUser(null);
	session.setSigning(false);
	session.setConsent(null);

	globalThis.fetch = (async (input: RequestInfo | URL) => {
		const path = String(input);
		if (path.includes('/oauth/consent/')) return jsonReply({ message: 'No consent' }, 404);
		return jsonReply({ user });
	}) as typeof fetch;
	window.history.replaceState({}, '', '/?consent=grant-1');
	const consentPage = document.createElement('cad-template') as Template;
	document.body.appendChild(consentPage);
	await until(() => consentPage.shadowRoot?.querySelector('cad-account') || consentPage.error);
	consentPage.consentId = 'grant-1';
	await consentPage.decide('deny');
	expect(consentPage.error).toMatch(/No consent|Error|consent/i);
	globalThis.fetch = (async (input: RequestInfo | URL) => {
		if (String(input).includes('/oauth/consent/')) return jsonReply({ redirect: 'https://printer.example/back' });
		return jsonReply({ user });
	}) as typeof fetch;
	await consentPage.decide('approve').catch(() => undefined);
	consentPage.remove();

	window.history.replaceState({}, '', '/?consent=missing');
	globalThis.fetch = (async () => jsonReply({ user: null })) as typeof fetch;
	session.setUser(null);
	session.setConsent(null);
	const empty = document.createElement('cad-template') as Template;
	document.body.appendChild(empty);
	await until(() => empty.consentId === 'missing' || empty.shadowRoot?.querySelector('cad-account'));
	empty.remove();

	window.history.replaceState({}, '', '/');
	globalThis.fetch = (async () => jsonReply({ user })) as typeof fetch;
	session.setUser(null);
	session.setConsent(null);
	session.setSigning(false);
	const signed = document.createElement('cad-template') as Template;
	document.body.appendChild(signed);
	await until(() => signed.ready);
	await signed.verify();
	if (session.user?.id !== 'ada') await signed.submitAccount({ mode: 'login', email: user.email, password: 'secret', name: user.name });
	expect(session.user?.id).toBe('ada');
	await signed.submitAccount({ mode: 'register', email: user.email, password: 'secret', name: user.name });
	expect(session.user?.id).toBe('ada');
	signed.remove();

	await rememberUser(user);
	globalThis.fetch = (async () => {
		throw new TypeError('offline');
	}) as typeof fetch;
	session.setUser(null);
	session.setConsent(null);
	session.setSigning(false);
	const offline = document.createElement('cad-template') as Template;
	document.body.appendChild(offline);
	await until(() => offline.ready);
	await offline.verify();
	expect(session.user?.id).toBe('ada');
	offline.remove();

	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		if (init?.method === 'POST') return jsonReply({ message: 'Wrong password' }, 401);
		return jsonReply({ user: null });
	}) as typeof fetch;
	session.setUser(null);
	session.setSigning(true);
	session.setConsent(null);
	const guest = document.createElement('cad-template') as Template;
	document.body.appendChild(guest);
	await until(() => guest.shadowRoot?.textContent?.includes('Continue on this computer') || guest.ready);
	await guest.submitAccount({ mode: 'login', email: 'ada@example.com', password: 'bad', name: '' });
	expect(guest.error).toMatch(/Wrong password|Error|password/i);
	await guest.continueGuest();
	await until(() => guest.shadowRoot?.querySelector('cad-template-workspace') || guest.ready);
	expect(guest.ready).toBe(true);
	guest.remove();

	window.history.replaceState({}, '', '/');
	globalThis.fetch = held;
	session.setSigning(false);
	session.setUser(null);
	session.setConsent(null);
	env.VITE_API_URL = '';
});
