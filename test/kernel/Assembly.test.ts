import { expect, test } from '@jest/globals';
import { assemblyBodies, buildInstance, copyInstanceBodies, copyInstanceTree, createAssembly, holdsAssembly, instancePlacementOf, isAssembly, nextInstanceId, orderInstances, refreshInstance, seatInstance } from '@/kernel/Assembly';

const placement = { x: 2, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };

/** A part with one meshed body and one empty body. */
function source() {
	return {
		id: 'src',
		name: '  Bracket  ',
		kind: 'part',
		version: 4,
		parameters: { width: 1, depth: 2, thickness: 3, hole: 4, fillet: 5 },
		features: [{ id: 'cube-1', type: 'cube' }],
		folders: [{ id: 'folder-1', name: 'Solids' }],
		muted: ['cube-1'],
		rollback: 'cube-1',
		bodies: [
			{
				id: 'body-1',
				name: 'Solid',
				features: ['cube-1'],
				placement,
				colour: '#fff',
				mesh: { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], groups: [{ id: 'side', start: 0, count: 3 }], parts: [{ id: 'cube-1', start: 0, count: 3 }] },
			},
			{ id: 'empty', features: [], placement, mesh: { positions: [], indices: [] } },
		],
	};
}

test('an assembly starts empty and can copy another assembly as flattened solids', () => {
	const assembly = createAssembly('asm');
	expect(isAssembly(assembly)).toBe(true);
	expect(isAssembly(null)).toBe(false);
	expect(assembly.name).toBe('Assembly');
	expect(seatInstance(assembly)).toEqual({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 });
	expect(nextInstanceId(assembly)).toBe('part-1');
	expect(assemblyBodies(assembly)).toEqual([]);
	expect(copyInstanceBodies(assembly as never)).toEqual([]);
});

test('an inserted part copies the mesh and the tree, and keeps its own name', () => {
	const assembly = createAssembly('asm');
	const part = source();
	const bodies = copyInstanceBodies(part as never);
	expect(bodies).toHaveLength(1);
	expect(bodies[0].mesh.positions).toBe(part.bodies[0].mesh.positions);
	expect(bodies[0].mesh.groups).not.toBe(part.bodies[0].mesh.groups);
	expect(copyInstanceTree(part as never).muted).toEqual(['cube-1']);
	const inserted = buildInstance(assembly as never, part as never);
	expect(inserted.id).toBe('part-1');
	expect(inserted.name).toBe('Bracket');
	assembly.instances = [inserted as never];
	expect(nextInstanceId(assembly as never)).toBe('part-2');
	const named = buildInstance(assembly as never, { ...part, id: 'other' } as never, 'part-9', ' ');
	expect(named.name).toBe('Part');
	expect(() => buildInstance(assembly as never, part as never, 'part-1')).toThrow(/already listed/);
	expect(() => buildInstance(assembly as never, { ...part, id: 'asm' } as never)).toThrow(/itself/);
	const nested = buildInstance({ ...assembly, id: 'other' } as never, assembly as never);
	expect(nested.source).toBe('asm');
	expect(nested.bodies).toHaveLength(1);
	expect(nested.bodies[0].id).toBe('part-1:body-1');
});

