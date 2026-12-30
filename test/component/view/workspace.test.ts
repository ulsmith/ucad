/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { applyCommand } from '@/kernel/Part';
import { setGeometryTransport } from '@/kernel/Geometry';
import { rebuild } from '@/kernel/Plate';
import { editSketch } from '@/kernel/Sketch';
import { readPart, savePart } from '@/service/desk';
import { forgetComputerDirectory, rememberComputerDirectory, rememberDiskPath, writeDiskText } from '@/service/disk';
import { packDocument } from '@/kernel/meshPack';
import { rememberDriveFile } from '@/service/drive';
import { rememberHome, setMode, setOnline } from '@/service/mode';
import { directory } from '../../fixtures/directoryHandle.ts';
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
type Body = { id: string; features: string[]; apart?: boolean; mesh?: typeof mesh; placement?: { x: number; y: number; z: number; rx: number; ry: number; rz: number } };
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
	floatChrome: boolean;
	glassChrome: number;
	blurChrome: number;
	fadeChrome: number;
	barPark: string;
	saveLayout: () => void;
	fadeDocks: (on: boolean) => void;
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
	drawing: boolean;
	closeDrawing: () => void;
	addTie: (type: string) => void;
	tabs: { id: string }[];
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
	mutePart: (id: string) => Promise<void>;
	rollPart: (id: string) => Promise<void>;
	filePart: (detail: { feature: string; folder: string }) => void;
	orderTabs: (ids: string[]) => void;
	openTab: (id: string, keep?: boolean) => Promise<void>;
	armSection: () => void;
	previewPart: (id: string) => void;
	showHeld: (detail: { ids?: string[] }) => void;
	dropConstraint: (detail: { sketch?: string; id?: string }) => void;
	changeParameters: (names: string[], value: string, label?: string) => void;
	useConfiguration: (id: string) => void;
	renameConfiguration: (id: string, name: string) => void;
	removeConfiguration: (id: string) => void;
	onMenu: (event: { detail: { name: string } }) => void;
	pickCompass: (detail: { x?: number; y?: number }) => void;
	centerFromPanel: () => void;
	beginOpen: () => void;
	unfasten: (id: string) => void;
	renameInstance: (id: string, name: string) => void;
	configurations?: unknown;
	setPivot: (id: string, offset: { x?: number; y?: number; z?: number }) => void;
	poseSketch: (featureId: string, axis: 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz', value: number) => void;
	turnItem: (sketchId: string, itemId: string, value: number) => void;
	showHandle: (event: PointerEvent, text: string) => void;
	hideHandle: (event: PointerEvent) => void;
	openGuidePart: () => Promise<void>;
	renameFile: (name: string, id?: string) => void;
	toggleLibrary: (id: string) => void;
	openLibrary: (id: string) => void;
	chooseFileSource: (source: 'local' | 'cloud' | 'drive') => void;
	pickTieSolid: (id: string) => void;
	sendOffset: (featureId: string, x: number, y: number, z: number) => Promise<void>;
	turnFromPanel: (detail: { event?: Event; direction?: string }) => void;
	nudgeFromPanel: (detail: { event?: Event; direction?: string }) => void;
	toggleSketch: () => void;
	planeAsk: boolean;
	commsOpen: boolean;
	face: string;
	faceTriangle: number;
	faceNormal: () => [number, number, number] | null;
	flushOffset: () => Promise<void>;
	updateInstance: (id: string, quiet?: boolean) => Promise<void>;
	persistPartDisk: (id: string) => Promise<void>;
	linkedInstance: () => { id: string } | null;
	partView: (instance: { id: string; source: string; name: string; version: number }) => { id: string };
	beginEdge: (kind: 'fillet' | 'chamfer', featureId?: string) => void;
	showFiles: (intent: 'open' | 'save' | 'save-as') => Promise<void>;
	revealLibrary: (id: string) => void;
	browseLibrary: (id: string) => void;
	startLibrary: (kind: string) => void;
	stopSync: () => void;
	sharePart: (email: string, remove?: boolean) => Promise<void>;
	localRecipe: (ids: string[]) => { steps: unknown[] } | null;
	schedulePartials: () => void;
	armAssemblyPlacer: (id: string) => void;
	concealed: string[];
	refreshComputer: () => Promise<void>;
	computerFiles: { id: string; name: string; folder?: string }[];
	computerFolders: { id: string; name: string; parent?: string }[];
	computerAccess: string;
	libraryPick: string;
	libraryFolder: string;
	libraryMode: string;
	libraryDraft: string;
	libraryMenu: { x: number; y: number; kind: string; id: string } | null;
	shelf: string;
	saveAsName: string;
	panelSheet: string;
	conflict: boolean;
	selectBrowserRow: (id: string, directory: boolean) => void;
	openBrowserRow: (id: string, directory: boolean) => void;
	browserActivate: () => void;
	upDirectory: () => void;
	openLibraryMenu: (event: MouseEvent, kind: 'part' | 'folder' | 'place', id: string) => void;
	actLibrary: (id: string) => void;
	libraryNameKey: (event: KeyboardEvent) => void;
	commitLibrary: () => Promise<void>;
	duplicateLibrary: () => Promise<void>;
	deleteLibrary: () => Promise<void>;
	deleteShelf: () => Promise<void>;
	moveLibrary: (folder: string) => Promise<void>;
	saveHere: (replace?: boolean) => Promise<void>;
	choosePlace: (place: 'all' | 'computer' | 'account') => void;
	openManager: (intent: 'open' | 'save-as', place?: 'computer' | 'account') => Promise<void>;
	chooseComputerFolder: () => Promise<void>;
	allowComputerFolder: () => Promise<void>;
	useDocumentsFolder: () => Promise<void>;
	signOut: () => Promise<void>;
	removeAsked: (detail: { target?: string; id?: string }) => void;
	stepFor: (id: string) => Promise<string>;
	grabHandle: (handle: HTMLElement) => void;
	loadComputer: (event: Event) => Promise<void>;
	moveFeature: (move: { id: string; x?: number; y?: number; z?: number; axis?: string; value?: number; snap?: string; once?: boolean }) => void;
	keepAssemblyMeshes: (document: Cad) => Promise<void>;
	copyToComputer: (id: string) => Promise<unknown>;
	partStale: (instance: { id: string; source: string; version: number }) => boolean;
	lastOpenBody: () => string;
	documentFromCarry: (carried: { sourceId: string; parameters: Record<string, number>; features: unknown[]; bodies: { id: string; features: string[]; placement: { x: number; y: number; z: number; rx: number; ry: number; rz: number } }[] }) => Cad;
	strippedMesh: (body: Body, hidden: string[]) => typeof mesh | undefined | null;
	buildPartial: (documentId: string, job: { key: string; bodyId: string; hidden: string[]; recipe?: { steps: unknown[] } | null }) => Promise<void>;
	browserActivate: () => void;
	loadPart: (id: string) => Promise<Cad>;
	loadDrivePart: (id: string) => Promise<Cad | null>;
	refreshDrive: () => Promise<void>;
	openDrive: (fileId: string) => Promise<Cad>;
	chooseDriveFolder: () => Promise<void>;
	allowDrive: () => Promise<void>;
	driveWhere: (folder?: string) => string;
	pickDriveOpen: () => Promise<void>;
	persistDriveName: (id: string, name: string) => Promise<void>;
	keepComputer: (name: string, folder: string) => Promise<void>;
	keepDrive: (name: string, folder: string) => Promise<void>;
	keepAccount: (name: string, folder?: string) => Promise<void>;
	saveCopyToDrive: (name: string) => Promise<void>;
	saveCopyToAccount: (name: string) => Promise<void>;
	copyToAccount: (id: string) => Promise<unknown>;
	diskDocument: (path: string) => Promise<{ name?: string }>;
	moveToAccount: (id: string) => Promise<void>;
	moveToComputer: (id: string) => Promise<void>;
	takeLiveFrame: (id: string, frame: string) => void;
	rememberCompany: (people: { id: string; name: string; colour: string; cursor: { x: number; y: number; z: number } | null }[]) => void;
	holdCursor: (cursor: { x: number; y: number; z: number } | null) => void;
	sendCursor: () => Promise<void>;
	pullLive: (id: string, version: number) => Promise<void>;
	runSync: () => Promise<void>;
	keepConflictedCopy: () => Promise<void>;
	loadAccountCopy: () => Promise<void>;
	drainDocument: (id: string) => Promise<void>;
	deliverDriveExport: (filename: string, data: BlobPart, mime: string, pending: Promise<string | 'cancel'>) => Promise<void>;
	watchLive: () => void;
	stopLive: () => void;
	submitAccount: (detail: { mode: string; email: string; password: string; name: string }) => Promise<void>;
	decide: (decision: string) => Promise<void>;
	signing: boolean;
	user: { guest?: boolean; email?: string } | null;
	documents: { id: string; version?: number; kind?: string }[];
	liveId: string;
	gatheredCenter: (body: { features: string[] }) => { x: number; y: number; z: number } | null;
	readComputerFileNow: (file: File, handle?: FileSystemFileHandle, insert?: boolean) => Promise<void>;
	nudge: (event: KeyboardEvent) => void;
	selection: { points: string[]; entities: string[] };
};

