import * as THREE from 'three';
import { scratchMatrix, scratchPoint, scratchSphere, scratchWorld } from './view-scene';

export function raycastInstances(mesh, raycaster, hits) {
	const geometry = mesh.geometry;
	if (!geometry) return;
	if (!geometry.boundingSphere) geometry.computeBoundingSphere();
	const sphere = geometry.boundingSphere;
	if (!sphere) return;
	mesh.updateMatrixWorld(true);
	const probe = mesh.userData.probe || new THREE.Mesh(geometry, mesh.material);
	mesh.userData.probe = probe;
	probe.geometry = geometry;
	probe.material = mesh.material;
	for (let index = 0; index < mesh.count; index++) {
		mesh.getMatrixAt(index, scratchMatrix);
		if (scratchMatrix.getMaxScaleOnAxis() < 1e-6) continue;
		scratchWorld.multiplyMatrices(mesh.matrixWorld, scratchMatrix);
		scratchPoint.copy(sphere.center).applyMatrix4(scratchWorld);
		scratchSphere.center.copy(scratchPoint);
		scratchSphere.radius = sphere.radius * scratchWorld.getMaxScaleOnAxis();
		if (!raycaster.ray.intersectsSphere(scratchSphere)) continue;
		probe.matrixWorld.copy(scratchWorld);
		const before = hits.length;
		probe.raycast(raycaster, hits);
		for (let hit = before; hit < hits.length; hit++) {
			hits[hit].instanceId = index;
			hits[hit].object = mesh;
		}
	}
}

export const chainRevision = 4;

export function creaseChains(geometry, mesh) {
	const segments = edgeSegments(geometry);
	const owners = mesh ? edgeOwners(mesh) : null;
	if (!owners) return growChains(segments);
	const byPart = new Map();
	const loose = [];
	const seen = new Set();
	for (const segment of segments) {
		const parts = owners.get(edgeKey(segment.a, segment.b));
		if (!parts || !parts.size) {
			loose.push(segment);
			continue;
		}
		for (const part of parts) {
			const id = `${part}|${edgeKey(segment.a, segment.b)}`;
			if (seen.has(id)) continue;
			seen.add(id);
			const list = byPart.get(part) || [];
			list.push(segment);
			byPart.set(part, list);
		}
	}
	const chains = [];
	for (const [part, list] of byPart) {
		for (const chain of growChains(list)) {
			chain.part = part;
			chains.push(chain);
		}
	}
	for (const chain of growChains(loose)) chains.push(chain);
	return chains;
}

export function edgeSegments(geometry) {
	const edges = new THREE.EdgesGeometry(geometry, 20);
	const position = edges.getAttribute('position');
	const segments = [];
	if (position) {
		for (let index = 0; index < position.count; index += 2) {
			const a = [position.getX(index), position.getY(index), position.getZ(index)];
			const b = [position.getX(index + 1), position.getY(index + 1), position.getZ(index + 1)];
			const dir = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
			const length = Math.hypot(dir[0], dir[1], dir[2]);
			if (length < 1e-6) continue;
			segments.push({ a, b, dir: dir.map((value) => value / length), length });
		}
	}
	edges.dispose();
	return segments;
}

/** Which solid each mesh edge belongs to. A compound and the solid it sits on can share the same line, so one edge can name both. */
export function edgeOwners(mesh) {
	const owners = new Map();
	const positions = mesh.positions;
	const indices = mesh.indices;
	if (!positions?.length || !indices?.length) return owners;
	const groups = mesh.groups?.length ? mesh.groups : [{ id: '', start: 0, count: indices.length }];
	const add = (a, b, part) => {
		if (!part) return;
		const key = edgeKey(a, b);
		const set = owners.get(key) || new Set();
		set.add(part);
		owners.set(key, set);
	};
	for (const group of groups) {
		const part = group.id ? String(group.id).split('.')[0] : '';
		const end = Math.min(indices.length, group.start + group.count);
		for (let index = group.start; index + 2 < end; index += 3) {
			const corner = (vertex) => [positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]];
			const a = corner(indices[index]);
			const b = corner(indices[index + 1]);
			const c = corner(indices[index + 2]);
			add(a, b, part);
			add(b, c, part);
			add(c, a, part);
		}
	}
	return owners;
}

