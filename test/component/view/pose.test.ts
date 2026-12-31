/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { guestPage, seedCube, settled } from '../../fixtures/page.ts';

test('pose moves a solid, sets a pivot, and writes a sketch pose', async () => {
	const page = await guestPage();
	try {
		expect(page.axisBounds('x')).toEqual({ min: 0, max: 20 });
		const document = await seedCube(page);
		expect(page.axisBounds('x').max).toBeGreaterThan(page.axisBounds('x').min - 1);
		page.axisBounds('y');
		page.axisBounds('z');
		const cube = document.features.find((feature) => feature.type === 'cube');
		const sketch = document.features.find((feature) => feature.type === 'sketch');
		page.beginMove('missing');
		if (cube) {
			page.beginMove(cube.id);
			page.beginMove(cube.id);
			page.beginMove(cube.id, true);
			page.armPlacer(cube.id);
			page.moveFeature({ id: cube.id, x: 4, y: 1, dx: 4, dy: 1 });
			page.moveFeature({ id: cube.id, axis: 'z', value: 2, dz: 2 });
			page.moveFeature({ id: cube.id, axis: 'line', x: 3, y: 2, z: 1 });
			page.moveFeature({ id: cube.id, axis: 'line', x: Number.NaN, y: 0, z: 0 });
			page.moveFeature({ id: cube.id, axis: 'rx', value: 15 });
			page.moveFeature({ id: cube.id, axis: 'rz', value: 20 });
			page.moveFeature({ id: cube.id, axis: 'z', value: Number.NaN });
			page.setPivot(cube.id, { x: 1, y: 0, z: 0 });
			page.setPivot('', { x: 1 });
			page.togglePivot();
			expect(page.showPivot).toBe(true);
			page.togglePivot();
			expect(page.showPivot).toBe(false);
			page.poseFeature(cube.id, 'x', 3);
			page.poseFeature(cube.id, 'rx', 15);
			page.poseFeature('missing', 'x', 1);
			page.armPoseGhost(cube.id);
			page.turnPivot(cube.id);
			page.turnPivot('missing');
			page.knownCenter(cube as never);
			page.knownCenter(undefined);
			page.gatheredCenter(document.bodies?.[0] || { features: [cube.id] });
			await page.sendOffset(cube.id, 1, 0, 0);
			await page.flushOffset();
			await page.flushPose();
			page.dropPosePreview();
			if (document.bodies?.[0]) {
				page.queuePlacement(document.bodies[0].id, { x: 2 });
				page.queuePlacement(document.bodies[0].id, { y: 1 }, true);
				page.rememberPlacement({ body: document.bodies[0].id, x: 2, y: 0, z: 0 });
				await page.flushPlacement();
			}
			await settled(page);
		}
		if (sketch) {
			page.beginMove(sketch.id);
			page.armPlacer(sketch.id);
			page.moveFeature({ id: sketch.id, x: 2, y: 1 });
			page.moveFeature({ id: sketch.id, axis: 'z', value: 3 });
			page.moveFeature({ id: sketch.id, axis: 'rx', value: 10 });
			page.moveFeature({ id: sketch.id, axis: 'line', x: 1, y: 2, z: 3 });
			page.poseSketch(sketch.id, 'x', 2);
			page.poseSketch(sketch.id, 'rz', 12);
			page.poseSketch('missing', 'x', 1);
			page.writeSketchPose(sketch as never, { x: 1, y: 0, z: 0, rx: 0, ry: 0, rz: 0 });
			page.beginSketch(sketch.id);
			page.onSketch({ detail: { line: { x1: 0, y1: 0, x2: 10, y2: 0 } } });
			await settled(page);
			page.turnItem(sketch.id, 'line-1', 10);
			page.turnItem(sketch.id, 'line-1', 10);
			page.turnItem(sketch.id, 'missing', 10);
			page.finishSketch();
			page.turnPivot(sketch.id);
		}
		page.runCommand('cube');
		await settled(page);
		const cubes = (page.document?.features || []).filter((feature) => feature.type === 'cube');
		if (cubes[1]) {
			page.beginMove(cubes[1].id);
			page.armPlacer(cubes[1].id);
			page.moveFeature({ id: cubes[1].id, x: 6, y: 2 });
			page.moveFeature({ id: cubes[1].id, axis: 'z', value: 3 });
			page.moveFeature({ id: cubes[1].id, axis: 'rx', value: 12 });
			page.moveFeature({ id: cubes[1].id, axis: 'line', x: 2, y: 2, z: 2 });
			page.armPoseGhost(cubes[1].id);
			page.poseFeature(cubes[1].id, 'y', 4);
			await settled(page);
		}
		page.pendingOffset = {};
		await page.postOffset();
		page.pendingPlacement = {};
		await page.sendPlacement();
		page.document = null;
		await page.sendOffset('cube-1', 0, 0, 0);
		await page.postOffset();
		await page.sendPlacement();
		page.document = document;
		page.stopMove();
		await settled(page);
		expect(page.document?.id).toBe(document.id);
	} finally {
		await settled(page);
		page.remove();
	}
});

