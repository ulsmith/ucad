/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/view/keys';
import type { CadKeys } from '@/component/view/keys';

/** A key press the shortcut handler can cancel. */
function press(key: string, extra: KeyboardEventInit = {}) {
	return new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra });
}

/** Attach the shortcut view to a page that records each action. */
function keysPage() {
	const calls: string[] = [];
	const page = {
		chooser: false,
		libraryPick: '',
		libraryFolder: '',
		shelf: '',
		moveId: '',
		selected: '',
		clip: '',
		welcome: false,
		compoundPick: '',
		closeAsk: '',
		edgePick: '',
		sketching: false,
		panelSheet: '',
		fileAsk: '',
		inserting: false,
		importInsert: false,
		naming: false,
		libraryMenu: null as unknown,
		libraryMode: '',
		drawer: '',
		measuring: false,
		measurePoints: [] as unknown[],
		measureText: '',
		live: '',
		constraint: '',
		tool: 'select',
		menu: '',
		status: '',
		beginSaveAs: () => calls.push('save-as'),
		saveFile: async () => {
			calls.push('save');
		},
		browserActivate: () => calls.push('activate'),
		browseLibrary: (id: string) => calls.push(`browse:${id}`),
		upDirectory: () => calls.push('up'),
		stopMove: () => {
			page.moveId = '';
			calls.push('stop-move');
		},
		undo: async () => {
			calls.push('undo');
		},
		redo: async () => {
			calls.push('redo');
		},
		toggleReveal: (id: string) => calls.push(`reveal:${id}`),
		copySelection: () => {
			calls.push('copy');
			return true;
		},
		pasteSelection: () => calls.push('paste'),
		deleteSelection: () => calls.push('delete'),
		dismissWelcome: () => calls.push('welcome'),
		endMode: () => calls.push('end'),
		stopEdge: () => {
			page.edgePick = '';
			calls.push('stop-edge');
		},
		kernelNote: () => 'kernel',
		sketchHint: () => 'sketch',
		setTool: (tool: string) => {
			page.tool = tool;
			calls.push(`tool:${tool}`);
		},
		finishSketch: () => {
			page.sketching = false;
			calls.push('finish');
		},
	};
	const keys = document.createElement('cad-keys') as CadKeys;
	document.body.appendChild(keys);
	keys.page = page;
	return { keys, page, calls };
}

test('shortcuts save, browse, undo, and leave the current mode', async () => {
	const { keys, page, calls } = keysPage();
	await new Promise((resolve) => setTimeout(resolve, 40));
	keys.nudge(press('s', { ctrlKey: true }));
	keys.nudge(press('s', { ctrlKey: true, shiftKey: true }));
	page.chooser = true;
	page.libraryPick = 'part-1';
	keys.nudge(press('Enter'));
	page.libraryPick = '';
	page.libraryFolder = 'folder-1';
	keys.nudge(press('Enter'));
	page.libraryFolder = '';
	page.shelf = 'folder-1';
	keys.nudge(press('Backspace'));
	page.chooser = false;
	page.shelf = '';
	page.moveId = 'cube-1';
	keys.nudge(press('z', { ctrlKey: true }));
	keys.nudge(press('z', { ctrlKey: true, shiftKey: true }));
	keys.nudge(press('y', { ctrlKey: true }));
	page.selected = 'cube-1';
	keys.nudge(press('h', { ctrlKey: true }));
	keys.nudge(press('c', { ctrlKey: true }));
	page.clip = 'copy';
	keys.nudge(press('v', { ctrlKey: true }));
	keys.nudge(press('Delete'));
	page.welcome = true;
	keys.nudge(press('Escape'));
	page.welcome = false;
	page.compoundPick = 'merge';
	keys.nudge(press('Escape'));
	page.compoundPick = '';
	page.closeAsk = 'tab-1';
	keys.nudge(press('Escape'));
	page.edgePick = 'fillet';
	keys.nudge(press('Escape'));
	page.panelSheet = 'about';
	keys.nudge(press('Escape'));
	page.fileAsk = 'open';
	keys.nudge(press('Escape'));
	page.chooser = true;
	page.libraryMenu = { id: 'menu' };
	keys.nudge(press('Escape'));
	page.libraryMode = 'rename';
	keys.nudge(press('Escape'));
	keys.nudge(press('Escape'));
	page.drawer = 'left';
	keys.nudge(press('Escape'));
	page.measuring = true;
	keys.nudge(press('Escape'));
	page.moveId = 'cube-1';
	keys.nudge(press('Escape'));
	page.constraint = 'horizontal';
	page.sketching = true;
	keys.nudge(press('Escape'));
	page.tool = 'line';
	keys.nudge(press('Escape'));
	keys.nudge(press('Escape'));
	page.sketching = false;
	page.menu = 'file';
	keys.nudge(press('Escape'));
	expect(calls).toEqual(expect.arrayContaining(['save', 'save-as', 'activate', 'browse:folder-1', 'up', 'undo', 'redo', 'reveal:cube-1', 'copy', 'paste', 'delete', 'welcome', 'end', 'stop-edge', 'finish', 'tool:select']));
	expect(page.closeAsk).toBe('');
	expect(page.panelSheet).toBe('');
	expect(page.menu).toBe('');
	keys.remove();
});

test('arrow keys in a field hold the move until the key is released', async () => {
	const { keys, page } = keysPage();
	await new Promise((resolve) => setTimeout(resolve, 40));
	const input = document.createElement('input');
	document.body.appendChild(input);
	page.nudgeHeld = false;
	page.pendingPose = { 'cube-1': { featureId: 'cube-1', x: 2, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } };
	page.poseTimer = 0;
	page.flushPose = async () => undefined;
	page.pendingPlacement = null;
	const down = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true });
	Object.defineProperty(down, 'composedPath', { value: () => [input] });
	keys.hold(down);
	expect(page.nudgeHeld).toBe(true);
	keys.release(new KeyboardEvent('keyup', { key: 'ArrowUp', bubbles: true }));
	expect(page.nudgeHeld).toBe(false);
	expect(page.poseTimer).toBeTruthy();
	clearTimeout(page.poseTimer);
	input.remove();
	keys.remove();
});
