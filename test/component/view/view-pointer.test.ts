/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import '@/component/view/view-pointer';

type Job = HTMLElement & {
	page: Record<string, unknown>;
	armTouchHold: (event: PointerEvent) => void;
	disarmTouchHold: () => void;
	finishTouchHold: (pointerId: number, x: number, y: number) => void;
	pointerDown: (event: PointerEvent) => void;
	pointerMove: (event: PointerEvent) => void;
	pointerUp: (event: PointerEvent) => void;
	cancelGesture: () => void;
	abortMove: () => void;
	emit: (detail: Record<string, unknown>) => void;
	reportCursor: (point: { x: number; y: number; snapped?: string } | null) => void;
	publishPresence: (event: PointerEvent | null) => void;
	modelPoint: (event: PointerEvent) => { x: number; y: number; z: number } | null;
};

/** A pointer event the job can read. */
function pointer(init: PointerEventInit = {}) {
	const event = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1, clientX: 40, clientY: 40, button: 0, ...init });
	Object.defineProperty(event, 'pointerType', { value: init.pointerType || 'mouse' });
	return event;
}

/** A viewport stand-in with the methods the pointer job calls. */
function stubPage() {
	const calls: string[] = [];
	const page: Record<string, unknown> = {
		style: { cursor: '' },
		clientHeight: 600,
		tool: 'select',
		sketching: false,
		sketch: null,
		measuring: false,
		edgePick: '',
		move: '',
		gesture: null,
		touches: new Map(),
		controls: { enabled: true, rotateSpeed: 1, panSpeed: 1, _rotateLeft() {}, _rotateUp() {}, _pan() {}, update() {} },
		placements: [{ id: 'cube-1', x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, local: false }],
		placer: { spin: { rx: 0, ry: 0, rz: 0 } },
		features: [],
		bodies: [],
		solidMenu: null,
		sketchAnchor: null,
		preview: null,
		hover: null,
		hoverEntity: '',
		hoverPoint: '',
		cursorText: '',
		presenceKey: '',
		lodStamp: '',
		camera: null,
		shadowRoot: null,
		disarmTouchHold() { calls.push('disarm'); },
		noteTouch() { calls.push('note'); },
		forgetTouch() { calls.push('forget'); },
		beginNavigate() { calls.push('navigate'); },
		steerNavigate() { calls.push('steer'); },
		reseatNavigate() { calls.push('reseat'); },
		dropEmptyClear() { calls.push('drop'); },
		openSolidMenu() { page.solidMenu = { id: 'cube-1' }; calls.push('menu'); },
		closeSolidMenu() { page.solidMenu = null; },
		capture() { calls.push('capture'); },
		draw() { calls.push('draw'); },
		emit(detail: Record<string, unknown>) { calls.push(JSON.stringify(detail)); },
		nearestEdge() { return { body: 'body-1', at: [0, 0, 0], along: [0, 0, 1], points: [] }; },
		solidHit() { return { point: { y: 0 } }; },
		beginOrbit() { page.gesture = { kind: 'orbit', startX: 0, startY: 0, x: 0, y: 0, moved: false }; },
		applySnap(point: unknown) { return point; },
		planePoint() { return { x: 4, y: 2, snapped: '' }; },
		hitEntity() { return 'line-1'; },
		hitFace() { return { id: 'cube-1.side', part: 'cube-1', start: [0, 0, 0], triangle: 0 }; },
		hitEnd() { return null; },
		hitPoint() { return 'p0'; },
		handleHit() { return 'sphere'; },
		axisAim() { return { dir: [1, 0, 0], origin: [0, 0, 0], world: [1, 0, 0] }; },
		partPlaneZ() { return 0; },
		stylePivot() { calls.push('pivot'); },
		movedBy() { return ['p0']; },
		drawingTool() { return true; },
		addCurveHandle() { return false; },
		placeDraw() { calls.push('place'); },
		publishPresence() { calls.push('presence'); },
		reportCursor() { calls.push('cursor'); },
		previewShape() { calls.push('preview'); },
		hoverEdgeAt() { calls.push('edge'); },
		hoverHandle() { calls.push('handle'); },
		placeSnapMarker() { calls.push('snap'); },
		previewMove() { calls.push('previewMove'); },
		previewShift() { calls.push('shift'); },
		previewDrag() { calls.push('drag'); },
		axisSlide() { return 2; },
		millimetres(value: number) { return value; },
		trackMeasure() { calls.push('measure'); },
		measureSnap() { return { x: 1, y: 2, z: 3, kind: 'point', snap: 'grid' }; },
		furthestParent(id: string) { return id; },
		noteEmptyClick() { calls.push('empty'); },
		abortMove() { calls.push('abort'); },
		posedMove() { return { landed: { x: 5, y: 1, z: 0, rx: 0, rz: 10, note: '' }, pivot: null }; },
		hideReadout() { calls.push('hide'); },
		applyPlacements() { calls.push('apply'); },
		dragPivot() { calls.push('dragPivot'); },
		sketchFrame() { return null; },
		rayOnPlane() { return { x: 1, y: 2, z: 0 }; },
		modelPoint() { return { x: 1, y: 2, z: 0 }; },
		dispatchEvent() { return true; },
		updateTemplate() { calls.push('update'); },
	};
	return { page, calls };
}

