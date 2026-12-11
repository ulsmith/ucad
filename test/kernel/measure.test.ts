import { expect, test } from '@jest/globals';
import { axisSnap, describeMeasure, formatMeasure, roundMeasure } from '@/kernel/measure';

test('a measure rounds half up and drops a value that is not a number', () => {
	expect(roundMeasure(84.99999999999999)).toBe(85);
	expect(roundMeasure(1.23456)).toBe(1.2346);
	expect(Number.isNaN(roundMeasure(Number.NaN))).toBe(true);
	expect(formatMeasure(1.5)).toBe('1.5');
	expect(formatMeasure(Number.POSITIVE_INFINITY)).toBe('');
});

test('a line that already runs with an axis is named that way', () => {
	expect(describeMeasure({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 10 }).text).toBe('10 mm vertical');
	expect(describeMeasure({ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }).text).toBe('10 mm horizontal');
	expect(describeMeasure({ x: 0, y: 0, z: 0 }, { x: 10, y: 10, z: 0 }).text).toMatch(/^14\.1421 mm$/);
});

test('parallel faces report the gap, and angled faces add the angle', () => {
	const up = { kind: 'face', x: 0, y: 0, z: 0, normal: [0, 0, 2] };
	const top = { kind: 'face', x: 0, y: 0, z: 8, normal: [0, 0, 1] };
	expect(describeMeasure(up, top).text).toBe('8 mm face to face');
	const offset = { kind: 'face', x: 20, y: 0, z: 8, normal: [0, 0, 1] };
	expect(describeMeasure(up, offset).text).toBe('21.5407 mm');
	const wall = { kind: 'face', x: 0, y: 0, z: 0, normal: [1, 0, 0] };
	expect(describeMeasure(up, wall).text).toMatch(/90° between faces/);
	expect(describeMeasure(up, { x: 0, y: 0, z: 5 }).text).toBe('5 mm to face');
	expect(describeMeasure({ x: 0, y: 0, z: 0 }, { kind: 'face', x: 4, y: 0, z: 0, normal: [0, 0, 0] }).text).toMatch(/mm horizontal/);
	expect(describeMeasure({ kind: 'face', x: 0, y: 0, z: 0, normal: [0, 0, 1] }, { x: 30, y: 0, z: 1 }).text).toMatch(/^30/);
});

test('a snap locks a near axis and leaves a diagonal alone', () => {
	expect(axisSnap(null, { x: 1, y: 0, z: 0 }, 1)).toBeNull();
	expect(axisSnap({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 1)?.axis).toBe('');
	expect(axisSnap({ x: 0, y: 0, z: 0 }, { x: 10, y: 0.1, z: 0 }, 1)).toMatchObject({ x: 10, y: 0, z: 0, axis: 'x' });
	expect(axisSnap({ x: 0, y: 0, z: 0 }, { x: 0.1, y: 10, z: 0 }, 1)).toMatchObject({ axis: 'y' });
	expect(axisSnap({ x: 0, y: 0, z: 0 }, { x: 0, y: 0.1, z: 10 }, 1)).toMatchObject({ axis: 'z' });
	expect(axisSnap({ x: 0, y: 0, z: 0 }, { x: 10, y: 10, z: 0 }, 0.2)?.axis).toBe('');
});
