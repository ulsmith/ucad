import { Mesh } from '@/types/model';
export function sliceMesh(mesh: Mesh, z: number): number[][][] {
	const segments: number[][][] = [];
	const { positions, indices } = mesh;
	for (let i = 0; i < indices.length; i += 3) {
		const points = [0, 1, 2].map((offset) => {
			const index = indices[i + offset] * 3;
			return [positions[index], positions[index + 1], positions[index + 2]];
		});
		const hits: number[][] = [];
		for (let edge = 0; edge < 3; edge++) {
			const start = points[edge];
			const end = points[(edge + 1) % 3];
			const aboveStart = start[2] - z;
			const aboveEnd = end[2] - z;
			if (aboveStart === 0 && aboveEnd === 0) continue;
			if (aboveStart === 0) hits.push(start);
			else if (aboveEnd === 0) hits.push(end);
			else if (aboveStart * aboveEnd < 0) {
				const t = aboveStart / (aboveStart - aboveEnd);
				hits.push([start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t, z]);
			}
		}
		if (hits.length >= 2 && distance(hits[0], hits[1]) > 1e-6) segments.push([hits[0], hits[1]]);
	}
	return stitch(segments);
}

export function distance(a: number[], b: number[]): number {
	return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

export function pointKey(point: number[]): string {
	return `${point[0].toFixed(5)},${point[1].toFixed(5)}`;
}

export function stitch(segments: number[][][]): number[][][] {
	const unused = segments.map((segment) => [segment[0], segment[1]]);
	const loops: number[][][] = [];
	while (unused.length) {
		const first = unused.shift();
		if (!first) break;
		const loop = [first[0], first[1]];
		let guard = 0;
		while (guard++ < 10000) {
			const end = loop[loop.length - 1];
			if (pointKey(end) === pointKey(loop[0]) && loop.length > 2) break;
			const index = unused.findIndex((segment) => pointKey(segment[0]) === pointKey(end) || pointKey(segment[1]) === pointKey(end));
			if (index < 0) break;
			const segment = unused.splice(index, 1)[0];
			loop.push(pointKey(segment[0]) === pointKey(end) ? segment[1] : segment[0]);
		}
		if (loop.length > 3) loops.push(loop.map((point) => [point[0], point[1]]));
	}
	return loops;
}

export function meshToStl(name: string, mesh: Mesh): string {
	const solid = name.replace(/[^A-Za-z0-9_-]/g, '') || 'plate';
	const lines = [`solid ${solid}`];
	const { positions, indices } = mesh;
	for (let i = 0; i < indices.length; i += 3) {
		const a = indices[i] * 3;
		const b = indices[i + 1] * 3;
		const c = indices[i + 2] * 3;
		const ux = positions[b] - positions[a];
		const uy = positions[b + 1] - positions[a + 1];
		const uz = positions[b + 2] - positions[a + 2];
		const vx = positions[c] - positions[a];
		const vy = positions[c + 1] - positions[a + 1];
		const vz = positions[c + 2] - positions[a + 2];
		let nx = uy * vz - uz * vy;
		let ny = uz * vx - ux * vz;
		let nz = ux * vy - uy * vx;
		const length = Math.hypot(nx, ny, nz) || 1;
		nx /= length;
		ny /= length;
		nz /= length;
		lines.push(`  facet normal ${nx} ${ny} ${nz}`);
		lines.push('    outer loop');
		lines.push(`      vertex ${positions[a]} ${positions[a + 1]} ${positions[a + 2]}`);
		lines.push(`      vertex ${positions[b]} ${positions[b + 1]} ${positions[b + 2]}`);
		lines.push(`      vertex ${positions[c]} ${positions[c + 1]} ${positions[c + 2]}`);
		lines.push('    endloop');
		lines.push('  endfacet');
	}
	lines.push(`endsolid ${solid}`);
	return lines.join('\n');
}
