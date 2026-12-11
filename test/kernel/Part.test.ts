import { expect, test } from '@jest/globals';
import { editSketch } from '@/kernel/Sketch';
import { applyCommand, createBlank, dropEdge, duplicateFeature, orderFeature, pasteCarried, pickEdge, removePart, shiftFeature } from '@/kernel/Part';
import { RebuildError } from '@/kernel/RebuildError';
import { identityPlacement } from '@/kernel/placementMath';
import type { CadDocument, SketchFeature } from '@/types/model';

/** An empty part. */
function part(): CadDocument {
	return createBlank('part-1', 'Part');
}

/** A sketch with one rectangle, closed and ready to extrude. */
function profile(): CadDocument {
	const document = applyCommand(part(), { command: 'sketch' });
	return editSketch(document, { rectangle: { x1: 0, y1: 0, x2: 20, y2: 12 } });
}

test('a closed sketch can be extruded, revolved, swept, lofted, and made into a sheet', () => {
	const extruded = applyCommand(profile(), { command: 'extrude', distance: 8, extent: 'both' });
	expect(extruded.features.some((feature) => feature.type === 'extrude' && feature.extent === 'both')).toBe(true);
	expect(() => applyCommand(profile(), { command: 'extrude', extent: 'face' })).toThrow(/flat face/);
	const faced = applyCommand(applyCommand(profile(), { command: 'cube' }), { command: 'extrude', extent: 'face', until: 'cube-1.end', toward: [0, 0, 1] });
	expect(faced.features.some((feature) => feature.type === 'extrude' && feature.until === 'cube-1.end')).toBe(true);
	expect(applyCommand(profile(), { command: 'revolve' }).features.some((feature) => feature.type === 'revolve')).toBe(true);
	const swept = applyCommand(editSketch(applyCommand(part(), { command: 'sketch' }), { line: { x1: 0, y1: 0, x2: 30, y2: 0 } }), { command: 'sweep', radius: 3 });
	expect(swept.features.some((feature) => feature.type === 'sweep')).toBe(true);
	let lofted = profile();
	lofted = applyCommand(lofted, { command: 'sketch' });
	const upper = lofted.features.filter((feature): feature is SketchFeature => feature.type === 'sketch').at(-1);
	lofted = editSketch(lofted, { sketch: upper?.id, rectangle: { x1: 2, y1: 2, x2: 14, y2: 8 } });
	lofted = applyCommand(lofted, { command: 'loft', distance: 16 });
	expect(lofted.features.some((feature) => feature.type === 'loft')).toBe(true);
	let sheet = applyCommand(profile(), { command: 'sheet', distance: 2 });
	sheet = applyCommand(sheet, { command: 'bend' });
	sheet = applyCommand(sheet, { command: 'flat' });
	const made = sheet.features.find((feature) => feature.type === 'sheet');
	expect(made && made.type === 'sheet' && made.flat).toBe(true);
	expect(made && made.type === 'sheet' && made.bends).toHaveLength(1);
	expect(() => applyCommand(part(), { command: 'extrude' })).toThrow(/closed profile/);
	expect(() => applyCommand(part(), { command: 'sweep' })).toThrow(/path/);
	expect(() => applyCommand(profile(), { command: 'loft' })).toThrow(/two closed/);
	expect(() => applyCommand(part(), { command: 'bend' })).toThrow(/sheet/);
});

