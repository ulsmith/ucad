import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from 'three-mesh-bvh';
import { prismBounds } from '@/kernel/shapeAnchor';
import { posedSketchFrame } from '@/kernel/sketchPose';
import { owningFeature, resolveHitId } from './facePick';
import { isMovableSolid, parentChain } from '@/library/localShape';
import { applyPlacement } from '@/library/placement';
import { carryPlacement, placementMatrix } from '@/kernel/placementMath';
import { boundsCenter, settledPose, worldPivot } from '@/kernel/compoundMove';
import { axisSnap, describeMeasure, formatMeasure, roundMeasure } from '@/kernel/measure';
import { boundsAt, compose, snapMove, unrotate } from './moveSnap';
import { advanceSweep, arcCrown, arcPath, centerArc, circleHits, onUniformArc, sagittaOf, segmentCircleHits, uniformCircle } from '@/kernel/arcBend';
import { curveSamples } from '@/kernel/curve';
import { draggedSizes, isCombo, itemEntities, itemOwning, itemPoints, itemRef, joinedPointIds, layoutSketch, parseItemRef, polygonCorners } from '@/library/sketchItems';
import '../common/context-menu';
import { selectChoices } from '../common/context-menu';
import { projectionName } from '@/service/projection';
import { sceneColors, themeName } from '@/library/theme';

const geometryPrototype = THREE.BufferGeometry.prototype as THREE.BufferGeometry & {
	computeBoundsTree?: (options?: { indirect?: boolean }) => void;
	disposeBoundsTree?: () => void;
};
geometryPrototype.computeBoundsTree = computeBoundsTree;
geometryPrototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

const lodGeometry = new THREE.BoxGeometry(1, 1, 1);
lodGeometry.userData.keep = true;
const lodMaterial = new THREE.MeshBasicMaterial({ color: sceneColors().solid });
lodMaterial.userData.keep = true;
const scratchMatrix = new THREE.Matrix4();
const scratchWorld = new THREE.Matrix4();
const scratchPoint = new THREE.Vector3();
const compassOffset = new THREE.Vector3();
const compassClear = new THREE.Color();
const compassBox = 154;
const compassDistance = 3.4;
const turnStep = (15 * Math.PI) / 180;
const nudgeStep = 48;
const scratchSphere = new THREE.Sphere();
const gridPoint = new THREE.Vector3();
const gridBox = new THREE.Box3();
const gridMatrix = new THREE.Matrix4();
const gridWorld = new THREE.Matrix4();
const hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

/** One document's camera, so a refresh opens on the view you left. */
type WorkspaceView = {
	position: [number, number, number];
	target: [number, number, number];
	up: [number, number, number];
	zoom: number;
	height: number;
};

const viewStorageKey = 'cad-views';
const viewKeep = 40;

type ViewEntry = { id: string; view: WorkspaceView };

function viewVec(value: unknown): [number, number, number] | null {
	if (!Array.isArray(value) || value.length !== 3) return null;
	const numbers = value.map(Number);

	if (numbers.some((n) => !Number.isFinite(n) || Math.abs(n) > 1e6)) return null;

	return [numbers[0], numbers[1], numbers[2]];
}

function storedCamera(value: unknown): WorkspaceView | null {
	if (!value || typeof value !== 'object') return null;
	const raw = value as Partial<WorkspaceView>;
	const position = viewVec(raw.position);
	const target = viewVec(raw.target);
	const up = viewVec(raw.up);
	const zoom = Number(raw.zoom);
	const height = Number(raw.height);

	if (!position || !target || !up) return null;

	if (!Number.isFinite(zoom) || zoom < 1e-3 || zoom > 1e4) return null;

	if (!Number.isFinite(height) || height < 0 || height > 1e6) return null;

	const span = Math.hypot(position[0] - target[0], position[1] - target[1], position[2] - target[2]);

	if (span < 1e-4) return null;

	return { position, target, up, zoom, height };
}

function readStoredViews(): ViewEntry[] {
	try {
		const parsed = JSON.parse(localStorage.getItem(viewStorageKey) || '[]');

		if (!Array.isArray(parsed)) return [];

		return parsed.flatMap((entry) => {
			if (!entry || typeof entry.id !== 'string' || !entry.id) return [];
			const view = storedCamera(entry.view);
			return view ? [{ id: entry.id, view }] : [];
		});
	} catch {
		return [];
	}
}

/** The view saved for this document, or null when it has never been framed. */
function storedView(id: string): WorkspaceView | null {
	if (!id) return null;
	return readStoredViews().find((entry) => entry.id === id)?.view || null;
}

/** Remembers this document's view and drops the oldest ones past the cap. */
function storeView(id: string, view: WorkspaceView): void {
	const clean = storedCamera(view);

	if (!id || !clean) return;

	const next = readStoredViews().filter((entry) => entry.id !== id);
	next.push({ id, view: clean });
	while (next.length > viewKeep) next.shift();
	try {
		localStorage.setItem(viewStorageKey, JSON.stringify(next));
	} catch {
		// A private window can refuse storage. The view still holds for this visit.
	}
}

/**
 * @view @component CadViewViewport
 *
 * The WebGL view. It draws the solid and the sketch. It does not own features.
 */