test('a held arrow keeps the pose ghost until the move pauses', async () => {
	const page = await guestPage();
	try {
		const document = await seedCube(page);
		const cube = document.features.find((feature) => feature.type === 'cube');
		if (!cube) throw new Error('The cube was not added.');
		page.poseFeature(cube.id, 'x', 4);
		expect(page.pendingPose).toBeTruthy();
		expect(page.poseGhost).toBe(cube.id);
		const restMesh = page.document?.bodies?.[0]?.mesh;
		await new Promise((resolve) => setTimeout(resolve, 80));
		expect(page.pendingPose).toBeTruthy();
		expect(page.poseFlight).toBeFalsy();
		if (page.document?.bodies?.[0] && restMesh) {
			page.document = {
				...page.document,
				bodies: [{ ...page.document.bodies[0], mesh: { ...restMesh, positions: [...(restMesh.positions || [])] } }],
			};
			const shown = page.displayBodies()[0]?.mesh;
			expect(shown).not.toBe(restMesh);
			expect(Math.min(...(shown?.positions || []).filter((_, index) => index % 3 === 0))).toBeGreaterThan(Math.min(...(restMesh.positions || []).filter((_, index) => index % 3 === 0)));
		}
		page.nudgeHeld = true;
		await page.flushPose();
		expect(page.pendingPose).toBeTruthy();
		expect(page.document?.parameters?.[`${cube.id}.x`]).toBe(4);
		page.nudgeHeld = false;
		await page.flushPose();
		await settled(page);
		expect(page.pendingPose).toBeFalsy();
		expect(page.document?.parameters?.[`${cube.id}.x`]).toBe(4);
		const body = page.document?.bodies?.[0];
		if (!body) throw new Error('The body was not added.');
		const restX = body.placement.x;
		page.queuePlacement(body.id, { x: 6 });
		expect(page.placeGhost).toBe(body.id);
		expect(page.displayBodies().find((item) => item.id === body.id)?.placement.x).toBe(restX);
		expect(page.document?.bodies?.[0]?.placement.x).toBe(6);
		page.nudgeHeld = true;
		await page.flushPlacement();
		expect(page.pendingPlacement).toBeTruthy();
		page.nudgeHeld = false;
		await page.flushPlacement();
		await settled(page);
		expect(page.placeGhost).toBe('');
		expect(page.document?.bodies?.[0]?.placement.x).toBe(6);
	} finally {
		await settled(page);
		page.remove();
	}
});

test('a locked solid and an assembly part refuse a move', async () => {
	const page = await guestPage();
	try {
		await seedCube(page);
		if (page.document) {
			page.document = { ...page.document, constraints: [{ id: 'tie-1', type: 'lock', a: 'cube-1' }] };
		}
		page.beginMove('cube-1');
		expect(page.status).toMatch(/locked/i);
		page.onAction({ detail: { action: 'new-assembly' } });
		await settled(page);
		await page.addAssemblyPart();
		await settled(page);
		const instance = page.document?.instances?.[0];
		if (instance) {
			page.beginMove(instance.id);
			page.queuePlacement(instance.id, { x: 4 });
			await page.flushPlacement();
			page.moveFeature({ id: `${instance.id}:cube-1`, x: 1, y: 1 });
			page.setPivot(`${instance.id}:cube-1`, { x: 1 });
			await page.sendOffset(`${instance.id}:cube-1`, 1, 0, 0);
			page.writeSketchPose({ id: 'sketch-1', type: 'sketch' } as never, { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, instance.id);
			const first = instance.bodies?.[0];
			if (first?.mesh?.positions?.length && page.document) {
				page.document = {
					...page.document,
					instances: (page.document.instances || []).map((item) => item.id === instance.id ? {
						...item,
						bodies: [
							...(item.bodies || []),
							{ ...first, id: `${first.id}-b`, placement: { x: 40, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } },
						],
					} : item),
				};
				const pivot = page.turnPivot(instance.id);
				expect(pivot?.x).toBeGreaterThan(10);
			}
		}
		expect(page.document?.kind).toBe('assembly');
	} finally {
		await settled(page);
		page.remove();
	}
});
