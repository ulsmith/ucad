import { multiplyPlacementMatrix, placementMatrix } from '@/kernel/placementMath';

const poseKeys = ['x', 'y', 'z', 'rx', 'ry', 'rz'];
const close = 1e-5;

type RecipeStep = {
	op?: string;
	name?: string;
	x?: number;
	y?: number;
	z?: number;
	rx?: number;
	ry?: number;
	rz?: number;
	at?: number[];
	normal?: number[];
	picks?: { at?: number[]; along?: number[] }[];
	[key: string]: unknown;
};

type Recipe = { steps?: RecipeStep[] };

/** Inverse of a row-major 3×4 placement matrix. */
export function invertMatrix(matrix: number[]): number[] {
	const r00 = matrix[0];
	const r01 = matrix[1];
	const r02 = matrix[2];
	const r10 = matrix[4];
	const r11 = matrix[5];
	const r12 = matrix[6];
	const r20 = matrix[8];
	const r21 = matrix[9];
	const r22 = matrix[10];
	const tx = matrix[3];
	const ty = matrix[7];
	const tz = matrix[11];
	return [
		r00, r10, r20, -(r00 * tx + r10 * ty + r20 * tz),
		r01, r11, r21, -(r01 * tx + r11 * ty + r21 * tz),
		r02, r12, r22, -(r02 * tx + r12 * ty + r22 * tz),
	];
}

/** Applies a row-major 3×4 matrix to a point. */
export function applyMatrix(matrix: number[], point: number[]): [number, number, number] {
	const x = point[0] || 0;
	const y = point[1] || 0;
	const z = point[2] || 0;
	return [
		matrix[0] * x + matrix[1] * y + matrix[2] * z + matrix[3],
		matrix[4] * x + matrix[5] * y + matrix[6] * z + matrix[7],
		matrix[8] * x + matrix[9] * y + matrix[10] * z + matrix[11],
	];
}

/** Applies the turn of a row-major 3×4 matrix to a direction. */
export function applyDirection(matrix: number[], vector: number[]): [number, number, number] {
	const x = vector[0] || 0;
	const y = vector[1] || 0;
	const z = vector[2] || 0;
	const next: [number, number, number] = [
		matrix[0] * x + matrix[1] * y + matrix[2] * z,
		matrix[4] * x + matrix[5] * y + matrix[6] * z,
		matrix[8] * x + matrix[9] * y + matrix[10] * z,
	];
	const length = Math.hypot(next[0], next[1], next[2]) || 1;
	return [next[0] / length, next[1] / length, next[2] / length];
}

/** Rigid matrix that takes the old pose to the new pose. */
export function poseDelta(before: RecipeStep | undefined, after: RecipeStep | undefined): number[] {
	return multiplyPlacementMatrix(placementMatrix(after || {}), invertMatrix(placementMatrix(before || {})));
}

/** True when two matrices match within a small pose tolerance. */
export function sameMatrix(left: number[] | null, right: number[] | null): boolean {
	if (!left || !right || left.length !== right.length) return false;
	return left.every((value, index) => Math.abs(value - right[index]) <= close);
}

function poseOf(step: RecipeStep | undefined) {
	return {
		x: Number(step?.x) || 0,
		y: Number(step?.y) || 0,
		z: Number(step?.z) || 0,
		rx: Number(step?.rx) || 0,
		ry: Number(step?.ry) || 0,
		rz: Number(step?.rz) || 0,
	};
}

function posed(step: RecipeStep | undefined): boolean {
	const pose = poseOf(step);
	return !!(pose.x || pose.y || pose.z || pose.rx || pose.ry || pose.rz || step?.op === 'primitive' || step?.op === 'extrude' || step?.op === 'loft' || step?.op === 'revolve' || step?.op === 'sweep');
}

function shapeStep(step: RecipeStep): RecipeStep {
	const copy: RecipeStep = { ...step };
	for (const key of poseKeys) delete copy[key];
	if (copy.picks) copy.picks = copy.picks.map((pick) => {
		const next = { ...pick };
		delete next.at;
		delete next.along;
		return next;
	});
	if (copy.op === 'shell') {
		delete copy.at;
		delete copy.normal;
	}
	return copy;
}

function nearPoint(left: number[] | undefined, right: number[] | undefined): boolean {
	if (!left || !right) return !left && !right;
	return Math.abs((left[0] || 0) - (right[0] || 0)) <= close
		&& Math.abs((left[1] || 0) - (right[1] || 0)) <= close
		&& Math.abs((left[2] || 0) - (right[2] || 0)) <= close;
}

function picksFollow(before: RecipeStep, after: RecipeStep, matrix: number[]): boolean {
	const oldPicks = before.picks || [];
	const newPicks = after.picks || [];
	if (oldPicks.length !== newPicks.length) return false;
	for (let index = 0; index < oldPicks.length; index += 1) {
		const from = oldPicks[index];
		const to = newPicks[index];
		if (from.at && !nearPoint(applyMatrix(matrix, from.at), to.at)) return false;
		if (from.along && !nearPoint(applyDirection(matrix, from.along), to.along)) return false;
	}
	return true;
}

function shellFollows(before: RecipeStep, after: RecipeStep, matrix: number[]): boolean {
	if (before.op !== 'shell' && after.op !== 'shell') return true;
	if (before.at && !nearPoint(applyMatrix(matrix, before.at), after.at)) return false;
	if (before.normal && !nearPoint(applyDirection(matrix, before.normal), after.normal)) return false;
	return true;
}

/**
 * The rigid matrix that turns one recipe into the next, or null when the
 * shape, a join, or a cut changed and the solid has to be built again.
 */
export function recipeShift(previous: Recipe | null | undefined, next: Recipe | null | undefined): number[] | null {
	const before = previous?.steps || [];
	const after = next?.steps || [];
	if (!before.length || before.length !== after.length) return null;
	let matrix: number[] | null = null;
	for (let index = 0; index < before.length; index += 1) {
		const left = before[index];
		const right = after[index];
		if (!left || !right || left.name !== right.name || left.op !== right.op) return null;
		if (JSON.stringify(shapeStep(left)) !== JSON.stringify(shapeStep(right))) return null;
		if (!posed(left) && !posed(right)) continue;
		const delta = poseDelta(poseOf(left), poseOf(right));
		if (!matrix) matrix = delta;
		else if (!sameMatrix(matrix, delta)) return null;
	}
	if (!matrix) return null;
	for (let index = 0; index < before.length; index += 1) {
		if (!picksFollow(before[index], after[index], matrix)) return null;
		if (!shellFollows(before[index], after[index], matrix)) return null;
	}
	return matrix;
}

/** Moves every vertex by the rigid matrix. */
export function shiftMesh(mesh: { positions?: number[] | Float32Array; indices?: number[] | Uint32Array; groups?: unknown[]; parts?: unknown[] } | null | undefined, matrix: number[]) {
	if (!mesh?.positions?.length) return mesh;
	const positions: number[] = [];
	for (let index = 0; index + 2 < mesh.positions.length; index += 3) {
		const point = applyMatrix(matrix, [Number(mesh.positions[index]), Number(mesh.positions[index + 1]), Number(mesh.positions[index + 2])]);
		positions.push(point[0], point[1], point[2]);
	}
	return { ...mesh, positions };
}
