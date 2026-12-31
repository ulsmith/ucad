import { expect, test } from '@jest/globals';
import { absorbBodyPlacement, boundsCenter, carryGroupPoses, featureLocalCenter, featureTurnPivot, followTrims, groupLeaves, groupWorldCenter, isGroupFeature, moveGroup, orbitPose, pivotOffset, settledPose, solidCenter, worldPivot } from '@/kernel/compoundMove';
import { applyPoint } from '@/kernel/placementMath';

test('a group is a diff, merge, or intersect, and a pose orbits its pivot', () => {
	expect(isGroupFeature(null)).toBe(false);
	expect(isGroupFeature({ type: 'diff' })).toBe(true);
	expect(orbitPose({ x: 1, y: 0, z: 0 }, { rz: 90 }, { x: 0, y: 0, z: 0 }).y).toBeCloseTo(1, 4);
	expect(settledPose({ x: 1 }, { x: 3 }, null).x).toBe(3);
	expect(settledPose({ x: 1, y: 0, z: 0 }, { x: 1, rx: 90 }, { x: 0, y: 0, z: 0 }).rx).toBe(90);
	expect(settledPose(null, { x: Number.NaN }, null).x).toBe(0);
	const held = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 90 };
	const pivot = applyPoint(held, [10, 0, 0]);
	const turned = settledPose(held, { ...held, rx: 15 }, { x: pivot[0], y: pivot[1], z: pivot[2] });
	const still = applyPoint(turned, [10, 0, 0]);
	expect(still[0]).toBeCloseTo(pivot[0], 4);
	expect(still[1]).toBeCloseTo(pivot[1], 4);
	expect(still[2]).toBeCloseTo(pivot[2], 4);
});

test('centres follow the solid, and a turn pivot uses the stored offset', () => {
	expect(solidCenter('cube', { width: 10, depth: 8, height: 6 })).toEqual({ x: 5, y: 4, z: 3 });
	expect(solidCenter('cylinder', { height: 10 })?.z).toBe(5);
	expect(solidCenter('pyramid', { height: 20 })?.z).toBe(10);
	expect(solidCenter('sphere', { radius: 4 })?.z).toBe(4);
	expect(solidCenter('torus', { inner: 2 })?.z).toBe(2);
	expect(solidCenter('note', {})).toBeNull();
	expect(boundsCenter(null)).toBeNull();
	expect(boundsCenter([Number.NaN])).toBeNull();
	expect(boundsCenter([0, 0, 0, 10, 4, 2])).toEqual({ x: 5, y: 2, z: 1 });
	expect(worldPivot({ x: 1, y: 0, z: 0 }, { x: 1 }, { x: 4, rz: 90 }).y).toBeCloseTo(2, 4);
	expect(pivotOffset({ 'cube-1.px': 2 }, 'cube-1').x).toBe(2);
	expect(featureLocalCenter(null, {})).toBeNull();
	expect(featureLocalCenter({ id: 'cube-1', type: 'cube', width: 'cube-1.width' }, { 'cube-1.width': 10 })?.x).toBe(5);
	const features = [
		{ id: 'cube-1', type: 'cube', width: 'cube-1.width', height: 'cube-1.height', depth: 'cube-1.depth' },
		{ id: 'fillet-1', type: 'fillet', edge: 'cube-1.edge' },
		{ id: 'merge-1', type: 'merge', target: 'cube-1', tool: 'cube-2', tools: ['cube-2'] },
		{ id: 'cube-2', type: 'cube' },
	];
	expect(groupLeaves(features, 'fillet-1')).toEqual(['cube-1']);
	expect(groupLeaves(features, 'merge-1').sort()).toEqual(['cube-1', 'cube-2']);
	expect(groupLeaves(features, 'merge-1', new Set(['merge-1']))).toEqual([]);
	expect(groupWorldCenter(features, { 'cube-1.width': 10, 'cube-1.depth': 10, 'cube-1.height': 10 }, 'missing')).toBeNull();
	expect(groupWorldCenter(features, { 'cube-1.width': 10, 'cube-1.depth': 10, 'cube-1.height': 10 }, 'merge-1')?.x).toBeGreaterThan(0);
	expect(featureTurnPivot(null, 'cube-1')).toBeNull();
	expect(featureTurnPivot({ features, parameters: {} }, 'nope')).toBeNull();
	expect(featureTurnPivot({ features, parameters: { 'cube-1.width': 10, 'cube-1.depth': 10, 'cube-1.height': 10, 'merge-1.px': 1 } }, 'merge-1')?.x).toBeGreaterThan(0);
	expect(featureTurnPivot({ features: [{ id: 'note', type: 'import' }], parameters: {} }, 'note')).toBeNull();
});

