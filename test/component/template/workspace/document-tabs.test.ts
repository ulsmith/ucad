/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/template/workspace/document-tabs';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

test('document tabs pick, rename, close, and can be dragged into a new order', async () => {
	const tabs = await shown('cad-document-tabs');
	const picks: string[] = [];
	const titles: string[] = [];
	const closed: string[] = [];
	const orders: string[][] = [];
	tabs.addEventListener('pick', (event) => picks.push((event as CustomEvent).detail.id));
	tabs.addEventListener('title', (event) => titles.push((event as CustomEvent).detail.name));
	tabs.addEventListener('close', (event) => closed.push((event as CustomEvent).detail.id));
	tabs.addEventListener('order', (event) => orders.push((event as CustomEvent).detail.ids));
	tabs.tabs = [
		{ id: 'a', name: 'Bracket', place: 'disk', where: 'On this computer', dirty: true, kind: 'part' },
		{ id: 'b', name: 'Asm', place: 'cloud', where: 'Account', kind: 'assembly' },
	];
	tabs.active = 'a';
	await new Promise((resolve) => setTimeout(resolve, 20));
	const root = tabs.shadowRoot as ShadowRoot;
	(root.querySelector('button.name') as HTMLButtonElement).click();
	expect(picks).toEqual(['a']);
	(root.querySelector('button.edit') as HTMLButtonElement).click();
	await new Promise((resolve) => setTimeout(resolve, 20));
	const input = root.querySelector('input.name') as HTMLInputElement;
	input.value = 'Hook';
	input.dispatchEvent(new Event('input', { bubbles: true }));
	input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
	expect(titles).toEqual(['Hook']);
	(root.querySelector('button.close') as HTMLButtonElement).click();
	expect(closed).toEqual(['a']);
	const row = root.querySelector('.tab') as HTMLElement;
	row.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 10, pointerId: 1, bubbles: true }));
	window.dispatchEvent(new PointerEvent('pointermove', { clientX: 80, pointerId: 1, bubbles: true }));
	window.dispatchEvent(new PointerEvent('pointerup', { clientX: 80, pointerId: 1, bubbles: true }));
	expect(orders.length).toBeGreaterThan(0);
	Object.defineProperty(tabs, 'scrollWidth', { configurable: true, get: () => 900 });
	Object.defineProperty(tabs, 'clientWidth', { configurable: true, get: () => 120 });
	tabs.fit();
	expect(tabs.classList.contains('icons') || tabs.style.overflowX === 'auto' || tabs.querySelector('button.name .text')).toBeTruthy();
	tabs.remove();
});

test('document tabs cancel a rename and show each place glyph', async () => {
	const tabs = await shown('cad-document-tabs') as HTMLElement & { tabs: unknown[]; active: string };
	const titles: string[] = [];
	tabs.addEventListener('title', (event) => titles.push((event as CustomEvent).detail.name));
	tabs.tabs = [
		{ id: 'a', name: 'Bracket', place: 'disk', kind: 'part' },
		{ id: 'b', name: 'Cloud', place: 'cloud', kind: 'part' },
		{ id: 'c', name: 'Drive', place: 'drive', kind: 'assembly' },
	];
	tabs.active = 'a';
	await new Promise((resolve) => setTimeout(resolve, 20));
	const root = tabs.shadowRoot as ShadowRoot;
	expect(root.querySelectorAll('svg').length).toBeGreaterThan(2);
	(root.querySelector('button.edit') as HTMLButtonElement).click();
	await new Promise((resolve) => setTimeout(resolve, 20));
	const input = root.querySelector('input.name') as HTMLInputElement;
	input.value = 'Nope';
	input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
	expect(titles).toEqual([]);
	await new Promise((resolve) => setTimeout(resolve, 20));
	(root.querySelector('button.edit') as HTMLButtonElement).click();
	await new Promise((resolve) => setTimeout(resolve, 20));
	tabs.active = 'b';
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(root.querySelector('input.name')).toBeNull();
	const tab = root.querySelector('.tab') as HTMLElement;
	const text = tab.querySelector('.text') as HTMLElement;
	Object.defineProperty(text, 'scrollWidth', { configurable: true, value: 180 });
	Object.defineProperty(text, 'clientWidth', { configurable: true, value: 40 });
	text.getClientRects = () => [{ width: 40, height: 16 }] as unknown as DOMRectList;
	tab.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
	const mark = tab.querySelector('.mark') as HTMLElement;
	mark.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }));
	expect((tabs as HTMLElement & { shownIds: () => string[] }).shownIds()).toEqual(['a', 'b', 'c']);
	tabs.remove();
});

