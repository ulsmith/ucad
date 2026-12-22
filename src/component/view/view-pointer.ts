import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import * as THREE from 'three';
import { formatMeasure } from '@/kernel/measure';
import { round } from './view-scene';
import { advanceCenterArc, draftSize, snapLabel } from './view-sketch-lib';
import { edgeTaken } from './view-pick-lib';

/**
 * @view @component CadViewPointer
 *
 * Pointer gestures on the canvas.
 */
export class CadViewPointer extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewPointer');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	armTouchHold(event) {
		this.page.disarmTouchHold();
		const pointerId = event.pointerId;
		const x = event.clientX;
		const y = event.clientY;
		const timer = window.setTimeout(() => this.page.finishTouchHold(pointerId, x, y), 700);
		this.page.touchHold = { pointerId, x, y, timer };
	}

	disarmTouchHold() {
		if (this.page.touchHold) window.clearTimeout(this.page.touchHold.timer);
		this.page.touchHold = null;
	}

	finishTouchHold(pointerId, x, y) {
		const hold = this.page.touchHold;

		if (!hold || hold.pointerId !== pointerId) return;

		if ((this.page.touches?.size || 0) !== 1) {
			this.page.disarmTouchHold();

			return;
		}

		this.page.touchHold = null;
		if (this.page.sketchAnchor) {
			this.page.sketchAnchor = null;
			this.page.preview = null;
			this.page.gesture = null;
			if (this.page.controls) this.page.controls.enabled = true;
			this.page.style.cursor = '';
			this.page.draw();
			this.page.emit({ live: '' });

			return;
		}

		this.page.openSolidMenu({ clientX: x, clientY: y, preventDefault() {}, stopPropagation() {} });

		if (!this.page.solidMenu) return;

		this.page.gesture = null;
		if (this.page.controls) this.page.controls.enabled = true;
		if (!this.page.move) this.page.style.cursor = '';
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
		this.page.dropEmptyClear();
		if (event.pointerType === 'touch') {
			this.page.noteTouch(event);
			event.preventDefault();
			event.stopPropagation();
			if (this.page.touches.size >= 2) {
				this.page.disarmTouchHold();
				this.page.beginNavigate(event);
				return;
			}
			this.page.armTouchHold(event);
		}
		if (event.button === 2) {
			event.preventDefault();
			event.stopPropagation();
			if (this.page.sketchAnchor) {
				this.page.sketchAnchor = null;
				this.page.preview = null;
				this.page.draw();
				this.page.emit({ live: '' });
				return;
			}
			if (this.page.gesture?.kind === 'move') return;
			this.page.gesture = { kind: 'pan', startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, moved: false };
			this.page.style.cursor = 'grabbing';
			this.page.capture(event);
			return;
		}
		if (event.button !== 0) return;
		if (this.page.edgePick) {
			const edge = this.page.nearestEdge(event);
			if (edge) {
				this.page.controls.enabled = false;
				this.page.gesture = { kind: 'edge', edge, startX: event.clientX, startY: event.clientY };
				this.page.capture(event);
				event.preventDefault();
				return;
			}
		}
		if (this.page.measuring) {
			if (!this.page.solidHit(event)) {
				this.page.beginOrbit(event);
				return;
			}
			this.page.controls.enabled = false;
			this.page.gesture = { kind: 'measure', startX: event.clientX, startY: event.clientY };
			this.page.capture(event);
			event.preventDefault();
			return;
		}
		const tool = this.page.tool || 'select';
		if (!this.page.sketch && tool !== 'select') return;
		const point = this.page.applySnap(this.page.planePoint(event));
		if (tool === 'trim') {
			const entityId = this.page.hitEntity(event);
			const entity = this.page.sketch?.entities?.find((item) => item.id === entityId);
			if (!point || !entity || entity.type !== 'line') {
				this.page.emit({ status: 'Trim needs a line that crosses another.' });
				return;
			}
			this.page.emit({ trim: { line: entity.id, x: point.x, y: point.y } });
			return;
		}
		if (tool === 'select') {
			const adding = event.shiftKey || event.ctrlKey || event.metaKey;
			if (adding && !this.page.move && !this.page.measuring) {
				const pickedFace = this.page.hitFace(event);
				const pickedId = pickedFace?.id ? String(pickedFace.id).split('.')[0] : '';
				if (pickedId) {
					this.page.controls.enabled = false;
					this.page.gesture = { kind: 'shift', id: pickedId };
					this.page.capture(event);
					event.preventDefault();
					return;
				}
			}
			if (this.page.move) {
				const placed = (this.page.placements || []).find((item) => item.id === this.page.move);
				const handle = placed ? this.page.handleHit(event) : '';
				const onLine = handle === 'x' || handle === 'y' || handle === 'z';
				const onSphere = handle === 'sphere';
				const aim = onLine ? this.page.axisAim(handle) : null;
				if (placed && (onSphere || (onLine && aim))) {
					this.page.controls.enabled = false;
					this.page.gesture = {
						kind: 'move',
						id: placed.id,
						axis: onLine ? 'line' : 'xy',
						line: onLine ? handle : '',
						dir: aim?.dir || null,
						axisOrigin: aim?.origin || null,
						axisDir: aim?.world || null,
						slide: 0,
						start: point || { x: placed.x, y: placed.y },
						planeZ: this.page.partPlaneZ(placed.id),
						origin: {
							x: placed.x,
							y: placed.y,
							z: placed.z || 0,
							rx: placed.local ? this.page.placer?.spin?.rx || 0 : placed.rx || 0,
							rz: placed.local ? this.page.placer?.spin?.rz || 0 : placed.rz || 0,
						},
						startX: event.clientX,
						startY: event.clientY,
						moved: false,
					};
					this.page.style.cursor = 'grabbing';
					this.page.stylePivot();
					this.page.capture(event);
					event.preventDefault();
					return;
				}
				this.page.beginOrbit(event);
				return;
			}
			const editing = !!(this.page.sketch && this.page.sketching);
			const hit = editing && point ? this.page.hitPoint(event) : null;
			if (hit && point) {
				const drawing = tool === 'line' || tool === 'rectangle' || tool === 'circle';
				this.page.controls.enabled = false;
				this.page.gesture = { kind: 'drag', id: hit, start: point, current: point, moved: false, draw: drawing ? tool : '' };
				this.page.capture(event);
				event.preventDefault();
				return;
			}
			const entity = editing ? this.page.hitEntity(event) : null;
			const face = this.page.hitFace(event);
			const solid = this.page.solidHit(event);
			const end = this.page.hitEnd(event, face);
			const featureId = face?.id ? String(face.id).split('.')[0] : '';
			const movable = featureId && (this.page.placements || []).some((item) => item.id === featureId);
			if (editing && entity && tool === 'select') {
				this.page.controls.enabled = false;
				this.page.gesture = { kind: 'pick', entity, origin: point, current: point, ids: this.page.movedBy(entity), moved: false };
				this.page.capture(event);
				event.preventDefault();
				return;
			}
			if (featureId && (!String(face.id).endsWith('.end') || movable)) {
				this.page.controls.enabled = false;
				this.page.gesture = {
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
				this.page.capture(event);
				event.preventDefault();
				return;
			}
			if (face && !face.id.endsWith('.end')) {
				this.page.controls.enabled = false;
				this.page.gesture = { kind: 'face', id: face.id, part: face.part, start: face.start, triangle: face.triangle };
				this.page.capture(event);
				event.preventDefault();
				return;
			}
			if (entity && tool === 'select') {
				this.page.controls.enabled = false;
				this.page.gesture = { kind: 'pick', entity, origin: point, current: point, ids: this.page.movedBy(entity), moved: false };
				this.page.capture(event);
				event.preventDefault();
				return;
			}
			if (!face && !editing) {
				const sketchPoint = point ? this.page.hitPoint(event) : null;
				if (sketchPoint) {
					this.page.controls.enabled = false;
					this.page.gesture = { kind: 'drag', id: sketchPoint, start: point, current: point, moved: false, draw: '' };
					this.page.capture(event);
					event.preventDefault();
					return;
				}
				const sketchEntity = this.page.hitEntity(event);
				if (sketchEntity) {
					this.page.controls.enabled = false;
					this.page.gesture = { kind: 'pick', entity: sketchEntity, origin: point, current: point, ids: this.page.movedBy(sketchEntity), moved: false };
					this.page.capture(event);
					event.preventDefault();
					return;
				}
			}
			if (end) {
				this.page.controls.enabled = false;
				this.page.gesture = { kind: 'pull', face: end.id, startZ: end.z, startY: event.clientY, pixels: end.pixels, triangle: end.triangle, start: face?.start };
				this.page.capture(event);
				event.preventDefault();
				return;
			}
			if (!face) {
				this.page.beginOrbit(event);
				return;
			}
			this.page.controls.enabled = false;
			this.page.gesture = { kind: 'face', id: face.id, part: face.part, start: face.start, triangle: face.triangle };
			this.page.capture(event);
			event.preventDefault();
			return;
		}
		if (!point || !this.page.drawingTool()) return;
		if (tool === 'curve' && this.page.sketchAnchor?.tool !== 'curve' && this.page.addCurveHandle(event, point)) return;
		if (!this.page.sketchAnchor && point.snapped === 'grid') {
			const hit = this.page.hitPoint(event);
			if (hit) {
				this.page.controls.enabled = false;
				this.page.gesture = { kind: 'drag', id: hit, start: point, current: point, moved: false, draw: tool };
				this.page.capture(event);
				event.preventDefault();
				return;
			}
			const entity = this.page.hitEntity(event);
			if (entity) {
				this.page.controls.enabled = false;
				this.page.gesture = { kind: 'pick', entity, origin: point, current: point, ids: this.page.movedBy(entity), moved: false, draw: tool };
				this.page.capture(event);
				event.preventDefault();
				return;
			}
		}
		this.page.placeDraw(tool, point);
		event.preventDefault();
	}

	pointerMove(event) {
		if (event.pointerType === 'touch') {
			this.page.noteTouch(event);
			const hold = this.page.touchHold;
			if (hold && event.pointerId === hold.pointerId) {
				const dx = event.clientX - hold.x;
				const dy = event.clientY - hold.y;
				if (dx * dx + dy * dy > 100) this.page.disarmTouchHold();
			}
		}
		if (this.page.gesture?.kind === 'navigate' || (event.pointerType === 'touch' && this.page.touches.size >= 2)) {
			if (this.page.gesture?.kind !== 'navigate') this.page.beginNavigate(event);
			this.page.steerNavigate();
			return;
		}
		this.page.publishPresence(event);
		if (!this.page.gesture && this.page.sketchAnchor) {
			const point = this.page.applySnap(this.page.planePoint(event));
			if (!point) return;
			if (this.page.sketchAnchor.tool === 'center-arc' && this.page.sketchAnchor.end) this.page.sketchAnchor = advanceCenterArc(this.page.sketchAnchor, point);
			this.page.reportCursor(point);
			this.page.hover = point.snapped ? point : null;
			this.page.previewShape(this.page.sketchAnchor, point);
			this.page.emit({ live: draftSize(this.page.sketchAnchor, point) });
			return;
		}
		if (this.page.gesture?.kind === 'orbit') {
			const dx = event.clientX - this.page.gesture.x;
			const dy = event.clientY - this.page.gesture.y;
			this.page.gesture.x = event.clientX;
			this.page.gesture.y = event.clientY;
			this.page.gesture.moved = this.page.gesture.moved || Math.hypot(event.clientX - this.page.gesture.startX, event.clientY - this.page.gesture.startY) > 4;
			if (this.page.gesture.moved && this.page.controls) {
				const height = this.page.clientHeight || 1;
				const speed = this.page.controls.rotateSpeed || 1;
				this.page.controls._rotateLeft((2 * Math.PI * dx * speed) / height);
				this.page.controls._rotateUp((2 * Math.PI * dy * speed) / height);
				this.page.controls.update();
			}
			return;
		}
		if (this.page.gesture?.kind === 'pan') {
			const dx = event.clientX - this.page.gesture.x;
			const dy = event.clientY - this.page.gesture.y;
			this.page.gesture.x = event.clientX;
			this.page.gesture.y = event.clientY;
			this.page.gesture.moved = this.page.gesture.moved || Math.hypot(event.clientX - this.page.gesture.startX, event.clientY - this.page.gesture.startY) > 4;
			if (this.page.gesture.moved && this.page.solidMenu) this.page.closeSolidMenu();
			if (this.page.gesture.moved && this.page.controls) {
				const speed = this.page.controls.panSpeed || 1;
				this.page.controls._pan(dx * speed, dy * speed);
				this.page.controls.update();
			}
			return;
		}
		if (this.page.gesture?.kind === 'press') return;
		if (this.page.gesture?.kind === 'pivot') {
			this.page.dragPivot(this.page.gesture, event);
			return;
		}
		if (this.page.gesture?.kind === 'move') {
			this.page.gesture.snap = event.shiftKey ? 0.1 : 1;
			const axis = this.page.gesture.axis || 'xy';
			if (axis === 'line') {
				const slide = this.page.axisSlide(event, this.page.gesture);
				this.page.gesture.slide = slide;
				this.page.gesture.moved = this.page.gesture.moved || Math.abs(slide) > 0.6;
				if (this.page.gesture.moved) this.page.previewMove(this.page.gesture.id, 0, 0, this.page.gesture);
			} else if (axis === 'xy') {
				const point = this.page.planePoint(event);
				if (!point) return;
				const dx = point.x - this.page.gesture.start.x;
				const dy = point.y - this.page.gesture.start.y;
				this.page.gesture.dx = dx;
				this.page.gesture.dy = dy;
				this.page.gesture.moved = this.page.gesture.moved || Math.hypot(dx, dy) > 0.6;
				if (this.page.gesture.moved) this.page.previewMove(this.page.gesture.id, dx, dy, this.page.gesture);
			} else if (axis === 'z') {
				const dz = -this.page.millimetres(event.clientY - this.page.gesture.startY);
				this.page.gesture.dz = dz;
				this.page.gesture.moved = this.page.gesture.moved || Math.abs(dz) > 0.6;
				if (this.page.gesture.moved) this.page.previewMove(this.page.gesture.id, 0, 0, this.page.gesture);
			} else {
				const angle = (event.clientX - this.page.gesture.startX) * 0.4;
				this.page.gesture.angle = angle;
				this.page.gesture.moved = this.page.gesture.moved || Math.abs(angle) > 0.6;
				if (this.page.gesture.moved) this.page.previewMove(this.page.gesture.id, 0, 0, this.page.gesture);
			}
			return;
		}
		if (this.page.measuring && (!this.page.gesture || this.page.gesture.kind === 'measure')) {
			this.page.trackMeasure(event);
			return;
		}
		const point = this.page.applySnap(this.page.planePoint(event));
		this.page.reportCursor(point);
		if (!this.page.gesture) {
			if (this.page.edgePick) {
				this.page.hoverEdgeAt(event);
				return;
			}
			if (this.page.move) this.page.hoverHandle(event);
			else this.page.style.cursor = this.page.sketch && this.page.sketching && this.page.tool && this.page.tool !== 'select' ? 'crosshair' : '';
			this.page.hover = point?.snapped ? point : null;
			const editing = !!(this.page.sketch && this.page.sketching);
			const entity = editing ? (this.page.hitEntity(event) || '') : '';
			const hit = editing && point ? (this.page.hitPoint(event) || '') : '';
			if (entity !== (this.page.hoverEntity || '') || hit !== (this.page.hoverPoint || '')) {
				this.page.hoverEntity = entity;
				this.page.hoverPoint = hit;
				this.page.draw();
			} else this.page.placeSnapMarker();
			return;
		}
		if (!point) return;
		if (this.page.gesture.kind === 'pick' && this.page.gesture.origin) {
			this.page.gesture.current = point;
			this.page.gesture.moved = this.page.gesture.moved || Math.hypot(point.x - this.page.gesture.origin.x, point.y - this.page.gesture.origin.y) > 0.4;
			if (this.page.gesture.moved && this.page.gesture.ids?.length) this.page.previewShift(this.page.gesture.ids, point.x - this.page.gesture.origin.x, point.y - this.page.gesture.origin.y);
		}
		if (this.page.gesture.kind === 'drag') {
			this.page.gesture.current = point;
			this.page.gesture.moved = this.page.gesture.moved || Math.hypot(point.x - this.page.gesture.start.x, point.y - this.page.gesture.start.y) > 0.4;
			if (this.page.gesture.moved && !this.page.sketch?.points?.find((item) => item.id === this.page.gesture.id)?.fixed) this.page.previewDrag(this.page.gesture.id, point.x, point.y);
		}
		this.page.hover = point.snapped ? point : null;
		this.page.placeSnapMarker();
	}

	pointerUp(event) {
		if (event.pointerType === 'touch') {
			this.page.forgetTouch(event.pointerId);
			this.page.disarmTouchHold();
		}
		if (this.page.gesture?.kind === 'navigate') {
			if (this.page.touches.size >= 2) {
				this.page.reseatNavigate();
				return;
			}
			this.page.gesture = null;
			this.page.lodStamp = '';
			if (this.page.controls) this.page.controls.enabled = true;
			if (!this.page.move) this.page.style.cursor = '';
			return;
		}
		const gesture = this.page.gesture;
		if (gesture?.kind === 'pan' && event.button !== 2) return;
		this.page.gesture = null;
		this.page.lodStamp = '';
		if (this.page.controls) this.page.controls.enabled = true;
		if (!gesture) return;
		if (gesture.kind === 'edge') {
			const dragged = Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) > 5;
			if (dragged) return;
			const taken = edgeTaken(this.page.features, this.page.bodies, gesture.edge.body, gesture.edge.points);
			if (taken) {
				this.page.emit({ status: 'That edge is already picked.' });
				return;
			}
			this.page.emit({ edge: { body: gesture.edge.body, at: gesture.edge.at, along: gesture.edge.along, ...(gesture.edge.part ? { part: gesture.edge.part } : {}) } });
			return;
		}
		if (gesture.kind === 'pan') {
			if (gesture.moved) {
				if (this.page.solidMenu) this.page.closeSolidMenu();
			} else if (this.page.move) {
				this.page.abortMove();
				this.page.emit({ cancelMove: true });
				this.page.solidMenu = null;
				this.page.updateTemplate();
			} else this.page.openSolidMenu(event);
			if (!this.page.move) this.page.style.cursor = '';
			return;
		}
		if (gesture.kind === 'orbit') {
			if (!this.page.move) this.page.style.cursor = this.page.measuring ? 'crosshair' : '';
			if (!gesture.moved && !this.page.move && !this.page.measuring && !this.page.edgePick && (this.page.tool || 'select') === 'select') this.page.noteEmptyClick();
			return;
		}
		if (gesture.kind === 'shift') {
			this.page.emit({ pickPart: { id: this.page.furthestParent(gesture.id), shift: true } });
			return;
		}
		if (gesture.kind === 'drag') {
			if (gesture.draw && !gesture.moved) this.page.placeDraw(gesture.draw, gesture.start);
			else if (!gesture.moved || this.page.sketch?.points?.find((item) => item.id === gesture.id)?.fixed) this.page.emit({ select: { point: gesture.id } });
			else this.page.emit({ drag: { point: gesture.id, x: round(gesture.current.x), y: round(gesture.current.y) } });
			return;
		}
		if (gesture.kind === 'pick') {
			if (gesture.moved && gesture.ids?.length && gesture.origin && gesture.current) {
				const dx = gesture.current.x - gesture.origin.x;
				const dy = gesture.current.y - gesture.origin.y;
				const points = gesture.ids.map((id) => {
					const item = this.page.sketch?.points?.find((point) => point.id === id);
					return item ? { id, x: round(item.x + dx), y: round(item.y + dy) } : null;
				}).filter(Boolean);
				if (points.length) this.page.emit({ shift: { points } });
			} else if (gesture.draw && gesture.origin) this.page.placeDraw(gesture.draw, gesture.origin);
			else this.page.emit({ select: { entity: gesture.entity } });
			return;
		}
		if (gesture.kind === 'pull') {
			const distance = round(gesture.startZ + (event.clientY - gesture.startY) / gesture.pixels);
			if (Math.abs(distance - gesture.startZ) < 0.3) {
				this.page.emit({ pick: { face: gesture.face, start: gesture.start, triangle: gesture.triangle } });
				return;
			}
			this.page.emit({ pull: { face: gesture.face, distance: Math.max(0.4, distance) } });
			return;
		}
		if (gesture.kind === 'face' || gesture.kind === 'press') {
			const face = String(gesture.face || gesture.id || '');
			const part = gesture.part || this.page.furthestParent(face.split('.')[0]);
			this.page.emit({ pick: { face, part, start: gesture.start, triangle: gesture.triangle } });
			return;
		}
		if (gesture.kind === 'measure') {
			const point = this.page.measureSnap(event);
			if (!point) return;
			const picked: { x: number; y: number; z: number; kind: string; snap: string; normal?: unknown; face?: unknown } = { x: point.x, y: point.y, z: point.z, kind: point.kind, snap: point.snap };
			if (point.normal) picked.normal = point.normal;
			if (point.face) picked.face = point.face;
			this.page.emit({ measure: picked });
			return;
		}
		if (gesture.kind === 'pivot') {
			if (gesture.moved && gesture.offset) this.page.emit({ pivot: { id: gesture.pivotId, x: gesture.offset.x, y: gesture.offset.y, z: gesture.offset.z } });
			return;
		}
		if (gesture.kind === 'move') {
			const finish = () => { if (gesture.once) this.page.emit({ endMove: true }); };
			if (!gesture.moved) {
				this.page.pivotHover = '';
				this.page.style.cursor = '';
				this.page.stylePivot();
				finish();
				return;
			}
			gesture.snap = event.shiftKey ? 0.1 : 1;
			const axis = gesture.axis || 'xy';
			if (axis === 'line') gesture.slide = this.page.axisSlide(event, gesture);
			const point = axis === 'xy' ? (this.page.planePoint(event) || gesture.start) : gesture.start;
			const pose = this.page.posedMove(gesture, point.x - gesture.start.x, point.y - gesture.start.y);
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
			this.page.hideReadout();
			this.page.pivotHover = '';
			this.page.style.cursor = '';
			this.page.stylePivot();
			if (axis === 'line') this.page.emit({ move: { ...landed, axis: 'line', x: pose.landed.x, y: pose.landed.y, z: pose.landed.z } });
			else if (axis === 'z') this.page.emit({ move: { ...landed, axis: 'z', value: pose.landed.z } });
			else if (axis === 'rx' || axis === 'rz') this.page.emit({ move: { ...landed, axis, value: axis === 'rx' ? pose.landed.rx : pose.landed.rz, pivot: pose.pivot } });
			else this.page.emit({ move: { ...landed, axis: 'xy', x: pose.landed.x, y: pose.landed.y } });
			finish();
		}
	}

	cancelGesture() {
		this.page.disarmTouchHold();
		this.page.touches?.clear();
		this.page.gesture = null;
		this.page.preview = null;
		if (this.page.controls) this.page.controls.enabled = true;
		if (!this.page.move) this.page.style.cursor = '';
		this.page.draw();
	}

	abortMove() {
		const moving = this.page.gesture?.kind === 'move';
		this.page.gesture = null;
		this.page.hideReadout();
		if (this.page.controls) this.page.controls.enabled = true;
		if (moving) this.page.applyPlacements();
		this.page.draw();
	}

	emit(detail) {
		this.page.dispatchEvent(new CustomEvent('sketch', { detail, bubbles: true, composed: true }));
	}

	reportCursor(point) {
		const sketching = !!(this.page.sketch && this.page.sketching);
		const fixed = (value) => formatMeasure(value);
		const text = point ? `${sketching ? `${this.page.sketch.name || this.page.sketch.id}  ` : ''}X ${fixed(point.x)}  Y ${fixed(point.y)} mm${snapLabel(point)}` : '';
		if (text === this.page.cursorText) return;
		this.page.cursorText = text;
		this.page.dispatchEvent(new CustomEvent('cursor', { detail: { text }, bubbles: true, composed: true }));
	}

	publishPresence(event) {
		if (!event) {
			if (this.page.presenceKey === '') return;
			this.page.presenceKey = '';
			this.page.dispatchEvent(new CustomEvent('presence', { detail: { cursor: null }, bubbles: true, composed: true }));
			return;
		}
		const point = this.page.modelPoint(event);
		if (!point) return;
		const cursor = {
			x: Math.round(point.x * 10) / 10,
			y: Math.round(point.y * 10) / 10,
			z: Math.round(point.z * 10) / 10,
		};
		const key = `${cursor.x},${cursor.y},${cursor.z}`;
		if (key === this.page.presenceKey) return;
		this.page.presenceKey = key;
		this.page.dispatchEvent(new CustomEvent('presence', { detail: { cursor }, bubbles: true, composed: true }));
	}

	modelPoint(event) {
		if (!this.page.camera) return null;
		const frame = (this.page.tool && this.page.tool !== 'select') || (this.page.sketching && !this.page.move) ? this.page.sketchFrame() : null;
		if (frame) return this.page.rayOnPlane(event, frame.origin, frame.normal);
		const canvas = this.page.shadowRoot?.querySelector('canvas.gl');
		if (!canvas) return null;
		const rect = canvas.getBoundingClientRect();
		if (!rect.width || !rect.height) return null;
		const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
		const raycaster = this.page.raycaster || new THREE.Raycaster();
		this.page.raycaster = raycaster;
		raycaster.setFromCamera(ndc, this.page.camera);
		const hit = new THREE.Vector3();
		const cadZ = this.page.dragPlaneZ();
		const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -cadZ);
		if (!raycaster.ray.intersectPlane(plane, hit)) return null;
		return { x: hit.x, y: -hit.z, z: cadZ };
	}
}

/** Blur the focused field so a cancelled canvas press still saves the edit. */
function releaseFocus() {
	let active = document.activeElement;
	while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;

	if (active instanceof HTMLElement && active !== document.body) active.blur();
}

if (!customElements.get('cad-view-pointer')) customElements.define('cad-view-pointer', CadViewPointer);
