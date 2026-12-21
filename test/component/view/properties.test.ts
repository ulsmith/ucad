/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { sample } from '../../fixtures/samplePart.ts';
import '@/component/view/properties';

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

test('properties show the selected solid, a thread, and a hinge', async () => {
	const document = sample();
	const panel = await shown('cad-properties');
	const names: string[] = [];
	panel.addEventListener('parameter', (event) => names.push((event as CustomEvent).detail.name));
	panel.addEventListener('hinge', () => names.push('hinge'));
	panel.addEventListener('colour', () => names.push('colour'));
	panel.document = document;
	const cube = document.features.find((feature) => feature.type === 'cube');
	panel.selected = cube?.id || '';
	panel.picked = [cube?.id || ''];
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/Width|Cube|Block/);
	for (const id of ['fillet-1', 'thread-1', 'slice-1', 'shell-1', 'sheet-1', 'extrude-1', 'import-1', 'step-1', 'chamfer-1', 'cone-1', 'cylinder-1', 'sphere-1', 'tube-1', 'torus-1', 'prism-1', 'pyramid-1', 'flat-1', 'hole-1', 'cut-1', 'merge-1', 'loft-1', 'sketch-1', 'sketch-2']) {
		panel.selected = id;
		await paint();
	}
	panel.selected = 'cylinder-1';
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/Oval/);
	panel.selected = 'sketch-1';
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/Constraints/);
	panel.selected = 'sketch-1#c-1';
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/Angle/);
	(panel.shadowRoot?.querySelector('button') as HTMLButtonElement | null)?.click();
	panel.selected = 'sketch-1:line-1';
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/Line|line/);
	panel.selected = document.bodies?.[0]?.id || '';
	await paint();
	(panel.shadowRoot?.querySelector('button') as HTMLButtonElement | null)?.click();
	panel.selected = 'inst-1';
	await paint();
	panel.selected = 'joint-1';
	panel.playSeconds = 2;
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/Hinge|Angle|hinge/i);
	panel.locked = 'Open this part in its own tab to change it.';
	await paint();
	expect(panel.shadowRoot?.textContent).toContain('Open this part');
	panel.locked = '';
	panel.owner = true;
	panel.people = [{ email: 'ada@example.com', name: 'Ada' }];
	panel.selected = '';
	const fillet = document.features.find((feature) => feature.id === 'fillet-1');
	const thread = document.features.find((feature) => feature.id === 'thread-1');
	panel.chooseSize(thread, 'metric:M5');
	panel.chooseSize(thread, 'missing');
	panel.chooseThread(thread, 2);
	panel.chooseHand('thread-1', -1);
	panel.markEdges(['e1']);
	panel.toggleEdge('e1', false);
	panel.addEdge(fillet);
	panel.removeEdge('fillet-1', 'e1');
	panel.dropTrim('fillet-1');
	expect(names).toContain('thread-1.form');
	const cubes = document.features.filter((feature) => feature.type === 'cube').map((feature) => feature.id);
	panel.picked = cubes;
	panel.live = 'Width is 20';
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/selected/);
	panel.remove();
});
