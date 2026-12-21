import { expect, test } from '@jest/globals';
import { applyOp } from '@/kernel/Ops';
import { applyCommand, createBlank } from '@/kernel/Part';
import { createPlate } from '@/kernel/Plate';
import { applyTie, dropTiesFor, solidLocked, solveSolids } from '@/kernel/Tie';
import { RebuildError } from '@/kernel/RebuildError';
import type { CadDocument } from '@/types/model';

/** Two cubes on a blank part. */
function cubes(): CadDocument {
	const document = applyCommand(createBlank('part-1', 'Part'), { command: 'cube' });
	return applyCommand(document, { command: 'cube' });
}

/** World X of a cube, body placement plus its own shift. */
function worldX(document: CadDocument, id: string): number {
	const feature = document.features.find((item) => item.id === id);
	const body = document.bodies.find((item) => item.features.includes(id));
	return (body?.placement.x || 0) + (feature?.x ? Number(document.parameters[feature.x]) || 0 : 0);
}

/** World Y of a cube, body placement plus its own shift. */
function worldY(document: CadDocument, id: string): number {
	const feature = document.features.find((item) => item.id === id);
	const body = document.bodies.find((item) => item.features.includes(id));
	return (body?.placement.y || 0) + (feature?.y ? Number(document.parameters[feature.y]) || 0 : 0);
}

/** World Z of a cube, body placement plus its own shift. */
function worldZ(document: CadDocument, id: string): number {
	const feature = document.features.find((item) => item.id === id);
	const body = document.bodies.find((item) => item.features.includes(id));
	return (body?.placement.z || 0) + (feature?.z ? Number(document.parameters[feature.z]) || 0 : 0);
}

/** Size of a cube from its stored width, depth, and height. */
function cubeSize(document: CadDocument, id: string): { width: number; depth: number; height: number } {
	return {
		width: document.parameters[`${id}.width`],
		depth: document.parameters[`${id}.depth`],
		height: document.parameters[`${id}.height`],
	};
}

test('flush slides the second cube against the first', () => {
	const document = cubes();
	applyTie(document, { kind: 'flush', a: 'cube-1', b: 'cube-2' });
	solveSolids(document);
	expect(worldX(document, 'cube-1')).toBe(0);
	expect(worldX(document, 'cube-2')).toBe(20);
	expect(document.constraints?.[0]).toMatchObject({ type: 'flush', a: 'cube-1', b: 'cube-2', axis: 'x' });
});

test('moving the second cube keeps that cube and the first follows', () => {
	const document = cubes();
	applyTie(document, { kind: 'flush', a: 'cube-1', b: 'cube-2' });
	solveSolids(document);
	document.parameters['cube-2.x'] = 10;
	const moved = document.features.find((item) => item.id === 'cube-2');
	if (moved && moved.type === 'cube') moved.x = 'cube-2.x';
	solveSolids(document, ['cube-2']);
	expect(worldX(document, 'cube-2')).toBe(10);
	expect(worldX(document, 'cube-1')).toBe(-10);
	expect(cubeSize(document, 'cube-1')).toEqual({ width: 20, depth: 20, height: 20 });
	expect(cubeSize(document, 'cube-2')).toEqual({ width: 20, depth: 20, height: 20 });
});

test('moving the first cube keeps that cube and the second follows', () => {
	const document = cubes();
	applyTie(document, { kind: 'flush', a: 'cube-1', b: 'cube-2' });
	solveSolids(document);
	document.parameters['cube-1.x'] = 6;
	const moved = document.features.find((item) => item.id === 'cube-1');
	if (moved && moved.type === 'cube') moved.x = 'cube-1.x';
	solveSolids(document, ['cube-1']);
	expect(worldX(document, 'cube-1')).toBe(6);
	expect(worldX(document, 'cube-2')).toBe(26);
	expect(cubeSize(document, 'cube-2')).toEqual({ width: 20, depth: 20, height: 20 });
});

