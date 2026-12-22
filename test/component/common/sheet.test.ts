/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/common/sheet';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

test('a sheet closes when the dimmed backdrop is pressed', async () => {
	const sheet = await shown('cad-sheet') as HTMLElement & { label: string; kind: string; front: boolean; labelledBy: string };
	sheet.label = 'About uCad';
	sheet.kind = 'about';
	sheet.front = true;
	await new Promise((resolve) => setTimeout(resolve, 30));
	const dialog = sheet.shadowRoot?.querySelector('.dialog.about') as HTMLElement;
	expect(dialog.getAttribute('aria-label')).toBe('About uCad');
	expect(sheet.shadowRoot?.querySelector('.sheet.front')).toBeTruthy();
	let closed = 0;
	sheet.addEventListener('close', () => { closed += 1; });
	(sheet.shadowRoot?.querySelector('.sheet') as HTMLElement).click();
	expect(closed).toBe(1);
	dialog.click();
	expect(closed).toBe(1);
	sheet.labelledBy = 'welcome-title';
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(sheet.shadowRoot?.querySelector('.dialog')?.getAttribute('aria-labelledby')).toBe('welcome-title');
	sheet.remove();
});
