export type ShapeBox = { id: string; min: number[]; max: number[]; origin?: number[]; turn?: number[] };

type Point = { x: number; y: number; z: number };

function spin(a: number, b: number, degrees: number): [number, number] {
	const radians = (degrees * Math.PI) / 180;
	const c = Math.cos(radians);
	const s = Math.sin(radians);
	return [a * c - b * s, a * s + b * c];
}

/** Undo a solid's turn. Placement rotates about X, then Y, then Z, then slides. */
function unturn(x: number, y: number, z: number, rx: number, ry: number, rz: number): [number, number, number] {
	if (rz) [x, y] = spin(x, y, -rz);
	if (ry) [z, x] = spin(z, x, -ry);
	if (rx) [y, z] = spin(y, z, -rx);
	return [x, y, z];
}

function inside(box: ShapeBox, point: Point): boolean {
	let x = point.x;
	let y = point.y;
	let z = point.z;
	const [rx, ry, rz] = box.turn || [0, 0, 0];
	const turned = rx || ry || rz;
	if (turned) {
		const origin = box.origin || [0, 0, 0];
		[x, y, z] = unturn(x - origin[0], y - origin[1], z - origin[2], rx, ry, rz);
	}
	const pad = turned ? 0.4 : 0;
	return x >= box.min[0] - pad && x <= box.max[0] + pad && y >= box.min[1] - pad && y <= box.max[1] + pad && z >= box.min[2] - pad && z <= box.max[2] + pad;
}

/** The face under the cursor. Its mesh name is trusted, except in a merge, where one fused face can cover two shapes and the click point picks the shape. */
export function resolveHitId(labeled: string, point: Point, boxes: ShapeBox[], merged = false): string {
	if (merged && boxes.length > 1) {
		const owner = owningFeature(point, boxes);
		if (owner) return labeled.split('.')[0] === owner ? labeled : `${owner}.side`;
	}
	if (labeled) return labeled;
	const owner = owningFeature(point, boxes);
	return owner ? `${owner}.side` : '';
}

export function owningFeature(point: Point, boxes: ShapeBox[]): string {
	let best = '';
	let bestVolume = Infinity;
	for (const box of boxes) {
		if (!inside(box, point)) continue;
		const volume = Math.max(0, box.max[0] - box.min[0]) * Math.max(0, box.max[1] - box.min[1]) * Math.max(0, box.max[2] - box.min[2]);
		if (volume < bestVolume) {
			bestVolume = volume;
			best = box.id;
		}
	}
	return best;
}
