import { expect, test } from '@jest/globals';
import { closedItem, constraintHosts, constraintLabel, constraintName, constraintRef, draftShape, draggedSizes, findConstraint, findItem, isCombo, itemAngle, itemConstraints, itemEntities, itemFields, itemKey, itemLength, itemName, itemOwning, itemPoints, itemRef, joinedPointIds, kindName, layoutSketch, nestedItems, ownedBy, parseConstraintRef, parseItemRef, readField } from '@/library/sketchItems';

const line = { id: 'line-1', kind: 'line' };
const arc = { id: 'arc-1', kind: 'arc' };
const curve = { id: 'curve-1', kind: 'curve', count: 3 };
const circle = { id: 'circle-1', kind: 'circle' };
const rectangle = { id: 'rect-1', kind: 'rectangle' };
const polygon = { id: 'poly-1', kind: 'polygon' };
const text = { id: 'text-1', kind: 'text', name: 'Label' };
const merge = { id: 'merge-1', kind: 'merge', target: 'line-1', tools: ['arc-1'] };

/** A sketch whose items already have sizes. */
function sketch() {
	return {
		id: 'sketch-1',
		type: 'sketch',
		items: [line, arc, curve, circle, rectangle, polygon, text, merge],
		points: [
			{ id: 'line-1-p0', x: 0, y: 0 },
			{ id: 'line-1-p1', x: 10, y: 0 },
			{ id: 'keep', x: 1, y: 1, fixed: true },
		],
		entities: [{ id: 'line-1-e0', type: 'line', a: 'line-1-p0', b: 'line-1-p1' }],
	};
}

const sizes = {
	'sketch-1.line-1.x1': 0,
	'sketch-1.line-1.y1': 0,
	'sketch-1.line-1.x2': 10,
	'sketch-1.line-1.y2': 0,
	'sketch-1.arc-1.x1': 0,
	'sketch-1.arc-1.y1': 0,
	'sketch-1.arc-1.x2': 8,
	'sketch-1.arc-1.y2': 0,
	'sketch-1.arc-1.bulge': 3,
	'sketch-1.arc-1.bias': 20,
	'sketch-1.curve-1.x0': 0,
	'sketch-1.curve-1.y0': 0,
	'sketch-1.curve-1.x1': 4,
	'sketch-1.curve-1.y1': 2,
	'sketch-1.curve-1.x2': 8,
	'sketch-1.curve-1.y2': 0,
	'sketch-1.circle-1.x': 4,
	'sketch-1.circle-1.y': 4,
	'sketch-1.circle-1.radius': 2,
	'sketch-1.rect-1.x': 0,
	'sketch-1.rect-1.y': 0,
	'sketch-1.rect-1.width': 10,
	'sketch-1.rect-1.height': 6,
	'sketch-1.rect-1.angle': 0,
	'sketch-1.poly-1.x': 0,
	'sketch-1.poly-1.y': 0,
	'sketch-1.poly-1.radius': 5,
	'sketch-1.poly-1.sides': 0,
	'sketch-1.poly-1.angle': 15,
};

