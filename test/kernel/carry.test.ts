import { expect, test } from '@jest/globals';
import { closedFeatureIds } from '@/kernel/carry';

test('a copied solid brings the sketch and the face it still refers to', () => {
	const features = [
		{ id: 'sketch-1', type: 'sketch', face: 'cube-1.end' },
		{ id: 'cube-1', type: 'cube' },
		{ id: 'extrude-1', type: 'extrude', sketch: 'sketch-1', tools: ['cube-1.side'] },
	];
	expect(closedFeatureIds(features, ['extrude-1'])).toEqual(['sketch-1', 'cube-1', 'extrude-1']);
	expect(closedFeatureIds(features, ['extrude-1'], ['extrude-1', 'cube-1'])).toEqual(['sketch-1', 'extrude-1', 'cube-1']);
	expect(closedFeatureIds(features, [''])).toEqual([]);
	expect(closedFeatureIds(features, ['missing'])).toEqual([]);
});