export function edgeKey(a, b) {
	const ka = `${Math.round(a[0] * 100)},${Math.round(a[1] * 100)},${Math.round(a[2] * 100)}`;
	const kb = `${Math.round(b[0] * 100)},${Math.round(b[1] * 100)},${Math.round(b[2] * 100)}`;
	return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

export function growChains(segments) {
	const atPoint = new Map();
	const pointKey = (point) => `${Math.round(point[0] * 100)},${Math.round(point[1] * 100)},${Math.round(point[2] * 100)}`;
	segments.forEach((segment, index) => {
		for (const point of [segment.a, segment.b]) {
			const key = pointKey(point);
			const list = atPoint.get(key) || [];
			list.push(index);
			atPoint.set(key, list);
		}
	});
	const used = new Array(segments.length).fill(false);
	const chains = [];
	for (let start = 0; start < segments.length; start++) {
		if (used[start]) continue;
		used[start] = true;
		const points = [segments[start].a.slice(), segments[start].b.slice()];
		extendChain(points, 1);
		extendChain(points, -1);
		const chain = chainFrom(points);
		if (chain) chains.push(chain);
	}
	return chains;

	function extendChain(points, direction) {
		const baseFrom = direction > 0 ? points[0] : points[1];
		const baseTo = direction > 0 ? points[1] : points[0];
		const base = [baseTo[0] - baseFrom[0], baseTo[1] - baseFrom[1], baseTo[2] - baseFrom[2]];
		const baseLength = Math.hypot(base[0], base[1], base[2]) || 1;
		let curved = false;
		for (let guard = 0; guard < segments.length; guard++) {
			const tip = direction > 0 ? points[points.length - 1] : points[0];
			const prev = direction > 0 ? points[points.length - 2] : points[1];
			const out = [tip[0] - prev[0], tip[1] - prev[1], tip[2] - prev[2]];
			const outLength = Math.hypot(out[0], out[1], out[2]) || 1;
			let best = -1;
			let bestDot = 0.98;
			let next = null;
			for (const index of atPoint.get(pointKey(tip)) || []) {
				if (used[index]) continue;
				const segment = segments[index];
				const other = pointKey(segment.a) === pointKey(tip) ? segment.b : pointKey(segment.b) === pointKey(tip) ? segment.a : null;
				if (!other) continue;
				const step = [other[0] - tip[0], other[1] - tip[1], other[2] - tip[2]];
				const stepLength = Math.hypot(step[0], step[1], step[2]) || 1;
				const dot = (out[0] * step[0] + out[1] * step[1] + out[2] * step[2]) / (outLength * stepLength);
				if (dot > bestDot) {
					bestDot = dot;
					best = index;
					next = other;
				}
			}
			if (best < 0 || !next) return;
			const segment = segments[best];
			const step = [next[0] - tip[0], next[1] - tip[1], next[2] - tip[2]];
			const stepLength = Math.hypot(step[0], step[1], step[2]) || 1;
			const withBase = (base[0] * step[0] + base[1] * step[1] + base[2] * step[2]) / (baseLength * stepLength);
			const run = Math.hypot(tip[0] - baseFrom[0], tip[1] - baseFrom[1], tip[2] - baseFrom[2]);
			// A large circle is meshed as long chords. Those chords are one edge, so keep following while each step is about the same length. A straight edge meets a fillet on a much shorter step, and the far side of a bend is a much longer one: leave both of those for their own pick.
			const sameCurve = segment.length <= outLength * 2 && outLength <= segment.length * 2;
			if (!curved && withBase < 0.9999) {
				if (!sameCurve && (run >= 1 || segment.length >= 1)) return;
				curved = true;
			} else if (curved && segment.length > outLength * 4 && segment.length > 1) return;
			used[best] = true;
			if (direction > 0) points.push(next.slice());
			else points.unshift(next.slice());
		}
	}
}

export function chainFrom(points) {
	const first = points[0];
	const last = points[points.length - 1];
	const span = [last[0] - first[0], last[1] - first[1], last[2] - first[2]];
	const length = Math.hypot(span[0], span[1], span[2]);
	const step = points.length > 1 ? [points[1][0] - first[0], points[1][1] - first[1], points[1][2] - first[2]] : [0, 0, 0];
	const stepLength = Math.hypot(step[0], step[1], step[2]);
	const along = length > 0.05 ? span.map((value) => value / length) : stepLength > 1e-6 ? step.map((value) => value / stepLength) : null;
	if (!along) return null;
	let travelled = 0;
	for (let index = 1; index < points.length; index++) {
		const stepSpan = [points[index][0] - points[index - 1][0], points[index][1] - points[index - 1][1], points[index][2] - points[index - 1][2]];
		travelled += Math.hypot(stepSpan[0], stepSpan[1], stepSpan[2]);
	}
	const straight = length > 0.05 && travelled > 0 && length / travelled > 0.98;
	const mid = straight ? first.map((value, index) => (value + last[index]) / 2) : points[Math.floor(points.length / 2)];
	const place = (value) => Math.round(value * 1000) / 1000;
	const aim = (value) => Math.round(value * 10000) / 10000;
	return { points, straight, at: mid.map(place), along: along.map(aim) };
}

export function chainAxis(points) {
	if (!points?.length) return '';
	const first = points[0];
	const last = points[points.length - 1];
	const dx = last[0] - first[0];
	const dy = last[1] - first[1];
	const dz = last[2] - first[2];
	const length = Math.hypot(dx, dy, dz);
	if (length < 1e-6) return '';
	const ax = Math.abs(dx / length);
	const ay = Math.abs(dy / length);
	const az = Math.abs(dz / length);
	if (az >= 0.985 && ax <= 0.12 && ay <= 0.12) return 'z';
	if (ax >= 0.985 && ay <= 0.12 && az <= 0.12) return 'x';
	if (ay >= 0.985 && ax <= 0.12 && az <= 0.12) return 'y';
	return '';
}

export function straightenOnChain(points, at, straight = false) {
	if (!straight) return at;
	const axis = chainAxis(points);
	if (!axis || !at) return at;
	const first = points[0];
	if (axis === 'z') return [first[0], first[1], at[2]];
	if (axis === 'x') return [at[0], first[1], first[2]];
	return [first[0], at[1], first[2]];
}

export function closestOnPolyline(points, point) {
	let best = Infinity;
	let at = points[0];
	let along = [1, 0, 0];
	for (let index = 1; index < points.length; index++) {
		const a = points[index - 1];
		const b = points[index];
		const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
		const ap = [point.x - a[0], point.y - a[1], point.z - a[2]];
		const denom = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2] || 1;
		const t = Math.min(1, Math.max(0, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / denom));
		const hit = [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t];
		const distance = Math.hypot(hit[0] - point.x, hit[1] - point.y, hit[2] - point.z);
		if (distance < best) {
			best = distance;
			at = hit;
			const span = Math.hypot(ab[0], ab[1], ab[2]) || 1;
			along = [ab[0] / span, ab[1] / span, ab[2] / span];
		}
	}
	const place = (value) => Math.round(value * 1000) / 1000;
	const aim = (value) => Math.round(value * 10000) / 10000;
	return { at: at.map(place), along: along.map(aim) };
}