test('a reference names the sketch and the item', () => {
	expect(itemFields('nope')).toEqual([]);
	expect(itemFields('line').map((field) => field[0])).toEqual(['x1', 'y1', 'x2', 'y2']);
	expect(itemFields('arc').map((field) => field[0])).toEqual(['x1', 'y1', 'x2', 'y2', 'bulge', 'bias']);
	expect(itemFields('curve', 0)).toHaveLength(4);
	expect(itemKey('sketch-1', 'line-1', 'x1')).toBe('sketch-1.line-1.x1');
	expect(itemRef('sketch-1', 'line-1')).toBe('sketch-1:line-1');
	expect(parseItemRef('')).toBeNull();
	expect(parseItemRef('sketch-1:line-1')).toEqual({ sketch: 'sketch-1', item: 'line-1' });
	expect(parseItemRef('part:sketch-1:line-1')).toEqual({ sketch: 'part:sketch-1', item: 'line-1' });
	expect(parseItemRef('a.b:c')).toBeNull();
	expect(parseItemRef('only')).toBeNull();
	expect(findItem(null, 'sketch-1:line-1')).toBeNull();
	expect(findItem({ features: [sketch()] } as never, 'sketch-1:line-1')?.item.id).toBe('line-1');
	expect(findItem({ features: [sketch()] } as never, 'sketch-1:missing')).toBeNull();
	expect(constraintRef('sketch-1', 'c-1')).toBe('sketch-1#c-1');
	expect(parseConstraintRef('sketch-1#c-1')).toEqual({ sketch: 'sketch-1', constraint: 'c-1' });
	expect(parseConstraintRef('sketch-1:line-1')).toBeNull();
	expect(parseConstraintRef('#c-1')).toBeNull();
	expect(constraintLabel('flush')).toBe('Flush');
	expect(constraintName({ type: 'distance', b: 'line-1-p1', value: 'gap' }, { gap: 12 })).toBe('Distance 12 mm');
	expect(constraintName({ type: 'distance', value: 8 })).toBe('Diameter 8 mm');
	expect(constraintName({ type: 'angle', value: 45 })).toBe('Angle 45°');
	expect(findConstraint({ features: [{ ...sketch(), constraints: [{ id: 'c-1', type: 'horizontal', line: 'line-1-e0' }] }] } as never, 'sketch-1#c-1')?.constraint.id).toBe('c-1');
	const held = { ...sketch(), constraints: [{ id: 'c-1', type: 'parallel', a: 'line-1-e0', b: 'missing' }] };
	expect(constraintHosts(held, held.constraints[0])).toEqual(['line-1']);
	expect(itemConstraints(held, 'line-1').map((constraint) => constraint.id)).toEqual(['c-1']);
	expect(findConstraint(null, 'sketch-1#c-1')).toBeNull();
});

test('names, ownership, and closed shapes follow the item', () => {
	expect(isCombo(undefined)).toBe(false);
	expect(isCombo(merge)).toBe(true);
	expect(closedItem(circle)).toBe(true);
	expect(closedItem(line)).toBe(false);
	expect(itemName(text)).toBe('Label');
	expect(itemName(line)).toBe('Line 1');
	expect(itemName({ id: 'mark', kind: 'bolt' })).toBe('bolt');
	expect(kindName('merge')).toBe('Merge');
	expect(kindName('bolt')).toBe('bolt');
	expect(nestedItems(sketch()).has('line-1')).toBe(true);
	expect(ownedBy('line-1', 'line-1-p0')).toBe(true);
	expect(ownedBy('line-1', 'line-1-c')).toBe(true);
	expect(ownedBy('line-1', 'other')).toBe(false);
	expect(itemOwning(sketch(), 'line-1-e0')?.id).toBe('line-1');
	expect(itemOwning(null, 'line-1-e0')).toBeUndefined();
	expect(itemPoints(sketch(), 'line-1')).toEqual(['line-1-p0', 'line-1-p1']);
	expect(itemEntities(sketch(), 'missing')).toEqual([]);
	expect(itemEntities(sketch(), 'line-1')).toEqual(['line-1-e0']);
	expect(itemEntities(sketch(), 'merge-1')).toEqual(['line-1-e0']);
	expect(readField(undefined, 's', 'i', 'sides')).toBe(6);
	expect(readField({}, 's', 'i', 'radius')).toBe(10);
	expect(readField({}, 's', 'i', 'width')).toBe(20);
	expect(readField({}, 's', 'i', 'bulge')).toBe(2);
	expect(readField({}, 's', 'i', 'x')).toBe(0);
	expect(readField(sizes, 'sketch-1', 'line-1', 'x2')).toBe(10);
});

