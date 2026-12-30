import { expect, test } from '@jest/globals';

type WorkerMessage = { id?: string; ok?: boolean; type?: string; result?: { bodies?: { indices?: number[] }[]; heap?: number }; message?: string; heap?: number };

const messages: WorkerMessage[] = [];

(globalThis as typeof globalThis & { self: { onmessage: ((event: { data: unknown }) => Promise<void> | void) | null; postMessage: (message: WorkerMessage) => void } }).self = {
	onmessage: null,
	postMessage(message) {
		messages.push(message);
	},
};

/** One placed solid the worker can build. */
function primitive(name: string, shape: string, extra: Record<string, number> = {}) {
	return { op: 'primitive', name, shape, mode: 'new', width: 20, depth: 20, height: 20, radius: 8, inner: 4, sides: 6, ...extra };
}

test('the geometry worker builds a solid and reports a failure', async () => {
	await import('@/worker/geometry');
	const { handleGeometry } = await import('@/worker/geometryCore');
	const ready = messages.find((message) => message.type === 'ready');
	expect(ready?.heap).toBeGreaterThan(0);

	const cube = await handleGeometry({
		type: 'build',
		part: 'part-1',
		body: 'body-1',
		recipe: { steps: [primitive('cube-1', 'cube')] },
	});
	expect(cube.bodies[0].indices.length).toBeGreaterThan(0);

	const cylinder = await handleGeometry({
		type: 'build',
		part: 'part-1',
		body: 'body-2',
		recipe: { steps: [primitive('cylinder-1', 'cylinder')] },
	});
	expect(cylinder.bodies[0].indices.length).toBeGreaterThan(0);

	const host = (globalThis as typeof globalThis & { self: { onmessage: (event: { data: unknown }) => Promise<void> } }).self;
	await host.onmessage({ data: { id: 'stats', type: 'stats' } });
	await host.onmessage({ data: { id: 'mesh', type: 'mesh', part: 'part-1', body: 'body-1' } });
	await host.onmessage({ data: { id: 'empty', type: 'build', part: 'part-1', body: 'body-9', recipe: { steps: [] } } });
	expect(messages.find((message) => message.id === 'stats')?.ok).toBe(true);
	expect(messages.find((message) => message.id === 'mesh')?.ok).toBe(true);
	expect(messages.find((message) => message.id === 'empty')?.ok).toBe(false);

	await handleGeometry({ type: 'touch', part: 'part-1' });
	await handleGeometry({ type: 'drop', part: 'part-1' });
	const idle = await handleGeometry({ type: 'idle', olderThan: Date.now() + 1000 });
	expect(idle.dropped).toEqual([]);
	const hostAgain = (globalThis as typeof globalThis & { self: { onmessage: (event: { data?: unknown }) => Promise<void> } }).self;
	await hostAgain.onmessage({});
	expect(messages.some((message) => message.ok === false)).toBe(true);
}, 120000);

