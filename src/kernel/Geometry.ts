import type { Placement, SketchFrame } from '@/types/model';
import type { Region } from '@/kernel/SketchItems';

export type LoopPoint = { x: number; y: number; sagitta?: number; bias?: number };

export type EdgeStep = { id: string; at: [number, number, number]; along: [number, number, number]; amount: number; key?: string; mode?: 'uniform' | 'edge' | 'side'; amount2?: number; key2?: string; flip?: boolean };

type StepPose = { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number };

export type SolidStep =
	| ({ op: 'extrude'; name: string; loop: LoopPoint[]; height: number; mode: 'new' | 'fuse' | 'tool'; circle?: { x: number; y: number; radius: number }; shapes?: Region[]; plane?: 'XY' | 'XZ' | 'YZ' | 'FACE'; frame?: { origin: number[]; x: number[]; y: number[]; normal: number[] }; extent?: 'one' | 'both'; reverse?: boolean; normal?: number[]; draft?: number } & StepPose)
	| ({ op: 'revolve'; name: string; loop: LoopPoint[]; plane: 'XZ'; axis: [number, number, number]; mode: 'fuse' } & StepPose)
	| { op: 'cut'; name: string; circle: { x: number; y: number; radius: number }; height: number }
	| { op: 'pattern'; name: string; target: string; count: number; spacing: number; direction: 'x' | 'y' | 'z' }
	| { op: 'mirror'; name: string; target: string; plane: 'YZ' | 'XZ' }
	| { op: 'shell'; name: string; thickness: number; at: [number, number, number]; normal: [number, number, number]; owner?: string }
	| { op: 'slice'; name: string; owner?: string; axis: 'x' | 'y' | 'z'; start: number; end: number; pivot?: { x: number; y: number; z: number } }
	| { op: 'sheet'; name: string; loop: LoopPoint[]; height: number; bends: { at: number; angle: number; radius: number }[]; flat?: boolean; shapes?: Region[]; plane?: 'XY' | 'XZ' | 'YZ' | 'FACE'; frame?: { origin: number[]; x: number[]; y: number[]; normal: number[] }; normal?: number[] }
	| { op: 'import'; name: string; format: 'stl' | 'step'; data: string }
	| { op: 'fillet'; name: string; radius: number; atZ: number; edges?: 'all'; picks?: EdgeStep[]; owner?: string }
	| { op: 'chamfer'; name: string; distance: number; atZ: number; edges?: 'all'; picks?: EdgeStep[]; owner?: string }
	| ({ op: 'sweep'; name: string; path: LoopPoint[]; radius?: number; plane?: 'XZ'; frame?: SketchFrame; profile?: LoopPoint[]; profileFrame?: SketchFrame } & StepPose)
	| ({ op: 'loft'; name: string; bottom: LoopPoint[]; top: LoopPoint[]; height: number; frames?: [SketchFrame, SketchFrame]; sections?: { loop: LoopPoint[]; frame?: SketchFrame }[]; rail?: LoopPoint[]; railFrame?: SketchFrame } & StepPose)
	| ({ op: 'diff'; name: string; tool: string; tools?: string[]; target?: string } & StepPose)
	| ({ op: 'intersect'; name: string; tool: string; tools?: string[]; target?: string } & StepPose)
	| ({ op: 'merge'; name: string; tool: string; tools?: string[]; target?: string } & StepPose)
	| {
			op: 'primitive';
			name: string;
			shape: 'cube' | 'cylinder' | 'sphere' | 'cone' | 'tube' | 'torus' | 'prism' | 'pyramid' | 'thread';
			mode: 'new' | 'fuse' | 'tool';
			width?: number;
			depth?: number;
			height?: number;
			radius?: number;
			inner?: number;
			radiusY?: number;
			innerY?: number;
			oval?: number;
			sides?: number;
			pitch?: number;
			form?: number;
			hand?: number;
			starts?: number;
			x?: number;
			y?: number;
			z?: number;
			rx?: number;
			ry?: number;
			rz?: number;
	  };

export type SolidRecipe = { steps: SolidStep[]; apart?: boolean; meshRev?: number };

export type SolidResult = {
	positions: number[];
	indices: number[];
	groups: { id: string; start: number; count: number }[];
	step: string;
};

export type BodyMesh = {
	positions: number[];
	indices: number[];
	groups: { id: string; start: number; count: number }[];
	parts?: { id: string; start: number; count: number }[];
};

export type RebuildTimings = {
	threadMs?: number;
	booleanMs?: number;
	meshMs?: number;
	stepsMs?: number;
	totalMs?: number;
};

export type BuildBodiesResult = {
	bodies: BodyMesh[];
	step?: string;
	fused?: BodyMesh & { step?: string; volume?: number };
	asked?: string[];
	fromStep?: number;
	heap?: number;
	kept?: number;
	made?: number;
	dropped?: string[];
	solids?: number;
	ran?: string[];
	reused?: boolean;
	timings?: RebuildTimings;
	fitted?: { key: string; amount: number }[];
};

export type BuildBodiesRequest = {
	type?: 'build' | 'mesh' | 'fuse' | 'compound' | 'drop' | 'idle' | 'touch' | 'stats';
	part?: string;
	body?: string;
	recipe?: SolidRecipe;
	fromStep?: number;
	bodies?: { id: string; recipe: SolidRecipe }[];
	olderThan?: number;
	recipes?: SolidRecipe[];
	placements?: Placement[];
	fuse?: boolean;
	cut?: boolean;
	step?: boolean;
	meshBodies?: boolean;
};

