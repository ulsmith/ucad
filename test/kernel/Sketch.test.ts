import { expect, test } from '@jest/globals';
import { createPlate } from '@/kernel/Plate';
import { applyCommand, createBlank } from '@/kernel/Part';
import { prepareFont } from '@/kernel/textOutline';
import { editSketch, ensureSketch, holeCircle, plateLoop, sealProfile, sketchPath, sketchReady, solveSketch } from '@/kernel/Sketch';
import { polygonCorners, rectangleCorners, regionLoop, sketchRegions } from '@/kernel/SketchItems';
import { RebuildError } from '@/kernel/RebuildError';
import type { CadDocument, SketchFeature } from '@/types/model';

test('a new sketch accepts a line, a circle, and a rectangle', () => {
	const document = applyCommand(createBlank('part-1', 'Part'), { command: 'sketch' });
	expect(sketchReady(document)).toBe(true);
	const sketch = document.features[0].id;
	const lined = editSketch(document, { sketch, line: { x1: 0, y1: 0, x2: 12, y2: 0 } });
	const drawing = lined.features[0] as SketchFeature;
	expect(drawing.items?.some((item) => item.kind === 'line')).toBe(true);
	const circled = editSketch(lined, { sketch, circle: { x: 4, y: 4, radius: 2 } });
	expect((circled.features[0] as SketchFeature).items?.some((item) => item.kind === 'circle')).toBe(true);
	const boxed = editSketch(circled, { sketch, rectangle: { x1: 0, y1: 0, x2: 8, y2: 5 } });
	expect((boxed.features[0] as SketchFeature).items?.some((item) => item.kind === 'rectangle')).toBe(true);
	expect(() => editSketch(boxed, { sketch, line: { x1: 0, y1: 0, x2: 0.01, y2: 0 } })).toThrow(RebuildError);
	expect(() => editSketch(boxed, { sketch, circle: { x: 0, y: 0, radius: 0 } })).toThrow(/radius/);
});

test('a plate sketch solves, loops, and reports its hole', () => {
	const plate = createPlate('plate-1', 'Plate');
	expect(sketchReady(plate)).toBe(true);
	const solved = solveSketch(structuredClone(plate));
	const sketch = solved.features[0] as SketchFeature;
	sealProfile(sketch);
	expect(sketch.profiles.find((profile) => profile.role === 'outer')?.entities.length).toBeGreaterThan(2);
	expect(plateLoop(sketch).length).toBeGreaterThan(2);
	expect(holeCircle(solved).radius).toBeCloseTo(2.6);
	const dragged = editSketch(structuredClone(plate), { drag: { point: 'se', x: 50, y: -30 } });
	expect(dragged.parameters.width).toBe(100);
	expect(sketchPath(sketch).length).toBeGreaterThan(1);
});

test('a hole without a drawing still receives the default circle', () => {
	const document = createBlank('part-1', 'Part');
	document.parameters = { width: 40, depth: 20, thickness: 4, hole: 6, fillet: 1 };
	document.features.push({ id: 'hole-1', type: 'hole', face: 'extrude-1.end', profile: '' });
	const next = ensureSketch(document);
	const hole = next.features.find((feature) => feature.type === 'hole');
	expect(hole && hole.type === 'hole' && hole.profile).toBe('circle-1');
	expect(sketchReady(next)).toBe(false);
});

/** A new sketch on an empty part. */
function drawing(): CadDocument {
	return applyCommand(createBlank('part-1', 'Part'), { command: 'sketch' });
}

/** The only sketch on the part. */
function sketchOf(document: CadDocument): SketchFeature {
	return document.features[0] as SketchFeature;
}

