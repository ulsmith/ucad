import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { api, apiEvents, apiNetwork } from '@/service/Api';
import { dropSyncedHistory, noteNetwork } from '@/service/desk';
import { apiConfigured, cloud, isGuest, knownHome, networkError, setOnline } from '@/service/mode';
import { type CarriedCopy } from '@/library/localShape';
import { dropDocumentOps, dropOp, enqueueOp, queuedDocumentIds, queuedOps } from '@/service/queue';
import { itemRef } from '@/library/sketchItems';
import { CadDocument } from '@/types/document';
import { LiveSeat, adoptEdit, posedDocument, rememberRecent, partialOps } from './workspace-lib';

/**
 * @view @component CadViewLive
 *
 * Sync, live edits, and sharing.
 */
export class CadLive extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewLive');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	async conflicted(error: unknown) {
		const status = (error as { status?: number }).status;
		const message = error instanceof Error ? error.message : '';
		if (status !== 409 && message !== 'The part changed in another tab') return false;
		if (!this.page.document) return true;
		const id = this.page.document.id;
		const document = await this.page.loadPart(id);
		if (this.page.document?.id !== id) return true;
		this.page.document = document;
		this.page.applyShown(document);
		this.page.forgetMissing(document);
		this.page.revision += 1;
		this.page.error = 'The part changed in another tab';
		this.page.status = this.page.kernelNote();
		return true;
	}

	unreachable(error: unknown) {
		return typeof (error as { status?: number }).status !== 'number';
	}

	async keepLocal(error: unknown, version: number, op: { type: string; [key: string]: unknown }) {
		if (!this.page.unreachable(error) || !this.page.document) return false;
		await enqueueOp(this.page.document.id, version, op);
		this.page.document = { ...this.page.document, version: version + 1 };
		this.page.status = 'Kept on this computer. It will sync when the server is back.';
		this.page.scheduleSync();
		return true;
	}

	scheduleSync() {
		if (this.page.syncTimer) return;
		this.page.syncTimer = window.setInterval(() => { void this.page.syncQueue(); }, 2000);
	}

	stopSync() {
		clearInterval(this.page.syncTimer);
		this.page.syncTimer = 0;
	}

	takeServer(id: string, remote: CadDocument, full = false) {
		if (this.page.document?.id !== id) return;
		let next = adoptEdit(this.page.document, remote, full);
		if (this.page.pendingParameters) next = { ...next, parameters: { ...next.parameters, ...this.page.pendingParameters } };
		if (this.page.pendingPlacement) {
			let bodies = next.bodies || [];
			let instances = next.instances || [];
			for (const sent of Object.values(this.page.pendingPlacement) as { body?: string; instance?: string; x: number; y: number; z: number; rx?: number; ry?: number; rz?: number }[]) {
				const placement = { x: sent.x, y: sent.y, z: sent.z, rx: sent.rx || 0, ry: sent.ry || 0, rz: sent.rz || 0 };
				if (sent.instance) instances = instances.map((item) => item.id === sent.instance ? { ...item, placement: { ...item.placement, ...placement } } : item);
				else bodies = bodies.map((body) => body.id === sent.body ? { ...body, placement: { ...body.placement, ...placement } } : body);
			}
			next = { ...next, bodies, instances };
		}
		const offsets = this.page.pendingOffset ? Object.values(this.page.pendingOffset) as { featureId: string; x: number; y: number; z: number; rx?: number; ry?: number; rz?: number; px?: number; py?: number; pz?: number }[] : [];
		const waiting = this.page.pendingPose ? Object.values(this.page.pendingPose) as { featureId: string; x: number; y: number; z: number; rx?: number; ry?: number; rz?: number; px?: number; py?: number; pz?: number }[] : [];
		if (offsets.length || waiting.length) {
			const held = this.page.document;
			const settled = (featureId: string) => (['x', 'y', 'z', 'rx', 'ry', 'rz'] as const).every((axis) => Math.abs((Number(next.parameters?.[`${featureId}.${axis}`]) || 0) - (Number(held.parameters?.[`${featureId}.${axis}`]) || 0)) <= 1e-6);
			for (const pose of offsets) {

				if (settled(pose.featureId)) continue;
				const pivot = Number.isFinite(pose.px) && Number.isFinite(pose.py) && Number.isFinite(pose.pz) ? { x: pose.px as number, y: pose.py as number, z: pose.pz as number } : null;
				next = posedDocument(next, pose.featureId, pose.x, pose.y, pose.z, { rx: pose.rx, ry: pose.ry, rz: pose.rz }, pivot);
			}
			for (const pose of waiting) {

				if (settled(pose.featureId)) continue;
				const pivot = Number.isFinite(pose.px) && Number.isFinite(pose.py) && Number.isFinite(pose.pz) ? { x: pose.px as number, y: pose.py as number, z: pose.pz as number } : null;
				next = posedDocument(next, pose.featureId, pose.x, pose.y, pose.z, { rx: pose.rx, ry: pose.ry, rz: pose.rz }, pivot);
			}
		}
		this.page.document = next;
		if (this.page.shownDirty || this.page.shownFlight) {
			const revealed = [...(this.page.revealed || [])];
			const concealed = [...(this.page.concealed || [])];
			const folded = [...(this.page.folded || [])];
			this.page.revealed = revealed;
			this.page.concealed = concealed;
			this.page.folded = folded;
			this.page.document = { ...this.page.document, revealed, concealed, folded };
		} else if (Array.isArray(next.revealed) || Array.isArray(next.concealed) || Array.isArray(next.folded)) {
			this.page.revealed = [...(next.revealed || [])];
			this.page.concealed = [...(next.concealed || [])];
			this.page.folded = [...(next.folded || [])];
		}
		const tab = (this.page.tabs || []).find((item: { id: string; name: string }) => item.id === id);
		if (next.name && tab && tab.name !== next.name) {
			this.page.tabs = (this.page.tabs || []).map((item: { id: string; name: string }) => item.id === id ? { id, name: next.name } : item);
			this.page.documents = (this.page.documents || []).map((item: { id: string; name: string }) => item.id === id ? { ...item, name: next.name } : item);
			this.page.recent = rememberRecent(id, next.name);
		}
		this.page.error = '';
		this.page.revision += 1;
		this.page.forgetMissing(next);
		void this.page.refreshShares();
	}

	async refreshShares() {
		const id = this.page.document?.id;
		if (!id) {
			this.page.people = [];
			this.page.partOwner = false;
			return;
		}
		try {
			const found = await api('/document/' + id + '/share');
			if (this.page.document?.id !== id) return;
			this.page.people = found.people || [];
			this.page.partOwner = !!found.owner;
		} catch {
			if (this.page.document?.id === id) {
				this.page.people = [];
				this.page.partOwner = false;
			}
		}
	}

	watchLive() {
		const id = this.page.document?.id || '';
		if (!id || !apiConfigured() || !cloud() || knownHome(id) === 'computer' || knownHome(id) === 'drive') {
			this.page.stopLive();
			return;
		}
		if (this.page.liveDocument === id && this.page.liveStop) return;
		this.page.stopLive();
		const stop = new AbortController();
		this.page.liveStop = stop;
		this.page.liveDocument = id;
		void this.page.readLive(id, stop);
	}

	stopLive() {
		this.page.liveStop?.abort();
		this.page.liveStop = null;
		this.page.liveDocument = '';
		this.page.liveId = '';
		this.page.sentCursor = '';
		if (this.page.liveTimer) window.clearTimeout(this.page.liveTimer);
		this.page.liveTimer = 0;
		if ((this.page.company || []).length) this.page.company = [];
	}

	async readLive(id: string, stop: AbortController) {
		let buffer = '';
		try {
			const response = await apiEvents('/document/' + id + '/live', stop.signal);
			if (stop.signal.aborted || this.page.liveStop !== stop) return;
			if (!response.ok || !response.body) {
				if (response.status === 401 || response.status === 403 || response.status === 404) return;
				throw new Error('Live connection failed');
			}
			const reader = response.body.getReader();
			const decoder = new TextDecoder();
			while (this.page.liveStop === stop && this.page.document?.id === id) {
				const step = await reader.read();
				if (step.done) break;
				buffer += decoder.decode(step.value, { stream: true });
				const frames = buffer.split('\n\n');
				buffer = frames.pop() || '';
				for (const frame of frames) this.page.takeLiveFrame(id, frame);
			}
		} catch {
			if (stop.signal.aborted) return;
		}
		if (this.page.liveStop !== stop || this.page.document?.id !== id) return;
		this.page.liveTimer = window.setTimeout(() => {
			if (this.page.liveStop !== stop || this.page.document?.id !== id) return;
			this.page.liveStop = null;
			this.page.watchLive();
		}, 1500);
	}

	takeLiveFrame(id: string, frame: string) {
		if (!frame || frame.startsWith(':')) return;
		let event = 'message';
		const dataLines: string[] = [];
		for (const line of frame.split('\n')) {
			if (line.startsWith('event:')) event = line.slice(6).trim();
			else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
		}
		if (!dataLines.length || this.page.document?.id !== id) return;
		let data: { you?: string; people?: LiveSeat[]; id?: string; name?: string; colour?: string; cursor?: { x: number; y: number; z: number } | null; version?: number };
		try {
			data = JSON.parse(dataLines.join('\n'));
		} catch {
			return;
		}
		if (event === 'here') {
			this.page.liveId = data.you || '';
			this.page.rememberCompany(data.people || []);
			if (this.page.heldCursor) void this.page.sendCursor();
			return;
		}
		if (event === 'cursor' && data.id) {
			const person = { id: data.id, name: data.name || 'Someone', colour: data.colour || '#e6a15c', cursor: data.cursor || null };
			const people = [...(this.page.company || [])];
			const index = people.findIndex((item: LiveSeat) => item.id === person.id);
			if (index >= 0) people[index] = person;
			else people.push(person);
			this.page.rememberCompany(people);
			return;
		}
		if (event === 'leave' && data.id) {
			this.page.rememberCompany((this.page.company || []).filter((item: LiveSeat) => item.id !== data.id));
			return;
		}
		if (event === 'edit' && Number.isFinite(data.version)) void this.page.pullLive(id, Number(data.version));
	}

	rememberCompany(people: LiveSeat[]) {
		const before = (this.page.company || []).map((person: LiveSeat) => person.id).sort().join();
		this.page.company = people;
		const after = people.map((person) => person.id).sort().join();
		if (before === after) return;
		const names = people.map((person) => person.name).filter(Boolean);
		this.page.status = names.length ? `${names.join(', ')} ${names.length > 1 ? 'are' : 'is'} in this part.` : this.page.kernelNote();
	}

	holdCursor(cursor: { x: number; y: number; z: number } | null) {
		this.page.heldCursor = cursor;
		if (this.page.cursorTimer) return;
		this.page.cursorTimer = window.setTimeout(() => {
			this.page.cursorTimer = 0;
			void this.page.sendCursor();
		}, 80);
	}

	async sendCursor() {
		const id = this.page.document?.id;
		const seat = this.page.liveId;
		if (!id || !seat) return;
		const cursor = this.page.heldCursor;
		const key = cursor ? `${cursor.x},${cursor.y},${cursor.z}` : 'clear';
		if (key === this.page.sentCursor) return;
		this.page.sentCursor = key;
		try {
			await api('/document/' + id + '/live', {
				method: 'POST',
				body: cursor ? { id: seat, x: cursor.x, y: cursor.y, z: cursor.z } : { id: seat, clear: true },
			});
		} catch {
			this.page.sentCursor = '';
		}
	}

	async pullLive(id: string, version: number) {
		if (!this.page.document || this.page.document.id !== id) return;
		if (this.page.document.version >= version) {
			this.page.liveBehind = 0;
			return;
		}
		if (this.page.playing || this.page.editing || this.page.pendingParameters || this.page.pendingPlacement || this.page.pendingOffset || this.page.pendingPose || this.page.poseTimer || this.page.placementTimer || this.page.nudgeHeld || this.page.poseFlight || this.page.placeGhost) {
			this.page.liveBehind = Math.max(this.page.liveBehind || 0, version);
			return;
		}
		const queued = await queuedOps(id);
		if (!this.page.document || this.page.document.id !== id || this.page.document.version >= version) return;
		if (queued.length || this.page.editing) {
			this.page.liveBehind = Math.max(this.page.liveBehind || 0, version);
			return;
		}
		try {
			const remote = await this.page.loadPart(id);
			if (!this.page.document || this.page.document.id !== id || this.page.document.version >= remote.version) return;
			this.page.takeServer(id, remote, true);
			this.page.liveBehind = 0;
			this.page.status = 'Updated from the other account';
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	async catchLive() {
		const version = this.page.liveBehind || 0;
		const id = this.page.document?.id;
		if (!version || !id) return;
		await this.page.pullLive(id, version);
	}

	async sharePart(email: string, remove = false) {
		const address = email.trim().toLowerCase();
		const id = this.page.document?.id;
		if (!id || !address) return;
		try {
			const found = await api('/document/' + id + '/share', { method: 'POST', body: { email: address, remove } });
			if (this.page.document?.id !== id) return;
			this.page.people = found.people || [];
			this.page.partOwner = !!found.owner;
			this.page.error = '';
			this.page.status = remove ? `${address} can no longer open this part.` : `${address} can open this part.`;
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	forgetMissing(document: CadDocument) {
		const known = new Set<string>([
			...(document.features || []).map((feature) => feature.id),
			...(document.bodies || []).map((body) => body.id),
			...(document.folders || []).map((folder) => folder.id),
			...(document.features || []).flatMap((feature) => (feature.items || []).map((item) => itemRef(feature.id, item.id))),
			...(document.features || []).flatMap((feature) => (feature.constraints || []).flatMap((constraint) => constraint.id ? [`${feature.id}#${constraint.id}`] : [])),
			...(document.constraints || []).map((tie) => tie.id),
			...(document.instances || []).flatMap((instance) => {
				const prefix = `${instance.id}:`;
				const features = instance.features || [];
				return [
					instance.id,
					...(instance.folders || []).map((folder) => `${prefix}${folder.id}`),
					...(instance.bodies || []).flatMap((body) => [`${prefix}${body.id}`, ...(body.features || []).map((featureId) => `${prefix}${featureId}`)]),
					...features.map((feature) => `${prefix}${feature.id}`),
					...features.flatMap((feature) => (feature.items || []).map((item) => `${prefix}${itemRef(feature.id, item.id)}`)),
					...features.flatMap((feature) => (feature.constraints || []).flatMap((constraint) => constraint.id ? [`${prefix}${feature.id}#${constraint.id}`] : [])),
				];
			}),
			...(document.joints || []).map((joint) => joint.id),
		]);
		const kept = (list: string[] | undefined) => {
			const next = (list || []).filter((id) => known.has(id));
			return next.length === (list || []).length ? list : next;
		};
		if (this.page.selected && !known.has(this.page.selected)) this.page.selected = '';
		if (this.page.moveId && !known.has(this.page.moveId)) this.page.stopMove();
		if (this.page.sketchId && !known.has(this.page.sketchId)) {
			this.page.sketchId = '';
			if (this.page.sketching) this.page.finishSketch();
		}
		const carried = this.page.carried as CarriedCopy | null;
		const fromAnotherPart = !!carried?.sourceId && carried.sourceId !== document.id;
		if (!fromAnotherPart) {
			this.page.clips = ((this.page.clips || []) as string[]).filter((id) => known.has(id));
			this.page.clip = this.page.clips[0] || (this.page.clip && known.has(this.page.clip) ? this.page.clip : '');
			if (!this.page.clip) this.page.carried = null;
		}
		this.page.picked = kept(this.page.picked);
		this.page.revealed = kept(this.page.revealed);
		this.page.concealed = kept(this.page.concealed);
		this.page.folded = kept(this.page.folded);
		if (this.page.previewId && !known.has(this.page.previewId)) this.page.previewId = '';
		const ghosts = (this.page.ghosts || []).filter((ghost: { id: string }) => known.has(ghost.id));
		if (ghosts.length !== (this.page.ghosts || []).length) this.page.ghosts = ghosts;
		const shownParts = (this.page.shownParts || []).filter((part: { id: string }) => known.has(part.id));
		if (shownParts.length !== (this.page.shownParts || []).length) this.page.shownParts = shownParts;
		const partials = (this.page.partials || []).filter((partial: { bodyId: string }) => known.has(partial.bodyId));
		if (partials.length !== (this.page.partials || []).length) this.page.partials = partials;
	}

	async syncQueue() {
		if (!apiConfigured() || this.page.user?.guest || isGuest()) return;
		return this.page.enqueueEdit(() => this.page.runSync(), true);
	}

	async runSync() {
		try {
			await apiNetwork('/session');
			setOnline(true);
			this.page.offline = false;
		} catch (error) {
			if (networkError(error)) {
				setOnline(false);
				this.page.offline = true;
				return;
			}
			const status = (error as { status?: number }).status;
			if (status === 401 || status === 403) {
				this.page.status = 'Sign in to sync this part. Your copy is still on this computer.';
				return;
			}
			if (status && status >= 500) return;
		}
		const { uploadBornParts } = await import('@/service/localApi');
		const moved = await uploadBornParts((path, options) => apiNetwork(path, options));
		for (const item of moved) {
			this.page.tabs = (this.page.tabs || []).map((tab: { id: string; name: string }) => tab.id === item.from ? { id: item.to, name: item.document.name } : tab);
			if (this.page.document?.id === item.from) this.page.adopt(item.document as CadDocument);
		}
		if (moved.length) await this.page.refreshDocuments();
		for (const id of await queuedDocumentIds()) {
			if (this.page.conflict) return;
			await this.page.drainDocument(id);
		}
	}

	async drainQueue() {
		if (!this.page.document || this.page.user?.guest) return;
		return this.page.drainDocument(this.page.document.id);
	}

	async keepConflictedCopy() {
		if (!this.page.document) return;
		try {
			const name = `${this.page.document.name} copy`;
			const created = await apiNetwork('/documents', { method: 'POST', body: { name, file: { cad: 1, name, document: this.page.document } } });
			await noteNetwork('/documents', 'POST', created);
			await dropDocumentOps(this.page.document.id);
			this.page.conflict = false;
			await this.page.refreshDocuments();
			this.page.adopt(created);
			this.page.status = `Saved your copy as ${created.name}.`;
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	async loadAccountCopy() {
		const id = this.page.document?.id;
		if (!id) return;
		try {
			await dropDocumentOps(id);
			const fresh = await apiNetwork('/document/' + id);
			await noteNetwork('/document/' + id, 'GET', fresh);
			this.page.conflict = false;
			this.page.document = fresh;
			this.page.revision += 1;
			this.page.error = '';
			this.page.status = 'Loaded the account copy.';
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	async drainDocument(id: string) {
		if (this.page.user?.guest) return;
		const rows = await queuedOps(id);
		if (!rows.length) {
			if (!(await queuedDocumentIds()).length) this.page.stopSync();
			return;
		}
		try {
			let version = rows[0].version;
			for (const row of rows) {
				if (!row.id || this.page.conflict) return;
				let retried = false;
				let settled = false;
				while (!settled) {
					try {
						const remote = row.op.type === '__delete'
							? await apiNetwork('/document/' + id, { method: 'DELETE' })
							: await apiNetwork('/document/' + id, { method: 'PATCH', body: { version, op: row.op } });
						await dropOp(row.id);
						await dropSyncedHistory(id, row.id);
						if (row.op.type !== '__delete') {
							await noteNetwork('/document/' + id, 'PATCH', remote);
							version = Number(remote.version) || version + 1;
							if (this.page.document?.id === id) {
								this.page.document = row.op.type === 'feature' ? remote : adoptEdit(this.page.document, remote, !partialOps.includes(row.op.type));
								this.page.revision += 1;
								this.page.error = '';
								this.page.status = this.page.kernelNote();
							}
						}
						settled = true;
					} catch (error) {
						const status = (error as { status?: number }).status;
						if (status === undefined) return;
						if (status === 409 && !retried && (row.op.type === 'place' || row.op.type === 'set')) {
							const fresh = await apiNetwork('/document/' + id);
							version = Number(fresh.version) || version;
							retried = true;
							continue;
						}
						if (status === 409) {
							this.page.conflict = true;
							this.page.error = 'This part changed on the account while you were away. Your copy is still on this computer.';
							return;
						}
						if (status === 401 || status === 403) {
							this.page.status = 'Sign in to sync this part. Your copy is still on this computer.';
							return;
						}
						if (status === 408 || status === 429 || status >= 500) return;
						await dropOp(row.id);
						this.page.error = (error as Error).message;
						settled = true;
					}
				}
			}
		} catch (error) {
			if (this.page.unreachable(error)) return;
			this.page.error = (error as Error).message;
		}
	}
}

if (!customElements.get('cad-live')) customElements.define('cad-live', CadLive);
