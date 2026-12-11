import { expect, test } from '@jest/globals';
import { cornerShift, prismBounds } from '@/kernel/shapeAnchor';

test('a prism corner is the front-left point of the polygon', () => {
	expect(cornerShift(0, 0).x).toBe(0);
	expect(cornerShift(10, 4).y).toBeLessThan(0);
	expect(prismBounds(10, 4).maxX).toBeCloseTo(10, 4);
	expect(prismBounds('nope', 100).minX).toBeCloseTo(0, 5);
});

