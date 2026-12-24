/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { themeName } from '@/library/theme';
import { projectionName } from '@/service/projection';
import '@/component/view/appearance';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

test('appearance switches light mode, the model view, and often-used tools', async () => {
	const appearance = await shown('cad-appearance') as HTMLElement & { light: boolean; parallel: boolean; frequent: boolean; float: boolean };
	const events: string[] = [];
	appearance.addEventListener('theme', () => events.push('theme'));
	appearance.addEventListener('projection', () => events.push('projection'));
	appearance.addEventListener('frequent', () => events.push('frequent'));
	appearance.addEventListener('close', () => events.push('close'));
	const buttons = () => [...appearance.shadowRoot?.querySelectorAll('button') || []] as HTMLButtonElement[];
	buttons().find((button) => button.textContent === 'Use light mode')?.click();
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(themeName()).toBe('light');
	buttons().find((button) => button.textContent === 'Use parallel')?.click();
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(projectionName()).toBe('parallel');
	buttons().find((button) => button.textContent === 'Turn on')?.click();
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(appearance.frequent).toBe(true);
	buttons().find((button) => button.textContent === 'Close')?.click();
	expect(events).toEqual(['theme', 'projection', 'frequent', 'close']);
	buttons().find((button) => button.textContent === 'Use dark mode')?.click();
	buttons().find((button) => button.textContent === 'Use perspective')?.click();
	appearance.remove();
});

test('appearance can dock the floating panels and toolbar', async () => {
	const appearance = await shown('cad-appearance') as HTMLElement & { float: boolean };
	const floats: boolean[] = [];
	appearance.addEventListener('float', (event) => floats.push(!!(event as CustomEvent).detail.float));
	appearance.float = true;
	await new Promise((resolve) => setTimeout(resolve, 30));
	const buttons = () => [...appearance.shadowRoot?.querySelectorAll('button') || []] as HTMLButtonElement[];
	buttons().find((button) => button.textContent === 'Use docked layout')?.click();
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(appearance.float).toBe(false);
	buttons().find((button) => button.textContent === 'Use floating layout')?.click();
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(appearance.float).toBe(true);
	expect(floats).toEqual([false, true]);
	appearance.remove();
});

test('appearance can set panel opacity and park the toolbar', async () => {
	const appearance = await shown('cad-appearance') as HTMLElement & { glass: number; bar: string };
	const glasses: number[] = [];
	const bars: string[] = [];
	appearance.addEventListener('glass', (event) => glasses.push(Number((event as CustomEvent).detail.glass)));
	appearance.addEventListener('bar', (event) => bars.push(String((event as CustomEvent).detail.bar)));
	appearance.glass = 80;
	appearance.bar = 'top';
	await new Promise((resolve) => setTimeout(resolve, 30));
	const slider = appearance.shadowRoot?.querySelector('input[type="range"]') as HTMLInputElement;
	slider.value = '55';
	slider.dispatchEvent(new Event('input', { bubbles: true }));
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(appearance.glass).toBe(55);
	const buttons = () => [...appearance.shadowRoot?.querySelectorAll('button') || []] as HTMLButtonElement[];
	buttons().find((button) => button.textContent === 'Left')?.click();
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(appearance.bar).toBe('left');
	buttons().find((button) => button.textContent === 'Right')?.click();
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(appearance.bar).toBe('right');
	buttons().find((button) => button.textContent === 'Bottom')?.click();
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(appearance.bar).toBe('bottom');
	buttons().find((button) => button.textContent === 'Top')?.click();
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(appearance.bar).toBe('top');
	expect(glasses).toEqual([55]);
	expect(bars).toEqual(['left', 'right', 'bottom', 'top']);
	appearance.remove();
});
