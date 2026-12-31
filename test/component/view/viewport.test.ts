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
	Object.defineProperty(view, 'clientWidth', { configurable: true, value: 800 });
	Object.defineProperty(view, 'clientHeight', { configurable: true, value: 600 });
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
	view.turnView('left');
	view.centerView();
	const posed = view as unknown as { camera: { position: { x: number; y: number; z: number } }; controls: { target: { x: number; y: number; z: number } } };
	expect(posed.controls.target.x).toBe(0);
	expect(posed.controls.target.y).toBe(0);
	expect(posed.controls.target.z).toBe(0);
	const reach = Math.hypot(posed.camera.position.x, posed.camera.position.y, posed.camera.position.z);
	const home = Math.hypot(90, 70, 110);
	expect(posed.camera.position.x / reach).toBeCloseTo(90 / home);
	expect(posed.camera.position.y / reach).toBeCloseTo(70 / home);
	expect(posed.camera.position.z / reach).toBeCloseTo(110 / home);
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

test('saved views ignore bad storage, and the canvas swallows the menu', async () => {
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
	localStorage.setItem('cad-views', '{bad');
	const view = await shown();
	view.mesh = quad('cube-1.end');
	view.bodies = [{ id: 'body-1', features: ['cube-1'], mesh: quad('cube-1.end'), placement }];
	view.documentId = 'doc-a';
	view.draw();
	localStorage.setItem('cad-views', JSON.stringify([
		{ id: 'bad', view: {} },
		{ id: 'doc-a', view: { position: [100, 80, 100], target: [0, 0, 0], up: [0, 1, 0], zoom: 1, height: 200 } },
	]));
	view.documentId = 'doc-b';
	view.documentId = 'doc-a';
	const canvas = view.shadowRoot?.querySelector('canvas.gl') as HTMLCanvasElement;
	const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
	canvas.dispatchEvent(menu);
	expect(menu.defaultPrevented).toBe(true);
	canvas.dispatchEvent(pointer('pointerdown', { button: 1, clientX: 400, clientY: 300 }));
	window.dispatchEvent(pointer('pointerup', { button: 1, clientX: 400, clientY: 300 }));
	view.disconnected();
});

test('the viewport measures, moves, and cancels a pointer', async () => {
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
	view.bodies = [
		{ id: 'body-1', features: ['cube-1'], mesh: quad('cube-1.end'), placement },
		{ id: 'body-2', features: ['cube-2'], mesh: quad('cube-2.end'), placement: { ...placement, x: 40 } },
	];
	view.placements = [
		{ id: 'cube-1', placement },
		{ id: 'cube-2', placement: { ...placement, x: 40 } },
	];
	view.measuring = true;
	view.draw();
	const canvas = view.shadowRoot?.querySelector('canvas.gl') as HTMLCanvasElement;
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 400, clientY: 300 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: 400, clientY: 300 }));
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 420, clientY: 300 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: 420, clientY: 300 }));
	view.measuring = false;
	view.move = 'cube-1';
	view.draw();
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 400, clientY: 300 }));
	canvas.dispatchEvent(pointer('pointermove', { button: 0, clientX: 430, clientY: 310 }));
	canvas.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 1 }));
	window.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 1 }));
	canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 40, clientX: 400, clientY: 300 }));
	view.tick();
	view.disconnected();
});

test('the viewport swaps a mesh, looks along a sketch, and draws an assembly', async () => {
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
	const view = await shown() as View & { assembly: boolean; concealed: string[]; placer: unknown; sketching: boolean; sketch: View['sketch'] };
	view.mesh = quad('cube-1.end');
	view.bodies = [{ id: 'body-1', features: ['cube-1'], mesh: quad('cube-1.end'), placement }];
	view.draw();
	view.bodies = [{ id: 'body-1', features: ['cube-1'], mesh: quad('cube-1.start'), placement }];
	view.mesh = quad('cube-1.start');
	view.draw();
	view.sketch = { id: 'sketch-1', plane: 'xz', points: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 8, y: 0 }], entities: [{ id: 'e1', type: 'line', a: 'a', b: 'b' }] };
	view.sketching = true;
	view.draw();
	view.sketch = { id: 'sketch-2', plane: 'face', frame: { origin: [0, 0, 4], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] }, points: [{ id: 'a', x: 0, y: 0 }], entities: [] };
	view.draw();
	view.sketching = false;
	view.assembly = true;
	view.bodies = [
		{ id: 'inst-1:body-1', features: ['cube-1'], mesh: quad('cube-1.end'), placement },
		{ id: 'inst-2:body-1', features: ['cube-1'], mesh: quad('cube-1.end'), placement: { ...placement, x: 30 } },
	];
	view.concealed = ['inst-2:body-1'];
	view.placer = { id: 'cube-1', mesh: quad('cube-1.end'), placement };
	view.draw();
	Object.defineProperty(view, 'clientHeight', { configurable: true, value: 4 });
	view.tick();
	view.centerView();
	view.disconnected();
});

