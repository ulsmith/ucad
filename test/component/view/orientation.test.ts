/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/view/orientation';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

test('the compass turns, nudges, and fits the cube', async () => {
	const compass = await shown('cad-orientation');
	const panel = document.createElement('div');
	panel.className = 'panel';
	const panelBar = document.createElement('div');
	panelBar.className = 'panel-bar';
	Object.defineProperty(panelBar, 'offsetHeight', { value: 24 });
	panel.append(panelBar, compass);
	document.body.appendChild(panel);
	Object.defineProperty(compass, 'clientWidth', { configurable: true, value: 280 });
	compass.fitCube();
	expect(panel.style.minHeight).toMatch(/px/);
	compass.fitCube();
	Object.defineProperty(compass, 'clientWidth', { configurable: true, value: 8 });
	compass.fitCube();
	const turns: string[] = [];
	compass.addEventListener('turn', (event) => turns.push((event as CustomEvent).detail.direction));
	compass.addEventListener('nudge', () => turns.push('nudge'));
	compass.addEventListener('center', () => turns.push('center'));
	compass.addEventListener('compass', () => turns.push('compass'));
	const canvas = compass.shadowRoot?.querySelector('canvas') as HTMLCanvasElement;
	canvas.getBoundingClientRect = () => ({ left: 10, top: 20, width: 100, height: 80, right: 110, bottom: 100, x: 10, y: 20, toJSON: () => ({}) }) as DOMRect;
	canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 60, clientY: 50, bubbles: true }));
	canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 2, clientX: 60, clientY: 50, bubbles: true }));
	canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
	canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 1, clientY: 1, bubbles: true }));
	(compass.shadowRoot?.querySelector('button.turn') as HTMLButtonElement).dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
	(compass.shadowRoot?.querySelector('button.turn') as HTMLButtonElement).dispatchEvent(new PointerEvent('pointerdown', { button: 2, bubbles: true }));
	(compass.shadowRoot?.querySelector('button.nudge') as HTMLButtonElement).dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
	(compass.shadowRoot?.querySelector('button.hub') as HTMLButtonElement).click();
	expect(turns).toContain('compass');
	const css = compass.shadowRoot?.querySelector('style')?.textContent || '';
	expect(css).toContain('width: var(--mark)');
	expect(css).toContain('gap: var(--gap)');
	expect(css).toContain('button.nudge.up, button.turn.up');
	compass.remove();
	panel.remove();
});
