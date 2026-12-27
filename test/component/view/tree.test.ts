/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import type { Body, Feature, Instance, Joint } from '@/types/document';
import '@/component/view/tree';
import { sample } from '../../fixtures/samplePart.ts';

type Item = { id: string; label?: string; disabled?: boolean };
type Seat = { feature: string; before: string; ids: string[] };
type Tree = HTMLElement & {
	features: Feature[];
	bodies: Body[];
	folders: { id: string; name: string }[];
	instances: Instance[];
	joints: Joint[];
	ties: { id: string; type: string; a: string; b?: string }[];
	sources: Record<string, number>;
	picked: string[];
	clip: string;
	assembly: boolean;
	folded: string[];
	muted: string[];
	rollback: string;
	concealed: string[];
	menu: { kind: string; id: string } | null;
	seat: Seat | null;
	dragMoved: boolean;
	editing: string;
	menuItems: () => Item[];
	openMenu: (event: MouseEvent, kind: string, id: string) => void;
	act: (action: string) => void;
	featureAt: (id: string) => Feature | undefined;
	foldersAt: (id: string) => { id: string; name: string }[];
	choose: (id: string, event?: MouseEvent) => void;
	commitName: (event: FocusEvent) => void;
	shutMenu: () => void;
	updateTemplate: () => void;
};

const place = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
const realRect = HTMLElement.prototype.getBoundingClientRect;
const tops = new Map<string, number>();

/** Wait until a redraw has landed. */
async function paint() {
	await new Promise((resolve) => setTimeout(resolve, 30));
}

/** A feature row with a name. */
function feature(id: string, type: string, extra: Partial<Feature> = {}): Feature {
	return { id, type, name: extra.name || id, ...extra };
}

/** A body row. */
function body(id: string, name: string, features: string[], colour?: string): Body {
	return { id, name, features, placement: place, colour };
}

/** One inserted part. */
function instance(id: string, name: string, source: string, extra: Partial<Instance> = {}): Instance {
	return { id, name, source, version: 1, placement: place, bodies: [], ...extra };
}

/** The part, its bodies, and four inserted parts. */
function model() {
	const sketch: Feature = feature('sketch-1', 'sketch', {
		name: 'Profile',
		items: [
			{ id: 'circle-1', kind: 'circle', name: 'Ring' },
			{ id: 'rect-1', kind: 'rectangle', name: 'Plate' },
			{ id: 'line-1', kind: 'line', name: 'Edge' },
			{ id: 'combo-1', kind: 'merge', name: 'Joined', target: 'circle-1', tools: ['rect-1'] },
		],
	});
	const features: Feature[] = [
		sketch,
		feature('cube-1', 'cube', { name: 'Block', folder: 'folder-1' }),
		feature('cube-2', 'cube', { name: 'Peg', folder: 'folder-1' }),
		feature('merge-1', 'merge', { name: 'Join', tools: ['cube-1', 'cube-2'], folder: 'folder-1' }),
		feature('cube-4', 'cube', { name: 'Cap', folder: 'folder-1' }),
		feature('cube-3', 'cube', { name: 'Side' }),
		feature('extrude-1', 'extrude', { name: 'Boss', sketch: 'sketch-2' }),
		feature('sketch-2', 'sketch', { name: 'Guide' }),
		feature('loose-1', 'sphere', { name: 'Loose' }),
		feature('cube-5', 'cube', { name: 'Pin' }),
		feature('cube-6', 'cube', { name: 'Stud' }),
		feature('cube-7', 'cube', { name: 'Nut' }),
		feature('fillet-1', 'fillet', { name: 'Round', edge: 'cube-6.edge' }),
	];
	const bodies: Body[] = [
		body('body-1', 'Main', ['cube-1', 'cube-2', 'merge-1', 'cube-4'], '#336699'),
		body('body-2', 'Other', ['cube-3', 'extrude-1', 'sketch-2']),
		body('body-3', 'Pin body', ['cube-5']),
		body('body-4', 'Trim', ['cube-6', 'cube-7', 'fillet-1']),
	];
	const inner: Feature[] = [
		feature('sketch-i', 'sketch', {
			name: 'Inner profile',
			items: [
				{ id: 'circle-1', kind: 'circle', name: 'Inner ring' },
				{ id: 'rect-1', kind: 'rectangle', name: 'Inner plate' },
				{ id: 'combo-1', kind: 'merge', name: 'Inner join', target: 'circle-1', tools: ['rect-1', 'gone'] },
				{ id: 'combo-2', kind: 'merge', name: 'Inner pair', target: 'rect-1', tools: ['circle-1'] },
			],
		}),
		feature('cube-a', 'cube', { name: 'Alpha' }),
		feature('cube-b', 'cube', { name: 'Beta' }),
		feature('merge-a', 'merge', { name: 'Union', tools: ['cube-a', 'cube-b'] }),
		feature('cube-c', 'cube', { name: 'Gamma' }),
		feature('cube-d', 'cube', { name: 'Delta' }),
		feature('merge-b', 'merge', { name: 'Pair', tools: ['cube-c', 'cube-d'] }),
		feature('cube-e', 'cube', { name: 'Ear' }),
		feature('loose-i', 'sphere', { name: 'Free' }),
	];
	const instances: Instance[] = [
		instance('inst-1', 'Bracket', 'part-a', {
			features: inner,
			folders: [{ id: 'folder-a', name: 'Inner' }],
			bodies: [body('body-a', 'Inner main', ['cube-a', 'cube-b', 'merge-a', 'cube-c', 'cube-d', 'merge-b']), body('body-b', 'Extra', ['cube-e'])],
			colour: '#336699',
		}),
		instance('inst-2', 'Latch', 'part-b', { bodies: [body('body-9', 'Latch', ['cube-9', 'cube-8'], '#aa3311')] }),
		instance('inst-3', 'Clasp', 'part-c'),
		instance('inst-4', '', 'part-d'),
	];
	const joints: Joint[] = [
		{ id: 'joint-1', a: 'inst-1', b: 'inst-2' },
		{ id: 'joint-2', a: 'inst-2', b: 'inst-3' },
	];
	return { features, bodies, instances, joints, folders: [{ id: 'folder-1', name: 'Hardware' }] };
}

