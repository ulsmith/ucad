import { expect, jest, test } from '@jest/globals';
import { applyPlacement } from '@/library/placement';

test('a pose is written into the object matrix', () => {
	const set = jest.fn();
	const object = { matrixAutoUpdate: true, matrix: { set }, matrixWorldNeedsUpdate: false, userData: {} as Record<string, unknown> };
	applyPlacement(object, { x: 4, rz: 90 });
	expect(object.matrixAutoUpdate).toBe(false);
	expect(object.matrixWorldNeedsUpdate).toBe(true);
	expect(set).toHaveBeenCalled();
	expect((object.userData.placement as { x: number }).x).toBe(4);
	applyPlacement(object, null);
	expect((object.userData.placement as { x: number }).x).toBe(0);
});