test('the viewport rebuilds a changed mesh, drops to a box, and draws measures', async () => {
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
	const view = await shown() as View & { assembly: boolean; concealed: string[]; measure: { x: number; y: number; z: number }[] | null; placer: unknown };
	const first = quad('cube-1.end');
	view.mesh = first;
	view.bodies = [{ id: 'body-1', features: ['cube-1'], mesh: first, placement }];
	view.draw();
	const grown = { ...quad('cube-1.end'), positions: [-90, -90, 0, 90, -90, 0, 90, 90, 0, -90, 90, 0] };
	view.bodies = [{ id: 'body-1', features: ['cube-1'], mesh: grown, placement }];
	view.mesh = grown;
	view.draw();
	view.bodies = [];
	view.mesh = quad('cube-1.end');
	view.draw();
	Object.defineProperty(view, 'clientHeight', { configurable: true, value: 4 });
	view.tick();
	view.bodies = [
		{ id: 'inst-1:body-1', features: ['cube-1'], mesh: quad('cube-1.end'), placement },
		{ id: 'inst-2:body-1', features: ['cube-1'], mesh: quad('cube-1.end'), placement: { ...placement, x: 30 } },
	];
	view.assembly = true;
	view.draw();
	view.bodies = [{ id: 'inst-1:body-1', features: ['cube-1'], mesh: quad('cube-1.end'), placement }];
	view.draw();
	view.measure = [{ x: 0, y: 0, z: 0 }, { x: 12, y: 0, z: 0 }, { x: 12, y: 8, z: 0 }];
	view.measuring = true;
	view.draw();
	view.sketch = {
		id: 'sketch-1',
		plane: 'xy',
		points: [{ id: 'p0', x: 0, y: 0 }, { id: 'p1', x: 16, y: 0 }, { id: 'p2', x: 16, y: 10 }, { id: 'p3', x: 8, y: 6 }, { id: 'c0', x: 4, y: 4 }],
		entities: [
			{ id: 'line-1', type: 'line', a: 'p0', b: 'p1' },
			{ id: 'curve-1', type: 'curve', a: 'p0', b: 'p2', points: ['p0', 'p3', 'p2'] },
			{ id: 'circle-1', type: 'circle', center: 'c0', radius: 3 },
		],
	};
	view.sketching = true;
	view.tool = 'curve';
	view.draw();
	const canvas = view.shadowRoot?.querySelector('canvas.gl') as HTMLCanvasElement;
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 400, clientY: 300 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: 400, clientY: 300 }));
	view.tool = 'center-arc';
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 400, clientY: 300 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: 400, clientY: 300 }));
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 460, clientY: 300 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: 460, clientY: 300 }));
	canvas.dispatchEvent(pointer('pointermove', { clientX: 430, clientY: 260 }));
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 430, clientY: 260 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: 430, clientY: 260 }));
	view.sketching = false;
	view.measuring = false;
	view.move = 'cube-1';
	view.placements = [{ id: 'cube-1', x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }];
	view.placer = { id: 'cube-1', mesh: quad('cube-1.end'), local: false, spin: { rx: 0, ry: 0, rz: 0 } };
	view.draw();
	canvas.dispatchEvent(pointer('pointermove', { clientX: 400, clientY: 300 }));
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 400, clientY: 300 }));
	canvas.dispatchEvent(pointer('pointermove', { buttons: 1, clientX: 430, clientY: 280 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: 430, clientY: 280 }));
	view.disconnected();
});