/** Remember each row's place so a redraw does not move the pointer's target. */
function layout(tree: Tree) {
	tops.clear();
	const rows = [...tree.shadowRoot!.querySelectorAll('li')] as HTMLElement[];
	rows.forEach((row, index) => tops.set(row.dataset.id || '', index * 28));
	HTMLElement.prototype.getBoundingClientRect = function rect() {
		if (this.tagName !== 'LI') return realRect.call(this);
		const top = tops.get(this.dataset.id || '') ?? 0;
		return { x: 0, y: top, top, left: 0, right: 200, bottom: top + 28, width: 200, height: 28, toJSON() { return {}; } } as DOMRect;
	};
}

/** Put the pointer on the top or bottom half of a row. */
function yOf(id: string, place: 'before' | 'after'): number {
	const top = tops.get(id) ?? 0;
	return place === 'before' ? top + 4 : top + 20;
}

/** The row with this id. */
function row(tree: Tree, id: string): HTMLElement {
	const found = tree.shadowRoot?.querySelector(`li[data-id="${id}"]`);
	if (!found) throw new Error(`missing row ${id}`);
	return found as HTMLElement;
}

/** Open the menu and read what it offers. */
function menu(tree: Tree, kind: string, id: string): Item[] {
	tree.openMenu(new MouseEvent('contextmenu', { clientX: 4, clientY: 4 }), kind, id);
	return tree.menuItems();
}

/** Press a row and move the pointer, then release, cancel, or leave it held. */
function gesture(tree: Tree, fromId: string, ys: number[], end: 'up' | 'cancel' | 'escape' | 'down') {
	const from = row(tree, fromId);
	const start = (tops.get(fromId) ?? 0) + 4;
	from.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 8, clientY: start, pointerId: 4, bubbles: true }));
	for (const y of ys) window.dispatchEvent(new PointerEvent('pointermove', { clientX: 48, clientY: y, pointerId: 9, bubbles: true }));
	for (const y of ys) window.dispatchEvent(new PointerEvent('pointermove', { clientX: 48, clientY: y, pointerId: 4, bubbles: true }));
	if (end === 'up') window.dispatchEvent(new PointerEvent('pointerup', { clientX: 48, clientY: ys.at(-1) ?? start, pointerId: 4, bubbles: true }));
	if (end === 'cancel') {
		window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 9, bubbles: true }));
		window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 4, bubbles: true }));
	}
	if (end === 'escape') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
	if (end === 'down') return;
}

