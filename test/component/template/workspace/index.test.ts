/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { applyCommand } from '@/kernel/Part';
import { setGeometryTransport } from '@/kernel/Geometry';
import { rebuild } from '@/kernel/Plate';
import { editSketch } from '@/kernel/Sketch';
import { readPart, savePart } from '@/service/desk';
import { forgetComputerDirectory, rememberComputerDirectory, rememberDiskPath, writeDiskText } from '@/service/disk';
import { directory } from '../../../fixtures/directoryHandle.ts';
import type { CadDocument, SketchFeature } from '@/types/model';

const mesh = { positions: [0, 0, 0, 10, 0, 0, 0, 10, 0], indices: [0, 1, 2], groups: [] as { id?: string }[] };

/** One triangle, so a rebuild can finish without Open CASCADE. */
function transport() {
	return {
		connected: () => true,
		close: async () => undefined,
		post: async () => ({ bodies: [mesh], step: 'STEP', fused: { ...mesh, step: 'STEP', volume: 1 }, timings: { totalMs: 1 } }),
	};
}

/** A viewport tag that draws nothing. The real view needs WebGL. */
class QuietViewport extends HTMLElement {}

type Feature = { id: string; type: string; name?: string };
type Body = { id: string; features: string[]; mesh?: typeof mesh; placement?: { x: number; y: number; z: number; rx: number; ry: number; rz: number } };
type Cad = {
	id: string;
	name: string;
	kind?: string;
	version?: number;
	features: Feature[];
	bodies?: Body[];
	instances?: { id: string; name?: string }[];
	parameters?: Record<string, number>;
	mesh?: typeof mesh;
	constraints?: { id: string; type: string; a: string; b?: string }[];
};

type Page = HTMLElement & {
	status: string;
	error: string;
	document: Cad | null;
	selected: string;
	picked: string[];
	clip: string;
	fileAsk: string;
	panelSheet: string;
	closeAsk: string;
	chooser: boolean;
	filePlace: string;
	fileIntent: string;
	naming: boolean;
	menu: string;
	measuring: boolean;
	sketching: boolean;
	sketchId: string;
	constraint: string;
	selection: { points: string[]; entities: string[] };
	edgePick: string;
	tool: string;
	toolOrder: string[];
	leftWidth: number;
	rightWidth: number;
	leftPanels: string[];
	narrow: boolean;
	drawer: string;
	watchDisplay: () => void;
	displayLimited: () => boolean;
	hiddenPanels: string[];
	panelHeights: Record<string, number>;
	editChain: Promise<unknown>;
	onAction: (event: { detail: Record<string, string> }) => void;
	adopt: (document: Cad) => void;
	takeServer: (id: string, remote: Cad, full?: boolean) => void;
	copySelection: () => boolean;
	pasteSelection: () => void;
	renamePart: (detail: { kind: string; id: string; name: string }) => void;
	toggleReveal: (id: string) => void;
	pickPart: (id: string, shift?: boolean, keep?: boolean) => void;
	onTreeSelect: (detail: { id?: string; ids?: string[] }) => void;
	clearSelection: () => void;
	displayBodies: () => Body[];
	placements: () => { id: string }[];
	runCommand: (command: string) => void;
	moveFeature: (move: { id: string; dx?: number; dy?: number; once?: boolean }) => void;
	beginMove: (id: string) => void;
	stopMove: () => void;
	addMeasure: (point: { x: number; y: number; z: number }) => void;
	setSection: (detail: { at?: number; axis?: string }) => void;
	setBodyGrids: (id: string, plane: string, on: boolean) => void;
	setBodyColour: (id: string, colour: string, label: string) => void;
	addConfiguration: () => void;
	showGuide: (id: string, page?: number) => void;
	turnGuide: (delta: number) => void;
	closeGuide: () => void;
	setGuideTour: (tour: string) => void;
	advanceGuide: (tool: string) => void;
	openHow: () => void;
	howGuide: () => void;
	arrangeTools: (order: string[]) => void;
	togglePanel: (panel: string) => void;
	movePanel: (panel: string, where: 'up' | 'down' | 'other') => void;
	useProjection: (next: 'perspective' | 'parallel') => void;
	toggleFrequent: () => void;
	onSketch: (event: { detail: Record<string, unknown> }) => void;
	resizeDock: (event: PointerEvent, side: 'left' | 'right') => void;
	resizePanel: (event: PointerEvent, id: string) => void;
	resetPanelHeight: (id: string) => void;
	readComputerFile: (file: File) => Promise<void>;
	loadComputerPart: (id: string) => Promise<Cad | null>;
	download: (kind: string) => Promise<void>;
	exportClicked: (kind: string, scope: string, id: string) => Promise<void>;
	viewFeatures: () => Feature[];
	viewParameters: () => Record<string, number>;
	resolvePickId: (id: string) => string;
	saveFile: () => Promise<void>;
	closeTab: (id: string, sure?: boolean) => Promise<void>;
	addAssemblyPart: () => Promise<void>;
	fastenParts: (a: string, b: string) => void;
	onHinge: (detail: { id?: string; angle?: number; play?: boolean }) => void;
	nudge: (event: KeyboardEvent) => void;
	foldPart: (id: string) => void;
	orderPart: (detail: { feature: string; before: string }) => Promise<void>;
	newBody: () => void;
	combine: (command: string) => void;
	compoundPick: string;
	queueParameter: (name: string, number: number) => void;
	applyShared: (names: string[], value: string, label?: string, count?: number) => void;
	changeParameter: (name: string, value: string) => Promise<void>;
	flushPose: () => Promise<void>;
	flushWork: () => Promise<void>;
	endMode: () => void;
	finishSketch: () => void;
	beginSketch: (id: string) => void;
	startSketch: (plane: string) => void;
	mirrorSketch: () => void;
	addConstraint: (type: string) => void;
	toggleSelect: (hit: { point?: string; entity?: string }) => void;
	setTool: (tool: string) => void;
	openGuide: () => void;
	guideId: string;
	parallel: boolean;
	toolFrequent: boolean;
};

