import { expect, test } from '@jest/globals';
import { applyOp } from '@/kernel/Ops';
import { applyCommand, createBlank } from '@/kernel/Part';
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
