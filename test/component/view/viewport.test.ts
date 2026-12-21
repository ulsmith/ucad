/** @jest-environment jsdom */
import { expect, jest, test } from '@jest/globals';

jest.unstable_mockModule('three', async () => {
	const THREE = jest.requireActual('three') as typeof import('three');
	return { ...THREE, WebGLRenderer: QuietRenderer, WebGLRenderTarget: QuietTarget };
});

class QuietTarget {
	width: number;
	height: number;
	texture = {};

	constructor(width: number, height: number) {
		this.width = width;
		this.height = height;
	}

	/** Matches a real render target's resize. */
	setSize(width: number, height: number) {
		this.width = width;
		this.height = height;
	}

	/** Drops the target. The quiet renderer holds no GPU memory. */
	dispose() {
		return undefined;
	}
}

class QuietRenderer {
	domElement: HTMLCanvasElement;
	shadowMap = { enabled: false };
	autoClear = true;
	localClippingEnabled = false;
	private alpha = 1;

	constructor(options?: { canvas?: HTMLCanvasElement }) {
		this.domElement = options?.canvas || document.createElement('canvas');
	}

	/** Ignores the display density. */
	setPixelRatio() {
		return undefined;
	}

	/** Ignores the drawing size. */
	setSize() {
		return undefined;
	}

	/** Stores the background colour. */
	setClearColor(_color: unknown, alpha = 1) {
		this.alpha = alpha;
	}

	/** Returns the colour object the view passed in. */
	getClearColor(target: unknown) {
		return target;
	}

	/** Returns the stored background alpha. */
	getClearAlpha() {
		return this.alpha;
	}

	/** Returns 1 so the compass stays one box wide. */
	getPixelRatio() {
		return 1;
	}

	/** Turns the scissor on or off. */
	setScissorTest() {
		return undefined;
	}

	/** Ignores the scissor rectangle. */
	setScissor() {
		return undefined;
	}

	/** Ignores the viewport rectangle. */
	setViewport() {
		return undefined;
	}

	/** Draws nothing. */
	render() {
		return undefined;
	}

	/** Clears nothing. */
	clear() {
		return undefined;
	}

	/** Selects the compass target or the screen. */
	setRenderTarget() {
		return undefined;
	}

	/** Fills the compass pixels with an empty image. */
	readRenderTargetPixels(_target: unknown, _x: number, _y: number, width: number, height: number, pixels: Uint8Array) {
		pixels.fill(0, 0, width * height * 4);
	}

	/** Drops the renderer. */
	dispose() {
		return undefined;
	}
}

type Placement = { x: number; y: number; z: number; rx: number; ry: number; rz: number };
type Mesh = { positions: number[]; indices: number[]; groups?: { id: string; start: number; count: number }[] };
type View = HTMLElement & {
	mesh: Mesh | null;
	bodies: { id: string; features?: string[]; mesh: Mesh; placement: Placement; colour?: string }[];
	features: { id: string; edges?: { id: string; at: number[]; along: number[] }[] }[];
	ghosts: { id: string; selected?: boolean; mesh: Mesh; placement: Placement }[];
	sketch: { id: string; plane?: string; points: { id: string; x: number; y: number; fixed?: boolean }[]; entities: Record<string, unknown>[] } | null;
	sheets: View['sketch'][];
	drafts: { sketch: string; points: { id: string; x: number; y: number }[]; entities: Record<string, unknown>[] }[];
	selection: { points: string[]; entities: string[] };
	picked: string[];
	tool: string;
	sketching: boolean;
	company: { id: string; name: string; colour: string; cursor: { x: number; y: number; z: number } }[];
	grids: { xy?: boolean; xz?: boolean; yz?: boolean };
	section: boolean;
	sectionAt: number;
	sectionAxis: string;
	measuring: boolean;
	measure: { from?: { x: number; y: number; z: number }; to?: { x: number; y: number; z: number } } | null;
	edgePick: string;
	edgeFeature: string;
	edgeMarks: string[];
	move: string;
	placements: { id: string; placement: Placement }[];
	documentId: string;
	compassFade: boolean;
	revision: number;
	draw: () => void;
	turnView: (direction: string) => void;
	holdTurn: (event: PointerEvent, direction: string) => void;
	stopTurn: () => void;
	nudgeView: (direction: string) => void;
	holdNudge: (event: PointerEvent, direction: string) => void;
	stopNudge: () => void;
	centerView: () => void;
	homeView: () => void;
	faceAt: (x: number, y: number) => string;
	useProjection: (name: string) => void;
	tick: () => void;
	disconnected: () => void;
};