/** Show the tree with the sample part. */
async function shown(): Promise<Tree> {
	const tree = document.createElement('cad-tree') as Tree;
	document.body.appendChild(tree);
	await paint();
	const data = model();
	tree.features = data.features;
	tree.bodies = data.bodies;
	tree.folders = data.folders;
	tree.instances = data.instances;
	tree.joints = data.joints;
	tree.ties = [];
	tree.sources = { 'part-a': 4 };
	tree.clip = 'cube-4';
	tree.assembly = true;
	await paint();
	layout(tree);
	return tree;
}

/** Drop the tree and the row geometry stub. */
function restore() {
	HTMLElement.prototype.getBoundingClientRect = realRect;
	document.body.replaceChildren();
	window.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

test('the part tree renames a row and offers a menu for every kind', async () => {
	const tree = await shown();
	try {
		const events: string[] = [];
		tree.addEventListener('rename', (event) => events.push((event as CustomEvent).detail.name));
		tree.addEventListener('select', (event) => events.push((event as CustomEvent).detail.clear ? 'clear' : 'select'));
		tree.addEventListener('preview', (event) => events.push(`preview:${(event as CustomEvent).detail.id}`));
		tree.addEventListener('remove', (event) => events.push((event as CustomEvent).detail.target));
		tree.addEventListener('fasten', () => events.push('fasten'));
		tree.addEventListener('file', () => events.push('file'));
		tree.addEventListener('paste', () => events.push('paste'));
		tree.addEventListener('drag', () => events.push('drag'));
		tree.addEventListener('copy', () => events.push('copy'));
		tree.addEventListener('open', () => events.push('open'));
		tree.addEventListener('exportstl', () => events.push('export'));

		tree.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 2, clientY: 2 }));
		expect(tree.menu?.kind).toBe('pane');
		expect(menu(tree, 'pane', '').some((item) => item.id === 'new-part')).toBe(true);
		row(tree, 'cube-4').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true }));
		expect(tree.menu?.kind).toBe('feature');
		tree.dispatchEvent(new MouseEvent('click', { button: 2, bubbles: true }));
		tree.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		expect(events).toContain('clear');
		row(tree, 'cube-4').dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
		(row(tree, 'cube-4').querySelector('button.eye') as HTMLButtonElement).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));

		const capRow = row(tree, 'cube-4');
		capRow.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
		capRow.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
		capRow.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
		(capRow.querySelector('button.eye') as HTMLButtonElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
		capRow.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		row(tree, 'merge-1').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
		row(tree, 'loose-1').dispatchEvent(new MouseEvent('click', { bubbles: true }));
		capRow.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
		capRow.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
		capRow.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
		tree.anchor = 'missing';
		capRow.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
		(row(tree, 'folder-1').querySelector('button.twist') as HTMLButtonElement).click();

		row(tree, 'cube-4').dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
		tree.shadowRoot?.querySelector('ul')?.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }));
		expect(events).toContain('preview:cube-4');
		expect(events).toContain('preview:');

		row(tree, 'sketch-1:line-1').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
		row(tree, 'inst-1:cube-a').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
		await paint();
		expect(tree.shadowRoot?.querySelector('input.name')).toBeNull();
		row(tree, 'cube-4').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
		await paint();
		const input = tree.shadowRoot?.querySelector('input.name') as HTMLInputElement;
		expect(input.dataset.name).toBe('Cap');
		input.value = 'Renamed';
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
		input.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
		expect(events).toContain('Renamed');
		tree.commitName({ target: input } as unknown as FocusEvent);
		row(tree, 'cube-4').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
		await paint();
		(tree.shadowRoot?.querySelector('input.name') as HTMLInputElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		await paint();
		expect(tree.shadowRoot?.querySelector('input.name')).toBeNull();
		tree.edit = 'body-3';
		tree.edit = 'folder-1';
		tree.edit = 'cube-5';
		await paint();
		expect((tree.shadowRoot?.querySelector('input.name') as HTMLInputElement).dataset.name).toBe('Pin');
		(tree.shadowRoot?.querySelector('input.name') as HTMLInputElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

		tree.picked = ['sketch-1:circle-1', 'sketch-1:rect-1'];
		expect(menu(tree, 'item', 'sketch-1:circle-1').find((item) => item.id === 'merge')?.disabled).toBe(false);
		tree.act('delete');
		expect(events).toContain('feature');
		tree.picked = ['sketch-1:line-1', 'sketch-1:circle-1'];
		expect(menu(tree, 'item', 'sketch-1:line-1').find((item) => item.id === 'merge')?.disabled).toBe(true);

		const sketch = menu(tree, 'feature', 'sketch-1');
		expect(sketch.some((item) => item.id === 'extrude')).toBe(true);
		expect(sketch.some((item) => item.id === 'loft')).toBe(true);
		tree.muted = ['cube-4'];
		tree.rollback = 'cube-4';
		tree.concealed = ['sketch-1'];
		const cap = menu(tree, 'feature', 'cube-4');
		expect(cap.find((item) => item.id === 'mute')?.label).toBe('Unmute');
		expect(cap.find((item) => item.id === 'rollback')?.disabled).toBe(true);
		expect(cap.some((item) => item.id === 'rollend')).toBe(true);
		expect(cap.some((item) => item.id === 'move:')).toBe(true);
		tree.act('move:');
		expect(events).toContain('file');
		menu(tree, 'feature', 'cube-5');
		tree.act('copy');
		tree.act('select:cube-5');
		menu(tree, 'feature', 'sketch-1');
		tree.act('export:stl');
		menu(tree, 'body', 'body-3');
		tree.act('drag');
		tree.act('export:step');
		menu(tree, 'body', 'body-1');
		tree.act('drag');
		menu(tree, 'instance', 'inst-1');
		tree.act('export:stl');
		menu(tree, 'feature', 'inst-1:cube-a');
		tree.act('open-source');
		menu(tree, 'feature', 'cube-5');
		tree.act('open-source');
		menu(tree, 'feature', 'cube-5');
		tree.act('rename');
		await paint();
		(tree.shadowRoot?.querySelector('input.name') as HTMLInputElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		expect(events).toContain('copy');
		expect(events).toContain('drag');
		expect(events).toContain('export');
		expect(events).toContain('open');
		expect(menu(tree, 'folder', 'folder-1').some((item) => item.id === 'rename')).toBe(true);
		tree.act('paste');
		expect(events).toContain('paste');
		expect(menu(tree, 'body', 'body-1').some((item) => item.id === 'drag')).toBe(false);
		expect(menu(tree, 'body', 'body-3').some((item) => item.id === 'drag')).toBe(true);
		expect(menu(tree, 'member', 'inst-2:body-9').some((item) => item.id === 'open-source')).toBe(true);
		expect(menu(tree, 'member', 'member-1')).toEqual([]);
		expect(menu(tree, 'joint', 'joint-1')[0].id).toBe('unfasten');

		tree.picked = ['inst-1', 'inst-4'];
		const one = menu(tree, 'instance', 'inst-1');
		expect(one.find((item) => item.id === 'update')?.disabled).toBe(false);
		expect(one.find((item) => item.id === 'fasten')?.label).toContain('inst-4');
		tree.act('fasten');
		expect(events).toContain('fasten');
		tree.picked = ['inst-1', 'inst-2'];
		const chain = menu(tree, 'instance', 'inst-1').filter((item) => item.id.startsWith('fasten')).map((item) => item.id);
		expect(chain).toContain('fasten:inst-4');
		expect(chain).not.toContain('fasten:inst-3');
		tree.act('delete');
		expect(events).toContain('instance');
		expect(menu(tree, 'instance', 'inst-4').find((item) => item.id === 'update')?.disabled).toBe(true);
		expect(tree.featureAt('inst-1:cube-a')?.name).toBe('Alpha');
		expect(tree.featureAt('missing')).toBeUndefined();
		expect(tree.foldersAt('inst-1:cube-a')[0].name).toBe('Inner');
		tree.shutMenu();
		expect(tree.menu).toBeNull();
		tree.assembly = false;
		expect(menu(tree, 'pane', '').some((item) => item.id === 'rollend')).toBe(true);

		tree.folded = ['merge-1', 'body-2', 'inst-1:merge-a', 'inst-1:body-b', 'inst-1:sketch-i:combo-1'];
		await paint();
		const text = tree.shadowRoot?.textContent || '';
		expect(text).toContain('Join');
		expect(text).not.toContain('Block');
		expect(text).not.toContain('Side');
		expect(text).toContain('Pair');
		expect(text).toContain('Gamma');
		expect(text).not.toContain('Ear');
		expect(text).toContain('Inner ring');
		expect(text).toContain('Free');
	} finally {
		restore();
	}
});

