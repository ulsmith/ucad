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