const placement: Placement = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };

/** A flat quad the camera can see. */
function quad(id: string): Mesh {
	return {
		positions: [-80, -80, 0, 80, -80, 0, 80, 80, 0, -80, 80, 0],
		indices: [0, 1, 2, 0, 2, 3],
		groups: [{ id, start: 0, count: 6 }],
	};
}

/** Waits until the view has painted its canvas. */
async function shown(): Promise<View> {
	await import('@/component/view/viewport');
	const view = document.createElement('cad-viewport') as View;
	Object.defineProperty(view, 'clientWidth', { value: 800 });
	Object.defineProperty(view, 'clientHeight', { value: 600 });
	document.body.append(view);
	await new Promise((resolve) => setTimeout(resolve, 40));
	const canvas = view.shadowRoot?.querySelector('canvas.gl') as HTMLCanvasElement;
	canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0, toJSON: () => ({}) });
	Object.defineProperty(canvas, 'clientWidth', { value: 800 });
	Object.defineProperty(canvas, 'clientHeight', { value: 600 });
	return view;
}

/** A pointer event on the canvas. */
function pointer(type: string, init: PointerEventInit = {}) {
	const event = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, clientX: 400, clientY: 300, ...init });
	Object.defineProperty(event, 'pointerType', { value: init.pointerType || 'mouse' });
	return event;
}

