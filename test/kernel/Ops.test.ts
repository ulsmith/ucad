import { expect, test } from '@jest/globals';
import { createAssembly } from '@/kernel/Assembly';
import { applyOp, arranges, changesGeometry, inverse, placementOf } from '@/kernel/Ops';
import { applyCommand, createBlank } from '@/kernel/Part';
import { identityPlacement } from '@/kernel/placementMath';
import { RebuildError } from '@/kernel/RebuildError';
import type { CadDocument, Op } from '@/types/model';

/** An empty part with one body to move. */
function part(): CadDocument {
	const document = createBlank('part-1', 'Part');
	document.bodies.push({ id: 'body-1', features: [], placement: identityPlacement() });
	return document;
}

/** Two inserted parts in a new assembly. */
function assembly(): CadDocument {
	const document = createAssembly('asm-1', 'Assembly');
	const placed = identityPlacement();
	document.instances = [
		{ id: 'a', name: 'A', source: 'part-a', version: 1, placement: { ...placed }, bodies: [] },
		{ id: 'b', name: 'B', source: 'part-b', version: 1, placement: { ...placed }, bodies: [] },
	];
	return document;
}

test('a title, a number, and a print setting stay on the part', () => {
	const document = part();
	applyOp(document, { type: 'title', name: '  Hook  ' });
	expect(document.name).toBe('Hook');
	applyOp(document, { type: 'set', name: 'width', value: 12.345 });
	expect(document.parameters.width).toBe(12.345);
	applyOp(document, { type: 'print', print: { layerHeight: 0.12, lineWidth: 0.4, walls: 3, infill: 10 } });
	expect(document.print.layerHeight).toBe(0.12);
	expect(document.print.walls).toBe(3);
	expect(changesGeometry({ type: 'title', name: 'Hook' })).toBe(false);
	expect(arranges({ type: 'title', name: 'Hook' })).toBe(true);
	expect(changesGeometry({ type: 'feature', command: { command: 'cube' } })).toBe(true);
});

test('placing a body and an inserted part records the measured pose', () => {
	const document = part();
	applyOp(document, { type: 'place', body: 'body-1', placement: { x: 4, y: 0, z: 1, rx: 0, ry: 0, rz: 90 } });
	expect(document.bodies[0].placement.x).toBe(4);
	expect(document.bodies[0].placement.rz).toBe(90);
	expect(placementOf(document, 'body-1', { x: 8 }).y).toBe(0);
	expect(() => applyOp(document, { type: 'place', body: 'missing', placement: identityPlacement() })).toThrow(RebuildError);
	const built = assembly();
	applyOp(built, { type: 'place', instance: 'a', placement: { ...identityPlacement(), x: 20 } });
	expect(built.instances?.[0].placement.x).toBe(20);
	const undo = inverse({ type: 'place', instance: 'a', placement: identityPlacement() }, assembly());
	expect(undo).toMatchObject({ type: 'place', instance: 'a' });
});

test('an assembly can insert, recolour, fasten, and drop a part', () => {
	const document = assembly();
	expect(() => applyOp(part(), { type: 'insert', instance: document.instances![0] })).toThrow(/assembly/);
	applyOp(document, {
		type: 'insert',
		instance: { id: 'c', name: 'C', source: 'part-c', version: 2, placement: identityPlacement(), bodies: [], features: [], parameters: { width: 1 } },
	});
	expect(document.instances).toHaveLength(3);
	expect(() => applyOp(document, { type: 'insert', instance: document.instances![2] })).toThrow(/already listed/);
	applyOp(document, { type: 'colour', body: 'c', colour: '#aabbcc' });
	expect(document.instances?.find((item) => item.id === 'c')?.colour).toBe('#aabbcc');
	expect(() => applyOp(document, { type: 'colour', body: 'c', colour: 'red' })).toThrow(/hex/);
	applyOp(document, { type: 'colour', body: 'c', colour: '' });
	expect(document.instances?.find((item) => item.id === 'c')?.colour).toBeUndefined();
	applyOp(document, { type: 'joint', id: 'j1', a: 'a', b: 'b' });
	expect(document.joints).toHaveLength(1);
	expect(() => applyOp(document, { type: 'joint', id: 'j2', a: 'a', b: 'b' })).toThrow(/already move together/);
	applyOp(document, { type: 'joint', id: 'j1', a: 'a', b: 'b', remove: true });
	expect(document.joints).toBeUndefined();
	applyOp(document, { type: 'remove', target: 'instance', id: 'c' });
	expect(document.instances?.some((item) => item.id === 'c')).toBe(false);
	expect(changesGeometry({ type: 'remove', target: 'instance', id: 'c' })).toBe(false);
});