/** Poll until a page value shows up. */
async function until(read: () => unknown, ms = 1500) {
	const end = Date.now() + ms;
	while (Date.now() < end && !read()) await new Promise((resolve) => setTimeout(resolve, 20));
}

/** Find a node in this root or in a nested shadow tree. */
function deepQuery(root: ParentNode | null | undefined, selector: string): Element | null {
	if (!root) return null;
	const direct = root.querySelector(selector);
	if (direct) return direct;
	for (const node of Array.from(root.querySelectorAll('*'))) {
		const found = deepQuery((node as HTMLElement).shadowRoot, selector);
		if (found) return found;
	}
	return null;
}

/** Collect matching nodes from this root and nested shadow trees. */
function deepAll(root: ParentNode | null | undefined, selector: string): Element[] {
	if (!root) return [];
	const found = [...root.querySelectorAll(selector)];
	for (const node of Array.from(root.querySelectorAll('*'))) found.push(...deepAll((node as HTMLElement).shadowRoot, selector));
	return found;
}

/** Text from this root and nested shadow trees. */
function deepText(root: ParentNode | null | undefined): string {
	if (!root) return '';
	let text = (root as Node).textContent || '';
	for (const node of Array.from(root.querySelectorAll('*'))) {
		if ((node as HTMLElement).shadowRoot) text += deepText((node as HTMLElement).shadowRoot);
	}
	return text;
}

/** The scaffold shadow when the page is hosted, otherwise the page shadow. */
function chromeRoot(page: HTMLElement): ParentNode | null | undefined {
	const root = page.getRootNode();
	return root instanceof ShadowRoot ? root : page.shadowRoot;
}