class CadViewport extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewViewport');
		this.mesh = null;
		this.layer = null;
		this.sketch = null;
		this.sketching = false;
		this.concealed = [];
		this.tool = 'select';
		this.selection = { points: [], entities: [] };
		this.ends = [];
		this.compassOpacity = 1;
		this.compassFade = false;
		this.revision = 0;
		this.preview = null;
		this.gesture = null;
		this.drafts = [];
		this.face = '';
		this.faceStart = null;
		this.faceTriangle = null;
		this.bodies = [];
		this.ghosts = [];
		this.move = '';
		this.placer = null;
		this.placerToken = '';
		this.bodyObjects = new Map();
		this.hover = null;
		this.company = [];
		this.presenceKey = '';
		this.edgePick = '';
		this.edgeFeature = '';
		this.hoverEdge = null;
		this.hoverEdgeKey = '';
		this.snapMarker = null;
		this.renderer = null;
		this.scene = null;
		this.camera = null;
		this.controls = null;
		this.documentId = '';
		this.assembly = false;
		this.viewPart = '';
		this.viewTimer = 0;
		this.restoring = false;
	}

	static get observedProperties() {
		return ['mesh', 'layer', 'sketch', 'sketching', 'sheets', 'drafts', 'tool', 'selection', 'ends', 'compassFade', 'revision', 'face', 'faceStart', 'faceTriangle', 'placements', 'bodies', 'features', 'parameters', 'ghosts', 'move', 'placer', 'picked', 'clip', 'measure', 'measuring', 'section', 'sectionAt', 'sectionAxis', 'edgePick', 'edgeFeature', 'edgeMarks', 'grids', 'company', 'documentId', 'assembly', 'concealed'];
	}

	static template(this: CadViewport) {
		return html`
			<style>
				:host { display: block; position: relative; width: 100%; height: 100%; background: var(--cad-canvas); }
				canvas.gl { display: block; width: 100%; height: 100%; touch-action: none; }
				.readout {
					position: absolute;
					z-index: 2;
					margin: 0;
					padding: 4px 8px;
					transform: translate(-50%, -130%);
					background: var(--cad-panel-float);
					color: var(--cad-measure);
					border: 1px solid var(--cad-accent);
					border-radius: 4px;
					font-size: 12px;
					pointer-events: none;
					white-space: nowrap;
				}
			</style>
			<canvas class="gl"></canvas>
			<p class="readout" hidden></p>
			<cad-context-menu .open=${!!this.solidMenu} .x=${this.solidMenu?.x || 0} .y=${this.solidMenu?.y || 0} .items=${this.solidMenuItems()} @pick=${(event: CustomEvent) => this.pickSolidMenu(event.detail.id)} @close=${() => this.closeSolidMenu()}></cad-context-menu>
		`;
	}

	propertyChanged(name) {
		if (name === 'documentId') {
			this.showDocument(String(this.documentId || ''));
			return;
		}
		if (name === 'sketch' || name === 'revision' || name === 'tool') {
			if (name === 'tool') this.sketchAnchor = null;
			if (this.gesture?.kind !== 'move') {
				this.preview = null;
				this.gesture = null;
			}
			if (name === 'sketch' || name === 'tool') this.sketchLock();
		}
		if (name === 'sketching') this.sketchLock();
		if (name === 'section' || name === 'sectionAt' || name === 'sectionAxis') {
			this.applyClip();
			return;
		}
		if (name === 'measure' || name === 'measuring') {
			if (!this.measuring) {
				this.measureHover = null;
				this.measureLive = '';
			}
			this.draw();
			return;
		}
		if (name === 'edgePick' && !this.edgePick) {
			this.hoverEdge = null;
			this.hoverEdgeKey = '';
			this.style.cursor = '';
		}
		if (name === 'edgeFeature') return;
		if (name === 'clip') {
			if (this.solidMenu) this.updateTemplate();
			return;
		}
		if (name === 'move') {
			this.style.cursor = this.move ? 'move' : '';
			if (!this.move) this.abortMove();
			return;
		}
		if (name === 'placements' || name === 'placer') {
			this.applyPlacements();
			this.syncPlacer();
			if (this.gesture?.kind === 'move' && this.gesture.moved) this.previewMove(this.gesture.id, this.gesture.dx || 0, this.gesture.dy || 0, this.gesture);
			return;
		}
		if (name === 'ends') return;
		if (name === 'edgeMarks') {
			this.drawEdges();
			return;
		}
		if (name === 'company') {
			this.syncCompany();
			return;
		}
		this.draw();
	}

	templateUpdated() {
		if (!this.renderer) this.mount();
		this.sketchLock();
		this.draw();
	}

	panBed(event) {
		if (!this.controls?.enabled || event.ctrlKey || event.buttons !== 1 || !trackpadPan(event)) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		this.controls._pan(event.deltaX, event.deltaY);
		this.controls.update();
	}

	disconnected() {
		this.disarmTouchHold();
		this.dropEmptyClear();
		this.flushView();
		this.stopTurn();
		this.stopNudge();
		const canvas = this.shadowRoot?.querySelector('canvas.gl');
		if (canvas && this.onWheel) canvas.removeEventListener('wheel', this.onWheel, true);
		if (this.onWindowPointerUp) window.removeEventListener('pointerup', this.onWindowPointerUp);
		if (this.onWindowPointerCancel) window.removeEventListener('pointercancel', this.onWindowPointerCancel);
		if (this.onTheme) window.removeEventListener('cad-theme', this.onTheme);
		if (this.onProjection) window.removeEventListener('cad-projection', this.onProjection);
		if (this.onPageHide) window.removeEventListener('pagehide', this.onPageHide);
		if (this.onHide) document.removeEventListener('visibilitychange', this.onHide);
		if (this.onViewChange) this.controls?.removeEventListener('change', this.onViewChange);
		if (this.frame) cancelAnimationFrame(this.frame);
		this.observer?.disconnect();
		this.controls?.dispose();
		this.compassTarget?.dispose();
		this.compassTarget = null;
		this.compassQuad?.geometry?.dispose();
		this.compassQuad?.material?.dispose();
		this.renderer?.dispose();
		this.renderer = null;
	}

	mount() {
		const canvas = this.shadowRoot.querySelector('canvas.gl');
		if (!canvas) return;
		this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
		this.renderer.localClippingEnabled = true;
		this.renderer.setPixelRatio(window.devicePixelRatio || 1);
		this.renderer.setClearColor(sceneColors().clear);
		this.onTheme = () => this.applySceneTheme();
		window.addEventListener('cad-theme', this.onTheme);
		this.onProjection = () => this.useProjection(projectionName());
		window.addEventListener('cad-projection', this.onProjection);
		this.scene = new THREE.Scene();
		this.camera = this.viewCamera(projectionName());
		this.camera.position.set(90, 70, 110);
		this.seatCamera(this.camera);
		this.controls = new OrbitControls(this.camera, canvas);
		this.controls.enableDamping = true;
		this.controls.dampingFactor = 0.22;
		this.controls.rotateSpeed = 1.7;
		this.controls.zoomSpeed = 1.35;
		this.controls.zoomToCursor = true;
		this.controls.panSpeed = 1.3;
		this.onViewChange = () => this.queueView();
		this.onPageHide = () => this.flushView();
		this.onHide = () => {
			if (document.visibilityState === 'hidden') this.flushView();
		};
		this.controls.addEventListener('change', this.onViewChange);
		window.addEventListener('pagehide', this.onPageHide);
		document.addEventListener('visibilitychange', this.onHide);
		this.viewPart = String(this.documentId || this.viewPart || '');
		if (this.viewPart) this.recallView();
		this.scene.add(new THREE.AmbientLight(0xffffff, 0.55));
		const light = new THREE.DirectionalLight(0xffffff, 1.1);
		light.position.set(40, 80, 60);
		this.scene.add(light);
		this.fitGrid();
		this.compass = compassScene();
		this.compassCamera = new THREE.PerspectiveCamera(40, 1, 0.1, 10);
		this.touches = new Map();
		canvas.addEventListener('pointerdown', (event) => this.pointerDown(event), true);
		canvas.addEventListener('contextmenu', (event) => {
			event.preventDefault();
			event.stopPropagation();
		});
		canvas.addEventListener('pointermove', (event) => this.pointerMove(event));
		canvas.addEventListener('pointerleave', () => {
			this.reportCursor(null);
			this.publishPresence(null);
		});
		canvas.addEventListener('pointerup', (event) => this.pointerUp(event));
		canvas.addEventListener('pointercancel', (event) => this.pointerCancel(event));
		this.onWheel = (event) => this.panBed(event);
		canvas.addEventListener('wheel', this.onWheel, { capture: true, passive: false });
		this.onWindowPointerUp = (event) => {
			if (this.gesture) this.pointerUp(event);
		};
		this.onWindowPointerCancel = () => {
			if (this.gesture) this.cancelGesture();
		};
		window.addEventListener('pointerup', this.onWindowPointerUp);
		window.addEventListener('pointercancel', this.onWindowPointerCancel);
		this.resize();
		this.observer = new ResizeObserver(() => this.resize());
		this.observer.observe(this);
		this.tick();
	}

	applySceneTheme() {
		this.renderer?.setClearColor(sceneColors().clear);
		lodMaterial.color.set(sceneColors().solid);
		this.bodyObjects = new Map();
		this.draw();
	}

	/** Switches the saved camera when the open part or assembly changes. */
	showDocument(id) {
		if (!this.camera) {
			this.viewPart = id;
			return;
		}
		if (id === this.viewPart) return;
		const previous = this.viewPart;
		this.flushView();
		this.viewPart = id;
		if (this.recallView()) return;
		if (previous) this.homeView();
	}

	/** Writes the current angle, zoom, and pan for the document on screen. */
	keepView(id) {
		if (!id || this.restoring || !this.camera || !this.controls) return;
		const camera = this.camera;
		const target = this.controls.target;
		storeView(id, {
			position: [camera.position.x, camera.position.y, camera.position.z],
			target: [target.x, target.y, target.z],
			up: [camera.up.x, camera.up.y, camera.up.z],
			zoom: camera.zoom || 1,
			height: camera.isOrthographicCamera ? camera.top - camera.bottom : 0,
		});
	}

	queueView() {
		if (this.restoring || !this.viewPart || !this.camera) return;
		const id = this.viewPart;
		if (this.viewTimer) clearTimeout(this.viewTimer);
		this.viewTimer = window.setTimeout(() => {
			this.viewTimer = 0;
			if (id === this.viewPart) this.keepView(id);
		}, 300);
	}

	flushView() {
		if (this.viewTimer) clearTimeout(this.viewTimer);
		this.viewTimer = 0;
		this.keepView(this.viewPart);
	}

	recallView() {
		const shot = storedView(this.viewPart);
		if (!shot || !this.camera || !this.controls) return false;
		this.applyView(shot);
		return true;
	}

	applyView(shot) {
		const camera = this.camera;
		const controls = this.controls;
		if (!camera || !controls) return;
		this.restoring = true;
		camera.up.set(shot.up[0], shot.up[1], shot.up[2]);
		if (camera.up.lengthSq() < 1e-8) camera.up.set(0, 1, 0);
		controls.target.set(shot.target[0], shot.target[1], shot.target[2]);
		camera.position.set(shot.position[0], shot.position[1], shot.position[2]);
		camera.zoom = shot.zoom;
		if (camera.isOrthographicCamera && shot.height > 0) {
			const aspect = (this.clientWidth || 1) / (this.clientHeight || 1);
			camera.top = shot.height / 2;
			camera.bottom = -shot.height / 2;
			camera.left = -(shot.height * aspect) / 2;
			camera.right = (shot.height * aspect) / 2;
		}
		camera.lookAt(controls.target);
		camera.updateProjectionMatrix();
		if (controls._sphericalDelta) controls._sphericalDelta.set(0, 0, 0);
		if (controls._panOffset) controls._panOffset.set(0, 0, 0);
		controls.update();
		this.resize();
		this.restoring = false;
	}

	/** The first look at a document: the same corner the view used to open on. */
	homeView() {
		if (!this.camera || !this.controls) return;
		this.restoring = true;
		this.controls.target.set(0, 0, 0);
		this.camera.up.set(0, 1, 0);
		this.camera.zoom = 1;
		this.camera.position.set(90, 70, 110);
		this.seatCamera(this.camera);
		if (this.controls._sphericalDelta) this.controls._sphericalDelta.set(0, 0, 0);
		if (this.controls._panOffset) this.controls._panOffset.set(0, 0, 0);
		this.controls.update();
		this.resize();
		this.restoring = false;
	}

	resize() {
		if (!this.renderer || !this.camera) return;
		const width = this.clientWidth || 1;
		const height = this.clientHeight || 1;
		this.renderer.setSize(width, height, false);
		const aspect = width / height;
		if (this.camera.isOrthographicCamera) {
			const viewHeight = this.camera.top - this.camera.bottom;
			this.camera.left = -(viewHeight * aspect) / 2;
			this.camera.right = (viewHeight * aspect) / 2;
		} else this.camera.aspect = aspect;
		this.camera.updateProjectionMatrix();
	}

	/** Perspective is a 40° lens. Parallel is an orthographic camera, so height does not change size. */
	viewCamera(name) {
		if (name === 'parallel') return new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2000);
		return new THREE.PerspectiveCamera(40, 1, 0.1, 2000);
	}

	/** Matches the new camera to the current picture, then keeps that scale when the window changes. */
	seatCamera(camera, from = null) {
		const target = this.controls?.target || new THREE.Vector3();
		const distance = Math.max(camera.position.distanceTo(target), 1);
		const aspect = (this.clientWidth || 1) / (this.clientHeight || 1);
		if (camera.isOrthographicCamera) {
			const fov = from?.isPerspectiveCamera ? from.fov : 40;
			const viewHeight = from?.isOrthographicCamera
				? (from.top - from.bottom) / Math.max(from.zoom, 1e-6)
				: 2 * distance * Math.tan((fov * Math.PI) / 360);
			camera.zoom = 1;
			camera.top = viewHeight / 2;
			camera.bottom = -viewHeight / 2;
			camera.left = -(viewHeight * aspect) / 2;
			camera.right = (viewHeight * aspect) / 2;
		} else if (from?.isOrthographicCamera) {
			const viewHeight = (from.top - from.bottom) / Math.max(from.zoom, 1e-6);
			const nextDistance = viewHeight / (2 * Math.tan((40 * Math.PI) / 360));
			const direction = camera.position.clone().sub(target);
			if (direction.lengthSq() < 1e-8) direction.set(90, 70, 110);
			camera.position.copy(target).add(direction.normalize().multiplyScalar(Math.max(nextDistance, 1)));
			camera.fov = 40;
			camera.aspect = aspect;
		}
		camera.lookAt(target);
		camera.updateProjectionMatrix();
	}

	useProjection(name) {
		if (!this.camera || !this.controls) return;
		const parallel = name === 'parallel';
		if (parallel === !!this.camera.isOrthographicCamera) return;
		const next = this.viewCamera(name);
		next.position.copy(this.camera.position);
		next.up.copy(this.camera.up);
		this.seatCamera(next, this.camera);
		this.camera = next;
		this.controls.object = next;
		if (this.controls._sphericalDelta) this.controls._sphericalDelta.set(0, 0, 0);
		if (this.controls._panOffset) this.controls._panOffset.set(0, 0, 0);
		this.resize();
		this.controls.update();
	}

	tick() {
		if (!this.renderer) return;
		this.controls.update();
		this.updateLod();
		const width = this.clientWidth || 1;
		const height = this.clientHeight || 1;
		this.renderer.setScissorTest(false);
		this.renderer.setViewport(0, 0, width, height);
		this.renderer.render(this.scene, this.camera);
		this.paintCompass(width, height);
		this.frame = requestAnimationFrame(() => this.tick());
	}

	draw() {
		if (!this.keepSolid()) this.drawSolid();
		else this.clearOverlay();
		this.drawGhosts();
		this.syncPlacer();
		this.drawPick();
		this.drawEdges();
		this.drawSketch();
		this.placeSnapMarker();
		this.drawMeasure();
		this.refreshMeasureHover();
		this.applyClip();
		if (this.gesture?.kind === 'move' && this.gesture.moved) this.previewMove(this.gesture.id, this.gesture.dx || 0, this.gesture.dy || 0, this.gesture);
		else this.syncPivot();
		this.syncCompany();
		this.fitGrid();
	}

	fitGrid() {
		if (!this.scene) return;
		const cell = 10;
		const base = 100;
		let reach = 0;
		const take = (object) => {
			if (!object?.visible) return;
			if (object.isInstancedMesh) {
				if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
				const local = object.geometry.boundingBox;
				if (!local) return;
				object.updateWorldMatrix(true, false);
				for (let index = 0; index < object.count; index++) {
					object.getMatrixAt(index, gridMatrix);
					gridWorld.multiplyMatrices(object.matrixWorld, gridMatrix);
					reach = groundReach(reach, local, gridWorld);
				}
				return;
			}
			object.updateWorldMatrix(true, true);
			gridBox.setFromObject(object);
			if (gridBox.isEmpty()) return;
			reach = Math.max(reach, Math.abs(gridBox.min.x), Math.abs(gridBox.max.x), Math.abs(gridBox.min.z), Math.abs(gridBox.max.z));
		};
		if (this.group) {
			for (const child of this.group.children) {
				const kind = child.userData?.kind;
				if (kind === 'highlight' || kind === 'edge' || kind === 'lod' || kind === 'company') continue;
				take(child);
			}
		}
		const half = Math.max(base, Math.ceil((reach + 0.001) / cell) * cell);
		const planes = this.gridPlanes();
		const colors = sceneColors();
		const key = `${themeName()}:${half}:${planes.xy ? 'xy' : ''}${planes.xz ? 'xz' : ''}${planes.yz ? 'yz' : ''}`;
		if (this.grid?.userData?.key === key) return;
		if (this.grid) {
			this.scene.remove(this.grid);
			disposeObject(this.grid);
		}
		const group = new THREE.Group();
		group.userData.key = key;
		group.userData.half = half;
		const count = (half * 2) / cell;
		if (planes.xy) group.add(new THREE.GridHelper(half * 2, count, colors.grid, colors.gridMinor));
		if (planes.xz) {
			const front = new THREE.GridHelper(half * 2, count, colors.grid, colors.gridMinor);
			front.rotation.x = Math.PI / 2;
			group.add(front);
		}
		if (planes.yz) {
			const side = new THREE.GridHelper(half * 2, count, colors.grid, colors.gridMinor);
			side.rotation.z = Math.PI / 2;
			group.add(side);
		}
		this.grid = group;
		this.scene.add(group);
	}

	gridPlanes() {
		const planes = this.grids || {};
		return {
			xy: planes.xy !== false,
			xz: !!planes.xz,
			yz: !!planes.yz,
		};
	}

	drawSolid() {
		this.snapMarker = null;
		this.bodyObjects = new Map();
		if (!this.scene) return;
		if (this.group) {
			this.scene.remove(this.group);
			disposeObject(this.group);
			this.group = null;
		}
		this.group = new THREE.Group();
		this.group.rotation.x = -Math.PI / 2;
		this.scene.add(this.group);
		const bodies = (this.bodies || []).filter((body) => body.mesh?.positions?.length);
		if (bodies.length) {
			this.solid = null;
			this.edges = null;
			const groups = new Map();
			for (const body of bodies) {
				const key = `${meshKey(body.mesh)}:${paintKey(body)}`;
				const list = groups.get(key) || [];
				list.push(body);
				groups.set(key, list);
			}
			for (const list of groups.values()) {
				if (list.length > 1) this.addInstances(list);
				else this.addBody(list[0]);
			}
			return;
		}
		if (!this.mesh?.positions?.length) return;
		const geometry = meshGeometry(this.mesh);
		const solid = new THREE.Mesh(geometry, solidMaterial(false));
		const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 20), new THREE.LineBasicMaterial({ color: sceneColors().accent }));
		const box = lodBox(this.mesh);
		solid.userData.kind = 'solid';
		solid.userData.solidRoot = true;
		solid.userData.edges = edges;
		solid.userData.lod = box;
		edges.userData.solidRoot = true;
		box.userData.solidRoot = true;
		this.solid = solid;
		this.edges = edges;
		this.group.add(solid);
		this.group.add(edges);
		this.group.add(box);
	}

	addInstances(bodies) {
		const geometry = meshGeometry(bodies[0].mesh);
		const paint = bodyPaint(bodies[0]);
		const solid = new THREE.InstancedMesh(geometry, solidMaterial(false, paint), bodies.length);
		const bounds = meshBounds(bodies[0].mesh);
		const boxLocal = new THREE.Matrix4().makeScale(Math.max(bounds.sx, 0.01), Math.max(bounds.sy, 0.01), Math.max(bounds.sz, 0.01));
		boxLocal.setPosition(bounds.cx, bounds.cy, bounds.cz);
		const full = new Float32Array(bodies.length * 16);
		const boxes = new Float32Array(bodies.length * 16);
		const lodMaterialForBodies = lodMaterial.clone();
		lodMaterialForBodies.color.set(paint);
		const lod = new THREE.InstancedMesh(lodGeometry, lodMaterialForBodies, bodies.length);
		lod.userData = { kind: 'lod', solidRoot: true };
		lod.visible = false;
		const matrix = new THREE.Matrix4();
		const boxMatrix = new THREE.Matrix4();
		bodies.forEach((body, index) => {
			writePlacement(matrix, body.placement);
			solid.setMatrixAt(index, matrix);
			matrix.toArray(full, index * 16);
			boxMatrix.multiplyMatrices(matrix, boxLocal);
			boxMatrix.toArray(boxes, index * 16);
			lod.setMatrixAt(index, hiddenMatrix);
			this.bodyObjects.set(body.id, { isInstance: true, mesh: solid, index, userData: { id: body.id, mesh: body.mesh, placement: body.placement } });
		});
		solid.userData = { kind: 'solid', solidRoot: true, bodies, full, boxes, boxLocal, lod };
		solid.frustumCulled = false;
		solid.instanceMatrix.needsUpdate = true;
		lod.instanceMatrix.needsUpdate = true;
		this.group.add(solid);
		this.group.add(lod);
	}

	addBody(body) {
		const holder = new THREE.Group();
		holder.userData = { id: body.id, mesh: body.mesh, placement: body.placement, solidRoot: true };
		applyPlacement(holder, body.placement);
		const geometry = meshGeometry(body.mesh);
		const solid = new THREE.Mesh(geometry, solidMaterial(false, bodyPaint(body)));
		solid.userData.kind = 'solid';
		const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 20), new THREE.LineBasicMaterial({ color: sceneColors().accent }));
		holder.add(solid);
		holder.add(edges);
		holder.add(lodBox(body.mesh, bodyPaint(body)));
		this.group.add(holder);
		this.bodyObjects.set(body.id, holder);
	}

	applyPlacements() {
		if (!this.bodyObjects?.size) return;
		const byBody = new Map();
		for (const placed of this.placements || []) {
			if (!placed.bodyId || byBody.has(placed.bodyId)) continue;
			byBody.set(placed.bodyId, placed);
		}
		for (const [id, holder] of this.bodyObjects) {
			const placed = byBody.get(id);
			const body = (this.bodies || []).find((item) => item.id === id);
			if (!body) continue;
			const pose = placed && !placed.local ? placed : body.placement || holder.userData?.placement;
			if (!pose) continue;
			if (holder.isInstance) writeInstance(holder, pose);
			else applyPlacement(holder, pose);
		}
		this.fitGrid();
	}

	drawPick() {
		this.clearHighlights();
		if (!this.group) return;
		if (this.bodyObjects?.size) {
			this.markPicked();
			if (this.face) this.markFace();
			return;
		}
		const picked = this.picked || [];
		if (picked.length && this.mesh) {
			const indices = selectionIndices(this.mesh, picked, false, this.primitiveBoxes({ features: (this.features || []).map((feature) => feature.id) }));
			if (indices) {
				this.group.add(markMesh(this.mesh, indices, selectionMaterial()));
				this.group.add(selectionEdges(this.mesh, indices));
			}
		}
		if (!this.face || !this.mesh?.groups?.length) return;
		const highlight = highlightGeometry(this.mesh, this.face, this.faceStart, this.faceTriangle);
		if (!highlight) return;
		const mark = new THREE.Mesh(highlight, highlightMaterial());
		mark.userData.kind = 'highlight';
		this.group.add(mark);
	}

	markPicked() {
		const wanted = new Set(this.picked || []);
		if (!wanted.size) return;
		for (const body of this.bodies || []) {
			if (!body.mesh?.indices?.length) continue;
			const features = body.features || [];
			const merged = (this.features || []).some((feature) => feature.type === 'merge' && features.includes(feature.id));
			const owned = [...wanted].some((id) => body.id === id || body.id.startsWith(`${id}:`));
			const whole = owned || (features.length > 0 && features.every((id) => wanted.has(id)));
			const chosen = whole ? features : features.filter((id) => wanted.has(id));
			if (!whole && !chosen.length) continue;
			const indices = selectionIndices(body.mesh, chosen, whole || wanted.has(body.id), this.primitiveBoxes(body), merged);
			if (indices) {
				this.attachMark(body, markMesh(body.mesh, indices, selectionMaterial()));
				this.attachMark(body, selectionEdges(body.mesh, indices));
			}
			if (whole) continue;
			for (const id of chosen) {
				if (namedOnMesh(body.mesh, id)) continue;
				const feature = (this.features || []).find((item) => item.id === id);
				const shape = feature ? selectionShape(feature, this.parameters || {}) : null;
				if (shape) this.attachMark(body, shape);
			}
		}
	}

	markFace() {
		const featureId = String(this.face || '').split('.')[0];
		for (const body of this.bodies || []) {
			const indices = groupIndices(body.mesh, this.face, this.faceStart);
			if (!indices) continue;
			const boxes = this.mergedBody(body) ? this.primitiveBoxes(body) : [];
			if (boxes.length > 1) {
				const owner = triangleOwner(body.mesh, indices, boxes);
				if (owner && owner !== featureId) continue;
			}
			this.attachMark(body, markMesh(body.mesh, indices, highlightMaterial()));
		}
	}

	primitiveBoxes(body) {
		const wanted = new Set(body?.features || []);
		const parameters = this.parameters || {};
		const boxes = [];
		for (const feature of this.features || []) {
			if (wanted.size && !wanted.has(feature.id)) continue;
			const box = primitiveBox(feature, parameters);
			if (box) boxes.push(box);
		}
		return boxes;
	}

	attachMark(body, mark) {
		const holder = this.bodyObjects?.get(body.id);
		if (holder && !holder.isInstance && typeof holder.add === 'function') {
			holder.add(mark);
			return;
		}
		const placed = (this.placements || []).find((item) => item.bodyId === body.id);
		const pose = placed && !placed.local ? placed : body.placement;
		applyPlacement(mark, pose);
		this.group.add(mark);
	}

	clearHighlights() {
		this.clearKind('highlight');
	}

	clearKind(kind) {
		const drop = (object) => {
			const gone = (object.children || []).filter((child) => child.userData?.kind === kind);
			for (const child of gone) {
				object.remove(child);
				disposeObject(child);
			}
		};
		if (this.group) drop(this.group);
		if (!this.bodyObjects) return;
		for (const holder of this.bodyObjects.values()) {
			if (typeof holder.add === 'function') drop(holder);
		}
	}

	drawEdges() {
		this.clearKind('edge');
		if (!this.group) return;
		const pickedId = (this.picked || [])[(this.picked || []).length - 1] || '';
		const feature = (this.features || []).find((item) => item.id === pickedId);
		if (feature?.edges?.length) {
			const body = (this.bodies || []).find((item) => item.features?.includes(feature.id));
			const marks = new Set(this.edgeMarks || []);
			if (body) {
				for (const pick of feature.edges) {
					const marked = marks.has(pick.id);
					this.addEdgeLine(body, edgeTick(pick.at, pick.along, marked ? 18 : 6), marked ? sceneColors().accent : sceneColors().sketchActive);
					if (marked) this.addEdgeDot(body, pick.at, sceneColors().accent);
				}
			}
		}
		if (this.edgePick && this.hoverEdge?.points) {
			const body = (this.bodies || []).find((item) => item.id === this.hoverEdge.body);
			if (body) this.addEdgeLine(body, this.hoverEdge.points, sceneColors().hover);
		}
	}

	addEdgeLine(body, points, color) {
		const flat = [];
		for (const point of points) flat.push(point[0], point[1], point[2]);
		if (flat.length < 6) return;
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute('position', new THREE.Float32BufferAttribute(flat, 3));
		const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color, depthTest: false }));
		line.userData.kind = 'edge';
		line.renderOrder = 3;
		this.attachMark(body, line);
	}

	addEdgeDot(body, at, color) {
		const dot = new THREE.Mesh(new THREE.SphereGeometry(1.4, 12, 8), new THREE.MeshBasicMaterial({ color, depthTest: false }));
		dot.position.set(at[0], at[1], at[2]);
		dot.userData.kind = 'edge';
		dot.renderOrder = 4;
		this.attachMark(body, dot);
	}

	drawGhosts() {
		if (!this.group) return;
		const ghosts = this.ghosts || [];
		const key = ghosts.map((ghost) => `${ghost.id}:${ghost.selected ? 'pick' : 'show'}:${ghost.mesh?.indices?.length || 0}:${ghost.placement?.x || 0},${ghost.placement?.y || 0},${ghost.placement?.z || 0}`).join('|');
		if (key === this.ghostKey && this.group.children.some((child) => child.userData?.kind === 'ghost')) return;
		this.ghostKey = key;
		const stale = this.group.children.filter((child) => child.userData?.kind === 'ghost');
		for (const child of stale) {
			this.group.remove(child);
			disposeObject(child);
		}
		for (const ghost of ghosts) {
			if (!ghost.mesh?.positions?.length) continue;
			const holder = new THREE.Group();
			holder.userData = { kind: 'ghost', id: ghost.id };
			applyPlacement(holder, ghost.placement);
			const geometry = meshGeometry(ghost.mesh);
			const solid = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
				color: ghost.selected ? 0xf0b56a : 0x8fb4d9,
				transparent: true,
				opacity: ghost.selected ? 0.45 : 0.38,
				depthWrite: false,
				depthTest: !ghost.selected,
				polygonOffset: !!ghost.selected,
				polygonOffsetFactor: -4,
				polygonOffsetUnits: -4,
				roughness: 0.55,
				metalness: 0,
			}));
			solid.userData.kind = 'ghost';
			const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 20), new THREE.LineBasicMaterial({
				color: ghost.selected ? 0xc45c12 : 0x9ec3e6,
				depthTest: !ghost.selected,
			}));
			holder.add(solid);
			holder.add(edges);
			this.group.add(holder);
		}
	}

	clearOverlay() {
		if (!this.group) return;
		const remove = [];
		for (const child of this.group.children) {
			if (child.userData?.solidRoot) continue;
			remove.push(child);
		}
		for (const child of remove) {
			this.group.remove(child);
			disposeObject(child);
		}
		this.snapMarker = null;
	}

	keepSolid() {
		if (!this.scene || !this.group || !this.bodyObjects?.size) return false;
		const bodies = (this.bodies || []).filter((body) => body.mesh?.positions?.length);
		const plan = [];
		for (const body of bodies) {
			const holder = this.bodyObjects.get(body.id);
			if (!holder?.userData?.mesh) return false;
			const previous = holder.userData.mesh;
			if (holder.isInstance) {
				if (meshKey(previous) !== meshKey(body.mesh)) return false;
				if (!samePaint(holder.mesh?.material, body)) return false;
				plan.push({ holder, body, instance: true });
				continue;
			}
			if (typeof holder.add !== 'function') return false;
			plan.push({ holder, body, instance: false, geometry: meshKey(previous) !== meshKey(body.mesh) });
		}
		if (plan.filter((item) => item.geometry).length > 1) return false;
		const live = new Set(bodies.map((body) => body.id));
		for (const [id, holder] of this.bodyObjects) {
			if (live.has(id)) {
				if (!holder.isInstance) holder.visible = true;
				continue;
			}
			if (holder.isInstance) hideInstance(holder);
			else holder.visible = false;
		}
		for (const item of plan) {
			if (item.instance) {
				item.holder.userData.mesh = item.body.mesh;
				const list = item.holder.mesh.userData.bodies;
				if (list) list[item.holder.index] = item.body;
				writeInstance(item.holder, item.body.placement);
				continue;
			}
			if (item.geometry) this.replaceBody(item.holder, item.body);
			else {
				item.holder.userData.mesh = item.body.mesh;
				const solid = item.holder.children?.find((child) => child.userData?.kind === 'solid');
				if (solid) paintMesh(solid, item.body);
				if (!samePlacement(item.holder.userData.placement, item.body.placement)) {
					applyPlacement(item.holder, item.body.placement);
					item.holder.userData.placement = item.body.placement;
				}
			}
		}
		return true;
	}

	replaceBody(holder, body) {
		const solid = holder.children.find((child) => child.userData?.kind === 'solid');
		const edges = holder.children.find((child) => child.isLineSegments);
		const box = holder.children.find((child) => child.userData?.kind === 'lod');
		const geometry = meshGeometry(body.mesh);
		if (solid) {
			releaseGeometry(solid.geometry);
			solid.geometry = geometry;
			paintMesh(solid, body);
		}
		if (edges) {
			releaseGeometry(edges.geometry);
			edges.geometry = new THREE.EdgesGeometry(geometry, 20);
		}
		if (box) placeLodBox(box, body.mesh);
		holder.userData.mesh = body.mesh;
		holder.userData.placement = body.placement;
		applyPlacement(holder, body.placement);
	}

	updateLod() {
		if (!this.camera || !this.group || this.gesture?.kind === 'move') return;
		const position = this.camera.position;
		const turn = this.camera.quaternion;
		const stamp = [position.x, position.y, position.z, turn.x, turn.y, turn.z, this.clientHeight || 0].map((value) => Number(value).toFixed(2)).join(',');
		if (stamp === this.lodStamp) return;
		this.lodStamp = stamp;
		const height = this.clientHeight || 1;
		this.group.updateMatrixWorld(true);
		for (const child of this.group.children) {
			if (child.isInstancedMesh && child.userData?.kind === 'solid') this.lodInstances(child, height);
			else if (child.isMesh && child.userData?.kind === 'solid') this.lodOne(child, height);
			else if (child.userData?.solidRoot && child.children?.length) this.lodHolder(child, height);
		}
	}

	lodHolder(holder, height) {
		const solid = holder.children.find((child) => child.userData?.kind === 'solid');
		const box = holder.children.find((child) => child.userData?.kind === 'lod');
		const edges = holder.children.find((child) => child.isLineSegments);
		if (!solid || !box) return;
		const tiny = projectedSize(solid, this.camera, height) < 8;
		solid.visible = !tiny;
		if (edges) edges.visible = !tiny;
		box.visible = tiny;
	}

	lodOne(solid, height) {
		const box = solid.userData?.lod;
		const edges = solid.userData?.edges;
		if (!box) return;
		const tiny = projectedSize(solid, this.camera, height) < 8;
		solid.visible = !tiny;
		if (edges) edges.visible = !tiny;
		box.visible = tiny;
	}

	lodInstances(mesh, height) {
		const lod = mesh.userData.lod;
		const full = mesh.userData.full;
		const boxes = mesh.userData.boxes;
		if (!lod || !full || !boxes || !mesh.geometry?.boundingSphere) return;
		let tinyCount = 0;
		for (let index = 0; index < mesh.count; index++) {
			scratchMatrix.fromArray(full, index * 16);
			scratchWorld.multiplyMatrices(mesh.matrixWorld, scratchMatrix);
			const sphere = mesh.geometry.boundingSphere;
			scratchPoint.copy(sphere.center).applyMatrix4(scratchWorld);
			const pixels = projectedPixels(scratchPoint, sphere.radius * scratchWorld.getMaxScaleOnAxis(), this.camera, height);
			scratchMatrix.fromArray(full, index * 16);
			mesh.setMatrixAt(index, scratchMatrix);
			if (pixels < 8) {
				scratchMatrix.fromArray(boxes, index * 16);
				lod.setMatrixAt(index, scratchMatrix);
				tinyCount += 1;
			} else lod.setMatrixAt(index, hiddenMatrix);
		}
		mesh.instanceMatrix.needsUpdate = true;
		lod.instanceMatrix.needsUpdate = true;
		lod.visible = tinyCount > 0;
	}

	drawSketch() {
		if (!this.group) return;
		for (const sketch of this.sketchSheets()) {
			const active = sketch.id === this.sketch?.id;
			const drawn = this.preview && active ? this.preview : sketch;
			this.paintSketch(this.withDrafts(drawn), active);
		}
	}

	withDrafts(sketch) {
		const drafts = (this.drafts || []).filter((draft) => draft.sketch === sketch.id);
		if (!drafts.length) return sketch;
		const points = [...sketch.points];
		const entities = [...sketch.entities];
		drafts.forEach((draft, index) => {
			const tag = (id) => (id ? `draft${index}-${id}` : id);
			for (const point of draft.points) points.push({ ...point, id: tag(point.id), fixed: true });
			for (const entity of draft.entities) {
				const copy = { ...entity, id: tag(entity.id), a: tag(entity.a), b: tag(entity.b), center: tag(entity.center) };
				if (entity.points) copy.points = entity.points.map(tag);
				entities.push(copy);
			}
		});
		return { ...sketch, points, entities };
	}

	sketchSheets() {
		return [...(this.sheets || [])];
	}

	paintSketch(sketch, active) {
		if (!this.group || !sketch?.points) return;
		const selectedPoints = new Set(active ? (this.selection?.points || []) : []);
		if (active && this.hoverPoint) selectedPoints.add(this.hoverPoint);
		const selectedEntities = new Set(active ? (this.selection?.entities || []) : []);
		for (const ref of this.picked || []) {
			const parsed = parseItemRef(ref);
			if (parsed?.sketch === sketch.id) for (const id of itemEntities(sketch, parsed.item)) selectedEntities.add(id);
		}
		const hover = active ? this.hoverEntity : '';
		const place = (u: number, v: number) => {
			const cad = this.pointOnSketch(sketch, u, v);
			return [cad.x, cad.y, cad.z];
		};
		const positions = [];
		const selectedPositions = [];
		for (const entity of sketch.entities) {
			if (this.shapeHidden(sketch, entity.id)) continue;
			if (entity.type !== 'circle' || entity.id !== 'preview-guide') continue;
			const center = at(sketch, entity.center);
			const ring = [];
			for (let step = 0; step <= 64; step++) {
				const angle = (Math.PI * 2 * step) / 64;
				ring.push(...place(center.x + Math.cos(angle) * entity.radius, center.y + Math.sin(angle) * entity.radius));
			}
			const geometry = new THREE.BufferGeometry();
			geometry.setAttribute('position', new THREE.Float32BufferAttribute(ring, 3));
			this.group.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: sceneColors().guide, transparent: true, opacity: 0.45 })));
		}
		for (const entity of sketch.entities) {
			if (this.shapeHidden(sketch, entity.id)) continue;
			if (entity.type === 'line' || entity.type === 'arc' || entity.type === 'curve') {
				const samples = entity.type === 'arc' ? arcSamples(sketch, entity) : entity.type === 'curve' ? curveSamples(curveFit(sketch, entity), 24) : [at(sketch, entity.a), at(sketch, entity.b)];
				const target = selectedEntities.has(entity.id) || entity.id === hover ? selectedPositions : positions;
				for (let index = 1; index < samples.length; index++) {
					target.push(...place(samples[index - 1].x, samples[index - 1].y), ...place(samples[index].x, samples[index].y));
				}
			}
		}
		if (positions.length) {
			const geometry = new THREE.BufferGeometry();
			geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
			this.group.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: active ? sceneColors().sketchActive : sceneColors().sketch })));
		}
		if (selectedPositions.length) {
			const geometry = new THREE.BufferGeometry();
			geometry.setAttribute('position', new THREE.Float32BufferAttribute(selectedPositions, 3));
			this.group.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: sceneColors().accent })));
		}
		for (const entity of sketch.entities) {
			if (this.shapeHidden(sketch, entity.id)) continue;
			if (entity.type !== 'circle' || entity.id === 'preview-guide') continue;
			const center = at(sketch, entity.center);
			const ring = [];
			for (let step = 0; step <= 48; step++) {
				const angle = (Math.PI * 2 * step) / 48;
				ring.push(...place(center.x + Math.cos(angle) * entity.radius, center.y + Math.sin(angle) * entity.radius));
			}
			const geometry = new THREE.BufferGeometry();
			geometry.setAttribute('position', new THREE.Float32BufferAttribute(ring, 3));
			const selected = selectedEntities.has(entity.id) || entity.id === hover;
			this.group.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: selected ? sceneColors().accent : (active ? sceneColors().sketchActive : sceneColors().sketch) })));
		}
		for (const point of sketch.points) {
			if (this.shapeHidden(sketch, point.id)) continue;
			const handle = active && this.tool === 'curve' && itemOwning(sketch, point.id)?.kind === 'curve';
			const marked = selectedPoints.has(point.id) || handle;
			const marker = new THREE.Mesh(
				new THREE.SphereGeometry(marked ? 1.15 : 0.8, 12, 8),
				new THREE.MeshBasicMaterial({ color: marked ? sceneColors().accent : sceneColors().sketchPoint }),
			);
			const cad = this.pointOnSketch(sketch, point.x, point.y);
			marker.position.set(cad.x, cad.y, cad.z);
			this.group.add(marker);
		}
	}

	aimCompass() {
		if (!this.compassCamera || !this.camera) return;
		const target = this.controls?.target;
		if (target) compassOffset.copy(this.camera.position).sub(target);
		else compassOffset.copy(this.camera.position);
		if (compassOffset.lengthSq() < 1e-6) compassOffset.set(1, 1, 1);
		compassOffset.normalize().multiplyScalar(compassDistance);
		this.compassCamera.position.copy(compassOffset);
		this.compassCamera.up.copy(this.camera.up);
		this.compassCamera.lookAt(0, 0, 0);
	}

	paintCompass(width, height) {
		if (!this.compass || !this.compassCamera || !this.camera || !this.renderer) return;
		const opacity = this.compassOpacity ?? 1;
		if (opacity <= 0) {
			const canvas = this.compassCanvas();
			if (canvas) canvas.style.opacity = '0';
			return;
		}
		this.aimCompass();
		const pixels = Math.max(1, Math.round(compassBox * (this.renderer.getPixelRatio() || 1)));
		if (!this.compassTarget) this.compassTarget = new THREE.WebGLRenderTarget(pixels, pixels);
		else if (this.compassTarget.width !== pixels) this.compassTarget.setSize(pixels, pixels);
		const clearAlpha = this.renderer.getClearAlpha();
		this.renderer.getClearColor(compassClear);
		// Leave the target's own viewport. setViewport() multiplies by the pixel ratio and parks the cube in a corner.
		this.renderer.setRenderTarget(this.compassTarget);
		this.renderer.setScissorTest(false);
		this.renderer.setClearColor(0x000000, 0);
		this.renderer.clear(true, true);
		this.renderer.render(this.compass, this.compassCamera);
		this.renderer.setRenderTarget(null);
		this.renderer.setClearColor(compassClear, clearAlpha);
		this.renderer.setViewport(0, 0, width, height);
		this.blitCompass(opacity);
	}

	compassCanvas(): HTMLCanvasElement | null {
		const root = this.getRootNode();
		if (!(root instanceof ShadowRoot)) return null;
		const host = root.querySelector('cad-orientation');
		const canvas = host?.shadowRoot?.querySelector('canvas.compass');
		return canvas instanceof HTMLCanvasElement ? canvas : null;
	}

	blitCompass(opacity) {
		const canvas = this.compassCanvas();
		if (!canvas || !this.compassTarget || !this.renderer) return;
		canvas.style.opacity = String(opacity);
		if (opacity <= 0) return;
		const size = this.compassTarget.width;
		const count = size * size * 4;
		if (!this.compassPixels || this.compassPixels.length !== count) this.compassPixels = new Uint8Array(count);
		this.renderer.readRenderTargetPixels(this.compassTarget, 0, 0, size, size, this.compassPixels);
		const context = canvas.getContext('2d');
		if (!context) return;
		if (canvas.width !== size || canvas.height !== size) {
			canvas.width = size;
			canvas.height = size;
		}
		if (!this.compassImage || this.compassImage.width !== size) this.compassImage = context.createImageData(size, size);
		const row = size * 4;
		for (let y = 0; y < size; y++) {
			this.compassImage.data.set(this.compassPixels.subarray((size - 1 - y) * row, (size - y) * row), y * row);
		}
		context.putImageData(this.compassImage, 0, 0);
	}

	faceAt(ndcX, ndcY) {
		if (!this.compass || !this.compassCamera) return '';
		this.aimCompass();
		const raycaster = this.raycaster || new THREE.Raycaster();
		this.raycaster = raycaster;
		raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.compassCamera);
		const cube = this.compass.children.find((child) => child.isMesh);
		const hit = cube ? raycaster.intersectObject(cube, false)[0] : null;
		const normal = hit?.face?.normal;
		if (!normal) return '';
		if (normal.x > 0.5) return 'Right';
		if (normal.x < -0.5) return 'Left';
		if (normal.y > 0.5) return 'Top';
		if (normal.y < -0.5) return 'Bottom';
		if (normal.z > 0.5) return 'Front';
		if (normal.z < -0.5) return 'Back';
		return '';
	}

	sketchLock() {
		if (!this.controls) return;
		const active = !!(this.sketch && this.sketching);
		this.controls.enableRotate = !active;
		this.classList.toggle('flat', active);
		const key = active ? `${this.sketch.id}:${this.sketch.plane || 'xy'}` : '';
		if (key && key !== this.lockedSketch) {
			this.lockedSketch = key;
			const placement = this.sketchPlacement(this.sketch);
			const turned = !!(placement?.rx || placement?.ry || placement?.rz);
			const face = turned ? '' : this.sketch.plane === 'yz' ? 'Right' : this.sketch.plane === 'xz' ? 'Front' : this.sketch.plane === 'face' ? '' : 'Top';
			const normal = this.frameOf(this.sketch)?.normal;
			if (face) this.showFace(face);
			else if (normal) this.showNormal(normal);
		}
		if (!active) this.lockedSketch = '';
	}

	/** Looks straight at a plane whose normal is in CAD axes (Z up), as sketch frames are. */
	showNormal(normal) {
		const target = this.controls?.target;
		if (!target || !this.camera || !normal) return;
		const length = Math.hypot(normal[0], normal[1], normal[2]) || 1;
		const distance = Math.max(this.camera.position.distanceTo(target), 1);
		const view = new THREE.Vector3(normal[0] / length, normal[2] / length, -normal[1] / length);
		if (Math.abs(view.y) > 0.999) view.set(0, Math.sign(view.y), 0.001).normalize();
		const offset = view.multiplyScalar(distance);
		this.camera.up.set(0, 1, 0);
		this.camera.position.copy(target).add(offset);
		this.camera.lookAt(target);
		this.controls.update();
	}

	pointOnSketch(sketch, u, v) {
		const frame = this.frameOf(sketch);
		if (!frame) return { x: u, y: v, z: 0 };
		return {
			x: frame.origin[0] + frame.x[0] * u + frame.y[0] * v,
			y: frame.origin[1] + frame.x[1] * u + frame.y[1] * v,
			z: frame.origin[2] + frame.x[2] * u + frame.y[2] * v,
		};
	}

	frameOf(sketch) {
		if (!sketch) return null;
		const posed = posedSketchFrame(sketch, this.parameters || {});
		const frame = posed || (sketch.plane === 'yz' ? { origin: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], normal: [1, 0, 0] }
			: sketch.plane === 'xz' ? { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], normal: [0, -1, 0] }
				: sketch.plane === 'face' ? sketch.frame || null
					: { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] });
		if (!frame) return frame;
		return placedFrame(frame, this.sketchPlacement(sketch));
	}

	/** Sketches sit in their body, so they move and turn with it like the solids built from them. */
	sketchPlacement(sketch) {
		return (this.bodies || []).find((body) => (body.features || []).includes(sketch.id))?.placement || null;
	}

	showFace(name) {
		const target = this.controls?.target;
		if (!target || !this.camera) return;
		const offset = viewOffset(name, Math.max(this.camera.position.distanceTo(target), 1));
		if (!offset) return;
		this.camera.up.set(0, 1, 0);
		this.camera.position.copy(target).add(offset);
		this.camera.lookAt(target);
		if (this.controls._sphericalDelta) this.controls._sphericalDelta.set(0, 0, 0);
		if (this.controls._panOffset) this.controls._panOffset.set(0, 0, 0);
		this.controls.update();
	}

	turnView(direction) {
		const target = this.controls?.target;
		if (!target || !this.camera) return;
		const offset = compassOffset.copy(this.camera.position).sub(target);
		const distance = Math.max(offset.length(), 1);
		let theta = Math.atan2(offset.x, offset.z);
		let phi = Math.acos(Math.max(-1, Math.min(1, offset.y / distance)));
		if (direction === 'left') theta -= turnStep;
		if (direction === 'right') theta += turnStep;
		if (direction === 'up') phi -= turnStep;
		if (direction === 'down') phi += turnStep;
		phi = Math.max(0.001, Math.min(Math.PI - 0.001, phi));
		this.camera.up.set(0, 1, 0);
		this.camera.position.set(
			target.x + distance * Math.sin(phi) * Math.sin(theta),
			target.y + distance * Math.cos(phi),
			target.z + distance * Math.sin(phi) * Math.cos(theta),
		);
		this.camera.lookAt(target);
		if (this.controls._sphericalDelta) this.controls._sphericalDelta.set(0, 0, 0);
		if (this.controls._panOffset) this.controls._panOffset.set(0, 0, 0);
		this.controls.update();
	}

	holdTurn(event, direction) {
		if (event.button !== 0) return;
		event.preventDefault();
		event.stopPropagation();
		this.stopTurn();
		this.turnView(direction);
		this.turnWait = setTimeout(() => {
			this.turnRepeat = setInterval(() => this.turnView(direction), 140);
		}, 320);
		const stop = () => {
			this.stopTurn();
			window.removeEventListener('pointerup', stop);
			window.removeEventListener('pointercancel', stop);
		};
		window.addEventListener('pointerup', stop);
		window.addEventListener('pointercancel', stop);
	}

	stopTurn() {
		clearTimeout(this.turnWait);
		clearInterval(this.turnRepeat);
		this.turnWait = 0;
		this.turnRepeat = 0;
	}

	/** Puts the workspace origin in the middle of the view and keeps the current angle. */
	centerView() {
		if (!this.camera || !this.controls) return;
		const target = this.controls.target;
		this.camera.position.x -= target.x;
		this.camera.position.y -= target.y;
		this.camera.position.z -= target.z;
		target.set(0, 0, 0);
		this.camera.lookAt(target);
		if (this.controls._sphericalDelta) this.controls._sphericalDelta.set(0, 0, 0);
		if (this.controls._panOffset) this.controls._panOffset.set(0, 0, 0);
		this.controls.update();
	}

	/** Slides the view the way a drag would: up moves the workspace up. */
	nudgeView(direction) {
		if (!this.controls) return;
		const dx = direction === 'left' ? -nudgeStep : direction === 'right' ? nudgeStep : 0;
		const dy = direction === 'up' ? -nudgeStep : direction === 'down' ? nudgeStep : 0;
		this.controls._pan(dx, dy);
		this.controls.update();
	}

	holdNudge(event, direction) {
		if (event.button !== 0) return;
		event.preventDefault();
		event.stopPropagation();
		this.stopNudge();
		this.nudgeView(direction);
		this.nudgeWait = setTimeout(() => {
			this.nudgeRepeat = setInterval(() => this.nudgeView(direction), 140);
		}, 320);
		const stop = () => {
			this.stopNudge();
			window.removeEventListener('pointerup', stop);
			window.removeEventListener('pointercancel', stop);
		};
		window.addEventListener('pointerup', stop);
		window.addEventListener('pointercancel', stop);
	}

	stopNudge() {
		clearTimeout(this.nudgeWait);
		clearInterval(this.nudgeRepeat);
		this.nudgeWait = 0;
		this.nudgeRepeat = 0;
	}

	/** A finger that rests opens the same menu as a right-click. */
	armTouchHold(event) {
		this.disarmTouchHold();
		const pointerId = event.pointerId;
		const x = event.clientX;
		const y = event.clientY;
		const timer = window.setTimeout(() => this.finishTouchHold(pointerId, x, y), 700);
		this.touchHold = { pointerId, x, y, timer };
	}

	/** Forgets a resting finger so a drag does not open the menu. */
	disarmTouchHold() {
		if (this.touchHold) window.clearTimeout(this.touchHold.timer);
		this.touchHold = null;
	}

	/** Opens the menu where the finger rested, or cancels a shape that is being drawn. */
	finishTouchHold(pointerId, x, y) {
		const hold = this.touchHold;

		if (!hold || hold.pointerId !== pointerId) return;

		if ((this.touches?.size || 0) !== 1) {
			this.disarmTouchHold();

			return;
		}

		this.touchHold = null;
		if (this.sketchAnchor) {
			this.sketchAnchor = null;
			this.preview = null;
			this.gesture = null;
			if (this.controls) this.controls.enabled = true;
			this.style.cursor = '';
			this.draw();
			this.emit({ live: '' });

			return;
		}

		this.openSolidMenu({ clientX: x, clientY: y, preventDefault() {}, stopPropagation() {} });

		if (!this.solidMenu) return;

		this.gesture = null;
		if (this.controls) this.controls.enabled = true;
		if (!this.move) this.style.cursor = '';
		const stop = (event) => {
			window.removeEventListener('click', stop, true);
			if (event.target?.classList?.contains('backdrop')) {
				event.preventDefault();
				event.stopPropagation();
			}
		};
		window.addEventListener('click', stop, true);
		window.setTimeout(() => window.removeEventListener('click', stop, true), 300);
	}

	pointerDown(event) {
		releaseFocus();
		this.dropEmptyClear();
		if (event.pointerType === 'touch') {
			this.noteTouch(event);
			event.preventDefault();
			event.stopPropagation();
			if (this.touches.size >= 2) {
				this.disarmTouchHold();
				this.beginNavigate(event);
				return;
			}
			this.armTouchHold(event);
		}
		if (event.button === 2) {
			event.preventDefault();
			event.stopPropagation();
			if (this.sketchAnchor) {
				this.sketchAnchor = null;
				this.preview = null;
				this.draw();
				this.emit({ live: '' });
				return;
			}
			if (this.gesture?.kind === 'move') return;
			this.gesture = { kind: 'pan', startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, moved: false };
			this.style.cursor = 'grabbing';
			this.capture(event);
			return;
		}
		if (event.button !== 0) return;
		if (this.edgePick) {
			const edge = this.nearestEdge(event);
			if (edge) {
				this.controls.enabled = false;
				this.gesture = { kind: 'edge', edge, startX: event.clientX, startY: event.clientY };
				this.capture(event);
				event.preventDefault();
				return;
			}
		}
		if (this.measuring) {
			if (!this.solidHit(event)) {
				this.beginOrbit(event);
				return;
			}
			this.controls.enabled = false;
			this.gesture = { kind: 'measure', startX: event.clientX, startY: event.clientY };
			this.capture(event);
			event.preventDefault();
			return;
		}
		const tool = this.tool || 'select';
		if (!this.sketch && tool !== 'select') return;
		const point = this.applySnap(this.planePoint(event));
		if (tool === 'trim') {
			const entityId = this.hitEntity(event);
			const entity = this.sketch?.entities?.find((item) => item.id === entityId);
			if (!point || !entity || entity.type !== 'line') {
				this.emit({ status: 'Trim needs a line that crosses another.' });
				return;
			}
			this.emit({ trim: { line: entity.id, x: point.x, y: point.y } });
			return;
		}
		if (tool === 'select') {
			const adding = event.shiftKey || event.ctrlKey || event.metaKey;
			if (adding && !this.move && !this.measuring) {
				const pickedFace = this.hitFace(event);
				const pickedId = pickedFace?.id ? String(pickedFace.id).split('.')[0] : '';
				if (pickedId) {
					this.controls.enabled = false;
					this.gesture = { kind: 'shift', id: pickedId };
					this.capture(event);
					event.preventDefault();
					return;
				}
			}
			if (this.move) {
				const placed = (this.placements || []).find((item) => item.id === this.move);
				const handle = placed ? this.handleHit(event) : '';
				const onLine = handle === 'x' || handle === 'y' || handle === 'z';
				const onSphere = handle === 'sphere';
				const aim = onLine ? this.axisAim(handle) : null;
				if (placed && (onSphere || (onLine && aim))) {
					this.controls.enabled = false;
					this.gesture = {
						kind: 'move',
						id: placed.id,
						axis: onLine ? 'line' : 'xy',
						line: onLine ? handle : '',
						dir: aim?.dir || null,
						axisOrigin: aim?.origin || null,
						axisDir: aim?.world || null,
						slide: 0,
						start: point || { x: placed.x, y: placed.y },
						planeZ: this.partPlaneZ(placed.id),
						origin: {
							x: placed.x,
							y: placed.y,
							z: placed.z || 0,
							rx: placed.local ? this.placer?.spin?.rx || 0 : placed.rx || 0,
							rz: placed.local ? this.placer?.spin?.rz || 0 : placed.rz || 0,
						},
						startX: event.clientX,
						startY: event.clientY,
						moved: false,
					};
					this.style.cursor = 'grabbing';
					this.stylePivot();
					this.capture(event);
					event.preventDefault();
					return;
				}
				this.beginOrbit(event);
				return;
			}
			const editing = !!(this.sketch && this.sketching);
			const hit = editing && point ? this.hitPoint(event) : null;
			if (hit && point) {
				const drawing = tool === 'line' || tool === 'rectangle' || tool === 'circle';
				this.controls.enabled = false;
				this.gesture = { kind: 'drag', id: hit, start: point, current: point, moved: false, draw: drawing ? tool : '' };
				this.capture(event);
				event.preventDefault();
				return;
			}
			const entity = editing ? this.hitEntity(event) : null;
			const face = this.hitFace(event);
			const solid = this.solidHit(event);
			const end = this.hitEnd(event, face);
			const featureId = face?.id ? String(face.id).split('.')[0] : '';
			const movable = featureId && (this.placements || []).some((item) => item.id === featureId);
			if (editing && entity && tool === 'select') {
				this.controls.enabled = false;
				this.gesture = { kind: 'pick', entity, origin: point, current: point, ids: this.movedBy(entity), moved: false };
				this.capture(event);
				event.preventDefault();
				return;
			}
			if (featureId && (!String(face.id).endsWith('.end') || movable)) {
				this.controls.enabled = false;
				this.gesture = {
					kind: 'press',
					id: featureId,
					face: face.id,
					start: face.start,
					triangle: face.triangle,
					startX: event.clientX,
					startY: event.clientY,
					plane: point || null,
					planeZ: Number.isFinite(solid?.point?.y) ? solid.point.y : null,
				};
				this.capture(event);
				event.preventDefault();
				return;
			}
			if (face && !face.id.endsWith('.end')) {
				this.controls.enabled = false;
				this.gesture = { kind: 'face', id: face.id, part: face.part, start: face.start, triangle: face.triangle };
				this.capture(event);
				event.preventDefault();
				return;
			}
			if (entity && tool === 'select') {
				this.controls.enabled = false;
				this.gesture = { kind: 'pick', entity, origin: point, current: point, ids: this.movedBy(entity), moved: false };
				this.capture(event);
				event.preventDefault();
				return;
			}
			if (!face && !editing) {
				const sketchPoint = point ? this.hitPoint(event) : null;
				if (sketchPoint) {
					this.controls.enabled = false;
					this.gesture = { kind: 'drag', id: sketchPoint, start: point, current: point, moved: false, draw: '' };
					this.capture(event);
					event.preventDefault();
					return;
				}
				const sketchEntity = this.hitEntity(event);
				if (sketchEntity) {
					this.controls.enabled = false;
					this.gesture = { kind: 'pick', entity: sketchEntity, origin: point, current: point, ids: this.movedBy(sketchEntity), moved: false };
					this.capture(event);
					event.preventDefault();
					return;
				}
			}
			if (end) {
				this.controls.enabled = false;
				this.gesture = { kind: 'pull', face: end.id, startZ: end.z, startY: event.clientY, pixels: end.pixels, triangle: end.triangle, start: face?.start };
				this.capture(event);
				event.preventDefault();
				return;
			}
			if (!face) {
				this.beginOrbit(event);
				return;
			}
			this.controls.enabled = false;
			this.gesture = { kind: 'face', id: face.id, part: face.part, start: face.start, triangle: face.triangle };
			this.capture(event);
			event.preventDefault();
			return;
		}
		if (!point || !this.drawingTool()) return;
		if (tool === 'curve' && this.sketchAnchor?.tool !== 'curve' && this.addCurveHandle(event, point)) return;
		if (!this.sketchAnchor && point.snapped === 'grid') {
			const hit = this.hitPoint(event);
			if (hit) {
				this.controls.enabled = false;
				this.gesture = { kind: 'drag', id: hit, start: point, current: point, moved: false, draw: tool };
				this.capture(event);
				event.preventDefault();
				return;
			}
			const entity = this.hitEntity(event);
			if (entity) {
				this.controls.enabled = false;
				this.gesture = { kind: 'pick', entity, origin: point, current: point, ids: this.movedBy(entity), moved: false, draw: tool };
				this.capture(event);
				event.preventDefault();
				return;
			}
		}
		this.placeDraw(tool, point);
		event.preventDefault();
	}

	movedBy(entityId) {
		const sketch = this.sketch;
		const owner = itemOwning(sketch, entityId);
		if (owner) return itemPoints(sketch, owner.id);
		const item = sketch?.entities?.find((entry) => entry.id === entityId);
		if (item?.type === 'curve' && item.points?.length) return item.points;
		if (item && (item.type === 'line' || item.type === 'arc')) return [item.a, item.b];
		return item?.type === 'circle' ? [item.center] : [];
	}

	placeDraw(tool, point) {
		if (tool === 'text') {
			this.sketchAnchor = null;
			this.preview = null;
			this.emit({ live: '' });
			this.emit({ text: { x: round(point.x), y: round(point.y), size: 8, letters: 'Text' } });
			return;
		}
		const anchor = this.sketchAnchor?.tool === tool ? this.sketchAnchor : null;
		if (!anchor) {
			this.sketchAnchor = { tool, start: point };
			const live = tool === 'curve'
				? 'Click the end. It snaps to a nearby point or edge. Right-click cancels.'
				: tool === 'arc'
				? 'Click where the arc ends. It snaps to a nearby point or edge. Right-click cancels.'
				: tool === 'center-arc'
					? 'Click the radius. It snaps to a nearby point or edge. Right-click cancels.'
					: 'Click again to finish. It snaps to a nearby point or edge. Right-click cancels.';
			this.emit({ live });
			return;
		}
		const start = anchor.start;
		const reach = Math.hypot(point.x - start.x, point.y - start.y);
		if (tool === 'arc' && !anchor.end) {
			if (reach < 0.4) return;
			this.sketchAnchor = { ...anchor, end: point };
			this.emit({ live: 'Pull the bulge. It snaps to a nearby point or edge. Near the middle a free pointer snaps uniform. Click to place it. Right-click cancels.' });
			this.previewShape(this.sketchAnchor, point);
			return;
		}
		if (tool === 'center-arc' && !anchor.end) {
			if (reach < 0.4) return;
			this.sketchAnchor = { ...anchor, end: point, sweep: 0, angle: Math.atan2(point.y - start.y, point.x - start.x) };
			this.emit({ live: 'Click where the arc stops. It snaps to a point or a line the circle meets, or stop anywhere. Right-click cancels.' });
			this.previewShape(this.sketchAnchor, point);
			return;
		}
		if (tool === 'center-arc') {
			const next = advanceCenterArc(anchor, point);
			const placed = centerArc(next.start, next.end, next.sweep);
			const sagitta = placed ? sagittaOf(placed.start, placed.end, placed.through) : 0;
			const chord = placed ? Math.hypot(placed.end.x - placed.start.x, placed.end.y - placed.start.y) : 0;
			if (!placed || chord < 0.4 || Math.abs(sagitta) < 0.05) {
				this.sketchAnchor = next;
				this.previewShape(next, point);
				return;
			}
			this.sketchAnchor = null;
			this.preview = null;
			this.emit({ live: '' });
			this.emit({
				arc: {
					x1: round(placed.start.x),
					y1: round(placed.start.y),
					x2: round(placed.end.x),
					y2: round(placed.end.y),
					x3: round(placed.through.x),
					y3: round(placed.through.y),
					bias: 0,
				},
			});
			this.draw();
			return;
		}
		this.sketchAnchor = null;
		this.preview = null;
		this.emit({ live: '' });
		if (tool === 'line' && reach >= 0.4) this.emit({ line: { x1: round(start.x), y1: round(start.y), x2: round(point.x), y2: round(point.y) } });
		if (tool === 'curve' && reach >= 0.4) {
			this.emit({ status: 'Click the curve to add a handle, then drag the handle to bend it.' });
			this.emit({ curve: { points: [{ x: round(start.x), y: round(start.y) }, { x: round(point.x), y: round(point.y) }] } });
		}
		if (tool === 'rectangle' && Math.abs(point.x - start.x) >= 0.4 && Math.abs(point.y - start.y) >= 0.4) {
			this.emit({ rectangle: { x1: round(start.x), y1: round(start.y), x2: round(point.x), y2: round(point.y) } });
		}
		if (tool === 'circle' && reach >= 0.4) this.emit({ circle: { x: round(start.x), y: round(start.y), radius: round(reach) } });
		if (tool === 'polygon' && reach >= 0.4) {
			this.emit({ polygon: { x: round(start.x), y: round(start.y), radius: round(reach), sides: 6, angle: round((Math.atan2(point.y - start.y, point.x - start.x) * 180) / Math.PI) } });
		}
		if (tool === 'arc') {
			const end = anchor.end;
			if (Math.abs(sagittaOf(start, end, point)) >= 0.05) {
				const arc = {
					x1: round(start.x),
					y1: round(start.y),
					x2: round(end.x),
					y2: round(end.y),
					x3: round(point.x),
					y3: round(point.y),
					...(bendFree(point) ? {} : { bias: arcCrown(start, end, point, false) }),
				};
				this.emit({ arc });
			}
		}
		this.draw();
	}

	/** A click on a curve adds a handle. A click on a handle drags it. */
	addCurveHandle(event, point) {
		const sketch = this.sketch;
		if (!sketch) return false;
		const hit = this.hitPoint(event);
		if (hit && itemOwning(sketch, hit)?.kind === 'curve') {
			this.controls.enabled = false;
			this.gesture = { kind: 'drag', id: hit, start: point, current: point, moved: false, draw: '' };
			this.capture(event);
			event.preventDefault();
			return true;
		}
		const entityId = this.hitEntity(event);
		const entity = sketch.entities?.find((item) => item.id === entityId);
		if (!entity || entity.type !== 'curve') return false;
		const owner = itemOwning(sketch, entity.id);
		if (!owner) return false;
		const spot = this.curveSpot(event, entity);
		if (!spot) return false;
		const near = curveFit(sketch, entity).reduce((best, handle) => Math.min(best, Math.hypot(handle.x - spot.x, handle.y - spot.y)), Infinity);
		if (near < 0.35) {
			this.emit({ status: 'That spot already has a handle. Drag the handle to bend the curve.' });
			return true;
		}
		this.emit({ curvePoint: { item: owner.id, x: round(spot.x), y: round(spot.y) } });
		event.preventDefault();
		return true;
	}

	curveSpot(event, entity) {
		const samples = curveSamples(curveFit(this.sketch, entity), 24);
		const cursor = this.local(event);
		let best = null;
		let bestDistance = 16;
		for (let index = 0; index < samples.length - 1; index++) {
			const a = this.project(samples[index].x, samples[index].y);
			const b = this.project(samples[index + 1].x, samples[index + 1].y);
			const dx = b.x - a.x;
			const dy = b.y - a.y;
			const length = dx * dx + dy * dy || 1;
			const t = Math.max(0, Math.min(1, ((cursor.x - a.x) * dx + (cursor.y - a.y) * dy) / length));
			const distance = Math.hypot(cursor.x - (a.x + dx * t), cursor.y - (a.y + dy * t));
			if (distance < bestDistance) {
				bestDistance = distance;
				best = {
					x: samples[index].x + (samples[index + 1].x - samples[index].x) * t,
					y: samples[index].y + (samples[index + 1].y - samples[index].y) * t,
				};
			}
		}
		return best;
	}

	previewShift(ids, dx, dy) {
		const sketch = cloneSketch(this.sketch);
		if (!sketch?.points) return;
		for (const id of ids || []) {
			const item = sketch.points.find((point) => point.id === id);
			if (!item || item.fixed) continue;
			item.x += dx;
			item.y += dy;
		}
		this.preview = sketch;
		this.draw();
	}

	pointerMove(event) {
		if (event.pointerType === 'touch') {
			this.noteTouch(event);
			const hold = this.touchHold;
			if (hold && event.pointerId === hold.pointerId) {
				const dx = event.clientX - hold.x;
				const dy = event.clientY - hold.y;
				if (dx * dx + dy * dy > 100) this.disarmTouchHold();
			}
		}
		if (this.gesture?.kind === 'navigate' || (event.pointerType === 'touch' && this.touches.size >= 2)) {
			if (this.gesture?.kind !== 'navigate') this.beginNavigate(event);
			this.steerNavigate();
			return;
		}
		this.publishPresence(event);
		if (!this.gesture && this.sketchAnchor) {
			const point = this.applySnap(this.planePoint(event));
			if (!point) return;
			if (this.sketchAnchor.tool === 'center-arc' && this.sketchAnchor.end) this.sketchAnchor = advanceCenterArc(this.sketchAnchor, point);
			this.reportCursor(point);
			this.hover = point.snapped ? point : null;
			this.previewShape(this.sketchAnchor, point);
			this.emit({ live: draftSize(this.sketchAnchor, point) });
			return;
		}
		if (this.gesture?.kind === 'orbit') {
			const dx = event.clientX - this.gesture.x;
			const dy = event.clientY - this.gesture.y;
			this.gesture.x = event.clientX;
			this.gesture.y = event.clientY;
			this.gesture.moved = this.gesture.moved || Math.hypot(event.clientX - this.gesture.startX, event.clientY - this.gesture.startY) > 4;
			if (this.gesture.moved && this.controls) {
				const height = this.clientHeight || 1;
				const speed = this.controls.rotateSpeed || 1;
				this.controls._rotateLeft((2 * Math.PI * dx * speed) / height);
				this.controls._rotateUp((2 * Math.PI * dy * speed) / height);
				this.controls.update();
			}
			return;
		}
		if (this.gesture?.kind === 'pan') {
			const dx = event.clientX - this.gesture.x;
			const dy = event.clientY - this.gesture.y;
			this.gesture.x = event.clientX;
			this.gesture.y = event.clientY;
			this.gesture.moved = this.gesture.moved || Math.hypot(event.clientX - this.gesture.startX, event.clientY - this.gesture.startY) > 4;
			if (this.gesture.moved && this.solidMenu) this.closeSolidMenu();
			if (this.gesture.moved && this.controls) {
				const speed = this.controls.panSpeed || 1;
				this.controls._pan(dx * speed, dy * speed);
				this.controls.update();
			}
			return;
		}
		if (this.gesture?.kind === 'press') return;
		if (this.gesture?.kind === 'pivot') {
			this.dragPivot(this.gesture, event);
			return;
		}
		if (this.gesture?.kind === 'move') {
			this.gesture.snap = event.shiftKey ? 0.1 : 1;
			const axis = this.gesture.axis || 'xy';
			if (axis === 'line') {
				const slide = this.axisSlide(event, this.gesture);
				this.gesture.slide = slide;
				this.gesture.moved = this.gesture.moved || Math.abs(slide) > 0.6;
				if (this.gesture.moved) this.previewMove(this.gesture.id, 0, 0, this.gesture);
			} else if (axis === 'xy') {
				const point = this.planePoint(event);
				if (!point) return;
				const dx = point.x - this.gesture.start.x;
				const dy = point.y - this.gesture.start.y;
				this.gesture.dx = dx;
				this.gesture.dy = dy;
				this.gesture.moved = this.gesture.moved || Math.hypot(dx, dy) > 0.6;
				if (this.gesture.moved) this.previewMove(this.gesture.id, dx, dy, this.gesture);
			} else if (axis === 'z') {
				const dz = -this.millimetres(event.clientY - this.gesture.startY);
				this.gesture.dz = dz;
				this.gesture.moved = this.gesture.moved || Math.abs(dz) > 0.6;
				if (this.gesture.moved) this.previewMove(this.gesture.id, 0, 0, this.gesture);
			} else {
				const angle = (event.clientX - this.gesture.startX) * 0.4;
				this.gesture.angle = angle;
				this.gesture.moved = this.gesture.moved || Math.abs(angle) > 0.6;
				if (this.gesture.moved) this.previewMove(this.gesture.id, 0, 0, this.gesture);
			}
			return;
		}
		if (this.measuring && (!this.gesture || this.gesture.kind === 'measure')) {
			this.trackMeasure(event);
			return;
		}
		const point = this.applySnap(this.planePoint(event));
		this.reportCursor(point);
		if (!this.gesture) {
			if (this.edgePick) {
				this.hoverEdgeAt(event);
				return;
			}
			if (this.move) this.hoverHandle(event);
			else this.style.cursor = this.sketch && this.sketching && this.tool && this.tool !== 'select' ? 'crosshair' : '';
			this.hover = point?.snapped ? point : null;
			const editing = !!(this.sketch && this.sketching);
			const entity = editing ? (this.hitEntity(event) || '') : '';
			const hit = editing && point ? (this.hitPoint(event) || '') : '';
			if (entity !== (this.hoverEntity || '') || hit !== (this.hoverPoint || '')) {
				this.hoverEntity = entity;
				this.hoverPoint = hit;
				this.draw();
			} else this.placeSnapMarker();
			return;
		}
		if (!point) return;
		if (this.gesture.kind === 'pick' && this.gesture.origin) {
			this.gesture.current = point;
			this.gesture.moved = this.gesture.moved || Math.hypot(point.x - this.gesture.origin.x, point.y - this.gesture.origin.y) > 0.4;
			if (this.gesture.moved && this.gesture.ids?.length) this.previewShift(this.gesture.ids, point.x - this.gesture.origin.x, point.y - this.gesture.origin.y);
		}
		if (this.gesture.kind === 'drag') {
			this.gesture.current = point;
			this.gesture.moved = this.gesture.moved || Math.hypot(point.x - this.gesture.start.x, point.y - this.gesture.start.y) > 0.4;
			if (this.gesture.moved && !this.sketch?.points?.find((item) => item.id === this.gesture.id)?.fixed) this.previewDrag(this.gesture.id, point.x, point.y);
		}
		this.hover = point.snapped ? point : null;
		this.placeSnapMarker();
	}

	pointerUp(event) {
		if (event.pointerType === 'touch') {
			this.forgetTouch(event.pointerId);
			this.disarmTouchHold();
		}
		if (this.gesture?.kind === 'navigate') {
			if (this.touches.size >= 2) {
				this.reseatNavigate();
				return;
			}
			this.gesture = null;
			this.lodStamp = '';
			if (this.controls) this.controls.enabled = true;
			if (!this.move) this.style.cursor = '';
			return;
		}
		const gesture = this.gesture;
		if (gesture?.kind === 'pan' && event.button !== 2) return;
		this.gesture = null;
		this.lodStamp = '';
		if (this.controls) this.controls.enabled = true;
		if (!gesture) return;
		if (gesture.kind === 'edge') {
			const dragged = Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) > 5;
			if (dragged) return;
			const taken = edgeTaken(this.features, this.bodies, gesture.edge.body, gesture.edge.points);
			if (taken) {
				this.emit({ status: 'That edge is already picked.' });
				return;
			}
			this.emit({ edge: { body: gesture.edge.body, at: gesture.edge.at, along: gesture.edge.along, ...(gesture.edge.part ? { part: gesture.edge.part } : {}) } });
			return;
		}
		if (gesture.kind === 'pan') {
			if (gesture.moved) {
				if (this.solidMenu) this.closeSolidMenu();
			} else if (this.move) {
				this.abortMove();
				this.emit({ cancelMove: true });
				this.solidMenu = null;
				this.updateTemplate();
			} else this.openSolidMenu(event);
			if (!this.move) this.style.cursor = '';
			return;
		}
		if (gesture.kind === 'orbit') {
			if (!this.move) this.style.cursor = this.measuring ? 'crosshair' : '';
			if (!gesture.moved && !this.move && !this.measuring && !this.edgePick && (this.tool || 'select') === 'select') this.noteEmptyClick();
			return;
		}
		if (gesture.kind === 'shift') {
			this.emit({ pickPart: { id: this.furthestParent(gesture.id), shift: true } });
			return;
		}
		if (gesture.kind === 'drag') {
			if (gesture.draw && !gesture.moved) this.placeDraw(gesture.draw, gesture.start);
			else if (!gesture.moved || this.sketch?.points?.find((item) => item.id === gesture.id)?.fixed) this.emit({ select: { point: gesture.id } });
			else this.emit({ drag: { point: gesture.id, x: round(gesture.current.x), y: round(gesture.current.y) } });
			return;
		}
		if (gesture.kind === 'pick') {
			if (gesture.moved && gesture.ids?.length && gesture.origin && gesture.current) {
				const dx = gesture.current.x - gesture.origin.x;
				const dy = gesture.current.y - gesture.origin.y;
				const points = gesture.ids.map((id) => {
					const item = this.sketch?.points?.find((point) => point.id === id);
					return item ? { id, x: round(item.x + dx), y: round(item.y + dy) } : null;
				}).filter(Boolean);
				if (points.length) this.emit({ shift: { points } });
			} else if (gesture.draw && gesture.origin) this.placeDraw(gesture.draw, gesture.origin);
			else this.emit({ select: { entity: gesture.entity } });
			return;
		}
		if (gesture.kind === 'pull') {
			const distance = round(gesture.startZ + (event.clientY - gesture.startY) / gesture.pixels);
			if (Math.abs(distance - gesture.startZ) < 0.3) {
				this.emit({ pick: { face: gesture.face, start: gesture.start, triangle: gesture.triangle } });
				return;
			}
			this.emit({ pull: { face: gesture.face, distance: Math.max(0.4, distance) } });
			return;
		}
		if (gesture.kind === 'face' || gesture.kind === 'press') {
			const face = String(gesture.face || gesture.id || '');
			const part = gesture.part || this.furthestParent(face.split('.')[0]);
			this.emit({ pick: { face, part, start: gesture.start, triangle: gesture.triangle } });
			return;
		}
		if (gesture.kind === 'measure') {
			const point = this.measureSnap(event);
			if (!point) return;
			const picked: { x: number; y: number; z: number; kind: string; snap: string; normal?: unknown; face?: unknown } = { x: point.x, y: point.y, z: point.z, kind: point.kind, snap: point.snap };
			if (point.normal) picked.normal = point.normal;
			if (point.face) picked.face = point.face;
			this.emit({ measure: picked });
			return;
		}
		if (gesture.kind === 'pivot') {
			if (gesture.moved && gesture.offset) this.emit({ pivot: { id: gesture.pivotId, x: gesture.offset.x, y: gesture.offset.y, z: gesture.offset.z } });
			return;
		}
		if (gesture.kind === 'move') {
			const finish = () => { if (gesture.once) this.emit({ endMove: true }); };
			if (!gesture.moved) {
				this.pivotHover = '';
				this.style.cursor = '';
				this.stylePivot();
				finish();
				return;
			}
			gesture.snap = event.shiftKey ? 0.1 : 1;
			const axis = gesture.axis || 'xy';
			if (axis === 'line') gesture.slide = this.axisSlide(event, gesture);
			const point = axis === 'xy' ? (this.planePoint(event) || gesture.start) : gesture.start;
			const pose = this.posedMove(gesture, point.x - gesture.start.x, point.y - gesture.start.y);
			if (!pose) {
				finish();
				return;
			}
			const origin = gesture.origin || {};
			const landed = {
				id: gesture.id,
				snap: pose.landed.note,
				once: !!gesture.once,
				dx: round(pose.landed.x - (origin.x || 0)),
				dy: round(pose.landed.y - (origin.y || 0)),
				dz: round(pose.landed.z - (origin.z || 0)),
				turn: round((axis === 'rx' ? pose.landed.rx : pose.landed.rz) - (axis === 'rx' ? origin.rx || 0 : origin.rz || 0)),
			};
			this.hideReadout();
			this.pivotHover = '';
			this.style.cursor = '';
			this.stylePivot();
			if (axis === 'line') this.emit({ move: { ...landed, axis: 'line', x: pose.landed.x, y: pose.landed.y, z: pose.landed.z } });
			else if (axis === 'z') this.emit({ move: { ...landed, axis: 'z', value: pose.landed.z } });
			else if (axis === 'rx' || axis === 'rz') this.emit({ move: { ...landed, axis, value: axis === 'rx' ? pose.landed.rx : pose.landed.rz, pivot: pose.pivot } });
			else this.emit({ move: { ...landed, axis: 'xy', x: pose.landed.x, y: pose.landed.y } });
			finish();
		}
	}

	cancelGesture() {
		this.disarmTouchHold();
		this.touches?.clear();
		this.gesture = null;
		this.preview = null;
		if (this.controls) this.controls.enabled = true;
		if (!this.move) this.style.cursor = '';
		this.draw();
	}

	abortMove() {
		const moving = this.gesture?.kind === 'move';
		this.gesture = null;
		this.hideReadout();
		if (this.controls) this.controls.enabled = true;
		if (moving) this.applyPlacements();
		this.draw();
	}

	showMoveReadout(gesture, placed, landed) {
		const label = this.shadowRoot?.querySelector('.readout');
		if (!(label instanceof HTMLElement) || !landed) return;
		const origin = gesture.origin || { x: placed?.x || 0, y: placed?.y || 0, z: placed?.z || 0, rx: placed?.rx || 0, rz: placed?.rz || 0 };
		const text = moveReadout(this.partName(gesture.id), landed, origin, gesture.axis || 'xy');
		if (text !== gesture.readout) {
			gesture.readout = text;
			this.emit({ dragging: text });
		}
		label.hidden = false;
		label.textContent = text;
		const holder = this.group?.children.find((child) => child.userData?.kind === 'placer');
		const spin = holder?.children.find((child) => child.userData?.kind === 'placer-spin');
		const target = spin || holder;
		if (!target || !this.camera) return;
		target.updateWorldMatrix(true, true);
		const box = new THREE.Box3().setFromObject(target);
		const point = box.isEmpty() ? target.getWorldPosition(new THREE.Vector3()) : box.getCenter(new THREE.Vector3());
		point.y += box.isEmpty() ? 0 : (box.max.y - box.min.y) / 2;
		point.project(this.camera);
		if (point.z > 1) {
			label.hidden = true;
			return;
		}
		const canvas = this.shadowRoot.querySelector('canvas.gl');
		const width = canvas?.clientWidth || 1;
		const height = canvas?.clientHeight || 1;
		label.style.left = `${(point.x * 0.5 + 0.5) * width}px`;
		label.style.top = `${(-point.y * 0.5 + 0.5) * height}px`;
	}

	hideReadout() {
		const label = this.shadowRoot?.querySelector('.readout');
		if (label instanceof HTMLElement) label.hidden = true;
		if (this.gesture) this.gesture.readout = '';
	}

	partName(id) {
		const feature = (this.features || []).find((item) => item.id === id);
		if (feature?.name) return feature.name;
		const body = (this.bodies || []).find((item) => item.id === id);
		return body?.name || id || 'Part';
	}

	solidMenuItems() {
		const menu = this.solidMenu;
		if (!menu) return [];
		const selects = selectChoices(menu.chain || []);
		const move = this.moveItem();
		const none = { id: 'none', label: 'Select none', disabled: !(this.picked || []).length && !this.face };
		if (!menu.id) {
			return [
				none,
				...(move ? [move] : []),
				{ id: 'paste', label: 'Paste', hint: 'Ctrl+V', disabled: !this.clip || !!this.assembly },
				{ id: 'undo', label: 'Undo', hint: 'Ctrl+Z' },
				{ id: 'redo', label: 'Redo', hint: 'Ctrl+Y' },
			];
		}
		if (this.assembly) {
			return [
				none,
				{ id: 'move', label: 'Move' },
				{ id: 'hide', label: 'Hide', hint: 'Ctrl+H' },
			];
		}
		const compound = [
			{ id: 'merge', label: 'Merge', disabled: (menu.count || 0) < 1 },
			{ id: 'diff', label: 'Diff', disabled: (menu.count || 0) < 1 },
			{ id: 'intersect', label: 'Intersect', disabled: (menu.count || 0) < 1 },
		];
		return [
			none,
			...selects,
			...(move ? [move] : []),
			{ id: 'copy', label: 'Copy', hint: 'Ctrl+C' },
			{ id: 'hide', label: 'Hide', hint: 'Ctrl+H' },
			...compound,
			{ id: 'delete', label: 'Delete', hint: 'Del' },
		];
	}

	/** Move is offered for the current selection, and only once something is selected. */
	moveItem() {
		const picked = this.picked || [];
		const id = picked[picked.length - 1] || '';
		if (!id) return null;
		const feature = (this.features || []).find((item) => item.id === id);
		const body = (this.bodies || []).find((item) => item.id === id);
		const movable = !!body || (!!feature && (isMovableSolid(feature.type) || feature.type === 'merge' || feature.type === 'sketch'));
		return movable ? { id: 'move', label: 'Move' } : null;
	}

	/** The furthest feature parent, or the part itself. The owning body does not count. */
	furthestParent(id) {
		if (!id) return '';
		const chain = parentChain(this.features || [], this.bodies || [], id);
		return chain[chain.length - 1]?.id || id;
	}

	openSolidMenu(event) {
		event.preventDefault();
		event.stopPropagation();
		if (this.move || this.gesture?.kind === 'move') {
			this.abortMove();
			this.emit({ cancelMove: true });
			this.solidMenu = null;
			this.updateTemplate();
			return;
		}
		const face = this.hitFace(event);
		const id = face?.id ? String(face.id).split('.')[0] : '';
		const picked = this.picked || [];
		const count = id && picked.includes(id) ? picked.length : (id ? 1 : picked.length);
		const chain = id ? parentChain(this.features || [], this.bodies || [], id) : [];
		this.solidMenu = { x: event.clientX, y: event.clientY, id, count, chain };
		this.updateTemplate();
	}

	closeSolidMenu() {
		this.solidMenu = null;
		this.updateTemplate();
	}

	pickSolidMenu(action) {
		const menu = this.solidMenu;
		this.solidMenu = null;
		this.updateTemplate();
		if (!menu) return;
		if (action === 'none') this.emit({ clearSelection: true });
		if (action.startsWith('select:')) this.emit({ pickPart: { id: action.slice(7) } });
		if (action === 'move') {
			const picked = this.picked || [];
			const id = this.assembly ? (menu.id || picked[picked.length - 1] || '') : (picked[picked.length - 1] || '');
			if (id) this.emit({ movePart: id });
		}
		if (action === 'copy') this.emit({ solidMenu: 'copy', id: menu.id });
		if (action === 'hide') this.emit({ solidMenu: 'hide', id: menu.id });
		if (action === 'paste') this.emit({ solidMenu: 'paste' });
		if (action === 'undo') this.emit({ solidMenu: 'undo' });
		if (action === 'redo') this.emit({ solidMenu: 'redo' });
		if (action === 'delete') this.emit({ solidMenu: 'delete', id: menu.id });
		if (action === 'merge' || action === 'diff' || action === 'intersect') this.emit({ compound: action, id: menu.id || '' });
	}

	previewDrag(id, x, y) {
		if (itemOwning(this.sketch, id)) {
			const sizes: Record<string, number> = {};
			for (const pointId of joinedPointIds(this.sketch, id)) {
				const next = draggedSizes(this.sketch, this.parameters || {}, pointId, x, y);
				if (next) Object.assign(sizes, next);
			}
			if (!Object.keys(sizes).length) return;
			this.preview = layoutSketch(this.sketch, { ...(this.parameters || {}), ...sizes });
			this.draw();
			return;
		}
		const sketch = cloneSketch(this.sketch);
		const outer = outerPoints(sketch);
		if (outer.has(id) && sketch.constraints.some((constraint) => constraint.type === 'coincident' && constraint.at)) {
			const width = Math.abs(x) * 2;
			const depth = Math.abs(y) * 2;
			const signs: Record<string, number[]> = { sw: [-1, -1], se: [1, -1], ne: [1, 1], nw: [-1, 1] };
			for (const pointId of outer) {
				const point = sketch.points.find((item) => item.id === pointId);
				const sign = signs[String(pointId)] || [Math.sign(point.x) || 1, Math.sign(point.y) || 1];
				point.x = (sign[0] * width) / 2;
				point.y = (sign[1] * depth) / 2;
			}
		} else if (outer.has(id)) {
			const point = sketch.points.find((item) => item.id === id);
			const x0 = point.x;
			const y0 = point.y;
			for (const pointId of outer) {
				const corner = sketch.points.find((item) => item.id === pointId);
				if (Math.abs(corner.x - x0) < 1e-3) corner.x = x;
				if (Math.abs(corner.y - y0) < 1e-3) corner.y = y;
			}
		} else {
			const point = sketch.points.find((item) => item.id === id);
			if (point) {
				point.x = x;
				point.y = y;
			}
		}
		this.preview = sketch;
		this.draw();
	}

	previewShape(anchor, point) {
		if (!this.sketch?.points) return;
		const sketch = { ...this.sketch, points: [...this.sketch.points], entities: [...this.sketch.entities] };
		const { tool, start } = anchor;
		const reach = Math.hypot(point.x - start.x, point.y - start.y);
		const loop = (corners) => {
			corners.forEach((corner, index) => sketch.points.push({ id: `preview-${index}`, x: corner.x, y: corner.y }));
			corners.forEach((_, index) => sketch.entities.push({ id: `preview-e${index}`, type: 'line', a: `preview-${index}`, b: `preview-${(index + 1) % corners.length}` }));
		};
		if (tool === 'line' || tool === 'curve' || (tool === 'arc' && !anchor.end)) {
			sketch.points.push({ id: 'preview-a', x: start.x, y: start.y }, { id: 'preview-b', x: point.x, y: point.y });
			sketch.entities.push({ id: 'preview-line', type: 'line', a: 'preview-a', b: 'preview-b' });
		}
		if (tool === 'arc' && anchor.end) {
			const sagitta = sagittaOf(start, anchor.end, point);
			const bias = arcCrown(start, anchor.end, point, bendFree(point));
			sketch.points.push({ id: 'preview-a', x: start.x, y: start.y }, { id: 'preview-b', x: anchor.end.x, y: anchor.end.y });
			sketch.entities.push({ id: 'preview-arc', type: 'arc', a: 'preview-a', b: 'preview-b', sagitta, ...(bias ? { bias } : {}) });
		}
		if (tool === 'center-arc' && !anchor.end) {
			sketch.points.push({ id: 'preview-a', x: start.x, y: start.y }, { id: 'preview-b', x: point.x, y: point.y }, { id: 'preview-c', x: start.x, y: start.y });
			sketch.entities.push({ id: 'preview-line', type: 'line', a: 'preview-a', b: 'preview-b' });
			if (reach > 0.05) sketch.entities.push({ id: 'preview-circle', type: 'circle', center: 'preview-c', radius: reach });
		}
		if (tool === 'center-arc' && anchor.end) {
			const placed = centerArc(start, anchor.end, anchor.sweep);
			const end = placed?.end || anchor.end;
			sketch.points.push(
				{ id: 'preview-a', x: anchor.end.x, y: anchor.end.y },
				{ id: 'preview-b', x: end.x, y: end.y },
				{ id: 'preview-c', x: start.x, y: start.y },
			);
			sketch.entities.push(
				{ id: 'preview-radius-a', type: 'line', a: 'preview-c', b: 'preview-a' },
				{ id: 'preview-radius-b', type: 'line', a: 'preview-c', b: 'preview-b' },
			);
			const radius = Math.hypot(anchor.end.x - start.x, anchor.end.y - start.y);
			if (radius > 0.05) sketch.entities.push({ id: 'preview-guide', type: 'circle', center: 'preview-c', radius });
			if (placed && Math.abs(sagittaOf(placed.start, placed.end, placed.through)) >= 0.02) {
				sketch.entities.push({ id: 'preview-arc', type: 'arc', a: 'preview-a', b: 'preview-b', sagitta: sagittaOf(placed.start, placed.end, placed.through) });
			}
		}
		if (tool === 'circle') {
			sketch.points.push({ id: 'preview-c', x: start.x, y: start.y });
			sketch.entities.push({ id: 'preview-circle', type: 'circle', center: 'preview-c', radius: reach });
		}
		if (tool === 'rectangle') loop([{ x: start.x, y: start.y }, { x: point.x, y: start.y }, { x: point.x, y: point.y }, { x: start.x, y: point.y }]);
		if (tool === 'polygon' && reach > 0.05) loop(polygonCorners(start.x, start.y, reach, 6, (Math.atan2(point.y - start.y, point.x - start.x) * 180) / Math.PI));
		this.preview = sketch;
		this.draw();
	}

	emit(detail) {
		this.dispatchEvent(new CustomEvent('sketch', { detail, bubbles: true, composed: true }));
	}

	reportCursor(point) {
		const sketching = !!(this.sketch && this.sketching);
		const fixed = (value) => formatMeasure(value);
		const text = point ? `${sketching ? `${this.sketch.name || this.sketch.id}  ` : ''}X ${fixed(point.x)}  Y ${fixed(point.y)} mm${snapLabel(point)}` : '';
		if (text === this.cursorText) return;
		this.cursorText = text;
		this.dispatchEvent(new CustomEvent('cursor', { detail: { text }, bubbles: true, composed: true }));
	}

	publishPresence(event) {
		if (!event) {
			if (this.presenceKey === '') return;
			this.presenceKey = '';
			this.dispatchEvent(new CustomEvent('presence', { detail: { cursor: null }, bubbles: true, composed: true }));
			return;
		}
		const point = this.modelPoint(event);
		if (!point) return;
		const cursor = {
			x: Math.round(point.x * 10) / 10,
			y: Math.round(point.y * 10) / 10,
			z: Math.round(point.z * 10) / 10,
		};
		const key = `${cursor.x},${cursor.y},${cursor.z}`;
		if (key === this.presenceKey) return;
		this.presenceKey = key;
		this.dispatchEvent(new CustomEvent('presence', { detail: { cursor }, bubbles: true, composed: true }));
	}

	modelPoint(event) {
		if (!this.camera) return null;
		const frame = (this.tool && this.tool !== 'select') || (this.sketching && !this.move) ? this.sketchFrame() : null;
		if (frame) return this.rayOnPlane(event, frame.origin, frame.normal);
		const canvas = this.shadowRoot?.querySelector('canvas.gl');
		if (!canvas) return null;
		const rect = canvas.getBoundingClientRect();
		if (!rect.width || !rect.height) return null;
		const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
		const raycaster = this.raycaster || new THREE.Raycaster();
		this.raycaster = raycaster;
		raycaster.setFromCamera(ndc, this.camera);
		const hit = new THREE.Vector3();
		const cadZ = this.dragPlaneZ();
		const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -cadZ);
		if (!raycaster.ray.intersectPlane(plane, hit)) return null;
		return { x: hit.x, y: -hit.z, z: cadZ };
	}

	syncCompany() {
		if (!this.group) return;
		const people = (this.company || []).filter((person) => person?.cursor && Number.isFinite(person.cursor.x) && Number.isFinite(person.cursor.y) && Number.isFinite(person.cursor.z));
		const ids = new Set(people.map((person) => person.id));
		for (const child of [...this.group.children]) {
			if (child.userData?.kind !== 'company') continue;
			if (ids.has(child.userData.id)) continue;
			this.group.remove(child);
			disposeObject(child);
		}
		for (const person of people) {
			const token = `${person.name}:${person.colour}`;
			let mark = this.group.children.find((child) => child.userData?.kind === 'company' && child.userData.id === person.id);
			if (!mark || mark.userData.token !== token) {
				if (mark) {
					this.group.remove(mark);
					disposeObject(mark);
				}
				mark = companyMark(person);
				mark.userData = { kind: 'company', id: person.id, name: person.name, token };
				this.group.add(mark);
			}
			mark.position.set(person.cursor.x, person.cursor.y, person.cursor.z);
		}
	}

	placementFor(faceId) {
		if (!faceId) return null;
		const id = String(faceId).split('.')[0];
		return (this.placements || []).find((item) => item.id === id) || null;
	}

	syncPlacer() {
		if (!this.group) return;
		const placer = this.placer;
		const existing = this.group.children.find((child) => child.userData?.kind === 'placer');
		if (!placer?.mesh?.positions?.length) {
			if (existing) {
				this.group.remove(existing);
				disposeObject(existing);
			}
			this.clearPlacerMates();
			this.placerToken = '';
			return;
		}
		const company = placer.company || [];
		const token = `${placer.id}:${placer.local ? 'local' : 'body'}:${placer.mesh.indices?.length || 0}:${company.map((item) => `${item.id}:${item.mesh?.indices?.length || 0}`).join(',')}`;
		if (existing && token === this.placerToken) {
			if (!(this.gesture?.kind === 'move' && this.gesture.moved)) this.restPlacer();
			return;
		}
		if (existing) {
			this.group.remove(existing);
			disposeObject(existing);
		}
		this.clearPlacerMates();
		this.placerToken = token;
		const holder = new THREE.Group();
		holder.userData = { kind: 'placer', id: placer.id };
		const spin = new THREE.Group();
		spin.userData = { kind: 'placer-spin' };
		if (placer.lines?.length) {
			const geometry = new THREE.BufferGeometry();
			geometry.setAttribute('position', new THREE.Float32BufferAttribute(placer.lines, 3));
			const wire = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: sceneColors().accent }));
			wire.userData.kind = 'placer';
			spin.add(wire);
			holder.add(spin);
			this.group.add(holder);
			this.applyClip();
			if (!(this.gesture?.kind === 'move' && this.gesture.moved)) this.restPlacer();
			return;
		}
		const geometry = meshGeometry(placer.mesh);
		const solid = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
			color: sceneColors().accent,
			transparent: true,
			opacity: 0.45,
			depthWrite: false,
			roughness: 0.45,
			metalness: 0,
			side: THREE.DoubleSide,
			polygonOffset: true,
			polygonOffsetFactor: -2,
			polygonOffsetUnits: -2,
		}));
		solid.userData.kind = 'placer';
		const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 20), new THREE.LineBasicMaterial({ color: 0xf6d7a8 }));
		edges.userData.kind = 'placer';
		spin.add(solid);
		spin.add(edges);
		holder.add(spin);
		this.group.add(holder);
		for (const mate of company) {
			if (!mate.mesh?.positions?.length) continue;
			const mateHolder = placerPiece(mate.mesh);
			mateHolder.userData = { kind: 'placer-mate', id: mate.id };
			this.group.add(mateHolder);
		}
		this.applyClip();
		if (!(this.gesture?.kind === 'move' && this.gesture.moved)) this.restPlacer();
	}

	clearPlacerMates() {
		if (!this.group) return;
		for (const child of [...this.group.children]) {
			if (child.userData?.kind !== 'placer-mate') continue;
			this.group.remove(child);
			disposeObject(child);
		}
	}

	placeCompany(poseFor) {
		if (!this.group) return;
		for (const child of this.group.children) {
			if (child.userData?.kind !== 'placer-mate') continue;
			const pose = poseFor(child.userData.id);
			if (pose) applyPlacement(child, pose);
		}
	}

	restPlacer() {
		const placed = (this.placements || []).find((item) => item.id === this.placer?.id);
		if (!placed) return;
		if (this.placer?.local) {
			const turn = this.placer.spin || {};
			this.applyMovePose({
				body: { x: placed.anchorX || 0, y: placed.anchorY || 0, z: placed.anchorZ || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 },
				spin: this.spinAt(placed, { x: placed.x || 0, y: placed.y || 0, z: placed.z || 0, rx: turn.rx || 0, ry: turn.ry || 0, rz: turn.rz || 0 }),
			});
		} else {
			this.applyMovePose({
				body: { x: placed.x || 0, y: placed.y || 0, z: placed.z || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 },
				spin: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
			});
		}
		this.placeCompany((id) => this.restPose(id));
	}

	restPose(id) {
		const placed = (this.placements || []).find((item) => item.id === id);
		if (!placed) return null;
		return { x: placed.x || 0, y: placed.y || 0, z: placed.z || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 };
	}

	spinAt(placed, pose) {
		const pivot = this.placer?.pivot || {};
		return {
			x: (pose?.x ?? placed?.x ?? 0) + (pivot.x || 0),
			y: (pose?.y ?? placed?.y ?? 0) + (pivot.y || 0),
			z: (pose?.z ?? placed?.z ?? 0) + (pivot.z || 0),
			rx: pose?.rx || 0,
			ry: pose?.ry || 0,
			rz: pose?.rz || 0,
		};
	}

	applyMovePose(pose) {
		const holder = this.group?.children.find((child) => child.userData?.kind === 'placer');
		const spin = holder?.children.find((child) => child.userData?.kind === 'placer-spin');
		if (!holder || !spin || !pose) return;
		applyPlacement(holder, pose.body);
		applyPlacement(spin, pose.spin);
	}

	previewMove(featureId, dx, dy, gesture) {
		const pose = this.posedMove(gesture, dx, dy);
		if (!pose) return;
		const { placed, local, landed } = pose;
		this.showMoveReadout(gesture, placed, landed);
		this.syncPivot();
		if (local) {
			this.applyMovePose({
				body: { x: placed.anchorX || 0, y: placed.anchorY || 0, z: placed.anchorZ || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 },
				spin: this.spinAt(placed, landed),
			});
		} else {
			this.applyMovePose({
				body: { x: landed.x, y: landed.y, z: landed.z, rx: landed.rx, ry: landed.ry, rz: landed.rz },
				spin: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
			});
		}
		const before = { x: placed.x || 0, y: placed.y || 0, z: placed.z || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 };
		const after = { x: landed.x, y: landed.y, z: landed.z, rx: landed.rx, ry: landed.ry, rz: landed.rz };
		this.placeCompany((id) => {
			const rest = this.restPose(id);
			return rest && !local ? carryPlacement(before, after, rest) : rest;
		});
		this.fitGrid();
	}

	posedMove(gesture, dx, dy) {
		const placed = (this.placements || []).find((item) => item.id === gesture?.id);
		if (!placed) return null;
		const axis = gesture.axis || 'xy';
		const step = gesture.snap || 1;
		const local = this.placer ? !!this.placer.local : !!placed.local;
		const spin = this.placer?.spin || {};
		const baseRx = local ? spin.rx || 0 : placed.rx || 0;
		const baseRz = local ? spin.rz || 0 : placed.rz || 0;
		if (axis === 'line' && gesture.dir) {
			const distance = snapTo(gesture.slide || 0, step);
			const dir = gesture.dir;
			return {
				placed,
				local,
				pivot: null,
				landed: {
					x: round((gesture.origin?.x || placed.x || 0) + dir.x * distance),
					y: round((gesture.origin?.y || placed.y || 0) + dir.y * distance),
					z: round((gesture.origin?.z || placed.z || 0) + dir.z * distance),
					rx: round(baseRx),
					ry: round(local ? spin.ry || 0 : placed.ry || 0),
					rz: round(baseRz),
					note: '',
				},
			};
		}
		const grid = {
			x: axis === 'xy' ? snapTo((placed.x || 0) + dx, step) : placed.x || 0,
			y: axis === 'xy' ? snapTo((placed.y || 0) + dy, step) : placed.y || 0,
			z: axis === 'z' ? snapTo((placed.z || 0) + (gesture.dz || 0), step) : placed.z || 0,
			rx: axis === 'rx' ? snapTo(baseRx + (gesture.angle || 0), step) : baseRx,
			ry: local ? spin.ry || 0 : placed.ry || 0,
			rz: axis === 'rz' ? snapTo(baseRz + (gesture.angle || 0), step) : baseRz,
		};
		const snap = axis === 'rx' || axis === 'rz' ? { dx: 0, dy: 0, dz: 0, note: '' } : this.alignMove(placed, grid, axis);
		let x = grid.x;
		let y = grid.y;
		let z = grid.z;
		if (local) {
			const body = placementMatrix({ x: placed.anchorX || 0, y: placed.anchorY || 0, z: placed.anchorZ || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 });
			const delta = unrotate(body, snap.dx, snap.dy, snap.dz);
			x += delta.x;
			y += delta.y;
			z += delta.z;
		} else {
			x += snap.dx;
			y += snap.dy;
			z += snap.dz;
		}
		const resting = { x: placed.x || 0, y: placed.y || 0, z: placed.z || 0, rx: baseRx, ry: grid.ry, rz: baseRz };
		const requested = { x, y, z, rx: grid.rx, ry: grid.ry, rz: grid.rz };
		const pivot = axis === 'rx' || axis === 'rz' ? this.cadPivot(resting) : null;
		const settled = pivot ? settledPose(resting, requested, pivot) : requested;
		return {
			placed,
			local,
			pivot,
			landed: { x: round(settled.x), y: round(settled.y), z: round(settled.z), rx: round(settled.rx), ry: round(settled.ry), rz: round(settled.rz), note: snap.note || '' },
		};
	}

	restingPose(id) {
		const placed = (this.placements || []).find((item) => item.id === id);
		if (!placed) return null;
		const local = this.placer ? !!this.placer.local : !!placed.local;
		const spin = this.placer?.spin || {};
		return {
			x: placed.x || 0,
			y: placed.y || 0,
			z: placed.z || 0,
			rx: local ? spin.rx || 0 : placed.rx || 0,
			ry: local ? spin.ry || 0 : placed.ry || 0,
			rz: local ? spin.rz || 0 : placed.rz || 0,
		};
	}

	pivotNudge(id) {
		const parameters = this.parameters || {};
		return {
			x: Number(parameters[`${id}.px`]) || 0,
			y: Number(parameters[`${id}.py`]) || 0,
			z: Number(parameters[`${id}.pz`]) || 0,
		};
	}

	/** Turn point in the same space as the part's position. The centre stays on the part. */
	cadPivot(pose) {
		const center = boundsCenter(this.placer?.mesh?.positions);
		if (!center || !pose) return null;
		return worldPivot(center, this.pivotNudge(this.placer?.id || ''), pose);
	}

	/** Where the marker sits in the viewport group: the turn point, including the body placement. */
	markerAt(pose, offset) {
		const center = boundsCenter(this.placer?.mesh?.positions);
		const placed = (this.placements || []).find((item) => item.id === this.placer?.id);
		if (!center || !pose || !placed) return null;
		const owner = placed.local ? placed.id : placed.bodyId;
		let point = worldPivot(center, offset || this.pivotNudge(owner), pose);
		const sketchPivot = this.placer?.pivot;
		if (sketchPivot) point = { x: point.x + (sketchPivot.x || 0), y: point.y + (sketchPivot.y || 0), z: point.z + (sketchPivot.z || 0) };
		if (!placed.local) return point;
		const anchor = { x: placed.anchorX || 0, y: placed.anchorY || 0, z: placed.anchorZ || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 };
		return worldPivot({ x: 0, y: 0, z: 0 }, point, anchor);
	}

	hitsPivot(event) {
		let marker = null;
		this.group?.traverse((child) => {
			if (!marker && child.userData?.kind === 'pivot') marker = child;
		});
		if (!marker || !this.camera) return false;
		const cad = new THREE.Vector3();
		marker.getWorldPosition(cad);
		cad.project(this.camera);
		if (cad.z > 1) return false;
		const canvas = this.shadowRoot?.querySelector('canvas.gl');
		const rect = canvas?.getBoundingClientRect();
		if (!rect?.width) return false;
		const x = (cad.x * 0.5 + 0.5) * rect.width;
		const y = (-cad.y * 0.5 + 0.5) * rect.height;
		return Math.hypot(event.clientX - rect.left - x, event.clientY - rect.top - y) < 16;
	}

	dragPivot(gesture, event) {
		const point = this.planePoint(event) || gesture.start;
		const lifting = event.altKey;
		const dz = lifting ? -this.millimetres(event.clientY - gesture.startY) : 0;
		const dx = lifting ? 0 : point.x - gesture.start.x;
		const dy = lifting ? 0 : point.y - gesture.start.y;
		let delta = { x: dx, y: dy, z: dz };
		if (gesture.anchor) delta = unrotate(placementMatrix(gesture.anchor), delta.x, delta.y, delta.z);
		if (gesture.resting) delta = unrotate(placementMatrix(gesture.resting), delta.x, delta.y, delta.z);
		const step = event.shiftKey ? 0.1 : 1;
		gesture.offset = {
			x: snapTo((gesture.origin?.x || 0) + delta.x, step),
			y: snapTo((gesture.origin?.y || 0) + delta.y, step),
			z: snapTo((gesture.origin?.z || 0) + delta.z, step),
		};
		gesture.moved = gesture.moved || Math.hypot(dx, dy, dz) > 0.6;
		if (gesture.moved) this.syncPivot();
	}

	syncPivot() {
		if (!this.group) return;
		let existing = null;
		this.group.traverse((child) => {
			if (!existing && child.userData?.kind === 'pivot') existing = child;
		});
		const holder = this.group.children.find((child) => child.userData?.kind === 'placer');
		const spin = holder?.children.find((child) => child.userData?.kind === 'placer-spin');
		const center = boundsCenter(this.placer?.mesh?.positions);
		if (!this.move || !spin || !center) {
			if (existing) {
				existing.parent?.remove(existing);
				disposeObject(existing);
			}
			return;
		}
		const marker = existing || pivotMarker();
		if (marker.parent !== spin) spin.add(marker);
		const nudge = this.pivotNudge(this.placer?.id || '');
		marker.position.set(center.x + nudge.x, center.y + nudge.y, center.z + nudge.z);
		this.stylePivot();
	}

	pivotObject() {
		let marker = null;
		this.group?.traverse((child) => {
			if (!marker && child.userData?.kind === 'pivot') marker = child;
		});
		return marker;
	}

	/** Which part of the centre handle is under the pointer: the sphere, or one line. */
	handleHit(event) {
		const marker = this.pivotObject();
		if (!marker || !this.camera) return '';
		marker.updateWorldMatrix(true, true);
		const canvas = this.shadowRoot?.querySelector('canvas.gl');
		const rect = canvas?.getBoundingClientRect();
		if (!rect?.width) return '';
		const project = (local) => {
			const point = local.clone();
			marker.localToWorld(point);
			point.project(this.camera);
			return {
				x: (point.x * 0.5 + 0.5) * rect.width,
				y: (-point.y * 0.5 + 0.5) * rect.height,
				behind: point.z > 1,
			};
		};
		const center = project(new THREE.Vector3());
		if (center.behind) return '';
		const mx = event.clientX - rect.left;
		const my = event.clientY - rect.top;
		const rim = project(new THREE.Vector3(2.2, 0, 0));
		const sphere = Math.max(12, Math.hypot(rim.x - center.x, rim.y - center.y));
		if (Math.hypot(mx - center.x, my - center.y) <= sphere) return 'sphere';
		const arm = 12;
		let best = '';
		let bestDistance = 10;
		for (const axis of ['x', 'y', 'z']) {
			const dir = axis === 'x' ? new THREE.Vector3(arm, 0, 0) : axis === 'y' ? new THREE.Vector3(0, arm, 0) : new THREE.Vector3(0, 0, arm);
			const start = project(dir.clone().multiplyScalar(-1));
			const end = project(dir);
			if (start.behind && end.behind) continue;
			if (Math.hypot(end.x - start.x, end.y - start.y) < 6) continue;
			const distance = segmentDistance({ x: mx, y: my }, start, end);
			if (distance < bestDistance) {
				bestDistance = distance;
				best = axis;
			}
		}
		return best;
	}

	/** Line direction in the same space as the part's position, plus the world shaft the drag follows. */
	axisAim(axis) {
		const marker = this.pivotObject();
		const holder = this.group?.children.find((child) => child.userData?.kind === 'placer');
		if (!marker || !holder || !this.group) return null;
		marker.updateWorldMatrix(true, true);
		const local = axis === 'x' ? new THREE.Vector3(1, 0, 0) : axis === 'y' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
		const origin = new THREE.Vector3();
		const tip = local.clone();
		marker.localToWorld(origin);
		marker.localToWorld(tip);
		const world = tip.sub(origin);
		if (world.lengthSq() < 1e-8) return null;
		world.normalize();
		const space = this.placer?.local ? holder : this.group;
		const from = origin.clone();
		const to = origin.clone().add(world);
		space.updateWorldMatrix(true, false);
		space.worldToLocal(from);
		space.worldToLocal(to);
		const dir = to.sub(from);
		if (dir.lengthSq() < 1e-8) return null;
		dir.normalize();
		return {
			dir: { x: dir.x, y: dir.y, z: dir.z },
			origin: { x: origin.x, y: origin.y, z: origin.z },
			world: { x: world.x, y: world.y, z: world.z },
		};
	}

	axisSlide(event, gesture) {
		if (!this.camera || !gesture?.axisDir || !gesture.axisOrigin) return gesture?.slide || 0;
		const canvas = this.shadowRoot?.querySelector('canvas.gl');
		const rect = canvas?.getBoundingClientRect();
		if (!rect?.width) return gesture.slide || 0;
		const raycaster = this.raycaster || new THREE.Raycaster();
		this.raycaster = raycaster;
		const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
		raycaster.setFromCamera(ndc, this.camera);
		const origin = new THREE.Vector3(gesture.axisOrigin.x, gesture.axisOrigin.y, gesture.axisOrigin.z);
		const dir = new THREE.Vector3(gesture.axisDir.x, gesture.axisDir.y, gesture.axisDir.z).normalize();
		const view = new THREE.Vector3();
		this.camera.getWorldDirection(view);
		const normal = view.sub(dir.clone().multiplyScalar(view.dot(dir)));
		if (normal.lengthSq() < 1e-8) return gesture.slide || 0;
		normal.normalize();
		const hit = new THREE.Vector3();
		if (!raycaster.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(normal, origin), hit)) return gesture.slide || 0;
		return hit.sub(origin).dot(dir);
	}

	hoverHandle(event) {
		const hit = this.handleHit(event);
		const next = hit === 'x' || hit === 'y' || hit === 'z' ? hit : '';
		if (next !== (this.pivotHover || '')) {
			this.pivotHover = next;
			this.stylePivot();
		}
		this.style.cursor = hit ? 'grab' : '';
	}

	stylePivot() {
		const marker = this.pivotObject();
		if (!marker) return;
		const hot = this.gesture?.kind === 'move' && this.gesture.line ? this.gesture.line : (this.pivotHover || '');
		for (const child of marker.children) {
			if (child.userData?.kind !== 'pivot-axis') continue;
			const on = child.userData.axis === hot;
			const thick = on ? 2.8 : 1;
			child.scale.set(thick, 1, thick);
			child.material?.color?.set(on ? 0xffffff : 0xd6e6ff);
		}
	}

	alignMove(placed, grid, axis) {
		const mesh = this.placer?.mesh;
		if (!mesh?.positions?.length) return { dx: 0, dy: 0, dz: 0, note: '' };
		const local = !!this.placer.local;
		const body = local
			? { x: placed.anchorX || 0, y: placed.anchorY || 0, z: placed.anchorZ || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 }
			: grid;
		const spin = local ? this.spinAt(placed, grid) : { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
		const moving = boundsAt(mesh.positions, compose(placementMatrix(body), placementMatrix(spin)));
		const axes: Array<'x' | 'y' | 'z'> = axis === 'z' ? ['z'] : ['x', 'y'];
		const reach = Math.min(8, Math.max(1.5, this.millimetres(14)));
		return snapMove(moving, this.snapTargets(placed.bodyId), axes, reach);
	}

	snapTargets(bodyId) {
		const skip = String(bodyId || '');
		const targets = [];
		for (const body of this.bodies || []) {
			const id = String(body?.id || '');
			if (!id || id === skip || id.startsWith(`${skip}:`)) continue;
			if (!body.mesh?.positions?.length) continue;
			const box = boundsAt(body.mesh.positions, placementMatrix(body.placement));
			if (!box) continue;
			const only = Array.isArray(body.features) && body.features.length === 1 ? body.features[0] : '';
			targets.push({ box, name: body.name || only || 'a solid' });
		}
		return targets;
	}

	faceZ() {
		if (this.bodyObjects?.size) {
			let max = 0;
			for (const holder of this.bodyObjects.values()) {
				if (holder.visible === false) continue;
				if (holder.isInstance && holder.mesh) {
					holder.mesh.getMatrixAt(holder.index, scratchMatrix);
					if (scratchMatrix.getMaxScaleOnAxis() < 1e-6) continue;
				}
				const positions = holder.userData.mesh?.positions || [];
				const lift = holder.userData.placement?.z || 0;
				for (let index = 2; index < positions.length; index += 3) if (positions[index] + lift > max) max = positions[index] + lift;
			}
			return max;
		}
		const positions = this.mesh?.positions || [];
		let max = 0;
		for (let index = 2; index < positions.length; index += 3) if (positions[index] > max) max = positions[index];
		return max;
	}

	planePoint(event, height = undefined) {
		if (!this.camera) return null;
		const frame = (this.tool && this.tool !== 'select') || (this.sketching && !this.move) ? this.sketchFrame() : null;
		if (frame) {
			const hit = this.rayOnPlane(event, frame.origin, frame.normal);
			if (!hit) return null;
			const dx = hit.x - frame.origin[0];
			const dy = hit.y - frame.origin[1];
			const dz = hit.z - frame.origin[2];
			return {
				x: dx * frame.x[0] + dy * frame.x[1] + dz * frame.x[2],
				y: dx * frame.y[0] + dy * frame.y[1] + dz * frame.y[2],
			};
		}
		const canvas = this.shadowRoot.querySelector('canvas.gl');
		const rect = canvas.getBoundingClientRect();
		const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
		const raycaster = this.raycaster || new THREE.Raycaster();
		this.raycaster = raycaster;
		raycaster.setFromCamera(ndc, this.camera);
		const hit = new THREE.Vector3();
		const cadZ = Number.isFinite(height) ? height : this.dragPlaneZ();
		const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -cadZ);
		if (!raycaster.ray.intersectPlane(plane, hit)) return null;
		return { x: hit.x, y: -hit.z };
	}

	/** Height of the horizontal plane a drag follows, so the part stays with the cursor at an angle. */
	dragPlaneZ() {
		if (Number.isFinite(this.gesture?.planeZ)) return this.gesture.planeZ;
		if (this.move) return this.partPlaneZ(this.move);
		return this.faceZ() + 0.4;
	}

	/** Middle height of the part being moved, in CAD Z. */
	partPlaneZ(id) {
		const placed = (this.placements || []).find((item) => item.id === id);
		if (!placed) return 0;
		const mesh = this.placer?.id === id ? this.placer.mesh : null;
		if (mesh?.positions?.length) {
			const body = placed.local
				? { x: placed.anchorX || 0, y: placed.anchorY || 0, z: placed.anchorZ || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 }
				: { x: placed.x || 0, y: placed.y || 0, z: placed.z || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 };
			const spin = placed.local
				? this.spinAt(placed, { x: placed.x || 0, y: placed.y || 0, z: placed.z || 0, rx: this.placer?.spin?.rx || 0, ry: this.placer?.spin?.ry || 0, rz: this.placer?.spin?.rz || 0 })
				: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
			const box = boundsAt(mesh.positions, compose(placementMatrix(body), placementMatrix(spin)));
			if (box) return (box.minZ + box.maxZ) / 2;
		}
		if (!placed.local) return placed.z || 0;
		const matrix = compose(
			placementMatrix({ x: placed.anchorX || 0, y: placed.anchorY || 0, z: placed.anchorZ || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 }),
			placementMatrix({ x: placed.x || 0, y: placed.y || 0, z: placed.z || 0 }),
		);
		return matrix[11] || 0;
	}

	sketchFrame() {
		return this.frameOf(this.sketch);
	}

	sketchCad(u, v) {
		return this.pointOnSketch(this.sketch, u, v);
	}

	faceFrame() {
		const mesh = this.meshForFace(this.face);
		const triangle = this.faceTriangle;
		if (!mesh?.indices || !Number.isInteger(triangle)) return null;
		const indexes = [mesh.indices[triangle], mesh.indices[triangle + 1], mesh.indices[triangle + 2]];
		if (indexes.some((index) => index === undefined)) return null;
		const corner = (index) => ({
			x: mesh.positions[index * 3],
			y: mesh.positions[index * 3 + 1],
			z: mesh.positions[index * 3 + 2],
		});
		const a = corner(indexes[0]);
		const b = corner(indexes[1]);
		const c = corner(indexes[2]);
		let nx = (b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y);
		let ny = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
		let nz = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
		const length = Math.hypot(nx, ny, nz) || 1;
		nx /= length;
		ny /= length;
		nz /= length;
		let xx = b.x - a.x;
		let xy = b.y - a.y;
		let xz = b.z - a.z;
		const span = Math.hypot(xx, xy, xz) || 1;
		xx /= span;
		xy /= span;
		xz /= span;
		const round = (value) => Math.round(value * 1000) / 1000;
		return {
			origin: [round((a.x + b.x + c.x) / 3), round((a.y + b.y + c.y) / 3), round((a.z + b.z + c.z) / 3)],
			x: [round(xx), round(xy), round(xz)],
			y: [round(ny * xz - nz * xy), round(nz * xx - nx * xz), round(nx * xy - ny * xx)],
			normal: [round(nx), round(ny), round(nz)],
		};
	}

	meshForFace(face) {
		if (!face) return null;
		for (const body of this.bodies || []) {
			if ((body.mesh?.groups || []).some((group) => group.id === face)) return body.mesh;
		}
		if ((this.mesh?.groups || []).some((group) => group.id === face)) return this.mesh;
		return (this.bodies || []).find((body) => body.mesh?.indices?.length)?.mesh || this.mesh || null;
	}

	prepareRay(event) {
		const canvas = this.shadowRoot.querySelector('canvas.gl');
		const rect = canvas.getBoundingClientRect();
		const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
		const raycaster = this.raycaster || new THREE.Raycaster();
		this.raycaster = raycaster;
		raycaster.setFromCamera(ndc, this.camera);
		return raycaster;
	}

	rayOnPlane(event, origin, normal) {
		const raycaster = this.prepareRay(event);
		const from = raycaster.ray.origin;
		const toward = raycaster.ray.direction;
		const start = { x: from.x, y: -from.z, z: from.y };
		const direction = { x: toward.x, y: -toward.z, z: toward.y };
		const denom = direction.x * normal[0] + direction.y * normal[1] + direction.z * normal[2];
		if (Math.abs(denom) < 1e-8) return null;
		const diff = { x: origin[0] - start.x, y: origin[1] - start.y, z: origin[2] - start.z };
		const distance = (diff.x * normal[0] + diff.y * normal[1] + diff.z * normal[2]) / denom;
		if (distance < 0) return null;
		return {
			x: start.x + direction.x * distance,
			y: start.y + direction.y * distance,
			z: start.z + direction.z * distance,
		};
	}

	trackMeasure(event) {
		const pick = this.measureSnap(event);
		this.measureHover = pick;
		this.style.cursor = pick ? 'crosshair' : '';
		this.refreshMeasureHover();
		const held = this.measure || [];
		let text = '';
		if (pick && held.length === 1) text = describeMeasure(held[0], pick).text;
		else if (pick && !held.length) text = pick.kind === 'face' ? 'Face' : pick.snap === 'vertex' ? 'Vertex' : pick.snap === 'mid' ? 'Midpoint' : pick.kind === 'edge' ? 'Edge' : 'Point';
		if (text === this.measureLive) return;
		this.measureLive = text;
		this.emit({ live: text });
	}

	measureSnap(event) {
		const hit = this.solidHit(event);
		if (!hit) return null;
		const edge = this.measureEdge(hit, event);
		if (edge) return this.alignMeasure(edge);
		const point = this.cadOf(hit, this.meshPoint(hit));
		const normal = this.planarNormal(hit);
		const face = this.faceOf(hit);
		if (normal) return { ...point, kind: 'face', snap: 'face', normal, ...(face?.id ? { face: face.id } : {}) };
		return this.alignMeasure({ ...point, kind: 'point', snap: 'point', ...(face?.id ? { face: face.id } : {}) });
	}

	/** The second point locks vertical or horizontal only when it is already close to that axis. */
	alignMeasure(pick) {
		const held = this.measure || [];
		if (!pick || held.length !== 1 || pick.kind === 'face' || held[0]?.kind === 'face') return pick;
		const reach = Math.min(1.5, Math.max(0.25, this.millimetres(6)));
		const locked = axisSnap(held[0], pick, reach);
		if (!locked?.axis) return pick;
		const snap = locked.axis === 'z' ? 'vertical' : 'horizontal';
		return { ...pick, x: locked.x, y: locked.y, z: locked.z, snap };
	}

	measureEdge(hit, event) {
		const body = this.hitBody(hit);
		if (!body?.mesh) return null;
		const local = this.meshPoint(hit);
		const reach = Math.min(8, Math.max(1.5, this.millimetres(16)));
		let chain = null;
		let nearest = reach;
		for (const item of this.chainsFor(body)) {
			const distance = polylineDistance(item.points, local);
			if (distance < nearest) {
				nearest = distance;
				chain = item;
			}
		}
		if (!chain?.points?.length) return null;
		const spot = closestOnPolyline(chain.points, local);
		const cursor = this.local(event);
		let at = straightenOnChain(chain.points, spot.at, chain.straight);
		let snap = 'edge';
		let pixels = 18;
		const consider = (candidate, kind) => {
			if (!candidate) return;
			const place = this.cadOf(hit, { x: candidate[0], y: candidate[1], z: candidate[2] });
			const screen = this.projectLocal(place.x, place.y, place.z);
			const gap = Math.hypot(screen.x - cursor.x, screen.y - cursor.y);
			if (gap < pixels) {
				pixels = gap;
				at = candidate;
				snap = kind;
			}
		};
		const seen = new Set();
		for (const point of chain.points) {
			const key = `${Math.round(point[0] * 100)},${Math.round(point[1] * 100)},${Math.round(point[2] * 100)}`;
			if (seen.has(key)) continue;
			seen.add(key);
			consider(straightenOnChain(chain.points, point, chain.straight), 'vertex');
		}
		if (chain.straight) consider(straightenOnChain(chain.points, chain.at, true), 'mid');
		const picked = this.cadOf(hit, { x: at[0], y: at[1], z: at[2] });
		const edge = chain.points.map((point) => this.cadOf(hit, { x: point[0], y: point[1], z: point[2] }));
		return { ...picked, kind: 'edge', snap, edge };
	}

	cadOf(hit, local) {
		const vector = new THREE.Vector3(local.x, local.y, local.z);
		if (hit.instanceId != null && hit.object.getMatrixAt) {
			const matrix = new THREE.Matrix4();
			hit.object.getMatrixAt(hit.instanceId, matrix);
			vector.applyMatrix4(matrix);
		}
		const world = hit.object.localToWorld(vector);
		return { x: round(world.x), y: round(-world.z), z: round(world.y) };
	}

	planarNormal(hit) {
		if (hit?.faceIndex == null) return null;
		const mesh = hit.object.userData?.bodies?.[hit.instanceId]?.mesh || hit.object.parent?.userData?.mesh || this.mesh;
		if (!mesh?.indices?.length || !mesh.positions?.length || !mesh.groups?.length) return null;
		const group = mesh.groups.find((item) => {
			const start = item.start / 3;
			const end = (item.start + item.count) / 3;
			return hit.faceIndex >= start && hit.faceIndex < end;
		});
		if (!group) return null;
		const triangles = Math.floor(group.count / 3);
		if (!triangles) return null;
		const stride = Math.max(1, Math.floor(triangles / 8));
		let base = null;
		for (let tri = 0; tri < triangles; tri += stride) {
			const normal = triangleNormal(mesh.positions, mesh.indices, group.start + tri * 3);
			if (!normal) continue;
			if (!base) base = normal;
			else if (Math.abs(base.x * normal.x + base.y * normal.y + base.z * normal.z) < 0.985) return null;
		}
		if (!base) return null;
		const vector = new THREE.Vector3(base.x, base.y, base.z);
		if (hit.instanceId != null && hit.object.getMatrixAt) {
			const matrix = new THREE.Matrix4();
			hit.object.getMatrixAt(hit.instanceId, matrix);
			vector.transformDirection(matrix);
		}
		vector.transformDirection(hit.object.matrixWorld);
		const length = vector.length() || 1;
		return [vector.x / length, -vector.z / length, vector.y / length];
	}

	millimetres(pixels) {
		if (!this.camera) return pixels * 0.2;
		const canvas = this.shadowRoot.querySelector('canvas.gl');
		const height = canvas?.clientHeight || 1;
		const span = this.camera.isOrthographicCamera
			? (this.camera.top - this.camera.bottom) / Math.max(this.camera.zoom, 1e-6)
			: 2 * this.camera.position.distanceTo(this.controls?.target || new THREE.Vector3()) * Math.tan((this.camera.fov * Math.PI) / 360);
		return pixels * (span / height);
	}

	drawMeasure() {
		const points = this.measure || [];
		if (!this.group || !points.length) return;
		for (let index = 1; index < points.length; index++) this.addMeasureSegment(points[index - 1], points[index], 'measure', sceneColors().accent);
		for (const point of points) this.addMeasureCross(point, 'measure', sceneColors().accent);
	}

	refreshMeasureHover() {
		if (!this.group) return;
		const gone = this.group.children.filter((child) => child.userData?.kind === 'measure-hover');
		for (const child of gone) {
			this.group.remove(child);
			disposeObject(child);
		}
		const hover = this.measuring ? this.measureHover : null;
		if (!hover) return;
		this.addMeasureCross(hover, 'measure-hover', sceneColors().hover);
		const held = this.measure || [];
		if (held.length === 1) {
			const reading = describeMeasure(held[0], hover);
			this.addMeasureSegment(reading.from, reading.to, 'measure-hover', sceneColors().hover);
		}
		if (hover.edge?.length > 1) this.addMeasurePolyline(hover.edge, 'measure-hover', sceneColors().hover);
	}

	addMeasureCross(point, kind, color) {
		if (!this.group || !point) return;
		const arm = this.millimetres(5);
		const { x, y, z } = point;
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute('position', new THREE.Float32BufferAttribute([
			x - arm, y, z, x + arm, y, z,
			x, y - arm, z, x, y + arm, z,
			x, y, z - arm, x, y, z + arm,
		], 3));
		const mark = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color, depthTest: false }));
		mark.userData.kind = kind;
		mark.renderOrder = 4;
		this.group.add(mark);
	}

	addMeasureSegment(from, to, kind, color) {
		if (!this.group || !from || !to) return;
		if (Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z) < 0.05) return;
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute('position', new THREE.Float32BufferAttribute([from.x, from.y, from.z, to.x, to.y, to.z], 3));
		const line = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color, depthTest: false }));
		line.userData.kind = kind;
		line.renderOrder = 4;
		this.group.add(line);
	}

	addMeasurePolyline(points, kind, color) {
		if (!this.group || !points || points.length < 2) return;
		const flat = [];
		for (const point of points) flat.push(point.x, point.y, point.z);
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute('position', new THREE.Float32BufferAttribute(flat, 3));
		const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color, depthTest: false }));
		line.userData.kind = kind;
		line.renderOrder = 3;
		this.group.add(line);
	}

	applyClip() {
		if (!this.renderer) return;
		this.renderer.localClippingEnabled = true;
		if (!this.sectionPlane) this.sectionPlane = new THREE.Plane();
		const at = Number(this.sectionAt) || 0;
		const axis = this.sectionAxis || 'z';
		if (axis === 'x') this.sectionPlane.set(new THREE.Vector3(-1, 0, 0), at);
		else if (axis === 'y') this.sectionPlane.set(new THREE.Vector3(0, 0, 1), at);
		else this.sectionPlane.set(new THREE.Vector3(0, -1, 0), at);
		const planes = this.section ? [this.sectionPlane] : [];
		this.group?.traverse((child) => {
			if (child.material && (child.userData?.kind === 'solid' || child.userData?.kind === 'ghost' || child.userData?.kind === 'placer')) child.material.clippingPlanes = planes;
		});
	}

	project(x, y) {
		const cad = this.sketch ? this.pointOnSketch(this.sketch, x, y) : { x, y, z: 0 };
		return this.projectLocal(cad.x, cad.y, cad.z);
	}

	projectLocal(x, y, z) {
		const canvas = this.shadowRoot.querySelector('canvas.gl');
		const rect = canvas.getBoundingClientRect();
		const vector = new THREE.Vector3(x, z, -y);
		vector.project(this.camera);
		return { x: (vector.x * 0.5 + 0.5) * rect.width, y: (-vector.y * 0.5 + 0.5) * rect.height };
	}

	beginOrbit(event) {
		this.gesture = { kind: 'orbit', startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, moved: false };
		this.style.cursor = 'grabbing';
		this.capture(event);
		event.preventDefault();
		event.stopPropagation();
	}

	/** Drops a pending empty-workspace deselect. */
	dropEmptyClear() {
		if (this.emptyClearTimer) window.clearTimeout(this.emptyClearTimer);
		this.emptyClearTimer = 0;
	}

	/** A still single click on empty space clears the selection. A second click keeps it. */
	noteEmptyClick() {
		const now = Date.now();

		if (this.emptyClickAt && now - this.emptyClickAt < 300) {
			this.emptyClickAt = 0;
			this.dropEmptyClear();

			return;
		}

		this.emptyClickAt = now;
		this.dropEmptyClear();
		this.emptyClearTimer = window.setTimeout(() => {
			this.emptyClearTimer = 0;
			this.emptyClickAt = 0;
			this.emit({ clearSelection: true });
		}, 300);
	}

	/** A second or third finger pans from its centre and zooms from how far apart the fingers are. */
	noteTouch(event) {
		if (!this.touches) this.touches = new Map();
		this.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
	}

	forgetTouch(pointerId) {
		this.touches?.delete(pointerId);
	}

	pointerCancel(event) {
		this.dropEmptyClear();
		this.disarmTouchHold();
		if (event?.pointerType === 'touch') this.forgetTouch(event.pointerId);
		if (this.gesture?.kind === 'navigate' && this.touches?.size >= 2) {
			this.reseatNavigate();
			return;
		}
		this.cancelGesture();
	}

	touchCluster() {
		const points = [...(this.touches?.values() || [])];
		if (points.length < 2) return null;
		const mid = points.reduce((sum, point) => ({ x: sum.x + point.x, y: sum.y + point.y }), { x: 0, y: 0 });
		mid.x /= points.length;
		mid.y /= points.length;
		const span = points.reduce((sum, point) => sum + Math.hypot(point.x - mid.x, point.y - mid.y), 0) / points.length;
		return { mid, span };
	}

	beginNavigate(event) {
		if (this.gesture?.kind === 'move') this.applyPlacements();
		const preview = this.preview;
		this.preview = null;
		this.gesture = { kind: 'navigate', x: 0, y: 0, span: 0 };
		this.reseatNavigate();
		if (this.controls) this.controls.enabled = true;
		if (preview) this.draw();
		this.capture(event);
		event.preventDefault();
		event.stopPropagation();
	}

	reseatNavigate() {
		const cluster = this.touchCluster();
		if (!cluster || this.gesture?.kind !== 'navigate') return;
		this.gesture.x = cluster.mid.x;
		this.gesture.y = cluster.mid.y;
		this.gesture.span = cluster.span;
	}

	steerNavigate() {
		const cluster = this.touchCluster();
		const controls = this.controls;
		const gesture = this.gesture;
		if (!cluster || !controls || gesture?.kind !== 'navigate') return;
		const dx = cluster.mid.x - gesture.x;
		const dy = cluster.mid.y - gesture.y;
		if ((dx || dy) && this.solidMenu) this.closeSolidMenu();
		if (controls.enablePan !== false && (dx || dy)) controls._pan(dx * (controls.panSpeed || 1), dy * (controls.panSpeed || 1));
		if (controls.enableZoom !== false && gesture.span > 8 && cluster.span > 8) {
			const ratio = Math.pow(cluster.span / gesture.span, controls.zoomSpeed || 1);
			if (ratio && Math.abs(ratio - 1) > 0.001) {
				controls._updateZoomParameters(cluster.mid.x, cluster.mid.y);
				controls._dollyOut(ratio);
			}
		}
		gesture.x = cluster.mid.x;
		gesture.y = cluster.mid.y;
		gesture.span = cluster.span;
		controls.update();
	}

	capture(event) {
		try {
			event.currentTarget.setPointerCapture(event.pointerId);
		} catch {
			// A synthetic click has no active pointer. The down and up events still select.
		}
	}

	drawingTool() {
		return this.tool === 'line' || this.tool === 'curve' || this.tool === 'arc' || this.tool === 'center-arc' || this.tool === 'circle' || this.tool === 'rectangle' || this.tool === 'polygon' || this.tool === 'text';
	}

	applySnap(point) {
		if (!point || !this.drawingTool()) return point;
		if (this.tool === 'center-arc' && this.sketchAnchor?.tool === 'center-arc' && this.sketchAnchor.end) return this.centerArcSnap(point);
		const target = this.nearestSnap(point);
		if (target) return target;
		return { x: Math.round(point.x), y: Math.round(point.y), snapped: 'grid' };
	}

	nearestSnap(point) {
		if (!this.sketch || !this.camera) return null;
		const cursor = this.project(point.x, point.y);
		const held = new Set();
		if (this.gesture?.kind === 'drag' && this.gesture.id) held.add(this.gesture.id);
		if (this.gesture?.kind === 'pick') for (const id of this.gesture.ids || []) held.add(id);
		let best = null;
		let bestScore = Infinity;
		const consider = (x, y, kind, reach, bonus) => {
			const screen = this.project(x, y);
			const distance = Math.hypot(screen.x - cursor.x, screen.y - cursor.y);
			if (!(distance < reach)) return;
			const score = distance - bonus;
			if (score < bestScore) {
				best = { x, y, snapped: kind };
				bestScore = score;
			}
		};
		consider(0, 0, 'origin', 22, 8);
		for (const item of this.sketch.points) {
			if (held.has(item.id)) continue;
			consider(item.x, item.y, 'point', 22, 8);
		}
		for (const entity of this.sketch.entities) {
			if (this.gesture?.kind === 'pick' && entity.id === this.gesture.entity) continue;
			if ([entity.a, entity.b, entity.center, ...(entity.points || [])].some((id) => id && held.has(id))) continue;
			if (entity.type === 'line') {
				const start = at(this.sketch, entity.a);
				const end = at(this.sketch, entity.b);
				consider((start.x + end.x) / 2, (start.y + end.y) / 2, 'mid', 22, 8);
				const on = this.closestOn(cursor, start, end);
				if (on) consider(on.x, on.y, 'edge', 16, 0);
			}
			if (entity.type === 'curve') {
				const samples = curveSamples(curveFit(this.sketch, entity), 16);
				for (let index = 0; index < samples.length - 1; index++) {
					const on = this.closestOn(cursor, samples[index], samples[index + 1]);
					if (on) consider(on.x, on.y, 'edge', 16, 0);
				}
			}
			if (entity.type === 'arc') {
				const samples = arcSamples(this.sketch, entity);
				for (let index = 0; index < samples.length - 1; index++) {
					const on = this.closestOn(cursor, samples[index], samples[index + 1]);
					if (on) consider(on.x, on.y, 'edge', 16, 0);
				}
			}
			if (entity.type === 'circle') {
				const center = at(this.sketch, entity.center);
				const dx = point.x - center.x;
				const dy = point.y - center.y;
				const length = Math.hypot(dx, dy) || 1;
				consider(center.x + (dx / length) * entity.radius, center.y + (dy / length) * entity.radius, 'edge', 16, 0);
			}
		}
		return best;
	}

	/** The sweep stays on the circle. It sticks where that circle meets a point or a line, and otherwise follows the pointer. */
	centerArcSnap(point) {
		const anchor = this.sketchAnchor;
		const center = anchor.start;
		const radius = Math.hypot(anchor.end.x - center.x, anchor.end.y - center.y);
		const free = this.onCircle(center, radius, point, anchor.angle);
		if (!this.sketch || !this.camera || !(radius > 0.05)) return free;
		const cursor = this.project(point.x, point.y);
		const startScreen = this.project(anchor.end.x, anchor.end.y);
		const nearStart = (x, y) => {
			const screen = this.project(x, y);
			return Math.hypot(screen.x - startScreen.x, screen.y - startScreen.y) < 18;
		};
		let best = null;
		let bestScore = Infinity;
		const consider = (x, y, kind, reach, bonus) => {
			if (nearStart(x, y)) return;
			const screen = this.project(x, y);
			const distance = Math.hypot(screen.x - cursor.x, screen.y - cursor.y);
			if (!(distance < reach)) return;
			const score = distance - bonus;
			if (score < bestScore) {
				best = { x, y, snapped: kind };
				bestScore = score;
			}
		};
		const meet = (x, y, kind) => {
			const dx = x - center.x;
			const dy = y - center.y;
			const length = Math.hypot(dx, dy);
			if (length < 1e-6) return;
			const on = { x: center.x + (dx / length) * radius, y: center.y + (dy / length) * radius };
			const from = this.project(x, y);
			const onto = this.project(on.x, on.y);
			if (Math.hypot(from.x - onto.x, from.y - onto.y) > 14) return;
			consider(on.x, on.y, kind, 22, 8);
		};
		meet(0, 0, 'origin');
		for (const item of this.sketch.points) meet(item.x, item.y, 'point');
		for (const hit of this.circleCrossings(center, radius)) consider(hit.x, hit.y, 'edge', 16, 0);
		return best || free;
	}

	circleCrossings(center, radius) {
		const sketch = this.sketch;
		const hits = [];
		if (!sketch) return hits;
		for (const entity of sketch.entities) {
			if (entity.type === 'line') {
				hits.push(...segmentCircleHits(center, radius, at(sketch, entity.a), at(sketch, entity.b)));
				continue;
			}
			if (entity.type === 'curve') {
				const samples = curveSamples(curveFit(sketch, entity), 16);
				for (let index = 0; index < samples.length - 1; index++) hits.push(...segmentCircleHits(center, radius, samples[index], samples[index + 1]));
				continue;
			}
			if (entity.type === 'circle') {
				hits.push(...circleHits(center, radius, at(sketch, entity.center), entity.radius));
				continue;
			}
			if (entity.type !== 'arc') continue;
			const start = at(sketch, entity.a);
			const end = at(sketch, entity.b);
			if (!entity.bias) {
				const curve = uniformCircle(start, end, entity.sagitta);
				if (!curve) continue;
				for (const hit of circleHits(center, radius, curve.center, curve.radius)) {
					if (onUniformArc(start, end, entity.sagitta, hit, 0.05)) hits.push(hit);
				}
				continue;
			}
			const samples = arcPath(start, end, entity.sagitta, 24, entity.bias);
			for (let index = 0; index < samples.length - 1; index++) hits.push(...segmentCircleHits(center, radius, samples[index], samples[index + 1]));
		}
		return hits;
	}

	onCircle(center, radius, point, fallbackAngle) {
		const dx = point.x - center.x;
		const dy = point.y - center.y;
		const length = Math.hypot(dx, dy);
		if (!(radius > 0)) return { x: center.x, y: center.y };
		if (length < 1e-6) {
			const angle = Number.isFinite(fallbackAngle) ? fallbackAngle : 0;
			return { x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius };
		}
		return { x: center.x + (dx / length) * radius, y: center.y + (dy / length) * radius };
	}

	closestOn(cursor, start, end) {
		const a = this.project(start.x, start.y);
		const b = this.project(end.x, end.y);
		const dx = b.x - a.x;
		const dy = b.y - a.y;
		const length = dx * dx + dy * dy;
		if (length < 4) return null;
		const t = Math.max(0, Math.min(1, ((cursor.x - a.x) * dx + (cursor.y - a.y) * dy) / length));
		return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
	}

	placeSnapMarker() {
		if (this.snapMarker) {
			this.snapMarker.removeFromParent();
			this.snapMarker.geometry?.dispose();
			this.snapMarker.material?.dispose();
			this.snapMarker = null;
		}
		if (!this.hover?.snapped || !this.group) return;
		const { x, y, snapped } = this.hover;
		const positions = [];
		const push = (u, v) => {
			const cad = this.sketchCad(u, v);
			positions.push(cad.x, cad.y, cad.z);
		};
		let geometry;
		if (snapped === 'grid') {
			const arm = this.millimetres(3);
			push(x - arm, y);
			push(x + arm, y);
			push(x, y - arm);
			push(x, y + arm);
			geometry = new THREE.BufferGeometry();
			geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
			this.snapMarker = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0x9aa3ad }));
		} else {
			const radius = this.millimetres(5);
			for (let step = 0; step <= 20; step++) {
				const angle = (Math.PI * 2 * step) / 20;
				push(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
			}
			geometry = new THREE.BufferGeometry();
			geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
			this.snapMarker = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: sceneColors().hover }));
		}
		this.group.add(this.snapMarker);
	}

	hoverEdgeAt(event) {
		const edge = this.nearestEdge(event);
		const key = edge ? `${edge.body}:${edge.at.join(',')}` : '';
		this.style.cursor = edge ? 'crosshair' : '';
		if (key === this.hoverEdgeKey) return;
		this.hoverEdgeKey = key;
		this.hoverEdge = edge;
		this.drawEdges();
	}

	nearestEdge(event) {
		const hit = this.solidHit(event);
		if (!hit) return null;
		const body = this.hitBody(hit);
		if (!body?.mesh) return null;
		const local = this.meshPoint(hit);
		const reach = Math.min(8, Math.max(1.5, this.millimetres(14)));
		let best = null;
		let bestDistance = reach;
		const ranked = [];
		for (const chain of this.chainsFor(body)) {
			const distance = polylineDistance(chain.points, local);
			ranked.push({ chain, distance });
			if (distance < bestDistance) {
				bestDistance = distance;
				best = chain;
			}
		}
		if (!best) return null;
		// The solid under a compound is only a wall away, so a click on the compound's edge hits that solid first. Keep the edge on the round's own solid.
		const owner = this.edgeSolid();
		if (owner) {
			let owned = null;
			let ownedDistance = Infinity;
			for (const item of ranked) {
				if (item.chain.part !== owner || item.distance > bestDistance + 4.5) continue;
				if (item.distance < ownedDistance) {
					ownedDistance = item.distance;
					owned = item.chain;
				}
			}
			if (owned) best = owned;
		}
		const spot = best.straight ? null : closestOnPolyline(best.points, local);
		const face = this.faceOf(hit);
		const part = best.part || (face?.id ? String(face.id).split('.')[0] : '');
		return { body: body.id, at: spot?.at || best.at, along: spot?.along || best.along, points: best.points, ...(part ? { part } : {}) };
	}

	/** The solid the round or chamfer being picked already trims. */
	edgeSolid() {
		const feature = (this.features || []).find((item) => item.id === this.edgeFeature);
		const edge = feature?.edge || '';
		return edge ? String(edge).split('.')[0] : '';
	}

	chainsFor(body) {
		const holder = this.bodyObjects?.get(body.id);
		if (!holder || !body.mesh) return [];
		if (holder.userData.chains && holder.userData.chainMesh === body.mesh && holder.userData.chainRevision === chainRevision) return holder.userData.chains;
		const geometry = holder.isInstance
			? holder.mesh.geometry
			: holder.children?.find((child) => child.userData?.kind === 'solid')?.geometry;
		const chains = geometry ? creaseChains(geometry, body.mesh) : [];
		holder.userData.chains = chains;
		holder.userData.chainMesh = body.mesh;
		holder.userData.chainRevision = chainRevision;
		return chains;
	}

	solidHit(event) {
		if (!this.camera) return null;
		const canvas = this.shadowRoot.querySelector('canvas.gl');
		if (!canvas) return null;
		const rect = canvas.getBoundingClientRect();
		const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
		const raycaster = this.raycaster || new THREE.Raycaster();
		this.raycaster = raycaster;
		raycaster.setFromCamera(ndc, this.camera);
		const targets = [];
		if (this.bodyObjects?.size) {
			const seen = new Set();
			for (const holder of this.bodyObjects.values()) {
				if (holder.visible === false) continue;
				if (holder.isInstance) {
					if (seen.has(holder.mesh)) continue;
					seen.add(holder.mesh);
					holder.mesh.updateMatrixWorld(true);
					targets.push(holder.mesh);
					continue;
				}
				holder.updateMatrixWorld(true);
				const solid = holder.children.find((child) => child.userData?.kind === 'solid');
				if (solid) targets.push(solid);
			}
		} else if (this.solid) {
			this.solid.updateMatrixWorld(true);
			targets.push(this.solid);
		}
		if (!targets.length) return null;
		const hits = [];
		for (const target of targets) {
			if (target.isInstancedMesh) raycastInstances(target, raycaster, hits);
			else target.raycast(raycaster, hits);
		}
		hits.sort((a, b) => a.distance - b.distance);
		return hits[0] || null;
	}

	hitFace(event) {
		return this.faceOf(this.solidHit(event));
	}

	faceOf(hit) {
		if (!hit || hit.faceIndex === undefined) return null;
		const mesh = hit.object.userData?.bodies?.[hit.instanceId]?.mesh || hit.object.parent?.userData?.mesh || this.mesh;
		if (!mesh?.groups?.length) return null;
		const group = mesh.groups.find((item) => {
			const start = item.start / 3;
			const end = (item.start + item.count) / 3;
			return hit.faceIndex >= start && hit.faceIndex < end;
		});
		const local = this.meshPoint(hit);
		const body = this.hitBody(hit);
		const boxes = body ? this.primitiveBoxes(body) : [];
		const labeled = group?.id ? String(group.id) : '';
		const id = resolveHitId(labeled, local, boxes, this.mergedBody(body));
		const ranged = (mesh.parts || []).find((item) => {
			const start = item.start / 3;
			const end = (item.start + item.count) / 3;
			return hit.faceIndex >= start && hit.faceIndex < end;
		});
		if (!id && !ranged?.id) return null;
		return { id: id || `${ranged.id}.body`, part: ranged?.id || '', start: group?.start, triangle: hit.faceIndex * 3 };
	}

	/** Only a merge fuses shapes into faces that can straddle two of them, so only there is the face name second-guessed by shape boxes. */
	mergedBody(body) {
		if (!body || body.apart) return false;
		const features = body.features || [];
		return (this.features || []).some((feature) => feature.type === 'merge' && features.includes(feature.id));
	}

	meshPoint(hit) {
		const local = hit.object.worldToLocal(hit.point.clone());
		if (hit.instanceId != null && hit.object.getMatrixAt) {
			const matrix = new THREE.Matrix4();
			hit.object.getMatrixAt(hit.instanceId, matrix);
			local.applyMatrix4(matrix.invert());
		}
		return local;
	}

	hitBody(hit) {
		if (hit.instanceId != null && hit.object.userData?.bodies) return hit.object.userData.bodies[hit.instanceId] || null;
		const id = hit.object.parent?.userData?.id || hit.object.userData?.id;
		return (this.bodies || []).find((body) => body.id === id) || null;
	}

	/** The handle has to come from the face under the cursor, since several solids can end at the same height. */
	hitEnd(event, face) {
		if (!face || !String(face.id).endsWith('.end')) return null;
		const end = (this.ends || []).find((item) => item.id === face.id);
		if (!end) return null;
		const hit = this.solidHit(event);
		if (!hit?.face || hit.face.normal.z < 0.85) return null;
		const local = this.meshPoint(hit);
		const start = this.projectLocal(local.x, local.y, local.z);
		const raised = this.projectLocal(local.x, local.y, local.z + 1);
		const pixels = raised.y - start.y;
		if (Math.abs(pixels) < 0.2) return null;
		return { id: end.id, z: end.z, pixels, triangle: hit.faceIndex * 3 };
	}

	local(event) {
		const rect = this.shadowRoot.querySelector('canvas.gl').getBoundingClientRect();
		return { x: event.clientX - rect.left, y: event.clientY - rect.top };
	}

	hitPoint(event) {
		const sketch = this.sketch;
		if (!sketch) return null;
		const cursor = this.local(event);
		let best = null;
		let bestDistance = 14;
		for (const point of sketch.points) {
			if (this.shapeHidden(sketch, point.id)) continue;
			const screen = this.project(point.x, point.y);
			const distance = Math.hypot(screen.x - cursor.x, screen.y - cursor.y);
			if (distance < bestDistance) {
				best = point.id;
				bestDistance = distance;
			}
		}
		return best;
	}

	hitEntity(event) {
		const sketch = this.sketch;
		if (!sketch) return null;
		const cursor = this.local(event);
		let best = null;
		let bestDistance = 16;
		const take = (id, distance, limit) => {
			if (distance < limit && distance < bestDistance) {
				best = id;
				bestDistance = distance;
			}
		};
		for (const entity of sketch.entities) {
			if (this.shapeHidden(sketch, entity.id)) continue;
			if (entity.type === 'line' || entity.type === 'curve') {
				const samples = entity.type === 'curve' ? curveSamples(curveFit(sketch, entity), 16) : [at(sketch, entity.a), at(sketch, entity.b)];
				const limit = entity.type === 'curve' ? 16 : 10;
				for (let index = 1; index < samples.length; index++) {
					const start = this.project(samples[index - 1].x, samples[index - 1].y);
					const end = this.project(samples[index].x, samples[index].y);
					take(entity.id, segmentDistance(cursor, start, end), limit);
				}
			}
			if (entity.type === 'circle') {
				const center = at(sketch, entity.center);
				const screen = this.project(center.x, center.y);
				const edge = this.project(center.x + entity.radius, center.y);
				const radius = Math.hypot(edge.x - screen.x, edge.y - screen.y);
				take(entity.id, Math.abs(Math.hypot(cursor.x - screen.x, cursor.y - screen.y) - radius), 10);
			}
		}
		return best;
	}

	/** True when this point or line belongs to a sketch shape the eye has hidden. */
	shapeHidden(sketch, geometryId: string) {
		const owner = itemOwning(sketch, geometryId);

		if (!owner) return false;
		const hidden = (id: string) => (this.concealed || []).includes(itemRef(sketch.id, id));
		if (hidden(owner.id)) return true;
		return (sketch.items || []).some((item) => isCombo(item) && hidden(item.id) && (item.target === owner.id || (item.tools || []).includes(owner.id)));
	}
}

