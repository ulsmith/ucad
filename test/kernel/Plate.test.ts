import { expect, test } from '@jest/globals';
import { setGeometryTransport } from '@/kernel/Geometry';
import { bodyRecipe, compoundDocument, createBlend, createBracket, createHook, createPlate, fuseDocument, instanceLacksMesh, loftSpan, meshToStl, pullFace, rebuild, rebuildHits, refillAssemblyMeshes, shownBody, sliceMesh, solidPlan } from '@/kernel/Plate';
import { createAssembly } from '@/kernel/Assembly';
import { applyCommand, createBlank } from '@/kernel/Part';
import { editSketch } from '@/kernel/Sketch';
import { RebuildError } from '@/kernel/RebuildError';
import type { SketchFeature } from '@/types/model';

const triangle = {
	positions: [0, 0, 0, 10, 0, 0, 0, 10, 4],
	indices: [0, 1, 2],
	groups: [{ id: 'extrude-1', start: 0, count: 3 }],
	parts: [{ id: 'extrude-1', start: 0, count: 3 }],
};

/** A geometry worker that returns one triangle and a STEP string. */
function transport() {
	return {
		connected: () => true,
		close: async () => undefined,
		post: async () => ({ bodies: [triangle], step: 'STEP', solids: 1, fused: { ...triangle, step: 'STEP', volume: 8 }, timings: { totalMs: 12 } }),
	};
}

test('a plate, a bracket, a hook, and a blend compile into a mesh', async () => {
	setGeometryTransport(transport());
	for (const make of [createPlate, createBracket, createHook, createBlend]) {
		const built = await rebuild(make('part-1', 'Part'));
		expect(built.document.mesh.indices.length).toBe(3);
		expect(built.changed).toEqual(['body-1']);
		expect(built.note).toMatch(/12ms/);
		const again = await rebuild(built.document);
		expect(again.changed).toEqual([]);
		expect(rebuildHits()).toContain('body-1');
	}
});

test('a cube can be pulled, planned, sliced, and written as STL', async () => {
	setGeometryTransport(transport());
	const document = applyCommand(createBlank('part-1', 'Block'), { command: 'cube' });
	const pulled = pullFace(document, { face: 'cube-1.end', distance: 30 });
	expect(pulled.parameters[document.features[0].type === 'cube' ? document.features[0].height : '']).toBe(30);
	expect(() => pullFace(document, { face: 'cube-1.side', distance: 4 })).toThrow(RebuildError);
	const plan = solidPlan(document);
	expect(plan.bodies[0].recipe.steps.length).toBeGreaterThan(0);
	expect(bodyRecipe(document, 'body-1')?.recipe.steps).toEqual(plan.bodies[0].recipe.steps);
	expect(bodyRecipe(document, 'missing')).toBeNull();
	const built = await rebuild(document);
	const mesh = await shownBody(built.document, 'body-1', []);
	expect(mesh.indices).toEqual([0, 1, 2]);
	const stl = meshToStl('Block 1', mesh);
	expect(stl.startsWith('solid Block1')).toBe(true);
	expect(stl).toMatch(/endsolid/);
	expect(sliceMesh(mesh, 2)).toEqual([]);
	const fused = await fuseDocument(built.document);
	expect(fused.volume).toBe(8);
	const compound = await compoundDocument(built.document);
	expect(compound.step).toBe('STEP');
	expect(instanceLacksMesh({ id: 'i', source: 'part-1', name: 'Block', version: 1, placement: built.document.bodies[0].placement, bodies: [], features: built.document.features })).toBe(true);
});

test('an oval cylinder keeps a second radius in the recipe', () => {
	const document = applyCommand(createBlank('part-1', 'Block'), { command: 'cylinder' });
	document.parameters['cylinder-1.oval'] = 1;
	document.parameters['cylinder-1.radiusY'] = 6;
	const step = solidPlan(document).bodies[0].recipe.steps[0];
	expect(step).toMatchObject({ shape: 'cylinder', oval: 1, radiusY: 6 });
	document.parameters['cylinder-1.oval'] = 0;
	expect(solidPlan(document).bodies[0].recipe.steps[0]).not.toHaveProperty('oval');
	document.parameters['cylinder-1.oval'] = 1;
	document.parameters['cylinder-1.radiusY'] = 0;
	expect(solidPlan(document).bodies[0].recipe.steps[0]).toMatchObject({ oval: 1, radiusY: document.parameters['cylinder-1.radius'] });
});

