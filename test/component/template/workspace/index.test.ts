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
	await until(() => {
		const page = shell.shadowRoot?.querySelector('cad-workspace') as HTMLElement & { status?: string; loadingTabs?: string[] } | null;
		return !!page?.status && !page.loadingTabs?.length;
	});
	await until(() => shell.shadowRoot?.querySelector('cad-menu-bar'));
	expect(shell.shadowRoot?.querySelector('cad-menu-bar')).toBeTruthy();
	expect(shell.shadowRoot?.querySelector('cad-document-tabs')).toBeTruthy();
	expect(shell.shadowRoot?.querySelector('cad-toolbar')).toBeTruthy();
	expect(shell.shadowRoot?.querySelector('cad-workspace')).toBeTruthy();
	expect(shell.shadowRoot?.querySelector('cad-status-bar')).toBeTruthy();
	expect(shell.shadowRoot?.querySelector('cad-docks')).toBeTruthy();
	shell.remove();
});

test('the tab menu closes other tabs and every tab', async () => {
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
	await until(() => {
		const page = shell.shadowRoot?.querySelector('cad-workspace') as HTMLElement & { status?: string; loadingTabs?: string[] } | null;
		return !!page?.status && !page.loadingTabs?.length;
	});
	const page = shell.shadowRoot?.querySelector('cad-workspace') as HTMLElement & { tabs: { id: string }[]; onAction: (event: { detail: { action: string } }) => void };
	page.onAction({ detail: { action: 'new' } });
	await until(() => (page.tabs || []).length === 1);
	page.onAction({ detail: { action: 'new' } });
	await until(() => (page.tabs || []).length === 2);
	const tabs = shell.shadowRoot?.querySelector('cad-document-tabs') as HTMLElement;
	const row = tabs.shadowRoot?.querySelector('.tab') as HTMLElement;
	row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 20 }));
	await until(() => (shell.shadowRoot?.querySelector('cad-context-menu') as HTMLElement & { open?: boolean } | null)?.open);
	const menu = shell.shadowRoot?.querySelector('cad-context-menu') as HTMLElement;
	const items = [...(menu.shadowRoot?.querySelectorAll('button.item') || [])] as HTMLButtonElement[];
	expect(items.map((button) => button.textContent)).toEqual(['Close', 'Close others', 'Close all']);
	items[1].click();
	await until(() => (page.tabs || []).length === 1);
	expect(page.tabs.length).toBe(1);
	page.onAction({ detail: { action: 'new' } });
	await until(() => (page.tabs || []).length === 2);
	(tabs.shadowRoot?.querySelector('.tab') as HTMLElement).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 20 }));
	await until(() => (shell.shadowRoot?.querySelector('cad-context-menu') as HTMLElement & { open?: boolean } | null)?.open);
	((menu.shadowRoot?.querySelectorAll('button.item') || [])[2] as HTMLButtonElement).click();
	await until(() => (page.tabs || []).length === 0);
	expect(page.tabs).toEqual([]);
	shell.remove();
});
