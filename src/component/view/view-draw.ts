import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import * as THREE from 'three';
import { applyPlacement } from '@/library/placement';
import { sceneColors } from '@/library/theme';
import { disposeObject, hiddenMatrix, lodGeometry, lodMaterial, meshGeometry, outlineGeometry, releaseGeometry, scratchMatrix, scratchPoint, scratchWorld } from './view-scene';
import { bodyPaint, companyMark, edgeTick, groupIndices, hideInstance, highlightGeometry, highlightMaterial, lodBox, markMesh, meshBounds, meshKey, namedOnMesh, paintKey, paintMesh, placeLodBox, primitiveBox, projectedPixels, projectedSize, samePaint, samePlacement, selectionEdges, selectionIndices, selectionMaterial, selectionShape, solidMaterial, triangleOwner, writeInstance, writePlacement } from './view-draw-lib';

/**
 * @view @component CadViewDraw
 *
 * Solids, ghosts, edges, and level of detail.
 */
export class CadViewDraw extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewDraw');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	drawSolid() {
		this.page.snapMarker = null;
		this.page.bodyObjects = new Map();
		if (!this.page.scene) return;
		if (this.page.group) {
			this.page.scene.remove(this.page.group);
			disposeObject(this.page.group);
			this.page.group = null;
		}
		this.page.group = new THREE.Group();
		this.page.group.rotation.x = -Math.PI / 2;
		this.page.scene.add(this.page.group);
		const bodies = (this.page.bodies || []).filter((body) => body.mesh?.positions?.length);
		if (bodies.length) {
			this.page.solid = null;
			this.page.edges = null;
			const groups = new Map();
			for (const body of bodies) {
				const key = `${meshKey(body.mesh)}:${paintKey(body)}`;
				const list = groups.get(key) || [];
				list.push(body);
				groups.set(key, list);
			}
			for (const list of groups.values()) {
				if (list.length > 1) this.page.addInstances(list);
				else this.page.addBody(list[0]);
			}
			return;
		}
		if (!this.page.mesh?.positions?.length) return;
		const geometry = meshGeometry(this.page.mesh);
		const solid = new THREE.Mesh(geometry, solidMaterial(false));
		const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 20), new THREE.LineBasicMaterial({ color: sceneColors().accent }));
		const box = lodBox(this.page.mesh);
		solid.userData.kind = 'solid';
		solid.userData.solidRoot = true;
		solid.userData.edges = edges;
		solid.userData.lod = box;
		edges.userData.solidRoot = true;
		box.userData.solidRoot = true;
		this.page.solid = solid;
		this.page.edges = edges;
		this.page.group.add(solid);
		this.page.group.add(edges);
		this.page.group.add(box);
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
			this.page.bodyObjects.set(body.id, { isInstance: true, mesh: solid, index, userData: { id: body.id, mesh: body.mesh, placement: body.placement } });
		});
		solid.userData = { kind: 'solid', solidRoot: true, bodies, full, boxes, boxLocal, lod };
		solid.frustumCulled = false;
		solid.instanceMatrix.needsUpdate = true;
		lod.instanceMatrix.needsUpdate = true;
		this.page.group.add(solid);
		this.page.group.add(lod);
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
		this.page.group.add(holder);
		this.page.bodyObjects.set(body.id, holder);
	}

	applyPlacements() {
		if (!this.page.bodyObjects?.size) return;
		const byBody = new Map();
		for (const placed of this.page.placements || []) {
			if (!placed.bodyId || byBody.has(placed.bodyId)) continue;
			byBody.set(placed.bodyId, placed);
		}
		for (const [id, holder] of this.page.bodyObjects) {
			const placed = byBody.get(id);
			const body = (this.page.bodies || []).find((item) => item.id === id);
			if (!body) continue;
			const previewing = this.page.placeGhost && (id === this.page.placeGhost || String(id).startsWith(`${this.page.placeGhost}:`));
			const pose = previewing ? (body.placement || this.page.placeRest) : (placed && !placed.local ? placed : body.placement || holder.userData?.placement);
			if (!pose) continue;
			if (holder.isInstance) writeInstance(holder, pose);
			else applyPlacement(holder, pose);
		}
		this.page.fitGrid();
	}

	drawPick() {
		const picked = this.page.picked || [];
		const bodies = (this.page.bodies || []).map((body) => `${body.id}:${meshKey(body.mesh)}`).join('|');
		const key = `${picked.join(',')}|${this.page.face || ''}|${this.page.faceStart ?? ''}|${this.page.faceTriangle ?? ''}|${this.page.mesh ? meshKey(this.page.mesh) : ''}|${bodies}`;
		if ((picked.length || this.page.face) && key === this.page.pickKey && this.page.heldPick()) return;
		this.page.pickKey = key;
		this.page.clearHighlights();
		if (!this.page.group) return;
		if (this.page.bodyObjects?.size) {
			this.page.markPicked();
			if (this.page.face) this.page.markFace();
			return;
		}
		if (picked.length && this.page.mesh) {
			const indices = selectionIndices(this.page.mesh, picked, false, this.page.primitiveBoxes({ features: (this.page.features || []).map((feature) => feature.id) }));
			if (indices) {
				this.page.group.add(markMesh(this.page.mesh, indices, selectionMaterial()));
				this.page.group.add(selectionEdges(this.page.mesh, indices));
			}
		}
		if (!this.page.face || !this.page.mesh?.groups?.length) return;
		const highlight = highlightGeometry(this.page.mesh, this.page.face, this.page.faceStart, this.page.faceTriangle);
		if (!highlight) return;
		const mark = new THREE.Mesh(highlight, highlightMaterial());
		mark.userData.kind = 'highlight';
		this.page.group.add(mark);
	}

	markPicked() {
		const wanted = new Set(this.page.picked || []);
		if (!wanted.size) return;
		for (const body of this.page.bodies || []) {
			if (!body.mesh?.indices?.length) continue;
			const features = body.features || [];
			const merged = (this.page.features || []).some((feature) => feature.type === 'merge' && features.includes(feature.id));
			const owned = [...wanted].some((id) => body.id === id || body.id.startsWith(`${id}:`));
			const whole = owned || (features.length > 0 && features.every((id) => wanted.has(id)));
			const chosen = whole ? features : features.filter((id) => wanted.has(id));
			if (!whole && !chosen.length) continue;
			const shown = whole ? this.page.solidGeometry(body.id) : null;
			if (shown) {
				const fill = new THREE.Mesh(shown, selectionMaterial());
				fill.userData = { kind: 'highlight', borrow: true };
				const lines = new THREE.LineSegments(outlineGeometry(shown), new THREE.LineBasicMaterial({
					color: 0xc45c12,
					depthTest: false,
					polygonOffset: true,
					polygonOffsetFactor: -3,
					polygonOffsetUnits: -3,
				}));
				lines.userData = { kind: 'highlight', borrow: true };
				this.page.attachMark(body, fill);
				this.page.attachMark(body, lines);
			} else {
				const indices = selectionIndices(body.mesh, chosen, whole || wanted.has(body.id), this.page.primitiveBoxes(body), merged);
				if (indices) {
					this.page.attachMark(body, markMesh(body.mesh, indices, selectionMaterial()));
					this.page.attachMark(body, selectionEdges(body.mesh, indices));
				}
			}
			if (whole) continue;
			for (const id of chosen) {
				if (namedOnMesh(body.mesh, id)) continue;
				const feature = (this.page.features || []).find((item) => item.id === id);
				const shape = feature ? selectionShape(feature, this.page.parameters || {}) : null;
				if (shape) this.page.attachMark(body, shape);
			}
		}
	}

	markFace() {
		const featureId = String(this.page.face || '').split('.')[0];
		for (const body of this.page.bodies || []) {
			const indices = groupIndices(body.mesh, this.page.face, this.page.faceStart);
			if (!indices) continue;
			const boxes = this.page.mergedBody(body) ? this.page.primitiveBoxes(body) : [];
			if (boxes.length > 1) {
				const owner = triangleOwner(body.mesh, indices, boxes);
				if (owner && owner !== featureId) continue;
			}
			this.page.attachMark(body, markMesh(body.mesh, indices, highlightMaterial()));
		}
	}

	primitiveBoxes(body) {
		const wanted = new Set(body?.features || []);
		const parameters = this.page.parameters || {};
		const boxes = [];
		for (const feature of this.page.features || []) {
			if (wanted.size && !wanted.has(feature.id)) continue;
			const box = primitiveBox(feature, parameters);
			if (box) boxes.push(box);
		}
		return boxes;
	}

	/** The geometry already drawn for this body, or null when the body is not on screen. */
	solidGeometry(bodyId) {
		const holder = this.page.bodyObjects?.get(bodyId);

		if (!holder) return null;

		if (holder.isInstance) return holder.mesh?.geometry || null;

		return holder.children?.find((child) => child.userData?.kind === 'solid')?.geometry || null;
	}

	attachMark(body, mark) {
		const holder = this.page.bodyObjects?.get(body.id);
		if (holder && !holder.isInstance && typeof holder.add === 'function') {
			holder.add(mark);
			return;
		}
		const placed = (this.page.placements || []).find((item) => item.bodyId === body.id);
		const pose = placed && !placed.local ? placed : body.placement;
		applyPlacement(mark, pose);
		this.page.group.add(mark);
	}

	/** True when a selection or face mark is still on the solid or the view. */
	heldPick() {
		if (this.page.group?.children.some((child) => child.userData?.kind === 'highlight')) return true;
		if (!this.page.bodyObjects) return false;
		for (const holder of this.page.bodyObjects.values()) {
			if (typeof holder.add === 'function' && holder.children?.some((child) => child.userData?.kind === 'highlight')) return true;
		}

		return false;
	}

	clearHighlights() {
		this.page.clearKind('highlight');

		if ((this.page.picked || []).length || this.page.face || this.page.placer) return;

		this.page.dropOutlines();
	}

	/** Free cached outlines once nothing on screen is borrowing them. */
	dropOutlines() {
		const seen = new Set();
		for (const body of this.page.bodies || []) {
			const geometry = this.page.solidGeometry(body.id);
			if (!geometry || seen.has(geometry) || !geometry.userData?.outline) continue;
			seen.add(geometry);
			geometry.userData.outline.dispose();
			delete geometry.userData.outline;
		}
	}

	clearKind(kind) {
		const drop = (object) => {
			const gone = (object.children || []).filter((child) => child.userData?.kind === kind);
			for (const child of gone) {
				object.remove(child);
				disposeObject(child);
			}
		};
		if (this.page.group) drop(this.page.group);
		if (!this.page.bodyObjects) return;
		for (const holder of this.page.bodyObjects.values()) {
			if (typeof holder.add === 'function') drop(holder);
		}
	}

	drawEdges() {
		this.page.clearKind('edge');
		if (!this.page.group) return;
		const pickedId = (this.page.picked || [])[(this.page.picked || []).length - 1] || '';
		const feature = (this.page.features || []).find((item) => item.id === pickedId);
		if (feature?.edges?.length) {
			const body = (this.page.bodies || []).find((item) => item.features?.includes(feature.id));
			const marks = new Set(this.page.edgeMarks || []);
			if (body) {
				for (const pick of feature.edges) {
					const marked = marks.has(pick.id);
					this.page.addEdgeLine(body, edgeTick(pick.at, pick.along, marked ? 18 : 6), marked ? sceneColors().accent : sceneColors().sketchActive);
					if (marked) this.page.addEdgeDot(body, pick.at, sceneColors().accent);
				}
			}
		}
		if (this.page.edgePick && this.page.hoverEdge?.points) {
			const body = (this.page.bodies || []).find((item) => item.id === this.page.hoverEdge.body);
			if (body) this.page.addEdgeLine(body, this.page.hoverEdge.points, sceneColors().hover);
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
		this.page.attachMark(body, line);
	}

	addEdgeDot(body, at, color) {
		const dot = new THREE.Mesh(new THREE.SphereGeometry(1.4, 12, 8), new THREE.MeshBasicMaterial({ color, depthTest: false }));
		dot.position.set(at[0], at[1], at[2]);
		dot.userData.kind = 'edge';
		dot.renderOrder = 4;
		this.page.attachMark(body, dot);
	}

	drawGhosts() {
		if (!this.page.group) return;
		const ghosts = this.page.ghosts || [];
		const key = ghosts.map((ghost) => `${ghost.id}:${ghost.selected ? 'pick' : 'show'}:${meshKey(ghost.mesh)}:${ghost.placement?.x || 0},${ghost.placement?.y || 0},${ghost.placement?.z || 0},${ghost.placement?.rx || 0},${ghost.placement?.ry || 0},${ghost.placement?.rz || 0}`).join('|');
		if (key === this.page.ghostKey && this.page.group.children.some((child) => child.userData?.kind === 'ghost')) return;
		this.page.ghostKey = key;
		const stale = this.page.group.children.filter((child) => child.userData?.kind === 'ghost');
		for (const child of stale) {
			this.page.group.remove(child);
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
			this.page.group.add(holder);
		}
	}

	clearOverlay() {
		if (!this.page.group) return;
		const keep = ['placer', 'placer-mate', 'ghost'];
		const remove = [];
		for (const child of this.page.group.children) {
			if (child.userData?.solidRoot || keep.includes(child.userData?.kind)) continue;
			remove.push(child);
		}
		for (const child of remove) {
			this.page.group.remove(child);
			disposeObject(child);
		}
		this.page.snapMarker = null;
	}

	keepSolid() {
		if (!this.page.scene || !this.page.group || !this.page.bodyObjects?.size) return false;
		const bodies = (this.page.bodies || []).filter((body) => body.mesh?.positions?.length);
		const plan = [];
		for (const body of bodies) {
			const holder = this.page.bodyObjects.get(body.id);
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
		for (const [id, holder] of this.page.bodyObjects) {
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
			if (item.geometry) this.page.replaceBody(item.holder, item.body);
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
		if (!this.page.camera || !this.page.group || this.page.gesture?.kind === 'move') return;
		const position = this.page.camera.position;
		const turn = this.page.camera.quaternion;
		const stamp = [position.x, position.y, position.z, turn.x, turn.y, turn.z, this.page.clientHeight || 0].map((value) => Number(value).toFixed(2)).join(',');
		if (stamp === this.page.lodStamp) return;
		this.page.lodStamp = stamp;
		const height = this.page.clientHeight || 1;
		this.page.group.updateMatrixWorld(true);
		for (const child of this.page.group.children) {
			if (child.isInstancedMesh && child.userData?.kind === 'solid') this.page.lodInstances(child, height);
			else if (child.isMesh && child.userData?.kind === 'solid') this.page.lodOne(child, height);
			else if (child.userData?.solidRoot && child.children?.length) this.page.lodHolder(child, height);
		}
	}

	lodHolder(holder, height) {
		const solid = holder.children.find((child) => child.userData?.kind === 'solid');
		const box = holder.children.find((child) => child.userData?.kind === 'lod');
		const edges = holder.children.find((child) => child.isLineSegments);
		if (!solid || !box) return;
		const tiny = projectedSize(solid, this.page.camera, height) < 8;
		solid.visible = !tiny;
		if (edges) edges.visible = !tiny;
		box.visible = tiny;
	}

	lodOne(solid, height) {
		const box = solid.userData?.lod;
		const edges = solid.userData?.edges;
		if (!box) return;
		const tiny = projectedSize(solid, this.page.camera, height) < 8;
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
			const pixels = projectedPixels(scratchPoint, sphere.radius * scratchWorld.getMaxScaleOnAxis(), this.page.camera, height);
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

	syncCompany() {
		if (!this.page.group) return;
		const people = (this.page.company || []).filter((person) => person?.cursor && Number.isFinite(person.cursor.x) && Number.isFinite(person.cursor.y) && Number.isFinite(person.cursor.z));
		const ids = new Set(people.map((person) => person.id));
		for (const child of [...this.page.group.children]) {
			if (child.userData?.kind !== 'company') continue;
			if (ids.has(child.userData.id)) continue;
			this.page.group.remove(child);
			disposeObject(child);
		}
		for (const person of people) {
			const token = `${person.name}:${person.colour}`;
			let mark = this.page.group.children.find((child) => child.userData?.kind === 'company' && child.userData.id === person.id);
			if (!mark || mark.userData.token !== token) {
				if (mark) {
					this.page.group.remove(mark);
					disposeObject(mark);
				}
				mark = companyMark(person);
				mark.userData = { kind: 'company', id: person.id, name: person.name, token };
				this.page.group.add(mark);
			}
			mark.position.set(person.cursor.x, person.cursor.y, person.cursor.z);
		}
	}

	placeCompany(poseFor) {
		if (!this.page.group) return;
		for (const child of this.page.group.children) {
			if (child.userData?.kind !== 'placer-mate') continue;
			const pose = poseFor(child.userData.id);
			if (pose) applyPlacement(child, pose);
		}
	}
}

if (!customElements.get('cad-view-draw')) customElements.define('cad-view-draw', CadViewDraw);
