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

test('adding vertical keeps the line length', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 3, y1: 3, x2: 7, y2: 11 } });
	document = editSketch(document, { sketch, constraint: { type: 'vertical', line: 'line-1-e0' } });
	document = solveSketch(document, ['sketch-1:line-1'], true);
	expect(document.parameters['sketch-1.line-1.x1']).toBeCloseTo(document.parameters['sketch-1.line-1.x2']);
	expect(lineLength(document, 'line-1')).toBeCloseTo(Math.hypot(4, 8));
});

test('adding a diameter sets the circle size', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, circle: { x: 4, y: 4, radius: 3 } });
	document = editSketch(document, { sketch, constraint: { type: 'distance', a: 'circle-1-e0', value: 10 } });
	document = solveSketch(document, ['sketch-1:circle-1'], true);
	expect(document.parameters['sketch-1.circle-1.radius']).toBeCloseTo(5);
});

test('a distance moves the second point and keeps the gap', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 2, y1: 2, x2: 10, y2: 2 } });
	document = editSketch(document, { sketch, line: { x1: 2, y1: 12, x2: 10, y2: 12 } });
	document = editSketch(document, { sketch, constraint: { type: 'distance', a: 'line-1-p0', b: 'line-2-p0', value: 6 } });
	document = solveSketch(document, ['sketch-1:line-1'], true);
	expect(document.parameters['sketch-1.line-1.x1']).toBe(2);
	expect(document.parameters['sketch-1.line-1.y1']).toBe(2);
	expect(Math.hypot(document.parameters['sketch-1.line-2.x1'] - 2, document.parameters['sketch-1.line-2.y1'] - 2)).toBeCloseTo(6);
	document.parameters['sketch-1.line-1.x1'] = 4;
	document = solveSketch(document, ['sketch-1:line-1']);
	expect(Math.hypot(document.parameters['sketch-1.line-2.x1'] - 4, document.parameters['sketch-1.line-2.y1'] - 2)).toBeCloseTo(6);
});

test('editing the parallel slave turns the first line and keeps the slave', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 2, y1: 2, x2: 14, y2: 4 } });
	document = editSketch(document, { sketch, line: { x1: 2, y1: 10, x2: 12, y2: 12 } });
	document = editSketch(document, { sketch, constraint: { type: 'parallel', a: 'line-1-e0', b: 'line-2-e0' } });
	document = solveSketch(document, ['sketch-1:line-1'], true);
	document.parameters['sketch-1.line-2.x2'] = 8;
	document.parameters['sketch-1.line-2.y2'] = 16;
	document = solveSketch(document, ['sketch-1:line-2']);
	expect(document.parameters['sketch-1.line-2.x2']).toBe(8);
	expect(document.parameters['sketch-1.line-2.y2']).toBe(16);
	expect(lineCross(document, 'line-1', 'line-2')).toBeCloseTo(0);
});

test('a locked line stays while the other line becomes parallel', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 2, y1: 2, x2: 14, y2: 4 } });
	document = editSketch(document, { sketch, line: { x1: 2, y1: 10, x2: 12, y2: 14 } });
	document = editSketch(document, { sketch, constraint: { type: 'lock', line: 'line-1-e0' } });
	document = editSketch(document, { sketch, constraint: { type: 'parallel', a: 'line-1-e0', b: 'line-2-e0' } });
	document = solveSketch(document, ['sketch-1:line-1'], true);
	expect(document.parameters['sketch-1.line-1.x2']).toBe(14);
	expect(document.parameters['sketch-1.line-1.y2']).toBe(4);
	expect(lineLength(document, 'line-2')).toBeCloseTo(Math.hypot(10, 4));
	expect(lineCross(document, 'line-1', 'line-2')).toBeCloseTo(0);
});

test('a tangent line slides to the circle and keeps its length', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, circle: { x: 6, y: 8, radius: 2 } });
	document = editSketch(document, { sketch, line: { x1: 1, y1: 2, x2: 13, y2: 2 } });
	document = editSketch(document, { sketch, constraint: { type: 'tangent', a: 'circle-1-e0', b: 'line-1-e0' } });
	document = solveSketch(document, ['sketch-1:circle-1'], true);
	expect(lineLength(document, 'line-1')).toBeCloseTo(12);
	expect(document.parameters['sketch-1.line-1.y1']).toBeCloseTo(6);
	expect(document.parameters['sketch-1.line-1.y2']).toBeCloseTo(6);
	document.parameters['sketch-1.circle-1.y'] = 10;
	document = solveSketch(document, ['sketch-1:circle-1']);
	expect(document.parameters['sketch-1.circle-1.radius']).toBeCloseTo(2);
	expect(lineLength(document, 'line-1')).toBeCloseTo(12);
	expect(document.parameters['sketch-1.line-1.y1']).toBeCloseTo(8);
});

test('a tangent line meets the circle when the circle is the driver', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, circle: { x: 10, y: 8, radius: 2 } });
	document = editSketch(document, { sketch, line: { x1: 1, y1: 12, x2: 6, y2: 12 } });
	document = editSketch(document, { sketch, constraint: { type: 'tangent', a: 'circle-1-e0', b: 'line-1-e0' } });
	document = solveSketch(document, ['sketch-1:circle-1'], true);
	expect(document.parameters['sketch-1.circle-1.x']).toBeCloseTo(10);
	expect(document.parameters['sketch-1.circle-1.y']).toBeCloseTo(8);
	expect(document.parameters['sketch-1.line-1.x1']).toBeCloseTo(1);
	expect(document.parameters['sketch-1.line-1.y1']).toBeCloseTo(10);
	expect(document.parameters['sketch-1.line-1.x2']).toBeCloseTo(10);
	expect(document.parameters['sketch-1.line-1.y2']).toBeCloseTo(10);
	expect(Math.hypot(document.parameters['sketch-1.line-1.x2'] - 10, document.parameters['sketch-1.line-1.y2'] - 8)).toBeCloseTo(2);
});

