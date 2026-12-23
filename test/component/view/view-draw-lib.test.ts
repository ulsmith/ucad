/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { selectionIndices } from '@/component/view/view-draw-lib';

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