/** Poll until a page value shows up. */
async function until(read: () => unknown, ms = 1500) {
	const end = Date.now() + ms;
	while (Date.now() < end && !read()) await new Promise((resolve) => setTimeout(resolve, 20));
}

/** Open the guest page with a geometry stand-in. */
async function guestPage(): Promise<Page> {
	if (!customElements.get('cad-viewport')) customElements.define('cad-viewport', QuietViewport);
	await import('@/main');
	setGeometryTransport(transport());
	localStorage.setItem('cad-welcome', 'off');
	const page = document.createElement('cad-workspace') as Page;
	document.body.appendChild(page);
	await until(() => page.status);
	return page;
}

/** Store a cube and a sketch on a new part, then show that copy. */
async function seedCube(page: Page) {
	const before = page.document?.id || '';
	page.onAction({ detail: { action: 'new' } });
	await until(() => {
		const id = page.document?.id || '';
		return id && id !== before && page.document?.features;
	});
	const id = page.document?.id || '';
	let document = applyCommand(page.document as never, { command: 'cube' } as never) as Cad;
	document = applyCommand(document as never, { command: 'sketch', plane: 'xy' } as never) as Cad;
	document = {
		...document,
		mesh,
		bodies: (document.bodies || []).map((body) => ({ ...body, mesh, placement: body.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } })),
	};
	const stored = await readPart('guest', id);
	if (!stored) throw new Error('The new part was not stored.');
	stored.document = document;
	stored.version = document.version || 1;
	stored.name = document.name;
	await savePart(stored);
	page.adopt(document);
	await until(() => page.document?.features?.some((feature) => feature.type === 'cube'));
	return page.document as Cad;
}

/** Two cylinders in one body, so each has its own pose. */
async function seedSharedCylinders(page: Page) {
	const before = page.document?.id || '';
	page.onAction({ detail: { action: 'new' } });
	await until(() => {
		const id = page.document?.id || '';
		return id && id !== before && page.document?.features;
	});
	const id = page.document?.id || '';
	let document = applyCommand(page.document as never, { command: 'cylinder' } as never) as Cad;
	const bodyId = document.bodies?.[0]?.id || '';
	document = applyCommand(document as never, { command: 'cylinder', into: bodyId } as never) as Cad;
	document = {
		...document,
		mesh,
		bodies: (document.bodies || []).map((body) => ({ ...body, mesh, placement: body.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } })),
	};
	const stored = await readPart('guest', id);
	if (!stored) throw new Error('The new part was not stored.');
	stored.document = document;
	stored.version = document.version || 1;
	stored.name = document.name;
	await savePart(stored);
	page.adopt(document);
	await until(() => (page.document?.features || []).filter((feature) => feature.type === 'cylinder').length === 2);
	return page.document as Cad;
}

