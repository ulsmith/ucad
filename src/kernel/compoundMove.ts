import { roundMeasure } from '@/kernel/measure';
import { composePlacements, identityPlacement, invertPlacementMatrix, multiplyPlacementMatrix, placementMatrix } from '@/kernel/placementMath';

/**
 * A diff, intersect, or merge keeps the parts under it. Moving the group
 * moves those parts by the same amount and remembers the group's own pose
 * only so the next drag starts where the last one finished. The solid is
 * rebuilt from the parts, so a later tool still cuts where the group sits.
 */

const placedTypes = new Set(['cube', 'cylinder', 'sphere', 'cone', 'tube', 'torus', 'prism', 'pyramid', 'thread', 'extrude', 'loft', 'revolve', 'sweep']);

export function isGroupFeature(feature) {
	return !!feature && (feature.type === 'diff' || feature.type === 'intersect' || feature.type === 'merge');
}

function toolIds(feature) {
	const extra = (feature.tools || []).filter((id) => id && id !== feature.tool);
	return feature.tool ? [feature.tool, ...extra] : extra;
}

function readNumber(parameters, key) {
	return key ? Number(parameters[key]) || 0 : 0;
}

function readPose(feature, parameters) {
	return {
		x: readNumber(parameters, feature.x),
		y: readNumber(parameters, feature.y),
		z: readNumber(parameters, feature.z),
		rx: readNumber(parameters, feature.rx),
		ry: readNumber(parameters, feature.ry),
		rz: readNumber(parameters, feature.rz),
	};
}

function writePose(parameters, feature, pose) {
	for (const axis of ['x', 'y', 'z', 'rx', 'ry', 'rz']) {
		const name = `${feature.id}.${axis}`;
		feature[axis] = name;
		parameters[name] = roundMeasure(pose[axis] || 0);
	}
}

function clearPose(parameters, feature) {
	for (const axis of ['x', 'y', 'z', 'rx', 'ry', 'rz']) {
		const name = feature[axis];
		if (name) delete parameters[name];
		delete feature[axis];
	}
}

function spin(a, b, degrees) {
	const radians = (degrees * Math.PI) / 180;
	const c = Math.cos(radians);
	const s = Math.sin(radians);
	return [a * c - b * s, a * s + b * c];
}

/** Same order as a placed solid: turn about X, then Y, then Z, then slide. */
function turnPoint(x, y, z, rx, ry, rz) {
	if (rx) [y, z] = spin(y, z, rx);
	if (ry) [z, x] = spin(z, x, ry);
	if (rz) [x, y] = spin(x, y, rz);
	return [x, y, z];
}

/** Rotation that takes the current Euler pose to the pose after the delta. */
function turnSpin(current, delta) {
	return multiplyPlacementMatrix(
		placementMatrix({
			rx: (current?.rx || 0) + (delta?.rx || 0),
			ry: (current?.ry || 0) + (delta?.ry || 0),
			rz: (current?.rz || 0) + (delta?.rz || 0),
		}),
		invertPlacementMatrix(placementMatrix({ rx: current?.rx || 0, ry: current?.ry || 0, rz: current?.rz || 0 })),
	);
}

/** Spins a pose around a point, then slides it by the rest of the delta. The turn matches the new Rx, Ry and Rz, including a turn that follows an earlier one. */
export function orbitPose(pose, delta, pivot) {
	const origin = pivot || { x: 0, y: 0, z: 0 };
	const current = {
		x: pose?.x || 0,
		y: pose?.y || 0,
		z: pose?.z || 0,
		rx: pose?.rx || 0,
		ry: pose?.ry || 0,
		rz: pose?.rz || 0,
	};
	const next = {
		rx: current.rx + (delta?.rx || 0),
		ry: current.ry + (delta?.ry || 0),
		rz: current.rz + (delta?.rz || 0),
	};
	let x = current.x;
	let y = current.y;
	let z = current.z;
	if (delta?.rx || delta?.ry || delta?.rz) {
		const spin = turnSpin(current, delta);
		const relX = current.x - (origin.x || 0);
		const relY = current.y - (origin.y || 0);
		const relZ = current.z - (origin.z || 0);
		x = spin[0] * relX + spin[1] * relY + spin[2] * relZ + (origin.x || 0);
		y = spin[4] * relX + spin[5] * relY + spin[6] * relZ + (origin.y || 0);
		z = spin[8] * relX + spin[9] * relY + spin[10] * relZ + (origin.z || 0);
	}
	return {
		x: x + (delta?.x || 0),
		y: y + (delta?.y || 0),
		z: z + (delta?.z || 0),
		rx: next.rx,
		ry: next.ry,
		rz: next.rz,
	};
}

