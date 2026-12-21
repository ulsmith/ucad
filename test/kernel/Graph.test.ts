import { expect, test } from '@jest/globals';
import { applyCommand, createBlank } from '@/kernel/Part';
import { affectedByParameters, affectedFeatures, earlierFeatures, featureEdges, isPlacedSolid, isPrimitive } from '@/kernel/Graph';

const sketch = {
	id: 'sketch-1',
	type: 'sketch',
	constraints: [
		{ id: 'wide', type: 'distance', a: 'a', b: 'b', value: 'width' },
		{ id: 'flat', type: 'horizontal', line: 'bottom' },
	],
	items: [{ id: 'line-1', kind: 'line' }],
	entities: [],
};

const features = [
	sketch,
	{ id: 'extrude-1', type: 'extrude', sketch: 'sketch-1', distance: 'extrude-1.distance', x: 'extrude-1.x' },
	{ id: 'revolve-1', type: 'revolve', sketch: 'sketch-1', x: 'revolve-1.x' },
	{ id: 'sweep-1', type: 'sweep', sketch: 'sketch-1', radius: 'sweep-1.radius' },
	{ id: 'sheet-1', type: 'sheet', sketch: 'sketch-1', thickness: 'sheet-1.thickness', bends: [{ at: 'sheet-1.a', angle: 'sheet-1.b', radius: 'sheet-1.c' }] },
	{ id: 'loft-1', type: 'loft', sketches: ['sketch-1'], guide: 'sketch-2', distance: 'loft-1.distance' },
	{ id: 'hole-1', type: 'hole', face: 'extrude-1.end', profile: 'circle-1' },
	{ id: 'cut-1', type: 'cut', face: 'extrude-1.end', sketch: 'sketch-1' },
	{ id: 'fillet-1', type: 'fillet', edge: 'extrude-1.edge', radius: 'fillet-1.radius', edges: [{ amount: 'fillet-1.a', amount2: 'fillet-1.b' }] },
	{ id: 'chamfer-1', type: 'chamfer', edge: 'extrude-1.edge', distance: 'chamfer-1.distance', edges: [{ amount: 'chamfer-1.a' }] },
	{ id: 'shell-1', type: 'shell', face: 'extrude-1.end', wall: 'shell-1.wall' },
	{ id: 'slice-1', type: 'slice', target: 'extrude-1', start: 'slice-1.start', end: 'slice-1.end' },
	{ id: 'mirror-1', type: 'mirror', feature: 'extrude-1' },
	{ id: 'pattern-1', type: 'pattern', feature: 'extrude-1', spacing: 'pattern-1.spacing' },
	{ id: 'diff-1', type: 'diff', target: 'extrude-1', tool: 'cube-1', x: 'diff-1.x' },
	{ id: 'intersect-1', type: 'intersect', target: 'extrude-1', tool: 'cube-1' },
	{ id: 'merge-1', type: 'merge', target: 'extrude-1', tool: 'cube-1', tools: ['cube-1'] },
	{ id: 'cube-1', type: 'cube', width: 'cube-1.width', height: 'cube-1.height' },
	{ id: 'note-1', type: 'import' },
];

test('an extrude depends on its sketch, and a later solid depends on the one before it', () => {
	const edges = featureEdges(features as never, [{ features: ['sketch-1', 'extrude-1', 'cube-1'] }]);
	expect(edges).toContainEqual({ from: 'sketch-1', to: 'extrude-1' });
	expect(edges).toContainEqual({ from: 'extrude-1', to: 'cube-1' });
	expect(edges.some((edge) => edge.from === 'missing')).toBe(false);
	const again = featureEdges(features as never, [{ features: ['extrude-1', 'extrude-1'] }]);
	expect(again.filter((edge) => edge.from === 'extrude-1' && edge.to === 'extrude-1')).toEqual([]);
});

test('changing a parameter reaches the feature that reads it', () => {
	const hit = affectedByParameters(features as never, ['extrude-1.distance']);
	expect(hit.has('extrude-1')).toBe(true);
	expect(affectedByParameters(features as never, ['fillet-1.b']).has('fillet-1')).toBe(true);
	expect(affectedFeatures(features as never, []).size).toBe(0);
	const ordered = featureEdges(features as never, [{ features: ['sketch-1', 'extrude-1', 'cube-1'] }]);
	expect(ordered).toContainEqual({ from: 'extrude-1', to: 'cube-1' });
	expect(affectedFeatures(features as never, ['extrude-1'], [{ features: ['sketch-1', 'extrude-1', 'cube-1'] }]).has('cube-1')).toBe(true);
});

test('a merge has to follow both of its solids', () => {
	const earlier = earlierFeatures(features.find((feature) => feature.id === 'merge-1') as never, features as never);
	expect(earlier).toEqual(expect.arrayContaining(['extrude-1', 'cube-1']));
	expect(earlierFeatures(features[1] as never, features as never)).toContain('sketch-1');
});

test('a cube is a placed solid and a sketch is not', () => {
	const cube = applyCommand(createBlank('part-1', 'Part'), { command: 'cube' }).features[0];
	expect(isPrimitive(cube)).toBe(true);
	expect(isPlacedSolid(cube)).toBe(true);
	const sketch = applyCommand(createBlank('part-2', 'Part'), { command: 'sketch' }).features[0];
	expect(isPrimitive(sketch)).toBe(false);
	expect(isPlacedSolid(sketch)).toBe(false);
});
