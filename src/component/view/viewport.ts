import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { projectionName } from '@/service/projection';
import { sceneColors } from '@/library/theme';
import '../common/context-menu';
import './view-scene';
import { compassScene } from './view-camera-lib';
import { CadViewCamera } from './view-camera';
import { CadViewDraw } from './view-draw';
import { CadViewSketch } from './view-sketch';
import { CadViewPointer } from './view-pointer';
import { CadViewMove } from './view-move';
import { CadViewPick } from './view-pick';
import { CadViewMeasure } from './view-measure';

/**
 * @view @component CadViewViewport
 *
 * The WebGL view. It draws the solid and the sketch. It does not own features.
 */
class CadViewport extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewViewport');
		this.cameraJob = new CadViewCamera();
		this.cameraJob.page = this;
		this.drawJob = new CadViewDraw();
		this.drawJob.page = this;
		this.sketchDraw = new CadViewSketch();
		this.sketchDraw.page = this;
		this.pointerJob = new CadViewPointer();
		this.pointerJob.page = this;
		this.moveJob = new CadViewMove();
		this.moveJob.page = this;
		this.pickJob = new CadViewPick();
		this.pickJob.page = this;
		this.measureJob = new CadViewMeasure();
		this.measureJob.page = this;
		this.attachJobs();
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
		this.compassPaintKey = '';
		this.drawQueued = false;
		this.pickKey = '';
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
		this.showPivot = false;
		this.pivotMark = null;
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
		return ['mesh', 'layer', 'sketch', 'sketching', 'sheets', 'drafts', 'tool', 'selection', 'ends', 'compassFade', 'revision', 'face', 'faceStart', 'faceTriangle', 'placements', 'bodies', 'features', 'parameters', 'ghosts', 'move', 'showPivot', 'pivotMark', 'placer', 'picked', 'clip', 'measure', 'measuring', 'section', 'sectionAt', 'sectionAxis', 'edgePick', 'edgeFeature', 'edgeMarks', 'grids', 'company', 'documentId', 'assembly', 'concealed'];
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
			this.drawQueued = true;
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
		this.drawQueued = true;
	}

	/** Draws once after a batch of viewport properties has changed. */
	propertiesChanged() {

		if (!this.drawQueued) return;

		this.drawQueued = false;
		this.draw();
	}

	templateUpdated() {
		if (!this.renderer) this.mount();
		this.sketchLock();
		this.drawQueued = false;
		this.draw();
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
		this.compassPaintKey = '';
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

	/** Copy each job view's actions onto the viewport so drawing and picking can call them. */
	attachJobs() {
		const jobs = [this.cameraJob, this.drawJob, this.sketchDraw, this.pointerJob, this.moveJob, this.pickJob, this.measureJob];
		for (const job of jobs) {
			job.page = this;
			for (const name of Object.getOwnPropertyNames(Object.getPrototypeOf(job))) {
				if (name === 'constructor' || name === 'template') continue;
				if (typeof this[name] === 'function') continue;
				const method = job[name];
				if (typeof method !== 'function') continue;
				this[name] = (...args) => method.apply(job, args);
			}
		}
	}

}

export { edgeTaken } from './view-pick-lib';

if (!customElements.get('cad-viewport')) customElements.define('cad-viewport', CadViewport);
