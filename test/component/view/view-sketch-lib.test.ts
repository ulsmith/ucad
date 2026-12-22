/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { advanceCenterArc, arcSamples, at, bendFree, cloneSketch, curveFit, draftSize, outerPoints, placedFrame, segmentDistance, snapLabel, snapNote } from '@/component/view/view-sketch-lib';

const sketch = {
	points: [
		{ id: 'a', x: 0, y: 0 },
		{ id: 'b', x: 10, y: 0 },
		{ id: 'c', x: 10, y: 8 },
	],
	entities: [
		{ id: 'line-1', type: 'line', a: 'a', b: 'b' },
		{ id: 'line-2', type: 'line', a: 'b', b: 'c' },
	],
	profiles: [{ role: 'outer', entities: ['line-1', 'line-2'] }],
};

test('sketch helpers measure a draft, keep outer points, and place a frame', () => {
	expect(segmentDistance({ x: 5, y: 2 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(2);
	expect(cloneSketch(sketch)).toEqual(sketch);
	expect(at(sketch, 'missing')).toEqual({ x: 0, y: 0 });
	expect([...outerPoints(sketch)].sort()).toEqual(['a', 'b', 'c']);
	expect(outerPoints({ ...sketch, profiles: [] }).size).toBe(0);
	expect(curveFit(sketch, { points: ['a', 'b'] })).toEqual([{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 10, y: 0 }]);
	expect(arcSamples(sketch, { a: 'a', b: 'b', sagitta: 2 }).length).toBeGreaterThan(2);
	expect(advanceCenterArc({ start: { x: 0, y: 0 }, angle: 0, sweep: 0 }, { x: 0, y: 0 }).sweep).toBe(0);
	expect(draftSize({ tool: 'circle', start: { x: 0, y: 0 } }, { x: 5, y: 0 })).toMatch(/Diameter/);
	expect(draftSize({ tool: 'rectangle', start: { x: 0, y: 0 } }, { x: 4, y: 3 })).toMatch(/×/);
	expect(draftSize({ tool: 'polygon', start: { x: 0, y: 0 } }, { x: 6, y: 0 })).toMatch(/6 sides/);
	expect(draftSize({ tool: 'arc', start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }, { x: 5, y: 4 })).toMatch(/Bulge/);
	expect(draftSize({ tool: 'curve', start: { x: 0, y: 0 } }, { x: 3, y: 4 })).toMatch(/Length/);
	expect(draftSize({ tool: 'arc', start: { x: 0, y: 0 } }, { x: 3, y: 4 })).toMatch(/Chord/);
	expect(draftSize({ tool: 'center-arc', start: { x: 0, y: 0 }, end: { x: 8, y: 0 }, sweep: Math.PI / 2 }, { x: 0, y: 8 })).toMatch(/sweep/);
	expect(draftSize({ tool: 'center-arc', start: { x: 0, y: 0 } }, { x: 8, y: 0 })).toMatch(/Radius/);
	expect(draftSize({ tool: 'line', start: { x: 0, y: 0 } }, { x: 3, y: 4, snapped: 'point' })).toMatch(/on a point/);
	expect(bendFree({ snapped: 'point' })).toBe(false);
	expect(bendFree({ snapped: 'grid' })).toBe(true);
	expect(snapNote('10 mm', { snapped: 'mid' })).toMatch(/midpoint/);
	expect(snapLabel({ snapped: 'edge' })).toMatch(/edge/);
	expect(snapLabel({ snapped: 'origin' })).toMatch(/point/);
	const frame = { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] };
	expect(placedFrame(frame, null)).toBe(frame);
	expect(placedFrame(frame, { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 })).toBe(frame);
	const moved = placedFrame(frame, { x: 4, y: 0, z: 0, rx: 0, ry: 0, rz: 0 });
	expect(moved.origin[0]).toBe(4);
});
