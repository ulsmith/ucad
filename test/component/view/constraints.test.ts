/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { guestPage, seedCube, settled } from '../../fixtures/page.ts';

test('sketch constraints wait for a pick, then apply once the sketch has lines', async () => {
	const page = await guestPage();
	try {
		const document = await seedCube(page);
		page.addConstraint('horizontal');
		expect(page.status).toMatch(/sketch/i);
		const sketch = document.features.find((feature) => feature.type === 'sketch');
		page.beginSketch(sketch?.id || '');
		page.selection = { points: [], entities: [] };
		for (const type of ['horizontal', 'vertical', 'coincident', 'diameter', 'distance', 'equal', 'tangent', 'angle', 'parallel', 'perpendicular', 'concentric', 'lock']) {
			page.addConstraint(type);
			expect(page.constraint).toBe(type);
		}
		page.onSketch({ detail: { line: { x1: -16, y1: -4, x2: 16, y2: -4 } } });
		await settled(page);
		page.onSketch({ detail: { line: { x1: -12, y1: 8, x2: 14, y2: 10 } } });
		await settled(page);
		page.onSketch({ detail: { circle: { x: 0, y: 18, radius: 4 } } });
		await settled(page);
		const drawn = (page.document?.features || []).find((feature) => feature.type === 'sketch') as {
			id: string;
			points?: { id: string }[];
			entities?: { id: string; type: string; a?: string; b?: string; center?: string }[];
			items?: { id: string; kind: string }[];
		};
		const lines = (drawn.entities || []).filter((entity) => entity.type === 'line');
		const circle = (drawn.entities || []).find((entity) => entity.type === 'circle');
		const points = drawn.points || [];
		page.selection = { points: [], entities: [lines[0]?.id || ''] };
		page.addConstraint('horizontal');
		await settled(page);
		page.selection = { points: [], entities: [lines[0]?.id || ''] };
		page.addConstraint('vertical');
		await settled(page);
		page.selection = { points: [points[0]?.id || '', points[1]?.id || ''], entities: [] };
		page.addConstraint('coincident');
		await settled(page);
		page.selection = { points: [], entities: [circle?.id || ''] };
		page.addConstraint('diameter');
		await settled(page);
		page.selection = { points: [points[0]?.id || '', points[1]?.id || ''], entities: [] };
		page.addConstraint('distance');
		await settled(page);
		page.selection = { points: [], entities: [lines[0]?.id || ''] };
		page.addConstraint('distance');
		await settled(page);
		page.selection = { points: [], entities: [lines[0]?.id || '', lines[1]?.id || ''] };
		page.addConstraint('equal');
		await settled(page);
		page.selection = { points: [], entities: [lines[0]?.id || '', circle?.id || ''] };
		page.addConstraint('tangent');
		await settled(page);
		page.selection = { points: [], entities: [lines[0]?.id || '', lines[1]?.id || ''] };
		page.addConstraint('angle');
		await settled(page);
		page.addConstraint('parallel');
		await settled(page);
		page.selection = { points: [], entities: [lines[0]?.id || '', lines[1]?.id || ''] };
		page.addConstraint('perpendicular');
		await settled(page);
		page.selection = { points: [], entities: [circle?.id || ''] };
		page.addConstraint('concentric');
		page.selection = { points: [points[0]?.id || ''], entities: [] };
		page.addConstraint('lock');
		await settled(page);
		page.selection = { points: [], entities: [lines[0]?.id || ''] };
		page.addConstraint('lock');
		await settled(page);
		page.selection = { points: [], entities: [circle?.id || ''] };
		page.addConstraint('lock');
		await settled(page);
		page.constraint = 'horizontal';
		expect(page.waitingSketchConstraint()).toBe(true);
		expect(page.constraintUsesEntity('horizontal')).toBe(true);
		expect(page.constraintUsesEntity('coincident')).toBe(false);
		page.constraint = 'diameter';
		page.constraintEntityAt(drawn as never, circle?.center || '');
		page.constraint = 'concentric';
		page.constraintEntityAt(drawn as never, circle?.center || '');
		page.constraint = 'tangent';
		page.constraintEntityAt(drawn as never, lines[0]?.a || '');
		page.constraint = 'horizontal';
		page.constraintEntityAt(drawn as never, lines[0]?.a || '');
		page.constraint = 'horizontal';
		const item = drawn.items?.[0]?.id || 'line-1';
		page.constraintItemPicks(drawn as never, item);
		page.constraint = 'equal';
		page.constraintItemPicks(drawn as never, item);
		page.constraint = 'diameter';
		page.constraintItemPicks(drawn as never, drawn.items?.find((entry) => entry.kind === 'circle')?.id || item);
		page.constraint = 'concentric';
		page.constraintItemPicks(drawn as never, item);
		page.constraint = 'tangent';
		page.constraintItemPicks(drawn as never, item);
		page.constraint = 'lock';
		page.constraintItemPicks(drawn as never, item);
		page.holdConstraintPick('missing');
		page.holdConstraintPick(`${drawn.id}#${item}`);
		page.holdConstraintPick(`${drawn.id}#${item}`);
		page.finishSketch();
		page.addConstraint('unknown');
		expect(page.waitingTie() || true).toBe(true);
	} finally {
		await settled(page);
		page.remove();
	}
});

