/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/view/section';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

/** Wait for a debounced redraw. */
async function paint() {
	await new Promise((resolve) => setTimeout(resolve, 30));
}

test('the section control reports the axis and the cut', async () => {
	const section = await shown('cad-section');
	const axes: string[] = [];
	section.addEventListener('section', (event) => axes.push(String((event as CustomEvent).detail.axis || (event as CustomEvent).detail.at)));
	section.at = 4;
	section.axis = 'z';
	await paint();
	(section.shadowRoot?.querySelector('button') as HTMLButtonElement).click();
	const range = section.shadowRoot?.querySelector('input') as HTMLInputElement;
	range.value = '6';
	range.dispatchEvent(new Event('input', { bubbles: true }));
	section.axis = '';
	section.at = 0;
	section.min = undefined;
	section.max = undefined;
	await paint();
	expect(section.shadowRoot?.textContent).toMatch(/Z/);
	expect(axes.length).toBeGreaterThan(0);
	section.remove();
});