export type GeometryTransport = {
	post(message: BuildBodiesRequest): Promise<BuildBodiesResult>;
	close(): Promise<void>;
	connected(): boolean;
};

let transport: GeometryTransport | null = null;
let builds = 0;
let chain: Promise<void> = Promise.resolve();
let lastAsked: string[] = [];
let lastFromStep = 0;
let lastRan: string[] = [];
let lastTimings: RebuildTimings = {};

/** The page and the API each install their own worker. The rebuild calls stay the same. */
export function setGeometryTransport(next: GeometryTransport | null) {
	transport = next;
}

function addTimings(incoming?: RebuildTimings) {
	if (!incoming) return;
	for (const key of ['threadMs', 'booleanMs', 'meshMs', 'stepsMs', 'totalMs'] as const) {
		const value = Number(incoming[key]) || 0;
		if (!value) continue;
		lastTimings[key] = Math.round(((lastTimings[key] || 0) + value) * 10) / 10;
	}
}

function note(result: BuildBodiesResult): BuildBodiesResult {
	if (result.asked?.length) lastAsked = lastAsked.concat(result.asked);
	if (result.ran?.length) lastRan = lastRan.concat(result.ran);
	if (typeof result.fromStep === 'number') lastFromStep = result.fromStep;
	addTimings(result.timings);
	return result;
}

function post(message: BuildBodiesRequest): Promise<BuildBodiesResult> {
	if (!transport) return Promise.reject(new Error('Geometry worker is closed'));
	return transport.post(message);
}

function enqueue<T>(work: () => Promise<T>): Promise<T> {
	const run = chain.then(work);
	chain = run.then(
		() => undefined,
		() => undefined,
	);
	return run;
}

export function geometryBuilds(): number {
	return builds;
}

export function geometryAsked(): string[] {
	return lastAsked.slice();
}

export function geometryFromStep(): number {
	return lastFromStep;
}

export function geometryRan(): string[] {
	return lastRan.slice();
}

export function geometryTimings(): RebuildTimings {
	return { ...lastTimings };
}

export function formatGeometryTimings(timings: RebuildTimings = lastTimings): string {
	const total = Number(timings.totalMs) || 0;
	if (!total) return '';
	const parts: string[] = [];
	if (timings.threadMs) parts.push(`threads ${formatMs(timings.threadMs)}`);
	if (timings.booleanMs) parts.push(`booleans ${formatMs(timings.booleanMs)}`);
	if (timings.meshMs) parts.push(`mesh ${formatMs(timings.meshMs)}`);
	const detail = parts.length ? ` (${parts.join(', ')})` : '';
	return `Rebuilt in ${formatMs(total)}${detail}`;
}

function formatMs(ms: number): string {
	if (ms >= 1000) return `${(ms / 1000).toFixed(ms >= 10000 ? 0 : 1)}s`;
	return `${Math.round(ms)}ms`;
}

export function resetGeometryAsked(): void {
	lastAsked = [];
	lastFromStep = 0;
	lastRan = [];
	lastTimings = {};
}

export function buildBodies(request: BuildBodiesRequest): Promise<BuildBodiesResult> {
	return enqueue(async () => {
		builds += 1;
		return note(await post(request));
	});
}

export function buildBody(part: string, body: string, recipe: SolidRecipe, fromStep: number, step: boolean): Promise<BuildBodiesResult> {
	return enqueue(async () => {
		builds += 1;
		return note(await post({ type: 'build', part, body, recipe, fromStep, step }));
	});
}

export function compoundBodies(part: string, bodies: { id: string; recipe: SolidRecipe }[], placements: Placement[]): Promise<BuildBodiesResult> {
	return enqueue(async () => {
		builds += 1;
		return note(await post({ type: 'compound', part, bodies, placements }));
	});
}

export function fuseBodies(part: string, bodies: { id: string; recipe: SolidRecipe }[], placements: Placement[], cut: boolean): Promise<BuildBodiesResult> {
	return enqueue(async () => {
		builds += 1;
		return note(await post({ type: 'fuse', part, bodies, placements, cut, step: true }));
	});
}

export function touchPart(id: string): void {
	if (!transport?.connected()) return;
	void enqueue(async () => {
		await post({ type: 'touch', part: id });
	});
}

export function dropIdleParts(olderThan?: number): Promise<BuildBodiesResult> {
	return enqueue(async () => post({ type: 'idle', olderThan }));
}

export function geometryCache(): Promise<{ heap: number; kept: number; made: number }> {
	return enqueue(async () => {
		const result = await post({ type: 'stats' });
		return { heap: result.heap || 0, kept: result.kept || 0, made: result.made || 0 };
	});
}

export function buildSolid(recipe: SolidRecipe): Promise<SolidResult> {
	return buildBodies({ recipes: [recipe], step: true }).then((built) => {
		const mesh = built.bodies[0];
		if (!mesh?.indices.length) throw new Error('The part has no solid');
		return { positions: mesh.positions, indices: mesh.indices, groups: mesh.groups, step: built.step || '' };
	});
}

export async function closeGeometry(): Promise<void> {
	const current = transport;
	transport = null;
	lastAsked = [];
	if (current) await current.close();
}
