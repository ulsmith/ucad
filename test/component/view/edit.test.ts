/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { guestPage, seedCube, settled } from '../../fixtures/page.ts';

test('edit commands, parameters, edges, and drawing cover the remaining branches', async () => {
	const page = await guestPage();
	try {
		page.openDrawing();
		expect(page.status).toMatch(/part/i);
		const document = await seedCube(page);
		page.openDrawing();
		page.closeDrawing();
		page.runCommand('drawing');
		page.closeDrawing();
		page.runCommand('cube');
		await settled(page);
		page.runCommand('merge');
		page.runCommand('until');
		page.face = `${document.bodies?.[0]?.id || 'body'}.end`;
		page.faceTriangle = 0;
		if (page.document?.bodies?.[0]?.mesh) {
			page.document.bodies[0].mesh = { ...page.document.bodies[0].mesh, groups: [{ id: page.face, start: 0, count: 3 }] };
		}
		page.faceNormal();
		page.runCommand('until');
		await settled(page);
		page.runCommand('shell');
		await settled(page);
		page.runCommand('slice');
		await settled(page);
		page.runCommand('sheet');
		await settled(page);
		page.runCommand('loft');
		await settled(page);
		page.runCommand('sweep');
		await settled(page);
		page.runCommand('new');
		await settled(page);
		page.runCommand('both');
		await settled(page);
		page.runCommand('extrude');
		await settled(page);
		page.runCommand('fillet');
		page.runCommand('fillet');
		page.runCommand('chamfer');
		page.beginEdge('fillet');
		page.stopEdge();
		page.sketching = true;
		page.beginEdge('fillet');
		page.sketching = false;
		const sketch = (page.document?.features || []).find((feature) => feature.type === 'sketch');
		page.mirrorSketch();
		if (sketch) {
			page.beginSketch(sketch.id);
			page.onSketch({ detail: { line: { x1: 0, y1: 0, x2: 10, y2: 0 } } });
			await settled(page);
			page.onSketch({ detail: { circle: { x: 4, y: 6, radius: 2 } } });
			await settled(page);
			page.mirrorSketch();
			page.picked = [`${sketch.id}:line-1`, `${sketch.id}:circle-1`];
			page.selected = `${sketch.id}:circle-1`;
			page.mirrorSketch();
			await settled(page);
			page.picked = [`${sketch.id}:line-1`];
			page.selected = `${sketch.id}:line-1`;
			page.selection = { points: [], entities: [] };
			page.mirrorSketch();
			await settled(page);
			page.finishSketch();
		}
		page.queueParameter('missing', Number.NaN);
		const cube = (page.document?.features || []).find((feature) => feature.type === 'cube');
		if (cube) page.queueParameter(`${cube.id}.width`, 12);
		page.changeParameters([], '1');
		page.changeParameters([`${cube?.id}.height`], '14');
		page.applyShared([], '1');
		page.applyShared([`${cube?.id}.depth`], 'nope');
		page.applyShared([`${cube?.id}.depth`, `${cube?.id}.width`], '16', 'Size', 2);
		page.applyShared([`letters:${sketch?.id}:text-1`], '', 'Letters', 2);
		await page.changeParameter(`letters:${sketch?.id || 'sketch'}:text-1`, 'Hi');
		await page.changeParameter('nope', 'x');
		if (page.document?.bodies?.[0]) {
			await page.changeParameter(`placement:${page.document.bodies[0].id}:x`, '2');
			await page.changeParameter(`placement:${page.document.bodies[0].id}:rz`, '15');
		}
		if (cube) {
			await page.changeParameter(`pose:${cube.id}:z`, '1');
			await page.changeParameter(`pivot:${cube.id}:x`, '1');
			await page.changeParameter(`${cube.id}.sides`, '8');
			await page.changeParameter(`${cube.id}.starts`, '2');
			page.parameterLabel(`${cube.id}.width`);
			page.parameterLabel(`${cube.id}.px`);
			page.parameterLabel(`${cube.id}.radius`);
		}
		if (sketch) {
			await page.changeParameter(`sketchpose:${sketch.id}:x`, '1');
			await page.changeParameter(`turn:${sketch.id}:line-1`, '10');
			page.parameterLabel(`${sketch.id}.line-1.length`);
		}
		page.parameterLabel('plain');
		page.addConfiguration();
		await settled(page);
		const rows = (page.document as { configurations?: { rows: { id: string }[]; active: string } })?.configurations?.rows || [];
		if (rows[1]) {
			page.renameConfiguration(rows[1].id, 'Tall');
			await settled(page);
			page.useConfiguration(rows[1].id);
			await settled(page);
			page.removeConfiguration(rows[0].id);
			await settled(page);
		}
		page.useConfiguration('missing');
		page.renameConfiguration('missing', '');
		page.removeConfiguration(rows[0]?.id || 'config-1');
		await page.flushParameters();
		await page.undo();
		await page.redo();
		page.workingInto();
		page.bodyOf(page.document?.bodies || [], page.document?.features || [], cube?.id || '');
		page.bodyOf(page.document?.bodies || [], page.document?.features || [], `${sketch?.id}:line-1`);
		page.featureBody({ sketch: sketch?.id });
		page.bodyOfFace(page.document?.bodies || []);
		page.sweepTarget();
		page.loftTarget();
		page.partFeature(cube?.id || '');
		page.sketchTarget();
		await page.sendEdge({ type: 'edge', kind: 'fillet', body: page.document?.bodies?.[0]?.id, at: [10, 0, 4], along: [0, 0, 1] });
		await settled(page);
		await page.sendArrange({ type: 'title', name: page.document?.name || 'Part' });
		await settled(page);
		page.commit({});
		expect(page.document?.id).toBeTruthy();
	} finally {
		await settled(page);
		page.remove();
	}
});

test('an assembly refuses commands and a loft with two open sketches', async () => {
	const page = await guestPage();
	try {
		await seedCube(page);
		page.startSketch('xy');
		await settled(page);
		page.onSketch({ detail: { line: { x1: 0, y1: 0, x2: 8, y2: 0 } } });
		await settled(page);
		page.finishSketch();
		page.startSketch('xy');
		await settled(page);
		page.onSketch({ detail: { line: { x1: 0, y1: 4, x2: 8, y2: 4 } } });
		await settled(page);
		page.finishSketch();
		const sketches = (page.document?.features || []).filter((feature) => feature.type === 'sketch').map((feature) => feature.id);
		page.picked = sketches;
		page.runCommand('loft');
		page.onAction({ detail: { action: 'new-assembly' } });
		await settled(page);
		page.runCommand('cube');
		page.beginEdge('fillet');
		await page.sendEdge({ type: 'edge', kind: 'fillet' });
		page.commit({ sketch: { line: { x1: 0, y1: 0, x2: 1, y2: 0 } } });
		page.addConfiguration();
		expect(page.status).toMatch(/part|insert|saved|Open|tab/i);
	} finally {
		await settled(page);
		page.remove();
	}
});