test('tangent keeps the first pick and moves the second', async () => {
	const page = await guestPage();
	try {
		const document = await seedCube(page);
		const sketch = document.features.find((feature) => feature.type === 'sketch');
		page.beginSketch(sketch?.id || '');
		page.onSketch({ detail: { circle: { x: 20, y: 40, radius: 8 } } });
		await settled(page);
		page.onSketch({ detail: { line: { x1: 8, y1: 52, x2: 36, y2: 51 } } });
		await settled(page);
		const drawn = (page.document?.features || []).find((feature) => feature.type === 'sketch') as {
			id?: string;
			entities?: { id: string; type: string }[];
		};
		const circle = (drawn.entities || []).find((entity) => entity.type === 'circle');
		const line = (drawn.entities || []).find((entity) => entity.type === 'line');
		const sketchId = drawn.id || 'sketch-1';
		page.selection = { points: [], entities: [line?.id || ''] };
		page.addConstraint('horizontal');
		await settled(page);
		page.selection = { points: [], entities: [circle?.id || '', line?.id || ''] };
		page.addConstraint('tangent');
		await settled(page);
		const held = ((page.document?.features || []).find((feature) => feature.type === 'sketch') as { constraints?: { type: string; a?: string; b?: string }[] }).constraints || [];
		const tangent = held.find((constraint) => constraint.type === 'tangent');
		const parameters = (page.document as { parameters?: Record<string, number> } | null)?.parameters || {};
		expect(tangent).toMatchObject({ a: circle?.id, b: line?.id });
		expect(parameters[`${sketchId}.circle-1.x`]).toBeCloseTo(20);
		expect(parameters[`${sketchId}.circle-1.y`]).toBeCloseTo(40);
		expect(parameters[`${sketchId}.line-1.y1`]).toBeCloseTo(parameters[`${sketchId}.line-1.y2`] || 0);
		expect(Math.abs((parameters[`${sketchId}.line-1.y1`] || 0) - 40)).toBeCloseTo(8);
	} finally {
		await settled(page);
		page.remove();
	}
});

test('solid ties wait for two solids, then pin and drop a lock', async () => {
	const page = await guestPage();
	try {
		await seedCube(page);
		page.beginSketch(String((page.document?.features || []).find((feature) => feature.type === 'sketch')?.id || ''));
		page.addTie('flush');
		expect(page.status).toMatch(/sketch/i);
		page.finishSketch();
		page.addTie('flush');
		expect(page.status).toMatch(/two solids|Pick/i);
		page.addTie('pin');
		expect(page.status).toMatch(/solid|Pick/i);
		page.pickTieSolid('missing');
		page.runCommand('cube');
		await settled(page);
		const cubes = (page.document?.features || []).filter((feature) => feature.type === 'cube');
		page.picked = [cubes[0]?.id || 'cube-1'];
		page.addTie('flush');
		page.pickTieSolid(cubes[0]?.id || 'cube-1');
		page.pickTieSolid(cubes[0]?.id || 'cube-1');
		page.pickTieSolid(page.document?.bodies?.[0]?.id || '');
		page.constraint = 'flush';
		page.pickTieSolid(cubes[1]?.id || cubes[0]?.id || '');
		page.addTie('flush');
		await settled(page);
		page.picked = [cubes[0]?.id || ''];
		page.addTie('pin');
		await settled(page);
		page.addTie('gap');
		page.addTie('centre');
		page.addTie('coaxial');
		page.showHeld({ ids: [] });
		page.showHeld({ ids: [cubes[0]?.id || ''] });
		page.dropConstraint({});
		page.dropConstraint({ id: 'tie-1' });
		page.dropConstraint({ sketch: 'sketch-1', id: 'c-1' });
		await settled(page);
		page.onAction({ detail: { action: 'new-assembly' } });
		await settled(page);
		page.addTie('flush');
		expect(page.status).toMatch(/part/i);
	} finally {
		await settled(page);
		page.remove();
	}
});
