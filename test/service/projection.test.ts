/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { applyProjection, projectionName } from '@/service/projection';

test('parallel is the stored camera and anything else stays perspective', () => {
	localStorage.removeItem('cad-projection');
	expect(projectionName()).toBe('perspective');
	const seen: string[] = [];
	window.addEventListener('cad-projection', () => seen.push('swap'));
	applyProjection('parallel');
	expect(projectionName()).toBe('parallel');
	expect(seen).toEqual(['swap']);
	applyProjection('perspective');
	expect(projectionName()).toBe('perspective');
});