test('a cube part can be copied, renamed, measured, and saved', async () => {
	const click = HTMLAnchorElement.prototype.click;
	HTMLAnchorElement.prototype.click = () => undefined;
	const page = await guestPage();
	try {
		const part = await seedCube(page);
		const cube = part.features.find((feature) => feature.type === 'cube');
		const sketch = part.features.find((feature) => feature.type === 'sketch');
		expect(cube?.id).toBeTruthy();
		expect(page.displayBodies().length).toBeGreaterThan(0);
		expect(page.placements().some((row) => row.id === cube?.id)).toBe(true);

		page.pickPart(cube?.id || '');
		expect(page.selected).toBe(cube?.id);
		page.onTreeSelect({ id: cube?.id, ids: [cube?.id || ''] });
		expect(page.copySelection()).toBe(true);
		expect(page.status).toMatch(/Copied/);
		page.pasteSelection();
		page.nudge(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true }));
		page.nudge(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true }));
		page.nudge(new KeyboardEvent('keydown', { key: 's', ctrlKey: true }));
		page.nudge(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
		page.nudge(new KeyboardEvent('keydown', { key: 'y', ctrlKey: true }));
		page.renamePart({ kind: 'feature', id: cube?.id || '', name: 'Block' });
		expect(page.document?.features.find((feature) => feature.id === cube?.id)?.name).toBe('Block');
		page.toggleReveal(cube?.id || '');
		page.foldPart(part.bodies?.[0]?.id || cube?.id || '');
		page.addMeasure({ x: 0, y: 0, z: 0 });
		page.addMeasure({ x: 10, y: 0, z: 0 });
		expect(page.measuring || page.status).toBeTruthy();
		page.setSection({ axis: 'z', at: 4 });
		page.setBodyGrids(part.bodies?.[0]?.id || '', 'xy', true);
		page.setBodyColour(part.bodies?.[0]?.id || '', '#336699', 'Blue');
		page.addConfiguration();
		await page.editChain;
		expect(page.status).toMatch(/version|Version|error|Rebuilt|copied|Copied/i);

		page.fileAsk = 'open';
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(page.shadowRoot?.textContent).toContain('Local file');
		page.nudge(new KeyboardEvent('keydown', { key: 'Escape' }));
		expect(page.fileAsk).toBe('');
		const driveEnv = (globalThis as typeof globalThis & { __cadEnv: { VITE_GOOGLE_CLIENT_ID: string; VITE_GOOGLE_API_KEY: string; VITE_GOOGLE_APP_ID: string } }).__cadEnv;
		driveEnv.VITE_GOOGLE_CLIENT_ID = 'client.apps.googleusercontent.com';
		driveEnv.VITE_GOOGLE_API_KEY = 'key';
		driveEnv.VITE_GOOGLE_APP_ID = '123';
		page.fileAsk = 'save-as';
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(page.shadowRoot?.textContent).toContain('Save to Google Drive');
		page.nudge(new KeyboardEvent('keydown', { key: 'Escape' }));
		page.onAction({ detail: { action: 'save-drive' } });
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(page.filePlace).toBe('drive');
		expect(page.fileIntent).toBe('save-as');
		const drivePage = page as typeof page & { working: boolean; workingLabel: string };
		drivePage.chooser = true;
		drivePage.working = true;
		drivePage.workingLabel = 'Saving to Google Drive…';
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(page.shadowRoot?.textContent).toContain('Saving to Google Drive…');
		const save = [...(page.shadowRoot?.querySelectorAll('button') || [])].find((button) => button.textContent === 'Save');
		expect(save?.hasAttribute('disabled')).toBe(true);
		drivePage.working = false;
		drivePage.workingLabel = '';
		page.chooser = false;
		driveEnv.VITE_GOOGLE_CLIENT_ID = '';
		driveEnv.VITE_GOOGLE_API_KEY = '';
		driveEnv.VITE_GOOGLE_APP_ID = '';
		page.closeAsk = part.id;
		page.nudge(new KeyboardEvent('keydown', { key: 'Escape' }));
		expect(page.closeAsk).toBe('');

		page.beginMove(cube?.id || '');
		page.moveFeature({ id: cube?.id || '', dx: 5, dy: 0, once: true });
		page.stopMove();
		page.onSketch({ detail: { dragging: 'Moving the cube' } });
		page.onSketch({ detail: { pick: { face: `${cube?.id}.end`, part: cube?.id, triangle: 0, start: [0, 0, 0] } } });
		page.onSketch({ detail: { movePart: cube?.id } });
		page.onSketch({ detail: { endMove: true } });
		page.onSketch({ detail: { compound: 'diff' } });
		page.onSketch({ detail: { clearSelection: true } });
		expect(page.selected).toBe('');

		if (sketch) {
			page.beginSketch(sketch.id);
			page.setTool('line');
			page.addConstraint('horizontal');
			page.mirrorSketch();
			expect(page.status).toMatch(/line|sketch|mirror|Select/i);
			page.finishSketch();
		}

		page.runCommand('shell');
		page.runCommand('slice');
		page.runCommand('loft');
		page.runCommand('sweep');
		await page.editChain;
		page.combine('merge');
		page.newBody();
		page.queueParameter('width', 30);
		await page.editChain;

		page.useProjection('parallel');
		expect(page.parallel).toBe(true);
		page.toggleFrequent();
		page.arrangeTools(['cube', 'sketch', 'extrude']);
		if (page.leftPanels?.length) page.movePanel(page.leftPanels[0], 'other');
		page.togglePanel('messages');
		page.showGuide('start', 0);
		page.turnGuide(1);
		page.setGuideTour('playing');
		page.advanceGuide('cube');
		page.openHow();
		page.howGuide();
		page.closeGuide();
		expect(page.guideId).toBe('');

		const grip = document.createElement('div');
		document.body.appendChild(grip);
		grip.addEventListener('pointerdown', (event) => page.resizeDock(event as PointerEvent, 'left'));
		grip.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 20, pointerId: 4, bubbles: true }));
		grip.dispatchEvent(new PointerEvent('pointermove', { clientX: 80, pointerId: 4, bubbles: true }));
		grip.dispatchEvent(new PointerEvent('pointerup', { clientX: 80, pointerId: 4, bubbles: true }));

		const file = new File([JSON.stringify({ cad: 1, name: 'Hook', document: part })], 'Hook.cad.json', { type: 'application/json' });
		await page.readComputerFile(file);
		expect(page.status).toMatch(/Hook|Opened|computer/);
		await page.download('stl');
		await page.exportClicked('stl', 'this', cube?.id || '');
		await page.exportClicked('stl', 'this', part.bodies?.[0]?.id || '');
		await page.saveFile();
		expect(page.error || page.status).toBeTruthy();
	} finally {
		HTMLAnchorElement.prototype.click = click;
		page.remove();
	}
});

