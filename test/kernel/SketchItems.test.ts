import { expect, test } from '@jest/globals';
import { applyCommand, createBlank } from '@/kernel/Part';
import { createPlate } from '@/kernel/Plate';
import { editSketch } from '@/kernel/Sketch';
import { adoptItems, combineItems, dragItemPoint, itemFields, itemizeLoose, layoutItems, mirrorItems, offsetItem, releaseItem, removeItem, shiftItems, sketchRegions, syncItems, turnItem } from '@/kernel/SketchItems';
import { prepareFont } from '@/kernel/textOutline';
import { RebuildError } from '@/kernel/RebuildError';
import type { CadDocument, SketchFeature } from '@/types/model';

/** A new sketch on an empty part. */
function drawing(): CadDocument {
	return applyCommand(createBlank('part-1', 'Part'), { command: 'sketch' });
}

/** The only sketch on the part. */
function sketchOf(document: CadDocument): SketchFeature {
	return document.features[0] as SketchFeature;
}

test('curve fields name each handle', () => {
	expect(itemFields('curve', 5)).toEqual(['x0', 'y0', 'x1', 'y1', 'x2', 'y2', 'x3', 'y3', 'x4', 'y4']);
	expect(itemFields('text')).toEqual(['x', 'y', 'size']);
});

test('a plate hole sketch stays on the old drawing path', () => {
	const plate = createPlate('plate-1', 'Plate');
	expect(adoptItems(plate, plate.features[0] as SketchFeature)).toBe(false);
	expect((plate.features[0] as SketchFeature).items).toBeUndefined();
});

test('loose lines and circles become items, and a stub curve is dropped', () => {
	const document = createBlank('part-1', 'Part');
	const sketch: SketchFeature = {
		id: 'sketch-1',
		type: 'sketch',
		plane: 'xy',
		points: [
			{ id: 'a', x: 0, y: 0 },
			{ id: 'b', x: 10, y: 0 },
			{ id: 'c', x: 4, y: 4 },
			{ id: 'd', x: 1, y: 1 },
		],
		entities: [
			{ id: 'line-a', type: 'line', a: 'a', b: 'b' },
			{ id: 'circle-a', type: 'circle', center: 'c', radius: 2 },
			{ id: 'curve-a', type: 'curve', points: ['d'], a: 'd', b: 'd' },
		],
		constraints: [],
		profiles: [],
	};
	document.features = [sketch];
	itemizeLoose(document, sketch);
	expect(sketch.items?.some((item) => item.kind === 'line')).toBe(true);
	expect(sketch.items?.some((item) => item.kind === 'circle')).toBe(true);
	expect(sketch.entities.some((entity) => entity.id === 'curve-a')).toBe(false);
});

test('releasing an item drops its sizes, and a merge member stays put', () => {
	let document = drawing();
	document = editSketch(document, { rectangle: { x1: 0, y1: 0, x2: 8, y2: 5 } });
	document = editSketch(document, { rectangle: { x1: 2, y1: 1, x2: 6, y2: 4 } });
	document = editSketch(document, { line: { x1: 12, y1: 0, x2: 20, y2: 0 } });
	const sketch = sketchOf(document);
	combineItems(sketch, 'diff', 'rect-1', ['rect-2']);
	expect(() => releaseItem(document, sketch, 'rect-2')).toThrow(/merge, diff or intersect/);
	releaseItem(document, sketch, 'line-1');
	expect(sketch.items?.some((item) => item.id === 'line-1')).toBe(false);
	expect(document.parameters['sketch-1.line-1.x1']).toBeUndefined();
});

test('dragging a rectangle corner resizes it, and a tiny polygon is refused', () => {
	let document = drawing();
	document = editSketch(document, { rectangle: { x1: 0, y1: 0, x2: 8, y2: 5 } });
	document = editSketch(document, { polygon: { x: 20, y: 0, radius: 4, sides: 6 } });
	const sketch = sketchOf(document);
	expect(dragItemPoint(document, sketch, 'rect-1-p0', -2, -1)).toBe(true);
	expect(document.parameters['sketch-1.rect-1.width']).toBeGreaterThan(8);
	expect(() => dragItemPoint(document, sketch, 'polygon-1-p0', 20, 0)).toThrow(RebuildError);
});

