import { expect, test } from '@jest/globals';
import { anchorCorners, centerPrisms, coneEnds, crossBodyDiff, ensureBodies, loosenFusedGroups, recordMerges, refreshApartMeshes, refreshFaceLabels, separateLooseSolids, treeModel } from '@/kernel/Migrate';
import { applyCommand, createBlank } from '@/kernel/Part';
import { editSketch } from '@/kernel/Sketch';
import { identityPlacement } from '@/kernel/placementMath';
import type { CadDocument } from '@/types/model';

/** A part whose body list has been cleared, so migration has to rebuild it. */
function stripped(command: 'cube' | 'prism' | 'cone'): CadDocument {
	const document = applyCommand(createBlank('part-1', 'Part'), { command });
	document.bodies = [];
	return document;
}

test('an empty part and a lone cube each get a body', () => {
	const empty = createBlank('part-1', 'Part');
	delete (empty as { bodies?: unknown }).bodies;
	expect(ensureBodies(empty).changed).toBe(true);
	expect(empty.bodies).toEqual([]);
	const cube = stripped('cube');
	expect(ensureBodies(cube).changed).toBe(true);
	expect(cube.bodies).toHaveLength(1);
	expect(cube.bodies[0].features).toEqual([cube.features[0].id]);
	expect(ensureBodies(cube).changed).toBe(false);
});

test('older cubes, prisms, and cones pick up the anchors they were missing', () => {
	const cube = stripped('cube');
	ensureBodies(cube);
	delete cube.parameters[`${cube.features[0].id}.anchored`];
	anchorCorners(cube);
	expect(cube.parameters[`${cube.features[0].id}.anchored`]).toBe(1);
	expect(cube.parameters[`${cube.features[0].id}.x`]).toBe(-10);
	const prism = stripped('prism');
	ensureBodies(prism);
	const feature = prism.features[0];
	if (feature.type === 'prism') {
		delete prism.parameters[`${feature.id}.centered`];
		prism.parameters[`${feature.id}.anchored`] = 1;
		centerPrisms(prism);
		expect(prism.parameters[`${feature.id}.centered`]).toBe(1);
	}
	const cone = stripped('cone');
	const older = cone.features[0];
	if (older.type === 'cone') delete older.inner;
	coneEnds(cone);
	expect(cone.features[0].type === 'cone' && cone.features[0].inner).toBeTruthy();
});

test('two loose solids in one body become two bodies', () => {
	let document = applyCommand(createBlank('part-1', 'Part'), { command: 'cube' });
	document = applyCommand(document, { command: 'cube', into: document.bodies[0].id });
	document.bodies[0].joined = false;
	document.bodies[0].kept = false;
	delete document.bodies[0].merged;
	expect(separateLooseSolids(document)).toBe(true);
	expect(document.bodies.length).toBeGreaterThan(1);
	expect(separateLooseSolids(document)).toBe(false);
});

test('a merged body grows a merge feature, then the tree model is current', () => {
	let document = applyCommand(createBlank('part-1', 'Part'), { command: 'cube' });
	document = applyCommand(document, { command: 'cube', into: document.bodies[0].id });
	const solids = document.features.filter((feature) => feature.type === 'cube');
	if (solids[1].type === 'cube') solids[1].mode = 'fuse';
	document.bodies[0].merged = true;
	expect(recordMerges(document)).toBe(true);
	expect(document.features.some((feature) => feature.type === 'merge')).toBe(true);
	expect(treeModel(document)).toBe(true);
	expect(document.model).toBe(2);
	expect(treeModel(document)).toBe(false);
	expect(crossBodyDiff(document)).toBeUndefined();
});

test('unnamed faces and an apart mesh are marked to rebuild', () => {
	const document = applyCommand(createBlank('part-1', 'Part'), { command: 'cube' });
	const second = applyCommand(createBlank('part-2', 'Part'), { command: 'cube' });
	document.bodies[0].features.push(second.features[0].id);
	document.features.push({ ...second.features[0], id: second.features[0].id, mode: 'new' });
	document.bodies[0].kept = true;
	document.bodies[0].mesh = { positions: [0, 0, 0], indices: [0, 1, 2], groups: [{ id: '', start: 0, count: 3 }] };
	expect(refreshFaceLabels(document)).toBe(true);
	expect(document.bodies[0].mesh).toBeUndefined();
	document.bodies[0].kept = true;
	document.bodies[0].meshRev = 1;
	document.bodies[0].mesh = { positions: [0, 0, 0], indices: [0], groups: [] };
	expect(refreshApartMeshes(document)).toBe(true);
	expect(document.mesh.groups).toEqual([]);
	document.features.push({ id: 'diff-1', type: 'diff', target: 'body-1', tool: 'body-2' });
	document.bodies.push({ id: 'body-2', features: [], placement: identityPlacement() });
	expect(crossBodyDiff(document)?.id).toBe('diff-1');
});

