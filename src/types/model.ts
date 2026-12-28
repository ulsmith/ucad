export type ParameterName = 'width' | 'depth' | 'thickness' | 'hole' | 'fillet' | 'rib' | 'chamfer' | 'spacing';

export type Parameters = {
	width: number;
	depth: number;
	thickness: number;
	hole: number;
	fillet: number;
	rib?: number;
	chamfer?: number;
	spacing?: number;
	[key: string]: number | undefined;
};

export type SketchPoint = {
	id: string;
	x: number;
	y: number;
	fixed?: boolean;
};

export type SketchLine = { id: string; type: 'line'; a: string; b: string };
export type SketchArc = { id: string; type: 'arc'; a: string; b: string; sagitta: number; bias?: number };
export type SketchCircle = { id: string; type: 'circle'; center: string; radius: number };
/** A smooth curve through handles, in order. a and b are the first and last handle. */
export type SketchCurve = { id: string; type: 'curve'; a: string; b: string; points: string[] };
export type SketchEntity = SketchLine | SketchArc | SketchCircle | SketchCurve;

export type SketchConstraint =
	| { id: string; type: 'horizontal'; line: string }
	| { id: string; type: 'vertical'; line: string }
	| { id: string; type: 'coincident'; a: string; b: string; at?: string }
	| { id: string; type: 'distance'; a: string; b?: string; value: number | string }
	| { id: string; type: 'equal'; a: string; b: string }
	| { id: string; type: 'tangent'; a: string; b: string }
	| { id: string; type: 'angle'; a: string; b: string; value: number | string }
	| { id: string; type: 'parallel'; a: string; b: string }
	| { id: string; type: 'perpendicular'; a: string; b: string }
	| { id: string; type: 'concentric'; a: string; b: string }
	| { id: string; type: 'lock'; point?: string; line?: string };

export type SketchProfile = { id: string; role: 'outer' | 'hole'; entities: string[] };

export type SketchFrame = {
	origin: [number, number, number];
	x: [number, number, number];
	y: [number, number, number];
	normal: [number, number, number];
};

export type SketchShapeKind = 'line' | 'arc' | 'circle' | 'rectangle' | 'polygon' | 'curve' | 'text';
export type SketchComboKind = 'merge' | 'diff' | 'intersect';

export type SketchItem =
	| { id: string; kind: Exclude<SketchShapeKind, 'curve' | 'text'>; name?: string }
	| { id: string; kind: 'curve'; name?: string; count: number }
	| { id: string; kind: 'text'; name?: string; text: string }
	| { id: string; kind: SketchComboKind; name?: string; target: string; tools: string[] };

export type SketchFeature = {
	id: string;
	type: 'sketch';
	plane: 'xy' | 'xz' | 'yz' | 'face';
	frame?: SketchFrame;
	points: SketchPoint[];
	entities: SketchEntity[];
	constraints: SketchConstraint[];
	profiles: SketchProfile[];
	items?: SketchItem[];
	free?: number;
};

/** A tie between solids in a part. The first solid stays. The second moves. */
export type SolidConstraint =
	| { id: string; type: 'flush'; a: string; b: string; axis: 'x' | 'y' | 'z' }
	| { id: string; type: 'centre'; a: string; b: string }
	| { id: string; type: 'offset'; a: string; b: string; axis: 'x' | 'y' | 'z'; value: string }
	| { id: string; type: 'concentric'; a: string; b: string }
	| { id: string; type: 'lock'; a: string; x: string; y: string; z: string };

export type SketchConstraintInput =
	| { type: 'horizontal'; line: string }
	| { type: 'vertical'; line: string }
	| { type: 'coincident'; a: string; b: string }
	| { type: 'distance'; a: string; b?: string; value: number | string }
	| { type: 'equal'; a: string; b: string }
	| { type: 'tangent'; a: string; b: string }
	| { type: 'angle'; a: string; b: string; value: number | string }
	| { type: 'parallel'; a: string; b: string }
	| { type: 'perpendicular'; a: string; b: string }
	| { type: 'concentric'; a: string; b: string }
	| { type: 'lock'; point?: string; line?: string };