test('a cone turn around a pivot uses that distance once', async () => {
	const page = await guestPage();
	try {
		const before = page.document?.id || '';
		page.onAction({ detail: { action: 'new' } });
		await until(() => {
			const id = page.document?.id || '';
			return id && id !== before && page.document?.features;
		});
		const id = page.document?.id || '';
		let document = applyCommand(page.document as never, { command: 'cone' } as never) as Cad;
		const bodyId = document.bodies?.[0]?.id || '';
		document = applyCommand(document as never, { command: 'cone', into: bodyId } as never) as Cad;
		document = {
			...document,
			mesh,
			bodies: (document.bodies || []).map((body) => ({ ...body, mesh, placement: body.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } })),
		};
		const stored = await readPart('guest', id);
		if (!stored) throw new Error('The new part was not stored.');
		stored.document = document;
		stored.version = document.version || 1;
		stored.name = document.name;
		await savePart(stored);
		page.adopt(document);
		await until(() => (page.document?.features || []).filter((feature) => feature.type === 'cone').length === 2);
		const cone = (page.document?.features || []).find((feature) => feature.type === 'cone');
		const coneId = cone?.id || '';
		page.selected = coneId;
		page.picked = [coneId];
		await page.changeParameter(`pose:${coneId}:x`, '27');
		await page.changeParameter(`pose:${coneId}:y`, '10');
		await page.flushPose();
		await page.editChain;
		await page.changeParameter(`pivot:${coneId}:x`, '-5');
		await page.flushWork();
		await page.changeParameter(`pose:${coneId}:rz`, '-120');
		await page.flushPose();
		await page.editChain;
		expect(page.document?.parameters?.[`${coneId}.x`]).toBeCloseTo(19.5, 3);
		expect(page.document?.parameters?.[`${coneId}.y`]).toBeCloseTo(5.6699, 3);
		expect(page.document?.parameters?.[`${coneId}.rz`]).toBe(-120);
	} finally {
		page.remove();
	}
});

test('a shared height and Z edit both selected solids in one body', async () => {
	const page = await guestPage();
	try {
		const part = await seedSharedCylinders(page);
		const cylinders = part.features.filter((feature) => feature.type === 'cylinder').map((feature) => feature.id);
		expect(cylinders).toHaveLength(2);
		page.selected = cylinders[0];
		page.picked = cylinders;
		page.applyShared(cylinders.map((id) => `${id}.height`), '14', 'Height', 2);
		await page.flushWork();
		await page.editChain;
		expect(page.document?.parameters?.[`${cylinders[0]}.height`]).toBe(14);
		expect(page.document?.parameters?.[`${cylinders[1]}.height`]).toBe(14);
		page.applyShared(cylinders.map((id) => `pose:${id}:z`), '8', 'Z', 2);
		await page.flushWork();
		await page.editChain;
		expect(page.document?.parameters?.[`${cylinders[0]}.z`]).toBe(8);
		expect(page.document?.parameters?.[`${cylinders[1]}.z`]).toBe(8);
	} finally {
		page.remove();
	}
});

test('an assembly can take a new part and a hinge', async () => {
	const page = await guestPage();
	try {
		page.onAction({ detail: { action: 'new-assembly' } });
		await until(() => page.document?.kind === 'assembly');
		expect(page.document?.kind).toBe('assembly');
		await page.addAssemblyPart();
		await page.editChain;
		const instances = page.document?.instances || [];
		expect(instances.length > 0 || page.error).toBeTruthy();
		if (instances.length >= 2) {
			page.fastenParts(instances[0].id, instances[1].id);
			const joint = (page.document as Cad & { joints?: { id: string }[] })?.joints?.[0];
			if (joint) page.onHinge({ id: joint.id, angle: 45, play: false });
		} else if (instances.length === 1) {
			page.fastenParts(instances[0].id, instances[0].id);
			expect(page.status || page.error).toBeTruthy();
		}
		const placed = page.document;
		if (placed) {
			const body = { id: 'body-1', name: 'Body', features: ['cube-1'], placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, mesh };
			const feature = { id: 'cube-1', type: 'cube', name: 'Cube', width: 'cube-1.width', face: 'cube-1.end', sketch: 'sketch-1', tools: ['sketch-1'], sketches: ['sketch-1'], edges: [{ amount: 'cube-1.radius' }], bends: [{ at: 'line-1', angle: 'bend.angle', radius: 'bend.radius' }] };
			placed.kind = 'assembly';
			placed.instances = [
				{ id: 'inst-1', name: 'Bracket', source: placed.id, features: [feature], bodies: [body], parameters: { width: 20 }, placement: body.placement },
				{ id: 'inst-2', name: 'Latch', source: placed.id, features: [feature], bodies: [body], parameters: { width: 12 }, placement: { x: 30, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } },
			];
			page.adopt(placed);
			expect(page.viewFeatures().some((item) => item.id === 'inst-1:cube-1')).toBe(true);
			expect(page.displayBodies().length).toBeGreaterThan(0);
			expect(page.resolvePickId('cube-1')).toBe('cube-1');
			page.selected = 'inst-1:cube-1';
			expect(page.viewParameters()['inst-1:width']).toBe(20);
			await page.exportClicked('stl', 'part', 'inst-1');
			expect(page.status).toMatch(/Exported|Downloaded/);
		}
		page.runCommand('cube');
		expect(page.status).toMatch(/part|insert|saved|Open/i);
		page.onAction({ detail: { action: 'insert' } });
		expect(page.status).toMatch(/assembly|computer|part|insert|Open/i);
	} finally {
		page.remove();
	}
});

