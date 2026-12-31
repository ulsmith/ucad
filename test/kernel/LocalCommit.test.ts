import { expect, test } from '@jest/globals';
import { setGeometryTransport } from '@/kernel/Geometry';
import { CommitError, commitDocument, driveOf, exportStep, exportStl, featureOp, hiddenMesh, importPart, importSolid, insertPart, makePart, partName, replayDocument, replyIsFull, updateInstance, updateOps } from '@/kernel/LocalCommit';
import { createAssembly } from '@/kernel/Assembly';
import { applyCommand, createBlank } from '@/kernel/Part';
import { editSketch } from '@/kernel/Sketch';
import { identityPlacement } from '@/kernel/placementMath';

const mesh = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], groups: [] };

/** A geometry worker that returns one triangle. */
function transport(fail = false) {
	return {
		connected: () => true,
		close: async () => undefined,
		post: async () => {
			if (fail) throw new Error('bad solid');
			return { bodies: [mesh], step: 'STEP', fused: { ...mesh, step: 'STEP', volume: 1 }, timings: { totalMs: 4 } };
		},
	};
}

test('names, feature ops, and update ops describe the edit', () => {
	expect(partName('  ', 'Part')).toBe('Part');
	expect(partName('  Bracket  ', 'Part')).toBe('Bracket');
	expect(featureOp({ command: 'merge' })).toEqual({ type: 'merge', a: '', b: '' });
	expect(featureOp({ command: 'diff' })).toEqual({ type: 'diff', a: '', b: '' });
	expect(featureOp({ command: 'cube' })).toEqual({ type: 'feature', command: { command: 'cube' } });
	expect(replyIsFull({ type: 'title', name: 'A' })).toBe(false);
	expect(replyIsFull({ type: 'edgemode', feature: 'fillet-1', edge: 'e1', mode: 'edge' })).toBe(true);
	expect(replyIsFull(featureOp({ command: 'cube' }))).toBe(true);
	expect(replyIsFull({ type: 'tie', kind: 'lock', a: 'cube-1' })).toBe(true);
	const document = createBlank('part-1', 'Part');
	document.bodies = [{ id: 'body-1', features: [], placement: identityPlacement() }];
	expect(updateOps(document, {}, undefined, undefined, undefined, { body: 'body-1', x: 3 })).toEqual([
		{ type: 'place', body: 'body-1', placement: { ...identityPlacement(), x: 3 } },
	]);
	expect(updateOps(document, { width: 12 }, undefined, undefined, { layerHeight: 0.3 })).toEqual([
		{ type: 'set', name: 'width', value: 12 },
		{ type: 'print', print: { layerHeight: 0.3 } },
	]);
	expect(() => updateOps(document, {})).toThrow(CommitError);
});

test('a size or pose edit names the item or solid that should drive', () => {
	let document = applyCommand(createBlank('part-1', 'Part'), { command: 'sketch' });
	document = applyCommand(document, { command: 'cube' });
	const sketch = document.features.find((feature) => feature.type === 'sketch');
	if (sketch && sketch.type === 'sketch') sketch.items = [{ id: 'line-1', kind: 'line' }];
	expect(driveOf(document, [{ type: 'set', name: `${sketch?.id}.line-1.x2`, value: 12 }])).toEqual([`${sketch?.id}:line-1`]);
	expect(driveOf(document, [{ type: 'set', name: 'cube-1.width', value: 30 }])).toEqual(['cube-1']);
	expect(driveOf(document, [{ type: 'offset', feature: 'cube-1', x: 4, y: 0, z: 0 }])).toEqual(['cube-1']);
	expect(driveOf(document, [{ type: 'tie', kind: 'flush', a: 'cube-1', b: 'cube-2' }])).toEqual(['cube-1']);
});

test('a new sketch constraint names the first pick as the driver', () => {
	let document = applyCommand(createBlank('part-1', 'Part'), { command: 'sketch' });
	const sketch = document.features.find((feature) => feature.type === 'sketch');
	document = editSketch(document, { sketch: sketch?.id, line: { x1: 0, y1: 0, x2: 10, y2: 0 } });
	expect(driveOf(document, [{ type: 'sketch', edit: { sketch: sketch?.id, constraint: { type: 'horizontal', line: 'line-1-e0' } } }])).toEqual([`${sketch?.id}:line-1`]);
	document = editSketch(document, { sketch: sketch?.id, line: { x1: 0, y1: 6, x2: 8, y2: 6 } });
	expect(driveOf(document, [{ type: 'sketch', edit: { sketch: sketch?.id, constraint: { type: 'parallel', a: 'line-2-e0', b: 'line-1-e0' } } }])).toEqual([`${sketch?.id}:line-2`]);
	expect(driveOf(document, [{ type: 'sketch', edit: { sketch: sketch?.id, constraint: { type: 'lock', point: 'line-1-p1' } } }])).toEqual([`${sketch?.id}:line-1`]);
	expect(driveOf(document, [{ type: 'sketch', edit: { sketch: sketch?.id, drag: { point: 'line-1-p1', x: 4, y: 2 } } }])).toEqual([`${sketch?.id}:line-1`]);
	expect(driveOf(document, [{ type: 'sketch', edit: { sketch: sketch?.id, shift: { points: [{ id: 'line-2-p0', x: 1, y: 7 }] } } }])).toEqual([`${sketch?.id}:line-2`]);
	expect(driveOf(document, [{ type: 'sketch', edit: { sketch: sketch?.id, turn: { item: 'line-1', angle: 15 } } }])).toEqual([`${sketch?.id}:line-1`]);
});

