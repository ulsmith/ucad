/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/common/select';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

test('a select lists its choices and reports the one that was picked', async () => {
	const select = await shown('cad-select');
	select.label = 'Plane';
	select.value = 'xy';
	select.options = [
		{ value: 'xy', label: 'Top', group: 'Standard' },
		{ value: 'xz', label: 'Front', group: 'Standard' },
	];
	await new Promise((resolve) => setTimeout(resolve, 20));
	const face = select.shadowRoot?.querySelector('button.face') as HTMLButtonElement;
	expect(face.textContent).toContain('Top');
	const picks: string[] = [];
	select.addEventListener('pick', (event) => picks.push((event as CustomEvent).detail.value));
	face.click();
	await new Promise((resolve) => setTimeout(resolve, 20));
	const list = document.querySelector('.cad-select-list') as HTMLElement;
	expect(list.querySelector('.group')?.textContent).toBe('Standard');
	(list.querySelectorAll('button')[1] as HTMLButtonElement).click();
	expect(picks).toEqual(['xz']);
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(document.querySelector('.cad-select-list')).toBeNull();
	face.click();
	await new Promise((resolve) => setTimeout(resolve, 20));
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(document.querySelector('.cad-select-list')).toBeNull();
	select.remove();
});

