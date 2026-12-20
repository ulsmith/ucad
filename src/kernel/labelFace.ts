
import { arcPath, uniformArc } from '@/kernel/arcBend';

export function sampleGroup(positions, indices, start, count) {
	let bestArea = 0;
	let point = null;
	let normal = null;
	for (let index = start; index + 2 < start + count; index += 3) {
		const a = vertex(positions, indices[index]);
		const b = vertex(positions, indices[index + 1]);
		const c = vertex(positions, indices[index + 2]);
		const ux = b.x - a.x;
		const uy = b.y - a.y;
		const uz = b.z - a.z;
		const vx = c.x - a.x;
		const vy = c.y - a.y;
		const vz = c.z - a.z;
		const nx = uy * vz - uz * vy;
		const ny = uz * vx - ux * vz;
		const nz = ux * vy - uy * vx;
		const area = Math.hypot(nx, ny, nz);
		if (area <= bestArea) continue;
		bestArea = area;
		point = { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3, z: (a.z + b.z + c.z) / 3 };
		normal = { x: nx / area, y: ny / area, z: nz / area };
	}
	if (!point || !normal) return null;
	let deviation = 0;
	const seen = new Set();
	for (let index = start; index < start + count; index++) {
		const vertexIndex = indices[index];
		if (seen.has(vertexIndex)) continue;
		seen.add(vertexIndex);
		const dx = positions[vertexIndex * 3] - point.x;
		const dy = positions[vertexIndex * 3 + 1] - point.y;
		const dz = positions[vertexIndex * 3 + 2] - point.z;
		deviation = Math.max(deviation, Math.abs(dx * normal.x + dy * normal.y + dz * normal.z));
	}
	return {
		type: deviation < 0.25 ? 'PLANE' : 'CURVED',
		x: point.x,
		y: point.y,
		z: point.z,
		nx: normal.x,
		ny: normal.y,
		nz: normal.z,
	};
}

function vertex(positions, index) {
	return { x: positions[index * 3], y: positions[index * 3 + 1], z: positions[index * 3 + 2] };
}

export function planarIslands(positions, indices, start, count) {
	const triangles = [];
	for (let index = start; index + 2 < start + count; index += 3) triangles.push(index);
	if (triangles.length <= 1) return [triangles];
	const planes = triangles.map((index) => trianglePlane(positions, indices, index));
	const parent = triangles.map((_, ordinal) => ordinal);
	const find = (ordinal) => {
		let cursor = ordinal;
		while (parent[cursor] !== cursor) {
			parent[cursor] = parent[parent[cursor]];
			cursor = parent[cursor];
		}
		return cursor;
	};
	const unite = (left, right) => {
		const a = find(left);
		const b = find(right);
		if (a !== b) parent[b] = a;
	};
	const edges = new Map();
	triangles.forEach((index, ordinal) => {
		if (!planes[ordinal]) return;
		const a = indices[index];
		const b = indices[index + 1];
		const c = indices[index + 2];
		for (const pair of [[a, b], [b, c], [c, a]]) {
			const key = pair[0] < pair[1] ? `${pair[0]},${pair[1]}` : `${pair[1]},${pair[0]}`;
			const list = edges.get(key);
			if (list) list.push(ordinal);
			else edges.set(key, [ordinal]);
		}
	});
	for (const list of edges.values()) {
		for (let index = 1; index < list.length; index++) {
			if (coplanar(planes[list[0]], planes[list[index]])) unite(list[0], list[index]);
		}
	}
	const islands = new Map();
	triangles.forEach((index, ordinal) => {
		const root = find(ordinal);
		const list = islands.get(root) || [];
		list.push(index);
		islands.set(root, list);
	});
	return [...islands.values()];
}

function trianglePlane(positions, indices, index) {
	const a = vertex(positions, indices[index]);
	const b = vertex(positions, indices[index + 1]);
	const c = vertex(positions, indices[index + 2]);
	const ux = b.x - a.x;
	const uy = b.y - a.y;
	const uz = b.z - a.z;
	const vx = c.x - a.x;
	const vy = c.y - a.y;
	const vz = c.z - a.z;
	const nx = uy * vz - uz * vy;
	const ny = uz * vx - ux * vz;
	const nz = ux * vy - uy * vx;
	const area = Math.hypot(nx, ny, nz);
	if (area < 1e-8) return null;
	return { nx: nx / area, ny: ny / area, nz: nz / area, offset: (nx * a.x + ny * a.y + nz * a.z) / area };
}

