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
	expect(panel.shadowRoot?.textContent).toMatch(/Angle/);
	panel.selected = 'sketch-1:line-1';
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/Line|line/);
	const sketch = document.features.find((feature) => feature.id === 'sketch-1');
	if (sketch) sketch.constraints = [{ id: 'c-line', type: 'horizontal', line: 'line-1-e0' }, { id: 'c-both', type: 'parallel', a: 'line-1-e0', b: 'line-2-e0' }];
	(panel as HTMLElement & { updateTemplate: () => void }).updateTemplate();
	await paint();
	expect(panel.shadowRoot?.querySelector('.tally')?.textContent).toBe('2');
	expect(panel.shadowRoot?.querySelector('button.fold .tally')).toBeNull();
	expect([...(panel.shadowRoot?.querySelectorAll('cad-help') || [])].some((help) => (help as HTMLElement & { subject?: string }).subject === 'Constraints')).toBe(true);
	expect(panel.shadowRoot?.textContent).not.toMatch(/Horizontal/);
	(panel.shadowRoot?.querySelector('button.fold') as HTMLButtonElement | null)?.click();
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/Horizontal/);
	expect(panel.shadowRoot?.textContent).toMatch(/Parallel/);
	const held: { ids?: string[] }[] = [];
	const chosen: { id?: string }[] = [];
	panel.addEventListener('hold', (event) => held.push((event as CustomEvent).detail));
	panel.addEventListener('select', (event) => chosen.push((event as CustomEvent).detail));
	[...(panel.shadowRoot?.querySelectorAll('.held-row button.name') || [])].find((button) => button.textContent === 'Parallel')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
	expect(held[0]).toEqual({ ids: ['sketch-1:line-1', 'sketch-1:line-2'] });
	expect(chosen).toEqual([]);
	const dropped: { sketch?: string; id?: string }[] = [];
	panel.addEventListener('drop', (event) => dropped.push((event as CustomEvent).detail));
	[...(panel.shadowRoot?.querySelectorAll('.held-row button') || [])].find((button) => button.textContent === 'Remove')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
	expect(dropped[0]).toEqual({ sketch: 'sketch-1', id: 'c-line' });
	panel.selected = 'sketch-1';
	await paint();
	held.length = 0;
	chosen.length = 0;
	[...(panel.shadowRoot?.querySelectorAll('.held-row button.name') || [])].find((button) => button.textContent === 'Parallel')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
	expect(held[0]).toEqual({ ids: ['sketch-1:line-1', 'sketch-1:line-2'] });
	expect(chosen).toEqual([]);
	expect(panel.shadowRoot?.textContent).toMatch(/Sketch/);
	document.constraints = [{ id: 'tie-1', type: 'offset', a: cube?.id || 'cube-1', b: 'cube-2', axis: 'x', value: 'tie-1.gap' }];
	document.parameters['tie-1.gap'] = 4;
	panel.document = { ...document };
	panel.selected = cube?.id || '';
	await paint();
	expect([...(panel.shadowRoot?.querySelectorAll('cad-field') || [])].map((field) => (field as HTMLElement & { label?: string }).label)).toContain('Gap');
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
	panel.chooseEdgeMode('fillet-1', 'e1', 'edge');
	panel.flipEdge('chamfer-1', 'e1', 'side', true);
	if (fillet && 'edges' in fillet && fillet.edges?.[0]) {
		fillet.edges[0].mode = 'edge';
		fillet.edges[0].amount2 = 'fillet-1.e1.b';
		document.parameters['fillet-1.e1.b'] = 2;
	}
	panel.selected = 'fillet-1';
	panel.document = document;
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/Start|End|Uniform|Edge|Flip/);
	expect(panel.shadowRoot?.querySelector('button.trash')).toBeTruthy();
	const chamfer = document.features.find((feature) => feature.id === 'chamfer-1');
	if (chamfer && chamfer.type === 'chamfer') {
		chamfer.edges = [
			{ id: 'e1', at: [0, 0, 20], along: [1, 0, 0], amount: 'chamfer-1.e1' },
			{ id: 'e2', at: [0, 0, 20], along: [0, 1, 0], amount: 'chamfer-1.e2', mode: 'side', amount2: 'chamfer-1.e2.b' },
		];
		document.parameters['chamfer-1.e1'] = 2;
		document.parameters['chamfer-1.e2'] = 2;
		document.parameters['chamfer-1.e2.b'] = 6;
	}
	panel.selected = 'chamfer-1';
	panel.document = { ...document };
	await paint();
	const labels = [...(panel.shadowRoot?.querySelectorAll('cad-field') || [])].map((field) => (field as HTMLElement & { label?: string }).label);
	expect(labels).toEqual(expect.arrayContaining(['Distance 1', 'Distance 2A', 'Distance 2B']));
	expect(panel.shadowRoot?.textContent).toMatch(/Flip/);
	expect(names).toContain('thread-1.form');
	const cubes = document.features.filter((feature) => feature.type === 'cube').map((feature) => feature.id);
	panel.picked = cubes;
	panel.live = 'Width is 20';
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/selected/);
	panel.remove();
});