test('the geometry worker extrudes, shells, and fuses', async () => {
	const { handleGeometry } = await import('@/worker/geometryCore');
	const loop = [{ x: 0, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 8 }, { x: 0, y: 8 }];
	const extruded = await handleGeometry({
		type: 'build',
		part: 'part-2',
		body: 'body-1',
		step: true,
		recipe: {
			steps: [
				{ op: 'extrude', name: 'extrude-1', loop, height: 6, mode: 'new', plane: 'XY', extent: 'one' },
				{ op: 'cut', name: 'cut-1', circle: { x: 4, y: 4, radius: 1 }, height: 20, inputs: ['extrude-1'] },
				{ op: 'fillet', name: 'fillet-1', radius: 0.3, atZ: 6, inputs: ['cut-1'] },
			],
		},
	});
	expect(extruded.bodies[0].indices.length).toBeGreaterThan(0);

	const shelled = await handleGeometry({
		type: 'build',
		part: 'part-2',
		body: 'body-2',
		recipe: {
			steps: [
				{ op: 'extrude', name: 'extrude-2', loop, height: 6, mode: 'new', plane: 'XY', extent: 'both' },
				{ op: 'shell', name: 'shell-1', thickness: 0.4, at: [6, 4, 6], normal: [0, 0, 1], inputs: ['extrude-2'] },
				{ op: 'slice', name: 'slice-1', axis: 'z', start: 0, end: 90, inputs: ['shell-1'] },
			],
		},
	});
	expect(shelled.bodies[0].indices.length).toBeGreaterThan(0);

	for (const shape of ['sphere', 'cone', 'tube', 'torus', 'prism', 'pyramid']) {
		const built = await handleGeometry({
			type: 'build',
			part: 'part-3',
			body: shape,
			recipe: { steps: [primitive(shape, shape)] },
		});
		expect(built.bodies[0].indices.length).toBeGreaterThan(0);
	}

	for (const shape of ['cylinder', 'sphere', 'cone', 'tube']) {
		const built = await handleGeometry({
			type: 'build',
			part: 'part-oval',
			body: shape,
			recipe: { steps: [primitive(shape, shape, { oval: 1, radiusY: 5, innerY: shape === 'tube' || shape === 'cone' ? 3 : 0 })] },
		});
		expect(built.bodies[0].indices.length).toBeGreaterThan(0);
	}

	const apart = await handleGeometry({
		type: 'build',
		part: 'part-4',
		body: 'body-1',
		recipe: {
			steps: [
				primitive('cube-a', 'cube'),
				primitive('cube-b', 'cube', { x: 30 }),
			],
		},
	});
	expect(apart.bodies[0].indices.length).toBeGreaterThan(0);

	const fused = await handleGeometry({
		type: 'fuse',
		part: 'part-5',
		step: false,
		bodies: [
			{ id: 'a', recipe: { steps: [primitive('cube-a', 'cube')] } },
			{ id: 'b', recipe: { steps: [primitive('cube-b', 'cube', { x: 10 })] } },
		],
		placements: [
			{ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
			{ x: 10, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
		],
	});
	expect(fused.fused.indices.length).toBeGreaterThan(0);

	const compound = await handleGeometry({
		type: 'compound',
		part: 'part-5',
		bodies: [
			{ id: 'a', recipe: { steps: [primitive('cube-a', 'cube')] } },
			{ id: 'b', recipe: { steps: [primitive('cube-b', 'sphere')] } },
		],
	});
	expect(compound.solids).toBe(2);

	const bodies = await handleGeometry({
		recipes: [{ steps: [primitive('cube-a', 'cube')] }, { steps: [{ op: 'extrude', name: 'extrude-3', loop, height: 4, mode: 'new', plane: 'XY', draft: 8 }] }],
		meshBodies: true,
		step: true,
	});
	expect(bodies.bodies.length).toBe(2);
}, 120000);

/** A rectangle loop on the sketch plane. */
function rect(x: number, y: number, width: number, height: number) {
	return [
		{ x, y },
		{ x: x + width, y },
		{ x: x + width, y: y + height },
		{ x, y: y + height },
	];
}

/** Links each step to the one before it, so the worker builds one solid. */
function chain(steps: Record<string, unknown>[]) {
	return steps.map((step, index) => (index === 0 ? step : { ...step, inputs: [(steps[index - 1] as { name: string }).name] }));
}

/** Builds one recipe and returns the worker result. */
async function built(part: string, body: string, steps: Record<string, unknown>[], extra: Record<string, unknown> = {}) {
	const { handleGeometry } = await import('@/worker/geometryCore');
	return handleGeometry({ type: 'build', part, body, recipe: { steps }, ...extra });
}

test('the geometry worker revolves, patterns, mirrors, and sweeps', async () => {
	await import('@/worker/geometry');
	const plate = rect(0, 0, 16, 10);
	const revolved = await built('part-revolve', 'body-1', [
		{ op: 'revolve', name: 'revolve-1', loop: [{ x: 4, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 6 }, { x: 4, y: 6 }], plane: 'XZ', axis: [0, 0, 1] },
	]);
	expect(revolved.bodies[0].indices.length).toBeGreaterThan(0);

	const patterned = await built('part-pattern', 'body-1', chain([
		{ op: 'extrude', name: 'extrude-x', loop: plate, height: 4, mode: 'new', plane: 'XY' },
		{ op: 'cut', name: 'cut-x', circle: { x: 4, y: 4, radius: 1 }, height: 12 },
		{ op: 'pattern', name: 'pattern-x', target: 'cut-x', count: 3, spacing: 4, direction: 'x' },
	]));
	expect(patterned.bodies[0].indices.length).toBeGreaterThan(0);

	const around = await built('part-pattern', 'body-2', chain([
		{ op: 'extrude', name: 'extrude-z', loop: plate, height: 4, mode: 'new', plane: 'XY' },
		{ op: 'cut', name: 'cut-z', circle: { x: 6, y: 4, radius: 1 }, height: 12 },
		{ op: 'pattern', name: 'pattern-z', target: 'cut-z', count: 4, spacing: 90, direction: 'z' },
	]));
	expect(around.bodies[0].indices.length).toBeGreaterThan(0);

	const copied = await built('part-pattern', 'body-3', chain([
		{ op: 'extrude', name: 'extrude-y', loop: plate, height: 4, mode: 'new', plane: 'YZ' },
		{ op: 'cut', name: 'cut-y', circle: { x: 3, y: 3, radius: 1 }, height: 12 },
		{ op: 'pattern', name: 'pattern-y', target: 'cut-y', count: 2, spacing: 6, direction: 'y' },
	]));
	expect(copied.bodies[0].indices.length).toBeGreaterThan(0);

	const mirrored = await built('part-mirror', 'body-1', chain([
		{ op: 'extrude', name: 'extrude-m', loop: rect(-2, 0, 8, 6), height: 4, mode: 'new', plane: 'XZ' },
		{ op: 'cut', name: 'cut-m', circle: { x: 4, y: 2, radius: 0.8 }, height: 12 },
		{ op: 'mirror', name: 'mirror-m', target: 'cut-m', plane: 'YZ' },
	]));
	expect(mirrored.bodies[0].indices.length).toBeGreaterThan(0);

	const mirroredSolid = await built('part-mirror', 'body-2', chain([
		{ op: 'extrude', name: 'extrude-s', loop: rect(2, 0, 6, 4), height: 3, mode: 'new', plane: 'XY' },
		{ op: 'mirror', name: 'mirror-s', target: 'extrude-s', plane: 'XZ' },
	]));
	expect(mirroredSolid.bodies[0].indices.length).toBeGreaterThan(0);

	const swept = await built('part-sweep', 'body-1', [
		{ op: 'sweep', name: 'sweep-1', path: [{ x: 0, y: 0 }, { x: 24, y: 0 }, { x: 24, y: 8 }], radius: 1.5, plane: 'XZ' },
	]);
	expect(swept.bodies[0].indices.length).toBeGreaterThan(0);

	const profile = await built('part-sweep', 'body-2', [
		{
			op: 'sweep',
			name: 'sweep-2',
			path: [{ x: 0, y: 0 }, { x: 20, y: 0 }],
			frame: { origin: [0, 0, 0], x: [1, 0, 0], normal: [0, 0, 1] },
			profile: rect(-1, -1, 2, 2),
			profileFrame: { origin: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], normal: [1, 0, 0] },
		},
	]);
	expect(profile.bodies[0].indices.length).toBeGreaterThan(0);
}, 120000);

test('the geometry worker lofts, folds a sheet, and imports a solid', async () => {
	await import('@/worker/geometry');
	const { handleGeometry } = await import('@/worker/geometryCore');
	const low = rect(0, 0, 10, 8);
	const high = rect(1, 1, 8, 6);
	const lofted = await built('part-loft', 'body-1', [
		{ op: 'loft', name: 'loft-1', bottom: low, top: high, height: 12, x: 2, y: 1 },
	]);
	expect(lofted.bodies[0].indices.length).toBeGreaterThan(0);

	const frame = { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] };
	const raised = { origin: [0, 0, 14], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] };
	const sectioned = await built('part-loft', 'body-2', [
		{ op: 'loft', name: 'loft-2', sections: [{ loop: low, z: 0 }, { loop: high, frame: raised }], height: 14 },
	]);
	expect(sectioned.bodies[0].indices.length).toBeGreaterThan(0);

	const framed = await built('part-loft', 'body-3', [
		{ op: 'loft', name: 'loft-3', bottom: low, top: high, height: 14, frames: [frame, raised] },
	]);
	expect(framed.bodies[0].indices.length).toBeGreaterThan(0);

	const guided = await built('part-loft', 'body-4', [
		{
			op: 'loft',
			name: 'loft-4',
			sections: [
				{ loop: rect(3, -2, 4, 4), frame },
				{ loop: rect(3, -2, 4, 4), frame: raised },
			],
			rail: [{ x: 0, y: 5 }, { x: 10, y: 9 }, { x: 20, y: 5 }],
			railFrame: { origin: [0, 0, 0], x: [0, 0, 1], y: [1, 0, 0], normal: [0, 1, 0] },
			height: 14,
		},
	]);
	expect(guided.bodies[0].indices.length).toBeGreaterThan(0);

	const flat = await built('part-sheet', 'body-1', [
		{ op: 'sheet', name: 'sheet-1', loop: rect(0, 0, 30, 12), height: 1, flat: true, plane: 'XY' },
	]);
	expect(flat.bodies[0].indices.length).toBeGreaterThan(0);

	const folded = await built('part-sheet', 'body-2', [
		{ op: 'sheet', name: 'sheet-2', loop: rect(0, 0, 40, 16), height: 1, bends: [{ at: 20, angle: 90, radius: 1 }], plane: 'XY' },
	]);
	expect(folded.bodies[0].indices.length).toBeGreaterThan(0);

	const sharp = await built('part-sheet', 'body-3', chain([
		primitive('cube-1', 'cube'),
		{ op: 'sheet', name: 'sheet-3', loop: rect(0, 0, 24, 10), height: 1, bends: [{ at: 12, angle: 45, radius: 0 }], plane: 'XZ' },
	]));
	expect(sharp.bodies[0].indices.length).toBeGreaterThan(0);

	const cube = await handleGeometry({
		type: 'build',
		part: 'part-step',
		body: 'body-1',
		step: true,
		recipe: { steps: [primitive('cube-1', 'cube')] },
	});
	const imported = await built('part-step', 'body-2', [
		{ op: 'import', name: 'import-1', format: 'step', data: Buffer.from(String(cube.step)).toString('base64') },
	]);
	expect(imported.bodies[0].indices.length).toBeGreaterThan(0);
}, 120000);

