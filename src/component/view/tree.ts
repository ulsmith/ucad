import CustomHTMLElement from 'custom-web-component';
import { html, svg } from 'lit-html';
import { partTree } from '@/kernel/partTree';
import { bodyFolder, combineId, hostId, isMovableSolid, parentChain, partHidden, partLocked, shiftChanges } from '@/library/localShape';
import { closedItem, isCombo, itemConstraints, itemName, itemRef, nestedItems, parseItemRef } from '@/library/sketchItems';
import { Body, Feature, Instance, Joint, SketchItem, SolidConstraint } from '@/types/document';
import { hideTip, showTip } from '@/library/tip';
import '../common/context-menu';
import { ContextItem, selectChoices } from '../common/context-menu';

/**
 * @view @component CadViewTree
 *
 * The parts of the open design, listed like a file browser. A sketch lists the shapes it is made of.
 */
type Folder = { id: string; name: string };
type Menu = { x: number; y: number; kind: string; id: string };
type Row = { kind: 'folder' | 'body' | 'feature' | 'item' | 'constraint' | 'instance' | 'member' | 'joint'; id: string; name: string; type: string; depth: number; branch?: boolean; auto?: boolean; stale?: boolean; colour?: string; holds?: number };

class CadTree extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewTree');
		this.features = [];
		this.bodies = [];
		this.folders = [];
		this.face = '';
		this.selected = '';
		this.heldShow = [];
		this.clip = '';
		this.edit = '';
		this.menu = null;
		this.editing = '';
		this.editKind = '';
		this.folded = [];
		this.addEventListener('contextmenu', (event: Event) => {
			if (event.composedPath().some((node) => node instanceof HTMLElement && (node.tagName === 'LI' || node.tagName === 'CAD-CONTEXT-MENU'))) return;
			this.openMenu(event as MouseEvent, 'pane', '');
		});
		this.addEventListener('click', (event: Event) => this.clearClick(event as MouseEvent));
		this.followPointer = (event: PointerEvent) => this.track(event);
		this.endPointer = (event: PointerEvent) => {
			if (event.pointerId !== this.pointerId) return;
			this.finish(true);
		};
		this.cancelPointer = (event: PointerEvent) => {
			if (event.pointerId !== this.pointerId) return;
			this.finish(false);
		};
		this.onDragKey = (event: KeyboardEvent) => {
			if (event.key === 'Escape' && this.dragId) this.finish(false);
		};
	}

	static get observedProperties() {
		return ['features', 'bodies', 'instances', 'joints', 'ties', 'sources', 'folders', 'face', 'selected', 'picked', 'heldShow', 'clip', 'edit', 'revealed', 'concealed', 'folded', 'muted', 'rollback', 'assembly'];
	}

	static template(this: CadTree) {
		const rows = previewRows(browserRows(this.features || [], this.bodies || [], this.folders || [], new Set(this.folded || []), this.instances || [], this.sources || {}, this.joints || [], this.ties || []), this.seat as { feature: string; before: string; ids: string[] } | null);
		const held = heldIds((this.features || []) as Feature[], (this.bodies || []) as Body[], this.muted || [], String(this.rollback || ''));
		const mutedIds = new Set<string>(this.muted || []);
		for (const instance of (this.instances || []) as Instance[]) {
			for (const id of instance.muted || []) mutedIds.add(`${instance.id}:${id}`);
			const local = heldIds(instance.features || [], instance.bodies || [], instance.muted || [], instance.rollback || '');
			for (const id of local) held.add(`${instance.id}:${id}`);
		}
		return html`
			<style>
				:host { display: flex; flex-direction: column; box-sizing: border-box; width: 100%; min-width: 0; min-height: 0; overflow: auto; padding: 12px 8px; scrollbar-width: thin; scrollbar-color: var(--cad-border) transparent; }
				ul { list-style: none; margin: 0; padding: 0; }
				li {
					display: flex;
					align-items: center;
					gap: 6px;
					min-height: 28px;
					padding-right: 6px;
					border-radius: 4px;
					cursor: default;
					color: var(--cad-text);
					user-select: none;
				}
				li[data-kind="feature"], li[data-kind="body"], li[data-kind="instance"], li[data-kind="item"], li[data-kind="constraint"] { cursor: pointer; }
				:host(.held), :host(.held) li { cursor: move; }
				li.ghost { opacity: 0.45; background: var(--cad-wash); box-shadow: inset 0 0 0 1px var(--cad-accent); }
				li:hover { background: var(--cad-tree-hover); }
				li.picked { background: var(--cad-hover); }
				li.picked .icon { color: var(--cad-picked); }
				li.drop { box-shadow: inset 0 0 0 1px var(--cad-accent); }
				li.before { box-shadow: inset 0 2px 0 var(--cad-accent); }
				li.after { box-shadow: inset 0 -2px 0 var(--cad-accent); }
				li.stop { box-shadow: inset 0 -2px 0 var(--cad-accent); }
				li.muted .label { text-decoration: line-through; }
				li.muted, li.rolled { color: var(--cad-faint); }
				li.hidden { color: var(--cad-faint); }
				li.hidden .icon { opacity: 0.55; }
				li:focus-visible { outline: 1px solid var(--cad-accent); outline-offset: -1px; }
				button.twist, .twist {
					width: 14px;
					flex: none;
					padding: 0;
					background: none;
					border: 0;
					color: var(--cad-muted);
					font: inherit;
					line-height: 1;
					cursor: pointer;
				}
				.icon { width: 16px; height: 16px; flex: none; color: var(--cad-muted); display: grid; }
				.chip { width: 8px; height: 8px; flex: none; border-radius: 2px; box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.28); }
				.icon svg { width: 16px; height: 16px; }
				.label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
				.tally {
					flex: none;
					min-width: 16px;
					padding: 0 5px;
					border-radius: 8px;
					background: var(--cad-hover);
					color: var(--cad-muted);
					font-size: 11px;
					line-height: 16px;
					text-align: center;
				}
				button.eye {
					width: 18px;
					height: 18px;
					padding: 0;
					display: grid;
					place-items: center;
					background: none;
					border: 0;
					color: var(--cad-faint);
					cursor: pointer;
				}
				button.eye.live { color: var(--cad-accent); }
				span.hold { margin-left: auto; display: flex; align-items: center; gap: 4px; }
				button.eye:disabled { cursor: default; pointer-events: none; }
				button.eye svg { width: 16px; height: 16px; }
				input.name {
					flex: 1;
					min-width: 0;
					background: var(--cad-inset);
					color: var(--cad-text);
					border: 1px solid var(--cad-accent);
					border-radius: 3px;
					font: inherit;
					padding: 2px 4px;
					user-select: text;
				}
				p.empty { margin: 0 8px; color: var(--cad-muted); }
			</style>
			${rows.length ? html`
				<ul @pointerleave=${() => this.preview('')}>
					${rows.map((row) => {
						const locked = partLocked(row.id, this.features || [], this.bodies || [], this.revealed || [], this.concealed || []);
						const inInstance = ((this.instances || []) as Instance[]).some((item) => row.id === item.id || row.id.startsWith(`${item.id}:`));
						const assemblyHidden = inInstance && (this.concealed || []).some((item) => item === row.id || row.id.startsWith(`${item}:`));
						const hidden = locked ? false : assemblyHidden || this.rowHidden(row.id);
						const marks = new Set<string>(this.picked || []);
						if (this.selected) marks.add(this.selected);
						for (const id of this.heldShow || []) marks.add(id);
						const quiet = mutedIds.has(row.id) ? 'muted' : held.has(row.id) ? 'rolled' : '';
						const note = mutedIds.has(row.id) ? ' · muted' : held.has(row.id) ? ' · later' : '';
						const showEye = row.kind !== 'constraint' && row.kind !== 'joint' && !(row.kind === 'member' && row.type !== 'body');
						const eye = !showEye && !row.holds ? '' : html`<span class="hold" @pointerenter=${(event: PointerEvent) => { if (locked) showTip(event.currentTarget as HTMLElement, 'Shown with the parent'); }} @pointerleave=${() => hideTip()}>${row.holds ? html`<span class="tally" title=${`${row.holds} constraint${row.holds === 1 ? '' : 's'}`} aria-label=${`${row.holds} constraint${row.holds === 1 ? '' : 's'}`}>${row.holds}</span>` : ''}${showEye ? html`<button class=${locked || hidden ? 'eye' : 'eye live'} type="button" ?disabled=${locked} aria-label=${locked ? 'Shown with parent' : hidden ? (row.kind === 'item' ? 'Show shape' : 'Show part') : (row.kind === 'item' ? 'Hide shape' : 'Hide part')} @click=${(event: Event) => this.reveal(row.id, event)}>${eyeGlyph(locked ? 'locked' : hidden ? 'hidden' : 'shown')}</button>` : ''}</span>`;
						return html`
						<li
							class=${[marks.has(row.id) ? 'picked' : '', hidden ? 'hidden' : '', quiet, this.rollback === row.id ? 'stop' : '', this.dragId === row.id ? 'ghost' : '', this.shiftInto === row.id ? 'drop' : ''].filter(Boolean).join(' ')}
							style=${`padding-left:${8 + row.depth * 16}px`}
							data-kind=${row.kind}
							data-id=${row.id}
							tabindex="0"
							@keydown=${(event: KeyboardEvent) => this.rowKey(event, row.id)}
							@pointerdown=${(event: PointerEvent) => this.press(event, row)}
							@pointerenter=${() => this.preview(row.kind === 'feature' ? row.id : '')}
							@click=${(event: MouseEvent) => this.choose(row.id, event)}
							@dblclick=${(event: Event) => this.beginRename(event, row)}
							@contextmenu=${(event: MouseEvent) => this.openMenu(event, row.kind, row.id)}
						>
							${row.branch || row.kind === 'folder' || row.kind === 'body' ? html`
								<button class="twist" type="button" aria-label=${(this.folded || []).includes(row.id) ? 'Expand' : 'Collapse'} @click=${(event: Event) => this.toggle(row.id, event)}>${(this.folded || []).includes(row.id) ? '▸' : '▾'}</button>
							` : html`<span class="twist"></span>`}
							<span class="icon">${glyph(row.kind === 'joint' || row.kind === 'constraint' ? row.kind === 'joint' ? 'joint' : 'constraint' : row.kind === 'feature' || row.kind === 'item' || row.kind === 'member' ? row.type : row.kind === 'instance' ? 'instance' : 'folder')}</span>
							${/^#[0-9a-fA-F]{6}$/.test(row.colour || '') ? html`<span class="chip" style=${`background:${row.colour}`}></span>` : ''}
							${this.editing === row.id ? html`
								<input class="name" data-name=${row.name} @click=${(event: Event) => event.stopPropagation()} @keydown=${(event: KeyboardEvent) => this.onNameKey(event)} @blur=${(event: FocusEvent) => this.commitName(event)} />
							` : html`<span class="label">${row.name}${row.stale ? ' · newer' : ''}${note}</span>`}
							${eye}
						</li>
					`;
					})}
				</ul>
			` : html`<p class="empty">${this.assembly ? 'Empty assembly. Add a new part, or insert one you have saved.' : 'Empty part. Sketch a profile, or drop a shape.'}</p>`}
			<cad-context-menu .open=${!!this.menu} .x=${this.menu?.x || 0} .y=${this.menu?.y || 0} .items=${this.menuItems()} @pick=${(event: CustomEvent) => this.act(event.detail.id)} @close=${() => this.shutMenu()}></cad-context-menu>
		`;
	}

	propertyChanged(name?: string) {
		if ((name === 'features' || name === 'instances') && this.seat) this.seat = null;
		if ((name === 'picked' || name === 'selected') && !(this.picked || []).length && !this.selected) this.anchor = '';
		if (name === 'edit' && this.edit && this.editing !== this.edit) {
			this.editing = this.edit;
			this.editKind = ((this.bodies || []) as Body[]).some((body) => body.id === this.edit) ? 'body' : ((this.folders || []) as Folder[]).some((folder) => folder.id === this.edit) ? 'folder' : 'feature';
		}
		this.updateTemplate();
	}

	templateUpdated() {
		const input = this.shadowRoot?.querySelector('input.name') as HTMLInputElement | null;
		if (!input || input.dataset.ready) return;
		input.dataset.ready = '1';
		input.value = input.dataset.name || '';
		input.focus();
		input.select();
	}

	clearClick(event: MouseEvent) {
		if (event.button !== 0) return;
		if (event.composedPath().some((node) => node instanceof HTMLElement && (node.tagName === 'LI' || node.tagName === 'BUTTON' || node.tagName === 'INPUT' || node.tagName === 'CAD-CONTEXT-MENU'))) return;
		this.anchor = '';
		this.dispatchEvent(new CustomEvent('select', { detail: { clear: true }, bubbles: true }));
	}

	rowKey(event: KeyboardEvent, id: string) {
		if (event.target !== event.currentTarget) return;

		if (event.key !== 'Enter' && event.key !== ' ') return;

		event.preventDefault();
		this.choose(id, event);
	}

	choose(id: string, event?: MouseEvent | KeyboardEvent) {
		if (this.dragMoved) {
			this.dragMoved = false;
			return;
		}
		const toggle = !!(event?.ctrlKey || event?.metaKey);
		const shift = !!event?.shiftKey && !toggle;
		if (shift) window.getSelection()?.removeAllRanges();
		if (shift && this.anchor) {
			const rows = browserRows(this.features || [], this.bodies || [], this.folders || [], new Set(this.folded || []), this.instances || [], this.sources || {}, this.joints || [], this.ties || []).map((row) => row.id);
			const start = rows.indexOf(String(this.anchor));
			const end = rows.indexOf(id);
			if (start >= 0 && end >= 0) {
				const low = Math.min(start, end);
				const high = Math.max(start, end);
				const span = rows.slice(low, high + 1);
				const ids = span[0] === this.anchor ? span : span.reverse();
				this.dispatchEvent(new CustomEvent('select', { detail: { ids }, bubbles: true }));
				return;
			}
		}
		if (!shift || !this.anchor) this.anchor = id;
		this.dispatchEvent(new CustomEvent('select', { detail: { id, toggle }, bubbles: true }));
	}

	combineIds(): string[] {
		const features = (this.features || []) as Feature[];
		const shapes = this.combineItems();
		if (shapes.length) return shapes;
		const seen = new Set<string>();
		const ids: string[] = [];
		for (const id of this.picked || []) {
			const next = combineId(features, id);
			if (!next || seen.has(next)) continue;
			seen.add(next);
			ids.push(next);
		}
		return ids;
	}

	/** Picked sketch shapes that can merge, diff or intersect, when they all sit in one sketch. */
	combineItems(): string[] {
		const features = (this.features || []) as Feature[];
		const picked: string[] = this.picked || [];
		const refs = picked.map(parseItemRef);
		if (!refs.length || refs.some((ref) => !ref || ref.sketch !== refs[0]?.sketch)) return [];
		const sketch = features.find((feature) => feature.id === refs[0]?.sketch);
		const closed = refs.every((ref) => closedItem(sketch?.items?.find((item) => item.id === ref?.item)));
		return closed ? picked : [];
	}

	/** A press becomes a reorder once the pointer actually moves. The row under the finger is the ghost. */
	press(event: PointerEvent, row: Row) {
		if (event.button !== 0) return;
		if (row.kind !== 'feature' && row.kind !== 'body' && row.kind !== 'instance' && row.kind !== 'item') return;
		if (((this.instances || []) as Instance[]).some((item) => row.id.startsWith(`${item.id}:`))) return;
		const target = event.target as HTMLElement | null;
		if (target?.closest('button, input')) return;
		this.pressId = row.id;
		this.pressX = event.clientX;
		this.pressY = event.clientY;
		this.pointerId = event.pointerId;
		this.listen();
		this.armHold();
	}

	armHold() {
		this.disarmHold();
		this.holdTimer = window.setTimeout(() => {
			this.holdTimer = 0;
			if (this.pressId) this.classList.add('held');
		}, 250);
	}

	disarmHold() {
		if (this.holdTimer) window.clearTimeout(this.holdTimer);
		this.holdTimer = 0;
		this.classList.remove('held');
	}

	track(event: PointerEvent) {
		if (event.pointerId !== this.pointerId || !this.pressId) return;
		if (!this.dragId) {
			const dx = event.clientX - this.pressX;
			const dy = event.clientY - this.pressY;
			if (dx * dx + dy * dy < 16) return;
			this.dragId = this.pressId;
			this.ghostAt = '';
			this.seat = null;
			this.shiftInto = '';
			this.classList.add('dragging');
		}
		event.preventDefault();
		this.placeAt(event.clientY);
	}

	/** Slides the ghost to the row the pointer is beside, including past the last row. */
	placeAt(clientY: number) {
		const list = this.shadowRoot?.querySelector('ul');
		if (!list || !this.dragId) return;
		const features = (this.features || []) as Feature[];
		const bodies = (this.bodies || []) as Body[];
		const instances = (this.instances || []) as Instance[];
		const slot = pointerSlot(list, this.dragId, clientY);
		if (instances.some((item) => item.id === this.dragId)) {
			const ordering = slot ? instanceMove(instances, this.dragId, slot.id, slot.place) : null;
			if (ordering) {
				const key = `${ordering.feature}>${ordering.before}`;
				if (this.shiftInto) this.shiftInto = '';
				if (key === this.ghostAt) return;
				this.ghostAt = key;
				this.seat = ordering;
				this.updateTemplate();
				return;
			}
			if (!this.seat && !this.shiftInto) return;
			this.seat = null;
			this.ghostAt = '';
			this.shiftInto = '';
			this.updateTemplate();
			return;
		}
		const ordering = slot ? orderMove(features, bodies, this.dragId, { kind: slot.kind, id: slot.id } as Row, slot.place) : null;
		if (ordering) {
			const key = `${ordering.feature}>${ordering.before}`;
			if (this.shiftInto) this.shiftInto = '';
			if (key === this.ghostAt) return;
			this.ghostAt = key;
			this.seat = ordering;
			this.updateTemplate();
			return;
		}
		const under = rowUnder(list, this.dragId, clientY);
		const into = under && shiftChanges(features, bodies, this.dragId, under.id) ? hostId(features, bodies, under.id) : '';
		if (!this.seat && into === this.shiftInto) return;
		this.seat = null;
		this.ghostAt = '';
		this.shiftInto = into;
		this.updateTemplate();
	}

	finish(commit: boolean) {
		this.disarmHold();
		if (!this.listening && !this.dragId) return;
		this.unlisten();
		const started = !!this.dragId;
		const feature = String(this.dragId || '');
		const seated = this.seat as { feature: string; before: string; ids: string[] } | null;
		const into = String(this.shiftInto || '');
		let sent = false;
		if (started && commit && seated) {
			this.dispatchEvent(new CustomEvent('order', { detail: { feature: seated.feature, before: seated.before }, bubbles: true }));
			sent = true;
		} else if (started && commit && into) {
			const features = (this.features || []) as Feature[];
			const bodies = (this.bodies || []) as Body[];
			if (shiftChanges(features, bodies, feature, into)) {
				this.dispatchEvent(new CustomEvent('shift', { detail: { feature, into: hostId(features, bodies, into) }, bubbles: true }));
				sent = true;
			}
		}
		if (!sent) this.seat = null;
		this.ghostAt = '';
		this.shiftInto = '';
		this.dragId = '';
		this.pressId = '';
		this.classList.remove('dragging');
		if (started) this.updateTemplate();
		if (!started) return;
		this.dragMoved = true;
		const stopClick = (event: Event) => {
			event.preventDefault();
			event.stopPropagation();
			window.removeEventListener('click', stopClick, true);
			this.dragMoved = false;
		};
		window.addEventListener('click', stopClick, true);
	}

	listen() {
		if (this.listening) return;
		this.listening = true;
		window.addEventListener('pointermove', this.followPointer);
		window.addEventListener('pointerup', this.endPointer);
		window.addEventListener('pointercancel', this.cancelPointer);
		window.addEventListener('keydown', this.onDragKey);
	}

	unlisten() {
		if (!this.listening) return;
		this.listening = false;
		window.removeEventListener('pointermove', this.followPointer);
		window.removeEventListener('pointerup', this.endPointer);
		window.removeEventListener('pointercancel', this.cancelPointer);
		window.removeEventListener('keydown', this.onDragKey);
	}

	disconnected() {
		this.finish(false);
		this.seat = null;
		this.ghostAt = '';
	}

	rowHidden(id: string) {
		const item = parseItemRef(id);
		if (item) {
			if ((this.concealed || []).includes(id) || (this.concealed || []).includes(item.sketch)) return true;
			return partHidden(item.sketch, this.features || [], this.bodies || [], this.revealed || [], this.concealed || []);
		}
		return partHidden(id, this.features || [], this.bodies || [], this.revealed || [], this.concealed || []);
	}

	rowLocked(id: string) {
		return partLocked(id, this.features || [], this.bodies || [], this.revealed || [], this.concealed || []);
	}

	/** What the eye shows. An open compound holds its children on, so they do not look hidden. */
	rowEyeHidden(id: string) {
		return this.rowLocked(id) ? false : this.rowHidden(id);
	}

	reveal(id: string, event: Event) {
		event.preventDefault();
		event.stopPropagation();
		this.dispatchEvent(new CustomEvent('reveal', { detail: { id }, bubbles: true }));
	}

	preview(id: string) {
		this.dispatchEvent(new CustomEvent('preview', { detail: { id }, bubbles: true }));
	}

	toggle(id: string, event: Event) {
		event.preventDefault();
		event.stopPropagation();
		this.dispatchEvent(new CustomEvent('fold', { detail: { id }, bubbles: true }));
	}

	beginRename(event: Event, row: Row) {
		event.preventDefault();
		event.stopPropagation();
		if (row.kind === 'item' || row.kind === 'constraint' || row.kind === 'member' || row.kind === 'joint') return;
		if (((this.instances || []) as Instance[]).some((item) => row.id.startsWith(`${item.id}:`))) return;
		this.editing = row.id;
		this.editKind = row.kind;
		this.menu = null;
		this.updateTemplate();
	}

	onNameKey(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			(event.target as HTMLInputElement).blur();
		}
		if (event.key === 'Escape') {
			this.editing = '';
			this.updateTemplate();
		}
	}

	commitName(event: FocusEvent) {
		const id = this.editing;
		const kind = this.editKind;
		if (!id) return;
		this.editing = '';
		const name = (event.target as HTMLInputElement).value.trim();
		this.dispatchEvent(new CustomEvent('rename', { detail: { kind, id, name }, bubbles: true }));
	}

	openMenu(event: MouseEvent, kind: string, id: string) {
		event.preventDefault();
		event.stopPropagation();
		if (id) {
			const keep = (this.picked || []).includes(id);
			if (!keep) this.picked = [id];
			this.dispatchEvent(new CustomEvent('select', { detail: { id, keep }, bubbles: true }));
		}
		this.menu = { x: event.clientX, y: event.clientY, kind, id } as Menu;
		this.updateTemplate();
	}

	shutMenu() {
		this.menu = null;
		this.updateTemplate();
	}

	menuItems(): ContextItem[] {
		const menu = this.menu as Menu | null;
		if (!menu) return [];
		const paste = { id: 'paste', label: 'Paste', hint: 'Ctrl+V', disabled: !this.clip };
		const hidden = (id: string): ContextItem => ({ id: 'hide', label: this.rowEyeHidden(id) ? 'Show' : 'Hide', hint: 'Ctrl+H', disabled: this.rowLocked(id) });
		const nested = ((this.instances || []) as Instance[]).find((item) => menu.id.startsWith(`${item.id}:`));
		if (nested) return [hidden(menu.id), { id: 'open-source', label: 'Open part' }];
		const compound: ContextItem[] = [
			{ id: 'merge', label: 'Merge', disabled: this.combineIds().length < 1 },
			{ id: 'diff', label: 'Diff', disabled: this.combineIds().length < 1 },
			{ id: 'intersect', label: 'Intersect', disabled: this.combineIds().length < 1 },
		];
		if (menu.kind === 'feature') {
			const feature = this.featureAt(menu.id);
			const selects = this.selectItems(menu.id);
			const items: ContextItem[] = [...selects, { id: 'rename', label: 'Rename' }, { id: 'copy', label: 'Copy', hint: 'Ctrl+C' }, { ...paste }, ...compound];
		if (feature?.type === 'sketch') {
			items.splice(selects.length, 0, { id: 'sketch-start', label: 'Sketch start' }, { id: 'drag', label: 'Move', disabled: this.rowHidden(feature.id) });
			items.push(
				{ id: 'extrude', label: 'Extrude' },
				{ id: 'both', label: 'Extrude both ways' },
				{ id: 'until', label: 'Extrude to face' },
				{ id: 'loft', label: 'Loft' },
			);
		}
			if (feature && isMovableSolid(feature.type)) items.push({ id: 'drag', label: 'Move', disabled: this.rowHidden(feature.id) });
			items.push(
				{ id: 'mute', label: ((this.muted || []) as string[]).includes(menu.id) ? 'Unmute' : 'Mute' },
				{ id: 'rollback', label: 'Roll back to here', disabled: this.rollback === menu.id },
			);
			if (this.rollback) items.push({ id: 'rollend', label: 'Roll to the end' });
			items.push(hidden(menu.id), { id: 'delete', label: 'Delete', hint: 'Del' });
			for (const folder of this.foldersAt(menu.id)) items.push({ id: `move:${folder.id}`, label: `Move to ${folder.name}` });
			if (feature?.folder) items.push({ id: 'move:', label: 'Move to top' });
			items.push(...this.exportChoices());
			return items;
		}
		if (menu.kind === 'item') return [...compound, hidden(menu.id), { id: 'delete', label: 'Delete', hint: 'Del' }];
		if (menu.kind === 'constraint') return [{ id: 'delete', label: 'Delete', hint: 'Del' }];
		if (menu.kind === 'folder') return [{ id: 'rename', label: 'Rename' }, paste, hidden(menu.id), { id: 'delete', label: 'Delete', hint: 'Del' }, ...this.exportChoices()];
		if (menu.kind === 'body') {
			const shape = this.movableShape(menu.id);
			const items: ContextItem[] = [...this.selectItems(menu.id), { id: 'rename', label: 'Rename' }, { id: 'copy', label: 'Copy', hint: 'Ctrl+C' }, { ...paste }, ...compound];
			if (shape) items.push({ id: 'drag', label: 'Move', disabled: this.rowHidden(shape) });
			items.push(hidden(menu.id), { id: 'delete', label: 'Delete', hint: 'Del' }, ...this.exportChoices());
			return items;
		}
		if (menu.kind === 'member') return [];
		if (menu.kind === 'joint') return [{ id: 'unfasten', label: 'Delete', hint: 'Del' }];
		if (menu.kind === 'instance') {
			const instances = (this.instances || []) as Instance[];
			const joints = (this.joints || []) as Joint[];
			const instance = instances.find((item) => item.id === menu.id);
			const stale = !!instance && Number((this.sources || {})[instance.source] || 0) > instance.version;
			const picked = ((this.picked || []) as string[]).filter((id) => instances.some((item) => item.id === id));
			const other = picked.find((id) => id !== menu.id);
			const held = (id: string) => fastenedAlready(joints, menu.id, id);
			const fasten = other && !held(other)
				? [{ id: 'fasten', label: `Fasten to ${instances.find((item) => item.id === other)?.name || other}` }]
				: instances.filter((item) => item.id !== menu.id && !held(item.id)).map((item) => ({ id: `fasten:${item.id}`, label: `Fasten to ${item.name || item.id}` }));
			return [
				{ id: 'open-source', label: 'Open part' },
				{ id: 'update', label: 'Update', disabled: !stale },
				{ id: 'drag', label: 'Move' },
				...fasten,
				{ id: 'rename', label: 'Rename' },
				hidden(menu.id),
				{ id: 'delete', label: 'Delete', hint: 'Del' },
				...this.exportChoices(),
			];
		}
		if (this.assembly) return [{ id: 'new-part', label: 'New part' }, { id: 'insert', label: 'Insert part' }];
		const end = this.rollback ? [{ id: 'rollend', label: 'Roll to the end' }] : [];
		return [{ id: 'body', label: 'New body' }, ...end, paste];
	}

	featureAt(id: string): Feature | undefined {
		const direct = ((this.features || []) as Feature[]).find((item) => item.id === id);
		if (direct) return direct;
		for (const instance of (this.instances || []) as Instance[]) {
			const prefix = `${instance.id}:`;
			if (!id.startsWith(prefix)) continue;
			return (instance.features || []).find((item) => item.id === id.slice(prefix.length));
		}
		return undefined;
	}

	foldersAt(id: string): Folder[] {
		for (const instance of (this.instances || []) as Instance[]) {
			const prefix = `${instance.id}:`;
			if (!id.startsWith(prefix)) continue;
			return (instance.folders || []).map((folder) => ({ id: `${instance.id}:${folder.id}`, name: folder.name }));
		}
		return (this.folders || []) as Folder[];
	}

	/** One Export item. STL and STEP, of the row that was clicked. */
	exportChoices(): ContextItem[] {
		return [{
			id: 'export',
			label: 'Export',
			children: [
				{ id: 'export:stl', label: 'STL' },
				{ id: 'export:step', label: 'STEP' },
			],
		}];
	}

	act(action: string) {
		const menu = this.menu as Menu | null;
		this.menu = null;
		if (!menu) return;
		if (action.startsWith('select:')) {
			this.dispatchEvent(new CustomEvent('select', { detail: { id: action.slice(7) }, bubbles: true }));
		}
		if (action === 'rename') {
			this.editing = menu.id;
			this.editKind = menu.kind;
			this.updateTemplate();
			return;
		}
		if (action === 'copy') this.dispatchEvent(new CustomEvent('copy', { detail: { id: menu.id }, bubbles: true }));
		if (action === 'drag') {
			const id = menu.kind === 'body' ? this.movableShape(menu.id) : menu.id;
			if (id) this.dispatchEvent(new CustomEvent('drag', { detail: { id }, bubbles: true }));
		}
		if (action === 'merge' || action === 'diff' || action === 'intersect') this.dispatchEvent(new CustomEvent('compound', { detail: { command: action }, bubbles: true }));
		if (action === 'sketch-start') this.dispatchEvent(new CustomEvent('sketchstart', { detail: { id: menu.id }, bubbles: true }));
		if (action === 'extrude' || action === 'both' || action === 'until' || action === 'loft') this.dispatchEvent(new CustomEvent('command', { detail: { command: action }, bubbles: true }));
		if (action === 'hide') this.dispatchEvent(new CustomEvent('reveal', { detail: { id: menu.id }, bubbles: true }));
		if (action === 'mute') this.dispatchEvent(new CustomEvent('mute', { detail: { id: menu.id }, bubbles: true }));
		if (action === 'rollback' || action === 'rollend') this.dispatchEvent(new CustomEvent('rollback', { detail: { id: action === 'rollend' ? '' : menu.id }, bubbles: true }));
		if (action === 'fasten' || action.startsWith('fasten:')) {
			const other = action === 'fasten'
				? ((this.picked || []) as string[]).find((id) => id !== menu.id && ((this.instances || []) as Instance[]).some((item) => item.id === id))
				: action.slice(7);
			if (other) this.dispatchEvent(new CustomEvent('fasten', { detail: { a: menu.id, b: other }, bubbles: true }));
		}
		if (action === 'unfasten') this.dispatchEvent(new CustomEvent('unfasten', { detail: { id: menu.id }, bubbles: true }));
		if (action === 'delete') {
			if (menu.kind === 'folder') this.dispatchEvent(new CustomEvent('remove', { detail: { target: 'folder', id: menu.id }, bubbles: true }));
			else if (menu.kind === 'instance') this.dispatchEvent(new CustomEvent('remove', { detail: { target: 'instance', id: menu.id }, bubbles: true }));
			else if (menu.kind === 'constraint') this.dispatchEvent(new CustomEvent('remove', { detail: { target: 'constraint', id: menu.id }, bubbles: true }));
			else this.dispatchEvent(new CustomEvent('remove', { detail: { target: menu.kind === 'body' ? 'body' : 'feature', id: menu.id }, bubbles: true }));
		}
		if (action === 'paste') {
			const into = menu.kind === 'body' || menu.kind === 'feature' ? menu.id : '';
			const folder = menu.kind === 'folder' ? menu.id : '';
			this.dispatchEvent(new CustomEvent('paste', { detail: { folder, into }, bubbles: true }));
		}
		if (action === 'body') this.dispatchEvent(new CustomEvent('newbody', { bubbles: true }));
		if (action === 'insert') this.dispatchEvent(new CustomEvent('insert', { bubbles: true }));
		if (action === 'new-part') this.dispatchEvent(new CustomEvent('newpart', { bubbles: true }));
		if (action === 'export:stl' || action === 'export:step') {
			const scope = menu.kind === 'body' || menu.kind === 'instance' ? 'part' : 'this';
			this.dispatchEvent(new CustomEvent('exportstl', { detail: { kind: action.slice(7), scope, id: menu.id }, bubbles: true }));
		}
		if (action === 'update') this.dispatchEvent(new CustomEvent('update', { detail: { id: menu.id }, bubbles: true }));
		if (action === 'open-source') {
			const instances = (this.instances || []) as Instance[];
			const instance = instances.find((item) => item.id === menu.id) || instances.find((item) => menu.id.startsWith(`${item.id}:`));
			if (instance) this.dispatchEvent(new CustomEvent('open', { detail: { id: instance.source }, bubbles: true }));
		}
		if (action.startsWith('move:')) this.dispatchEvent(new CustomEvent('file', { detail: { feature: menu.id, folder: action.slice(5) }, bubbles: true }));
		this.updateTemplate();
	}

	selectItems(id: string): ContextItem[] {
		const chain = parentChain((this.features || []) as Feature[], (this.bodies || []) as Body[], id);
		return selectChoices(chain, false);
	}

	movableShape(bodyId: string): string {
		const body = ((this.bodies || []) as Body[]).find((item) => item.id === bodyId);
		if (!body || body.features.length !== 1) return '';
		const feature = ((this.features || []) as Feature[]).find((item) => item.id === body.features[0]);
		return feature && isMovableSolid(feature.type) ? feature.id : '';
	}
}

