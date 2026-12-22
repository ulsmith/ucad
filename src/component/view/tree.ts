import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { partLocked } from '@/library/localShape';
import { Body, Feature, Instance } from '@/types/document';
import { hideTip, showTip } from '@/library/tip';
import { cadDocument } from '@/store/document';
import '../common/context-menu';
import { heldIds, previewRows, browserRows, eyeGlyph, glyph } from './tree-lib';
import type { Folder } from './tree-lib';
import { CadTreeRows } from './tree-rows';
import { CadTreeDrag } from './tree-drag';
import { CadTreeMenu } from './tree-menu';

/**
 * @view @component CadViewTree
 *
 * The parts of the open design, listed like a file browser. A sketch lists the shapes it is made of.
 */
class CadTree extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewTree');
		this.rowsJob = new CadTreeRows();
		this.rowsJob.page = this;
		this.dragJob = new CadTreeDrag();
		this.dragJob.page = this;
		this.menuJob = new CadTreeMenu();
		this.menuJob.page = this;
		this.attachJobs();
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

	/** Read the open part and selection from the document store. */
	connected() {
		const root = this.getRootNode();
		if (!(root instanceof ShadowRoot) || (root.host as HTMLElement)?.localName !== 'cad-template-workspace') return;
		this.stopStore = cadDocument.subscribe(() => this.readStore());
		this.readStore();
	}

	disconnected() {
		this.stopStore?.();
		this.stopStore = null;
		this.finish(false);
		this.seat = null;
		this.ghostAt = '';
	}

	/** Copy the store document and selection onto this tree. */
	readStore() {
		const document = cadDocument.document;
		this.features = document?.features || [];
		this.bodies = document?.bodies || [];
		this.instances = document?.instances || [];
		this.joints = document?.joints || [];
		this.ties = document?.constraints || [];
		this.folders = document?.folders || [];
		this.muted = document?.muted || [];
		this.rollback = document?.rollback || '';
		this.selected = cadDocument.selected;
		this.picked = cadDocument.picked;
	}

	/** Copy each job view's actions onto the parts tree. */
	attachJobs() {
		const jobs = [this.rowsJob, this.dragJob, this.menuJob];
		for (const job of jobs) {
			job.page = this;
			for (const name of Object.getOwnPropertyNames(Object.getPrototypeOf(job))) {
				if (name === 'constructor' || name === 'template') continue;
				if (typeof this[name] === 'function') continue;
				const method = job[name];
				if (typeof method !== 'function') continue;
				this[name] = (...args) => method.apply(job, args);
			}
		}
	}

}

if (!customElements.get('cad-tree')) customElements.define('cad-tree', CadTree);