/** True when a round or chamfer on this body already uses the edge. A matching corner on another part does not count. */
export function edgeTaken(features, bodies, bodyId, points) {
	const body = (bodies || []).find((item) => item.id === bodyId);
	const owned = new Set(body?.features || []);

	if (!owned.size) return false;

	return (features || []).some((feature) => {

		if (feature.type !== 'fillet' && feature.type !== 'chamfer') return false;

		if (!owned.has(feature.id)) return false;

		return (feature.edges || []).some((edge) => pickLiesOnChain(points, edge));
	});
}

export function pickLiesOnChain(points, edge) {

	if (!edge?.at || !points?.length) return false;

	const point = { x: edge.at[0], y: edge.at[1], z: edge.at[2] };
	const spot = closestOnPolyline(points, point);
	const gap = Math.hypot(spot.at[0] - point.x, spot.at[1] - point.y, spot.at[2] - point.z);
	// A parallel edge on a thin wall is a different edge. A remeshed curve stays within a fifth of a millimetre.
	if (gap > 0.2) return false;
	const along = edge.along || [0, 0, 0];
	const dot = Math.abs(spot.along[0] * along[0] + spot.along[1] * along[1] + spot.along[2] * along[2]);

	if (dot < 0.9) return false;

	const endGap = (end) => Math.hypot(end[0] - spot.at[0], end[1] - spot.at[1], end[2] - spot.at[2]);
	const atEnd = endGap(points[0]) < 0.15 || endGap(points[points.length - 1]) < 0.15;

	if (atEnd && gap > 0.08) return false;

	return true;
}

export function polylineDistance(points, point) {
	let best = Infinity;
	for (let index = 1; index < points.length; index++) best = Math.min(best, edgeSegmentDistance(points[index - 1], points[index], point));
	return best;
}

export function edgeSegmentDistance(a, b, point) {
	const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
	const ap = [point.x - a[0], point.y - a[1], point.z - a[2]];
	const denom = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2] || 1;
	const t = Math.min(1, Math.max(0, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / denom));
	return Math.hypot(a[0] + ab[0] * t - point.x, a[1] + ab[1] * t - point.y, a[2] + ab[2] * t - point.z);
}

export function triangleNormal(positions, indices, offset) {
	const ia = indices[offset] * 3;
	const ib = indices[offset + 1] * 3;
	const ic = indices[offset + 2] * 3;
	if (ia == null || ib == null || ic == null) return null;
	const ax = positions[ib] - positions[ia];
	const ay = positions[ib + 1] - positions[ia + 1];
	const az = positions[ib + 2] - positions[ia + 2];
	const bx = positions[ic] - positions[ia];
	const by = positions[ic + 1] - positions[ia + 1];
	const bz = positions[ic + 2] - positions[ia + 2];
	const x = ay * bz - az * by;
	const y = az * bx - ax * bz;
	const z = ax * by - ay * bx;
	const length = Math.hypot(x, y, z);
	if (length < 1e-8) return null;
	return { x: x / length, y: y / length, z: z / length };
}
