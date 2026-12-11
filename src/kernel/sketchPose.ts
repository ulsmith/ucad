import { roundMeasure } from '@/kernel/measure';
import { placementMatrix } from '@/kernel/placementMath';

/** The sketch plane's normal before any move or turn. */
export function sketchNormal(sketch) {
	if (sketch?.plane === 'face' && sketch.frame?.normal) return unit(sketch.frame.normal);
	if (sketch?.plane === 'yz') return [1, 0, 0];
	if (sketch?.plane === 'xz') return [0, -1, 0];
	return [0, 0, 1];
}

export function namedSketchFrame(plane) {
	if (plane === 'yz') return { origin: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], normal: [1, 0, 0] };
	if (plane === 'xz') return { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], normal: [0, -1, 0] };
	return { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] };
}

/**
 * World shift and turn of a sketch. The old plane offset is included, so a saved Z offset still lifts a top sketch.
 * x, y, z are millimetres. rx, ry, rz are degrees.
 */
export function sketchPose(sketch, parameters = {}) {
	const id = sketch?.id || '';
	const normal = sketchNormal(sketch);
	const legacy = Number(parameters[`${id}.offset`]) || 0;
	const read = (axis) => Number(parameters[`${id}.${axis}`]) || 0;
	return {
		x: read('x') + normal[0] * legacy,
		y: read('y') + normal[1] * legacy,
		z: read('z') + normal[2] * legacy,
		rx: read('rx'),
		ry: read('ry'),
		rz: read('rz'),
	};
}

/** Parameter writes for a pose. Clears the old plane offset so it is not added on top of x, y, z. */
export function sketchPoseParameters(sketch, pose) {
	const id = sketch.id;
	return {
		[`${id}.x`]: roundMeasure(pose.x || 0),
		[`${id}.y`]: roundMeasure(pose.y || 0),
		[`${id}.z`]: roundMeasure(pose.z || 0),
		[`${id}.rx`]: roundMeasure(pose.rx || 0),
		[`${id}.ry`]: roundMeasure(pose.ry || 0),
		[`${id}.rz`]: roundMeasure(pose.rz || 0),
		[`${id}.offset`]: 0,
	};
}

/** The sketch frame after its offset, position, and rotation. Unmoved standard planes stay unset. */
export function posedSketchFrame(sketch, parameters = {}) {
	const base = sketch?.plane === 'face' ? sketch.frame : undefined;
	const pose = sketchPose(sketch, parameters);
	const idle = !pose.x && !pose.y && !pose.z && !pose.rx && !pose.ry && !pose.rz;
	if (idle) return base;
	const frame = base || namedSketchFrame(sketch?.plane);
	const origin = frame.origin || [0, 0, 0];
	const moved = {
		...frame,
		origin: [origin[0] + pose.x, origin[1] + pose.y, origin[2] + pose.z],
	};
	if (!pose.rx && !pose.ry && !pose.rz) return moved;
	return { ...moved, ...turnAxes(frame, pose) };
}

function turnAxes(frame, pose) {
	const matrix = placementMatrix({ rx: pose.rx, ry: pose.ry, rz: pose.rz });
	const turn = (vector) => [
		matrix[0] * vector[0] + matrix[1] * vector[1] + matrix[2] * vector[2],
		matrix[4] * vector[0] + matrix[5] * vector[1] + matrix[6] * vector[2],
		matrix[8] * vector[0] + matrix[9] * vector[1] + matrix[10] * vector[2],
	];
	return { x: turn(frame.x), y: turn(frame.y), normal: turn(frame.normal) };
}

function unit(vector) {
	const length = Math.hypot(vector[0] || 0, vector[1] || 0, vector[2] || 0) || 1;
	return [vector[0] / length, vector[1] / length, vector[2] / length];
}
