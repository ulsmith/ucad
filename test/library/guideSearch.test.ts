import { expect, test } from '@jest/globals';
import { guideForNote, groupGuides, indexEntries, nextStep, normalizeGuide, pageCount, pageSlice, searchGuides } from '@/library/guideSearch';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

/** Reads one guide file next to the test. */
function readGuide(path: string) {
	return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
}

const extrude = readGuide('../../src/help/make/extrude.json');
const loft = readGuide('../../src/help/blend/loft.json');
const sweep = readGuide('../../src/help/blend/sweep.json');
const propeller = readGuide('../../src/help/shapes/propeller.json');

const tools = new Set(['sketch', 'rectangle', 'curve', 'extrude', 'loft', 'sweep']);
const guides = [extrude, loft, sweep, propeller].map((raw) => normalizeGuide(raw, tools));

test('groups stay in make, blend, then shapes', () => {
	expect(groupGuides(guides).map((group) => group.group)).toEqual(['Make', 'Blend', 'Shapes']);
});

test('loft ranks ahead of the propeller', () => {
	const hits = searchGuides(guides, 'loft');
	expect(hits[0].guide.id).toBe('loft');
	expect(hits.some((hit) => hit.guide.id === 'propeller')).toBeTruthy();
});

test('propeller opens on the first page', () => {
	const hits = searchGuides(guides, 'propeller');
	expect(hits[0].guide.id).toBe('propeller');
	expect(hits[0].page).toBe(0);
});

test('twist opens the twist page', () => {
	const hits = searchGuides(guides, 'twist');
	expect(hits[0].guide.id).toBe('propeller');
	expect(hits[0].guide.pages[hits[0].page].title).toBe('Change the twist');
});

test('a loft refusal opens the loft guide', () => {
	const guide = guideForNote(guides, 'A loft takes one guide rail. Leave one open sketch selected.');
	expect(guide?.id).toBe('loft');
});

test('an unknown tool is dropped and the sentence stays', () => {
	const guide = normalizeGuide({
		id: 'sample',
		title: 'Sample',
		group: 'Make',
		pages: [{ title: 'One', steps: [{ tool: 'missing', text: 'Do the thing.' }] }],
	}, tools);
	expect(guide.pages[0].steps[0].tool).toBe('');
	expect(guide.pages[0].steps[0].text).toBe('Do the thing.');
});

test('play moves to the next page and then stops', () => {
	const guide = guides.find((item) => item.id === 'propeller');
	expect(guide).toBeTruthy();
	const turned = nextStep(guide, 4, 0);
	expect(turned).toEqual({ page: 5, step: 0, done: false });
	const done = nextStep(guide, 6, 0);
	expect(done.done).toBe(true);
});


const root = new URL('../../src/help/', import.meta.url);
const toolIds = new Set(['sketch', 'line', 'curve', 'arc', 'center-arc', 'circle', 'rectangle', 'polygon', 'text', 'trim', 'coincident', 'horizontal', 'vertical', 'tangent', 'equal', 'distance', 'diameter', 'angle', 'parallel', 'perpendicular', 'concentric', 'lock', 'flush', 'centre', 'gap', 'coaxial', 'pin', 'cube', 'cylinder', 'tube', 'cone', 'sphere', 'torus', 'prism', 'pyramid', 'thread', 'extrude', 'cut', 'new', 'both', 'until', 'revolve', 'sweep', 'loft', 'fillet', 'chamfer', 'shell', 'slice', 'sheet', 'bend', 'flat', 'pattern', 'circular', 'mirror', 'merge', 'diff', 'intersect', 'measure', 'drawing']);

/** Walks a help folder and returns the raw guide files. */
function guidesIn(dir: URL) {
	const found = [];
	for (const name of readdirSync(dir)) {
		const path = new URL(name, dir);
		if (name.endsWith('.cad.json')) continue;
		if (name.endsWith('.json')) found.push(JSON.parse(readFileSync(path, 'utf8')));
		else if (!name.includes('.')) found.push(...guidesIn(new URL(`${name}/`, dir)));
	}
	return found;
}

const helpGuides = guidesIn(root).map((raw) => normalizeGuide(raw, toolIds));

test('every toolbar tool has a guide', () => {
	const covered = new Set(helpGuides.map((guide) => guide.tool).filter(Boolean));
	for (const page of helpGuides.flatMap((guide) => guide.pages)) {
		for (const step of page.steps) if (step.tool) covered.add(step.tool);
	}
	for (const tool of toolIds) expect(covered.has(tool)).toBeTruthy();
});

test('every guide has one sentence on each page', () => {
	const ids = new Set();
	for (const guide of helpGuides) {
		expect(guide.id).toBeTruthy();
		expect(ids.has(guide.id)).toBe(false);
		ids.add(guide.id);
		expect(guide.pages.length).toBeTruthy();
		for (const page of guide.pages) {
			expect(page.rule).toBeTruthy();
			if (page.figure) {
				const folder = guide.group.toLowerCase() === 'shapes' ? 'shapes' : guide.group.toLowerCase();
				expect(existsSync(new URL(`../../src/help/${folder}/${page.figure}`, import.meta.url))).toBeTruthy();
			}
		}
	}
});

test('cut, modify, and screw each open a guide', () => {
	expect(searchGuides(helpGuides, 'cut')[0].guide.id).toBe('cut');
	expect(searchGuides(helpGuides, 'modify')[0].guide.id).toBe('modify');
	expect(searchGuides(helpGuides, 'screw')[0].guide.id).toBe('screw');
	expect(searchGuides(helpGuides, 'screw')[0].page).toBe(0);
});

test('menus, settings, and the command groups open on their own page', () => {
	expect(searchGuides(helpGuides, 'appearance')[0].guide.id).toBe('appearance');
	const light = searchGuides(helpGuides, 'light')[0];
	expect(light.guide.id).toBe('appearance');
	expect(light.guide.pages[light.page].title).toBe('Light mode');
	expect(searchGuides(helpGuides, 'settings')[0].guide.id).toBe('settings');
	expect(searchGuides(helpGuides, 'storage')[0].guide.id).toBe('storage');
	expect(searchGuides(helpGuides, 'offset')[0].guide.id).toBe('offset');
	expect(searchGuides(helpGuides, 'constraints')[0].guide.id).toBe('constraints');
	expect(searchGuides(helpGuides, 'flush')[0].guide.id).toBe('solids-constraints');
	expect(searchGuides(helpGuides, 'fully defined')[0].guide.id).toBe('constraints');
	expect(searchGuides(helpGuides, 'close others')[0].guide.id).toBe('file');
	expect(searchGuides(helpGuides, 'close others')[0].guide.pages[searchGuides(helpGuides, 'close others')[0].page].title).toBe('Tabs');
	for (const [query, id] of [['sketch', 'sketch-group'], ['solids', 'solids'], ['compound', 'compound'], ['file', 'file'], ['view', 'view']]) {
		expect(searchGuides(helpGuides, query)[0].guide.id).toBe(id);
	}
});

test('the index turns a page at a time', () => {
	const entries = indexEntries(helpGuides);
	expect(entries.length > 5).toBeTruthy();
	expect(pageSlice(entries, 0).length).toBe(5);
	expect(pageCount(entries.length)).toBe(Math.ceil(entries.length / 5));
	const seen = pageSlice(entries, 0).map((entry) => entry.guide.id);
	for (const entry of pageSlice(entries, 1)) expect(seen.includes(entry.guide.id)).toBe(false);
});