test('a tangent circle meets the line when the line is the driver', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, circle: { x: 10, y: 8, radius: 2 } });
	document = editSketch(document, { sketch, line: { x1: 1, y1: 12, x2: 6, y2: 12 } });
	document = editSketch(document, { sketch, constraint: { type: 'tangent', a: 'line-1-e0', b: 'circle-1-e0' } });
	document = solveSketch(document, ['sketch-1:line-1'], true);
	expect(document.parameters['sketch-1.line-1.x1']).toBeCloseTo(1);
	expect(document.parameters['sketch-1.line-1.y1']).toBeCloseTo(12);
	expect(document.parameters['sketch-1.line-1.x2']).toBeCloseTo(6);
	expect(document.parameters['sketch-1.line-1.y2']).toBeCloseTo(12);
	expect(document.parameters['sketch-1.circle-1.radius']).toBeCloseTo(2);
	expect(document.parameters['sketch-1.circle-1.x']).toBeCloseTo(6);
	expect(Math.abs(document.parameters['sketch-1.circle-1.y'] - 12)).toBeCloseTo(2);
	expect(Math.hypot(document.parameters['sketch-1.line-1.x2'] - document.parameters['sketch-1.circle-1.x'], document.parameters['sketch-1.line-1.y2'] - document.parameters['sketch-1.circle-1.y'])).toBeCloseTo(2);
});

test('a locked circle stays while the tangent line meets it', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, circle: { x: 10, y: 8, radius: 2 } });
	document = editSketch(document, { sketch, line: { x1: 1, y1: 12, x2: 6, y2: 12 } });
	document = editSketch(document, { sketch, constraint: { type: 'lock', point: 'circle-1-c' } });
	document = editSketch(document, { sketch, constraint: { type: 'tangent', a: 'circle-1-e0', b: 'line-1-e0' } });
	document = solveSketch(document, ['sketch-1:circle-1'], true);
	expect(document.parameters['sketch-1.circle-1.x']).toBeCloseTo(10);
	expect(document.parameters['sketch-1.circle-1.y']).toBeCloseTo(8);
	expect(document.parameters['sketch-1.line-1.x2']).toBeCloseTo(10);
	expect(document.parameters['sketch-1.line-1.y2']).toBeCloseTo(10);
});

test('moving a locked tangent circle moves the line with it', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, circle: { x: 10, y: 8, radius: 2 } });
	document = editSketch(document, { sketch, line: { x1: 1, y1: 10, x2: 10, y2: 10 } });
	document = editSketch(document, { sketch, constraint: { type: 'lock', point: 'circle-1-c' } });
	document = editSketch(document, { sketch, constraint: { type: 'tangent', a: 'circle-1-e0', b: 'line-1-e0' } });
	document = solveSketch(document, ['sketch-1:circle-1'], true);
	document.parameters['sketch-1.circle-1.y'] = -2;
	document = solveSketch(document, ['sketch-1:circle-1']);
	expect(document.parameters['sketch-1.circle-1.y']).toBeCloseTo(-2);
	expect(document.parameters['sketch-1.line-1.y1']).toBeCloseTo(0);
	expect(document.parameters['sketch-1.line-1.y2']).toBeCloseTo(0);
	expect(Math.hypot(document.parameters['sketch-1.line-1.x2'] - 10, document.parameters['sketch-1.line-1.y2'] + 2)).toBeCloseTo(2);
});

test('moving one of two locked circles keeps the tangent line on both', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, circle: { x: 20, y: 20, radius: 5 } });
	document = editSketch(document, { sketch, circle: { x: 50, y: 20, radius: 5 } });
	document = editSketch(document, { sketch, line: { x1: 20, y1: 25, x2: 50, y2: 25 } });
	document = editSketch(document, { sketch, constraint: { type: 'lock', point: 'circle-1-c' } });
	document = editSketch(document, { sketch, constraint: { type: 'lock', point: 'circle-2-c' } });
	document = editSketch(document, { sketch, constraint: { type: 'tangent', a: 'circle-1-e0', b: 'line-1-e0' } });
	document = solveSketch(document, ['sketch-1:circle-1'], true);
	document = editSketch(document, { sketch, constraint: { type: 'tangent', a: 'circle-2-e0', b: 'line-1-e0' } });
	document = solveSketch(document, ['sketch-1:circle-2'], true);
	document.parameters['sketch-1.circle-2.y'] = 10;
	document = solveSketch(document, ['sketch-1:circle-2']);
	expect(document.parameters['sketch-1.circle-1.x']).toBeCloseTo(20);
	expect(document.parameters['sketch-1.circle-1.y']).toBeCloseTo(20);
	expect(document.parameters['sketch-1.circle-2.x']).toBeCloseTo(50);
	expect(document.parameters['sketch-1.circle-2.y']).toBeCloseTo(10);
	expect(document.parameters['sketch-1.circle-1.radius']).toBeCloseTo(5);
	expect(document.parameters['sketch-1.circle-2.radius']).toBeCloseTo(5);
	const line = {
		x1: document.parameters['sketch-1.line-1.x1'],
		y1: document.parameters['sketch-1.line-1.y1'],
		x2: document.parameters['sketch-1.line-1.x2'],
		y2: document.parameters['sketch-1.line-1.y2'],
	};
	const dist = (cx: number, cy: number) => {
		const dx = line.x2 - line.x1;
		const dy = line.y2 - line.y1;
		return Math.abs(((cy - line.y1) * dx - (cx - line.x1) * dy) / (Math.hypot(dx, dy) || 1e-9));
	};
	expect(dist(20, 20)).toBeCloseTo(5);
	expect(dist(50, 10)).toBeCloseTo(5);
	expect(Math.hypot(line.x1 - 20, line.y1 - 20)).toBeCloseTo(5);
	expect(Math.hypot(line.x2 - 50, line.y2 - 10)).toBeCloseTo(5);
	expect(line.y1).toBeGreaterThan(20);
	expect(line.y2).toBeGreaterThan(10);
});

