import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import * as THREE from 'three';
import { isMovableSolid, parentChain } from '@/library/localShape';
import { applyPlacement } from '@/library/placement';
import { carryPlacement, placementMatrix } from '@/kernel/placementMath';
import { boundsCenter, settledPose, worldPivot } from '@/kernel/compoundMove';
import { boundsAt, compose, snapMove, unrotate } from './moveSnap';
import { selectChoices } from '../common/context-menu';
import { sceneColors } from '@/library/theme';
import { disposeObject, meshGeometry, outlineGeometry, round, scratchMatrix, snapTo } from './view-scene';
import { meshKey } from './view-draw-lib';
import { segmentDistance } from './view-sketch-lib';

/**
 * @view @component CadViewMove
 *
 * Move handles, pivots, and the solid menu.
 */
export class CadViewMove extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewMove');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	showMoveReadout(gesture, placed, landed) {
		const label = this.page.shadowRoot?.querySelector('.readout');
		if (!(label instanceof HTMLElement) || !landed) return;
		const origin = gesture.origin || { x: placed?.x || 0, y: placed?.y || 0, z: placed?.z || 0, rx: placed?.rx || 0, rz: placed?.rz || 0 };
		const text = moveReadout(this.page.partName(gesture.id), landed, origin, gesture.axis || 'xy');
		if (text !== gesture.readout) {
			gesture.readout = text;
			this.page.emit({ dragging: text });
		}
		label.hidden = false;
		label.textContent = text;
		const holder = this.page.group?.children.find((child) => child.userData?.kind === 'placer');
		const spin = holder?.children.find((child) => child.userData?.kind === 'placer-spin');
		const target = spin || holder;
		if (!target || !this.page.camera) return;
		target.updateWorldMatrix(true, true);
		const box = new THREE.Box3().setFromObject(target);
		const point = box.isEmpty() ? target.getWorldPosition(new THREE.Vector3()) : box.getCenter(new THREE.Vector3());
		point.y += box.isEmpty() ? 0 : (box.max.y - box.min.y) / 2;
		point.project(this.page.camera);
		if (point.z > 1) {
			label.hidden = true;
			return;
		}
		const canvas = this.page.shadowRoot.querySelector('canvas.gl');
		const width = canvas?.clientWidth || 1;
		const height = canvas?.clientHeight || 1;
		label.style.left = `${(point.x * 0.5 + 0.5) * width}px`;
		label.style.top = `${(-point.y * 0.5 + 0.5) * height}px`;
	}

	hideReadout() {
		const label = this.page.shadowRoot?.querySelector('.readout');
		if (label instanceof HTMLElement) label.hidden = true;
		if (this.page.gesture) this.page.gesture.readout = '';
	}

	partName(id) {
		const feature = (this.page.features || []).find((item) => item.id === id);
		if (feature?.name) return feature.name;
		const body = (this.page.bodies || []).find((item) => item.id === id);
		return body?.name || id || 'Part';
	}

	solidMenuItems() {
		const menu = this.page.solidMenu;
		if (!menu) return [];
		const selects = selectChoices(menu.chain || []);
		const move = this.page.moveItem();
		const none = { id: 'none', label: 'Select none', disabled: !(this.page.picked || []).length && !this.page.face };
		if (!menu.id) {
			return [
				none,
				...(move ? [move] : []),
				{ id: 'paste', label: 'Paste', hint: 'Ctrl+V', disabled: !this.page.clip || !!this.page.assembly },
				{ id: 'undo', label: 'Undo', hint: 'Ctrl+Z' },
				{ id: 'redo', label: 'Redo', hint: 'Ctrl+Y' },
			];
		}
		if (this.page.assembly) {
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
			{ id: 'save-part', label: 'Save as part' },
			{ id: 'hide', label: 'Hide', hint: 'Ctrl+H' },
			...compound,
			{ id: 'delete', label: 'Delete', hint: 'Del' },
		];
	}

	moveItem() {
		const picked = this.page.picked || [];
		const id = picked[picked.length - 1] || '';
		if (!id) return null;
		const feature = (this.page.features || []).find((item) => item.id === id);
		const body = (this.page.bodies || []).find((item) => item.id === id);
		const movable = !!body || (!!feature && (isMovableSolid(feature.type) || feature.type === 'merge' || feature.type === 'sketch'));
		return movable ? { id: 'move', label: 'Move' } : null;
	}

	furthestParent(id) {
		if (!id) return '';
		const chain = parentChain(this.page.features || [], this.page.bodies || [], id);
		return chain[chain.length - 1]?.id || id;
	}

	openSolidMenu(event) {
		event.preventDefault();
		event.stopPropagation();
		if (this.page.move || this.page.gesture?.kind === 'move') {
			this.page.abortMove();
			this.page.emit({ cancelMove: true });
			this.page.solidMenu = null;
			this.page.updateTemplate();
			return;
		}
		const face = this.page.hitFace(event);
		const id = face?.id ? String(face.id).split('.')[0] : '';
		const picked = this.page.picked || [];
		const count = id && picked.includes(id) ? picked.length : (id ? 1 : picked.length);
		const chain = id ? parentChain(this.page.features || [], this.page.bodies || [], id) : [];
		this.page.solidMenu = { x: event.clientX, y: event.clientY, id, count, chain };
		this.page.updateTemplate();
	}

	closeSolidMenu() {
		this.page.solidMenu = null;
		this.page.updateTemplate();
	}

	pickSolidMenu(action) {
		const menu = this.page.solidMenu;
		this.page.solidMenu = null;
		this.page.updateTemplate();
		if (!menu) return;
		if (action === 'none') this.page.emit({ clearSelection: true });
		if (action.startsWith('select:')) this.page.emit({ pickPart: { id: action.slice(7) } });
		if (action === 'move') {
			const picked = this.page.picked || [];
			const id = this.page.assembly ? (menu.id || picked[picked.length - 1] || '') : (picked[picked.length - 1] || '');
			if (id) this.page.emit({ movePart: id });
		}
		if (action === 'copy') this.page.emit({ solidMenu: 'copy', id: menu.id });
		if (action === 'save-part') this.page.emit({ solidMenu: 'save', id: menu.id });
		if (action === 'hide') this.page.emit({ solidMenu: 'hide', id: menu.id });
		if (action === 'paste') this.page.emit({ solidMenu: 'paste' });
		if (action === 'undo') this.page.emit({ solidMenu: 'undo' });
		if (action === 'redo') this.page.emit({ solidMenu: 'redo' });
		if (action === 'delete') this.page.emit({ solidMenu: 'delete', id: menu.id });
		if (action === 'merge' || action === 'diff' || action === 'intersect') this.page.emit({ compound: action, id: menu.id || '' });
	}

	placementFor(faceId) {
		if (!faceId) return null;
		const id = String(faceId).split('.')[0];
		return (this.page.placements || []).find((item) => item.id === id) || null;
	}

	syncPlacer() {
		if (!this.page.group) return;
		const placer = this.page.placer;
		const existing = this.page.group.children.find((child) => child.userData?.kind === 'placer');
		if (!placer?.mesh?.positions?.length) {
			if (existing) {
				this.page.group.remove(existing);
				disposeObject(existing);
			}
			this.page.clearPlacerMates();
			this.page.placerToken = '';
			return;
		}
		const company = placer.company || [];
		const token = `${placer.id}:${placer.local ? 'local' : 'body'}:${meshKey(placer.mesh)}:${company.map((item) => `${item.id}:${item.mesh ? meshKey(item.mesh) : ''}`).join(',')}`;
		if (existing && token === this.page.placerToken) {
			if (!(this.page.gesture?.kind === 'move' && this.page.gesture.moved)) this.page.restPlacer();
			return;
		}
		if (existing) {
			this.page.group.remove(existing);
			disposeObject(existing);
		}
		this.page.clearPlacerMates();
		this.page.placerToken = token;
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
			this.page.group.add(holder);
			this.page.applyClip();
			this.page.restPlacer();
			return;
		}
		const previewing = !!(this.page.poseRest?.mesh && placer.local);
		if (!previewing && !this.page.addShownPlacer(spin, placer.id, 'placer')) {
			const geometry = meshGeometry(placer.mesh);
			const solid = new THREE.Mesh(geometry, placerSkin());
			solid.userData.kind = 'placer';
			const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 20), new THREE.LineBasicMaterial({ color: 0xf6d7a8 }));
			edges.userData.kind = 'placer';
			spin.add(solid);
			spin.add(edges);
		}
		holder.add(spin);
		this.page.group.add(holder);
		for (const mate of company) {
			if (!mate.mesh?.positions?.length) continue;
			const mateHolder = new THREE.Group();
			mateHolder.userData = { kind: 'placer-mate', id: mate.id };
			if (!this.page.addShownPlacer(mateHolder, mate.id, 'placer')) {
				const piece = placerPiece(mate.mesh);
				while (piece.children.length) mateHolder.add(piece.children[0]);
			}
			this.page.group.add(mateHolder);
		}
		this.page.applyClip();
		this.page.restPlacer();
	}

	/** Draw a move preview from the solids already on screen. Returns false when those solids are missing. */
	addShownPlacer(holder, id, kind) {
		const pieces = (this.page.bodies || []).filter((body) => body.id === id || String(body.id || '').startsWith(`${id}:`));

		if (!pieces.length || pieces.some((body) => !this.page.solidGeometry(body.id))) return false;
		const nested = pieces.some((body) => body.id !== id);
		const placed = nested ? (this.page.placements || []).find((item) => item.id === id) : null;

		if (nested && !placed) return false;
		const rest = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
		for (const body of pieces) {
			const geometry = this.page.solidGeometry(body.id);
			const solid = new THREE.Mesh(geometry, placerSkin());
			solid.userData = { kind, borrow: true };
			solid.raycast = () => undefined;
			const edges = new THREE.LineSegments(outlineGeometry(geometry), new THREE.LineBasicMaterial({ color: 0xf6d7a8 }));
			edges.userData = { kind, borrow: true };
			if (!nested) {
				holder.add(solid);
				holder.add(edges);
				continue;
			}
			const part = new THREE.Group();
			applyPlacement(part, carryPlacement(placed, rest, body.placement));
			part.add(solid);
			part.add(edges);
			holder.add(part);
		}

		return true;
	}

	clearPlacerMates() {
		if (!this.page.group) return;
		for (const child of [...this.page.group.children]) {
			if (child.userData?.kind !== 'placer-mate') continue;
			this.page.group.remove(child);
			disposeObject(child);
		}
	}

	restPlacer() {
		const placed = (this.page.placements || []).find((item) => item.id === this.page.placer?.id);
		if (!placed) return;
		if (this.page.placer?.local) {
			const turn = this.page.placer.spin || {};
			this.page.applyMovePose({
				body: { x: placed.anchorX || 0, y: placed.anchorY || 0, z: placed.anchorZ || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 },
				spin: this.page.spinAt(placed, { x: placed.x || 0, y: placed.y || 0, z: placed.z || 0, rx: turn.rx || 0, ry: turn.ry || 0, rz: turn.rz || 0 }),
			});
		} else {
			this.page.applyMovePose({
				body: { x: placed.x || 0, y: placed.y || 0, z: placed.z || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 },
				spin: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
			});
		}
		this.page.placeCompany((id) => this.page.restPose(id));
	}

	restPose(id) {
		const placed = (this.page.placements || []).find((item) => item.id === id);
		if (!placed) return null;
		return { x: placed.x || 0, y: placed.y || 0, z: placed.z || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 };
	}

	spinAt(placed, pose) {
		const pivot = this.page.placer?.pivot || {};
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
		const holder = this.page.group?.children.find((child) => child.userData?.kind === 'placer');
		const spin = holder?.children.find((child) => child.userData?.kind === 'placer-spin');
		if (!holder || !spin || !pose) return;
		applyPlacement(holder, pose.body);
		applyPlacement(spin, pose.spin);
	}

	previewMove(featureId, dx, dy, gesture) {
		const pose = this.page.posedMove(gesture, dx, dy);
		if (!pose) return;
		const { placed, local, landed } = pose;
		this.page.showMoveReadout(gesture, placed, landed);
		this.page.syncPivot();
		if (local) {
			this.page.applyMovePose({
				body: { x: placed.anchorX || 0, y: placed.anchorY || 0, z: placed.anchorZ || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 },
				spin: this.page.spinAt(placed, landed),
			});
		} else {
			this.page.applyMovePose({
				body: { x: landed.x, y: landed.y, z: landed.z, rx: landed.rx, ry: landed.ry, rz: landed.rz },
				spin: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
			});
		}
		const before = { x: placed.x || 0, y: placed.y || 0, z: placed.z || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 };
		const after = { x: landed.x, y: landed.y, z: landed.z, rx: landed.rx, ry: landed.ry, rz: landed.rz };
		this.page.placeCompany((id) => {
			const rest = this.page.restPose(id);
			return rest && !local ? carryPlacement(before, after, rest) : rest;
		});
		this.page.fitGrid();
		if (local && this.page.poseRest?.mesh) this.page.revision += 1;
	}

	posedMove(gesture, dx, dy) {
		const placed = (this.page.placements || []).find((item) => item.id === gesture?.id);
		if (!placed) return null;
		const axis = gesture.axis || 'xy';
		const step = gesture.snap || 1;
		const local = this.page.placer ? !!this.page.placer.local : !!placed.local;
		const spin = this.page.placer?.spin || {};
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
		const snap = axis === 'rx' || axis === 'rz' ? { dx: 0, dy: 0, dz: 0, note: '' } : this.page.alignMove(placed, grid, axis);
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
		const pivot = axis === 'rx' || axis === 'rz' ? this.page.cadPivot(resting) : null;
		const settled = pivot ? settledPose(resting, requested, pivot) : requested;
		return {
			placed,
			local,
			pivot,
			landed: { x: round(settled.x), y: round(settled.y), z: round(settled.z), rx: round(settled.rx), ry: round(settled.ry), rz: round(settled.rz), note: snap.note || '' },
		};
	}

	restingPose(id) {
		const placed = (this.page.placements || []).find((item) => item.id === id);
		if (!placed) return null;
		const local = this.page.placer ? !!this.page.placer.local : !!placed.local;
		const spin = this.page.placer?.spin || {};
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
		const parameters = this.page.parameters || {};
		return {
			x: Number(parameters[`${id}.px`]) || 0,
			y: Number(parameters[`${id}.py`]) || 0,
			z: Number(parameters[`${id}.pz`]) || 0,
		};
	}

	cadPivot(pose) {
		const center = boundsCenter(this.page.placer?.mesh?.positions);
		if (!center || !pose) return null;
		return worldPivot(center, this.page.pivotNudge(this.page.placer?.id || ''), pose);
	}

	markerAt(pose, offset) {
		const center = boundsCenter(this.page.placer?.mesh?.positions);
		const placed = (this.page.placements || []).find((item) => item.id === this.page.placer?.id);
		if (!center || !pose || !placed) return null;
		const owner = placed.local ? placed.id : placed.bodyId;
		let point = worldPivot(center, offset || this.page.pivotNudge(owner), pose);
		const sketchPivot = this.page.placer?.pivot;
		if (sketchPivot) point = { x: point.x + (sketchPivot.x || 0), y: point.y + (sketchPivot.y || 0), z: point.z + (sketchPivot.z || 0) };
		if (!placed.local) return point;
		const anchor = { x: placed.anchorX || 0, y: placed.anchorY || 0, z: placed.anchorZ || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 };
		return worldPivot({ x: 0, y: 0, z: 0 }, point, anchor);
	}

	hitsPivot(event) {
		let marker = null;
		this.page.group?.traverse((child) => {
			if (!marker && child.userData?.kind === 'pivot') marker = child;
		});
		if (!marker || !this.page.camera) return false;
		const cad = new THREE.Vector3();
		marker.getWorldPosition(cad);
		cad.project(this.page.camera);
		if (cad.z > 1) return false;
		const canvas = this.page.shadowRoot?.querySelector('canvas.gl');
		const rect = canvas?.getBoundingClientRect();
		if (!rect?.width) return false;
		const x = (cad.x * 0.5 + 0.5) * rect.width;
		const y = (-cad.y * 0.5 + 0.5) * rect.height;
		return Math.hypot(event.clientX - rect.left - x, event.clientY - rect.top - y) < 16;
	}

	dragPivot(gesture, event) {
		const point = this.page.planePoint(event) || gesture.start;
		const lifting = event.altKey;
		const dz = lifting ? -this.page.millimetres(event.clientY - gesture.startY) : 0;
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
		if (gesture.moved) this.page.syncPivot();
	}

	syncPivot() {
		if (!this.page.group) return;
		let existing = null;
		this.page.group.traverse((child) => {
			if (!existing && child.userData?.kind === 'pivot') existing = child;
		});
		const holder = this.page.group.children.find((child) => child.userData?.kind === 'placer');
		const spin = holder?.children.find((child) => child.userData?.kind === 'placer-spin');
		const center = boundsCenter(this.page.placer?.mesh?.positions);
		const mark = this.page.pivotMark;
		const showing = !!this.page.showPivot && Number.isFinite(mark?.x) && Number.isFinite(mark?.y) && Number.isFinite(mark?.z);
		if (this.page.move && spin && center) {
			const marker = existing || pivotMarker();
			if (marker.parent !== spin) spin.add(marker);
			const nudge = this.page.pivotNudge(this.page.placer?.id || '');
			marker.position.set(center.x + nudge.x, center.y + nudge.y, center.z + nudge.z);
			this.page.stylePivot();
			return;
		}
		if (!showing) {
			if (existing) {
				existing.parent?.remove(existing);
				disposeObject(existing);
			}
			return;
		}
		const marker = existing || pivotMarker();
		if (marker.parent !== this.page.group) this.page.group.add(marker);
		marker.position.set(mark.x, mark.y, mark.z);
		this.page.stylePivot();
	}

	pivotObject() {
		let marker = null;
		this.page.group?.traverse((child) => {
			if (!marker && child.userData?.kind === 'pivot') marker = child;
		});
		return marker;
	}

	handleHit(event) {
		const marker = this.page.pivotObject();
		if (!marker || !this.page.camera) return '';
		marker.updateWorldMatrix(true, true);
		const canvas = this.page.shadowRoot?.querySelector('canvas.gl');
		const rect = canvas?.getBoundingClientRect();
		if (!rect?.width) return '';
		const project = (local) => {
			const point = local.clone();
			marker.localToWorld(point);
			point.project(this.page.camera);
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

	axisAim(axis) {
		const marker = this.page.pivotObject();
		const holder = this.page.group?.children.find((child) => child.userData?.kind === 'placer');
		if (!marker || !holder || !this.page.group) return null;
		marker.updateWorldMatrix(true, true);
		const local = axis === 'x' ? new THREE.Vector3(1, 0, 0) : axis === 'y' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
		const origin = new THREE.Vector3();
		const tip = local.clone();
		marker.localToWorld(origin);
		marker.localToWorld(tip);
		const world = tip.sub(origin);
		if (world.lengthSq() < 1e-8) return null;
		world.normalize();
		const space = this.page.placer?.local ? holder : this.page.group;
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
		if (!this.page.camera || !gesture?.axisDir || !gesture.axisOrigin) return gesture?.slide || 0;
		const canvas = this.page.shadowRoot?.querySelector('canvas.gl');
		const rect = canvas?.getBoundingClientRect();
		if (!rect?.width) return gesture.slide || 0;
		const raycaster = this.page.raycaster || new THREE.Raycaster();
		this.page.raycaster = raycaster;
		const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
		raycaster.setFromCamera(ndc, this.page.camera);
		const origin = new THREE.Vector3(gesture.axisOrigin.x, gesture.axisOrigin.y, gesture.axisOrigin.z);
		const dir = new THREE.Vector3(gesture.axisDir.x, gesture.axisDir.y, gesture.axisDir.z).normalize();
		const view = new THREE.Vector3();
		this.page.camera.getWorldDirection(view);
		const normal = view.sub(dir.clone().multiplyScalar(view.dot(dir)));
		if (normal.lengthSq() < 1e-8) return gesture.slide || 0;
		normal.normalize();
		const hit = new THREE.Vector3();
		if (!raycaster.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(normal, origin), hit)) return gesture.slide || 0;
		return hit.sub(origin).dot(dir);
	}

	hoverHandle(event) {
		const hit = this.page.handleHit(event);
		const next = hit === 'x' || hit === 'y' || hit === 'z' ? hit : '';
		if (next !== (this.page.pivotHover || '')) {
			this.page.pivotHover = next;
			this.page.stylePivot();
		}
		this.page.style.cursor = hit ? 'grab' : '';
	}

	stylePivot() {
		const marker = this.page.pivotObject();
		if (!marker) return;
		const hot = this.page.gesture?.kind === 'move' && this.page.gesture.line ? this.page.gesture.line : (this.page.pivotHover || '');
		for (const child of marker.children) {
			if (child.userData?.kind !== 'pivot-axis') continue;
			const on = child.userData.axis === hot;
			const thick = on ? 2.8 : 1;
			child.scale.set(thick, 1, thick);
			child.material?.color?.set(on ? 0xffffff : 0xd6e6ff);
		}
	}

	alignMove(placed, grid, axis) {
		const mesh = this.page.placer?.mesh;
		if (!mesh?.positions?.length) return { dx: 0, dy: 0, dz: 0, note: '' };
		const local = !!this.page.placer.local;
		const body = local
			? { x: placed.anchorX || 0, y: placed.anchorY || 0, z: placed.anchorZ || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 }
			: grid;
		const spin = local ? this.page.spinAt(placed, grid) : { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
		const moving = boundsAt(mesh.positions, compose(placementMatrix(body), placementMatrix(spin)));
		const axes: Array<'x' | 'y' | 'z'> = axis === 'z' ? ['z'] : ['x', 'y'];
		const reach = Math.min(8, Math.max(1.5, this.page.millimetres(14)));
		return snapMove(moving, this.page.snapTargets(placed.bodyId), axes, reach);
	}

	snapTargets(bodyId) {
		const skip = String(bodyId || '');
		const targets = [];
		for (const body of this.page.bodies || []) {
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
		if (this.page.bodyObjects?.size) {
			let max = 0;
			for (const holder of this.page.bodyObjects.values()) {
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
		const positions = this.page.mesh?.positions || [];
		let max = 0;
		for (let index = 2; index < positions.length; index += 3) if (positions[index] > max) max = positions[index];
		return max;
	}

	planePoint(event, height = undefined) {
		if (!this.page.camera) return null;
		const frame = (this.page.tool && this.page.tool !== 'select') || (this.page.sketching && !this.page.move) ? this.page.sketchFrame() : null;
		if (frame) {
			const hit = this.page.rayOnPlane(event, frame.origin, frame.normal);
			if (!hit) return null;
			const dx = hit.x - frame.origin[0];
			const dy = hit.y - frame.origin[1];
			const dz = hit.z - frame.origin[2];
			return {
				x: dx * frame.x[0] + dy * frame.x[1] + dz * frame.x[2],
				y: dx * frame.y[0] + dy * frame.y[1] + dz * frame.y[2],
			};
		}
		const canvas = this.page.shadowRoot.querySelector('canvas.gl');
		const rect = canvas.getBoundingClientRect();
		const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
		const raycaster = this.page.raycaster || new THREE.Raycaster();
		this.page.raycaster = raycaster;
		raycaster.setFromCamera(ndc, this.page.camera);
		const hit = new THREE.Vector3();
		const cadZ = Number.isFinite(height) ? height : this.page.dragPlaneZ();
		const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -cadZ);
		if (!raycaster.ray.intersectPlane(plane, hit)) return null;
		return { x: hit.x, y: -hit.z };
	}

	dragPlaneZ() {
		if (Number.isFinite(this.page.gesture?.planeZ)) return this.page.gesture.planeZ;
		if (this.page.move) return this.page.partPlaneZ(this.page.move);
		return this.page.faceZ() + 0.4;
	}

	partPlaneZ(id) {
		const placed = (this.page.placements || []).find((item) => item.id === id);
		if (!placed) return 0;
		const mesh = this.page.placer?.id === id ? this.page.placer.mesh : null;
		if (mesh?.positions?.length) {
			const body = placed.local
				? { x: placed.anchorX || 0, y: placed.anchorY || 0, z: placed.anchorZ || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 }
				: { x: placed.x || 0, y: placed.y || 0, z: placed.z || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 };
			const spin = placed.local
				? this.page.spinAt(placed, { x: placed.x || 0, y: placed.y || 0, z: placed.z || 0, rx: this.page.placer?.spin?.rx || 0, ry: this.page.placer?.spin?.ry || 0, rz: this.page.placer?.spin?.rz || 0 })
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
}

/** The see-through skin of a move preview. */
function placerSkin() {
	return new THREE.MeshStandardMaterial({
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
	});
}

/** A translucent copy of the solid being placed. */
function placerPiece(mesh) {
	const holder = new THREE.Group();
	const geometry = meshGeometry(mesh);
	const solid = new THREE.Mesh(geometry, placerSkin());
	solid.userData.kind = 'placer';
	solid.raycast = () => undefined;
	const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 20), new THREE.LineBasicMaterial({ color: 0xf6d7a8 }));
	edges.userData.kind = 'placer';
	holder.add(solid);
	holder.add(edges);
	return holder;
}

/** The pivot shown while a solid is moved. */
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

/** The live note for a move or a turn. */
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

if (!customElements.get('cad-view-move')) customElements.define('cad-view-move', CadViewMove);
