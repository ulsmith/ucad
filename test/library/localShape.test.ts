import { expect, test } from '@jest/globals';
import { addShape, bodiesForParameters, bodyView, carriedCopy, consumedPart, duplicateCopied, duplicateShape, featureGhost, featureParents, ghostRecipe, groupGhost, meshWithout, meshWithoutParts, partHidden, partRangeMesh, poseShift, resultFeatureId, selectChain, shiftPlacedMesh, solidMates } from '@/library/localShape';
import { applyCommand, createBlank } from '@/kernel/Part';

const mesh = {
	positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 2, 0, 0, 3, 0, 0, 2, 1, 0],
	indices: [0, 1, 2, 3, 4, 5],
	groups: [
		{ id: 'extrude-1.side', start: 0, count: 3 },
		{ id: 'loft-1.body', start: 3, count: 3 },
	],
};

test('a pose shift moves one solid and leaves the other', () => {
	const mesh = {
		positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 10, 0, 0, 11, 0, 0, 10, 1, 0],
		indices: [0, 1, 2, 3, 4, 5],
		groups: [
			{ id: 'cube-1.side', start: 0, count: 3 },
			{ id: 'cube-2.side', start: 3, count: 3 },
		],
	};
	const moved = shiftPlacedMesh(mesh, ['cube-1'], poseShift({ x: 0, y: 0, z: 0 }, { x: 4, y: 0, z: 0 }));
	expect(moved?.positions.slice(0, 9)).toEqual([4, 0, 0, 5, 0, 0, 4, 1, 0]);
	expect(moved?.positions.slice(9)).toEqual([10, 0, 0, 11, 0, 0, 10, 1, 0]);
});

test('a moved extrude ghost sits back on the sketch', () => {
	const moved = {
		positions: [25, 0, 0, 26, 0, 0, 25, 1, 0],
		indices: [0, 1, 2],
		groups: [{ id: 'extrude-1.side', start: 0, count: 3 }],
	};
	const ghost = featureGhost(moved, 'extrude-1', { x: 25, y: 0, z: 0 });
	expect(ghost.positions).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
	expect(featureGhost(moved, 'loft-1', { x: 0, y: 0, z: 0 })).toBe(null);
});

test('hiding an extrude leaves the loft', () => {
	const shown = meshWithout(mesh, ['extrude-1']);
	expect(shown.indices).toEqual([3, 4, 5]);
	expect(shown.groups).toEqual([{ id: 'loft-1.body', start: 0, count: 3 }]);
});

test('hiding the loft leaves the extrude', () => {
	const shown = meshWithout(mesh, ['loft-1']);
	expect(shown.indices).toEqual([0, 1, 2]);
	expect(shown.groups).toEqual([{ id: 'extrude-1.side', start: 0, count: 3 }]);
});

test('a fused mesh without feature names is left for the caller', () => {
	expect(meshWithout({ ...mesh, groups: [{ id: '', start: 0, count: 6 }] }, ['extrude-1'])).toBe(undefined);
});

test('hiding every named solid removes the mesh', () => {
	expect(meshWithout(mesh, ['extrude-1', 'loft-1'])).toBe(null);
});

const placement = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };

test('a hidden extrude beside a loft is the only thing left out', () => {
	const features = [
		{ id: 'sketch-1', type: 'sketch' },
		{ id: 'sketch-2', type: 'sketch' },
		{ id: 'loft-1', type: 'loft', sketches: ['sketch-1', 'sketch-2'] },
		{ id: 'extrude-1', type: 'extrude', sketch: 'sketch-1', mode: 'new' },
	];
	const body = { id: 'body-1', features: ['sketch-1', 'sketch-2', 'loft-1', 'extrude-1'], placement, apart: true };
	expect(bodyView(body, features, [body], [], ['sketch-1', 'sketch-2', 'extrude-1'])).toEqual({ hidden: ['extrude-1'], shown: ['loft-1'] });
	expect(bodyView(body, features, [body], [], ['loft-1'])).toEqual({ hidden: ['loft-1'], shown: ['extrude-1'] });
});

