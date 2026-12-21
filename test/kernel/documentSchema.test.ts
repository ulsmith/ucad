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
});