test('the viewport draws a part and answers the pointer', async () => {
	window.requestAnimationFrame = () => 1;
	window.cancelAnimationFrame = () => undefined;
	HTMLElement.prototype.setPointerCapture = () => undefined;
	HTMLElement.prototype.releasePointerCapture = () => undefined;
	HTMLElement.prototype.hasPointerCapture = () => false;
	HTMLCanvasElement.prototype.getContext = (() => {
		const context = new Proxy(
			{},
			{
				get(_target, prop) {
					if (prop === 'createImageData') return (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
					if (prop === 'measureText') return () => ({ width: 12 });
					return () => undefined;
				},
				set() {
					return true;
				},
			},
		);
		return context;
	}) as unknown as typeof HTMLCanvasElement.prototype.getContext;
	const hub = document.createElement('div');
	const orientation = document.createElement('cad-orientation');
	const shadow = orientation.attachShadow({ mode: 'open' });
	const compass = document.createElement('canvas');
	compass.className = 'compass';
	shadow.append(compass);
	hub.append(orientation);
	document.body.append(hub);

	const view = await shown();
	view.tick();
	expect(view.shadowRoot?.querySelector('canvas.gl')).toBeTruthy();

	view.documentId = 'part-1';
	view.homeView();
	view.documentId = 'part-2';
	view.documentId = 'part-1';
	view.useProjection('parallel');
	view.useProjection('perspective');
	window.dispatchEvent(new Event('cad-projection'));
	window.dispatchEvent(new Event('cad-theme'));

	view.mesh = quad('cube-1.end');
	view.draw();
	const mesh = quad('cube-1.end');
	view.bodies = [
		{ id: 'body-1', features: ['cube-1', 'fillet-1'], mesh, placement },
		{ id: 'body-2', features: ['cube-1'], mesh, placement: { ...placement, x: 30 } },
		{ id: 'body-3', features: ['wedge-1'], mesh: quad('wedge-1.side'), placement: { ...placement, y: 40 }, colour: '#336699' },
	];
	view.features = [{ id: 'fillet-1', edges: [{ id: 'edge-1', at: [10, 0, 4], along: [0, 0, 1] }] }];
	view.picked = ['sketch-1:line-1', 'fillet-1'];
	view.edgeMarks = ['edge-1'];
	view.edgeFeature = 'fillet-1';
	view.ghosts = [
		{ id: 'ghost-1', mesh, placement },
		{ id: 'ghost-2', selected: true, mesh, placement: { ...placement, x: 12 } },
	];
	view.company = [{ id: 'ada', name: 'Ada', colour: '#2266aa', cursor: { x: 4, y: 0, z: 2 } }];
	view.grids = { xy: true, xz: true, yz: true };
	view.section = true;
	view.sectionAxis = 'x';
	view.sectionAt = 4;
	view.sectionAxis = 'y';
	view.sectionAxis = 'z';
	const sketch = {
		id: 'sketch-1',
		plane: 'xy',
		points: [
			{ id: 'p0', x: 0, y: 0 },
			{ id: 'p1', x: 16, y: 0 },
			{ id: 'p2', x: 16, y: 10 },
			{ id: 'p3', x: 8, y: 6 },
			{ id: 'c0', x: 4, y: 4 },
		],
		entities: [
			{ id: 'line-1', type: 'line', a: 'p0', b: 'p1' },
			{ id: 'arc-1', type: 'arc', a: 'p1', b: 'p2', sagitta: 3, bias: 20 },
			{ id: 'curve-1', type: 'curve', a: 'p0', b: 'p2', points: ['p0', 'p3', 'p2'] },
			{ id: 'circle-1', type: 'circle', center: 'c0', radius: 2 },
			{ id: 'preview-guide', type: 'circle', center: 'c0', radius: 6 },
		],
	};
	view.sheets = [sketch];
	view.sketch = sketch;
	view.sketching = true;
	view.selection = { points: ['p0'], entities: ['line-1'] };
	view.drafts = [{ sketch: 'sketch-1', points: [{ id: 'd0', x: 2, y: 2 }], entities: [{ id: 'dline', type: 'line', a: 'd0', b: 'p0' }] }];
	view.tool = 'curve';
	view.revision = 1;
	view.draw();
	expect(typeof view.faceAt(0, 0)).toBe('string');

	const canvas = view.shadowRoot?.querySelector('canvas.gl') as HTMLCanvasElement;
	canvas.dispatchEvent(pointer('pointerdown', { button: 2, clientX: 100, clientY: 80 }));
	canvas.dispatchEvent(pointer('pointermove', { buttons: 2, clientX: 140, clientY: 100 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 2, clientX: 140, clientY: 100 }));

	view.tool = 'line';
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 200, clientY: 200 }));
	canvas.dispatchEvent(pointer('pointermove', { buttons: 1, clientX: 260, clientY: 240 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: 320, clientY: 280 }));
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 320, clientY: 280 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: 360, clientY: 220 }));

	view.tool = 'select';
	view.sketching = false;
	view.measuring = true;
	canvas.dispatchEvent(pointer('pointerdown', { button: 0 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0 }));
	view.measuring = false;
	view.edgePick = 'fillet';
	canvas.dispatchEvent(pointer('pointermove'));
	canvas.dispatchEvent(pointer('pointerdown', { button: 0 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0 }));
	view.edgePick = '';

	view.move = 'cube-1';
	view.placements = [{ id: 'cube-1', x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }];
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 220, clientY: 180 }));
	canvas.dispatchEvent(pointer('pointermove', { buttons: 1, clientX: 280, clientY: 200 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: 280, clientY: 200 }));
	view.move = '';

	canvas.dispatchEvent(pointer('pointerdown', { pointerType: 'touch', pointerId: 4, clientX: 100, clientY: 100 }));
	canvas.dispatchEvent(pointer('pointerdown', { pointerType: 'touch', pointerId: 5, clientX: 180, clientY: 140 }));
	canvas.dispatchEvent(pointer('pointermove', { pointerType: 'touch', pointerId: 5, clientX: 220, clientY: 160 }));
	canvas.dispatchEvent(pointer('pointerup', { pointerType: 'touch', pointerId: 4, clientX: 100, clientY: 100 }));
	canvas.dispatchEvent(pointer('pointercancel', { pointerType: 'touch', pointerId: 5 }));
	canvas.dispatchEvent(pointer('pointerleave'));
	const wheel = new WheelEvent('wheel', { deltaX: 12, deltaY: 4, deltaMode: 0, bubbles: true, cancelable: true });
	Object.defineProperty(wheel, 'buttons', { value: 1 });
	canvas.dispatchEvent(wheel);

	view.sketching = false;
	view.tool = 'select';
	view.move = '';
	view.measuring = false;
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 400, clientY: 300 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: 400, clientY: 300 }));
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 400, clientY: 300, shiftKey: true }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: 400, clientY: 300, shiftKey: true }));
	view.placements = [{ id: 'cube-1', x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }];
	(view as unknown as { gesture: Record<string, unknown> }).gesture = {
		kind: 'move',
		id: 'cube-1',
		axis: 'xy',
		start: { x: 0, y: 0 },
		origin: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
		moved: false,
		snap: 1,
	};
	canvas.dispatchEvent(pointer('pointermove', { buttons: 1, clientX: 460, clientY: 340 }));
	(view as unknown as { gesture: Record<string, unknown> }).gesture = {
		kind: 'move',
		id: 'cube-1',
		axis: 'z',
		start: { x: 0, y: 0 },
		startY: 300,
		origin: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
		moved: false,
		snap: 1,
	};
	canvas.dispatchEvent(pointer('pointermove', { buttons: 1, clientX: 460, clientY: 250 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: 460, clientY: 250 }));
	view.sketching = true;
	view.tool = 'select';
	const screen = (view as unknown as { project: (x: number, y: number) => { x: number; y: number } }).project(0, 0);
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: screen.x, clientY: screen.y }));
	canvas.dispatchEvent(pointer('pointermove', { buttons: 1, clientX: screen.x + 24, clientY: screen.y + 12 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: screen.x + 24, clientY: screen.y + 12 }));
	for (const tool of ['arc', 'center-arc', 'circle', 'rectangle', 'polygon', 'text', 'curve']) {
		view.tool = tool;
		canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 180, clientY: 220 }));
		canvas.dispatchEvent(pointer('pointermove', { buttons: 1, clientX: 240, clientY: 260 }));
		canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: 260, clientY: 200 }));
		canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 300, clientY: 240 }));
		canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: 340, clientY: 180 }));
	}
	canvas.dispatchEvent(pointer('pointerdown', { button: 2, clientX: 300, clientY: 200 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 2, clientX: 300, clientY: 200 }));
	view.pickSolidMenu('move');
	view.pickSolidMenu('delete');
	view.measuring = true;
	canvas.dispatchEvent(pointer('pointermove', { clientX: 360, clientY: 240 }));
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 360, clientY: 240 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: 420, clientY: 280 }));
	view.measuring = false;
	const face = view as unknown as { showFace: (name: string) => void };
	face.showFace('Top');
	face.showFace('Front');
	face.showFace('Right');
	window.dispatchEvent(new Event('pagehide'));
	Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
	document.dispatchEvent(new Event('visibilitychange'));
	view.turnView('left');
	view.turnView('right');
	view.turnView('up');
	view.turnView('down');
	view.holdTurn(pointer('pointerdown', { button: 0 }), 'left');
	view.stopTurn();
	view.nudgeView('left');
	view.holdNudge(pointer('pointerdown', { button: 0 }), 'up');
	view.stopNudge();
	view.centerView();
	const held = view as unknown as { solidMenu: unknown; closeSolidMenu: () => void; sketchAnchor: unknown; move: string };
	held.sketchAnchor = null;
	held.move = '';
	view.tool = 'select';
	held.closeSolidMenu();
	canvas.dispatchEvent(pointer('pointerdown', { pointerType: 'touch', button: 0, clientX: 120, clientY: 140, pointerId: 7 }));
	canvas.dispatchEvent(pointer('pointermove', { pointerType: 'touch', buttons: 1, clientX: 160, clientY: 190, pointerId: 7 }));
	canvas.dispatchEvent(pointer('pointerup', { pointerType: 'touch', button: 0, clientX: 160, clientY: 190, pointerId: 7 }));
	expect(held.solidMenu).toBeFalsy();
	canvas.dispatchEvent(pointer('pointerdown', { pointerType: 'touch', button: 0, clientX: 120, clientY: 140, pointerId: 8 }));
	await new Promise((resolve) => setTimeout(resolve, 760));
	expect(held.solidMenu).toBeTruthy();
	canvas.dispatchEvent(pointer('pointerup', { pointerType: 'touch', button: 0, clientX: 120, clientY: 140, pointerId: 8 }));
	expect(held.solidMenu).toBeTruthy();
	held.closeSolidMenu();
	view.compassFade = true;
	view.tick();
	view.disconnected();
	expect(view.isConnected).toBe(true);
});

