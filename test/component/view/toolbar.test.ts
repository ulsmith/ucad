/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/view/toolbar';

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

test('the toolbar reports the tool that was pressed', async () => {
	const bar = await shown('cad-toolbar');
	const tools: string[] = [];
	bar.addEventListener('sketch', () => tools.push('sketch'));
	bar.addEventListener('command', (event) => tools.push((event as CustomEvent).detail.command));
	bar.sketching = true;
	bar.measuring = true;
	bar.frequent = true;
	bar.guide = 'cube';
	await paint();
	const icon = bar.shadowRoot?.querySelector('button.icon') as HTMLButtonElement;
	icon?.click();
	expect(tools.length).toBeGreaterThan(0);
	bar.usage = { line: 5, cube: 2 };
	bar.orderedGroups();
	const sketchTool = { id: 'sketch', label: 'Start sketch', kind: 'sketch', tip: 'Start a sketch' };
	const measureTool = { id: 'measure', label: 'Measure', kind: 'measure', tip: 'Measure' };
	const lineTool = { id: 'line', label: 'Line', kind: 'tool', tip: 'Line' };
	const cubeTool = { id: 'cube', label: 'Cube', kind: 'command', tip: 'Cube' };
	expect(bar.look(sketchTool).label).toBe('Finish sketch');
	bar.sketching = false;
	expect(bar.look(lineTool).disabled).toBe(true);
	const coincident = { id: 'coincident', label: 'Coincident', kind: 'sketch-constraint', tip: 'Coincident. Click two points' };
	const flush = { id: 'flush', label: 'Flush', kind: 'solid-constraint', tip: 'Flush. Pick two solids. The first stays' };
	expect(bar.look(coincident).disabled).toBe(true);
	expect(bar.look(flush).disabled).toBe(false);
	bar.sketching = true;
	expect(bar.look(coincident).disabled).toBe(false);
	expect(bar.look(flush).disabled).toBe(true);
	bar.sketching = false;
	bar.assembly = true;
	expect(bar.look(flush).tip).toMatch(/Open a part first/);
	bar.assembly = false;
	bar.press(coincident);
	bar.press(flush);
	bar.press(sketchTool);
	bar.press(measureTool);
	bar.sketching = true;
	bar.tool = 'line';
	expect(bar.look(lineTool).active).toBe(true);
	bar.press(lineTool);
	bar.press(cubeTool);
	bar.toggleMore('Sketch', new MouseEvent('click', { cancelable: true }));
	bar.toggleMore('Sketch', new MouseEvent('click', { cancelable: true }));
	bar.closeMore();
	const groups = [...(bar.shadowRoot?.querySelectorAll('.group') || [])] as HTMLElement[];
	groups.forEach((group, index) => {
		group.getBoundingClientRect = () => ({ left: index * 100, right: index * 100 + 90, width: 90, top: 0, bottom: 24, height: 24, x: index * 100, y: 0, toJSON: () => ({}) }) as DOMRect;
	});
	icon.getBoundingClientRect = () => ({ left: 0, right: 18, width: 18, top: 0, bottom: 18, height: 18, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
	expect(bar.iconStep()?.icon).toBe(18);
	const label = groups[0]?.querySelector('button.name') as HTMLElement;
	label?.dispatchEvent(new PointerEvent('pointerdown', { button: 2, clientX: 10, pointerId: 5, bubbles: true }));
	label?.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 10, pointerId: 5, bubbles: true }));
	window.dispatchEvent(new PointerEvent('pointermove', { clientX: 12, pointerId: 5, bubbles: true }));
	window.dispatchEvent(new PointerEvent('pointermove', { clientX: 260, pointerId: 5, bubbles: true }));
	window.dispatchEvent(new PointerEvent('pointerup', { clientX: 260, pointerId: 5, bubbles: true }));
	expect(tools).toContain('sketch');
	bar.remove();
});