function featureNeeds(feature: Feature | undefined): string[] {
	if (!feature) return [];
	const ids = [feature.sketch, feature.guide, feature.face, feature.edge, feature.feature, feature.target, feature.tool, ...(feature.sketches || []), ...(feature.tools || [])];
	return ids.filter((id): id is string => !!id).map((id) => id.split('.')[0]).filter((id) => id !== feature.id);
}

/** Steps that stay in the tree and drop out of the solid: muted, after the rollback, or waiting on one of those. */
function heldIds(features: Feature[], bodies: Body[], mutedIds: string[], rollback: string): Set<string> {
	const muted = new Set(mutedIds);
	const held = new Set<string>();
	for (const body of bodies) {
		let ids = [...body.features];
		const at = rollback ? ids.indexOf(rollback) : -1;
		if (at >= 0) {
			for (const id of ids.slice(at + 1)) held.add(id);
			ids = ids.slice(0, at + 1);
		}
		const ready = new Set<string>();
		for (const id of ids) {
			if (muted.has(id)) {
				held.add(id);
				continue;
			}
			const needs = featureNeeds(features.find((feature) => feature.id === id)).filter((need) => body.features.includes(need));
			if (needs.some((need) => !ready.has(need))) {
				held.add(id);
				continue;
			}
			ready.add(id);
		}
	}
	return held;
}

