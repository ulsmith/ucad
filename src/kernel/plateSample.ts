import { CadDocument } from '@/types/model';
import { identityPlacement } from '@/kernel/placementMath';
import { defaultSketch } from '@/kernel/Sketch';
import { RIB_WALL, LOFT_TOP } from './plateShared';
import { hookPath, rectangleLoop } from './plateCompile';
export function createPlate(id: string, name = 'Plate'): CadDocument {
	return {
		id,
		name,
		kernel: 'opencascade',
		version: 1,
		parameters: { width: 80, depth: 50, thickness: 4, hole: 5.2, fillet: 1 },
		bodies: [{ id: 'body-1', features: ['sketch-1', 'extrude-1', 'hole-1', 'fillet-1'], placement: identityPlacement() }],
		features: [
			{ id: 'sketch-1', type: 'sketch', plane: 'xy', ...defaultSketch(80, 50, 5.2) },
			{ id: 'extrude-1', type: 'extrude', sketch: 'sketch-1', distance: 'thickness' },
			{ id: 'hole-1', type: 'hole', face: 'extrude-1.end', profile: 'circle-1' },
			{ id: 'fillet-1', type: 'fillet', edge: 'hole-1.rim', radius: 'fillet' },
		],
		topology: { faces: [], edges: [] },
		mesh: { positions: [], indices: [] },
		layer: { z: 0, loops: [] },
		print: { layerHeight: 0.2, lineWidth: 0.45, walls: 2, infill: 3 },
		updated: new Date().toISOString(),
	};
}

export function createBracket(id: string, name = 'Bracket'): CadDocument {
	const width = 80;
	const depth = 50;
	const hole = 4;
	return {
		id,
		name,
		kernel: 'opencascade',
		version: 1,
		parameters: { width, depth, thickness: 4, hole, fillet: 1, rib: 18, chamfer: 1, spacing: 16 },
		bodies: [{ id: 'body-1', features: ['sketch-1', 'extrude-1', 'sketch-2', 'extrude-2', 'sketch-3', 'revolve-1', 'cut-1', 'pattern-1', 'mirror-1', 'chamfer-1'], placement: identityPlacement() }],
		features: [
			{ id: 'sketch-1', type: 'sketch', plane: 'xy', ...defaultSketch(width, depth, hole, 16, -12) },
			{ id: 'extrude-1', type: 'extrude', sketch: 'sketch-1', distance: 'thickness' },
			{ id: 'sketch-2', type: 'sketch', plane: 'xy', ...ribSketch(width, depth) },
			{ id: 'extrude-2', type: 'extrude', sketch: 'sketch-2', distance: 'rib' },
			{ id: 'sketch-3', type: 'sketch', plane: 'xz', ...bossSketch() },
			{ id: 'revolve-1', type: 'revolve', sketch: 'sketch-3', axis: 'z', plane: 'xz' },
			{ id: 'cut-1', type: 'cut', face: 'extrude-1.end', profile: 'circle-1', sketch: 'sketch-1' },
			{ id: 'pattern-1', type: 'pattern', feature: 'cut-1', count: 2, spacing: 'spacing', direction: 'x' },
			{ id: 'mirror-1', type: 'mirror', feature: 'pattern-1', plane: 'yz' },
			{ id: 'chamfer-1', type: 'chamfer', edge: 'extrude-2.crest', distance: 'chamfer' },
		],
		topology: { faces: [], edges: [] },
		mesh: { positions: [], indices: [] },
		layer: { z: 0, loops: [] },
		print: { layerHeight: 0.2, lineWidth: 0.45, walls: 2, infill: 3 },
		updated: new Date().toISOString(),
	};
}

export function createHook(id: string, name = 'Hook'): CadDocument {
	const width = 56;
	const thickness = 18;
	const hole = 6;
	return {
		id,
		name,
		kernel: 'opencascade',
		version: 1,
		parameters: { width, depth: 20, thickness, hole, fillet: 1 },
		bodies: [{ id: 'body-1', features: ['sketch-1', 'sweep-1'], placement: identityPlacement() }],
		features: [
			{ id: 'sketch-1', type: 'sketch', plane: 'xz', ...hookSketch(width, thickness) },
			{ id: 'sweep-1', type: 'sweep', sketch: 'sketch-1', radius: 'hole' },
		],
		topology: { faces: [], edges: [] },
		mesh: { positions: [], indices: [] },
		layer: { z: 0, loops: [] },
		print: { layerHeight: 0.2, lineWidth: 0.45, walls: 2, infill: 3 },
		updated: new Date().toISOString(),
	};
}