test('the geometry worker threads, trims, and combines solids', async () => {
	await import('@/worker/geometry');
	const { handleGeometry } = await import('@/worker/geometryCore');
	const screw = { radius: 5, height: 16, pitch: 1.5, depth: 0.8 };
	for (const form of [0, 1, 2, 4]) {
		const thread = await built('part-thread', `body-${form}`, [primitive('thread-1', 'thread', { ...screw, form })]);
		expect(thread.bodies[0].indices.length).toBeGreaterThan(0);
	}
	const cached = await built('part-thread', 'body-copy', [primitive('thread-2', 'thread', { ...screw, x: 12, hand: -1 })]);
	expect(cached.bodies[0].indices.length).toBeGreaterThan(0);
	const started = await built('part-thread', 'body-starts', [primitive('thread-3', 'thread', { radius: 5, height: 20, pitch: 1.2, depth: 0.7, starts: 2 })]);
	expect(started.bodies[0].indices.length).toBeGreaterThan(0);
	const tapped = await built('part-thread', 'body-cut', chain([
		primitive('cube-1', 'cube'),
		{ ...primitive('thread-4', 'thread', { ...screw, x: 10, y: 10 }), mode: 'tool' },
		{ op: 'diff', name: 'diff-1', target: 'cube-1', tool: 'thread-4' },
	]));
	expect(tapped.bodies[0].indices.length).toBeGreaterThan(0);
	const tappedMany = await built('part-thread', 'body-cuts', [
		primitive('cube-1', 'cube'),
		{ ...primitive('thread-5', 'thread', { ...screw, x: 6, y: 6 }), mode: 'tool' },
		{ ...primitive('thread-6', 'thread', { ...screw, x: 14, y: 14 }), mode: 'tool' },
		{ op: 'diff', name: 'diff-2', target: 'cube-1', tool: 'thread-5', tools: ['thread-5', 'thread-6'], inputs: ['cube-1', 'thread-5', 'thread-6'] },
	]);
	expect(tappedMany.bodies[0].indices.length).toBeGreaterThan(0);

	const plate = rect(0, 0, 16, 10);
	const rounded = await built('part-trim', 'body-1', chain([
		primitive('cube-1', 'cube'),
		{ op: 'fillet', name: 'fillet-1', radius: 0.5, picks: [{ at: [20, 0, 10], along: [0, 0, 1], amount: 0.5 }], owner: 'cube-1' },
	]));
	expect(rounded.bodies[0].indices.length).toBeGreaterThan(0);

	const chamfered = await built('part-trim', 'body-2', chain([
		{ op: 'extrude', name: 'extrude-1', loop: plate, height: 6, mode: 'new', plane: 'XY' },
		{ op: 'chamfer', name: 'chamfer-1', distance: 0.4, atZ: 6, edges: 'all', owner: 'extrude-1' },
	]));
	expect(chamfered.bodies[0].indices.length).toBeGreaterThan(0);

	const fused = await built('part-bool', 'body-1', chain([
		primitive('cube-a', 'cube'),
		{ ...primitive('cube-b', 'cube', { x: 10 }), mode: 'fuse' },
	]));
	expect(fused.bodies[0].indices.length).toBeGreaterThan(0);

	const tooled = await built('part-bool', 'body-2', chain([
		primitive('cube-a', 'cube'),
		{ ...primitive('cube-b', 'cube', { x: 40, rx: 20, ry: 10, rz: 15 }), mode: 'tool' },
	]));
	expect(tooled.bodies[0].indices.length).toBeGreaterThan(0);

	const cut = await built('part-bool', 'body-3', chain([
		primitive('cube-a', 'cube'),
		primitive('cube-b', 'cube', { x: 10 }),
		{ op: 'diff', name: 'diff-1', target: 'cube-a', tool: 'cube-b' },
	]));
	expect(cut.bodies[0].indices.length).toBeGreaterThan(0);

	const shared = await built('part-bool', 'body-4', chain([
		primitive('cube-a', 'cube'),
		primitive('cube-b', 'cube', { x: 8 }),
		{ op: 'intersect', name: 'intersect-1', target: 'cube-a', tools: ['cube-b'] },
	]));
	expect(shared.bodies[0].indices.length).toBeGreaterThan(0);

	const joined = await built('part-bool', 'body-5', chain([
		primitive('cube-a', 'cube'),
		primitive('cube-b', 'cube', { x: 30 }),
		{ op: 'merge', name: 'merge-1', target: 'cube-a', tools: ['cube-b'] },
	]));
	expect(joined.bodies[0].indices.length).toBeGreaterThan(0);

	const apart = await built('part-apart', 'body-1', [
		primitive('cube-a', 'cube'),
		{ ...primitive('cube-b', 'cylinder', { x: 30 }), inputs: ['cube-a'] },
	]);
	expect(apart.bodies[0].indices.length).toBeGreaterThan(0);

	const arched = await built('part-draw', 'body-1', [
		{
			op: 'extrude',
			name: 'extrude-arc',
			loop: [{ x: 0, y: 0 }, { x: 12, y: 0, sagitta: 3, bias: 20 }, { x: 12, y: 8 }, { x: 0, y: 8, sagitta: 2 }],
			height: 3,
			plane: 'XY',
			frame: { origin: [0, 0, 2], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] },
		},
	]);
	expect(arched.bodies[0].indices.length).toBeGreaterThan(0);
	const shaped = await built('part-draw', 'body-3', chain([
		primitive('cube-1', 'cube'),
		{
			op: 'extrude',
			name: 'extrude-shapes',
			height: 3,
			plane: 'XY',
			mode: 'fuse',
			shapes: [
				{ loop: rect(0, 0, 8, 6) },
				{ circle: { x: 14, y: 3, radius: 2 } },
				{ op: 'diff', target: { loop: rect(20, 0, 8, 6) }, tools: [{ circle: { x: 24, y: 3, radius: 1.2 } }] },
			],
		},
	]));
	expect(shaped.bodies[0].indices.length).toBeGreaterThan(0);

	const circle = await built('part-draw', 'body-2', [
		{ op: 'extrude', name: 'extrude-circle', circle: { x: 2, y: 3, radius: 4 }, height: 5, plane: 'XY', mode: 'new', reverse: true },
	]);
	expect(circle.bodies[0].indices.length).toBeGreaterThan(0);

	const first = [primitive('cube-1', 'cube')];
	await built('part-cache', 'body-1', first);
	const again = await built('part-cache', 'body-2', [primitive('cube-2', 'cube')], { step: true });
	expect(again.reused).toBe(true);
	const same = await built('part-cache', 'body-2', [primitive('cube-2', 'cube')]);
	expect(same.reused).toBe(true);
	const longer = await built('part-cache', 'body-1', chain([
		...first,
		{ op: 'chamfer', name: 'chamfer-2', distance: 0.3, atZ: 20 },
	]));
	expect(longer.bodies[0].indices.length).toBeGreaterThan(0);

	const packed = await handleGeometry({
		recipes: [{ steps: [primitive('cube-a', 'cube'), primitive('cube-b', 'cube', { x: 30 })] }],
		meshBodies: true,
		fuse: true,
		placements: [{ x: 0, y: 0, z: 0, rx: 20, ry: 0, rz: 0 }],
	});
	expect(packed.bodies[0].indices.length).toBeGreaterThan(0);
	const cutBodies = await handleGeometry({
		recipes: [{ steps: [primitive('cube-a', 'cube')] }, { steps: [primitive('cube-b', 'cube', { x: 6 })] }],
		meshBodies: false,
		cut: true,
		placements: [{ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, { x: 6, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }],
	});
	expect(cutBodies.bodies).toHaveLength(2);

	const direct = await handleGeometry({ recipe: { steps: [primitive('solo', 'sphere', { rx: 10, ry: 20, rz: 30, x: 1, y: 2, z: 3 })] } });
	expect(direct.indices.length).toBeGreaterThan(0);
}, 120000);

