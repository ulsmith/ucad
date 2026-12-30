import * as THREE from 'three';
import { prismBounds } from '@/kernel/shapeAnchor';
import { placementMatrix } from '@/kernel/placementMath';
import { sceneColors } from '@/library/theme';
import { owningFeature } from './facePick';
import { hiddenMatrix, lodGeometry, lodMaterial, scratchMatrix, scratchPoint } from './view-scene';

export function writePlacement(matrix, placement) {
	const values = placementMatrix(placement);
	matrix.set(values[0], values[1], values[2], values[3], values[4], values[5], values[6], values[7], values[8], values[9], values[10], values[11], 0, 0, 0, 1);
}

export function writeInstance(holder, placement) {
	const matrix = new THREE.Matrix4();
	writePlacement(matrix, placement);
	holder.mesh.setMatrixAt(holder.index, matrix);
	holder.mesh.instanceMatrix.needsUpdate = true;
	const full = holder.mesh.userData.full;
	if (full) matrix.toArray(full, holder.index * 16);
	const boxes = holder.mesh.userData.boxes;
	const boxLocal = holder.mesh.userData.boxLocal;
	if (boxes && boxLocal) scratchMatrix.multiplyMatrices(matrix, boxLocal).toArray(boxes, holder.index * 16);
	holder.userData.placement = placement;
}

export function hideInstance(holder) {
	holder.mesh.setMatrixAt(holder.index, hiddenMatrix);
	holder.mesh.instanceMatrix.needsUpdate = true;
	const full = holder.mesh.userData.full;
	if (full) hiddenMatrix.toArray(full, holder.index * 16);
	const boxes = holder.mesh.userData.boxes;
	if (boxes) hiddenMatrix.toArray(boxes, holder.index * 16);
	const lod = holder.mesh.userData.lod;
	if (lod) {
		lod.setMatrixAt(holder.index, hiddenMatrix);
		lod.instanceMatrix.needsUpdate = true;
	}
}

export const meshKeys = new WeakMap();

/** A hash of the triangle lists. The same lists keep the same key even when the mesh object is new. */
export function meshKey(mesh) {
	const positions = mesh?.positions;
	const indices = mesh?.indices;
	const known = positions ? meshKeys.get(positions) : null;

	if (known && known.indices === indices) return known.key;
	let hash = 2166136261;
	const mix = (value) => {
		hash ^= value | 0;
		hash = Math.imul(hash, 16777619);
	};
	mix(positions?.length || 0);
	mix(indices?.length || 0);
	for (let index = 0; index < (indices?.length || 0); index++) mix(indices[index]);
	for (let index = 0; index < (positions?.length || 0); index++) mix(Math.round(positions[index] * 1000));
	const key = (hash >>> 0).toString(16);
	if (positions) meshKeys.set(positions, { indices, key });
	return key;
}

export function paintKey(body) {
	const colour = String(body?.colour || '').toLowerCase();
	return /^#[0-9a-f]{6}$/.test(colour) ? colour : '';
}

export function bodyPaint(body) {
	return paintKey(body) || sceneColors().solid;
}

export function samePaint(material, body) {
	if (!material?.color) return false;
	return material.color.getHexString() === new THREE.Color(bodyPaint(body)).getHexString();
}

export function paintMesh(solid, body) {
	const material = solid?.material;
	if (!material?.color || samePaint(material, body)) return;
	material.color.set(bodyPaint(body));
}

export function solidMaterial(preview, color = undefined) {
	return new THREE.MeshStandardMaterial({
		color: color === undefined ? sceneColors().solid : color,
		metalness: 0.05,
		roughness: 0.55,
		side: THREE.DoubleSide,
		transparent: preview,
		opacity: preview ? 0.38 : 1,
		depthWrite: !preview,
	});
}

export function highlightMaterial() {
	return new THREE.MeshBasicMaterial({
		color: sceneColors().accent,
		transparent: true,
		opacity: 0.55,
		depthWrite: false,
		depthTest: false,
		polygonOffset: true,
		polygonOffsetFactor: -2,
		polygonOffsetUnits: -2,
		side: THREE.DoubleSide,
	});
}

