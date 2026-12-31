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
	panel.openPose = ['pivot'];
	await paint();
	const toggled: string[] = [];
	panel.addEventListener('showpivot', () => toggled.push('pivot'));
	(panel.shadowRoot?.querySelector('label.check input') as HTMLInputElement | null)?.dispatchEvent(new Event('change', { bubbles: true }));
	expect(panel.shadowRoot?.textContent).toMatch(/Show pivot/);
	expect(toggled).toEqual(['pivot']);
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

test('properties show a constraint, a tie, a rigid joint, and shared cube sizes', async () => {
	const document = sample();
	const panel = await shown('cad-properties') as HTMLElement & {
		document: unknown;
		selected: string;
		picked: string[];
		edgeMarks: string[];
		chooseOval: (feature: unknown, on: boolean) => void;
		updateTemplate: () => void;
	};
	const shared: { names?: string[] }[] = [];
	const hinges: { play?: boolean; clear?: boolean }[] = [];
	const parameters: string[] = [];
	panel.addEventListener('shared', (event) => shared.push((event as CustomEvent).detail));
	panel.addEventListener('hinge', (event) => hinges.push((event as CustomEvent).detail));
	panel.addEventListener('parameter', (event) => parameters.push((event as CustomEvent).detail.name));
	panel.document = document;
	panel.selected = 'sketch-1#c-1';
	panel.picked = ['sketch-1#c-1'];
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/Angle/);
	document.constraints = [{ id: 'tie-1', type: 'lock', a: 'cube-1' }];
	panel.document = { ...document };
	panel.selected = 'tie-1';
	panel.picked = ['tie-1'];
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/Lock position|Holds/);
	document.joints = [{ id: 'joint-2', a: 'inst-1', b: 'inst-2' }];
	panel.document = { ...document };
	panel.selected = 'joint-2';
	panel.picked = ['joint-2'];
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/Holds/);
	[...(panel.shadowRoot?.querySelectorAll('button') || [])].find((button) => button.textContent === 'Hinge')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
	expect(hinges[0]?.play).toBe(true);
	panel.selected = 'cube-1';
	panel.picked = ['cube-1', 'cube-2'];
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/2 selected/);
	const width = [...(panel.shadowRoot?.querySelectorAll('cad-field') || [])].find((field) => (field as HTMLElement & { label?: string }).label === 'Width') as HTMLElement & { value?: string };
	width?.dispatchEvent(new CustomEvent('field', { detail: { value: '18' }, bubbles: true }));
	expect(shared[0]?.names?.length).toBeGreaterThan(0);
	panel.picked = ['cube-1'];
	panel.selected = 'cube-1';
	await paint();
	(panel.shadowRoot?.querySelector('button.fold') as HTMLButtonElement | null)?.click();
	await paint();
	panel.selected = 'fillet-1';
	panel.edgeMarks = ['e1', 'gone'];
	panel.document = { ...document };
	await paint();
	expect(panel.edgeMarks).toEqual(['e1']);
	const tube = document.features.find((feature) => feature.id === 'tube-1');
	panel.chooseOval(tube, true);
	expect(parameters).toEqual(expect.arrayContaining(['tube-1.oval', 'tube-1.radiusY', 'tube-1.innerY']));
	panel.remove();
});

test('properties share thread sizes, body colour, hinge play, and sketch pose', async () => {
	const document = sample();
	document.features.push({ id: 'thread-2', type: 'thread', name: 'Thread 2', radius: 'thread-2.radius', pitch: 'thread-2.pitch' });
	document.parameters['thread-2.radius'] = 5;
	document.parameters['thread-2.pitch'] = 1;
	document.parameters['thread-2.form'] = 0;
	document.parameters['thread-2.hand'] = 1;
	document.parameters['thread-2.starts'] = 1;
	const panel = await shown('cad-properties') as HTMLElement & { document: unknown; selected: string; picked: string[]; edgeMarks: string[] };
	const hinges: { play?: boolean; clear?: boolean; angle?: number }[] = [];
	const colours: string[] = [];
	const grids: string[] = [];
	const parameters: string[] = [];
	panel.addEventListener('hinge', (event) => hinges.push((event as CustomEvent).detail));
	panel.addEventListener('colour', (event) => colours.push((event as CustomEvent).detail.id));
	panel.addEventListener('grids', (event) => grids.push((event as CustomEvent).detail.plane));
	panel.addEventListener('parameter', (event) => parameters.push((event as CustomEvent).detail.name));
	panel.addEventListener('parameters', (event) => parameters.push(...((event as CustomEvent).detail.names || [])));
	document.features = [...document.features, { id: 'thread-2', type: 'thread', name: 'Thread 2', radius: 'thread-2.radius', pitch: 'thread-2.pitch' }];
	document.parameters = { ...document.parameters, 'thread-2.radius': 5, 'thread-2.pitch': 1, 'thread-2.form': 0, 'thread-2.hand': 1, 'thread-2.starts': 1 };
	panel.document = document;
	panel.selected = 'thread-1';
	panel.picked = ['thread-1', 'thread-2'];
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/Profile|Hand|Size/);
	const profile = [...(panel.shadowRoot?.querySelectorAll('cad-select') || [])].find((item) => (item as HTMLElement & { label?: string }).label === 'Thread profile');
	profile?.dispatchEvent(new CustomEvent('pick', { detail: { value: '1' }, bubbles: true }));
	const bodies = (document.bodies || []).map((body) => body.id);
	panel.selected = bodies[0] || 'body-1';
	panel.picked = bodies.length > 1 ? bodies : [bodies[0] || 'body-1', 'body-2'];
	if (bodies.length < 2) document.bodies = [...(document.bodies || []), { id: 'body-2', features: [], placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } }];
	panel.document = { ...document };
	panel.picked = (document.bodies || []).map((body) => body.id);
	panel.selected = panel.picked[0];
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/Colour|Workspace grids|selected/);
	panel.selected = 'joint-1';
	panel.picked = ['joint-1'];
	await paint();
	[...(panel.shadowRoot?.querySelectorAll('button') || [])].find((button) => button.textContent === 'Play')?.click();
	[...(panel.shadowRoot?.querySelectorAll('button') || [])].find((button) => button.textContent === 'Rigid joint')?.click();
	expect(hinges.some((item) => item.play)).toBe(true);
	expect(hinges.some((item) => item.clear)).toBe(true);
	panel.selected = 'sketch-1';
	panel.picked = ['sketch-1'];
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/Position|X|Sketch/);
	panel.selected = 'fillet-1';
	panel.picked = ['fillet-1'];
	panel.edgeMarks = ['e1'];
	await paint();
	const all = panel.shadowRoot?.querySelector('input[aria-label="Select every edge"]') as HTMLInputElement | null;
	if (all) {
		all.checked = true;
		all.dispatchEvent(new Event('change', { bubbles: true }));
	}
	const marked = [...(panel.shadowRoot?.querySelectorAll('cad-field') || [])].find((field) => (field as HTMLElement & { label?: string }).label === 'Selected') as HTMLElement | undefined;
	marked?.dispatchEvent(new CustomEvent('field', { detail: { value: '2' }, bubbles: true }));
	panel.selected = 'joint-1';
	await paint();
	(panel.shadowRoot?.querySelector('cad-field') as HTMLElement | null)?.dispatchEvent(new CustomEvent('field', { detail: { value: '45' }, bubbles: true }));
	expect(colours.length + grids.length + parameters.length + hinges.length).toBeGreaterThan(0);
	panel.remove();
});

