import { expect, test } from '@jest/globals';
import { RebuildError } from '@/kernel/RebuildError';

test('a rebuild refusal keeps its message', () => {
	const error = new RebuildError('Pick a face');
	expect(error.name).toBe('RebuildError');
	expect(error.message).toBe('Pick a face');
});
