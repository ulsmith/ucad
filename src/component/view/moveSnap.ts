export type MoveBox = {
	minX: number;
	maxX: number;
	minY: number;
	maxY: number;
	minZ: number;
	maxZ: number;
};

export type SnapTarget = { box: MoveBox; name: string };

export type SnapResult = { dx: number; dy: number; dz: number; note: string };

type AxisName = 'x' | 'y' | 'z';
type SnapKind = 'face' | 'centre';

const axisKeys: Record<AxisName, ['minX' | 'minY' | 'minZ', 'maxX' | 'maxY' | 'maxZ']> = {
	x: ['minX', 'maxX'],
	y: ['minY', 'maxY'],
	z: ['minZ', 'maxZ'],
};

export function compose(left: number[], right: number[]): number[] {
	const out = new Array<number>(12);
	for (let row = 0; row < 3; row++) {
		for (let column = 0; column < 3; column++) {
			out[row * 4 + column] = left[row * 4] * right[column] + left[row * 4 + 1] * right[4 + column] + left[row * 4 + 2] * right[8 + column];
		}
		out[row * 4 + 3] = left[row * 4] * right[3] + left[row * 4 + 1] * right[7] + left[row * 4 + 2] * right[11] + left[row * 4 + 3];
	}
	return out;
}

export function unrotate(matrix: number[], dx: number, dy: number, dz: number) {
	return {
		x: matrix[0] * dx + matrix[4] * dy + matrix[8] * dz,
		y: matrix[1] * dx + matrix[5] * dy + matrix[9] * dz,
		z: matrix[2] * dx + matrix[6] * dy + matrix[10] * dz,
	};
}

export function boundsAt(positions: ArrayLike<number>, matrix: number[]): MoveBox | null {
	let minX = Infinity;
	let minY = Infinity;
	let minZ = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	let maxZ = -Infinity;
	for (let index = 0; index + 2 < positions.length; index += 3) {
		const x = positions[index];
		const y = positions[index + 1];
		const z = positions[index + 2];
		if (x < minX) minX = x;
		if (y < minY) minY = y;
		if (z < minZ) minZ = z;
		if (x > maxX) maxX = x;
		if (y > maxY) maxY = y;
		if (z > maxZ) maxZ = z;
	}
	if (!Number.isFinite(minX)) return null;
	const corners = [
		[minX, minY, minZ], [maxX, minY, minZ], [minX, maxY, minZ], [maxX, maxY, minZ],
		[minX, minY, maxZ], [maxX, minY, maxZ], [minX, maxY, maxZ], [maxX, maxY, maxZ],
	];
	let left = Infinity;
	let bottom = Infinity;
	let near = Infinity;
	let right = -Infinity;
	let top = -Infinity;
	let far = -Infinity;
	for (const [x, y, z] of corners) {
		const wx = matrix[0] * x + matrix[1] * y + matrix[2] * z + matrix[3];
		const wy = matrix[4] * x + matrix[5] * y + matrix[6] * z + matrix[7];
		const wz = matrix[8] * x + matrix[9] * y + matrix[10] * z + matrix[11];
		if (wx < left) left = wx;
		if (wy < bottom) bottom = wy;
		if (wz < near) near = wz;
		if (wx > right) right = wx;
		if (wy > top) top = wy;
		if (wz > far) far = wz;
	}
	return { minX: left, maxX: right, minY: bottom, maxY: top, minZ: near, maxZ: far };
}

export function snapMove(moving: MoveBox | null, targets: SnapTarget[], axes: AxisName[], reach: number): SnapResult {
	const shift = { dx: 0, dy: 0, dz: 0, note: '' };
	if (!moving || reach <= 0 || !targets.length) return shift;
	const hits: { kind: SnapKind; name: string }[] = [];
	for (const axis of axes) {
		const hit = snapAxis(moving, targets, axis, reach);
		if (!hit || Math.abs(hit.delta) < 1e-6) continue;
		if (axis === 'x') shift.dx = hit.delta;
		if (axis === 'y') shift.dy = hit.delta;
		if (axis === 'z') shift.dz = hit.delta;
		hits.push({ kind: hit.kind, name: hit.name });
	}
	shift.note = snapNote(hits);
	return shift;
}

function snapAxis(moving: MoveBox, targets: SnapTarget[], axis: AxisName, reach: number) {
	const [minKey, maxKey] = axisKeys[axis];
	const min = moving[minKey];
	const max = moving[maxKey];
	const centre = (min + max) / 2;
	let best = 0;
	let bestAbs = reach;
	let kind: SnapKind | '' = '';
	let name = '';
	const consider = (delta: number, next: SnapKind, label: string) => {
		const distance = Math.abs(delta);
		if (distance > reach + 1e-9) return;
		const closer = distance < bestAbs - 1e-9;
		const sameFace = Math.abs(distance - bestAbs) <= 1e-9 && next === 'face' && kind === 'centre';
		if (!kind || closer || sameFace) {
			best = delta;
			bestAbs = distance;
			kind = next;
			name = label;
		}
	};
	for (const target of targets) {
		const otherMin = target.box[minKey];
		const otherMax = target.box[maxKey];
		consider(otherMin - min, 'face', target.name);
		consider(otherMax - min, 'face', target.name);
		consider(otherMin - max, 'face', target.name);
		consider(otherMax - max, 'face', target.name);
		consider((otherMin + otherMax) / 2 - centre, 'centre', target.name);
	}
	if (!kind) return null;
	return { delta: best, kind, name };
}

function snapNote(hits: { kind: SnapKind; name: string }[]) {
	if (!hits.length) return '';
	const kinds = new Set(hits.map((hit) => hit.kind));
	const names = [...new Set(hits.map((hit) => hit.name))];
	const who = names.length === 1 ? names[0] : 'another solid';
	if (kinds.size === 1 && kinds.has('face')) return `Snapped to the face of ${who}.`;
	if (kinds.size === 1 && kinds.has('centre')) return `Snapped to the centre of ${who}.`;
	return `Snapped to ${who}.`;
}
