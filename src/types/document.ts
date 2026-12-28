export type SketchEntity = {
	id: string;
	type: string;
	a?: string;
	b?: string;
	center?: string;
	radius?: number;
	sagitta?: number;
	bias?: number;
	points?: string[];
};

export type SketchPoint = { id: string; x: number; y: number; fixed?: boolean };

export type SketchItem = { id: string; kind: string; name?: string; target?: string; tools?: string[]; count?: number; text?: string };

export type Feature = {
	id: string;
	type: string;
	plane?: string;
	frame?: { origin: number[]; x: number[]; y: number[]; normal: number[] };
	distance?: string;
	radius?: string;
	width?: string;
	depth?: string;
	height?: string;
	inner?: string;
	sides?: string;
	pitch?: string;
	x?: string;
	y?: string;
	z?: string;
	rx?: string;
	ry?: string;
	rz?: string;
	edge?: string;
	edges?: { id: string; at: [number, number, number]; along: [number, number, number]; amount: string; mode?: 'uniform' | 'edge' | 'side'; amount2?: string; flip?: boolean }[];
	face?: string;
	wall?: string;
	thickness?: string;
	bends?: { id: string; at: string; angle: string; radius: string }[];
	flat?: boolean;
	format?: string;
	profile?: string;
	feature?: string;
	count?: number;
	spacing?: string;
	sketch?: string;
	sketches?: string[];
	guide?: string;
	mode?: string;
	extent?: 'one' | 'both' | 'face';
	until?: string;
	toward?: [number, number, number];
	target?: string;
	start?: string;
	end?: string;
	tool?: string;
	tools?: string[];
	points?: SketchPoint[];
	entities?: SketchEntity[];
	constraints?: { id?: string; type: string; value?: number | string; line?: string; a?: string; b?: string; point?: string; at?: string }[];
	free?: number;
	profiles?: { id: string; role: string; entities: string[] }[];
	items?: SketchItem[];
	name?: string;
	folder?: string;
};

export type Placement = { x: number; y: number; z: number; rx: number; ry: number; rz: number };

export type MeshData = {
	positions: number[] | Float32Array;
	indices: number[] | Uint32Array;
	groups?: { id: string; start: number; count: number }[];
	parts?: { id: string; start: number; count: number }[];
};

export type Body = {
	id: string;
	features: string[];
	placement: Placement;
	grids?: { xy?: boolean; xz?: boolean; yz?: boolean };
	hash?: string;
	mesh?: MeshData | null;
	name?: string;
	colour?: string;
	joined?: boolean;
	kept?: boolean;
	merged?: boolean;
	apart?: boolean;
	meshRev?: number;
	labelRev?: number;
};

export type Hinge = {
	axis: 'x' | 'y' | 'z';
	angle: number;
	pivot: { x: number; y: number; z: number };
	rest: Placement;
};

export type Joint = {
	id: string;
	a: string;
	b: string;
	hinge?: Hinge;
};

export type SolidConstraint = {
	id: string;
	type: string;
	a: string;
	b?: string;
	axis?: string;
	value?: string;
	x?: string;
	y?: string;
	z?: string;
};

export type Instance = {
	id: string;
	name: string;
	source: string;
	version: number;
	placement: Placement;
	bodies: Body[];
	features?: Feature[];
	folders?: { id: string; name: string }[];
	parameters?: Record<string, number>;
	muted?: string[];
	rollback?: string;
	colour?: string;
};

export type ConfigurationRow = { id: string; name: string; values: Record<string, number> };

export type Configurations = { active: string; rows: ConfigurationRow[] };

export type CadDocument = {
	id: string;
	name: string;
	kind?: 'part' | 'assembly';
	kernel?: string;
	version?: number;
	parameters: Record<string, number>;
	configurations?: Configurations;
	features: Feature[];
	bodies?: Body[];
	grids?: { xy?: boolean; xz?: boolean; yz?: boolean };
	instances?: Instance[];
	joints?: Joint[];
	constraints?: SolidConstraint[];
	folders?: { id: string; name: string }[];
	mesh?: MeshData | null;
	layer?: { z: number; loops: number[][][] } | null;
	slice?: { dirty?: boolean; layers?: { z: number; walls: number[][][]; infill: number[][][] }[] } | null;
	print?: Record<string, number>;
	revealed?: string[];
	concealed?: string[];
	folded?: string[];
	muted?: string[];
	rollback?: string;
	updated?: string;
	topology?: { faces: { id: string; feature: string; role: string }[]; edges: { id: string; feature: string; role: string }[] };
};

export type DocumentSummary = { id: string; name: string; updated?: string; folder?: string; kind?: 'part' | 'assembly'; version?: number; shared?: boolean };

export type SessionUser = { id: string; email: string; name?: string };