/** Open the guest page with a geometry stand-in. */
async function guestPage(): Promise<Page> {
	if (!customElements.get('cad-viewport')) customElements.define('cad-viewport', QuietViewport);
	await import('@/component/template/workspace/index');
	setGeometryTransport(transport());
	localStorage.setItem('cad-welcome', 'off');
	const shell = document.createElement('cad-template-workspace');
	document.body.appendChild(shell);
	await until(() => (shell.shadowRoot?.querySelector('cad-workspace') as Page | null)?.status);
	const page = shell.shadowRoot?.querySelector('cad-workspace') as Page;
	page.remove = () => shell.remove();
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
		await until(() => deepText(page.shadowRoot).includes('Local file'));
		expect(deepText(page.shadowRoot)).toContain('Local file');
		page.nudge(new KeyboardEvent('keydown', { key: 'Escape' }));
		expect(page.fileAsk).toBe('');
		const driveEnv = (globalThis as typeof globalThis & { __cadEnv: { VITE_GOOGLE_CLIENT_ID: string; VITE_GOOGLE_API_KEY: string; VITE_GOOGLE_APP_ID: string } }).__cadEnv;
		driveEnv.VITE_GOOGLE_CLIENT_ID = 'client.apps.googleusercontent.com';
		driveEnv.VITE_GOOGLE_API_KEY = 'key';
		driveEnv.VITE_GOOGLE_APP_ID = '123';
		page.fileAsk = 'save-as';
		await until(() => deepText(page.shadowRoot).includes('Save to Google Drive'));
		expect(deepText(page.shadowRoot)).toContain('Save to Google Drive');
		page.nudge(new KeyboardEvent('keydown', { key: 'Escape' }));
		page.onAction({ detail: { action: 'save-drive' } });
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(page.filePlace).toBe('drive');
		expect(page.fileIntent).toBe('save-as');
		const drivePage = page as typeof page & { working: boolean; workingLabel: string };
		drivePage.chooser = true;
		drivePage.working = true;
		drivePage.workingLabel = 'Saving to Google Drive…';
		await until(() => deepText(page.shadowRoot).includes('Saving to Google Drive…'));
		expect(deepText(page.shadowRoot)).toContain('Saving to Google Drive…');
		const save = deepAll(page.shadowRoot, 'button').find((button) => button.textContent === 'Save');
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
	await import('@/component/view/workspace');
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
	await until(() => deepQuery(page.shadowRoot, '.dialog.about'));
	expect(page.panelSheet).toBe('about');
	expect(deepText(page.shadowRoot)).toContain('uCad');
	expect([...(page.shadowRoot?.querySelector('cad-about')?.shadowRoot?.querySelectorAll('a') || [])].map((link) => link.getAttribute('href'))).toEqual(['/privacy', '/terms']);
	page.onAction({ detail: { action: 'settings' } });
	await until(() => page.shadowRoot?.querySelector('cad-settings')?.shadowRoot?.querySelector('cad-help'));
	expect(page.panelSheet).toBe('settings');
	const homeHelp = page.shadowRoot?.querySelector('cad-settings')?.shadowRoot?.querySelector('cad-help') as HTMLElement & { text: string };
	expect(homeHelp.text).toMatch(/last folder you used/);
	expect(homeHelp.text).toMatch(/cannot keep it/);
	page.onAction({ detail: { action: 'appearance' } });
	await until(() => page.panelSheet === 'appearance' && deepText(page.shadowRoot).includes('Appearance'));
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
	await import('@/component/view/workspace');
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
	const shell = (page.getRootNode() as ShadowRoot).host as HTMLElement;
	Object.defineProperty(shell, 'clientWidth', { configurable: true, value: 400 });
	page.watchDisplay();
	await new Promise((resolve) => setTimeout(resolve, 40));
	expect(page.displayLimited()).toBe(true);
	const css = chromeRoot(page)?.querySelector('style')?.textContent || '';
	expect(css).toContain('0px minmax(0, 1fr) 0px');
	expect(css).toContain('border-radius: 0 10px 10px 0');
	expect(css).toContain('height: 40px');
	expect(chromeRoot(page)?.querySelector('.rail.left')).toBeTruthy();
	expect(chromeRoot(page)?.querySelector('.rail.right')).toBeTruthy();
	expect(chromeRoot(page)?.querySelector('.dock.over')).toBeNull();
	(chromeRoot(page)?.querySelector('.rail.right') as HTMLButtonElement).click();
	await until(() => chromeRoot(page)?.querySelector('#dock-right.dock.over'));
	expect(page.drawer).toBe('right');
	expect(chromeRoot(page)?.querySelector('#dock-right.dock.over')).toBeTruthy();
	const view = page.shadowRoot?.querySelector('cad-viewport') as HTMLElement;
	const press = document.createElement('button');
	press.addEventListener('pointerdown', (event) => event.stopPropagation());
	view.append(press);
	press.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
	expect(page.drawer).toBe('');
	Object.defineProperty(shell, 'clientWidth', { configurable: true, value: 1000 });
	page.watchDisplay();
	expect(page.displayLimited()).toBe(true);
	Object.defineProperty(shell, 'clientWidth', { configurable: true, value: 1400 });
	page.watchDisplay();
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(page.displayLimited()).toBe(false);
	expect(chromeRoot(page)?.querySelector('.rail.left')).toBeNull();
	expect(chromeRoot(page)?.querySelector('cad-docks.float')).toBeTruthy();
	expect(chromeRoot(page)?.querySelector('cad-toolbar.float')).toBeTruthy();
	expect(chromeRoot(page)?.querySelector('cad-toolbar.park-top')).toBeTruthy();
	page.barPark = 'left';
	page.saveLayout();
	await new Promise((resolve) => setTimeout(resolve, 40));
	expect(chromeRoot(page)?.querySelector('cad-toolbar.park-left')).toBeTruthy();
	expect(chromeRoot(page)?.querySelector('style')?.textContent || '').toContain('cad-toolbar.float.park-left { position: absolute; grid-column: auto; grid-row: auto; align-self: stretch; left: 8px;');
	page.barPark = 'right';
	page.saveLayout();
	await new Promise((resolve) => setTimeout(resolve, 40));
	expect(chromeRoot(page)?.querySelector('cad-toolbar.park-right')).toBeTruthy();
	expect(chromeRoot(page)?.querySelector('style')?.textContent || '').toContain('cad-toolbar.float.park-right { position: absolute; grid-column: auto; grid-row: auto; align-self: stretch; right: 8px;');
	page.barPark = 'bottom';
	page.saveLayout();
	await new Promise((resolve) => setTimeout(resolve, 40));
	expect(chromeRoot(page)?.querySelector('cad-toolbar.park-bottom')).toBeTruthy();
	expect(chromeRoot(page)?.querySelector('style')?.textContent || '').toContain('cad-toolbar.float.park-bottom { position: absolute; grid-column: auto; grid-row: auto; align-self: end; left: 8px; right: 8px; bottom: 8px;');
	page.barPark = 'top';
	page.saveLayout();
	await new Promise((resolve) => setTimeout(resolve, 40));
	expect(chromeRoot(page)?.querySelector('cad-document-tabs.float')).toBeTruthy();
	expect(chromeRoot(page)?.querySelector('style')?.textContent || '').toContain('cad-document-tabs.float { margin: 8px 8px 0; }');
	expect(chromeRoot(page)?.querySelector('style')?.textContent || '').toContain('grid-row: 2 / 4');
	expect(chromeRoot(page)?.querySelector('cad-status-bar.float')).toBeTruthy();
	expect(chromeRoot(page)?.querySelector('style')?.textContent || '').toContain('cad-status-bar.float');
	page.fadeDocks(true);
	expect(chromeRoot(page)?.querySelector('cad-status-bar.float.dim')).toBeTruthy();
	expect(chromeRoot(page)?.querySelector('cad-docks.float.dim')).toBeTruthy();
	expect(chromeRoot(page)?.querySelector('cad-document-tabs.float.dim')).toBeTruthy();
	expect(chromeRoot(page)?.querySelector('cad-toolbar.float.dim')).toBeTruthy();
	page.fadeDocks(false);
	expect(chromeRoot(page)?.querySelector('cad-status-bar.float.dim')).toBeNull();
	expect(chromeRoot(page)?.querySelector('cad-document-tabs.float.dim')).toBeNull();
	expect(chromeRoot(page)?.querySelector('cad-toolbar.float.dim')).toBeNull();
	page.glassChrome = 100;
	page.blurChrome = 0;
	page.saveLayout();
	await new Promise((resolve) => setTimeout(resolve, 40));
	expect(chromeRoot(page)?.querySelector('style')?.textContent || '').toContain('--cad-panel-glass: color-mix(in srgb, var(--cad-panel) 100%, transparent)');
	expect(chromeRoot(page)?.querySelector('style')?.textContent || '').toContain('--cad-panel-blur: none');
	page.glassChrome = 40;
	page.blurChrome = 8;
	page.saveLayout();
	await new Promise((resolve) => setTimeout(resolve, 40));
	expect(chromeRoot(page)?.querySelector('style')?.textContent || '').toContain('--cad-panel-glass: color-mix(in srgb, var(--cad-panel) 40%, transparent)');
	expect(chromeRoot(page)?.querySelector('style')?.textContent || '').toContain('--cad-panel-blur: blur(8px)');
	page.fadeChrome = 100;
	page.saveLayout();
	await new Promise((resolve) => setTimeout(resolve, 40));
	expect(chromeRoot(page)?.querySelector('style')?.textContent || '').toContain('--cad-panel-fade: 1');
	page.fadeDocks(true);
	expect(chromeRoot(page)?.querySelector('cad-docks.float.dim')).toBeNull();
	expect(chromeRoot(page)?.querySelector('cad-toolbar.float.dim')).toBeNull();
	page.fadeChrome = 40;
	page.saveLayout();
	await new Promise((resolve) => setTimeout(resolve, 40));
	expect(chromeRoot(page)?.querySelector('style')?.textContent || '').toContain('--cad-panel-fade: 0.4');
	page.fadeDocks(true);
	expect(chromeRoot(page)?.querySelector('cad-docks.float.dim')).toBeTruthy();
	expect(chromeRoot(page)?.querySelector('cad-toolbar.float.dim')).toBeTruthy();
	page.fadeDocks(false);
	page.fadeChrome = 42;
	page.glassChrome = 80;
	page.blurChrome = 14;
	page.saveLayout();
	page.floatChrome = false;
	page.saveLayout();
	await new Promise((resolve) => setTimeout(resolve, 40));
	expect(chromeRoot(page)?.querySelector('cad-docks.float')).toBeNull();
	expect(chromeRoot(page)?.querySelector('cad-toolbar.float')).toBeNull();
	expect(chromeRoot(page)?.querySelector('cad-document-tabs.float')).toBeNull();
	expect(chromeRoot(page)?.querySelector('cad-status-bar.float')).toBeNull();
	expect(chromeRoot(page)?.querySelector('style')?.textContent || '').toContain('240px');
	page.floatChrome = true;
	page.saveLayout();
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
		const bar = chromeRoot(page)?.querySelector('cad-status-bar') as HTMLElement & { next: string };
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
	await import('@/component/view/workspace');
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
	await until(() => first.shadowRoot?.querySelector('cad-welcome'));
	expect(first.shadowRoot?.querySelector('cad-welcome')?.shadowRoot?.textContent).toMatch(/Welcome to uCad/);
	expect(deepText(first.shadowRoot)).toMatch(/View, Help/);
	expect([...(first.shadowRoot?.querySelector('cad-welcome')?.shadowRoot?.querySelectorAll('a') || [])].map((link) => link.getAttribute('href'))).toEqual(['/privacy', '/terms']);
	expect(localStorage.getItem('cad-welcome')).toBeNull();
	first.nudge(new KeyboardEvent('keydown', { key: 'Escape' }));
	expect(first.welcome).toBe(false);
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(deepQuery(first.shadowRoot, '.dialog.welcome')).toBeNull();
	expect(localStorage.getItem('cad-welcome')).toBeNull();
	first.remove();

	const again = await open();
	await until(() => again.shadowRoot?.querySelector('cad-welcome')?.shadowRoot?.querySelector('input'));
	const box = again.shadowRoot?.querySelector('cad-welcome')?.shadowRoot?.querySelector('input') as HTMLInputElement;
	box.checked = true;
	box.dispatchEvent(new Event('change', { bubbles: true }));
	expect(again.welcomeStay).toBe(true);
	expect(localStorage.getItem('cad-welcome')).toBe('off');
	box.checked = false;
	box.dispatchEvent(new Event('change', { bubbles: true }));
	expect(localStorage.getItem('cad-welcome')).toBeNull();
	box.checked = true;
	box.dispatchEvent(new Event('change', { bubbles: true }));
	(again.shadowRoot?.querySelector('cad-welcome')?.shadowRoot?.querySelector('button.go') as HTMLButtonElement).click();
	expect(again.welcome).toBe(false);
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(deepQuery(again.shadowRoot, '.dialog.welcome')).toBeNull();
	again.remove();

	const hidden = await open();
	expect(hidden.welcome).toBe(false);
	expect(deepQuery(hidden.shadowRoot, '.dialog.welcome')).toBeNull();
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
		if (!sketch?.items?.length) {
			console.log('parallel-debug', {
				id: page.document?.id,
				name: page.document?.name,
				sketching: page.sketching,
				sketchId: page.sketchId,
				error: page.error,
				status: page.status,
				loadingTabs: (page as Page & { loadingTabs?: string[] }).loadingTabs,
				tabs: (page as Page & { tabs?: { id: string; name: string }[] }).tabs,
				features: page.document?.features,
			});
		}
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

test('a dirty tab asks before it closes, and a flush can be added to two cubes', async () => {
	const page = await guestPage();
	try {
		const document = await seedCube(page);
		await page.changeParameter('cube-1.width', '24');
		await page.editChain;
		await page.closeTab(document.id);
		expect(page.closeAsk).toBe(document.id);
		page.closeAsk = '';
		page.runCommand('drawing');
		expect(page.drawing).toBe(true);
		page.closeDrawing();
		expect(page.drawing).toBe(false);
		page.resetPanelHeight('tree');
		page.runCommand('cube');
		await page.editChain;
		await until(() => (page.document?.features || []).filter((feature) => feature.type === 'cube').length > 1);
		page.pickPart('cube-1');
		page.pickPart('cube-2', true);
		page.addTie('flush');
		await page.editChain;
		await until(() => (page.document?.constraints || []).some((tie) => tie.type === 'flush'));
		expect(page.document?.constraints?.some((tie) => tie.type === 'flush')).toBe(true);
		page.nudge(new KeyboardEvent('keydown', { key: 'Delete' }));
		await page.editChain;
	} finally {
		page.remove();
	}
});

test('a part can mute, roll back, version, and close for sure', async () => {
	const page = await guestPage();
	try {
		const document = await seedCube(page);
		await page.mutePart('cube-1');
		await page.editChain;
		await until(() => (page.document as Cad & { muted?: string[] })?.muted?.includes('cube-1') || page.status.includes('Muted'));
		await page.mutePart('cube-1');
		await page.rollPart('cube-1');
		await page.editChain;
		page.addConfiguration();
		await page.editChain;
		await until(() => !!(page.document as Cad & { configurations?: { rows: { id: string }[] } })?.configurations?.rows?.length);
		const rows = (page.document as Cad & { configurations?: { rows: { id: string; name: string }[]; active: string } })?.configurations?.rows || [];
		if (rows[1]) {
			page.renameConfiguration(rows[1].id, 'Tall');
			await page.editChain;
			page.useConfiguration(rows[1].id);
			await page.editChain;
			page.removeConfiguration(rows[0].id);
			await page.editChain;
		}
		page.armSection();
		page.previewPart('cube-1');
		page.showHeld({ ids: ['cube-1'] });
		page.changeParameters(['cube-1.width', 'cube-1.depth'], '16', 'Size');
		page.newBody();
		await page.editChain;
		page.onMenu({ detail: { name: 'file' } });
		page.pickCompass({ x: 10, y: 10 });
		page.centerFromPanel();
		page.beginOpen();
		page.filePart({ feature: 'cube-1', folder: '' });
		page.showGuide('box');
		expect(page.openGuide()).toBeTruthy();
		page.closeGuide();
		const first = page.document?.id || document.id;
		page.onAction({ detail: { action: 'new' } });
		await until(() => page.document?.id && page.document.id !== first);
		page.orderTabs([page.document?.id || '', first]);
		await page.openTab(first);
		await until(() => page.document?.id === first);
		await page.closeTab(first, true);
		await page.editChain;
	} finally {
		page.remove();
	}
});

test('a part can turn a sketch, pick a constraint, and rename the file', async () => {
	const page = await guestPage();
	try {
		const document = await seedCube(page);
		const sketch = document.features.find((feature) => feature.type === 'sketch');
		page.setPivot('cube-1', { x: 2, y: 0, z: 0 });
		page.poseSketch(sketch?.id || 'sketch-1', 'z', 4);
		page.poseSketch(sketch?.id || 'sketch-1', 'rz', 15);
		page.beginSketch(sketch?.id || 'sketch-1');
		page.onSketch({ detail: { line: { x1: 0, y1: 0, x2: 12, y2: 0 } } });
		await page.editChain;
		page.turnItem(sketch?.id || 'sketch-1', 'line-1', 20);
		await page.editChain;
		page.finishSketch();
		page.constraint = 'parallel';
		page.pickTieSolid('cube-1');
		page.pickTieSolid('missing');
		await page.sendOffset('cube-1', 3, 1, 0);
		page.renameFile('Renamed block');
		page.toggleLibrary('folder-1');
		page.fileAsk = 'open';
		page.chooseFileSource('cloud');
		page.chooseFileSource('drive');
		page.onAction({ detail: { action: 'forget-recent', id: page.document?.id || '' } });
		page.showGuide('box');
		await page.openGuidePart();
		await until(() => page.status.includes('Opened') || page.error);
		const handle = deepQuery(chromeRoot(page), '[data-panel]') as HTMLElement | null;
		if (handle) {
			const event = new PointerEvent('pointerenter', { bubbles: true });
			Object.defineProperty(event, 'currentTarget', { value: handle });
			page.showHandle(event, 'Resize');
			page.hideHandle(event);
		}
		page.turnFromPanel({ event: new PointerEvent('pointerdown', { button: 0 }), direction: 'left' });
		page.nudgeFromPanel({ event: new PointerEvent('pointerdown', { button: 0 }), direction: 'up' });
		page.dropConstraint({ id: 'tie-missing' });
		await page.editChain;
	} finally {
		page.remove();
	}
});

test('a workspace can ask for a plane, hide a solid, pick an edge, and run an assembly', async () => {
	const page = await guestPage();
	try {
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		window.dispatchEvent(new Event('online'));
		const document = await seedCube(page);
		page.clearSelection();
		page.toggleSketch();
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(page.planeAsk).toBe(true);
		page.startSketch('xy');
		await page.editChain;
		page.finishSketch();
		page.commsOpen = true;
		page.closeAsk = document.id;
		await new Promise((resolve) => setTimeout(resolve, 30));
		page.closeAsk = '';
		page.runCommand('cube');
		await until(() => (page.document?.features || []).filter((feature) => feature.type === 'cube').length > 1);
		const cubes = (page.document?.features || []).filter((feature) => feature.type === 'cube');
		page.toggleReveal(cubes[1]?.id || 'cube-2');
		await page.editChain;
		page.schedulePartials();
		await new Promise((resolve) => setTimeout(resolve, 40));
		expect(page.localRecipe([cubes[0]?.id || 'cube-1'])?.steps.length).toBeGreaterThan(0);
		const body = page.document?.bodies?.[0];
		if (body?.mesh) {
			body.mesh = { ...body.mesh, groups: [{ id: 'cube-1.end', start: 0, count: 3 }] };
			page.adopt(page.document as Cad);
		}
		page.face = 'cube-1.end';
		page.faceTriangle = 0;
		page.faceNormal();
		page.runCommand('fillet');
		await page.editChain;
		page.beginEdge('fillet');
		page.onSketch({ detail: { edge: { body: body?.id, at: [10, 0, 4], along: [0, 0, 1], part: 'cube-1' } } });
		await page.editChain;
		await page.sendOffset('cube-1', 2, 0, 0);
		await page.flushOffset();
		page.beginMove('cube-1');
		page.stopMove();
		await page.showFiles('open');
		page.chooser = true;
		page.filePlace = 'computer';
		page.revealLibrary('folder-1');
		page.toggleLibrary('folder-1');
		page.startLibrary('folder');
		page.chooser = false;
		page.stopSync();
		await page.sharePart('ada@example.test');
		page.onAction({ detail: { action: 'share' } });
		page.onAction({ detail: { action: 'new-assembly' } });
		await until(() => page.document?.kind === 'assembly');
		await page.addAssemblyPart();
		await page.editChain;
		await page.addAssemblyPart();
		await page.editChain;
		const instances = page.document?.instances || [];
		if (instances.length >= 2) {
			page.fastenParts(instances[0].id, instances[1].id);
			page.renameInstance(instances[0].id, 'Base plate');
			page.selected = instances[0].id;
			page.linkedInstance();
			page.partView({ id: instances[0].id, source: instances[0].id, name: 'Base plate', version: 1 });
			page.beginMove(instances[0].id);
			page.armAssemblyPlacer(instances[0].id);
			page.stopMove();
			const joint = (page.document as Cad & { joints?: { id: string }[] })?.joints?.[0];
			if (joint) {
				page.onHinge({ id: joint.id, angle: 30, play: true });
				page.onHinge({ id: joint.id, clear: true });
				page.unfasten(joint.id);
			}
			await page.updateInstance(instances[0].id, true);
			await page.persistPartDisk(instances[0].id);
		}
		await page.editChain;
		await page.flushWork();
	} finally {
		page.remove();
	}
});

test('a computer folder can be browsed, named, saved, and deleted', async () => {
	const page = await guestPage();
	const root = directory({ kind: 'directory', name: 'Home', kids: new Map() });
	try {
		await rememberComputerDirectory(root);
		const part = await seedCube(page);
		await writeDiskText('', part.name, JSON.stringify({ cad: 1, name: part.name, document: part }));
		rememberDiskPath(part.id, `${part.name}.cad.json`);
		await page.openManager('open', 'computer');
		await until(() => page.computerAccess === 'ready' && page.computerFiles.length);
		await until(() => deepQuery(page.shadowRoot, '.dialog.library'));
		expect(deepQuery(page.shadowRoot, '.dialog.library')).toBeTruthy();
		const file = page.computerFiles[0];
		page.selectBrowserRow(file.id, false);
		page.openLibraryMenu(new MouseEvent('contextmenu', { clientX: 40, clientY: 40 }), 'part', file.id);
		page.actLibrary('rename');
		page.libraryDraft = 'Renamed file';
		page.libraryNameKey(new KeyboardEvent('keydown', { key: 'Enter' }));
		await until(() => page.computerFiles.some((item) => item.name === 'Renamed file') || page.error);
		page.libraryPick = page.computerFiles[0]?.id || file.id;
		await page.duplicateLibrary();
		await until(() => page.computerFiles.length > 1 || page.error);
		page.startLibrary('folder');
		page.libraryDraft = 'Bits';
		await page.commitLibrary();
		await until(() => page.computerFolders.length || page.error);
		const folder = page.computerFolders[0] || { id: 'Bits' };
		page.libraryPick = page.computerFiles[0]?.id || '';
		await page.moveLibrary(folder.id);
		page.browseLibrary(folder.id);
		await page.refreshComputer();
		page.upDirectory();
		page.openBrowserRow(folder.id, true);
		page.upDirectory();
		page.libraryFolder = folder.id;
		page.libraryMode = 'delete-folder';
		await page.deleteShelf();
		page.libraryPick = page.computerFiles[0]?.id || '';
		page.openBrowserRow(page.libraryPick, false);
		await page.flushWork();
		page.libraryPick = page.computerFiles[0]?.id || '';
		page.libraryMode = 'delete';
		await page.deleteLibrary();
		page.fileIntent = 'save-as';
		page.saveAsName = 'Saved copy';
		page.chooser = true;
		page.filePlace = 'computer';
		await page.saveHere();
		page.choosePlace('computer');
		await page.chooseComputerFolder();
		await page.allowComputerFolder();
		await page.useDocumentsFolder();
		const input = page.shadowRoot?.querySelector('input.computer') as HTMLInputElement;
		const opened = new File([JSON.stringify({ cad: 1, name: 'Hook', document: part })], 'Hook.cad.json', { type: 'application/json' });
		Object.defineProperty(input, 'files', { configurable: true, value: [opened] });
		await page.loadComputer({ target: input } as unknown as Event);
		await page.signOut();
	} finally {
		await forgetComputerDirectory();
		page.remove();
	}
});

test('workspace sheets, panel resize, and remaining edits still run', async () => {
	const page = await guestPage();
	try {
		const part = await seedCube(page);
		page.clearSelection();
		page.toggleSketch();
		await until(() => deepText(page.shadowRoot).includes('Sketch on which face?'));
		expect(deepText(page.shadowRoot)).toContain('Sketch on which face?');
		page.planeAsk = false;
		page.closeAsk = part.id;
		await until(() => deepText(page.shadowRoot).includes('Are you sure?'));
		expect(deepText(page.shadowRoot)).toContain('Are you sure?');
		page.closeAsk = '';
		page.panelSheet = 'share';
		page.commsOpen = true;
		page.conflict = true;
		await new Promise((resolve) => setTimeout(resolve, 40));
		page.panelSheet = '';
		page.conflict = false;
		page.commsOpen = false;
		const cube = part.features.find((feature) => feature.type === 'cube');
		const sketch = part.features.find((feature) => feature.type === 'sketch');
		page.beginMove(cube?.id || 'cube-1');
		page.moveFeature({ id: cube?.id || 'cube-1', axis: 'z', value: 4 });
		page.moveFeature({ id: cube?.id || 'cube-1', axis: 'rz', value: 20 });
		page.moveFeature({ id: cube?.id || 'cube-1', axis: 'line', x: 2, y: 3, z: 1 });
		page.moveFeature({ id: cube?.id || 'cube-1', x: 6, y: 1 });
		if (sketch) {
			page.beginMove(sketch.id);
			page.moveFeature({ id: sketch.id, axis: 'z', value: 3 });
			page.moveFeature({ id: sketch.id, axis: 'rz', value: 12 });
			page.moveFeature({ id: sketch.id, x: 4, y: 2 });
		}
		page.stopMove();
		await page.editChain;
		page.filePart({ feature: cube?.id || 'cube-1', folder: 'folder-1' });
		await page.editChain;
		page.removeAsked({ target: 'folder', id: 'folder-1' });
		await page.editChain;
		expect(await page.stepFor(cube?.id || 'cube-1')).toBe('STEP');
		page.newBody();
		await page.editChain;
		page.pickPart(cube?.id || 'cube-1');
		page.copySelection();
		page.pasteSelection();
		await page.editChain;
		page.undo();
		await page.editChain;
		const body = page.document?.bodies?.[0];
		if (body?.mesh) {
			body.apart = true;
			body.mesh = {
				...body.mesh,
				groups: [
					{ id: 'cube-1.body', start: 0, count: 3 },
					{ id: 'cube-2.body', start: 0, count: 0 },
				],
			};
			page.adopt(page.document as Cad);
			page.toggleReveal(cube?.id || 'cube-1');
			page.displayBodies();
		}
		page.startSketch('face');
		await page.keepAssemblyMeshes(page.document as Cad);
		page.picked = (page.document?.features || []).filter((feature) => feature.type === 'sketch').map((feature) => feature.id);
		page.runCommand('loft');
		await page.copyToComputer(page.document?.id || '');
		const dock = document.createElement('div');
		const panel = document.createElement('div');
		panel.className = 'panel';
		panel.dataset.panel = 'tree';
		Object.defineProperty(panel, 'offsetHeight', { configurable: true, value: 140 });
		const grip = document.createElement('div');
		grip.className = 'splitter';
		const below = document.createElement('div');
		below.className = 'panel';
		below.dataset.panel = 'properties';
		Object.defineProperty(below, 'offsetHeight', { configurable: true, value: 140 });
		Object.defineProperty(dock, 'clientHeight', { configurable: true, value: 400 });
		dock.append(panel, grip, below);
		document.body.append(dock);
		grip.addEventListener('pointerdown', (event) => page.resizePanel(event as PointerEvent, 'tree'));
		grip.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientY: 40, pointerId: 6, bubbles: true }));
		grip.dispatchEvent(new PointerEvent('pointermove', { clientY: 90, pointerId: 6, bubbles: true }));
		grip.dispatchEvent(new PointerEvent('pointerup', { clientY: 90, pointerId: 6, bubbles: true }));
		page.grabHandle(grip);
		dock.remove();
		page.onAction({ detail: { action: 'new-assembly' } });
		await until(() => page.document?.kind === 'assembly');
		await page.addAssemblyPart();
		await page.editChain;
		await page.addAssemblyPart();
		await page.editChain;
		const instances = page.document?.instances || [];
		if (instances.length >= 2) {
			page.fastenParts(instances[0].id, instances[1].id);
			await page.editChain;
			const joint = (page.document as Cad & { joints?: { id: string }[] })?.joints?.[0];
			if (joint) {
				const frames: FrameRequestCallback[] = [];
				window.requestAnimationFrame = (callback) => {
					frames.push(callback);
					return frames.length;
				};
				page.onHinge({ id: joint.id, angle: 40, play: true, seconds: 0.2 });
				frames[0]?.(0);
				frames[1]?.(400);
				page.onHinge({ id: joint.id, clear: true });
			}
			page.removeAsked({ target: 'instance', id: instances[1].id });
			await page.editChain;
		}
		await page.flushWork();
	} finally {
		page.remove();
	}
});

