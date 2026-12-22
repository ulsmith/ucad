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
	const docks = await shown('cad-docks') as HTMLElement & { side: string; panels: string[]; heights: Record<string, number>; over: boolean; parallel: boolean; width: number };
	docks.side = 'right';
	docks.panels = ['orientation', 'properties', 'section'];
	docks.heights = { properties: 180 };
	docks.parallel = true;
	docks.width = 280;
	docks.over = true;
	await new Promise((resolve) => setTimeout(resolve, 40));
	expect(docks.id).toBe('dock-right');
	expect(docks.classList.contains('over')).toBe(true);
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