test('the geometry worker reports a step it cannot build', async () => {
	await import('@/worker/geometry');
	const { handleGeometry } = await import('@/worker/geometryCore');
	await expect(handleGeometry({ type: 'build', part: 'part-bad', body: 'body-1', recipe: { steps: [{ op: 'nope', name: 'nope-1' }] } })).rejects.toThrow(/Unknown solid step/);
	await expect(built('part-bad', 'body-2', [primitive('bad-1', 'wedge')])).rejects.toThrow(/Unknown shape/);
	await expect(built('part-bad', 'body-3', [{ op: 'import', name: 'import-0', format: 'stl', data: '' }])).rejects.toThrow(/empty/);
	await expect(built('part-bad', 'body-4', [{ op: 'import', name: 'import-2', format: 'stl', data: Buffer.from('not a solid file!!').toString('base64') }])).rejects.toThrow(/Could not read/);
	await expect(built('part-bad', 'body-5', [primitive('thread-0', 'thread', { radius: 0.1, height: 10, pitch: 1, depth: 0.2 })])).rejects.toThrow(/radius/);
	await expect(built('part-bad', 'body-6', chain([
		{ op: 'extrude', name: 'extrude-1', loop: rect(0, 0, 10, 8), height: 4, mode: 'new', plane: 'XY' },
		{ op: 'pattern', name: 'pattern-1', target: 'missing', count: 2, spacing: 4, direction: 'x' },
	]))).rejects.toThrow(/Cannot pattern/);
	await expect(built('part-bad', 'body-7', chain([
		primitive('cube-1', 'cube'),
		{ op: 'slice', name: 'slice-1', axis: 'z', start: 0, end: 360 },
	]))).rejects.toThrow(/Slice needs/);
	await expect(built('part-bad', 'body-8', chain([
		primitive('cube-1', 'cube'),
		{ op: 'shell', name: 'shell-1', thickness: 0, at: [10, 10, 20], normal: [0, 0, 1] },
	]))).rejects.toThrow(/Shell needs a wall/);
	await expect(built('part-bad', 'body-9', chain([
		primitive('cube-a', 'cube'),
		primitive('cube-b', 'cube', { x: 80 }),
		{ op: 'intersect', name: 'intersect-1', target: 'cube-a', tool: 'cube-b' },
	]))).rejects.toThrow(/overlap|no solid/);
	await expect(handleGeometry({ type: 'mesh', part: 'part-missing', body: 'body-1' })).rejects.toThrow(/not cached/);
	const idle = await handleGeometry({ type: 'idle', olderThan: Date.now() + 1000 });
	expect(idle.dropped.length).toBeGreaterThan(0);
}, 120000);

