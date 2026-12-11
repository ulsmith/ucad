import { buildBody as geometryBuild, fuseBodies, setGeometryTransport, type BuildBodiesRequest, type BuildBodiesResult, type SolidRecipe } from '@/kernel/Geometry';

export type KernelMesh = {
	positions: number[];
	indices: number[];
	groups?: { id: string; start: number; count: number }[];
};

export type KernelResult = {
	bodies?: KernelMesh[];
	step?: string;
	heap?: number;
	kept?: number;
};

type Waiter = {
	resolve: (result: BuildBodiesResult) => void;
	reject: (error: Error) => void;
};

let worker: Worker | null = null;
let ready: Promise<{ ms: number; heap: number }> | null = null;
let nextId = 1;
const pending = new Map<number, Waiter>();

export function kernelReady(): Promise<{ ms: number; heap: number }> {
	if (worker && ready) return ready;
	const current = new Worker(new URL('../worker/geometry.ts', import.meta.url), { type: 'module' });
	worker = current;
	const started = performance.now();
	ready = new Promise((resolve, reject) => {
		current.onmessage = (event: MessageEvent) => {
			const message = event.data || {};
			if (message.type === 'ready') {
				resolve({ ms: Math.round(performance.now() - started), heap: message.heap || 0 });
				return;
			}
			const waiter = pending.get(message.id);
			if (!waiter) return;
			pending.delete(message.id);
			if (message.ok) waiter.resolve(message.result || {});
			else waiter.reject(new Error(message.message || 'Open CASCADE rebuild failed'));
		};
		current.onerror = () => {
			const error = new Error('Geometry worker failed');
			reject(error);
			for (const waiter of pending.values()) waiter.reject(error);
			pending.clear();
			if (worker === current) {
				worker = null;
				ready = null;
			}
		};
	});
	return ready;
}

function post(message: BuildBodiesRequest): Promise<BuildBodiesResult> {
	return kernelReady().then(() => new Promise((resolve, reject) => {
		if (!worker) {
			reject(new Error('Geometry worker is closed'));
			return;
		}
		const id = nextId++;
		pending.set(id, { resolve, reject });
		worker.postMessage({ id, ...message });
	}));
}

setGeometryTransport({
	post,
	connected: () => !!worker,
	async close() {
		const current = worker;
		worker = null;
		ready = null;
		for (const waiter of pending.values()) waiter.reject(new Error('Geometry worker is closed'));
		pending.clear();
		current?.terminate();
	},
});

/** Overlay and ghost builds can pass fromStep; full part rebuilds go through Plate with the real value. */
export function buildBody(part: string, body: string, recipe: { steps: unknown[] }, fromStep: number | boolean = 0, step = false): Promise<KernelResult> {
	const start = typeof fromStep === 'boolean' ? 0 : fromStep;
	const wantStep = typeof fromStep === 'boolean' ? fromStep : step;
	return geometryBuild(part, body, recipe as SolidRecipe, start, wantStep);
}

/** One STEP file for several solids, each built from its own recipe. */
export async function fuseStep(part: string, bodies: { id: string; recipe: { steps: unknown[] } }[]): Promise<string> {
	const placements = bodies.map(() => ({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }));
	const result = await fuseBodies(part, bodies.map((item) => ({ id: item.id, recipe: item.recipe as SolidRecipe })), placements, false);
	return result.fused?.step || result.step || '';
}