test('the part tree reorders a row and can shift it onto another body', async () => {
	const tree = await shown();
	try {
		const orders: Seat[] = [];
		const shifts: { feature: string; into: string }[] = [];
		const selects: string[] = [];
		tree.addEventListener('order', (event) => orders.push((event as CustomEvent).detail));
		tree.addEventListener('shift', (event) => shifts.push((event as CustomEvent).detail));
		tree.addEventListener('select', (event) => selects.push(String((event as CustomEvent).detail.id || '')));

		gesture(tree, 'cube-4', [yOf('cube-4', 'before')], 'down');
		await new Promise((resolve) => setTimeout(resolve, 320));
		expect(tree.classList.contains('held')).toBe(true);
		window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 4, bubbles: true }));
		expect(tree.classList.contains('held')).toBe(false);
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

		gesture(tree, 'cube-2', [yOf('cube-1', 'before'), yOf('cube-1', 'before')], 'up');
		expect(orders.at(-1)).toMatchObject({ feature: 'cube-2', before: 'cube-1' });
		tree.choose('cube-2');
		expect(selects).toEqual([]);
		window.dispatchEvent(new MouseEvent('click', { bubbles: true }));

		gesture(tree, 'cube-1', [yOf('merge-1', 'after')], 'up');
		expect(orders.at(-1)).toMatchObject({ feature: 'cube-1', before: '' });
		gesture(tree, 'cube-4', [yOf('body-1', 'before')], 'up');
		expect(orders.at(-1)).toMatchObject({ feature: 'cube-4', before: 'merge-1' });
		gesture(tree, 'merge-1', [yOf('cube-4', 'after')], 'up');
		expect(orders.at(-1)).toMatchObject({ feature: 'merge-1', before: '' });
		gesture(tree, 'body-2', [yOf('body-1', 'before')], 'up');
		expect(orders.at(-1)).toMatchObject({ feature: 'body-2', before: 'body-1' });
		const still = orders.length;
		gesture(tree, 'body-1', [yOf('loose-1', 'before')], 'up');
		gesture(tree, 'cube-4', [yOf('folder-1', 'before')], 'up');
		gesture(tree, 'sketch-1', [yOf('cube-4', 'after')], 'up');
		gesture(tree, 'cube-1', [yOf('cube-4', 'before')], 'up');
		expect(orders).toHaveLength(still);
		const trimmed = orders.length;
		gesture(tree, 'cube-7', [yOf('cube-6', 'before')], 'up');
		expect(orders).toHaveLength(trimmed);

		const before = orders.length;
		gesture(tree, 'cube-4', [yOf('cube-3', 'before'), yOf('body-1', 'before'), yOf('body-1', 'before')], 'escape');
		expect(orders).toHaveLength(before);
		expect(tree.classList.contains('dragging')).toBe(false);

		gesture(tree, 'cube-3', [yOf('cube-4', 'before')], 'up');
		expect(shifts.at(-1)).toEqual({ feature: 'cube-3', into: 'body-1' });
		gesture(tree, 'cube-3', [yOf('cube-4', 'after')], 'cancel');
		expect(shifts).toHaveLength(1);

		gesture(tree, 'inst-1', [yOf('inst-2:body-9', 'after')], 'up');
		expect(orders.at(-1)).toMatchObject({ feature: 'inst-1', before: 'inst-3' });
		gesture(tree, 'inst-4', [yOf('inst-1', 'before')], 'up');
		expect(orders.at(-1)).toMatchObject({ feature: 'inst-4', before: 'inst-1' });
		const held = orders.length;
		gesture(tree, 'inst-4', [yOf('inst-1', 'before'), yOf('joint-1', 'before')], 'up');
		expect(orders).toHaveLength(held);

		tree.seat = { feature: 'missing', before: '', ids: [] };
		tree.updateTemplate();
		await paint();
		tree.seat = { feature: 'cube-4', before: '', ids: ['merge-1', 'cube-4'] };
		tree.updateTemplate();
		await paint();
		tree.seat = { feature: 'merge-1', before: 'cube-4', ids: ['merge-1', 'cube-4'] };
		tree.updateTemplate();
		await paint();
		tree.seat = { feature: 'merge-1', before: 'gone', ids: ['merge-1'] };
		tree.updateTemplate();
		await paint();
		expect(tree.shadowRoot?.textContent).toContain('Cap');
		tree.features = [...tree.features];
		await paint();
		expect(tree.seat).toBeNull();
	} finally {
		restore();
	}
});

