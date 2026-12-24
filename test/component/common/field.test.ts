/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/common/field';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

test('a number field steps, commits, and restores on escape', async () => {
	const field = await shown('cad-field');
	field.label = 'Width';
	field.name = 'width';
	field.type = 'number';
	field.unit = 'mm';
	field.step = '0.5';
	field.hint = 'Across the part';
	field.value = '10';
	await new Promise((resolve) => setTimeout(resolve, 20));
	const input = field.shadowRoot?.querySelector('input') as HTMLInputElement;
	expect(input.value).toBe('10');
	const edits: string[] = [];
	field.addEventListener('field', (event) => edits.push((event as CustomEvent).detail.value));
	input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
	expect(edits.at(-1)).toBe('10.5');
	input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true }));
	expect(Number(edits.at(-1))).toBeLessThan(10.5);
	input.value = '12';
	input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
	expect(edits).toContain('12');
	input.value = '99';
	input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
	expect(input.value).toBe('10');
	field.type = 'text';
	field.value = 'Hook';
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect((field.shadowRoot?.querySelector('input') as HTMLInputElement).value).toBe('Hook');
	field.remove();
});

test('a focused number keeps the stepped value when the bound value lags', async () => {
	const field = await shown('cad-field');
	field.label = 'X';
	field.name = 'pose:part:x';
	field.type = 'number';
	field.step = '1';
	field.value = '40';
	await new Promise((resolve) => setTimeout(resolve, 20));
	const input = field.shadowRoot?.querySelector('input') as HTMLInputElement;
	input.focus();
	input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
	expect(input.value).toBe('39');
	field.value = '40';
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(input.value).toBe('39');
	input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
	expect(input.value).toBe('38');
	field.value = '39';
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(input.value).toBe('38');
	field.value = '38';
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(input.value).toBe('38');
	field.remove();
});