test('a title commits and replays without a rebuild', async () => {
	const document = createBlank('part-1', 'Part');
	await expect(commitDocument(document, [{ type: 'title', name: 'Hook' }], 4, false)).rejects.toThrow(/another tab/);
	const saved = await commitDocument(document, [{ type: 'title', name: 'Hook' }], 1, false);
	expect(saved.stored.name).toBe('Hook');
	expect(saved.stored.version).toBe(2);
	expect(saved.recorded[0].undo).toMatchObject({ type: 'title', name: 'Part' });
	const replayed = await replayDocument(saved.stored, saved.recorded[0].undo, 1);
	expect(replayed.name).toBe('Part');
	expect(replayed.version).toBe(1);
});

test('blank, plate, and rejected files go through the local rebuild', async () => {
	setGeometryTransport(transport());
	const blank = await makePart('part-1', '  ', 'blank');
	expect(blank.name).toBe('Part');
	const plate = await makePart('part-2', 'Shelf', 'plate');
	expect(plate.features.some((feature) => feature.type === 'extrude')).toBe(true);
	expect(plate.mesh.indices.length).toBeGreaterThan(0);
	const assembly = createAssembly('asm-1', 'Asm');
	await expect(insertPart(blank, blank)).rejects.toThrow(/assembly/);
	await expect(insertPart(assembly, assembly)).rejects.toThrow(/itself/);
	await expect(updateInstance(blank, 'missing', blank)).rejects.toThrow(/assembly/);
	const file = await importPart('part-3', { ...blank, name: 'Saved' }, 'Imported');
	expect(file.name).toBe('Imported');
	expect(file.version).toBe(blank.version);
	const kept = await importPart('part-3b', { ...blank, name: 'Saved', version: 6 }, 'Kept');
	expect(kept.version).toBe(6);
	setGeometryTransport(transport(true));
	await expect(importSolid('part-4', { format: 'stl', data: 'solid' }, 'Mesh')).rejects.toThrow(/bad solid/);
	await expect(importPart('part-5', { name: 'nope' })).rejects.toThrow(/not a Cad part/);
});

test('a cube exports as STL and STEP, and an assembly needs its inserted parts', async () => {
	setGeometryTransport(transport());
	const cube = applyCommand(createBlank('src-1', 'Src'), { command: 'cube' });
	expect(await exportStl(cube)).toMatch(/^solid /);
	expect(await exportStep(cube)).toBe('STEP');
	expect((await hiddenMesh(cube, 'body-1', [])).indices.length).toBeGreaterThan(0);
	const assembly = createAssembly('asm-1', 'Asm');
	assembly.instances = [{ id: 'inst-1', name: 'Src', source: cube.id, version: cube.version, placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, bodies: [] }];
	await expect(exportStep(assembly)).rejects.toThrow(/not on this computer/);
	await expect(exportStep(assembly, async () => null)).rejects.toThrow(/not on this computer/);
	await expect(exportStep(assembly, async () => assembly)).rejects.toThrow(/itself/);
	expect(await exportStep(assembly, async () => cube)).toBe('STEP');
	const leg = createAssembly('leg-1', 'Leg');
	const placedLeg = await insertPart(leg, cube);
	if (placedLeg.op.type !== 'insert') throw new Error('insert');
	leg.instances = [placedLeg.op.instance];
	const body = createAssembly('body-1', 'Body');
	const placedBody = await insertPart(body, leg);
	if (placedBody.op.type !== 'insert') throw new Error('insert');
	body.instances = [placedBody.op.instance];
	expect(await exportStep(body, async (id) => (id === leg.id ? leg : id === cube.id ? cube : null))).toBe('STEP');
	const imported = await importPart('asm-2', assembly, 'Copied');
	expect(imported.kind).toBe('assembly');
	await expect(replayDocument(assembly, { type: 'feature', command: { command: 'cube' } }, 2)).rejects.toThrow(/no features/);
	const restored = await replayDocument(assembly, { type: 'restore', features: [], parameters: assembly.parameters, bodies: [] }, 1);
	expect(restored.kind).toBe('assembly');
	let pair = applyCommand(createBlank('pair-1', 'Pair'), { command: 'cube' });
	pair = applyCommand(pair, { command: 'cube' });
	expect(await exportStep(pair)).toBe('STEP');
	expect(await exportStl(pair)).toMatch(/^solid /);
	const moved = await commitDocument(cube, [{ type: 'place', body: cube.bodies[0].id, placement: { x: 3, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } }], cube.version || 1, false);
	expect(moved.reply.mesh.indices).toEqual([]);
	const partial = await commitDocument(cube, [{ type: 'feature', command: { command: 'cylinder' } }], cube.version || 1, false);
	expect(partial.reply.bodies?.length).toBeGreaterThan(0);
	expect(updateOps(cube, { 'cube-1.x': 4 })).toEqual([{ type: 'place', body: cube.bodies[0].id, placement: expect.objectContaining({ x: 4 }) }]);
	expect(updateOps(assembly, {}, undefined, undefined, undefined, { instance: 'inst-1', x: 6 })).toEqual([
		{ type: 'place', instance: 'inst-1', placement: expect.objectContaining({ x: 6 }) },
	]);
	await expect(hiddenMesh(cube, 'missing', [])).rejects.toThrow(/Body not found/);
	const placed = await insertPart(assembly, cube);
	expect(placed.op.type).toBe('insert');
	const next = await updateInstance(assembly, 'inst-1', cube);
	expect(next.op.type).toBe('update');
});

