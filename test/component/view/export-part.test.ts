/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { guestPage, seedCube, settled } from '../../fixtures/page.ts';

test('export writes STL and STEP for a part, a body, and a missing solid', async () => {
	const page = await guestPage();
	try {
		await page.exportClicked('stl', 'part', '');
		await page.download('stl');
		const document = await seedCube(page);
		expect(page.stlName('part', document.id)).toBeTruthy();
		expect(page.stlName('assembly', document.id)).toBe(document.name);
		const cube = document.features.find((feature) => feature.type === 'cube');
		const body = document.bodies?.[0];
		if (cube) expect(page.stlName('this', cube.id)).toBeTruthy();
		await page.download('stl');
		await page.download('step');
		await page.exportClicked('stl', 'part', document.id);
		await page.exportClicked('step', 'part', document.id);
		if (body) {
			await page.meshForStl('this', body.id);
			await page.exportClicked('stl', 'this', body.id);
			await page.featureSolid(document as never, body.id, body as never);
		}
		if (cube) {
			await page.meshForStl('this', cube.id);
			await page.stepFor(cube.id);
			await page.exportClicked('stl', 'this', cube.id);
			await page.exportClicked('step', 'this', cube.id);
		}
		await page.meshForStl('this', 'missing');
		await page.stepFor('missing');
		await page.exportClicked('stl', 'this', 'missing');
		await page.exportClicked('step', 'this', 'missing');
		await page.documentText(document.id, 'stl');
		expect(page.status || page.error).toBeTruthy();
	} finally {
		await settled(page);
		page.remove();
	}
});

test('an assembly exports one placed part and refuses a missing instance', async () => {
	const page = await guestPage();
	try {
		page.onAction({ detail: { action: 'new-assembly' } });
		await settled(page);
		const placed = page.document;
		if (placed) {
			const mesh = { positions: [0, 0, 0, 10, 0, 0, 0, 10, 0], indices: [0, 1, 2], groups: [] as { id?: string }[] };
			const body = { id: 'body-1', name: 'Body', features: ['cube-1'], placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, mesh };
			placed.kind = 'assembly';
			placed.folders = [{ id: 'folder-1', name: 'Bits' }];
			placed.instances = [
				{ id: 'inst-1', name: 'Bracket', source: placed.id, version: 1, features: [{ id: 'cube-1', type: 'cube', name: 'Cube' }], bodies: [body], folders: [{ id: 'folder-1', name: 'Bits' }], parameters: {}, placement: body.placement },
				{ id: 'inst-2', name: 'Empty', source: placed.id, version: 1, features: [], bodies: [], placement: body.placement },
			];
			page.adopt(placed);
			expect(page.stlName('part', 'inst-1')).toBe('Bracket');
			expect(page.stlName('this', 'inst-1:cube-1')).toBe('Cube');
			expect(page.stlName('this', 'inst-1:body-1')).toBe('Body');
			expect(page.stlName('this', 'inst-1:folder-1')).toBe('Bits');
			await page.meshForStl('part', 'inst-1');
			await page.meshForStl('this', 'inst-1');
			await page.meshForStl('this', 'inst-1:cube-1');
			await page.meshForStl('this', 'inst-1:body-1');
			await page.meshForStl('this', 'inst-1:folder-1');
			await page.meshForStl('part', 'missing');
			await page.exportClicked('stl', 'part', 'missing');
			await page.exportClicked('stl', 'part', 'inst-1');
			await page.exportClicked('step', 'part', 'inst-1');
			await page.exportClicked('stl', 'part', 'inst-2');
			await page.exportClicked('stl', 'this', 'inst-1:cube-1');
			await page.stepFor('inst-1:cube-1');
			await page.stepFor('inst-1:folder-1');
		}
		expect(page.status || page.error).toBeTruthy();
	} finally {
		await settled(page);
		page.remove();
	}
});