function coplanar(left, right) {
	if (!left || !right) return false;
	const dot = left.nx * right.nx + left.ny * right.ny + left.nz * right.nz;
	if (dot >= 0.985) return Math.abs(left.offset - right.offset) < 0.35;
	if (dot <= -0.985) return Math.abs(left.offset + right.offset) < 0.35;
	return false;
}

export function labelFace(sample, catalog) {
	return (
		primitiveLabel(sample, catalog) ||
		endLabel(sample, catalog) ||
		startLabel(sample, catalog) ||
		sideLabel(sample, catalog) ||
		chamferLabel(sample, catalog) ||
		wallLabel(sample, catalog) ||
		filletLabel(sample, catalog) ||
		revolveLabel(sample, catalog) ||
		sweepLabel(sample, catalog) ||
		loftLabel(sample, catalog) ||
		''
	);
}

function primitiveLabel(sample, catalog) {
	const items = catalog.primitives || [];
	for (let index = items.length - 1; index >= 0; index--) {
		const name = matchPrimitive(sample, items[index]);
		if (name) return name;
	}
	return '';
}

function matchPrimitive(sample, item) {
	const x = sample.x - (item.x || 0);
	const y = sample.y - (item.y || 0);
	const z = sample.z - (item.z || 0);
	if (item.shape === 'cube') return cubeFace(sample, item, x, y, z);
	if (item.shape === 'cylinder' || item.shape === 'tube') return roundFace(sample, item, x, y, z);
	if (item.shape === 'cone') return coneFace(sample, item, x, y, z);
	if (item.shape === 'sphere') return radialBody(item, x, y, z - (item.radius ?? 12));
	if (item.shape === 'torus') return ringBody(item, x, y, z);
	if (item.shape === 'prism' || item.shape === 'pyramid') return prismFace(sample, item, x, y, z);
	if (item.shape === 'thread') return threadFace(sample, item, x, y, z);
	return '';
}

function threadFace(sample, item, x, y, z) {
	const radius = item.radius ?? 5;
	const height = item.height ?? 20;
	if (z < -1.2 || z > height + 1.2 || Math.hypot(x, y) > radius + 1.5) return '';
	if (sample.type === 'PLANE' && Math.abs(sample.nz) >= 0.82) {
		if (Math.abs(z - height) < 0.8) return `${item.name}.end`;
		if (z < 0.8) return `${item.name}.start`;
	}
	return `${item.name}.wall`;
}

function prismFace(sample, item, x, y, z) {
	const radius = item.radius ?? 12;
	const height = item.height ?? 20;
	if (z < -0.6 || z > height + 0.6 || Math.hypot(x, y) > radius + 1.2) return '';
	if (sample.type === 'PLANE' && Math.abs(sample.nz) >= 0.82) {
		if (Math.abs(z - height) < 0.5) return `${item.name}.end`;
		if (z < 0.6) return `${item.name}.start`;
	}
	return `${item.name}.side`;
}

function cubeFace(sample, item, x, y, z) {
	const width = item.width ?? 20;
	const depth = item.depth ?? 20;
	const height = item.height ?? 20;
	const insideX = x >= -0.8 && x <= width + 0.8;
	const insideY = y >= -0.8 && y <= depth + 0.8;
	const insideZ = z >= -0.6 && z <= height + 0.6;
	if (!insideX || !insideY || !insideZ) return '';
	const onX = x <= 0.8 || Math.abs(x - width) <= 0.8;
	const onY = y <= 0.8 || Math.abs(y - depth) <= 0.8;
	const onTop = Math.abs(z - height) <= 0.6;
	const onBottom = z <= 0.6;
	if (sample.type === 'PLANE' && Math.abs(sample.nz) >= 0.82 && (onTop || onBottom)) {
		if (onTop) return `${item.name}.end`;
		return `${item.name}.start`;
	}
	if (onX || onY) return `${item.name}.side`;
	return '';
}

