import { expect, test } from '@jest/globals';
import { setGeometryTransport } from '@/kernel/Geometry';
import { compoundDocument, createBlend, createBracket, createHook, createPlate, fuseDocument, instanceLacksMesh, loftSpan, meshToStl, pullFace, rebuild, rebuildHits, shownBody, sliceMesh, solidPlan } from '@/kernel/Plate';
import { applyCommand, createBlank } from '@/kernel/Part';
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