test('the geometry worker continues a cached solid and keeps separate pieces', async () => {
	await import('@/worker/geometry');
	const { handleGeometry } = await import('@/worker/geometryCore');
	const cube = [primitive('cube-1', 'cube')];
	await built('part-prefix', 'body-1', cube);
	const grown = await built('part-prefix', 'body-1', chain([
		...cube,
		{ op: 'cut', name: 'cut-1', circle: { x: 10, y: 10, radius: 2 }, height: 30 },
	]));
	expect(grown.fromStep).toBeGreaterThan(0);
	expect(grown.bodies[0].indices.length).toBeGreaterThan(0);

	const turned = await built('part-spin', 'body-1', chain([
		{ op: 'extrude', name: 'extrude-1', loop: rect(6, -2, 4, 4), height: 6, mode: 'new', plane: 'XY' },
		{ op: 'pattern', name: 'pattern-1', target: 'extrude-1', count: 3, spacing: 40, direction: 'z' },
	]));
	expect(turned.bodies[0].indices.length).toBeGreaterThan(0);

	const only = await built('part-merge', 'body-1', chain([
		primitive('cube-a', 'cube'),
		{ op: 'merge', name: 'merge-1', target: 'gone', tool: 'cube-a' },
	]));
	expect(only.bodies[0].indices.length).toBeGreaterThan(0);

	const opened = await built('part-shell', 'body-1', chain([
		primitive('cube-a', 'cube'),
		primitive('cube-b', 'cube', { x: 40 }),
		{ op: 'shell', name: 'shell-1', thickness: 1, at: [10, 10, 20], normal: [0, 0, 1], owner: 'cube-a' },
	]));
	expect(opened.bodies[0].indices.length).toBeGreaterThan(0);

	const beside = await built('part-loft', 'body-5', [
		{ op: 'loft', name: 'loft-5', bottom: rect(0, 0, 8, 6), top: rect(1, 1, 6, 4), height: 10 },
		{ ...primitive('cube-b', 'cube', { x: 40 }), inputs: ['loft-5'] },
	]);
	expect(beside.bodies[0].indices.length).toBeGreaterThan(0);

	const round = await built('part-edge', 'body-1', chain([
		primitive('cyl-1', 'cylinder', { radius: 8, height: 20 }),
		{ op: 'fillet', name: 'fillet-1', radius: 0.4, picks: [{ at: [8, 0, 20], along: [0, 1, 0], amount: 0.4 }], owner: 'cyl-1' },
	]));
	expect(round.bodies[0].indices.length).toBeGreaterThan(0);

	const roots = [primitive('cube-a', 'cube'), primitive('cube-b', 'cube', { x: 25 })];
	const packed = await handleGeometry({ recipe: { steps: roots } });
	expect(packed.indices.length).toBeGreaterThan(0);
	expect(String(packed.step || '').length).toBeGreaterThan(0);
	await built('part-roots', 'body-1', roots);
	const reused = await built('part-roots', 'body-1', roots, { step: true });
	expect(reused.reused).toBe(true);

	await built('part-roots-edit', 'body-1', roots);
	const edited = await built('part-roots-edit', 'body-1', [primitive('cube-a', 'cube'), primitive('cube-b', 'cube', { x: 25, height: 30 })]);
	expect(edited.ran).toEqual(['cube-b']);
	expect(edited.bodies[0].indices.length).toBeGreaterThan(0);

	const meshed = await handleGeometry({ type: 'mesh', part: 'part-roots-edit', body: 'body-1' });
	expect(meshed.bodies[0].indices.length).toBe(edited.bodies[0].indices.length);
}, 120000);