test('the part tree reorders a sketch item among the other shapes', async () => {
	const tree = await shown();
	try {
		const orders: Seat[] = [];
		tree.addEventListener('order', (event) => orders.push((event as CustomEvent).detail));
		gesture(tree, 'sketch-1:line-1', [yOf('sketch-1:combo-1', 'after')], 'up');
		expect(orders.at(-1)).toMatchObject({ feature: 'sketch-1:line-1', before: '' });
		const held = orders.length;
		gesture(tree, 'sketch-1:circle-1', [yOf('sketch-1:line-1', 'before')], 'up');
		expect(orders).toHaveLength(held);
	} finally {
		restore();
	}
});

test('dragging a nested solid onto another merge shifts it there', async () => {
	const tree = await openPanel('cad-tree') as Tree;
	try {
		const shifts: { feature: string; into: string }[] = [];
		const orders: Seat[] = [];
		tree.addEventListener('shift', (event) => shifts.push((event as CustomEvent).detail));
		tree.addEventListener('order', (event) => orders.push((event as CustomEvent).detail));
		tree.features = [
			feature('cylinder-38', 'cylinder'),
			feature('cylinder-39', 'cylinder'),
			feature('merge-11', 'merge', { target: 'cylinder-38', tool: 'cylinder-39' }),
			feature('cylinder-37', 'cylinder'),
			feature('cylinder-40', 'cylinder'),
			feature('merge-13', 'merge', { target: 'cylinder-37', tool: 'cylinder-38', tools: ['cylinder-38', 'cylinder-40'] }),
			feature('merge-17', 'merge', { target: 'merge-15', tool: 'merge-13', tools: ['merge-13', 'merge-11'] }),
			feature('merge-15', 'merge', { target: 'cylinder-36', tool: 'cylinder-36' }),
			feature('cylinder-36', 'cylinder'),
		];
		tree.bodies = [body('body-1', 'Guide', ['cylinder-36', 'cylinder-37', 'cylinder-38', 'cylinder-39', 'merge-11', 'cylinder-40', 'merge-13', 'merge-15', 'merge-17'])];
		await paint();
		layout(tree);
		gesture(tree, 'cylinder-38', [yOf('merge-13', 'after')], 'up');
		expect(shifts.at(-1)).toEqual({ feature: 'cylinder-38', into: 'merge-13' });
		expect(orders).toHaveLength(0);
	} finally {
		tree.remove();
		restore();
	}
});