test('the viewport measures an edge, bends a curve, and drops a lone mesh to a box', async () => {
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
	const view = await shown() as View & {
		face: string;
		faceTriangle: number;
		faceFrame: () => unknown;
		measureSnap: (event: { clientX: number; clientY: number }) => { kind?: string } | null;
		hitEntity: (event: { clientX: number; clientY: number }) => string | null;
		hitPoint: (event: { clientX: number; clientY: number }) => string | null;
		handleHit: (event: { clientX: number; clientY: number }) => string;
		drawSolid: () => void;
		measure: { x: number; y: number; z: number; kind?: string }[] | null;
	};
	const mesh = quad('cube-1.end');
	view.mesh = mesh;
	view.bodies = [{ id: 'body-1', features: ['cube-1'], mesh, placement }];
	view.draw();
	const canvas = view.shadowRoot?.querySelector('canvas.gl') as HTMLCanvasElement;
	view.measuring = true;
	view.measure = [];
	let edge = { x: 400, y: 300 };
	let face = { x: 400, y: 300 };
	for (let y = 8; y < 600; y += 8) {
		for (let x = 8; x < 800; x += 8) {
			const pick = view.measureSnap({ clientX: x, clientY: y });
			if (pick?.kind === 'edge' && edge.x === 400 && edge.y === 300) edge = { x, y };
			if (pick?.kind === 'face' && face.x === 400 && face.y === 300) face = { x, y };
		}
	}
	canvas.dispatchEvent(pointer('pointermove', { clientX: edge.x, clientY: edge.y }));
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: edge.x, clientY: edge.y }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: edge.x, clientY: edge.y }));
	view.measure = [{ x: 0, y: 0, z: 0, kind: 'edge' }];
	canvas.dispatchEvent(pointer('pointermove', { clientX: face.x, clientY: face.y }));
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: face.x, clientY: face.y }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: face.x, clientY: face.y }));
	view.measuring = false;
	view.sketch = {
		id: 'sketch-1',
		plane: 'xy',
		items: [{ id: 'curve-1', kind: 'curve' }, { id: 'line-1', kind: 'line' }, { id: 'circle-1', kind: 'circle' }],
		points: [{ id: 'curve-1-p0', x: 0, y: 0 }, { id: 'curve-1-p1', x: 8, y: 6 }, { id: 'curve-1-p2', x: 16, y: 10 }, { id: 'line-1-p0', x: 0, y: 0 }, { id: 'line-1-p1', x: 16, y: 0 }, { id: 'circle-1-c', x: -8, y: -8 }],
		entities: [
			{ id: 'line-1-e0', type: 'line', a: 'line-1-p0', b: 'line-1-p1' },
			{ id: 'curve-1-e0', type: 'curve', a: 'curve-1-p0', b: 'curve-1-p2', points: ['curve-1-p0', 'curve-1-p1', 'curve-1-p2'] },
			{ id: 'circle-1-e0', type: 'circle', center: 'circle-1-c', radius: 3 },
		],
	} as View['sketch'];
	view.sketching = true;
	view.tool = 'curve';
	view.draw();
	let curve = { x: 400, y: 300 };
	let empty = { x: 40, y: 40 };
	for (let y = 8; y < 600; y += 6) {
		for (let x = 8; x < 800; x += 6) {
			const entity = view.hitEntity({ clientX: x, clientY: y });
			const point = view.hitPoint({ clientX: x, clientY: y });
			if (entity === 'curve-1-e0' && !point && curve.x === 400 && curve.y === 300) curve = { x, y };
			if (!entity && !point && empty.x === 40 && empty.y === 40) empty = { x, y };
		}
	}
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: curve.x, clientY: curve.y }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: curve.x, clientY: curve.y }));
	view.tool = 'center-arc';
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: empty.x, clientY: empty.y }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: empty.x, clientY: empty.y }));
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: empty.x + 48, clientY: empty.y }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: empty.x + 48, clientY: empty.y }));
	canvas.dispatchEvent(pointer('pointermove', { clientX: empty.x + 24, clientY: empty.y + 36 }));
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: empty.x + 24, clientY: empty.y + 36 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: empty.x + 24, clientY: empty.y + 36 }));
	view.sketching = false;
	view.tool = 'select';
	view.face = 'cube-1.end';
	view.faceTriangle = 0;
	view.faceFrame();
	view.move = 'cube-1';
	view.placements = [{ id: 'cube-1', x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, bodyId: 'body-1' }];
	view.placer = { id: 'cube-1', mesh, local: false, spin: { rx: 0, ry: 0, rz: 0 } };
	view.draw();
	let handle = { x: 400, y: 300, hit: '' };
	for (let y = 8; y < 600; y += 4) {
		for (let x = 8; x < 800; x += 4) {
			const hit = view.handleHit({ clientX: x, clientY: y });
			if (hit && !handle.hit) handle = { x, y, hit };
		}
	}
	canvas.dispatchEvent(pointer('pointermove', { clientX: handle.x, clientY: handle.y }));
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: handle.x, clientY: handle.y }));
	canvas.dispatchEvent(pointer('pointermove', { buttons: 1, clientX: handle.x + 30, clientY: handle.y + 12 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: handle.x + 30, clientY: handle.y + 12 }));
	view.move = '';
	view.placer = null;
	view.bodies = [];
	view.mesh = mesh;
	view.drawSolid();
	Object.defineProperty(view, 'clientHeight', { configurable: true, value: 4 });
	view.tick();
	view.disconnected();
});

