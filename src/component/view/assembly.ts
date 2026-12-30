import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { api } from '@/service/Api';
import { handleFor, readPart, savePart } from '@/service/desk';
import { diskPathFor, readDiskText } from '@/service/disk';
import { driveConfigured, driveFileFor, driveFolderFor, readDriveText, rememberDriveFile, writeDriveText } from '@/service/drive';
import { knownHome, rememberHome } from '@/service/mode';
import { fastenedIds, hingePlacement } from '@/kernel/placementMath';
import { CadDocument, Feature, Instance } from '@/types/document';
import { cadFileJson, instanceGhost, nextJointId, prefixFeature, nextPartLabel } from './workspace-lib';

/**
 * @view @component CadViewAssembly
 *
 * Insert parts, update instances, and fasten them.
 */
export class CadAssembly extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewAssembly');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	isAssembly(document = this.page.document as CadDocument | null) {
		return document?.kind === 'assembly';
	}

	resolvePickId(id: string) {
		const document = this.page.document as CadDocument | null;
		if (!document?.instances?.length) return id;
		if (document.instances.some((item) => item.id === id || id.startsWith(`${item.id}:`))) return id;
		const featureId = id.split('.')[0];
		const owners = document.instances.filter((item) => (item.features || []).some((feature) => feature.id === featureId) || (item.bodies || []).some((body) => body.id === featureId || (body.features || []).includes(featureId)));
		if (owners.length === 1) return `${owners[0].id}:${featureId}`;
		return id;
	}

	linkedOp(op: { type: string; [key: string]: unknown }): Instance | null {
		if (!this.page.isAssembly()) return null;
		if (op.type === 'shown') return null;
		const raw = JSON.stringify(op);
		for (const instance of this.page.document?.instances || []) {
			if (raw.includes(`${instance.id}:`)) return instance;
		}
		return null;
	}

	partTabNote(): string {
		return 'Open this part in its own tab to change it.';
	}

	insidePart(id: string): Instance | null {
		const owned = this.page.ownerOf(id);
		return owned?.local ? owned.instance : null;
	}

	partInspectLocked(): string {
		const ids = [String(this.page.selected || ''), ...((this.page.picked || []) as string[])];
		return ids.some((id) => this.page.insidePart(id)) ? this.page.partTabNote() : '';
	}

	sourceVersions(): Record<string, number> {
		const versions: Record<string, number> = {};
		for (const item of this.page.documents || []) {
			versions[item.id] = Number(item.version) || 1;
		}
		const live = this.page.sourceLive as Record<string, number> | undefined;
		if (live) {
			for (const [id, version] of Object.entries(live)) versions[id] = version;
		}
		return versions;
	}

	/** The saved part id for an insert, following the file when a later open wrote a new id. */
	liveSourceKey(sourceId: string): string {
		const live = this.page.sourceLiveIds as Record<string, string> | undefined;

		return (sourceId && live?.[sourceId]) || sourceId;
	}

	/** Read the id currently stored in the part file linked to this insert. */
	async fileSourceId(sourceId: string, name = ''): Promise<string> {
		const fromText = (text: string) => {
			try {
				const parsed = cadFileJson(text) as { id?: string; document?: { id?: string } };
				return String(parsed.document?.id || parsed.id || '');
			} catch {
				return '';
			}
		};
		try {
			const handle = await handleFor(sourceId);
			if (handle?.kind === 'file') {
				const id = fromText(await (await handle.getFile()).text());
				if (id) return id;
			}
		} catch {
			/* The copy stored here can still name the part. */
		}
		try {
			const path = diskPathFor(sourceId);
			if (path) {
				const id = fromText(await readDiskText(path));
				if (id) return id;
			}
		} catch {
			/* The computer folder may not be open. */
		}
		try {
			const drive = driveFileFor(sourceId);
			if (drive) {
				const id = fromText(await readDriveText(drive));
				if (id) return id;
			}
		} catch {
			/* Drive may be signed out. */
		}
		if (name && this.page.computerAccess === 'ready') {
			const files = ((this.page.computerFiles || []) as { id: string; name: string }[]).filter((item) => item.name === name);
			if (files.length === 1) {
				try {
					const id = fromText(await readDiskText(files[0].id));
					if (id) return id;
				} catch {
					/* The listed file may have moved. */
				}
			}
		}
		return '';
	}

	/** The desk part this insert should follow. */
	async liveSourceId(sourceId: string, name = ''): Promise<string> {
		const fileId = await this.fileSourceId(sourceId, name);
		const listed = (this.page.documents || []) as { id: string; name: string; kind?: string }[];
		if (fileId && listed.some((item) => item.id === fileId)) return fileId;
		if (listed.some((item) => item.id === sourceId)) return sourceId;
		const named = listed.filter((item) => item.name === name);
		if (name && named.length === 1) return named[0].id;
		if (fileId) return fileId;

		return sourceId;
	}

	/** Refresh the versions used to decide whether an insert can be updated. */
	async resolveSources() {
		const versions: Record<string, number> = {};
		const ids: Record<string, string> = {};
		const listed = (this.page.documents || []) as { id: string; version?: number }[];
		if (this.page.isAssembly()) {
			const seen = new Map<string, string>();
			for (const instance of (this.page.document?.instances || []) as Instance[]) {
				const key = `${instance.source}\n${instance.name}`;
				let live = seen.get(key);
				if (live === undefined) {
					live = await this.liveSourceId(instance.source, instance.name);
					seen.set(key, live);
				}
				ids[instance.source] = live;
				const version = Number(listed.find((item) => item.id === live)?.version) || 0;
				if (version) versions[instance.source] = version;
			}
		}
		this.page.sourceLive = versions;
		this.page.sourceLiveIds = ids;
		this.page.updateTemplate();
	}

	beginInsert() {
		if (!this.page.isAssembly()) {
			this.page.status = 'Open an assembly, or create one from File, New assembly.';
			return;
		}
		this.page.importInsert = true;
		if (this.page.user?.guest && !driveConfigured()) {
			void this.page.pickComputer();
			return;
		}
		this.page.fileAsk = 'insert';
	}

	async insertPart(sourceId: string) {
		const document = this.page.document as CadDocument | null;
		if (!document || !this.page.isAssembly(document)) return;
		const assemblyHome = knownHome(document.id) || (this.page.user?.guest ? 'computer' : 'account');
		const sourceHome = this.page.filePlace === 'account' && !this.page.user?.guest ? 'account' : this.page.filePlace === 'drive' ? 'drive' : 'computer';
		if (assemblyHome !== sourceHome) {
			this.page.error = assemblyHome === 'account' ? 'Copy this part to your account before inserting it.' : assemblyHome === 'drive' ? 'Copy this part to Google Drive before inserting it.' : 'Copy this part to this computer before inserting it.';
			return;
		}
		this.page.chooser = false;
		this.page.inserting = false;
		try {
			const source = this.page.driveFile(sourceId) ? (await this.page.openDrive(sourceId)).id : this.page.diskFile(sourceId) ? (await this.page.openDisk(sourceId)).id : sourceId;
			const next = await api('/document/' + document.id + '/insert', { method: 'POST', body: { source, version: document.version } });
			this.page.takeServer(document.id, next);
			const instance = (next.instances || []).slice(-1)[0];
			if (instance) {
				this.page.selected = instance.id;
				this.page.picked = [instance.id];
			}
			this.page.status = instance ? `Inserted ${instance.name}.` : 'Inserted part.';
			await this.page.refreshDocuments();
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	async updateInstance(instanceId: string, quiet = false) {
		const document = this.page.document as CadDocument | null;
		if (!document || !this.page.isAssembly(document)) return;
		try {
			const instance = (document.instances || []).find((item) => item.id === instanceId);
			const source = instance ? await this.liveSourceId(instance.source, instance.name) : '';
			const next = await api('/document/' + document.id + '/instance', { method: 'POST', body: { instance: instanceId, source, version: document.version } });
			this.page.takeServer(document.id, next);
			if (!quiet) this.page.status = 'Updated from the saved part.';
			await this.page.refreshDocuments();
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	async rememberPartTrees() {
		const assembly = this.page.document as CadDocument | null;
		if (!assembly || !this.page.isAssembly(assembly)) return;
		for (const instance of [...(assembly.instances || [])]) {
			if (this.page.document?.id !== assembly.id) return;
			const missingTree = !instance.features;
			const missingMesh = (instance.bodies || []).some((body) => !body.mesh?.indices?.length)
				|| (!(instance.bodies || []).length && !!(instance.features || []).length);
			if (!missingTree && !missingMesh) continue;
			try {
				const source = await api('/document/' + await this.liveSourceId(instance.source, instance.name)) as CadDocument;
				if (this.page.document?.id !== assembly.id) return;
				// Empty meshes need a refill even when the part file was reopened at a new version.
				if (!missingMesh && Number(source.version) !== instance.version) continue;
				await this.page.updateInstance(instance.id, true);
			} catch {
				/* The part file is not on this computer. The copied tree can still be built. */
			}
		}
		if (this.page.document?.id !== assembly.id || !this.page.document) return;
		const missing = (this.page.document.instances || []).some((instance) => (instance.features || []).length && (instance.bodies || []).some((body) => body.features?.length && !body.mesh?.indices?.length));
		if (!missing) return;
		this.page.markWorking('Opening assembly…');
		try {
			const { refillAssemblyMeshes } = await import('@/kernel/Plate');
			const filled = await refillAssemblyMeshes(this.page.document);
			if (!filled || this.page.document?.id !== assembly.id) return;
			this.page.document = { ...this.page.document, instances: [...(this.page.document.instances || [])] };
			this.page.revision += 1;
			await this.page.keepAssemblyMeshes(this.page.document);
		} finally {
			this.page.clearWorking();
		}
	}

	async keepAssemblyMeshes(document: CadDocument) {
		if (knownHome(document.id) === 'account') return;
		const part = await readPart('guest', document.id);
		if (!part?.document) return;
		await savePart({ ...part, document, name: document.name, updated: document.updated || part.updated });
	}

	async addAssemblyPart() {
		const assembly = this.page.document as CadDocument | null;
		if (!assembly || !this.page.isAssembly(assembly)) {
			this.page.status = 'Open an assembly first.';
			return;
		}
		const label = nextPartLabel(assembly);
		const fileName = `${assembly.name} - ${label}`.trim().slice(0, 120);
		try {
			const created = await api('/documents', { method: 'POST', body: { kind: 'blank', name: fileName } }) as CadDocument;
			const home = knownHome(assembly.id) || (this.page.user?.guest ? 'computer' : 'account');
			rememberHome(created.id, home);
			if (home === 'account') {
				const listed = (this.page.documents || []).find((item: { id: string; folder?: string }) => item.id === assembly.id);
				const folder = listed?.folder || '';
				if (folder) await this.page.fileApi('/document/' + created.id + '/folder', { method: 'POST', body: { folder } });
			}
			if (home === 'drive') {
				const folder = driveFolderFor(assembly.id);
				const text = await this.page.localPartText(created.id, created.name);
				const file = await writeDriveText(folder, created.name, text);
				rememberDriveFile(created.id, file, folder);
			}
			await this.page.refreshDocuments();
			const before = (this.page.document?.instances || []).length;
			this.page.filePlace = home === 'account' && !this.page.user?.guest ? 'account' : home === 'drive' ? 'drive' : 'computer';
			await this.page.insertPart(created.id);
			if ((this.page.document?.instances || []).length > before) this.page.status = `Added ${fileName}. Open it in its own tab to model it.`;
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	ownerOf(id: string): { instance: Instance; local: string } | null {
		if (!id || !this.page.isAssembly()) return null;
		for (const instance of this.page.document?.instances || []) {
			if (id === instance.id) return { instance, local: '' };
			const prefix = `${instance.id}:`;
			if (id.startsWith(prefix)) return { instance, local: id.slice(prefix.length) };
		}
		return null;
	}

	linkedInstance(): Instance | null {
		const selected = this.page.ownerOf(String(this.page.selected || ''));
		if (selected) return selected.instance;
		const sketch = this.page.ownerOf(String(this.page.sketchId || ''));
		if (sketch) return sketch.instance;
		const instances = this.page.document?.instances || [];
		return instances.length === 1 ? instances[0] : null;
	}

	partStale(instance: Instance): boolean {
		const known = Number(this.page.sourceVersions()[instance.source] || 0);

		return known > 0 && known !== instance.version;
	}

	partView(instance: Instance): CadDocument {
		return {
			id: instance.source,
			name: instance.name,
			kind: 'part',
			version: instance.version,
			parameters: { ...(instance.parameters || {}) },
			features: instance.features || [],
			bodies: instance.bodies || [],
			folders: instance.folders || [],
			muted: instance.muted,
			rollback: instance.rollback,
		} as CadDocument;
	}

	viewFeatures(): Feature[] {
		const document = this.page.document as CadDocument | null;
		if (!document) return [];
		if (!this.page.isAssembly(document)) return document.features || [];
		const features = [...(document.features || [])];
		for (const instance of document.instances || []) {
			for (const feature of instance.features || []) features.push(prefixFeature(feature, instance.id));
		}
		return features;
	}

	viewParameters(): Record<string, number> {
		const document = this.page.document as CadDocument | null;
		if (!document || !this.page.isAssembly(document)) {
			const sketch = this.page.sketchFeature();
			const owned = sketch ? this.page.ownerOf(String(sketch.id || '')) : null;
			if (owned?.instance.parameters) return owned.instance.parameters;
			return (document?.parameters || {}) as Record<string, number>;
		}
		const parameters: Record<string, number> = { ...(document.parameters || {}) };
		for (const instance of document.instances || []) {
			for (const [key, value] of Object.entries(instance.parameters || {})) parameters[`${instance.id}:${key}`] = value;
		}
		const active = this.page.ownerOf(String(this.page.sketchId || '')) || this.page.ownerOf(String(this.page.selected || ''));
		if (active?.instance.parameters) Object.assign(parameters, active.instance.parameters);
		return parameters;
	}

	shapeDocument(): CadDocument | null {
		const document = this.page.document as CadDocument | null;
		if (!document || !this.page.isAssembly(document)) return document;
		return { ...document, features: this.page.viewFeatures(), bodies: this.page.assemblyBodies(), parameters: this.page.viewParameters() };
	}

	armAssemblyPlacer(id: string) {
		const document = this.page.document as CadDocument | null;
		const instance = document?.instances?.find((item) => item.id === id);
		const mesh = instance ? instanceGhost(instance) : null;
		if (!document || !instance || !mesh) {
			this.page.placer = null;
			return;
		}
		const hidden = new Set<string>(this.page.concealed || []);
		const company = [];
		for (const mateId of fastenedIds(document.joints || [], id)) {
			if (hidden.has(mateId)) continue;
			const mate = document.instances?.find((item) => item.id === mateId);
			const mateMesh = mate ? instanceGhost(mate) : null;
			if (!mate || !mateMesh) continue;
			company.push({ id: mate.id, mesh: mateMesh });
		}
		this.page.placer = { id, mesh, local: false, spin: { rx: 0, ry: 0, rz: 0 }, company };
	}

	onHinge(detail: { id?: string; angle?: number; axis?: string; play?: boolean; clear?: boolean; seconds?: number }) {
		const document = this.page.document as CadDocument | null;
		if (!document || !this.page.isAssembly(document)) return;
		const joint = (document.joints || []).find((item) => item.id === detail.id);
		if (!joint) return;
		if (detail.clear) {
			this.page.stopMotion();
			void this.page.sendArrange({ type: 'joint', id: joint.id, a: joint.a, b: joint.b, hinge: null });
			this.page.status = 'The hinge is off. The parts move together from here.';
			return;
		}
		const hinge = this.page.hingeOf(document, joint, detail);
		if (!hinge) return;
		this.page.document = { ...document, joints: (document.joints || []).map((item) => item.id === joint.id ? { ...item, hinge } : item) };
		if (detail.play === false) return;
		this.page.playHinge(joint.b, joint.id, hinge, detail.seconds);
	}

	hingeOf(document: CadDocument, joint: { id: string; a: string; b: string; hinge?: { axis: 'x' | 'y' | 'z'; angle: number; pivot: { x: number; y: number; z: number }; rest: { x: number; y: number; z: number; rx: number; ry: number; rz: number } } }, detail: { angle?: number; axis?: string }) {
		const axis = detail.axis === 'x' || detail.axis === 'y' || detail.axis === 'z' ? detail.axis : joint.hinge?.axis || 'z';
		const raw = detail.angle === undefined ? joint.hinge?.angle ?? 90 : Number(detail.angle);
		if (!Number.isFinite(raw)) return null;
		const angle = Math.max(-360, Math.min(360, raw));
		if (joint.hinge) return { ...joint.hinge, axis, angle };
		const ground = (document.instances || []).find((item) => item.id === joint.a);
		const driven = (document.instances || []).find((item) => item.id === joint.b);
		if (!ground || !driven) return null;
		return {
			axis,
			angle,
			pivot: { x: ground.placement.x || 0, y: ground.placement.y || 0, z: ground.placement.z || 0 },
			rest: {
				x: driven.placement.x || 0,
				y: driven.placement.y || 0,
				z: driven.placement.z || 0,
				rx: driven.placement.rx || 0,
				ry: driven.placement.ry || 0,
				rz: driven.placement.rz || 0,
			},
		};
	}

	playHinge(instanceId: string, jointId: string, hinge: { axis: 'x' | 'y' | 'z'; angle: number; pivot: { x: number; y: number; z: number }; rest: { x: number; y: number; z: number; rx: number; ry: number; rz: number } }, seconds?: number) {
		this.page.stopMotion();
		const documentId = this.page.document?.id || '';
		const duration = Math.min(30000, Math.max(200, (Number(seconds) || 3) * 1000));
		const run = this.page.motionRun;
		let started = 0;
		this.page.playing = true;
		const tick = (now: number) => {
			if (this.page.motionRun !== run || !this.page.document || this.page.document.id !== documentId) {
				if (this.page.motionRun === run) this.page.playing = false;
				return;
			}
			if (!started) started = now;
			const along = Math.min(1, (now - started) / duration);
			this.page.showHinge(instanceId, hinge, hinge.angle * along);
			if (along < 1) {
				this.page.motionFrame = requestAnimationFrame(tick);
				return;
			}
			this.page.motionFrame = 0;
			const joint = (this.page.document.joints || []).find((item) => item.id === jointId);
			if (!joint) {
				this.page.playing = false;
				return;
			}
			this.page.status = `The hinge is at ${hinge.angle}°. This is the motion, not a stress result.`;
			void this.page.sendArrange({ type: 'joint', id: joint.id, a: joint.a, b: joint.b, hinge }).finally(() => {
				if (this.page.motionRun !== run) return;
				this.page.playing = false;
				void this.page.catchLive();
			});
		};
		this.page.showHinge(instanceId, hinge, 0);
		this.page.status = `Playing the hinge to ${hinge.angle}° over ${Math.round(duration / 100) / 10}s.`;
		this.page.motionFrame = requestAnimationFrame(tick);
	}

	showHinge(instanceId: string, hinge: { axis: 'x' | 'y' | 'z'; angle: number; pivot: { x: number; y: number; z: number }; rest: { x: number; y: number; z: number; rx: number; ry: number; rz: number } }, angle: number) {
		const document = this.page.document as CadDocument | null;
		if (!document) return;
		const pose = hingePlacement(hinge.rest, hinge.pivot, hinge.axis, angle);
		this.page.document = {
			...document,
			instances: (document.instances || []).map((item) => item.id === instanceId ? { ...item, placement: { x: pose.x, y: pose.y, z: pose.z, rx: pose.rx, ry: pose.ry, rz: pose.rz } } : item),
		};
	}

	stopMotion() {
		if (this.page.motionFrame) cancelAnimationFrame(this.page.motionFrame);
		this.page.motionFrame = 0;
		this.page.motionRun = (this.page.motionRun || 0) + 1;
		this.page.playing = false;
	}

	fastenParts(a: string, b: string) {
		const document = this.page.document as CadDocument | null;
		if (!document || !this.page.isAssembly(document) || !a || !b || a === b) return;
		if (fastenedIds(document.joints || [], a).includes(b)) {
			this.page.status = 'Those parts already move together.';
			return;
		}
		const instances = document.instances || [];
		if (!instances.some((item) => item.id === a) || !instances.some((item) => item.id === b)) return;
		const id = nextJointId(document.joints);
		this.page.document = { ...document, joints: [...(document.joints || []), { id, a, b }] };
		this.page.selected = id;
		this.page.picked = [id];
		const name = (part: string) => instances.find((item) => item.id === part)?.name || part;
		this.page.status = `${name(a)} is fastened to ${name(b)}. Move either one and the other follows.`;
		void this.page.sendArrange({ type: 'joint', id, a, b });
	}

	unfasten(id: string) {
		const document = this.page.document as CadDocument | null;
		const joint = document?.joints?.find((item) => item.id === id);
		if (!document || !joint) return;
		const joints = (document.joints || []).filter((item) => item.id !== id);
		const next = { ...document };
		if (joints.length) next.joints = joints;
		else delete next.joints;
		this.page.document = next;
		if (this.page.selected === id) {
			this.page.selected = '';
			this.page.picked = [];
		}
		this.page.status = 'The joint is gone. The parts move on their own.';
		void this.page.sendArrange({ type: 'joint', id, a: joint.a, b: joint.b, remove: true });
	}
}

if (!customElements.get('cad-assembly')) customElements.define('cad-assembly', CadAssembly);