/** Attach a control and wait until its shadow markup has been drawn. */
async function openPanel(tag: string): Promise<HTMLElement> {
	const element = document.createElement(tag);
	document.body.appendChild(element);
	await new Promise((resolve) => setTimeout(resolve, 40));
	return element;
}

test('the part tree selects, renames, and offers a menu for each row', async () => {
	const document = sample();
	const tree = await openPanel('cad-tree');
	const events: string[] = [];
	tree.addEventListener('select', () => events.push('select'));
	tree.addEventListener('copy', () => events.push('copy'));
	tree.addEventListener('remove', () => events.push('remove'));
	tree.addEventListener('fasten', () => events.push('fasten'));
	tree.addEventListener('compound', () => events.push('compound'));
	tree.addEventListener('savepart', () => events.push('savepart'));
	const cube = document.features.find((feature) => feature.type === 'cube');
	const body = document.bodies?.[0];
	tree.features = document.features;
	tree.bodies = document.bodies;
	tree.folders = document.folders;
	tree.instances = document.instances;
	tree.joints = document.joints;
	tree.sources = { 'part-a': 3 };
	tree.clip = cube?.id || '';
	tree.picked = ['inst-1', 'inst-2'];
	tree.assembly = false;
	await paint();
	const row = tree.shadowRoot?.querySelector('li') as HTMLElement;
	expect(row).toBeTruthy();
	row.dispatchEvent(new MouseEvent('click', { bubbles: true }));
	expect(events).toContain('select');
	tree.openMenu(new MouseEvent('contextmenu', { clientX: 8, clientY: 8, bubbles: true }), 'feature', cube?.id || '');
	expect(tree.menuItems().some((item: { id: string }) => item.id === 'copy')).toBe(true);
	expect(tree.menuItems().some((item: { id: string }) => item.id === 'save-part')).toBe(true);
	tree.act('copy');
	expect(events).toContain('copy');
	tree.openMenu(new MouseEvent('contextmenu', { bubbles: true }), 'feature', cube?.id || '');
	tree.act('save-part');
	expect(events).toContain('savepart');
	tree.openMenu(new MouseEvent('contextmenu', { bubbles: true }), 'feature', cube?.id || '');
	tree.act('rename');
	await paint();
	expect(tree.shadowRoot?.querySelector('input.name')).toBeTruthy();
	tree.openMenu(new MouseEvent('contextmenu', { bubbles: true }), 'body', body?.id || '');
	expect(tree.menuItems().some((item: { id: string }) => item.id === 'save-part')).toBe(true);
	tree.act('drag');
	tree.openMenu(new MouseEvent('contextmenu', { bubbles: true }), 'folder', 'folder-1');
	tree.act('delete');
	expect(events).toContain('remove');
	tree.picked = [cube?.id || '', document.features.filter((feature) => feature.type === 'cube')[1]?.id || ''];
	tree.openMenu(new MouseEvent('contextmenu', { bubbles: true }), 'feature', cube?.id || '');
	tree.act('merge');
	expect(events).toContain('compound');
	tree.assembly = true;
	tree.openMenu(new MouseEvent('contextmenu', { bubbles: true }), 'instance', 'inst-1');
	tree.act('fasten:inst-2');
	expect(events).toContain('fasten');
	tree.openMenu(new MouseEvent('contextmenu', { bubbles: true }), 'joint', 'joint-1');
	tree.act('unfasten');
	tree.openMenu(new MouseEvent('contextmenu', { bubbles: true }), 'pane', '');
	tree.act('body');
	row.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 10, clientY: 10, pointerId: 2, bubbles: true }));
	window.dispatchEvent(new PointerEvent('pointermove', { clientX: 10, clientY: 40, pointerId: 2, bubbles: true }));
	window.dispatchEvent(new PointerEvent('pointerup', { clientX: 10, clientY: 40, pointerId: 2, bubbles: true }));
	tree.remove();
});