export type SketchEdit = {
	drag?: { point: string; x: number; y: number };
	shift?: { points: { id: string; x: number; y: number }[] };
	line?: { x1: number; y1: number; x2: number; y2: number };
	arc?: { x1: number; y1: number; x2: number; y2: number; x3: number; y3: number; bias?: number };
	circle?: { x: number; y: number; radius: number };
	rectangle?: { x1: number; y1: number; x2: number; y2: number };
	polygon?: { x: number; y: number; radius: number; sides?: number; angle?: number };
	curve?: { points: { x: number; y: number }[] };
	curvePoint?: { item: string; x: number; y: number };
	trim?: { line: string; x: number; y: number };
	offset?: { distance: number; item?: string };
	mirror?: { items: string[]; axis?: string };
	text?: { x: number; y: number; size: number; letters: string };
	letters?: { item: string; text: string };
	constraint?: SketchConstraintInput;
	drop?: { constraint: string };
	remove?: { item: string };
	combine?: { kind: SketchComboKind; target: string; tools: string[] };
	turn?: { item: string; angle: number };
	order?: { item: string; before: string };
	sketch?: string;
};

/** A solid's own shift inside its body, stored as parameter names. */
type AxisPose = {
	x?: string;
	y?: string;
	z?: string;
	rx?: string;
	ry?: string;
	rz?: string;
};

export type ExtrudeFeature = {
	id: string;
	type: 'extrude';
	sketch: string;
	distance: string;
	mode?: 'new' | 'fuse' | 'tool';
	extent?: 'one' | 'both' | 'face';
	until?: string;
	toward?: [number, number, number];
} & AxisPose;

export type HoleFeature = {
	id: string;
	type: 'hole';
	face: string;
	profile: string;
};

/** One picked edge. at is a point on the edge and along its direction there, both in the body's own axes. */
export type EdgePick = {
	id: string;
	at: [number, number, number];
	along: [number, number, number];
	amount: string;
	mode?: 'uniform' | 'edge' | 'side';
	amount2?: string;
	flip?: boolean;
};

export type FilletFeature = {
	id: string;
	type: 'fillet';
	edge: string;
	radius: string;
	edges?: EdgePick[];
};

export type CutFeature = {
	id: string;
	type: 'cut';
	face: string;
	profile: string;
	sketch: string;
};

export type RevolveFeature = {
	id: string;
	type: 'revolve';
	sketch: string;
	axis: 'z';
	plane: 'xz';
} & AxisPose;

export type ChamferFeature = {
	id: string;
	type: 'chamfer';
	edge: string;
	distance: string;
	edges?: EdgePick[];
};

/** Opens one flat face and leaves a wall. face is the opening, such as cube-1.end. */
export type ShellFeature = {
	id: string;
	type: 'shell';
	face: string;
	wall: string;
};

/** A wedge cut from a solid. start and end are parameter names, in degrees, turning counter-clockwise around the axis. The pivot parameters move that axis off the middle. */
export type SliceFeature = {
	id: string;
	type: 'slice';
	target: string;
	start: string;
	end: string;
};

/** A fold across the sheet. at, angle and radius are parameter names. at is a sketch coordinate. */
export type SheetBend = {
	id: string;
	at: string;
	angle: string;
	radius: string;
};

/** A sketch thickened into a sheet, then folded. Flat shows the blank. */
export type SheetFeature = {
	id: string;
	type: 'sheet';
	sketch: string;
	thickness: string;
	bends: SheetBend[];
	flat?: boolean;
};

/** A solid read from a STEP or STL file. data is the file, base64. */
export type ImportFeature = {
	id: string;
	type: 'import';
	format: 'stl' | 'step';
	data: string;
};

export type MirrorFeature = {
	id: string;
	type: 'mirror';
	feature: string;
	plane: 'yz' | 'xz';
};

export type PatternFeature = {
	id: string;
	type: 'pattern';
	feature: string;
	count: number;
	spacing: string;
	direction: 'x' | 'y' | 'z';
};

export type SweepFeature = {
	id: string;
	type: 'sweep';
	sketch: string;
	radius?: string;
	profile?: string;
} & AxisPose;

export type LoftFeature = {
	id: string;
	type: 'loft';
	sketches: string[];
	distance: string;
	guide?: string;
} & AxisPose;

export type DiffFeature = {
	id: string;
	type: 'diff';
	target: string;
	tool: string;
	tools?: string[];
} & AxisPose;

export type IntersectFeature = {
	id: string;
	type: 'intersect';
	target: string;
	tool: string;
	tools?: string[];
} & AxisPose;