test('cuts, booleans, picked edges, and pasted solids land on the part', () => {
	let document = applyCommand(part(), { command: 'cube' });
	document = applyCommand(document, { command: 'sketch' });
	document = editSketch(document, { circle: { x: 0, y: 0, radius: 3 } });
	document = applyCommand(document, { command: 'cut' });
	document = applyCommand(document, { command: 'pattern', count: 3, spacing: 12, direction: 'x' });
	expect(document.features.some((feature) => feature.type === 'cut')).toBe(true);
	expect(document.features.some((feature) => feature.type === 'pattern')).toBe(true);
	let pair = applyCommand(part(), { command: 'cube' });
	pair = applyCommand(pair, { command: 'cube' });
	pair = applyCommand(pair, { command: 'diff' });
	expect(pair.features.some((feature) => feature.type === 'diff')).toBe(true);
	let crossed = applyCommand(part(), { command: 'cube' });
	crossed = applyCommand(crossed, { command: 'cube' });
	crossed = applyCommand(crossed, { command: 'intersect' });
	expect(crossed.features.some((feature) => feature.type === 'intersect')).toBe(true);
	const edged = applyCommand(part(), { command: 'cube' });
	const fillet = pickEdge(edged, { kind: 'fillet', body: edged.bodies[0].id, at: [0, 0, 20], along: [1, 0, 0], amount: 1 });
	expect(edged.features.some((feature) => feature.id === fillet)).toBe(true);
	dropEdge(edged, fillet, 'e1');
	expect(edged.features.some((feature) => feature.id === fillet)).toBe(false);
	const source = applyCommand(part(), { command: 'cube' });
	const target = part();
	pasteCarried(target, { features: source.features, parameters: source.parameters, bodies: source.bodies.map((body) => ({ ...body, placement: identityPlacement() })) }, [source.bodies[0].id]);
	expect(target.features.some((feature) => feature.type === 'cube')).toBe(true);
	shiftFeature(pair, 'cube-2', pair.bodies[0].id);
	expect(pair.bodies[0].features).toContain('cube-2');
	expect(() => applyCommand(part(), { command: 'pattern', count: 1 })).toThrow(/between 2 and 12/);
	expect(() => pickEdge(edged, { kind: 'fillet', body: edged.bodies[0].id, at: [0, 0, 0], along: [0, 0, 0] })).toThrow(/no direction/);
});

/** A new empty part. */
function bracket() {
	return createBlank('part-1', 'Bracket');
}

test('a box, a cube, and the other dropped shapes land in the part', () => {
	const boxed = applyCommand(bracket(), { command: 'box', distance: 12 });
	expect(boxed.features.map((feature) => feature.type)).toEqual(['sketch', 'extrude']);
	for (const command of ['cube', 'cylinder', 'tube', 'cone', 'sphere', 'torus', 'prism', 'thread'] as const) {
		const document = applyCommand(bracket(), { command });
		expect(document.features[0].type).toBe(command);
	}
	expect(() => applyCommand(bracket(), { command: 'sketch', plane: 'face' })).toThrow(RebuildError);
	const faced = applyCommand(bracket(), { command: 'sketch', plane: 'xz' });
	expect(faced.features[0].plane).toBe('xz');
	const spun = applyCommand(applyCommand(bracket(), { command: 'cube' }), { command: 'circular', count: 4, spacing: 90 });
	expect(spun.features.some((feature) => feature.type === 'pattern')).toBe(true);
});

test('solids can be patterned, mirrored, cut, and removed', () => {
	let document = applyCommand(bracket(), { command: 'cube' });
	document = applyCommand(document, { command: 'fillet', radius: 1 });
	document = applyCommand(document, { command: 'chamfer', distance: 1 });
	document = applyCommand(document, { command: 'shell', distance: 0.2 });
	document = applyCommand(document, { command: 'slice' });
	document = applyCommand(document, { command: 'mirror' });
	expect(document.features.some((feature) => feature.type === 'fillet')).toBe(true);
	expect(document.features.some((feature) => feature.type === 'mirror')).toBe(true);
	document = applyCommand(document, { command: 'cube', into: document.bodies[0]?.id });
	document = applyCommand(document, { command: 'merge' });
	expect(document.features.some((feature) => feature.type === 'merge')).toBe(true);
	const copy = duplicateFeature(document, 'cube-1');
	expect(copy.features.filter((feature) => feature.type === 'cube').length).toBeGreaterThan(1);
	const ordered = orderFeature(copy, copy.features[0].id, copy.features[1].id);
	expect(ordered.features[0].id).not.toBe('');
	const removed = removePart(ordered, 'feature', 'cube-1');
	expect(removed.features.some((feature) => feature.id === 'cube-1')).toBe(false);
	expect(() => applyCommand(bracket(), { command: 'extrude' })).toThrow(/closed profile/);
	expect(() => applyCommand(bracket(), { command: 'cut' })).toThrow(/circle/);
});
