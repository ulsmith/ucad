import CustomHTMLElement from 'custom-web-component';
import { html, svg } from 'lit-html';
import { hideTip, showTip } from '@/library/tip';

/**
 * @template @component CadTemplateDocumentTabs
 *
 * One tab per open part or assembly. The name is edited from the pencil, then saved.
 * Names shrink to the icons before the strip scrolls. Drag a tab to reorder it.
 * Right-click a tab to close it, close the others, or close every tab.
 */
class CadDocumentTabs extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadTemplateDocumentTabs');
		this.tabs = [];
		this.active = '';
		this.editingId = '';
		this.draftName = null;
		this.dragId = '';
		this.dragOrder = null;
		this.moved = false;
		this.suppressClick = false;
		this.fitFrame = 0;
		this.onPointerMove = (event: PointerEvent) => this.dragMove(event);
		this.onPointerUp = (event: PointerEvent) => this.dragEnd(event);
		this.observer = new ResizeObserver(() => this.scheduleFit());
	}

	static get observedProperties() {
		return ['tabs', 'active'];
	}

	static template(this: CadDocumentTabs) {
		const source: { id: string; name: string; place?: string; where?: string; dirty?: boolean; kind?: string; loading?: boolean; failed?: boolean }[] = this.tabs || [];
		const order: string[] | null = this.dragOrder;
		const tabs = order ? order.map((id) => source.find((tab) => tab.id === id)).filter((tab): tab is typeof source[number] => !!tab) : source;
		return html`
			<style>
				:host { display: flex; align-items: flex-end; gap: 4px; min-width: 0; min-height: 36px; padding: 6px 8px 0; background: var(--cad-page); border-bottom: 1px solid var(--cad-line); overflow-x: hidden; overflow-y: hidden; scrollbar-width: thin; scrollbar-color: var(--cad-border) transparent; }
				:host(.float) { box-sizing: border-box; align-items: center; min-height: 0; padding: 4px 6px; border: 1px solid var(--cad-border); border-radius: 10px; background: var(--cad-panel-glass); box-shadow: 0 8px 24px var(--cad-overlay); backdrop-filter: var(--cad-panel-blur, blur(14px)); transition: opacity 160ms ease; }
				:host(.float.dim) { opacity: var(--cad-panel-fade, 0.42); }
				:host(.float.dim:hover), :host(.float.dim:focus-within) { opacity: 1; }
				:host(.float.sorting) { overflow: visible; }
				:host(.held), :host(.held) .tab, :host(.held) .tab button { cursor: move; }
				.tab { display: flex; align-items: center; flex: 0 0 auto; background: var(--cad-inset); border: 1px solid var(--cad-line); border-bottom: 0; border-radius: 6px 6px 0 0; cursor: pointer; user-select: none; }
				.tab.active { background: var(--cad-panel); border-color: var(--cad-border); }
				:host(.float) .tab { border-bottom: 1px solid var(--cad-line); border-radius: 8px; }
				:host(.float) .tab.active { background: var(--cad-wash); border-color: var(--cad-accent); }
				.tab.dragging { z-index: 5; box-shadow: 0 8px 18px rgba(0, 0, 0, 0.28); }
				.tab.renaming, .tab.renaming:active { cursor: auto; }
				button { background: transparent; color: var(--cad-text); border: 0; font: inherit; cursor: pointer; }
				button.name { display: flex; align-items: center; min-width: 0; padding: 6px 4px 6px 8px; cursor: pointer; }
				button.name .text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
				:host(.icons) button.name { display: none; }
				.mark { display: grid; flex: none; width: 16px; height: 16px; margin-left: 8px; color: var(--cad-muted); }
				.mark.kind { margin-left: 4px; }
				.tab.active .mark { color: var(--cad-accent); }
				.mark.dirty, .tab.active .mark.dirty { opacity: 0.3; }
				.mark.fail, .tab.active .mark.fail { color: var(--cad-error); }
				.tab.failed button.name { color: var(--cad-error); }
				.mark svg, button svg { pointer-events: none; }
				.mark svg { width: 16px; height: 16px; }
				.busy { flex: none; width: 14px; height: 14px; margin-left: 8px; border: 2px solid color-mix(in srgb, var(--cad-accent) 35%, var(--cad-border)); border-top-color: var(--cad-accent); border-radius: 50%; animation: tab-spin 0.7s linear infinite; }
				@keyframes tab-spin { to { transform: rotate(360deg); } }
				@media (prefers-reduced-motion: reduce) {
					.busy { animation: none; }
					:host(.float) { transition: none; }
				}
				button.close { color: var(--cad-muted); padding: 6px 10px 6px 4px; cursor: pointer; }
				button.edit, button.save { color: var(--cad-muted); padding: 6px 4px; display: grid; cursor: pointer; }
				button.save { color: var(--cad-accent); }
				button.edit svg, button.save svg { width: 14px; height: 14px; }
				.tab.active button.name { color: var(--cad-accent); }
				input.name {
					width: 120px;
					margin: 4px 0 4px 8px;
					padding: 2px 6px;
					background: var(--cad-inset);
					color: var(--cad-accent);
					border: 1px solid var(--cad-border);
					border-radius: 4px;
					font: inherit;
					cursor: auto;
					user-select: text;
				}
			</style>
			${tabs.map((tab) => html`
				<div class="tab ${tab.id === this.active ? 'active' : ''} ${this.editingId === tab.id ? 'renaming' : ''} ${this.dragId === tab.id ? 'dragging' : ''} ${tab.failed && !tab.loading ? 'failed' : ''}" data-id=${tab.id} aria-busy=${tab.loading ? 'true' : 'false'} @pointerdown=${(event: PointerEvent) => this.dragStart(event, tab.id)} @contextmenu=${(event: MouseEvent) => this.openMenu(event, tab.id)} @pointerenter=${(event: PointerEvent) => this.tipName(event, tab.name)} @pointerleave=${() => hideTip()}>
					${tab.loading
						? html`<span class="busy" role="status" aria-label=${`Loading ${tab.name}`}></span>`
						: tab.failed
							? html`<span class="mark fail" role="img" aria-label=${`Could not open ${tab.name}`} @click=${() => { if (this.editingId !== tab.id) this.pick(tab.id); }} @pointerenter=${(event: PointerEvent) => showTip(event.currentTarget as HTMLElement, `Could not open ${tab.name}`)} @pointerleave=${(event: PointerEvent) => this.restoreTip(event, tab.name)}>${failGlyph()}</span>`
							: html`<span class="mark ${tab.dirty ? 'dirty' : ''}" role="img" aria-label=${tab.where || 'Not saved yet'} @click=${() => { if (this.editingId !== tab.id) this.pick(tab.id); }} @pointerenter=${(event: PointerEvent) => showTip(event.currentTarget as HTMLElement, tab.where || 'Not saved yet')} @pointerleave=${(event: PointerEvent) => this.restoreTip(event, tab.name)}>${placeGlyph(tab.place)}</span>`}
					<span class="mark kind" role="img" aria-label=${tab.kind === 'assembly' ? 'Assembly' : 'Part'} @click=${() => { if (this.editingId !== tab.id) this.pick(tab.id); }} @pointerenter=${(event: PointerEvent) => showTip(event.currentTarget as HTMLElement, tab.kind === 'assembly' ? 'Assembly' : 'Part')} @pointerleave=${(event: PointerEvent) => this.restoreTip(event, tab.name)}>${kindGlyph(tab.kind)}</span>
					${tab.id === this.active && this.editingId === tab.id
						? html`
							<input class="name" aria-label="File name" .value=${this.draftName == null ? tab.name : this.draftName} @input=${(event: Event) => { this.draftName = (event.target as HTMLInputElement).value; }} @keydown=${(event: KeyboardEvent) => this.nameKey(event, tab.id)} />
							<button class="save" type="button" aria-label="Save name" @click=${() => this.commit(tab.id)}>${checkGlyph()}</button>
						`
						: html`<button class="name" type="button" @click=${() => this.pick(tab.id)}><span class="text">${tab.name}</span></button>`}
					${tab.id === this.active && this.editingId !== tab.id ? html`<button class="edit" type="button" aria-label="Rename file" @click=${() => this.begin(tab)}>${pencilGlyph()}</button>` : ''}
					<button class="close" type="button" aria-label=${`Close ${tab.name}`} @click=${() => this.close(tab.id)}>×</button>
				</div>
			`)}
		`;
	}

	connected() {
		this.observer.observe(this);
	}

	disconnected() {
		this.observer.disconnect();
		if (this.fitFrame) cancelAnimationFrame(this.fitFrame);
		this.fitFrame = 0;
		this.stopDrag();
	}

	propertyChanged(name: string) {
		if (name === 'active' && this.editingId && this.editingId !== this.active) {
			this.editingId = '';
			this.draftName = null;
		}
		this.updateTemplate();
	}

	templateUpdated() {
		const input = this.shadowRoot?.querySelector('input.name') as HTMLInputElement | null;
		if (input && !input.dataset.ready) {
			input.dataset.ready = '1';
			input.focus();
			input.select();
		}
		this.scheduleFit();
	}

	scheduleFit() {
		if (this.fitFrame) return;
		this.fitFrame = requestAnimationFrame(() => {
			this.fitFrame = 0;
			this.fit();
		});
	}

	/** Shrink every name together until the row fits. Scroll only once the names are gone. */
	fit() {
		if (this.moved) return;
		const texts = [...(this.shadowRoot?.querySelectorAll('button.name .text') || [])] as HTMLElement[];
		const overflow = () => this.scrollWidth > this.clientWidth + 1;
		const apply = (width: number) => {
			const icons = width <= 0;
			this.classList.toggle('icons', icons);
			for (const text of texts) text.style.maxWidth = icons ? '' : `${width}px`;
		};
		this.style.overflowX = 'hidden';
		apply(10000);
		if (!overflow()) {
			apply(10000);
			for (const text of texts) text.style.maxWidth = '';
			this.classList.remove('icons');
			return;
		}
		let low = 0;
		let high = 360;
		let best = 0;
		while (low <= high) {
			const mid = (low + high) >> 1;
			apply(mid);
			if (!overflow()) {
				best = mid;
				low = mid + 1;
			} else high = mid - 1;
		}
		apply(best);
		if (overflow()) this.style.overflowX = 'auto';
	}

	pick(id: string) {
		if (this.suppressClick || this.moved) return;
		this.dispatchEvent(new CustomEvent('pick', { detail: { id }, bubbles: true }));
	}

	begin(tab: { id: string; name: string }) {
		this.editingId = tab.id;
		this.draftName = tab.name;
		this.updateTemplate();
	}

	commit(id: string) {
		const name = (this.draftName == null ? '' : this.draftName).trim();
		this.editingId = '';
		this.draftName = null;
		this.updateTemplate();
		if (name) this.dispatchEvent(new CustomEvent('title', { detail: { id, name }, bubbles: true }));
	}

	nameKey(event: KeyboardEvent, id: string) {
		if (event.key === 'Enter') {
			event.preventDefault();
			this.commit(id);
		}
		if (event.key === 'Escape') {
			event.preventDefault();
			this.editingId = '';
			this.draftName = null;
			this.updateTemplate();
		}
	}

	close(id: string) {
		this.dispatchEvent(new CustomEvent('close', { detail: { id }, bubbles: true }));
	}

	/** Ask the scaffold to show Close, Close others, and Close all for this tab. */
	openMenu(event: MouseEvent, id: string) {
		event.preventDefault();
		event.stopPropagation();
		hideTip();
		this.dispatchEvent(new CustomEvent('tab-menu', { detail: { id, x: event.clientX, y: event.clientY }, bubbles: true }));
	}

	tipName(event: PointerEvent, name: string) {
		const tab = event.currentTarget as HTMLElement;
		if (this.nameFits(tab)) return;
		showTip(tab, name);
	}

	restoreTip(event: PointerEvent, name: string) {
		hideTip();
		const tab = (event.currentTarget as HTMLElement).closest('.tab') as HTMLElement | null;
		if (!tab || this.nameFits(tab)) return;
		showTip(tab, name);
	}

	nameFits(tab: HTMLElement) {
		const text = tab.querySelector('.text') as HTMLElement | null;
		if (!text || !text.getClientRects().length) return false;
		return text.scrollWidth <= text.clientWidth + 1;
	}

	dragStart(event: PointerEvent, id: string) {
		if (event.button !== 0 || this.editingId) return;
		const target = event.target as Element | null;
		if (target?.closest('button.close, button.edit, button.save, input')) return;
		const tab = event.currentTarget as HTMLElement;
		const rect = tab.getBoundingClientRect();
		this.dragId = id;
		this.dragX = event.clientX;
		this.dragOffsetX = event.clientX - rect.left;
		this.dragTop = rect.top;
		this.dragWidth = rect.width;
		this.pointerId = event.pointerId;
		this.moved = false;
		this.dragOrder = null;
		this.armHold();
		window.addEventListener('pointermove', this.onPointerMove);
		window.addEventListener('pointerup', this.onPointerUp);
		window.addEventListener('pointercancel', this.onPointerUp);
	}

	dragMove(event: PointerEvent) {
		if (event.pointerId !== this.pointerId || !this.dragId) return;
		if (!this.moved && Math.abs(event.clientX - this.dragX) < 5) return;
		if (!this.moved) this.liftTab();
		event.preventDefault();
		const box = this.getBoundingClientRect();
		if (this.scrollWidth > this.clientWidth) {
			if (event.clientX < box.left + 28) this.scrollLeft -= 14;
			else if (event.clientX > box.right - 28) this.scrollLeft += 14;
		}
		this.park(event.clientX);
	}

	/** Take the tab out of the row so the others close up, then hold it under the pointer. */
	liftTab() {
		const tab = this.tabNode(this.dragId);

		if (!tab) return;

		const height = this.getBoundingClientRect().height;
		this.moved = true;
		this.classList.add('sorting');
		tab.classList.add('dragging');
		tab.style.position = 'fixed';
		tab.style.width = `${this.dragWidth}px`;
		tab.style.pointerEvents = 'none';
		this.style.minHeight = `${height}px`;
		this.style.overflow = 'visible';
		this.placeHeld(tab, this.dragX - this.dragOffsetX, this.dragTop);
		try { this.setPointerCapture(this.pointerId); } catch { /* The pointer may already be gone. */ }
	}

	/**
	 * The held tab is out of the row, so the place it will land is the slot under the pointer.
	 * A margin shows that slot without moving the edges the pointer is measured against.
	 */
	park(clientX: number) {
		const tab = this.tabNode(this.dragId);
		const flow = this.flowNodes();

		if (!tab) return;

		this.placeHeld(tab, clientX - this.dragOffsetX, this.dragTop);
		for (const node of flow) {
			node.style.marginLeft = '';
			node.style.marginRight = '';
		}
		let index = flow.length;
		for (let i = 0; i < flow.length; i += 1) {
			const spot = flow[i].getBoundingClientRect();
			if (clientX < spot.left + spot.width / 2) {
				index = i;
				break;
			}
		}
		const hole = `${this.dragWidth + 4}px`;
		if (flow[index]) flow[index].style.marginLeft = hole;
		else if (flow.length) flow[flow.length - 1].style.marginRight = hole;
		const ids = flow.map((node) => node.dataset.id || '').filter(Boolean);
		this.dragOrder = [...ids.slice(0, index), this.dragId, ...ids.slice(index)];
	}

	dragEnd(event: PointerEvent) {
		if (event.pointerId !== this.pointerId) return;
		const order = this.moved ? this.dragOrder : null;
		this.releaseDrag();
		if (order?.length) {
			this.suppressClick = true;
			this.dispatchEvent(new CustomEvent('order', { detail: { ids: order }, bubbles: true }));
			window.setTimeout(() => { this.suppressClick = false; }, 0);
		}
		this.updateTemplate();
	}

	armHold() {
		this.disarmHold();
		this.holdTimer = window.setTimeout(() => {
			this.holdTimer = 0;
			if (this.dragId) this.classList.add('held');
		}, 250);
	}

	disarmHold() {
		if (this.holdTimer) window.clearTimeout(this.holdTimer);
		this.holdTimer = 0;
		this.classList.remove('held');
	}

	releaseDrag() {
		this.disarmHold();
		window.removeEventListener('pointermove', this.onPointerMove);
		window.removeEventListener('pointerup', this.onPointerUp);
		window.removeEventListener('pointercancel', this.onPointerUp);
		if (this.pointerId) {
			try { this.releasePointerCapture(this.pointerId); } catch { /* Capture was not set. */ }
		}
		for (const node of this.shadowRoot?.querySelectorAll('.tab') || []) {
			if (!(node instanceof HTMLElement)) continue;
			node.classList.remove('dragging');
			node.style.position = '';
			node.style.left = '';
			node.style.top = '';
			node.style.width = '';
			node.style.pointerEvents = '';
			node.style.marginLeft = '';
			node.style.marginRight = '';
		}
		this.classList.remove('sorting');
		this.style.overflow = '';
		this.style.minHeight = '';
		this.dragId = '';
		this.dragOrder = null;
		this.pointerId = 0;
		this.moved = false;
		this.scheduleFit();
	}

	stopDrag() {
		this.releaseDrag();
	}

	shownIds() {
		const nodes = [...(this.shadowRoot?.querySelectorAll('.tab') || [])] as HTMLElement[];
		return nodes.map((node) => node.dataset.id || '').filter(Boolean);
	}

	flowNodes() {
		const nodes = [...(this.shadowRoot?.querySelectorAll('.tab') || [])] as HTMLElement[];
		return nodes.filter((node) => node.dataset.id !== this.dragId);
	}

	tabNode(id: string) {
		const node = this.shadowRoot?.querySelector(`.tab[data-id="${CSS.escape(id)}"]`);
		return node instanceof HTMLElement ? node : null;
	}

	/** Place a held tab at viewport coordinates. Glass makes a fixed offset relative to the strip. */
	placeHeld(tab: HTMLElement, left: number, top: number) {
		tab.style.left = '0px';
		tab.style.top = '0px';
		const origin = tab.getBoundingClientRect();
		tab.style.left = `${left - origin.left}px`;
		tab.style.top = `${top - origin.top}px`;
	}
}

