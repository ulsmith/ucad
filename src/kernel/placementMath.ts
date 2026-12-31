export function identityPlacement() {
	return { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
}

export function isIdentityPlacement(placement) {
	if (!placement) return true;
	return !placement.x && !placement.y && !placement.z && !placement.rx && !placement.ry && !placement.rz;
}

// Row-major Rz * Ry * Rx. The same twelve numbers go to Three.js Matrix4.set and to gp_Trsf.SetValues.
export function placementMatrix(placement) {
	const x = placement?.x || 0;
	const y = placement?.y || 0;
	const z = placement?.z || 0;
	const rx = ((placement?.rx || 0) * Math.PI) / 180;
	const ry = ((placement?.ry || 0) * Math.PI) / 180;
	const rz = ((placement?.rz || 0) * Math.PI) / 180;
	const cx = Math.cos(rx);
	const sx = Math.sin(rx);
	const cy = Math.cos(ry);
	const sy = Math.sin(ry);
	const cz = Math.cos(rz);
	const sz = Math.sin(rz);
	return [
		cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx, x,
		sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx, y,
		-sy, cy * sx, cy * cx, z,
	];
}

export function applyPoint(placement, point) {
	const matrix = placementMatrix(placement);
	const x = point[0] || 0;
	const y = point[1] || 0;
	const z = point[2] || 0;
	return [
		matrix[0] * x + matrix[1] * y + matrix[2] * z + matrix[3],
		matrix[4] * x + matrix[5] * y + matrix[6] * z + matrix[7],
		matrix[8] * x + matrix[9] * y + matrix[10] * z + matrix[11],
	];
}

/** Row-major 3×4: apply inner first, then outer. */
export function multiplyPlacementMatrix(outer, inner) {
	const a = outer;
	const b = inner;
	return [
		a[0] * b[0] + a[1] * b[4] + a[2] * b[8],
		a[0] * b[1] + a[1] * b[5] + a[2] * b[9],
		a[0] * b[2] + a[1] * b[6] + a[2] * b[10],
		a[0] * b[3] + a[1] * b[7] + a[2] * b[11] + a[3],
		a[4] * b[0] + a[5] * b[4] + a[6] * b[8],
		a[4] * b[1] + a[5] * b[5] + a[6] * b[9],
		a[4] * b[2] + a[5] * b[6] + a[6] * b[10],
		a[4] * b[3] + a[5] * b[7] + a[6] * b[11] + a[7],
		a[8] * b[0] + a[9] * b[4] + a[10] * b[8],
		a[8] * b[1] + a[9] * b[5] + a[10] * b[9],
		a[8] * b[2] + a[9] * b[6] + a[10] * b[10],
		a[8] * b[3] + a[9] * b[7] + a[10] * b[11] + a[11],
	];
}

/** World pose of an instance body: instance placement, then the body's own placement. */
export function composePlacements(outer, inner) {
	if (isIdentityPlacement(outer)) {
		return {
			x: inner?.x || 0,
			y: inner?.y || 0,
			z: inner?.z || 0,
			rx: inner?.rx || 0,
			ry: inner?.ry || 0,
			rz: inner?.rz || 0,
		};
	}
	if (isIdentityPlacement(inner)) {
		return {
			x: outer?.x || 0,
			y: outer?.y || 0,
			z: outer?.z || 0,
			rx: outer?.rx || 0,
			ry: outer?.ry || 0,
			rz: outer?.rz || 0,
		};
	}
	return matrixToPlacement(multiplyPlacementMatrix(placementMatrix(outer), placementMatrix(inner)));
}

function matrixToPlacement(matrix) {
	const x = matrix[3];
	const y = matrix[7];
	const z = matrix[11];
	const sy = -matrix[8];
	const cy = Math.sqrt(Math.max(0, matrix[0] * matrix[0] + matrix[4] * matrix[4]));
	let rx;
	let ry;
	let rz;
	if (cy > 1e-8) {
		rx = Math.atan2(matrix[9], matrix[10]);
		ry = Math.atan2(sy, cy);
		rz = Math.atan2(matrix[4], matrix[0]);
	} else {
		rx = Math.atan2(-matrix[6], matrix[5]);
		ry = Math.atan2(sy, cy);
		rz = 0;
	}
	return {
		x,
		y,
		z,
		rx: (rx * 180) / Math.PI,
		ry: (ry * 180) / Math.PI,
		rz: (rz * 180) / Math.PI,
	};
}

/** Inverse of a row-major 3×4 placement matrix. */
export function invertPlacementMatrix(matrix) {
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

/** The pose `other` lands on after `before` moves to `after`. */
export function carryPlacement(before, after, other) {
	const delta = multiplyPlacementMatrix(placementMatrix(after), invertPlacementMatrix(placementMatrix(before)));
	return matrixToPlacement(multiplyPlacementMatrix(delta, placementMatrix(other)));
}

/** Pose of `rest` after a turn of `degrees` about `axis` through `pivot`. */
export function hingePlacement(rest, pivot, axis, degrees) {
	const turn = axisRotation(axis, degrees);
	const origin = { x: pivot?.x || 0, y: pivot?.y || 0, z: pivot?.z || 0, rx: 0, ry: 0, rz: 0 };
	const back = { x: -origin.x, y: -origin.y, z: -origin.z, rx: 0, ry: 0, rz: 0 };
	const spun = multiplyPlacementMatrix(
		placementMatrix(origin),
		multiplyPlacementMatrix(turn, multiplyPlacementMatrix(placementMatrix(back), placementMatrix(rest))),
	);
	return matrixToPlacement(spun);
}

function axisRotation(axis, degrees) {
	const radians = (degrees * Math.PI) / 180;
	const c = Math.cos(radians);
	const s = Math.sin(radians);
	if (axis === 'x') return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0];
	if (axis === 'y') return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0];
	return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0];
}

/** Other parts held to `start` by a rigid joint, not including `start`. A hinge does not lock the two parts. */
export function fastenedIds(joints, start) {
	const seen = new Set([start]);
	const queue = [start];
	while (queue.length) {
		const id = queue.pop();
		for (const joint of joints || []) {
			if (joint.hinge) continue;
			const other = joint.a === id ? joint.b : joint.b === id ? joint.a : '';
			if (!other || seen.has(other)) continue;
			seen.add(other);
			queue.push(other);
		}
	}
	seen.delete(start);
	return [...seen];
}
