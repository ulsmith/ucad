import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { hideTip, showTip } from '@/library/tip';

const panelNames: Record<string, string> = { parts: 'parts', orientation: 'orientation', properties: 'properties', section: 'section', help: 'help' };
const PANEL_MIN = 64;
const PANEL_MAX = 4000;

const panelIcons = {
	up: html`<svg viewBox="0 0 16 16"><path d="M8 12V4M4.5 7.5 8 4l3.5 3.5"/></svg>`,
	down: html`<svg viewBox="0 0 16 16"><path d="M8 4v8M4.5 8.5 8 12l3.5-3.5"/></svg>`,
	other: html`<svg viewBox="0 0 16 16"><path d="M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13"/></svg>`,
	hide: html`<svg viewBox="0 0 16 16"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8Z"/><circle cx="8" cy="8" r="2"/><path d="M2.5 13.5l11-11"/></svg>`,
};

/** True when the panel uses leftover space until a height is set. */
function flexPanel(id: string): boolean {
	return id === 'parts' || id === 'properties' || id === 'help';
}

/** Keep a dragged height inside the allowed range. */
function clampPanelHeight(height: number): number {
	if (!Number.isFinite(height)) return PANEL_MIN;
	return Math.round(Math.min(Math.max(height, PANEL_MIN), PANEL_MAX));
}

/** Parts, properties, and help use leftover space until a height is set. The bottom one keeps filling the column. */
function panelFills(id: string, visible: string[], heights: Record<string, number>): boolean {
	if (!flexPanel(id)) return false;
	if (!Number(heights[id])) return true;
	return visible[visible.length - 1] === id;
}

/** The set height, or 0 when the panel still fills leftover space. */
function shownPanelHeight(id: string, visible: string[], heights: Record<string, number>): number {
	const height = Number(heights[id]) || 0;
	if (!height || panelFills(id, visible, heights)) return 0;
	return height;
}

/** How far a panel can grow before the others lose their minimum. */
function openPanelLimit(dock: HTMLElement, panel: HTMLElement, visible: string[], heights: Record<string, number>): number {
	const panels = [...dock.querySelectorAll(':scope > .panel')] as HTMLElement[];
	let reserved = dock.querySelectorAll(':scope > .splitter').length;
	for (const item of panels) {
		if (item === panel) continue;
		const itemId = item.dataset.panel || '';
		reserved += panelFills(itemId, visible, heights) ? PANEL_MIN : item.offsetHeight;
	}
	return Math.max(PANEL_MIN, Math.floor(dock.clientHeight - reserved));
}

/** Paint a height while the splitter is dragged. */
function paintPanel(panel: HTMLElement, height: number) {
	panel.classList.add('set');
	panel.style.setProperty('--panel-height', `${Math.round(height)}px`);
}

/**
 * @template @component CadTemplateDocks
 *
 * One side column of panels. The tree, properties, orientation, section, and help sit in named slots.
 */
