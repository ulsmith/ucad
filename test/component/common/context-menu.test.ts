/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { selectChoices } from '@/component/common/context-menu';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

test('a context menu offers the outermost solid and the pieces under it', () => {
	expect(selectChoices([])).toEqual([]);
	expect(selectChoices([{ id: 'cube-1', name: 'Cube' }])).toEqual([{ id: 'select:cube-1', label: 'Select Cube' }]);
	expect(selectChoices([{ id: 'cube-1', name: 'Cube' }], false)).toEqual([]);
	const choices = selectChoices([{ id: 'body-1', name: 'Body' }, { id: 'cube-1', name: 'Cube' }]);
	expect(choices[0]).toEqual({ id: 'select:cube-1', label: 'Select Cube' });
	expect(choices[1].children).toEqual([{ id: 'select:body-1', label: 'Body' }]);
});

test('the context menu picks an item, opens a branch, and closes from the backdrop', async () => {
	const menu = await shown('cad-context-menu');
	const picks: string[] = [];
	const closes: number[] = [];
	menu.addEventListener('pick', (event) => picks.push((event as CustomEvent).detail.id));
	menu.addEventListener('close', () => closes.push(1));
	menu.open = true;
	menu.x = 12;
	menu.y = 16;
	menu.items = [
		{ id: 'hide', label: 'Hide', hint: 'H' },
		{ id: 'gone', label: 'Gone', disabled: true },
		{ id: 'more', label: 'More', children: [{ id: 'other', label: 'Other' }] },
	];
	await new Promise((resolve) => setTimeout(resolve, 20));
	const root = menu.shadowRoot as ShadowRoot;
	expect(root.querySelector('.panel')).toBeTruthy();
	(root.querySelector('button.item') as HTMLButtonElement).click();
	expect(picks).toEqual(['hide']);
	(root.querySelector('.branch button.item') as HTMLButtonElement).click();
	await new Promise((resolve) => setTimeout(resolve, 20));
	(root.querySelector('.flyout button.item') as HTMLButtonElement).click();
	expect(picks).toEqual(['hide', 'other']);
	(root.querySelector('button.backdrop') as HTMLButtonElement).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
	expect(closes.length).toBeGreaterThan(0);
	menu.open = false;
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(root.querySelector('.panel')).toBeNull();
	menu.remove();
});

test('an open context menu is lifted out of a clipping panel', async () => {
	const clip = document.createElement('div');
	clip.style.cssText = 'width: 80px; height: 80px; overflow: hidden; backdrop-filter: blur(8px);';
	document.body.appendChild(clip);
	const menu = document.createElement('cad-context-menu');
	clip.appendChild(menu);
	await new Promise((resolve) => setTimeout(resolve, 40));
	menu.open = true;
	menu.x = 40;
	menu.y = 40;
	menu.items = [{ id: 'rename', label: 'Rename' }];
	await new Promise((resolve) => setTimeout(resolve, 20));
	const panel = menu.shadowRoot?.querySelector('.panel') as HTMLElement;
	expect(panel.getAttribute('popover')).toBe('manual');
	expect(menu.shadowRoot?.querySelector('button.backdrop')?.getAttribute('popover')).toBe('manual');
	clip.remove();
});