test('the viewport turns a pivot, snaps a centre arc, and marks a picked solid', async () => {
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
	const view = await shown() as View & {
		previewShift: (ids: string[], dx: number, dy: number) => void;
		placementFor: (faceId: string) => unknown;
		restPose: (id: string) => unknown;
		spinAt: (placed: unknown, pose: unknown) => { x: number };
		restingPose: (id: string) => unknown;
		cadPivot: (pose: unknown) => unknown;
		markerAt: (pose: unknown, offset?: unknown) => unknown;
		hitsPivot: (event: { clientX: number; clientY: number }) => boolean;
		dragPivot: (gesture: Record<string, unknown>, event: { clientX: number; clientY: number; altKey?: boolean; shiftKey?: boolean }) => void;
		snapTargets: (bodyId: string) => unknown[];
		edgeSolid: () => string;
		centerArcSnap: (point: { x: number; y: number }) => { x: number; y: number };
		hitEntity: (event: { clientX: number; clientY: number }) => string | null;
		sketchAnchor: { tool: string; start: { x: number; y: number }; end?: { x: number; y: number }; angle?: number } | null;
		placer: { id: string; mesh: Mesh; local: boolean; spin: { rx: number; ry: number; rz: number }; company?: { id: string; mesh: Mesh }[] } | null;
		parameters: Record<string, number>;
		showPivot: boolean;
		pivotMark: { x: number; y: number; z: number } | null;
		gesture: Record<string, unknown> | null;
		faceTriangle: number;
		group: { traverse: (visit: (child: { userData?: { kind?: string }; raycast?: () => void }) => void) => void } | null;
		drawSolid: () => void;
	};
	const mesh = {
		positions: [-40, -40, 0, 40, -40, 0, 40, 40, 0, -40, 40, 0, 50, -40, 0, 90, -40, 0, 90, 40, 0, 50, 40, 0],
		indices: [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7],
		groups: [{ id: 'cube-1.end', start: 0, count: 6 }, { id: 'cube-2.end', start: 6, count: 6 }],
		parts: [{ id: 'cube-1', start: 0, count: 6 }, { id: 'cube-2', start: 6, count: 6 }],
	};
	view.mesh = mesh;
	view.bodies = [
		{ id: 'body-1', features: ['cube-1', 'cube-2'], mesh, placement },
		{ id: 'body-2', features: ['cube-3'], mesh: quad('cube-3.end'), placement: { ...placement, x: 120 } },
	];
	view.features = [
		{ id: 'cube-1', type: 'cube', width: 'cube-1.width', depth: 'cube-1.depth', height: 'cube-1.height', edge: 'cube-1.edge' },
		{ id: 'cube-2', type: 'cube', width: 'cube-2.width', depth: 'cube-2.depth', height: 'cube-2.height' },
		{ id: 'fillet-1', type: 'fillet', edge: 'cube-1.edge' },
	] as View['features'];
	view.parameters = { 'cube-1.width': 20, 'cube-1.depth': 20, 'cube-1.height': 20, 'cube-2.width': 20, 'cube-2.depth': 20, 'cube-2.height': 20 };
	view.picked = ['cube-1'];
	view.face = 'missing.face';
	view.faceTriangle = 0;
	view.edgePick = 'fillet';
	view.edgeFeature = 'fillet-1';
	view.company = [{ id: 'seat-2', name: 'Kim', colour: '#e6a15c', cursor: { x: 4, y: 5, z: 6 } }];
	view.draw();
	expect(view.edgeSolid()).toBe('cube-1');
	expect(view.snapTargets('body-1').length).toBeGreaterThan(0);
	expect(view.placementFor('cube-1.end')).toBeNull();
	view.placements = [
		{ id: 'cube-1', x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, bodyId: 'body-1' },
		{ id: 'cube-2', x: 30, y: 0, z: 0, rx: 0, ry: 0, rz: 0, bodyId: 'body-1' },
	];
	expect(view.placementFor('cube-1.end')).toBeTruthy();
	view.move = 'cube-1';
	view.placer = { id: 'cube-1', mesh, local: false, spin: { rx: 0, ry: 0, rz: 0 }, company: [{ id: 'cube-2', mesh }] };
	view.draw();
	expect(view.restPose('cube-1')).toBeTruthy();
	expect(view.restingPose('cube-1')).toBeTruthy();
	expect(view.spinAt(view.placements[0], { x: 1, y: 2, z: 3, rx: 0, ry: 0, rz: 10 }).x).toBe(1);
	expect(view.cadPivot({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 })).toBeTruthy();
	expect(view.markerAt({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 })).toBeTruthy();
	const canvas = view.shadowRoot?.querySelector('canvas.gl') as HTMLCanvasElement;
	let pivot = { x: 400, y: 300 };
	for (let y = 8; y < 600; y += 4) {
		for (let x = 8; x < 800; x += 4) {
			if (view.hitsPivot({ clientX: x, clientY: y })) {
				pivot = { x, y };
				break;
			}
		}
		if (pivot.x !== 400 || pivot.y !== 300) break;
	}
	view.hitsPivot({ clientX: pivot.x, clientY: pivot.y });
	view.gesture = { kind: 'pivot', start: { x: 0, y: 0 }, startY: 300, origin: { x: 0, y: 0, z: 0 }, moved: false, pivotId: 'cube-1' };
	view.dragPivot(view.gesture, { clientX: pivot.x + 20, clientY: pivot.y + 8 });
	view.dragPivot(view.gesture, { clientX: pivot.x + 20, clientY: pivot.y - 12, altKey: true, shiftKey: true });
	canvas.dispatchEvent(pointer('pointermove', { clientX: pivot.x, clientY: pivot.y }));
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: pivot.x, clientY: pivot.y }));
	canvas.dispatchEvent(pointer('pointermove', { buttons: 1, clientX: pivot.x + 24, clientY: pivot.y + 10 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: pivot.x + 24, clientY: pivot.y + 10 }));
	view.move = '';
	view.placer = null;
	view.showPivot = true;
	view.pivotMark = { x: 4, y: 5, z: 6 };
	view.draw();
	let marked = false;
	view.group?.traverse((child: { userData?: { kind?: string }; position?: { x: number; y: number; z: number } }) => {
		if (child.userData?.kind === 'pivot' && child.position?.x === 4) marked = true;
	});
	expect(marked).toBe(true);
	view.showPivot = false;
	view.pivotMark = null;
	view.draw();
	view.sketch = {
		id: 'sketch-1',
		plane: 'xy',
		points: [{ id: 'line-1-p0', x: 0, y: 0 }, { id: 'line-1-p1', x: 20, y: 0 }, { id: 'p-on', x: 0, y: 10 }],
		entities: [{ id: 'line-1-e0', type: 'line', a: 'line-1-p0', b: 'line-1-p1' }],
	} as View['sketch'];
	view.sketching = true;
	view.tool = 'select';
	view.draw();
	view.previewShift(['line-1-p1'], 2, 1);
	let line = { x: 400, y: 300 };
	for (let y = 8; y < 600; y += 6) {
		for (let x = 8; x < 800; x += 6) {
			if (view.hitEntity({ clientX: x, clientY: y }) === 'line-1-e0') {
				line = { x, y };
				break;
			}
		}
		if (line.x !== 400 || line.y !== 300) break;
	}
	canvas.dispatchEvent(pointer('pointerdown', { button: 0, clientX: line.x, clientY: line.y }));
	canvas.dispatchEvent(pointer('pointermove', { buttons: 1, clientX: line.x + 30, clientY: line.y + 12 }));
	canvas.dispatchEvent(pointer('pointerup', { button: 0, clientX: line.x + 30, clientY: line.y + 12 }));
	view.tool = 'center-arc';
	view.sketchAnchor = { tool: 'center-arc', start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, angle: 0 };
	view.centerArcSnap({ x: 0, y: 10 });
	canvas.dispatchEvent(pointer('pointermove', { clientX: 420, clientY: 280 }));
	view.sketching = false;
	view.tool = 'select';
	view.bodies = [];
	view.mesh = { positions: mesh.positions.slice(0, 12), indices: [0, 1, 2, 0, 2, 3], groups: [{ id: 'other.face', start: 0, count: 6 }] };
	view.face = 'cube-1.end';
	view.faceTriangle = 0;
	view.picked = ['cube-1'];
	view.drawSolid();
	view.draw();
	view.group?.traverse((child) => {
		if (child.raycast && child.raycast.length === 0) child.raycast();
	});
	view.holdTurn(pointer('pointerdown', { button: 0 }), 'left');
	window.dispatchEvent(pointer('pointerup', { button: 0 }));
	view.holdTurn(pointer('pointerdown', { button: 0 }), 'right');
	window.dispatchEvent(pointer('pointercancel', { button: 0 }));
	view.bodies = [{
		id: 'body-1',
		features: ['cube-1', 'cyl-1', 'sphere-1', 'cone-1', 'torus-1', 'prism-1'],
		mesh: { positions: mesh.positions.slice(0, 12), indices: [0, 1, 2, 0, 2, 3], groups: [{ id: 'other.face', start: 0, count: 6 }] },
		placement,
	}];
	view.features = [
		{ id: 'cube-1', type: 'cube', width: 'cube-1.width', depth: 'cube-1.depth', height: 'cube-1.height', rx: 'cube-1.rx', ry: 'cube-1.ry', rz: 'cube-1.rz', x: 'cube-1.x' },
		{ id: 'cyl-1', type: 'cylinder', radius: 'cyl-1.radius', height: 'cyl-1.height' },
		{ id: 'sphere-1', type: 'sphere', radius: 'sphere-1.radius' },
		{ id: 'cone-1', type: 'cone', radius: 'cone-1.radius', height: 'cone-1.height' },
		{ id: 'torus-1', type: 'torus', radius: 'torus-1.radius', inner: 'torus-1.inner' },
		{ id: 'prism-1', type: 'prism', radius: 'prism-1.radius', height: 'prism-1.height', sides: 'prism-1.sides' },
	] as View['features'];
	view.parameters = { 'cube-1.width': 20, 'cube-1.depth': 20, 'cube-1.height': 20, 'cube-1.rx': 10, 'cube-1.ry': 0, 'cube-1.rz': 0, 'cube-1.x': 0, 'cyl-1.radius': 8, 'cyl-1.height': 16, 'sphere-1.radius': 8, 'cone-1.radius': 8, 'cone-1.height': 16, 'torus-1.radius': 12, 'torus-1.inner': 3, 'prism-1.radius': 8, 'prism-1.height': 16, 'prism-1.sides': 6 };
	view.picked = ['cube-1'];
	view.face = 'cube-1.end';
	view.faceTriangle = 0;
	view.draw();
	view.sketch = {
		id: 'sketch-1',
		plane: 'xy',
		points: [{ id: 'a', x: -8, y: 0 }, { id: 'b', x: 8, y: 0 }, { id: 'c', x: 0, y: 0 }],
		entities: [
			{ id: 'arc-1', type: 'arc', a: 'a', b: 'b', sagitta: 4, bias: 2 },
			{ id: 'circle-1', type: 'circle', center: 'c', radius: 6 },
		],
	} as View['sketch'];
	view.sketching = true;
	view.tool = 'circle';
	view.draw();
	canvas.dispatchEvent(pointer('pointermove', { clientX: 400, clientY: 300 }));
	view.disconnected();
});

