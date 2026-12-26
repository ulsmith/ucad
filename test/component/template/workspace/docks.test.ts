/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/template/workspace/docks';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

test('a dock lists its panels and can move, hide, or reset one', async () => {
	const docks = await shown('cad-docks') as HTMLElement & { side: string; panels: string[]; heights: Record<string, number>; over: boolean; float: boolean; parallel: boolean; width: number };
	docks.side = 'right';
	docks.panels = ['orientation', 'properties', 'section'];
	docks.heights = { properties: 180 };
	docks.parallel = true;
	docks.width = 280;
	docks.over = true;
	docks.float = true;
	await new Promise((resolve) => setTimeout(resolve, 40));
	expect(docks.id).toBe('dock-right');
	expect(docks.classList.contains('over')).toBe(true);
	expect(docks.classList.contains('float')).toBe(false);
	docks.over = false;
	await new Promise((resolve) => setTimeout(resolve, 40));
	expect(docks.classList.contains('float')).toBe(true);
	expect(docks.shadowRoot?.querySelector('style')?.textContent).toContain(':host(.float.dim)');
	expect(docks.shadowRoot?.querySelector('style')?.textContent).toContain('backdrop-filter: var(--cad-panel-blur, blur(14px))');
	expect(docks.shadowRoot?.textContent).toContain('Parallel');
	const events: string[] = [];
	docks.addEventListener('move', (event) => events.push(`move:${(event as CustomEvent).detail.id}:${(event as CustomEvent).detail.where}`));
	docks.addEventListener('hide', (event) => events.push(`hide:${(event as CustomEvent).detail.id}`));
	docks.addEventListener('heights', (event) => events.push(`heights:${Object.keys((event as CustomEvent).detail.heights || {}).join(',')}`));
	(docks.shadowRoot?.querySelector('button[aria-label="Move properties up"]') as HTMLButtonElement).click();
	(docks.shadowRoot?.querySelector('button[aria-label="Move properties down"]') as HTMLButtonElement).click();
	(docks.shadowRoot?.querySelector('button[aria-label="Move properties to the left panel"]') as HTMLButtonElement).click();
	(docks.shadowRoot?.querySelector('button[aria-label="Hide properties"]') as HTMLButtonElement).click();
	const splitter = docks.shadowRoot?.querySelector('.splitter') as HTMLElement;
	splitter.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
	expect(events).toContain('move:properties:up');
	expect(events).toContain('hide:properties');
	docks.remove();
});

/** Give a dock a size so a splitter drag can measure the panels. */
function sized(docks: HTMLElement) {
	const dock = docks.shadowRoot?.querySelector('.dock') as HTMLElement;
	Object.defineProperty(dock, 'clientHeight', { configurable: true, value: 480 });
	for (const panel of dock.querySelectorAll('.panel')) Object.defineProperty(panel, 'offsetHeight', { configurable: true, value: 140 });
}

test('a dock splitter can be hovered, dragged, and reset', async () => {
	const docks = await shown('cad-docks') as HTMLElement & { side: string; panels: string[]; heights: Record<string, number>; width: number };
	docks.side = 'left';
	docks.panels = ['parts', 'orientation', 'section'];
	docks.heights = { parts: 180, orientation: 120 };
	docks.width = 0;
	await new Promise((resolve) => setTimeout(resolve, 40));
	sized(docks);
	const grip = docks.shadowRoot?.querySelector('.splitter[data-resize="parts"]') as HTMLElement;
	grip.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
	await new Promise((resolve) => setTimeout(resolve, 120));
	grip.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }));
	const heights: Record<string, number>[] = [];
	docks.addEventListener('heights', (event) => heights.push((event as CustomEvent).detail.heights));
	grip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientY: 40, pointerId: 1 }));
	grip.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientY: 90, pointerId: 1 }));
	grip.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 }));
	expect(heights.length).toBeGreaterThan(0);
	const properties = docks.shadowRoot?.querySelector('.splitter[data-resize="orientation"]') as HTMLElement;
	properties.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
	expect(docks.heights.orientation).toBeUndefined();
	docks.panels = ['parts', 'orientation'];
	docks.heights = {};
	await new Promise((resolve) => setTimeout(resolve, 40));
	sized(docks);
	expect(docks.shadowRoot?.querySelector('.splitter')).toBeTruthy();
	const open = docks.shadowRoot?.querySelector('.splitter[data-resize="parts"]') as HTMLElement;
	open.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 1, clientY: 40, pointerId: 2 }));
	open.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientY: 40, pointerId: 3 }));
	open.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientY: 80, pointerId: 3 }));
	open.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientY: 40, pointerId: 3 }));
	open.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 3 }));
	docks.remove();
});
