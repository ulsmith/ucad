import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { api } from '@/service/Api';
import { createBlank } from '@/kernel/Part';
import { pasteCarried } from '@/kernel/partCopy';
import { selectionRoots } from '@/kernel/partTree';
import { bodyFolder, carriedCopy, combineId, duplicateCopied, type CarriedCopy } from '@/library/localShape';
import { enqueueOp } from '@/service/queue';
import { closedItem, findItem, itemName, parseConstraintRef, parseItemRef } from '@/library/sketchItems';
import { Body, CadDocument, Feature, SketchItem } from '@/types/document';
import { named, namedFolder, nameTaken } from './workspace-lib';

/**
 * @view @component CadViewSelection
 *
 * Pick, copy, paste, delete, and combine.
 */
export class CadSelection extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewSelection');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	chosenIds(anchor = ''): string[] {
		const document = this.page.document as CadDocument | null;
		if (!document) return anchor ? [anchor] : [];
		const picked = [...(this.page.picked || [])] as string[];
		const ids = anchor && picked.includes(anchor) ? picked : (anchor ? [anchor] : picked);
		const roots = selectionRoots(document, ids);
		return roots.length ? roots : ids.filter(Boolean);
	}

	/** A new part whose bodies hold this selection and the features it needs. */
	partFromIds(ids: string[]): CadDocument | null {
		const document = this.page.document as CadDocument | null;

		if (!document || !ids.length) return null;

		const usable = ids.filter((id) => document.features.some((feature) => feature.id === id) || (document.bodies || []).some((body) => body.id === id));

		if (!usable.length) return null;

		const carried = carriedCopy(document, usable);

		if (!carried) return null;

		const first = usable[0];
		const named = document.features.find((feature) => feature.id === first)?.name
			|| (document.bodies || []).find((body) => body.id === first)?.name
			|| document.name
			|| 'Part';
		const label = usable.length > 1 ? `${document.name || 'Part'} part` : named;
		const next = createBlank('part', label) as unknown as CadDocument;
		try {
			pasteCarried(next as never, { features: carried.features, parameters: carried.parameters, bodies: carried.bodies } as never, carried.roots);
		} catch {
			return null;
		}
		next.name = label;
		const sourceNames = carried.roots.map((id) => carried.bodies.find((body) => body.id === id)?.name).filter((name): name is string => !!name);
		(next.bodies || []).forEach((body, index) => {
			if (sourceNames[index]) body.name = sourceNames[index];
			else if (body.name?.endsWith(' copy')) body.name = body.name.slice(0, -5);
		});

		return next;
	}

	copyIds(ids: string[]) {
		const document = this.page.document as CadDocument | null;
		if (!document) return false;
		const usable = ids.filter((id) => document.features.some((feature) => feature.id === id) || (document.bodies || []).some((body) => body.id === id));
		if (!usable.length) return false;
		this.page.clips = usable;
		this.page.clip = usable[0];
		this.page.carried = carriedCopy(document, usable);
		const names = usable.map((id) => document.features.find((feature) => feature.id === id)?.name || (document.bodies || []).find((body) => body.id === id)?.name || id);
		this.page.status = usable.length > 1 ? `Copied ${usable.length} parts.` : `Copied ${names[0]}.`;
		return true;
	}

	removeIds(ids: string[]) {
		const document = this.page.document as CadDocument | null;
		if (!document || !ids.length) return;
		const items = ids.filter((id) => findItem(document, id));
		const folders = ids.filter((id) => (document.folders || []).some((folder) => folder.id === id));
		const parts = ids.filter((id) => document.features.some((feature) => feature.id === id) || (document.bodies || []).some((body) => body.id === id));
		const held = ids.filter((id) => parseConstraintRef(id) || (document.constraints || []).some((tie) => tie.id === id));
		for (const itemId of items) {
			const found = findItem(document, itemId);
			if (found) void this.page.commit({ sketch: { sketch: found.sketch.id, remove: { item: found.item.id } } });
		}
		for (const holdId of held) {
			const row = parseConstraintRef(holdId);
			this.page.dropConstraint({ sketch: row?.sketch || '', id: row?.constraint || holdId });
		}
		for (const folderId of folders) void this.page.sendArrange({ type: 'folder', id: folderId, name: '', remove: true });
		if (parts.length) void this.page.sendArrange({ type: 'remove', target: 'feature', id: parts[0], ids: parts });
		if (this.page.moveId && ids.includes(this.page.moveId)) this.page.stopMove();
		const gone = new Set(ids);
		this.page.picked = ((this.page.picked || []) as string[]).filter((item) => !gone.has(item));
		if (gone.has(String(this.page.selected || ''))) this.page.selected = (this.page.picked as string[])[this.page.picked.length - 1] || '';
		if (parts.some((id) => String(this.page.face || '').split('.')[0] === id)) {
			this.page.face = '';
			this.page.faceStart = null;
			this.page.faceTriangle = null;
		}
		this.page.status = ids.length > 1 ? `Deleted ${ids.length} parts.` : `Deleted ${ids[0]}.`;
	}

	removalIds(anchor: string): string[] {
		const picked = [...(this.page.picked || [])] as string[];
		return picked.includes(anchor) ? picked : [anchor];
	}

	removeAsked(detail: { target?: string; id?: string }) {
		const id = String(detail?.id || '');
		const target = detail?.target === 'body' || detail?.target === 'folder' || detail?.target === 'instance' ? detail.target : 'feature';
		if (!id || !this.page.document) return;
		const owned = this.page.ownerOf(id);
		if (owned?.local) {
			this.page.status = this.page.partTabNote();
			return;
		}
		const ids = this.page.removalIds(id);
		if (ids.length > 1) {
			this.page.removeIds(ids);
			return;
		}
		const held = parseConstraintRef(id);
		if (held || detail.target === 'constraint' || (this.page.document.constraints || []).some((tie) => tie.id === id)) {
			this.page.dropConstraint({ sketch: held?.sketch || '', id: held?.constraint || id });

			return;
		}
		const found = findItem(this.page.document, id);
		if (found) {
			this.page.picked = (this.page.picked || []).filter((item: string) => item !== id);
			if (this.page.selected === id) this.page.selected = '';
			this.page.status = `Deleting ${itemName(found.item)}.`;
			void this.page.commit({ sketch: { sketch: found.sketch.id, remove: { item: found.item.id } } });
			return;
		}
		if (this.page.moveId) this.page.stopMove();
		if (target === 'folder') {
			void this.page.sendArrange({ type: 'folder', id, name: '', remove: true });
			this.page.status = 'Deleted the folder';
			return;
		}
		if (target === 'instance') {
			const instance = this.page.document.instances?.find((item) => item.id === id);
			const name = instance?.name || id;
			const joints = (this.page.document.joints || []).filter((joint) => joint.a !== id && joint.b !== id);
			const next = { ...this.page.document, instances: (this.page.document.instances || []).filter((item) => item.id !== id) };
			if (joints.length) next.joints = joints;
			else delete next.joints;
			this.page.document = next;
			this.page.picked = (this.page.picked || []).filter((item: string) => item !== id);
			if (this.page.selected === id) this.page.selected = this.page.picked[this.page.picked.length - 1] || '';
			void this.page.sendArrange({ type: 'remove', target: 'instance', id });
			this.page.status = `Deleted ${name}`;
			return;
		}
		const feature = this.page.document.features.find((item) => item.id === id);
		const body = this.page.document.bodies?.find((item) => item.id === id);
		const name = feature?.name || body?.name || id;
		const owner = feature && (feature.type === 'fillet' || feature.type === 'chamfer') ? String(feature.edge || '').split('.')[0] : '';
		this.page.picked = (this.page.picked || []).filter((item: string) => item !== id);
		if (owner && this.page.document.features.some((item) => item.id === owner)) {
			this.page.selected = owner;
			this.page.picked = [owner];
		} else if (this.page.selected === id) this.page.selected = this.page.picked[this.page.picked.length - 1] || '';
		if (String(this.page.face || '').split('.')[0] === id) {
			this.page.face = '';
			this.page.faceStart = null;
			this.page.faceTriangle = null;
		}
		void this.page.sendArrange({ type: 'remove', target, id });
		this.page.status = `Deleted ${name}`;
	}

	onTreeSelect(detail: { id?: string; ids?: string[]; toggle?: boolean; keep?: boolean; clear?: boolean }) {
		if (detail.clear) {
			this.page.clearSelection();
			return;
		}
		if (detail.ids?.length) {
			const ids = detail.ids.map((item) => this.page.resolvePickId(item));
			if (this.page.waitingSketchConstraint()) {
				for (const id of ids) this.page.holdConstraintPick(id);
				this.page.addConstraint(String(this.page.constraint));

				return;
			}
			if (this.page.compoundPick) {
				const anchor = String(this.page.compoundAnchor || '');
				const rest = ids.filter((id) => id !== anchor);
				this.page.picked = anchor ? [anchor, ...rest] : ids;
			} else this.page.picked = ids;
			this.page.selected = this.page.picked[this.page.picked.length - 1] || '';
			const feature = this.page.document?.features?.find((item: Feature) => item.id === this.page.selected);
			if (feature?.type === 'sketch') this.page.sketchId = feature.id;
			const ref = parseItemRef(this.page.selected);
			if (ref) this.page.sketchId = ref.sketch;
			const held = parseConstraintRef(this.page.selected);
			if (held) this.page.sketchId = held.sketch;
			if (this.page.compoundPick) this.page.noteCompound();
			this.page.heldShow = [];

			return;
		}
		this.page.pickPart(String(detail.id || ''), !!detail.toggle, !!detail.keep);
	}

	/** Drops the current pick, including a ghost drawn for a consumed or hidden part. */
	clearSelection() {
		this.page.compoundPick = '';
		this.page.compoundAnchor = '';
		this.page.picked = [];
		this.page.selected = '';
		this.page.heldShow = [];
		this.page.face = '';
		this.page.faceStart = null;
		this.page.faceTriangle = null;
		this.page.edgeMarks = [];
		this.page.status = this.page.kernelNote();
		this.page.scheduleGhosts();
	}

	pickPart(id: string, shift = false, keep = false, fromFace = false) {

		if (!id) return;

		this.page.heldShow = [];
		id = this.page.resolvePickId(id);

		if (this.page.waitingTie()) {
			this.page.pickTieSolid(id);
			this.page.addConstraint(String(this.page.constraint));

			return;
		}
		if (this.page.waitingSketchConstraint()) {
			this.page.holdConstraintPick(id);
			this.page.addConstraint(String(this.page.constraint));

			return;
		}
		const current = [...(this.page.picked || [])];
		if (keep && current.includes(id)) {
			this.page.selected = id;
			return;
		}
		if (this.page.compoundPick) {
			this.page.pickForCompound(id);

			return;
		}
		if (!fromFace && !shift) {
			this.page.face = '';
			this.page.faceStart = null;
			this.page.faceTriangle = null;
		}
		if (!shift) {
			if (this.page.moveId && this.page.moveId !== id) this.page.stopMove();
			this.page.picked = [id];
			this.page.selected = id;
		} else if (current.includes(id)) {
			const next = current.filter((item) => item !== id);
			this.page.picked = next;
			this.page.selected = next[next.length - 1] || '';
		} else {
			this.page.picked = [...current, id];
			this.page.selected = id;
		}
		const feature = this.page.document?.features?.find((item: Feature) => item.id === id);
		if (feature?.type === 'sketch') this.page.sketchId = id;
		const ref = parseItemRef(id);
		if (ref) this.page.sketchId = ref.sketch;
		const held = parseConstraintRef(id);
		if (held) this.page.sketchId = held.sketch;
		this.page.scheduleGhosts();
		if (!shift) return;
		const shapes = this.page.sketchItemPicks();
		if (shapes) {
			this.page.status = shapes.items.length > 1
				? `${shapes.items.length} sketch shapes selected. ${itemName(shapes.items[0])} stays. Choose Merge, Diff, or Intersect.`
				: 'Ctrl-click or Shift-click another closed shape in the same sketch. The first one stays.';
			return;
		}
		const count = this.page.compoundIds().length;
		this.page.status = count > 1
			? `${count} parts selected. The first one stays. Choose Merge, Diff, or Intersect.`
			: 'Ctrl-click or Shift-click another part. The first one stays.';
	}

	compoundIds(): string[] {
		const document = this.page.document as CadDocument | null;
		if (!document) return [];
		const owned = this.page.ownerOf(String((this.page.picked || [])[0] || ''));
		if (owned) {
			const features = owned.instance.features || [];
			const prefix = `${owned.instance.id}:`;
			const seen = new Set<string>();
			const ids: string[] = [];
			for (const id of this.page.picked || []) {
				if (!String(id).startsWith(prefix)) continue;
				const next = combineId(features, String(id).slice(prefix.length));
				if (!next || seen.has(next)) continue;
				seen.add(next);
				ids.push(`${prefix}${next}`);
			}
			return ids;
		}
		const seen = new Set<string>();
		const ids: string[] = [];
		for (const id of this.page.picked || []) {
			const next = combineId(document.features, id);
			if (!next || seen.has(next)) continue;
			seen.add(next);
			ids.push(next);
		}
		return ids;
	}

	sketchItemPicks(): { sketch: Feature; items: SketchItem[] } | null {
		const found = (this.page.picked || []).map((ref: string) => findItem(this.page.document, ref));
		if (!found.length || found.some((entry: ReturnType<typeof findItem>) => !entry || !closedItem(entry.item))) return null;
		const sketch = found[0].sketch;
		if (found.some((entry: ReturnType<typeof findItem>) => entry?.sketch.id !== sketch.id)) return null;
		return { sketch, items: found.map((entry: ReturnType<typeof findItem>) => entry!.item) };
	}

	combine(command: string) {
		const shapes = this.page.sketchItemPicks();
		if (shapes && shapes.items.length >= 2) {
			this.page.noteUse(command);
			this.page.compoundPick = '';
			this.page.compoundAnchor = '';
			const [target, ...tools] = shapes.items;
			this.page.workingLabel = command === 'merge' ? 'Merging…' : command === 'diff' ? 'Cutting…' : 'Intersecting…';
			this.page.status = `${command === 'merge' ? 'Merging' : command === 'diff' ? 'Cutting' : 'Intersecting'} ${shapes.items.map(itemName).join(', ')}.`;
			this.page.picked = [];
			this.page.selected = shapes.sketch.id;
			void this.page.commit({ sketch: { sketch: shapes.sketch.id, combine: { kind: command, target: target.id, tools: tools.map((item) => item.id) } } });

			return;
		}
		if (shapes && shapes.items.length === 1) {
			this.page.armCompound(command, String((this.page.picked || [])[0] || ''));

			return;
		}
		const ids = this.page.compoundIds();
		if (ids.length >= 2) {
			this.page.noteUse(command);
			this.page.compoundPick = '';
			this.page.compoundAnchor = '';
			const [target, tool, ...tools] = ids;
			const names: Record<string, string> = { merge: 'Merge', diff: 'Diff', intersect: 'Intersect' };
			const busy: Record<string, string> = { merge: 'Merging…', diff: 'Cutting…', intersect: 'Intersecting…' };
			this.page.workingLabel = busy[command] || 'Combining…';
			this.page.status = `${names[command] || 'Combine'} uses ${ids.join(', ')}. ${target} stays.`;
			void this.page.runFeature({ command, target, tool, ...(tools.length ? { tools } : {}) });

			return;
		}
		if (ids.length === 1) {
			this.page.armCompound(command, ids[0]);

			return;
		}
		this.page.compoundPick = '';
		this.page.compoundAnchor = '';
		const label = command === 'diff' ? 'Diff' : command === 'intersect' ? 'Intersect' : 'Merge';
		this.page.status = `Select the part that stays, then ${label}.`;
	}

	armCompound(command: string, anchor: string) {
		this.page.stopMove();
		this.page.stopEdge();
		this.page.tool = 'select';
		this.page.measuring = false;
		this.page.measurePoints = [];
		this.page.measureText = '';
		this.page.compoundPick = command;
		this.page.compoundAnchor = anchor;
		if (!parseItemRef(anchor)) {
			const ids = this.page.compoundIds();
			this.page.picked = ids.length ? ids : [anchor];
			this.page.selected = this.page.picked[this.page.picked.length - 1] || anchor;
		}
		this.page.noteCompound();
	}

	compoundCount(): number {
		const anchor = String(this.page.compoundAnchor || '');
		if (parseItemRef(anchor)) return this.page.sketchItemPicks()?.items.length || 1;
		return Math.max(this.page.compoundIds().length, anchor ? 1 : 0);
	}

	compoundStayName(): string {
		const anchor = String(this.page.compoundAnchor || '');
		const found = findItem(this.page.document, anchor);
		if (found) return itemName(found.item);
		const feature = this.page.document?.features?.find((item: Feature) => item.id === anchor);
		if (feature?.name) return feature.name;
		const body = this.page.document?.bodies?.find((item: Body) => item.id === anchor);
		if (body?.name) return body.name;
		const instance = this.page.document?.instances?.find((item) => item.id === anchor || anchor.startsWith(`${item.id}:`));
		const local = instance?.features?.find((item) => item.id === anchor.slice(instance.id.length + 1));
		if (local?.name) return local.name;
		return anchor || 'The first part';
	}

	noteCompound() {
		const anchor = String(this.page.compoundAnchor || '');

		if (!this.page.compoundPick || !anchor) return;

		const shape = !!parseItemRef(anchor);
		const count = this.page.compoundCount();
		const name = this.page.compoundStayName();
		const noun = shape ? 'shapes' : 'parts';
		this.page.status = count > 1 ? `${count} ${noun}. ${name} stays.` : `Tap the other ${noun}. ${name} stays.`;
	}

	pickForCompound(id: string) {
		const anchor = String(this.page.compoundAnchor || '');
		const sketchRef = parseItemRef(anchor);
		if (sketchRef) {
			const found = findItem(this.page.document, id);
			if (!found || found.sketch.id !== sketchRef.sketch || !closedItem(found.item)) {
				this.page.status = `Tap another closed shape in the same sketch. ${this.page.compoundStayName()} stays.`;

				return;
			}
		} else {
			const document = this.page.document as CadDocument | null;
			const owned = this.page.ownerOf(id);
			let next = '';
			if (owned) {
				const prefix = `${owned.instance.id}:`;
				const local = id.startsWith(prefix) ? id.slice(prefix.length) : '';
				const mapped = local ? combineId(owned.instance.features || [], local) : '';
				next = mapped ? `${prefix}${mapped}` : '';
			} else if (document) next = combineId(document.features, id);
			if (!next) {
				this.page.status = `Tap another part. ${this.page.compoundStayName()} stays.`;

				return;
			}
			id = next;
		}
		if (id === anchor) {
			this.page.selected = anchor;
			this.page.noteCompound();

			return;
		}
		const current = [...(this.page.picked || [])];
		if (anchor && !current.includes(anchor)) current.unshift(anchor);
		this.page.picked = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
		if (anchor && !(this.page.picked || []).includes(anchor)) this.page.picked = [anchor, ...(this.page.picked || [])];
		this.page.selected = (this.page.picked || [])[(this.page.picked || []).length - 1] || anchor;
		const feature = this.page.document?.features?.find((item: Feature) => item.id === id);
		if (feature?.type === 'sketch') this.page.sketchId = id;
		const ref = parseItemRef(id);
		if (ref) this.page.sketchId = ref.sketch;
		this.page.scheduleGhosts();
		this.page.noteCompound();
	}

	renamePart(detail: { kind: string; id: string; name: string }) {
		if (this.page.editId === detail.id) this.page.editId = '';
		const document = this.page.document as CadDocument | null;
		if (!document) return;
		if (this.page.insidePart(detail.id)) {
			this.page.status = this.page.partTabNote();
			return;
		}
		if (detail.kind === 'instance') {
			void this.page.renameInstance(detail.id, detail.name);
			return;
		}
		const target = detail.kind === 'body' ? 'body' : detail.kind === 'folder' ? 'folder' : detail.kind === 'instance' ? 'instance' : 'feature';
		const name = detail.name;
		if (nameTaken(document, target, detail.id, name)) {
			this.page.status = 'That name is already used.';
			return;
		}
		if (target === 'feature') {
			this.page.document = { ...document, features: document.features.map((feature) => feature.id === detail.id ? named(feature, name) : feature) };
		} else if (target === 'body') {
			this.page.document = { ...document, bodies: (document.bodies || []).map((body) => body.id === detail.id ? named(body, name) : body) };
		} else if (target === 'instance') {
			this.page.document = { ...document, instances: (document.instances || []).map((item) => item.id === detail.id ? { ...item, name: name || item.name } : item) };
		} else {
			this.page.document = { ...document, folders: (document.folders || []).map((folder) => folder.id === detail.id ? { ...folder, name: name || folder.name } : folder) };
		}
		void this.page.sendArrange({ type: 'rename', target, id: detail.id, name });
	}

	renameInstance(id: string, name: string) {
		const document = this.page.document as CadDocument | null;
		const instance = document?.instances?.find((item) => item.id === id);
		const label = name.trim().slice(0, 120);
		if (!document || !instance || !label || label === instance.name) return;
		if (nameTaken(document, 'instance', id, label)) {
			this.page.status = 'That name is already used.';
			return;
		}
		this.page.document = { ...document, instances: (document.instances || []).map((item) => item.id === id ? { ...item, name: label } : item) };
		this.page.status = `${label} is the name in this assembly.`;
		void this.page.sendArrange({ type: 'rename', target: 'instance', id, name: label });
	}

	newBody() {
		const document = this.page.document as CadDocument | null;
		if (!document) return;
		if (this.page.isAssembly()) {
			this.page.status = this.page.partTabNote();
			return;
		}
		const bodies = document.bodies || [];
		const used = new Set(bodies.map((body) => body.id));
		let number = 1;
		while (used.has(`body-${number}`)) number += 1;
		const id = `body-${number}`;
		const placement = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
		this.page.document = { ...document, bodies: [...bodies, { id, features: [], placement }] };
		this.page.activeBody = id;
		this.page.selected = id;
		this.page.picked = [id];
		this.page.editId = id;
		this.page.status = `Added ${id}. Shapes you add now go into it.`;
		void this.page.sendArrange({ type: 'body', id });
	}

	async mutePart(id: string) {
		if (this.page.insidePart(id)) {
			this.page.status = this.page.partTabNote();
			return;
		}
		const document = this.page.document as CadDocument | null;
		const feature = document?.features.find((item) => item.id === id);
		const name = feature?.name || id;
		const muted = !(document?.muted || []).includes(id);
		this.page.error = '';
		await this.page.sendArrange({ type: 'mute', feature: id, muted });
		if (this.page.error) return;
		this.page.status = muted ? `Muted ${name}. It stays in the tree and drops out of the solid.` : `Unmuted ${name}.`;
	}

	async rollPart(id: string) {
		if (id && this.page.insidePart(id)) {
			this.page.status = this.page.partTabNote();
			return;
		}
		const document = this.page.document as CadDocument | null;
		const feature = document?.features.find((item) => item.id === id);
		const name = feature?.name || id;
		this.page.error = '';
		await this.page.sendArrange({ type: 'rollback', feature: id });
		if (this.page.error) return;
		this.page.status = id ? `Rolled back to ${name}. Later steps stay in the tree.` : 'Rolled to the end.';
	}

	async orderPart(detail: { feature: string; before: string }) {
		const document = this.page.document as CadDocument | null;
		const moving = parseItemRef(detail.feature);
		if (moving) {
			if (this.page.insidePart(detail.feature) || this.page.insidePart(moving.sketch)) {
				this.page.status = this.page.partTabNote();
				return;
			}
			const beforeRef = detail.before ? parseItemRef(detail.before) : null;
			const before = beforeRef && beforeRef.sketch === moving.sketch ? beforeRef.item : '';
			const found = findItem(document, detail.feature);
			this.page.error = '';
			await this.page.commit({ sketch: { sketch: moving.sketch, order: { item: moving.item, before } } });
			if (this.page.error) return;
			this.page.status = `Moved ${found ? itemName(found.item) : detail.feature}.`;
			return;
		}
		const instance = document?.instances?.find((item) => item.id === detail.feature);
		if (instance) {
			this.page.error = '';
			await this.page.sendArrange({ type: 'order', feature: detail.feature, before: detail.before, part: true });
			if (this.page.error) return;
			this.page.status = `Moved ${instance.name || detail.feature}.`;
			return;
		}
		if (this.page.insidePart(detail.feature)) {
			this.page.status = this.page.partTabNote();
			return;
		}
		const feature = document?.features.find((item) => item.id === detail.feature);
		const body = document?.bodies?.find((item) => item.id === detail.feature);
		const name = feature?.name || body?.name || detail.feature;
		this.page.error = '';
		await this.page.sendArrange({ type: 'order', feature: detail.feature, before: detail.before });
		if (this.page.error) return;
		this.page.status = `Moved ${name}. The part rebuilds in this order.`;
	}

	filePart(detail: { feature: string; folder: string }) {
		const document = this.page.document as CadDocument | null;
		if (!document) return;
		if (this.page.insidePart(detail.feature)) {
			this.page.status = this.page.partTabNote();
			return;
		}
		const ids = this.page.chosenIds(detail.feature).filter((id) => document.features.some((feature) => feature.id === id));
		const targets = ids.length ? ids : [detail.feature];
		const moving = new Set(targets);
		this.page.document = {
			...document,
			features: document.features.map((feature) => moving.has(feature.id) ? namedFolder(feature, detail.folder) : feature),
		};
		void this.page.sendArrange({ type: 'file', feature: targets[0], ...(targets.length > 1 ? { features: targets } : {}), folder: detail.folder });
	}

	documentFromCarry(carried: CarriedCopy): CadDocument {
		return {
			id: carried.sourceId,
			name: 'Copied',
			parameters: { ...carried.parameters },
			features: carried.features.map((feature) => structuredClone(feature)),
			bodies: carried.bodies.map((body) => ({
				id: body.id,
				features: [...body.features],
				placement: { ...body.placement },
				...(body.name ? { name: body.name } : {}),
				...(body.colour ? { colour: body.colour } : {}),
			})),
		};
	}

	lastOpenBody(): string {
		const document = this.page.document as CadDocument | null;
		if (!document) return '';
		const folded = new Set<string>(this.page.folded || []);
		const bodies = document.bodies || [];
		const features = document.features || [];
		const visual: string[] = [];
		const placed = new Set<string>();
		for (const folder of document.folders || []) {
			const grouped = bodies.filter((body) => bodyFolder(body, features) === folder.id);
			for (const body of grouped) placed.add(body.id);
			if (folded.has(folder.id)) continue;
			for (const body of grouped) visual.push(body.id);
		}
		for (const body of bodies) if (!placed.has(body.id)) visual.push(body.id);
		for (let index = visual.length - 1; index >= 0; index -= 1) {
			if (!folded.has(visual[index])) return visual[index];
		}
		return visual[visual.length - 1] || bodies[bodies.length - 1]?.id || '';
	}

	pastePart(folder: string, into = '') {
		const document = this.page.document as CadDocument | null;
		if (document && this.page.isAssembly(document)) {
			this.page.status = this.page.partTabNote();
			return;
		}
		const clips = ((this.page.clips || []) as string[]).filter(Boolean);
		const clip = clips[0] || (this.page.clip as string);
		if (!document || !clip) return;
		const list = clips.length ? clips : [clip];
		const carried = this.page.carried as CarriedCopy | null;
		const foreign = !!carried && carried.sourceId !== document.id;
		if (foreign && this.page.isAssembly(document)) {
			this.page.status = 'Open a part to paste into.';
			return;
		}
		const sourceBodies = new Set((carried?.bodies || []).map((body) => body.id));
		const copiedBody = (id: string) => foreign ? sourceBodies.has(id) : (document.bodies || []).some((body) => body.id === id);
		const onlyBodies = list.every((id) => copiedBody(id));
		const target = onlyBodies ? '' : (into || (!folder ? this.page.lastOpenBody() : ''));
		const origin = foreign && carried ? this.page.documentFromCarry(carried) : undefined;
		let cursor = document;
		let preview: ReturnType<typeof duplicateCopied> = null;
		const created: string[] = [];
		for (const id of list) {
			const step = origin
				? duplicateCopied(cursor, id, folder, copiedBody(id) ? '' : target, origin)
				: duplicateCopied(cursor, id, folder, copiedBody(id) ? '' : target);
			if (!step) continue;
			cursor = step.document;
			preview = step;
			if (step.featureId) created.push(step.featureId);
		}
		if (!preview) {
			this.page.status = 'Copy a part to paste another.';
			return;
		}
		const version = document.version ?? 1;
		const previousSelected = this.page.selected;
		const previousPicked = [...(this.page.picked || [])];
		const stamp = ++this.page.meshStamp;
		this.page.document = preview.document;
		this.page.selected = created[created.length - 1] || preview.featureId;
		this.page.picked = created.length ? created : (preview.featureId ? [preview.featureId] : []);
		this.page.face = '';
		this.page.faceStart = null;
		this.page.faceTriangle = null;
		this.page.error = '';
		this.page.revision += 1;
		const painted = this.page.paintBody(preview.document.id, preview.bodyId, stamp);
		const op = foreign && carried
			? { type: 'paste', roots: list, carried: { features: carried.features, parameters: carried.parameters, bodies: carried.bodies }, ...(folder ? { folder } : {}), ...(target ? { into: target } : {}) }
			: { type: 'duplicate', feature: list[0], ...(list.length > 1 ? { features: list } : {}), ...(folder ? { folder } : {}), ...(target ? { into: target } : {}) };
		void this.page.enqueueEdit(async () => {
			try {
				await this.page.drainQueue();
				if (!this.page.document) return;
				const remote = await api('/document/' + preview.document.id, { method: 'PATCH', body: { version, op } });
				this.page.takeServer(preview.document.id, remote, true);
				const known = new Set([...(document.features || []).map((feature) => feature.id), ...(document.bodies || []).map((body) => body.id)]);
				const fresh = [
					...(remote.features || []).map((feature: { id: string }) => feature.id),
					...(remote.bodies || []).map((body: { id: string }) => body.id),
				].filter((id: string) => !known.has(id));
				const landed = created.filter((id) => fresh.includes(id));
				const chosen = landed.length ? landed : fresh;
				this.page.selected = chosen[chosen.length - 1] || '';
				this.page.picked = chosen.length ? chosen : [];
				this.page.status = this.page.kernelNote();
			} catch (error) {
				if (await this.page.conflicted(error)) return;
				if (this.page.unreachable(error)) {
					await painted;
					await enqueueOp(preview.document.id, version, op);
					if (this.page.document?.id === preview.document.id) this.page.document = { ...this.page.document, version: version + 1 };
					this.page.status = 'Kept on this computer. It will sync when the server is back.';
					this.page.scheduleSync();
					return;
				}
				if (this.page.document?.id === document.id) {
					this.page.document = document;
					this.page.selected = previousSelected;
					this.page.picked = previousPicked;
				}
				this.page.error = (error as Error).message;
			}
		});
	}

	copySelection() {
		if ((this.page.chosenIds(String(this.page.selected || '')) as string[]).some((id) => this.page.insidePart(id))) {
			this.page.status = this.page.partTabNote();
			return;
		}
		return this.page.copyIds(this.page.chosenIds(String(this.page.selected || '')));
	}

	deleteSelection() {
		const document = this.page.document as CadDocument | null;
		const id = this.page.selected as string;
		if (!document || !id) return;
		if (document.joints?.some((joint) => joint.id === id)) {
			this.page.unfasten(id);
			return;
		}
		if (parseConstraintRef(id) || (document.constraints || []).some((tie) => tie.id === id)) {
			this.page.removeAsked({ target: 'constraint', id });

			return;
		}
		this.page.removeAsked({ target: 'feature', id });
	}

	pasteSelection() {
		const document = this.page.document as CadDocument | null;
		if (this.page.isAssembly()) {
			this.page.status = this.page.partTabNote();
			return;
		}
		if (!document || !this.page.clip) {
			this.page.status = 'Copy a part to paste another.';
			return;
		}
		const id = this.page.selected as string;
		if (id && (document.folders || []).some((folder) => folder.id === id)) {
			this.page.pastePart(id, '');
			return;
		}
		const into = id && (document.features.some((feature) => feature.id === id) || (document.bodies || []).some((body) => body.id === id)) ? id : '';
		this.page.pastePart('', into);
	}

	settleSelection() {
		const document = this.page.document as CadDocument | null;
		if (!document || !this.page.selected) return;
		const known = document.features.some((feature) => feature.id === this.page.selected)
			|| !!findItem(document, this.page.selected)
			|| (document.folders || []).some((folder) => folder.id === this.page.selected)
			|| (document.bodies || []).some((body) => body.id === this.page.selected && body.features.length > 1)
			|| (document.instances || []).some((instance) => instance.id === this.page.selected || (instance.bodies || []).some((body) => `${instance.id}:${body.id}` === this.page.selected || (body.features || []).some((featureId) => `${instance.id}:${featureId}` === this.page.selected)) || (instance.features || []).some((feature) => `${instance.id}:${feature.id}` === this.page.selected) || (instance.folders || []).some((folder) => `${instance.id}:${folder.id}` === this.page.selected))
			|| (document.joints || []).some((joint) => joint.id === this.page.selected);
		if (!known) this.page.selected = document.features[0]?.id || (document.instances || [])[0]?.id || '';
	}
}

if (!customElements.get('cad-selection')) customElements.define('cad-selection', CadSelection);