test('a rebuilt move ghost stays on the solid while a drag is in progress', async () => {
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
	const view = await shown() as View & {
		placer: { id: string; mesh: Mesh; local: boolean; spin: { rx: number; ry: number; rz: number } } | null;
		placerToken: string;
		gesture: Record<string, unknown> | null;
		syncPlacer: () => void;
		group: { children: { userData?: { kind?: string }; children?: { userData?: { kind?: string }; matrix: { elements: number[] } }[] }[] } | null;
		placements: { id: string; bodyId: string; local: boolean; x: number; y: number; z: number; rx: number; ry: number; rz: number; anchorX: number; anchorY: number; anchorZ: number }[];
	};
	view.bodies = [{ id: 'body-1', features: ['cone-1'], mesh: quad('cone-1.end'), placement }];
	view.placements = [{ id: 'cone-1', bodyId: 'body-1', local: true, x: 40, y: 40, z: 40, rx: 0, ry: 0, rz: 0, anchorX: 0, anchorY: 0, anchorZ: 0 }];
	view.move = 'cone-1';
	view.placer = { id: 'cone-1', mesh: quad('cone-1.end'), local: true, spin: { rx: 0, ry: 0, rz: 0 } };
	view.draw();
	view.gesture = { kind: 'move', id: 'cone-1', moved: true, axis: 'xy', dx: 0, dy: 0 };
	view.placerToken = '';
	view.syncPlacer();
	const holder = view.group?.children.find((child) => child.userData?.kind === 'placer');
	const spin = holder?.children?.find((child) => child.userData?.kind === 'placer-spin');
	expect(spin?.matrix.elements[12]).toBe(40);
	expect(spin?.matrix.elements[13]).toBe(40);
	expect(spin?.matrix.elements[14]).toBe(40);
	view.disconnected();
});

