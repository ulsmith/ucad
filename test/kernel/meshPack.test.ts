import { expect, test } from '@jest/globals';
import { packDocument, packMeshes, shellDocument, unpackMeshes } from '@/kernel/meshPack';

const mesh = {
	positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
	indices: [0, 1, 2],
	groups: [{ id: 'side', start: 0, count: 3 }],
	parts: [{ id: 'cube-1', start: 0, count: 3 }],
};

test('a packed mesh round-trips the positions, the names, and a shared shape', () => {
	const packed = packMeshes([
		{ id: 'body-1', placement: { x: 2 }, mesh },
		{ id: 'body-2', mesh },
		{ id: 'empty' },
		null,
	]);
	const bodies = unpackMeshes(packed);
	expect(bodies[0].id).toBe('body-1');
	expect(Array.from(bodies[0].mesh.positions)).toEqual(mesh.positions);
	expect(bodies[0].mesh.groups[0].id).toBe('side');
	expect(bodies[0].mesh.parts[0].id).toBe('cube-1');
	expect(bodies[0].placement.x).toBeCloseTo(2, 4);
	expect(bodies[1].mesh.positions).toBe(bodies[0].mesh.positions);
	expect(bodies[2].mesh).toBeNull();
	expect(() => unpackMeshes('nope')).toThrow(/missing/);
});

test('a document pack keeps the part mesh and an inserted body, then a shell drops the bytes', () => {
	const document = {
		mesh,
		bodies: [{ id: 'body-1', placement: { x: 1, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, mesh }],
		instances: [{ id: 'part-1', bodies: [{ id: 'body-1', placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, mesh }] }],
	};
	const unpacked = unpackMeshes(packDocument(document));
	expect(unpacked.map((body) => body.id)).toEqual(['body-1', 'part-1:body-1', '__part__']);
	const shelled = shellDocument(document);
	expect(shelled.mesh.indices).toEqual([]);
	expect(shelled.bodies[0].mesh.indices).toEqual([]);
	expect(shelled.instances[0].bodies[0].mesh.indices).toEqual([]);
	expect(shellDocument(null)).toMatchObject({ bodies: [], instances: [] });
	expect(shellDocument({ bodies: [{ id: 'plain' }] }).bodies[0].mesh).toBeUndefined();
	expect(packDocument({}).byteLength).toBeGreaterThan(0);
});

test('a packed mesh still unpacks when the bytes are not aligned', () => {
	const packed = packMeshes([{ id: 'body-1', mesh }]);
	const padded = new Uint8Array(packed.byteLength + 1);
	padded.set(new Uint8Array(packed), 1);
	const bodies = unpackMeshes(padded.subarray(1));
	expect(Array.from(bodies[0].mesh.positions)).toEqual(mesh.positions);
	expect(() => unpackMeshes(null)).toThrow(/missing/);
});