test('the toolbar hides sketch tools and the constraints that are not ready', async () => {
	const bar = await shown('cad-toolbar');
	const tool = (id: string) => bar.shadowRoot?.querySelector(`[data-tool="${id}"]`);
	expect(tool('sketch')).toBeTruthy();
	expect(tool('line')).toBeNull();
	expect(tool('coincident')).toBeNull();
	expect(tool('flush')).toBeTruthy();
	bar.sketching = true;
	await paint();
	expect(tool('line')).toBeTruthy();
	expect(tool('coincident')).toBeTruthy();
	expect(tool('flush')).toBeNull();
	bar.sketching = false;
	await paint();
	expect(tool('line')).toBeNull();
	expect(tool('coincident')).toBeNull();
	expect(tool('flush')).toBeTruthy();
	expect(bar.shadowRoot?.querySelector('[data-group="Solids"]')).toBeTruthy();
	bar.sketching = true;
	await paint();
	expect(bar.shadowRoot?.querySelector('[data-group="Solids"]')).toBeNull();
	expect(bar.shadowRoot?.querySelector('[data-group="Modify"]')).toBeNull();
	expect(bar.shadowRoot?.querySelector('[data-group="Sketch"]')).toBeTruthy();
	bar.sketching = false;
	bar.assembly = true;
	await paint();
	expect(bar.shadowRoot?.querySelector('[data-group="Sketch"]')).toBeNull();
	expect(bar.shadowRoot?.querySelector('[data-group="Solids"]')).toBeNull();
	expect(bar.shadowRoot?.querySelector('[data-group="Constraints"]')).toBeTruthy();
	bar.remove();
});

test('the merge icon is a joined outline, unlike diff', async () => {
	const bar = await shown('cad-toolbar');
	const merge = bar.shadowRoot?.querySelector('[data-tool="merge"] path')?.getAttribute('d') || '';
	const diff = bar.shadowRoot?.querySelector('[data-tool="diff"] path')?.getAttribute('d') || '';
	expect(merge).toBe('M3 4.5h10.5V9H21v10.5H10.5V15H3z');
	expect(diff).toContain('M2 3h13v13H2z');
	expect(merge).not.toBe(diff);
	const sketchGroup = bar.shadowRoot?.querySelector('[data-group="Sketch"] button.name path')?.getAttribute('d') || '';
	const modifyGroup = bar.shadowRoot?.querySelector('[data-group="Modify"] button.name path')?.getAttribute('d') || '';
	expect(sketchGroup).toBe('M6 17l1-4 9-9 3 3-9 9z');
	expect(bar.shadowRoot?.querySelector('[data-group="Sketch"] button.name')?.innerHTML || '').not.toContain('M3.5 20.5h17');
	expect(modifyGroup).toBe('M5 19V10.5A5.5 5.5 0 0 1 10.5 5H19v14H5z');
	expect(modifyGroup).not.toBe(bar.shadowRoot?.querySelector('[data-group="Solids"] button.name path')?.getAttribute('d') || '');
	expect(bar.shadowRoot?.querySelector('[data-group="Compound"] button.name rect')).toBeTruthy();
	expect(bar.shadowRoot?.querySelector('[data-group="Tools"] button.name path')?.getAttribute('d') || '').toBe('M15.2 4.6a3.8 3.8 0 0 0-3.4 5.5L5.2 16.7 7.3 18.8l6.6-6.6a3.8 3.8 0 0 0 5.5-3.4l-2.3 2.3-2.4-2.4z');
	expect(bar.shadowRoot?.querySelector('style')?.textContent || '').toContain('.group button.name { display: grid; place-items: center; box-sizing: border-box; width: 32px; height: 32px; padding: 0; background: transparent; color: var(--cad-muted); border: 1px solid var(--cad-border);');
	bar.remove();
});

test('a narrow toolbar folds each group to its icon and scrolls', async () => {
	const bar = await shown('cad-toolbar');
	Object.defineProperty(bar, 'clientWidth', { configurable: true, value: 280 });
	bar.fit();
	await paint();
	expect(bar.sharedCount()).toBe(0);
	const sketch = bar.shadowRoot?.querySelector('[data-group="Sketch"]') as HTMLElement;
	expect(sketch?.querySelectorAll('button[data-tool]').length).toBe(0);
	expect(sketch?.querySelector('button[aria-label="More Sketch"]')).toBeTruthy();
	expect(sketch?.querySelector('button.name')?.getAttribute('aria-label')).toContain('Sketch');
	expect(sketch?.textContent?.trim()).toBe('');
	expect(bar.shadowRoot?.querySelector('style')?.textContent).toContain('overflow-x: auto');
	const more = bar.shadowRoot?.querySelector('button[aria-label="More Sketch"]') as HTMLButtonElement;
	more?.click();
	await paint();
	const popup = bar.shadowRoot?.querySelector('.popup') as HTMLElement;
	expect(popup).toBeTruthy();
	expect(getComputedStyle(popup).position === 'fixed' || (bar.shadowRoot?.querySelector('style')?.textContent || '').includes('position: fixed')).toBe(true);
	bar.dispatchEvent(new Event('scroll'));
	await paint();
	expect(bar.shadowRoot?.querySelector('.popup')).toBeNull();
	bar.remove();
});