test('pointer gestures cover touch, pan, move, pick, and measure', async () => {
	const job = document.createElement('cad-view-pointer') as Job;
	const { page } = stubPage();
	job.page = page;
	page.disarmTouchHold = () => job.disarmTouchHold();
	job.armTouchHold(pointer({ pointerType: 'touch' }));
	job.disarmTouchHold();
	job.armTouchHold(pointer({ pointerType: 'touch' }));
	page.touches = new Map([[1, true]]);
	job.finishTouchHold(2, 40, 40);
	job.finishTouchHold(1, 40, 40);
	page.sketchAnchor = { tool: 'line' };
	page.touches = new Map([[1, true]]);
	job.armTouchHold(pointer({ pointerType: 'touch' }));
	job.finishTouchHold(1, 40, 40);
	page.sketchAnchor = null;
	page.touches = new Map();
	job.finishTouchHold(1, 40, 40);
	page.touches = new Map([[1, true], [2, true]]);
	job.armTouchHold(pointer({ pointerType: 'touch' }));
	job.finishTouchHold(1, 40, 40);

	job.pointerDown(pointer({ pointerType: 'touch', button: 0 }));
	page.touches = new Map([[1, true], [2, true]]);
	job.pointerDown(pointer({ pointerType: 'touch', button: 0 }));
	page.touches = new Map();
	page.sketchAnchor = { tool: 'line' };
	job.pointerDown(pointer({ button: 2 }));
	page.sketchAnchor = null;
	page.gesture = { kind: 'move' };
	job.pointerDown(pointer({ button: 2 }));
	page.gesture = null;
	job.pointerDown(pointer({ button: 2 }));
	job.pointerDown(pointer({ button: 1 }));

	page.edgePick = 'fillet';
	job.pointerDown(pointer({ button: 0 }));
	page.edgePick = '';
	page.measuring = true;
	page.solidHit = () => null;
	job.pointerDown(pointer({ button: 0 }));
	page.solidHit = () => ({ point: { y: 0 } });
	job.pointerDown(pointer({ button: 0 }));
	page.measuring = false;
	page.tool = 'line';
	page.sketch = null;
	job.pointerDown(pointer({ button: 0 }));
	page.sketch = { id: 'sketch-1', name: 'Sketch', points: [{ id: 'p0', x: 0, y: 0 }], entities: [{ id: 'line-1', type: 'line' }] };
	page.tool = 'trim';
	page.hitEntity = () => '';
	job.pointerDown(pointer({ button: 0 }));
	page.hitEntity = () => 'line-1';
	job.pointerDown(pointer({ button: 0 }));
	page.tool = 'select';
	job.pointerDown(pointer({ button: 0, shiftKey: true }));
	page.move = 'cube-1';
	page.handleHit = () => 'sphere';
	job.pointerDown(pointer({ button: 0 }));
	page.handleHit = () => 'x';
	job.pointerDown(pointer({ button: 0 }));
	page.handleHit = () => '';
	job.pointerDown(pointer({ button: 0 }));
	page.move = '';
	page.sketching = true;
	page.tool = 'select';
	job.pointerDown(pointer({ button: 0 }));
	page.hitPoint = () => null;
	job.pointerDown(pointer({ button: 0 }));
	page.hitEntity = () => null;
	page.hitFace = () => ({ id: 'cube-1.side', part: 'cube-1', start: [0, 0, 0], triangle: 0 });
	job.pointerDown(pointer({ button: 0 }));
	page.hitFace = () => ({ id: 'plane', part: 'cube-1', start: [0, 0, 0], triangle: 0 });
	job.pointerDown(pointer({ button: 0 }));
	page.hitFace = () => null;
	page.sketching = false;
	page.hitPoint = () => 'p0';
	job.pointerDown(pointer({ button: 0 }));
	page.hitPoint = () => null;
	page.hitEntity = () => 'line-1';
	job.pointerDown(pointer({ button: 0 }));
	page.hitEntity = () => null;
	page.hitEnd = () => ({ id: 'cube-1.end', z: 10, pixels: 4, triangle: 0 });
	page.hitFace = () => ({ id: 'cube-1.end', part: 'cube-1', start: [0, 0, 0], triangle: 0 });
	job.pointerDown(pointer({ button: 0 }));
	page.hitEnd = () => null;
	page.hitFace = () => null;
	job.pointerDown(pointer({ button: 0 }));
	page.hitFace = () => ({ id: 'cube-1.end', part: 'cube-1', start: [0, 0, 0], triangle: 0 });
	job.pointerDown(pointer({ button: 0 }));
	page.tool = 'line';
	page.sketching = true;
	page.sketchAnchor = null;
	page.planePoint = () => ({ x: 1, y: 1, snapped: 'grid' });
	page.hitPoint = () => 'p0';
	job.pointerDown(pointer({ button: 0 }));
	page.hitPoint = () => null;
	page.hitEntity = () => 'line-1';
	job.pointerDown(pointer({ button: 0 }));
	page.hitEntity = () => null;
	page.planePoint = () => ({ x: 1, y: 1 });
	job.pointerDown(pointer({ button: 0 }));
	page.tool = 'curve';
	page.addCurveHandle = () => true;
	job.pointerDown(pointer({ button: 0 }));
	page.addCurveHandle = () => false;
	page.planePoint = () => null;
	job.pointerDown(pointer({ button: 0 }));

	page.gesture = { kind: 'navigate' };
	page.touches = new Map([[1, true], [2, true]]);
	job.pointerMove(pointer({ pointerType: 'touch', clientX: 80, clientY: 80 }));
	page.touches = new Map();
	page.gesture = null;
	page.sketchAnchor = { tool: 'center-arc', end: true };
	job.pointerMove(pointer({ clientX: 50, clientY: 50 }));
	page.sketchAnchor = { tool: 'line' };
	page.planePoint = () => null;
	job.pointerMove(pointer());
	page.planePoint = () => ({ x: 4, y: 2, snapped: 'grid' });
	page.sketchAnchor = null;
	page.gesture = { kind: 'orbit', x: 40, y: 40, startX: 40, startY: 40, moved: false };
	job.pointerMove(pointer({ clientX: 80, clientY: 90 }));
	page.gesture = { kind: 'pan', x: 40, y: 40, startX: 40, startY: 40, moved: false };
	page.solidMenu = { id: 'cube-1' };
	job.pointerMove(pointer({ clientX: 90, clientY: 90 }));
	page.gesture = { kind: 'press' };
	job.pointerMove(pointer());
	page.gesture = { kind: 'pivot' };
	job.pointerMove(pointer());
	page.gesture = { kind: 'move', axis: 'line', id: 'cube-1', moved: false, start: { x: 0, y: 0 } };
	job.pointerMove(pointer({ shiftKey: true }));
	page.gesture = { kind: 'move', axis: 'xy', id: 'cube-1', moved: false, start: { x: 0, y: 0 } };
	job.pointerMove(pointer({ clientX: 80, clientY: 80 }));
	page.planePoint = () => null;
	job.pointerMove(pointer());
	page.planePoint = () => ({ x: 4, y: 2 });
	page.gesture = { kind: 'move', axis: 'z', id: 'cube-1', moved: false, startY: 40, start: { x: 0, y: 0 } };
	job.pointerMove(pointer({ clientY: 10 }));
	page.gesture = { kind: 'move', axis: 'rz', id: 'cube-1', moved: false, startX: 40, start: { x: 0, y: 0 } };
	job.pointerMove(pointer({ clientX: 80 }));
	page.measuring = true;
	page.gesture = null;
	job.pointerMove(pointer());
	page.measuring = false;
	page.edgePick = 'fillet';
	job.pointerMove(pointer());
	page.edgePick = '';
	page.move = 'cube-1';
	job.pointerMove(pointer());
	page.move = '';
	page.sketch = { id: 'sketch-1', points: [{ id: 'p0', x: 0, y: 0, fixed: false }], entities: [] };
	page.sketching = true;
	page.tool = 'line';
	job.pointerMove(pointer());
	page.gesture = { kind: 'pick', origin: { x: 0, y: 0 }, current: { x: 0, y: 0 }, ids: ['p0'], moved: false };
	job.pointerMove(pointer({ clientX: 80, clientY: 80 }));
	page.gesture = { kind: 'drag', id: 'p0', start: { x: 0, y: 0 }, current: { x: 0, y: 0 }, moved: false };
	job.pointerMove(pointer({ clientX: 80, clientY: 80 }));
	page.planePoint = () => null;
	job.pointerMove(pointer());
	page.touchHold = { pointerId: 1, x: 40, y: 40, timer: 0 };
	job.pointerMove(pointer({ pointerType: 'touch', clientX: 80, clientY: 80 }));

	page.planePoint = () => ({ x: 4, y: 2 });
	job.pointerUp(pointer({ pointerType: 'touch' }));
	page.gesture = { kind: 'navigate' };
	page.touches = new Map([[1, true], [2, true]]);
	job.pointerUp(pointer());
	page.touches = new Map();
	page.gesture = { kind: 'navigate' };
	job.pointerUp(pointer());
	page.gesture = { kind: 'pan', moved: true };
	job.pointerUp(pointer({ button: 0 }));
	page.gesture = { kind: 'edge', startX: 40, startY: 40, edge: { body: 'body-1', at: [0, 0, 0], along: [0, 0, 1], points: [], part: 'cube-1' } };
	job.pointerUp(pointer({ clientX: 80, clientY: 80 }));
	page.gesture = { kind: 'edge', startX: 40, startY: 40, edge: { body: 'body-1', at: [0, 0, 0], along: [0, 0, 1], points: [] } };
	job.pointerUp(pointer({ clientX: 41, clientY: 41 }));
	page.gesture = { kind: 'pan', moved: true };
	job.pointerUp(pointer({ button: 2 }));
	page.gesture = { kind: 'pan', moved: false };
	page.move = 'cube-1';
	job.pointerUp(pointer({ button: 2 }));
	page.move = '';
	page.gesture = { kind: 'pan', moved: false };
	job.pointerUp(pointer({ button: 2 }));
	page.gesture = { kind: 'orbit', moved: false };
	job.pointerUp(pointer());
	page.gesture = { kind: 'shift', id: 'cube-1' };
	job.pointerUp(pointer());
	page.sketch = { points: [{ id: 'p0', x: 0, y: 0, fixed: false }] };
	page.gesture = { kind: 'drag', draw: 'line', moved: false, start: { x: 1, y: 1 }, id: 'p0', current: { x: 1, y: 1 } };
	job.pointerUp(pointer());
	page.gesture = { kind: 'drag', draw: '', moved: false, start: { x: 1, y: 1 }, id: 'p0', current: { x: 1, y: 1 } };
	job.pointerUp(pointer());
	page.gesture = { kind: 'drag', draw: '', moved: true, start: { x: 1, y: 1 }, id: 'p0', current: { x: 4, y: 4 } };
	job.pointerUp(pointer());
	page.gesture = { kind: 'pick', moved: true, ids: ['p0'], origin: { x: 0, y: 0 }, current: { x: 3, y: 3 }, entity: 'line-1' };
	job.pointerUp(pointer());
	page.gesture = { kind: 'pick', moved: false, draw: 'line', origin: { x: 1, y: 1 }, entity: 'line-1' };
	job.pointerUp(pointer());
	page.gesture = { kind: 'pick', moved: false, entity: 'line-1' };
	job.pointerUp(pointer());
	page.gesture = { kind: 'pull', startZ: 10, startY: 40, pixels: 4, face: 'cube-1.end', triangle: 0, start: [0, 0, 0] };
	job.pointerUp(pointer({ clientY: 40 }));
	page.gesture = { kind: 'pull', startZ: 10, startY: 40, pixels: 4, face: 'cube-1.end', triangle: 0, start: [0, 0, 0] };
	job.pointerUp(pointer({ clientY: 80 }));
	page.gesture = { kind: 'face', face: 'cube-1.side', part: 'cube-1', start: [0, 0, 0], triangle: 0 };
	job.pointerUp(pointer());
	page.gesture = { kind: 'press', id: 'cube-1', face: 'cube-1.side', start: [0, 0, 0], triangle: 0 };
	job.pointerUp(pointer());
	page.gesture = { kind: 'measure' };
	job.pointerUp(pointer());
	page.measureSnap = () => null;
	page.gesture = { kind: 'measure' };
	job.pointerUp(pointer());
	page.gesture = { kind: 'pivot', moved: true, offset: { x: 1, y: 0, z: 0 }, pivotId: 'cube-1' };
	job.pointerUp(pointer());
	page.gesture = { kind: 'move', moved: false, once: true };
	job.pointerUp(pointer());
	page.gesture = { kind: 'move', moved: true, axis: 'xy', start: { x: 0, y: 0 }, origin: { x: 0, y: 0 }, id: 'cube-1', once: true };
	job.pointerUp(pointer({ shiftKey: true }));
	page.posedMove = () => null;
	page.gesture = { kind: 'move', moved: true, axis: 'xy', start: { x: 0, y: 0 }, origin: {}, id: 'cube-1' };
	job.pointerUp(pointer());
	page.posedMove = () => ({ landed: { x: 5, y: 1, z: 2, rx: 0, rz: 10, note: 'grid' }, pivot: { x: 0, y: 0, z: 0 } });
	page.gesture = { kind: 'move', moved: true, axis: 'line', start: { x: 0, y: 0 }, origin: {}, id: 'cube-1' };
	job.pointerUp(pointer());
	page.gesture = { kind: 'move', moved: true, axis: 'z', start: { x: 0, y: 0 }, origin: {}, id: 'cube-1' };
	job.pointerUp(pointer());
	page.gesture = { kind: 'move', moved: true, axis: 'rx', start: { x: 0, y: 0 }, origin: { rx: 0 }, id: 'cube-1' };
	job.pointerUp(pointer());
	page.gesture = { kind: 'move', moved: true, axis: 'rz', start: { x: 0, y: 0 }, origin: { rz: 0 }, id: 'cube-1' };
	job.pointerUp(pointer());
	page.gesture = null;
	job.pointerUp(pointer());
	job.cancelGesture();
	page.gesture = { kind: 'move' };
	job.abortMove();
	job.emit({ live: '' });
	job.reportCursor(null);
	job.reportCursor({ x: 1.234, y: 2.345, snapped: 'grid' });
	job.reportCursor({ x: 1.234, y: 2.345, snapped: 'grid' });
	page.sketch = { id: 'sketch-1', name: 'Sketch' };
	page.sketching = true;
	job.reportCursor({ x: 3, y: 4 });
	job.publishPresence(null);
	job.publishPresence(null);
	job.publishPresence(pointer());
	page.modelPoint = () => null;
	job.publishPresence(pointer());
	expect(job.modelPoint(pointer())).toBeNull();
	page.camera = {};
	page.tool = 'select';
	page.sketching = false;
	page.move = '';
	expect(job.modelPoint(pointer())).toBeNull();
	const canvas = document.createElement('canvas');
	canvas.className = 'gl';
	canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0, toJSON: () => ({}) });
	page.shadowRoot = { querySelector: () => canvas };
	page.dragPlaneZ = () => 0;
	job.modelPoint(pointer({ clientX: 400, clientY: 300 }));
	page.tool = 'line';
	page.sketchFrame = () => ({ origin: [0, 0, 0], normal: [0, 0, 1] });
	job.modelPoint(pointer());
});
