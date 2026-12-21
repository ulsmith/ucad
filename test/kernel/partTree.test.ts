import { expect, test } from '@jest/globals';
import { treeCases } from '../fixtures/tree/cases.mjs';
import { eyeLocked, eyeOf, ghostsOf, nodeHidden, treeSnapshot, viewOf } from '@/kernel/partTree';
import { bodyView, duplicateCopied, featureParents, shiftChanges } from '@/library/localShape';

for (const item of treeCases) {
	test(item.name, () => {
		const tree = treeSnapshot(item.document);
		expect(tree.parent).toEqual(item.parent);
		expect(tree.roots['body-1']).toEqual(item.roots);
		const wrapped = featureParents(item.document.features, item.document.bodies);
		for (const [id, parent] of Object.entries(item.parent)) expect(wrapped.get(id)).toBe(parent);
	});
}

test('a hidden merge keeps its ghost after hover leaves', () => {
	const item = treeCases.find((entry) => entry.name === 'two merges stay two merges');
	const view = { revealed: [], concealed: ['merge-1'] };
	expect(ghostsOf(item.document, view, { selected: ['merge-1'] })).toEqual(['merge-1']);
	expect(ghostsOf(item.document, view, { hovered: 'merge-1', selected: ['merge-1'] })).toEqual(['merge-1']);
	expect(viewOf(item.document, view).bodies[0].shown).toEqual(['cube-3', 'cube-4']);
});

test('a selected member that is drawn has no ghost, and hovering it still does', () => {
	const item = treeCases.find((entry) => entry.name === 'two merges stay two merges');
	const view = { revealed: [], concealed: [] };
	expect(ghostsOf(item.document, view, { selected: ['cube-1'] })).toEqual([]);
	expect(ghostsOf(item.document, view, { hovered: 'cube-1' })).toEqual(['cube-1']);
});

test('selecting a visible merge does not ghost it, and hovering it does while a member stays selected', () => {
	const item = treeCases.find((entry) => entry.name === 'two merges stay two merges');
	const view = { revealed: [], concealed: [] };
	expect(ghostsOf(item.document, view, { selected: ['merge-1'] })).toEqual([]);
	expect(ghostsOf(item.document, view, { hovered: 'merge-1', selected: ['cube-1'] })).toEqual(['merge-1']);
});

test('hovering a drawn root still ghosts it', () => {
	const item = treeCases.find((entry) => entry.name === 'open part');
	const view = { revealed: [], concealed: [] };
	expect(viewOf(item.document, view).bodies[0].shown).toContain('diff-1');
	expect(ghostsOf(item.document, view, { selected: ['diff-1'] })).toEqual([]);
	expect(ghostsOf(item.document, view, { hovered: 'diff-1' })).toEqual(['diff-1']);
});

test('a member of a hidden merge can be shown on its own', () => {
	const item = treeCases.find((entry) => entry.name === 'two merges stay two merges');
	const hidden = { revealed: [], concealed: ['merge-1'] };
	expect(eyeOf(item.document, 'cube-1', hidden)).toBe('reveal');
	expect(eyeOf(item.document, 'cube-1')).toBe('conceal');
	expect(nodeHidden(item.document, 'cube-1', hidden)).toBe(true);
	const shown = { revealed: ['cube-1'], concealed: ['merge-1'] };
	expect(nodeHidden(item.document, 'cube-1', shown)).toBe(false);
	expect(eyeOf(item.document, 'cube-1', shown)).toBe('reveal');
	const body = viewOf(item.document, shown).bodies[0];
	expect(body.revealed).toEqual(['cube-1']);
	expect(!body.shown.includes('merge-1')).toBeTruthy();
	expect(!body.shown.includes('cube-1')).toBeTruthy();
	expect(body.shown).toEqual(['cube-3', 'cube-4']);
});

test('an open merge draws every member and locks their eyes', () => {
	const item = treeCases.find((entry) => entry.name === 'two merges stay two merges');
	const open = { revealed: ['cube-1'], concealed: ['cube-2'] };
	expect(eyeLocked(item.document, 'cube-1', open)).toBe(true);
	expect(eyeLocked(item.document, 'cube-2', open)).toBe(true);
	expect(eyeLocked(item.document, 'merge-1', open)).toBe(false);
	expect(nodeHidden(item.document, 'cube-2', open)).toBe(false);
	const body = viewOf(item.document, open).bodies[0];
	expect(body.hidden).toEqual([]);
	expect(body.shown).toEqual(['cube-1', 'cube-2', 'cube-3', 'cube-4']);
	expect(body.revealed).toEqual([]);
	const shut = { revealed: ['cube-1'], concealed: ['cube-2', 'merge-1'] };
	expect(eyeLocked(item.document, 'cube-1', shut)).toBe(false);
	expect(nodeHidden(item.document, 'cube-1', shut)).toBe(false);
	expect(nodeHidden(item.document, 'cube-2', shut)).toBe(true);
	const shutBody = viewOf(item.document, shut).bodies[0];
	expect(shutBody.shown).toEqual(['cube-3', 'cube-4']);
	expect(shutBody.revealed).toEqual(['cube-1']);
});

