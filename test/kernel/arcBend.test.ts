import { expect, test } from '@jest/globals';
import { advanceSweep, arcApex, arcControl, arcCrown, arcPath, biasFraction, centerArc, circleHits, loopArc, onUniformArc, sagittaOf, segmentCircleHits, storedBias, uniformArc, uniformCircle } from '@/kernel/arcBend';

const a = { x: 0, y: 0 };
const b = { x: 10, y: 0 };

test('bias stays near zero at the middle and grows toward an end', () => {
	expect(sagittaOf(a, b, { x: 5, y: 4 })).toBeCloseTo(4, 5);
	expect(storedBias(0.02)).toBe(0);
	expect(storedBias(90)).toBe(84);
	expect(storedBias('nope')).toBe(0);
	expect(uniformArc(0)).toBe(true);
	expect(biasFraction(0)).toBe(0.5);
	expect(biasFraction(50)).toBeCloseTo(0.75, 5);
	expect(arcCrown(a, b, { x: 5, y: 4 })).toBe(0);
	expect(arcCrown(a, b, { x: 9, y: 4 })).toBeGreaterThan(0);
	expect(arcCrown(a, b, { x: 9, y: 4 }, false)).not.toBe(0);
	expect(arcCrown({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 1 })).toBe(-84);
});

test('a uniform arc is a circle and a biased arc peaks toward one end', () => {
	const apex = arcApex(a, b, 4, 0);
	expect(apex.x).toBeCloseTo(5, 4);
	expect(apex.y).toBeCloseTo(4, 4);
	expect(arcControl(a, b, 4, 40).x).toBeGreaterThan(5);
	const flat = arcPath(a, b, 0);
	expect(flat).toEqual([a, b]);
	const round = arcPath(a, b, 4, 4);
	expect(round).toHaveLength(5);
	expect(round[2].y).toBeGreaterThan(0);
	const biased = arcPath(a, b, 4, 4, 40);
	expect(biased[2].x).not.toBeCloseTo(round[2].x, 1);
	expect(loopArc(b, 2, 10, false).sagitta).toBe(-2);
	expect(loopArc(b, 2, 0).bias).toBeUndefined();
	expect(uniformCircle(a, b, 0)).toBeNull();
	const circle = uniformCircle(a, b, 4);
	expect(circle?.radius).toBeGreaterThan(4);
	expect(onUniformArc(a, b, 4, apex)).toBe(true);
	expect(onUniformArc(a, b, 4, { x: 5, y: 0 })).toBe(false);
	expect(onUniformArc(a, b, 0, apex)).toBe(false);
});

test('a centre arc, a sweep, and circle crossings', () => {
	expect(centerArc({ x: 0, y: 0 }, { x: 0, y: 0 }, 1)).toBeNull();
	expect(centerArc({ x: 0, y: 0 }, { x: 1, y: 0 }, Number.NaN)).toBeNull();
	expect(centerArc({ x: 0, y: 0 }, { x: 1, y: 0 }, 0)).toBeNull();
	expect(centerArc({ x: 0, y: 0 }, { x: 1, y: 0 }, Math.PI * 2)).toBeNull();
	const arc = centerArc({ x: 0, y: 0 }, { x: 1, y: 0 }, Math.PI / 2);
	expect(arc?.end.y).toBeCloseTo(1, 5);
	expect(advanceSweep(Number.NaN, 0, 1)).toEqual({ angle: Number.NaN, sweep: 0 });
	const stepped = advanceSweep(0, 0, Math.PI * 1.5);
	expect(stepped.sweep).toBeLessThan(0);
	expect(Math.abs(stepped.sweep)).toBeLessThan(Math.PI * 2);
	expect(segmentCircleHits({ x: 0, y: 0 }, 1, { x: 2, y: 2 }, { x: 3, y: 3 })).toEqual([]);
	expect(segmentCircleHits({ x: 0, y: 0 }, 1, { x: 1, y: 0 }, { x: 1, y: 0 })).toEqual([{ x: 1, y: 0 }]);
	expect(segmentCircleHits({ x: 0, y: 0 }, 1, { x: -2, y: 0 }, { x: 2, y: 0 })).toHaveLength(2);
	expect(circleHits({ x: 0, y: 0 }, 0, { x: 1, y: 0 }, 1)).toEqual([]);
	expect(circleHits({ x: 0, y: 0 }, 1, { x: 5, y: 0 }, 1)).toEqual([]);
	expect(circleHits({ x: 0, y: 0 }, 2, { x: 0.2, y: 0 }, 1)).toEqual([]);
	expect(circleHits({ x: 0, y: 0 }, 1, { x: 2, y: 0 }, 1)).toHaveLength(1);
	expect(circleHits({ x: 0, y: 0 }, 2, { x: 2, y: 0 }, 2)).toHaveLength(2);
});