test('a whole-body highlight and a move preview borrow the solid already on screen', async () => {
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
	const view = await shown() as View & {
		placer: { id: string; mesh: Mesh; local: boolean; spin: { rx: number; ry: number; rz: number } } | null;
		ghosts: { id: string; mesh: Mesh; placement: Placement; selected?: boolean }[];
		group: { children: { userData?: { kind?: string }; children?: unknown[] }[]; traverse: (visit: (object: { userData?: { kind?: string; borrow?: boolean }; geometry?: unknown }) => void) => void } | null;
		bodyObjects: Map<string, { geometry?: unknown; children?: { userData?: { kind?: string }; geometry?: unknown }[]; isInstance?: boolean; mesh?: { geometry?: unknown } }>;
		placements: { id: string; bodyId: string; local: boolean; x: number; y: number; z: number; rx: number; ry: number; rz: number }[];
		solidGeometry: (bodyId: string) => unknown;
	};
	view.mesh = quad('cube-1.end');
	view.bodies = [{ id: 'body-1', features: ['cube-1'], mesh: quad('cube-1.end'), placement }];
	view.features = [{ id: 'cube-1' }];
	view.picked = ['body-1'];
	view.draw();
	const holder = view.bodyObjects.get('body-1');
	const solid = holder?.children?.find((child) => child.userData?.kind === 'solid');
	const borrowed: unknown[] = [];
	if (holder) {
		(holder as { traverse: (visit: (object: { userData?: { kind?: string; borrow?: boolean }; geometry?: unknown }) => void) => void }).traverse((object) => {
			if (object.userData?.kind === 'highlight' && object.userData.borrow) borrowed.push(object.geometry);
		});
	}
	expect(borrowed.length).toBeGreaterThan(0);
	expect(borrowed[0]).toBe(solid?.geometry);
	view.picked = [];
	view.draw();
	const left: unknown[] = [];
	if (holder) {
		(holder as { traverse: (visit: (object: { userData?: { kind?: string } }) => void) => void }).traverse((object) => {
			if (object.userData?.kind === 'highlight') left.push(object);
		});
	}
	expect(left).toEqual([]);
	view.ghosts = [{ id: 'ghost-1', mesh: quad('cube-1.end'), placement: { ...placement, rz: 0 } }];
	view.draw();
	const ghost = view.group?.children.find((child) => child.userData?.kind === 'ghost') as { rotation?: { z: number } } | undefined;
	view.ghosts = [{ id: 'ghost-1', mesh: quad('cube-1.end'), placement: { ...placement, rz: 90 } }];
	view.draw();
	const turned = view.group?.children.find((child) => child.userData?.kind === 'ghost') as { rotation?: { z: number } } | undefined;
	expect(turned).toBeTruthy();
	expect(turned).not.toBe(ghost);
	view.bodies = [
		{ id: 'leg-1:body-1', features: ['cube-1'], mesh: quad('cube-1.end'), placement: { ...placement, x: 40 } },
		{ id: 'leg-1:body-2', features: ['cube-2'], mesh: quad('cube-2.end'), placement: { ...placement, x: 60 } },
	];
	view.placements = [{ id: 'leg-1', bodyId: 'leg-1', local: false, x: 40, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }];
	view.placer = { id: 'leg-1', mesh: quad('cube-1.end'), local: false, spin: { rx: 0, ry: 0, rz: 0 } };
	view.draw();
	const preview: unknown[] = [];
	view.group?.traverse((object) => {
		if (object.userData?.kind === 'placer' && object.userData.borrow) preview.push(object.geometry);
	});
	expect(preview.length).toBeGreaterThan(0);
	expect(preview).toContain(view.solidGeometry('leg-1:body-1'));
	const spin = view.group?.children.find((child) => child.userData?.kind === 'placer') as { children?: { children?: { matrix?: { elements: number[] } }[] }[] } | undefined;
	const parts = spin?.children?.[0]?.children || [];
	expect(parts[0]?.matrix?.elements[12]).toBe(0);
	expect(parts[1]?.matrix?.elements[12]).toBe(20);
	view.disconnected();
});

