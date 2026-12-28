import { z } from 'zod';
import type { PrimitiveType } from '@/types/model';

const vectorSchema = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);

const ConstraintSchema = z.discriminatedUnion('type', [
	z.object({ id: z.string(), type: z.literal('horizontal'), line: z.string() }),
	z.object({ id: z.string(), type: z.literal('vertical'), line: z.string() }),
	z.object({ id: z.string(), type: z.literal('coincident'), a: z.string(), b: z.string(), at: z.string().optional() }),
	z.object({ id: z.string(), type: z.literal('distance'), a: z.string(), b: z.string().optional(), value: z.union([z.number(), z.string()]) }),
	z.object({ id: z.string(), type: z.literal('equal'), a: z.string(), b: z.string() }),
	z.object({ id: z.string(), type: z.literal('tangent'), a: z.string(), b: z.string() }),
	z.object({ id: z.string(), type: z.literal('angle'), a: z.string(), b: z.string(), value: z.union([z.number(), z.string()]) }),
	z.object({ id: z.string(), type: z.literal('parallel'), a: z.string(), b: z.string() }),
	z.object({ id: z.string(), type: z.literal('perpendicular'), a: z.string(), b: z.string() }),
	z.object({ id: z.string(), type: z.literal('concentric'), a: z.string(), b: z.string() }),
	z.object({ id: z.string(), type: z.literal('lock'), point: z.string().optional(), line: z.string().optional() }),
]);

const browserFields = {
	name: z.string().max(120).optional(),
	folder: z.string().max(80).optional(),
};

const SketchSchema = z.object({
	...browserFields,
	id: z.string(),
	type: z.literal('sketch'),
	plane: z.enum(['xy', 'xz', 'yz', 'face']),
	frame: z.object({
		origin: z.tuple([z.number(), z.number(), z.number()]),
		x: z.tuple([z.number(), z.number(), z.number()]),
		y: z.tuple([z.number(), z.number(), z.number()]),
		normal: z.tuple([z.number(), z.number(), z.number()]),
	}).optional(),
	points: z.array(z.object({ id: z.string(), x: z.number(), y: z.number(), fixed: z.boolean().optional() })),
	entities: z.array(
		z.discriminatedUnion('type', [
			z.object({ id: z.string(), type: z.literal('line'), a: z.string(), b: z.string() }),
			z.object({ id: z.string(), type: z.literal('arc'), a: z.string(), b: z.string(), sagitta: z.number(), bias: z.number().optional() }),
			z.object({ id: z.string(), type: z.literal('circle'), center: z.string(), radius: z.number() }),
			z.object({ id: z.string(), type: z.literal('curve'), a: z.string(), b: z.string(), points: z.array(z.string()).min(2).max(32) }),
		]),
	),
	constraints: z.array(ConstraintSchema),
	profiles: z.array(z.object({ id: z.string(), role: z.enum(['outer', 'hole']), entities: z.array(z.string()) })),
	items: z.array(z.union([
		z.object({ id: z.string(), kind: z.enum(['line', 'arc', 'circle', 'rectangle', 'polygon']), name: z.string().max(120).optional() }),
		z.object({ id: z.string(), kind: z.literal('curve'), name: z.string().max(120).optional(), count: z.number().int().min(2).max(32) }),
		z.object({ id: z.string(), kind: z.literal('text'), name: z.string().max(120).optional(), text: z.string().min(1).max(64) }),
		z.object({ id: z.string(), kind: z.enum(['merge', 'diff', 'intersect']), name: z.string().max(120).optional(), target: z.string(), tools: z.array(z.string()).min(1) }),
	])).optional(),
	free: z.number().optional(),
});

export const PullSchema = z.object({
	face: z.string(),
	distance: z.number(),
});

export const PrintPatchSchema = z.object({
	layerHeight: z.number().optional(),
	lineWidth: z.number().optional(),
	walls: z.number().optional(),
	infill: z.number().optional(),
});

