/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { readPart, rememberHandle, savePart } from '@/service/desk';
import { loadDiskPart } from '@/service/localApi';
import { writeOpenTabs } from '@/component/view/workspace-lib';
import { file } from '../../fixtures/directoryHandle.ts';
import { guestPage, mesh, seedCube, settled } from '../../fixtures/page.ts';

test('assembly helpers insert, fasten, hinge, and refuse edits on a part', async () => {
	const page = await guestPage();
	try {
		await seedCube(page);
		page.beginInsert();
		expect(page.status).toMatch(/assembly/i);
		await page.addAssemblyPart();
		expect(page.status).toMatch(/assembly/i);
		page.onAction({ detail: { action: 'new-assembly' } });
		await settled(page);
		page.beginInsert();
		expect(page.fileAsk === 'insert' || page.status).toBeTruthy();
		await page.addAssemblyPart();
		await settled(page);
		await page.addAssemblyPart();
		await settled(page);
		const instances = page.document?.instances || [];
		if (instances.length >= 2) {
			page.fastenParts(instances[0].id, instances[0].id);
			page.fastenParts('', instances[1].id);
			page.fastenParts(instances[0].id, 'missing');
			page.fastenParts(instances[0].id, instances[1].id);
			page.fastenParts(instances[0].id, instances[1].id);
			expect(page.status).toMatch(/fastened|already/i);
			const joint = page.document?.joints?.[0];
			if (joint) {
				page.onHinge({ id: 'missing' });
				page.onHinge({ id: joint.id, angle: Number.NaN });
				page.onHinge({ id: joint.id, angle: 30, play: false });
				page.onHinge({ id: joint.id, angle: 45, axis: 'x', play: true, seconds: 0.2 });
				await new Promise((resolve) => setTimeout(resolve, 80));
				page.onHinge({ id: joint.id, clear: true });
				page.unfasten(joint.id);
			}
			page.unfasten('missing');
		}
		page.rememberPartTrees();
		if (instances[0]) await page.updateInstance(instances[0].id, true);
		await page.updateInstance('missing');
		await page.insertPart('missing');
		await settled(page);
		expect(page.partTabNote()).toMatch(/tab/);
		expect(page.sourceVersions()).toBeTruthy();
		page.linkedOp({ type: 'shown' });
		page.linkedOp({ type: 'title', name: 'x' });
	} finally {
		await settled(page);
		page.remove();
	}
});

test('placed parts resolve picks, stale versions, and a missing mesh', async () => {
	const page = await guestPage();
	try {
		page.onAction({ detail: { action: 'new-assembly' } });
		await settled(page);
		const placed = page.document;
		if (placed) {
			const body = { id: 'body-1', name: 'Body', features: ['cube-1'], placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, mesh };
			const empty = { id: 'body-2', name: 'Empty', features: ['cube-2'], placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } };
			const feature = { id: 'cube-1', type: 'cube', name: 'Cube' };
			placed.kind = 'assembly';
			placed.instances = [
				{ id: 'inst-1', name: 'Bracket', source: placed.id, version: 1, features: [feature], bodies: [body], parameters: { width: 20 }, placement: body.placement },
				{ id: 'inst-2', name: 'Latch', source: 'missing-source', version: 1, features: [{ id: 'cube-2', type: 'cube' }], bodies: [empty], parameters: { width: 12 }, placement: { x: 30, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } },
			];
			page.adopt(placed);
			expect(page.isAssembly()).toBe(true);
			expect(page.resolvePickId('cube-1')).toBe('inst-1:cube-1');
			expect(page.resolvePickId('inst-1:cube-1')).toBe('inst-1:cube-1');
			expect(page.resolvePickId('missing')).toBe('missing');
			expect(page.ownerOf('inst-1:cube-1')?.local).toBe('cube-1');
			expect(page.ownerOf('inst-1')?.local).toBe('');
			expect(page.ownerOf('')).toBeNull();
			expect(page.insidePart('inst-1:cube-1')?.id).toBe('inst-1');
			expect(page.insidePart('inst-1')).toBeNull();
			page.selected = 'inst-1:cube-1';
			page.picked = ['inst-1:cube-1'];
			expect(page.partInspectLocked()).toMatch(/tab/);
			page.selected = '';
			page.picked = [];
			expect(page.partInspectLocked()).toBe('');
			expect(page.linkedInstance()).toBeNull();
			page.selected = 'inst-2';
			expect(page.linkedInstance()?.id).toBe('inst-2');
			page.sketchId = 'inst-1:cube-1';
			page.selected = '';
			page.linkedInstance();
			expect(page.partView(placed.instances[0]).kind).toBe('part');
			expect(page.viewFeatures().some((item) => item.id === 'inst-1:cube-1')).toBe(true);
			expect(page.viewParameters()['inst-1:width']).toBe(20);
			expect(page.shapeDocument()?.features.length).toBeGreaterThan(0);
			page.partStale(placed.instances[0]);
			page.armAssemblyPlacer('missing');
			page.armAssemblyPlacer('inst-1');
			page.armAssemblyPlacer('inst-2');
			page.fastenParts('inst-1', 'inst-2');
			page.concealed = ['inst-2'];
			page.armAssemblyPlacer('inst-1');
			page.showHinge('inst-2', { axis: 'z', angle: 30, pivot: { x: 0, y: 0, z: 0 }, rest: { x: 30, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } }, 15);
			page.hingeOf(placed, { id: 'joint-1', a: 'inst-1', b: 'missing' }, { angle: 10 });
			page.stopMotion();
			page.playHinge('inst-2', 'joint-1', { axis: 'z', angle: 20, pivot: { x: 0, y: 0, z: 0 }, rest: { x: 30, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } }, 0.2);
			await new Promise((resolve) => setTimeout(resolve, 250));
			await page.rememberPartTrees();
			await page.keepAssemblyMeshes(placed);
			page.linkedOp({ type: 'rename', id: 'inst-1:cube-1' });
		}
		expect(page.document?.kind).toBe('assembly');
	} finally {
		await settled(page);
		page.remove();
	}
});