export function selectionMaterial() {
	return new THREE.MeshBasicMaterial({
		color: 0xf0b56a,
		transparent: true,
		opacity: 0.34,
		depthWrite: false,
		depthTest: false,
		polygonOffset: true,
		polygonOffsetFactor: -1,
		polygonOffsetUnits: -1,
		side: THREE.DoubleSide,
	});
}

export function selectionEdges(mesh, indices) {
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions instanceof Float32Array ? mesh.positions : Float32Array.from(mesh.positions), 3));
	geometry.setIndex(indices);
	const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 20), new THREE.LineBasicMaterial({
		color: 0xc45c12,
		depthTest: false,
		polygonOffset: true,
		polygonOffsetFactor: -3,
		polygonOffsetUnits: -3,
	}));
	edges.userData.kind = 'highlight';
	return edges;
}

export function markMesh(mesh, indices, material) {
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions instanceof Float32Array ? mesh.positions : Float32Array.from(mesh.positions), 3));
	geometry.setIndex(indices);
	const mark = new THREE.Mesh(geometry, material);
	mark.userData.kind = 'highlight';
	return mark;
}

export function selectionIndices(mesh, featureIds, whole, boxes, preferBoxes = false) {
	if (!mesh?.indices?.length) return null;
	if (whole) return Array.from(mesh.indices);
	// A finished solid often names its triangles by part, while the face groups only name the result.
	const named = (mesh.parts || []).some((part) => part.count) || (boxes?.length || 0) > 1;
	const indices = [];
	for (const id of featureIds) {
		const part = named ? trianglesFor(mesh, id, boxes || [], preferBoxes) : featureIndices(mesh, id);
		if (part) for (const index of part) indices.push(index);
	}
	return indices.length ? indices : null;
}

export function trianglesFor(mesh, featureId, boxes, preferBoxes = false) {
	const part = (mesh?.parts || []).find((item) => item.id === featureId);
	if (part?.count) {
		const end = Math.min(part.start + part.count, mesh.indices.length);
		const ranged = [];
		for (let index = Math.max(0, part.start); index < end; index++) ranged.push(mesh.indices[index]);
		if (ranged.length) return ranged;
	}
	const grouped = featureIndices(mesh, featureId);
	if (grouped) return grouped;
	// A fused face can cover several shapes, so its triangles are not one member.
	// The caller draws that member from its own size when the mesh never named it.
	if (preferBoxes) return null;
	const box = boxes.find((item) => item.id === featureId);
	return box ? trianglesInBox(mesh, featureId, boxes) : null;
}

export function namedOnMesh(mesh, featureId) {
	if ((mesh?.parts || []).some((part) => part.id === featureId && part.count)) return true;
	return !!featureIndices(mesh, featureId);
}

export function selectionShape(feature, parameters) {
	const number = (key, fallback = 0) => (key ? Number(parameters[key]) || 0 : fallback);
	if (feature.type !== 'cube') return null;
	const width = number(feature.width, 20);
	const depth = number(feature.depth, 20);
	const height = number(feature.height, 20);
	if (!(width > 0 && depth > 0 && height > 0)) return null;
	const geometry = new THREE.BoxGeometry(width, depth, height);
	geometry.translate(width / 2, depth / 2, height / 2);
	const mark = new THREE.Mesh(geometry, selectionMaterial());
	mark.rotation.order = 'XYZ';
	mark.rotation.set(deg(number(feature.rx)), deg(number(feature.ry)), deg(number(feature.rz)));
	mark.position.set(number(feature.x), number(feature.y), number(feature.z));
	mark.userData.kind = 'highlight';
	const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 20), new THREE.LineBasicMaterial({
		color: 0xc45c12,
		depthTest: false,
		polygonOffset: true,
		polygonOffsetFactor: -3,
		polygonOffsetUnits: -3,
	}));
	edges.userData.kind = 'highlight';
	mark.add(edges);
	return mark;
}

export function deg(degrees) {
	return (degrees * Math.PI) / 180;
}

