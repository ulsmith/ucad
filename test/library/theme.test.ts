/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { applyStoredTheme, applyTheme, sceneColors, themeName } from '@/library/theme';

test('dark stays the default and light is stored on the page', () => {
	applyTheme('dark');
	expect(themeName()).toBe('dark');
	expect(sceneColors().clear).toBe(0x14161a);
	applyTheme('light');
	expect(document.documentElement.dataset.theme).toBe('light');
	expect(themeName()).toBe('light');
	expect(sceneColors().clear).toBe(0xe8e3da);
	expect(localStorage.getItem('cad-theme')).toBe('light');
	document.head.innerHTML = '<meta name="theme-color" content="">';
	applyTheme('dark');
	expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#17191d');
	localStorage.setItem('cad-theme', 'light');
	applyStoredTheme();
	expect(themeName()).toBe('light');
});

test('a private window still switches the page theme', () => {
	const getItem = Storage.prototype.getItem;
	const setItem = Storage.prototype.setItem;
	Storage.prototype.getItem = () => { throw new Error('blocked'); };
	Storage.prototype.setItem = () => { throw new Error('blocked'); };
	try {
		applyStoredTheme();
		expect(themeName()).toBe('dark');
		applyTheme('light');
		expect(document.documentElement.dataset.theme).toBe('light');
	} finally {
		Storage.prototype.getItem = getItem;
		Storage.prototype.setItem = setItem;
	}
});