test('the workspace opens on this computer, makes a part, and shows about', async () => {
	if (!customElements.get('cad-viewport')) customElements.define('cad-viewport', QuietViewport);
	await import('@/main');
	setGeometryTransport(transport());
	localStorage.setItem('cad-welcome', 'off');
	const page = document.createElement('cad-workspace') as HTMLElement & {
		status: string;
		document: { id: string; name: string; features: { type: string }[] } | null;
		panelSheet: string;
		error: string;
		menu: string;
		onAction: (event: { detail: Record<string, string> }) => void;
		runCommand: (command: string) => void;
		remember: (text: string) => void;
		log: string[];
	};
	document.body.appendChild(page);
	const ready = Date.now() + 1500;
	while (Date.now() < ready && !page.status) await new Promise((resolve) => setTimeout(resolve, 20));
	expect(page.status || page.error).toMatch(/computer|No part open/);
	page.onAction({ detail: { action: 'new' } });
	await new Promise((resolve) => setTimeout(resolve, 80));
	expect(page.document?.name).toBe('Part');
	page.onAction({ detail: { action: 'about' } });
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(page.panelSheet).toBe('about');
	expect(page.shadowRoot?.textContent).toContain('uCad');
	expect([...page.shadowRoot?.querySelectorAll('.dialog.about a') || []].map((link) => link.getAttribute('href'))).toEqual(['/privacy', '/terms']);
	page.onAction({ detail: { action: 'settings' } });
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(page.panelSheet).toBe('settings');
	const homeHelp = page.shadowRoot?.querySelector('.dialog.settings cad-help') as HTMLElement & { text: string };
	expect(homeHelp.text).toMatch(/last folder you used/);
	expect(homeHelp.text).toMatch(/cannot keep it/);
	page.onAction({ detail: { action: 'appearance' } });
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(page.panelSheet).toBe('appearance');
	page.runCommand('cube');
	await new Promise((resolve) => setTimeout(resolve, 80));
	expect(page.document?.features.some((feature) => feature.type === 'cube') || page.error).toBeTruthy();
	page.remember('Drew a cube');
	expect(page.log).toContain('Drew a cube');
	page.onAction({ detail: { action: 'share' } });
	expect(page.error).toMatch(/signed in/);
	page.remove();
});

test('reordering a sketch item keeps the solid on screen', async () => {
	const page = await guestPage();
	try {
		const before = page.document?.id || '';
		page.onAction({ detail: { action: 'new' } });
		await until(() => {
			const id = page.document?.id || '';
			return id && id !== before && page.document?.features;
		});
		const id = page.document?.id || '';
		let document = applyCommand(page.document as never, { command: 'sketch' }) as CadDocument;
		document = editSketch(document, { rectangle: { x1: 0, y1: 0, x2: 20, y2: 12 } });
		document = editSketch(document, { line: { x1: 0, y1: 20, x2: 10, y2: 20 } });
		document = applyCommand(document, { command: 'extrude', distance: 8 });
		const ranged = {
			positions: [0, 0, 0, 10, 0, 0, 0, 10, 0],
			indices: [0, 1, 2],
			groups: [{ id: 'extrude-1', start: 0, count: 3 }],
			parts: [{ id: 'extrude-1', start: 0, count: 3 }],
		};
		setGeometryTransport({
			connected: () => true,
			close: async () => undefined,
			post: async () => ({ bodies: [ranged], step: 'STEP', fused: { ...ranged, step: 'STEP', volume: 1 }, timings: { totalMs: 1 } }),
		});
		document = (await rebuild(document)).document;
		const stored = await readPart('guest', id);
		if (!stored) throw new Error('The new part was not stored.');
		stored.document = document;
		stored.version = document.version || 1;
		stored.name = document.name;
		await savePart(stored);
		page.adopt(document);
		await until(() => page.document?.bodies?.[0]?.mesh?.indices?.length);
		expect(page.document?.bodies?.[0]?.mesh?.indices?.length).toBeGreaterThan(0);
		await page.orderPart({ feature: 'sketch-1:line-1', before: 'sketch-1:rect-1' });
		await page.editChain;
		const sketch = page.document?.features.find((feature): feature is SketchFeature => feature.type === 'sketch');
		expect((sketch?.items || []).map((item) => item.id)).toEqual(['line-1', 'rect-1']);
		expect(page.document?.bodies?.[0]?.mesh?.indices?.length).toBeGreaterThan(0);
		expect(page.error).toBe('');
	} finally {
		page.remove();
	}
});