test('the tree drags a body and lists an inserted part', async () => {
	const part = sample();
	part.instances = [
		{
			id: 'inst-1',
			name: 'Bracket',
			source: 'part-a',
			version: 1,
			colour: '#336699',
			placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
			features: [{ id: 'cube-1', type: 'cube', name: 'Block', folder: 'folder-1' }],
			bodies: [{ id: 'body-1', name: 'Block', features: ['cube-1'], colour: '#336699' }],
			folders: [{ id: 'folder-1', name: 'Hardware' }],
			muted: ['cube-1'],
			rollback: 'cube-1',
		},
		{
			id: 'inst-2',
			name: 'Latch',
			source: 'part-b',
			version: 1,
			placement: { x: 20, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
			features: [],
			bodies: [{ id: 'body-9', name: 'Latch', features: ['cube-9', 'cube-8'], colour: '#aa3311' }],
		},
	];
	const tree = await openPanel('cad-tree');
	const events: string[] = [];
	tree.addEventListener('order', () => events.push('order'));
	tree.addEventListener('shift', () => events.push('shift'));
	tree.addEventListener('select', () => events.push('select'));
	tree.addEventListener('open', () => events.push('open'));
	tree.addEventListener('command', () => events.push('command'));
	tree.features = part.features;
	tree.bodies = part.bodies;
	tree.folders = part.folders;
	tree.instances = part.instances;
	tree.joints = part.joints;
	tree.sources = { 'part-a': 9 };
	tree.assembly = true;
	tree.folded = ['folder-1'];
	tree.muted = [part.features.find((feature) => feature.type === 'cube')?.id || ''];
	tree.rollback = part.features.find((feature) => feature.type === 'cube')?.id || '';
	tree.clip = 'cube-1';
	tree.picked = ['cube-1', part.features.filter((feature) => feature.type === 'cube')[1]?.id || ''];
	await paint();
	expect(tree.shadowRoot?.textContent).toMatch(/newer|Bracket|Latch/);
	const row = tree.shadowRoot?.querySelector('li[data-kind="body"]') as HTMLElement;
	row.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 4, clientY: 4, pointerId: 7, bubbles: true }));
	window.dispatchEvent(new PointerEvent('pointermove', { clientX: 4, clientY: 40, pointerId: 7, bubbles: true }));
	window.dispatchEvent(new PointerEvent('pointerup', { clientX: 4, clientY: 40, pointerId: 7, bubbles: true }));
	row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
	row.dispatchEvent(new MouseEvent('click', { shiftKey: true, bubbles: true }));
	row.dispatchEvent(new MouseEvent('click', { ctrlKey: true, bubbles: true }));
	(row.querySelector('button.twist') as HTMLButtonElement | null)?.click();
	(row.querySelector('button.eye') as HTMLButtonElement | null)?.click();
	row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
	const sketchId = part.features.find((feature) => feature.type === 'sketch')?.id || '';
	for (const action of ['sketch-start', 'extrude', 'both', 'until', 'loft', 'mute', 'rollback', 'rollend', 'hide', 'export:step', 'paste', 'diff']) {
		tree.openMenu(new MouseEvent('contextmenu', { bubbles: true }), 'feature', sketchId);
		tree.act(action);
	}
	tree.openMenu(new MouseEvent('contextmenu', { bubbles: true }), 'item', `${sketchId}:line-1`);
	tree.act('intersect');
	tree.openMenu(new MouseEvent('contextmenu', { bubbles: true }), 'instance', 'inst-1');
	tree.act('open-source');
	tree.openMenu(new MouseEvent('contextmenu', { bubbles: true }), 'instance', 'inst-1');
	tree.act('update');
	tree.openMenu(new MouseEvent('contextmenu', { bubbles: true }), 'instance', 'inst-1');
	tree.act('insert');
	tree.openMenu(new MouseEvent('contextmenu', { bubbles: true }), 'pane', '');
	tree.act('new-part');
	tree.openMenu(new MouseEvent('contextmenu', { bubbles: true }), 'feature', 'inst-1:cube-1');
	expect(tree.menuItems().some((item: { id: string }) => item.id === 'open-source')).toBe(true);
	tree.act('select:inst-1:cube-1');
	tree.folded = ['inst-2'];
	await paint();
	expect(events).toContain('select');
	tree.remove();
});

