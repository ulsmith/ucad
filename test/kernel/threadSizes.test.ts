import { expect, test } from '@jest/globals';
import { matchThreadSize, threadSize, threadSizes } from '@/kernel/threadSizes';

test('a named screw size fills the radius and the pitch', () => {
	const m6 = threadSize('metric:M6');
	expect(m6?.radius).toBe(3);
	expect(m6?.pitch).toBe(1);
	expect(m6?.depth).toBeGreaterThan(0);
	expect(threadSize('missing')).toBeUndefined();
	expect(threadSizes.some((size) => size.series === 'unc')).toBe(true);
	expect(threadSizes.some((size) => size.series === 'unf')).toBe(true);
	expect(matchThreadSize(3, 1)?.id).toBe('metric:M6');
	expect(matchThreadSize(1, 1)).toBeUndefined();
	expect(matchThreadSize('nope', 'nope')).toBeUndefined();
});
