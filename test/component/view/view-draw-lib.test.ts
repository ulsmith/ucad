/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { meshKey, selectionIndices } from '@/component/view/view-draw-lib';

test('selecting a large part keeps every triangle', () => {
	const indices = Array.from({ length: 180000 }, (_, index) => index % 3);
	const mesh = {
		positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
		indices,
		groups: [],
		parts: [{ id: 'merge-8', start: 0, count: indices.length }],
	};
	const selected = selectionIndices(mesh, ['merge-8'], false, []);
	expect(selected?.length).toBe(180000);
	expect(selected?.[179999]).toBe(179999 % 3);
});

test('a mesh key follows the triangle lists, not the mesh object', () => {
	const positions = [0, 0, 0, 1, 0, 0, 0, 1, 0];
	const indices = [0, 1, 2];
	const first = meshKey({ positions, indices });
	expect(meshKey({ positions, indices, groups: [] })).toBe(first);
	expect(meshKey({ positions: [0, 0, 0, 2, 0, 0, 0, 1, 0], indices })).not.toBe(first);
});