test('a short side-parked toolbar folds each group to its icon', async () => {
	const bar = await shown('cad-toolbar');
	Object.defineProperty(bar, 'clientHeight', { configurable: true, value: 220 });
	bar.classList.add('park-right');
	bar.fit();
	await paint();
	expect(bar.sharedCount()).toBe(0);
	const sketch = bar.shadowRoot?.querySelector('[data-group="Sketch"]') as HTMLElement;
	expect(sketch?.querySelectorAll('button[data-tool]').length).toBe(0);
	expect(sketch?.querySelector('button[aria-label="More Sketch"]')).toBeTruthy();
	expect(bar.shadowRoot?.querySelector('style')?.textContent).toContain(':host(.park-right)');
	expect(bar.shadowRoot?.querySelector('style')?.textContent).toContain('overflow-y: auto');
	expect(bar.shadowRoot?.querySelector('style')?.textContent).toContain(':host(.menu-open)');
	expect(bar.shadowRoot?.querySelector('style')?.textContent).toContain(':host(.park-right.wrap)');
	expect(bar.shadowRoot?.querySelector('style')?.textContent).toContain('padding: 4px 6px');
	expect(bar.shadowRoot?.querySelector('style')?.textContent).toContain('padding: 4px');
	expect(bar.shadowRoot?.querySelector('style')?.textContent).toContain(':host(.park-left) button[aria-label^="More "] svg { transform: rotate(-90deg); }');
	expect(bar.shadowRoot?.querySelector('style')?.textContent).toContain(':host(.park-right) button[aria-label^="More "] svg { transform: rotate(90deg); }');
	bar.remove();
});

test('a tall side-parked toolbar keeps every tool', async () => {
	const bar = await shown('cad-toolbar');
	Object.defineProperty(bar, 'clientHeight', { configurable: true, value: 2400 });
	bar.classList.add('park-left');
	bar.fit();
	await paint();
	expect(bar.sharedCount()).toBeGreaterThan(0);
	expect(bar.shadowRoot?.querySelector('[data-group="Modify"] button[aria-label="More Modify"]')).toBeNull();
	bar.remove();
});