test('an assembly can update a part after that part is opened from its file', async () => {
	const page = await guestPage();
	try {
		const part = await seedCube(page);
		const stored = await readPart('guest', part.id);
		if (!stored?.document) throw new Error('The part was not stored.');
		stored.document = { ...stored.document, version: 4 };
		stored.version = 4;
		await savePart(stored);
		page.adopt(stored.document as never);
		page.onAction({ detail: { action: 'new-assembly' } });
		await settled(page);
		await page.insertPart(part.id);
		await settled(page);
		const instance = page.document?.instances?.[0];
		expect(instance?.version).toBe(4);
		const reopened = await loadDiskPart({ cad: 1, name: stored.name, document: stored.document });
		expect(reopened.version).toBe(4);
		const again = await readPart('guest', part.id);
		if (!again?.document) throw new Error('The reopened part was not stored.');
		again.document = { ...again.document, version: 5 };
		again.version = 5;
		await savePart(again);
		await page.refreshDocuments();
		const placed = page.document?.instances?.[0];
		expect(placed && page.partStale(placed)).toBe(true);
		page.documents = [{ id: part.id, version: 2 }];
		expect(placed && page.partStale(placed)).toBe(true);
	} finally {
		await settled(page);
		page.remove();
	}
});

test('an assembly marks an inserted assembly stale when that assembly is newer', async () => {
	const page = await guestPage();
	try {
		page.onAction({ detail: { action: 'new-assembly' } });
		await settled(page);
		const legId = page.document?.id || '';
		page.onAction({ detail: { action: 'new-assembly' } });
		await settled(page);
		await page.insertPart(legId);
		await settled(page);
		const placed = page.document?.instances?.[0];
		expect(placed?.source).toBe(legId);
		const newer = (placed?.version || 1) + 1;
		page.documents = [{ id: legId, kind: 'assembly', version: newer }];
		page.sourceLive = { [legId]: newer };
		expect(page.sourceVersions()[legId]).toBe(newer);
		expect(placed && page.partStale(placed)).toBe(true);
	} finally {
		await settled(page);
		page.remove();
	}
});

test('an assembly can update a part after a later file open saved it under a new id', async () => {
	writeOpenTabs('guest', [], '');
	const page = await guestPage();
	try {
		const part = await seedCube(page);
		page.onAction({ detail: { action: 'new-assembly' } });
		await settled(page);
		await page.insertPart(part.id);
		await settled(page);
		expect(page.document?.instances?.[0]?.source).toBe(part.id);
		const stored = await readPart('guest', part.id);
		if (!stored?.document) throw new Error('The part was not stored.');
		const nextId = 'saved-shin';
		const saved = { ...stored.document, id: nextId, version: 5 };
		await savePart({ ...stored, id: nextId, key: '', version: 5, document: saved });
		const handleNode = { kind: 'file' as const, name: `${part.name}.cad.json`, text: JSON.stringify({ cad: 1, name: part.name, document: saved }), lastModified: Date.now() };
		const handle = file(handleNode, new Map([[handleNode.name, handleNode]]));
		await rememberHandle(part.id, handle);
		await rememberHandle(nextId, handle);
		await page.refreshDocuments();
		const placed = page.document?.instances?.[0];
		expect(placed?.source).toBe(part.id);
		expect(placed && page.partStale(placed)).toBe(true);
		await page.updateInstance(placed?.id || '');
		await settled(page);
		expect(page.document?.instances?.[0]?.version).toBe(5);
		expect(page.document?.instances?.[0]?.source).toBe(nextId);
	} finally {
		await settled(page);
		page.remove();
	}
});

test('resolveSources reads one file for two copies of the same insert', async () => {
	const page = await guestPage();
	try {
		const part = await seedCube(page);
		page.onAction({ detail: { action: 'new-assembly' } });
		await settled(page);
		await page.insertPart(part.id);
		await settled(page);
		await page.insertPart(part.id);
		await settled(page);
		expect(page.document?.instances).toHaveLength(2);
		let reads = 0;
		const stored = await readPart('guest', part.id);
		const text = JSON.stringify({ cad: 1, name: part.name, document: stored?.document });
		await rememberHandle(part.id, {
			kind: 'file',
			name: `${part.name}.cad.json`,
			async getFile() {
				reads += 1;
				return { text: async () => text };
			},
		} as FileSystemFileHandle);
		await page.resolveSources();
		expect(reads).toBe(1);
		expect(page.sourceLiveIds[part.id]).toBe(part.id);
	} finally {
		await settled(page);
		page.remove();
	}
});

test('an assembly can turn workspace grids off and add another plane', async () => {
	const page = await guestPage();
	try {
		page.onAction({ detail: { action: 'new-assembly' } });
		await settled(page);
		expect(page.document?.kind).toBe('assembly');
		expect(page.workspaceGrids()).toEqual({ xy: true, xz: false, yz: false });
		page.setBodyGrids(page.document?.id || '', 'xy', false);
		await settled(page);
		expect(page.error || '').toBe('');
		expect(page.document?.grids).toMatchObject({ xy: false });
		expect(page.workspaceGrids()).toEqual({ xy: false, xz: false, yz: false });
		page.setBodyGrids(page.document?.id || '', 'xz', true);
		await settled(page);
		expect(page.workspaceGrids()).toMatchObject({ xy: false, xz: true });
	} finally {
		await settled(page);
		page.remove();
	}
});