export function trianglesInBox(mesh, featureId, boxes) {
	const positions = mesh.positions;
	const source = mesh.indices;
	const out = [];
	for (let index = 0; index + 2 < source.length; index += 3) {
		const point = trianglePoint(positions, source[index], source[index + 1], source[index + 2]);
		if (owningFeature(point, boxes) !== featureId) continue;
		out.push(source[index], source[index + 1], source[index + 2]);
	}
	return out.length ? out : null;
}

export function trianglePoint(positions, a, b, c) {
	return {
		x: (positions[a * 3] + positions[b * 3] + positions[c * 3]) / 3,
		y: (positions[a * 3 + 1] + positions[b * 3 + 1] + positions[c * 3 + 1]) / 3,
		z: (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2]) / 3,
	};
}

export function triangleOwner(mesh, indices, boxes) {
	if (!indices?.length) return '';
	const positions = mesh.positions;
	const point = { x: 0, y: 0, z: 0 };
	const step = Math.max(1, Math.floor(indices.length / 9)) * 3;
	let count = 0;
	for (let index = 0; index < indices.length; index += step) {
		const vertex = indices[index] * 3;
		point.x += positions[vertex];
		point.y += positions[vertex + 1];
		point.z += positions[vertex + 2];
		count += 1;
	}
	if (!count) return '';
	point.x /= count;
	point.y /= count;
	point.z /= count;
	return owningFeature(point, boxes);
}

export function primitiveBox(feature, parameters) {
	const number = (key, fallback = 0) => (key ? Number(parameters[key]) || 0 : fallback);
	const x = number(feature.x);
	const y = number(feature.y);
	const z = number(feature.z);
	const rx = number(feature.rx);
	const ry = number(feature.ry);
	const rz = number(feature.rz);
	const turned = rx || ry || rz;
	const place = (min, max) => turned
		? { id: feature.id, min, max, origin: [x, y, z], turn: [rx, ry, rz] }
		: { id: feature.id, min: [min[0] + x, min[1] + y, min[2] + z], max: [max[0] + x, max[1] + y, max[2] + z] };
	if (feature.type === 'cube') {
		const width = number(feature.width, 20);
		const depth = number(feature.depth, 20);
		const height = number(feature.height, 20);
		return place([0, 0, 0], [width, depth, height]);
	}
	if (feature.type === 'prism' || feature.type === 'pyramid') {
		const radius = number(feature.radius, 12);
		const height = number(feature.height, 20);
		const box = prismBounds(radius, number(feature.sides, feature.type === 'pyramid' ? 4 : 6));
		return place([box.minX, box.minY, 0], [box.maxX, box.maxY, height]);
	}
	if (feature.type === 'cone') {
		const radius = Math.max(number(feature.radius, 12), number(feature.inner, 0));
		const radiusY = parameters[`${feature.id}.oval`] ? Math.max(Number(parameters[`${feature.id}.radiusY`]) || radius, Number(parameters[`${feature.id}.innerY`]) || number(feature.inner, 0)) : radius;
		const height = number(feature.height, 20);
		return place([-radius, -radiusY, 0], [radius, radiusY, height]);
	}
	if (feature.type === 'cylinder' || feature.type === 'tube' || feature.type === 'thread') {
		const radius = number(feature.radius, feature.type === 'cylinder' ? 10 : feature.type === 'thread' ? 5 : 12);
		const radiusY = feature.type !== 'thread' && parameters[`${feature.id}.oval`] ? Number(parameters[`${feature.id}.radiusY`]) || radius : radius;
		const height = number(feature.height, 20);
		return place([-radius, -radiusY, 0], [radius, radiusY, height]);
	}
	if (feature.type === 'sphere') {
		const radius = number(feature.radius, 12);
		const radiusY = parameters[`${feature.id}.oval`] ? Number(parameters[`${feature.id}.radiusY`]) || radius : radius;
		return place([-radius, -radiusY, 0], [radius, radiusY, radius * 2]);
	}
	if (feature.type === 'torus') {
		const radius = number(feature.radius, 16);
		const tube = number(feature.inner, 5);
		return place([-radius - tube, -radius - tube, 0], [radius + tube, radius + tube, tube * 2]);
	}
	return null;
}