test('a side toolbar grows again when a fold left spare height', async () => {
	const bar = await shown('cad-toolbar') as HTMLElement & { fit: () => void; sharedCount: () => number; usedHeight: () => number; fitCeiling: number; fitWidth: number; caps: number[]; capKey: string };
	bar.classList.add('park-left');
	Object.defineProperty(bar, 'clientHeight', { configurable: true, value: 800 });
	const measure = (height: number) => {
		[...(bar.shadowRoot?.querySelectorAll('.group') || [])].forEach((group) => {
			(group as HTMLElement).getBoundingClientRect = () => ({ left: 0, right: 40, width: 40, top: 0, bottom: height, height, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
			const icon = group.querySelector('button.icon') as HTMLElement | null;
			if (icon) icon.getBoundingClientRect = () => ({ left: 0, right: 32, width: 32, top: 0, bottom: 32, height: 32, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
		});
	};
	bar.caps = bar.orderedGroups().map(() => 0);
	bar.capKey = '';
	bar.fitCeiling = 0;
	bar.fitWidth = 800;
	bar.updateTemplate();
	await paint();
	measure(70);
	expect(bar.usedHeight()).toBeGreaterThan(0);
	expect(bar.usedHeight()).toBeLessThan(800);
	bar.fit();
	await paint();
	expect(bar.sharedCount()).toBeGreaterThan(0);
	bar.remove();
});

test('a sideways swipe leaves the groups, and a one second hold moves one', async () => {
	const bar = await shown('cad-toolbar');
	const orders: string[][] = [];
	bar.addEventListener('arrange', (event) => orders.push([...(event as CustomEvent).detail.order]));
	const groups = [...(bar.shadowRoot?.querySelectorAll('.group') || [])] as HTMLElement[];
	groups.forEach((group, index) => {
		group.getBoundingClientRect = () => ({ left: index * 120, right: index * 120 + 100, width: 100, top: 8, bottom: 40, height: 32, x: index * 120, y: 8, toJSON: () => ({}) }) as DOMRect;
	});
	const label = groups[0]?.querySelector('button.name') as HTMLElement;
	expect(bar.shadowRoot?.querySelector('style')?.textContent).toContain('touch-action: none');
	expect(bar.shadowRoot?.querySelector('style')?.textContent).toContain(':host(.float.dim)');
	expect(bar.shadowRoot?.querySelector('style')?.textContent).toContain('backdrop-filter: var(--cad-panel-blur, blur(14px))');
	const before = (bar.groupOrder() as string[]).join();
	let scrolled = 0;
	Object.defineProperty(bar, 'scrollLeft', { configurable: true, get: () => scrolled, set: (value: number) => { scrolled = value; } });
	label.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 80, clientY: 20, pointerId: 7, bubbles: true }));
	window.dispatchEvent(new PointerEvent('pointermove', { clientX: 20, clientY: 20, pointerId: 7, bubbles: true }));
	expect(bar.scrollLeft).toBe(60);
	window.dispatchEvent(new PointerEvent('pointerup', { clientX: 20, clientY: 20, pointerId: 7, bubbles: true }));
	expect((bar.groupOrder() as string[]).join()).toBe(before);
	expect(orders).toEqual([]);
	expect(bar.shadowRoot?.querySelector('.group.ghost')).toBeNull();

	label.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 20, clientY: 20, pointerId: 8, bubbles: true }));
	await new Promise((resolve) => setTimeout(resolve, 1100));
	expect(groups[0].classList.contains('ghost')).toBe(true);
	expect(groups[0].style.position).toBe('fixed');
	window.dispatchEvent(new PointerEvent('pointermove', { clientX: 400, clientY: 20, pointerId: 8, bubbles: true }));
	expect(groups[3].style.marginLeft).not.toBe('');
	window.dispatchEvent(new PointerEvent('pointerup', { clientX: 400, clientY: 20, pointerId: 8, bubbles: true }));
	expect(orders).toEqual([['Solids', 'Constraints', 'Sketch', 'Modify', 'Compound', 'Tools']]);
	expect(bar.shadowRoot?.querySelector('.group.ghost')).toBeNull();
	bar.remove();
});

test('a measured toolbar grows and shrinks the icons that fit', async () => {
	const bar = await shown('cad-toolbar') as HTMLElement & { sketching: boolean; fit: () => void; sharedCount: () => number; usedWidth: () => number };
	bar.sketching = true;
	await paint();
	const measure = () => {
		[...(bar.shadowRoot?.querySelectorAll('.group') || [])].forEach((group) => {
			(group as HTMLElement).getBoundingClientRect = () => ({ left: 0, right: 220, width: 220, top: 0, bottom: 32, height: 32, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
			const icon = group.querySelector('button.icon') as HTMLElement | null;
			if (icon) icon.getBoundingClientRect = () => ({ left: 0, right: 32, width: 32, top: 0, bottom: 32, height: 32, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
		});
	};
	measure();
	Object.defineProperty(bar, 'clientWidth', { configurable: true, value: 360 });
	bar.fit();
	await paint();
	measure();
	Object.defineProperty(bar, 'clientWidth', { configurable: true, value: 900 });
	bar.fit();
	await paint();
	measure();
	expect(bar.usedWidth()).toBeGreaterThan(0);
	const label = bar.shadowRoot?.querySelector('button.name') as HTMLElement;
	label.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 20, clientY: 20, pointerId: 9, bubbles: true }));
	window.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, cancelable: true }));
	window.dispatchEvent(new PointerEvent('pointerup', { clientX: 20, clientY: 20, pointerId: 9, bubbles: true }));
	bar.remove();
});
