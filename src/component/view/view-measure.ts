import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import * as THREE from 'three';
import { axisSnap, describeMeasure } from '@/kernel/measure';
import { sceneColors } from '@/library/theme';
import { disposeObject } from './view-scene';
import { closestOnPolyline, polylineDistance, straightenOnChain } from './view-pick-lib';

/**
 * @view @component CadViewMeasure
 *
 * Measure picks and the measure overlay.
 */
export class CadViewMeasure extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewMeasure');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	trackMeasure(event) {
		const pick = this.page.measureSnap(event);
		this.page.measureHover = pick;
		this.page.style.cursor = pick ? 'crosshair' : '';
		this.page.refreshMeasureHover();
		const held = this.page.measure || [];
		let text = '';
		if (pick && held.length === 1) text = describeMeasure(held[0], pick).text;
		else if (pick && !held.length) text = pick.kind === 'face' ? 'Face' : pick.snap === 'vertex' ? 'Vertex' : pick.snap === 'mid' ? 'Midpoint' : pick.kind === 'edge' ? 'Edge' : 'Point';
		if (text === this.page.measureLive) return;
		this.page.measureLive = text;
		this.page.emit({ live: text });
	}

	measureSnap(event) {
		const hit = this.page.solidHit(event);
		if (!hit) return null;
		const edge = this.page.measureEdge(hit, event);
		if (edge) return this.page.alignMeasure(edge);
		const point = this.page.cadOf(hit, this.page.meshPoint(hit));
		const normal = this.page.planarNormal(hit);
		const face = this.page.faceOf(hit);
		if (normal) return { ...point, kind: 'face', snap: 'face', normal, ...(face?.id ? { face: face.id } : {}) };
		return this.page.alignMeasure({ ...point, kind: 'point', snap: 'point', ...(face?.id ? { face: face.id } : {}) });
	}

	alignMeasure(pick) {
		const held = this.page.measure || [];
		if (!pick || held.length !== 1 || pick.kind === 'face' || held[0]?.kind === 'face') return pick;
		const reach = Math.min(1.5, Math.max(0.25, this.page.millimetres(6)));
		const locked = axisSnap(held[0], pick, reach);
		if (!locked?.axis) return pick;
		const snap = locked.axis === 'z' ? 'vertical' : 'horizontal';
		return { ...pick, x: locked.x, y: locked.y, z: locked.z, snap };
	}

	measureEdge(hit, event) {
		const body = this.page.hitBody(hit);
		if (!body?.mesh) return null;
		const local = this.page.meshPoint(hit);
		const reach = Math.min(8, Math.max(1.5, this.page.millimetres(16)));
		let chain = null;
		let nearest = reach;
		for (const item of this.page.chainsFor(body)) {
			const distance = polylineDistance(item.points, local);
			if (distance < nearest) {
				nearest = distance;
				chain = item;
			}
		}
		if (!chain?.points?.length) return null;
		const spot = closestOnPolyline(chain.points, local);
		const cursor = this.page.local(event);
		let at = straightenOnChain(chain.points, spot.at, chain.straight);
		let snap = 'edge';
		let pixels = 18;
		const consider = (candidate, kind) => {
			if (!candidate) return;
			const place = this.page.cadOf(hit, { x: candidate[0], y: candidate[1], z: candidate[2] });
			const screen = this.page.projectLocal(place.x, place.y, place.z);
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
		const picked = this.page.cadOf(hit, { x: at[0], y: at[1], z: at[2] });
		const edge = chain.points.map((point) => this.page.cadOf(hit, { x: point[0], y: point[1], z: point[2] }));
		return { ...picked, kind: 'edge', snap, edge };
	}

	drawMeasure() {
		const points = this.page.measure || [];
		if (!this.page.group || !points.length) return;
		for (let index = 1; index < points.length; index++) this.page.addMeasureSegment(points[index - 1], points[index], 'measure', sceneColors().accent);
		for (const point of points) this.page.addMeasureCross(point, 'measure', sceneColors().accent);
	}

	refreshMeasureHover() {
		if (!this.page.group) return;
		const gone = this.page.group.children.filter((child) => child.userData?.kind === 'measure-hover');
		for (const child of gone) {
			this.page.group.remove(child);
			disposeObject(child);
		}
		const hover = this.page.measuring ? this.page.measureHover : null;
		if (!hover) return;
		this.page.addMeasureCross(hover, 'measure-hover', sceneColors().hover);
		const held = this.page.measure || [];
		if (held.length === 1) {
			const reading = describeMeasure(held[0], hover);
			this.page.addMeasureSegment(reading.from, reading.to, 'measure-hover', sceneColors().hover);
		}
		if (hover.edge?.length > 1) this.page.addMeasurePolyline(hover.edge, 'measure-hover', sceneColors().hover);
	}

	addMeasureCross(point, kind, color) {
		if (!this.page.group || !point) return;
		const arm = this.page.millimetres(5);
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
		this.page.group.add(mark);
	}

	addMeasureSegment(from, to, kind, color) {
		if (!this.page.group || !from || !to) return;
		if (Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z) < 0.05) return;
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute('position', new THREE.Float32BufferAttribute([from.x, from.y, from.z, to.x, to.y, to.z], 3));
		const line = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color, depthTest: false }));
		line.userData.kind = kind;
		line.renderOrder = 4;
		this.page.group.add(line);
	}

	addMeasurePolyline(points, kind, color) {
		if (!this.page.group || !points || points.length < 2) return;
		const flat = [];
		for (const point of points) flat.push(point.x, point.y, point.z);
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute('position', new THREE.Float32BufferAttribute(flat, 3));
		const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color, depthTest: false }));
		line.userData.kind = kind;
		line.renderOrder = 3;
		this.page.group.add(line);
	}
}

if (!customElements.get('cad-view-measure')) customElements.define('cad-view-measure', CadViewMeasure);
