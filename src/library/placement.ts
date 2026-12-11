import type { Placement } from '@/types/document';
import { placementMatrix } from '@/kernel/placementMath';

/** Writes a pose onto a Three.js object. The matrix matches @/kernel/placementMath. */
export function applyPlacement(object: { matrixAutoUpdate: boolean; matrix: { set: (...values: number[]) => unknown }; matrixWorldNeedsUpdate: boolean; userData: Record<string, unknown> }, placement?: Partial<Placement> | null) {
	const matrix = placementMatrix(placement);
	object.matrixAutoUpdate = false;
	object.matrix.set(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5], matrix[6], matrix[7], matrix[8], matrix[9], matrix[10], matrix[11], 0, 0, 0, 1);
	object.matrixWorldNeedsUpdate = true;
	object.userData.placement = {
		x: placement?.x || 0,
		y: placement?.y || 0,
		z: placement?.z || 0,
		rx: placement?.rx || 0,
		ry: placement?.ry || 0,
		rz: placement?.rz || 0,
	};
}