test('lines, arcs, curves, and closed shapes can be drawn and changed', async () => {
	await prepareFont();
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 0, y1: 0, x2: 10, y2: 0 } });
	document = editSketch(document, { sketch, arc: { x1: 0, y1: 0, x2: 10, y2: 0, x3: 5, y3: 4 } });
	document = editSketch(document, { sketch, curve: { points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 4 }] } });
	document = editSketch(document, { sketch, curvePoint: { item: 'curve-1', x: 5, y: 0 } });
	document = editSketch(document, { sketch, polygon: { x: 0, y: 0, radius: 8, sides: 5 } });
	document = editSketch(document, { sketch, text: { letters: 'Hi', x: 0, y: 0, size: 8 } });
	document = editSketch(document, { sketch, letters: { item: 'text-1', text: 'Go' } });
	document = editSketch(document, { sketch, drag: { point: 'line-1-p1', x: 4, y: 6 } });
	document = editSketch(document, { sketch, shift: { points: [{ id: 'line-1-p0', x: 1, y: 2 }] } });
	document = editSketch(document, { sketch, constraint: { type: 'horizontal', line: 'line-1-e0' } });
	const items = sketchOf(document).items || [];
	expect(items.map((item) => item.kind)).toEqual(expect.arrayContaining(['line', 'arc', 'curve', 'polygon', 'text']));
	expect(items.find((item) => item.kind === 'curve' && item.id === 'curve-1')).toMatchObject({ count: 4 });
	expect(items.find((item) => item.kind === 'text')?.text).toBe('Go');
	expect(document.parameters['sketch-1.line-1.y1']).toBe(2);
	expect(document.parameters['sketch-1.line-1.y2']).toBe(8);
	expect(sketchOf(document).constraints.some((constraint) => constraint.type === 'horizontal')).toBe(true);
	expect(rectangleCorners(0, 0, 10, 4, 0)).toHaveLength(4);
	expect(polygonCorners(0, 0, 8, 5, 0)).toHaveLength(5);
	expect(() => editSketch(document, { sketch, text: { letters: '', x: 0, y: 0, size: 8 } })).toThrow(RebuildError);
	expect(() => editSketch(document, { sketch, text: { letters: 'Hi', x: 0, y: 0, size: 0.2 } })).toThrow(/at least 1/);
});

test('closed shapes can be offset, mirrored, combined, and trimmed', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, circle: { x: 4, y: 4, radius: 3 } });
	document = editSketch(document, { sketch, rectangle: { x1: 0, y1: 0, x2: 10, y2: 6 } });
	document = editSketch(document, { sketch, rectangle: { x1: 2, y1: 1, x2: 6, y2: 4 } });
	document = editSketch(document, { sketch, offset: { distance: 1, item: 'circle-1' } });
	document = editSketch(document, { sketch, mirror: { items: ['rect-1'] } });
	document = editSketch(document, { sketch, turn: { item: 'rect-1', angle: 90 } });
	document = editSketch(document, { sketch, combine: { kind: 'diff', target: 'rect-1', tools: ['rect-2'] } });
	const regions = sketchRegions(sketchOf(document), document.parameters);
	expect(regions.some((region) => 'op' in region && region.op === 'diff')).toBe(true);
	const circle = regions.find((region) => 'circle' in region);
	expect(circle && regionLoop(circle)).toHaveLength(64);
	const combo = regions.find((region) => 'op' in region);
	if (combo) expect(() => regionLoop(combo)).toThrow(/plain closed shape/);
	let trimmed = drawing();
	trimmed = editSketch(trimmed, { line: { x1: 0, y1: 0, x2: 10, y2: 0 } });
	trimmed = editSketch(trimmed, { line: { x1: 5, y1: -5, x2: 5, y2: 5 } });
	trimmed = editSketch(trimmed, { trim: { line: 'line-1-e0', x: 2, y: 0 } });
	expect(trimmed.parameters['sketch-1.line-1.x1']).toBe(5);
	document = editSketch(document, { sketch, remove: { item: 'diff-1' } });
	expect(sketchOf(document).items?.some((item) => item.kind === 'diff')).toBe(false);
	expect(() => editSketch(document, { sketch, offset: { distance: 0 } })).toThrow(/distance/);
	expect(() => editSketch(document, { sketch, mirror: { items: [] } })).toThrow(RebuildError);
});

test('a sketch item can move among the other shapes', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 0, y1: 0, x2: 10, y2: 0 } });
	document = editSketch(document, { sketch, circle: { x: 4, y: 4, radius: 2 } });
	document = editSketch(document, { sketch, order: { item: 'circle-1', before: 'line-1' } });
	expect((sketchOf(document).items || []).map((item) => item.id)).toEqual(['circle-1', 'line-1']);
	document = editSketch(document, { sketch, order: { item: 'circle-1', before: '' } });
	expect((sketchOf(document).items || []).map((item) => item.id)).toEqual(['line-1', 'circle-1']);
});

test('a snapped end stays joined when the shared point moves', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 0, y1: 0, x2: 10, y2: 0 } });
	document = editSketch(document, { sketch, line: { x1: 10, y1: 0, x2: 10, y2: 8 } });
	expect(sketchOf(document).constraints.some((constraint) => constraint.type === 'coincident')).toBe(true);
	document = editSketch(document, { sketch, drag: { point: 'line-1-p1', x: 12, y: 3 } });
	expect(document.parameters['sketch-1.line-1.x2']).toBe(12);
	expect(document.parameters['sketch-1.line-1.y2']).toBe(3);
	expect(document.parameters['sketch-1.line-2.x1']).toBe(12);
	expect(document.parameters['sketch-1.line-2.y1']).toBe(3);
});

