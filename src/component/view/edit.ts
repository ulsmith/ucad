import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { api } from '@/service/Api';
import { resetGeometryAsked } from '@/kernel/Geometry';
import { settledPose } from '@/kernel/compoundMove';
import { roundMeasure } from '@/kernel/measure';
import { addShape, bodiesForParameters, hostOf, isDroppedShape } from '@/library/localShape';
import { enqueueOp } from '@/service/queue';
import { placementMatrix } from '@/kernel/placementMath';
import { draftShape, findItem, itemFields, itemName, itemOwning, itemRef, layoutSketch, parseItemRef } from '@/library/sketchItems';
import { Body, CadDocument, ConfigurationRow, Feature } from '@/types/document';
import { sketchRole, configurationRows, nextConfigurationId } from './workspace-lib';

/**
 * @view @component CadViewEdit
 *
 * Commands, rebuilds, parameters, and versions.
 */
export class CadEdit extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewEdit');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	openDrawing() {
		if (!this.page.document) {
			this.page.status = 'Open a part to draw it.';
			return;
		}
		this.page.drawing = !this.page.drawing;
		this.page.status = this.page.drawing ? 'Drawing. Third angle, one view at a time, sizes in millimetres.' : this.page.kernelNote();
	}

	closeDrawing() {
		this.page.drawing = false;
		this.page.status = this.page.kernelNote();
	}

	runCommand(command: string) {
		if (command === 'drawing') {
			this.page.openDrawing();
			return;
		}
		if (this.page.isAssembly()) {
			const count = this.page.document?.instances?.length || 0;
			this.page.status = count ? this.page.partTabNote() : 'Add a new part, or insert one you have saved.';
			return;
		}
		if (command === 'merge' || command === 'diff' || command === 'intersect') {
			this.page.combine(command);
			return;
		}
		this.page.compoundPick = '';
		this.page.compoundAnchor = '';
		this.page.noteUse(command);
		const follow = (body: Record<string, unknown>) => {
			void this.page.runFeature(body).then((ok) => { if (ok) this.page.advanceGuide(command); }, () => undefined);
		};
		if (command === 'new') follow({ command: 'extrude', mode: 'new', ...this.page.sketchTarget() });
		else if (command === 'both') follow({ command: 'extrude', extent: 'both', ...this.page.sketchTarget() });
		else if (command === 'until') {
			const until = String(this.page.face || '');
			if (!until) {
				this.page.status = 'Pick a flat face, then extrude to it.';
				return;
			}
			const toward = this.page.faceNormal();
			follow({ command: 'extrude', extent: 'face', until, ...(toward ? { toward } : {}), ...this.page.sketchTarget() });
		}
		else if (command === 'shell') follow({ command, face: String(this.page.face || ''), ...(this.page.selected ? { target: String(this.page.selected) } : {}) });
		else if (command === 'slice') follow({ command, ...(this.page.selected ? { target: String(this.page.selected) } : {}) });
		else if (command === 'sheet' || command === 'bend' || command === 'flat') follow({ command, ...this.page.sketchTarget(), ...(this.page.selected ? { target: String(this.page.selected) } : {}) });
		else if (command === 'fillet' || command === 'chamfer') {
			if (this.page.edgePick === command) {
				this.page.stopEdge();
				this.page.status = this.page.kernelNote();
			} else this.page.beginEdge(command);
			return;
		}
		else if (command === 'loft') {
			const open = (this.page.picked || []).filter((id: string) => sketchRole(this.page.document?.features?.find((item: Feature) => item.id === id)) === 'open');
			if (open.length > 1) {
				this.page.status = 'A loft takes one guide rail. Leave one open sketch selected.';
				return;
			}
			follow({ command, ...this.page.loftTarget() });
		}
		else if (command === 'sweep') follow({ command, ...this.page.sweepTarget() });
		else follow({ command, ...(command === 'extrude' || command === 'revolve' ? this.page.sketchTarget() : {}) });
	}

	mirrorSketch() {
		const sketch = this.page.sketchFeature();
		if (!sketch || sketch.type !== 'sketch') {
			this.page.status = 'Start a sketch first.';
			return;
		}
		const ids = new Set<string>();
		const take = (ref: string) => {
			const parsed = parseItemRef(ref);
			if (parsed?.sketch === sketch.id) ids.add(parsed.item);
		};
		for (const id of [...(this.page.picked || []), this.page.selected]) take(String(id || ''));
		for (const id of [...(this.page.selection?.entities || []), ...(this.page.selection?.points || [])]) {
			const owner = itemOwning(sketch, String(id || ''));
			if (owner) ids.add(owner.id);
		}
		const items = (sketch.items || []).filter((item) => ids.has(item.id));
		if (!items.length) {
			this.page.status = 'Select the shapes to mirror. Select a line with them to mirror across that line.';
			return;
		}
		const lines = items.filter((item) => item.kind === 'line');
		const shapes = items.filter((item) => item.kind !== 'line');
		if (lines.length > 1 && shapes.length) {
			this.page.status = 'Select one line to mirror across.';
			return;
		}
		const axis = lines.length === 1 && shapes.length ? lines[0].id : '';
		const mirror = axis ? shapes.map((item) => item.id) : items.map((item) => item.id);
		this.page.commit({ sketch: { mirror: { items: mirror, ...(axis ? { axis } : {}) } } });
	}

	sweepTarget(): { sketches?: string[] } {
		const ids: string[] = [];
		const take = (id: string) => {
			if (!id || ids.includes(id)) return;
			if (this.page.partFeature(id)?.type === 'sketch') ids.push(id);
		};
		for (const id of this.page.picked || []) take(String(id || ''));
		take(String(this.page.sketchTarget().sketch || ''));
		return ids.length ? { sketches: ids.slice(0, 8) } : {};
	}

	loftTarget(): { sketches?: string[]; guide?: string } {
		const closed: string[] = [];
		const open: string[] = [];
		for (const id of this.page.picked || []) {
			const feature = this.page.partFeature(id);
			const role = sketchRole(feature);
			if (role === 'closed') closed.push(id);
			else if (role === 'open') open.push(id);
		}
		const guide = open[0] ? { guide: open[0] } : {};
		if (closed.length >= 2) return { sketches: closed.slice(0, 8), ...guide };
		const one = closed[0] || this.page.sketchTarget().sketch;
		return { ...(one ? { sketches: [one] } : {}), ...guide };
	}

	partFeature(id: string): Feature | undefined {
		const owned = this.page.ownerOf(id);
		if (owned?.local) return (owned.instance.features || []).find((item) => item.id === owned.local);
		return this.page.document?.features?.find((item: Feature) => item.id === id);
	}

	sketchTarget(): { sketch?: string } {
		const selected = String(this.page.selected || '');
		if (this.page.partFeature(selected)?.type === 'sketch') return { sketch: selected };
		if (this.page.sketchId) return { sketch: String(this.page.sketchId) };
		return {};
	}

	faceNormal(): [number, number, number] | null {
		const document = this.page.document as CadDocument | null;
		const triangle = this.page.faceTriangle;
		const face = String(this.page.face || '');
		if (!document || !face || !Number.isInteger(triangle) || (triangle as number) < 0) return null;
		const index = triangle as number;
		const body = (document.bodies || []).find((item) => item.mesh?.groups?.some((group) => group.id === face));
		const mesh = body?.mesh;
		if (!mesh || index + 2 >= mesh.indices.length) return null;
		const corner = (slot: number) => {
			const vertex = Number(mesh.indices[slot]) * 3;
			return [Number(mesh.positions[vertex]), Number(mesh.positions[vertex + 1]), Number(mesh.positions[vertex + 2])];
		};
		const a = corner(index);
		const b = corner(index + 1);
		const c = corner(index + 2);
		const ux = b[0] - a[0];
		const uy = b[1] - a[1];
		const uz = b[2] - a[2];
		const vx = c[0] - a[0];
		const vy = c[1] - a[1];
		const vz = c[2] - a[2];
		const local = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
		const matrix = placementMatrix(body?.placement);
		return [
			matrix[0] * local[0] + matrix[1] * local[1] + matrix[2] * local[2],
			matrix[4] * local[0] + matrix[5] * local[1] + matrix[6] * local[2],
			matrix[8] * local[0] + matrix[9] * local[1] + matrix[10] * local[2],
		];
	}

	workingInto(): string {
		const document = this.page.document as CadDocument | null;
		if (!document) return '';
		const bodies = document.bodies || [];
		const features = document.features || [];
		const chosen = this.page.bodyOf(bodies, features, String(this.page.selected || '')) || this.page.bodyOfFace(bodies);
		if (chosen) {
			this.page.activeBody = chosen;
			return chosen;
		}
		if (this.page.activeBody && bodies.some((body) => body.id === this.page.activeBody)) return this.page.activeBody;
		return bodies[bodies.length - 1]?.id || '';
	}

	bodyOf(bodies: Body[], features: Feature[], id: string): string {
		if (!id) return '';
		const host = hostOf(features, bodies, id);
		if (host) return host.body.id;
		const ref = parseItemRef(id);
		if (!ref) return '';
		return hostOf(features, bodies, ref.sketch)?.body.id || '';
	}

	featureBody(body: Record<string, unknown>): string {
		const document = this.page.document as CadDocument | null;
		const ids = [body.sketch, ...(Array.isArray(body.sketches) ? body.sketches : [])].filter((id): id is string => typeof id === 'string' && !!id);
		for (const id of ids) {
			const host = document?.bodies?.find((item) => item.features.includes(id));
			if (host) return host.id;
		}
		return this.page.workingInto();
	}

	bodyOfFace(bodies: Body[]): string {
		const face = String(this.page.face || '');
		if (!face) return '';
		const body = bodies.find((item) => item.mesh?.groups?.some((group) => group.id === face) || item.features.some((id) => face.startsWith(`${id}.`)));
		return body?.id || '';
	}

	async runFeature(body: Record<string, unknown>) {
		const command = String(body.command || '');
		const labels: Record<string, string> = {
			merge: 'Merging…',
			diff: 'Cutting…',
			intersect: 'Intersecting…',
			fillet: 'Rounding…',
			chamfer: 'Chamfering…',
			shell: 'Shelling…',
			extrude: 'Extruding…',
			cut: 'Cutting…',
			revolve: 'Revolving…',
			sweep: 'Sweeping…',
			loft: 'Lofting…',
			pattern: 'Patterning…',
			mirror: 'Mirroring…',
			slice: 'Slicing…',
		};
		if (labels[command] || (!isDroppedShape(command) && command && command !== 'sketch' && command !== 'box')) {
			this.page.workingLabel = labels[command] || `Working on ${command}…`;
		}
		return this.page.enqueueEdit(() => this.page.applyFeature(body));
	}

	async applyFeature(body: Record<string, unknown>): Promise<boolean> {
		if (!this.page.document) return false;
		await this.page.drainQueue();
		if (!this.page.document) return false;
		if (this.page.isAssembly()) {
			this.page.status = this.page.partTabNote();
			return false;
		}
		const command = String(body.command || '');
		if (isDroppedShape(command) && !body.distance && !body.radius) {
			await this.page.runShape(command);
			return true;
		}
		const version = this.page.document.version ?? 1;
		const compound = command === 'merge' || command === 'diff' || command === 'intersect';
		const into = compound ? '' : typeof body.into === 'string' && body.into ? String(body.into) : this.page.featureBody(body);
		const sent = into ? { ...body, into } : body;
		try {
			const document = await api('/document/' + this.page.document.id + '/feature', { method: 'POST', body: { ...sent, version } });
			const tabs = (this.page.tabs || []).map((tab) => tab.id === document.id ? { id: document.id, name: document.name } : tab);
			this.page.tabs = tabs;
			this.page.document = document;
			this.page.forgetMissing(document);
			this.page.error = '';
			this.page.revision += 1;
			if (body.command === 'sketch' || body.command === 'box') {
				const sketches = document.features.filter((feature: Feature) => feature.type === 'sketch');
				this.page.sketchId = sketches.length ? sketches[sketches.length - 1].id : '';
				this.page.selected = this.page.sketchId;
				this.page.picked = this.page.selected ? [this.page.selected] : [];
				if (body.command === 'sketch' && this.page.sketchId) {
					this.page.sketching = true;
					this.page.releaseSketchTool();
				}
			} else {
				const added = document.features[document.features.length - 1];
				this.page.selected = added?.id || '';
				this.page.picked = this.page.selected ? [this.page.selected] : [];
				this.page.tool = 'select';
				this.page.sketching = false;
			}
			if (body.command === 'bend' || body.command === 'flat') {
				const sheet = document.features.find((feature: Feature) => feature.type === 'sheet' && feature.id === String(body.target || ''))
					|| [...document.features].reverse().find((feature: Feature) => feature.type === 'sheet');
				if (sheet) {
					this.page.selected = sheet.id;
					this.page.picked = [sheet.id];
				}
			}
			if (body.command === 'shell') {
				const opened = document.features.find((feature: Feature) => feature.id === this.page.selected);
				const bottom = String(opened?.face || '').endsWith('.start');
				this.page.status = `Opened the ${bottom ? 'bottom' : 'top'}. The wall is the thickness that stays.`;
			} else if (body.command === 'slice') this.page.status = 'Slice. Start and end are degrees around the axis, turning counter-clockwise. Pivot moves where the axis passes through. Slice again to cut another wedge.';
			else if (body.command === 'sheet') this.page.status = 'Sheet. Bend folds it across the sketch. Flat pattern shows the blank.';
			else if (body.command === 'bend') this.page.status = 'Bend added. The side past the line lifts by the angle.';
			else if (body.command === 'flat') {
				const sheet = document.features.find((feature: Feature) => feature.id === this.page.selected);
				this.page.status = sheet?.flat ? 'Flat pattern. The bends are off.' : 'Folded sheet.';
			} else this.page.status = this.page.sketching ? this.page.sketchHint() : this.page.kernelNote();
			await this.page.refreshDocuments();
			return true;
		} catch (error) {
			if (await this.page.conflicted(error)) return false;
			if (await this.page.keepLocal(error, version, { type: 'feature', command: sent })) return false;
			this.page.error = (error as Error).message;
			return false;
		}
	}

	async runShape(command: string) {
		if (!this.page.document) return;
		const version = this.page.document.version ?? 1;
		const into = this.page.workingInto();
		const preview = addShape(this.page.document, command, into);
		const stamp = ++this.page.meshStamp;
		this.page.document = preview.document;
		this.page.selected = preview.featureId;
		this.page.picked = preview.featureId ? [preview.featureId] : [];
		this.page.tool = 'select';
		this.page.error = '';
		this.page.revision += 1;
		this.page.touchPart();
		const painted = this.page.paintBody(preview.document.id, preview.bodyId, stamp);
		try {
			const document = await api('/document/' + preview.document.id + '/feature', { method: 'POST', body: { command, version, ...(into ? { into } : {}) } });
			const tabs = (this.page.tabs || []).map((tab) => tab.id === document.id ? { id: document.id, name: document.name } : tab);
			this.page.tabs = tabs;
			this.page.document = document;
			this.page.selected = document.features[document.features.length - 1]?.id || preview.featureId;
			this.page.picked = this.page.selected ? [this.page.selected] : [];
			this.page.error = '';
			this.page.revision += 1;
			this.page.status = this.page.kernelNote();
			await this.page.refreshDocuments();
		} catch (error) {
			if (await this.page.conflicted(error)) return;
			if (this.page.unreachable(error)) {
				await painted;
				await enqueueOp(preview.document.id, version, { type: 'feature', command: into ? { command, into } : { command } });
				if (this.page.document?.id === preview.document.id) this.page.document = { ...this.page.document, version: version + 1 };
				this.page.status = 'Kept on this computer. It will sync when the server is back.';
				this.page.scheduleSync();
				return;
			}
			this.page.error = (error as Error).message;
		}
	}

	addConfiguration() {
		const document = this.page.document as CadDocument | null;
		if (!document || document.kind === 'assembly') return;
		const current = { ...document.parameters };
		let rows = configurationRows(document).map((row) => row.id === document.configurations?.active ? { ...row, values: { ...current } } : row);
		const active = rows.length ? (document.configurations?.active || rows[0].id) : 'config-1';
		if (!rows.length) rows = [{ id: 'config-1', name: 'Version 1', values: { ...current } }];
		const id = nextConfigurationId(rows);
		rows = [...rows, { id, name: `Version ${rows.length + 1}`, values: { ...current } }];
		void this.page.applyConfigurations({ active, rows, parameters: current });
	}

	useConfiguration(id: string) {
		const document = this.page.document as CadDocument | null;
		if (!document?.configurations || document.configurations.active === id) return;
		const current = { ...document.parameters };
		const rows = configurationRows(document).map((row) => row.id === document.configurations?.active ? { ...row, values: { ...current } } : row);
		const target = rows.find((row) => row.id === id);
		if (!target) return;
		const parameters = { ...current, ...target.values };
		void this.page.applyConfigurations({ active: id, rows: rows.map((row) => row.id === id ? { ...row, values: { ...parameters } } : row), parameters });
	}

	renameConfiguration(id: string, name: string) {
		const document = this.page.document as CadDocument | null;
		const label = name.trim().slice(0, 80);
		if (!document?.configurations || !label) return;
		const rows = configurationRows(document).map((row) => row.id === id ? { ...row, name: label } : row);
		if (rows.find((row) => row.id === id)?.name === document.configurations.rows.find((row) => row.id === id)?.name) return;
		void this.page.applyConfigurations({ active: document.configurations.active, rows, parameters: { ...document.parameters } });
	}

	removeConfiguration(id: string) {
		const document = this.page.document as CadDocument | null;
		if (!document?.configurations || document.configurations.active === id) return;
		const rows = configurationRows(document).filter((row) => row.id !== id);
		if (rows.length <= 1) void this.page.applyConfigurations({ active: '', rows: [], parameters: { ...document.parameters } });
		else void this.page.applyConfigurations({ active: document.configurations.active, rows, parameters: { ...document.parameters } });
	}

	applyConfigurations(detail: { active?: string; rows?: ConfigurationRow[]; parameters?: Record<string, number> }) {
		clearTimeout(this.page.parameterTimer);
		const rows = Array.isArray(detail?.rows) ? detail.rows : [];
		const active = String(detail?.active || '');
		const asked = detail?.parameters || {};
		return this.page.enqueueEdit(async () => {
			if (this.page.pendingParameters) await this.page.sendParameters();
			const document = this.page.document as CadDocument | null;
			if (!document || document.kind === 'assembly') return;
			const parameters = { ...document.parameters, ...asked };
			const next: CadDocument = { ...document, parameters };
			if (rows.length) next.configurations = { active, rows };
			else delete next.configurations;
			this.page.document = next;
			const name = rows.find((row) => row.id === active)?.name;
			this.page.status = rows.length ? `Showing ${name || 'this version'}.` : 'This part has one version.';
			await this.page.drainQueue();
			if (!this.page.document) return;
			const id = this.page.document.id;
			const version = this.page.document.version ?? 1;
			const op = { type: 'configurations', active, rows, parameters };
			try {
				const remote = await api('/document/' + id, { method: 'PATCH', body: { version, op } });
				this.page.takeServer(id, remote, true);
				if (this.page.document?.id === id && !remote.configurations) {
					const cleared = { ...this.page.document };
					delete cleared.configurations;
					this.page.document = cleared;
				}
			} catch (error) {
				if (await this.page.conflicted(error)) return;
				if (await this.page.keepLocal(error, version, op)) return;
				this.page.error = (error as Error).message;
			}
		});
	}

	beginEdge(kind: 'fillet' | 'chamfer', featureId = '') {
		if (this.page.isAssembly()) {
			this.page.status = this.page.partTabNote();
			return;
		}
		if (this.page.sketching) {
			this.page.status = 'Finish the sketch before picking an edge.';
			return;
		}
		const selected = (this.page.document as CadDocument | null)?.features?.find((feature) => feature.id === this.page.selected);
		this.page.edgePick = kind;
		this.page.edgeFeature = featureId || (selected?.type === kind ? selected.id : '');
		this.page.tool = 'select';
		this.page.measuring = false;
		this.page.measurePoints = [];
		this.page.measureText = '';
		this.page.status = kind === 'fillet'
			? 'Click an edge to round it. Each edge keeps its own radius, and it stays on that one part. Escape leaves this.page.'
			: 'Click an edge to chamfer it. Each edge keeps its own distance, and it stays on that one part. Escape leaves this.page.';
	}

	stopEdge() {
		this.page.edgePick = '';
		this.page.edgeFeature = '';
	}

	async sendEdge(op: { type: 'edge' | 'unedge' | 'edgemode'; kind?: 'fillet' | 'chamfer'; at?: number[]; [key: string]: unknown }) {
		if (this.page.isAssembly()) {
			this.page.status = this.page.partTabNote();
			return;
		}
		return this.page.enqueueEdit(async () => {
			if (!this.page.document) return;
			await this.page.drainQueue();
			if (!this.page.document) return;
			const id = this.page.document.id;
			const version = this.page.document.version ?? 1;
			const owner = op.type === 'unedge' ? String((this.page.document.features.find((item) => item.id === op.feature) as { edge?: string } | undefined)?.edge || '').split('.')[0] : '';
			try {
				const remote = await api('/document/' + id, { method: 'PATCH', body: { version, op } });
				this.page.takeServer(id, remote, true);
				const features: Feature[] = remote.features || [];
				if (op.type === 'edge' && op.at) {
					const at = op.at;
					const found = features.find((feature) => feature.type === op.kind && feature.edges?.some((edge) => Math.hypot(edge.at[0] - at[0], edge.at[1] - at[1], edge.at[2] - at[2]) < 0.05));
					if (found) {
						this.page.selected = found.id;
						this.page.picked = [found.id];
						this.page.edgeFeature = found.id;
						const count = found.edges?.length || 0;
						this.page.status = `${found.name || found.id} has ${count} ${count === 1 ? 'edge' : 'edges'}. Click another, or Escape to leave.`;
					}
				} else if (op.type === 'unedge' && !features.some((feature) => feature.id === op.feature)) {
					this.page.selected = owner && features.some((item) => item.id === owner) ? owner : '';
					this.page.picked = this.page.selected ? [this.page.selected] : [];
					this.page.edgeFeature = '';
					this.page.status = this.page.kernelNote();
				} else if (!features.some((feature) => feature.id === this.page.selected)) {
					this.page.selected = '';
					this.page.picked = [];
					this.page.edgeFeature = '';
					this.page.status = this.page.edgePick ? 'Click an edge. Escape leaves this.page.' : this.page.kernelNote();
				}
				this.page.error = '';
			} catch (error) {
				if (await this.page.conflicted(error)) return;
				if (await this.page.keepLocal(error, version, op)) return;
				this.page.error = (error as Error).message;
			}
		});
	}

	async sendArrange(op: { type: string; [key: string]: unknown }) {
		return this.page.enqueueEdit(async () => {
			if (!this.page.document) return;
			await this.page.drainQueue();
			if (!this.page.document) return;
			if (this.page.linkedOp(op)) {
				this.page.status = this.page.partTabNote();
				return;
			}
			const id = this.page.document.id;
			const version = this.page.document.version ?? 1;
			try {
				const remote = await api('/document/' + id, { method: 'PATCH', body: { version, op } });
				this.page.takeServer(id, remote, true);
			} catch (error) {
				if (await this.page.conflicted(error)) return;
				if (await this.page.keepLocal(error, version, op)) return;
				this.page.error = (error as Error).message;
			}
		});
	}

	commit(body: { pull?: unknown; sketch?: Record<string, unknown> }) {
		if (!this.page.document) return Promise.resolve();
		const askedSketch = String(body.sketch?.sketch || this.page.sketchId || '');
		if (this.page.isAssembly() && (body.sketch || body.pull || this.page.insidePart(askedSketch))) {
			this.page.status = this.page.partTabNote();
			return Promise.resolve();
		}
		if (body.sketch) body = { sketch: { ...body.sketch, sketch: body.sketch.sketch || this.page.sketchId || this.page.sketchFeature()?.id } };
		const sketchId = String(body.sketch?.sketch || '');
		const shape = body.sketch ? draftShape(body.sketch) : null;
		const draft = shape ? { sketch: sketchId, ...shape } : null;
		if (draft) this.page.drafts = [...(this.page.drafts || []), draft];
		return this.page.enqueueEdit(async () => {
			try {
				await this.page.drainQueue();
				if (!this.page.document) return;
				const id = this.page.document.id;
				const version = this.page.document.version ?? 1;
				const before = this.page.sketchItems(sketchId);
				try {
					const remote = await api('/document/' + id, { method: 'PATCH', body: { ...body, version } });
					this.page.takeServer(id, remote);
					this.page.selection = { points: [], entities: [] };
					this.page.status = body.sketch ? this.page.sketchReport(sketchId, before, body.sketch) : this.page.kernelNote();
				} catch (error) {
					if (await this.page.conflicted(error)) return;
					this.page.error = (error as Error).message;
					this.page.revision += 1;
				}
			} finally {
				if (draft) this.page.drafts = (this.page.drafts || []).filter((item: unknown) => item !== draft);
			}
		});
	}

	queueParameter(name: string, number: number) {
		if (!this.page.document || !Number.isFinite(number)) return;
		number = roundMeasure(number);
		if (this.page.insidePart(String(this.page.selected || '')) || this.page.insidePart(name.split('.')[0])) {
			this.page.status = this.page.partTabNote();
			return;
		}
		this.page.pendingPartId = '';
		this.page.pendingParameters = { ...(this.page.pendingParameters || {}), [name]: number };
		const parameters = { ...this.page.document.parameters, [name]: number };
		const features = this.page.document.features.map((feature: Feature) => (feature.items && name.startsWith(`${feature.id}.`) ? layoutSketch(feature, parameters) : feature));
		const table = this.page.document.configurations;
		const configurations = table?.rows.length
			? { ...table, rows: table.rows.map((row) => row.id === table.active ? { ...row, values: { ...row.values, [name]: number } } : row) }
			: table;
		this.page.document = { ...this.page.document, parameters, features, configurations };
		this.page.touchPart();
		const axisWord = name.endsWith('.axis') ? (number === 0 ? 'X' : number === 1 ? 'Y' : number === 2 ? 'Z' : '') : '';
		this.page.status = axisWord ? `${this.page.parameterLabel(name)} is ${axisWord}. ${this.page.kernelNote()}` : `${this.page.parameterLabel(name)} is ${number}. ${this.page.kernelNote()}`;
		this.page.scheduleGhosts();
		clearTimeout(this.page.parameterTimer);
		this.page.parameterTimer = setTimeout(() => { this.page.flushParameters(); }, 180);
	}

	parameterLabel(name: string): string {
		const edgeOwner = this.page.document?.features.find((item: Feature) => item.edges?.some((edge) => edge.amount === name));
		const edgeIndex = edgeOwner?.edges?.findIndex((edge) => edge.amount === name) ?? -1;
		if (edgeOwner && edgeIndex >= 0) return `${edgeOwner.name || edgeOwner.id} edge ${edgeIndex + 1}`;
		const owned = /^([^.]+)\.([^.]+)$/.exec(name);
		const feature = owned ? this.page.document?.features.find((item: Feature) => item.id === owned[1]) : undefined;
		const body = owned ? this.page.document?.bodies?.find((item) => item.id === owned[1]) : undefined;
		if (owned && (owned[2] === 'px' || owned[2] === 'py' || owned[2] === 'pz')) {
			const who = feature?.name || body?.name || owned[1];
			return `${who} P${owned[2].slice(1)}`;
		}
		if (owned && feature?.type === 'cone' && owned[2] === 'radius') return `${feature.name || feature.id} radius 1`;
		if (owned && feature?.type === 'cone' && owned[2] === 'inner') return `${feature.name || feature.id} radius 2`;
		if (owned && feature) return `${feature.name || feature.id} ${owned[2]}`;
		const match = /^([^.]+)\.([^.]+)\.([^.]+)$/.exec(name);
		const found = match ? findItem(this.page.document, itemRef(match[1], match[2])) : null;
		if (!match || !found) return name;
		const label = itemFields(found.item.kind, found.item.count).find(([field]) => field === match[3])?.[1] || match[3];
		return `${itemName(found.item)} ${label.toLowerCase()}`;
	}

	async flushParameters() {
		return this.page.enqueueEdit(() => this.page.sendParameters());
	}

	async sendParameters() {
		if (!this.page.pendingParameters || !this.page.document) return;
		await this.page.drainQueue();
		if (!this.page.document || !this.page.pendingParameters) return;
		const pending = this.page.pendingParameters;
		const partId = String(this.page.pendingPartId || '');
		this.page.pendingParameters = null;
		this.page.pendingPartId = '';
		if (partId && this.page.isAssembly()) {
			this.page.status = this.page.partTabNote();
			return;
		}
		this.page.document = { ...this.page.document, parameters: { ...this.page.document.parameters, ...pending } };
		const id = this.page.document.id;
		const version = this.page.document.version ?? 1;
		const stamp = ++this.page.meshStamp;
		const paints = bodiesForParameters(this.page.document, Object.keys(pending)).map((bodyId) => this.page.paintBody(id, bodyId, stamp));
		this.page.parameterFlight = true;
		try {
			const document = await api('/document/' + id, { method: 'PATCH', body: { version, parameters: pending } });
			this.page.parameterFlight = false;
			this.page.takeServer(id, document);
			if (this.page.pendingParameters) await this.page.sendParameters();
		} catch (error) {
			this.page.parameterFlight = false;
			this.page.pendingParameters = null;
			if (await this.page.conflicted(error)) return;
			if (this.page.unreachable(error)) {
				await Promise.all(paints);
				let next = version;
				for (const [name, value] of Object.entries(pending)) {
					await enqueueOp(id, next, { type: 'set', name, value });
					next += 1;
				}
				if (this.page.document?.id === id) this.page.document = { ...this.page.document, version: next };
				this.page.status = 'Kept on this computer. It will sync when the server is back.';
				this.page.scheduleSync();
				return;
			}
			this.page.error = (error as Error).message;
		}
	}

	changeParameters(names: string[], value: string, label = '') {
		const number = Number(value);
		if (!Number.isFinite(number) || !names?.length) return;
		for (const name of names) this.page.queueParameter(name, number);
		if (names.length > 1) this.page.status = `${label || 'Size'} is ${roundMeasure(number)} on ${names.length} edges. ${this.page.kernelNote()}`;
	}

	applyShared(names: string[], value: string, label = '', count = 0) {
		const unique = [...new Set((names || []).filter((name) => typeof name === 'string' && name))];
		if (!unique.length) return;
		const letters = unique.some((name) => name.startsWith('letters:'));
		if (!letters && !Number.isFinite(Number(value))) return;
		for (const name of unique) void this.page.changeParameter(name, value);
		const total = count > 1 ? count : unique.length;
		if (total < 2) return;
		const shown = value.trim();
		this.page.status = shown
			? `${label || 'Value'} is ${shown} on ${total} parts. ${this.page.kernelNote()}`
			: `${label || 'Value'} is cleared on ${total} parts. ${this.page.kernelNote()}`;
	}

	async changeParameter(name: string, value: string) {
		const letters = /^letters:([^:]+):([^:]+)$/.exec(name);
		if (letters) {
			const owned = this.page.ownerOf(String(this.page.selected || ''));
			const sketch = owned?.local ? `${owned.instance.id}:${letters[1]}` : letters[1];
			void this.page.commit({ sketch: { sketch, letters: { item: letters[2], text: value } } });
			return;
		}
		const number = Number(value);
		if (!Number.isFinite(number)) return;
		const placement = /^placement:([^:]+):(x|y|z|rx|ry|rz)$/.exec(name);
		if (placement) {
			if (placement[2].startsWith('r')) {
				const body = this.page.document?.bodies?.find((item) => item.id === placement[1]);
				const inserted = this.page.document?.instances?.find((item) => item.id === placement[1]);
				const current = body?.placement || inserted?.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
				const turned = settledPose(current, { ...current, [placement[2]]: number }, this.page.turnPivot(placement[1]));
				this.page.queuePlacement(placement[1], { x: turned.x, y: turned.y, z: turned.z, rx: turned.rx, ry: turned.ry, rz: turned.rz });
				return;
			}
			this.page.queuePlacement(placement[1], { [placement[2]]: number });
			return;
		}
		const pose = /^pose:([^:]+):(x|y|z|rx|ry|rz)$/.exec(name);
		if (pose) {
			this.page.poseFeature(pose[1], pose[2] as 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz', number);
			return;
		}
		const pivot = /^pivot:([^:]+):(x|y|z)$/.exec(name);
		if (pivot) {
			this.page.queueParameter(`${pivot[1]}.p${pivot[2]}`, number);
			return;
		}
		const sketchPoseKey = /^sketchpose:([^:]+):(x|y|z|rx|ry|rz)$/.exec(name);
		if (sketchPoseKey) {
			this.page.poseSketch(sketchPoseKey[1], sketchPoseKey[2] as 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz', number);
			return;
		}
		const turn = /^turn:([^:]+):([^:]+)$/.exec(name);
		if (turn) {
			this.page.turnItem(turn[1], turn[2], number);
			return;
		}
		const count = name.endsWith('.sides') ? Math.min(64, Math.max(3, Math.round(number))) : name.endsWith('.starts') ? Math.min(4, Math.max(1, Math.round(number))) : number;
		this.page.queueParameter(name, count);
	}

	async undo() {
		await this.page.history('undo');
	}

	async redo() {
		await this.page.history('redo');
	}

	async history(kind: 'undo' | 'redo') {
		if (!this.page.document) return;
		const id = this.page.document.id;
		this.page.markWorking(kind === 'undo' ? 'Undoing…' : 'Redoing…');
		try {
			this.page.document = await api('/document/' + id + '/' + kind, { method: 'POST' });
			this.page.touchPart();
			this.page.applyShown(this.page.document);
			this.page.settleSelection();
			this.page.forgetMissing(this.page.document);
			this.page.revision += 1;
			this.page.error = '';
			this.page.status = this.page.kernelNote();
		} catch (error) {
			if (await this.page.conflicted(error)) return;
			this.page.error = (error as Error).message;
		} finally {
			this.page.clearWorking();
			if (!this.page.editing) void this.page.catchLive();
		}
	}

	enqueueEdit<T>(work: () => Promise<T>, quiet = false): Promise<T> {
		if (!quiet) {
			this.page.touchPart();
			resetGeometryAsked();
		}
		this.page.markWorking();
		const run = this.page.editChain.then(work, work).finally(() => {
			this.page.clearWorking();
			if (!quiet) this.page.noteRebuildTiming();
			if (!this.page.editing) void this.page.catchLive();
		});
		this.page.editChain = run.then(() => undefined, () => undefined);
		return run;
	}
}

if (!customElements.get('cad-edit')) customElements.define('cad-edit', CadEdit);
