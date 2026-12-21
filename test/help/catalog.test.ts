/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { guideList, guidePart } from '@/help/catalog';

test('the help catalog lists guides and clones a sample part', () => {
	expect(guideList.length).toBeGreaterThan(0);
	expect(guideList.every((guide) => guide.id && guide.pages.length)).toBe(true);
	const box = guidePart('box');
	expect(box?.name).toBeTruthy();
	expect(guidePart('missing')).toBeNull();
	expect(guideList.some((guide) => guide.pages.some((page) => page.figure))).toBe(true);
});