function trackpadPan(event) {
	if (event.deltaMode !== 0) return false;
	if (event.deltaX !== 0) return true;
	return Math.abs(event.deltaY) < 50;
}

function segmentDistance(point, start, end) {
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const length = dx * dx + dy * dy || 1;
	const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / length));
	return Math.hypot(point.x - (start.x + dx * t), point.y - (start.y + dy * t));
}

function cloneSketch(sketch) {
	return JSON.parse(JSON.stringify(sketch));
}

function at(sketch, id) {
	return sketch.points.find((point) => point.id === id) || { x: 0, y: 0 };
}

function outerPoints(sketch) {
	const ids = new Set();
	const outer = sketch.profiles?.find((profile) => profile.role === 'outer');
	if (!outer) return ids;
	for (const id of outer.entities) {
		const entity = sketch.entities.find((item) => item.id === id);
		if (entity?.a) {
			ids.add(entity.a);
			ids.add(entity.b);
		}
	}
	return ids;
}

function curveFit(sketch, entity) {
	return (entity.points || []).map((id) => at(sketch, id));
}

function arcSamples(sketch, entity) {
	return arcPath(at(sketch, entity.a), at(sketch, entity.b), entity.sagitta, 32, entity.bias || 0);
}

function advanceCenterArc(anchor, point) {
	const center = anchor.start;
	const dx = point.x - center.x;
	const dy = point.y - center.y;
	if (Math.hypot(dx, dy) < 1e-9) return anchor;
	const turned = advanceSweep(anchor.angle, anchor.sweep || 0, Math.atan2(dy, dx));
	return { ...anchor, angle: turned.angle, sweep: turned.sweep };
}

