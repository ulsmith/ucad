import { expect, test } from '@jest/globals';
import { createPlate } from '@/kernel/Plate';
import { DocumentSchema, OpSchema } from '@/kernel/documentSchema';

test('a plate matches the document schema', () => {
	const plate = createPlate('plate-1', 'Plate');
	expect(DocumentSchema.safeParse(plate).success).toBe(false);
	expect(DocumentSchema.parse({ ...plate, slice: { dirty: false, stamp: '', layers: [] } }).name).toBe('Plate');
	expect(DocumentSchema.safeParse({ id: 'x' }).success).toBe(false);
	expect(OpSchema.parse({ type: 'tie', kind: 'flush', a: 'cube-1', b: 'cube-2' }).type).toBe('tie');
	expect(OpSchema.parse({ type: 'sketch', edit: { drop: { constraint: 'c-1' } } }).type).toBe('sketch');
	const tied = DocumentSchema.parse({
		...plate,
		slice: { dirty: false, stamp: '', layers: [] },
		constraints: [{ id: 'tie-1', type: 'flush', a: 'cube-1', b: 'cube-2', axis: 'x' }],
	});
	expect(tied.constraints?.[0].id).toBe('tie-1');
	expect(OpSchema.parse({
		type: 'paste',
		roots: ['cube-1'],
		carried: { features: plate.features, parameters: plate.parameters, bodies: plate.bodies },
	}).type).toBe('paste');
});

test('a picked edge can keep a second size, and an old pick still loads', () => {
	const plate = { ...createPlate('plate-1', 'Plate'), slice: { dirty: false, stamp: '', layers: [] } };
	const fillet = plate.features.find((feature) => feature.id === 'fillet-1');
	if (fillet && fillet.type === 'fillet') {
		fillet.edges = [{ id: 'e1', at: [0, 0, 4], along: [1, 0, 0], amount: 'fillet-1.e1', mode: 'edge', amount2: 'fillet-1.e1.b' }];
	}
	plate.parameters['fillet-1.e1'] = 1;
	plate.parameters['fillet-1.e1.b'] = 2;
	expect(DocumentSchema.parse(plate).features.find((feature) => feature.id === 'fillet-1')).toMatchObject({ edges: [{ mode: 'edge', amount2: 'fillet-1.e1.b' }] });
	if (fillet && fillet.type === 'fillet') fillet.edges = [{ id: 'e1', at: [0, 0, 4], along: [1, 0, 0], amount: 'fillet-1.e1' }];
	expect(DocumentSchema.parse(plate).name).toBe('Plate');
	expect(OpSchema.parse({ type: 'edgemode', feature: 'fillet-1', edge: 'e1', mode: 'edge' }).type).toBe('edgemode');
});

