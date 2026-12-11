import { expect, test } from '@jest/globals';
import { dropDocumentOps, dropOp, enqueueOp, queuedDocumentIds, queuedOps } from '@/service/queue';

test('queued edits can be listed and dropped per part', async () => {
	const first = await enqueueOp('doc-a', 1, { type: 'title', name: 'A' });
	const second = await enqueueOp('doc-a', 2, { type: 'title', name: 'B' });
	await enqueueOp('doc-b', 1, { type: 'title', name: 'C' });
	const rows = await queuedOps('doc-a');
	expect(rows.map((row) => row.op.name)).toEqual(['A', 'B']);
	expect(await queuedDocumentIds()).toEqual(expect.arrayContaining(['doc-a', 'doc-b']));
	await dropOp(first);
	expect(await queuedOps('doc-a')).toHaveLength(1);
	await dropDocumentOps('doc-a');
	expect(await queuedOps('doc-a')).toEqual([]);
	expect(second).toBeGreaterThan(0);
});