function roundFace(sample, item, x, y, z) {
	const radius = item.radius ?? 10;
	const radiusY = item.oval ? (item.radiusY ?? radius) : radius;
	const height = item.height ?? 20;
	const radial = ellipseReach(x, y, radius, radiusY);
	if (z < -0.6 || z > height + 0.6 || radial > radius + 1.2) return '';
	if (sample.type === 'PLANE' && Math.abs(sample.nz) >= 0.82) {
		if (Math.abs(z - height) < 0.5) return `${item.name}.end`;
		if (z < 0.6) return `${item.name}.start`;
	}
	const inner = item.inner ?? 8;
	const innerY = item.oval ? (item.innerY ?? inner) : inner;
	if (item.shape === 'tube' && Math.abs(ellipseReach(x, y, inner, innerY) - inner) + 0.35 < Math.abs(radial - radius)) return `${item.name}.inner`;
	return `${item.name}.wall`;
}

function coneFace(sample, item, x, y, z) {
	const height = item.height ?? 20;
	const bottom = item.radius ?? 12;
	const top = item.inner ?? 0;
	const bottomY = item.oval ? (item.radiusY ?? bottom) : bottom;
	const topY = item.oval ? (item.innerY ?? top) : top;
	if (z < -0.6 || z > height + 0.8) return '';
	const along = height > 0 ? Math.min(1, Math.max(0, z / height)) : 0;
	const radius = bottom + (top - bottom) * along;
	const radiusY = bottomY + (topY - bottomY) * along;
	if (ellipseReach(x, y, Math.max(radius, 0.4), Math.max(radiusY, 0.4)) > Math.max(radius, 0) + 2) return '';
	if (sample.type === 'PLANE' && Math.abs(sample.nz) >= 0.7) {
		if (z < 0.7) return `${item.name}.start`;
		if (z > height - 1.2) return `${item.name}.end`;
	}
	return `${item.name}.wall`;
}

function radialBody(item, x, y, z) {
	const radius = item.radius ?? 12;
	const radiusY = item.oval ? (item.radiusY ?? radius) : radius;
	const reach = Math.hypot(x / radius, y / radiusY, z / radius);
	return Math.abs(reach - 1) * Math.min(radius, radiusY) > 1.6 ? '' : `${item.name}.body`;
}

/** Distance from the axis, scaled so an ellipse reads like its X radius. */
function ellipseReach(x, y, radiusX, radiusY) {
	const rx = radiusX || 1;
	const ry = radiusY || rx;
	return Math.hypot(x, y * rx / ry);
}

function ringBody(item, x, y, z) {
	const major = item.radius ?? 16;
	const tube = item.inner ?? 5;
	const ring = Math.hypot(Math.hypot(x, y) - major, z - tube);
	return ring > tube + 1.5 ? '' : `${item.name}.body`;
}

function endLabel(sample, catalog) {
	if (sample.type !== 'PLANE' || Math.abs(sample.nz) < 0.82) return '';
	let best = '';
	let bestDz = 0.55;
	for (const extrude of catalog.extrudes) {
		const dz = Math.abs(sample.z - (extrude.base || 0) - extrude.height);
		if (dz > bestDz) continue;
		if (!pointInLoop(sample.x, sample.y, extrude.loop)) continue;
		bestDz = dz;
		best = `${extrude.name}.end`;
	}
	return best;
}

function startLabel(sample, catalog) {
	if (sample.type !== 'PLANE' || Math.abs(sample.nz) < 0.82) return '';
	let best = '';
	let bestArea = -1;
	for (const extrude of catalog.extrudes) {
		if (Math.abs(sample.z - (extrude.base || 0)) > 0.6) continue;
		if (!pointInLoop(sample.x, sample.y, extrude.loop)) continue;
		const area = loopArea(extrude.loop);
		if (area > bestArea) {
			bestArea = area;
			best = `${extrude.name}.start`;
		}
	}
	return best;
}

function sideLabel(sample, catalog) {
	let best = '';
	let bestDist = Infinity;
	for (const extrude of catalog.extrudes || []) {
		const allowance = 1.25 + (extrude.inset || 0);
		if (Math.abs(sample.nz) > (extrude.inset ? 0.8 : 0.35)) continue;
		const z = sample.z - (extrude.base || 0);
		if (z < -0.4 || z > extrude.height + 0.4) continue;
		const dist = loopDistance(sample.x, sample.y, extrude.loop);
		if (dist < allowance && dist < bestDist) {
			bestDist = dist;
			best = `${extrude.name}.side`;
		}
	}
	return best;
}