test('legacy primitives and a cross-part cut rebuild their bodies', () => {
	let pair = applyCommand(createBlank('part-1', 'Part'), { command: 'cube' });
	pair = applyCommand(pair, { command: 'cube' });
	pair.bodies = [];
	expect(ensureBodies(pair).changed).toBe(true);
	expect(pair.bodies).toHaveLength(2);
	let cut = applyCommand(createBlank('part-2', 'Part'), { command: 'cube' });
	cut = applyCommand(cut, { command: 'cube' });
	cut = applyCommand(cut, { command: 'diff', target: 'cube-1', tool: 'cube-2' });
	cut.bodies = [];
	expect(ensureBodies(cut).changed).toBe(true);
	expect(cut.bodies).toHaveLength(2);
	expect(cut.features.find((feature) => feature.type === 'diff')).toMatchObject({ target: 'body-1', tool: 'body-2' });
});

test('fused loose solids drop the fuse mode', () => {
	let document = applyCommand(createBlank('part-1', 'Part'), { command: 'cube' });
	document = applyCommand(document, { command: 'cube', into: document.bodies[0].id });
	const second = document.features.find((feature) => feature.id === 'cube-2');
	if (second && second.type === 'cube') second.mode = 'fuse';
	document.bodies[0].joined = true;
	expect(loosenFusedGroups(document)).toBe(true);
	expect(document.features.find((feature) => feature.id === 'cube-2')).toMatchObject({ mode: 'new' });
	expect(document.bodies[0].joined).toBe(false);
});

test('a sketch-only part falls back to one body, and a centred cube keeps its place', () => {
	const sketch = applyCommand(createBlank('part-1', 'Part'), { command: 'sketch' });
	sketch.bodies = [];
	expect(ensureBodies(sketch).changed).toBe(true);
	expect(sketch.bodies[0].features).toContain(sketch.features[0].id);
	const cube = applyCommand(createBlank('part-2', 'Part'), { command: 'cube' });
	const feature = cube.features[0];
	if (feature.type === 'cube') {
		delete feature.x;
		delete feature.y;
	}
	cube.parameters['cube-1.anchored'] = 0;
	anchorCorners(cube);
	expect(cube.parameters['cube-1.x'] || cube.parameters['cube-1.y']).toBeDefined();
});

test('loose extrudes split with their sketches, and unnamed cuts rebuild', () => {
	let document = applyCommand(createBlank('part-3', 'Part'), { command: 'sketch' });
	document = editSketch(document, { rectangle: { x1: 0, y1: 0, x2: 8, y2: 6 } });
	document = applyCommand(document, { command: 'extrude', distance: 4 });
	document = applyCommand(document, { command: 'sketch' });
	document = editSketch(document, { rectangle: { x1: 0, y1: 0, x2: 6, y2: 4 } });
	document = applyCommand(document, { command: 'extrude', distance: 5 });
	const body = document.bodies[0];
	body.joined = false;
	body.kept = false;
	delete body.merged;
	if (document.bodies.length === 1) {
		expect(separateLooseSolids(document)).toBe(true);
		expect(document.bodies.length).toBeGreaterThan(1);
	}
	const cut = applyCommand(createBlank('part-4', 'Part'), { command: 'cube' });
	cut.features.push({ id: 'diff-1', type: 'diff', target: 'cube-1', tool: 'cube-1' });
	cut.bodies[0].features.push('diff-1');
	cut.bodies[0].mesh = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], groups: [{ id: 'cube-1.end', start: 0, count: 3 }] };
	expect(refreshFaceLabels(cut)).toBe(true);
	cut.bodies[0].merged = true;
	cut.bodies[0].apart = true;
	cut.features = cut.features.filter((feature) => feature.type !== 'diff');
	expect(recordMerges(cut)).toBe(true);
	expect(cut.bodies[0].apart).toBeUndefined();
	let split = applyCommand(createBlank('part-5', 'Part'), { command: 'cube' });
	split = applyCommand(split, { command: 'cube' });
	split = applyCommand(split, { command: 'fillet', radius: 1, target: 'cube-1' });
	split = applyCommand(split, { command: 'diff', target: 'cube-1', tool: 'cube-2' });
	split.bodies = [];
	expect(ensureBodies(split).changed).toBe(true);
	expect(split.bodies[0].features).toContain('fillet-1');
});
