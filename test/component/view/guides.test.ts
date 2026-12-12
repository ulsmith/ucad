/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { guideList, guidePart } from '@/help/catalog';
import '@/component/view/guides';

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

test('the guide panel searches, turns a page, and opens a part', async () => {
	const guides = await shown('cad-guides');
	const opened: string[] = [];
	guides.addEventListener('open', (event) => opened.push((event as CustomEvent).detail.id));
	guides.addEventListener('tour', (event) => opened.push((event as CustomEvent).detail.tour));
	guides.query = 'sketch';
	guides.guideId = '';
	await paint();
	const search = guides.shadowRoot?.querySelector('input') as HTMLInputElement | null;
	if (search) {
		search.value = 'cube';
		search.dispatchEvent(new Event('input', { bubbles: true }));
	}
	expect(guideList.some((guide) => guide.id === 'cube')).toBe(true);
	expect(guideList.some((guide) => guide.id === 'touch')).toBe(true);
	expect(guidePart('box')?.name).toBe('Box');
	expect(guidePart('missing')).toBeNull();
	guides.choose('start', 0);
	guides.setTour('playing');
	guides.turn(1);
	guides.turnList(1);
	guides.onSearchKey(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }), [{ guide: { id: 'cube', title: 'Cube', pages: [] }, page: 0 }]);
	guides.onSearchKey(new KeyboardEvent('keydown', { key: 'Escape' }), []);
	guides.query = '';
	guides.guideId = 'constraints';
	guides.page = 1;
	guides.step = 0;
	guides.tour = 'playing';
	await paint();
	expect(guides.shadowRoot?.textContent).toMatch(/Horizontal|Coincident/);
	for (const button of guides.shadowRoot?.querySelectorAll('.transport button, .pager button') || []) (button as HTMLButtonElement).click();
	guides.tour = 'stopped';
	guides.page = 0;
	await paint();
	guides.guideId = 'box';
	await paint();
	(guides.shadowRoot?.querySelector('button.open') as HTMLButtonElement).click();
	expect(guides.shadowRoot?.textContent).toMatch(/Box/);
	guides.guideId = '';
	guides.query = '';
	guides.pageSize = 2;
	await paint();
	(guides.shadowRoot?.querySelector('.pager button:last-child') as HTMLButtonElement | null)?.click();
	const body = guides.shadowRoot?.querySelector('.body') as HTMLElement;
	Object.defineProperty(body, 'clientHeight', { configurable: true, value: 240 });
	const box = (bottom: number, height: number) => ({ left: 0, top: bottom - height, right: 80, bottom, width: 80, height, x: 0, y: bottom - height, toJSON: () => ({}) }) as DOMRect;
	body.getBoundingClientRect = () => box(200, 240);
	guides.getBoundingClientRect = () => box(220, 260);
	for (const button of body.querySelectorAll('button')) button.getBoundingClientRect = () => box(40, 28);
	guides.fitPage();
	for (const button of body.querySelectorAll('button')) button.getBoundingClientRect = () => box(400, 28);
	guides.fitPage();
	guides.disconnected();
	guides.back();
	expect(opened).toContain('cube');
	guides.remove();
});