test('an open merge keeps a hidden member, and a shut merge uses that eye', () => {
	const features = [
		{ id: 'cube-1', type: 'cube', mode: 'new' },
		{ id: 'cube-2', type: 'cube', mode: 'fuse' },
		{ id: 'merge-1', type: 'merge', target: 'cube-1', tool: 'cube-2' },
	];
	const body = { id: 'body-1', features: ['cube-1', 'cube-2', 'merge-1'], placement, merged: true };
	expect(bodyView(body, features, [body], [], [])).toEqual({ hidden: [], shown: ['cube-1', 'cube-2'] });
	expect(bodyView(body, features, [body], [], ['cube-2'])).toEqual({ hidden: [], shown: ['cube-1', 'cube-2'] });
	expect(bodyView(body, features, [body], ['cube-1'], ['merge-1', 'cube-2'])).toEqual({ hidden: ['merge-1'], shown: [] });
	expect(partHidden('cube-1', features, [body], ['cube-1'], ['merge-1', 'cube-2'])).toBe(false);
	expect(partHidden('cube-2', features, [body], ['cube-1'], ['merge-1', 'cube-2'])).toBe(true);
});

test('a chamfer on one cube leaves the other cube beside it', () => {
	const features = [
		{ id: 'cube-1', type: 'cube', mode: 'new' },
		{ id: 'cube-2', type: 'cube', mode: 'new' },
		{ id: 'chamfer-1', type: 'chamfer', edge: 'cube-2.edge' },
	];
	const body = { id: 'body-1', features: ['cube-1', 'cube-2', 'chamfer-1'], placement };
	const parents = featureParents(features, [body]);
	expect(parents.get('cube-1')).toBe(undefined);
	expect(parents.get('cube-2')).toBe('chamfer-1');
	expect(bodyView(body, features, [body], [], [])).toEqual({ hidden: [], shown: ['cube-1', 'chamfer-1'] });
});

test('a round on a diff leaves the solid beside that diff', () => {
	const features = [
		{ id: 'cube-1', type: 'cube', mode: 'new' },
		{ id: 'cube-2', type: 'cube', mode: 'tool' },
		{ id: 'diff-1', type: 'diff', target: 'cube-1', tool: 'cube-2' },
		{ id: 'prism-1', type: 'prism', mode: 'new' },
		{ id: 'fillet-1', type: 'fillet', edge: 'diff-1.edge' },
	];
	const body = { id: 'body-1', features: features.map((feature) => feature.id), placement };
	const parents = featureParents(features, [body]);
	expect(parents.get('cube-1')).toBe('diff-1');
	expect(parents.get('diff-1')).toBe('fillet-1');
	expect(parents.get('prism-1')).toBe(undefined);
	expect(bodyView(body, features, [body], [], [])).toEqual({ hidden: [], shown: ['prism-1', 'fillet-1'] });
});

test('shapes used up by a diff or a fillet do not count as hidden', () => {
	const features = [
		{ id: 'cube-1', type: 'cube', mode: 'new' },
		{ id: 'cube-2', type: 'cube', mode: 'tool' },
		{ id: 'diff-1', type: 'diff', target: 'cube-1', tool: 'cube-2' },
		{ id: 'fillet-1', type: 'fillet' },
	];
	const body = { id: 'body-1', features: ['cube-1', 'cube-2', 'diff-1', 'fillet-1'], placement };
	expect(bodyView(body, features, [body], [], [])).toEqual({ hidden: [], shown: ['fillet-1'] });
});