test('a locked second cube stays and the first follows', () => {
	const document = cubes();
	applyTie(document, { kind: 'flush', a: 'cube-1', b: 'cube-2' });
	solveSolids(document);
	applyTie(document, { kind: 'lock', a: 'cube-2' });
	document.parameters['cube-1.x'] = 4;
	const moved = document.features.find((item) => item.id === 'cube-1');
	if (moved && moved.type === 'cube') moved.x = 'cube-1.x';
	solveSolids(document, ['cube-1']);
	expect(worldX(document, 'cube-2')).toBe(20);
	expect(worldX(document, 'cube-1')).toBe(0);
});

test('a leftover flush still places when another solid drives', () => {
	let document = cubes();
	document = applyCommand(document, { command: 'cube' });
	applyTie(document, { kind: 'flush', a: 'cube-2', b: 'cube-3' });
	solveSolids(document, ['cube-1']);
	expect(worldX(document, 'cube-1')).toBe(0);
	expect(worldX(document, 'cube-2')).toBe(0);
	expect(worldX(document, 'cube-3')).toBe(20);
});

test('flush can sit two cubes on y', () => {
	const document = cubes();
	const body = document.bodies.find((item) => item.features.includes('cube-2'));
	if (body) body.placement.y = 40;
	applyTie(document, { kind: 'flush', a: 'cube-1', b: 'cube-2' });
	expect(document.constraints?.[0]).toMatchObject({ type: 'flush', axis: 'y' });
	solveSolids(document);
	expect(worldY(document, 'cube-2')).toBe(20);
	expect(cubeSize(document, 'cube-2')).toEqual({ width: 20, depth: 20, height: 20 });
});

test('flush can sit two cubes on z', () => {
	const document = cubes();
	const body = document.bodies.find((item) => item.features.includes('cube-2'));
	if (body) body.placement.z = 40;
	applyTie(document, { kind: 'flush', a: 'cube-1', b: 'cube-2' });
	expect(document.constraints?.[0]).toMatchObject({ type: 'flush', axis: 'z' });
	solveSolids(document);
	expect(worldZ(document, 'cube-2')).toBe(20);
	expect(cubeSize(document, 'cube-2')).toEqual({ width: 20, depth: 20, height: 20 });
});

test('a locked first cube stays and the second follows', () => {
	const document = cubes();
	applyTie(document, { kind: 'lock', a: 'cube-1' });
	applyTie(document, { kind: 'flush', a: 'cube-1', b: 'cube-2' });
	solveSolids(document, ['cube-1']);
	expect(worldX(document, 'cube-1')).toBe(0);
	expect(worldX(document, 'cube-2')).toBe(20);
});

test('holding both cubes leaves a flush pair where they are', () => {
	const document = cubes();
	applyTie(document, { kind: 'flush', a: 'cube-1', b: 'cube-2' });
	solveSolids(document);
	document.parameters['cube-2.x'] = 10;
	const moved = document.features.find((item) => item.id === 'cube-2');
	if (moved && moved.type === 'cube') moved.x = 'cube-2.x';
	solveSolids(document, ['cube-1', 'cube-2']);
	expect(worldX(document, 'cube-1')).toBe(0);
	expect(worldX(document, 'cube-2')).toBe(10);
});

test('moving the first cube keeps a centre pair lined up', () => {
	const document = cubes();
	const body = document.bodies.find((item) => item.features.includes('cube-2'));
	if (body) {
		body.placement.x = 40;
		body.placement.y = 10;
	}
	applyTie(document, { kind: 'centre', a: 'cube-1', b: 'cube-2' });
	solveSolids(document);
	document.parameters['cube-1.x'] = 5;
	const moved = document.features.find((item) => item.id === 'cube-1');
	if (moved && moved.type === 'cube') moved.x = 'cube-1.x';
	solveSolids(document, ['cube-1']);
	expect(worldX(document, 'cube-1')).toBe(5);
	expect(worldX(document, 'cube-2')).toBe(5);
	expect(worldY(document, 'cube-2')).toBe(0);
});

