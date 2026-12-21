/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/template/workspace/menu-bar';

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

test('the menu bar sends file, sketch, and view actions', async () => {
	const bar = await shown('cad-menu-bar');
	const actions: Record<string, string>[] = [];
	const menus: string[] = [];
	bar.addEventListener('action', (event) => actions.push((event as CustomEvent).detail));
	bar.addEventListener('menu', (event) => menus.push((event as CustomEvent).detail.name));
	bar.menu = 'file';
	bar.recent = [{ id: 'recent-1', name: 'Bracket', detail: 'On this computer', place: 'disk', where: 'jobs/bracket.cad.json' }];
	bar.cloudReady = true;
	bar.driveReady = true;
	bar.guest = true;
	bar.assembly = false;
	bar.openPart = true;
	bar.sketching = true;
	bar.measuring = true;
	bar.shown = { left: true, parts: false, 'right-empty': true };
	await new Promise((resolve) => setTimeout(resolve, 30));
	const root = bar.shadowRoot as ShadowRoot;
	(root.querySelector('button.about') as HTMLButtonElement).click();
	(root.querySelector('button.signout') as HTMLButtonElement).click();
	const file = root.querySelector('cad-menu') as HTMLElement;
	(file.querySelector('button') as HTMLButtonElement).click();
	(file.shadowRoot?.querySelector('button.bar') as HTMLButtonElement).click();
	[...(file.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)].find((button) => button.textContent === 'Open from Google Drive')?.click();
	[...(file.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)].find((button) => button.textContent === 'Save to Google Drive')?.click();
	const recent = [...file.querySelectorAll('button.drop')] as HTMLButtonElement[];
	recent[0]?.click();
	bar.menu = 'settings';
	await new Promise((resolve) => setTimeout(resolve, 20));
	const settings = [...root.querySelectorAll('cad-menu')].find((menu) => (menu as HTMLElement & { label?: string }).label === 'Settings') as HTMLElement;
	[...(settings.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)].find((button) => button.textContent === 'Storage')?.click();
	bar.menu = 'view';
	await new Promise((resolve) => setTimeout(resolve, 20));
	const view = [...root.querySelectorAll('cad-menu')].find((menu) => (menu as HTMLElement & { label?: string }).label === 'View') as HTMLElement;
	(view.querySelector('button.toggle') as HTMLButtonElement).click();
	expect(actions.map((action) => action.action)).toEqual(expect.arrayContaining(['about', 'signin', 'new', 'forget-recent', 'panels', 'settings', 'open-drive', 'save-drive']));
	expect(menus).toContain('file');
	bar.remove();
});

test('sketch and constraint menu items stay visible and dim when they cannot be used', async () => {
	const bar = await shown('cad-menu-bar');
	const menu = (label: string) => [...(bar.shadowRoot?.querySelectorAll('cad-menu') || [])].find((item) => (item as HTMLElement & { label?: string }).label === label) as HTMLElement;
	const command = (label: string, name: string) => [...(menu(label)?.querySelectorAll('button') || [])].find((button) => button.textContent === name) as HTMLButtonElement;
	bar.menu = 'sketch';
	await paint();
	expect(command('Sketch', 'Line')?.disabled).toBe(true);
	bar.menu = 'constraints';
	await paint();
	expect(command('Constraints', 'Coincident')?.disabled).toBe(true);
	expect(command('Constraints', 'Flush')?.disabled).toBe(false);
	bar.sketching = true;
	bar.menu = 'sketch';
	await paint();
	expect(command('Sketch', 'Line')?.disabled).toBe(false);
	bar.menu = 'constraints';
	await paint();
	expect(command('Constraints', 'Coincident')?.disabled).toBe(false);
	expect(command('Constraints', 'Flush')?.disabled).toBe(true);
	const coincident = command('Constraints', 'Coincident') as HTMLButtonElement;
	const cube = command('Solids', 'Cube') as HTMLButtonElement;
	expect(getComputedStyle(coincident).display).toBe(getComputedStyle(cube).display);
	expect(getComputedStyle(coincident).borderTopWidth).toBe(getComputedStyle(cube).borderTopWidth);
	bar.remove();
});

test('a narrow menu bar shows what fits and opens the rest', async () => {
	const bar = await shown('cad-menu-bar');
	const row = bar.shadowRoot?.querySelector('.row') as HTMLElement;
	Object.defineProperty(row, 'clientWidth', { configurable: true, value: 220 });
	row.querySelectorAll('[data-slot]').forEach((slot) => {
		const label = (slot.shadowRoot?.querySelector('button.bar') || slot) as HTMLElement;
		Object.defineProperty(label, 'offsetWidth', { configurable: true, value: 72 });
	});
	bar.fitMenus();
	await paint();
	const visible = [...(bar.shadowRoot?.querySelectorAll('.row [data-slot]') || [])].map((slot) => slot.getAttribute('data-slot'));
	expect(visible.length).toBeGreaterThan(0);
	expect(visible.length).toBeLessThan(11);
	expect(bar.shadowRoot?.querySelector('style')?.textContent).toContain('flex-wrap: nowrap');
	const more = bar.shadowRoot?.querySelector('button.more') as HTMLButtonElement;
	expect(more.getAttribute('aria-expanded')).toBe('false');
	more.click();
	await paint();
	const sheet = bar.shadowRoot?.querySelector('.sheet') as HTMLElement;
	expect(sheet.getAttribute('role')).toBe('dialog');
	const parked = [...sheet.querySelectorAll('[data-slot]')].map((slot) => slot.getAttribute('data-slot'));
	expect(visible.length + parked.length).toBe(11);
	expect((bar.shadowRoot?.querySelector('button.more') as HTMLButtonElement).getAttribute('aria-expanded')).toBe('true');
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
	await paint();
	expect(bar.shadowRoot?.querySelector('.sheet')).toBeNull();
	bar.remove();
});