test('display bodies use the world pose, and order remembers a drop', () => {
	const assembly = createAssembly('asm');
	const part = source();
	const inserted = buildInstance(assembly as never, part as never);
	inserted.placement = { x: 10, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
	inserted.colour = '#abc';
	assembly.instances = [inserted as never, { ...inserted, id: 'part-2', bodies: [{ ...inserted.bodies[0], mesh: { positions: [], indices: [] } }] } as never];
	const shown = assemblyBodies(assembly as never);
	expect(shown).toHaveLength(1);
	expect(shown[0].id).toBe('part-1:body-1');
	expect(shown[0].placement.x).toBe(12);
	expect(shown[0].colour).toBe('#abc');
	expect(instancePlacementOf(assembly as never, 'part-1', { x: Number.NaN, y: 4 }).y).toBe(4);
	expect(instancePlacementOf(assembly as never, 'missing', {}).x).toBe(0);
	expect(orderInstances(assembly as never, 'part-1', '')).toBe(assembly);
	const moved = orderInstances(assembly as never, 'part-2', 'part-1');
	expect(moved.instances?.map((item) => item.id)).toEqual(['part-2', 'part-1']);
	expect(() => orderInstances(assembly as never, 'missing', '')).toThrow(/not found/);
	expect(() => orderInstances(assembly as never, 'part-1', 'nope')).toThrow(/Drop onto a part/);
});

test('refreshing an insert takes the new mesh and drops a rollback that is gone', () => {
	const assembly = createAssembly('asm');
	const part = source();
	const inserted = buildInstance(assembly as never, part as never);
	const fresh = source();
	delete (fresh as { muted?: string[] }).muted;
	delete (fresh as { rollback?: string }).rollback;
	fresh.version = 9;
	const next = refreshInstance(inserted, fresh as never);
	expect(next.version).toBe(9);
	expect(next.muted).toBeUndefined();
	expect(next.rollback).toBeUndefined();
	expect(refreshInstance(inserted, { ...fresh, id: 'other' } as never).source).toBe('other');
	expect(refreshInstance(inserted, assembly as never).bodies).toEqual([]);
});

test('copying a large insert mesh keeps every vertex', () => {
	const positions = Array.from({ length: 180000 }, (_, index) => index);
	const indices = Array.from({ length: 180000 }, (_, index) => index % 3);
	const part = source();
	part.bodies[0].mesh = { positions, indices, groups: [{ id: 'side', start: 0, count: 3 }], parts: [{ id: 'cube-1', start: 0, count: 3 }] };
	const bodies = copyInstanceBodies(part as never);
	expect(bodies[0].mesh.positions.length).toBe(180000);
	expect(bodies[0].mesh.positions[179999]).toBe(179999);
	expect(bodies[0].mesh.indices.length).toBe(180000);
	expect(bodies[0].mesh.positions).toBe(positions);
});

test('an inserted assembly copies nested solids with the pose already applied', () => {
	const leg = createAssembly('leg', 'Leg');
	const part = source();
	const shin = buildInstance(leg as never, part as never);
	shin.placement = { x: 5, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
	shin.colour = '#0a0';
	leg.instances = [shin as never];
	const bodies = copyInstanceBodies(leg as never);
	expect(bodies).toHaveLength(1);
	expect(bodies[0].id).toBe('part-1:body-1');
	expect(bodies[0].placement.x).toBe(7);
	expect(bodies[0].colour).toBe('#0a0');
	expect(bodies[0].features).toEqual([]);
	const body = createAssembly('body', 'Body');
	const inserted = buildInstance(body as never, leg as never);
	expect(inserted.name).toBe('Leg');
	expect(inserted.bodies[0].id).toBe('part-1:body-1');
	body.instances = [inserted as never];
	expect(assemblyBodies(body as never)[0].id).toBe('part-1:part-1:body-1');
	const fresh = createAssembly('leg', 'Leg');
	fresh.version = 3;
	fresh.instances = [{ ...shin, placement: { x: 8, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } } as never];
	expect(refreshInstance(inserted, fresh as never).bodies[0].placement.x).toBe(10);
});

test('an assembly cannot hold itself through a nested insert', async () => {
	const body = createAssembly('body', 'Body');
	const leg = createAssembly('leg', 'Leg');
	const hip = createAssembly('hip', 'Hip');
	leg.instances = [{ id: 'part-1', name: 'Body', source: 'body', version: 1, placement: seatInstance(leg), bodies: [] }];
	hip.instances = [{ id: 'part-1', name: 'Leg', source: 'leg', version: 1, placement: seatInstance(hip), bodies: [] }];
	expect(await holdsAssembly(leg as never, 'body')).toBe(true);
	expect(await holdsAssembly(hip as never, 'body', async (id) => (id === 'leg' ? leg as never : null))).toBe(true);
	expect(await holdsAssembly(hip as never, 'other', async (id) => (id === 'leg' ? leg as never : null))).toBe(false);
	expect(await holdsAssembly(body as never, 'body')).toBe(true);
	expect(() => buildInstance(body as never, body as never)).toThrow(/itself/);
});
