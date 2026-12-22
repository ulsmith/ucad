/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { setGeometryTransport } from '@/kernel/Geometry';

const mesh = { positions: [0, 0, 0, 10, 0, 0, 0, 10, 0], indices: [0, 1, 2], groups: [] as { id?: string }[] };

/** A viewport tag that draws nothing. The real view needs WebGL. */
class QuietViewport extends HTMLElement {}

/** Wait until the scaffold has drawn the CAD page. */
async function until(check: () => unknown) {
	const stop = Date.now() + 1500;
	while (Date.now() < stop && !check()) await new Promise((resolve) => setTimeout(resolve, 20));
}

test('the CAD scaffold draws the chrome and hosts the page', async () => {
	if (!customElements.get('cad-viewport')) customElements.define('cad-viewport', QuietViewport);
	await import('@/component/template/workspace/index');
	setGeometryTransport({
		connected: () => true,
		close: async () => undefined,
		post: async () => ({ bodies: [mesh], step: 'STEP', fused: { ...mesh, step: 'STEP', volume: 1 }, timings: { totalMs: 1 } }),
	});
	localStorage.setItem('cad-welcome', 'off');
	const shell = document.createElement('cad-template-workspace');
	document.body.appendChild(shell);
	await until(() => (shell.shadowRoot?.querySelector('cad-workspace') as HTMLElement & { status?: string } | null)?.status);
	await until(() => shell.shadowRoot?.querySelector('cad-menu-bar'));
	expect(shell.shadowRoot?.querySelector('cad-menu-bar')).toBeTruthy();
	expect(shell.shadowRoot?.querySelector('cad-document-tabs')).toBeTruthy();
	expect(shell.shadowRoot?.querySelector('cad-toolbar')).toBeTruthy();
	expect(shell.shadowRoot?.querySelector('cad-workspace')).toBeTruthy();
	expect(shell.shadowRoot?.querySelector('cad-status-bar')).toBeTruthy();
	expect(shell.shadowRoot?.querySelector('cad-docks')).toBeTruthy();
	shell.remove();
});