test('moving the live Body circle 10 mm keeps the tangent line on both circles', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, circle: { x: -0.0056, y: 249.6123, radius: 16 } });
	document = editSketch(document, { sketch, circle: { x: 150, y: 249.56, radius: 16 } });
	document = editSketch(document, { sketch, line: { x1: 0, y1: 265.6123, x2: 150.3138, y2: 265.5599 } });
	document = editSketch(document, { sketch, constraint: { type: 'lock', point: 'circle-1-c' } });
	document = editSketch(document, { sketch, constraint: { type: 'lock', point: 'circle-2-c' } });
	document = editSketch(document, { sketch, constraint: { type: 'tangent', a: 'circle-2-e0', b: 'line-1-e0' } });
	document = solveSketch(document, ['sketch-1:circle-2'], true);
	document = editSketch(document, { sketch, constraint: { type: 'tangent', a: 'circle-1-e0', b: 'line-1-e0' } });
	document = solveSketch(document, ['sketch-1:circle-1'], true);
	document.parameters['sketch-1.circle-2.y'] = 239.56;
	document = solveSketch(document, ['sketch-1:circle-2']);
	expect(document.parameters['sketch-1.circle-1.x']).toBeCloseTo(-0.0056);
	expect(document.parameters['sketch-1.circle-1.y']).toBeCloseTo(249.6123);
	expect(document.parameters['sketch-1.circle-2.x']).toBeCloseTo(150);
	expect(document.parameters['sketch-1.circle-2.y']).toBeCloseTo(239.56);
	expect(document.parameters['sketch-1.circle-1.radius']).toBeCloseTo(16);
	expect(document.parameters['sketch-1.circle-2.radius']).toBeCloseTo(16);
	const line = {
		x1: document.parameters['sketch-1.line-1.x1'],
		y1: document.parameters['sketch-1.line-1.y1'],
		x2: document.parameters['sketch-1.line-1.x2'],
		y2: document.parameters['sketch-1.line-1.y2'],
	};
	const dist = (cx: number, cy: number) => {
		const dx = line.x2 - line.x1;
		const dy = line.y2 - line.y1;
		return Math.abs(((cy - line.y1) * dx - (cx - line.x1) * dy) / (Math.hypot(dx, dy) || 1e-9));
	};
	expect(dist(-0.0056, 249.6123)).toBeCloseTo(16);
	expect(dist(150, 239.56)).toBeCloseTo(16);
	expect(line.y1).toBeGreaterThan(249.6123);
	expect(line.y2).toBeGreaterThan(239.56);
	expect(Math.hypot(line.x1 + 0.0056, line.y1 - 249.6123)).toBeCloseTo(16);
	expect(Math.hypot(line.x2 - 150, line.y2 - 239.56)).toBeCloseTo(16);
	document.parameters['sketch-1.circle-2.y'] = 249.56;
	document = solveSketch(document, ['sketch-1:circle-2']);
	expect(document.parameters['sketch-1.circle-2.y']).toBeCloseTo(249.56);
	expect(Math.hypot(document.parameters['sketch-1.line-1.x2'] - 150, document.parameters['sketch-1.line-1.y2'] - 249.56)).toBeCloseTo(16);
	expect(document.parameters['sketch-1.line-1.x2']).toBeLessThan(180);
	document = solveSketch(document);
	expect(document.parameters['sketch-1.line-1.x2']).toBeLessThan(180);
	expect(Math.hypot(document.parameters['sketch-1.line-1.x2'] - 150, document.parameters['sketch-1.line-1.y2'] - 249.56)).toBeCloseTo(16);
});

test('dragging a tangent circle moves the joined line with it', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, circle: { x: 10, y: 8, radius: 2 } });
	document = editSketch(document, { sketch, line: { x1: 1, y1: 10, x2: 10, y2: 10 } });
	document = editSketch(document, { sketch, constraint: { type: 'tangent', a: 'circle-1-e0', b: 'line-1-e0' } });
	document = solveSketch(document, ['sketch-1:circle-1'], true);
	document = editSketch(document, { sketch, drag: { point: 'circle-1-c', x: 10, y: -2 } });
	document = solveSketch(document, ['sketch-1:circle-1']);
	expect(document.parameters['sketch-1.circle-1.y']).toBeCloseTo(-2);
	expect(document.parameters['sketch-1.line-1.y1']).toBeCloseTo(0);
	expect(document.parameters['sketch-1.line-1.y2']).toBeCloseTo(0);
	expect(Math.hypot(document.parameters['sketch-1.line-1.x2'] - 10, document.parameters['sketch-1.line-1.y2'] + 2)).toBeCloseTo(2);
});