function draftSize(anchor, point) {
	const { tool, start } = anchor;
	const dx = point.x - start.x;
	const dy = point.y - start.y;
	const reach = Math.hypot(dx, dy);
	if (tool === 'circle') return snapNote(`Diameter ${round(reach * 2)} mm`, point);
	if (tool === 'rectangle') return snapNote(`${round(Math.abs(dx))} × ${round(Math.abs(dy))} mm`, point);
	if (tool === 'polygon') return snapNote(`Radius ${round(reach)} mm, 6 sides. Change the sides in Properties after.`, point);
	if (tool === 'arc' && anchor.end) {
		const bulge = round(Math.abs(sagittaOf(start, anchor.end, point)));
		const bias = arcCrown(start, anchor.end, point, bendFree(point));
		const shape = bias ? `${Math.abs(bias)}% toward the ${bias < 0 ? 'start' : 'end'}` : 'uniform';
		return snapNote(`Bulge ${bulge} mm, ${shape}`, point);
	}
	if (tool === 'curve') return snapNote(`Length ${round(reach)} mm`, point);
	if (tool === 'arc') return snapNote(`Chord ${round(reach)} mm`, point);
	if (tool === 'center-arc' && anchor.end) {
		const radius = Math.hypot(anchor.end.x - start.x, anchor.end.y - start.y);
		const sweep = round(Math.abs((anchor.sweep * 180) / Math.PI));
		return snapNote(`Radius ${round(radius)} mm, sweep ${sweep}°`, point);
	}
	if (tool === 'center-arc') return snapNote(`Radius ${round(reach)} mm`, point);
	return snapNote(`${round(reach)} mm at ${round((Math.atan2(dy, dx) * 180) / Math.PI)}°`, point);
}