export function featureIndices(mesh, featureId) {
	if (!mesh?.groups?.length) return null;
	const prefix = `${featureId}.`;
	const picked = mesh.groups.filter((group) => group.id === featureId || String(group.id || '').startsWith(prefix));
	if (!picked.length) return null;
	const indices = [];
	for (const group of picked) {
		for (let index = group.start; index < group.start + group.count; index++) indices.push(mesh.indices[index]);
	}
	return indices;
}

export function highlightGeometry(mesh, face, faceStart, triangle) {
	const indices = groupIndices(mesh, face, faceStart) || (Number.isInteger(triangle) ? connectedFace(mesh, triangle) : null);
	if (!indices?.length) return null;
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions instanceof Float32Array ? mesh.positions : Float32Array.from(mesh.positions), 3));
	geometry.setIndex(indices);
	return geometry;
}

export function groupIndices(mesh, face, faceStart) {
	if (!mesh?.groups?.length) return null;
	const picked = mesh.groups.filter((group) => group.id === face && (faceStart == null || group.start === faceStart));
	if (!picked.length) return null;
	const indices = [];
	for (const group of picked) {
		for (let index = group.start; index < group.start + group.count; index++) indices.push(mesh.indices[index]);
	}
	return indices;
}

export function connectedFace(mesh, triangle) {
	const indices = mesh?.indices;
	const positions = mesh?.positions;
	if (!indices || !positions || triangle < 0 || triangle + 2 >= indices.length) return null;
	const plane = trianglePlane(positions, indices, triangle);
	if (!plane) return [indices[triangle], indices[triangle + 1], indices[triangle + 2]];
	const edges = new Map();
	for (let index = 0; index + 2 < indices.length; index += 3) {
		const next = trianglePlane(positions, indices, index);
		if (!coplanar(plane, next)) continue;
		const a = indices[index];
		const b = indices[index + 1];
		const c = indices[index + 2];
		for (const pair of [[a, b], [b, c], [c, a]]) {
			const key = pair[0] < pair[1] ? `${pair[0]},${pair[1]}` : `${pair[1]},${pair[0]}`;
			const list = edges.get(key);
			if (list) list.push(index);
			else edges.set(key, [index]);
		}
	}
	const seen = new Set([triangle]);
	const stack = [triangle];
	while (stack.length) {
		const current = stack.pop();
		const a = indices[current];
		const b = indices[current + 1];
		const c = indices[current + 2];
		for (const pair of [[a, b], [b, c], [c, a]]) {
			const key = pair[0] < pair[1] ? `${pair[0]},${pair[1]}` : `${pair[1]},${pair[0]}`;
			for (const next of edges.get(key) || []) {
				if (seen.has(next)) continue;
				seen.add(next);
				stack.push(next);
			}
		}
	}
	const picked = [];
	for (const index of seen) picked.push(indices[index], indices[index + 1], indices[index + 2]);
	return picked.length ? picked : null;
}