test('a round or chamfer uses 2 mm when the edge can take it, and the widest fit when it cannot', async () => {
	await import('@/worker/geometry');
	const top = { id: 'e1', at: [5, 0, 1], along: [1, 0, 0], amount: 2, key: 'fillet-1.e1' };
	const rounded = await built('part-fit', 'body-top', chain([
		primitive('box-1', 'cube', { width: 10, depth: 10, height: 1 }),
		{ op: 'fillet', name: 'fillet-1', radius: 2, picks: [top], owner: 'box-1' },
	]));
	expect(rounded.bodies[0].indices.length).toBeGreaterThan(0);
	expect(rounded.fitted?.[0]?.key).toBe('fillet-1.e1');
	expect(rounded.fitted[0].amount).toBeGreaterThan(0.8);
	expect(rounded.fitted[0].amount).toBeLessThan(1);

	const side = { id: 'e1', at: [0, 0, 0.5], along: [0, 0, 1], amount: 2, key: 'fillet-1.e1' };
	const tall = await built('part-fit', 'body-side', chain([
		primitive('box-1', 'cube', { width: 10, depth: 10, height: 1 }),
		{ op: 'fillet', name: 'fillet-1', radius: 2, picks: [side], owner: 'box-1' },
	]));
	expect(tall.bodies[0].indices.length).toBeGreaterThan(0);
	expect(tall.fitted || []).toEqual([]);

	const chamfered = await built('part-fit', 'body-chamfer', chain([
		primitive('box-1', 'cube', { width: 10, depth: 10, height: 1 }),
		{ op: 'chamfer', name: 'chamfer-1', distance: 2, picks: [{ id: 'e1', at: [5, 0, 1], along: [1, 0, 0], amount: 2, key: 'chamfer-1.e1' }], owner: 'box-1' },
	]));
	expect(chamfered.bodies[0].indices.length).toBeGreaterThan(0);
	expect(chamfered.fitted?.[0]?.key).toBe('chamfer-1.e1');
	expect(chamfered.fitted[0].amount).toBeGreaterThan(0.8);
	expect(chamfered.fitted[0].amount).toBeLessThan(1);

	const wide = await built('part-fit', 'body-wide', chain([
		primitive('cube-1', 'cube'),
		{ op: 'fillet', name: 'fillet-1', radius: 0.5, picks: [{ id: 'e1', at: [20, 0, 10], along: [0, 0, 1], amount: 0.5, key: 'fillet-1.e1' }], owner: 'cube-1' },
	]));
	expect(wide.fitted || []).toEqual([]);

	const pair = await built('part-fit', 'body-pair', chain([
		primitive('box-1', 'cube', { width: 10, depth: 10, height: 1 }),
		{ op: 'fillet', name: 'fillet-1', radius: 2, picks: [
			{ id: 'e1', at: [5, 0, 1], along: [1, 0, 0], amount: 2, key: 'fillet-1.e1' },
			{ id: 'e2', at: [5, 0, 0], along: [1, 0, 0], amount: 2, key: 'fillet-1.e2' },
		], owner: 'box-1' },
	]));
	expect(pair.bodies[0].indices.length).toBeGreaterThan(0);
	const paired = [...(pair.fitted || [])].sort((left, right) => left.key.localeCompare(right.key));
	expect(paired.map((row) => row.key)).toEqual(['fillet-1.e1', 'fillet-1.e2']);
	expect(paired[0].amount + paired[1].amount).toBeLessThan(1);
	expect(paired[0].amount).toBeGreaterThan(0.3);
	expect(paired[1].amount).toBeGreaterThan(0.3);

	const rim = await built('part-fit', 'body-rim', chain([
		primitive('cyl-1', 'cylinder', { radius: 8, height: 20 }),
		{ op: 'fillet', name: 'fillet-1', radius: 0.4, picks: [{ id: 'e1', at: [8, 0, 20], along: [0, 1, 0], amount: 0.4, key: 'fillet-1.e1' }], owner: 'cyl-1' },
	]));
	expect(rim.fitted || []).toEqual([]);
}, 120000);