test('moving a group writes the same slide onto each solid', () => {
	const document = {
		features: [
			{ id: 'cube-1', type: 'cube', width: 'cube-1.width', depth: 'cube-1.depth', height: 'cube-1.height' },
			{ id: 'cube-2', type: 'cube' },
			{ id: 'chamfer-1', type: 'chamfer', edge: 'cube-1.edge', edges: [{ at: [0, 0, 0], along: [1, 0, 0], amount: '1' }] },
			{ id: 'merge-1', type: 'merge', target: 'cube-1', tool: 'cube-2' },
			{ id: 'note', type: 'import' },
		],
		parameters: { 'cube-1.width': 10, 'cube-1.depth': 10, 'cube-1.height': 10 },
	};
	expect(moveGroup(document, 'note', { x: 1 }, null).parameters['note.x']).toBeUndefined();
	const moved = moveGroup(document, 'merge-1', { x: 5, y: 0, z: 0, rx: 0, ry: 0, rz: 90 }, { x: 0, y: 0, z: 0 });
	expect(moved.parameters['cube-1.x']).toBeDefined();
	expect(moved.parameters['merge-1.carried']).toBe(1);
	expect(moved.features.find((feature) => feature.id === 'chamfer-1').edges[0].at).not.toEqual([0, 0, 0]);
	followTrims(document.features, ['cube-1'], { x: 1, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, { x: 0, y: 0, z: 0 });
	const old = {
		features: [
			{ id: 'cube-1', type: 'cube' },
			{ id: 'merge-1', type: 'merge', target: 'cube-1', tool: 'missing', x: 'merge-1.x', tools: [] },
			{ id: 'merge-2', type: 'merge', target: 'merge-1' },
		],
		parameters: { 'merge-1.x': 4 },
	};
	carryGroupPoses(old);
	expect(old.parameters['merge-1.carried']).toBe(1);
	expect(old.parameters['cube-1.x']).toBe(4);
	expect(old.parameters['merge-2.carried']).toBe(1);
	const stuck = {
		features: [
			{ id: 'merge-1', type: 'merge', target: 'merge-2' },
			{ id: 'merge-2', type: 'merge', target: 'merge-1' },
		],
		parameters: {},
	};
	carryGroupPoses(stuck);
	expect(stuck.parameters['merge-1.carried']).toBeUndefined();
});

test('moving a chamfered diff carries the picked edges', () => {
	const document = {
		features: [
			{ id: 'cube-1', type: 'cube' },
			{ id: 'cube-2', type: 'cube' },
			{ id: 'diff-1', type: 'diff', target: 'cube-1', tool: 'cube-2' },
			{ id: 'chamfer-1', type: 'chamfer', edge: 'diff-1.edge', edges: [{ at: [0, 0, 0], along: [0, 0, 1], amount: '1' }] },
		],
		parameters: {},
	};
	const moved = moveGroup(document, 'diff-1', { x: 100, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, { x: 0, y: 0, z: 0 });
	expect(moved.features.find((feature) => feature.id === 'chamfer-1').edges[0].at).toEqual([100, 0, 0]);
	followTrims(document.features, ['cube-1'], { x: 100, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, { x: 0, y: 0, z: 0 });
	expect(document.features.find((feature) => feature.id === 'chamfer-1').edges[0].at).toEqual([0, 0, 0]);
});

test('a body placement folds into the solids and then clears', () => {
	const document = {
		features: [
			{ id: 'cube-1', type: 'cube' },
			{ id: 'sketch-1', type: 'sketch' },
		],
		parameters: { 'body-1.px': 2 },
	};
	const idle = { id: 'body-1', features: ['cube-1'], placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } };
	absorbBodyPlacement(null, idle);
	absorbBodyPlacement(document, idle);
	expect(document.parameters['cube-1.x']).toBeUndefined();
	const body = { id: 'body-1', features: ['cube-1', 'sketch-1', 'missing'], placement: { x: 3, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } };
	absorbBodyPlacement(document, body, ['cube-1']);
	expect(document.parameters['cube-1.x']).toBe(3);
	expect(body.placement.x).toBe(0);
	expect(document.parameters['body-1.px']).toBeUndefined();
	const blocked = {
		features: [{ id: 'merge-1', type: 'merge' }, { id: 'cube-1', type: 'cube' }],
		parameters: {},
	};
	const held = { id: 'body-2', features: ['merge-1', 'cube-1'], placement: { x: 1, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } };
	absorbBodyPlacement(blocked, held);
	expect(held.placement.x).toBe(1);
});
