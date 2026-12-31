import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { api } from '@/service/Api';
import { buildBody } from '@/library/Kernel';
import { boundsCenter, isGroupFeature, groupLeaves, settledPose, solidCenter, worldPivot } from '@/kernel/compoundMove';
import { roundMeasure } from '@/kernel/measure';
import { featureGhost, featureRecipe, groupGhost, isMovableSolid, poseShift, shiftPlacedMesh } from '@/library/localShape';
import { enqueueOp } from '@/service/queue';
import { carryPlacement, fastenedIds } from '@/kernel/placementMath';
import { findItem, itemAngle, itemRef, layoutSketch } from '@/library/sketchItems';
import type { CadDocument, Feature, MeshData } from '@/types/document';
import { sketchPose, sketchPoseParameters } from '@/kernel/sketchPose';
import { posedDocument, dragBy, sketchGhost, instanceGhost } from './workspace-lib';

/**
 * @view @component CadViewPose
 *
 * Move, pose, pivot, and placement.
 */
export class CadPose extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewPose');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	axisBounds(axis: string) {
		let min = Infinity;
		let max = -Infinity;
		const index = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
		for (const body of this.page.displayBodies()) {
			const positions = body.mesh?.positions || [];
			const lift = axis === 'x' ? body.placement?.x || 0 : axis === 'y' ? body.placement?.y || 0 : body.placement?.z || 0;
			for (let cursor = index; cursor < positions.length; cursor += 3) {
				const value = positions[cursor] + lift;
				if (value < min) min = value;
				if (value > max) max = value;
			}
		}
		if (!Number.isFinite(min) || min === max) return { min: 0, max: 20 };
		return { min, max };
	}

	beginMove(id: string, quiet = false) {
		const document = this.page.document as CadDocument | null;
		id = this.page.resolvePickId(id);
		const owned = this.page.ownerOf(id);
		if (owned) id = owned.instance.id;
		const feature = document?.features.find((item) => item.id === id);
		const body = document?.bodies?.find((item) => item.id === id);
		const instance = document?.instances?.find((item) => item.id === id);
		const movable = !!instance || !!body || (!!feature && (isMovableSolid(feature.type) || feature.type === 'merge' || feature.type === 'sketch'));
		if (!movable) return;
		if (!instance && !this.page.shapeVisible(id)) return;
		const held = feature ? [feature.id] : (body?.features || []);
		if (held.some((featureId) => (document?.constraints || []).some((tie) => tie.type === 'lock' && tie.a === featureId))) {
			this.page.status = 'That solid is locked. Remove the lock to move it.';

			return;
		}
		if (instance && (this.page.concealed || []).includes(id)) return;
		if (!quiet && this.page.moveId === id) {
			this.page.stopMove();
			this.page.status = this.page.kernelNote();
			return;
		}
		this.page.moveId = id;
		this.page.selected = id;
		this.page.picked = [id];
		this.page.tool = 'select';
		this.page.measuring = false;
		this.page.measurePoints = [];
		this.page.measureText = '';
		if (instance) this.page.armAssemblyPlacer(id);
		else this.page.armPlacer(id);
		const label = feature?.name || body?.name || instance?.name || id;
		const mates = instance ? fastenedIds(document?.joints || [], id) : [];
		const following = mates.map((mate) => document?.instances?.find((item) => item.id === mate)?.name || mate);
		const follow = following.length ? ` ${following.join(' and ')} follows.` : '';
		this.page.status = quiet
			? `Moving ${label}. Let go to place it.`
			: instance
				? `Drag the blue sphere to move ${label} across the bed.${follow} Drag a line to move only along that line. Drag anywhere else to move the view. Press Escape or right-click when you are done.`
				: `Drag the blue sphere to move ${label} across the bed. Drag a line to move only along that line. Drag anywhere else to move the view. Press Escape or right-click when you are done.`;
	}

	stopMove() {
		this.page.showDrag('');
		this.page.placerStamp = (this.page.placerStamp || 0) + 1;
		this.page.placer = null;
		this.page.moveId = '';
		if (!this.page.poseGhost) this.page.poseRest = null;
	}

	armPlacer(id: string) {
		const document = this.page.document as CadDocument | null;
		const feature = document?.features.find((item) => item.id === id);
		if (feature?.type === 'sketch') {
			const placed = this.page.placements().find((item) => item.id === id);
			if (!document || !placed) {
				this.page.placer = null;
				return;
			}
			const pose = sketchPose(feature, document.parameters);
			const ghost = sketchGhost(feature);
			this.page.placer = {
				id,
				mesh: { positions: ghost.positions, indices: [] },
				lines: ghost.positions,
				local: true,
				pivot: ghost.pivot,
				spin: { rx: pose.rx, ry: pose.ry, rz: pose.rz },
			};
			return;
		}
		const placed = this.page.placements().find((item) => item.id === id);
		const body = document?.bodies?.find((item) => item.id === placed?.bodyId);
		if (!document || !placed || !body?.mesh?.indices?.length) {
			this.page.placer = null;
			return;
		}
		const spin = {
			rx: feature?.rx ? Number(document.parameters[feature.rx]) || 0 : 0,
			ry: feature?.ry ? Number(document.parameters[feature.ry]) || 0 : 0,
			rz: feature?.rz ? Number(document.parameters[feature.rz]) || 0 : 0,
		};
		if (!placed.local) {
			this.page.placer = { id, mesh: body.mesh, local: false, spin };
			return;
		}
		const pose = { x: placed.x, y: placed.y, z: placed.z, rx: spin.rx, ry: spin.ry, rz: spin.rz };
		const members = feature?.type === 'merge' ? groupLeaves(document.features, feature.id) : feature && isGroupFeature(feature) ? [feature.id] : [id];
		this.page.poseRest = { bodyId: body.id, mesh: body.mesh, id, pose, members };
		const ghost = feature && isGroupFeature(feature)
			? groupGhost(body.mesh, members, pose)
			: feature ? featureGhost(body.mesh, id, pose) : null;
		if (ghost) {
			this.page.placer = { id, mesh: ghost, local: true, spin };
			return;
		}
		const recipe = featureRecipe(document, id);
		const step = recipe?.steps?.[0] as { x?: number; y?: number; z?: number } | undefined;
		if (!recipe || !step) {
			this.page.placer = null;
			return;
		}
		step.x = 0;
		step.y = 0;
		step.z = 0;
		const stamp = ++this.page.placerStamp;
		void buildBody(document.id, `${id}-placer`, recipe).then((result) => {
			if (stamp !== this.page.placerStamp || this.page.moveId !== id) return;
			const mesh = result.bodies?.[0];
			if (!mesh?.indices?.length) return;
			const current = (this.page.document as CadDocument | null)?.features.find((item) => item.id === id);
			const parameters = this.page.document?.parameters || {};
			this.page.placer = {
				id,
				mesh,
				local: true,
				spin: {
					rx: current?.rx ? Number(parameters[current.rx]) || 0 : 0,
					ry: current?.ry ? Number(parameters[current.ry]) || 0 : 0,
					rz: current?.rz ? Number(parameters[current.rz]) || 0 : 0,
				},
			};
		}).catch(() => undefined);
	}

	moveFeature(move: { id: string; x?: number; y?: number; z?: number; axis?: string; value?: number; snap?: string; once?: boolean; dx?: number; dy?: number; dz?: number; turn?: number; pivot?: { x: number; y: number; z: number } | null }) {
		const placed = this.page.placements().find((item) => item.id === move.id);
		const ownedMove = this.page.ownerOf(move.id);
		if (ownedMove?.local) {
			this.page.status = this.page.partTabNote();
			return;
		}
		const feature = ownedMove?.local
			? (ownedMove.instance.features || []).find((item) => item.id === ownedMove.local)
			: this.page.document?.features.find((item) => item.id === move.id);
		const body = this.page.document?.bodies?.find((item) => item.id === move.id);
		const instance = this.page.document?.instances?.find((item) => item.id === move.id);
		if (!placed || !this.page.document || (!feature && !body && !instance)) return;
		const parameters = (ownedMove?.local ? ownedMove.instance.parameters : this.page.document.parameters) || {};
		const sentId = ownedMove?.local ? move.id : (feature?.id || move.id);
		const axis = move.axis || 'xy';
		const snap = move.snap ? `${move.snap} ` : '';
		const again = move.once ? '' : 'Drag again, or press Escape or right-click when you are done.';
		const by = dragBy(move);
		if (feature?.type === 'sketch') {
			const sketch = ownedMove?.local ? { ...feature, id: ownedMove.local } : feature;
			const current = sketchPose(sketch, parameters);
			const next = { ...current };
			if (axis === 'line') {
				next.x = Number(move.x);
				next.y = Number(move.y);
				next.z = Number(move.z);
				const label = feature.name || feature.id;
				this.page.status = `${label} is at ${next.x}, ${next.y}, ${next.z}.${by} ${again}`.trim();
				this.page.writeSketchPose(sketch, next, ownedMove?.instance.id || '');
				return;
			}
			if (axis === 'z') next.z = Number(move.value);
			else if (axis === 'rx' || axis === 'rz') {
				next[axis] = Number(move.value);
				const turned = settledPose(current, next, move.pivot || this.page.turnPivot(feature.id));
				next.x = turned.x;
				next.y = turned.y;
				next.z = turned.z;
			} else {
				next.x = move.x ?? current.x;
				next.y = move.y ?? current.y;
			}
			const label = feature.name || feature.id;
			const turned = axis === 'rx' ? next.rx : next.rz;
			this.page.status = axis === 'z'
				? `${label} is ${next.z} mm off the bed.${by} ${snap}${again}`
				: axis === 'rx' || axis === 'rz'
					? `${label} is turned ${turned}°.${by} ${again}`
					: `${label} is at ${next.x}, ${next.y}.${by} ${snap}${again}`.trim();
			this.page.writeSketchPose(sketch, next, ownedMove?.instance.id || '');
			return;
		}
		const name = feature?.name || body?.name || instance?.name || move.id;
		if (axis === 'line') {
			const x = Number(move.x);
			const y = Number(move.y);
			const z = Number(move.z);
			if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
			if (!placed.local) {
				this.page.queuePlacement(placed.bodyId, { x, y, z }, true);
				this.page.status = `${name} is at ${x}, ${y}, ${z}.${by} ${again}`;
				return;
			}
			if (!feature) return;
			this.page.status = `${name} is at ${x}, ${y}, ${z}.${by} ${again}`;
			void this.page.sendOffset(sentId, x, y, z);
			return;
		}
		if (axis === 'z' || axis === 'rx' || axis === 'rz') {
			const value = Number(move.value);
			if (!Number.isFinite(value)) return;
			if (!placed.local) {
				if (axis === 'z') {
					this.page.queuePlacement(placed.bodyId, { z: value }, true);
					this.page.status = `${name} is ${value} mm off the bed.${by} ${snap}${again}`;
					return;
				}
				const body = this.page.document.bodies?.find((item) => item.id === placed.bodyId);
				const instancePose = this.page.document.instances?.find((item) => item.id === placed.bodyId);
				const current = body?.placement || instancePose?.placement || { x: placed.x, y: placed.y, z: placed.z || 0, rx: placed.rx || 0, ry: placed.ry || 0, rz: placed.rz || 0 };
				const turned = settledPose(current, { ...current, [axis]: value }, move.pivot || this.page.turnPivot(placed.bodyId));
				this.page.queuePlacement(placed.bodyId, { x: turned.x, y: turned.y, z: turned.z, rx: turned.rx, ry: turned.ry, rz: turned.rz }, true);
				this.page.status = `${name} is turned ${value}°.${by} ${again}`;
				return;
			}
			if (!feature) return;
			const x = feature.x ? Number(parameters[feature.x]) || 0 : placed.x;
			const y = feature.y ? Number(parameters[feature.y]) || 0 : placed.y;
			const z = axis === 'z' ? value : (feature.z ? Number(parameters[feature.z]) || 0 : placed.z);
			const rotation = {
				rx: axis === 'rx' ? value : (feature.rx ? Number(parameters[feature.rx]) || 0 : 0),
				ry: feature.ry ? Number(parameters[feature.ry]) || 0 : 0,
				rz: axis === 'rz' ? value : (feature.rz ? Number(parameters[feature.rz]) || 0 : 0),
			};
			this.page.status = axis === 'z'
				? `${name} is ${value} mm off the bed.${by} ${snap}${again}`
				: `${name} is turned ${value}°.${by} ${again}`;
			if (this.page.placer?.id === sentId) this.page.placer = { ...this.page.placer, spin: rotation };
			void this.page.sendOffset(sentId, x, y, z, rotation, axis === 'z' ? null : (move.pivot || this.page.turnPivot(sentId)));
			return;
		}
		const done = `${name} is at ${move.x}, ${move.y}.${by} ${snap}${again}`.trim();
		if (!placed.local) {
			this.page.queuePlacement(placed.bodyId, { x: move.x, y: move.y }, true);
			this.page.status = done;
			return;
		}
		if (!feature) return;
		if (feature.x && feature.y) {
			const x = move.x ?? placed.x;
			const y = move.y ?? placed.y;
			const z = feature.z ? Number(parameters[feature.z]) || 0 : placed.z || 0;
			this.page.status = done;
			void this.page.sendOffset(sentId, x, y, z);
			return;
		}
		this.page.status = done;
		void this.page.sendOffset(sentId, move.x ?? placed.x, move.y ?? placed.y, placed.z || 0);
	}

	async sendOffset(featureId: string, x: number, y: number, z: number, rotation?: { rx?: number; ry?: number; rz?: number }, pivot?: { x: number; y: number; z: number } | null, paint = true) {
		const document = this.page.document as CadDocument | null;
		if (!document) return;
		if (this.page.insidePart(featureId)) {
			this.page.status = this.page.partTabNote();
			return;
		}
		const spin = rotation || {};
		const entry = { featureId, x, y, z, rx: spin.rx, ry: spin.ry, rz: spin.rz, px: pivot?.x, py: pivot?.y, pz: pivot?.z };
		this.page.pendingOffset = { ...(this.page.pendingOffset || {}), [featureId]: entry };
		this.page.document = posedDocument(document, featureId, x, y, z, spin, pivot);
		const body = document.bodies?.find((item) => item.features.includes(featureId));
		if (paint && body) {
			const stamp = ++this.page.meshStamp;
			void this.page.paintBody(document.id, body.id, stamp);
		}
		return this.page.enqueueEdit(() => this.page.postOffset());
	}

	async flushOffset() {
		return this.page.enqueueEdit(() => this.page.postOffset());
	}

	async postOffset() {
		if (!this.page.pendingOffset || !this.page.document) return;
		await this.page.drainQueue();
		if (!this.page.document || !this.page.pendingOffset) return;
		const key = Object.keys(this.page.pendingOffset)[0];
		if (!key) {
			this.page.pendingOffset = null;
			return;
		}
		const latest = this.page.pendingOffset[key];
		const rest = { ...this.page.pendingOffset };
		delete rest[key];
		this.page.pendingOffset = Object.keys(rest).length ? rest : null;
		const id = this.page.document.id;
		const version = this.page.document.version ?? 1;
		const op: { type: 'offset'; feature: string; x: number; y: number; z: number; rx?: number; ry?: number; rz?: number; px?: number; py?: number; pz?: number } = {
			type: 'offset',
			feature: latest.featureId,
			x: latest.x,
			y: latest.y,
			z: latest.z,
		};
		if (latest.rx !== undefined) op.rx = latest.rx;
		if (latest.ry !== undefined) op.ry = latest.ry;
		if (latest.rz !== undefined) op.rz = latest.rz;
		if (Number.isFinite(latest.px) && Number.isFinite(latest.py) && Number.isFinite(latest.pz)) {
			op.px = latest.px;
			op.py = latest.py;
			op.pz = latest.pz;
		}
		if (this.page.insidePart(latest.featureId)) {
			this.page.pendingOffset = null;
			this.page.status = this.page.partTabNote();
			return;
		}
		try {
			const remote = await api('/document/' + id, { method: 'PATCH', body: { version, op } });
			this.page.takeServer(id, remote, true);
			this.page.scheduleGhosts();
			if (this.page.pendingOffset) await this.page.postOffset();
		} catch (error) {
			const leftover = this.page.pendingOffset;
			this.page.pendingOffset = null;
			if (await this.page.conflicted(error)) return;
			if (await this.page.keepLocal(error, version, op)) {
				this.page.pendingOffset = leftover;
				if (this.page.pendingOffset) await this.page.postOffset();
				return;
			}
			this.page.error = (error as Error).message;
		}
	}

	turnPivot(id: string) {
		const document = this.page.document as CadDocument | null;
		const placed = this.page.placements().find((item) => item.id === id);
		if (!document || !placed) return null;
		const feature = document.features.find((item) => item.id === id);
		const body = document.bodies?.find((item) => item.id === placed.bodyId);
		const instance = document.instances?.find((item) => item.id === id);
		const offset = {
			x: Number(document.parameters[`${id}.px`]) || 0,
			y: Number(document.parameters[`${id}.py`]) || 0,
			z: Number(document.parameters[`${id}.pz`]) || 0,
		};
		if (feature?.type === 'sketch') {
			const center = boundsCenter(sketchGhost(feature).positions);
			return center ? worldPivot(center, offset, sketchPose(feature, document.parameters)) : null;
		}
		if (!placed.local) {
			if (instance) {
				const mesh = instanceGhost(instance);
				const center = boundsCenter(mesh?.positions);
				return center ? worldPivot(center, offset, instance.placement) : null;
			}
			const mesh = body?.mesh;
			const pose = body?.placement;
			const center = boundsCenter(mesh?.positions) || (body ? this.page.gatheredCenter(body) : null);
			return center && pose ? worldPivot(center, offset, pose) : null;
		}
		const spin = {
			rx: feature?.rx ? Number(document.parameters[feature.rx]) || 0 : 0,
			ry: feature?.ry ? Number(document.parameters[feature.ry]) || 0 : 0,
			rz: feature?.rz ? Number(document.parameters[feature.rz]) || 0 : 0,
		};
		const pose = { x: placed.x, y: placed.y, z: placed.z, rx: spin.rx, ry: spin.ry, rz: spin.rz };
		const ghost = feature && isGroupFeature(feature)
			? groupGhost(body?.mesh, feature.type === 'merge' ? groupLeaves(document.features, feature.id) : [feature.id], pose)
			: feature ? featureGhost(body?.mesh, id, pose) : null;
		const center = boundsCenter(ghost?.positions) || this.page.knownCenter(feature);
		return center ? worldPivot(center, offset, pose) : null;
	}

	knownCenter(feature: Feature | undefined) {
		const document = this.page.document as CadDocument | null;
		if (!document || !feature) return null;
		const number = (key?: string) => (key ? Number(document.parameters[key]) || 0 : 0);
		return solidCenter(feature.type, {
			width: number(feature.width),
			depth: number(feature.depth),
			height: number(feature.height),
			radius: number(feature.radius),
			inner: number(feature.inner || `${feature.id}.inner`),
		});
	}

	gatheredCenter(body: { features: string[] }) {
		const document = this.page.document as CadDocument | null;
		if (!document) return null;
		const centers: { x: number; y: number; z: number }[] = [];
		for (const id of body.features) {
			const feature = document.features.find((item) => item.id === id);
			const local = this.page.knownCenter(feature);
			if (!feature || !local) continue;
			const read = (key?: string) => (key ? Number(document.parameters[key]) || 0 : 0);
			centers.push(worldPivot(local, { x: 0, y: 0, z: 0 }, {
				x: read(feature.x),
				y: read(feature.y),
				z: read(feature.z),
				rx: read(feature.rx),
				ry: read(feature.ry),
				rz: read(feature.rz),
			}));
		}
		if (!centers.length) return null;
		const sum = centers.reduce((total, point) => ({ x: total.x + point.x, y: total.y + point.y, z: total.z + point.z }), { x: 0, y: 0, z: 0 });
		return { x: sum.x / centers.length, y: sum.y / centers.length, z: sum.z / centers.length };
	}

	/** Shows or hides the pivot mark. Hidden is the default. */
	togglePivot() {
		this.page.showPivot = !this.page.showPivot;
		this.page.status = this.page.showPivot ? 'The pivot is showing. Select a part to see the point it turns around.' : 'The pivot is hidden.';
	}

	setPivot(id: string, offset: { x?: number; y?: number; z?: number }) {
		const document = this.page.document as CadDocument | null;
		if (!document || !id) return;
		if (this.page.insidePart(id)) {
			this.page.status = this.page.partTabNote();
			return;
		}
		const pending = {
			[`${id}.px`]: roundMeasure(Number(offset.x) || 0),
			[`${id}.py`]: roundMeasure(Number(offset.y) || 0),
			[`${id}.pz`]: roundMeasure(Number(offset.z) || 0),
		};
		this.page.pendingParameters = { ...(this.page.pendingParameters || {}), ...pending };
		this.page.document = { ...document, parameters: { ...document.parameters, ...pending } };
		this.page.touchPart();
		const feature = document.features.find((item) => item.id === id);
		const body = document.bodies?.find((item) => item.id === id);
		const name = feature?.name || body?.name || id;
		this.page.status = `${name} turns around ${pending[`${id}.px`]}, ${pending[`${id}.py`]}, ${pending[`${id}.pz`]} mm from its centre.`;
		clearTimeout(this.page.parameterTimer);
		this.page.parameterTimer = setTimeout(() => { this.page.flushParameters(); }, 180);
	}

	poseFeature(featureId: string, axis: 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz', value: number) {
		const owned = this.page.ownerOf(String(this.page.selected || ''));
		const inPart = !!owned?.local && (owned.instance.features || []).some((item) => item.id === featureId);
		const document = (inPart ? this.page.partView(owned.instance) : this.page.document) as CadDocument | null;
		const feature = document?.features.find((item) => item.id === featureId);
		if (!document || !feature || !this.page.document) return;
		const sentId = inPart ? `${owned.instance.id}:${featureId}` : featureId;
		if (this.page.insidePart(sentId)) {
			this.page.status = this.page.partTabNote();
			return;
		}
		const read = (key?: string) => (key ? Number(document.parameters[key]) || 0 : 0);
		const held = ((this.page.pendingPose || {}) as Record<string, { x: number; y: number; z: number; px?: number; py?: number; pz?: number }>)[sentId];
		const keep = !!held && axis.startsWith('r');
		const pose = { x: keep ? held.x : read(feature.x), y: keep ? held.y : read(feature.y), z: keep ? held.z : read(feature.z), rx: read(feature.rx), ry: read(feature.ry), rz: read(feature.rz), [axis]: value };
		const pivot = axis.startsWith('r')
			? (keep && Number.isFinite(held.px) && Number.isFinite(held.py) && Number.isFinite(held.pz) ? { x: held.px as number, y: held.py as number, z: held.pz as number } : this.page.turnPivot(featureId))
			: null;
		if (this.page.pendingParameters) {
			clearTimeout(this.page.parameterTimer);
			void this.page.flushParameters();
		}
		if (!this.page.moveId && this.page.poseGhost !== featureId) {
			this.page.poseGhost = featureId;
			this.page.armPoseGhost(featureId);
		}
		this.page.document = posedDocument(this.page.document, sentId, pose.x, pose.y, pose.z, { rx: pose.rx, ry: pose.ry, rz: pose.rz }, pivot);
		const settled = this.page.document.parameters;
		const number = (axisName: 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz') => Number(settled[`${sentId}.${axisName}`]) || 0;
		this.page.pendingPose = {
			...(this.page.pendingPose || {}),
			[sentId]: {
				featureId: sentId,
				x: pose.x,
				y: pose.y,
				z: pose.z,
				rx: pose.rx,
				ry: pose.ry,
				rz: pose.rz,
				px: pivot?.x,
				py: pivot?.y,
				pz: pivot?.z,
			},
		};
		if (!this.page.moveId && this.page.placer?.id === featureId) this.page.placer = { ...this.page.placer, spin: { rx: number('rx'), ry: number('ry'), rz: number('rz') } };
		this.page.touchPart();
		const name = feature.name || feature.id;
		const nudged = read(`${featureId}.px`) || read(`${featureId}.py`) || read(`${featureId}.pz`);
		const where = axis.startsWith('r') ? `${name} is turned ${value}° about its ${nudged ? 'pivot' : 'centre'}.` : `${name} is at ${number('x')}, ${number('y')}, ${number('z')}.`;
		this.page.status = `${where} It draws when you pause.`;
		clearTimeout(this.page.poseTimer);
		this.page.poseTimer = setTimeout(() => { void this.page.flushPose(); }, 180);
	}

	armPoseGhost(id: string) {
		const document = this.page.document as CadDocument | null;
		const feature = document?.features.find((item) => item.id === id);
		if (!document || !feature || this.page.moveId) return;
		const read = (key?: string) => (key ? Number(document.parameters[key]) || 0 : 0);
		const spin = { rx: read(feature.rx), ry: read(feature.ry), rz: read(feature.rz) };
		const placed = this.page.placements().find((item) => item.id === id);
		const body = document.bodies?.find((item) => item.id === placed?.bodyId) || document.bodies?.find((item) => item.features.includes(id));
		const pose = { x: placed?.x || read(feature.x), y: placed?.y || read(feature.y), z: placed?.z || read(feature.z), rx: spin.rx, ry: spin.ry, rz: spin.rz };
		const members = feature.type === 'merge' ? groupLeaves(document.features, feature.id) : isGroupFeature(feature) ? [feature.id] : [feature.id];
		if (body?.mesh?.indices?.length) this.page.poseRest = { bodyId: body.id, mesh: body.mesh, id, pose, members };
		const ghost = isGroupFeature(feature) ? groupGhost(body?.mesh, members, pose) : featureGhost(body?.mesh, id, pose);
		if (ghost?.indices?.length) {
			this.page.placer = { id, mesh: ghost, local: true, spin };
			return;
		}
		const recipe = featureRecipe(document, id);
		const step = recipe?.steps?.[0] as { x?: number; y?: number; z?: number } | undefined;
		if (!recipe || !step) return;
		step.x = 0;
		step.y = 0;
		step.z = 0;
		const stamp = ++this.page.placerStamp;
		void buildBody(document.id, `${id}-pose`, recipe).then((result) => {
			if (stamp !== this.page.placerStamp || this.page.poseGhost !== id || this.page.moveId) return;
			const mesh = result.bodies?.[0];
			if (!mesh?.indices?.length) return;
			const current = (this.page.document as CadDocument | null)?.features.find((item) => item.id === id);
			const parameters = this.page.document?.parameters || {};
			this.page.placer = {
				id,
				mesh,
				local: true,
				spin: {
					rx: current?.rx ? Number(parameters[current.rx]) || 0 : 0,
					ry: current?.ry ? Number(parameters[current.ry]) || 0 : 0,
					rz: current?.rz ? Number(parameters[current.rz]) || 0 : 0,
				},
			};
		}).catch(() => undefined);
	}

	/** Mesh of the solid being shifted, or null when the rest mesh should stay. */
	posePreview() {
		const rest = this.page.poseRest as { bodyId?: string; mesh?: MeshData; id?: string; pose?: { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number }; members?: string[] } | null;
		const document = this.page.document as CadDocument | null;
		if (!rest?.mesh?.indices?.length || !rest.pose || !document) return null;
		const read = (id: string, axis: 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz') => Number(document.parameters[`${id}.${axis}`]) || 0;
		if (this.page.poseGhost && rest.id === this.page.poseGhost) {
			const next = { x: read(rest.id, 'x'), y: read(rest.id, 'y'), z: read(rest.id, 'z'), rx: read(rest.id, 'rx'), ry: read(rest.id, 'ry'), rz: read(rest.id, 'rz') };
			return { bodyId: rest.bodyId, mesh: shiftPlacedMesh(rest.mesh, rest.members || [rest.id], poseShift(rest.pose, next)) };
		}
		if (this.page.moveId && rest.id === this.page.moveId && this.page.gesture?.kind === 'move') {
			const moved = this.page.posedMove(this.page.gesture, this.page.gesture.dx || 0, this.page.gesture.dy || 0);
			if (!moved?.local) return null;
			return { bodyId: rest.bodyId, mesh: shiftPlacedMesh(rest.mesh, rest.members || [rest.id], poseShift(rest.pose, moved.landed)) };
		}
		return null;
	}

	async flushPose() {
		if (this.page.nudgeHeld) {
			clearTimeout(this.page.poseTimer);
			this.page.poseTimer = setTimeout(() => { void this.page.flushPose(); }, 180);

			return;
		}
		if (this.page.poseFlight) {
			this.page.poseAgain = true;

			return;
		}
		clearTimeout(this.page.poseTimer);
		this.page.poseTimer = 0;
		const pending = this.page.pendingPose as Record<string, { featureId: string; x: number; y: number; z: number; rx: number; ry: number; rz: number; px?: number; py?: number; pz?: number }> | null;
		if (!pending || !this.page.document) return;
		const poses = Object.values(pending);

		if (!poses.length) return;
		const last = poses[poses.length - 1];
		const feature = this.page.document.features.find((item) => item.id === last.featureId);
		const name = feature?.name || last.featureId;
		this.page.poseFlight = true;
		this.page.status = poses.length === 1 ? `Drawing ${name}.` : `Drawing ${poses.length} parts.`;
		try {
			for (const pose of poses) {
				const turning = pose.rx || pose.ry || pose.rz;
				const pivot = Number.isFinite(pose.px) && Number.isFinite(pose.py) && Number.isFinite(pose.pz)
					? { x: pose.px as number, y: pose.py as number, z: pose.pz as number }
					: turning ? this.page.turnPivot(pose.featureId) : null;
				this.page.pendingOffset = {
					...(this.page.pendingOffset || {}),
					[pose.featureId]: { featureId: pose.featureId, x: pose.x, y: pose.y, z: pose.z, rx: pose.rx, ry: pose.ry, rz: pose.rz, px: pivot?.x, py: pivot?.y, pz: pivot?.z },
				};
				await this.page.enqueueEdit(() => this.page.postOffset());
			}
			const waiting = this.page.pendingPose as Record<string, { featureId: string; x: number; y: number; z: number; rx: number; ry: number; rz: number }> | null;
			if (waiting) {
				const next = { ...waiting };
				for (const pose of poses) {
					const held = next[pose.featureId];
					if (held && held.x === pose.x && held.y === pose.y && held.z === pose.z && held.rx === pose.rx && held.ry === pose.ry && held.rz === pose.rz) delete next[pose.featureId];
				}
				this.page.pendingPose = Object.keys(next).length ? next : null;
			}
		} finally {
			this.page.poseFlight = false;
			const replaced = this.page.pendingPose || this.page.moveId;
			const ghostHeld = poses.length === 1
				? this.page.poseGhost !== last.featureId
				: !!this.page.poseGhost && !poses.some((pose) => pose.featureId === this.page.poseGhost);
			const failed = this.page.error || ghostHeld;
			if (!replaced && !failed) {
				this.page.poseGhost = '';
				this.page.poseRest = null;
				if (this.page.placer && poses.some((pose) => this.page.placer.id === pose.featureId)) this.page.placer = null;
				this.page.status = poses.length === 1 ? `${name} is drawn.` : `${poses.length} parts are drawn.`;
			}
			if (this.page.poseAgain || this.page.pendingPose) {
				this.page.poseAgain = false;
				if (this.page.pendingPose && !this.page.nudgeHeld) {
					clearTimeout(this.page.poseTimer);
					this.page.poseTimer = setTimeout(() => { void this.page.flushPose(); }, 180);
				}
			}
		}
	}

	dropPosePreview() {
		clearTimeout(this.page.poseTimer);
		this.page.poseTimer = 0;
		const ghost = String(this.page.poseGhost || '');
		const placed = String(this.page.placeGhost || '');
		this.page.pendingPose = null;
		this.page.poseGhost = '';
		this.page.poseRest = null;
		this.page.placeGhost = '';
		this.page.placeRest = null;
		if (!this.page.moveId && ghost && this.page.placer?.id === ghost) this.page.placer = null;
		if (!this.page.moveId && placed && this.page.placer?.id === placed) this.page.placer = null;
	}

	poseSketch(featureId: string, axis: 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz', value: number) {
		const owned = this.page.ownerOf(String(this.page.selected || '')) || this.page.ownerOf(String(this.page.sketchId || ''));
		const inPart = !!owned?.local && (owned.instance.features || []).some((item) => item.id === featureId && item.type === 'sketch');
		const document = (inPart ? this.page.partView(owned.instance) : this.page.document) as CadDocument | null;
		const feature = document?.features.find((item) => item.id === featureId && item.type === 'sketch');
		if (!document || !feature) return;
		const current = sketchPose(feature, document.parameters);
		const pose = axis.startsWith('r')
			? settledPose(current, { ...current, [axis]: value }, this.page.turnPivot(featureId))
			: { ...current, [axis]: value };
		const name = feature.name || feature.id;
		const nudged = Number(document.parameters[`${featureId}.px`]) || Number(document.parameters[`${featureId}.py`]) || Number(document.parameters[`${featureId}.pz`]);
		this.page.status = axis.startsWith('r') ? `${name} is turned ${value}° about its ${nudged ? 'pivot' : 'centre'}.` : `${name} is at ${pose.x}, ${pose.y}, ${pose.z}.`;
		this.page.writeSketchPose(feature, pose, inPart ? owned.instance.id : '');
	}

	writeSketchPose(feature: Feature, pose: { x: number; y: number; z: number; rx: number; ry: number; rz: number }, instanceId = '') {
		if (instanceId || this.page.isAssembly()) {
			this.page.status = this.page.partTabNote();
			return;
		}
		const document = this.page.document as CadDocument | null;
		if (!document || feature.type !== 'sketch') return;
		const pending = sketchPoseParameters(feature, pose);
		this.page.pendingParameters = { ...(this.page.pendingParameters || {}), ...pending };
		if (instanceId) {
			this.page.pendingPartId = instanceId;
			const instance = (document.instances || []).find((item) => item.id === instanceId);
			if (instance) {
				const parameters = { ...(instance.parameters || {}), ...pending };
				const features = (instance.features || []).map((item) => item.id === feature.id && item.items ? layoutSketch(item, parameters) : item);
				this.page.document = {
					...document,
					instances: (document.instances || []).map((item) => item.id === instanceId ? { ...item, parameters, features } : item),
				};
			}
		} else {
			this.page.pendingPartId = '';
			this.page.document = { ...document, parameters: { ...document.parameters, ...pending } };
		}
		this.page.touchPart();
		if (this.page.placer?.id === feature.id) this.page.placer = { ...this.page.placer, spin: { rx: pose.rx, ry: pose.ry, rz: pose.rz } };
		this.page.scheduleGhosts();
		clearTimeout(this.page.parameterTimer);
		this.page.parameterTimer = setTimeout(() => { this.page.flushParameters(); }, 180);
	}

	turnItem(sketchId: string, itemId: string, value: number) {
		const owned = this.page.ownerOf(String(this.page.selected || '')) || this.page.ownerOf(String(this.page.sketchId || ''));
		const inPart = !!owned?.local && (owned.instance.features || []).some((item) => item.id === sketchId);
		const document = (inPart ? this.page.partView(owned.instance) : this.page.document) as CadDocument | null;
		const found = findItem(document, itemRef(sketchId, itemId));
		if (!document || !found) return;
		const current = itemAngle(found.sketch, found.item, document.parameters);
		if (current === null) return;
		const angle = roundMeasure(value - current);
		if (!angle) return;
		if (this.page.pendingParameters) {
			clearTimeout(this.page.parameterTimer);
			void this.page.flushParameters();
		}
		void this.page.commit({ sketch: { sketch: inPart ? `${owned.instance.id}:${sketchId}` : sketchId, turn: { item: itemId, angle } } });
	}

	queuePlacement(bodyId: string, patch: Record<string, number>, immediate = false) {
		const document = this.page.document as CadDocument | null;
		if (!document) return;
		this.page.touchPart();
		const clean = Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, roundMeasure(value)]));
		const instance = document.instances?.find((item) => item.id === bodyId);
		const preview = !immediate && !this.page.moveId;
		if (preview && this.page.placeGhost !== bodyId) {
			const rest = instance?.placement || document.bodies?.find((body) => body.id === bodyId)?.placement;
			if (rest) {
				this.page.placeGhost = bodyId;
				this.page.placeRest = { ...rest };
				if (instance) this.page.armAssemblyPlacer(bodyId);
				else this.page.armPlacer(bodyId);
			}
		}
		if (instance) {
			const before = instance.placement;
			const placement = { ...before, ...clean };
			const mates = preview ? new Set<string>() : new Set<string>(fastenedIds(document.joints || [], bodyId));
			this.page.document = {
				...document,
				instances: (document.instances || []).map((item) => {
					if (item.id === bodyId) return { ...item, placement };
					if (!mates.has(item.id)) return item;
					const carried = carryPlacement(before, placement, item.placement);
					return {
						...item,
						placement: {
							x: roundMeasure(carried.x),
							y: roundMeasure(carried.y),
							z: roundMeasure(carried.z),
							rx: roundMeasure(carried.rx),
							ry: roundMeasure(carried.ry),
							rz: roundMeasure(carried.rz),
						},
					};
				}),
			};
			this.page.rememberPlacement({ instance: bodyId, ...placement });
			if (preview) this.page.status = `${instance.name || bodyId} is at ${placement.x}, ${placement.y}, ${placement.z}. A ghost shows where it will sit. It draws when you pause.`;
		} else {
			if (!document.bodies) return;
			const bodies = document.bodies.map((body) => body.id === bodyId ? { ...body, placement: { ...body.placement, ...clean } } : body);
			const placement = bodies.find((body) => body.id === bodyId)?.placement;
			if (!placement) return;
			this.page.document = { ...document, bodies };
			this.page.rememberPlacement({ body: bodyId, ...placement });
			if (preview) this.page.status = `${document.bodies.find((body) => body.id === bodyId)?.name || bodyId} is at ${placement.x}, ${placement.y}, ${placement.z}. A ghost shows where it will sit. It draws when you pause.`;
		}
		clearTimeout(this.page.placementTimer);
		if (immediate) void this.page.flushPlacement();
		else this.page.placementTimer = setTimeout(() => { void this.page.flushPlacement(); }, 180);
	}

	rememberPlacement(sent: { body?: string; instance?: string; x: number; y: number; z: number; rx?: number; ry?: number; rz?: number }) {
		const key = sent.instance ? `instance:${sent.instance}` : `body:${sent.body}`;
		this.page.pendingPlacement = { ...(this.page.pendingPlacement || {}), [key]: sent };
	}

	async flushPlacement() {
		if (this.page.nudgeHeld) {
			clearTimeout(this.page.placementTimer);
			this.page.placementTimer = setTimeout(() => { void this.page.flushPlacement(); }, 180);

			return;
		}
		clearTimeout(this.page.placementTimer);
		this.page.placementTimer = 0;
		await this.page.enqueueEdit(() => this.page.sendPlacement());
		if (!this.page.pendingPlacement && !this.page.placementTimer && this.page.placeGhost) {
			const ghost = String(this.page.placeGhost);
			this.page.placeGhost = '';
			this.page.placeRest = null;
			if (!this.page.moveId && this.page.placer?.id === ghost) this.page.placer = null;
		}
	}

	async sendPlacement() {
		if (!this.page.pendingPlacement || !this.page.document) return;
		await this.page.drainQueue();
		if (!this.page.document || !this.page.pendingPlacement) return;
		const key = Object.keys(this.page.pendingPlacement)[0];
		if (!key) {
			this.page.pendingPlacement = null;
			return;
		}
		const sent = this.page.pendingPlacement[key];
		const rest = { ...this.page.pendingPlacement };
		delete rest[key];
		this.page.pendingPlacement = Object.keys(rest).length ? rest : null;
		if (sent.instance) {
			const instances = (this.page.document.instances || []).map((item) => item.id === sent.instance ? { ...item, placement: { ...item.placement, x: sent.x, y: sent.y, z: sent.z, rx: sent.rx || 0, ry: sent.ry || 0, rz: sent.rz || 0 } } : item);
			this.page.document = { ...this.page.document, instances };
		} else {
			const bodies = (this.page.document.bodies || []).map((body) => body.id === sent.body ? { ...body, placement: { ...body.placement, x: sent.x, y: sent.y, z: sent.z, rx: sent.rx || 0, ry: sent.ry || 0, rz: sent.rz || 0 } } : body);
			this.page.document = { ...this.page.document, bodies };
		}
		const id = this.page.document.id;
		const version = this.page.document.version ?? 1;
		this.page.placementFlight = true;
		try {
			const document = await api('/document/' + id, { method: 'PATCH', body: { version, placement: sent } });
			this.page.placementFlight = false;
			this.page.takeServer(id, document);
			if (this.page.pendingPlacement) await this.page.sendPlacement();
		} catch (error) {
			this.page.placementFlight = false;
			const leftover = this.page.pendingPlacement;
			this.page.pendingPlacement = null;
			if (await this.page.conflicted(error)) return;
			if (this.page.unreachable(error)) {
				await enqueueOp(id, version, {
					type: 'place',
					...(sent.instance ? { instance: sent.instance } : { body: sent.body }),
					placement: { x: sent.x, y: sent.y, z: sent.z, rx: sent.rx || 0, ry: sent.ry || 0, rz: sent.rz || 0 },
				});
				if (this.page.document?.id === id) {
					this.page.document = { ...this.page.document, version: version + 1 };
					this.page.revision += 1;
				}
				this.page.pendingPlacement = leftover;
				this.page.status = 'Kept on this computer. It will sync when the server is back.';
				this.page.scheduleSync();
				if (this.page.pendingPlacement) await this.page.sendPlacement();
				return;
			}
			this.page.error = (error as Error).message;
		}
	}
}

if (!customElements.get('cad-pose')) customElements.define('cad-pose', CadPose);
