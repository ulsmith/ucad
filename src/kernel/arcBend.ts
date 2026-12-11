/**
 * An arc runs from a start point to an end point and bulges off that chord.
 * Bias is how far the crown sits from the middle, in percent of the chord:
 * 0 is a uniform circular arc, negative pulls the crown toward the start, positive toward the end.
 * The drawing tool snaps bias back to 0 when the pointer is near the middle.
 */

const MIN_CROWN = 0.08;
const MAX_CROWN = 0.92;

/** Signed distance from the chord to a point, to the left of start toward end. */
export function sagittaOf(a, b, through) {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const span = Math.hypot(dx, dy) || 1;
	return (through.x - (a.x + b.x) / 2) * (-dy / span) + (through.y - (a.y + b.y) / 2) * (dx / span);
}

/** Bias percent kept on an arc. 0 is uniform. The crown stays just in from either end. */
export function storedBias(bias) {
	const number = Math.round((Number(bias) || 0) * 10) / 10;
	if (Math.abs(number) < 0.05) return 0;
	return Math.max(-84, Math.min(84, number));
}

export function uniformArc(bias) {
	return !storedBias(bias);
}

/** Where the crown sits along the chord, 0 at the start and 1 at the end. */
export function biasFraction(bias) {
	const percent = storedBias(bias);
	if (!percent) return 0.5;
	return 0.5 + percent / 200;
}

/**
 * Bias for a pointer while bending an arc. A free pointer near the middle of the chord
 * returns 0, so the arc stays the uniform circle. Further to one side it grows toward ±84.
 * A pointer locked to a point or an edge passes free as false and keeps its place on the chord.
 */
export function arcCrown(a, b, through, free = true) {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const span = Math.hypot(dx, dy) || 1;
	const along = ((through.x - a.x) * dx + (through.y - a.y) * dy) / (span * span);
	const fromMiddle = Math.abs(along - 0.5) * span;
	const reach = Math.min(span * 0.12, Math.max(span * 0.06, 2));
	if (free && along >= 0 && along <= 1 && fromMiddle <= reach) return 0;
	const clamped = Math.min(MAX_CROWN, Math.max(MIN_CROWN, along));
	return storedBias((clamped - 0.5) * 200);
}

/** The crown: the point on the arc farthest from the chord. */
export function arcApex(a, b, sagitta, bias = 0) {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const span = Math.hypot(dx, dy) || 1;
	const fraction = biasFraction(bias);
	return {
		x: a.x + dx * fraction + (-dy / span) * sagitta,
		y: a.y + dy * fraction + (dx / span) * sagitta,
	};
}

/** Control point of the quadratic whose peak is the biased crown. A uniform arc does not use this. */
export function arcControl(a, b, sagitta, bias) {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const span = Math.hypot(dx, dy) || 1;
	const fraction = biasFraction(bias);
	const along = (2 * fraction - 0.5) * span;
	const off = 2 * sagitta;
	return {
		x: a.x + (dx / span) * along + (-dy / span) * off,
		y: a.y + (dy / span) * along + (dx / span) * off,
	};
}

/** Points along the arc. Uniform arcs are circular. Biased arcs peak toward one end. */
export function arcPath(a, b, sagitta, steps = 32, bias = 0) {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const span = Math.hypot(dx, dy);
	if (span < 1e-6 || Math.abs(sagitta) < 1e-6) return [a, b];
	if (uniformArc(bias)) return circlePath(a, b, sagitta, steps);
	const control = arcControl(a, b, sagitta, bias);
	return Array.from({ length: steps + 1 }, (_, index) => {
		const t = index / steps;
		const u = 1 - t;
		return {
			x: u * u * a.x + 2 * u * t * control.x + t * t * b.x,
			y: u * u * a.y + 2 * u * t * control.y + t * t * b.y,
		};
	});
}

/** A loop point for the segment that arrives at `end`. Reversing the arc flips the bulge and the bias. */
export function loopArc(end, sagitta, bias = 0, forward = true) {
	const point: { x: number; y: number; sagitta: number; bias?: number } = { x: end.x, y: end.y, sagitta: forward ? sagitta : -sagitta };
	const sided = storedBias(forward ? bias : -(Number(bias) || 0));
	if (sided) point.bias = sided;
	return point;
}

function circlePath(a, b, sagitta, steps) {
	const arc = uniformArcCircle(a, b, sagitta);
	if (!arc) return [a, b];
	return Array.from({ length: steps + 1 }, (_, index) => {
		const angle = arc.start + (arc.sweep * index) / steps;
		return { x: arc.centre.x + Math.cos(angle) * arc.radius, y: arc.centre.y + Math.sin(angle) * arc.radius };
	});
}

const FULL = Math.PI * 2;

/**
 * A circular arc picked from its centre, the point that sets the radius, and a signed sweep in radians.
 * Positive runs counter-clockwise. The through point is the middle of that sweep, so more than half a turn
 * stores the long arc rather than the short one.
 */
export function centerArc(center, start, sweep) {
	const dx = start.x - center.x;
	const dy = start.y - center.y;
	const radius = Math.hypot(dx, dy);
	if (!(radius > 1e-6) || !Number.isFinite(sweep)) return null;
	if (Math.abs(sweep) < 1e-4 || Math.abs(Math.abs(sweep) - FULL) < 1e-3) return null;
	const origin = Math.atan2(dy, dx);
	const at = (turn) => ({
		x: center.x + Math.cos(origin + turn) * radius,
		y: center.y + Math.sin(origin + turn) * radius,
	});
	const end = at(sweep);
	if (Math.hypot(end.x - start.x, end.y - start.y) < 1e-6) return null;
	return { start: { x: start.x, y: start.y }, end, through: at(sweep / 2), radius };
}

