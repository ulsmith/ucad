/** Half up, four decimal places. 84.99999999999999 becomes 85. */
export function roundMeasure(value) {
	const number = Number(value);
	if (!Number.isFinite(number)) return number;
	return Number(number.toFixed(4));
}

/** At most four decimal places, without trailing zeros. */
export function formatMeasure(value) {
	const number = roundMeasure(value);
	if (!Number.isFinite(number)) return '';
	return String(number);
}

function place(point) {
	return { x: roundMeasure(point.x), y: roundMeasure(point.y), z: roundMeasure(point.z) };
}

function span(a, b) {
	return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function unit(normal) {
	const length = Math.hypot(normal?.[0] || 0, normal?.[1] || 0, normal?.[2] || 0);
	if (length < 1e-9) return null;
	return { x: normal[0] / length, y: normal[1] / length, z: normal[2] / length };
}

function dot(a, b) {
	return a.x * b.x + a.y * b.y + a.z * b.z;
}

/** The straight distance. A line already close to an axis locks to that axis. */
function straightReading(a, b) {
	const snapped = axisSnap(a, b, 1.5);
	const from = place(a);
	const to = snapped?.axis ? place(snapped) : place(b);
	const across = axisWord(from, to);
	return { text: `${formatMeasure(span(from, to))} mm${across ? ` ${across}` : ''}`, from, to };
}

/** True when the line between two points already runs with the normal, so the perpendicular gap is the measurement. */
function nearNormal(normal, from, to) {
	const gap = dot(normal, { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z });
	const lateral = Math.hypot(to.x - from.x - normal.x * gap, to.y - from.y - normal.y * gap, to.z - from.z - normal.z * gap);
	const cone = Math.abs(gap) * Math.tan((6 * Math.PI) / 180);
	return { gap, close: lateral <= Math.max(0.2, cone) };
}

/** Parallel faces report their gap when the clicks line up with the normal, and the angle sits beside a free distance when they do not. Anything else is the straight line, locked to an axis only when it is already close. */
export function describeMeasure(a, b) {
	const faceA = a?.kind === 'face' ? unit(a.normal) : null;
	const faceB = b?.kind === 'face' ? unit(b.normal) : null;
	if (faceA && faceB) {
		const aligned = Math.abs(Math.abs(dot(faceA, faceB)) - 1) < 1e-3;
		if (aligned) {
			const approach = nearNormal(faceA, a, b);
			if (approach.close) {
				return {
					text: `${formatMeasure(Math.abs(approach.gap))} mm face to face`,
					from: place(a),
					to: place({ x: a.x + faceA.x * approach.gap, y: a.y + faceA.y * approach.gap, z: a.z + faceA.z * approach.gap }),
				};
			}
		} else {
			const angle = Math.acos(Math.max(0, Math.min(1, Math.abs(dot(faceA, faceB))))) * (180 / Math.PI);
			const straight = straightReading(a, b);
			return { ...straight, text: `${straight.text}, ${formatMeasure(angle)}° between faces` };
		}
	}
	const face = faceA ? { normal: faceA, at: a, point: b } : faceB ? { normal: faceB, at: b, point: a } : null;
	if (face) {
		const approach = nearNormal(face.normal, face.at, face.point);
		if (approach.close) {
			return {
				text: `${formatMeasure(Math.abs(approach.gap))} mm to face`,
				from: place(face.point),
				to: place({
					x: face.point.x - face.normal.x * approach.gap,
					y: face.point.y - face.normal.y * approach.gap,
					z: face.point.z - face.normal.z * approach.gap,
				}),
			};
		}
	}
	return straightReading(a, b);
}

/** Pulls a point onto the vertical or horizontal through the first point when the line is already within a few degrees of that axis. A wide reach cannot turn a diagonal into a right angle. */
export function axisSnap(origin, point, reach) {
	if (!origin || !point) return null;
	const dx = point.x - origin.x;
	const dy = point.y - origin.y;
	const dz = point.z - origin.z;
	const ax = Math.abs(dx);
	const ay = Math.abs(dy);
	const az = Math.abs(dz);
	let axis = 'z';
	let dominant = az;
	if (ax > dominant) {
		axis = 'x';
		dominant = ax;
	}
	if (ay > dominant) {
		axis = 'y';
		dominant = ay;
	}
	if (dominant < 1e-6) return { x: point.x, y: point.y, z: point.z, axis: '' };
	const off = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - dominant * dominant));
	const cone = dominant * Math.tan((6 * Math.PI) / 180);
	const slack = Math.min(0.2, Math.max(0, Number(reach) || 0));
	if (off > Math.max(slack, cone)) return { x: point.x, y: point.y, z: point.z, axis: '' };
	if (axis === 'x') return { x: point.x, y: origin.y, z: origin.z, axis };
	if (axis === 'y') return { x: origin.x, y: point.y, z: origin.z, axis };
	return { x: origin.x, y: origin.y, z: point.z, axis };
}

function axisWord(a, b) {
	const dx = Math.abs(a.x - b.x);
	const dy = Math.abs(a.y - b.y);
	const dz = Math.abs(a.z - b.z);
	const flat = 1e-4;
	if (dz > flat && dx <= flat && dy <= flat) return 'vertical';
	if (dz <= flat && ((dx > flat && dy <= flat) || (dy > flat && dx <= flat))) return 'horizontal';
	return '';
}
