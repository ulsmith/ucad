/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { setGeometryTransport } from '@/kernel/Geometry';
import { session } from '@/store/session';
import '@/component/template/index';

const mesh = { positions: [0, 0, 0, 10, 0, 0, 0, 10, 0], indices: [0, 1, 2], groups: [] as { id?: string }[] };

/** A viewport tag that draws nothing. The real view needs WebGL. */
class QuietViewport extends HTMLElement {}

/** Wait until the template has drawn the account gate or the CAD page. */
async function until(check: () => unknown) {
	const stop = Date.now() + 1500;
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
