/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { geometryBuilds } from '@/kernel/Geometry';
import { guestPage, seedCube, settled } from '../../fixtures/page.ts';

test('rebuild shows, hides, ghosts, and notes the kernel', async () => {
	const page = await guestPage();
	try {
		expect(page.displayBodies()).toEqual([]);
		expect(page.placements()).toEqual([]);
		expect(page.visibleSketches()).toEqual([]);
		expect(page.shapeVisible('cube-1')).toBe(false);
		expect(page.ghostIds()).toEqual([]);
		expect(page.memberIds()).toEqual([]);
		expect(page.shownGhosts()).toEqual([]);
		expect(page.selectionGhostIds()).toEqual([]);
		expect(page.localRecipe(['cube-1'])).toBeNull();
		const document = await seedCube(page);
		const cube = document.features.find((feature) => feature.type === 'cube');
		const sketch = document.features.find((feature) => feature.type === 'sketch');
		const body = document.bodies?.[0];
		page.toggleReveal('');
		page.toggleReveal(sketch?.id || '');
		await settled(page);
		page.toggleReveal(sketch?.id || '');
		await settled(page);
		page.previewPart(cube?.id || '');
		page.previewPart(cube?.id || '');
		page.previewPart('');
		page.foldPart('');
		page.foldPart(body?.id || cube?.id || '');
		page.foldPart(body?.id || cube?.id || '');
		expect(page.canTurn()).toBe(true);
		page.sketching = true;
		page.tool = 'line';
		expect(page.canTurn()).toBe(false);
		page.sketching = false;
		page.tool = 'select';
		expect(page.visibleSketches().length).toBeGreaterThan(0);
		expect(page.shapeVisible(sketch?.id || '')).toBe(true);
		page.looseMesh();
		if (page.document) {
			page.document = { ...page.document, mesh: { positions: [0, 0, 0], indices: [0], groups: [] }, bodies: (page.document.bodies || []).map((item) => ({ ...item, mesh: undefined })) };
			page.looseMesh();
			page.adopt(document);
		}
		page.picked = [cube?.id || ''];
		page.selectionGhostIds();
		page.scheduleGhosts();
		page.shownGhosts();
		page.overlayPlacement(cube?.id || '');
		page.ghostIds();
		page.memberIds();
		page.localRecipe([cube?.id || '']);
		page.localRecipe(['missing']);
		page.partialJobs();
		page.schedulePartials();
		await page.refreshGhosts();
		await page.refreshPartials();
		if (body) {
			page.shownMesh(body as never);
			page.partialJob(body as never);
			page.strippedMesh(body as never, [cube?.id || '']);
			page.leaveOutConsumed(body as never, body.mesh);
		}
		page.runCommand('cube');
		await settled(page);
		const cubes = (page.document?.features || []).filter((feature) => feature.type === 'cube');
		page.toggleReveal(cubes[1]?.id || '');
		await settled(page);
		page.schedulePartials();
		await new Promise((resolve) => setTimeout(resolve, 40));
		await page.refreshPartials();
		page.endFaces();
		expect(page.displayBodies().length).toBeGreaterThan(0);
		expect(page.placements().length).toBeGreaterThan(0);
		page.markWorking('Working');
		expect(page.working).toBe(false);
		page.clearWorking();
		expect(page.working).toBe(false);
		page.markWorking('Working');
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(page.working).toBe(true);
		page.clearWorking();
		expect(page.working).toBe(false);
		page.noteRebuildTiming();
		localStorage.setItem('cad-profile', '1');
		page.noteRebuildTiming();
		localStorage.removeItem('cad-profile');
		expect(page.kernelNote()).toMatch(/computer|CASCADE|Open/i);
		page.offline = true;
		page.user = { guest: false };
		page.kernelNote();
		page.user = { guest: true };
		page.offline = false;
		if (page.document) {
			page.document = {
				...page.document,
				features: page.document.features.map((feature) => feature.type === 'sketch' ? { ...feature, free: 0, entities: [{ id: 'e' }] } : feature),
			};
			page.kernelNote();
			page.document = {
				...page.document,
				features: page.document.features.map((feature) => feature.type === 'sketch' ? { ...feature, free: 2, entities: [{ id: 'e' }] } : feature),
			};
			page.kernelNote();
			page.adopt(document);
		}
		const warmed = geometryBuilds();
		await page.warmPart();
		expect(geometryBuilds()).toBeGreaterThan(warmed);
		page.beginMove(cube?.id || '');
		page.toggleReveal(cube?.id || '');
		await page.flushShown();
		await settled(page);
	} finally {
		await settled(page);
		page.remove();
	}
});

test('an assembly lists instance bodies and sketches', async () => {
	const page = await guestPage();
	try {
		page.onAction({ detail: { action: 'new-assembly' } });
		await settled(page);
		await page.addAssemblyPart();
		await settled(page);
		const placed = page.document;
		if (placed) {
			const mesh = { positions: [0, 0, 0, 10, 0, 0, 0, 10, 0], indices: [0, 1, 2], groups: [] as { id?: string }[], parts: [{ id: 'cube-1', start: 0, count: 3 }] };
			const body = { id: 'body-1', name: 'Body', features: ['cube-1', 'sketch-1'], placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, mesh, apart: true };
			placed.kind = 'assembly';
			placed.instances = [
				{ id: 'inst-1', name: 'Bracket', source: placed.id, version: 1, features: [{ id: 'cube-1', type: 'cube', name: 'Cube' }, { id: 'sketch-1', type: 'sketch', name: 'Sketch' }], bodies: [body], parameters: { width: 20 }, placement: body.placement },
			];
			page.adopt(placed);
			const warmed = geometryBuilds();
			await page.warmPart();
			expect(geometryBuilds()).toBe(warmed);
			page.displayBodies();
			page.placements();
			page.visibleSketches();
			page.toggleReveal('inst-1');
			page.toggleReveal('inst-1:cube-1');
			page.shownInstanceMesh(placed.instances[0], body);
			page.concealed = ['inst-1:cube-1'];
			page.shownInstanceMesh(placed.instances[0], body);
			page.assemblyBodies();
			page.sketchId = 'inst-1:sketch-1';
			page.sketchFeature();
		}
		expect(page.document?.kind).toBe('assembly');
	} finally {
		await settled(page);
		page.remove();
	}
});
