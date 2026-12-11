import { expect, test } from '@jest/globals';
import { resolveHitId } from '@/component/view/facePick';

const big = { id: 'cube-1', min: [0, 0, 0], max: [40, 40, 20] };
const small = { id: 'cube-2', min: [10, 10, 20], max: [20, 20, 30] };

test('a separate shape keeps the face it was clicked on, even inside another shape box', () => {
	expect(resolveHitId('cube-1.end', { x: 15, y: 15, z: 20 }, [big, small])).toBe('cube-1.end');
});

test('a merge lets the click point pick the shape when one face covers two', () => {
	expect(resolveHitId('cube-1.end', { x: 15, y: 15, z: 20 }, [big, small], true)).toBe('cube-2.side');
	expect(resolveHitId('cube-2.end', { x: 15, y: 15, z: 30 }, [big, small], true)).toBe('cube-2.end');
});

test('an unnamed face falls back to the shape box under the click', () => {
	expect(resolveHitId('', { x: 30, y: 30, z: 5 }, [big, small])).toBe('cube-1.side');
	expect(resolveHitId('', { x: 90, y: 0, z: 0 }, [big, small])).toBe('');
});

test('a turned solid is tested in its own box', () => {
	const turned = { id: 'cube-1', min: [-1, -1, -1], max: [1, 1, 1], origin: [5, 5, 5], turn: [30, 45, 60] };
	expect(resolveHitId('', { x: 5, y: 5, z: 5 }, [turned])).toBe('cube-1.side');
	expect(resolveHitId('cube-1.end', { x: 5, y: 5, z: 5 }, [turned, { ...turned, id: 'cube-2' }], true)).toBe('cube-1.end');
	const padded = { id: 'cube-1', min: [-1, -1, -1], max: [1, 1, 1], turn: [360, 0, 0] };
	expect(resolveHitId('', { x: 1.2, y: 0, z: 0 }, [padded])).toBe('cube-1.side');
	expect(resolveHitId('', { x: 3, y: 0, z: 0 }, [padded])).toBe('');
});