function cssEscape(id: string): string {
	return window.CSS?.escape ? window.CSS.escape(id) : id.replace(/["\\]/g, '\\$&');
}

function rowDepth(row: HTMLElement): number {
	return Math.max(0, Math.round(((parseFloat(row.style.paddingLeft) || 8) - 8) / 16));
}

/** The row and the nested rows that belong under it. */
function rowBranch(row: HTMLElement): HTMLElement[] {
	const depth = rowDepth(row);
	const nodes = [row];
	let next = row.nextElementSibling as HTMLElement | null;
	while (next?.tagName === 'LI' && rowDepth(next) > depth) {
		nodes.push(next);
		next = next.nextElementSibling as HTMLElement | null;
	}
	return nodes;
}

/** Rows the pointer can land beside. The ghost is left out, so it cannot sit on top of the slot it is heading for. */
function openRows(list: HTMLElement, dragId: string): HTMLElement[] {
	const drag = list.querySelector(`li[data-id="${cssEscape(dragId)}"]`) as HTMLElement | null;
	const skip = new Set(drag ? rowBranch(drag) : []);
	return [...list.children].filter((node): node is HTMLElement => node instanceof HTMLElement && node.tagName === 'LI' && !skip.has(node));
}

/** The seat beside the pointer. The bottom half of a row, and anything below the last row, means after that row. */
function pointerSlot(list: HTMLElement, dragId: string, clientY: number): { id: string; kind: string; place: 'before' | 'after' } | null {
	const rows = openRows(list, dragId);
	if (!rows.length) return null;
	let hit = rows[0];
	for (const el of rows) {
		const rect = el.getBoundingClientRect();
		if (clientY < rect.top) break;
		hit = el;
	}
	const rect = hit.getBoundingClientRect();
	const place = clientY < rect.top + rect.height / 2 ? 'before' : 'after';
	return { id: hit.dataset.id || '', kind: hit.dataset.kind || '', place };
}

function rowUnder(list: HTMLElement, dragId: string, clientY: number): { el: HTMLElement; id: string } | null {
	for (const el of openRows(list, dragId)) {
		const rect = el.getBoundingClientRect();
		if (clientY >= rect.top && clientY < rect.bottom) return { el, id: el.dataset.id || '' };
	}
	return null;
}

function sameBody(bodies: Body[], dragId: string, targetId: string): boolean {
	const drag = bodies.find((body) => body.features.includes(dragId));
	const target = bodies.find((body) => body.id === targetId) || bodies.find((body) => body.features.includes(targetId));
	return !!drag && !!target && drag.id === target.id;
}

function compoundRow(features: Feature[], parentOf: Map<string, string>, id: string): string {
	const feature = features.find((item) => item.id === id);
	if (feature && (feature.type === 'merge' || feature.type === 'diff' || feature.type === 'intersect')) return id;
	return compoundParentId(features, parentOf, id);
}

function compoundParentId(features: Feature[], parentOf: Map<string, string>, id: string): string {
	const parent = parentOf.get(id) || '';
	const feature = features.find((item) => item.id === parent);
	if (feature && (feature.type === 'merge' || feature.type === 'diff' || feature.type === 'intersect')) return parent;
	return '';
}

function rootOf(parentOf: Map<string, string>, body: Body, id: string): string {
	let cursor = id;
	const seen = new Set<string>();
	while (!seen.has(cursor)) {
		seen.add(cursor);
		const parent = parentOf.get(cursor) || '';
		if (!parent || !body.features.includes(parent)) return cursor;
		cursor = parent;
	}
	return id;
}

/** Where a dragged row lands. Same body reorders. A body reorders among bodies. Null means the list would not change. */
function orderMove(features: Feature[], bodies: Body[], dragId: string, row: Row, place: 'before' | 'after'): { feature: string; before: string; ids: string[] } | null {
	const dragged = parseItemRef(dragId);
	if (dragged) {
		if (row.kind !== 'item') return null;
		const target = parseItemRef(row.id);
		if (!target || target.sketch !== dragged.sketch) return null;
		const sketch = features.find((feature) => feature.id === dragged.sketch);
		if (!sketch) return null;
		const nested = nestedItems(sketch);
		if (nested.has(dragged.item) || nested.has(target.item)) return null;
		const ids = (sketch.items || []).filter((item) => !nested.has(item.id)).map((item) => itemRef(sketch.id, item.id));
		return placed(ids, dragId, row.id, place);
	}
	if (row.kind !== 'feature' && row.kind !== 'body') return null;
	if (bodies.some((body) => body.id === dragId)) {
		const target = bodies.find((body) => body.id === row.id) || bodies.find((body) => body.features.includes(row.id));
		if (!target) return null;
		return placed(bodies.map((body) => body.id), dragId, target.id, place);
	}
	const body = bodies.find((item) => item.features.includes(dragId));
	if (!body || !sameBody(bodies, dragId, row.id)) return null;
	const tree = partTree({ features, bodies });
	const parentOf = tree.parent;
	const group = compoundParentId(features, parentOf, dragId);
	const targetGroup = row.kind === 'feature' ? compoundParentId(features, parentOf, row.id) : '';
	if (group && (group === targetGroup || row.id === group)) {
		const anchor = row.id === group ? '' : row.id;
		return placed(tree.children.get(group) || [], dragId, anchor, place);
	}
	const onto = row.kind === 'feature' ? compoundRow(features, parentOf, row.id) : '';
	if (onto && onto !== group) return null;
	const roots = tree.roots.get(body.id) || [];
	if (!roots.includes(dragId)) return null;
	if (row.kind === 'body') return placed(roots, dragId, '', place);
	if (row.id === rootOf(parentOf, body, row.id)) return placed(roots, dragId, row.id, place);
	return null;
}

/** An inserted part moves among the other inserted parts. A row inside a part counts as that part. */
function instanceMove(instances: Instance[], dragId: string, slotId: string, place: 'before' | 'after'): { feature: string; before: string; ids: string[] } | null {
	const ids = instances.map((item) => item.id);
	const owner = ids.find((id) => id === slotId || slotId.startsWith(`${id}:`));
	if (!owner) return placed(ids, dragId, '', 'after');
	return placed(ids, dragId, owner, place);
}

/** The id that should follow `moving`. Empty means last. Null means the order would not change. */
function placed(ids: string[], moving: string, anchor: string, place: 'before' | 'after'): { feature: string; before: string; ids: string[] } | null {
	if (!ids.includes(moving)) return null;
	const rest = ids.filter((id) => id !== moving);
	let before: string;
	if (!anchor || anchor === moving) before = place === 'before' ? (rest[0] || '') : '';
	else if (place === 'before') before = anchor;
	else {
		const at = rest.indexOf(anchor);
		if (at < 0) return null;
		before = rest[at + 1] || '';
	}
	const next = [...rest];
	const index = before ? next.indexOf(before) : next.length;
	if (index < 0) return null;
	next.splice(index, 0, moving);
	if (next.length === ids.length && next.every((id, at) => id === ids[at])) return null;
	return { feature: moving, before, ids: next };
}

function fastenedAlready(joints: Joint[], left: string, right: string): boolean {
	const seen = new Set([left]);
	const queue = [left];
	while (queue.length) {
		const id = queue.pop() as string;
		for (const joint of joints) {
			const other = joint.a === id ? joint.b : joint.b === id ? joint.a : '';
			if (!other || seen.has(other)) continue;
			if (other === right) return true;
			seen.add(other);
			queue.push(other);
		}
	}
	return false;
}

/** Moves the dragged row, and the rows nested under it, to the seat the pointer is holding. */
function previewRows(rows: Row[], preview: { feature: string; before: string; ids: string[] } | null): Row[] {
	if (!preview?.feature) return rows;
	const start = rows.findIndex((row) => row.id === preview.feature);
	if (start < 0) return rows;
	const depth = rows[start].depth;
	let end = start + 1;
	while (end < rows.length && rows[end].depth > depth) end += 1;
	const block = rows.slice(start, end);
	const rest = [...rows.slice(0, start), ...rows.slice(end)];
	let at = rest.length;
	if (preview.before) {
		const index = rest.findIndex((row) => row.id === preview.before);
		if (index >= 0) at = index;
	} else {
		const tailId = preview.ids.filter((id) => id !== preview.feature).at(-1) || '';
		const tail = tailId ? rest.findIndex((row) => row.id === tailId) : -1;
		if (tail >= 0) {
			const nest = rest[tail].depth;
			let after = tail + 1;
			while (after < rest.length && rest[after].depth > nest) after += 1;
			at = after;
		}
	}
	rest.splice(at, 0, ...block);
	return rest;
}

/** The same tree a part shows, shifted under an inserted part. Ids are prefixed so they stay distinct. */
function designRows(features: Feature[], bodies: Body[], folders: Folder[], collapsed?: Set<string>, prefix = '', depth = 0): Row[] {
	const tree = partTree({ features, bodies });
	const parentOf = tree.parent;
	const childOrder = tree.children;
	const rows: Row[] = [];
	const placed = new Set<string>();
	const placedBodies = new Set<string>();
	const idOf = (id: string) => prefix ? `${prefix}:${id}` : id;
	const emit = (feature: Feature, level: number) => {
		if (placed.has(feature.id)) return;
		placed.add(feature.id);
		const listed = childOrder.get(feature.id);
		const children = listed
			? listed.flatMap((id) => {
				const child = features.find((item) => item.id === id);
				return child ? [child] : [];
			})
			: features.filter((item) => parentOf.get(item.id) === feature.id);
		const items = feature.type === 'sketch' ? feature.items || [] : [];
		rows.push({
			kind: 'feature',
			id: idOf(feature.id),
			name: feature.name || feature.id,
			type: feature.type,
			depth: level,
			branch: children.length > 0 || items.length > 0,
			auto: parentOf.has(feature.id),
		});
		if (!children.length && !items.length) return;
		if (collapsed?.has(idOf(feature.id))) {
			for (const child of children) hideBranch(child, features, parentOf, placed);
			return;
		}
		if (items.length) emitItems(feature, level + 1);
		for (const child of children) emit(child, level + 1);
	};
	const emitItems = (sketch: Feature, level: number) => {
		const items = sketch.items || [];
		const nested = nestedItems(sketch);
		const walk = (item: SketchItem, itemLevel: number) => {
			const id = idOf(itemRef(sketch.id, item.id));
			const operands = isCombo(item)
				? [item.target, ...(item.tools || [])].map((part) => items.find((entry) => entry.id === part)).filter((entry): entry is SketchItem => !!entry)
				: [];
			rows.push({ kind: 'item', id, name: itemName(item), type: item.kind, depth: itemLevel, branch: operands.length > 0, auto: true, holds: itemConstraints(sketch, item.id).length || undefined });
			if (collapsed?.has(id)) return;
			for (const operand of operands) walk(operand, itemLevel + 1);
		};
		for (const item of items) if (!nested.has(item.id)) walk(item, level);
	};
	const emitBody = (body: Body, level: number) => {
		const members = body.features
			.map((id) => features.find((feature) => feature.id === id))
			.filter((feature): feature is Feature => !!feature && !parentOf.has(feature.id));
		rows.push({ kind: 'body', id: idOf(body.id), name: body.name || body.id, type: 'body', depth: level, branch: members.length > 0, auto: false, colour: body.colour });
		if (collapsed?.has(idOf(body.id))) {
			for (const feature of members) hideBranch(feature, features, parentOf, placed);
			return;
		}
		for (const feature of members) emit(feature, level + 1);
	};
	for (const folder of folders) {
		const grouped = bodies.filter((body) => bodyFolder(body, features) === folder.id);
		rows.push({ kind: 'folder', id: idOf(folder.id), name: folder.name, type: 'folder', depth, branch: true, auto: false });
		for (const body of grouped) placedBodies.add(body.id);
		if (collapsed?.has(idOf(folder.id))) continue;
		for (const body of grouped) emitBody(body, depth + 1);
	}
	for (const body of bodies) {
		if (placedBodies.has(body.id)) continue;
		emitBody(body, depth);
	}
	for (const feature of features) {
		if (placed.has(feature.id) || bodies.some((body) => body.features.includes(feature.id))) continue;
		emit(feature, depth);
	}
	return rows;
}

function browserRows(features: Feature[], bodies: Body[], folders: Folder[], collapsed?: Set<string>, instances: Instance[] = [], sources: Record<string, number> = {}, joints: Joint[] = [], ties: SolidConstraint[] = []): Row[] {
	const tree = partTree({ features, bodies });
	const parentOf = tree.parent;
	const childOrder = tree.children;
	const rows: Row[] = [];
	const placed = new Set<string>();
	const placedBodies = new Set<string>();
	for (const instance of instances) {
		const partFeatures = instance.features || [];
		const partBodies = instance.bodies || [];
		const stale = Number(sources[instance.source] || 0) > instance.version;
		const nested = designRows(partFeatures, partBodies, instance.folders || [], collapsed, instance.id, 1);
		rows.push({ kind: 'instance', id: instance.id, name: instance.name || instance.id, type: 'instance', depth: 0, branch: nested.length > 0 || partBodies.length > 0, auto: false, stale, colour: instance.colour });
		if (collapsed?.has(instance.id)) continue;
		if (partFeatures.length) {
			rows.push(...nested);
			continue;
		}
		for (const body of partBodies) {
			const featureIds = body.features || [];
			const bodyId = `${instance.id}:${body.id}`;
			rows.push({
				kind: 'member',
				id: bodyId,
				name: body.name || (featureIds.length === 1 ? featureIds[0] : body.id),
				colour: body.colour,
				type: 'body',
				depth: 1,
				branch: featureIds.length > 1,
				auto: true,
			});
			if (featureIds.length <= 1 || collapsed?.has(bodyId)) continue;
			for (const featureId of featureIds) {
				rows.push({ kind: 'member', id: `${instance.id}:${featureId}`, name: featureId, type: 'feature', depth: 2, auto: true });
			}
		}
	}
	for (const joint of joints) {
		const left = instances.find((item) => item.id === joint.a);
		const right = instances.find((item) => item.id === joint.b);
		rows.push({ kind: 'joint', id: joint.id, name: `${left?.name || joint.a} · ${right?.name || joint.b}`, type: 'joint', depth: 0, auto: false });
	}
	const emit = (feature: Feature, depth: number) => {
		if (placed.has(feature.id)) return;
		placed.add(feature.id);
		const listed = childOrder.get(feature.id);
		const children = listed
			? listed.flatMap((id) => {
				const child = features.find((item) => item.id === id);
				return child ? [child] : [];
			})
			: features.filter((item) => parentOf.get(item.id) === feature.id);
		const items = feature.type === 'sketch' ? feature.items || [] : [];
		const heldTies = ties.filter((tie) => tie.a === feature.id || tie.b === feature.id);
		rows.push({
			kind: 'feature',
			id: feature.id,
			name: feature.name || feature.id,
			type: feature.type,
			depth,
			branch: children.length > 0 || items.length > 0,
			auto: parentOf.has(feature.id),
			holds: heldTies.length || undefined,
		});
		if (!children.length && !items.length) return;
		if (collapsed?.has(feature.id)) {
			for (const child of children) hideBranch(child, features, parentOf, placed);
			return;
		}
		if (items.length) emitItems(feature, depth + 1);
		for (const child of children) emit(child, depth + 1);
	};
	const emitItems = (sketch: Feature, depth: number) => {
		const items = sketch.items || [];
		const nested = nestedItems(sketch);
		const walk = (item: SketchItem, level: number) => {
			const id = itemRef(sketch.id, item.id);
			const operands = isCombo(item)
				? [item.target, ...(item.tools || [])].map((part) => items.find((entry) => entry.id === part)).filter((entry): entry is SketchItem => !!entry)
				: [];
			rows.push({ kind: 'item', id, name: itemName(item), type: item.kind, depth: level, branch: operands.length > 0, auto: true, holds: itemConstraints(sketch, item.id).length || undefined });
			if (collapsed?.has(id)) return;
			for (const operand of operands) walk(operand, level + 1);
		};
		for (const item of items) if (!nested.has(item.id)) walk(item, depth);
	};
	const emitBody = (body: Body, depth: number) => {
		const members = body.features
			.map((id) => features.find((feature) => feature.id === id))
			.filter((feature): feature is Feature => !!feature && !parentOf.has(feature.id));
		rows.push({ kind: 'body', id: body.id, name: body.name || body.id, type: 'body', depth, branch: members.length > 0, auto: false, colour: body.colour });
		if (collapsed?.has(body.id)) {
			for (const feature of members) hideBranch(feature, features, parentOf, placed);
			return;
		}
		for (const feature of members) emit(feature, depth + 1);
	};
	for (const folder of folders) {
		const grouped = bodies.filter((body) => bodyFolder(body, features) === folder.id);
		rows.push({ kind: 'folder', id: folder.id, name: folder.name, type: 'folder', depth: 0, branch: true, auto: false });
		for (const body of grouped) placedBodies.add(body.id);
		if (collapsed?.has(folder.id)) continue;
		for (const body of grouped) emitBody(body, 1);
	}
	for (const body of bodies) {
		if (placedBodies.has(body.id)) continue;
		emitBody(body, 0);
	}
	for (const feature of features) {
		if (placed.has(feature.id) || bodies.some((body) => body.features.includes(feature.id))) continue;
		emit(feature, 0);
	}
	return rows;
}

function hideBranch(feature: Feature, features: Feature[], parentOf: Map<string, string>, placed: Set<string>) {
	placed.add(feature.id);
	for (const nested of features) if (parentOf.get(nested.id) === feature.id) hideBranch(nested, features, parentOf, placed);
}

function eyeGlyph(mode: 'shown' | 'hidden' | 'locked') {
	if (mode === 'locked') return svg`<svg viewBox="0 0 16 16"><path d="M1.5 8 Q8 3.5 14.5 8 Q8 12.5 1.5 8 M3 3 L13 13" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	return svg`<svg viewBox="0 0 16 16"><path d="M1.5 8 Q8 3.5 14.5 8 Q8 12.5 1.5 8" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="8" r="2" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
}

function glyph(type: string) {
	if (type === 'folder') return svg`<svg viewBox="0 0 16 16"><path d="M1.5 4.5 H6 L7.2 6 H14.5 V12.5 H1.5 Z" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'body') return svg`<svg viewBox="0 0 16 16"><path d="M3 4.5 H13 V12.5 H3 Z" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'instance') return svg`<svg viewBox="0 0 24 24"><path d="M12 4.5 19.5 8.5v7L12 19.5 4.5 15.5v-7z M12 12.5 19.5 8.5 M12 12.5 4.5 8.5 M12 12.5v7" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
	if (type === 'joint') return svg`<svg viewBox="0 0 16 16"><path d="M2 5.5 H6 V10.5 H2 Z M10 5.5 H14 V10.5 H10 Z M6 8 H10" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'constraint') return svg`<svg viewBox="0 0 16 16"><path d="M3 8 H13 M8 3 V13" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><circle cx="8" cy="8" r="2.2" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'merge') return svg`<svg viewBox="0 0 16 16"><path d="M2 3 H9 V6 H14 V13 H7 V10 H2 Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>`;
	if (type === 'diff' || type === 'intersect') return svg`<svg viewBox="0 0 16 16"><path d="M2 3 H9 V10 H2 Z M7 6 H14 V13 H7 Z" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'sphere') return svg`<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.2" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M3 8 H13 M8 3 C6 5 6 11 8 13 C10 11 10 5 8 3" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'cylinder' || type === 'tube' || type === 'cone') return svg`<svg viewBox="0 0 16 16"><ellipse cx="8" cy="4" rx="4.5" ry="1.8" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M3.5 4 V12 C3.5 13 6 14 8 14 C10 14 12.5 13 12.5 12 V4" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'torus') return svg`<svg viewBox="0 0 16 16"><ellipse cx="8" cy="8" rx="5.5" ry="2.4" fill="none" stroke="currentColor" stroke-width="1.2"/><ellipse cx="8" cy="8" rx="2.2" ry="1" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'sketch') return svg`<svg viewBox="0 0 16 16"><path d="M3 12 L6 11 L12 5 L10 3 L4 9 Z M10 3 L12 5" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'circle' || type === 'hole' || type === 'cut') return svg`<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'line') return svg`<svg viewBox="0 0 16 16"><path d="M3 13 L13 3" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`;
	if (type === 'curve') return svg`<svg viewBox="0 0 16 16"><path d="M3 12c1.6 0 2.2-6 5-6s3.2 6 5 6" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><circle cx="8" cy="6" r="1" fill="currentColor"/></svg>`;
	if (type === 'arc') return svg`<svg viewBox="0 0 16 16"><path d="M3 12 A6.5 6.5 0 0 1 13 6" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`;
	if (type === 'rectangle') return svg`<svg viewBox="0 0 16 16"><path d="M2.5 4.5 H13.5 V11.5 H2.5 Z" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'polygon') return svg`<svg viewBox="0 0 16 16"><path d="M8 2.5 L13 5.25 V10.75 L8 13.5 L3 10.75 V5.25 Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>`;
	if (type === 'text') return svg`<svg viewBox="0 0 16 16"><path d="M3 3.5 H13 M8 3.5 V13" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`;
	if (type === 'prism') return svg`<svg viewBox="0 0 16 16"><path d="M5.5 2.5h5L13 4.5l-2.5 2h-5L3 4.5z M3 4.5v7l2.5 2h5l2.5-2v-7 M5.5 6.5v7 M10.5 6.5v7" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>`;
	if (type === 'pyramid') return svg`<svg viewBox="0 0 16 16"><path d="M8 2 13.5 12.5 8 14.5 2.5 12.5z M8 2v12.5 M2.5 12.5h11" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>`;
	if (type === 'thread') return svg`<svg viewBox="0 0 16 16"><path d="M5.5 2h5M5.5 14h5M5.5 2v12M10.5 2v12M5.5 4.2l5 2.1M5.5 7.6l5 2.1M5.5 11l5 2.1" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
	if (type === 'fillet') return svg`<svg viewBox="0 0 16 16"><path d="M3 13 V6 Q3 3 6 3 H13" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`;
	if (type === 'chamfer') return svg`<svg viewBox="0 0 16 16"><path d="M3 13 V7 L7 3 H13" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
	if (type === 'shell') return svg`<svg viewBox="0 0 16 16"><path d="M3 6 H13 V13 H3 Z M5 6 V8 H11 V6" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'slice') return svg`<svg viewBox="0 0 16 16"><path d="M8 8 V2.6 M8 8 H13.4 M8 2.6 A5.4 5.4 0 1 0 13.4 8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>`;
	if (type === 'sheet') return svg`<svg viewBox="0 0 16 16"><path d="M2 11 H8 L13 5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
	if (type === 'import') return svg`<svg viewBox="0 0 16 16"><path d="M3 3.5 H10 L13 6.5 V13 H3 Z M10 3.5 V6.5 H13" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	return svg`<svg viewBox="0 0 16 16"><path d="M8 2 L14 5.5 V11 L8 14.5 L2 11 V5.5 Z M8 8.2 L14 5.5 M8 8.2 L2 5.5 M8 8.2 V14.5" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
}

if (!customElements.get('cad-tree')) customElements.define('cad-tree', CadTree);