export type MergeFeature = {
	id: string;
	type: 'merge';
	target: string;
	tool: string;
	tools?: string[];
} & AxisPose;

export type PrimitiveType = 'cube' | 'cylinder' | 'sphere' | 'cone' | 'tube' | 'torus' | 'prism' | 'pyramid' | 'thread';

export type PrimitiveFeature = {
	id: string;
	type: PrimitiveType;
	mode?: 'new' | 'fuse' | 'tool';
	width?: string;
	depth?: string;
	height?: string;
	radius?: string;
	inner?: string;
	sides?: string;
	pitch?: string;
	x?: string;
	y?: string;
	z?: string;
	rx?: string;
	ry?: string;
	rz?: string;
	name?: string;
	folder?: string;
};

export type Feature = (SketchFeature | ExtrudeFeature | HoleFeature | FilletFeature | CutFeature | RevolveFeature | ChamferFeature | ShellFeature | SliceFeature | SheetFeature | ImportFeature | MirrorFeature | PatternFeature | SweepFeature | LoftFeature | DiffFeature | IntersectFeature | MergeFeature | PrimitiveFeature) & {
	name?: string;
	folder?: string;
};

export type Pull = { face: string; distance: number };

export type Op =
	| { type: 'place'; body?: string; instance?: string; placement: Placement }
	| { type: 'insert'; instance: Instance }
	| { type: 'update'; instance: string; source?: string; version: number; name?: string; bodies: Body[]; features?: Feature[]; folders?: { id: string; name: string }[]; parameters?: Parameters; muted?: string[]; rollback?: string }
	| { type: 'set'; name: string; value: number }
	| { type: 'feature'; command: { command: string; plane?: 'xy' | 'xz' | 'yz' | 'face'; frame?: SketchFrame; distance?: number; radius?: number; target?: string; mode?: 'new' | 'fuse' | 'tool'; count?: number; spacing?: number; direction?: 'x' | 'y' | 'z'; mirror?: 'yz' | 'xz'; into?: string; extent?: 'one' | 'both' | 'face'; until?: string; toward?: [number, number, number] } }
	| { type: 'sketch'; edit: SketchEdit }
	| { type: 'pull'; pull: Pull }
	| { type: 'print'; print: Partial<PrintSettings> }
	| { type: 'merge'; a: string; b: string }
	| { type: 'diff'; a: string; b: string }
	| { type: 'rename'; target: 'feature' | 'body' | 'folder' | 'instance'; id: string; name: string }
	| { type: 'title'; name: string }
	| { type: 'shift'; feature: string; into: string }
	| { type: 'order'; feature: string; before: string; part?: boolean }
	| { type: 'mute'; feature: string; muted: boolean }
	| { type: 'rollback'; feature: string }
	| { type: 'remove'; target: 'feature' | 'body' | 'instance'; id: string; ids?: string[] }
	| { type: 'folder'; id: string; name: string; remove?: boolean }
	| { type: 'body'; id: string; name?: string }
	| { type: 'file'; feature: string; features?: string[]; folder: string }
	| { type: 'duplicate'; feature: string; features?: string[]; folder?: string; into?: string }
	| { type: 'paste'; roots: string[]; carried: { features: Feature[]; parameters: Record<string, number>; bodies: { id: string; name?: string; colour?: string; features: string[]; placement: Placement }[] }; folder?: string; into?: string }
	| { type: 'offset'; feature: string; x: number; y: number; z: number; rx?: number; ry?: number; rz?: number; px?: number; py?: number; pz?: number }
	| { type: 'edge'; kind: 'fillet' | 'chamfer'; body: string; feature?: string; target?: string; at: [number, number, number]; along: [number, number, number]; amount?: number }
	| { type: 'unedge'; feature: string; edge: string }
	| { type: 'edgemode'; feature: string; edge: string; mode: 'uniform' | 'edge' | 'side'; flip?: boolean }
	| { type: 'shown'; revealed: string[]; concealed: string[]; folded?: string[] }
	| { type: 'grids'; body: string; xy: boolean; xz: boolean; yz: boolean }
	| { type: 'colour'; body: string; colour: string }
	| { type: 'joint'; id: string; a: string; b: string; remove?: boolean; hinge?: Hinge | null; pose?: Placement }
	| { type: 'tie'; id?: string; kind?: SolidConstraint['type']; a?: string; b?: string; remove?: boolean }
	| { type: 'configurations'; active: string; rows: ConfigurationRow[]; parameters?: Record<string, number> }
	| { type: 'restore'; features: Feature[]; bodies: { id: string; features: string[]; placement: Placement; hash?: string; stepHashes?: string[]; name?: string; colour?: string; joined?: boolean; kept?: boolean; merged?: boolean; apart?: boolean; meshRev?: number; grids?: { xy?: boolean; xz?: boolean; yz?: boolean } }[]; parameters: Parameters; folders?: { id: string; name: string }[]; instances?: Instance[]; joints?: Joint[]; constraints?: SolidConstraint[]; kind?: 'part' | 'assembly' };

