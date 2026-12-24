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
