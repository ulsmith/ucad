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

test('a private window still switches the camera', () => {
	const getItem = Storage.prototype.getItem;
	const setItem = Storage.prototype.setItem;
	Storage.prototype.getItem = () => { throw new Error('blocked'); };
	Storage.prototype.setItem = () => { throw new Error('blocked'); };
	try {
		expect(projectionName()).toBe('perspective');
		applyProjection('parallel');
	} finally {
		Storage.prototype.getItem = getItem;
		Storage.prototype.setItem = setItem;
	}
});
