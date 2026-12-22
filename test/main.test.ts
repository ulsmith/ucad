/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';

test('the page loads the CAD template and registers a worker in production', async () => {
	const env = (globalThis as typeof globalThis & { __cadEnv: { PROD: boolean } }).__cadEnv;
	env.PROD = true;
	const registered: string[] = [];
	Object.defineProperty(navigator, 'serviceWorker', {
		configurable: true,
		value: {
			register: (url: string) => {
				registered.push(url);
				return Promise.resolve();
			},
		},
	});
	await import('@/main');
	expect(customElements.get('cad-template')).toBeTruthy();
	expect(registered).toEqual(['/sw.js']);
	env.PROD = false;
});
