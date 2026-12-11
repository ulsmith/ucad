/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/common/menu';

/** Attach a control and wait until its shadow markup has been drawn. */
async function shown(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

test('a menu title toggles, and a submenu opens to the side', async () => {
	const menu = await shown('cad-menu');
	menu.label = 'File';
	const toggles: number[] = [];
	menu.addEventListener('toggle', () => toggles.push(1));
	(menu.shadowRoot?.querySelector('button.bar') as HTMLButtonElement).click();
	expect(toggles).toEqual([1]);
	menu.open = true;
	const sub = document.createElement('cad-submenu');
	sub.label = 'New';
	menu.append(sub);
	await new Promise((resolve) => setTimeout(resolve, 20));
	(sub.shadowRoot?.querySelector('button.item') as HTMLButtonElement).dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
	expect(sub.shadowRoot?.querySelector('.fly')?.classList.contains('open')).toBe(true);
	(sub.shadowRoot?.querySelector('button.item') as HTMLButtonElement).dispatchEvent(new MouseEvent('mouseleave', { bubbles: true, clientX: -10, clientY: -10 }));
	expect(sub.shadowRoot?.querySelector('.fly')?.classList.contains('open')).toBe(false);
	sub.disabled = true;
	sub.reason = 'Open a part first';
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect((sub.shadowRoot?.querySelector('button.item') as HTMLButtonElement).disabled).toBe(true);
	sub.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
	sub.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }));
	menu.remove();
});