test('moving the first cube keeps an offset gap', () => {
	const document = cubes();
	const body = document.bodies.find((item) => item.features.includes('cube-2'));
	if (body) body.placement.x = 30;
	applyTie(document, { kind: 'offset', a: 'cube-1', b: 'cube-2' });
	solveSolids(document);
	document.parameters['tie-1.gap'] = 4;
	document.parameters['cube-1.x'] = 6;
	const moved = document.features.find((item) => item.id === 'cube-1');
	if (moved && moved.type === 'cube') moved.x = 'cube-1.x';
	solveSolids(document, ['cube-1']);
	expect(worldX(document, 'cube-1')).toBe(6);
	expect(worldX(document, 'cube-2')).toBe(30);
});

test('flush uses the body placement of a cube that was dragged', () => {
	const document = cubes();
	const body = document.bodies.find((item) => item.features.includes('cube-2'));
	if (body) body.placement.x = 40;
	applyTie(document, { kind: 'flush', a: 'cube-1', b: 'cube-2' });
	solveSolids(document);
	expect(worldX(document, 'cube-2')).toBe(20);
});

test('centre lines up the middles, and offset keeps the gap', () => {
	const document = cubes();
	const body = document.bodies.find((item) => item.features.includes('cube-2'));
	if (body) {
		body.placement.x = 40;
		body.placement.y = 10;
	}
	applyTie(document, { kind: 'centre', a: 'cube-1', b: 'cube-2' });
	solveSolids(document);
	expect(worldX(document, 'cube-2')).toBe(0);
	const gap = cubes();
	const moved = gap.bodies.find((item) => item.features.includes('cube-2'));
	if (moved) moved.placement.x = 30;
	applyTie(gap, { kind: 'offset', a: 'cube-1', b: 'cube-2' });
	expect(gap.parameters['tie-1.gap']).toBe(10);
	solveSolids(gap);
	gap.parameters['tie-1.gap'] = 4;
	solveSolids(gap);
	expect(worldX(gap, 'cube-2')).toBe(24);
});

test('concentric needs round solids, and lock holds a pose', () => {
	const document = cubes();
	expect(() => applyTie(document, { kind: 'concentric', a: 'cube-1', b: 'cube-2' })).toThrow(/round/);
	let rounds = applyCommand(createBlank('part-2', 'Part'), { command: 'cylinder' });
	rounds = applyCommand(rounds, { command: 'cylinder' });
	const second = rounds.bodies.find((item) => item.features.includes('cylinder-2'));
	if (second) {
		second.placement.x = 30;
		second.placement.y = 8;
	}
	applyTie(rounds, { kind: 'concentric', a: 'cylinder-1', b: 'cylinder-2' });
	solveSolids(rounds);
	expect(worldX(rounds, 'cylinder-2')).toBe(0);
	applyTie(document, { kind: 'lock', a: 'cube-1' });
	expect(solidLocked(document, 'cube-1')).toBe(true);
	const held = document.bodies.find((item) => item.features.includes('cube-1'));
	if (held) held.placement.x = 12;
	solveSolids(document);
	expect(worldX(document, 'cube-1')).toBe(0);
});

test('a tie refuses a sketch, a turn, an assembly, and a missing pick', () => {
	const document = cubes();
	expect(() => applyTie(document, { kind: 'flush', a: 'cube-1' })).toThrow(/two solids/);
	expect(() => applyTie(document, { a: 'cube-1', b: 'cube-2' })).toThrow(/Pick a solid/);
	document.parameters['cube-2.rz'] = 15;
	const turned = document.features.find((item) => item.id === 'cube-2');
	if (turned && turned.type === 'cube') turned.rz = 'cube-2.rz';
	expect(() => applyTie(document, { kind: 'flush', a: 'cube-1', b: 'cube-2' })).toThrow(/square/);
	const sketch = applyCommand(createBlank('part-3', 'Part'), { command: 'sketch' });
	expect(() => applyTie(sketch, { kind: 'lock', a: sketch.features[0].id })).toThrow(/dropped solid/);
	const assembly = cubes();
	assembly.kind = 'assembly';
	expect(() => applyTie(assembly, { kind: 'lock', a: 'cube-1' })).toThrow(/Open a part/);
	expect(() => applyTie(document, { id: 'tie-9', remove: true })).toThrow(RebuildError);
});