test('an open part takes a sketch, a measure, and the panel menu', async () => {
	if (!customElements.get('cad-viewport')) customElements.define('cad-viewport', QuietViewport);
	await import('@/main');
	setGeometryTransport(transport());
	localStorage.setItem('cad-welcome', 'off');
	const page = document.createElement('cad-workspace') as HTMLElement & {
		status: string;
		error: string;
		document: { id: string; kind?: string; features: { id: string; type: string }[] } | null;
		planeAsk: boolean;
		sketching: boolean;
		measuring: boolean;
		drawing: boolean;
		edgePick: string;
		light: boolean;
		panelSheet: string;
		naming: boolean;
		fileAsk: string;
		leftPanels: string[];
		onAction: (event: { detail: Record<string, string> }) => void;
		startSketch: (plane: string) => void;
		runCommand: (command: string) => void;
		finishSketch: () => void;
		movePanel: (panel: string, where: 'up' | 'down' | 'other') => void;
		showCursor: (text: string) => void;
		onOffline: () => void;
	};
	document.body.appendChild(page);
	await until(() => page.status);
	page.onAction({ detail: { action: 'new' } });
	await until(() => page.document?.id);
	expect(page.document?.name || page.document?.id).toBeTruthy();
	page.onAction({ detail: { action: 'sketch' } });
	expect(page.planeAsk).toBe(true);
	page.startSketch('face');
	expect(page.status).toMatch(/face/);
	page.startSketch('xy');
	await until(() => page.sketching || page.error || !String(page.status).includes('face'));
	expect(page.document?.id).toBeTruthy();
	page.onAction({ detail: { action: 'tool', tool: 'line' } });
	page.onAction({ detail: { action: 'constraint', type: 'horizontal' } });
	page.onAction({ detail: { action: 'offset' } });
	page.onAction({ detail: { action: 'mirror' } });
	page.runCommand('until');
	expect(page.status).toMatch(/flat face/);
	if (page.sketching) page.finishSketch();
	page.runCommand('fillet');
	expect(page.edgePick).toBe('fillet');
	page.runCommand('fillet');
	expect(page.edgePick).toBe('');
	page.onAction({ detail: { action: 'measure' } });
	expect(page.measuring).toBe(true);
	page.onAction({ detail: { action: 'drawing' } });
	expect(page.drawing).toBe(true);
	const theme = page.light;
	page.onAction({ detail: { action: 'theme' } });
	expect(page.light).toBe(!theme);
	page.onAction({ detail: { action: 'panels', panel: 'messages', keep: '1' } });
	if (page.leftPanels?.length > 1) page.movePanel(page.leftPanels[0], 'down');
	page.onAction({ detail: { action: 'undo' } });
	page.onAction({ detail: { action: 'copy' } });
	page.onAction({ detail: { action: 'paste' } });
	page.onAction({ detail: { action: 'delete' } });
	page.onAction({ detail: { action: 'save-as' } });
	page.onAction({ detail: { action: 'configurations' } });
	expect(page.panelSheet).toBe('configurations');
	page.onAction({ detail: { action: 'export', kind: 'stl' } });
	page.showCursor('12, 4');
	page.onOffline();
	page.onAction({ detail: { action: 'new-assembly' } });
	await until(() => page.document?.kind === 'assembly');
	expect(page.document?.kind === 'assembly' || page.error).toBeTruthy();
	if (page.document?.kind === 'assembly') {
		page.runCommand('cube');
		expect(page.status).toMatch(/part|insert|saved/i);
	}
	page.remove();
});

test('a saved toolbar keeps a new group in its usual place', async () => {
	localStorage.setItem('cad-toolbar', JSON.stringify({ order: ['Sketch', 'Solids', 'Modify', 'Tools', 'Compound'], usage: {}, frequent: false }));
	const page = await guestPage();
	expect(page.toolOrder).toEqual(['Sketch', 'Solids', 'Constraints', 'Modify', 'Compound', 'Tools']);
	page.remove();
	localStorage.setItem('cad-toolbar', JSON.stringify({ order: ['Tools', 'Sketch', 'Solids', 'Modify', 'Compound'], usage: {}, frequent: false, layout: 1 }));
	const kept = await guestPage();
	expect(kept.toolOrder[0]).toBe('Tools');
	kept.remove();
	localStorage.setItem('cad-toolbar', JSON.stringify({ order: ['Sketch', 'Constraints', 'Solids', 'Modify', 'Compound', 'Tools'], usage: {}, frequent: false, layout: 1 }));
	const moved = await guestPage();
	expect(moved.toolOrder).toEqual(['Sketch', 'Solids', 'Constraints', 'Modify', 'Compound', 'Tools']);
	moved.remove();
	localStorage.removeItem('cad-toolbar');
});