test('a clean empty workspace click clears the selection', async () => {
	window.requestAnimationFrame = () => 1;
	window.cancelAnimationFrame = () => undefined;
	HTMLElement.prototype.setPointerCapture = () => undefined;
	HTMLElement.prototype.releasePointerCapture = () => undefined;
	HTMLElement.prototype.hasPointerCapture = () => false;
	HTMLCanvasElement.prototype.getContext = (() => {
		const context = new Proxy(
			{},
			{
				get(_target, prop) {
					if (prop === 'createImageData') return (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
					if (prop === 'measureText') return () => ({ width: 12 });
					return () => undefined;
				},
				set() {
					return true;
				},
			},
		);
		return context;
	}) as unknown as typeof HTMLCanvasElement.prototype.getContext;

	const view = await shown();
	view.tool = 'select';
	view.mesh = quad('cube-1.end');
	view.bodies = [{ id: 'body-1', features: ['cube-1'], mesh: quad('cube-1.end'), placement }];
	view.picked = ['cube-1'];
	view.draw();
	const canvas = view.shadowRoot?.querySelector('canvas.gl') as HTMLCanvasElement;
	const hitFace = (view as unknown as { hitFace: (event: { clientX: number; clientY: number }) => { id?: string } | null }).hitFace;
	let empty = { x: 8, y: 8 };
	let solid = { x: 400, y: 300 };
	for (let y = 8; y < 600; y += 40) {
		for (let x = 8; x < 800; x += 40) {
			const hit = hitFace.call(view, { clientX: x, clientY: y });
			if (!hit && empty.x === 8 && empty.y === 8) empty = { x, y };
			if (hit?.id && solid.x === 400 && solid.y === 300) solid = { x, y };
		}
	}
	expect(hitFace.call(view, { clientX: empty.x, clientY: empty.y })).toBeFalsy();
	expect(hitFace.call(view, { clientX: solid.x, clientY: solid.y })?.id).toBeTruthy();

	const clears: boolean[] = [];
	view.addEventListener('sketch', (event) => {
		if ((event as CustomEvent).detail?.clearSelection) clears.push(true);
	});

	/** A still click at one canvas point. */
	const click = (x: number, y: number) => {
		canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: x, clientY: y }));
		canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: x, clientY: y }));
	};

	click(empty.x, empty.y);
	await new Promise((resolve) => setTimeout(resolve, 340));
	expect(clears).toEqual([true]);

	clears.length = 0;
	click(empty.x, empty.y);
	click(empty.x, empty.y);
	await new Promise((resolve) => setTimeout(resolve, 340));
	expect(clears).toEqual([]);

	click(solid.x, solid.y);
	await new Promise((resolve) => setTimeout(resolve, 340));
	expect(clears).toEqual([]);

	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: empty.x, clientY: empty.y }));
	canvas.dispatchEvent(pointer('pointermove', { buttons: 1, clientX: empty.x + 24, clientY: empty.y + 16 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: empty.x + 24, clientY: empty.y + 16 }));
	await new Promise((resolve) => setTimeout(resolve, 340));
	expect(clears).toEqual([]);

	view.disconnected();
});