function bendFree(point) {
	const kind = point?.snapped;
	return kind !== 'point' && kind !== 'origin' && kind !== 'mid' && kind !== 'edge';
}

function snapNote(text, point) {
	const where = snapLabel(point).trim();
	return where ? `${text}, ${where}` : text;
}

function snapLabel(point) {
	const kind = point?.snapped;
	if (kind === 'point' || kind === 'origin') return '  on a point';
	if (kind === 'mid') return '  on a midpoint';
	if (kind === 'edge') return '  on an edge';
	return '';
}

function writePlacement(matrix, placement) {
	const values = placementMatrix(placement);
	matrix.set(values[0], values[1], values[2], values[3], values[4], values[5], values[6], values[7], values[8], values[9], values[10], values[11], 0, 0, 0, 1);
}

function writeInstance(holder, placement) {
	const matrix = new THREE.Matrix4();
	writePlacement(matrix, placement);
	holder.mesh.setMatrixAt(holder.index, matrix);
	holder.mesh.instanceMatrix.needsUpdate = true;
	const full = holder.mesh.userData.full;
	if (full) matrix.toArray(full, holder.index * 16);
	const boxes = holder.mesh.userData.boxes;
	const boxLocal = holder.mesh.userData.boxLocal;
	if (boxes && boxLocal) scratchMatrix.multiplyMatrices(matrix, boxLocal).toArray(boxes, holder.index * 16);
	holder.userData.placement = placement;
}

