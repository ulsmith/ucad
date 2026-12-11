import { expect, test } from '@jest/globals';
import { closestOnCurve, curveAt, curveLength, curveSamples } from '@/kernel/curve';

const line = [
	{ x: 0, y: 0 },
	{ x: 10, y: 0 },
];
const bend = [
	{ x: 0, y: 0 },
	{ x: 5, y: 0 },
	{ x: 10, y: 4 },
];

test('two handles sample a straight run and a bend leaves the chord', () => {
	expect(curveSamples(null)).toEqual([]);
	expect(curveSamples([{ x: 0, y: 0 }])).toEqual([]);
	const samples = curveSamples(line, 0);
	expect(samples[0]).toMatchObject({ x: 0, y: 0, span: 0 });
	expect(samples.at(-1)).toMatchObject({ x: 10, y: 0, span: 0 });
	expect(curveLength(line)).toBeCloseTo(10, 4);
	expect(curveAt(bend, 0, 0.5).y).not.toBe(0);
	expect(curveLength(bend)).toBeGreaterThan(10);
});

test('a click lands on the nearest span', () => {
	expect(closestOnCurve([{ x: 1, y: 1 }], 0, 0)).toBeNull();
	const hit = closestOnCurve(line, 4, 3);
	expect(hit?.x).toBeCloseTo(4, 1);
	expect(hit?.y).toBeCloseTo(0, 1);
	expect(hit?.after).toBe(0);
	expect(hit?.near).toBeGreaterThan(0);
	expect(closestOnCurve(bend, 5, 2)?.after).toBeGreaterThanOrEqual(0);
});
