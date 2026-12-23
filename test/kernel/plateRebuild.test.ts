import { expect, test } from '@jest/globals';
import { packMeshes } from '@/kernel/plateRebuild';

test('packing a large body mesh keeps every vertex', () => {
	const positions = Array.from({ length: 180000 }, (_, index) => index);
	const packed = packMeshes([
		{ positions, indices: [0, 1, 2], groups: [{ id: 'merge-8.body', start: 0, count: 3 }] },
		{ positions: [1, 2, 3], indices: [0, 0, 0], groups: [{ id: 'cylinder-11.body', start: 0, count: 3 }] },
	]);
	expect(packed.positions.length).toBe(180003);
	expect(packed.positions[179999]).toBe(179999);
	expect(packed.indices).toEqual([0, 1, 2, 60000, 60000, 60000]);
});