function hideInstance(holder) {
	holder.mesh.setMatrixAt(holder.index, hiddenMatrix);
	holder.mesh.instanceMatrix.needsUpdate = true;
	const full = holder.mesh.userData.full;
	if (full) hiddenMatrix.toArray(full, holder.index * 16);
	const boxes = holder.mesh.userData.boxes;
	if (boxes) hiddenMatrix.toArray(boxes, holder.index * 16);
	const lod = holder.mesh.userData.lod;
	if (lod) {
		lod.setMatrixAt(holder.index, hiddenMatrix);
		lod.instanceMatrix.needsUpdate = true;
	}
}

// The canvas cancels pointerdown to keep orbit and picks clean, which also stops the browser moving focus.
// A property field would stay focused and never fire its change event.
function releaseFocus() {
	let active = document.activeElement;
	while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
	if (active instanceof HTMLElement && active !== document.body) active.blur();
}

const meshKeys = new WeakMap();

function meshKey(mesh) {
	const known = meshKeys.get(mesh);
	if (known) return known;
	let hash = 2166136261;
	const mix = (value) => {
		hash ^= value | 0;
		hash = Math.imul(hash, 16777619);
	};
	mix(mesh.positions.length);
	mix(mesh.indices.length);
	for (let index = 0; index < mesh.indices.length; index++) mix(mesh.indices[index]);
	for (let index = 0; index < mesh.positions.length; index++) mix(Math.round(mesh.positions[index] * 1000));
	const key = (hash >>> 0).toString(16);
	meshKeys.set(mesh, key);
	return key;
}