test('hiding a diff beside other solids leaves those solids', () => {
	const features = [
		{ id: 'loft-1', type: 'loft' },
		{ id: 'extrude-1', type: 'extrude', mode: 'new' },
		{ id: 'cube-1', type: 'cube', mode: 'tool' },
		{ id: 'cube-2', type: 'cube', mode: 'new' },
		{ id: 'diff-1', type: 'diff', target: 'cube-2', tool: 'cube-1' },
		{ id: 'prism-1', type: 'prism', mode: 'new' },
	];
	const body = { id: 'body-1', features: features.map((feature) => feature.id), placement, apart: true };
	const parents = featureParents(features, [body]);
	expect(resultFeatureId(body, features, parents)).toBe('');
	expect(bodyView(body, features, [body], [], ['diff-1'])).toEqual({ hidden: ['diff-1'], shown: ['loft-1', 'extrude-1', 'prism-1'] });
	const cut = {
		positions: mesh.positions,
		indices: [0, 1, 2, 3, 4, 5, 0, 1, 2],
		groups: [
			{ id: 'loft-1.body', start: 0, count: 3 },
			{ id: 'extrude-1.side', start: 3, count: 3 },
			{ id: 'diff-1.body', start: 6, count: 3 },
		],
	};
	const shown = meshWithout(cut, ['diff-1']);
	expect(shown.groups.map((group) => group.id)).toEqual(['loft-1.body', 'extrude-1.side']);
});

test('a diff that is the only solid still stands for the body', () => {
	const features = [
		{ id: 'cube-1', type: 'cube', mode: 'new' },
		{ id: 'cube-2', type: 'cube', mode: 'tool' },
		{ id: 'diff-1', type: 'diff', target: 'cube-1', tool: 'cube-2' },
	];
	const body = { id: 'body-1', features: features.map((feature) => feature.id), placement };
	expect(resultFeatureId(body, features, featureParents(features, [body]))).toBe('diff-1');
});

test('a hidden body shows nothing', () => {
	const features = [{ id: 'extrude-1', type: 'extrude', sketch: 'sketch-1' }];
	const body = { id: 'body-1', features: ['extrude-1'], placement };
	expect(bodyView(body, features, [body], [], ['body-1'])).toEqual({ hidden: ['extrude-1'], shown: [] });
});

test('revealing a consumed cube does not put it on the body, and a hidden parent stays hidden', () => {
	const features = [
		{ id: 'cube-1', type: 'cube', mode: 'new' },
		{ id: 'cube-2', type: 'cube', mode: 'tool' },
		{ id: 'chamfer-1', type: 'chamfer', edge: 'cube-2.edge' },
		{ id: 'diff-1', type: 'diff', target: 'cube-1', tool: 'chamfer-1' },
	];
	const body = { id: 'body-1', features: features.map((feature) => feature.id), placement };
	expect(consumedPart('cube-1', features, [body])).toBe(true);
	expect(consumedPart('chamfer-1', features, [body])).toBe(true);
	expect(consumedPart('diff-1', features, [body])).toBe(false);
	expect(partHidden('cube-1', features, [body], [], [])).toBe(true);
	expect(partHidden('chamfer-1', features, [body], [], [])).toBe(true);
	expect(partHidden('cube-1', features, [body], ['cube-1'], [])).toBe(true);
	expect(partHidden('chamfer-1', features, [body], ['chamfer-1'], ['diff-1'])).toBe(false);
	expect(partHidden('diff-1', features, [body], ['chamfer-1'], ['diff-1'])).toBe(true);
	expect(bodyView(body, features, [body], ['chamfer-1'], [])).toEqual({ hidden: [], shown: ['diff-1'] });
	expect(bodyView(body, features, [body], ['chamfer-1'], ['diff-1'])).toEqual({ hidden: ['diff-1'], shown: [] });
});

test('a revealed member stays off an open diff, and comes back once the diff is hidden', () => {
	const features = [
		{ id: 'cube-1', type: 'cube', mode: 'new' },
		{ id: 'cube-2', type: 'cube', mode: 'tool' },
		{ id: 'diff-1', type: 'diff', target: 'cube-1', tool: 'cube-2' },
	];
	const body = { id: 'body-1', features: features.map((feature) => feature.id), placement };
	expect(bodyView(body, features, [body], ['cube-2'], [])).toEqual({ hidden: [], shown: ['diff-1'] });
	expect(partHidden('cube-2', features, [body], ['cube-2'], [])).toBe(true);
	expect(partHidden('cube-2', features, [body], ['cube-2'], ['diff-1'])).toBe(false);
	expect(bodyView(body, features, [body], ['cube-2'], ['diff-1'])).toEqual({ hidden: ['diff-1'], shown: [] });
});

