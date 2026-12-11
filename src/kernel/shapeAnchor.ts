// Cornered solids grow from the front-left-bottom corner: +X right, +Y back, +Z up.
// Front is the minimum Y, matching the front plane (normal -Y).

export function cornerShift(radius, sides) {
	const count = Math.min(64, Math.max(3, Math.round(Number(sides)) || 6));
	const size = Number(radius) || 0;
	let bestX = 0;
	let bestY = 0;
	for (let index = 0; index < count; index += 1) {
		const x = Math.cos((2 * Math.PI * index) / count) * size;
		const y = Math.sin((2 * Math.PI * index) / count) * size;
		if (index === 0 || y < bestY - 1e-6 || (Math.abs(y - bestY) <= 1e-6 && x < bestX)) {
			bestX = x;
			bestY = y;
		}
	}
	return { x: bestX, y: bestY };
}

/** A regular polygon sits on the centre the radius is measured from. */
export function prismBounds(radius, sides) {
	const count = Math.min(64, Math.max(3, Math.round(Number(sides)) || 6));
	const size = Number(radius) || 0;
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (let index = 0; index < count; index += 1) {
		const x = Math.cos((2 * Math.PI * index) / count) * size;
		const y = Math.sin((2 * Math.PI * index) / count) * size;
		minX = Math.min(minX, x);
		minY = Math.min(minY, y);
		maxX = Math.max(maxX, x);
		maxY = Math.max(maxY, y);
	}
	return { minX, minY, maxX, maxY };
}