/** Warning mark for a tab that could not be opened. */
function failGlyph() {
	return svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><path d="M12 16h.01"/></svg>`;
}

function placeGlyph(place?: string) {
	if (place === 'cloud') return svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>`;
	if (place === 'disk') return svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><path d="M22 12H2"/><path d="M6 16h.01"/><path d="M10 16h.01"/></svg>`;
	if (place === 'drive') return svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4h8l5 8-5 8H8L3 12z"/><path d="M8 4 12 12 8 20"/><path d="M16 4 12 12l4 8"/></svg>`;
	return svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M9 15h6"/><path d="M12 12v6"/></svg>`;
}

function kindGlyph(kind?: string) {
	if (kind === 'assembly') return svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14h6.5v6H4z"/><path d="M13.5 14H20v6h-6.5z"/><path d="M8.75 4h6.5v6h-6.5z"/></svg>`;
	return svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4.5 19.5 8.5v7L12 19.5 4.5 15.5v-7z"/><path d="M12 12.5 19.5 8.5"/><path d="M12 12.5 4.5 8.5"/><path d="M12 12.5v7"/></svg>`;
}

function pencilGlyph() {
	return svg`<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M11.2 1.8 14.2 4.8 5.5 13.5 2 14l.5-3.5 8.7-8.7zM12 2.6 3.4 11.2l-.2 1.6 1.6-.2L13.4 4 12 2.6z"/></svg>`;
}

function checkGlyph() {
	return svg`<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M6.2 11.4 2.8 8l1.1-1.1 2.3 2.3 6-6L13.3 4.3z"/></svg>`;
}

if (!customElements.get('cad-document-tabs')) customElements.define('cad-document-tabs', CadDocumentTabs);