test('two sketches on parallel planes have no loft span', () => {
	const plate = createPlate('plate-1', 'Plate');
	const bottom = plate.features[0] as SketchFeature;
	const top = { ...bottom, id: 'sketch-2' };
	expect(loftSpan(bottom, top, plate.parameters)).toBeNull();
	expect(loftSpan(bottom, top, { ...plate.parameters, 'sketch-2.z': 16 })?.height).toBe(16);
});

test('a thread, a pulled cube, and an assembly insert compile from the tree', async () => {
	setGeometryTransport(transport());
	const thread = applyCommand(createBlank('part-1', 'Screw'), { command: 'thread' });
	expect(solidPlan(thread).bodies[0].recipe.steps[0]).toMatchObject({ shape: 'thread' });
	const cube = applyCommand(createBlank('part-2', 'Block'), { command: 'cube' });
	cube.parameters['cube-1.z'] = 2;
	const held = cube.features[0];
	if (held.type === 'cube') held.z = 'cube-1.z';
	pullFace(cube, { face: 'cube-1.end', distance: 12 });
	expect(cube.parameters['cube-1.height']).toBe(10);
	expect(instanceLacksMesh({ id: 'i', source: 'part-2', name: 'Block', version: 1, placement: cube.bodies[0].placement, bodies: [], features: cube.features })).toBe(true);
	expect(instanceLacksMesh({ id: 'i', source: 'part-2', name: 'Block', version: 1, placement: cube.bodies[0].placement, bodies: [{ ...cube.bodies[0], mesh: triangle }], features: cube.features })).toBe(false);
	const assembly = createAssembly('asm-1', 'Asm');
	assembly.instances = [{
		id: 'inst-1',
		name: 'Block',
		source: cube.id,
		version: 1,
		placement: cube.bodies[0].placement,
		bodies: cube.bodies.map((body) => ({ ...body, mesh: { positions: [], indices: [], groups: [] } })),
		features: cube.features,
		parameters: cube.parameters,
	}];
	expect(await refillAssemblyMeshes(assembly)).toBe(true);
	expect(assembly.instances[0].bodies[0].mesh?.indices.length).toBeGreaterThan(0);
	let pair = applyCommand(createBlank('part-3', 'Pair'), { command: 'cube' });
	pair = applyCommand(pair, { command: 'cube' });
	const built = await rebuild(pair);
	expect(built.document.bodies).toHaveLength(2);
});

test('rebuild refuses a missing body, a failed worker, and a pull that is not a positive end', async () => {
	setGeometryTransport(transport());
	const blank = createBlank('part-1', 'Empty');
	const empty = await rebuild(blank);
	expect(empty.document.mesh.indices).toEqual([]);
	await expect(compoundDocument(blank)).rejects.toThrow(/no solid/);
	await expect(shownBody(blank, 'body-9', [])).rejects.toThrow(/Body not found/);
	const cube = applyCommand(createBlank('part-2', 'Block'), { command: 'cube' });
	expect(() => pullFace(cube, { face: 'cube-1.end', distance: 0 })).toThrow(/positive/);
	expect(() => pullFace(cube, { face: 'missing.end', distance: 4 })).toThrow(/Cannot pull/);
	const hidden = await shownBody(cube, cube.bodies[0].id, ['cube-1']);
	expect(hidden.indices).toEqual([]);
	const looped = sliceMesh({
		positions: [0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0, 0, 0, 8, 10, 0, 8, 10, 10, 8, 0, 10, 8],
		indices: [0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7],
		groups: [],
	}, 4);
	expect(looped.length).toBeGreaterThan(0);
	expect(meshToStl('!!!', triangle).startsWith('solid plate')).toBe(true);
	setGeometryTransport({
		connected: () => true,
		close: async () => undefined,
		post: async () => { throw new Error('worker down'); },
	});
	await expect(rebuild(applyCommand(createBlank('part-3', 'Block'), { command: 'cube' }))).rejects.toThrow(/worker down/);
	setGeometryTransport({
		connected: () => true,
		close: async () => undefined,
		post: async () => ({ bodies: [], step: '', timings: { totalMs: 1 } }),
	});
	await expect(rebuild(applyCommand(createBlank('part-4', 'Block'), { command: 'cube' }))).rejects.toThrow(/no solid/);
});

