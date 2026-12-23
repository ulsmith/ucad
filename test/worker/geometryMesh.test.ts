import { expect, test } from '@jest/globals';

(globalThis as typeof globalThis & { self: { onmessage: ((event: { data: unknown }) => Promise<void> | void) | null; postMessage: (message: unknown) => void } }).self = {
	onmessage: null,
	postMessage() {},
};

test('merging a large coplanar face keeps every triangle', async () => {
	await import('@/worker/geometry');
	const { mergeFaceGroups } = await import('@/worker/geometryMesh');
	const positions: number[] = [];
	const indices: number[] = [];
	const columns = 300;
	const rows = 100;
	for (let y = 0; y <= rows; y++) {
		for (let x = 0; x <= columns; x++) positions.push(x, y, 0);
	}
	const vertex = (x: number, y: number) => y * (columns + 1) + x;
	for (let y = 0; y < rows; y++) {
		for (let x = 0; x < columns; x++) {
			const a = vertex(x, y);
			const b = vertex(x + 1, y);
			const c = vertex(x + 1, y + 1);
			const d = vertex(x, y + 1);
			indices.push(a, b, c, a, c, d);
		}
	}
	const split = indices.length / 2;
	const groups = [
		{ id: 'diff-11.side', start: 0, count: split },
		{ id: 'diff-11.side', start: split, count: indices.length - split },
	];
	const merged = mergeFaceGroups(positions, indices, groups);
	expect(indices.length).toBe(columns * rows * 6);
	expect(indices.length).toBeGreaterThan(170000);
	expect(merged).toEqual([{ id: 'diff-11.side', start: 0, count: indices.length }]);
});