function placerPiece(mesh) {
	const holder = new THREE.Group();
	const geometry = meshGeometry(mesh);
	const solid = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
		color: sceneColors().accent,
		transparent: true,
		opacity: 0.45,
		depthWrite: false,
		roughness: 0.45,
		metalness: 0,
		side: THREE.DoubleSide,
		polygonOffset: true,
		polygonOffsetFactor: -2,
		polygonOffsetUnits: -2,
	}));
	solid.userData.kind = 'placer';
	solid.raycast = () => undefined;
	const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 20), new THREE.LineBasicMaterial({ color: 0xf6d7a8 }));
	edges.userData.kind = 'placer';
	holder.add(solid);
	holder.add(edges);
	return holder;
}

function meshGeometry(mesh) {
	const positions = Float32Array.from(mesh.positions);
	const indices = Uint32Array.from(mesh.indices);
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
	geometry.setIndex(new THREE.BufferAttribute(indices, 1));
	geometry.computeVertexNormals();
	geometry.computeBoundingSphere();
	const withTree = geometry as THREE.BufferGeometry & { computeBoundsTree?: (options?: { indirect?: boolean }) => void };
	try {
		// Indirect keeps the triangle order, so a hit still lands in the face group it was built with.
		withTree.computeBoundsTree?.({ indirect: true });
	} catch {
		// A mesh without a tree still raycasts triangle by triangle.
	}
	return geometry;
}

function paintKey(body) {
	const colour = String(body?.colour || '').toLowerCase();
	return /^#[0-9a-f]{6}$/.test(colour) ? colour : '';
}

function bodyPaint(body) {
	return paintKey(body) || sceneColors().solid;
}

function samePaint(material, body) {
	if (!material?.color) return false;
	return material.color.getHexString() === new THREE.Color(bodyPaint(body)).getHexString();
}

function paintMesh(solid, body) {
	const material = solid?.material;
	if (!material?.color || samePaint(material, body)) return;
	material.color.set(bodyPaint(body));
}

function solidMaterial(preview, color = undefined) {
	return new THREE.MeshStandardMaterial({
		color: color === undefined ? sceneColors().solid : color,
		metalness: 0.05,
		roughness: 0.55,
		side: THREE.DoubleSide,
		transparent: preview,
		opacity: preview ? 0.38 : 1,
		depthWrite: !preview,
	});
}

function highlightMaterial() {
	return new THREE.MeshBasicMaterial({
		color: sceneColors().accent,
		transparent: true,
		opacity: 0.55,
		depthWrite: false,
		depthTest: false,
		polygonOffset: true,
		polygonOffsetFactor: -2,
		polygonOffsetUnits: -2,
		side: THREE.DoubleSide,
	});
}

function selectionMaterial() {
	return new THREE.MeshBasicMaterial({
		color: 0xf0b56a,
		transparent: true,
		opacity: 0.34,
		depthWrite: false,
		depthTest: false,
		polygonOffset: true,
		polygonOffsetFactor: -1,
		polygonOffsetUnits: -1,
		side: THREE.DoubleSide,
	});
}

function selectionEdges(mesh, indices) {
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions instanceof Float32Array ? mesh.positions : Float32Array.from(mesh.positions), 3));
	geometry.setIndex(indices);
	const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 20), new THREE.LineBasicMaterial({
		color: 0xc45c12,
		depthTest: false,
		polygonOffset: true,
		polygonOffsetFactor: -3,
		polygonOffsetUnits: -3,
	}));
	edges.userData.kind = 'highlight';
	return edges;
}

function markMesh(mesh, indices, material) {
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions instanceof Float32Array ? mesh.positions : Float32Array.from(mesh.positions), 3));
	geometry.setIndex(indices);
	const mark = new THREE.Mesh(geometry, material);
	mark.userData.kind = 'highlight';
	return mark;
}

function selectionIndices(mesh, featureIds, whole, boxes, preferBoxes = false) {
	if (!mesh?.indices?.length) return null;
	if (whole) return Array.from(mesh.indices);
	// A finished solid often names its triangles by part, while the face groups only name the result.
	const named = (mesh.parts || []).some((part) => part.count) || (boxes?.length || 0) > 1;
	const indices = [];
	for (const id of featureIds) {
		const part = named ? trianglesFor(mesh, id, boxes || [], preferBoxes) : featureIndices(mesh, id);
		if (part) indices.push(...part);
	}
	return indices.length ? indices : null;
}

function trianglesFor(mesh, featureId, boxes, preferBoxes = false) {
	const part = (mesh?.parts || []).find((item) => item.id === featureId);
	if (part?.count) {
		const end = Math.min(part.start + part.count, mesh.indices.length);
		const ranged = [];
		for (let index = Math.max(0, part.start); index < end; index++) ranged.push(mesh.indices[index]);
		if (ranged.length) return ranged;
	}
	const grouped = featureIndices(mesh, featureId);
	if (grouped) return grouped;
	// A fused face can cover several shapes, so its triangles are not one member.
	// The caller draws that member from its own size when the mesh never named it.
	if (preferBoxes) return null;
	const box = boxes.find((item) => item.id === featureId);
	return box ? trianglesInBox(mesh, featureId, boxes) : null;
}

function namedOnMesh(mesh, featureId) {
	if ((mesh?.parts || []).some((part) => part.id === featureId && part.count)) return true;
	return !!featureIndices(mesh, featureId);
}

function selectionShape(feature, parameters) {
	const number = (key, fallback = 0) => (key ? Number(parameters[key]) || 0 : fallback);
	if (feature.type !== 'cube') return null;
	const width = number(feature.width, 20);
	const depth = number(feature.depth, 20);
	const height = number(feature.height, 20);
	if (!(width > 0 && depth > 0 && height > 0)) return null;
	const geometry = new THREE.BoxGeometry(width, depth, height);
	geometry.translate(width / 2, depth / 2, height / 2);
	const mark = new THREE.Mesh(geometry, selectionMaterial());
	mark.rotation.order = 'XYZ';
	mark.rotation.set(deg(number(feature.rx)), deg(number(feature.ry)), deg(number(feature.rz)));
	mark.position.set(number(feature.x), number(feature.y), number(feature.z));
	mark.userData.kind = 'highlight';
	const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 20), new THREE.LineBasicMaterial({
		color: 0xc45c12,
		depthTest: false,
		polygonOffset: true,
		polygonOffsetFactor: -3,
		polygonOffsetUnits: -3,
	}));
	edges.userData.kind = 'highlight';
	mark.add(edges);
	return mark;
}

function deg(degrees) {
	return (degrees * Math.PI) / 180;
}

function trianglesInBox(mesh, featureId, boxes) {
	const positions = mesh.positions;
	const source = mesh.indices;
	const out = [];
	for (let index = 0; index + 2 < source.length; index += 3) {
		const point = trianglePoint(positions, source[index], source[index + 1], source[index + 2]);
		if (owningFeature(point, boxes) !== featureId) continue;
		out.push(source[index], source[index + 1], source[index + 2]);
	}
	return out.length ? out : null;
}

function trianglePoint(positions, a, b, c) {
	return {
		x: (positions[a * 3] + positions[b * 3] + positions[c * 3]) / 3,
		y: (positions[a * 3 + 1] + positions[b * 3 + 1] + positions[c * 3 + 1]) / 3,
		z: (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2]) / 3,
	};
}

function triangleOwner(mesh, indices, boxes) {
	if (!indices?.length) return '';
	const positions = mesh.positions;
	const point = { x: 0, y: 0, z: 0 };
	const step = Math.max(1, Math.floor(indices.length / 9)) * 3;
	let count = 0;
	for (let index = 0; index < indices.length; index += step) {
		const vertex = indices[index] * 3;
		point.x += positions[vertex];
		point.y += positions[vertex + 1];
		point.z += positions[vertex + 2];
		count += 1;
	}
	if (!count) return '';
	point.x /= count;
	point.y /= count;
	point.z /= count;
	return owningFeature(point, boxes);
}

function placedFrame(frame, placement) {
	if (!placement || !(placement.x || placement.y || placement.z || placement.rx || placement.ry || placement.rz)) return frame;
	const m = placementMatrix(placement);
	const turn = (v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[4] * v[0] + m[5] * v[1] + m[6] * v[2], m[8] * v[0] + m[9] * v[1] + m[10] * v[2]];
	const origin = turn(frame.origin);
	return { ...frame, origin: [origin[0] + m[3], origin[1] + m[7], origin[2] + m[11]], x: turn(frame.x), y: turn(frame.y), normal: turn(frame.normal) };
}

function primitiveBox(feature, parameters) {
	const number = (key, fallback = 0) => (key ? Number(parameters[key]) || 0 : fallback);
	const x = number(feature.x);
	const y = number(feature.y);
	const z = number(feature.z);
	const rx = number(feature.rx);
	const ry = number(feature.ry);
	const rz = number(feature.rz);
	const turned = rx || ry || rz;
	const place = (min, max) => turned
		? { id: feature.id, min, max, origin: [x, y, z], turn: [rx, ry, rz] }
		: { id: feature.id, min: [min[0] + x, min[1] + y, min[2] + z], max: [max[0] + x, max[1] + y, max[2] + z] };
	if (feature.type === 'cube') {
		const width = number(feature.width, 20);
		const depth = number(feature.depth, 20);
		const height = number(feature.height, 20);
		return place([0, 0, 0], [width, depth, height]);
	}
	if (feature.type === 'prism' || feature.type === 'pyramid') {
		const radius = number(feature.radius, 12);
		const height = number(feature.height, 20);
		const box = prismBounds(radius, number(feature.sides, feature.type === 'pyramid' ? 4 : 6));
		return place([box.minX, box.minY, 0], [box.maxX, box.maxY, height]);
	}
	if (feature.type === 'cone') {
		const radius = Math.max(number(feature.radius, 12), number(feature.inner, 0));
		const radiusY = parameters[`${feature.id}.oval`] ? Math.max(Number(parameters[`${feature.id}.radiusY`]) || radius, Number(parameters[`${feature.id}.innerY`]) || number(feature.inner, 0)) : radius;
		const height = number(feature.height, 20);
		return place([-radius, -radiusY, 0], [radius, radiusY, height]);
	}
	if (feature.type === 'cylinder' || feature.type === 'tube' || feature.type === 'thread') {
		const radius = number(feature.radius, feature.type === 'cylinder' ? 10 : feature.type === 'thread' ? 5 : 12);
		const radiusY = feature.type !== 'thread' && parameters[`${feature.id}.oval`] ? Number(parameters[`${feature.id}.radiusY`]) || radius : radius;
		const height = number(feature.height, 20);
		return place([-radius, -radiusY, 0], [radius, radiusY, height]);
	}
	if (feature.type === 'sphere') {
		const radius = number(feature.radius, 12);
		const radiusY = parameters[`${feature.id}.oval`] ? Number(parameters[`${feature.id}.radiusY`]) || radius : radius;
		return place([-radius, -radiusY, 0], [radius, radiusY, radius * 2]);
	}
	if (feature.type === 'torus') {
		const radius = number(feature.radius, 16);
		const tube = number(feature.inner, 5);
		return place([-radius - tube, -radius - tube, 0], [radius + tube, radius + tube, tube * 2]);
	}
	return null;
}

function featureIndices(mesh, featureId) {
	if (!mesh?.groups?.length) return null;
	const prefix = `${featureId}.`;
	const picked = mesh.groups.filter((group) => group.id === featureId || String(group.id || '').startsWith(prefix));
	if (!picked.length) return null;
	const indices = [];
	for (const group of picked) {
		for (let index = group.start; index < group.start + group.count; index++) indices.push(mesh.indices[index]);
	}
	return indices;
}

function highlightGeometry(mesh, face, faceStart, triangle) {
	const indices = groupIndices(mesh, face, faceStart) || (Number.isInteger(triangle) ? connectedFace(mesh, triangle) : null);
	if (!indices?.length) return null;
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions instanceof Float32Array ? mesh.positions : Float32Array.from(mesh.positions), 3));
	geometry.setIndex(indices);
	return geometry;
}

function groupIndices(mesh, face, faceStart) {
	if (!mesh?.groups?.length) return null;
	const picked = mesh.groups.filter((group) => group.id === face && (faceStart == null || group.start === faceStart));
	if (!picked.length) return null;
	const indices = [];
	for (const group of picked) {
		for (let index = group.start; index < group.start + group.count; index++) indices.push(mesh.indices[index]);
	}
	return indices;
}

function connectedFace(mesh, triangle) {
	const indices = mesh?.indices;
	const positions = mesh?.positions;
	if (!indices || !positions || triangle < 0 || triangle + 2 >= indices.length) return null;
	const plane = trianglePlane(positions, indices, triangle);
	if (!plane) return [indices[triangle], indices[triangle + 1], indices[triangle + 2]];
	const edges = new Map();
	for (let index = 0; index + 2 < indices.length; index += 3) {
		const next = trianglePlane(positions, indices, index);
		if (!coplanar(plane, next)) continue;
		const a = indices[index];
		const b = indices[index + 1];
		const c = indices[index + 2];
		for (const pair of [[a, b], [b, c], [c, a]]) {
			const key = pair[0] < pair[1] ? `${pair[0]},${pair[1]}` : `${pair[1]},${pair[0]}`;
			const list = edges.get(key);
			if (list) list.push(index);
			else edges.set(key, [index]);
		}
	}
	const seen = new Set([triangle]);
	const stack = [triangle];
	while (stack.length) {
		const current = stack.pop();
		const a = indices[current];
		const b = indices[current + 1];
		const c = indices[current + 2];
		for (const pair of [[a, b], [b, c], [c, a]]) {
			const key = pair[0] < pair[1] ? `${pair[0]},${pair[1]}` : `${pair[1]},${pair[0]}`;
			for (const next of edges.get(key) || []) {
				if (seen.has(next)) continue;
				seen.add(next);
				stack.push(next);
			}
		}
	}
	const picked = [];
	for (const index of seen) picked.push(indices[index], indices[index + 1], indices[index + 2]);
	return picked.length ? picked : null;
}