test('a chamfer ghost rebuilds the trimmed cube, and a diff ghost includes that chamfer', () => {
	const document = {
		id: 'part-1',
		parameters: { 'cube-1.x': 0, 'cube-2.x': 10, 'chamfer-1.distance': 2 },
		features: [
			{ id: 'cube-1', type: 'cube', mode: 'new', x: 'cube-1.x' },
			{ id: 'cube-2', type: 'cube', mode: 'tool', x: 'cube-2.x' },
			{ id: 'chamfer-1', type: 'chamfer', edge: 'cube-2.edge', distance: 'chamfer-1.distance' },
			{ id: 'diff-1', type: 'diff', target: 'cube-1', tool: 'chamfer-1' },
		],
		bodies: [{ id: 'body-1', features: ['cube-1', 'cube-2', 'chamfer-1', 'diff-1'], placement }],
	};
	const chamfer = ghostRecipe(document, 'chamfer-1');
	expect(chamfer.steps.map((step) => step.op)).toEqual(['primitive', 'chamfer']);
	expect(chamfer.steps[0].name).toBe('cube-2');
	expect(chamfer.steps[1].owner).toBe('cube-2');
	expect(chamfer.steps[1].inputs).toEqual(['cube-2']);
	const cut = ghostRecipe(document, 'diff-1');
	expect(cut.steps.map((step) => step.op)).toEqual(['primitive', 'primitive', 'chamfer', 'diff']);
	expect(cut.steps[3].tool).toBe('chamfer-1');
	expect(cut.steps[3].inputs).toEqual(['cube-1', 'chamfer-1']);
	const mesh = {
		positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1],
		indices: [0, 1, 2, 3, 4, 5],
		groups: [],
		parts: [{ id: 'merge-1', start: 0, count: 3 }, { id: 'cube-3', start: 3, count: 3 }],
	};
	const range = partRangeMesh(mesh, 'merge-1');
	expect(range.indices).toEqual([0, 1, 2]);
	expect(partRangeMesh(mesh, 'cube-1')).toBe(null);
});

test('a moved group ghost turns back through its pose', () => {
	const moved = {
		positions: [10, 0, 0, 11, 0, 0, 10, 1, 0],
		indices: [0, 1, 2],
		groups: [{ id: 'cube-1.side', start: 0, count: 3 }],
	};
	const ghost = groupGhost(moved, ['cube-1'], { x: 10, y: 0, z: 0, rz: 90 });
	expect(ghost?.positions[0]).toBeCloseTo(0);
	expect(groupGhost(moved, [], { x: 0 })).toBe(null);
});

test('a copied cube keeps its oval size, and a merge can take another cube', () => {
	const document = applyCommand(createBlank('part-1', 'Part'), { command: 'cylinder' });
	document.parameters['cylinder-1.oval'] = 1;
	document.parameters['cylinder-1.radiusY'] = 6;
	const copied = duplicateShape(document, 'cylinder-1');
	expect(copied?.document.parameters['cylinder-2.oval']).toBe(1);
	expect(copied?.document.parameters['cylinder-2.radiusY']).toBe(6);
	expect(duplicateShape(document, 'missing')).toBe(null);
	let pair = applyCommand(createBlank('part-2', 'Part'), { command: 'cube' });
	pair = applyCommand(pair, { command: 'cube', into: pair.bodies[0].id });
	pair = applyCommand(pair, { command: 'merge' });
	expect(solidMates(pair, 'cube-1')).toBe(2);
	const added = addShape(pair, 'cube', 'merge-1');
	expect(added.document.features.find((feature) => feature.id === added.featureId)?.mode).toBe('tool');
	const bodyCopy = duplicateCopied(pair, pair.bodies[0].id);
	expect(bodyCopy?.document.bodies.length).toBeGreaterThan(pair.bodies.length);
});

