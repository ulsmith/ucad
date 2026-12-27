import { expect, test } from '@jest/globals';

(globalThis as typeof globalThis & { self: { onmessage: ((event: { data: unknown }) => Promise<void> | void) | null; postMessage: (message: unknown) => void } }).self = {
	onmessage: null,
	postMessage() {},
};

test('a round keeps a size past a split rim when the face continues', async () => {
	await import('@/worker/geometry');
	const { handleGeometry } = await import('@/worker/geometryCore');
	const { shapes } = await import('@/worker/geometryState');
	const { recipeKey } = await import('@/worker/geometryCache');
	const { edgeRoom } = await import('@/worker/geometryTrim');
	const { makeVertex, measureDistanceBetween } = await import('replicad');

	const steps = [
		{ op: 'primitive', name: 'cube-1', shape: 'cube', mode: 'new', width: 10, depth: 26, height: 9 },
		{ op: 'primitive', name: 'cube-2', shape: 'cube', mode: 'new', width: 10, depth: 10, height: 61, y: 16 },
		{ op: 'primitive', name: 'cube-3', shape: 'cube', mode: 'new', width: 10, depth: 10, height: 61 },
		{ op: 'merge', name: 'merge-1', target: 'cube-1', tool: 'cube-2', tools: ['cube-2', 'cube-3'], inputs: ['cube-1', 'cube-2', 'cube-3'] },
		{ op: 'primitive', name: 'cube-4', shape: 'cube', mode: 'tool', width: 9, depth: 22, height: 30, y: 2, z: 31 },
		{ op: 'diff', name: 'diff-1', target: 'merge-1', tool: 'cube-4', inputs: ['merge-1', 'cube-4'] },
		{ op: 'primitive', name: 'cube-5', shape: 'cube', mode: 'tool', width: 1, depth: 22, height: 30, x: 9, y: 2, z: 31 },
		{ op: 'diff', name: 'diff-2', target: 'diff-1', tool: 'cube-5', inputs: ['diff-1', 'cube-5'] },
	];
	await handleGeometry({ type: 'build', part: 'part-trim', body: 'post', recipe: { steps } });
	const solid = shapes.get(recipeKey({ steps }))?.solid;
	const pick = makeVertex([10, 25, 61]);
	let best = null;
	for (const edge of solid.edges) {
		const distance = measureDistanceBetween(pick, edge);
		if (!best || distance < best.distance) best = { edge, distance };
	}
	pick.delete();
	expect(edgeRoom(solid, best.edge)).toBeGreaterThan(7);

	const rounded = await handleGeometry({
		type: 'build',
		part: 'part-trim',
		body: 'round',
		recipe: {
			steps: [
				...steps,
				{ op: 'fillet', name: 'fillet-1', radius: 5, picks: [{ id: 'e1', at: [10, 25, 61], along: [0, 1, 0], amount: 5, key: 'fillet-1.e1' }], owner: 'diff-2', inputs: ['diff-2'] },
			],
		},
	});
	expect(rounded.bodies[0].indices.length).toBeGreaterThan(0);
	expect(rounded.fitted || []).toEqual([]);

	const back = makeVertex([5, 26, 61]);
	let rim = null;
	for (const edge of solid.edges) {
		const distance = measureDistanceBetween(back, edge);
		if (!rim || distance < rim.distance) rim = { edge, distance };
	}
	back.delete();
	expect(edgeRoom(solid, rim.edge)).toBeLessThan(2.1);

	const capped = await handleGeometry({
		type: 'build',
		part: 'part-trim',
		body: 'cap',
		recipe: {
			steps: [
				...steps,
				{ op: 'fillet', name: 'fillet-1', radius: 5, picks: [{ id: 'e1', at: [5, 26, 61], along: [1, 0, 0], amount: 5, key: 'fillet-1.e1' }], owner: 'diff-2', inputs: ['diff-2'] },
			],
		},
	});
	expect(capped.bodies[0].indices.length).toBeGreaterThan(0);
	expect(capped.fitted?.[0]?.key).toBe('fillet-1.e1');
	expect(capped.fitted[0].amount).toBeLessThan(2);
}, 120000);
