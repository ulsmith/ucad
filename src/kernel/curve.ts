/**
 * A curve passes through every handle.
 * Two handles are a straight line. A handle added on that line stays on it until it is dragged,
 * and dragging a handle bends the curve through that spot.
 * Ends beyond the first and last handle are the ends reflected, so a straight run stays straight.
 */

function reflect(a, b) {
	return { x: a.x + (a.x - b.x), y: a.y + (a.y - b.y) };
}

function catmull(p0, p1, p2, p3, t) {
	const t2 = t * t;
	const t3 = t2 * t;
	return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

/** Point on the span that starts at handles[span], t from 0 at that handle to 1 at the next. */
export function curveAt(points, span, t) {
	const count = points.length;
	const p0 = span > 0 ? points[span - 1] : reflect(points[0], points[1]);
	const p1 = points[span];
	const p2 = points[span + 1];
	const p3 = span + 2 < count ? points[span + 2] : reflect(points[count - 1], points[count - 2]);
	return { x: catmull(p0.x, p1.x, p2.x, p3.x, t), y: catmull(p0.y, p1.y, p2.y, p3.y, t) };
}

/** Samples through the handles. Each sample remembers which span it sits on. */
export function curveSamples(points, perSpan = 16) {
	if (!points || points.length < 2) return [];
	const steps = Math.max(1, perSpan);
	const samples = [];
	for (let span = 0; span < points.length - 1; span++) {
		for (let step = 0; step < steps; step++) samples.push({ ...curveAt(points, span, step / steps), span });
	}
	const last = points[points.length - 1];
	samples.push({ x: last.x, y: last.y, span: points.length - 2 });
	return samples;
}

export function curveLength(points) {
	const samples = curveSamples(points, 16);
	let length = 0;
	for (let index = 1; index < samples.length; index++) {
		length += Math.hypot(samples[index].x - samples[index - 1].x, samples[index].y - samples[index - 1].y);
	}
	return length;
}

/**
 * Closest place on the curve to a click.
 * `after` is the handle the new one should follow. `near` is how close that place is to a handle already there.
 */
export function closestOnCurve(points, x, y) {
	const samples = curveSamples(points, 24);
	if (samples.length < 2) return null;
	let best = null;
	let bestDistance = Infinity;
	for (let index = 0; index < samples.length - 1; index++) {
		const a = samples[index];
		const b = samples[index + 1];
		const dx = b.x - a.x;
		const dy = b.y - a.y;
		const span = dx * dx + dy * dy;
		const t = span < 1e-12 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / span));
		const px = a.x + dx * t;
		const py = a.y + dy * t;
		const distance = Math.hypot(x - px, y - py);
		if (distance < bestDistance) {
			bestDistance = distance;
			best = { x: px, y: py, after: a.span, distance };
		}
	}
	if (!best) return null;
	let near = Infinity;
	for (const point of points) near = Math.min(near, Math.hypot(point.x - best.x, point.y - best.y));
	return { ...best, near };
}