/** Steps a sweep toward a new pointer angle, taking the short step, and stops just short of a full turn. */
export function advanceSweep(angle, sweep, next) {
	if (!Number.isFinite(angle) || !Number.isFinite(sweep) || !Number.isFinite(next)) return { angle, sweep };
	let delta = next - angle;
	while (delta > Math.PI) delta -= FULL;
	while (delta <= -Math.PI) delta += FULL;
	const limit = FULL - 0.02;
	const nextSweep = Math.max(-limit, Math.min(limit, sweep + delta));
	return { angle: wrapAngle(angle + (nextSweep - sweep)), sweep: nextSweep };
}

/** Where a circle crosses a segment, including a touch at an end. */
export function segmentCircleHits(center, radius, a, b) {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const fx = a.x - center.x;
	const fy = a.y - center.y;
	const aa = dx * dx + dy * dy;
	const hits = [];
	const push = (x, y) => {
		if (hits.some((hit) => Math.hypot(hit.x - x, hit.y - y) < 1e-6)) return;
		hits.push({ x, y });
	};
	if (aa < 1e-12) {
		if (Math.abs(Math.hypot(fx, fy) - radius) <= 1e-4) push(a.x, a.y);
		return hits;
	}
	const bb = 2 * (fx * dx + fy * dy);
	const cc = fx * fx + fy * fy - radius * radius;
	let disc = bb * bb - 4 * aa * cc;
	if (disc < -1e-8) return hits;
	if (disc < 0) disc = 0;
	const root = Math.sqrt(disc);
	for (const t of [(-bb - root) / (2 * aa), (-bb + root) / (2 * aa)]) {
		if (t < -1e-5 || t > 1 + 1e-5) continue;
		const clamped = Math.min(1, Math.max(0, t));
		push(a.x + dx * clamped, a.y + dy * clamped);
	}
	return hits;
}

/** Where two circles cross. One point when they touch, otherwise two. */
export function circleHits(center, radius, other, otherRadius) {
	const dx = other.x - center.x;
	const dy = other.y - center.y;
	const dist = Math.hypot(dx, dy);
	if (dist < 1e-8 || !(radius > 0) || !(otherRadius > 0)) return [];
	if (dist > radius + otherRadius + 1e-4) return [];
	if (dist < Math.abs(radius - otherRadius) - 1e-4) return [];
	const along = (radius * radius - otherRadius * otherRadius + dist * dist) / (2 * dist);
	const height = Math.sqrt(Math.max(0, radius * radius - along * along));
	const ux = dx / dist;
	const uy = dy / dist;
	const baseX = center.x + ux * along;
	const baseY = center.y + uy * along;
	if (height < 1e-6) return [{ x: baseX, y: baseY }];
	return [
		{ x: baseX - uy * height, y: baseY + ux * height },
		{ x: baseX + uy * height, y: baseY - ux * height },
	];
}

/** Centre and radius of a uniform arc. Null when the arc is flat. */
export function uniformCircle(a, b, sagitta) {
	const arc = uniformArcCircle(a, b, sagitta);
	if (!arc) return null;
	return { center: arc.centre, radius: arc.radius };
}

/** True when a point sits on the uniform arc, within `slack` millimetres. */
export function onUniformArc(a, b, sagitta, point, slack = 0.02) {
	const arc = uniformArcCircle(a, b, sagitta);
	if (!arc || !(arc.radius > 0)) return false;
	if (Math.abs(Math.hypot(point.x - arc.centre.x, point.y - arc.centre.y) - arc.radius) > slack) return false;
	const along = turn(Math.atan2(point.y - arc.centre.y, point.x - arc.centre.x) - arc.start);
	const eps = slack / arc.radius;
	if (arc.sweep >= 0) return along <= arc.sweep + eps || along >= FULL - eps;
	return along >= FULL + arc.sweep - eps || along <= eps;
}

function uniformArcCircle(a, b, sagitta) {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const span = Math.hypot(dx, dy);
	if (span < 1e-6 || Math.abs(sagitta) < 1e-6) return null;
	const half = span / 2;
	const radius = (half * half + sagitta * sagitta) / (2 * Math.abs(sagitta));
	const nx = -dy / span;
	const ny = dx / span;
	const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
	const reach = Math.sign(sagitta) * (Math.abs(sagitta) - radius);
	const centre = { x: mid.x + nx * reach, y: mid.y + ny * reach };
	const apex = { x: mid.x + nx * sagitta, y: mid.y + ny * sagitta };
	const start = Math.atan2(a.y - centre.y, a.x - centre.x);
	const sweep = turn(Math.atan2(b.y - centre.y, b.x - centre.x) - start);
	const toApex = turn(Math.atan2(apex.y - centre.y, apex.x - centre.x) - start);
	return { centre, radius, start, sweep: toApex <= sweep ? sweep : sweep - FULL };
}

function turn(value) {
	return ((value % FULL) + FULL) % FULL;
}

function wrapAngle(angle) {
	let next = angle;
	while (next > Math.PI) next -= FULL;
	while (next <= -Math.PI) next += FULL;
	return next;
}