function chamferLabel(sample, catalog) {
	if (sample.type !== 'PLANE' || Math.abs(sample.nz) < 0.35 || Math.abs(sample.nz) > 0.95) return '';
	for (const chamfer of catalog.chamfers) {
		if (sample.z > chamfer.atZ + 0.35) continue;
		if (sample.z < chamfer.atZ - chamfer.distance - 0.5) continue;
		for (const extrude of catalog.extrudes) {
			if (Math.abs(extrude.height - chamfer.atZ) > 0.4) continue;
			if (loopDistance(sample.x, sample.y, extrude.loop) <= chamfer.distance + 1.2) return `${extrude.name}.crest`;
		}
	}
	return '';
}

function wallLabel(sample, catalog) {
	if (Math.abs(sample.nz) > 0.55) return '';
	let best = '';
	let bestError = 0.8;
	for (const circle of catalog.circles) {
		const radial = Math.hypot(sample.x - circle.x, sample.y - circle.y);
		const error = Math.abs(radial - circle.radius);
		if (error < bestError) {
			bestError = error;
			best = `${circle.owner}.wall`;
		}
	}
	return best;
}

function filletLabel(sample, catalog) {
	if (!catalog.fillets.length) return '';
	let best = '';
	let bestScore = 2.4;
	for (const fillet of catalog.fillets) {
		for (const circle of catalog.circles) {
			const radial = Math.hypot(sample.x - circle.x, sample.y - circle.y);
			if (radial < circle.radius - 0.35) continue;
			if (radial > circle.radius + fillet.radius + 1.2) continue;
			if (sample.z > fillet.atZ + 0.45) continue;
			if (sample.z < fillet.atZ - fillet.radius - 1.2) continue;
			const score = Math.abs(radial - (circle.radius + fillet.radius * 0.4)) + Math.abs(sample.z - (fillet.atZ - fillet.radius * 0.4));
			if (score < bestScore) {
				bestScore = score;
				best = `${circle.owner}.rim`;
			}
		}
	}
	return best;
}

function revolveLabel(sample, catalog) {
	for (const revolve of catalog.revolves) {
		const radial = Math.hypot(sample.x, sample.y);
		if (radial < revolve.minR - 0.8 || radial > revolve.maxR + 1.2) continue;
		if (sample.z < revolve.minZ - 0.8 || sample.z > revolve.maxZ + 0.8) continue;
		return revolve.name;
	}
	return '';
}

function sweepLabel(sample, catalog) {
	for (const sweep of catalog.sweeps || []) {
		if (sweep.frame) {
			const local = frameLocal(sample, sweep.frame);
			const off = Math.hypot(pathDistance(local.x, local.y, sweep.path), local.z);
			if (off <= (sweep.radius || 0) + 1.6) return sweep.name;
			continue;
		}
		if (Math.abs(sample.y) > sweep.radius + 1.5) continue;
		if (pathDistance(sample.x, sample.z, sweep.path) <= sweep.radius + 1.6) return sweep.name;
	}
	return '';
}

function frameLocal(sample, frame) {
	const origin = frame.origin || [0, 0, 0];
	const ox = sample.x - origin[0];
	const oy = sample.y - origin[1];
	const oz = sample.z - origin[2];
	const dot = (axis) => ox * (axis?.[0] || 0) + oy * (axis?.[1] || 0) + oz * (axis?.[2] || 0);
	return { x: dot(frame.x || [1, 0, 0]), y: dot(frame.y || [0, 1, 0]), z: dot(frame.normal || [0, 0, 1]) };
}

export function loftBounds(bottom, top, frames, height) {
	const lowFrame = frames?.[0] || { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] };
	const highFrame = frames?.[1] || { origin: [0, 0, Number(height) || 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] };
	return { low: profileBox(bottom, lowFrame), high: profileBox(top, highFrame) };
}

