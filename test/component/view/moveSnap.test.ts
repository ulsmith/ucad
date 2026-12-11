import { expect, test } from '@jest/globals';
import { boundsAt, compose, snapMove, unrotate } from '@/component/view/moveSnap';

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

function box(minX, maxX, minY, maxY, minZ, maxZ) {
	return { minX, maxX, minY, maxY, minZ, maxZ };
}

test('bounds follow a translation', () => {
	const matrix = [1, 0, 0, 36, 0, 1, 0, 0, 0, 0, 1, 0];
	const bounds = boundsAt([-10, -10, 0, 10, 10, 20], matrix);
	expect(bounds).toEqual(box(26, 46, -10, 10, 0, 20));
});

test('a near face closes the gap', () => {
	const moving = box(5, 25, -10, 10, 0, 20);
	const other = box(26, 46, -10, 10, 0, 20);
	const snap = snapMove(moving, [{ box: other, name: 'cube-2' }], ['x', 'y'], 4);
	expect(snap.dx).toBe(1);
	expect(snap.dy).toBe(0);
	expect(snap.note).toBe('Snapped to the face of cube-2.');
});

test('a far face stays put', () => {
	const moving = box(-10, 10, -10, 10, 0, 20);
	const other = box(26, 46, -10, 10, 0, 20);
	const snap = snapMove(moving, [{ box: other, name: 'cube-2' }], ['x', 'y'], 8);
	expect(snap.dx).toBe(0);
	expect(snap.note).toBe('');
});

test('a narrower solid pulls the centre when that is closer than a face', () => {
	const moving = box(25, 45, -10, 10, 0, 20);
	const other = box(31, 41, -5, 5, 0, 20);
	const snap = snapMove(moving, [{ box: other, name: 'cube-2' }], ['x', 'y'], 4);
	expect(snap.dx).toBe(1);
	expect(snap.note).toBe('Snapped to the centre of cube-2.');
});

test('a lift stops on the top face', () => {
	const moving = box(-10, 10, -10, 10, 18, 38);
	const other = box(26, 46, -10, 10, 0, 20);
	const snap = snapMove(moving, [{ box: other, name: 'cube-2' }], ['z'], 4);
	expect(snap.dz).toBe(2);
	expect(snap.note).toBe('Snapped to the face of cube-2.');
});

test('two placements compose, and a nudge comes back to the solid', () => {
	const shift = [1, 0, 0, 10, 0, 1, 0, 0, 0, 0, 1, 0];
	const step = [1, 0, 0, 3, 0, 1, 0, 4, 0, 0, 1, 5];
	const placed = compose(shift, step);
	expect(placed[3]).toBe(13);
	expect(placed[7]).toBe(4);
	expect(placed[11]).toBe(5);
	expect(unrotate(identity, 2, 3, 4)).toEqual({ x: 2, y: 3, z: 4 });
	expect(boundsAt([], identity)).toBeNull();
});

test('a face on one axis and a centre on another snap together', () => {
	const moving = box(0, 10, 0, 10, 0, 10);
	const beside = box(12, 30, 100, 120, 0, 10);
	const centred = box(100, 110, -40, 52, 0, 10);
	const snap = snapMove(moving, [{ box: beside, name: 'cube-2' }, { box: centred, name: 'cube-2' }], ['x', 'y'], 4);
	expect(snap.dx).toBe(2);
	expect(snap.dy).toBe(1);
	expect(snap.note).toBe('Snapped to cube-2.');
	const other = snapMove(moving, [{ box: beside, name: 'Block' }, { box: centred, name: 'Wedge' }], ['x', 'y'], 4);
	expect(other.note).toBe('Snapped to another solid.');
});

test('identity bounds keep the local box', () => {
	const bounds = boundsAt([-10, -8, 0, 10, 8, 12], identity);
	expect(bounds.minY).toBe(-8);
	expect(bounds.maxZ).toBe(12);
});