test('recipes cover a shell, a loft rail, a sweep profile, an extrude to a face, and picked edges', () => {
	let shelled = applyCommand(createBlank('part-1', 'Block'), { command: 'cube' });
	shelled = applyCommand(shelled, { command: 'shell', distance: 0.4 });
	expect(solidPlan(shelled).bodies[0].recipe.steps.some((step) => step.op === 'shell')).toBe(true);
	shelled.parameters['cube-1.rx'] = 20;
	const cube = shelled.features.find((feature) => feature.id === 'cube-1');
	if (cube && cube.type === 'cube') cube.rx = 'cube-1.rx';
	expect(solidPlan(shelled).bodies[0].recipe.steps.some((step) => step.op === 'shell')).toBe(true);

	let lofted = applyCommand(createBlank('part-2', 'Loft'), { command: 'sketch' });
	lofted = editSketch(lofted, { rectangle: { x1: 0, y1: 0, x2: 16, y2: 10 } });
	lofted = applyCommand(lofted, { command: 'sketch' });
	const upper = lofted.features.filter((feature): feature is SketchFeature => feature.type === 'sketch').at(-1);
	lofted = editSketch(lofted, { sketch: upper?.id, rectangle: { x1: 2, y1: 2, x2: 12, y2: 8 } });
	lofted = applyCommand(lofted, { command: 'sketch' });
	const rail = lofted.features.filter((feature): feature is SketchFeature => feature.type === 'sketch').at(-1);
	lofted = editSketch(lofted, { sketch: rail?.id, line: { x1: 0, y1: 0, x2: 0, y2: 16 } });
	lofted = applyCommand(lofted, { command: 'loft', distance: 16, guide: rail?.id });
	expect(solidPlan(lofted).bodies[0].recipe.steps.some((step) => step.op === 'loft')).toBe(true);

	let swept = applyCommand(createBlank('part-3', 'Sweep'), { command: 'sketch', plane: 'xz' });
	swept = editSketch(swept, { rectangle: { x1: -2, y1: -2, x2: 2, y2: 2 } });
	swept = applyCommand(swept, { command: 'sketch' });
	const path = swept.features.filter((feature): feature is SketchFeature => feature.type === 'sketch').at(-1);
	swept = editSketch(swept, { sketch: path?.id, line: { x1: 0, y1: 0, x2: 0, y2: 24 } });
	swept = applyCommand(swept, { command: 'sweep' });
	expect(solidPlan(swept).bodies[0].recipe.steps.some((step) => step.op === 'sweep')).toBe(true);

	let faced = applyCommand(createBlank('part-4', 'Face'), { command: 'cube' });
	faced = applyCommand(faced, { command: 'sketch' });
	faced = editSketch(faced, { rectangle: { x1: 2, y1: 2, x2: 8, y2: 8 } });
	faced = applyCommand(faced, { command: 'extrude', extent: 'face', until: 'cube-1.end' });
	expect(solidPlan(faced).bodies.some((body) => body.recipe.steps.some((step) => step.op === 'extrude'))).toBe(true);

	const edged = applyCommand(createBlank('part-5', 'Round'), { command: 'cube' });
	edged.features.push({
		id: 'fillet-1',
		type: 'fillet',
		radius: 'fillet-1.radius',
		edge: 'cube-1.edge',
		edges: [{ id: 'e1', at: [10, 0, 4], along: [0, 0, 1], amount: 'fillet-1.radius', mode: 'edge', amount2: 'fillet-1.end', flip: true }],
	});
	edged.bodies[0].features.push('fillet-1');
	edged.parameters['fillet-1.radius'] = 1;
	edged.parameters['fillet-1.end'] = 0.4;
	expect(solidPlan(edged).bodies[0].recipe.steps.some((step) => step.op === 'fillet')).toBe(true);

	const patterned = applyCommand(createBlank('part-6', 'Pattern'), { command: 'cube' });
	patterned.features.push({ id: 'pattern-1', type: 'pattern', feature: 'cube-1', count: 1, spacing: 'pattern-1.spacing', direction: 'x' });
	patterned.bodies[0].features.push('pattern-1');
	patterned.parameters['pattern-1.spacing'] = 16;
	expect(() => solidPlan(patterned)).toThrow(/2 and 12/);

	let sheeted = applyCommand(createBlank('part-7', 'Sheet'), { command: 'sketch' });
	sheeted = editSketch(sheeted, { rectangle: { x1: 0, y1: 0, x2: 40, y2: 20 } });
	sheeted = applyCommand(sheeted, { command: 'sheet', distance: 1 });
	expect(solidPlan(sheeted).bodies[0].recipe.steps.some((step) => step.op === 'sheet')).toBe(true);

	const plate = createPlate('plate-1', 'Plate');
	plate.parameters.hole = 90;
	expect(() => solidPlan(plate)).toThrow(/Hole/);
});

