import { expect, jest, test } from '@jest/globals';

type Message = { id?: number; type?: string; part?: string };
type Transport = { post: (message: Message) => Promise<Record<string, unknown>>; connected: () => boolean; close: () => Promise<void> };

let transport: Transport | null = null;

jest.unstable_mockModule('@/kernel/Geometry', () => ({
	setGeometryTransport: (next: Transport) => {
		transport = next;
	},
	buildBody: (part: string, body: string, recipe: unknown, fromStep: number, step: boolean) => transport?.post({ type: 'build', part, body, recipe, fromStep, step } as Message),
	fuseBodies: (part: string, bodies: unknown[], placements: unknown[], cut: boolean) => transport?.post({ type: 'fuse', part, bodies, placements, cut } as Message),
}));

class ReplyingWorker {
	static made: ReplyingWorker[] = [];
	onmessage: ((event: { data?: unknown }) => void) | null = null;
	onerror: (() => void) | null = null;
	ended = false;

	constructor() {
		ReplyingWorker.made.push(this);
		setTimeout(() => this.onmessage?.({ data: { type: 'ready', heap: 64 } }), 0);
	}

	/** Answers the way the geometry worker does, keyed on the part name. */
	postMessage(message: Message) {
		setTimeout(() => {
			if (message.part === 'hang') return;
			this.onmessage?.({ data: { id: 9999, ok: true } });
			if (message.part === 'bad') return this.onmessage?.({ data: { id: message.id, ok: false, message: 'bad solid' } });
			if (message.part === 'quiet') return this.onmessage?.({ data: { id: message.id, ok: false } });
			if (message.part === 'bare') return this.onmessage?.({ data: { id: message.id, ok: true } });
			if (message.part === 'plain') return this.onmessage?.({ data: { id: message.id, ok: true, result: { step: 'PLAIN' } } });
			this.onmessage?.({ data: { id: message.id, ok: true, result: { bodies: [{ positions: [0, 0, 0], indices: [0] }], fused: { step: 'FUSED' } } } });
		}, 0);
	}

	/** Stops the worker. */
	terminate() {
		this.ended = true;
	}
}

globalThis.Worker = ReplyingWorker as unknown as typeof Worker;

test('the kernel starts one worker and passes its replies back', async () => {
	const { buildBody, fuseStep, kernelReady } = await import('@/library/Kernel');
	expect(transport?.connected()).toBe(false);

	const built = await buildBody('part-1', 'body-1', { steps: [] }, true);
	expect(built.bodies?.[0].indices).toEqual([0]);
	expect(transport?.connected()).toBe(true);
	expect(await buildBody('part-1', 'body-1', { steps: [] }, 2, true)).toHaveProperty('bodies');
	expect(await kernelReady()).toEqual({ ms: expect.any(Number), heap: 64 });
	expect(ReplyingWorker.made).toHaveLength(1);

	expect(await fuseStep('part-1', [{ id: 'body-1', recipe: { steps: [] } }])).toBe('FUSED');
	expect(await fuseStep('plain', [{ id: 'body-1', recipe: { steps: [] } }])).toBe('PLAIN');
	expect(await fuseStep('bare', [{ id: 'body-1', recipe: { steps: [] } }])).toBe('');
	await expect(buildBody('bad', 'body-1', { steps: [] })).rejects.toThrow('bad solid');
	await expect(buildBody('quiet', 'body-1', { steps: [] })).rejects.toThrow('Open CASCADE rebuild failed');
});

test('a closed or failed worker rejects what is still waiting', async () => {
	const { kernelReady } = await import('@/library/Kernel');
	await kernelReady();
	const raced = transport!.post({ type: 'build', part: 'part-1' });
	await transport!.close();
	await expect(raced).rejects.toThrow('Geometry worker is closed');
	expect(ReplyingWorker.made[0].ended).toBe(true);

	await kernelReady();
	const held = transport!.post({ type: 'build', part: 'hang' });
	await new Promise((resolve) => setTimeout(resolve, 5));
	await transport!.close();
	await expect(held).rejects.toThrow('Geometry worker is closed');

	await kernelReady();
	const stuck = transport!.post({ type: 'build', part: 'hang' });
	await new Promise((resolve) => setTimeout(resolve, 5));
	const crashed = ReplyingWorker.made[ReplyingWorker.made.length - 1];
	crashed.onmessage?.({});
	crashed.onerror?.();
	await expect(stuck).rejects.toThrow('Geometry worker failed');
	expect(transport!.connected()).toBe(false);

	const before = ReplyingWorker.made.length;
	await kernelReady();
	expect(ReplyingWorker.made.length).toBe(before + 1);
	const stale = ReplyingWorker.made[before - 1];
	stale.onerror?.();
	expect(transport!.connected()).toBe(true);
	await transport!.close();
	await transport!.close();
});