test('moving a line keeps a coincident locked line joined', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 0, y1: 0, x2: 10, y2: 0 } });
	document = editSketch(document, { sketch, line: { x1: 10, y1: 0, x2: 18, y2: 4 } });
	document = editSketch(document, { sketch, constraint: { type: 'lock', point: 'line-1-p0' } });
	document = editSketch(document, { sketch, constraint: { type: 'coincident', a: 'line-1-p1', b: 'line-2-p0' } });
	document = solveSketch(document, ['sketch-1:line-1'], true);
	document = editSketch(document, { sketch, shift: { points: [{ id: 'line-2-p0', x: 14, y: 3 }, { id: 'line-2-p1', x: 22, y: 7 }] } });
	document = solveSketch(document, ['sketch-1:line-2']);
	expect(document.parameters['sketch-1.line-1.x1']).toBeCloseTo(0);
	expect(document.parameters['sketch-1.line-1.y1']).toBeCloseTo(0);
	expect(document.parameters['sketch-1.line-2.x1']).toBeCloseTo(14);
	expect(document.parameters['sketch-1.line-2.y1']).toBeCloseTo(3);
	expect(document.parameters['sketch-1.line-1.x2']).toBeCloseTo(14);
	expect(document.parameters['sketch-1.line-1.y2']).toBeCloseTo(3);
});

test('two locked circles stay while the tangent line meets both', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, circle: { x: 20, y: 20, radius: 5 } });
	document = editSketch(document, { sketch, circle: { x: 50, y: 20, radius: 5 } });
	document = editSketch(document, { sketch, line: { x1: 22, y1: 28, x2: 46, y2: 28 } });
	document = editSketch(document, { sketch, constraint: { type: 'lock', point: 'circle-1-c' } });
	document = editSketch(document, { sketch, constraint: { type: 'lock', point: 'circle-2-c' } });
	document = editSketch(document, { sketch, constraint: { type: 'tangent', a: 'circle-1-e0', b: 'line-1-e0' } });
	document = solveSketch(document, ['sketch-1:circle-1'], true);
	document = editSketch(document, { sketch, constraint: { type: 'tangent', a: 'circle-2-e0', b: 'line-1-e0' } });
	document = solveSketch(document, ['sketch-1:circle-2'], true);
	expect(document.parameters['sketch-1.circle-1.x']).toBeCloseTo(20);
	expect(document.parameters['sketch-1.circle-2.x']).toBeCloseTo(50);
	expect(document.parameters['sketch-1.line-1.x1']).toBeCloseTo(20);
	expect(document.parameters['sketch-1.line-1.y1']).toBeCloseTo(25);
	expect(document.parameters['sketch-1.line-1.x2']).toBeCloseTo(50);
	expect(document.parameters['sketch-1.line-1.y2']).toBeCloseTo(25);
});

test('a tangent circle moves to touch the other circle and keeps its radius', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, circle: { x: 3, y: 3, radius: 3 } });
	document = editSketch(document, { sketch, circle: { x: 14, y: 3, radius: 2 } });
	document = editSketch(document, { sketch, constraint: { type: 'tangent', a: 'circle-1-e0', b: 'circle-2-e0' } });
	document = solveSketch(document, ['sketch-1:circle-1'], true);
	expect(document.parameters['sketch-1.circle-2.radius']).toBeCloseTo(2);
	expect(Math.hypot(document.parameters['sketch-1.circle-2.x'] - 3, document.parameters['sketch-1.circle-2.y'] - 3)).toBeCloseTo(5);
	document.parameters['sketch-1.circle-1.x'] = 5;
	document = solveSketch(document, ['sketch-1:circle-1']);
	expect(document.parameters['sketch-1.circle-2.radius']).toBeCloseTo(2);
	expect(Math.hypot(document.parameters['sketch-1.circle-2.x'] - 5, document.parameters['sketch-1.circle-2.y'] - 3)).toBeCloseTo(5);
});

test('an equal arc slave matches the driver bulge', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, arc: { x1: 2, y1: 2, x2: 12, y2: 2, x3: 7, y3: 6 } });
	document = editSketch(document, { sketch, arc: { x1: 2, y1: 12, x2: 12, y2: 12, x3: 7, y3: 14 } });
	document = editSketch(document, { sketch, constraint: { type: 'equal', a: 'arc-1-e0', b: 'arc-2-e0' } });
	document = solveSketch(document, ['sketch-1:arc-1'], true);
	expect(Math.abs(document.parameters['sketch-1.arc-2.bulge'])).toBeCloseTo(Math.abs(document.parameters['sketch-1.arc-1.bulge']));
	document.parameters['sketch-1.arc-1.bulge'] = 5;
	document = solveSketch(document, ['sketch-1:arc-1']);
	expect(Math.abs(document.parameters['sketch-1.arc-2.bulge'])).toBeCloseTo(5);
});