test('an open diff locks its children and keeps them off the cut', () => {
	const item = treeCases.find((entry) => entry.name === 'open part');
	const open = { revealed: ['prism-2'], concealed: [] };
	expect(eyeLocked(item.document, 'prism-1', open)).toBe(true);
	expect(eyeLocked(item.document, 'diff-1', open)).toBe(false);
	expect(nodeHidden(item.document, 'prism-2', open)).toBe(true);
	expect(viewOf(item.document, open).bodies[0].revealed).toEqual([]);
	const shut = { revealed: ['prism-2'], concealed: ['diff-1'] };
	expect(eyeLocked(item.document, 'prism-2', shut)).toBe(false);
	expect(viewOf(item.document, shut).bodies[0].revealed).toEqual(['prism-2']);
});

test('a body does not lock the parts on it', () => {
	const document = {
		features: [
			{ id: 'cube-1', type: 'cube' },
			{ id: 'cube-2', type: 'cube' },
		],
		bodies: [{ id: 'body-1', features: ['cube-1', 'cube-2'] }],
	};
	expect(eyeLocked(document, 'cube-1', { revealed: [], concealed: [] })).toBe(false);
	expect(nodeHidden(document, 'cube-2', { revealed: [], concealed: ['cube-2'] })).toBe(true);
	expect(nodeHidden(document, 'cube-1', { revealed: [], concealed: ['cube-2'] })).toBe(false);
});

test('pasting a merge into a merge nests the copy under it', () => {
	const item = treeCases.find((entry) => entry.name === 'two merges stay two merges');
	const document = { ...item.document, parameters: {} };
	const pasted = duplicateCopied(document, 'merge-2', '', 'merge-1');
	expect(pasted).toBeTruthy();
	const tree = treeSnapshot(pasted.document);
	expect(tree.parent[pasted.featureId]).toBe('merge-1');
	expect(tree.roots['body-1'].includes(pasted.featureId)).toBe(false);
	expect(tree.roots['body-1']).toEqual(['merge-1', 'merge-2']);
	const nested = Object.entries(tree.parent).filter(([, parent]) => parent === pasted.featureId);
	expect(nested.length).toBe(2);
	expect(shiftChanges(item.document.features, item.document.bodies, 'merge-2', 'merge-1')).toBe(true);
	expect(shiftChanges(item.document.features, item.document.bodies, 'merge-1', 'cube-1')).toBe(false);
	const underFillet = {
		parameters: {},
		features: [
			...item.document.features,
			{ id: 'fillet-1', type: 'fillet', radius: 'fillet-1' },
		],
		bodies: [{ ...item.document.bodies[0], features: [...item.document.bodies[0].features, 'fillet-1'] }],
	};
	const inside = duplicateCopied(underFillet, 'merge-2', '', 'merge-1');
	expect(inside).toBeTruthy();
	const filleted = treeSnapshot(inside.document);
	expect(filleted.parent[inside.featureId]).toBe('merge-1');
	expect(filleted.roots['body-1']).toEqual(['fillet-1']);
});

test('the portal view matches the shared tree', () => {
	const item = treeCases.find((entry) => entry.name === 'open part');
	const body = item.document.bodies[0];
	expect(bodyView(body, item.document.features, item.document.bodies, [], [])).toEqual({
		hidden: [],
		shown: ['diff-1', 'cube-1', 'cube-2', 'cube-3'],
	});
	expect(bodyView(body, item.document.features, item.document.bodies, [], ['merge-1'])).toEqual({
		hidden: ['merge-1'],
		shown: ['diff-1'],
	});
});

test('a cut that names two bodies claims both trees', () => {
	const document = {
		features: [
			{ id: 'cube-1', type: 'cube' },
			{ id: 'cube-2', type: 'cube' },
			{ id: 'diff-1', type: 'diff', target: 'body-1', tool: 'body-2' },
		],
		bodies: [
			{ id: 'body-1', features: ['cube-1', 'diff-1'] },
			{ id: 'body-2', features: ['cube-2'] },
		],
	};
	const tree = treeSnapshot(document);
	expect(tree.parent['cube-2']).toBe('diff-1');
	expect(tree.roots['body-2']).toEqual([]);
});