export const SketchEditSchema = z.object({
	drag: z.object({ point: z.string(), x: z.number(), y: z.number() }).optional(),
	shift: z.object({ points: z.array(z.object({ id: z.string(), x: z.number(), y: z.number() })).max(8) }).optional(),
	line: z.object({ x1: z.number(), y1: z.number(), x2: z.number(), y2: z.number() }).optional(),
	arc: z.object({
		x1: z.number(),
		y1: z.number(),
		x2: z.number(),
		y2: z.number(),
		x3: z.number(),
		y3: z.number(),
		bias: z.number().optional(),
	}).optional(),
	circle: z.object({ x: z.number(), y: z.number(), radius: z.number() }).optional(),
	rectangle: z.object({ x1: z.number(), y1: z.number(), x2: z.number(), y2: z.number() }).optional(),
	polygon: z.object({ x: z.number(), y: z.number(), radius: z.number(), sides: z.number().int().min(3).max(64).optional(), angle: z.number().optional() }).optional(),
	curve: z.object({ points: z.array(z.object({ x: z.number(), y: z.number() })).min(2).max(32) }).optional(),
	text: z.object({ x: z.number(), y: z.number(), size: z.number().positive().max(500), letters: z.string().min(1).max(64) }).optional(),
	letters: z.object({ item: z.string(), text: z.string().min(1).max(64) }).optional(),
	curvePoint: z.object({ item: z.string(), x: z.number(), y: z.number() }).optional(),
	trim: z.object({ line: z.string(), x: z.number(), y: z.number() }).optional(),
	offset: z.object({ distance: z.number(), item: z.string().optional() }).optional(),
	mirror: z.object({ items: z.array(z.string()).min(1).max(32), axis: z.string().optional() }).optional(),
	drop: z.object({ constraint: z.string() }).optional(),
	remove: z.object({ item: z.string() }).optional(),
	combine: z.object({ kind: z.enum(['merge', 'diff', 'intersect']), target: z.string(), tools: z.array(z.string()).min(1).max(16) }).optional(),
	turn: z.object({ item: z.string(), angle: z.number() }).optional(),
	order: z.object({ item: z.string(), before: z.string() }).optional(),
	sketch: z.string().optional(),
	constraint: z.discriminatedUnion('type', [
		z.object({ type: z.literal('horizontal'), line: z.string() }),
		z.object({ type: z.literal('vertical'), line: z.string() }),
		z.object({ type: z.literal('coincident'), a: z.string(), b: z.string() }),
		z.object({ type: z.literal('distance'), a: z.string(), b: z.string().optional(), value: z.union([z.number(), z.string()]) }),
		z.object({ type: z.literal('equal'), a: z.string(), b: z.string() }),
		z.object({ type: z.literal('tangent'), a: z.string(), b: z.string() }),
		z.object({ type: z.literal('angle'), a: z.string(), b: z.string(), value: z.union([z.number(), z.string()]) }),
		z.object({ type: z.literal('parallel'), a: z.string(), b: z.string() }),
		z.object({ type: z.literal('perpendicular'), a: z.string(), b: z.string() }),
		z.object({ type: z.literal('concentric'), a: z.string(), b: z.string() }),
		z.object({ type: z.literal('lock'), point: z.string().optional(), line: z.string().optional() }),
	]).optional(),
});

const PlacementSchema = z.object({ x: z.number(), y: z.number(), z: z.number(), rx: z.number(), ry: z.number(), rz: z.number() });
const HingeSchema = z.object({
	axis: z.enum(['x', 'y', 'z']),
	angle: z.number().finite().min(-360).max(360),
	pivot: z.object({ x: z.number().finite(), y: z.number().finite(), z: z.number().finite() }),
	rest: PlacementSchema,
});

const InstanceBodySchema = z.object({
	id: z.string(),
	name: z.string().max(120).optional(),
	features: z.array(z.string()),
	placement: PlacementSchema,
	mesh: z.object({
		positions: z.array(z.number()),
		indices: z.array(z.number()),
		groups: z.array(z.object({ id: z.string(), start: z.number(), count: z.number() })).optional(),
		parts: z.array(z.object({ id: z.string(), start: z.number(), count: z.number() })).optional(),
	}).optional(),
	colour: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
}).strict();

const InstanceTreeSchema = {
	features: z.array(z.any()).optional(),
	folders: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
	parameters: z.any().optional(),
	muted: z.array(z.string()).optional(),
	rollback: z.string().optional(),
};

const InstanceSchema = z.object({
	id: z.string(),
	name: z.string().max(120),
	source: z.string(),
	version: z.number(),
	placement: PlacementSchema,
	bodies: z.array(InstanceBodySchema),
	...InstanceTreeSchema,
}).strict();