export type Edit = { version: number; op: Op };

export type TopologyItem = {
	id: string;
	feature: string;
	role: string;
};

export type MeshGroup = {
	id: string;
	start: number;
	count: number;
};

export type Mesh = {
	positions: number[];
	indices: number[];
	groups?: MeshGroup[];
	parts?: MeshGroup[];
};

export type Placement = {
	x: number;
	y: number;
	z: number;
	rx: number;
	ry: number;
	rz: number;
};

export type Body = {
	id: string;
	features: string[];
	placement: Placement;
	grids?: { xy?: boolean; xz?: boolean; yz?: boolean };
	hash?: string;
	stepHashes?: string[];
	mesh?: Mesh;
	name?: string;
	colour?: string;
	joined?: boolean;
	kept?: boolean;
	merged?: boolean;
	apart?: boolean;
	meshRev?: number;
	labelRev?: number;
};

/** A turn of one inserted part about an axis through a point. `rest` is that part at angle 0. */
export type Hinge = {
	axis: 'x' | 'y' | 'z';
	angle: number;
	pivot: { x: number; y: number; z: number };
	rest: Placement;
};

/** Two inserted parts. Without a hinge they move as one. A hinge swings `b` around `a`. */
export type Joint = {
	id: string;
	a: string;
	b: string;
	hinge?: Hinge;
};

/**
 * A part file used by an assembly. `source` is that file.
 * `version` is the part version last shown here.
 * Features, folders and parameters are that same version, so the tree matches the solid.
 * Name, colour and placement belong to this assembly. The part is changed in its own tab.
 */
export type Instance = {
	id: string;
	name: string;
	source: string;
	version: number;
	placement: Placement;
	bodies: Body[];
	features?: Feature[];
	folders?: { id: string; name: string }[];
	parameters?: Parameters;
	muted?: string[];
	rollback?: string;
	colour?: string;
};

export type PlacementInput = {
	body?: string;
	instance?: string;
	x: number;
	y: number;
	z: number;
	rx?: number;
	ry?: number;
	rz?: number;
};

export type Layer = {
	z: number;
	loops: number[][][];
};

export type PrintSettings = {
	layerHeight: number;
	lineWidth: number;
	walls: number;
	infill: number;
};

export type SliceLayer = {
	z: number;
	walls: number[][][];
	infill: number[][][];
};

export type Slice = {
	dirty: boolean;
	stamp: string;
	layers: SliceLayer[];
};

/** One named set of the part's numbers. The active row is the solid. */
export type ConfigurationRow = {
	id: string;
	name: string;
	values: Record<string, number>;
};

export type Configurations = {
	active: string;
	rows: ConfigurationRow[];
};

export type CadDocument = {
	id: string;
	name: string;
	kind?: 'part' | 'assembly';
	kernel: 'opencascade';
	version: number;
	parameters: Parameters;
	configurations?: Configurations;
	features: Feature[];
	bodies: Body[];
	grids?: { xy?: boolean; xz?: boolean; yz?: boolean };
	instances?: Instance[];
	joints?: Joint[];
	constraints?: SolidConstraint[];
	folders?: { id: string; name: string }[];
	topology: {
		faces: TopologyItem[];
		edges: TopologyItem[];
	};
	mesh: Mesh;
	layer: Layer;
	print: PrintSettings;
	slice?: Slice;
	revealed?: string[];
	concealed?: string[];
	folded?: string[];
	muted?: string[];
	rollback?: string;
	model?: number;
	updated: string;
};

export type DocumentSummary = {
	id: string;
	name: string;
	updated: string;
	folder?: string;
	kind?: 'part' | 'assembly';
	version?: number;
	shared?: boolean;
};

export type LibraryFolder = {
	id: string;
	name: string;
	parent?: string;
};