/**
 * The pose to store for a requested slide and turn. With a pivot and a turn,
 * the origin orbits that point so the geometry turns about it. A slide alone
 * stays a slide. Without a pivot, a turn keeps the origin where it is.
 */
export function settledPose(current, next, pivot) {
	const pose = {
		x: finite(next?.x, current?.x || 0),
		y: finite(next?.y, current?.y || 0),
		z: finite(next?.z, current?.z || 0),
		rx: finite(next?.rx, current?.rx || 0),
		ry: finite(next?.ry, current?.ry || 0),
		rz: finite(next?.rz, current?.rz || 0),
	};
	const delta = {
		x: pose.x - (current?.x || 0),
		y: pose.y - (current?.y || 0),
		z: pose.z - (current?.z || 0),
		rx: pose.rx - (current?.rx || 0),
		ry: pose.ry - (current?.ry || 0),
		rz: pose.rz - (current?.rz || 0),
	};
	if (!pivot || (!delta.rx && !delta.ry && !delta.rz)) return pose;
	return orbitPose(current, delta, pivot);
}

function applyDelta(pose, delta) {
	return orbitPose(pose, delta, { x: 0, y: 0, z: 0 });
}

/**
 * Centre of a dropped solid before it is moved or turned.
 * A cube grows from the origin. Rounds stand on the bed, centred on Z.
 */
export function solidCenter(shape, size) {
	const number = (value) => Number(value) || 0;
	if (shape === 'cube') return { x: number(size?.width) / 2, y: number(size?.depth) / 2, z: number(size?.height) / 2 };
	if (shape === 'cylinder' || shape === 'tube' || shape === 'cone' || shape === 'prism' || shape === 'pyramid' || shape === 'thread') return { x: 0, y: 0, z: number(size?.height) / 2 };
	if (shape === 'sphere') return { x: 0, y: 0, z: number(size?.radius) };
	if (shape === 'torus') return { x: 0, y: 0, z: number(size?.inner) };
	return null;
}

/** Centre of a mesh's positions. Empty input has no centre. */
export function boundsCenter(positions) {
	if (!positions?.length) return null;
	let minX = Infinity;
	let minY = Infinity;
	let minZ = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	let maxZ = -Infinity;
	for (let index = 0; index + 2 < positions.length; index += 3) {
		const x = Number(positions[index]);
		const y = Number(positions[index + 1]);
		const z = Number(positions[index + 2]);
		if (x < minX) minX = x;
		if (y < minY) minY = y;
		if (z < minZ) minZ = z;
		if (x > maxX) maxX = x;
		if (y > maxY) maxY = y;
		if (z > maxZ) maxZ = z;
	}
	if (!Number.isFinite(minX)) return null;
	return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, z: (minZ + maxZ) / 2 };
}

/** The turn point: the local centre, nudged by the offset, then placed with the pose. */
export function worldPivot(center, offset, pose) {
	const local = {
		x: (center?.x || 0) + (offset?.x || 0),
		y: (center?.y || 0) + (offset?.y || 0),
		z: (center?.z || 0) + (offset?.z || 0),
	};
	const [x, y, z] = turnPoint(local.x, local.y, local.z, pose?.rx || 0, pose?.ry || 0, pose?.rz || 0);
	return { x: x + (pose?.x || 0), y: y + (pose?.y || 0), z: z + (pose?.z || 0) };
}