test('a distance and an angle become named sizes, and drop removes them', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 0, y1: 0, x2: 10, y2: 0 } });
	document = editSketch(document, { sketch, line: { x1: 0, y1: 0, x2: 0, y2: 8 } });
	document = editSketch(document, { sketch, constraint: { type: 'distance', a: 'line-1-p0', b: 'line-1-p1', value: 10 } });
	document = editSketch(document, { sketch, constraint: { type: 'angle', a: 'line-1-e0', b: 'line-2-e0', value: 90 } });
	const distance = sketchOf(document).constraints.find((constraint) => constraint.type === 'distance' && typeof constraint.value === 'string' && constraint.value.startsWith('sketch-1.c'));
	const angle = sketchOf(document).constraints.find((constraint) => constraint.type === 'angle');
	expect(distance && typeof distance.value === 'string' ? document.parameters[distance.value] : 0).toBe(10);
	expect(angle && typeof angle.value === 'string' ? document.parameters[angle.value] : 0).toBe(90);
	document = editSketch(document, { sketch, drop: { constraint: String(distance?.id || '') } });
	expect(sketchOf(document).constraints.some((constraint) => constraint.id === distance?.id)).toBe(false);
	expect(distance && typeof distance.value === 'string' ? document.parameters[distance.value] : 1).toBeUndefined();
	expect(() => editSketch(document, { sketch, drop: { constraint: 'missing' } })).toThrow(/not on this sketch/);
});

test('dropping a coincident lets each end move on its own', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 0, y1: 0, x2: 10, y2: 0 } });
	document = editSketch(document, { sketch, line: { x1: 10, y1: 0, x2: 10, y2: 8 } });
	const join = sketchOf(document).constraints.find((constraint) => constraint.type === 'coincident' && ((constraint.a === 'line-1-p1' && constraint.b === 'line-2-p0') || (constraint.a === 'line-2-p0' && constraint.b === 'line-1-p1')));
	expect(join?.id).toBeTruthy();
	document = editSketch(document, { sketch, drop: { constraint: String(join?.id || '') } });
	document = editSketch(document, { sketch, drag: { point: 'line-1-p1', x: 14, y: 2 } });
	expect(document.parameters['sketch-1.line-1.x2']).toBe(14);
	expect(document.parameters['sketch-1.line-2.x1']).toBe(10);
});

test('dropping a lock frees the point it held', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 0, y1: 0, x2: 10, y2: 0 } });
	document = editSketch(document, { sketch, constraint: { type: 'lock', point: 'line-1-p1' } });
	expect(sketchOf(document).points.find((point) => point.id === 'line-1-p1')?.fixed).toBe(true);
	const held = sketchOf(document).constraints.find((constraint) => constraint.type === 'lock' && constraint.point === 'line-1-p1');
	document = editSketch(document, { sketch, drop: { constraint: String(held?.id || '') } });
	expect(sketchOf(document).points.find((point) => point.id === 'line-1-p1')?.fixed).toBeFalsy();
});

/** Length of a sketch line from its stored ends. */
function lineLength(document: CadDocument, id: string): number {
	return Math.hypot(document.parameters[`sketch-1.${id}.x2`] - document.parameters[`sketch-1.${id}.x1`], document.parameters[`sketch-1.${id}.y2`] - document.parameters[`sketch-1.${id}.y1`]);
}

/** Direction cross product of two sketch lines, near zero when they are parallel. */
function lineCross(document: CadDocument, a: string, b: string): number {
	const ax = document.parameters[`sketch-1.${a}.x2`] - document.parameters[`sketch-1.${a}.x1`];
	const ay = document.parameters[`sketch-1.${a}.y2`] - document.parameters[`sketch-1.${a}.y1`];
	const bx = document.parameters[`sketch-1.${b}.x2`] - document.parameters[`sketch-1.${b}.x1`];
	const by = document.parameters[`sketch-1.${b}.y2`] - document.parameters[`sketch-1.${b}.y1`];
	return ax * by - ay * bx;
}