function profileBox(loop, frame) {
	const box = { minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity };
	for (const point of loopOutline(loop || [])) growBox(box, framePoint(frame, point));
	if (Number.isFinite(box.minX)) return box;
	return { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
}

function framePoint(frame, point) {
	const origin = frame?.origin || [0, 0, 0];
	const x = frame?.x || [1, 0, 0];
	const y = frame?.y || [0, 1, 0];
	return {
		x: origin[0] + x[0] * point.x + y[0] * point.y,
		y: origin[1] + x[1] * point.x + y[1] * point.y,
		z: origin[2] + x[2] * point.x + y[2] * point.y,
	};
}

function growBox(box, point) {
	box.minX = Math.min(box.minX, point.x);
	box.minY = Math.min(box.minY, point.y);
	box.minZ = Math.min(box.minZ, point.z);
	box.maxX = Math.max(box.maxX, point.x);
	box.maxY = Math.max(box.maxY, point.y);
	box.maxZ = Math.max(box.maxZ, point.z);
}

function loftLabel(sample, catalog) {
	for (const loft of catalog.lofts || []) {
		if (!loft.low || !loft.high) continue;
		const from = boxCenter(loft.low);
		const to = boxCenter(loft.high);
		const axisX = to.x - from.x;
		const axisY = to.y - from.y;
		const axisZ = to.z - from.z;
		const length = axisX * axisX + axisY * axisY + axisZ * axisZ;
		let along = 0;
		if (length > 0.01) {
			along = ((sample.x - from.x) * axisX + (sample.y - from.y) * axisY + (sample.z - from.z) * axisZ) / length;
			if (along < -0.08 || along > 1.08) continue;
			along = Math.min(1, Math.max(0, along));
		}
		const pad = 1.5;
		if (sample.x < lerp(loft.low.minX, loft.high.minX, along) - pad || sample.x > lerp(loft.low.maxX, loft.high.maxX, along) + pad) continue;
		if (sample.y < lerp(loft.low.minY, loft.high.minY, along) - pad || sample.y > lerp(loft.low.maxY, loft.high.maxY, along) + pad) continue;
		if (sample.z < lerp(loft.low.minZ, loft.high.minZ, along) - pad || sample.z > lerp(loft.low.maxZ, loft.high.maxZ, along) + pad) continue;
		return loft.name;
	}
	return '';
}

function boxCenter(box) {
	return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2, z: (box.minZ + box.maxZ) / 2 };
}

function lerp(start, end, along) {
	return start + (end - start) * along;
}

function pathDistance(x, z, path) {
	let best = Infinity;
	for (let index = 1; index < path.length; index++) {
		const start = path[index - 1];
		const end = path[index];
		if (!end.sagitta) {
			best = Math.min(best, segmentDistance(x, z, start, end));
			continue;
		}
		if (!uniformArc(end.bias)) {
			best = Math.min(best, sampledDistance(x, z, arcPath(start, end, end.sagitta, 24, end.bias)));
			continue;
		}
		const dx = end.x - start.x;
		const dy = end.y - start.y;
		const span = Math.hypot(dx, dy) || 1;
		const mid = {
			x: (start.x + end.x) / 2 + (-dy / span) * end.sagitta,
			y: (start.y + end.y) / 2 + (dx / span) * end.sagitta,
		};
		let previous = start;
		for (let step = 1; step <= 24; step++) {
			const t = step / 24;
			const u = 1 - t;
			const point = { x: u * u * start.x + 2 * u * t * mid.x + t * t * end.x, y: u * u * start.y + 2 * u * t * mid.y + t * t * end.y };
			best = Math.min(best, segmentDistance(x, z, previous, point));
			previous = point;
		}
	}
	return best;
}

function pointInLoop(x, y, loop) {
	const outline = loopOutline(loop);
	let inside = false;
	for (let index = 0, previous = outline.length - 1; index < outline.length; previous = index++) {
		const current = outline[index];
		const prior = outline[previous];
		const crosses = current.y > y !== prior.y > y;
		if (!crosses) continue;
		const atX = ((prior.x - current.x) * (y - current.y)) / (prior.y - current.y) + current.x;
		if (x < atX) inside = !inside;
	}
	return inside;
}

function loopOutline(loop) {
	const points = [];
	for (let index = 0; index < loop.length; index++) {
		const start = loop[index];
		const end = loop[(index + 1) % loop.length];
		pushOutline(points, start);
		if (end.sagitta && !uniformArc(end.bias)) {
			const samples = arcPath(start, end, end.sagitta, 24, end.bias);
			for (let step = 1; step < samples.length - 1; step++) pushOutline(points, samples[step]);
			continue;
		}
		const arc = end.sagitta ? arcOf(start, end, end.sagitta) : null;
		if (!arc) continue;
		for (let step = 1; step < 24; step++) {
			const angle = arc.start + (arc.span * step) / 24;
			pushOutline(points, { x: arc.centre.x + Math.cos(angle) * arc.radius, y: arc.centre.y + Math.sin(angle) * arc.radius });
		}
	}
	return points;
}