/** How far the turn point sits from the geometric centre. */
export function pivotOffset(parameters, id) {
	return {
		x: Number(parameters?.[`${id}.px`]) || 0,
		y: Number(parameters?.[`${id}.py`]) || 0,
		z: Number(parameters?.[`${id}.pz`]) || 0,
	};
}

function featureSize(feature, parameters) {
	const number = (key) => (key ? Number(parameters[key]) || 0 : 0);
	return {
		width: number(feature.width),
		depth: number(feature.depth),
		height: number(feature.height),
		radius: number(feature.radius),
		inner: number(feature.inner || `${feature.id}.inner`),
	};
}

/** Local geometric centre of one placed solid from its size. */
export function featureLocalCenter(feature, parameters) {
	if (!feature || !placedTypes.has(feature.type)) return null;
	return solidCenter(feature.type, featureSize(feature, parameters));
}

/**
 * World centre of the solids under a group, from each solid's size and pose.
 * Used when a turn has no mesh and no explicit world pivot.
 */
export function groupWorldCenter(features, parameters, groupId) {
	const leaves = groupLeaves(features, groupId);
	const centers = [];
	for (const id of leaves) {
		const member = features.find((item) => item.id === id);
		const local = featureLocalCenter(member, parameters);
		if (!member || !local) continue;
		centers.push(worldPivot(local, { x: 0, y: 0, z: 0 }, readPose(member, parameters)));
	}
	if (!centers.length) return null;
	const sum = centers.reduce((total, point) => ({ x: total.x + point.x, y: total.y + point.y, z: total.z + point.z }), { x: 0, y: 0, z: 0 });
	return { x: sum.x / centers.length, y: sum.y / centers.length, z: sum.z / centers.length };
}

/**
 * World point a turn keeps still: geometric centre, nudged by stored px/py/pz.
 * Returns null only when the solid has no known centre.
 */
export function featureTurnPivot(document, featureId) {
	const features = document?.features || [];
	const parameters = document?.parameters || {};
	const feature = features.find((item) => item.id === featureId);
	if (!feature) return null;
	const offset = pivotOffset(parameters, featureId);
	if (isGroupFeature(feature)) {
		const world = groupWorldCenter(features, parameters, feature.id);
		if (!world) return null;
		const pose = readPose(feature, parameters);
		const local = unplacePoint(world, pose);
		return worldPivot(local, offset, pose);
	}
	const local = featureLocalCenter(feature, parameters);
	if (!local) return null;
	return worldPivot(local, offset, readPose(feature, parameters));
}

/** Undo a pose so a world point becomes a local centre for worldPivot. */
function unplacePoint(world, pose) {
	let x = (world?.x || 0) - (pose?.x || 0);
	let y = (world?.y || 0) - (pose?.y || 0);
	let z = (world?.z || 0) - (pose?.z || 0);
	if (pose?.rz) [x, y] = spin(x, y, -(pose.rz || 0));
	if (pose?.ry) [z, x] = spin(z, x, -(pose.ry || 0));
	if (pose?.rx) [y, z] = spin(y, z, -(pose.rx || 0));
	return { x, y, z };
}

function trimmedSolid(feature) {
	if (!feature || (feature.type !== 'fillet' && feature.type !== 'chamfer')) return '';
	return String(feature.edge || '').split('.')[0];
}

/** True when the solid this trim sits on moved, including a diff or merge whose parts all moved. */
function trimFollows(features, feature, moved) {
	const owner = trimmedSolid(feature);
	if (!owner) return false;
	if (moved.has(owner)) return true;
	const leaves = groupLeaves(features, owner);
	return leaves.length > 0 && leaves.every((id) => moved.has(id));
}

/** Placed solids under a group. A nested group is walked, and a round or chamfer is the solid it trims. */
export function groupLeaves(features, id, seen = new Set()) {
	const feature = features.find((item) => item.id === id);
	if (!feature || seen.has(id)) return [];
	seen.add(id);
	if (!isGroupFeature(feature)) {
		if (placedTypes.has(feature.type)) return [id];
		const owner = trimmedSolid(feature);
		return owner ? groupLeaves(features, owner, seen) : [];
	}
	const refs = [];
	if (feature.target) refs.push(feature.target);
	for (const tool of toolIds(feature)) refs.push(tool);
	const leaves = [];
	for (const ref of refs) leaves.push(...groupLeaves(features, ref, seen));
	return leaves;
}

