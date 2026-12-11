import opentype from 'opentype.js';
import fontUrl from '@/assets/fonts/LiberationSans-Regular.ttf?url';

let font = null;
let loading = null;

/** Liberation Sans, parsed once, so sketch text can outline letters in the browser. */
export function prepareFont() {
	if (font) return Promise.resolve(font);
	if (!loading) {
		loading = fetch(fontUrl)
			.then((response) => response.arrayBuffer())
			.then((buffer) => {
				font = opentype.parse(buffer);
				return font;
			});
	}
	return loading;
}

void prepareFont();

/**
 * Closed loops for a line of text, in sketch millimetres. The anchor is the left end of the baseline.
 * A letter that wraps another loop comes back as an outer with holes, so an extrude keeps the counter.
 */
export function textLetters(letters, x, y, size) {
	if (!font) throw new Error('The text font is still loading');
	const path = font.getPath(String(letters || ''), 0, 0, size);
	const loops = [];
	let current = [];
	let cursor = null;
	const push = (point) => {
		const last = current[current.length - 1];
		if (!last || Math.hypot(point.x - last.x, point.y - last.y) > 0.02) current.push(point);
		cursor = point;
	};
	for (const command of path.commands) {
		if (command.type === 'M') {
			if (current.length >= 3) loops.push(current);
			current = [{ x: command.x, y: command.y }];
			cursor = current[0];
		} else if (command.type === 'L') {
			push({ x: command.x, y: command.y });
		} else if (command.type === 'Q' && cursor) {
			addCurve(current, cursor, [{ x: command.x1, y: command.y1 }], { x: command.x, y: command.y });
			cursor = { x: command.x, y: command.y };
		} else if (command.type === 'C' && cursor) {
			addCurve(current, cursor, [{ x: command.x1, y: command.y1 }, { x: command.x2, y: command.y2 }], { x: command.x, y: command.y });
			cursor = { x: command.x, y: command.y };
		} else if (command.type === 'Z') {
			if (current.length >= 3) loops.push(current);
			current = [];
			cursor = null;
		}
	}
	if (current.length >= 3) loops.push(current);
	const placed = loops
		.map((loop) => tidy(loop.map((point) => ({ x: x + point.x, y: y - point.y }))))
		.filter((loop) => loop && Math.abs(signedArea(loop)) > 0.05);
	return group(placed);
}

function addCurve(loop, start, controls, end) {
	const walk = (curve, depth) => {
		if (depth >= 6 || straight(curve)) {
			const last = curve[curve.length - 1];
			const prev = loop[loop.length - 1];
			if (!prev || Math.hypot(last.x - prev.x, last.y - prev.y) > 0.02) loop.push(last);
			return;
		}
		const [left, right] = split(curve);
		walk(left, depth + 1);
		walk(right, depth + 1);
	};
	walk([start, ...controls, end], 0);
}

function straight(curve) {
	const a = curve[0];
	const b = curve[curve.length - 1];
	const span = Math.hypot(b.x - a.x, b.y - a.y) || 1;
	for (let index = 1; index < curve.length - 1; index += 1) {
		const cross = Math.abs((curve[index].x - a.x) * (b.y - a.y) - (curve[index].y - a.y) * (b.x - a.x)) / span;
		if (cross > 0.15) return false;
	}
	return true;
}

function split(points) {
	const levels = [points.map((point) => ({ x: point.x, y: point.y }))];
	for (let size = points.length; size > 1; size -= 1) {
		const prev = levels[levels.length - 1];
		const next = [];
		for (let index = 0; index < prev.length - 1; index += 1) {
			next.push({ x: (prev[index].x + prev[index + 1].x) / 2, y: (prev[index].y + prev[index + 1].y) / 2 });
		}
		levels.push(next);
	}
	const left = levels.map((level) => level[0]);
	const right = [];
	for (let index = levels.length - 1; index >= 0; index -= 1) {
		const level = levels[index];
		right.push(level[level.length - 1]);
	}
	return [left, right];
}

function tidy(loop) {
	const next = [];
	for (const point of loop) {
		const spot = { x: Math.round(point.x * 100) / 100, y: Math.round(point.y * 100) / 100 };
		const last = next[next.length - 1];
		if (last && last.x === spot.x && last.y === spot.y) continue;
		next.push(spot);
	}
	if (next.length > 2) {
		const first = next[0];
		const end = next[next.length - 1];
		if (first.x === end.x && first.y === end.y) next.pop();
	}
	return next.length >= 3 ? next : null;
}

function signedArea(loop) {
	let sum = 0;
	for (let index = 0; index < loop.length; index += 1) {
		const a = loop[index];
		const b = loop[(index + 1) % loop.length];
		sum += a.x * b.y - b.x * a.y;
	}
	return sum / 2;
}

function centroid(loop) {
	let x = 0;
	let y = 0;
	for (const point of loop) {
		x += point.x;
		y += point.y;
	}
	return { x: x / loop.length, y: y / loop.length };
}

function contains(loop, point) {
	let inside = false;
	for (let index = 0, previous = loop.length - 1; index < loop.length; previous = index, index += 1) {
		const a = loop[previous];
		const b = loop[index];
		const crosses = (a.y > point.y) !== (b.y > point.y);
		if (!crosses) continue;
		const x = a.x + ((point.y - a.y) * (b.x - a.x)) / (b.y - a.y);
		if (point.x < x) inside = !inside;
	}
	return inside;
}

function group(loops) {
	const signed = loops.map((loop) => ({ loop, area: signedArea(loop), centre: centroid(loop) }));
	const holeOf = new Map();
	for (const inner of signed) {
		let best = null;
		for (const outer of signed) {
			if (outer === inner) continue;
			if (Math.abs(outer.area) <= Math.abs(inner.area)) continue;
			if (Math.sign(outer.area) === Math.sign(inner.area)) continue;
			if (!contains(outer.loop, inner.centre)) continue;
			if (!best || Math.abs(outer.area) < Math.abs(best.area)) best = outer;
		}
		if (best) {
			const holes = holeOf.get(best) || [];
			holes.push(inner.loop);
			holeOf.set(best, holes);
		}
	}
	return signed
		.filter((entry) => ![...holeOf.values()].some((holes) => holes.includes(entry.loop)))
		.map((entry) => ({ outer: entry.loop, holes: holeOf.get(entry) || [] }));
}