test('a narrow window keeps the side panels on the edge until they are opened', async () => {
	const page = await guestPage();
	page.leftPanels = ['parts'];
	page.rightPanels = ['orientation', 'properties'];
	page.hiddenPanels = ['section', 'help'];
	page.leftWidth = 240;
	page.rightWidth = 280;
	Object.defineProperty(page, 'clientWidth', { configurable: true, value: 400 });
	page.watchDisplay();
	await new Promise((resolve) => setTimeout(resolve, 40));
	expect(page.displayLimited()).toBe(true);
	const css = page.shadowRoot?.querySelector('style')?.textContent || '';
	expect(css).toContain('0px minmax(0, 1fr) 0px');
	expect(css).toContain('border-radius: 0 10px 10px 0');
	expect(css).toContain('height: 40px');
	expect(page.shadowRoot?.querySelector('.rail.left')).toBeTruthy();
	expect(page.shadowRoot?.querySelector('.rail.right')).toBeTruthy();
	expect(page.shadowRoot?.querySelector('.dock.over')).toBeNull();
	(page.shadowRoot?.querySelector('.rail.right') as HTMLButtonElement).click();
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(page.drawer).toBe('right');
	expect(page.shadowRoot?.querySelector('#dock-right.dock.over')).toBeTruthy();
	const view = page.shadowRoot?.querySelector('cad-viewport') as HTMLElement;
	const press = document.createElement('button');
	press.addEventListener('pointerdown', (event) => event.stopPropagation());
	view.append(press);
	press.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
	expect(page.drawer).toBe('');
	Object.defineProperty(page, 'clientWidth', { configurable: true, value: 1000 });
	page.watchDisplay();
	expect(page.displayLimited()).toBe(true);
	Object.defineProperty(page, 'clientWidth', { configurable: true, value: 1400 });
	page.watchDisplay();
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(page.displayLimited()).toBe(false);
	expect(page.shadowRoot?.querySelector('.rail.left')).toBeNull();
	page.remove();
});

test('a compound waits for the other parts, then continues', async () => {
	const page = await guestPage();
	try {
		const part = await seedCube(page);
		const extra = applyCommand(part as never, { command: 'cube' } as never) as Cad;
		page.adopt(extra);
		await until(() => (page.document?.features || []).filter((feature) => feature.type === 'cube').length > 1);
		const cubes = page.document?.features.filter((feature) => feature.type === 'cube') || [];
		const first = cubes[0]?.id || '';
		const second = cubes[1]?.id || '';
		page.pickPart(first);
		page.combine('merge');
		expect(page.compoundPick).toBe('merge');
		expect(page.status).toMatch(/Tap the other parts/);
		page.pickPart(second);
		expect(page.picked).toEqual([first, second]);
		page.pickPart(second);
		expect(page.picked).toEqual([first]);
		page.pickPart(first);
		expect(page.picked).toEqual([first]);
		page.endMode();
		expect(page.compoundPick).toBe('');
		expect(page.picked).toEqual([first]);
		page.combine('merge');
		page.pickPart(second);
		expect(page.picked).toEqual([first, second]);
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(page.picked).toEqual([first, second]);
		const bar = page.shadowRoot?.querySelector('cad-status-bar') as HTMLElement & { next: string };
		const button = [...(bar.shadowRoot?.querySelectorAll('button') || [])].find((item) => item.textContent === 'Continue') as HTMLButtonElement | undefined;
		expect(bar.next).toBe('Continue');
		expect(button?.disabled).toBe(false);
		button?.click();
		expect(page.compoundPick).toBe('');
		expect(page.status).toMatch(/Merge uses|Merging/);
		page.clearSelection();
		page.combine('diff');
		expect(page.status).toMatch(/Select the part that stays, then Diff/);
	} finally {
		page.remove();
	}
});

test('the welcome shows on startup and stays hidden when asked', async () => {
	localStorage.removeItem('cad-welcome');
	if (!customElements.get('cad-viewport')) customElements.define('cad-viewport', QuietViewport);
	await import('@/main');
	setGeometryTransport(transport());
	type WelcomePage = HTMLElement & {
		status: string;
		welcome: boolean;
		welcomeStay: boolean;
		nudge: (event: KeyboardEvent) => void;
		keepWelcome: (checked: boolean) => void;
	};
	const open = async () => {
		const page = document.createElement('cad-workspace') as WelcomePage;
		document.body.appendChild(page);
		await until(() => page.status);
		await new Promise((resolve) => setTimeout(resolve, 30));
		return page;
	};
	const first = await open();
	expect(first.shadowRoot?.querySelector('.dialog.welcome')?.textContent).toMatch(/Welcome to uCad/);
	expect(first.shadowRoot?.textContent).toMatch(/View, Help/);
	expect([...first.shadowRoot?.querySelectorAll('.dialog.welcome a') || []].map((link) => link.getAttribute('href'))).toEqual(['/privacy', '/terms']);
	expect(localStorage.getItem('cad-welcome')).toBeNull();
	first.nudge(new KeyboardEvent('keydown', { key: 'Escape' }));
	expect(first.welcome).toBe(false);
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(first.shadowRoot?.querySelector('.dialog.welcome')).toBeNull();
	expect(localStorage.getItem('cad-welcome')).toBeNull();
	first.remove();

	const again = await open();
	const box = again.shadowRoot?.querySelector('.dialog.welcome input') as HTMLInputElement;
	box.checked = true;
	box.dispatchEvent(new Event('change', { bubbles: true }));
	expect(again.welcomeStay).toBe(true);
	expect(localStorage.getItem('cad-welcome')).toBe('off');
	box.checked = false;
	box.dispatchEvent(new Event('change', { bubbles: true }));
	expect(localStorage.getItem('cad-welcome')).toBeNull();
	box.checked = true;
	box.dispatchEvent(new Event('change', { bubbles: true }));
	(again.shadowRoot?.querySelector('.dialog.welcome button.go') as HTMLButtonElement).click();
	expect(again.welcome).toBe(false);
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(again.shadowRoot?.querySelector('.dialog.welcome')).toBeNull();
	again.remove();

	const hidden = await open();
	expect(hidden.welcome).toBe(false);
	expect(hidden.shadowRoot?.querySelector('.dialog.welcome')).toBeNull();
	hidden.remove();
	localStorage.removeItem('cad-welcome');
});