/** A picked edge is stored in body axes, so it has to follow the solid it trims. */
export function followTrims(features, movedIds, delta, pivot, current = {}) {
	shiftTrimPicks(features, movedIds, delta, pivot, current);
}

function shiftTrimPicks(features, movedIds, delta, pivot, current = {}) {
	const moved = new Set(movedIds);
	const turning = delta.rx || delta.ry || delta.rz;
	for (const feature of features) {
		if ((feature.type !== 'fillet' && feature.type !== 'chamfer') || !feature.edges?.length) continue;
		if (!trimFollows(features, feature, moved)) continue;
		feature.edges = feature.edges.map((pick) => ({
			...pick,
			at: orbitPoint(pick.at, delta, pivot, current),
			along: turning ? orbitDirection(pick.along, delta, current) : pick.along,
		}));
	}
}

function orbitPoint(point, delta, pivot, current) {
	const origin = pivot || { x: 0, y: 0, z: 0 };
	const relX = (point?.[0] || 0) - (origin.x || 0);
	const relY = (point?.[1] || 0) - (origin.y || 0);
	const relZ = (point?.[2] || 0) - (origin.z || 0);
	let x = relX;
	let y = relY;
	let z = relZ;
	if (delta?.rx || delta?.ry || delta?.rz) {
		const spin = turnSpin(current, delta);
		x = spin[0] * relX + spin[1] * relY + spin[2] * relZ;
		y = spin[4] * relX + spin[5] * relY + spin[6] * relZ;
		z = spin[8] * relX + spin[9] * relY + spin[10] * relZ;
	}
	return [
		roundMeasure(x + (origin.x || 0) + (delta.x || 0)),
		roundMeasure(y + (origin.y || 0) + (delta.y || 0)),
		roundMeasure(z + (origin.z || 0) + (delta.z || 0)),
	];
}

function orbitDirection(vector, delta, current) {
	const spin = turnSpin(current, delta);
	const x = spin[0] * (vector?.[0] || 0) + spin[1] * (vector?.[1] || 0) + spin[2] * (vector?.[2] || 0);
	const y = spin[4] * (vector?.[0] || 0) + spin[5] * (vector?.[1] || 0) + spin[6] * (vector?.[2] || 0);
	const z = spin[8] * (vector?.[0] || 0) + spin[9] * (vector?.[1] || 0) + spin[10] * (vector?.[2] || 0);
	const length = Math.hypot(x, y, z) || 1;
	return [roundMeasure(x / length), roundMeasure(y / length), roundMeasure(z / length)];
}

function finite(value, fallback) {
	return Number.isFinite(value) ? value : fallback;
}

/**
 * Moves a group to an absolute pose by sliding and turning every part under it.
 * A turn orbits the pivot: an explicit world point, or the compound centre
 * (nudged by stored px/py/pz). The group's pose is kept so the next move is
 * measured from here. Rebuild ignores that pose and uses the parts.
 */
export function moveGroup(document, featureId, next, pivot) {
	const features = document.features.map((feature) => (feature.tools ? { ...feature, tools: feature.tools.slice() } : { ...feature }));
	const parameters = { ...document.parameters };
	const feature = features.find((item) => item.id === featureId);
	if (!feature || !isGroupFeature(feature)) return { ...document, features, parameters };
	const current = readPose(feature, parameters);
	const pose = {
		x: finite(next.x, current.x),
		y: finite(next.y, current.y),
		z: finite(next.z, current.z),
		rx: finite(next.rx, current.rx),
		ry: finite(next.ry, current.ry),
		rz: finite(next.rz, current.rz),
	};
	const delta = {
		x: pose.x - current.x,
		y: pose.y - current.y,
		z: pose.z - current.z,
		rx: pose.rx - current.rx,
		ry: pose.ry - current.ry,
		rz: pose.rz - current.rz,
	};
	const turning = delta.rx || delta.ry || delta.rz;
	const given = pivot && Number.isFinite(pivot.x) && Number.isFinite(pivot.y) && Number.isFinite(pivot.z) ? pivot : null;
	const around = given || (turning ? featureTurnPivot({ features, parameters }, feature.id) : null) || { x: 0, y: 0, z: 0 };
	const leaves = groupLeaves(features, feature.id);
	for (const id of leaves) {
		const member = features.find((item) => item.id === id);
		if (!member) continue;
		writePose(parameters, member, orbitPose(readPose(member, parameters), delta, around));
	}
	shiftTrimPicks(features, leaves, delta, around, current);
	writePose(parameters, feature, orbitPose(current, delta, around));
	parameters[`${feature.id}.carried`] = 1;
	return { ...document, features, parameters };
}

