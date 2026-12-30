import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import * as THREE from 'three';
import { sceneColors, themeName } from '@/library/theme';
import { compassBox, compassClear, compassDistance, compassOffset, disposeObject, gridBox, gridMatrix, gridPoint, gridWorld, lodMaterial, nudgeStep, turnStep } from './view-scene';
import { groundReach, storedView, storeView, trackpadPan, viewOffset } from './view-camera-lib';

/**
 * @view @component CadViewCamera
 *
 * Camera, compass, grid, and view restore.
 */
export class CadViewCamera extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewCamera');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	panBed(event) {
		if (!this.page.controls?.enabled || event.ctrlKey || event.buttons !== 1 || !trackpadPan(event)) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		this.page.controls._pan(event.deltaX, event.deltaY);
		this.page.controls.update();
	}

	applySceneTheme() {
		this.page.renderer?.setClearColor(sceneColors().clear);
		lodMaterial.color.set(sceneColors().solid);
		this.page.bodyObjects = new Map();
		this.page.draw();
	}

	showDocument(id) {
		if (!this.page.camera) {
			this.page.viewPart = id;
			return;
		}
		if (id === this.page.viewPart) return;
		const previous = this.page.viewPart;
		this.page.flushView();
		this.page.viewPart = id;
		if (this.page.recallView()) return;
		if (previous) this.page.homeView();
	}

	keepView(id) {
		if (!id || this.page.restoring || !this.page.camera || !this.page.controls) return;
		const camera = this.page.camera;
		const target = this.page.controls.target;
		storeView(id, {
			position: [camera.position.x, camera.position.y, camera.position.z],
			target: [target.x, target.y, target.z],
			up: [camera.up.x, camera.up.y, camera.up.z],
			zoom: camera.zoom || 1,
			height: camera.isOrthographicCamera ? camera.top - camera.bottom : 0,
		});
	}

	queueView() {
		if (this.page.restoring || !this.page.viewPart || !this.page.camera) return;
		const id = this.page.viewPart;
		if (this.page.viewTimer) clearTimeout(this.page.viewTimer);
		this.page.viewTimer = window.setTimeout(() => {
			this.page.viewTimer = 0;
			if (id === this.page.viewPart) this.page.keepView(id);
		}, 300);
	}

	flushView() {
		if (this.page.viewTimer) clearTimeout(this.page.viewTimer);
		this.page.viewTimer = 0;
		this.page.keepView(this.page.viewPart);
	}

	recallView() {
		const shot = storedView(this.page.viewPart);
		if (!shot || !this.page.camera || !this.page.controls) return false;
		this.page.applyView(shot);
		return true;
	}

	applyView(shot) {
		const camera = this.page.camera;
		const controls = this.page.controls;
		if (!camera || !controls) return;
		this.page.restoring = true;
		camera.up.set(shot.up[0], shot.up[1], shot.up[2]);
		if (camera.up.lengthSq() < 1e-8) camera.up.set(0, 1, 0);
		controls.target.set(shot.target[0], shot.target[1], shot.target[2]);
		camera.position.set(shot.position[0], shot.position[1], shot.position[2]);
		camera.zoom = shot.zoom;
		if (camera.isOrthographicCamera && shot.height > 0) {
			const aspect = (this.page.clientWidth || 1) / (this.page.clientHeight || 1);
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
		this.page.resize();
		this.page.restoring = false;
	}

	homeView() {
		if (!this.page.camera || !this.page.controls) return;
		this.page.restoring = true;
		this.page.controls.target.set(0, 0, 0);
		this.page.camera.up.set(0, 1, 0);
		this.page.camera.zoom = 1;
		this.page.camera.position.set(90, 70, 110);
		this.page.seatCamera(this.page.camera);
		if (this.page.controls._sphericalDelta) this.page.controls._sphericalDelta.set(0, 0, 0);
		if (this.page.controls._panOffset) this.page.controls._panOffset.set(0, 0, 0);
		this.page.controls.update();
		this.page.resize();
		this.page.restoring = false;
	}

	resize() {
		if (!this.page.renderer || !this.page.camera) return;
		const width = this.page.clientWidth || 1;
		const height = this.page.clientHeight || 1;
		this.page.renderer.setSize(width, height, false);
		const aspect = width / height;
		if (this.page.camera.isOrthographicCamera) {
			const viewHeight = this.page.camera.top - this.page.camera.bottom;
			this.page.camera.left = -(viewHeight * aspect) / 2;
			this.page.camera.right = (viewHeight * aspect) / 2;
		} else this.page.camera.aspect = aspect;
		this.page.camera.updateProjectionMatrix();
	}

	viewCamera(name) {
		if (name === 'parallel') return new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2000);
		return new THREE.PerspectiveCamera(40, 1, 0.1, 2000);
	}

	seatCamera(camera, from = null) {
		const target = this.page.controls?.target || new THREE.Vector3();
		const distance = Math.max(camera.position.distanceTo(target), 1);
		const aspect = (this.page.clientWidth || 1) / (this.page.clientHeight || 1);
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
		if (!this.page.camera || !this.page.controls) return;
		const parallel = name === 'parallel';
		if (parallel === !!this.page.camera.isOrthographicCamera) return;
		const next = this.page.viewCamera(name);
		next.position.copy(this.page.camera.position);
		next.up.copy(this.page.camera.up);
		this.page.seatCamera(next, this.page.camera);
		this.page.camera = next;
		this.page.controls.object = next;
		if (this.page.controls._sphericalDelta) this.page.controls._sphericalDelta.set(0, 0, 0);
		if (this.page.controls._panOffset) this.page.controls._panOffset.set(0, 0, 0);
		this.page.resize();
		this.page.controls.update();
	}

	tick() {
		if (!this.page.renderer) return;
		this.page.controls.update();
		this.page.fitClip();
		this.page.updateLod();
		const width = this.page.clientWidth || 1;
		const height = this.page.clientHeight || 1;
		this.page.renderer.setScissorTest(false);
		this.page.renderer.setViewport(0, 0, width, height);
		this.page.renderer.render(this.page.scene, this.page.camera);
		this.page.paintCompass(width, height);
		this.page.frame = requestAnimationFrame(() => this.page.tick());
	}

	/** Keep the clip planes around the solids and the grid, so a large assembly stays whole. */
	fitClip() {
		const camera = this.page.camera;
		const controls = this.page.controls;
		if (!camera || !controls) return;
		camera.updateMatrixWorld();
		camera.getWorldDirection(gridPoint);
		const fx = gridPoint.x;
		const fy = gridPoint.y;
		const fz = gridPoint.z;
		let reach = camera.position.distanceTo(controls.target);
		let closest = Infinity;
		if (this.page.group) {
			this.page.group.updateWorldMatrix(true, true);
			gridBox.setFromObject(this.page.group);
			if (!gridBox.isEmpty()) {
				reach = 0;
				for (const x of [gridBox.min.x, gridBox.max.x]) {
					for (const y of [gridBox.min.y, gridBox.max.y]) {
						for (const z of [gridBox.min.z, gridBox.max.z]) {
							const dx = x - camera.position.x;
							const dy = y - camera.position.y;
							const dz = z - camera.position.z;
							reach = Math.max(reach, Math.hypot(dx, dy, dz));
							closest = Math.min(closest, dx * fx + dy * fy + dz * fz);
						}
					}
				}
			}
		}
		const half = this.page.grid?.userData?.half;
		if (half) {
			for (const x of [-half, half]) {
				for (const y of [-half, half]) {
					for (const z of [-half, half]) {
						const dx = x - camera.position.x;
						const dy = y - camera.position.y;
						const dz = z - camera.position.z;
						reach = Math.max(reach, Math.hypot(dx, dy, dz));
						closest = Math.min(closest, dx * fx + dy * fy + dz * fz);
					}
				}
			}
		}
		const far = Math.max(2000, reach + 50);
		const near = camera.isOrthographicCamera && closest < 0.1 ? closest - 50 : 0.1;
		if (camera.far === far && camera.near === near) return;
		camera.far = far;
		camera.near = near;
		camera.updateProjectionMatrix();
	}

	draw() {
		if (!this.page.keepSolid()) this.page.drawSolid();
		else this.page.clearOverlay();
		this.page.drawGhosts();
		this.page.syncPlacer();
		this.page.drawPick();
		this.page.drawEdges();
		this.page.drawSketch();
		this.page.placeSnapMarker();
		this.page.drawMeasure();
		this.page.refreshMeasureHover();
		this.page.applyClip();
		if (this.page.gesture?.kind === 'move' && this.page.gesture.moved) this.page.previewMove(this.page.gesture.id, this.page.gesture.dx || 0, this.page.gesture.dy || 0, this.page.gesture);
		else this.page.syncPivot();
		this.page.syncCompany();
		this.page.fitGrid();
	}

	fitGrid() {
		if (!this.page.scene) return;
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
		if (this.page.group) {
			for (const child of this.page.group.children) {
				const kind = child.userData?.kind;
				if (kind === 'highlight' || kind === 'edge' || kind === 'lod' || kind === 'company') continue;
				take(child);
			}
		}
		const half = Math.max(base, Math.ceil((reach + 0.001) / cell) * cell);
		const planes = this.page.gridPlanes();
		const colors = sceneColors();
		const key = `${themeName()}:${half}:${planes.xy ? 'xy' : ''}${planes.xz ? 'xz' : ''}${planes.yz ? 'yz' : ''}`;
		if (this.page.grid?.userData?.key === key) return;
		if (this.page.grid) {
			this.page.scene.remove(this.page.grid);
			disposeObject(this.page.grid);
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
		this.page.grid = group;
		this.page.scene.add(group);
	}

	gridPlanes() {
		const planes = this.page.grids || {};
		return {
			xy: planes.xy !== false,
			xz: !!planes.xz,
			yz: !!planes.yz,
		};
	}

	/** Points the compass camera with the view, and hides a letter that faces the camera. */
	aimCompass() {
		if (!this.page.compassCamera || !this.page.camera) return;
		const target = this.page.controls?.target;
		if (target) compassOffset.copy(this.page.camera.position).sub(target);
		else compassOffset.copy(this.page.camera.position);
		if (compassOffset.lengthSq() < 1e-6) compassOffset.set(1, 1, 1);
		compassOffset.normalize().multiplyScalar(compassDistance);
		this.page.compassCamera.position.copy(compassOffset);
		this.page.compassCamera.up.copy(this.page.camera.up);
		this.page.compassCamera.lookAt(0, 0, 0);
		const reach = this.page.compassCamera.position.length();
		this.page.compass?.traverse((child) => {

			if (!child.isSprite) return;

			child.visible = Math.abs(child.position.dot(this.page.compassCamera.position)) < 0.82 * child.position.length() * reach;
		});
	}

	paintCompass(width, height) {
		if (!this.page.compass || !this.page.compassCamera || !this.page.camera || !this.page.renderer) return;
		const opacity = this.page.compassOpacity ?? 1;
		const pixels = Math.max(1, Math.round(compassBox * (this.page.renderer.getPixelRatio() || 1)));
		const camera = this.page.camera;
		const target = this.page.controls?.target;
		const key = [
			themeName(),
			pixels,
			width,
			height,
			opacity,
			camera.position.x,
			camera.position.y,
			camera.position.z,
			camera.up.x,
			camera.up.y,
			camera.up.z,
			target?.x,
			target?.y,
			target?.z,
			camera.zoom,
		].join(':');
		if (opacity <= 0) {
			const canvas = this.page.compassCanvas();
			if (canvas) canvas.style.opacity = '0';
			this.page.compassPaintKey = key;
			return;
		}
		if (key === this.page.compassPaintKey && this.page.compassTarget) return;
		this.page.aimCompass();
		if (!this.page.compassTarget) this.page.compassTarget = new THREE.WebGLRenderTarget(pixels, pixels);
		else if (this.page.compassTarget.width !== pixels) this.page.compassTarget.setSize(pixels, pixels);
		const clearAlpha = this.page.renderer.getClearAlpha();
		this.page.renderer.getClearColor(compassClear);
		// Leave the target's own viewport. setViewport() multiplies by the pixel ratio and parks the cube in a corner.
		this.page.renderer.setRenderTarget(this.page.compassTarget);
		this.page.renderer.setScissorTest(false);
		this.page.renderer.setClearColor(0x000000, 0);
		this.page.renderer.clear(true, true);
		this.page.renderer.render(this.page.compass, this.page.compassCamera);
		this.page.renderer.setRenderTarget(null);
		this.page.renderer.setClearColor(compassClear, clearAlpha);
		this.page.renderer.setViewport(0, 0, width, height);
		this.page.blitCompass(opacity);
		if (this.page.compassCanvas()) this.page.compassPaintKey = key;
	}

	/** The orientation canvas the compass is painted onto. */
	compassCanvas(): HTMLCanvasElement | null {
		let root: Node | null = this.page.getRootNode();
		while (root instanceof ShadowRoot) {
			const host = root.querySelector('cad-orientation');
			const canvas = host?.shadowRoot?.querySelector('canvas.compass');

			if (canvas instanceof HTMLCanvasElement) return canvas;
			root = root.host.getRootNode();
		}

		return null;
	}

	blitCompass(opacity) {
		const canvas = this.page.compassCanvas();
		if (!canvas || !this.page.compassTarget || !this.page.renderer) return;
		canvas.style.opacity = String(opacity);
		if (opacity <= 0) return;
		const size = this.page.compassTarget.width;
		const count = size * size * 4;
		if (!this.page.compassPixels || this.page.compassPixels.length !== count) this.page.compassPixels = new Uint8Array(count);
		this.page.renderer.readRenderTargetPixels(this.page.compassTarget, 0, 0, size, size, this.page.compassPixels);
		const context = canvas.getContext('2d');
		if (!context) return;
		if (canvas.width !== size || canvas.height !== size) {
			canvas.width = size;
			canvas.height = size;
		}
		if (!this.page.compassImage || this.page.compassImage.width !== size) this.page.compassImage = context.createImageData(size, size);
		const row = size * 4;
		for (let y = 0; y < size; y++) {
			this.page.compassImage.data.set(this.page.compassPixels.subarray((size - 1 - y) * row, (size - y) * row), y * row);
		}
		context.putImageData(this.page.compassImage, 0, 0);
	}

	faceAt(ndcX, ndcY) {
		if (!this.page.compass || !this.page.compassCamera) return '';
		this.page.aimCompass();
		const raycaster = this.page.raycaster || new THREE.Raycaster();
		this.page.raycaster = raycaster;
		raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.page.compassCamera);
		const cube = this.page.compass.children.find((child) => child.isMesh);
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

	showFace(name) {
		const target = this.page.controls?.target;
		if (!target || !this.page.camera) return;
		const offset = viewOffset(name, Math.max(this.page.camera.position.distanceTo(target), 1));
		if (!offset) return;
		this.page.camera.up.set(0, 1, 0);
		this.page.camera.position.copy(target).add(offset);
		this.page.camera.lookAt(target);
		if (this.page.controls._sphericalDelta) this.page.controls._sphericalDelta.set(0, 0, 0);
		if (this.page.controls._panOffset) this.page.controls._panOffset.set(0, 0, 0);
		this.page.controls.update();
	}

	turnView(direction) {
		const target = this.page.controls?.target;
		if (!target || !this.page.camera) return;
		const offset = compassOffset.copy(this.page.camera.position).sub(target);
		const distance = Math.max(offset.length(), 1);
		let theta = Math.atan2(offset.x, offset.z);
		let phi = Math.acos(Math.max(-1, Math.min(1, offset.y / distance)));
		if (direction === 'left') theta -= turnStep;
		if (direction === 'right') theta += turnStep;
		if (direction === 'up') phi -= turnStep;
		if (direction === 'down') phi += turnStep;
		phi = Math.max(0.001, Math.min(Math.PI - 0.001, phi));
		this.page.camera.up.set(0, 1, 0);
		this.page.camera.position.set(
			target.x + distance * Math.sin(phi) * Math.sin(theta),
			target.y + distance * Math.cos(phi),
			target.z + distance * Math.sin(phi) * Math.cos(theta),
		);
		this.page.camera.lookAt(target);
		if (this.page.controls._sphericalDelta) this.page.controls._sphericalDelta.set(0, 0, 0);
		if (this.page.controls._panOffset) this.page.controls._panOffset.set(0, 0, 0);
		this.page.controls.update();
	}

	holdTurn(event, direction) {
		if (event.button !== 0) return;
		event.preventDefault();
		event.stopPropagation();
		this.page.stopTurn();
		this.page.turnView(direction);
		this.page.turnWait = setTimeout(() => {
			this.page.turnRepeat = setInterval(() => this.page.turnView(direction), 140);
		}, 320);
		const stop = () => {
			this.page.stopTurn();
			window.removeEventListener('pointerup', stop);
			window.removeEventListener('pointercancel', stop);
		};
		window.addEventListener('pointerup', stop);
		window.addEventListener('pointercancel', stop);
	}

	stopTurn() {
		clearTimeout(this.page.turnWait);
		clearInterval(this.page.turnRepeat);
		this.page.turnWait = 0;
		this.page.turnRepeat = 0;
	}

	/** Recentre the workspace and restore the equal isometric view. */
	centerView() {
		if (!this.page.camera || !this.page.controls) return;

		const camera = this.page.camera;
		const target = this.page.controls.target;
		const distance = Math.max(camera.position.distanceTo(target), 1);
		this.page.restoring = true;
		target.set(0, 0, 0);
		camera.up.set(0, 1, 0);
		camera.position.copy(compassOffset.set(90, 70, 110).normalize().multiplyScalar(distance));
		camera.lookAt(target);
		if (this.page.controls._sphericalDelta) this.page.controls._sphericalDelta.set(0, 0, 0);
		if (this.page.controls._panOffset) this.page.controls._panOffset.set(0, 0, 0);
		this.page.controls.update();
		this.page.restoring = false;
	}

	nudgeView(direction) {
		if (!this.page.controls) return;
		const dx = direction === 'left' ? -nudgeStep : direction === 'right' ? nudgeStep : 0;
		const dy = direction === 'up' ? -nudgeStep : direction === 'down' ? nudgeStep : 0;
		this.page.controls._pan(dx, dy);
		this.page.controls.update();
	}

	holdNudge(event, direction) {
		if (event.button !== 0) return;
		event.preventDefault();
		event.stopPropagation();
		this.page.stopNudge();
		this.page.nudgeView(direction);
		this.page.nudgeWait = setTimeout(() => {
			this.page.nudgeRepeat = setInterval(() => this.page.nudgeView(direction), 140);
		}, 320);
		const stop = () => {
			this.page.stopNudge();
			window.removeEventListener('pointerup', stop);
			window.removeEventListener('pointercancel', stop);
		};
		window.addEventListener('pointerup', stop);
		window.addEventListener('pointercancel', stop);
	}

	stopNudge() {
		clearTimeout(this.page.nudgeWait);
		clearInterval(this.page.nudgeRepeat);
		this.page.nudgeWait = 0;
		this.page.nudgeRepeat = 0;
	}

	applyClip() {
		if (!this.page.renderer) return;
		this.page.renderer.localClippingEnabled = true;
		if (!this.page.sectionPlane) this.page.sectionPlane = new THREE.Plane();
		const at = Number(this.page.sectionAt) || 0;
		const axis = this.page.sectionAxis || 'z';
		if (axis === 'x') this.page.sectionPlane.set(new THREE.Vector3(-1, 0, 0), at);
		else if (axis === 'y') this.page.sectionPlane.set(new THREE.Vector3(0, 0, 1), at);
		else this.page.sectionPlane.set(new THREE.Vector3(0, -1, 0), at);
		const planes = this.page.section ? [this.page.sectionPlane] : [];
		this.page.group?.traverse((child) => {
			if (child.material && (child.userData?.kind === 'solid' || child.userData?.kind === 'ghost' || child.userData?.kind === 'placer')) child.material.clippingPlanes = planes;
		});
	}

	project(x, y) {
		const cad = this.page.sketch ? this.page.pointOnSketch(this.page.sketch, x, y) : { x, y, z: 0 };
		return this.page.projectLocal(cad.x, cad.y, cad.z);
	}

	projectLocal(x, y, z) {
		const canvas = this.page.shadowRoot.querySelector('canvas.gl');
		const rect = canvas.getBoundingClientRect();
		const vector = new THREE.Vector3(x, z, -y);
		vector.project(this.page.camera);
		return { x: (vector.x * 0.5 + 0.5) * rect.width, y: (-vector.y * 0.5 + 0.5) * rect.height };
	}

	beginOrbit(event) {
		this.page.gesture = { kind: 'orbit', startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, moved: false };
		this.page.style.cursor = 'grabbing';
		this.page.capture(event);
		event.preventDefault();
		event.stopPropagation();
	}

	dropEmptyClear() {
		if (this.page.emptyClearTimer) window.clearTimeout(this.page.emptyClearTimer);
		this.page.emptyClearTimer = 0;
	}

	noteEmptyClick() {
		const now = Date.now();

		if (this.page.emptyClickAt && now - this.page.emptyClickAt < 300) {
			this.page.emptyClickAt = 0;
			this.page.dropEmptyClear();

			return;
		}

		this.page.emptyClickAt = now;
		this.page.dropEmptyClear();
		this.page.emptyClearTimer = window.setTimeout(() => {
			this.page.emptyClearTimer = 0;
			this.page.emptyClickAt = 0;
			this.page.emit({ clearSelection: true });
		}, 300);
	}

	noteTouch(event) {
		if (!this.page.touches) this.page.touches = new Map();
		this.page.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
	}

	forgetTouch(pointerId) {
		this.page.touches?.delete(pointerId);
	}

	pointerCancel(event) {
		this.page.dropEmptyClear();
		this.page.disarmTouchHold();
		if (event?.pointerType === 'touch') this.page.forgetTouch(event.pointerId);
		if (this.page.gesture?.kind === 'navigate' && this.page.touches?.size >= 2) {
			this.page.reseatNavigate();
			return;
		}
		this.page.cancelGesture();
	}

	touchCluster() {
		const points = [...(this.page.touches?.values() || [])];
		if (points.length < 2) return null;
		const mid = points.reduce((sum, point) => ({ x: sum.x + point.x, y: sum.y + point.y }), { x: 0, y: 0 });
		mid.x /= points.length;
		mid.y /= points.length;
		const span = points.reduce((sum, point) => sum + Math.hypot(point.x - mid.x, point.y - mid.y), 0) / points.length;
		return { mid, span };
	}

	beginNavigate(event) {
		if (this.page.gesture?.kind === 'move') this.page.applyPlacements();
		const preview = this.page.preview;
		this.page.preview = null;
		this.page.gesture = { kind: 'navigate', x: 0, y: 0, span: 0 };
		this.page.reseatNavigate();
		if (this.page.controls) this.page.controls.enabled = true;
		if (preview) this.page.draw();
		this.page.capture(event);
		event.preventDefault();
		event.stopPropagation();
	}

	reseatNavigate() {
		const cluster = this.page.touchCluster();
		if (!cluster || this.page.gesture?.kind !== 'navigate') return;
		this.page.gesture.x = cluster.mid.x;
		this.page.gesture.y = cluster.mid.y;
		this.page.gesture.span = cluster.span;
	}

	steerNavigate() {
		const cluster = this.page.touchCluster();
		const controls = this.page.controls;
		const gesture = this.page.gesture;
		if (!cluster || !controls || gesture?.kind !== 'navigate') return;
		const dx = cluster.mid.x - gesture.x;
		const dy = cluster.mid.y - gesture.y;
		if ((dx || dy) && this.page.solidMenu) this.page.closeSolidMenu();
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
}

if (!customElements.get('cad-view-camera')) customElements.define('cad-view-camera', CadViewCamera);