test('a round can taper along an edge, and a chamfer can use two distances', async () => {
	await import('@/worker/geometry');
	const tapered = await built('part-trim', 'body-taper', chain([
		primitive('cube-1', 'cube'),
		{ op: 'fillet', name: 'fillet-1', radius: 0.5, picks: [{ id: 'e1', at: [20, 0, 10], along: [0, 0, 1], amount: 0.4, amount2: 1.2, mode: 'edge', key: 'fillet-1.e1', key2: 'fillet-1.e1.b' }], owner: 'cube-1' },
	]));
	expect(tapered.bodies[0].indices.length).toBeGreaterThan(0);

	const swapped = await built('part-trim', 'body-swap', chain([
		primitive('cube-1', 'cube'),
		{ op: 'fillet', name: 'fillet-1', radius: 0.5, picks: [{ id: 'e1', at: [20, 0, 10], along: [0, 0, 1], amount: 0.4, amount2: 1.2, mode: 'edge', flip: true, key: 'fillet-1.e1', key2: 'fillet-1.e1.b' }], owner: 'cube-1' },
	]));
	expect(swapped.bodies[0].indices.length).toBeGreaterThan(0);
	const nearCorner = (positions: number[], z: number) => {
		let best = Infinity;
		for (let i = 0; i < positions.length; i += 3) {
			if (Math.abs(positions[i + 2] - z) > 1.5) continue;
			best = Math.min(best, Math.hypot(positions[i] - 20, positions[i + 1]));
		}
		return best;
	};
	expect(nearCorner(tapered.bodies[0].positions, 1) < nearCorner(tapered.bodies[0].positions, 19)).not.toBe(nearCorner(swapped.bodies[0].positions, 1) < nearCorner(swapped.bodies[0].positions, 19));

	const sided = await built('part-trim', 'body-side', chain([
		primitive('cube-1', 'cube'),
		{ op: 'chamfer', name: 'chamfer-1', distance: 0.4, picks: [{ id: 'e1', at: [20, 0, 10], along: [0, 0, 1], amount: 0.4, amount2: 1.2, mode: 'side', key: 'chamfer-1.e1', key2: 'chamfer-1.e1.b' }], owner: 'cube-1' },
	]));
	expect(sided.bodies[0].indices.length).toBeGreaterThan(0);

	const flipped = await built('part-trim', 'body-flip', chain([
		primitive('cube-1', 'cube'),
		{ op: 'chamfer', name: 'chamfer-1', distance: 0.4, picks: [{ id: 'e1', at: [20, 0, 10], along: [0, 0, 1], amount: 0.4, amount2: 1.2, mode: 'side', flip: true, key: 'chamfer-1.e1', key2: 'chamfer-1.e1.b' }], owner: 'cube-1' },
	]));
	expect(flipped.bodies[0].indices.length).toBeGreaterThan(0);

	const again = await built('part-trim', 'body-flip', chain([
		primitive('cube-1', 'cube'),
		{ op: 'chamfer', name: 'chamfer-1', distance: 0.4, picks: [{ id: 'e1', at: [20, 0, 10], along: [0, 0, 1], amount: 0.4, amount2: 1.2, mode: 'side', flip: true, key: 'chamfer-1.e1', key2: 'chamfer-1.e1.b' }], owner: 'cube-1' },
	]));
	expect(again.bodies[0].indices.length).toBeGreaterThan(0);

	const sliced = await built('part-trim', 'body-slice', chain([
		primitive('cube-1', 'cube'),
		{ op: 'slice', name: 'slice-1', axis: 'z', start: 0, end: 180 },
		{ op: 'slice', name: 'slice-2', axis: 'z', start: 0, end: 90 },
	]));
	expect(sliced.bodies[0].indices.length).toBeGreaterThan(0);

	const { handleGeometry } = await import('@/worker/geometryCore');
	const apart = await handleGeometry({
		type: 'build',
		part: 'part-trim',
		body: 'body-apart',
		recipe: {
			apart: true,
			steps: [
				primitive('cube-1', 'cube'),
				{ ...primitive('cube-2', 'cube'), mode: 'new' },
				{ op: 'slice', name: 'slice-1', axis: 'z', start: 0, end: 180, owner: 'cube-1', inputs: ['cube-1', 'cube-2'] },
				{ op: 'slice', name: 'slice-2', axis: 'z', start: 0, end: 90, owner: 'slice-1', inputs: ['slice-1'] },
			],
		},
	});
	expect(apart.bodies[0].indices.length).toBeGreaterThan(0);

	const rebuilt = await handleGeometry({
		type: 'build',
		part: 'part-trim',
		body: 'body-apart',
		recipe: {
			apart: true,
			steps: [
				primitive('cube-3', 'cube', { width: 12, depth: 12, height: 12 }),
				{ ...primitive('cube-4', 'cube', { width: 8, depth: 8, height: 8 }), mode: 'new' },
			],
		},
	});
	expect(rebuilt.bodies[0].indices.length).toBeGreaterThan(0);

	await expect(built('part-loft', 'body-bad', [{
		op: 'loft',
		name: 'loft-bad',
		sections: [
			{ loop: rect(0, 0, 8, 6), frame: { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] } },
			{ loop: rect(0, 0, 8, 6), frame: { origin: [0, 0, 12], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] } },
		],
		rail: [{ x: 40, y: 40 }, { x: 50, y: 50 }],
		railFrame: { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] },
		height: 12,
	}])).rejects.toThrow(/guide|loft|rail/i);

	await expect(built('part-loft', 'body-rail', [{
		op: 'loft',
		name: 'loft-rail',
		sections: [
			{ loop: rect(0, 0, 8, 6), frame: { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] } },
			{ loop: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 0 }, { x: 0, y: 0 }], frame: { origin: [0, 0, 12], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] } },
		],
		rail: [{ x: 4, y: 0 }, { x: 4, y: 6 }, { x: 4, y: 12 }],
		railFrame: { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], normal: [0, -1, 0] },
		height: 12,
	}])).rejects.toThrow(/guide|loft|rail|profile/i);

	await expect(built('part-trim', 'body-closed', chain([
		primitive('cyl-1', 'cylinder', { radius: 8, height: 20 }),
		{ op: 'fillet', name: 'fillet-1', radius: 0.4, picks: [{ id: 'e1', at: [8, 0, 20], along: [0, 1, 0], amount: 0.4, amount2: 0.8, mode: 'edge' }], owner: 'cyl-1' },
	]))).rejects.toThrow(/same radius at both ends/);
}, 120000);

