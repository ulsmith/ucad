import { expect, test } from '@jest/globals';
import { namedSketchFrame, posedSketchFrame, sketchNormal, sketchPose, sketchPoseParameters } from '@/kernel/sketchPose';

test('a sketch normal follows the named plane or the face frame', () => {
	expect(sketchNormal(null)).toEqual([0, 0, 1]);
	expect(sketchNormal({ plane: 'yz' })).toEqual([1, 0, 0]);
	expect(sketchNormal({ plane: 'xz' })).toEqual([0, -1, 0]);
	expect(sketchNormal({ plane: 'face', frame: { normal: [0, 2, 0] } })).toEqual([0, 1, 0]);
	expect(sketchNormal({ plane: 'face' })).toEqual([0, 0, 1]);
	expect(namedSketchFrame('yz').normal).toEqual([1, 0, 0]);
	expect(namedSketchFrame('xz').normal).toEqual([0, -1, 0]);
	expect(namedSketchFrame('xy').normal).toEqual([0, 0, 1]);
});

test('a saved plane offset still lifts the sketch, and writing a pose clears it', () => {
	const pose = sketchPose({ id: 'sketch-1', plane: 'xz' }, { 'sketch-1.offset': 4, 'sketch-1.y': 1, 'sketch-1.rz': 15 });
	expect(pose.y).toBe(-3);
	expect(pose.rz).toBe(15);
	expect(sketchPoseParameters({ id: 'sketch-1' }, pose)['sketch-1.offset']).toBe(0);
	expect(posedSketchFrame({ id: 'sketch-1', plane: 'xy' }, {})).toBeUndefined();
	const face = { origin: [1, 2, 3], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] };
	expect(posedSketchFrame({ id: 'sketch-1', plane: 'face', frame: face }, {})).toBe(face);
	expect(posedSketchFrame({ id: 'sketch-1', plane: 'xy' }, { 'sketch-1.z': 6 })?.origin).toEqual([0, 0, 6]);
	const turned = posedSketchFrame({ id: 'sketch-1', plane: 'xy' }, { 'sketch-1.rz': 90 });
	expect(turned?.x[1]).toBeCloseTo(1, 5);
	expect(turned?.normal[2]).toBeCloseTo(1, 5);
});