export function trianglePlane(positions, indices, index) {
	const read = (vertex) => ({ x: positions[vertex * 3], y: positions[vertex * 3 + 1], z: positions[vertex * 3 + 2] });
	const a = read(indices[index]);
	const b = read(indices[index + 1]);
	const c = read(indices[index + 2]);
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

export function coplanar(left, right) {
	if (!left || !right) return false;
	const dot = left.nx * right.nx + left.ny * right.ny + left.nz * right.nz;
	if (dot >= 0.985) return Math.abs(left.offset - right.offset) < 0.35;
	if (dot <= -0.985) return Math.abs(left.offset + right.offset) < 0.35;
	return false;
}

export function companyMark(person) {
	const holder = new THREE.Group();
	const colour = person.colour || '#e6a15c';
	const sphere = new THREE.Mesh(new THREE.SphereGeometry(1.6, 12, 8), new THREE.MeshBasicMaterial({ color: colour, depthTest: false }));
	sphere.raycast = () => undefined;
	sphere.renderOrder = 20;
	const canvas = document.createElement('canvas');
	canvas.width = 256;
	canvas.height = 64;
	const context = canvas.getContext('2d');
	if (context) {
		context.fillStyle = colour;
		context.fillRect(0, 0, 256, 64);
		context.fillStyle = '#1a1c20';
		context.font = '28px sans-serif';
		context.fillText(String(person.name || 'Someone').slice(0, 18), 12, 42);
	}
	const texture = new THREE.CanvasTexture(canvas);
	const material = new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true });
	material.userData.company = true;
	const sprite = new THREE.Sprite(material);
	sprite.position.set(0, 0, 6);
	sprite.scale.set(24, 6, 1);
	sprite.raycast = () => undefined;
	sprite.renderOrder = 21;
	holder.add(sphere);
	holder.add(sprite);
	return holder;
}

export function meshBounds(mesh) {
	let minX = Infinity;
	let minY = Infinity;
	let minZ = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	let maxZ = -Infinity;
	const positions = mesh.positions;
	for (let index = 0; index < positions.length; index += 3) {
		const x = positions[index];
		const y = positions[index + 1];
		const z = positions[index + 2];
		if (x < minX) minX = x;
		if (y < minY) minY = y;
		if (z < minZ) minZ = z;
		if (x > maxX) maxX = x;
		if (y > maxY) maxY = y;
		if (z > maxZ) maxZ = z;
	}
	if (!Number.isFinite(minX)) return { cx: 0, cy: 0, cz: 0, sx: 1, sy: 1, sz: 1 };
	return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, cz: (minZ + maxZ) / 2, sx: maxX - minX, sy: maxY - minY, sz: maxZ - minZ };
}

export function lodBox(mesh, paint = undefined) {
	const material = paint === undefined ? lodMaterial : lodMaterial.clone();
	if (paint !== undefined) material.color.set(paint);
	const box = new THREE.Mesh(lodGeometry, material);
	box.userData.kind = 'lod';
	box.visible = false;
	placeLodBox(box, mesh);
	return box;
}

export function placeLodBox(box, mesh) {
	const bounds = meshBounds(mesh);
	box.scale.set(Math.max(bounds.sx, 0.01), Math.max(bounds.sy, 0.01), Math.max(bounds.sz, 0.01));
	box.position.set(bounds.cx, bounds.cy, bounds.cz);
}

export function samePlacement(left, right) {
	if (!left || !right) return false;
	return left.x === right.x && left.y === right.y && left.z === right.z && left.rx === right.rx && left.ry === right.ry && left.rz === right.rz;
}

export function projectedSize(object, camera, viewHeight) {
	const geometry = object.geometry;
	if (!geometry) return 999;
	if (!geometry.boundingSphere) geometry.computeBoundingSphere();
	const sphere = geometry.boundingSphere;
	if (!sphere) return 999;
	scratchPoint.copy(sphere.center).applyMatrix4(object.matrixWorld);
	return projectedPixels(scratchPoint, sphere.radius * object.matrixWorld.getMaxScaleOnAxis(), camera, viewHeight);
}

export function projectedPixels(point, radius, camera, viewHeight) {
	if (camera.isOrthographicCamera) {
		const span = (camera.top - camera.bottom) / Math.max(camera.zoom, 1e-6);
		return (radius * 2 * viewHeight) / span;
	}
	const distance = Math.max(0.001, camera.position.distanceTo(point));
	const fov = (camera.fov * Math.PI) / 180;
	return (radius * viewHeight) / (distance * Math.tan(fov / 2));
}

export function edgeTick(at, along, reach = 6) {
	const length = Math.hypot(along[0], along[1], along[2]) || 1;
	const x = along[0] / length;
	const y = along[1] / length;
	const z = along[2] / length;
	return [
		[at[0] - x * reach, at[1] - y * reach, at[2] - z * reach],
		[at[0] + x * reach, at[1] + y * reach, at[2] + z * reach],
	];
}