function pushOutline(points, point) {
	const last = points[points.length - 1];
	if (last && Math.abs(last.x - point.x) < 1e-6 && Math.abs(last.y - point.y) < 1e-6) return;
	points.push(point);
}

function loopArea(loop) {
	let area = 0;
	for (let index = 0; index < loop.length; index++) {
		const current = loop[index];
		const next = loop[(index + 1) % loop.length];
		area += current.x * next.y - next.x * current.y;
	}
	return Math.abs(area) / 2;
}

function loopDistance(x, y, loop) {
	let best = Infinity;
	for (let index = 0; index < loop.length; index++) {
		const start = loop[index];
		const end = loop[(index + 1) % loop.length];
		if (end.sagitta && !uniformArc(end.bias)) {
			best = Math.min(best, sampledDistance(x, y, arcPath(start, end, end.sagitta, 24, end.bias)));
			continue;
		}
		const arc = end.sagitta ? arcOf(start, end, end.sagitta) : null;
		best = Math.min(best, arc ? arcDistance(x, y, arc) : segmentDistance(x, y, start, end));
	}
	return best;
}

function arcOf(start, end, sagitta) {
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const span = Math.hypot(dx, dy);
	if (span < 1e-6 || Math.abs(sagitta) < 1e-6) return null;
	const half = span / 2;
	const radius = (half * half + sagitta * sagitta) / (2 * Math.abs(sagitta));
	const nx = -dy / span;
	const ny = dx / span;
	const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
	const reach = Math.sign(sagitta) * (Math.abs(sagitta) - radius);
	const centre = { x: mid.x + nx * reach, y: mid.y + ny * reach };
	const apex = { x: mid.x + nx * sagitta, y: mid.y + ny * sagitta };
	const wrap = (value) => ((value % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
	const origin = Math.atan2(start.y - centre.y, start.x - centre.x);
	const sweep = wrap(Math.atan2(end.y - centre.y, end.x - centre.x) - origin);
	const through = wrap(Math.atan2(apex.y - centre.y, apex.x - centre.x) - origin);
	return { centre, radius, start: origin, span: through <= sweep + 1e-9 ? sweep : sweep - Math.PI * 2 };
}

function arcDistance(x, y, arc) {
	const dx = x - arc.centre.x;
	const dy = y - arc.centre.y;
	const radial = Math.hypot(dx, dy);
	const nearest = radial < 1e-9
		? { x: arc.centre.x + Math.cos(arc.start + arc.span / 2) * arc.radius, y: arc.centre.y + Math.sin(arc.start + arc.span / 2) * arc.radius }
		: { x: arc.centre.x + (dx / radial) * arc.radius, y: arc.centre.y + (dy / radial) * arc.radius };
	if (onArc(nearest, arc)) return Math.abs(radial - arc.radius);
	const ends = [0, 1].map((end) => {
		const angle = arc.start + arc.span * end;
		return Math.hypot(x - (arc.centre.x + Math.cos(angle) * arc.radius), y - (arc.centre.y + Math.sin(angle) * arc.radius));
	});
	return Math.min(...ends);
}

function onArc(point, arc) {
	const wrap = (value) => ((value % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
	const at = wrap(Math.atan2(point.y - arc.centre.y, point.x - arc.centre.x) - arc.start);
	if (arc.span >= 0) return at <= arc.span + 1e-6 || at >= Math.PI * 2 - 1e-6;
	const back = at === 0 ? 0 : at - Math.PI * 2;
	return back >= arc.span - 1e-6;
}

function sampledDistance(x, y, samples) {
	let best = Infinity;
	for (let index = 1; index < samples.length; index++) best = Math.min(best, segmentDistance(x, y, samples[index - 1], samples[index]));
	return best;
}

function segmentDistance(x, y, start, end) {
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const length = dx * dx + dy * dy || 1;
	const t = Math.max(0, Math.min(1, ((x - start.x) * dx + (y - start.y) * dy) / length));
	return Math.hypot(x - (start.x + dx * t), y - (start.y + dy * t));
}