test('folders, names, and visibility are arrangement edits', () => {
	const document = applyCommand(part(), { command: 'cube' });
	applyOp(document, { type: 'folder', id: 'folder-1', name: 'Cuts' });
	applyOp(document, { type: 'file', feature: 'cube-1', folder: 'folder-1' });
	expect(document.features.find((feature) => feature.id === 'cube-1')?.folder).toBe('folder-1');
	applyOp(document, { type: 'rename', target: 'feature', id: 'cube-1', name: 'Block' });
	expect(document.features[0].name).toBe('Block');
	expect(() => applyOp(document, { type: 'rename', target: 'body', id: 'body-1', name: 'Block' })).toThrow(/already used/);
	applyOp(document, { type: 'body', id: 'body-9', name: 'Spare' });
	expect(document.bodies.some((body) => body.id === 'body-9')).toBe(true);
	applyOp(document, { type: 'grids', body: 'body-1', xy: true, xz: true, yz: false });
	expect(document.bodies[0].grids?.xz).toBe(true);
	applyOp(document, { type: 'shown', revealed: ['cube-1'], concealed: [], folded: ['folder-1'] });
	expect(document.folded).toEqual(['folder-1']);
	applyOp(document, { type: 'mute', feature: 'cube-1', muted: true });
	expect(document.muted).toContain('cube-1');
	applyOp(document, { type: 'rollback', feature: 'cube-1' });
	expect(document.rollback).toBe('cube-1');
	const undone = inverse({ type: 'mute', feature: 'cube-1', muted: false }, document);
	expect(undone).toMatchObject({ type: 'mute', muted: true });
	applyOp(document, { type: 'folder', id: 'folder-1', name: 'Cuts', remove: true });
	expect(document.features[0].folder).toBeUndefined();
});

test('a feature edit can be restored, and a shape can be nudged', () => {
	const document = applyCommand(part(), { command: 'cube' });
	const op = { type: 'feature', command: { command: 'cylinder' } } as Op;
	const undo = inverse(op, document);
	expect(undo.type).toBe('restore');
	const next = applyOp(structuredClone(document), op);
	expect(next.features.some((feature) => feature.type === 'cylinder')).toBe(true);
	const back = applyOp(next, undo);
	expect(back.features.some((feature) => feature.type === 'cylinder')).toBe(false);
	applyOp(document, { type: 'offset', feature: 'cube-1', x: 5, y: 0, z: 0 });
	expect(document.parameters['cube-1.x']).toBe(5);
	applyOp(document, { type: 'offset', feature: 'cube-1', x: 5, y: 0, z: 0, rz: -120, px: 0, py: 0, pz: 0 });
	expect(document.parameters['cube-1.x']).toBeCloseTo(-2.5, 4);
	expect(document.parameters['cube-1.y']).toBeCloseTo(-4.3301, 4);
	expect(document.parameters['cube-1.rz']).toBe(-120);
	applyOp(document, {
		type: 'configurations',
		active: 'short',
		rows: [{ id: 'short', name: 'Short', values: { width: 10 } }],
		parameters: { width: 10 },
	});
	expect(document.configurations?.active).toBe('short');
	expect(document.parameters.width).toBe(10);
	expect(() => applyOp(document, { type: 'configurations', active: 'gone', rows: [{ id: 'short', name: 'Short', values: {} }] })).toThrow(/Choose a version/);
});
