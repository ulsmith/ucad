import { expect, test } from '@jest/globals';
import { buildBodies, buildBody, buildSolid, closeGeometry, compoundBodies, dropIdleParts, formatGeometryTimings, fuseBodies, geometryAsked, geometryBuilds, geometryCache, geometryFromStep, geometryRan, geometryTimings, resetGeometryAsked, setGeometryTransport, touchPart } from '@/kernel/Geometry';

const mesh = { positions: [0, 0, 0], indices: [0, 1, 2], groups: [] };

/** A stand-in for the geometry worker. */
function transport(result: Record<string, unknown> = { bodies: [mesh] }) {
	const posts: unknown[] = [];
	return {
		posts,
		connected: () => true,
		close: async () => undefined,
		post: async (message: unknown) => {
			posts.push(message);
			return result;
		},
	};
}

test('rebuilds queue through the transport and remember what ran', async () => {
	const worker = transport({ bodies: [mesh], asked: ['cube-1'], ran: ['cube-1'], fromStep: 2, timings: { totalMs: 1500, threadMs: 20, booleanMs: 5, meshMs: 8, stepsMs: 1 } });
	setGeometryTransport(worker);
	expect(geometryBuilds()).toBe(0);
	const built = await buildBody('part', 'body', { steps: [] }, 1, false);
	expect(built.asked).toEqual(['cube-1']);
	expect(geometryAsked()).toEqual(['cube-1']);
	expect(geometryFromStep()).toBe(2);
	expect(geometryRan()).toEqual(['cube-1']);
	expect(formatGeometryTimings()).toMatch(/Rebuilt in 1\.5s/);
	expect(formatGeometryTimings({})).toBe('');
	expect(formatGeometryTimings({ totalMs: 40 })).toBe('Rebuilt in 40ms');
	expect(formatGeometryTimings({ totalMs: 20000, threadMs: 1 })).toMatch(/20s/);
	await buildBodies({ type: 'build' });
	await compoundBodies('part', [], []);
	await fuseBodies('part', [], [], true);
	await dropIdleParts(10);
	expect((await geometryCache()).heap).toBe(0);
	expect(await buildSolid({ steps: [] })).toMatchObject({ indices: [0, 1, 2] });
	touchPart('part');
	await Promise.resolve();
	expect(worker.posts.some((message) => (message as { type?: string }).type === 'touch')).toBe(true);
	expect(geometryBuilds()).toBeGreaterThan(1);
	await closeGeometry();
	expect(geometryAsked()).toEqual([]);
	await expect(buildBody('part', 'body', { steps: [] }, 0, false)).rejects.toThrow(/closed/);
	setGeometryTransport({ connected: () => false, close: async () => undefined, post: async () => ({ bodies: [] }) });
	touchPart('quiet');
	await expect(buildSolid({ steps: [] })).rejects.toThrow(/no solid/);
	const failing = {
		connected: () => true,
		close: async () => undefined,
		post: async () => {
			if (!failing.threw) {
				failing.threw = true;
				throw new Error('worker');
			}
			return { bodies: [mesh] };
		},
		threw: false,
	};
	setGeometryTransport(failing);
	await expect(buildBodies({})).rejects.toThrow('worker');
	expect((await buildBodies({ recipes: [] })).bodies).toHaveLength(1);
	resetGeometryAsked();
	expect(geometryTimings()).toEqual({});
	await closeGeometry();
});