export function createBlend(id: string, name = 'Blend'): CadDocument {
	const width = 40;
	const depth = 30;
	const thickness = 16;
	return {
		id,
		name,
		kernel: 'opencascade',
		version: 1,
		parameters: { width, depth, thickness, hole: 4, fillet: 1 },
		bodies: [{ id: 'body-1', features: ['sketch-1', 'sketch-2', 'loft-1'], placement: identityPlacement() }],
		features: [
			{ id: 'sketch-1', type: 'sketch', plane: 'xy', ...rectangleSketch(width, depth) },
			{ id: 'sketch-2', type: 'sketch', plane: 'xy', ...rectangleSketch(width * LOFT_TOP, depth * LOFT_TOP, 't') },
			{ id: 'loft-1', type: 'loft', sketches: ['sketch-1', 'sketch-2'], distance: 'thickness' },
		],
		topology: { faces: [], edges: [] },
		mesh: { positions: [], indices: [] },
		layer: { z: 0, loops: [] },
		print: { layerHeight: 0.2, lineWidth: 0.45, walls: 2, infill: 3 },
		updated: new Date().toISOString(),
	};
}

export function hookSketch(width: number, thickness: number) {
	const path = hookPath(width, thickness);
	return {
		points: [
			{ id: 'a', x: path[0].x, y: path[0].y, fixed: true },
			{ id: 'b', x: path[1].x, y: path[1].y },
			{ id: 'c', x: path[2].x, y: path[2].y },
		],
		entities: [
			{ id: 'run', type: 'line' as const, a: 'a', b: 'b' },
			{ id: 'bend', type: 'arc' as const, a: 'b', b: 'c', sagitta: path[2].sagitta || 0 },
		],
		constraints: [],
		profiles: [{ id: 'path', role: 'outer' as const, entities: ['run', 'bend'] }],
	};
}

export function rectangleSketch(width: number, depth: number, prefix = '') {
	const loop = rectangleLoop(width, depth);
	const ids = ['sw', 'se', 'ne', 'nw'].map((id) => `${prefix}${id}`);
	return {
		points: ids.map((id, index) => ({ id, x: loop[index].x, y: loop[index].y })),
		entities: [
			{ id: `${prefix}bottom`, type: 'line' as const, a: ids[0], b: ids[1] },
			{ id: `${prefix}right`, type: 'line' as const, a: ids[1], b: ids[2] },
			{ id: `${prefix}top`, type: 'line' as const, a: ids[2], b: ids[3] },
			{ id: `${prefix}left`, type: 'line' as const, a: ids[3], b: ids[0] },
		],
		constraints: [],
		profiles: [{ id: `${prefix}outer`, role: 'outer' as const, entities: [`${prefix}bottom`, `${prefix}right`, `${prefix}top`, `${prefix}left`] }],
	};
}

export function ribSketch(width: number, depth: number) {
	const halfWidth = width / 2;
	const halfDepth = depth / 2;
	const inner = halfDepth - RIB_WALL;
	return {
		points: [
			{ id: 'rsw', x: -halfWidth, y: inner, fixed: true },
			{ id: 'rse', x: halfWidth, y: inner, fixed: true },
			{ id: 'rne', x: halfWidth, y: halfDepth, fixed: true },
			{ id: 'rnw', x: -halfWidth, y: halfDepth, fixed: true },
		],
		entities: [
			{ id: 'rib-bottom', type: 'line' as const, a: 'rsw', b: 'rse' },
			{ id: 'rib-right', type: 'line' as const, a: 'rse', b: 'rne' },
			{ id: 'rib-top', type: 'line' as const, a: 'rne', b: 'rnw' },
			{ id: 'rib-left', type: 'line' as const, a: 'rnw', b: 'rsw' },
		],
		constraints: [],
		profiles: [{ id: 'rib', role: 'outer' as const, entities: ['rib-bottom', 'rib-right', 'rib-top', 'rib-left'] }],
	};
}

export function bossSketch() {
	return {
		points: [
			{ id: 'b0', x: 6, y: 0, fixed: true },
			{ id: 'b1', x: 10, y: 0, fixed: true },
			{ id: 'b2', x: 10, y: 12, fixed: true },
			{ id: 'b3', x: 6, y: 12, fixed: true },
		],
		entities: [
			{ id: 'b-bottom', type: 'line' as const, a: 'b0', b: 'b1' },
			{ id: 'b-outer', type: 'line' as const, a: 'b1', b: 'b2' },
			{ id: 'b-top', type: 'line' as const, a: 'b2', b: 'b3' },
			{ id: 'b-inner', type: 'line' as const, a: 'b3', b: 'b0' },
		],
		constraints: [],
		profiles: [{ id: 'boss', role: 'outer' as const, entities: ['b-bottom', 'b-outer', 'b-top', 'b-inner'] }],
	};
}
