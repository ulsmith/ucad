import { expect, test } from '@jest/globals';
import { prepareFont, textLetters } from '@/kernel/textOutline';

test('a letter becomes closed loops in sketch millimetres', async () => {
	await prepareFont();
	const letters = textLetters('A', 2, 3, 10);
	expect(letters.length).toBeGreaterThan(0);
	expect(letters[0].outer.length).toBeGreaterThan(2);
	expect(letters[0].outer[0].x).toBeGreaterThanOrEqual(2);
	expect(textLetters('', 0, 0, 10)).toEqual([]);
	expect(textLetters(' ', 0, 0, 10)).toEqual([]);
});