test('a mirror across a line copies the circle to the other side', () => {
	let document = drawing();
	document = editSketch(document, { line: { x1: 0, y1: -8, x2: 0, y2: 8 } });
	document = editSketch(document, { circle: { x: 6, y: 0, radius: 2 } });
	const sketch = sketchOf(document);
	const copied = mirrorItems(document, sketch, ['circle-1'], 'line-1');
	expect(copied).toHaveLength(1);
	expect(document.parameters['sketch-1.circle-2.x']).toBeCloseTo(-6);
	expect(() => mirrorItems(document, sketch, ['circle-1'], 'circle-1')).toThrow(/Mirror across a line/);
});

test('missing polygon sides fall back to six', () => {
	let document = drawing();
	document = editSketch(document, { polygon: { x: 0, y: 0, radius: 5 } });
	const sketch = sketchOf(document);
	delete document.parameters['sketch-1.polygon-1.sides'];
	layoutItems(sketch, document.parameters);
	expect(sketch.points.filter((point) => point.id.startsWith('polygon-1-p'))).toHaveLength(6);
});

test('sketch regions include text and a loose circle', async () => {
	await prepareFont();
	let document = drawing();
	document = editSketch(document, { text: { x: 0, y: 0, size: 8, letters: 'Hi' } });
	const sketch = sketchOf(document);
	const regions = sketchRegions(sketch, document.parameters);
	expect(regions.some((region) => 'op' in region && region.op === 'merge')).toBe(true);
	const loose: SketchFeature = {
		id: 'sketch-2',
		type: 'sketch',
		plane: 'xy',
		points: [{ id: 'c', x: 2, y: 3 }],
		entities: [{ id: 'circle-a', type: 'circle', center: 'c', radius: 4 }],
		constraints: [],
		profiles: [],
	};
	expect(sketchRegions(loose, {})).toEqual([{ circle: { x: 2, y: 3, radius: 4 } }]);
});

test('a legacy sketch becomes items, and a curve or circle point can be dragged', () => {
	const plate = createPlate('plate-1', 'Plate');
	const recipe = plate.features[0] as SketchFeature;
	expect(adoptItems(plate, recipe)).toBe(false);
	const legacy: SketchFeature = {
		id: 'sketch-2',
		type: 'sketch',
		plane: 'xy',
		points: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 8, y: 0 }, { id: 'c', x: 4, y: 4 }],
		entities: [
			{ id: 'line-a', type: 'line', a: 'a', b: 'b' },
			{ id: 'curve-a', type: 'curve', a: 'a', b: 'b', points: ['a', 'c', 'b'] },
		],
		constraints: [],
		profiles: [],
	};
	const document = createBlank('part-2', 'Part');
	document.features.push(legacy);
	expect(adoptItems(document, legacy)).toBe(true);
	expect(legacy.items?.length).toBeGreaterThan(0);
	let drawn = drawing();
	drawn = editSketch(drawn, { curve: { points: [{ x: 0, y: 0 }, { x: 4, y: 6 }, { x: 10, y: 0 }] } });
	drawn = editSketch(drawn, { circle: { x: 2, y: 2, radius: 3 } });
	const sketch = sketchOf(drawn);
	expect(dragItemPoint(drawn, sketch, 'curve-1-p1', 5, 7)).toBe(true);
	expect(dragItemPoint(drawn, sketch, 'circle-1-p0', 3, 3)).toBe(true);
	expect(() => dragItemPoint(drawn, sketch, 'curve-1-p9', 0, 0)).toThrow(/curve/);
});

