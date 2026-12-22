/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/view/about';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

test('about shows the app name and the privacy links', async () => {
	const about = await shown('cad-about');
	expect(about.shadowRoot?.textContent).toContain('Ulsmith CAD');
	expect([...about.shadowRoot?.querySelectorAll('a') || []].map((link) => link.getAttribute('href'))).toEqual(['/privacy', '/terms']);
	let closed = 0;
	about.addEventListener('close', () => { closed += 1; });
	(about.shadowRoot?.querySelector('button') as HTMLButtonElement).click();
	expect(closed).toBe(1);
	about.remove();
});