test('layout rebuilds each shape, and a drag writes the size that moved', () => {
	const laid = layoutSketch(sketch(), sizes);
	expect(laid.entities.some((entity) => entity.id === 'circle-1-e0')).toBe(true);
	expect(laid.entities.some((entity) => entity.id === 'rect-1-e0')).toBe(true);
	expect(laid.entities.some((entity) => entity.id === 'poly-1-e0')).toBe(true);
	expect(laid.points.some((point) => point.id === 'keep' && point.fixed)).toBe(true);
	expect(layoutSketch({ id: 'sketch-1', type: 'sketch' }, {})).toEqual({ id: 'sketch-1', type: 'sketch' });
	const tiny = layoutSketch({ ...sketch(), items: [{ id: 'line-2', kind: 'line' }, { id: 'circle-2', kind: 'circle' }, { id: 'curve-2', kind: 'curve', count: 2 }] }, {});
	expect(tiny.entities.some((entity) => entity.id.startsWith('line-2'))).toBe(false);
	expect(joinedPointIds({ ...sketch(), points: [...sketch().points, { id: 'line-2-p0', x: 10, y: 0 }] }, 'line-1-p1')).toEqual(['line-1-p1']);
	expect(joinedPointIds({ ...sketch(), points: [...sketch().points, { id: 'line-2-p0', x: 10, y: 0 }], constraints: [{ type: 'coincident', a: 'line-1-p1', b: 'line-2-p0' }] }, 'line-1-p1')).toEqual(expect.arrayContaining(['line-1-p1', 'line-2-p0']));
	expect(draggedSizes(sketch(), sizes, 'line-1-p0', 1, 2)).toMatchObject({ 'sketch-1.line-1.x1': 1, 'sketch-1.line-1.y1': 2 });
	expect(draggedSizes(sketch(), sizes, 'curve-1-p1', 3, 4)?.['sketch-1.curve-1.x1']).toBe(3);
	expect(draggedSizes(sketch(), sizes, 'circle-1-c', 6, 7)).toMatchObject({ 'sketch-1.circle-1.x': 6 });
	expect(draggedSizes(sketch(), sizes, 'missing', 0, 0)).toBeNull();
	const withText = layoutSketch({ ...sketch(), points: [...sketch().points, { id: 'text-1-p0', x: 1, y: 1 }] }, sizes);
	expect(draggedSizes(withText, sizes, 'text-1-p0', 3, 5)?.['sketch-1.text-1.x']).toBe(2);
	expect(draggedSizes({ ...sketch(), points: [] }, sizes, 'text-1-p0', 1, 1)).toBeNull();
	const grown = draggedSizes(sketch(), sizes, 'rect-1-p2', 8, 5);
	expect(grown?.['sketch-1.rect-1.width']).toBeGreaterThan(0);
	expect(draggedSizes(sketch(), sizes, 'rect-1-p2', -5, -3)).toBeNull();
	expect(draggedSizes(sketch(), sizes, 'poly-1-p0', 4, 0)?.['sketch-1.poly-1.radius']).toBeGreaterThan(0);
	expect(draggedSizes(sketch(), sizes, 'poly-1-p0', 0, 0)).toBeNull();
});

test('an item angle and length come from its ends', () => {
	expect(itemAngle(sketch(), line, sizes)).toBe(0);
	expect(itemAngle(sketch(), curve, sizes)).not.toBeNull();
	expect(itemAngle(sketch(), rectangle, sizes)).toBe(0);
	expect(itemAngle(sketch(), circle, sizes)).toBeNull();
	expect(itemAngle(sketch(), merge, sizes)).toBe(0);
	expect(itemAngle(sketch(), merge, sizes, new Set(['merge-1']))).toBeNull();
	expect(itemLength(sketch(), line, sizes)).toBe(10);
	expect(itemLength(sketch(), curve, sizes)).toBeGreaterThan(8);
});

test('a draft shape stands in until the part answers', () => {
	expect(draftShape({ line: { x1: 0, y1: 0, x2: 4, y2: 0 } })?.entities[0].type).toBe('line');
	expect(draftShape({ arc: { x1: 0, y1: 0, x2: 4, y2: 0, x3: 2, y3: 2 } })?.entities[0].type).toBe('arc');
	expect(draftShape({ arc: { x1: 0, y1: 0, x2: 4, y2: 0, x3: 2, y3: 2, bias: 10 } })?.entities[0].bias).toBe(10);
	expect(draftShape({ curve: { points: [{ x: 0, y: 0 }, { x: 3, y: 1 }] } })?.entities[0].type).toBe('curve');
	expect(draftShape({ circle: { x: 1, y: 1, radius: 2 } })?.entities[0].type).toBe('circle');
	expect(draftShape({ rectangle: { x1: 0, y1: 0, x2: 4, y2: 2 } })?.entities).toHaveLength(4);
	expect(draftShape({ polygon: { x: 0, y: 0, radius: 3, sides: 5, angle: 0 } })?.points).toHaveLength(5);
	expect(draftShape({})).toBeNull();
});