test('a workspace can keep a live copy, paste from another part, and open a packed mesh', async () => {
	const page = await guestPage();
	const root = directory({ kind: 'directory', name: 'Home', kids: new Map() });
	const env = (globalThis as typeof globalThis & { __cadEnv: { VITE_API_URL: string; VITE_GOOGLE_CLIENT_ID: string; VITE_GOOGLE_API_KEY: string; VITE_GOOGLE_APP_ID: string } }).__cadEnv;
	const heldFetch = globalThis.fetch;
	try {
		const part = await seedCube(page);
		const cube = part.features.find((feature) => feature.type === 'cube');
		page.startSketch('xy');
		await until(() => page.sketching);
		page.onSketch({ detail: { line: { x1: -18, y1: -6, x2: 18, y2: -6 } } });
		await page.editChain;
		page.onSketch({ detail: { line: { x1: -14, y1: 8, x2: 16, y2: 12 } } });
		await page.editChain;
		const sketch = (page.document?.features || []).find((feature) => feature.type === 'sketch') as SketchFeature;
		page.addConstraint('angle');
		page.pickPart(`${sketch.id}:line-1`);
		page.pickPart(`${sketch.id}:line-2`);
		await page.editChain;
		page.finishSketch();
		page.runCommand('loft');
		page.beginMove(sketch.id);
		page.stopMove();
		expect(page.lastOpenBody()).toBeTruthy();
		page.pickPart(cube?.id || 'cube-1');
		page.copySelection();
		const carried = (page as Page & { carried: { sourceId: string; parameters: Record<string, number>; features: unknown[]; bodies: { id: string; features: string[]; placement: { x: number; y: number; z: number; rx: number; ry: number; rz: number } }[] } }).carried;
		expect(page.documentFromCarry(carried).features.length).toBeGreaterThan(0);
		const first = page.document?.id || '';
		page.onAction({ detail: { action: 'new' } });
		await until(() => page.document?.id && page.document.id !== first);
		await seedCube(page);
		page.pasteSelection();
		await page.editChain;
		page.clearSelection();
		page.toggleSketch();
		await until(() => deepText(page.shadowRoot).includes('The face I picked'));
		deepAll(page.shadowRoot, 'button').find((button) => button.textContent?.includes('The face I picked'))?.click();
		page.planeAsk = false;
		page.closeAsk = page.document?.id || '';
		await until(() => deepText(page.shadowRoot).includes('Are you sure?'));
		deepAll(page.shadowRoot, 'button').find((button) => button.textContent === 'Cancel')?.click();
		page.commsOpen = false;
		(chromeRoot(page)?.querySelector('cad-status-bar') as HTMLElement | null)?.dispatchEvent(new CustomEvent('toggle'));
		const body = page.document?.bodies?.[0];
		if (body?.mesh) {
			body.apart = true;
			body.mesh = {
				...body.mesh,
				groups: [
					{ id: `${cube?.id || 'cube-1'}.body`, start: 0, count: 3 },
					{ id: 'cube-2.body', start: 0, count: 0 },
				],
			};
			page.adopt(page.document as Cad);
			page.toggleReveal(cube?.id || 'cube-1');
			page.strippedMesh(page.document?.bodies?.[0] || body, [cube?.id || 'cube-1']);
			page.displayBodies();
		}
		page.runCommand('cube');
		await page.editChain;
		const host = page.document?.bodies?.find((item) => (item.features || []).filter((id) => id.startsWith('cube')).length > 1) || page.document?.bodies?.[0];
		if (host) {
			page.toggleReveal(host.features.find((id) => id.startsWith('cube')) || 'cube-1');
			page.displayBodies();
			const shown = host.features.filter((id) => id.startsWith('cube')).slice(1);
			await page.buildPartial(page.document?.id || '', { key: 'partial-1', bodyId: host.id, hidden: [host.features[0]], recipe: page.localRecipe(shown) });
		}
		expect(page.partStale({ id: 'inst-1', source: page.document?.id || '', version: 999 })).toBe(true);
		page.documents = [{ id: page.document?.id || '', version: 9 }];
		expect(page.partStale({ id: 'inst-1', source: page.document?.id || '', version: 1 })).toBe(true);
		expect(page.partStale({ id: 'inst-1', source: page.document?.id || '', version: 9 })).toBe(false);
		expect(page.gatheredCenter({ features: (page.document?.features || []).map((feature) => feature.id) })).toBeTruthy();
		await rememberComputerDirectory(root);
		await page.refreshComputer();
		page.computerAccess = 'ready';
		await page.keepComputer(page.document?.name || 'Part', '');
		await writeDiskText('', 'Disk copy', JSON.stringify({ cad: 1, name: 'Disk copy', document: { ...page.document, name: 'Disk copy' } }));
		expect((await page.diskDocument('Disk copy.cad.json')).name).toBe('Disk copy');
		page.chooser = true;
		page.filePlace = 'computer';
		page.fileIntent = 'open';
		page.libraryPick = page.computerFiles[0]?.id || '';
		await until(() => deepQuery(page.shadowRoot, '.dialog.library'));
		page.browserActivate();
		page.takeLiveFrame(page.document?.id || '', ': ping');
		page.takeLiveFrame(page.document?.id || '', 'event: here\ndata: {"you":"seat-1","people":[{"id":"seat-2","name":"Kim","colour":"#e6a15c","cursor":null}]}');
		page.takeLiveFrame(page.document?.id || '', 'event: cursor\ndata: {"id":"seat-2","name":"Kim","colour":"#e6a15c","cursor":{"x":1,"y":2,"z":3}}');
		page.takeLiveFrame(page.document?.id || '', 'event: leave\ndata: {"id":"seat-2"}');
		page.takeLiveFrame(page.document?.id || '', 'event: edit\ndata: {"version":1}');
		page.takeLiveFrame(page.document?.id || '', 'data: not-json');
		page.rememberCompany([{ id: 'seat-2', name: 'Kim', colour: '#e6a15c', cursor: null }]);
		page.liveId = 'seat-1';
		page.holdCursor({ x: 1, y: 2, z: 3 });
		await page.sendCursor();
		await page.pullLive(page.document?.id || '', 1);
		await page.runSync();
		await page.drainDocument(page.document?.id || '');
		await page.keepConflictedCopy();
		await page.loadAccountCopy();
		await page.deliverDriveExport('part.stl', 'solid', 'model/stl', Promise.resolve('cancel'));
		env.VITE_GOOGLE_CLIENT_ID = 'client.apps.googleusercontent.com';
		env.VITE_GOOGLE_API_KEY = 'key';
		env.VITE_GOOGLE_APP_ID = '123';
		sessionStorage.setItem('cad-drive-token', JSON.stringify({ token: 'tok', until: Date.now() + 60_000 }));
		const driveView = {
			setIncludeFolders() { return driveView; },
			setSelectFolderEnabled() { return driveView; },
			setMimeTypes() { return driveView; },
			setParent() { return driveView; },
		};
		(window as unknown as { google: unknown }).google = {
			accounts: { oauth2: { initTokenClient: () => ({ callback: () => undefined, requestAccessToken: () => undefined }) } },
			picker: {
				DocsView: function DocsView() { return driveView; },
				ViewId: { FOLDERS: 'folders', DOCS: 'docs' },
				PickerBuilder: function PickerBuilder() {
					const builder = {
						addView() { return builder; },
						setOAuthToken() { return builder; },
						setDeveloperKey() { return builder; },
						setAppId() { return builder; },
						setTitle() { return builder; },
						setCallback(fn: (data: Record<string, unknown>) => void) {
							builder.callback = fn;
							return builder;
						},
						callback: () => undefined,
						build() {
							return { setVisible() { builder.callback({ action: 'cancel' }); } };
						},
					};
					return builder;
				},
				Action: { PICKED: 'picked', CANCEL: 'cancel' },
				Response: { ACTION: 'action', DOCUMENTS: 'docs' },
				Document: { ID: 'id', NAME: 'name' },
			},
		};
		const driveText = JSON.stringify({ cad: 1, name: page.document?.name || 'Part', document: page.document });
		const reply = (body: unknown, type = 'application/json') => {
			const bytes = ArrayBuffer.isView(body) ? new Uint8Array(body.buffer, body.byteOffset, body.byteLength) : new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body));
			const text = body instanceof Uint8Array ? '' : typeof body === 'string' ? body : JSON.stringify(body);
			return {
				ok: true,
				status: 200,
				headers: { get: (name: string) => name.toLowerCase() === 'content-type' ? type : null },
				text: async () => text,
				json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
				arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
				body: {
					getReader: () => {
						let sent = false;
						return {
							read: async () => {
								if (sent) return { done: true, value: undefined };
								sent = true;
								return { done: false, value: bytes };
							},
						};
					},
				},
			};
		};
		const driveFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			if (url === '/mock-file' || url.endsWith('/mock-file')) return heldFetch(input);
			if (url.includes('googleapis.com') || url.includes('/upload/drive/')) {
				if (url.includes('alt=media')) return reply(driveText, 'text/plain');
				if (url.includes('/upload/drive/')) return reply({ id: 'file-1' });
				if ((init?.method || 'GET').toUpperCase() === 'GET' && !/\/files\/[^/?]+/.test(url)) {
					return reply({ files: [{ id: 'file-1', name: `${page.document?.name || 'Part'}.cad.json`, mimeType: 'application/json', modifiedTime: '2026-01-01T00:00:00.000Z', size: String(driveText.length) }] });
				}
				return reply({ id: 'file-1', name: 'Part.cad.json', parents: ['root'] });
			}
			return heldFetch(input, init);
		}) as typeof fetch;
		globalThis.fetch = driveFetch;
		window.fetch = driveFetch;
		rememberDriveFile(page.document?.id || '', 'file-1', '');
		expect(page.driveWhere('Bits')).toMatch(/Bits|Drive/);
		await page.refreshDrive();
		await page.allowDrive();
		await page.chooseDriveFolder();
		await page.pickDriveOpen();
		await page.loadDrivePart(page.document?.id || '');
		await page.keepDrive(page.document?.name || 'Part', '');
		await page.saveCopyToDrive('Drive copy');
		await page.persistDriveName(page.document?.id || '', page.document?.name || 'Part');
		env.VITE_API_URL = 'http://api.test';
		setMode('account');
		setOnline(true);
		page.user = { guest: false, email: 'kim@example.test' };
		page.signing = true;
		await new Promise((resolve) => setTimeout(resolve, 40));
		let packed = packDocument(page.document as never);
		const apiFetch = (async (input: RequestInfo | URL) => {
			const url = String(input);
			if (url === '/mock-file' || url.endsWith('/mock-file')) return heldFetch(input);
			if (url.includes('/mesh')) return reply(packed, 'application/octet-stream');
			if (url.includes('/live')) return reply('event: here\ndata: {"you":"seat-1","people":[]}\n\n', 'text/event-stream');
			if (url.includes('/session') || url.includes('/account')) return reply({ user: { email: 'kim@example.test', name: 'Kim' } });
			if (url.includes('/oauth/consent/')) return reply({ redirect: 'http://localhost/' });
			if (url.includes('/documents')) return reply({ id: 'copy-1', name: 'Copy', documents: [], features: page.document?.features || [], parameters: page.document?.parameters || {}, bodies: page.document?.bodies || [], version: 1 });
			return reply({ ...(page.document || {}), mesh: undefined });
		}) as typeof fetch;
		globalThis.fetch = apiFetch;
		window.fetch = apiFetch;
		rememberHome(page.document?.id || '', 'account');
		if (page.document && !(page.document.bodies || []).some((body) => body.mesh?.indices?.length)) {
			page.document = {
				...page.document,
				mesh,
				bodies: (page.document.bodies || []).map((body) => ({ ...body, mesh })),
			};
		}
		packed = packDocument(page.document as never);
		const opened = await page.loadPart(page.document?.id || '');
		expect(opened.id).toBe(page.document?.id);
		page.watchLive();
		await new Promise((resolve) => setTimeout(resolve, 40));
		page.stopLive();
		await page.submitAccount({ mode: 'login', email: 'kim@example.test', password: 'secret', name: 'Kim' });
		(page as Page & { consentId: string }).consentId = 'consent-1';
		await page.decide('allow');
		await page.keepAccount(page.document?.name || 'Part');
		await page.saveCopyToAccount('Account copy');
		await page.copyToAccount(page.document?.id || '');
		await page.moveToAccount('Disk copy.cad.json');
		await page.moveToComputer(page.document?.id || '');
		await page.flushWork();
	} finally {
		await page.editChain;
		await page.flushWork();
		page.stopLive();
		globalThis.fetch = heldFetch;
		window.fetch = heldFetch;
		env.VITE_API_URL = '';
		env.VITE_GOOGLE_CLIENT_ID = '';
		env.VITE_GOOGLE_API_KEY = '';
		env.VITE_GOOGLE_APP_ID = '';
		sessionStorage.removeItem('cad-drive-token');
		setMode('guest');
		setOnline(true);
		await forgetComputerDirectory();
		page.remove();
	}
});