test('a ghost can turn back around X and Y, and a thread copy keeps its form', () => {
	const moved = {
		positions: [0, 10, 0, 0, 11, 0, 1, 10, 0],
		indices: [0, 1, 2],
		groups: [{ id: 'cube-1.side', start: 0, count: 3 }],
	};
	expect(groupGhost(moved, ['cube-1'], { y: 10, rx: 90, ry: 0 })?.positions.length).toBe(9);
	expect(groupGhost(moved, ['cube-1'], { ry: 90 })?.positions.length).toBe(9);
	const document = applyCommand(createBlank('part-3', 'Part'), { command: 'thread' });
	document.parameters['thread-1.x'] = 4;
	const thread = document.features[0];
	if (thread.type === 'thread') thread.x = 'thread-1.x';
	const copied = duplicateShape(document, 'thread-1', 'folder-1');
	expect(copied?.document.parameters['thread-2.form']).toBe(0);
	expect(copied?.document.features.find((feature) => feature.id === 'thread-2')?.folder).toBe('folder-1');
	const added = addShape(createBlank('part-4', 'Part'), 'thread');
	expect(added.document.parameters['thread-1.starts']).toBe(1);
	const prism = addShape(createBlank('part-5', 'Part'), 'prism');
	expect(prism.document.parameters['prism-1.centered']).toBe(1);
	const host = applyCommand(createBlank('part-6', 'Part'), { command: 'cube' });
	const into = addShape(host, 'cylinder', host.bodies[0].id);
	expect(into.bodyId).toBe(host.bodies[0].id);
});

test('hidden parts drop out of a mesh, and a copied sketch keeps its sizes', () => {
	const packed = {
		positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 2, 0, 0, 3, 0, 0, 2, 1, 0],
		indices: [0, 1, 2, 3, 4, 5],
		groups: [
			{ id: 'cube-1.end', start: 0, count: 3 },
			{ id: 'cube-2.end', start: 3, count: 3 },
		],
		parts: [
			{ id: 'cube-1', start: 0, count: 3 },
			{ id: 'cube-2', start: 3, count: 3 },
		],
	};
	expect(meshWithoutParts(packed, ['cube-2'])?.indices).toEqual([0, 1, 2]);
	expect(meshWithoutParts(packed, ['cube-1', 'cube-2'])).toBeNull();
	let document = applyCommand(createBlank('part-7', 'Part'), { command: 'cube' });
	document = applyCommand(document, { command: 'fillet', radius: 1 });
	const fillet = document.features.find((feature) => feature.type === 'fillet');
	if (fillet && fillet.type === 'fillet') {
		fillet.edges = [{ id: 'e1', at: [0, 0, 0], along: [0, 0, 1], amount: 'fillet-1.e1', mode: 'edge', amount2: 'fillet-1.e1.b', flip: true }];
		document.parameters['fillet-1.e1'] = 1;
		document.parameters['fillet-1.e1.b'] = 0.4;
	}
	expect(ghostRecipe(document, fillet?.id || '')?.steps.some((step) => step.op === 'fillet')).toBe(true);
	document = applyCommand(document, { command: 'cube', into: document.bodies[0].id });
	document = applyCommand(document, { command: 'merge' });
	const merge = document.features.find((feature) => feature.type === 'merge');
	expect(ghostRecipe(document, merge?.id || '')?.steps.some((step) => step.op === 'merge')).toBe(true);
	document = applyCommand(document, { command: 'sketch' });
	const sketch = document.features.find((feature) => feature.type === 'sketch');
	expect(bodiesForParameters(document, [`${sketch?.id}.x`])).toContain(document.bodies.find((body) => body.features.includes(sketch?.id || ''))?.id);
	if (sketch && sketch.type === 'sketch') {
		sketch.constraints = [{ id: 'c-1', type: 'distance', a: 'line-1-p0', b: 'line-1-p1', value: 'sketch-1.gap' }];
		document.parameters['sketch-1.gap'] = 8;
	}
	const carried = carriedCopy(document, [sketch?.id || '']);
	expect(carried?.parameters['sketch-1.gap']).toBe(8);
	expect(selectChain(document.features, document.bodies, fillet?.id || '').length).toBeGreaterThan(1);
	const copied = duplicateCopied(createBlank('part-8', 'Other'), sketch?.id || '', '', '', document);
	expect(copied?.document.features.some((feature) => feature.type === 'sketch')).toBe(true);
});