/**
 * Older files stored a move on the group and left the parts behind, then
 * shifted the finished solid. Fold that shift into the parts once, so the
 * solid and the parts stay in the same place.
 */
export function carryGroupPoses(document) {
	const pending = document.features.filter((feature) => isGroupFeature(feature) && !document.parameters[`${feature.id}.carried`]);
	const carried = new Set();
	while (pending.length) {
		const ready = pending.filter((feature) => {
			const refs = [];
			if (feature.target) refs.push(feature.target);
			refs.push(...toolIds(feature));
			return refs.every((id) => {
				const child = document.features.find((item) => item.id === id);
				return !child || !isGroupFeature(child) || carried.has(child.id) || document.parameters[`${child.id}.carried`];
			});
		});
		if (!ready.length) break;
		for (const feature of ready) {
			const pose = readPose(feature, document.parameters);
			const idle = !pose.x && !pose.y && !pose.z && !pose.rx && !pose.ry && !pose.rz;
			if (!idle) {
				const leaves = groupLeaves(document.features, feature.id);
				for (const id of leaves) {
					const member = document.features.find((item) => item.id === id);
					if (!member) continue;
					writePose(document.parameters, member, applyDelta(readPose(member, document.parameters), pose));
				}
				shiftTrimPicks(document.features, leaves, pose, { x: 0, y: 0, z: 0 });
				clearPose(document.parameters, feature);
			}
			document.parameters[`${feature.id}.carried`] = 1;
			carried.add(feature.id);
		}
		for (let index = pending.length - 1; index >= 0; index -= 1) {
			if (carried.has(pending[index].id)) pending.splice(index, 1);
		}
	}
}

/**
 * A body turn and pivot belong to the solids once another solid joins them.
 * Fold the body placement into each solid, then leave the body at the origin
 * so each solid can turn on its own around the same pivot.
 */
export function absorbBodyPlacement(document, body, skipPivotIds = []) {
	if (!document || !body) return;
	const placement = body.placement || identityPlacement();
	const moved = placement.x || placement.y || placement.z || placement.rx || placement.ry || placement.rz;
	const pivot = ['x', 'y', 'z'].some((axis) => document.parameters[`${body.id}.p${axis}`] !== undefined);
	if (!moved && !pivot) return;
	const features = body.features.map((id) => document.features.find((feature) => feature.id === id)).filter(Boolean);
	const blocked = features.some((feature) => feature.type === 'merge' || feature.type === 'diff' || feature.type === 'intersect' || feature.type === 'fillet' || feature.type === 'chamfer' || feature.type === 'shell' || feature.type === 'slice');
	if (blocked) return;
	const skip = new Set(skipPivotIds);
	for (const feature of features) {
		if (!placedTypes.has(feature.type)) continue;
		if (moved) {
			const next = composePlacements(placement, readPose(feature, document.parameters));
			writePose(document.parameters, feature, next);
		}
		if (skip.has(feature.id)) continue;
		for (const axis of ['x', 'y', 'z']) {
			const name = `${body.id}.p${axis}`;
			const own = `${feature.id}.p${axis}`;
			if (document.parameters[name] !== undefined && document.parameters[own] === undefined) document.parameters[own] = document.parameters[name];
		}
	}
	if (moved) body.placement = identityPlacement();
	for (const axis of ['x', 'y', 'z']) delete document.parameters[`${body.id}.p${axis}`];
}