/** Counts hole-wall edges that belong to only one triangle. */
function holeWallCracks(mesh: { positions: number[]; indices: number[] }, cx: number, cy: number, radius: number) {
	const edges = new Map<string, number>();
	const key = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);
	for (let index = 0; index < mesh.indices.length; index += 3) {
		const tri = [mesh.indices[index], mesh.indices[index + 1], mesh.indices[index + 2]];
		for (const [a, b] of [[tri[0], tri[1]], [tri[1], tri[2]], [tri[2], tri[0]]]) edges.set(key(a, b), (edges.get(key(a, b)) || 0) + 1);
	}
	let cracks = 0;
	for (const [edge, count] of edges) {
		if (count !== 1) continue;
		const [ia, ib] = edge.split(':').map(Number);
		const ax = mesh.positions[ia * 3];
		const ay = mesh.positions[ia * 3 + 1];
		const az = mesh.positions[ia * 3 + 2];
		const bx = mesh.positions[ib * 3];
		const by = mesh.positions[ib * 3 + 1];
		const bz = mesh.positions[ib * 3 + 2];
		const ra = Math.hypot(ax - cx, ay - cy);
		const rb = Math.hypot(bx - cx, by - cy);
		if (Math.abs(ra - radius) > 0.25 || Math.abs(rb - radius) > 0.25) continue;
		if (Math.abs(az - bz) < 0.2 || Math.hypot(ax - bx, ay - by) < 0.2) continue;
		cracks += 1;
	}
	return cracks;
}

test('a cut matching a tube bore stays closed when a cube overlaps the hole', async () => {
	await import('@/worker/geometry');
	const cut = await built('part-bore', 'body-1', chain([
		primitive('cylinder-12', 'cylinder', { radius: 7, height: 6, x: 17, y: 10, z: 42 }),
		{ ...primitive('tube-6', 'tube', { radius: 13, inner: 4, height: 2, x: 17, y: 10, z: 48 }), mode: 'tool' },
		{ ...primitive('cube-12', 'cube', { width: 10, depth: 26, height: 2, x: 7, y: -3, z: 48 }), mode: 'tool' },
		{ op: 'merge', name: 'merge-9', target: 'cylinder-12', tool: 'tube-6', tools: ['tube-6', 'cube-12'] },
		{ ...primitive('cylinder-11', 'cylinder', { radius: 4, height: 8, x: 17, y: 10, z: 42 }), mode: 'tool' },
		{ op: 'diff', name: 'diff-9', target: 'merge-9', tool: 'cylinder-11' },
	]));
	expect(cut.bodies[0].indices.length).toBeGreaterThan(0);
	expect(holeWallCracks(cut.bodies[0], 17, 10, 4)).toBe(0);
}, 120000);

test('a pose-only rebuild shifts the cached solid', async () => {
	const { handleGeometry } = await import('@/worker/geometryCore');
	const first = await handleGeometry({
		type: 'build',
		part: 'part-shift',
		body: 'body-1',
		recipe: { steps: [primitive('cube-1', 'cube')] },
	});
	const before = Math.min(...first.bodies[0].positions.filter((_, index) => index % 3 === 0));
	const moved = await handleGeometry({
		type: 'build',
		part: 'part-shift',
		body: 'body-1',
		recipe: { steps: [primitive('cube-1', 'cube', { x: 6 })] },
	});
	expect(moved.reused).toBe(true);
	expect(moved.ran).toEqual([]);
	expect(Math.min(...moved.bodies[0].positions.filter((_, index) => index % 3 === 0))).toBeCloseTo(before + 6);

	const pair = await handleGeometry({
		type: 'build',
		part: 'part-shift',
		body: 'body-apart',
		recipe: {
			apart: true,
			steps: [primitive('cube-a', 'cube'), primitive('cube-b', 'cube', { x: 30 })],
		},
	});
	expect(pair.bodies[0].parts?.length).toBe(2);
	const slid = await handleGeometry({
		type: 'build',
		part: 'part-shift',
		body: 'body-apart',
		recipe: {
			apart: true,
			steps: [primitive('cube-a', 'cube', { x: 4 }), primitive('cube-b', 'cube', { x: 30 })],
		},
	});
	expect(slid.ran).toEqual([]);
	const knee = slid.bodies[0].parts.find((part) => part.id === 'cube-a');
	const ankle = slid.bodies[0].parts.find((part) => part.id === 'cube-b');
	expect(knee).toBeTruthy();
	expect(ankle).toBeTruthy();
	const kneeMin = Math.min(...slid.bodies[0].positions.slice(0, 0).concat(
		slid.bodies[0].indices.slice(knee.start, knee.start + knee.count).map((index) => slid.bodies[0].positions[index * 3]),
	));
	const ankleMin = Math.min(...slid.bodies[0].indices.slice(ankle.start, ankle.start + ankle.count).map((index) => slid.bodies[0].positions[index * 3]));
	expect(kneeMin).toBeCloseTo(4);
	expect(ankleMin).toBeCloseTo(30);
});

test('packing a large root mesh keeps every vertex', async () => {
	const { packParts } = await import('@/worker/geometryCache');
	const positions = Array.from({ length: 180000 }, (_, index) => index);
	const packed = packParts([
		{ id: 'merge-8', mesh: { positions, indices: [0, 1, 2], groups: [{ id: 'merge-8.body', start: 0, count: 3 }] } },
		{ id: 'cylinder-11', mesh: { positions: [1, 2, 3], indices: [0, 0, 0], groups: [{ id: 'cylinder-11.body', start: 0, count: 3 }] } },
	]);
	expect(packed.positions.length).toBe(180003);
	expect(packed.positions[179999]).toBe(179999);
	expect(packed.indices).toEqual([0, 1, 2, 60000, 60000, 60000]);
	expect(packed.parts).toEqual([
		{ id: 'merge-8', start: 0, count: 3 },
		{ id: 'cylinder-11', start: 3, count: 3 },
	]);
});
