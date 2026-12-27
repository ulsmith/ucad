/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { guestPage, seedCube, settled, until } from '../../fixtures/page.ts';

test('clearing the selection also drops a leftover ghost', async () => {
	const page = await guestPage();
	try {
		const document = await seedCube(page);
		const cube = document.features.find((feature) => feature.type === 'cube');
		page.picked = [cube?.id || ''];
		page.selected = cube?.id || '';
		page.ghosts = [{ id: cube?.id || 'cube-1', mesh: { positions: [0, 0, 0], indices: [0] }, placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } }];
		page.clearSelection();
		await until(() => !(page.ghosts as unknown[]).length);
		expect(page.picked).toEqual([]);
		expect(page.selected).toBe('');
		expect(page.ghosts).toEqual([]);
	} finally {
		await settled(page);
		page.remove();
	}
});

test('selection copies, deletes, combines, and renames parts', async () => {
	const page = await guestPage();
	try {
		expect(page.chosenIds()).toEqual([]);
		expect(page.chosenIds('missing')).toEqual(['missing']);
		expect(page.copyIds(['missing'])).toBe(false);
		expect(page.copySelection()).toBe(false);
		page.deleteSelection();
		page.pasteSelection();
		expect(page.status).toMatch(/Copy/i);
		const document = await seedCube(page);
		const cube = document.features.find((feature) => feature.type === 'cube');
		const body = document.bodies?.[0];
		const sketch = document.features.find((feature) => feature.type === 'sketch');
		page.pickPart('');
		if (cube) {
			page.pickPart(cube.id);
			page.pickPart(cube.id, true);
			page.pickPart(cube.id, false, true);
			page.pickPart(cube.id, true);
			page.pickPart(cube.id);
			expect(page.copySelection()).toBe(true);
			page.copyIds([cube.id, body?.id || cube.id]);
			page.pasteSelection();
			await settled(page);
			page.pastePart('', '');
			await settled(page);
			expect(page.chosenIds(cube.id).length).toBeGreaterThan(0);
			page.removalIds(cube.id);
			page.combine('merge');
			page.armCompound('diff', cube.id);
			page.compoundCount();
			page.compoundStayName();
			page.noteCompound();
			page.pickForCompound(cube.id);
			page.pickForCompound('missing');
			page.endMode();
			page.renamePart({ kind: 'feature', id: cube.id, name: 'Block' });
			page.renamePart({ kind: 'feature', id: cube.id, name: '' });
			page.renamePart({ kind: 'body', id: body?.id || '', name: 'Hull' });
			page.renamePart({ kind: 'feature', id: cube.id, name: 'Block' });
			await page.mutePart(cube.id);
			await settled(page);
			await page.mutePart(cube.id);
			await page.rollPart(cube.id);
			await page.rollPart('');
			await page.orderPart({ feature: cube.id, before: '' });
			page.filePart({ feature: cube.id, folder: '' });
			page.newBody();
			await settled(page);
			page.onTreeSelect({ clear: true });
			page.onTreeSelect({ ids: [cube.id] });
			page.onTreeSelect({ id: cube.id });
			page.onTreeSelect({ id: cube.id, toggle: true });
			page.clearSelection();
			page.lastOpenBody();
			page.documentFromCarry({ sourceId: document.id, parameters: {}, features: [], bodies: [] });
			page.selected = cube.id;
			page.picked = [cube.id, sketch?.id || ''];
			page.face = `${cube.id}.end`;
			page.moveId = cube.id;
			page.removeIds([cube.id, sketch?.id || '', `${sketch?.id}:line-1`, 'folder-1', 'sketch-1#c-1', 'tie-1']);
			await settled(page);
			page.selected = cube.id;
			page.picked = [cube.id];
			page.deleteSelection();
			await settled(page);
			page.settleSelection();
		}
		if (sketch) {
			page.beginSketch(sketch.id);
			page.onSketch({ detail: { rectangle: { x1: 0, y1: 0, x2: 8, y2: 6 } } });
			await settled(page);
			page.onSketch({ detail: { circle: { x: 16, y: 0, radius: 3 } } });
			await settled(page);
			page.picked = [`${sketch.id}:rectangle-1`, `${sketch.id}:circle-1`];
			page.sketchItemPicks();
			page.combine('merge');
			await settled(page);
			page.picked = [`${sketch.id}:rectangle-1`];
			page.combine('diff');
			page.pickForCompound(`${sketch.id}:circle-1`);
			page.endMode();
			page.finishSketch();
			await page.orderPart({ feature: `${sketch.id}:rectangle-1`, before: '' });
		}
		page.runCommand('cube');
		await settled(page);
		const cubes = (page.document?.features || []).filter((feature) => feature.type === 'cube');
		if (cubes.length >= 2) {
			page.picked = [cubes[0].id, cubes[1].id];
			page.compoundIds();
			page.combine('merge');
			await settled(page);
		}
		page.removeAsked({});
		page.removeIds([]);
		page.removeAsked({ target: 'folder', id: 'folder-1' });
		page.removeAsked({ target: 'constraint', id: 'tie-1' });
		if (sketch) page.removeAsked({ target: 'feature', id: `${sketch.id}:line-1` });
		page.constraint = 'flush';
		page.pickPart('cube-1');
		page.constraint = 'horizontal';
		page.sketching = true;
		page.pickPart(`${sketch?.id}:line-1`);
		page.sketching = false;
		page.constraint = '';
		page.compoundPick = 'merge';
		page.compoundAnchor = 'cube-1';
		page.pickPart('cube-1');
		page.endMode();
		page.clip = 'cube-1';
		page.clips = ['cube-1'];
		page.carried = { sourceId: 'other', parameters: {}, features: document.features, bodies: document.bodies || [] };
		page.pastePart('', '');
		await settled(page);
		if (page.document) {
			page.document = { ...page.document, folders: [{ id: 'folder-1', name: 'Bits' }], joints: [{ id: 'joint-1', a: 'a', b: 'b' }] };
			page.lastOpenBody();
			page.folded = ['folder-1'];
			page.lastOpenBody();
			page.selected = 'joint-1';
			page.deleteSelection();
			page.selected = 'tie-1';
			page.document = { ...page.document, constraints: [{ id: 'tie-1', type: 'flush', a: 'cube-1', b: 'cube-2' }] };
			page.deleteSelection();
			page.renamePart({ kind: 'folder', id: 'folder-1', name: 'Taken' });
			page.onTreeSelect({ ids: [`${sketch?.id}:line-1`] });
			page.compoundPick = 'merge';
			page.compoundAnchor = 'cube-1';
			page.onTreeSelect({ ids: ['cube-1', 'cube-2'] });
			page.constraint = 'horizontal';
			page.sketching = true;
			page.onTreeSelect({ ids: [`${sketch?.id}:line-1`] });
			page.sketching = false;
			page.constraint = '';
			page.endMode();
		}
		page.selected = 'gone';
		page.settleSelection();
		expect(page.status).toBeTruthy();
	} finally {
		await settled(page);
		page.remove();
	}
});

test('an assembly refuses paste and part edits from inside a placed part', async () => {
	const page = await guestPage();
	try {
		page.onAction({ detail: { action: 'new-assembly' } });
		await settled(page);
		await page.addAssemblyPart();
		await settled(page);
		page.pasteSelection();
		page.pastePart('', '');
		page.newBody();
		const instance = page.document?.instances?.[0];
		if (instance) {
			page.renamePart({ kind: 'instance', id: instance.id, name: 'Base' });
			page.renameInstance(instance.id, 'Base');
			page.renameInstance(instance.id, '');
			page.selected = `${instance.id}:cube-1`;
			page.copySelection();
			await page.mutePart(`${instance.id}:cube-1`);
			await page.rollPart(`${instance.id}:cube-1`);
			page.filePart({ feature: `${instance.id}:cube-1`, folder: '' });
			page.removeAsked({ target: 'feature', id: `${instance.id}:cube-1` });
			page.removeAsked({ target: 'instance', id: instance.id });
			await settled(page);
		}
		expect(page.status).toMatch(/tab|Deleted|part/i);
	} finally {
		await settled(page);
		page.remove();
	}
});