test('a sketch shape shows how many constraints it holds, and can be hidden', async () => {
	const tree = document.createElement('cad-tree') as Tree;
	document.body.appendChild(tree);
	await paint();
	tree.assembly = false;
	tree.features = [
		feature('sketch-1', 'sketch', {
			name: 'Profile',
			items: [{ id: 'line-1', kind: 'line', name: 'Edge' }, { id: 'line-2', kind: 'line', name: 'Side' }],
			constraints: [
				{ id: 'c-1', type: 'horizontal', line: 'line-1-e0' },
				{ id: 'c-2', type: 'parallel', a: 'line-1-e0', b: 'line-2-e0' },
			],
		}),
		feature('cube-1', 'cube', { name: 'Block' }),
		feature('cube-2', 'cube', { name: 'Peg' }),
	];
	tree.bodies = [];
	tree.ties = [{ id: 'tie-1', type: 'flush', a: 'cube-1', b: 'cube-2' }];
	await paint();
	const ids = [...(tree.shadowRoot?.querySelectorAll('li') || [])].map((row) => (row as HTMLElement).dataset.id);
	expect(ids).not.toContain('sketch-1#c-1');
	expect(ids).not.toContain('tie-1');
	const line = row(tree, 'sketch-1:line-1');
	expect(line.querySelector('.tally')?.textContent).toBe('2');
	expect(row(tree, 'sketch-1:line-2').querySelector('.tally')?.textContent).toBe('1');
	expect(row(tree, 'cube-1').querySelector('.tally')?.textContent).toBe('1');
	expect(line.querySelector('button.eye')?.getAttribute('aria-label')).toBe('Hide shape');
	expect(menu(tree, 'item', 'sketch-1:line-1').some((item) => item.id === 'hide')).toBe(true);
	const revealed: string[] = [];
	tree.addEventListener('reveal', (event) => revealed.push((event as CustomEvent).detail.id));
	(line.querySelector('button.eye') as HTMLButtonElement).click();
	expect(revealed).toContain('sketch-1:line-1');
	tree.concealed = ['sketch-1:line-1'];
	await paint();
	expect(row(tree, 'sketch-1:line-1').classList.contains('hidden')).toBe(true);
	expect(row(tree, 'sketch-1:line-1').querySelector('button.eye')?.getAttribute('aria-label')).toBe('Show shape');
	tree.heldShow = ['sketch-1:line-1', 'sketch-1:line-2'];
	await paint();
	expect(row(tree, 'sketch-1:line-1').classList.contains('picked')).toBe(true);
	expect(row(tree, 'sketch-1:line-2').classList.contains('picked')).toBe(true);
	tree.remove();
});