test('the viewport draws once after a batch of property changes', async () => {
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
	let draws = 0;
	const draw = view.draw.bind(view);
	view.draw = () => {
		draws += 1;
		draw();
	};
	view.mesh = quad('cube-1.end');
	view.bodies = [{ id: 'body-1', features: ['cube-1'], mesh: quad('cube-1.end'), placement }];
	view.picked = ['cube-1'];
	expect(draws).toBe(0);
	await Promise.resolve();
	expect(draws).toBe(1);
	view.draw();
	expect(draws).toBe(2);
	view.disconnected();
});

test('the compass is painted again only when the view, size, or theme changes', async () => {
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
	await import('@/component/view/viewport');
	const host = document.createElement('div');
	const root = host.attachShadow({ mode: 'open' });
	const orientation = document.createElement('cad-orientation');
	const shadow = orientation.attachShadow({ mode: 'open' });
	const compass = document.createElement('canvas');
	compass.className = 'compass';
	shadow.append(compass);
	const view = document.createElement('cad-viewport') as View;
	Object.defineProperty(view, 'clientWidth', { configurable: true, value: 800 });
	Object.defineProperty(view, 'clientHeight', { configurable: true, value: 600 });
	root.append(orientation, view);
	document.body.append(host);
	await new Promise((resolve) => setTimeout(resolve, 40));
	const canvas = view.shadowRoot?.querySelector('canvas.gl') as HTMLCanvasElement;
	canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0, toJSON: () => ({}) });
	Object.defineProperty(canvas, 'clientWidth', { value: 800 });
	Object.defineProperty(canvas, 'clientHeight', { value: 600 });

	const held = view as unknown as { renderer: { readRenderTargetPixels: (...args: unknown[]) => void } };
	view.tick();
	view.tick();
	let reads = 0;
	const read = held.renderer.readRenderTargetPixels.bind(held.renderer);
	held.renderer.readRenderTargetPixels = (...args: unknown[]) => {
		reads += 1;
		read(...args);
	};
	view.tick();
	expect(reads).toBe(0);
	view.turnView('left');
	view.tick();
	expect(reads).toBe(1);
	Object.defineProperty(view, 'clientWidth', { configurable: true, value: 640 });
	view.tick();
	expect(reads).toBe(2);
	document.documentElement.dataset.theme = 'light';
	window.dispatchEvent(new Event('cad-theme'));
	view.tick();
	expect(reads).toBe(3);
	document.documentElement.dataset.theme = 'dark';
	view.disconnected();
	host.remove();
});