test('a concentric arc slave keeps its bulge when the driver moves', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, arc: { x1: 2, y1: 4, x2: 10, y2: 4, x3: 6, y3: 8 } });
	document = editSketch(document, { sketch, arc: { x1: 14, y1: 4, x2: 22, y2: 4, x3: 18, y3: 7 } });
	const bulge = Math.abs(document.parameters['sketch-1.arc-2.bulge']);
	document = editSketch(document, { sketch, constraint: { type: 'concentric', a: 'arc-1-e0', b: 'arc-2-e0' } });
	document = solveSketch(document, ['sketch-1:arc-1'], true);
	expect(document.parameters['sketch-1.arc-2.x1']).toBeCloseTo(document.parameters['sketch-1.arc-1.x1']);
	document.parameters['sketch-1.arc-1.x1'] = 4;
	document.parameters['sketch-1.arc-1.x2'] = 12;
	document = solveSketch(document, ['sketch-1:arc-1']);
	expect(document.parameters['sketch-1.arc-2.x1']).toBeCloseTo(4);
	expect(document.parameters['sketch-1.arc-2.x2']).toBeCloseTo(12);
	expect(Math.abs(document.parameters['sketch-1.arc-2.bulge'])).toBeCloseTo(bulge);
});

test('a perpendicular slave can turn the other way and keep its length', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 2, y1: 2, x2: 14, y2: 2 } });
	document = editSketch(document, { sketch, line: { x1: 4, y1: 8, x2: 4, y2: -2 } });
	document = editSketch(document, { sketch, constraint: { type: 'perpendicular', a: 'line-1-e0', b: 'line-2-e0' } });
	document = solveSketch(document, ['sketch-1:line-1'], true);
	expect(lineLength(document, 'line-2')).toBeCloseTo(10);
	expect(document.parameters['sketch-1.line-2.y2']).toBeLessThan(document.parameters['sketch-1.line-2.y1']);
	const ax = document.parameters['sketch-1.line-1.x2'] - document.parameters['sketch-1.line-1.x1'];
	const ay = document.parameters['sketch-1.line-1.y2'] - document.parameters['sketch-1.line-1.y1'];
	const bx = document.parameters['sketch-1.line-2.x2'] - document.parameters['sketch-1.line-2.x1'];
	const by = document.parameters['sketch-1.line-2.y2'] - document.parameters['sketch-1.line-2.y1'];
	expect(ax * bx + ay * by).toBeCloseTo(0);
});

test('editing the angle slave turns the first line and keeps the slave', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 2, y1: 2, x2: 12, y2: 2 } });
	document = editSketch(document, { sketch, line: { x1: 2, y1: 8, x2: 10, y2: 12 } });
	document = editSketch(document, { sketch, constraint: { type: 'angle', a: 'line-1-e0', b: 'line-2-e0', value: 30 } });
	document = solveSketch(document, ['sketch-1:line-1'], true);
	document.parameters['sketch-1.line-2.x2'] = 12;
	document.parameters['sketch-1.line-2.y2'] = 8;
	document = solveSketch(document, ['sketch-1:line-2']);
	expect(document.parameters['sketch-1.line-2.x2']).toBe(12);
	expect(document.parameters['sketch-1.line-2.y2']).toBe(8);
	expect(lineLength(document, 'line-2')).toBeCloseTo(10);
});

test('an inner tangent circle keeps its radius', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, circle: { x: 4, y: 4, radius: 6 } });
	document = editSketch(document, { sketch, circle: { x: 6, y: 4, radius: 2 } });
	document = editSketch(document, { sketch, constraint: { type: 'tangent', a: 'circle-1-e0', b: 'circle-2-e0' } });
	document = solveSketch(document, ['sketch-1:circle-1'], true);
	expect(document.parameters['sketch-1.circle-2.radius']).toBeCloseTo(2);
	expect(Math.hypot(document.parameters['sketch-1.circle-2.x'] - 4, document.parameters['sketch-1.circle-2.y'] - 4)).toBeCloseTo(4);
});

test('a leftward horizontal keeps its length', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 12, y1: 4, x2: 2, y2: 7 } });
	document = editSketch(document, { sketch, constraint: { type: 'horizontal', line: 'line-1-e0' } });
	document = solveSketch(document, ['sketch-1:line-1'], true);
	expect(document.parameters['sketch-1.line-1.y1']).toBeCloseTo(document.parameters['sketch-1.line-1.y2']);
	expect(document.parameters['sketch-1.line-1.x2']).toBeLessThan(document.parameters['sketch-1.line-1.x1']);
	expect(lineLength(document, 'line-1')).toBeCloseTo(Math.hypot(10, 3));
});

test('a reverse parallel slave keeps its direction and length', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 2, y1: 2, x2: 14, y2: 2 } });
	document = editSketch(document, { sketch, line: { x1: 14, y1: 10, x2: 2, y2: 12 } });
	document = editSketch(document, { sketch, constraint: { type: 'parallel', a: 'line-1-e0', b: 'line-2-e0' } });
	document = solveSketch(document, ['sketch-1:line-1'], true);
	expect(document.parameters['sketch-1.line-2.x2']).toBeLessThan(document.parameters['sketch-1.line-2.x1']);
	expect(lineLength(document, 'line-2')).toBeCloseTo(Math.hypot(12, 2));
	expect(lineCross(document, 'line-1', 'line-2')).toBeCloseTo(0);
});

test('a locked end stays while the line becomes horizontal', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 2, y1: 4, x2: 12, y2: 8 } });
	document = editSketch(document, { sketch, constraint: { type: 'lock', point: 'line-1-p1' } });
	document = editSketch(document, { sketch, constraint: { type: 'horizontal', line: 'line-1-e0' } });
	document = solveSketch(document, ['sketch-1:line-1'], true);
	expect(document.parameters['sketch-1.line-1.x2']).toBe(12);
	expect(document.parameters['sketch-1.line-1.y2']).toBe(8);
	expect(document.parameters['sketch-1.line-1.y1']).toBeCloseTo(8);
	expect(lineLength(document, 'line-1')).toBeCloseTo(Math.hypot(10, 4));
});

