export type ThemeName = 'dark' | 'light';

const STORAGE_KEY = 'cad-theme';

export type SceneColors = {
	clear: number;
	grid: number;
	gridMinor: number;
	solid: number;
	sketch: number;
	sketchActive: number;
	sketchPoint: number;
	guide: number;
	accent: number;
	hover: number;
};

const scenes: Record<ThemeName, SceneColors> = {
	dark: {
		clear: 0x14161a,
		grid: 0x2a3038,
		gridMinor: 0x232830,
		solid: 0xd7dde6,
		sketch: 0x607089,
		sketchActive: 0x7eb6ff,
		sketchPoint: 0xf7f1e8,
		guide: 0x8aa0b8,
		accent: 0xe0a15a,
		hover: 0xf2c14e,
	},
	light: {
		clear: 0xe8e3da,
		grid: 0xb7ad9e,
		gridMinor: 0xcfc6b6,
		solid: 0xaeb8c2,
		sketch: 0x3a4554,
		sketchActive: 0x1d5fa8,
		sketchPoint: 0x2a2622,
		guide: 0x5e6c7c,
		accent: 0xc56a12,
		hover: 0xa67c12,
	},
};

export function themeName(): ThemeName {
	return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

export function sceneColors(): SceneColors {
	return scenes[themeName()];
}

/** Swaps the page and tells the model view to redraw. Dark stays the stored default. */
export function applyTheme(name: ThemeName): void {
	if (name === 'light') document.documentElement.dataset.theme = 'light';
	else delete document.documentElement.dataset.theme;
	try {
		localStorage.setItem(STORAGE_KEY, name);
	} catch {
		// A private window can refuse storage. The page still switches for this visit.
	}
	document.querySelector('meta[name="theme-color"]')?.setAttribute('content', name === 'light' ? '#f3f0ea' : '#17191d');
	window.dispatchEvent(new CustomEvent('cad-theme'));
}

export function applyStoredTheme(): void {
	let stored: string | null;
	try {
		stored = localStorage.getItem(STORAGE_KEY);
	} catch {
		stored = null;
	}
	applyTheme(stored === 'light' ? 'light' : 'dark');
}

applyStoredTheme();