test('a feature highlight is kept until the selection or the mesh changes', async () => {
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

	const view = await shown() as View & {
		group: { traverse: (visit: (object: { userData?: { kind?: string }; geometry?: unknown }) => void) => void } | null;
	};
	const mesh = {
		positions: [-40, -40, 0, 40, -40, 0, 40, 40, 0, -40, 40, 0, 50, -40, 0, 90, -40, 0, 90, 40, 0, 50, 40, 0],
		indices: [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7],
		groups: [{ id: 'cube-1.end', start: 0, count: 6 }, { id: 'cube-2.end', start: 6, count: 6 }],
		parts: [{ id: 'cube-1', start: 0, count: 6 }, { id: 'cube-2', start: 6, count: 6 }],
	};
	view.mesh = mesh;
	view.bodies = [{ id: 'body-1', features: ['cube-1', 'cube-2'], mesh, placement }];
	view.features = [{ id: 'cube-1' }, { id: 'cube-2' }] as View['features'];
	view.picked = ['cube-1'];
	view.draw();
	const marks = () => {
		const found: { geometry?: unknown }[] = [];
		view.group?.traverse((object) => {
			if (object.userData?.kind === 'highlight') found.push(object);
		});
		return found;
	};
	const first = marks();
	expect(first.length).toBeGreaterThan(0);
	view.draw();
	const kept = marks();
	expect(kept.length).toBe(first.length);
	expect(kept[0]?.geometry).toBe(first[0]?.geometry);
	view.picked = ['cube-2'];
	view.draw();
	const next = marks();
	expect(next.length).toBeGreaterThan(0);
	expect(next[0]?.geometry).not.toBe(first[0]?.geometry);
	const grown = {
		...mesh,
		positions: mesh.positions.map((value, index) => (index % 3 === 0 ? value + 1 : value)),
	};
	view.bodies = [{ id: 'body-1', features: ['cube-1', 'cube-2'], mesh: grown, placement }];
	view.mesh = grown;
	view.draw();
	const rebuilt = marks();
	expect(rebuilt.length).toBeGreaterThan(0);
	expect(rebuilt[0]?.geometry).not.toBe(next[0]?.geometry);
	view.picked = [];
	view.draw();
	expect(marks()).toEqual([]);
	view.disconnected();
});

test('the far plane stays past a large assembly when the camera pulls back', async () => {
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
	view.bodies = [{ id: 'body-1', mesh: quad('cube-1.end'), placement: { ...placement, x: 400 } }];
	view.draw();
	const posed = view as unknown as { camera: { position: { set: (x: number, y: number, z: number) => void }; far: number }; controls: { target: { set: (x: number, y: number, z: number) => void } } };
	posed.controls.target.set(400, 0, 0);
	posed.camera.position.set(400, 0, 2500);
	view.tick();
	expect(posed.camera.far).toBeGreaterThan(2500);
	view.disconnected();
});

test('the near plane stays behind a large assembly that reaches the parallel camera', async () => {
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
	view.useProjection('parallel');
	view.bodies = [{ id: 'body-1', mesh: quad('cube-1.end'), placement }];
	view.draw();
	const posed = view as unknown as { camera: { position: { set: (x: number, y: number, z: number) => void }; near: number }; controls: { target: { set: (x: number, y: number, z: number) => void } } };
	posed.controls.target.set(0, 0, 40);
	posed.camera.position.set(0, 10, 0);
	view.tick();
	expect(posed.camera.near).toBeLessThan(0);
	view.disconnected();
});

test('the near plane stays behind the grid when the parallel camera sits inside it', async () => {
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
	view.useProjection('parallel');
	view.bodies = [{ id: 'body-1', mesh: quad('cube-1.end'), placement }];
	view.draw();
	const posed = view as unknown as { camera: { position: { set: (x: number, y: number, z: number) => void }; near: number }; controls: { target: { set: (x: number, y: number, z: number) => void } }; grid: { userData: { half: number } } };
	posed.controls.target.set(0, 0, 0);
	posed.camera.position.set(0, 40, 90);
	view.tick();
	expect(posed.grid.userData.half).toBeGreaterThan(90);
	expect(posed.camera.near).toBeLessThan(0);
	view.disconnected();
});
