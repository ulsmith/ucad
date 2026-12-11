/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/common/help';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

test('help opens beside its mark and closes on escape', async () => {
	const help = await shown('cad-help');
	help.subject = 'Width';
	help.text = 'The part measured across X.';
	await new Promise((resolve) => setTimeout(resolve, 20));
	const mark = help.shadowRoot?.querySelector('button.mark') as HTMLButtonElement;
	expect(mark.getAttribute('aria-label')).toBe('Help for Width');
	mark.click();
	await new Promise((resolve) => setTimeout(resolve, 20));
	const pop = document.querySelector('.cad-help-pop');
	expect(pop?.textContent).toBe('The part measured across X.');
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(document.querySelector('.cad-help-pop')).toBeNull();
	mark.click();
	await new Promise((resolve) => setTimeout(resolve, 20));
	window.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(document.querySelector('.cad-help-pop')).toBeNull();
	help.remove();
});