test('selection paint stays visible through another solid', async () => {
	window.requestAnimationFrame = () => 1;
	window.cancelAnimationFrame = () => undefined;
	HTMLCanvasElement.prototype.getContext = (() => {
		const context = new Proxy(
			{},
			{
				get(_target, prop) {
					if (prop === 'createImageData') return (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
					if (prop === 'measureText') return () => ({ width: 12 });
					return () => undefined;
				},
				set() {
					return true;
				},
			},
		);
		return context;
	}) as unknown as typeof HTMLCanvasElement.prototype.getContext;

	const view = await shown();
	view.mesh = quad('cube-1.end');
	view.bodies = [{ id: 'body-1', features: ['cube-1'], mesh: quad('cube-1.end'), placement }];
	view.features = [{ id: 'cube-1' }];
	view.picked = ['cube-1'];
	view.draw();
	const marks: { depthTest?: boolean }[] = [];
	const holders = (view as unknown as { bodyObjects: Map<string, { traverse: (visit: (object: { userData?: { kind?: string }; material?: { depthTest?: boolean } }) => void) => void }> }).bodyObjects;
	for (const holder of holders.values()) {
		holder.traverse((object) => {
			if (object.userData?.kind === 'highlight' && object.material) marks.push(object.material);
		});
	}
	expect(marks.length).toBeGreaterThan(0);
	expect(marks.every((material) => material.depthTest === false)).toBe(true);
	view.face = 'cube-1.end';
	view.draw();
	const faces: { depthTest?: boolean }[] = [];
	for (const holder of holders.values()) {
		holder.traverse((object) => {
			if (object.userData?.kind === 'highlight' && object.material) faces.push(object.material);
		});
	}
	expect(faces.every((material) => material.depthTest === false)).toBe(true);
	view.disconnected();
});

test('an edge counts as picked only on the body that already rounds it', async () => {
	const { edgeTaken } = await import('@/component/view/viewport');
	const line = [[0, 0, 0], [10, 0, 0]];
	const features = [{ id: 'fillet-1', type: 'fillet', edges: [{ at: [5, 0, 0], along: [1, 0, 0] }] }];
	const bodies = [{ id: 'body-1', features: ['fillet-1'] }, { id: 'body-2', features: ['cube-2'] }];
	expect(edgeTaken(features, bodies, 'body-1', line)).toBe(true);
	expect(edgeTaken(features, bodies, 'body-2', line)).toBe(false);
	expect(edgeTaken(features, bodies, 'body-1', [[0, 1, 0], [10, 1, 0]])).toBe(false);
});

test('while sketching, a click on a line picks the line even over a solid', async () => {
	window.requestAnimationFrame = () => 1;
	window.cancelAnimationFrame = () => undefined;
	HTMLElement.prototype.setPointerCapture = () => undefined;
	HTMLElement.prototype.releasePointerCapture = () => undefined;
	HTMLElement.prototype.hasPointerCapture = () => false;
	HTMLCanvasElement.prototype.getContext = (() => {
		const context = new Proxy(
			{},
			{
				get(_target, prop) {
					if (prop === 'createImageData') return (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
					if (prop === 'measureText') return () => ({ width: 12 });
					return () => undefined;
				},
				set() {
					return true;
				},
			},
		);
		return context;
	}) as unknown as typeof HTMLCanvasElement.prototype.getContext;

	const view = await shown();
	view.mesh = quad('cube-1.end');
	view.bodies = [{ id: 'body-1', features: ['cube-1'], mesh: quad('cube-1.end'), placement }];
	const sketch = {
		id: 'sketch-1',
		plane: 'xy',
		points: [{ id: 'line-1-p0', x: -20, y: 0 }, { id: 'line-1-p1', x: 20, y: 0 }],
		entities: [{ id: 'line-1-e0', type: 'line', a: 'line-1-p0', b: 'line-1-p1' }],
	};
	view.sketch = sketch;
	view.sheets = [sketch];
	view.sketching = true;
	view.tool = 'select';
	view.draw();
	const canvas = view.shadowRoot?.querySelector('canvas.gl') as HTMLCanvasElement;
	const mid = (view as unknown as { project: (x: number, y: number) => { x: number; y: number } }).project(0, 0);
	const hits: Record<string, unknown>[] = [];
	view.addEventListener('sketch', (event) => hits.push((event as CustomEvent).detail));
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: mid.x, clientY: mid.y }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: mid.x, clientY: mid.y }));
	expect(hits.some((detail) => (detail.select as { entity?: string } | undefined)?.entity === 'line-1-e0')).toBe(true);
	view.sketch = { ...sketch, items: [{ id: 'line-1', kind: 'line' }] };
	view.concealed = ['sketch-1:line-1'];
	view.draw();
	hits.length = 0;
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: mid.x, clientY: mid.y }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: mid.x, clientY: mid.y }));
	expect(hits.some((detail) => (detail.select as { entity?: string } | undefined)?.entity === 'line-1-e0')).toBe(false);
	view.disconnected();
});
