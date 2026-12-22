/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/view/welcome';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

test('welcome explains the app and remembers when it should stay hidden', async () => {
	localStorage.removeItem('cad-welcome');
	const welcome = await shown('cad-welcome') as HTMLElement & { stay: boolean };
	expect(welcome.shadowRoot?.textContent).toMatch(/Welcome to uCad/);
	expect(welcome.shadowRoot?.textContent).toMatch(/View, Help/);
	const box = welcome.shadowRoot?.querySelector('input') as HTMLInputElement;
	box.checked = true;
	box.dispatchEvent(new Event('change', { bubbles: true }));
	expect(welcome.stay).toBe(true);
	expect(localStorage.getItem('cad-welcome')).toBe('off');
	box.checked = false;
	box.dispatchEvent(new Event('change', { bubbles: true }));
	expect(localStorage.getItem('cad-welcome')).toBeNull();
	let closed = 0;
	welcome.addEventListener('close', () => { closed += 1; });
	(welcome.shadowRoot?.querySelector('button.go') as HTMLButtonElement).click();
	expect(closed).toBe(1);
	welcome.remove();
});