test('a distance parts two points that started together', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 4, y1: 4, x2: 12, y2: 4 } });
	document = editSketch(document, { sketch, line: { x1: 4, y1: 12, x2: 12, y2: 12 } });
	document.parameters['sketch-1.line-2.x1'] = 4;
	document.parameters['sketch-1.line-2.y1'] = 4;
	document = editSketch(document, { sketch, constraint: { type: 'distance', a: 'line-1-p0', b: 'line-2-p0', value: 5 } });
	document = solveSketch(document, ['sketch-1:line-1'], true);
	expect(document.parameters['sketch-1.line-1.x1']).toBe(4);
	expect(document.parameters['sketch-1.line-1.y1']).toBe(4);
	expect(Math.hypot(document.parameters['sketch-1.line-2.x1'] - 4, document.parameters['sketch-1.line-2.y1'] - 4)).toBeCloseTo(5);
});

test('tangent circles that share a centre move apart and keep their radii', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, circle: { x: 4, y: 4, radius: 3 } });
	document = editSketch(document, { sketch, circle: { x: 14, y: 4, radius: 2 } });
	document = editSketch(document, { sketch, constraint: { type: 'tangent', a: 'circle-1-e0', b: 'circle-2-e0' } });
	document.parameters['sketch-1.circle-2.x'] = 4;
	document.parameters['sketch-1.circle-2.y'] = 4;
	document = solveSketch(document, ['sketch-1:circle-1'], true);
	expect(document.parameters['sketch-1.circle-1.radius']).toBeCloseTo(3);
	expect(document.parameters['sketch-1.circle-2.radius']).toBeCloseTo(2);
	expect(Math.hypot(document.parameters['sketch-1.circle-2.x'] - 4, document.parameters['sketch-1.circle-2.y'] - 4)).toBeCloseTo(1);
});

test('a plate sketch still draws with loose lines, arcs, and circles', () => {
	let document = createPlate('plate-1', 'Plate');
	document = editSketch(document, { sketch: 'sketch-1', line: { x1: 2, y1: 2, x2: 12.1, y2: 2 } });
	document = editSketch(document, { sketch: 'sketch-1', line: { x1: 12, y1: 2, x2: 12, y2: 8 } });
	document = editSketch(document, { sketch: 'sketch-1', arc: { x1: 2, y1: 8, x2: 12, y2: 8, x3: 7, y3: 11 } });
	document = editSketch(document, { sketch: 'sketch-1', circle: { x: 6, y: 5, radius: 1.5 } });
	document = editSketch(document, { sketch: 'sketch-1', rectangle: { x1: 14, y1: 2, x2: 20, y2: 6 } });
	const sketch = document.features[0] as SketchFeature;
	expect(sketch.items).toBeUndefined();
	expect(sketch.entities.some((entity) => entity.type === 'arc')).toBe(true);
	expect(document.parameters.hole).toBeCloseTo(3);
	expect(() => editSketch(document, { sketch: 'sketch-1', polygon: { x: 0, y: 0, radius: 4 } })).toThrow(/sketch of your own/);
	expect(() => editSketch(document, { sketch: 'sketch-1', curve: { points: [{ x: 0, y: 0 }, { x: 4, y: 2 }] } })).toThrow(/sketch of your own/);
	expect(() => editSketch(document, { sketch: 'sketch-1', text: { x: 0, y: 0, size: 8, letters: 'A' } })).toThrow(/sketch of your own/);
});

test('sealProfile welds nearby ends into one outer loop', () => {
	const sketch: SketchFeature = {
		id: 'sketch-1',
		type: 'sketch',
		plane: 'xy',
		points: [
			{ id: 'a', x: 0, y: 0 },
			{ id: 'b', x: 10, y: 0 },
			{ id: 'b2', x: 10.2, y: 0.1 },
			{ id: 'c', x: 10, y: 8 },
			{ id: 'd', x: 0, y: 8 },
		],
		entities: [
			{ id: 'l1', type: 'line', a: 'a', b: 'b' },
			{ id: 'l2', type: 'line', a: 'b2', b: 'c' },
			{ id: 'l3', type: 'line', a: 'c', b: 'd' },
			{ id: 'l4', type: 'line', a: 'd', b: 'a' },
		],
		constraints: [],
		profiles: [{ id: 'outer', role: 'outer', entities: [] }],
	};
	sealProfile(sketch);
	expect(sketch.profiles[0].entities.length).toBeGreaterThanOrEqual(3);
	expect(sketch.points.some((point) => point.id === 'b2')).toBe(false);
});

test('holding both parallel lines leaves each line where it is', () => {
	let document = drawing();
	const sketch = sketchOf(document).id;
	document = editSketch(document, { sketch, line: { x1: 2, y1: 2, x2: 14, y2: 4 } });
	document = editSketch(document, { sketch, line: { x1: 2, y1: 10, x2: 12, y2: 12 } });
	document = editSketch(document, { sketch, constraint: { type: 'parallel', a: 'line-1-e0', b: 'line-2-e0' } });
	document = solveSketch(document, ['sketch-1:line-1'], true);
	document.parameters['sketch-1.line-2.y2'] = 16;
	document = solveSketch(document, ['sketch-1:line-1', 'sketch-1:line-2']);
	expect(document.parameters['sketch-1.line-1.x2']).toBe(14);
	expect(document.parameters['sketch-1.line-1.y2']).toBe(4);
	expect(document.parameters['sketch-1.line-2.y2']).toBe(16);
});