class CadDocks extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadTemplateDocks');
		this.side = 'left';
		this.panels = [];
		this.heights = {};
		this.width = 240;
		this.over = false;
		this.float = false;
		this.parallel = false;
	}

	static get observedProperties() {
		return ['side', 'panels', 'heights', 'width', 'over', 'float', 'parallel'];
	}

	static template(this: CadDocks) {
		const panels: string[] = this.panels || [];
		const last = panels[panels.length - 1];
		const tail = panels.length > 1 && !flexPanel(last);
		const side = this.side === 'right' ? 'right' : 'left';
		return html`
			<style>
				:host { display: flex; flex-direction: column; min-height: 0; overflow: auto; }
				.dock { display: flex; flex-direction: column; min-height: 0; flex: 1; overflow: auto; }
				:host([side='left']) { border-right: 1px solid var(--cad-line); }
				:host([side='right']) { border-left: 1px solid var(--cad-line); }
				:host(.over) { position: absolute; z-index: 5; top: var(--dock-top, 0px); bottom: var(--dock-bottom, 0px); width: min(var(--dock-width), calc(100% - 76px)); background: var(--cad-panel); box-shadow: 0 8px 28px var(--cad-overlay); }
				:host(.over[side='left']) { left: 0; right: auto; animation: cad-dock-left 160ms ease; }
				:host(.over[side='right']) { right: 0; left: auto; animation: cad-dock-right 160ms ease; }
				:host(.float) { position: absolute; z-index: 5; top: calc(var(--dock-top, 0px) + 8px); bottom: calc(var(--dock-bottom, 0px) + 8px); width: min(var(--dock-width), calc(100% - 76px)); background: var(--cad-panel-glass); border: 1px solid var(--cad-border); border-radius: 10px; box-shadow: 0 8px 28px var(--cad-overlay); backdrop-filter: var(--cad-panel-blur, blur(14px)); transition: opacity 160ms ease; }
				:host(.float[side='left']) { left: var(--dock-inset-left, 8px); right: auto; border-right: 1px solid var(--cad-border); }
				:host(.float[side='right']) { right: var(--dock-inset-right, 8px); left: auto; border-left: 1px solid var(--cad-border); }
				:host(.float.dim) { opacity: var(--cad-panel-fade, 0.42); }
				:host(.float.dim:hover), :host(.float.dim:focus-within) { opacity: 1; }
				@keyframes cad-dock-left { from { transform: translateX(-100%); } }
				@keyframes cad-dock-right { from { transform: translateX(100%); } }
				@media (prefers-reduced-motion: reduce) { :host(.over) { animation: none; } :host(.float) { transition: none; } }
				.panel { display: flex; flex-direction: column; min-height: 0; flex: 1; overflow: hidden; }
				.panel[data-panel='orientation']:not(.set),
				.panel[data-panel='section']:not(.set) { flex: none; }
				.panel[data-panel='help']:not(.set) { flex-grow: 2.4; }
				.panel.set { flex: none; height: var(--panel-height); }
				.panel slot { display: flex; flex-direction: column; flex: 1 1 0; min-height: 0; overflow: hidden; }
				.panel ::slotted(cad-tree), .panel ::slotted(cad-properties) { min-height: 0; flex: 1 1 0; overflow: auto; }
				.panel ::slotted(cad-guides), .panel.set ::slotted(cad-orientation) { min-height: 0; flex: 1 1 0; overflow: hidden; }
				.panel.set ::slotted(cad-section) { min-height: 0; overflow: auto; }
				.splitter { flex: none; position: relative; z-index: 2; height: 7px; margin: -3px 0; cursor: default; touch-action: none; background: transparent; transition: background-color 0s; }
				.splitter::before { content: ''; position: absolute; left: 0; right: 0; top: 3px; height: 1px; background: var(--cad-line); transition: background-color 0s; }
				.splitter:hover { background: var(--cad-grip); transition-delay: 0.1s; }
				.splitter:hover::before { background: transparent; transition-delay: 0.1s; }
				.splitter.on { background: var(--cad-grip); cursor: row-resize; transition-delay: 0s; }
				.splitter.on::before { background: transparent; transition-delay: 0s; }
				.panel-bar { flex: none; display: flex; justify-content: flex-end; align-items: center; gap: 2px; padding: 3px 6px; border-bottom: 1px solid var(--cad-line); }
				.panel-bar span.mode { margin-right: auto; padding: 1px 6px; border-radius: 4px; background: var(--cad-inset); color: var(--cad-muted); font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
				.panel-bar span.hold { display: inline-grid; }
				.panel-bar button { display: grid; place-items: center; width: 22px; height: 20px; padding: 0; background: transparent; color: var(--cad-muted); border: 0; border-radius: 3px; cursor: pointer; }
				.panel-bar button:hover:not(:disabled) { background: var(--cad-hover); color: var(--cad-text); }
				.panel-bar button:disabled { opacity: 0.35; cursor: default; pointer-events: none; }
				.panel-bar svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
			</style>
			<div class="dock">${panels.map((id, index) => html`${index ? this.splitter(panels[index - 1]) : ''}${this.panel(id, side, panels)}`)}${tail ? this.splitter(last) : ''}</div>
		`;
	}

	propertyChanged() {
		if (this.isConnected) this.markHost();
		this.updateTemplate();
	}

	connected() {
		this.markHost();
	}

	/** Put the dock id, side, and overlay class on the host so the page can find it. */
	markHost() {
		const side = this.side === 'right' ? 'right' : 'left';
		this.id = `dock-${side}`;
		this.setAttribute('side', side);
		this.classList.add('dock', side);
		this.classList.toggle('over', !!this.over);
		this.classList.toggle('float', !!this.float && !this.over);
		this.style.setProperty('--dock-width', `${Number(this.width) || (side === 'left' ? 240 : 280)}px`);
	}

	/** A drag handle between two panels. */
	splitter(id: string) {
		const name = panelNames[id] || id;
		return html`<div class="splitter" data-resize=${id} role="separator" aria-orientation="horizontal" aria-label=${`Resize ${name}`} @pointerenter=${(event: PointerEvent) => this.showHandle(event, `Drag to set the height of ${name}. Double-click to reset.`)} @pointerleave=${(event: PointerEvent) => this.hideHandle(event)} @pointerdown=${(event: PointerEvent) => { this.grabHandle(event.currentTarget as HTMLElement); hideTip(); this.resizePanel(event, id); }} @dblclick=${() => this.resetHeight(id)}></div>`;
	}

	/** One panel bar and the slotted body. */
	panel(id: string, side: 'left' | 'right', visible: string[]) {
		const index = visible.indexOf(id);
		const name = panelNames[id] || id;
		const other = side === 'left' ? 'right' : 'left';
		const hold = (text: string, button: ReturnType<typeof html>) => html`<span class="hold" @pointerenter=${(event: PointerEvent) => showTip(event.currentTarget as HTMLElement, text)} @pointerleave=${() => hideTip()}>${button}</span>`;
		const mode = id === 'orientation' ? html`<span class="mode">${this.parallel ? 'Parallel' : 'Perspective'}</span>` : '';
		const height = shownPanelHeight(id, visible, this.heights || {});
		return html`<section class=${height ? 'panel set' : 'panel'} data-panel=${id} style=${height ? `--panel-height:${height}px` : ''}>
			<div class="panel-bar">${mode}
				${hold(`Move ${name} up`, html`<button type="button" aria-label=${`Move ${name} up`} ?disabled=${index <= 0} @click=${() => this.move(id, 'up')}>${panelIcons.up}</button>`)}
				${hold(`Move ${name} down`, html`<button type="button" aria-label=${`Move ${name} down`} ?disabled=${index >= visible.length - 1} @click=${() => this.move(id, 'down')}>${panelIcons.down}</button>`)}
				${hold(`Move ${name} to the ${other} panel`, html`<button type="button" aria-label=${`Move ${name} to the ${other} panel`} @click=${() => this.move(id, 'other')}>${panelIcons.other}</button>`)}
				${hold(`Hide ${name}`, html`<button type="button" aria-label=${`Hide ${name}`} @click=${() => this.hide(id)}>${panelIcons.hide}</button>`)}
			</div>
			<slot name=${id}></slot>
		</section>`;
	}

	showHandle(event: PointerEvent, text: string) {
		const handle = event.currentTarget as HTMLElement;
		this.armHandle(handle);
		showTip(handle, text);
	}

	hideHandle(event: PointerEvent) {
		this.disarmHandle(event.currentTarget as HTMLElement);
		hideTip();
	}

	armHandle(handle: HTMLElement) {
		this.disarmHandle(handle, true);
		const timer = window.setTimeout(() => {
			delete handle.dataset.wait;
			handle.style.cursor = 'row-resize';
		}, 100);
		handle.dataset.wait = String(timer);
	}

	disarmHandle(handle: HTMLElement, keepCursor = false) {
		window.clearTimeout(Number(handle.dataset.wait) || 0);
		delete handle.dataset.wait;
		if (!keepCursor && !handle.classList.contains('on')) handle.style.cursor = '';
	}

	grabHandle(handle: HTMLElement) {
		window.clearTimeout(Number(handle.dataset.wait) || 0);
		delete handle.dataset.wait;
		handle.style.cursor = 'row-resize';
	}

	settleHandle(handle: HTMLElement) {
		handle.style.cursor = handle.matches(':hover') ? 'row-resize' : '';
	}

	/** Drag a splitter to set the panel height. */
	resizePanel(event: PointerEvent, id: string) {
		if (event.button !== 0) return;
		const grip = event.currentTarget as HTMLElement;
		const panel = grip.previousElementSibling as HTMLElement | null;
		const dock = grip.parentElement as HTMLElement | null;
		if (!panel || !dock || !panel.classList.contains('panel')) return;
		event.preventDefault();
		const heights = { ...(this.heights || {}) };
		const panels = [...dock.querySelectorAll(':scope > .panel')] as HTMLElement[];
		const visible = panels.map((item) => item.dataset.panel || '').filter(Boolean);
		const start = panel.offsetHeight;
		if (start < 1) return;
		const below = grip.nextElementSibling?.classList.contains('panel') ? grip.nextElementSibling as HTMLElement : null;
		const belowId = below?.dataset.panel || '';
		const fills = visible.some((item) => item !== id && panelFills(item, visible, heights));
		const pair = !fills && !!below && !!belowId;
		const belowStart = pair && below ? below.offsetHeight : 0;
		const room = pair ? start + belowStart - PANEL_MIN : openPanelLimit(dock, panel, visible, heights);
		const ceiling = Math.max(start, PANEL_MIN, room);
		grip.classList.add('on');
		const startY = event.clientY;
		let current = start;
		let painted = false;
		const move = (next: PointerEvent) => {
			const height = Math.round(Math.min(Math.max(start + next.clientY - startY, PANEL_MIN), ceiling));
			if (height === current) return;
			current = height;
			painted = true;
			paintPanel(panel, height);
			if (pair && below) paintPanel(below, start + belowStart - height);
		};
		const end = () => {
			grip.classList.remove('on');
			grip.removeEventListener('pointermove', move);
			grip.removeEventListener('pointerup', end);
			grip.removeEventListener('pointercancel', end);
			this.settleHandle(grip);
			if (!painted || current === start) {
				if (painted) this.updateTemplate();
				return;
			}
			const next = { ...heights, [id]: clampPanelHeight(current) };
			if (pair && belowId) next[belowId] = clampPanelHeight(start + belowStart - current);
			this.heights = next;
			this.dispatchEvent(new CustomEvent('heights', { detail: { heights: next }, bubbles: true }));
		};
		grip.addEventListener('pointermove', move);
		grip.addEventListener('pointerup', end);
		grip.addEventListener('pointercancel', end);
		try { grip.setPointerCapture(event.pointerId); } catch { /* listeners stay on the grip */ }
	}

	/** Clear a saved height so the panel fills leftover space again. */
	resetHeight(id: string) {
		const heights = { ...(this.heights || {}) };
		if (!heights[id]) return;
		delete heights[id];
		this.heights = heights;
		this.dispatchEvent(new CustomEvent('heights', { detail: { heights }, bubbles: true }));
	}

	/** Move this panel up, down, or to the other side. */
	move(id: string, where: 'up' | 'down' | 'other') {
		this.dispatchEvent(new CustomEvent('move', { detail: { id, where }, bubbles: true }));
	}

	/** Hide this panel. */
	hide(id: string) {
		this.dispatchEvent(new CustomEvent('hide', { detail: { id }, bubbles: true }));
	}
}

if (!customElements.get('cad-docks')) customElements.define('cad-docks', CadDocks);