function trianglePlane(positions, indices, index) {
	const read = (vertex) => ({ x: positions[vertex * 3], y: positions[vertex * 3 + 1], z: positions[vertex * 3 + 2] });
	const a = read(indices[index]);
	const b = read(indices[index + 1]);
	const c = read(indices[index + 2]);
	const ux = b.x - a.x;
	const uy = b.y - a.y;
	const uz = b.z - a.z;
	const vx = c.x - a.x;
	const vy = c.y - a.y;
	const vz = c.z - a.z;
	const nx = uy * vz - uz * vy;
	const ny = uz * vx - ux * vz;
	const nz = ux * vy - uy * vx;
	const area = Math.hypot(nx, ny, nz);
	if (area < 1e-8) return null;
	return { nx: nx / area, ny: ny / area, nz: nz / area, offset: (nx * a.x + ny * a.y + nz * a.z) / area };
}

function coplanar(left, right) {
	if (!left || !right) return false;
	const dot = left.nx * right.nx + left.ny * right.ny + left.nz * right.nz;
	if (dot >= 0.985) return Math.abs(left.offset - right.offset) < 0.35;
	if (dot <= -0.985) return Math.abs(left.offset + right.offset) < 0.35;
	return false;
}

function pivotMarker() {
	const marker = new THREE.Group();
	marker.userData = { kind: 'pivot' };
	const sphere = new THREE.Mesh(
		new THREE.SphereGeometry(2.2, 18, 12),
		new THREE.MeshBasicMaterial({ color: sceneColors().sketchActive, depthTest: false, transparent: true, opacity: 0.95 }),
	);
	sphere.renderOrder = 13;
	sphere.raycast = () => undefined;
	marker.add(sphere);
	for (const axis of ['x', 'y', 'z']) {
		const shaft = new THREE.Mesh(
			new THREE.CylinderGeometry(0.18, 0.18, 24, 8, 1, true),
			new THREE.MeshBasicMaterial({ color: 0xd6e6ff, depthTest: false, transparent: true, opacity: 0.95, side: THREE.DoubleSide }),
		);
		shaft.renderOrder = 12;
		shaft.raycast = () => undefined;
		shaft.userData = { kind: 'pivot-axis', axis };
		if (axis === 'x') shaft.rotation.z = Math.PI / 2;
		if (axis === 'z') shaft.rotation.x = Math.PI / 2;
		marker.add(shaft);
	}
	return marker;
}

function companyMark(person) {
	const holder = new THREE.Group();
	const colour = person.colour || '#e6a15c';
	const sphere = new THREE.Mesh(new THREE.SphereGeometry(1.6, 12, 8), new THREE.MeshBasicMaterial({ color: colour, depthTest: false }));
	sphere.raycast = () => undefined;
	sphere.renderOrder = 20;
	const canvas = document.createElement('canvas');
	canvas.width = 256;
	canvas.height = 64;
	const context = canvas.getContext('2d');
	if (context) {
		context.fillStyle = colour;
		context.fillRect(0, 0, 256, 64);
		context.fillStyle = '#1a1c20';
		context.font = '28px sans-serif';
		context.fillText(String(person.name || 'Someone').slice(0, 18), 12, 42);
	}
	const texture = new THREE.CanvasTexture(canvas);
	const material = new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true });
	material.userData.company = true;
	const sprite = new THREE.Sprite(material);
	sprite.position.set(0, 0, 6);
	sprite.scale.set(24, 6, 1);
	sprite.raycast = () => undefined;
	sprite.renderOrder = 21;
	holder.add(sphere);
	holder.add(sprite);
	return holder;
}

function disposeObject(object) {
	object.traverse((child) => {
		releaseGeometry(child.geometry);
		const materials = Array.isArray(child.material) ? child.material : child.material ? [child.material] : [];
		for (const material of materials) {
			if (material.userData?.company && material.map) material.map.dispose();
			if (!material.userData?.keep) material.dispose();
		}
	});
}

function groundReach(reach, box, matrix) {
	const xs = [box.min.x, box.max.x];
	const ys = [box.min.y, box.max.y];
	const zs = [box.min.z, box.max.z];
	for (const x of xs) {
		for (const y of ys) {
			for (const z of zs) {
				gridPoint.set(x, y, z).applyMatrix4(matrix);
				reach = Math.max(reach, Math.abs(gridPoint.x), Math.abs(gridPoint.z));
			}
		}
	}
	return reach;
}

function releaseGeometry(geometry) {
	if (!geometry || geometry.userData?.keep) return;
	geometry.disposeBoundsTree?.();
	geometry.dispose();
}

function meshBounds(mesh) {
	let minX = Infinity;
	let minY = Infinity;
	let minZ = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	let maxZ = -Infinity;
	const positions = mesh.positions;
	for (let index = 0; index < positions.length; index += 3) {
		const x = positions[index];
		const y = positions[index + 1];
		const z = positions[index + 2];
		if (x < minX) minX = x;
		if (y < minY) minY = y;
		if (z < minZ) minZ = z;
		if (x > maxX) maxX = x;
		if (y > maxY) maxY = y;
		if (z > maxZ) maxZ = z;
	}
	if (!Number.isFinite(minX)) return { cx: 0, cy: 0, cz: 0, sx: 1, sy: 1, sz: 1 };
	return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, cz: (minZ + maxZ) / 2, sx: maxX - minX, sy: maxY - minY, sz: maxZ - minZ };
}

function lodBox(mesh, paint = undefined) {
	const material = paint === undefined ? lodMaterial : lodMaterial.clone();
	if (paint !== undefined) material.color.set(paint);
	const box = new THREE.Mesh(lodGeometry, material);
	box.userData.kind = 'lod';
	box.visible = false;
	placeLodBox(box, mesh);
	return box;
}

function placeLodBox(box, mesh) {
	const bounds = meshBounds(mesh);
	box.scale.set(Math.max(bounds.sx, 0.01), Math.max(bounds.sy, 0.01), Math.max(bounds.sz, 0.01));
	box.position.set(bounds.cx, bounds.cy, bounds.cz);
}

function samePlacement(left, right) {
	if (!left || !right) return false;
	return left.x === right.x && left.y === right.y && left.z === right.z && left.rx === right.rx && left.ry === right.ry && left.rz === right.rz;
}

function projectedSize(object, camera, viewHeight) {
	const geometry = object.geometry;
	if (!geometry) return 999;
	if (!geometry.boundingSphere) geometry.computeBoundingSphere();
	const sphere = geometry.boundingSphere;
	if (!sphere) return 999;
	scratchPoint.copy(sphere.center).applyMatrix4(object.matrixWorld);
	return projectedPixels(scratchPoint, sphere.radius * object.matrixWorld.getMaxScaleOnAxis(), camera, viewHeight);
}

function projectedPixels(point, radius, camera, viewHeight) {
	if (camera.isOrthographicCamera) {
		const span = (camera.top - camera.bottom) / Math.max(camera.zoom, 1e-6);
		return (radius * 2 * viewHeight) / span;
	}
	const distance = Math.max(0.001, camera.position.distanceTo(point));
	const fov = (camera.fov * Math.PI) / 180;
	return (radius * viewHeight) / (distance * Math.tan(fov / 2));
}

function raycastInstances(mesh, raycaster, hits) {
	const geometry = mesh.geometry;
	if (!geometry) return;
	if (!geometry.boundingSphere) geometry.computeBoundingSphere();
	const sphere = geometry.boundingSphere;
	if (!sphere) return;
	mesh.updateMatrixWorld(true);
	const probe = mesh.userData.probe || new THREE.Mesh(geometry, mesh.material);
	mesh.userData.probe = probe;
	probe.geometry = geometry;
	probe.material = mesh.material;
	for (let index = 0; index < mesh.count; index++) {
		mesh.getMatrixAt(index, scratchMatrix);
		if (scratchMatrix.getMaxScaleOnAxis() < 1e-6) continue;
		scratchWorld.multiplyMatrices(mesh.matrixWorld, scratchMatrix);
		scratchPoint.copy(sphere.center).applyMatrix4(scratchWorld);
		scratchSphere.center.copy(scratchPoint);
		scratchSphere.radius = sphere.radius * scratchWorld.getMaxScaleOnAxis();
		if (!raycaster.ray.intersectsSphere(scratchSphere)) continue;
		probe.matrixWorld.copy(scratchWorld);
		const before = hits.length;
		probe.raycast(raycaster, hits);
		for (let hit = before; hit < hits.length; hit++) {
			hits[hit].instanceId = index;
			hits[hit].object = mesh;
		}
	}
}

function moveReadout(name, landed, origin, axis) {
	const signed = (value) => `${value > 0 ? '+' : ''}${round(value)}`;
	const note = landed.note ? `  ${landed.note}` : '';
	if (axis === 'rx' || axis === 'rz') {
		const from = axis === 'rx' ? origin.rx || 0 : origin.rz || 0;
		const to = axis === 'rx' ? landed.rx : landed.rz;
		return `${name} at ${round(to)}°  ·  ${signed(to - from)}°${note}`;
	}
	if (axis === 'z') return `${name} at ${landed.z}  ·  ${signed(landed.z - (origin.z || 0))} mm${note}`;
	const dx = landed.x - (origin.x || 0);
	const dy = landed.y - (origin.y || 0);
	const dz = landed.z - (origin.z || 0);
	const where = dz ? `${landed.x}, ${landed.y}, ${landed.z}` : `${landed.x}, ${landed.y}`;
	const by = dz ? `${signed(dx)}, ${signed(dy)}, ${signed(dz)}` : `${signed(dx)}, ${signed(dy)}`;
	return `${name} at ${where}  ·  ${by} mm${note}`;
}

function viewOffset(name, distance) {
	const tilt = 0.001;
	const facing = {
		Front: [0, Math.PI / 2],
		Back: [Math.PI, Math.PI / 2],
		Right: [Math.PI / 2, Math.PI / 2],
		Left: [-Math.PI / 2, Math.PI / 2],
		Top: [0, tilt],
		Bottom: [0, Math.PI - tilt],
	};
	const angles = facing[name];
	if (!angles) return null;
	const [theta, phi] = angles;
	return new THREE.Vector3(
		distance * Math.sin(phi) * Math.sin(theta),
		distance * Math.cos(phi),
		distance * Math.sin(phi) * Math.cos(theta),
	);
}

function compassScene() {
	const scene = new THREE.Scene();
	const cube = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), [
		faceMaterial('Right', 'v'),
		faceMaterial('Left', 'v'),
		faceMaterial('Top', 'v'),
		faceMaterial('Bottom', 'h'),
		faceMaterial('Front', 'v'),
		faceMaterial('Back', 'v'),
	]);
	const edges = new THREE.LineSegments(new THREE.EdgesGeometry(cube.geometry), new THREE.LineBasicMaterial({ color: 0xf4f7fb }));
	edges.renderOrder = 2;
	scene.add(cube);
	scene.add(edges);
	scene.add(compassAxis(new THREE.Vector3(1, 0, 0), 0xc45c4a));
	scene.add(compassAxis(new THREE.Vector3(0, 1, 0), 0x7dcea0));
	scene.add(compassAxis(new THREE.Vector3(0, 0, 1), 0x6f8fbf));
	return scene;
}

function compassAxis(direction, color) {
	const geometry = new THREE.BufferGeometry().setFromPoints([
		direction.clone().multiplyScalar(-0.62),
		direction.clone().multiplyScalar(0.62),
	]);
	const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color, depthTest: false }));
	line.renderOrder = 1;
	return line;
}

function faceMaterial(name, turn) {
	const canvas = document.createElement('canvas');
	canvas.width = 128;
	canvas.height = 128;
	const context = canvas.getContext('2d');
	context.fillStyle = '#d7dee8';
	context.fillRect(0, 0, 128, 128);
	context.strokeStyle = '#8d98a6';
	context.lineWidth = 8;
	context.strokeRect(4, 4, 120, 120);
	context.fillStyle = '#1b2128';
	context.font = '600 32px sans-serif';
	context.textAlign = 'center';
	context.textBaseline = 'middle';
	context.translate(64, 64);
	if (turn === 'h') context.scale(-1, 1);
	if (turn === 'v') context.scale(1, -1);
	context.fillText(name, 0, 0);
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.flipY = false;
	texture.generateMipmaps = false;
	texture.minFilter = THREE.LinearFilter;
	texture.magFilter = THREE.LinearFilter;
	return new THREE.MeshBasicMaterial({ map: texture, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
}

const chainRevision = 4;

function creaseChains(geometry, mesh) {
	const segments = edgeSegments(geometry);
	const owners = mesh ? edgeOwners(mesh) : null;
	if (!owners) return growChains(segments);
	const byPart = new Map();
	const loose = [];
	const seen = new Set();
	for (const segment of segments) {
		const parts = owners.get(edgeKey(segment.a, segment.b));
		if (!parts || !parts.size) {
			loose.push(segment);
			continue;
		}
		for (const part of parts) {
			const id = `${part}|${edgeKey(segment.a, segment.b)}`;
			if (seen.has(id)) continue;
			seen.add(id);
			const list = byPart.get(part) || [];
			list.push(segment);
			byPart.set(part, list);
		}
	}
	const chains = [];
	for (const [part, list] of byPart) {
		for (const chain of growChains(list)) {
			chain.part = part;
			chains.push(chain);
		}
	}
	for (const chain of growChains(loose)) chains.push(chain);
	return chains;
}

function edgeSegments(geometry) {
	const edges = new THREE.EdgesGeometry(geometry, 20);
	const position = edges.getAttribute('position');
	const segments = [];
	if (position) {
		for (let index = 0; index < position.count; index += 2) {
			const a = [position.getX(index), position.getY(index), position.getZ(index)];
			const b = [position.getX(index + 1), position.getY(index + 1), position.getZ(index + 1)];
			const dir = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
			const length = Math.hypot(dir[0], dir[1], dir[2]);
			if (length < 1e-6) continue;
			segments.push({ a, b, dir: dir.map((value) => value / length), length });
		}
	}
	edges.dispose();
	return segments;
}

/** Which solid each mesh edge belongs to. A compound and the solid it sits on can share the same line, so one edge can name both. */
function edgeOwners(mesh) {
	const owners = new Map();
	const positions = mesh.positions;
	const indices = mesh.indices;
	if (!positions?.length || !indices?.length) return owners;
	const groups = mesh.groups?.length ? mesh.groups : [{ id: '', start: 0, count: indices.length }];
	const add = (a, b, part) => {
		if (!part) return;
		const key = edgeKey(a, b);
		const set = owners.get(key) || new Set();
		set.add(part);
		owners.set(key, set);
	};
	for (const group of groups) {
		const part = group.id ? String(group.id).split('.')[0] : '';
		const end = Math.min(indices.length, group.start + group.count);
		for (let index = group.start; index + 2 < end; index += 3) {
			const corner = (vertex) => [positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]];
			const a = corner(indices[index]);
			const b = corner(indices[index + 1]);
			const c = corner(indices[index + 2]);
			add(a, b, part);
			add(b, c, part);
			add(c, a, part);
		}
	}
	return owners;
}

function edgeKey(a, b) {
	const ka = `${Math.round(a[0] * 100)},${Math.round(a[1] * 100)},${Math.round(a[2] * 100)}`;
	const kb = `${Math.round(b[0] * 100)},${Math.round(b[1] * 100)},${Math.round(b[2] * 100)}`;
	return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

function growChains(segments) {
	const atPoint = new Map();
	const pointKey = (point) => `${Math.round(point[0] * 100)},${Math.round(point[1] * 100)},${Math.round(point[2] * 100)}`;
	segments.forEach((segment, index) => {
		for (const point of [segment.a, segment.b]) {
			const key = pointKey(point);
			const list = atPoint.get(key) || [];
			list.push(index);
			atPoint.set(key, list);
		}
	});
	const used = new Array(segments.length).fill(false);
	const chains = [];
	for (let start = 0; start < segments.length; start++) {
		if (used[start]) continue;
		used[start] = true;
		const points = [segments[start].a.slice(), segments[start].b.slice()];
		extendChain(points, 1);
		extendChain(points, -1);
		const chain = chainFrom(points);
		if (chain) chains.push(chain);
	}
	return chains;

	function extendChain(points, direction) {
		const baseFrom = direction > 0 ? points[0] : points[1];
		const baseTo = direction > 0 ? points[1] : points[0];
		const base = [baseTo[0] - baseFrom[0], baseTo[1] - baseFrom[1], baseTo[2] - baseFrom[2]];
		const baseLength = Math.hypot(base[0], base[1], base[2]) || 1;
		let curved = false;
		for (let guard = 0; guard < segments.length; guard++) {
			const tip = direction > 0 ? points[points.length - 1] : points[0];
			const prev = direction > 0 ? points[points.length - 2] : points[1];
			const out = [tip[0] - prev[0], tip[1] - prev[1], tip[2] - prev[2]];
			const outLength = Math.hypot(out[0], out[1], out[2]) || 1;
			let best = -1;
			let bestDot = 0.98;
			let next = null;
			for (const index of atPoint.get(pointKey(tip)) || []) {
				if (used[index]) continue;
				const segment = segments[index];
				const other = pointKey(segment.a) === pointKey(tip) ? segment.b : pointKey(segment.b) === pointKey(tip) ? segment.a : null;
				if (!other) continue;
				const step = [other[0] - tip[0], other[1] - tip[1], other[2] - tip[2]];
				const stepLength = Math.hypot(step[0], step[1], step[2]) || 1;
				const dot = (out[0] * step[0] + out[1] * step[1] + out[2] * step[2]) / (outLength * stepLength);
				if (dot > bestDot) {
					bestDot = dot;
					best = index;
					next = other;
				}
			}
			if (best < 0 || !next) return;
			const segment = segments[best];
			const step = [next[0] - tip[0], next[1] - tip[1], next[2] - tip[2]];
			const stepLength = Math.hypot(step[0], step[1], step[2]) || 1;
			const withBase = (base[0] * step[0] + base[1] * step[1] + base[2] * step[2]) / (baseLength * stepLength);
			const run = Math.hypot(tip[0] - baseFrom[0], tip[1] - baseFrom[1], tip[2] - baseFrom[2]);
			// A large circle is meshed as long chords. Those chords are one edge, so keep following while each step is about the same length. A straight edge meets a fillet on a much shorter step, and the far side of a bend is a much longer one: leave both of those for their own pick.
			const sameCurve = segment.length <= outLength * 2 && outLength <= segment.length * 2;
			if (!curved && withBase < 0.9999) {
				if (!sameCurve && (run >= 1 || segment.length >= 1)) return;
				curved = true;
			} else if (curved && segment.length > outLength * 4 && segment.length > 1) return;
			used[best] = true;
			if (direction > 0) points.push(next.slice());
			else points.unshift(next.slice());
		}
	}
}

function chainFrom(points) {
	const first = points[0];
	const last = points[points.length - 1];
	const span = [last[0] - first[0], last[1] - first[1], last[2] - first[2]];
	const length = Math.hypot(span[0], span[1], span[2]);
	const step = points.length > 1 ? [points[1][0] - first[0], points[1][1] - first[1], points[1][2] - first[2]] : [0, 0, 0];
	const stepLength = Math.hypot(step[0], step[1], step[2]);
	const along = length > 0.05 ? span.map((value) => value / length) : stepLength > 1e-6 ? step.map((value) => value / stepLength) : null;
	if (!along) return null;
	let travelled = 0;
	for (let index = 1; index < points.length; index++) {
		const stepSpan = [points[index][0] - points[index - 1][0], points[index][1] - points[index - 1][1], points[index][2] - points[index - 1][2]];
		travelled += Math.hypot(stepSpan[0], stepSpan[1], stepSpan[2]);
	}
	const straight = length > 0.05 && travelled > 0 && length / travelled > 0.98;
	const mid = straight ? first.map((value, index) => (value + last[index]) / 2) : points[Math.floor(points.length / 2)];
	const place = (value) => Math.round(value * 1000) / 1000;
	const aim = (value) => Math.round(value * 10000) / 10000;
	return { points, straight, at: mid.map(place), along: along.map(aim) };
}

function chainAxis(points) {
	if (!points?.length) return '';
	const first = points[0];
	const last = points[points.length - 1];
	const dx = last[0] - first[0];
	const dy = last[1] - first[1];
	const dz = last[2] - first[2];
	const length = Math.hypot(dx, dy, dz);
	if (length < 1e-6) return '';
	const ax = Math.abs(dx / length);
	const ay = Math.abs(dy / length);
	const az = Math.abs(dz / length);
	if (az >= 0.985 && ax <= 0.12 && ay <= 0.12) return 'z';
	if (ax >= 0.985 && ay <= 0.12 && az <= 0.12) return 'x';
	if (ay >= 0.985 && ax <= 0.12 && az <= 0.12) return 'y';
	return '';
}

function straightenOnChain(points, at, straight = false) {
	if (!straight) return at;
	const axis = chainAxis(points);
	if (!axis || !at) return at;
	const first = points[0];
	if (axis === 'z') return [first[0], first[1], at[2]];
	if (axis === 'x') return [at[0], first[1], first[2]];
	return [first[0], at[1], first[2]];
}

function closestOnPolyline(points, point) {
	let best = Infinity;
	let at = points[0];
	let along = [1, 0, 0];
	for (let index = 1; index < points.length; index++) {
		const a = points[index - 1];
		const b = points[index];
		const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
		const ap = [point.x - a[0], point.y - a[1], point.z - a[2]];
		const denom = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2] || 1;
		const t = Math.min(1, Math.max(0, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / denom));
		const hit = [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t];
		const distance = Math.hypot(hit[0] - point.x, hit[1] - point.y, hit[2] - point.z);
		if (distance < best) {
			best = distance;
			at = hit;
			const span = Math.hypot(ab[0], ab[1], ab[2]) || 1;
			along = [ab[0] / span, ab[1] / span, ab[2] / span];
		}
	}
	const place = (value) => Math.round(value * 1000) / 1000;
	const aim = (value) => Math.round(value * 10000) / 10000;
	return { at: at.map(place), along: along.map(aim) };
}

/** True when a round or chamfer on this body already uses the edge. A matching corner on another part does not count. */
export function edgeTaken(features, bodies, bodyId, points) {
	const body = (bodies || []).find((item) => item.id === bodyId);
	const owned = new Set(body?.features || []);

	if (!owned.size) return false;

	return (features || []).some((feature) => {

		if (feature.type !== 'fillet' && feature.type !== 'chamfer') return false;

		if (!owned.has(feature.id)) return false;

		return (feature.edges || []).some((edge) => pickLiesOnChain(points, edge));
	});
}

function pickLiesOnChain(points, edge) {

	if (!edge?.at || !points?.length) return false;

	const point = { x: edge.at[0], y: edge.at[1], z: edge.at[2] };
	const spot = closestOnPolyline(points, point);
	const gap = Math.hypot(spot.at[0] - point.x, spot.at[1] - point.y, spot.at[2] - point.z);
	// A parallel edge on a thin wall is a different edge. A remeshed curve stays within a fifth of a millimetre.
	if (gap > 0.2) return false;
	const along = edge.along || [0, 0, 0];
	const dot = Math.abs(spot.along[0] * along[0] + spot.along[1] * along[1] + spot.along[2] * along[2]);

	if (dot < 0.9) return false;

	const endGap = (end) => Math.hypot(end[0] - spot.at[0], end[1] - spot.at[1], end[2] - spot.at[2]);
	const atEnd = endGap(points[0]) < 0.15 || endGap(points[points.length - 1]) < 0.15;

	if (atEnd && gap > 0.08) return false;

	return true;
}

function polylineDistance(points, point) {
	let best = Infinity;
	for (let index = 1; index < points.length; index++) best = Math.min(best, edgeSegmentDistance(points[index - 1], points[index], point));
	return best;
}

function edgeSegmentDistance(a, b, point) {
	const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
	const ap = [point.x - a[0], point.y - a[1], point.z - a[2]];
	const denom = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2] || 1;
	const t = Math.min(1, Math.max(0, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / denom));
	return Math.hypot(a[0] + ab[0] * t - point.x, a[1] + ab[1] * t - point.y, a[2] + ab[2] * t - point.z);
}

function edgeTick(at, along, reach = 6) {
	const length = Math.hypot(along[0], along[1], along[2]) || 1;
	const x = along[0] / length;
	const y = along[1] / length;
	const z = along[2] / length;
	return [
		[at[0] - x * reach, at[1] - y * reach, at[2] - z * reach],
		[at[0] + x * reach, at[1] + y * reach, at[2] + z * reach],
	];
}

function triangleNormal(positions, indices, offset) {
	const ia = indices[offset] * 3;
	const ib = indices[offset + 1] * 3;
	const ic = indices[offset + 2] * 3;
	if (ia == null || ib == null || ic == null) return null;
	const ax = positions[ib] - positions[ia];
	const ay = positions[ib + 1] - positions[ia + 1];
	const az = positions[ib + 2] - positions[ia + 2];
	const bx = positions[ic] - positions[ia];
	const by = positions[ic + 1] - positions[ia + 1];
	const bz = positions[ic + 2] - positions[ia + 2];
	const x = ay * bz - az * by;
	const y = az * bx - ax * bz;
	const z = ax * by - ay * bx;
	const length = Math.hypot(x, y, z);
	if (length < 1e-8) return null;
	return { x: x / length, y: y / length, z: z / length };
}

function round(value) {
	return roundMeasure(value);
}

function snapTo(value, step) {
	return Math.round(value / step) * step;
}

if (!customElements.get('cad-viewport')) customElements.define('cad-viewport', CadViewport);

