import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import * as THREE from 'three';
import { posedSketchFrame } from '@/kernel/sketchPose';
import { arcCrown, arcPath, centerArc, circleHits, onUniformArc, sagittaOf, segmentCircleHits, uniformCircle } from '@/kernel/arcBend';
import { curveSamples } from '@/kernel/curve';
import { editSketch, solveSketch } from '@/kernel/Sketch';
import { joinTangentEnds, tangentJoins } from '@/kernel/sketchSolve';
import type { CadDocument, SketchEdit } from '@/types/model';
import { draggedSizes, isCombo, itemEntities, itemOwning, itemPoints, itemRef, joinedPointIds, layoutSketch, parseItemRef, polygonCorners } from '@/library/sketchItems';
import { sceneColors } from '@/library/theme';
import { round } from './view-scene';
import { advanceCenterArc, arcSamples, at, bendFree, cloneSketch, curveFit, outerPoints, placedFrame } from './view-sketch-lib';

/**
 * @view @component CadViewSketch
 *
 * Sketch drawing, snaps, and drafts.
 */
export class CadViewSketch extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewSketch');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	drawSketch() {
		if (!this.page.group) return;
		for (const sketch of this.page.sketchSheets()) {
			const active = sketch.id === this.page.sketch?.id;
			const drawn = this.page.preview && active ? this.page.preview : sketch;
			this.page.paintSketch(this.page.withDrafts(drawn), active);
		}
	}

	withDrafts(sketch) {
		const drafts = (this.page.drafts || []).filter((draft) => draft.sketch === sketch.id);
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
		return [...(this.page.sheets || [])];
	}

	paintSketch(sketch, active) {
		if (!this.page.group || !sketch?.points) return;
		const selectedPoints = new Set(active ? (this.page.selection?.points || []) : []);
		if (active && this.page.hoverPoint) selectedPoints.add(this.page.hoverPoint);
		const selectedEntities = new Set(active ? (this.page.selection?.entities || []) : []);
		for (const ref of this.page.picked || []) {
			const parsed = parseItemRef(ref);
			if (parsed?.sketch === sketch.id) for (const id of itemEntities(sketch, parsed.item)) selectedEntities.add(id);
		}
		const hover = active ? this.page.hoverEntity : '';
		const place = (u: number, v: number) => {
			const cad = this.page.pointOnSketch(sketch, u, v);
			return [cad.x, cad.y, cad.z];
		};
		const positions = [];
		const selectedPositions = [];
		for (const entity of sketch.entities) {
			if (this.page.shapeHidden(sketch, entity.id)) continue;
			if (entity.type !== 'circle' || entity.id !== 'preview-guide') continue;
			const center = at(sketch, entity.center);
			const ring = [];
			for (let step = 0; step <= 64; step++) {
				const angle = (Math.PI * 2 * step) / 64;
				ring.push(...place(center.x + Math.cos(angle) * entity.radius, center.y + Math.sin(angle) * entity.radius));
			}
			const geometry = new THREE.BufferGeometry();
			geometry.setAttribute('position', new THREE.Float32BufferAttribute(ring, 3));
			this.page.group.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: sceneColors().guide, transparent: true, opacity: 0.45 })));
		}
		for (const entity of sketch.entities) {
			if (this.page.shapeHidden(sketch, entity.id)) continue;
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
			this.page.group.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: active ? sceneColors().sketchActive : sceneColors().sketch })));
		}
		if (selectedPositions.length) {
			const geometry = new THREE.BufferGeometry();
			geometry.setAttribute('position', new THREE.Float32BufferAttribute(selectedPositions, 3));
			this.page.group.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: sceneColors().accent })));
		}
		for (const entity of sketch.entities) {
			if (this.page.shapeHidden(sketch, entity.id)) continue;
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
			this.page.group.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: selected ? sceneColors().accent : (active ? sceneColors().sketchActive : sceneColors().sketch) })));
		}
		for (const point of sketch.points) {
			if (this.page.shapeHidden(sketch, point.id)) continue;
			const handle = active && this.page.tool === 'curve' && itemOwning(sketch, point.id)?.kind === 'curve';
			const marked = selectedPoints.has(point.id) || handle;
			const marker = new THREE.Mesh(
				new THREE.SphereGeometry(marked ? 1.15 : 0.8, 12, 8),
				new THREE.MeshBasicMaterial({ color: marked ? sceneColors().accent : sceneColors().sketchPoint }),
			);
			const cad = this.page.pointOnSketch(sketch, point.x, point.y);
			marker.position.set(cad.x, cad.y, cad.z);
			this.page.group.add(marker);
		}
	}

	sketchLock() {
		if (!this.page.controls) return;
		const active = !!(this.page.sketch && this.page.sketching);
		this.page.controls.enableRotate = !active;
		this.page.classList.toggle('flat', active);
		const key = active ? `${this.page.sketch.id}:${this.page.sketch.plane || 'xy'}` : '';
		if (key && key !== this.page.lockedSketch) {
			this.page.lockedSketch = key;
			const placement = this.page.sketchPlacement(this.page.sketch);
			const turned = !!(placement?.rx || placement?.ry || placement?.rz);
			const face = turned ? '' : this.page.sketch.plane === 'yz' ? 'Right' : this.page.sketch.plane === 'xz' ? 'Front' : this.page.sketch.plane === 'face' ? '' : 'Top';
			const normal = this.page.frameOf(this.page.sketch)?.normal;
			if (face) this.page.showFace(face);
			else if (normal) this.page.showNormal(normal);
		}
		if (!active) this.page.lockedSketch = '';
	}

	showNormal(normal) {
		const target = this.page.controls?.target;
		if (!target || !this.page.camera || !normal) return;
		const length = Math.hypot(normal[0], normal[1], normal[2]) || 1;
		const distance = Math.max(this.page.camera.position.distanceTo(target), 1);
		const view = new THREE.Vector3(normal[0] / length, normal[2] / length, -normal[1] / length);
		if (Math.abs(view.y) > 0.999) view.set(0, Math.sign(view.y), 0.001).normalize();
		const offset = view.multiplyScalar(distance);
		this.page.camera.up.set(0, 1, 0);
		this.page.camera.position.copy(target).add(offset);
		this.page.camera.lookAt(target);
		this.page.controls.update();
	}

	pointOnSketch(sketch, u, v) {
		const frame = this.page.frameOf(sketch);
		if (!frame) return { x: u, y: v, z: 0 };
		return {
			x: frame.origin[0] + frame.x[0] * u + frame.y[0] * v,
			y: frame.origin[1] + frame.x[1] * u + frame.y[1] * v,
			z: frame.origin[2] + frame.x[2] * u + frame.y[2] * v,
		};
	}

	frameOf(sketch) {
		if (!sketch) return null;
		const posed = posedSketchFrame(sketch, this.page.parameters || {});
		const frame = posed || (sketch.plane === 'yz' ? { origin: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], normal: [1, 0, 0] }
			: sketch.plane === 'xz' ? { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], normal: [0, -1, 0] }
				: sketch.plane === 'face' ? sketch.frame || null
					: { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] });
		if (!frame) return frame;
		return placedFrame(frame, this.page.sketchPlacement(sketch));
	}

	sketchPlacement(sketch) {
		return (this.page.bodies || []).find((body) => (body.features || []).includes(sketch.id))?.placement || null;
	}

	movedBy(entityId) {
		const sketch = this.page.sketch;
		const owner = itemOwning(sketch, entityId);
		if (owner) return itemPoints(sketch, owner.id);
		const item = sketch?.entities?.find((entry) => entry.id === entityId);
		if (item?.type === 'curve' && item.points?.length) return item.points;
		if (item && (item.type === 'line' || item.type === 'arc')) return [item.a, item.b];
		return item?.type === 'circle' ? [item.center] : [];
	}

	placeDraw(tool, point) {
		if (tool === 'text') {
			this.page.sketchAnchor = null;
			this.page.preview = null;
			this.page.emit({ live: '' });
			this.page.emit({ text: { x: round(point.x), y: round(point.y), size: 8, letters: 'Text' } });
			return;
		}
		const anchor = this.page.sketchAnchor?.tool === tool ? this.page.sketchAnchor : null;
		if (!anchor) {
			this.page.sketchAnchor = { tool, start: point };
			const live = tool === 'curve'
				? 'Click the end. It snaps to a nearby point or edge. Right-click cancels.'
				: tool === 'arc'
				? 'Click where the arc ends. It snaps to a nearby point or edge. Right-click cancels.'
				: tool === 'center-arc'
					? 'Click the radius. It snaps to a nearby point or edge. Right-click cancels.'
					: 'Click again to finish. It snaps to a nearby point or edge. Right-click cancels.';
			this.page.emit({ live });
			return;
		}
		const start = anchor.start;
		const reach = Math.hypot(point.x - start.x, point.y - start.y);
		if (tool === 'arc' && !anchor.end) {
			if (reach < 0.4) return;
			this.page.sketchAnchor = { ...anchor, end: point };
			this.page.emit({ live: 'Pull the bulge. It snaps to a nearby point or edge. Near the middle a free pointer snaps uniform. Click to place it. Right-click cancels.' });
			this.page.previewShape(this.page.sketchAnchor, point);
			return;
		}
		if (tool === 'center-arc' && !anchor.end) {
			if (reach < 0.4) return;
			this.page.sketchAnchor = { ...anchor, end: point, sweep: 0, angle: Math.atan2(point.y - start.y, point.x - start.x) };
			this.page.emit({ live: 'Click where the arc stops. It snaps to a point or a line the circle meets, or stop anywhere. Right-click cancels.' });
			this.page.previewShape(this.page.sketchAnchor, point);
			return;
		}
		if (tool === 'center-arc') {
			const next = advanceCenterArc(anchor, point);
			const placed = centerArc(next.start, next.end, next.sweep);
			const sagitta = placed ? sagittaOf(placed.start, placed.end, placed.through) : 0;
			const chord = placed ? Math.hypot(placed.end.x - placed.start.x, placed.end.y - placed.start.y) : 0;
			if (!placed || chord < 0.4 || Math.abs(sagitta) < 0.05) {
				this.page.sketchAnchor = next;
				this.page.previewShape(next, point);
				return;
			}
			this.page.sketchAnchor = null;
			this.page.preview = null;
			this.page.emit({ live: '' });
			this.page.emit({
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
			this.page.draw();
			return;
		}
		this.page.sketchAnchor = null;
		this.page.preview = null;
		this.page.emit({ live: '' });
		if (tool === 'line' && reach >= 0.4) this.page.emit({ line: { x1: round(start.x), y1: round(start.y), x2: round(point.x), y2: round(point.y) } });
		if (tool === 'curve' && reach >= 0.4) {
			this.page.emit({ status: 'Click the curve to add a handle, then drag the handle to bend it.' });
			this.page.emit({ curve: { points: [{ x: round(start.x), y: round(start.y) }, { x: round(point.x), y: round(point.y) }] } });
		}
		if (tool === 'rectangle' && Math.abs(point.x - start.x) >= 0.4 && Math.abs(point.y - start.y) >= 0.4) {
			this.page.emit({ rectangle: { x1: round(start.x), y1: round(start.y), x2: round(point.x), y2: round(point.y) } });
		}
		if (tool === 'circle' && reach >= 0.4) this.page.emit({ circle: { x: round(start.x), y: round(start.y), radius: round(reach) } });
		if (tool === 'polygon' && reach >= 0.4) {
			this.page.emit({ polygon: { x: round(start.x), y: round(start.y), radius: round(reach), sides: 6, angle: round((Math.atan2(point.y - start.y, point.x - start.x) * 180) / Math.PI) } });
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
				this.page.emit({ arc });
			}
		}
		this.page.draw();
	}

	addCurveHandle(event, point) {
		const sketch = this.page.sketch;
		if (!sketch) return false;
		const hit = this.page.hitPoint(event);
		if (hit && itemOwning(sketch, hit)?.kind === 'curve') {
			this.page.controls.enabled = false;
			this.page.gesture = { kind: 'drag', id: hit, start: point, current: point, moved: false, draw: '' };
			this.page.capture(event);
			event.preventDefault();
			return true;
		}
		const entityId = this.page.hitEntity(event);
		const entity = sketch.entities?.find((item) => item.id === entityId);
		if (!entity || entity.type !== 'curve') return false;
		const owner = itemOwning(sketch, entity.id);
		if (!owner) return false;
		const spot = this.page.curveSpot(event, entity);
		if (!spot) return false;
		const near = curveFit(sketch, entity).reduce((best, handle) => Math.min(best, Math.hypot(handle.x - spot.x, handle.y - spot.y)), Infinity);
		if (near < 0.35) {
			this.page.emit({ status: 'That spot already has a handle. Drag the handle to bend the curve.' });
			return true;
		}
		this.page.emit({ curvePoint: { item: owner.id, x: round(spot.x), y: round(spot.y) } });
		event.preventDefault();
		return true;
	}

	curveSpot(event, entity) {
		const samples = curveSamples(curveFit(this.page.sketch, entity), 24);
		const cursor = this.page.local(event);
		let best = null;
		let bestDistance = 16;
		for (let index = 0; index < samples.length - 1; index++) {
			const a = this.page.project(samples[index].x, samples[index].y);
			const b = this.page.project(samples[index + 1].x, samples[index + 1].y);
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
		const sketch = cloneSketch(this.page.sketch);
		if (!sketch?.points) return;
		const points = [];
		const drive = new Set<string>();
		for (const id of ids || []) {
			const item = sketch.points.find((point) => point.id === id);
			if (!item || item.fixed) continue;
			points.push({ id, x: item.x + dx, y: item.y + dy });
			const owner = itemOwning(sketch, id);
			if (owner) drive.add(`${sketch.id}:${owner.id}`);
		}
		const solved = points.length ? this.solvedPreview({ sketch: sketch.id, shift: { points } }, [...drive]) : null;
		if (solved) {
			this.page.preview = solved;
			this.page.draw();
			return;
		}
		for (const id of ids || []) {
			const item = sketch.points.find((point) => point.id === id);
			if (!item || item.fixed) continue;
			item.x += dx;
			item.y += dy;
		}
		this.page.preview = sketch;
		this.page.draw();
	}

	previewDrag(id, x, y) {
		const owner = itemOwning(this.page.sketch, id);
		const drive = owner && this.page.sketch ? [`${this.page.sketch.id}:${owner.id}`] : [];
		const solved = this.page.sketch ? this.solvedPreview({ sketch: this.page.sketch.id, drag: { point: id, x, y } }, drive) : null;
		if (solved) {
			this.page.preview = solved;
			this.page.draw();
			return;
		}
		if (itemOwning(this.page.sketch, id)) {
			const sizes: Record<string, number> = {};
			for (const pointId of joinedPointIds(this.page.sketch, id)) {
				const next = draggedSizes(this.page.sketch, this.page.parameters || {}, pointId, x, y);
				if (next) Object.assign(sizes, next);
			}
			if (!Object.keys(sizes).length) return;
			this.page.preview = layoutSketch(this.page.sketch, { ...(this.page.parameters || {}), ...sizes });
			this.page.draw();
			return;
		}
		const sketch = cloneSketch(this.page.sketch);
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
		this.page.preview = sketch;
		this.page.draw();
	}

	/** Solves a drag preview so constrained items follow the item being moved. */
	solvedPreview(edit: SketchEdit, drive: string[]) {
		const document = this.page.document as CadDocument | null;
		if (!document || !this.page.sketch) return null;
		try {
			const joins = tangentJoins(this.page.sketch);
			const next = solveSketch(editSketch(document, edit), drive);
			const sketch = next.features.find((feature) => feature.id === this.page.sketch.id) || null;
			if (sketch?.type === 'sketch') joinTangentEnds(sketch, joins);
			return sketch;
		} catch {
			return null;
		}
	}

	previewShape(anchor, point) {
		if (!this.page.sketch?.points) return;
		const sketch = { ...this.page.sketch, points: [...this.page.sketch.points], entities: [...this.page.sketch.entities] };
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
		this.page.preview = sketch;
		this.page.draw();
	}

	sketchFrame() {
		return this.page.frameOf(this.page.sketch);
	}

	sketchCad(u, v) {
		return this.page.pointOnSketch(this.page.sketch, u, v);
	}

	faceFrame() {
		const mesh = this.page.meshForFace(this.page.face);
		const triangle = this.page.faceTriangle;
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

	drawingTool() {
		return this.page.tool === 'line' || this.page.tool === 'curve' || this.page.tool === 'arc' || this.page.tool === 'center-arc' || this.page.tool === 'circle' || this.page.tool === 'rectangle' || this.page.tool === 'polygon' || this.page.tool === 'text';
	}

	applySnap(point) {
		if (!point || !this.page.drawingTool()) return point;
		if (this.page.tool === 'center-arc' && this.page.sketchAnchor?.tool === 'center-arc' && this.page.sketchAnchor.end) return this.page.centerArcSnap(point);
		const target = this.page.nearestSnap(point);
		if (target) return target;
		return { x: Math.round(point.x), y: Math.round(point.y), snapped: 'grid' };
	}

	nearestSnap(point) {
		if (!this.page.sketch || !this.page.camera) return null;
		const cursor = this.page.project(point.x, point.y);
		const held = new Set();
		if (this.page.gesture?.kind === 'drag' && this.page.gesture.id) held.add(this.page.gesture.id);
		if (this.page.gesture?.kind === 'pick') for (const id of this.page.gesture.ids || []) held.add(id);
		let best = null;
		let bestScore = Infinity;
		const consider = (x, y, kind, reach, bonus) => {
			const screen = this.page.project(x, y);
			const distance = Math.hypot(screen.x - cursor.x, screen.y - cursor.y);
			if (!(distance < reach)) return;
			const score = distance - bonus;
			if (score < bestScore) {
				best = { x, y, snapped: kind };
				bestScore = score;
			}
		};
		consider(0, 0, 'origin', 22, 8);
		for (const item of this.page.sketch.points) {
			if (held.has(item.id)) continue;
			consider(item.x, item.y, 'point', 22, 8);
		}
		for (const entity of this.page.sketch.entities) {
			if (this.page.gesture?.kind === 'pick' && entity.id === this.page.gesture.entity) continue;
			if ([entity.a, entity.b, entity.center, ...(entity.points || [])].some((id) => id && held.has(id))) continue;
			if (entity.type === 'line') {
				const start = at(this.page.sketch, entity.a);
				const end = at(this.page.sketch, entity.b);
				consider((start.x + end.x) / 2, (start.y + end.y) / 2, 'mid', 22, 8);
				const on = this.page.closestOn(cursor, start, end);
				if (on) consider(on.x, on.y, 'edge', 16, 0);
			}
			if (entity.type === 'curve') {
				const samples = curveSamples(curveFit(this.page.sketch, entity), 16);
				for (let index = 0; index < samples.length - 1; index++) {
					const on = this.page.closestOn(cursor, samples[index], samples[index + 1]);
					if (on) consider(on.x, on.y, 'edge', 16, 0);
				}
			}
			if (entity.type === 'arc') {
				const samples = arcSamples(this.page.sketch, entity);
				for (let index = 0; index < samples.length - 1; index++) {
					const on = this.page.closestOn(cursor, samples[index], samples[index + 1]);
					if (on) consider(on.x, on.y, 'edge', 16, 0);
				}
			}
			if (entity.type === 'circle') {
				const center = at(this.page.sketch, entity.center);
				const dx = point.x - center.x;
				const dy = point.y - center.y;
				const length = Math.hypot(dx, dy) || 1;
				consider(center.x + (dx / length) * entity.radius, center.y + (dy / length) * entity.radius, 'edge', 16, 0);
			}
		}
		return best;
	}

	centerArcSnap(point) {
		const anchor = this.page.sketchAnchor;
		const center = anchor.start;
		const radius = Math.hypot(anchor.end.x - center.x, anchor.end.y - center.y);
		const free = this.page.onCircle(center, radius, point, anchor.angle);
		if (!this.page.sketch || !this.page.camera || !(radius > 0.05)) return free;
		const cursor = this.page.project(point.x, point.y);
		const startScreen = this.page.project(anchor.end.x, anchor.end.y);
		const nearStart = (x, y) => {
			const screen = this.page.project(x, y);
			return Math.hypot(screen.x - startScreen.x, screen.y - startScreen.y) < 18;
		};
		let best = null;
		let bestScore = Infinity;
		const consider = (x, y, kind, reach, bonus) => {
			if (nearStart(x, y)) return;
			const screen = this.page.project(x, y);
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
			const from = this.page.project(x, y);
			const onto = this.page.project(on.x, on.y);
			if (Math.hypot(from.x - onto.x, from.y - onto.y) > 14) return;
			consider(on.x, on.y, kind, 22, 8);
		};
		meet(0, 0, 'origin');
		for (const item of this.page.sketch.points) meet(item.x, item.y, 'point');
		for (const hit of this.page.circleCrossings(center, radius)) consider(hit.x, hit.y, 'edge', 16, 0);
		return best || free;
	}

	circleCrossings(center, radius) {
		const sketch = this.page.sketch;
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
		const a = this.page.project(start.x, start.y);
		const b = this.page.project(end.x, end.y);
		const dx = b.x - a.x;
		const dy = b.y - a.y;
		const length = dx * dx + dy * dy;
		if (length < 4) return null;
		const t = Math.max(0, Math.min(1, ((cursor.x - a.x) * dx + (cursor.y - a.y) * dy) / length));
		return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
	}

	placeSnapMarker() {
		if (this.page.snapMarker) {
			this.page.snapMarker.removeFromParent();
			this.page.snapMarker.geometry?.dispose();
			this.page.snapMarker.material?.dispose();
			this.page.snapMarker = null;
		}
		if (!this.page.hover?.snapped || !this.page.group) return;
		const { x, y, snapped } = this.page.hover;
		const positions = [];
		const push = (u, v) => {
			const cad = this.page.sketchCad(u, v);
			positions.push(cad.x, cad.y, cad.z);
		};
		let geometry;
		if (snapped === 'grid') {
			const arm = this.page.millimetres(3);
			push(x - arm, y);
			push(x + arm, y);
			push(x, y - arm);
			push(x, y + arm);
			geometry = new THREE.BufferGeometry();
			geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
			this.page.snapMarker = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0x9aa3ad }));
		} else {
			const radius = this.page.millimetres(5);
			for (let step = 0; step <= 20; step++) {
				const angle = (Math.PI * 2 * step) / 20;
				push(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
			}
			geometry = new THREE.BufferGeometry();
			geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
			this.page.snapMarker = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: sceneColors().hover }));
		}
		this.page.group.add(this.page.snapMarker);
	}

	shapeHidden(sketch, geometryId: string) {
		const owner = itemOwning(sketch, geometryId);

		if (!owner) return false;
		const hidden = (id: string) => (this.page.concealed || []).includes(itemRef(sketch.id, id));
		if (hidden(owner.id)) return true;
		return (sketch.items || []).some((item) => isCombo(item) && hidden(item.id) && (item.target === owner.id || (item.tools || []).includes(owner.id)));
	}
}

if (!customElements.get('cad-view-sketch')) customElements.define('cad-view-sketch', CadViewSketch);
