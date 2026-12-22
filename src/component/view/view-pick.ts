import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import * as THREE from 'three';
import { resolveHitId } from './facePick';
import { curveSamples } from '@/kernel/curve';
import { round } from './view-scene';
import { at, curveFit, segmentDistance } from './view-sketch-lib';
import { chainRevision, closestOnPolyline, creaseChains, polylineDistance, raycastInstances, triangleNormal } from './view-pick-lib';

/**
 * @view @component CadViewPick
 *
 * Ray hits, faces, and edges.
 */
export class CadViewPick extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewPick');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	meshForFace(face) {
		if (!face) return null;
		for (const body of this.page.bodies || []) {
			if ((body.mesh?.groups || []).some((group) => group.id === face)) return body.mesh;
		}
		if ((this.page.mesh?.groups || []).some((group) => group.id === face)) return this.page.mesh;
		return (this.page.bodies || []).find((body) => body.mesh?.indices?.length)?.mesh || this.page.mesh || null;
	}

	prepareRay(event) {
		const canvas = this.page.shadowRoot.querySelector('canvas.gl');
		const rect = canvas.getBoundingClientRect();
		const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
		const raycaster = this.page.raycaster || new THREE.Raycaster();
		this.page.raycaster = raycaster;
		raycaster.setFromCamera(ndc, this.page.camera);
		return raycaster;
	}

	rayOnPlane(event, origin, normal) {
		const raycaster = this.page.prepareRay(event);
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
		const mesh = hit.object.userData?.bodies?.[hit.instanceId]?.mesh || hit.object.parent?.userData?.mesh || this.page.mesh;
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
		if (!this.page.camera) return pixels * 0.2;
		const canvas = this.page.shadowRoot.querySelector('canvas.gl');
		const height = canvas?.clientHeight || 1;
		const span = this.page.camera.isOrthographicCamera
			? (this.page.camera.top - this.page.camera.bottom) / Math.max(this.page.camera.zoom, 1e-6)
			: 2 * this.page.camera.position.distanceTo(this.page.controls?.target || new THREE.Vector3()) * Math.tan((this.page.camera.fov * Math.PI) / 360);
		return pixels * (span / height);
	}

	hoverEdgeAt(event) {
		const edge = this.page.nearestEdge(event);
		const key = edge ? `${edge.body}:${edge.at.join(',')}` : '';
		this.page.style.cursor = edge ? 'crosshair' : '';
		if (key === this.page.hoverEdgeKey) return;
		this.page.hoverEdgeKey = key;
		this.page.hoverEdge = edge;
		this.page.drawEdges();
	}

	nearestEdge(event) {
		const hit = this.page.solidHit(event);
		if (!hit) return null;
		const body = this.page.hitBody(hit);
		if (!body?.mesh) return null;
		const local = this.page.meshPoint(hit);
		const reach = Math.min(8, Math.max(1.5, this.page.millimetres(14)));
		let best = null;
		let bestDistance = reach;
		const ranked = [];
		for (const chain of this.page.chainsFor(body)) {
			const distance = polylineDistance(chain.points, local);
			ranked.push({ chain, distance });
			if (distance < bestDistance) {
				bestDistance = distance;
				best = chain;
			}
		}
		if (!best) return null;
		// The solid under a compound is only a wall away, so a click on the compound's edge hits that solid first. Keep the edge on the round's own solid.
		const owner = this.page.edgeSolid();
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
		const face = this.page.faceOf(hit);
		const part = best.part || (face?.id ? String(face.id).split('.')[0] : '');
		return { body: body.id, at: spot?.at || best.at, along: spot?.along || best.along, points: best.points, ...(part ? { part } : {}) };
	}

	edgeSolid() {
		const feature = (this.page.features || []).find((item) => item.id === this.page.edgeFeature);
		const edge = feature?.edge || '';
		return edge ? String(edge).split('.')[0] : '';
	}

	chainsFor(body) {
		const holder = this.page.bodyObjects?.get(body.id);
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
		if (!this.page.camera) return null;
		const canvas = this.page.shadowRoot.querySelector('canvas.gl');
		if (!canvas) return null;
		const rect = canvas.getBoundingClientRect();
		const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
		const raycaster = this.page.raycaster || new THREE.Raycaster();
		this.page.raycaster = raycaster;
		raycaster.setFromCamera(ndc, this.page.camera);
		const targets = [];
		if (this.page.bodyObjects?.size) {
			const seen = new Set();
			for (const holder of this.page.bodyObjects.values()) {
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
		} else if (this.page.solid) {
			this.page.solid.updateMatrixWorld(true);
			targets.push(this.page.solid);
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
		return this.page.faceOf(this.page.solidHit(event));
	}

	faceOf(hit) {
		if (!hit || hit.faceIndex === undefined) return null;
		const mesh = hit.object.userData?.bodies?.[hit.instanceId]?.mesh || hit.object.parent?.userData?.mesh || this.page.mesh;
		if (!mesh?.groups?.length) return null;
		const group = mesh.groups.find((item) => {
			const start = item.start / 3;
			const end = (item.start + item.count) / 3;
			return hit.faceIndex >= start && hit.faceIndex < end;
		});
		const local = this.page.meshPoint(hit);
		const body = this.page.hitBody(hit);
		const boxes = body ? this.page.primitiveBoxes(body) : [];
		const labeled = group?.id ? String(group.id) : '';
		const id = resolveHitId(labeled, local, boxes, this.page.mergedBody(body));
		const ranged = (mesh.parts || []).find((item) => {
			const start = item.start / 3;
			const end = (item.start + item.count) / 3;
			return hit.faceIndex >= start && hit.faceIndex < end;
		});
		if (!id && !ranged?.id) return null;
		return { id: id || `${ranged.id}.body`, part: ranged?.id || '', start: group?.start, triangle: hit.faceIndex * 3 };
	}

	mergedBody(body) {
		if (!body || body.apart) return false;
		const features = body.features || [];
		return (this.page.features || []).some((feature) => feature.type === 'merge' && features.includes(feature.id));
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
		return (this.page.bodies || []).find((body) => body.id === id) || null;
	}

	hitEnd(event, face) {
		if (!face || !String(face.id).endsWith('.end')) return null;
		const end = (this.page.ends || []).find((item) => item.id === face.id);
		if (!end) return null;
		const hit = this.page.solidHit(event);
		if (!hit?.face || hit.face.normal.z < 0.85) return null;
		const local = this.page.meshPoint(hit);
		const start = this.page.projectLocal(local.x, local.y, local.z);
		const raised = this.page.projectLocal(local.x, local.y, local.z + 1);
		const pixels = raised.y - start.y;
		if (Math.abs(pixels) < 0.2) return null;
		return { id: end.id, z: end.z, pixels, triangle: hit.faceIndex * 3 };
	}

	local(event) {
		const rect = this.page.shadowRoot.querySelector('canvas.gl').getBoundingClientRect();
		return { x: event.clientX - rect.left, y: event.clientY - rect.top };
	}

	hitPoint(event) {
		const sketch = this.page.sketch;
		if (!sketch) return null;
		const cursor = this.page.local(event);
		let best = null;
		let bestDistance = 14;
		for (const point of sketch.points) {
			if (this.page.shapeHidden(sketch, point.id)) continue;
			const screen = this.page.project(point.x, point.y);
			const distance = Math.hypot(screen.x - cursor.x, screen.y - cursor.y);
			if (distance < bestDistance) {
				best = point.id;
				bestDistance = distance;
			}
		}
		return best;
	}

	hitEntity(event) {
		const sketch = this.page.sketch;
		if (!sketch) return null;
		const cursor = this.page.local(event);
		let best = null;
		let bestDistance = 16;
		const take = (id, distance, limit) => {
			if (distance < limit && distance < bestDistance) {
				best = id;
				bestDistance = distance;
			}
		};
		for (const entity of sketch.entities) {
			if (this.page.shapeHidden(sketch, entity.id)) continue;
			if (entity.type === 'line' || entity.type === 'curve') {
				const samples = entity.type === 'curve' ? curveSamples(curveFit(sketch, entity), 16) : [at(sketch, entity.a), at(sketch, entity.b)];
				const limit = entity.type === 'curve' ? 16 : 10;
				for (let index = 1; index < samples.length; index++) {
					const start = this.page.project(samples[index - 1].x, samples[index - 1].y);
					const end = this.page.project(samples[index].x, samples[index].y);
					take(entity.id, segmentDistance(cursor, start, end), limit);
				}
			}
			if (entity.type === 'circle') {
				const center = at(sketch, entity.center);
				const screen = this.page.project(center.x, center.y);
				const edge = this.page.project(center.x + entity.radius, center.y);
				const radius = Math.hypot(edge.x - screen.x, edge.y - screen.y);
				take(entity.id, Math.abs(Math.hypot(cursor.x - screen.x, cursor.y - screen.y) - radius), 10);
			}
		}
		return best;
	}
}

if (!customElements.get('cad-view-pick')) customElements.define('cad-view-pick', CadViewPick);