test('properties edit plate sizes, custom colour, play time, and a fastened part', async () => {
	const { createPlate } = await import('@/kernel/Plate');
	const plate = createPlate('plate-1', 'Plate');
	const panel = await shown('cad-properties') as HTMLElement & { document: unknown; selected: string; picked: string[]; live: string; playSeconds: number };
	const parameters: string[] = [];
	const colours: string[] = [];
	panel.addEventListener('parameter', (event) => parameters.push((event as CustomEvent).detail.name));
	panel.addEventListener('colour', (event) => colours.push((event as CustomEvent).detail.colour));
	panel.document = plate;
	panel.selected = '';
	panel.picked = [];
	panel.live = 'Ada is here';
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/Parameters|Live|Ada/);
	(panel.shadowRoot?.querySelector('cad-field') as HTMLElement | null)?.dispatchEvent(new CustomEvent('field', { detail: { name: 'width', value: '90' }, bubbles: true }));
	const document = sample();
	document.joints = [
		...(document.joints || []),
		{ id: 'joint-2', a: 'inst-1', b: 'inst-2' },
	];
	panel.document = document;
	panel.selected = document.bodies?.[0]?.id || 'body-1';
	panel.picked = [panel.selected];
	await paint();
	const swatch = panel.shadowRoot?.querySelector('button[aria-label]') as HTMLButtonElement | null;
	swatch?.click();
	const custom = panel.shadowRoot?.querySelector('input[aria-label="Custom colour"]') as HTMLInputElement | null;
	if (custom) {
		custom.value = '#abcdef';
		custom.dispatchEvent(new Event('change', { bubbles: true }));
	}
	panel.selected = 'joint-1';
	panel.picked = ['joint-1'];
	await paint();
	const speed = [...(panel.shadowRoot?.querySelectorAll('cad-field') || [])].find((field) => (field as HTMLElement & { name?: string }).name === 'hinge-speed') as HTMLElement | undefined;
	speed?.dispatchEvent(new CustomEvent('field', { detail: { value: '4' }, bubbles: true }));
	panel.selected = 'slice-1';
	panel.picked = ['slice-1'];
	await paint();
	(panel.shadowRoot?.querySelector('cad-select') as HTMLElement | null)?.dispatchEvent(new CustomEvent('pick', { detail: { value: '0' }, bubbles: true }));
	panel.selected = 'cone-1';
	panel.picked = ['cone-1'];
	await paint();
	(panel.shadowRoot?.querySelector('input[type="checkbox"]') as HTMLInputElement | null)?.click();
	panel.selected = 'inst-1';
	panel.picked = ['inst-1'];
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/Fastened|swings|Bracket|Part/);
	panel.document = { ...document, kind: 'assembly' };
	panel.selected = 'inst-1';
	panel.picked = ['inst-1'];
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/Workspace grids/);
	panel.selected = '';
	panel.picked = [];
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/Workspace grids/);
	panel.picked = ['inst-1', 'inst-2'];
	panel.selected = 'inst-1';
	await paint();
	expect(panel.shadowRoot?.textContent).toMatch(/Workspace grids/);
	panel.selected = 'sketch-1';
	panel.picked = ['sketch-1', 'sketch-2'];
	await paint();
	expect(parameters.length + colours.length).toBeGreaterThan(0);
	panel.remove();
});
