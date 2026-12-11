const placement = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
const body = (features) => ({ id: 'body-1', features, placement });

export const treeCases = [
	{
		name: 'open part',
		document: {
			features: [
				{ id: 'prism-1', type: 'prism', mode: 'new' },
				{ id: 'prism-2', type: 'prism', mode: 'tool' },
				{ id: 'diff-1', type: 'diff', target: 'prism-1', tool: 'prism-2' },
				{ id: 'cube-1', type: 'cube', mode: 'new' },
				{ id: 'cube-2', type: 'cube', mode: 'fuse' },
				{ id: 'cube-3', type: 'cube', mode: 'fuse' },
				{ id: 'merge-1', type: 'merge', target: 'cube-1', tool: 'cube-2', tools: ['cube-2', 'cube-3'] },
			],
			bodies: [body(['prism-1', 'prism-2', 'diff-1', 'cube-1', 'cube-2', 'cube-3', 'merge-1'])],
		},
		parent: { 'prism-1': 'diff-1', 'prism-2': 'diff-1', 'cube-1': 'merge-1', 'cube-2': 'merge-1', 'cube-3': 'merge-1' },
		roots: ['diff-1', 'merge-1'],
	},
	{
		name: 'two compounds in one body',
		document: {
			features: [
				{ id: 'cube-1', type: 'cube', mode: 'new' },
				{ id: 'cube-2', type: 'cube', mode: 'tool' },
				{ id: 'cube-3', type: 'cube', mode: 'fuse' },
				{ id: 'cube-4', type: 'cube', mode: 'tool' },
				{ id: 'diff-1', type: 'diff', target: 'cube-3', tool: 'cube-2' },
				{ id: 'intersect-1', type: 'intersect', target: 'cube-1', tool: 'cube-4' },
			],
			bodies: [body(['cube-1', 'cube-2', 'cube-3', 'cube-4', 'diff-1', 'intersect-1'])],
		},
		parent: { 'cube-3': 'diff-1', 'cube-2': 'diff-1', 'cube-1': 'intersect-1', 'cube-4': 'intersect-1' },
		roots: ['diff-1', 'intersect-1'],
	},
	{
		name: 'plate history nests',
		document: {
			features: [
				{ id: 'sketch-1', type: 'sketch' },
				{ id: 'extrude-1', type: 'extrude', sketch: 'sketch-1' },
				{ id: 'hole-1', type: 'hole', face: 'extrude-1.end' },
				{ id: 'fillet-1', type: 'fillet', edge: 'hole-1.rim' },
			],
			bodies: [body(['sketch-1', 'extrude-1', 'hole-1', 'fillet-1'])],
		},
		parent: { 'extrude-1': 'hole-1', 'hole-1': 'fillet-1' },
		roots: ['fillet-1'],
	},
	{
		name: 'two merges stay two merges',
		document: {
			features: [
				{ id: 'cube-1', type: 'cube', mode: 'new' },
				{ id: 'cube-2', type: 'cube', mode: 'fuse' },
				{ id: 'merge-1', type: 'merge', target: 'cube-1', tool: 'cube-2' },
				{ id: 'cube-3', type: 'cube', mode: 'new' },
				{ id: 'cube-4', type: 'cube', mode: 'fuse' },
				{ id: 'merge-2', type: 'merge', target: 'cube-3', tool: 'cube-4' },
			],
			bodies: [body(['cube-1', 'cube-2', 'merge-1', 'cube-3', 'cube-4', 'merge-2'])],
		},
		parent: { 'cube-1': 'merge-1', 'cube-2': 'merge-1', 'cube-3': 'merge-2', 'cube-4': 'merge-2' },
		roots: ['merge-1', 'merge-2'],
	},
	{
		name: 'a merge inside a diff',
		document: {
			features: [
				{ id: 'cube-1', type: 'cube', mode: 'new' },
				{ id: 'cube-2', type: 'cube', mode: 'fuse' },
				{ id: 'merge-1', type: 'merge', target: 'cube-1', tool: 'cube-2' },
				{ id: 'cube-3', type: 'cube', mode: 'tool' },
				{ id: 'diff-1', type: 'diff', target: 'merge-1', tool: 'cube-3' },
			],
			bodies: [body(['cube-1', 'cube-2', 'merge-1', 'cube-3', 'diff-1'])],
		},
		parent: { 'cube-1': 'merge-1', 'cube-2': 'merge-1', 'merge-1': 'diff-1', 'cube-3': 'diff-1' },
		roots: ['diff-1'],
	},
	{
		name: 'a fillet on a merge member trims the merge',
		document: {
			features: [
				{ id: 'cube-1', type: 'cube', mode: 'new' },
				{ id: 'cube-2', type: 'cube', mode: 'fuse' },
				{ id: 'merge-1', type: 'merge', target: 'cube-1', tool: 'cube-2' },
				{ id: 'fillet-1', type: 'fillet', edge: 'cube-2.edge' },
			],
			bodies: [body(['cube-1', 'cube-2', 'merge-1', 'fillet-1'])],
		},
		parent: { 'cube-1': 'merge-1', 'cube-2': 'merge-1', 'merge-1': 'fillet-1' },
		roots: ['fillet-1'],
	},
	{
		name: 'a loft and an extrude in one merge',
		document: {
			features: [
				{ id: 'loft-1', type: 'loft' },
				{ id: 'extrude-1', type: 'extrude', mode: 'new' },
				{ id: 'merge-1', type: 'merge', target: 'loft-1', tool: 'extrude-1' },
			],
			bodies: [body(['loft-1', 'extrude-1', 'merge-1'])],
		},
		parent: { 'loft-1': 'merge-1', 'extrude-1': 'merge-1' },
		roots: ['merge-1'],
	},
];