test('adding parallel keeps the first line and the second length', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 0, y1: 0, x2: 20, y2: 2 } });
	document = editSketch(document, { sketch, line: { x1: 0, y1: 8, x2: 12, y2: 10 } });
	document = editSketch(document, { sketch, constraint: { type: 'parallel', a: 'line-1-e0', b: 'line-2-e0' } });
	document = solveSketch(document, ['sketch-1:line-1'], true);
	expect(document.parameters['sketch-1.line-1.x2']).toBe(20);
	expect(document.parameters['sketch-1.line-1.y2']).toBe(2);
	expect(lineLength(document, 'line-2')).toBeCloseTo(Math.hypot(12, 2));
	expect(lineCross(document, 'line-1', 'line-2')).toBeCloseTo(0);
});

test('editing a parallel driver keeps the slave length', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 0, y1: 0, x2: 20, y2: 2 } });
	document = editSketch(document, { sketch, line: { x1: 0, y1: 8, x2: 12, y2: 10 } });
	document = editSketch(document, { sketch, constraint: { type: 'parallel', a: 'line-1-e0', b: 'line-2-e0' } });
	document = solveSketch(document, ['sketch-1:line-1'], true);
	const before = lineLength(document, 'line-2');
	document.parameters['sketch-1.line-1.x2'] = 36;
	document.parameters['sketch-1.line-1.y2'] = 10;
	document = solveSketch(document, ['sketch-1:line-1']);
	expect(document.parameters['sketch-1.line-1.x2']).toBe(36);
	expect(document.parameters['sketch-1.line-1.y2']).toBe(10);
	expect(lineLength(document, 'line-2')).toBeCloseTo(before);
	expect(lineCross(document, 'line-1', 'line-2')).toBeCloseTo(0);
	document.parameters['sketch-1.line-1.x2'] = 8;
	document.parameters['sketch-1.line-1.y2'] = -4;
	document = solveSketch(document, ['sketch-1:line-1']);
	expect(lineLength(document, 'line-2')).toBeCloseTo(before);
	expect(lineCross(document, 'line-1', 'line-2')).toBeCloseTo(0);
});

test('adding horizontal keeps the line length', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 0, y1: 0, x2: 10, y2: 4 } });
	document = editSketch(document, { sketch, constraint: { type: 'horizontal', line: 'line-1-e0' } });
	document = solveSketch(document, ['sketch-1:line-1'], true);
	expect(document.parameters['sketch-1.line-1.y1']).toBeCloseTo(document.parameters['sketch-1.line-1.y2']);
	expect(lineLength(document, 'line-1')).toBeCloseTo(Math.hypot(10, 4));
});

test('a perpendicular slave keeps its length when the driver turns', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 0, y1: 0, x2: 10, y2: 0 } });
	document = editSketch(document, { sketch, line: { x1: 0, y1: 6, x2: 0, y2: 14 } });
	document = editSketch(document, { sketch, constraint: { type: 'perpendicular', a: 'line-1-e0', b: 'line-2-e0' } });
	document = solveSketch(document, ['sketch-1:line-1'], true);
	const before = lineLength(document, 'line-2');
	document.parameters['sketch-1.line-1.x2'] = 8;
	document.parameters['sketch-1.line-1.y2'] = 6;
	document = solveSketch(document, ['sketch-1:line-1']);
	expect(lineLength(document, 'line-2')).toBeCloseTo(before);
	const ax = document.parameters['sketch-1.line-1.x2'] - document.parameters['sketch-1.line-1.x1'];
	const ay = document.parameters['sketch-1.line-1.y2'] - document.parameters['sketch-1.line-1.y1'];
	const bx = document.parameters['sketch-1.line-2.x2'] - document.parameters['sketch-1.line-2.x1'];
	const by = document.parameters['sketch-1.line-2.y2'] - document.parameters['sketch-1.line-2.y1'];
	expect(ax * bx + ay * by).toBeCloseTo(0);
});

test('an angle slave keeps its length when the driver turns', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 0, y1: 0, x2: 10, y2: 0 } });
	document = editSketch(document, { sketch, line: { x1: 0, y1: 6, x2: 8, y2: 10 } });
	document = editSketch(document, { sketch, constraint: { type: 'angle', a: 'line-1-e0', b: 'line-2-e0', value: 30 } });
	document = solveSketch(document, ['sketch-1:line-1'], true);
	const before = lineLength(document, 'line-2');
	document.parameters['sketch-1.line-1.y2'] = 4;
	document = solveSketch(document, ['sketch-1:line-1']);
	expect(lineLength(document, 'line-2')).toBeCloseTo(before);
});