test('a reversed plate edge and a reversed sweep path still chain', () => {
	const plate = createPlate('plate-1', 'Plate');
	const sketch = plate.features[0] as SketchFeature;
	const right = sketch.entities.find((entity) => entity.id === 'right');
	if (right && right.type === 'line') {
		const swap = right.a;
		right.a = right.b;
		right.b = swap;
	}
	expect(plateLoop(sketch).length).toBeGreaterThan(3);
	const path: SketchFeature = {
		id: 'sketch-2',
		type: 'sketch',
		plane: 'xy',
		points: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 10, y: 0 }, { id: 'c', x: 10, y: 8 }],
		entities: [
			{ id: 'e1', type: 'line', a: 'a', b: 'b' },
			{ id: 'e2', type: 'line', a: 'c', b: 'b' },
		],
		constraints: [],
		profiles: [],
	};
	expect(sketchPath(path).at(-1)).toMatchObject({ x: 10, y: 8 });
	let drawn = drawing();
	drawn = editSketch(drawn, { rectangle: { x1: 0, y1: 0, x2: 12, y2: 8 } });
	drawn = editSketch(drawn, { offset: { distance: 1, item: 'rect-1' } });
	expect(sketchOf(drawn).items?.some((item) => item.id !== 'rect-1')).toBe(true);
	drawn = editSketch(drawn, { line: { x1: 0, y1: 20, x2: 10, y2: 20 } });
	drawn = editSketch(drawn, { line: { x1: 5, y1: 16, x2: 5, y2: 24 } });
	drawn = editSketch(drawn, { trim: { line: 'line-1-e0', x: 8, y: 20 } });
	expect(drawn.parameters['sketch-1.line-1.x2']).toBe(5);
});

test('a plate sketch can be offset, trimmed, dragged, and given a new hole', () => {
	const plate = createPlate('plate-1', 'Plate');
	const grown = editSketch(plate, { sketch: 'sketch-1', offset: { distance: 2 } });
	expect(grown.parameters.width).toBeGreaterThan(80);
	let trimmed = createPlate('plate-2', 'Plate');
	trimmed = editSketch(trimmed, { sketch: 'sketch-1', line: { x1: 0, y1: -40, x2: 0, y2: 40 } });
	trimmed = editSketch(trimmed, { sketch: 'sketch-1', trim: { line: 'bottom', x: -20, y: -25 } });
	expect((trimmed.features[0] as SketchFeature).entities.find((entity) => entity.id === 'bottom')?.a).not.toBe('sw');
	const dragged = editSketch(createPlate('plate-3', 'Plate'), { sketch: 'sketch-1', drag: { point: 'se', x: 50, y: -20 } });
	expect(dragged.parameters.width).toBeGreaterThan(80);
	const hole = editSketch(createPlate('plate-4', 'Plate'), { sketch: 'sketch-1', circle: { x: 2, y: 1, radius: 3 } });
	expect(hole.parameters.hole).toBe(6);
	const shifted = editSketch(createPlate('plate-5', 'Plate'), { sketch: 'sketch-1', shift: { points: [{ id: 'hole', x: 4, y: 2 }] } });
	expect((shifted.features[0] as SketchFeature).points.find((point) => point.id === 'hole')).toMatchObject({ x: 4, y: 2 });
	const loose = createPlate('plate-6', 'Plate');
	const plateSketch = loose.features[0] as SketchFeature;
	plateSketch.constraints = plateSketch.constraints.filter((constraint) => constraint.type !== 'coincident' || !constraint.at);
	const freed = editSketch(loose, { sketch: 'sketch-1', drag: { point: 'se', x: 50, y: -20 } });
	expect(freed.parameters.width).toBeGreaterThan(80);
	const missing = createPlate('plate-7', 'Plate');
	(missing.features[0] as SketchFeature).points = [];
	expect((ensureSketch(missing).features[0] as SketchFeature).points.length).toBeGreaterThan(0);
});