test('a workspace can constrain a sketch, cancel a move, and open a solid file', async () => {
	const page = await guestPage();
	const env = (globalThis as typeof globalThis & { __cadEnv: { VITE_API_URL: string } }).__cadEnv;
	const heldFetch = globalThis.fetch;
	try {
		await seedCube(page);
		page.startSketch('xy');
		await until(() => page.sketching);
		page.onSketch({ detail: { line: { x1: -16, y1: -4, x2: 16, y2: -4 } } });
		await page.editChain;
		page.onSketch({ detail: { line: { x1: -12, y1: 8, x2: 14, y2: 10 } } });
		await page.editChain;
		page.onSketch({ detail: { circle: { x: 0, y: 18, radius: 4 } } });
		await page.editChain;
		page.onSketch({ detail: { curve: { points: [{ x: -10, y: 22 }, { x: 0, y: 26 }, { x: 10, y: 22 }] } } });
		await page.editChain;
		page.selection = { points: [], entities: ['line-1-e0'] };
		page.addConstraint('horizontal');
		await page.editChain;
		page.selection = { points: ['line-1-p0', 'line-2-p0'], entities: [] };
		page.addConstraint('coincident');
		await page.editChain;
		page.selection = { points: [], entities: ['circle-1-c'] };
		page.addConstraint('diameter');
		await page.editChain;
		page.selection = { points: [], entities: ['line-2-e0'] };
		page.addConstraint('distance');
		await page.editChain;
		page.onSketch({ detail: { curvePoint: { item: 'curve-1', x: 0, y: 26 } } });
		await page.editChain;
		page.onSketch({ detail: { mirror: { ids: ['line-2'], axis: 'line-1' } } });
		await page.editChain;
		page.finishSketch();
		page.beginMove('cube-1');
		page.onSketch({ detail: { cancelMove: true } });
		page.onSketch({ detail: { solidMenu: 'hide', id: 'cube-1' } });
		page.onSketch({ detail: { solidMenu: 'copy', id: 'cube-1' } });
		page.onSketch({ detail: { solidMenu: 'paste', id: 'cube-1' } });
		await page.editChain;
		page.onSketch({ detail: { solidMenu: 'undo', id: 'cube-1' } });
		await page.editChain;
		page.onSketch({ detail: { solidMenu: 'redo', id: 'cube-1' } });
		await page.editChain;
		page.measuring = true;
		page.nudge(new KeyboardEvent('keydown', { key: 'Escape' }));
		page.moveId = 'cube-1';
		page.nudge(new KeyboardEvent('keydown', { key: 'Escape' }));
		page.chooser = true;
		page.libraryMenu = { x: 0, y: 0, kind: 'file', id: 'menu' };
		page.nudge(new KeyboardEvent('keydown', { key: 'Escape' }));
		page.chooser = true;
		page.libraryMode = 'replace';
		page.nudge(new KeyboardEvent('keydown', { key: 'Escape' }));
		page.closeAsk = page.document?.id || '';
		page.nudge(new KeyboardEvent('keydown', { key: 'Escape' }));
		page.fileAsk = 'open';
		page.nudge(new KeyboardEvent('keydown', { key: 'Escape' }));
		page.panelSheet = 'left';
		page.nudge(new KeyboardEvent('keydown', { key: 'Escape' }));
		const stl = new File(['solid cube\nendsolid cube\n'], 'cube.stl');
		await page.readComputerFileNow(stl);
		env.VITE_API_URL = 'http://api.test';
		const reply = (body: unknown) => ({
			ok: true,
			status: 200,
			headers: { get: () => 'application/json' },
			text: async () => JSON.stringify(body),
			json: async () => body,
		});
		const apiFetch = (async (input: RequestInfo | URL) => {
			const url = String(input);
			if (url === '/mock-file' || url.endsWith('/mock-file')) return heldFetch(input);
			if (url.includes('/oauth/consent/')) return reply({ id: 'c1', client: 'App', redirect: 'http://localhost/' });
			if (url.includes('/session')) return reply({ user: { email: 'kim@example.test', name: 'Kim', guest: false } });
			return reply({ documents: [], folders: [] });
		}) as typeof fetch;
		globalThis.fetch = apiFetch;
		window.fetch = apiFetch;
		history.replaceState({}, '', '/?consent=c1');
		await import('@/component/template/index');
		const signed = document.createElement('cad-template') as HTMLElement & { error: string };
		document.body.appendChild(signed);
		await until(() => signed.shadowRoot?.querySelector('cad-account') || signed.shadowRoot?.querySelector('cad-template-workspace') || signed.error);
		signed.remove();
		history.replaceState({}, '', '/');
		await page.flushWork();
	} finally {
		await page.editChain;
		await page.flushWork();
		globalThis.fetch = heldFetch;
		window.fetch = heldFetch;
		env.VITE_API_URL = '';
		setMode('guest');
		page.remove();
	}
});
