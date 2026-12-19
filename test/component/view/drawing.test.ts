/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/view/drawing';
import { sample } from '../../fixtures/samplePart.ts';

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

test('the drawing view shows a face and saves the sheet', async () => {
	const drawing = await shown('cad-drawing');
	const closed: number[] = [];
	drawing.addEventListener('close', () => closed.push(1));
	const drawn = sample();
	const solid = drawn.bodies?.[0];
	if (solid) solid.mesh = { positions: [0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 0, 10, 0, 4, 0, 10, 4], indices: [0, 1, 2, 3, 4, 5, 0, 0, 0], groups: [] };
	drawn.bodies = [...(drawn.bodies || []), { id: 'empty', name: 'Empty', features: [], mesh: { positions: [], indices: [] }, placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } }];
	drawing.document = drawn;
	await paint();
	drawing.show('Top');
	await paint();
	drawing.exportOpen = true;
	await paint();
	await drawing.save('svg');
	await drawing.save('pdf');
	await drawing.save('dxf');
	await drawing.save('dwg');
	(drawing.shadowRoot?.querySelector('.foot button') as HTMLButtonElement).click();
	expect(closed).toEqual([1]);
	drawing.remove();
});

test('a long part name is shortened in the title block', async () => {
	const drawing = await shown('cad-drawing');
	const drawn = sample();
	drawn.name = 'VeryLongPartNameThatShouldOverflowTheTitleBlockBox';
	const solid = drawn.bodies?.[0];
	if (solid) solid.mesh = { positions: [0, 0, 0, 10, 0, 0, 0, 10, 0], indices: [0, 1, 2], groups: [] };
	drawing.document = drawn;
	await paint();
	const labels = [...(drawing.shadowRoot?.querySelectorAll('svg.sheet text') || [])].map((node) => node.textContent || '');
	expect(labels.some((label) => label.endsWith('...') && label.length < drawn.name.length)).toBe(true);
	expect(labels).not.toContain(drawn.name);
	drawing.remove();
});
