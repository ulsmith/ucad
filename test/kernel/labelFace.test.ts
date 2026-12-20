import { expect, test } from '@jest/globals';
import { labelFace, loftBounds, planarIslands, sampleGroup } from '@/kernel/labelFace';

const square = [
	{ x: 0, y: 0 },
	{ x: 20, y: 0 },
	{ x: 20, y: 20 },
	{ x: 0, y: 20 },
];

/** A face catalogue with the lists every label walk reads. */
function catalog(extra: Record<string, unknown> = {}) {
	return {
		primitives: [],
		extrudes: [],
		chamfers: [],
		circles: [],
		fillets: [],
		revolves: [],
		sweeps: [],
		lofts: [],
		...extra,
	};
}

test('a flat triangle reports a plane and shares an island with a coplanar neighbour', () => {
	const positions = [0, 0, 0, 2, 0, 0, 0, 2, 0, 0, -2, 0, 0, 0, 2];
	const indices = [0, 1, 2, 0, 1, 3, 0, 1, 4];
	const sample = sampleGroup(positions, indices, 0, 3);
	expect(sample?.type).toBe('PLANE');
	expect(sample?.nz).toBeCloseTo(1);
	expect(sampleGroup(positions, [], 0, 0)).toBeNull();
	const islands = planarIslands(positions, indices, 0, 9);
	expect(islands).toHaveLength(2);
	expect(islands.some((island) => island.length === 2)).toBe(true);
});

test('primitive faces name the end, the wall, and the body', () => {
	const top = { type: 'PLANE', x: 10, y: 10, z: 20, nx: 0, ny: 0, nz: 1 };
	expect(labelFace(top, catalog({ primitives: [{ shape: 'cube', name: 'cube-1' }] }))).toBe('cube-1.end');
	const wall = { type: 'CURVED', x: 10, y: 0, z: 8, nx: 1, ny: 0, nz: 0 };
	expect(labelFace(wall, catalog({ primitives: [{ shape: 'cylinder', name: 'cylinder-1', radius: 10, height: 20 }] }))).toBe('cylinder-1.wall');
	expect(labelFace({ type: 'CURVED', x: 8, y: 0, z: 8, nx: 1, ny: 0, nz: 0 }, catalog({ primitives: [{ shape: 'tube', name: 'tube-1', radius: 12, inner: 8, height: 20 }] }))).toBe('tube-1.inner');
	expect(labelFace({ type: 'CURVED', x: 0, y: 12, z: 12, nx: 0, ny: 1, nz: 0 }, catalog({ primitives: [{ shape: 'sphere', name: 'sphere-1', radius: 12 }] }))).toBe('sphere-1.body');
	expect(labelFace({ type: 'CURVED', x: 6, y: 0, z: 10, nx: 1, ny: 0, nz: 0 }, catalog({ primitives: [{ shape: 'cone', name: 'cone-1', radius: 12, inner: 0, height: 20 }] }))).toBe('cone-1.wall');
	expect(labelFace({ type: 'CURVED', x: 16, y: 0, z: 5, nx: 1, ny: 0, nz: 0 }, catalog({ primitives: [{ shape: 'torus', name: 'torus-1', radius: 16, inner: 5 }] }))).toBe('torus-1.body');
	expect(labelFace({ type: 'PLANE', x: 12, y: 0, z: 8, nx: 1, ny: 0, nz: 0 }, catalog({ primitives: [{ shape: 'prism', name: 'prism-1', radius: 12, height: 20 }] }))).toBe('prism-1.side');
	expect(labelFace({ type: 'PLANE', x: 6, y: 0, z: 8, nx: 1, ny: 0, nz: 0.4 }, catalog({ primitives: [{ shape: 'pyramid', name: 'pyramid-1', radius: 12, height: 20 }] }))).toBe('pyramid-1.side');
	expect(labelFace({ type: 'CURVED', x: 5, y: 0, z: 8, nx: 1, ny: 0, nz: 0 }, catalog({ primitives: [{ shape: 'thread', name: 'thread-1', radius: 5, height: 20 }] }))).toBe('thread-1.wall');
	expect(labelFace({ type: 'CURVED', x: 0, y: 6, z: 8, nx: 0, ny: 1, nz: 0 }, catalog({ primitives: [{ shape: 'cylinder', name: 'cylinder-1', radius: 10, radiusY: 6, oval: 1, height: 20 }] }))).toBe('cylinder-1.wall');
	expect(labelFace({ type: 'CURVED', x: 0, y: 8, z: 12, nx: 0, ny: 1, nz: 0 }, catalog({ primitives: [{ shape: 'sphere', name: 'sphere-1', radius: 12, radiusY: 8, oval: 1 }] }))).toBe('sphere-1.body');
});

