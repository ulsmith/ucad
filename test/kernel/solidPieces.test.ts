import { expect, test } from '@jest/globals';
import { keepsApart } from '@/kernel/solidPieces';

test('separate solids stay apart until a join or a fuse', () => {
	expect(keepsApart(null)).toBe(false);
	expect(keepsApart([{ op: 'primitive', mode: 'new' }])).toBe(false);
	expect(keepsApart([{ op: 'primitive', mode: 'new' }, { op: 'primitive', mode: 'fuse' }])).toBe(false);
	expect(keepsApart([{ op: 'revolve' }, { op: 'primitive', mode: 'new' }])).toBe(false);
	expect(keepsApart([{ op: 'primitive', mode: 'new' }, { op: 'extrude', mode: 'new' }])).toBe(true);
	expect(keepsApart([{ op: 'loft' }, { op: 'loft' }])).toBe(true);
});
