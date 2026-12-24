import { expect, test } from '@jest/globals';
import { applyMatrix, recipeShift, shiftMesh } from '@/kernel/recipeShift';

const cube = (name: string, extra: Record<string, number> = {}) => ({
	op: 'primitive',
	name,
	shape: 'cube',
	mode: 'new',
	width: 20,
	depth: 20,
	height: 20,
	...extra,
});

test('a slide of every posed solid is one rigid shift', () => {
	const before = { steps: [cube('cube-1'), cube('cube-2', { x: 30 })] };
	const after = { steps: [cube('cube-1', { x: 4 }), cube('cube-2', { x: 34 })] };
	const matrix = recipeShift(before, after);
	expect(matrix).toBeTruthy();
	expect(applyMatrix(matrix as number[], [0, 0, 0])).toEqual([4, 0, 0]);
	expect(applyMatrix(matrix as number[], [30, 1, 2])).toEqual([34, 1, 2]);
});

test('moving one solid of a pair is not a rigid shift', () => {
	const before = { steps: [cube('cube-1'), cube('cube-2', { x: 30 })] };
	const after = { steps: [cube('cube-1', { x: 4 }), cube('cube-2', { x: 30 })] };
	expect(recipeShift(before, after)).toBeNull();
});

test('a size change is not a rigid shift', () => {
	expect(recipeShift({ steps: [cube('cube-1')] }, { steps: [{ ...cube('cube-1'), width: 24 }] })).toBeNull();
});

test('chamfer picks have to follow the same shift', () => {
	const before = {
		steps: [
			cube('cube-1'),
			{ op: 'chamfer', name: 'chamfer-1', distance: 1, atZ: 0, owner: 'cube-1', picks: [{ at: [20, 0, 10], along: [0, 0, 1], amount: 1 }] },
		],
	};
	const after = {
		steps: [
			cube('cube-1', { x: 5 }),
			{ op: 'chamfer', name: 'chamfer-1', distance: 1, atZ: 0, owner: 'cube-1', picks: [{ at: [25, 0, 10], along: [0, 0, 1], amount: 1 }] },
		],
	};
	expect(recipeShift(before, after)).toBeTruthy();
	after.steps[1] = { op: 'chamfer', name: 'chamfer-1', distance: 1, atZ: 0, owner: 'cube-1', picks: [{ at: [20, 0, 10], along: [0, 0, 1], amount: 1 }] };
	expect(recipeShift(before, after)).toBeNull();
});

test('shiftMesh moves every vertex', () => {
	const matrix = recipeShift({ steps: [cube('cube-1')] }, { steps: [cube('cube-1', { x: 3, y: 1 })] });
	const moved = shiftMesh({ positions: [0, 0, 0, 2, 0, 0], indices: [0, 1, 0], groups: [] }, matrix as number[]);
	expect(moved?.positions).toEqual([3, 1, 0, 5, 1, 0]);
});