test('trim meets an arc and a circle, and a reversed curve still chains', () => {
	let plate = createPlate('plate-8', 'Plate');
	plate = editSketch(plate, { sketch: 'sketch-1', line: { x1: -20, y1: 10, x2: 20, y2: 10 } });
	plate = editSketch(plate, { sketch: 'sketch-1', arc: { x1: -4, y1: 6, x2: 4, y2: 6, x3: 0, y3: 12 } });
	const arcLine = (plate.features[0] as SketchFeature).entities.filter((entity) => entity.type === 'line' && entity.id !== 'bottom' && entity.id !== 'right' && entity.id !== 'top' && entity.id !== 'left').at(-1);
	plate = editSketch(plate, { sketch: 'sketch-1', trim: { line: arcLine?.id || '', x: -16, y: 10 } });
	const trimmedArc = (plate.features[0] as SketchFeature).entities.find((entity) => entity.id === arcLine?.id);
	expect(trimmedArc && trimmedArc.type === 'line' ? (plate.features[0] as SketchFeature).points.find((point) => point.id === trimmedArc.a)?.x : 0).toBeGreaterThan(-20);
	plate = createPlate('plate-9', 'Plate');
	plate = editSketch(plate, { sketch: 'sketch-1', line: { x1: -20, y1: 0, x2: 20, y2: 0 } });
	const holeLine = (plate.features[0] as SketchFeature).entities.filter((entity) => entity.type === 'line' && !['bottom', 'right', 'top', 'left'].includes(entity.id)).at(-1);
	plate = editSketch(plate, { sketch: 'sketch-1', trim: { line: holeLine?.id || '', x: -16, y: 0 } });
	const trimmedHole = (plate.features[0] as SketchFeature).entities.find((entity) => entity.id === holeLine?.id);
	expect(trimmedHole && trimmedHole.type === 'line' ? (plate.features[0] as SketchFeature).points.find((point) => point.id === trimmedHole.a)?.x : 0).toBeGreaterThan(-20);
	const path: SketchFeature = {
		id: 'sketch-2',
		type: 'sketch',
		plane: 'xy',
		points: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 8, y: 0 }, { id: 'c', x: 8, y: 6 }, { id: 'd', x: 4, y: 3 }],
		entities: [
			{ id: 'e1', type: 'line', a: 'a', b: 'b' },
			{ id: 'e2', type: 'curve', a: 'c', b: 'b', points: ['c', 'd', 'b'] },
		],
		constraints: [],
		profiles: [],
	};
	expect(sketchPath(path).length).toBeGreaterThan(2);
	const looped: SketchFeature = {
		id: 'sketch-3',
		type: 'sketch',
		plane: 'xy',
		points: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 10, y: 0 }, { id: 'c', x: 10, y: 8 }, { id: 'd', x: 0, y: 8 }],
		entities: [
			{ id: 'bottom', type: 'line', a: 'a', b: 'b' },
			{ id: 'right', type: 'arc', a: 'b', b: 'c', sagitta: 2 },
			{ id: 'top', type: 'line', a: 'c', b: 'd' },
			{ id: 'left', type: 'line', a: 'd', b: 'a' },
		],
		constraints: [],
		profiles: [{ id: 'outer', role: 'outer', entities: ['bottom', 'right', 'top', 'left'] }],
	};
	expect(plateLoop(looped).some((point) => point.sagitta)).toBe(true);
	let drawn = drawing();
	drawn = editSketch(drawn, { line: { x1: 0, y1: 0, x2: 10, y2: 0 } });
	drawn = editSketch(drawn, { constraint: { type: 'lock', line: 'line-1-e0' } });
	drawn = editSketch(drawn, { drop: { constraint: sketchOf(drawn).constraints.find((item) => item.type === 'lock')?.id || '' } });
	expect(sketchOf(drawn).constraints.some((item) => item.type === 'lock')).toBe(false);
	drawn = editSketch(drawn, { line: { x1: 0, y1: 6, x2: 8, y2: 6 } });
	drawn = editSketch(drawn, { constraint: { type: 'tangent', a: 'line-1-e0', b: 'line-2-e0' } });
	expect(sketchOf(drawn).constraints.some((item) => item.type === 'tangent')).toBe(true);
	expect(() => solveSketch(drawn)).toThrow(/Tangent|solve/);
});

test('a plate line can lose its middle, meet a biased arc, and take a new hole', () => {
	let plate = createPlate('plate-10', 'Plate');
	plate = editSketch(plate, { sketch: 'sketch-1', line: { x1: -50, y1: 0, x2: 50, y2: 0 } });
	const cross = (plate.features[0] as SketchFeature).entities.filter((entity) => entity.type === 'line' && !['bottom', 'right', 'top', 'left'].includes(entity.id)).at(-1);
	plate = editSketch(plate, { sketch: 'sketch-1', trim: { line: cross?.id || '', x: 0, y: 0 } });
	expect((plate.features[0] as SketchFeature).entities.filter((entity) => entity.type === 'line').length).toBeGreaterThan(4);

	plate = createPlate('plate-11', 'Plate');
	plate = editSketch(plate, { sketch: 'sketch-1', line: { x1: -20, y1: 10, x2: 20, y2: 10 } });
	plate = editSketch(plate, { sketch: 'sketch-1', arc: { x1: -4, y1: 6, x2: 4, y2: 6, x3: 0, y3: 12, bias: 20 } });
	const cut = (plate.features[0] as SketchFeature).entities.filter((entity) => entity.type === 'line' && !['bottom', 'right', 'top', 'left'].includes(entity.id)).at(-1);
	plate = editSketch(plate, { sketch: 'sketch-1', trim: { line: cut?.id || '', x: -16, y: 10 } });
	expect((plate.features[0] as SketchFeature).entities.some((entity) => entity.id === cut?.id)).toBe(true);

	let drawnCurve = drawing();
	drawnCurve = editSketch(drawnCurve, { line: { x1: -12, y1: 4, x2: 12, y2: 4 } });
	drawnCurve = editSketch(drawnCurve, { curve: { points: [{ x: -8, y: 0 }, { x: 0, y: 6 }, { x: 8, y: 0 }] } });
	const curveSketch = drawnCurve.features[0] as SketchFeature;
	const curveCut = curveSketch.entities.find((entity) => entity.type === 'line');
	drawnCurve = editSketch(drawnCurve, { trim: { line: curveCut?.id || '', x: 0, y: 4 } });
	expect((drawnCurve.features[0] as SketchFeature).entities.some((entity) => entity.type === 'curve')).toBe(true);

	let blank = createPlate('plate-13', 'Plate');
	const hole = blank.features.find((feature) => feature.type === 'hole');
	if (hole && hole.type === 'hole') hole.profile = '';
	(blank.features[0] as SketchFeature).entities = (blank.features[0] as SketchFeature).entities.filter((entity) => entity.type !== 'circle');
	blank = editSketch(blank, { sketch: 'sketch-1', circle: { x: 1, y: 1, radius: 2 } });
	expect(blank.parameters.hole).toBe(4);
});
