import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { api } from '@/service/Api';
import { formatGeometryTimings, geometryTimings } from '@/kernel/Geometry';
import { bodyRecipe } from '@/kernel/Plate';
import { buildBody, kernelReady } from '@/library/Kernel';
import { eyeLocked, eyeOf, ghostsOf, viewOf } from '@/kernel/partTree';
import { bodyFolder, bodyView, featureParents, featureRecipe, ghostRecipe, isMovableSolid, meshWithout, meshWithoutParts, partHidden, partRangeMesh, resultFeatureId, solidMates } from '@/library/localShape';
import { composePlacements } from '@/kernel/placementMath';
import { parseItemRef } from '@/library/sketchItems';
import { Body, CadDocument, Feature, Instance } from '@/types/document';
import type { CadDocument as ModelDocument } from '@/types/model';
import { sketchPose } from '@/kernel/sketchPose';
import { PartialJob, PartialMesh, prefixMesh } from './workspace-lib';

/**
 * @view @component CadViewRebuild
 *
 * Shown meshes, ghosts, and partial rebuilds.
 */
export class CadRebuild extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewRebuild');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	toggleReveal(id: string) {
		const document = this.page.document as CadDocument | null;
		if (!document) return;
		if (this.page.isAssembly(document) && document.instances?.some((item) => item.id === id || id.startsWith(`${item.id}:`))) {
			const concealed = new Set<string>(this.page.concealed || []);
			if (concealed.has(id)) concealed.delete(id);
			else concealed.add(id);
			this.page.concealed = [...concealed];
			this.page.document = { ...document, revealed: this.page.revealed || [], concealed: this.page.concealed, folded: this.page.folded || [] };
			this.page.scheduleShown();
			return;
		}
		const bodies = document.bodies || [];
		const revealed = new Set<string>(this.page.revealed || []);
		const concealed = new Set<string>(this.page.concealed || []);
		const view = { revealed: [...revealed], concealed: [...concealed] };
		const ids = this.page.chosenIds(id).filter((each) => document.features.some((feature) => feature.id === each) || bodies.some((body) => body.id === each) || !!parseItemRef(each));
		const targets = ids.length ? ids : [id];
		const wantHidden = !partHidden(id, document.features, bodies, [...revealed], [...concealed]);
		let changed = false;
		for (const each of targets) {
			if (eyeLocked(document, each, view)) continue;
			const hidden = partHidden(each, document.features, bodies, [...revealed], [...concealed]);
			if (hidden === wantHidden) continue;
			changed = true;
			if (eyeOf(document, each, view) === 'reveal') {
				if (hidden) {
					concealed.delete(each);
					revealed.add(each);
				} else revealed.delete(each);
			} else if (hidden) {
				concealed.delete(each);
			} else {
				revealed.delete(each);
				concealed.add(each);
			}
		}
		if (!changed) return;
		this.page.revealed = [...revealed];
		this.page.concealed = [...concealed];
		this.page.document = { ...document, revealed: this.page.revealed, concealed: this.page.concealed, folded: this.page.folded };
		this.page.scheduleShown();
		if (this.page.moveId && !this.page.shapeVisible(this.page.moveId)) {
			this.page.stopMove();
			this.page.status = this.page.kernelNote();
		}
		void this.page.refreshGhosts();
		void this.page.refreshPartials();
	}

	previewPart(id: string) {
		const next = String(id || '');
		if (this.page.previewId === next) return;
		this.page.previewId = next;
		void this.page.refreshGhosts();
	}

	foldPart(id: string) {
		const document = this.page.document as CadDocument | null;
		if (!document || !id) return;
		const folded = new Set<string>(this.page.folded || []);
		if (folded.has(id)) folded.delete(id);
		else folded.add(id);
		this.page.folded = [...folded];
		this.page.document = { ...document, folded: this.page.folded };
		this.page.scheduleShown();
	}

	scheduleShown() {
		this.page.shownDirty = true;
		if (this.page.shownFlight) return;
		this.page.shownFlight = true;
		void this.page.enqueueEdit(() => this.page.flushShown());
	}

	async flushShown() {
		try {
			while (this.page.shownDirty && this.page.document) {
				this.page.shownDirty = false;
				await this.page.drainQueue();
				if (!this.page.document) return;
				const id = this.page.document.id;
				const version = this.page.document.version ?? 1;
				const op = {
					type: 'shown',
					revealed: [...(this.page.revealed || [])],
					concealed: [...(this.page.concealed || [])],
					folded: [...(this.page.folded || [])],
				};
				try {
					const remote = await api('/document/' + id, { method: 'PATCH', body: { version, op } });
					if (this.page.document?.id !== id) return;
					this.page.takeServer(id, remote, true);
				} catch (error) {
					if (await this.page.conflicted(error)) {
						this.page.shownDirty = false;
						return;
					}
					if (await this.page.keepLocal(error, version, op)) continue;
					this.page.error = (error as Error).message;
					return;
				}
			}
		} finally {
			this.page.shownFlight = false;
			if (this.page.shownDirty && this.page.document) this.page.scheduleShown();
		}
	}

	canTurn(): boolean {
		return !(this.page.sketchFeature() && this.page.tool && this.page.tool !== 'select');
	}

	visibleSketches() {
		const document = this.page.document as CadDocument | null;
		if (!document) return [];
		const concealed = new Set<string>(this.page.concealed || []);
		const covered = (id: string) => [...concealed].some((item) => item === id || id.startsWith(`${item}:`));
		const take = (feature: Feature, id: string) => {
			if (feature.type !== 'sketch') return null;
			const editing = !!this.page.sketching && id === this.page.sketchId && !concealed.has(id);
			if (!editing && (covered(id) || !this.page.shapeVisible(id))) return null;
			return id === feature.id ? feature : { ...feature, id };
		};
		const rows = (document.features || []).map((feature) => take(feature, feature.id));
		for (const instance of document.instances || []) {
			if (concealed.has(instance.id)) continue;
			for (const feature of instance.features || []) rows.push(take(feature, `${instance.id}:${feature.id}`));
		}
		return rows.filter((feature): feature is Feature => !!feature);
	}

	shapeVisible(id: string) {
		const document = this.page.document as CadDocument | null;
		if (!document) return false;
		return !partHidden(id, document.features, document.bodies || [], this.page.revealed || [], this.page.concealed || []);
	}

	looseMesh() {
		const document = this.page.document as CadDocument | null;
		if (!document?.mesh?.indices?.length) return null;
		if ((document.bodies || []).some((body) => body.mesh?.indices?.length)) return null;
		return document.mesh;
	}

	selectionGhostIds(): string[] {
		const document = this.page.shapeDocument();
		if (!document) return [];
		return ghostsOf(document, { revealed: this.page.revealed || [], concealed: this.page.concealed || [] }, { selected: this.page.picked || [] });
	}

	scheduleGhosts() {
		const overlays = (this.page.revealed || []).length || this.page.selectionGhostIds().length || (this.page.ghosts || []).length || (this.page.shownParts || []).length || this.page.previewId;
		const partials = (this.page.concealed || []).length || (this.page.partials || []).length;
		if (!overlays && !partials) return;
		clearTimeout(this.page.ghostTimer);
		this.page.ghostTimer = setTimeout(() => {
			if (overlays) void this.page.refreshGhosts();
			if (partials) void this.page.refreshPartials();
		}, 180);
	}

	shownGhosts() {
		const document = this.page.shapeDocument();
		if (!document) return [];
		const solid = new Set<string>((this.page.shownParts || []).map((part: { id: string }) => part.id));
		return (this.page.ghosts || []).filter((ghost: { id: string }) => !solid.has(ghost.id)).map((ghost: { id: string; mesh: unknown; placement: { x: number; y: number; z: number; rx: number; ry: number; rz: number } }) => {
			const body = document?.bodies?.find((item) => item.features.includes(ghost.id));
			return body ? { ...ghost, placement: body.placement } : ghost;
		});
	}

	overlayPlacement(id: string) {
		const document = this.page.shapeDocument();
		const body = document?.bodies?.find((item) => item.features.includes(id));
		return body?.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
	}

	ghostIds() {
		const document = this.page.shapeDocument();
		if (!document) return [];
		const hiddenPart = (id: string) => (this.page.document?.instances || []).some((instance) => (this.page.concealed || []).includes(instance.id) && (id === instance.id || id.startsWith(`${instance.id}:`)));
		return ghostsOf(document, { revealed: this.page.revealed || [], concealed: this.page.concealed || [] }, { hovered: this.page.previewId, selected: this.page.picked || [] }).filter((id) => !hiddenPart(id));
	}

	memberIds() {
		const document = this.page.shapeDocument();
		if (!document) return [];
		return viewOf(document, { revealed: this.page.revealed || [], concealed: this.page.concealed || [] }).bodies.flatMap((body) => body.revealed);
	}

	async overlayMesh(document: CadDocument, id: string, stamp: number) {
		const body = document.bodies?.find((item) => item.features.includes(id));
		const ranged = partRangeMesh(body?.mesh, id);
		if (ranged?.indices?.length) return ranged;
		const recipe = ghostRecipe(document, id);
		if (!recipe) return null;
		const cache = this.page.ghostCache as Map<string, { mesh: unknown }>;
		const key = `${document.id}:${id}:${JSON.stringify(recipe)}`;
		let mesh = cache.get(key)?.mesh as { indices?: unknown[] } | undefined;
		if (mesh?.indices?.length) return mesh;
		const result = await buildBody(document.id, id, recipe);
		if (stamp !== this.page.ghostStamp) return null;
		mesh = result.bodies?.[0];
		if (mesh?.indices?.length) cache.set(key, { mesh });
		return mesh?.indices?.length ? mesh : null;
	}

	async refreshGhosts() {
		const document = this.page.shapeDocument();
		const ghostsWanted = this.page.ghostIds();
		const partsWanted = this.page.memberIds();
		const ids = [...new Set([...ghostsWanted, ...partsWanted])];
		const selected = new Set<string>(this.page.selectionGhostIds());
		const stamp = ++this.page.ghostStamp;
		if (!document || !ids.length) {
			this.page.ghosts = [];
			this.page.shownParts = [];
			return;
		}
		const ghosts: { id: string; mesh: unknown; placement: { x: number; y: number; z: number; rx: number; ry: number; rz: number }; selected?: boolean }[] = [];
		const parts: { id: string; mesh: unknown; placement: { x: number; y: number; z: number; rx: number; ry: number; rz: number } }[] = [];
		const ghostSet = new Set(ghostsWanted);
		const partSet = new Set(partsWanted);
		for (const id of ids) {
			try {
				const mesh = await this.page.overlayMesh(document, id, stamp);
				if (stamp !== this.page.ghostStamp) return;
				if (!mesh) continue;
				const row = { id, mesh, placement: this.page.overlayPlacement(id) };
				if (partSet.has(id)) parts.push(row);
				if (ghostSet.has(id)) ghosts.push({ ...row, selected: selected.has(id) || id === this.page.previewId });
			} catch (error) {
				if (stamp === this.page.ghostStamp) this.page.status = (error as Error).message;
			}
		}
		if (stamp !== this.page.ghostStamp || this.page.document?.id !== document.id) return;
		this.page.ghosts = ghosts;
		this.page.shownParts = parts;
	}

	localRecipe(ids: string[]) {
		const document = this.page.document as CadDocument | null;
		if (!document) return null;
		const steps: Record<string, unknown>[] = [];
		for (const id of ids) {
			const step = featureRecipe(document, id)?.steps?.[0];
			if (!step) return null;
			steps.push({ ...step, mode: steps.length ? 'fuse' : 'new' });
		}
		return { steps };
	}

	partialJob(body: Body): PartialJob | null {
		const document = this.page.document as CadDocument | null;
		if (!document || !body.mesh?.indices?.length) return null;
		const view = bodyView(body, document.features, document.bodies || [], this.page.revealed || [], this.page.concealed || []);
		if (!view.hidden.length || !view.shown.length) return null;
		if (body.apart && this.page.strippedMesh(body, view.hidden) !== undefined) return null;
		const recipe = this.page.localRecipe(view.shown);
		const key = recipe
			? `local:${body.id}:${JSON.stringify(recipe)}`
			: `server:${document.id}:${body.id}:${body.hash || ''}:${view.hidden.join(',')}`;
		return { key, bodyId: body.id, hidden: view.hidden, recipe };
	}

	partialJobs(): PartialJob[] {
		const document = this.page.document as CadDocument | null;
		return (document?.bodies || []).flatMap((body) => this.page.partialJob(body) || []);
	}

	schedulePartials() {
		if (this.page.partialTimer) return;
		this.page.partialTimer = setTimeout(() => {
			this.page.partialTimer = 0;
			void this.page.refreshPartials();
		}, 0);
	}

	async refreshPartials() {
		const document = this.page.document as CadDocument | null;
		if (!document) return;
		const jobs = this.page.partialJobs();
		const wanted = new Set(jobs.map((job) => job.key));
		const kept = (this.page.partials || []).filter((partial: PartialMesh) => wanted.has(partial.key));
		if (kept.length !== (this.page.partials || []).length) this.page.partials = kept;
		const flight = (this.page.partialFlight || (this.page.partialFlight = new Set<string>())) as Set<string>;
		for (const job of jobs) {
			if (flight.has(job.key) || kept.some((partial: PartialMesh) => partial.key === job.key)) continue;
			flight.add(job.key);
			void this.page.buildPartial(document.id, job).finally(() => flight.delete(job.key));
		}
	}

	async buildPartial(documentId: string, job: PartialJob) {
		let entry: PartialMesh;
		try {
			const mesh = job.recipe
				? (await buildBody(documentId, `${job.bodyId}:shown`, job.recipe)).bodies?.[0]
				: await api('/document/' + documentId + '/shown', { method: 'POST', body: { body: job.bodyId, hidden: job.hidden } });
			entry = mesh?.indices?.length ? { key: job.key, bodyId: job.bodyId, mesh } : { key: job.key, bodyId: job.bodyId, failed: true };
		} catch (error) {
			entry = { key: job.key, bodyId: job.bodyId, failed: true };
			if (this.page.document?.id === documentId) this.page.status = `${job.bodyId} is shown whole because it could not be built without ${job.hidden.join(', ')}: ${(error as Error).message}`;
		}
		if (this.page.document?.id !== documentId) return;
		const wanted = new Set(this.page.partialJobs().map((item) => item.key));
		if (!wanted.has(job.key)) return;
		this.page.partials = [...(this.page.partials || []).filter((partial: PartialMesh) => partial.key !== job.key && wanted.has(partial.key)), entry];
	}

	sketchFeature() {
		const id = String(this.page.sketchId || this.page.selected || '');
		const owned = this.page.ownerOf(id);
		if (owned?.local) {
			const feature = (owned.instance.features || []).find((item) => item.type === 'sketch' && item.id === owned.local);
			return feature ? { ...feature, id } : null;
		}
		const features: Feature[] = this.page.document?.features || [];
		if (this.page.sketchId) return features.find((feature) => feature.type === 'sketch' && feature.id === this.page.sketchId) || null;
		return features.find((feature) => feature.type === 'sketch') || null;
	}

	endFaces() {
		const parameters = this.page.viewParameters();
		return this.page.viewFeatures()
			.filter((feature) => feature.type === 'extrude' || (!!feature.height && feature.type !== 'sphere' && feature.type !== 'torus'))
			.map((feature) => {
				const key = feature.type === 'extrude' ? feature.distance || '' : feature.height || '';
				const base = feature.z ? parameters[feature.z] || 0 : 0;
				return { id: `${feature.id}.end`, z: (parameters[key] || 0) + base };
			});
	}

	strippedMesh(body: Body, hidden: string[]): Body['mesh'] | undefined {
		const signature = `${body.id}:${body.hash || ''}:${hidden.join(',')}:${body.mesh?.indices?.length || 0}`;
		const cache = (this.page.stripped || (this.page.stripped = new Map())) as Map<string, Body['mesh'] | undefined>;
		if (cache.has(signature)) return cache.get(signature);
		const mesh = meshWithout(body.mesh, hidden);
		cache.set(signature, mesh);
		if (cache.size > 32) cache.delete(cache.keys().next().value as string);
		return mesh;
	}

	shownMesh(body: Body): Body['mesh'] {
		const document = this.page.document as CadDocument | null;
		if (!document) return body.mesh;
		const view = bodyView(body, document.features, document.bodies || [], this.page.revealed || [], this.page.concealed || []);
		if (body.mesh?.parts?.length) {
			const roots = new Set(body.mesh.parts.map((part) => part.id));
			const hiddenRoots = view.hidden.filter((id) => roots.has(id));
			const hiddenMembers = view.hidden.filter((id) => !roots.has(id));
			const dropped = meshWithoutParts(body.mesh, hiddenRoots);
			if (!hiddenMembers.length) return dropped;
			const job = this.page.partialJob(body);
			const ready = job ? (this.page.partials || []).find((partial: PartialMesh) => partial.key === job.key) : undefined;
			if (ready?.mesh) return ready.mesh;
			if (job && !ready) this.page.schedulePartials();
			return dropped || body.mesh;
		}
		if (!view.hidden.length) return this.page.leaveOutConsumed(body, body.mesh);
		if (!view.shown.length) return null;
		if (body.apart) {
			const stripped = this.page.strippedMesh(body, view.hidden);
			if (stripped !== undefined) return this.page.leaveOutConsumed(body, stripped);
		}
		const job = this.page.partialJob(body);
		const ready = job ? (this.page.partials || []).find((partial: PartialMesh) => partial.key === job.key) : undefined;
		if (ready?.mesh) return this.page.leaveOutConsumed(body, ready.mesh);
		if (job && !ready) this.page.schedulePartials();
		return this.page.leaveOutConsumed(body, body.mesh);
	}

	leaveOutConsumed(body: Body, mesh: Body['mesh']): Body['mesh'] {
		const document = this.page.document as CadDocument | null;
		if (!document || !mesh?.indices?.length) return mesh;
		const used = body.features.filter((id) => partHidden(id, document.features, document.bodies || [], this.page.revealed || [], this.page.concealed || []));
		if (!used.length) return mesh;
		const stripped = meshWithout(mesh, used);
		return stripped === undefined ? mesh : stripped;
	}

	assemblyBodies(): Body[] {
		const document = this.page.document as CadDocument | null;
		if (!document) return [];
		const concealed = new Set<string>(this.page.concealed || []);
		const rows: Body[] = [];
		for (const instance of document.instances || []) {
			if (concealed.has(instance.id)) continue;
			for (const body of instance.bodies || []) {
				if (concealed.has(`${instance.id}:${body.id}`)) continue;
				const mesh = this.page.shownInstanceMesh(instance, body);
				if (!mesh?.indices?.length) continue;
				rows.push({
					id: `${instance.id}:${body.id}`,
					name: body.name || instance.name,
					features: (body.features || []).map((featureId) => `${instance.id}:${featureId}`),
					placement: composePlacements(this.page.placeGhost === instance.id && this.page.placeRest ? this.page.placeRest : instance.placement, body.placement),
					mesh: prefixMesh(mesh, instance.id),
					...(instance.colour || body.colour ? { colour: instance.colour || body.colour } : {}),
					...(body.apart ? { apart: true } : {}),
				});
			}
		}
		return rows;
	}

	shownInstanceMesh(instance: Instance, body: Body): Body['mesh'] | null {
		const prefix = `${instance.id}:`;
		const local = (ids: string[]) => ids.filter((id) => id.startsWith(prefix)).map((id) => id.slice(prefix.length));
		const features = instance.features || [];
		const bodies = instance.bodies || [];
		const view = bodyView(body, features, bodies, local(this.page.revealed || []), local(this.page.concealed || []));
		const mesh = body.mesh;
		if (!mesh?.indices?.length) return null;
		if (!view.hidden.length) return mesh;
		if (!view.shown.length) return null;
		if (mesh.parts?.length) {
			const roots = new Set(mesh.parts.map((part) => part.id));
			const hiddenRoots = view.hidden.filter((id) => roots.has(id));
			if (!hiddenRoots.length) return mesh;
			const dropped = meshWithoutParts(mesh, hiddenRoots);
			return dropped?.indices?.length ? dropped : null;
		}
		if (body.apart) {
			const stripped = meshWithout(mesh, view.hidden);
			if (stripped === null) return null;
			if (stripped) return stripped;
		}
		return mesh;
	}

	shownBodies(taken: Set<string>): Body[] {
		return (this.page.shownParts || []).flatMap((part: { id: string; mesh?: Body['mesh']; placement?: Body['placement'] }) => {
			if (!part.mesh?.indices?.length || taken.has(part.id)) return [];
			return [{
				id: part.id,
				features: [part.id],
				placement: part.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
				mesh: part.mesh,
			} as Body];
		});
	}

	displayBodies() {
		const document = this.page.document as CadDocument | null;
		if (!document) return [];
		const concealed = new Set<string>(this.page.concealed || []);
		if (this.page.isAssembly(document)) {
			const rows = this.page.assemblyBodies();
			return rows.concat(this.page.shownBodies(new Set(rows.map((body) => body.id))));
		}
		if (!document.bodies?.length) return [];
		const parents = featureParents(document.features, document.bodies);
		const hiddenBody = (bodyId: string) => {
			if (concealed.has(bodyId)) return true;
			const body = document.bodies?.find((item) => item.id === bodyId);
			if (body && concealed.has(bodyFolder(body, document.features))) return true;
			if (!body) return false;
			const result = resultFeatureId(body, document.features, parents);
			return !!result && concealed.has(result);
		};
		const diff = document.features.find((feature) => feature.type === 'diff' && document.bodies?.some((body) => body.id === feature.tool));
		const cutShowing = !!diff?.target && !!document.mesh?.indices?.length && !concealed.has(diff.id) && !hiddenBody(String(diff.target)) && !concealed.has(String(diff.tool));
		const fused = document.bodies.flatMap((body) => {
			if (!body.mesh?.indices?.length || hiddenBody(body.id)) return [];
			if (diff && body.id === diff.tool) return [];
			if (cutShowing && body.id === diff?.target) return [];
			const preview = this.page.posePreview?.();
			const rest = preview?.bodyId === body.id ? preview.mesh : (this.page.poseGhost && this.page.poseRest?.bodyId === body.id ? this.page.poseRest.mesh : null);
			const source = rest?.indices?.length ? { ...body, mesh: rest } : body;
			const mesh = this.page.shownMesh(source);
			if (!mesh?.indices?.length) return [];
			const shown = mesh === body.mesh ? body : { ...body, mesh };
			if (this.page.placeGhost === body.id && this.page.placeRest) return [{ ...shown, placement: this.page.placeRest }];
			return [shown];
		});
		if (cutShowing && diff?.target) {
			fused.unshift({
				id: String(diff.target),
				features: document.bodies.find((body) => body.id === diff.target)?.features || [],
				placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
				mesh: document.mesh,
			} as Body);
		}
		return fused.concat(this.page.shownBodies(new Set(fused.map((body) => body.id))));
	}

	placements() {
		const document = this.page.document as CadDocument | null;
		if (!document) return [];
		const rows = [];
		const pose = (body: { id: string; placement: { x: number; y: number; z: number; rx: number; ry: number; rz: number } }, id: string, local: boolean, feature?: Feature) => ({
			id,
			bodyId: body.id,
			local,
			x: local ? (feature?.x ? Number(document.parameters[feature.x]) || 0 : 0) : body.placement.x,
			y: local ? (feature?.y ? Number(document.parameters[feature.y]) || 0 : 0) : body.placement.y,
			z: local ? (feature?.z ? Number(document.parameters[feature.z]) || 0 : 0) : body.placement.z,
			rx: body.placement.rx,
			ry: body.placement.ry,
			rz: body.placement.rz,
			anchorX: body.placement.x,
			anchorY: body.placement.y,
			anchorZ: body.placement.z,
		});
		for (const feature of document.features) {
			if (feature.type !== 'sketch' || !this.page.shapeVisible(feature.id)) continue;
			const owner = document.bodies?.find((item) => item.features.includes(feature.id));
			const shifted = sketchPose(feature, document.parameters);
			const anchor = owner?.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
			rows.push({
				id: feature.id,
				bodyId: owner?.id || feature.id,
				local: true,
				x: shifted.x,
				y: shifted.y,
				z: shifted.z,
				rx: anchor.rx,
				ry: anchor.ry,
				rz: anchor.rz,
				anchorX: anchor.x,
				anchorY: anchor.y,
				anchorZ: anchor.z,
			});
		}
		for (const feature of document.features) {
			if (!isMovableSolid(feature.type) || !this.page.shapeVisible(feature.id)) continue;
			const body = document.bodies?.find((item) => item.features.includes(feature.id));
			if (!body) continue;
			const local = solidMates(document, feature.id) > 1 || !!feature.x;
			rows.push(pose(body, feature.id, local, feature));
		}
		for (const body of document.bodies || []) {
			if (!this.page.shapeVisible(body.id)) continue;
			rows.push(pose(body, body.id, false));
			for (const feature of document.features) {
				if (!body.features.includes(feature.id) || feature.type !== 'merge') continue;
				if (!this.page.shapeVisible(feature.id)) continue;
				rows.push(pose(body, feature.id, true, feature));
			}
		}
		for (const instance of document.instances || []) {
			if ((this.page.concealed || []).includes(instance.id)) continue;
			const parameters = instance.parameters || {};
			for (const feature of instance.features || []) {
				if (feature.type !== 'sketch' || !this.page.shapeVisible(`${instance.id}:${feature.id}`)) continue;
				const owner = (instance.bodies || []).find((item) => item.features.includes(feature.id));
				const shifted = sketchPose(feature, parameters);
				const anchor = composePlacements(instance.placement, owner?.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 });
				rows.push({
					id: `${instance.id}:${feature.id}`,
					bodyId: owner ? `${instance.id}:${owner.id}` : instance.id,
					local: true,
					x: shifted.x,
					y: shifted.y,
					z: shifted.z,
					rx: anchor.rx,
					ry: anchor.ry,
					rz: anchor.rz,
					anchorX: anchor.x,
					anchorY: anchor.y,
					anchorZ: anchor.z,
				});
			}
			rows.push({
				id: instance.id,
				bodyId: instance.id,
				local: false,
				x: instance.placement.x,
				y: instance.placement.y,
				z: instance.placement.z,
				rx: instance.placement.rx,
				ry: instance.placement.ry,
				rz: instance.placement.rz,
				anchorX: instance.placement.x,
				anchorY: instance.placement.y,
				anchorZ: instance.placement.z,
			});
		}
		return rows;
	}

	async warmKernel() {
		try {
			this.page.kernelLoad = await kernelReady();
			await this.warmPart();
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	/** Build the open part into the engine so the first edit can reuse it. */
	async warmPart() {
		const current = this.page.document as CadDocument | null;

		if (!current || current.kind === 'assembly') return;
		const partId = current.id;
		try {
			for (const body of current.bodies || []) {

				if (this.page.document?.id !== partId) return;
				const planned = bodyRecipe(current as ModelDocument, body.id);
				if (!planned) continue;
				await buildBody(planned.id, body.id, planned.recipe, planned.fromStep);
			}
		} catch {
			/* The first edit reports a build failure. */
		}
	}

	async paintBody(partId: string, bodyId: string, stamp: number) {
		const current = this.page.document as CadDocument | null;
		if (!current || current.id !== partId || this.page.meshStamp !== stamp) return;
		const planned = bodyRecipe(current as ModelDocument, bodyId);
		if (!planned) return;
		try {
			const result = await buildBody(planned.id, bodyId, planned.recipe, planned.fromStep);
			const mesh = result.bodies?.[0];
			if (!mesh?.indices?.length || this.page.meshStamp !== stamp || this.page.document?.id !== partId) return;
			const bodies = (this.page.document.bodies || []).map((body) => body.id === bodyId ? { ...body, mesh } : body);
			this.page.document = { ...this.page.document, bodies };
			this.page.revision += 1;
		} catch (error) {
			if (this.page.meshStamp === stamp) this.page.error = (error as Error).message;
		}
	}

	/** Show the spinner only after the work has run for a short time. */
	markWorking(label?: string) {
		this.page.editing += 1;
		if (this.page.editing === 1) {
			this.page.workingSince = performance.now();
			const token = this.page.workingToken + 1;
			this.page.workingToken = token;
			clearTimeout(this.page.workingTimer);
			this.page.workingTimer = window.setTimeout(() => {

				if (token !== this.page.workingToken || !this.page.editing) return;
				this.page.working = true;
			}, 180);
		}
		if (label) this.page.workingLabel = label;
		else if (!this.page.workingLabel) this.page.workingLabel = 'Working…';
	}

	/** Hide the spinner as soon as the work is done. */
	clearWorking() {
		this.page.editing = Math.max(0, this.page.editing - 1);

		if (this.page.editing) return;
		clearTimeout(this.page.workingTimer);
		this.page.workingTimer = 0;
		this.page.workingToken += 1;
		this.page.working = false;
		this.page.workingLabel = '';
		this.page.workingSince = 0;
	}

	noteRebuildTiming() {
		const note = formatGeometryTimings();
		if (!note) return;
		this.page.status = note;
		try {
			if (typeof localStorage !== 'undefined' && localStorage.getItem('cad-profile') === '1') {
				console.debug('[cad-profile]', note, geometryTimings());
			}
		} catch {
			/* private browsing can block localStorage */
		}
	}

	kernelNote() {
		const kernel = this.page.document?.kernel === 'opencascade' ? 'Open CASCADE' : this.page.document?.kernel || 'Open CASCADE';
		const notes = [`${kernel}.`];
		if (this.page.user?.guest) notes.unshift('On this computer.');
		else if (this.page.offline) notes.unshift('Offline.');
		for (const feature of this.page.document?.features || []) {
			if (feature.type !== 'sketch' || typeof feature.free !== 'number' || !feature.entities?.length) continue;
			const label = feature.name || feature.id;
			notes.push(feature.free === 0 ? `${label} is fully defined.` : `${label} has ${feature.free} free.`);
		}
		return notes.join(' ');
	}
}

if (!customElements.get('cad-rebuild')) customElements.define('cad-rebuild', CadRebuild);