test('items can turn, shift, offset, mirror, split, and write solved sizes back', async () => {
	await prepareFont();
	let document = drawing();
	document = editSketch(document, { line: { x1: 0, y1: -10, x2: 0, y2: 10 } });
	document = editSketch(document, { arc: { x1: 4, y1: 0, x2: 10, y2: 0, x3: 7, y3: 3 } });
	document = editSketch(document, { curve: { points: [{ x: 12, y: 0 }, { x: 16, y: 4 }, { x: 20, y: 0 }] } });
	document = editSketch(document, { rectangle: { x1: 0, y1: 12, x2: 8, y2: 18 } });
	document = editSketch(document, { polygon: { x: 16, y: 16, radius: 3, sides: 5 } });
	document = editSketch(document, { circle: { x: 24, y: 8, radius: 2 } });
	document = editSketch(document, { text: { x: 0, y: 22, size: 6, letters: 'A' } });
	const sketch = sketchOf(document);
	turnItem(document, sketch, 'arc-1', 15);
	turnItem(document, sketch, 'curve-1', 10);
	turnItem(document, sketch, 'rect-1', 20);
	turnItem(document, sketch, 'polygon-1', 12);
	expect(shiftItems(document, sketch, [{ id: 'curve-1-p0', x: document.parameters['sketch-1.curve-1.x0'] + 1, y: document.parameters['sketch-1.curve-1.y0'] }, { id: 'curve-1-p1', x: document.parameters['sketch-1.curve-1.x1'] + 1, y: document.parameters['sketch-1.curve-1.y1'] }, { id: 'curve-1-p2', x: document.parameters['sketch-1.curve-1.x2'] + 1, y: document.parameters['sketch-1.curve-1.y2'] }])).toBe(true);
	expect(shiftItems(document, sketch, [{ id: 'circle-1-c', x: 25, y: 8 }])).toBe(true);
	offsetItem(document, sketch, 1, 'polygon-1');
	expect(sketch.items?.some((item) => item.id === 'polygon-2')).toBe(true);
	expect(dragItemPoint(document, sketch, 'polygon-1-p0', 16, 20)).toBe(true);
	mirrorItems(document, sketch, ['arc-1', 'curve-1', 'polygon-1', 'text-1', 'rect-1'], 'line-1');
	document = editSketch(document, { rectangle: { x1: 30, y1: 0, x2: 38, y2: 6 } });
	document = editSketch(document, { rectangle: { x1: 32, y1: 1, x2: 36, y2: 5 } });
	combineItems(sketchOf(document), 'merge', 'rect-2', ['rect-3']);
	turnItem(document, sketchOf(document), 'merge-1', 8);
	mirrorItems(document, sketchOf(document), ['merge-1'], 'line-1');
	document.parameters['sketch-1.circle-1.x'] = 26;
	layoutItems(sketchOf(document), document.parameters);
	syncItems(sketchOf(document), document.parameters);
	expect(document.parameters['sketch-1.circle-1.x']).toBe(26);
	let split = drawing();
	split = editSketch(split, { line: { x1: 0, y1: 0, x2: 12, y2: 0 } });
	split = editSketch(split, { line: { x1: 4, y1: -4, x2: 4, y2: 4 } });
	split = editSketch(split, { line: { x1: 8, y1: -4, x2: 8, y2: 4 } });
	split = editSketch(split, { trim: { line: 'line-1-e0', x: 6, y: 0 } });
	expect(sketchOf(split).items?.some((item) => item.id === 'line-4')).toBe(true);
	const looped: SketchFeature = {
		id: 'sketch-2',
		type: 'sketch',
		plane: 'xy',
		points: [
			{ id: 'a', x: 0, y: 0 },
			{ id: 'b', x: 8, y: 0 },
			{ id: 'c', x: 8, y: 6 },
			{ id: 'd', x: 0, y: 6 },
			{ id: 'e', x: 4, y: 3 },
		],
		entities: [
			{ id: 'l1', type: 'line', a: 'a', b: 'b' },
			{ id: 'arc', type: 'arc', a: 'b', b: 'c', sagitta: 1 },
			{ id: 'curve', type: 'curve', a: 'c', b: 'd', points: ['c', 'e', 'd'] },
			{ id: 'l2', type: 'line', a: 'd', b: 'a' },
		],
		constraints: [],
		profiles: [],
	};
	expect(sketchRegions(looped, {}).some((region) => 'loop' in region)).toBe(true);
	const shared: SketchFeature = {
		id: 'sketch-3',
		type: 'sketch',
		plane: 'xy',
		points: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 6, y: 0 }, { id: 'c', x: 6, y: 4 }],
		entities: [
			{ id: 'one', type: 'line', a: 'a', b: 'b' },
			{ id: 'two', type: 'line', a: 'b', b: 'c' },
		],
		constraints: [],
		profiles: [],
	};
	const host = createBlank('part-3', 'Part');
	host.features.push(shared);
	itemizeLoose(host, shared);
	expect(shared.constraints.some((constraint) => constraint.type === 'coincident')).toBe(true);
	removeItem(document, sketchOf(document), 'rect-3');
	expect(sketchOf(document).items?.some((item) => item.id === 'merge-1')).toBe(false);
});
