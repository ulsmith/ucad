import { expect, test } from '@jest/globals';
import { applyPoint, carryPlacement, composePlacements, fastenedIds, hingePlacement, identityPlacement, invertPlacementMatrix, isIdentityPlacement, multiplyPlacementMatrix, placementMatrix } from '@/kernel/placementMath';

test('an empty pose is the identity', () => {
	expect(identityPlacement()).toEqual({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 });
	expect(isIdentityPlacement(null)).toBe(true);
	expect(isIdentityPlacement({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 })).toBe(true);
	expect(isIdentityPlacement({ x: 2 })).toBe(false);
});

test('an inverted placement puts a point back', () => {
	const pose = { x: 4, y: -2, z: 3, rx: 20, ry: -15, rz: 40 };
	const point = applyPoint(pose, [1, 2, 3]);
	const back = invertPlacementMatrix(placementMatrix(pose));
	expect(back[0] * point[0] + back[1] * point[1] + back[2] * point[2] + back[3]).toBeCloseTo(1, 5);
	expect(back[4] * point[0] + back[5] * point[1] + back[6] * point[2] + back[7]).toBeCloseTo(2, 5);
	expect(back[8] * point[0] + back[9] * point[1] + back[10] * point[2] + back[11]).toBeCloseTo(3, 5);
});

test('a zero turn keeps the point and then slides it', () => {
	expect(placementMatrix(null).slice(0, 4)).toEqual([1, 0, 0, 0]);
	expect(applyPoint({ x: 4, y: 5, z: 6 }, [1, 0, 0])).toEqual([5, 5, 6]);
	expect(applyPoint({ rz: 90 }, [1, 0, 0])[0]).toBeCloseTo(0, 5);
	expect(applyPoint({ rz: 90 }, [1, 0, 0])[1]).toBeCloseTo(1, 5);
});

test('composing two poses applies the inner one first', () => {
	expect(composePlacements(null, { x: 3, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }).x).toBe(3);
	expect(composePlacements({ x: 3, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, null).x).toBe(3);
	const both = composePlacements({ x: 1, y: 0, z: 0, rx: 0, ry: 0, rz: 90 }, { x: 2, y: 0, z: 0, rx: 0, ry: 0, rz: 0 });
	expect(both.x).toBeCloseTo(1, 4);
	expect(both.y).toBeCloseTo(2, 4);
	expect(both.rz).toBeCloseTo(90, 4);
	const pitched = composePlacements({ x: 0, y: 0, z: 0, rx: 0, ry: 90, rz: 0 }, { x: 4, y: 0, z: 0, rx: 0, ry: 0, rz: 0 });
	expect(pitched.z).toBeCloseTo(-4, 4);
});

test('a carried pose follows the move of the part it was measured from', () => {
	const carried = carryPlacement({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, { x: 10, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, { x: 2, y: 3, z: 0, rx: 0, ry: 0, rz: 0 });
	expect(carried.x).toBeCloseTo(12, 4);
	expect(carried.y).toBeCloseTo(3, 4);
	const turned = multiplyPlacementMatrix(placementMatrix({ rz: 90 }), placementMatrix({ x: 1 }));
	expect(turned[3]).toBeCloseTo(0, 5);
	expect(turned[7]).toBeCloseTo(1, 5);
});

test('a hinge turns one part about a pivot', () => {
	const rest = { x: 10, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
	const aboutZ = hingePlacement(rest, { x: 0, y: 0, z: 0 }, 'z', 90);
	expect(aboutZ.x).toBeCloseTo(0, 4);
	expect(aboutZ.y).toBeCloseTo(10, 4);
	const aboutX = hingePlacement(rest, { x: 0, y: 0, z: 0 }, 'x', 90);
	expect(aboutX.z).toBeCloseTo(0, 4);
	const aboutY = hingePlacement({ x: 0, y: 0, z: 10, rx: 0, ry: 0, rz: 0 }, null, 'y', 90);
	expect(aboutY.x).toBeCloseTo(10, 4);
});

test('a rigid joint carries the other part and a hinge does not', () => {
	expect(fastenedIds(null, 'a')).toEqual([]);
	expect(fastenedIds([{ a: 'a', b: 'b', hinge: true }], 'a')).toEqual([]);
	expect(fastenedIds([{ a: 'a', b: 'b' }, { a: 'b', b: 'c' }, { a: 'c', b: 'a' }], 'a').sort()).toEqual(['b', 'c']);
});
