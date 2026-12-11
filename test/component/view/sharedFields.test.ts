import { expect, test } from '@jest/globals';
import { fieldMark, shareFields } from '@/component/view/sharedFields';

function row(kind, slot, label, unit, key, value, hint = '') {
	return { id: fieldMark(kind, slot, label, unit), label, unit, key, value, hint, kind };
}

test('shared fields shrink to what every selected part has', () => {
	const cube = [
		row('value', 'width', 'Width', 'mm', 'cube-1.width', '20'),
		row('value', 'height', 'Height', 'mm', 'cube-1.height', '10'),
		row('position', 'x', 'X', 'mm', 'placement:body-1:x', '0'),
	];
	const cylinder = [
		row('value', 'radius', 'Radius', 'mm', 'cyl.radius', '5'),
		row('value', 'height', 'Height', 'mm', 'cyl.height', '12'),
		row('position', 'x', 'X', 'mm', 'placement:body-2:x', '4'),
	];
	const shared = shareFields([cube, cylinder]);
	expect(shared.map((field) => field.label)).toEqual(['Height', 'X']);
	expect(shared[0].mixed).toBe(true);
	expect(shared[0].value).toBe('');
	expect(shared[0].keys).toEqual(['cube-1.height', 'cyl.height']);
	expect(shared[1].mixed).toBe(true);
	expect(shared[1].keys).toEqual(['placement:body-1:x', 'placement:body-2:x']);
});

test('a later part removes a value the earlier parts shared', () => {
	const width = (key) => row('value', 'width', 'Width', 'mm', key, '8');
	const height = (key) => row('value', 'height', 'Height', 'mm', key, '8');
	const shared = shareFields([[width('a'), height('a')], [width('b'), height('b')], [height('c')]]);
	expect(shared.map((field) => field.label)).toEqual(['Height']);
	expect(shared[0].mixed).toBe(false);
	expect(shared[0].value).toBe('8');
	expect(shared[0].keys).toEqual(['a', 'b', 'c']);
});

test('the same label on a different slot stays separate', () => {
	const left = [
		row('position', 'x', 'X', 'mm', 'pose:a:x', '1'),
		row('pivot', 'px', 'X', 'mm', 'pivot:a:x', '0'),
		row('value', 'radius', 'Radius', 'mm', 'cone.radius', '4'),
	];
	const right = [
		row('position', 'x', 'X', 'mm', 'pose:b:x', '1'),
		row('pivot', 'px', 'X', 'mm', 'pivot:b:x', '2'),
		row('value', 'radius', 'Radius 1', 'mm', 'other.radius', '4'),
	];
	const shared = shareFields([left, right]);
	expect(shared.map((field) => field.id)).toEqual([
		fieldMark('position', 'x', 'X', 'mm'),
		fieldMark('pivot', 'px', 'X', 'mm'),
	]);
	expect(shared[0].mixed).toBe(false);
	expect(shared[1].mixed).toBe(true);
});

test('one selection is not a multi edit, and duplicate keys collapse', () => {
	const only = [row('value', 'width', 'Width', 'mm', 'a.width', '1')];
	expect(shareFields([only])).toEqual([]);
	expect(shareFields([])).toEqual([]);
	const shared = shareFields([
		[row('position', 'x', 'X', 'mm', 'placement:body:x', '0'), row('position', 'x', 'X', 'mm', 'placement:body:x', '0')],
		[row('position', 'x', 'X', 'mm', 'placement:body:x', '0')],
	]);
	expect(shared[0].keys).toEqual(['placement:body:x']);
	expect(shared[0].hint).toBe('');
});

test('a hint stays when every part describes the value the same way', () => {
	const shared = shareFields([
		[row('value', 'bulge', 'Bulge', 'mm', 'a.bulge', '1', 'Pull the arc')],
		[row('value', 'bulge', 'Bulge', 'mm', 'b.bulge', '1', 'Pull the arc')],
	]);
	expect(shared[0].hint).toBe('Pull the arc');
	const mixed = shareFields([
		[row('value', 'bulge', 'Bulge', 'mm', 'a.bulge', '1', 'Pull the arc')],
		[row('value', 'bulge', 'Bulge', 'mm', 'b.bulge', '2', 'Other note')],
	]);
	expect(mixed[0].hint).toBe('');
	expect(mixed[0].mixed).toBe(true);
});