test('a coincident slave keeps its length when the driver moves', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 0, y1: 0, x2: 10, y2: 0 } });
	document = editSketch(document, { sketch, line: { x1: 12, y1: 4, x2: 20, y2: 8 } });
	document = editSketch(document, { sketch, constraint: { type: 'coincident', a: 'line-1-p1', b: 'line-2-p0' } });
	document = solveSketch(document, ['sketch-1:line-1'], true);
	const before = lineLength(document, 'line-2');
	document.parameters['sketch-1.line-1.x2'] = 14;
	document.parameters['sketch-1.line-1.y2'] = 3;
	document = solveSketch(document, ['sketch-1:line-1']);
	expect(document.parameters['sketch-1.line-2.x1']).toBeCloseTo(14);
	expect(document.parameters['sketch-1.line-2.y1']).toBeCloseTo(3);
	expect(lineLength(document, 'line-2')).toBeCloseTo(before);
});

test('a concentric slave keeps its radius when the driver moves', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, circle: { x: 2, y: 2, radius: 4 } });
	document = editSketch(document, { sketch, circle: { x: 10, y: 3, radius: 2 } });
	document = editSketch(document, { sketch, constraint: { type: 'concentric', a: 'circle-1-e0', b: 'circle-2-e0' } });
	document = solveSketch(document, ['sketch-1:circle-1'], true);
	document.parameters['sketch-1.circle-1.x'] = 5;
	document.parameters['sketch-1.circle-1.y'] = 4;
	document = solveSketch(document, ['sketch-1:circle-1']);
	expect(document.parameters['sketch-1.circle-2.x']).toBeCloseTo(5);
	expect(document.parameters['sketch-1.circle-2.y']).toBeCloseTo(4);
	expect(document.parameters['sketch-1.circle-2.radius']).toBeCloseTo(2);
});

test('an equal circle slave changes size to match the driver', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, circle: { x: 2, y: 2, radius: 4 } });
	document = editSketch(document, { sketch, circle: { x: 12, y: 3, radius: 2 } });
	document = editSketch(document, { sketch, constraint: { type: 'equal', a: 'circle-1-e0', b: 'circle-2-e0' } });
	document = solveSketch(document, ['sketch-1:circle-1'], true);
	expect(document.parameters['sketch-1.circle-1.radius']).toBeCloseTo(4);
	expect(document.parameters['sketch-1.circle-2.radius']).toBeCloseTo(4);
	document.parameters['sketch-1.circle-1.radius'] = 7;
	document = solveSketch(document, ['sketch-1:circle-1']);
	expect(document.parameters['sketch-1.circle-2.radius']).toBeCloseTo(7);
});

test('a tangent circle keeps its radius when the driver line moves', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 1, y1: 2, x2: 13, y2: 2 } });
	document = editSketch(document, { sketch, circle: { x: 4, y: 7, radius: 2 } });
	document = editSketch(document, { sketch, constraint: { type: 'tangent', a: 'line-1-e0', b: 'circle-1-e0' } });
	document = solveSketch(document, ['sketch-1:line-1'], true);
	document.parameters['sketch-1.line-1.y1'] = 3;
	document.parameters['sketch-1.line-1.y2'] = 3;
	document = solveSketch(document, ['sketch-1:line-1']);
	expect(document.parameters['sketch-1.circle-1.radius']).toBeCloseTo(2);
	expect(document.parameters['sketch-1.circle-1.y']).toBeCloseTo(5);
});

test('editing one equal line keeps that line and the other follows', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 0, y1: 0, x2: 10, y2: 0 } });
	document = editSketch(document, { sketch, line: { x1: 0, y1: 6, x2: 8, y2: 6 } });
	document = editSketch(document, { sketch, constraint: { type: 'equal', a: 'line-1-e0', b: 'line-2-e0' } });
	document = solveSketch(document);
	document.parameters['sketch-1.line-1.x2'] = 16;
	document = solveSketch(document, ['sketch-1:line-1']);
	expect(document.parameters['sketch-1.line-1.x1']).toBe(0);
	expect(document.parameters['sketch-1.line-1.x2']).toBe(16);
	const line2 = Math.hypot(document.parameters['sketch-1.line-2.x2'] - document.parameters['sketch-1.line-2.x1'], document.parameters['sketch-1.line-2.y2'] - document.parameters['sketch-1.line-2.y1']);
	expect(line2).toBeCloseTo(16);
});

test('dropping a plate distance leaves the shared width', () => {
	const plate = createPlate('plate-1', 'Plate');
	const next = editSketch(structuredClone(plate), { sketch: 'sketch-1', drop: { constraint: 'd-width' } });
	expect(next.parameters.width).toBe(80);
	expect((next.features[0] as SketchFeature).constraints.some((constraint) => constraint.id === 'd-width')).toBe(false);
});