test('extrudes, cuts, and lofts name the face that contains the sample', () => {
	const extrude = { name: 'extrude-1', height: 10, base: 0, loop: square };
	const end = { type: 'PLANE', x: 10, y: 10, z: 10, nx: 0, ny: 0, nz: 1 };
	expect(labelFace(end, catalog({ extrudes: [extrude] }))).toBe('extrude-1.end');
	const start = { type: 'PLANE', x: 10, y: 10, z: 0, nx: 0, ny: 0, nz: 1 };
	expect(labelFace(start, catalog({ extrudes: [extrude] }))).toBe('extrude-1.start');
	const side = { type: 'PLANE', x: 20, y: 10, z: 4, nx: 1, ny: 0, nz: 0 };
	expect(labelFace(side, catalog({ extrudes: [extrude] }))).toBe('extrude-1.side');
	const crest = { type: 'PLANE', x: 20, y: 10, z: 9.6, nx: 0.6, ny: 0, nz: 0.7 };
	expect(labelFace(crest, catalog({ extrudes: [extrude], chamfers: [{ atZ: 10, distance: 1 }] }))).toBe('extrude-1.crest');
	const bore = { type: 'CURVED', x: 5, y: 0, z: 4, nx: 1, ny: 0, nz: 0 };
	expect(labelFace(bore, catalog({ circles: [{ x: 0, y: 0, radius: 5, owner: 'hole-1' }] }))).toBe('hole-1.wall');
	const rim = { type: 'CURVED', x: 6, y: 0, z: 3.6, nx: 1, ny: 0, nz: 0 };
	expect(labelFace(rim, catalog({ circles: [{ x: 0, y: 0, radius: 5, owner: 'hole-1' }], fillets: [{ radius: 1, atZ: 4 }] }))).toBe('hole-1.rim');
	expect(labelFace({ type: 'CURVED', x: 5, y: 0, z: 4, nx: 1, ny: 0, nz: 0 }, catalog({ revolves: [{ name: 'revolve-1', minR: 2, maxR: 8, minZ: 0, maxZ: 10 }] }))).toBe('revolve-1');
	const sweep = { name: 'sweep-1', radius: 2, path: [{ x: 0, y: 0 }, { x: 10, y: 0 }] };
	expect(labelFace({ type: 'CURVED', x: 5, y: 0, z: 0, nx: 0, ny: 1, nz: 0 }, catalog({ sweeps: [sweep] }))).toBe('sweep-1');
	const box = { minX: 0, minY: 0, minZ: 0, maxX: 10, maxY: 10, maxZ: 0 };
	const high = { minX: 0, minY: 0, minZ: 10, maxX: 10, maxY: 10, maxZ: 10 };
	expect(labelFace({ type: 'PLANE', x: 5, y: 5, z: 5, nx: 0, ny: 0, nz: 1 }, catalog({ lofts: [{ name: 'loft-1', low: box, high }] }))).toBe('loft-1');
	const bounds = loftBounds(square, square, undefined, 12);
	expect(bounds.low.maxX).toBe(20);
	expect(bounds.high.minZ).toBe(12);
});
