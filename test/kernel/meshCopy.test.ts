import { expect, test } from '@jest/globals';
import { copyKept, shareMeshes } from '@/kernel/meshCopy';

test('a copy keeps the triangle lists and copies the groups', () => {
	const mesh = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], groups: [{ id: 'side', start: 0, count: 3 }], parts: [{ id: 'cube-1', start: 0, count: 3 }] };
	const copy = copyKept({ bodies: [{ id: 'body-1', mesh }] });
	expect(copy.bodies[0].mesh.positions).toBe(mesh.positions);
	expect(copy.bodies[0].mesh.indices).toBe(mesh.indices);
	expect(copy.bodies[0].mesh.groups).not.toBe(mesh.groups);
	expect(copy.bodies[0].mesh.groups).toEqual(mesh.groups);
	expect(copy.bodies[0].mesh.parts).not.toBe(mesh.parts);
	copy.bodies[0].id = 'body-2';
	expect(mesh.groups[0].id).toBe('side');
});

test('equal triangle lists become one list', () => {
	const first = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], groups: [] };
	const second = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], groups: [] };
	const record = { document: { bodies: [{ mesh: first }] }, history: [{ undo: { instances: [{ bodies: [{ mesh: second }] }] } }] };
	shareMeshes(record);
	expect(record.document.bodies[0].mesh.positions).toBe(first.positions);
	expect(record.history[0].undo.instances[0].bodies[0].mesh.positions).toBe(first.positions);
	expect(record.history[0].undo.instances[0].bodies[0].mesh.indices).toBe(first.indices);
});