test('a failed replay, a moved body, and an assembly mesh still export', async () => {
	setGeometryTransport(transport());
	const cube = applyCommand(createBlank('part-8', 'Block'), { command: 'cube' });
	cube.mesh = mesh;
	cube.bodies[0].mesh = mesh;
	await expect(replayDocument(cube, { type: 'mute', feature: 'missing', muted: true }, 2)).rejects.toThrow(/not found/);
	cube.bodies[0].placement = { x: 6, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
	expect(await exportStl(cube)).toMatch(/^solid /);
	const assembly = createAssembly('asm-3', 'Asm');
	assembly.instances = [{ id: 'inst-1', name: 'Src', source: cube.id, version: 1, placement: { x: 2, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, bodies: [{ id: 'body-1', features: [], placement: identityPlacement(), mesh }] }];
	expect(await exportStl(assembly)).toMatch(/^solid /);
	assembly.instances[0].bodies.push({ id: 'body-2', features: [], placement: { ...identityPlacement(), x: 8 }, mesh });
	expect(await exportStl(assembly)).toMatch(/^solid /);
	const placed = await commitDocument(assembly, [{ type: 'place', instance: 'inst-1', placement: { x: 3, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } }], assembly.version || 1, false);
	expect(placed.reply.instances?.[0].placement.x).toBe(3);
	expect(placed.reply.instances?.[0].bodies[0].mesh).toBeUndefined();
	expect(placed.stored.instances?.[0].bodies[0].mesh?.indices).toEqual(mesh.indices);
	expect(placed.stored.instances?.[0].bodies[0].mesh?.positions).toBe(assembly.instances[0].bodies[0].mesh?.positions);
	const pivoted = await commitDocument(placed.stored, [{ type: 'set', name: 'inst-1.px', value: 20 }], placed.stored.version, false);
	expect(pivoted.stored.parameters['inst-1.px']).toBe(20);
	expect(pivoted.reply.instances?.[0].bodies[0].mesh?.indices).toEqual(mesh.indices);
	const undone = await replayDocument(pivoted.stored, pivoted.recorded[0].undo, placed.stored.version);
	expect(undone.parameters['inst-1.px'] || 0).toBe(0);
	await expect(importPart('part-9', applyCommand(createBlank('part-9', 'Block'), { command: 'cube' }))).resolves.toMatchObject({ id: 'part-9' });
});

test('exporting a large body mesh keeps every triangle', async () => {
	const positions = Array.from({ length: 180000 }, (_, index) => index % 97);
	const indices = Array.from({ length: 180000 }, (_, index) => index % 3);
	const large = { positions, indices, groups: [] };
	const document = createBlank('part-large', 'Large');
	document.bodies = [
		{ id: 'body-1', features: [], placement: identityPlacement(), mesh: large },
		{ id: 'body-2', features: [], placement: identityPlacement(), mesh },
	];
	expect(await exportStl(document)).toMatch(/^solid Large/);
	document.bodies = [{ id: 'body-1', features: [], placement: { ...identityPlacement(), x: 4 }, mesh: large }];
	expect(await exportStl(document)).toMatch(/^solid Large/);
});
