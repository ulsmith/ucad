import { Parameters, SketchFeature, SketchFrame } from '@/types/model';
import { posedSketchFrame } from '@/kernel/sketchPose';
import { RebuildError } from '@/kernel/RebuildError';
export const RIB_WALL = 8;

export const LOFT_TOP = 0.55;

export { RebuildError };

export function namedFrame(plane: SketchFeature['plane']): SketchFrame {
	if (plane === 'yz') return { origin: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], normal: [1, 0, 0] };
	if (plane === 'xz') return { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], normal: [0, -1, 0] };
	return { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] };
}

export function sketchFrame(sketch: SketchFeature, parameters: Parameters): SketchFrame | undefined {
	return posedSketchFrame(sketch, parameters);
}

export function add(a: number[], b: number[]): number[] {
	return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