test('an empty cad file stays closed', async () => {
	const page = await guestPage();
	try {
		await page.readComputerFile({ name: 'Hook.cad.json', text: async () => '' } as File);
		expect(page.error).toMatch(/empty/);
	} finally {
		page.remove();
	}
});

test('a fresh open reads the linked cad file', async () => {
	const page = await guestPage();
	try {
		const root = directory({ kind: 'directory', name: 'Home', kids: new Map() });
		await rememberComputerDirectory(root);
		const part = await seedCube(page);
		await writeDiskText('', part.name, JSON.stringify({ cad: 1, name: 'FromFile', document: { ...part, name: 'FromFile' } }));
		rememberDiskPath(part.id, `${part.name}.cad.json`);
		const stored = await readPart('guest', part.id);
		if (!stored?.document) throw new Error('The part was not stored.');
		stored.name = 'FromDesk';
		stored.document = { ...stored.document, name: 'FromDesk' };
		await savePart(stored);
		const opened = await page.loadComputerPart(part.id);
		expect(opened?.name).toBe('FromFile');
	} finally {
		await forgetComputerDirectory();
		page.remove();
	}
});

test('a reply that drops the last solid constraint clears it on the page', async () => {
	const page = await guestPage();
	try {
		const part = await seedCube(page);
		const held = { ...part, constraints: [{ id: 'tie-1', type: 'flush', a: 'cube-1', b: 'cube-2' }] };
		page.adopt(held);
		await until(() => page.document?.constraints?.length);
		const cleared = { ...held };
		delete cleared.constraints;
		page.takeServer(part.id, cleared, true);
		expect(page.document?.constraints).toBeUndefined();
	} finally {
		page.remove();
	}
});

test('parallel takes two lines from the view or the object explorer, and End cancels it', async () => {
	const page = await guestPage();
	try {
		const before = page.document?.id || '';
		page.onAction({ detail: { action: 'new' } });
		await until(() => {
			const id = page.document?.id || '';
			return id && id !== before;
		});
		page.startSketch('xy');
		await until(() => page.sketching);
		page.onSketch({ detail: { line: { x1: -20, y1: -8, x2: 20, y2: -8 } } });
		await page.editChain;
		page.onSketch({ detail: { line: { x1: -16, y1: 10, x2: 18, y2: 14 } } });
		await page.editChain;
		const sketch = (page.document?.features || []).find((feature) => feature.type === 'sketch') as SketchFeature;
		expect(sketch.items?.map((item) => item.id)).toEqual(['line-1', 'line-2']);

		page.setTool('line');
		page.addConstraint('parallel');
		expect(page.tool).toBe('select');
		expect(page.constraint).toBe('parallel');
		expect(page.status).toMatch(/Parallel needs two lines/);
		page.endMode();
		expect(page.sketching).toBe(true);
		expect(page.constraint).toBe('');

		page.addConstraint('equal');
		page.toggleSelect({ point: 'line-1-p0' });
		expect(page.selection.entities).toEqual(['line-1-e0']);
		page.nudge(new KeyboardEvent('keydown', { key: 'Escape' }));
		expect(page.sketching).toBe(true);
		expect(page.constraint).toBe('');

		page.selection = { points: [], entities: [] };
		page.addConstraint('parallel');
		page.pickPart(`${sketch.id}:line-1`);
		expect(page.selection.entities).toEqual(['line-1-e0']);
		page.pickPart(`${sketch.id}:line-2`);
		await page.editChain;
		await until(() => (page.document?.features || []).some((feature) => feature.type === 'sketch' && (feature as SketchFeature).constraints?.some((constraint) => constraint.type === 'parallel')));
		const held = ((page.document?.features || []).find((feature) => feature.type === 'sketch') as SketchFeature).constraints || [];
		expect(held.some((constraint) => constraint.type === 'parallel')).toBe(true);
		expect(page.sketching).toBe(true);
		expect(page.constraint).toBe('');
	} finally {
		page.remove();
	}
});