test('removing a solid drops the ties that named it', () => {
	const document = cubes();
	applyTie(document, { kind: 'flush', a: 'cube-1', b: 'cube-2' });
	applyTie(document, { kind: 'lock', a: 'cube-1' });
	applyOp(document, { type: 'remove', target: 'feature', id: 'cube-2' });
	expect(document.constraints?.some((tie) => tie.type === 'flush')).toBe(false);
	expect(solidLocked(document, 'cube-1')).toBe(true);
	dropTiesFor(document, new Set(['cube-1']));
	expect(document.constraints).toBeUndefined();
	expect(document.parameters['tie-2.x']).toBeUndefined();
});

test('an offset stores the gap on either side, or zero when the cubes overlap', () => {
	const apart = cubes();
	const right = apart.bodies.find((item) => item.features.includes('cube-2'));
	if (right) right.placement.x = 30;
	applyTie(apart, { kind: 'offset', a: 'cube-1', b: 'cube-2' });
	expect(apart.parameters['tie-1.gap']).toBe(10);
	const left = cubes();
	const behind = left.bodies.find((item) => item.features.includes('cube-2'));
	if (behind) behind.placement.x = -30;
	applyTie(left, { kind: 'offset', a: 'cube-1', b: 'cube-2' });
	expect(left.parameters['tie-1.gap']).toBe(10);
	const overlap = cubes();
	applyTie(overlap, { kind: 'offset', a: 'cube-1', b: 'cube-2' });
	expect(overlap.parameters['tie-1.gap']).toBe(0);
});

test('flush can sit the other dropped solids against a matching pair', () => {
	for (const command of ['sphere', 'cone', 'tube', 'torus', 'prism', 'pyramid', 'thread'] as const) {
		let document = applyCommand(createBlank('part-1', 'Part'), { command });
		document = applyCommand(document, { command });
		applyTie(document, { kind: 'flush', a: `${command}-1`, b: `${command}-2` });
		solveSolids(document);
		expect(worldX(document, `${command}-1`)).toBe(0);
		expect(worldX(document, `${command}-2`)).toBeGreaterThan(0);
	}
});

test('flush can sit two extrudes against each other', () => {
	const plate = createPlate('plate-1', 'Plate');
	const second = structuredClone(plate.features.find((feature) => feature.type === 'extrude'));
	if (second && second.type === 'extrude') {
		second.id = 'extrude-2';
		plate.features.push(second);
		plate.bodies[0].features.push('extrude-2');
	}
	applyTie(plate, { kind: 'flush', a: 'extrude-1', b: 'extrude-2' });
	solveSolids(plate);
	expect(worldX(plate, 'extrude-1')).toBe(0);
	expect(worldX(plate, 'extrude-2')).toBeGreaterThan(0);
});

test('drop removes a tie and a locked cube cannot be nudged', () => {
	const document = cubes();
	applyTie(document, { kind: 'lock', a: 'cube-2' });
	expect(() => applyOp(document, { type: 'offset', feature: 'cube-2', x: 5, y: 0, z: 0 })).toThrow(/locked/);
	const body = document.bodies.find((item) => item.features.includes('cube-2'));
	expect(() => applyOp(document, { type: 'place', body: body?.id || '', placement: { x: 4, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } })).toThrow(/locked/);
	applyTie(document, { id: 'tie-1', remove: true });
	expect(solidLocked(document, 'cube-2')).toBe(false);
	applyOp(document, { type: 'offset', feature: 'cube-2', x: 5, y: 0, z: 0 });
	expect(document.parameters['cube-2.x']).toBe(5);
});