test('recipes cover a side face, a turned host, a thick round, and a bad sheet bend', () => {
	let sided = applyCommand(createBlank('part-8', 'Side'), { command: 'cube' });
	sided = applyCommand(sided, { command: 'sketch', plane: 'yz' });
	sided = editSketch(sided, { rectangle: { x1: 2, y1: 2, x2: 8, y2: 8 } });
	sided = applyCommand(sided, { command: 'extrude', extent: 'face', until: 'cube-1.side', toward: [1, 0, 0] });
	expect(solidPlan(sided).bodies.some((body) => body.recipe.steps.some((step) => step.op === 'extrude'))).toBe(true);

	let stacked = applyCommand(createBlank('part-9', 'Stack'), { command: 'sketch' });
	stacked = editSketch(stacked, { rectangle: { x1: 0, y1: 0, x2: 12, y2: 8 } });
	stacked = applyCommand(stacked, { command: 'extrude', distance: 6 });
	stacked = applyCommand(stacked, { command: 'sketch' });
	stacked = editSketch(stacked, { rectangle: { x1: 2, y1: 2, x2: 8, y2: 6 } });
	stacked = applyCommand(stacked, { command: 'extrude', extent: 'face', until: 'extrude-1.end' });
	stacked.bodies[0].placement = { ...stacked.bodies[0].placement, rx: 15, ry: 20, rz: 10 };
	expect(solidPlan(stacked).bodies[0].recipe.steps.some((step) => step.op === 'extrude')).toBe(true);

	const shelled = applyCommand(createBlank('part-9b', 'Shell'), { command: 'cube' });
	const cube = shelled.features.find((feature) => feature.type === 'cube');
	if (cube && cube.type === 'cube') {
		cube.rx = 'cube-1.rx';
		cube.ry = 'cube-1.ry';
		cube.rz = 'cube-1.rz';
	}
	shelled.parameters['cube-1.rx'] = 15;
	shelled.parameters['cube-1.ry'] = 20;
	shelled.parameters['cube-1.rz'] = 10;
	const opened = applyCommand(shelled, { command: 'shell', distance: 0.4 });
	expect(solidPlan(opened).bodies[0].recipe.steps.some((step) => step.op === 'shell')).toBe(true);

	const thick = applyCommand(createBlank('part-10', 'Thick'), { command: 'cube' });
	thick.features.push({ id: 'fillet-1', type: 'fillet', radius: 'fillet-1.radius', edge: 'cube-1.edge' });
	thick.bodies[0].features.push('fillet-1');
	thick.parameters['fillet-1.radius'] = 12;
	expect(() => solidPlan(thick)).toThrow(/smaller than the solid/);

	const chamfered = applyCommand(createBlank('part-11', 'Chamfer'), { command: 'cube' });
	chamfered.features.push({ id: 'chamfer-1', type: 'chamfer', distance: 'chamfer-1.distance', edge: 'cube-1.edge' });
	chamfered.bodies[0].features.push('chamfer-1');
	chamfered.parameters['chamfer-1.distance'] = 12;
	expect(() => solidPlan(chamfered)).toThrow(/smaller than the edge/);

	let sheeted = applyCommand(createBlank('part-12', 'Bend'), { command: 'sketch' });
	sheeted = editSketch(sheeted, { rectangle: { x1: 0, y1: 0, x2: 40, y2: 20 } });
	sheeted = applyCommand(sheeted, { command: 'sheet', distance: 1 });
	sheeted = applyCommand(sheeted, { command: 'bend' });
	const sheet = sheeted.features.find((feature) => feature.type === 'sheet');
	if (sheet && sheet.type === 'sheet' && sheet.bends[0]) {
		sheeted.parameters[sheet.bends[0].at] = 0;
		expect(() => solidPlan(sheeted)).toThrow(/bend/);
	}
});