test('document tabs ask for a menu on right-click', async () => {
	const tabs = await shown('cad-document-tabs') as HTMLElement & { tabs: unknown[]; active: string };
	const menus: { id: string; x: number; y: number }[] = [];
	tabs.addEventListener('tab-menu', (event) => menus.push((event as CustomEvent).detail));
	tabs.tabs = [
		{ id: 'a', name: 'Bracket', place: 'disk', kind: 'part' },
		{ id: 'b', name: 'Asm', place: 'cloud', kind: 'assembly' },
	];
	tabs.active = 'a';
	await new Promise((resolve) => setTimeout(resolve, 20));
	const root = tabs.shadowRoot as ShadowRoot;
	const row = root.querySelector('.tab') as HTMLElement;
	row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 24, clientY: 18 }));
	expect(menus).toEqual([{ id: 'a', x: 24, y: 18 }]);
	tabs.remove();
});

test('a loading tab shows a spinner until the part is ready', async () => {
	const tabs = await shown('cad-document-tabs') as HTMLElement & { tabs: unknown[]; active: string };
	tabs.tabs = [
		{ id: 'a', name: 'Bracket', place: 'disk', kind: 'part', loading: true },
		{ id: 'b', name: 'Asm', place: 'cloud', kind: 'assembly' },
	];
	tabs.active = 'a';
	await new Promise((resolve) => setTimeout(resolve, 20));
	const root = tabs.shadowRoot as ShadowRoot;
	const loading = root.querySelector('.tab[data-id="a"]') as HTMLElement;
	expect(loading.getAttribute('aria-busy')).toBe('true');
	expect(loading.querySelector('.busy')?.getAttribute('aria-label')).toBe('Loading Bracket');
	expect(root.querySelector('.tab[data-id="b"] .busy')).toBeNull();
	tabs.classList.add('float');
	expect(tabs.classList.contains('float')).toBe(true);
	expect(root.querySelector('style')?.textContent).toContain(':host(.float) { box-sizing: border-box; align-items: center; min-height: 0; padding: 4px 6px; border: 1px solid var(--cad-border); border-radius: 10px; background: var(--cad-panel-glass);');
	expect(root.querySelector('style')?.textContent).toContain(':host(.float) .tab.active { background: var(--cad-wash); border-color: var(--cad-accent); }');
	expect(root.querySelector('style')?.textContent).toContain(':host(.float.dim)');
	expect(root.querySelector('style')?.textContent).toContain('backdrop-filter: var(--cad-panel-blur, blur(14px))');
	tabs.remove();
});

test('a failed tab stays on the strip with an error mark', async () => {
	const tabs = await shown('cad-document-tabs') as HTMLElement & { tabs: unknown[]; active: string };
	tabs.tabs = [
		{ id: 'a', name: 'Bracket', place: 'disk', kind: 'part' },
		{ id: 'gone', name: 'Gone', kind: 'part', failed: true },
	];
	tabs.active = 'a';
	await new Promise((resolve) => setTimeout(resolve, 20));
	const root = tabs.shadowRoot as ShadowRoot;
	const failed = root.querySelector('.tab[data-id="gone"]') as HTMLElement;
	expect(failed.classList.contains('failed')).toBe(true);
	expect(failed.querySelector('.mark.fail')?.getAttribute('aria-label')).toBe('Could not open Gone');
	expect(failed.querySelector('.busy')).toBeNull();
	tabs.remove();
});

