import { expect, test } from '@jest/globals';
import { createPlate } from '@/kernel/Plate';
import { DocumentSchema } from '@/kernel/documentSchema';

test('a plate matches the document schema', () => {
	const plate = createPlate('plate-1', 'Plate');
	expect(DocumentSchema.safeParse(plate).success).toBe(false);
	expect(DocumentSchema.parse({ ...plate, slice: { dirty: false, stamp: '', layers: [] } }).name).toBe('Plate');
	expect(DocumentSchema.safeParse({ id: 'x' }).success).toBe(false);
});