export const OpSchema = z.discriminatedUnion('type', [
	z.object({
		type: z.literal('place'),
		body: z.string().optional(),
		instance: z.string().optional(),
		placement: PlacementSchema,
	}),
	z.object({ type: z.literal('insert'), instance: InstanceSchema }),
	z.object({
		type: z.literal('update'),
		instance: z.string(),
		source: z.string().optional(),
		version: z.number(),
		name: z.string().max(120).optional(),
		bodies: z.array(InstanceBodySchema),
		...InstanceTreeSchema,
	}),
	z.object({ type: z.literal('set'), name: z.string(), value: z.number() }),
	z.object({
		type: z.literal('feature'),
		command: z.object({
			command: z.string(),
			plane: z.enum(['xy', 'xz', 'yz', 'face']).optional(),
			frame: z.object({
				origin: z.tuple([z.number(), z.number(), z.number()]),
				x: z.tuple([z.number(), z.number(), z.number()]),
				y: z.tuple([z.number(), z.number(), z.number()]),
				normal: z.tuple([z.number(), z.number(), z.number()]),
			}).optional(),
			distance: z.number().optional(),
			radius: z.number().optional(),
			target: z.string().optional(),
			mode: z.enum(['new', 'fuse', 'tool']).optional(),
			count: z.number().optional(),
			spacing: z.number().optional(),
			direction: z.enum(['x', 'y', 'z']).optional(),
			mirror: z.enum(['yz', 'xz']).optional(),
			into: z.string().optional(),
			sketch: z.string().optional(),
			sketches: z.array(z.string()).max(8).optional(),
			extent: z.enum(['one', 'both', 'face']).optional(),
			until: z.string().optional(),
			toward: z.tuple([z.number(), z.number(), z.number()]).optional(),
		}),
	}),
	z.object({ type: z.literal('sketch'), edit: SketchEditSchema }),
	z.object({ type: z.literal('pull'), pull: PullSchema }),
	z.object({ type: z.literal('print'), print: PrintPatchSchema }),
	z.object({ type: z.literal('merge'), a: z.string(), b: z.string() }),
	z.object({ type: z.literal('diff'), a: z.string(), b: z.string() }),
	z.object({ type: z.literal('rename'), target: z.enum(['feature', 'body', 'folder', 'instance']), id: z.string(), name: z.string().max(120) }),
	z.object({ type: z.literal('title'), name: z.string().max(120) }),
	z.object({ type: z.literal('shift'), feature: z.string(), into: z.string() }),
	z.object({ type: z.literal('order'), feature: z.string(), before: z.string(), part: z.boolean().optional() }),
	z.object({ type: z.literal('mute'), feature: z.string(), muted: z.boolean() }),
	z.object({ type: z.literal('rollback'), feature: z.string() }),
	z.object({ type: z.literal('remove'), target: z.enum(['feature', 'body', 'instance']), id: z.string(), ids: z.array(z.string()).max(200).optional() }),
	z.object({ type: z.literal('folder'), id: z.string(), name: z.string().max(120), remove: z.boolean().optional() }),
	z.object({ type: z.literal('body'), id: z.string().regex(/^body-\d+$/), name: z.string().max(120).optional() }),
	z.object({ type: z.literal('file'), feature: z.string(), features: z.array(z.string()).max(200).optional(), folder: z.string() }),
	z.object({ type: z.literal('duplicate'), feature: z.string(), features: z.array(z.string()).max(200).optional(), folder: z.string().optional(), into: z.string().optional() }),
	z.object({
		type: z.literal('paste'),
		roots: z.array(z.string().min(1).max(80)).min(1).max(200),
		folder: z.string().max(80).optional(),
		into: z.string().max(80).optional(),
		carried: z.object({
			features: z.lazy(() => carriedFeatureList()),
			parameters: z.record(z.string().max(240), z.number().finite()),
			bodies: z.array(z.object({
				id: z.string().max(80),
				name: z.string().max(120).optional(),
				features: z.array(z.string().max(80)).max(400),
				placement: PlacementSchema,
				colour: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
			}).strict()).max(200),
		}),
	}),
	z.object({ type: z.literal('offset'), feature: z.string(), x: z.number(), y: z.number(), z: z.number(), rx: z.number().optional(), ry: z.number().optional(), rz: z.number().optional(), px: z.number().optional(), py: z.number().optional(), pz: z.number().optional() }),
	z.object({ type: z.literal('edge'), kind: z.enum(['fillet', 'chamfer']), body: z.string(), feature: z.string().optional(), target: z.string().max(120).optional(), at: vectorSchema, along: vectorSchema, amount: z.number().positive().optional() }),
	z.object({ type: z.literal('unedge'), feature: z.string(), edge: z.string() }),
	z.object({ type: z.literal('edgemode'), feature: z.string(), edge: z.string(), mode: z.enum(['uniform', 'edge', 'side']), flip: z.boolean().optional() }),
	z.object({ type: z.literal('shown'), revealed: z.array(z.string().max(120)).max(400), concealed: z.array(z.string().max(120)).max(400), folded: z.array(z.string().max(120)).max(400).optional() }),
	z.object({ type: z.literal('grids'), body: z.string(), xy: z.boolean(), xz: z.boolean(), yz: z.boolean() }),
	z.object({ type: z.literal('colour'), body: z.string(), colour: z.string().regex(/^$|^#[0-9a-fA-F]{6}$/) }),
	z.object({
		type: z.literal('joint'),
		id: z.string().regex(/^joint-\d+$/),
		a: z.string(),
		b: z.string(),
		remove: z.boolean().optional(),
		hinge: HingeSchema.nullable().optional(),
		pose: PlacementSchema.optional(),
	}),
	z.object({
		type: z.literal('tie'),
		id: z.string().regex(/^tie-\d+$/).optional(),
		kind: z.enum(['flush', 'centre', 'offset', 'concentric', 'lock']).optional(),
		a: z.string().optional(),
		b: z.string().optional(),
		remove: z.boolean().optional(),
	}),
	z.object({
		type: z.literal('configurations'),
		active: z.string().max(40),
		rows: z.array(z.object({
			id: z.string().regex(/^config-\d+$/),
			name: z.string().min(1).max(80),
			values: z.record(z.string(), z.number()),
		})).max(24),
		parameters: z.record(z.string(), z.number()).optional(),
	}),
]);

const poseFields = {
	x: z.string().optional(),
	y: z.string().optional(),
	z: z.string().optional(),
	rx: z.string().optional(),
	ry: z.string().optional(),
	rz: z.string().optional(),
};

const ExtrudeSchema = z.object({
	...browserFields,
	...poseFields,
	id: z.string(),
	type: z.literal('extrude'),
	sketch: z.string(),
	distance: z.string(),
	mode: z.enum(['new', 'fuse', 'tool']).optional(),
	extent: z.enum(['one', 'both', 'face']).optional(),
	until: z.string().optional(),
	toward: z.tuple([z.number(), z.number(), z.number()]).optional(),
});

const HoleSchema = z.object({
	...browserFields,
	id: z.string(),
	type: z.literal('hole'),
	face: z.string(),
	profile: z.string(),
});

const EdgePickSchema = z.object({
	id: z.string(),
	at: vectorSchema,
	along: vectorSchema,
	amount: z.string(),
	mode: z.enum(['uniform', 'edge', 'side']).optional(),
	amount2: z.string().optional(),
	flip: z.boolean().optional(),
});

const FilletSchema = z.object({
	...browserFields,
	id: z.string(),
	type: z.literal('fillet'),
	edge: z.string(),
	radius: z.string(),
	edges: z.array(EdgePickSchema).optional(),
});

const CutSchema = z.object({
	...browserFields,
	id: z.string(),
	type: z.literal('cut'),
	face: z.string(),
	profile: z.string(),
	sketch: z.string(),
});

const RevolveSchema = z.object({
	...browserFields,
	...poseFields,
	id: z.string(),
	type: z.literal('revolve'),
	sketch: z.string(),
	axis: z.literal('z'),
	plane: z.literal('xz'),
});

const ChamferSchema = z.object({
	...browserFields,
	id: z.string(),
	type: z.literal('chamfer'),
	edge: z.string(),
	distance: z.string(),
	edges: z.array(EdgePickSchema).optional(),
});

const ShellSchema = z.object({
	...browserFields,
	id: z.string(),
	type: z.literal('shell'),
	face: z.string(),
	wall: z.string(),
});

const SliceSchema = z.object({
	...browserFields,
	id: z.string(),
	type: z.literal('slice'),
	target: z.string(),
	start: z.string(),
	end: z.string(),
});

const SheetBendSchema = z.object({
	id: z.string(),
	at: z.string(),
	angle: z.string(),
	radius: z.string(),
});

const SheetSchema = z.object({
	...browserFields,
	id: z.string(),
	type: z.literal('sheet'),
	sketch: z.string(),
	thickness: z.string(),
	bends: z.array(SheetBendSchema).max(8),
	flat: z.boolean().optional(),
});

const ImportSchema = z.object({
	...browserFields,
	id: z.string(),
	type: z.literal('import'),
	format: z.enum(['stl', 'step']),
	data: z.string().min(8).max(20_000_000),
});

const MirrorSchema = z.object({
	...browserFields,
	id: z.string(),
	type: z.literal('mirror'),
	feature: z.string(),
	plane: z.enum(['yz', 'xz']),
});

const PatternSchema = z.object({
	...browserFields,
	id: z.string(),
	type: z.literal('pattern'),
	feature: z.string(),
	count: z.number(),
	spacing: z.string(),
	direction: z.enum(['x', 'y', 'z']),
});

const SweepSchema = z.object({
	...browserFields,
	...poseFields,
	id: z.string(),
	type: z.literal('sweep'),
	sketch: z.string(),
	radius: z.string().optional(),
	profile: z.string().optional(),
});

const LoftSchema = z.object({
	...browserFields,
	...poseFields,
	id: z.string(),
	type: z.literal('loft'),
	sketches: z.array(z.string()).min(2).max(8),
	distance: z.string(),
	guide: z.string().optional(),
});

const DiffSchema = z.object({
	...browserFields,
	...poseFields,
	id: z.string(),
	type: z.literal('diff'),
	target: z.string(),
	tool: z.string(),
	tools: z.array(z.string()).optional(),
});

const MergeSchema = z.object({
	...browserFields,
	...poseFields,
	id: z.string(),
	type: z.literal('merge'),
	target: z.string(),
	tool: z.string(),
	tools: z.array(z.string()).optional(),
});

const IntersectSchema = z.object({
	...browserFields,
	...poseFields,
	id: z.string(),
	type: z.literal('intersect'),
	target: z.string(),
	tool: z.string(),
	tools: z.array(z.string()).optional(),
});

/** The zod object for one primitive shape. */
function primitiveSchema<T extends PrimitiveType>(type: T) {
	return z.object({
		...browserFields,
		id: z.string(),
		type: z.literal(type),
		mode: z.enum(['new', 'fuse', 'tool']).optional(),
		width: z.string().optional(),
		depth: z.string().optional(),
		height: z.string().optional(),
		radius: z.string().optional(),
		inner: z.string().optional(),
		sides: z.string().optional(),
		pitch: z.string().optional(),
		x: z.string().optional(),
		y: z.string().optional(),
		z: z.string().optional(),
		rx: z.string().optional(),
		ry: z.string().optional(),
		rz: z.string().optional(),
	});
}

const FeatureSchema = z.discriminatedUnion('type', [
	SketchSchema,
	ExtrudeSchema,
	HoleSchema,
	FilletSchema,
	CutSchema,
	ShellSchema,
	SliceSchema,
	SheetSchema,
	ImportSchema,
	RevolveSchema,
	ChamferSchema,
	MirrorSchema,
	PatternSchema,
	SweepSchema,
	LoftSchema,
	DiffSchema,
	IntersectSchema,
	MergeSchema,
	primitiveSchema('cube'),
	primitiveSchema('cylinder'),
	primitiveSchema('sphere'),
	primitiveSchema('cone'),
	primitiveSchema('tube'),
	primitiveSchema('torus'),
	primitiveSchema('prism'),
	primitiveSchema('pyramid'),
	primitiveSchema('thread'),
]);

/** Features copied with a paste. */
function carriedFeatureList() {
	return z.array(FeatureSchema).max(400);
}

export const DocumentSchema = z.object({
	id: z.string(),
	name: z.string(),
	kind: z.enum(['part', 'assembly']).optional(),
	kernel: z.literal('opencascade'),
	version: z.number(),
	model: z.number().optional(),
	bodies: z.array(z.object({
		id: z.string(),
		name: z.string().max(120).optional(),
		features: z.array(z.string()),
		placement: PlacementSchema.strict(),
		hash: z.string().optional(),
		stepHashes: z.array(z.string()).optional(),
		joined: z.boolean().optional(),
		kept: z.boolean().optional(),
		merged: z.boolean().optional(),
		apart: z.boolean().optional(),
		meshRev: z.number().optional(),
		labelRev: z.number().optional(),
		colour: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
		grids: z.object({
			xy: z.boolean().optional(),
			xz: z.boolean().optional(),
			yz: z.boolean().optional(),
		}).optional(),
		mesh: z.object({
			positions: z.array(z.number()),
			indices: z.array(z.number()),
			groups: z.array(z.object({ id: z.string(), start: z.number(), count: z.number() })).optional(),
			parts: z.array(z.object({ id: z.string(), start: z.number(), count: z.number() })).optional(),
		}).optional(),
	}).strict()),
	grids: z.object({
		xy: z.boolean().optional(),
		xz: z.boolean().optional(),
		yz: z.boolean().optional(),
	}).optional(),
	instances: z.array(InstanceSchema).optional(),
	joints: z.array(z.object({
		id: z.string().regex(/^joint-\d+$/),
		a: z.string(),
		b: z.string(),
		hinge: HingeSchema.optional(),
	}).strict()).optional(),
	constraints: z.array(z.discriminatedUnion('type', [
		z.object({ id: z.string(), type: z.literal('flush'), a: z.string(), b: z.string(), axis: z.enum(['x', 'y', 'z']) }),
		z.object({ id: z.string(), type: z.literal('centre'), a: z.string(), b: z.string() }),
		z.object({ id: z.string(), type: z.literal('offset'), a: z.string(), b: z.string(), axis: z.enum(['x', 'y', 'z']), value: z.string() }),
		z.object({ id: z.string(), type: z.literal('concentric'), a: z.string(), b: z.string() }),
		z.object({ id: z.string(), type: z.literal('lock'), a: z.string(), x: z.string(), y: z.string(), z: z.string() }),
	])).optional(),
	parameters: z.object({
		width: z.number(),
		depth: z.number(),
		thickness: z.number(),
		hole: z.number(),
		fillet: z.number(),
		rib: z.number().optional(),
		chamfer: z.number().optional(),
		spacing: z.number().optional(),
	}).catchall(z.number()),
	configurations: z.object({
		active: z.string(),
		rows: z.array(z.object({
			id: z.string(),
			name: z.string(),
			values: z.record(z.string(), z.number()),
		})).max(24),
	}).optional(),
	features: z.array(FeatureSchema),
	topology: z.object({
		faces: z.array(z.object({ id: z.string(), feature: z.string(), role: z.string() })),
		edges: z.array(z.object({ id: z.string(), feature: z.string(), role: z.string() })),
	}),
	mesh: z.object({
		positions: z.array(z.number()),
		indices: z.array(z.number()),
		groups: z.array(z.object({ id: z.string(), start: z.number(), count: z.number() })).optional(),
		parts: z.array(z.object({ id: z.string(), start: z.number(), count: z.number() })).optional(),
	}),
	layer: z.object({
		z: z.number(),
		loops: z.array(z.array(z.array(z.number()))),
	}),
	folders: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
	revealed: z.array(z.string()).optional(),
	concealed: z.array(z.string()).optional(),
	folded: z.array(z.string()).optional(),
	muted: z.array(z.string()).optional(),
	rollback: z.string().optional(),
	print: z.object({
		layerHeight: z.number(),
		lineWidth: z.number(),
		walls: z.number(),
		infill: z.number(),
	}),
	slice: z.object({
		dirty: z.boolean(),
		stamp: z.string(),
		layers: z.array(
			z.object({
				z: z.number(),
				walls: z.array(z.array(z.array(z.number()))),
				infill: z.array(z.array(z.array(z.number()))),
			}),
		),
	}),
	updated: z.string(),
});

export const SummarySchema = z.object({
	id: z.string(),
	name: z.string(),
	updated: z.string(),
	folder: z.string().optional(),
	kind: z.enum(['part', 'assembly']).optional(),
	version: z.number().optional(),
	shared: z.boolean().optional(),
});

export const FolderSchema = z.object({
	id: z.string(),
	name: z.string(),
	parent: z.string().optional(),
});
