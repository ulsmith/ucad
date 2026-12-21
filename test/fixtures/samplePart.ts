import { applyCommand, createBlank } from '@/kernel/Part';

/** A part with two cubes, a sketch line, and the feature kinds the property panel lists. */
export function sample() {
	let document = applyCommand(createBlank('part-1', 'Bracket'), { command: 'cube' });
	document = applyCommand(document, { command: 'cube' });
	document = applyCommand(document, { command: 'sketch', plane: 'xy' });
	const sketch = document.features.find((feature) => feature.type === 'sketch');
	if (sketch) {
		sketch.items = [
			{ id: 'line-1', kind: 'line', x1: 0, y1: 0, x2: 12, y2: 0 },
			{ id: 'line-2', kind: 'line', x1: 0, y1: 0, x2: 0, y2: 8 },
			{ id: 'curve-1', kind: 'curve' },
			{ id: 'arc-1', kind: 'arc' },
			{ id: 'circle-1', kind: 'circle' },
			{ id: 'rect-1', kind: 'rectangle' },
			{ id: 'rect-2', kind: 'rectangle' },
			{ id: 'poly-1', kind: 'polygon' },
			{ id: 'text-1', kind: 'text' },
			{ id: 'merge-item', kind: 'merge', target: 'circle-1', tools: ['rect-1'] },
			{ id: 'spline-1', kind: 'spline' },
		];
		sketch.constraints = [{ id: 'c-1', type: 'angle', a: 'e1', b: 'e2', value: 'sketch-1.angle' }];
		document.parameters['sketch-1.angle'] = 90;
		sketch.free = 0;
		sketch.points = [
			{ id: 'p1', x: 0, y: 0 },
			{ id: 'p2', x: 10, y: 0 },
			{ id: 'p3', x: 0, y: 10 },
			{ id: 'p4', x: 0.01, y: 0 },
		];
		sketch.entities = [
			{ id: 'e1', type: 'line', a: 'p1', b: 'p2' },
			{ id: 'e2', type: 'line', a: 'p2', b: 'p3' },
			{ id: 'e3', type: 'line', a: 'p3', b: 'p1' },
			{ id: 'e4', type: 'line', a: 'p1', b: 'p4' },
			{ id: 'e5', type: 'line', a: 'missing', b: 'p1' },
			{ id: 'e6', type: 'line', a: 'p1', b: 'p1' },
			{ id: 'e7', type: 'circle', center: 'p1', radius: 3 },
			{ id: 'e8', type: 'arc', a: 'p1', b: 'p2' },
			{ id: 'e9', type: 'curve', a: 'p2', b: 'p3' },
		];
	}
	const mesh = { positions: [0, 0, 0, 10, 0, 0, 0, 10, 4], indices: [0, 1, 2], groups: [] };
	document.mesh = mesh;
	document.bodies = (document.bodies || []).map((body) => ({ ...body, mesh, placement: body.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } }));
	document.features.push(
		{ id: 'fillet-1', type: 'fillet', name: 'Round', radius: 'fillet-1.radius', edge: 'cube-1.edge', edges: [{ id: 'e1', amount: 'fillet-1.radius' }] },
		{ id: 'thread-1', type: 'thread', name: 'Thread', radius: 'thread-1.radius', pitch: 'thread-1.pitch' },
		{ id: 'slice-1', type: 'slice', name: 'Slice', target: 'cube-1', start: 'slice-1.start', end: 'slice-1.end' },
		{ id: 'shell-1', type: 'shell', name: 'Shell', wall: 'shell-1.wall', face: 'cube-1.end' },
		{ id: 'sheet-1', type: 'sheet', name: 'Sheet', sketch: 'sketch-1', thickness: 'sheet-1.thickness', bends: [], flat: false },
		{ id: 'extrude-1', type: 'extrude', name: 'Extrude', distance: 'extrude-1.distance', extent: 'both', sketch: 'sketch-1', draft: 'extrude-1.draft' },
		{ id: 'import-1', type: 'import', name: 'Scan', format: 'stl' },
		{ id: 'step-1', type: 'import', name: 'Brought', format: 'step' },
		{ id: 'chamfer-1', type: 'chamfer', name: 'Chamfer', distance: 'chamfer-1.distance' },
		{ id: 'cone-1', type: 'cone', name: 'Cone', radius: 'cone-1.radius', height: 'cone-1.height' },
		{ id: 'cylinder-1', type: 'cylinder', name: 'Cylinder', radius: 'cylinder-1.radius', height: 'cylinder-1.height' },
		{ id: 'sphere-1', type: 'sphere', name: 'Sphere', radius: 'sphere-1.radius' },
		{ id: 'tube-1', type: 'tube', name: 'Tube', radius: 'tube-1.radius', inner: 'tube-1.inner', height: 'tube-1.height' },
		{ id: 'torus-1', type: 'torus', name: 'Torus', radius: 'torus-1.radius', inner: 'torus-1.inner' },
		{ id: 'prism-1', type: 'prism', name: 'Prism', radius: 'prism-1.radius', sides: 'prism-1.sides', height: 'prism-1.height' },
		{ id: 'pyramid-1', type: 'pyramid', name: 'Pyramid', radius: 'pyramid-1.radius', sides: 'pyramid-1.sides', height: 'pyramid-1.height' },
		{ id: 'flat-1', type: 'sheet', name: 'Flat', flat: true, thickness: 'flat-1.thickness', sketch: 'sketch-1', bends: [{ at: 'flat-1.at', angle: 'flat-1.angle', radius: 'flat-1.radius' }, { at: 'flat-1.at2', angle: 'flat-1.angle2', radius: 'flat-1.radius2' }] },
		{ id: 'hole-1', type: 'hole', name: 'Hole', profile: 'line-1', distance: 'hole-1.distance' },
		{ id: 'cut-1', type: 'cut', name: 'Cut', profile: 'line-1', distance: 'cut-1.distance', extent: 'face' },
		{ id: 'merge-1', type: 'merge', name: 'Merge', tools: ['cube-1'] },
		{ id: 'loft-1', type: 'loft', name: 'Loft', sketches: ['sketch-1', 'sketch-2'], distance: 'loft-1.distance' },
		{ id: 'sketch-2', type: 'sketch', name: 'Side', plane: 'xz', items: [], entities: [{ id: 'c1', type: 'circle' }, { id: 'c2', type: 'circle' }], points: [{ id: 'q1', x: 1, y: 4 }] },
	);
	const cube = document.features.find((feature) => feature.type === 'cube');
	if (cube) cube.x = 'cube-1.x';
	document.parameters = {
		...document.parameters,
		'fillet-1.radius': 1,
		'thread-1.radius': 5,
		'thread-1.pitch': 1,
		'thread-1.form': 0,
		'thread-1.hand': 1,
		'thread-1.starts': 1,
		'slice-1.start': 0,
		'slice-1.end': 90,
		'shell-1.wall': 1,
		'sheet-1.thickness': 1,
		'extrude-1.distance': 8,
		'extrude-1.draft': 2,
		'chamfer-1.distance': 1,
		'cone-1.radius': 4,
		'cone-1.inner': 0,
		'cone-1.height': 12,
		'cylinder-1.radius': 4,
		'cylinder-1.height': 10,
		'sphere-1.radius': 6,
		'tube-1.radius': 5,
		'tube-1.inner': 3,
		'tube-1.height': 8,
		'torus-1.radius': 10,
		'torus-1.inner': 2,
		'prism-1.radius': 6,
		'prism-1.sides': 6,
		'prism-1.height': 8,
		'pyramid-1.radius': 6,
		'pyramid-1.sides': 4,
		'pyramid-1.height': 8,
		'flat-1.thickness': 1,
		'flat-1.at': 10,
		'flat-1.angle': 90,
		'flat-1.radius': 1,
		'flat-1.at2': 20,
		'flat-1.angle2': 45,
		'flat-1.radius2': 1,
		'hole-1.distance': 5,
		'cut-1.distance': 4,
		'loft-1.distance': 12,
		'sketch-1.angle': 45,
		'sketch-2.z': 20,
		'cube-1.x': 0,
	};
	document.instances = [
		{ id: 'inst-1', name: 'Bracket', source: 'part-a', version: 1, placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, features: [], bodies: [] },
		{ id: 'inst-2', name: 'Latch', source: 'part-b', version: 1, placement: { x: 20, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, features: [], bodies: [] },
	];
	document.joints = [{ id: 'joint-1', a: 'inst-1', b: 'inst-2', hinge: { axis: 'z', angle: 30, pivot: { x: 0, y: 0, z: 0 }, rest: { x: 20, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } } }];
	document.folders = [{ id: 'folder-1', name: 'Hardware' }];
	return document;
}

