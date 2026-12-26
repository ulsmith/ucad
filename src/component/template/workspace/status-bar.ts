import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';

/**
 * @template @component CadTemplateStatusBar
 *
 * The latest note, and the last actions that led there.
 */
class CadStatusBar extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadTemplateStatusBar');
		this.status = '';
		this.error = '';
		this.live = '';
		this.measureText = '';
		this.mode = '';
		this.dragging = '';
		this.cursor = '';
		this.working = false;
		this.workingLabel = '';
		this.log = [];
		this.open = false;
		this.how = '';
		this.next = '';
		this.nextOff = false;
	}

	static get observedProperties() {
		return ['status', 'error', 'live', 'measureText', 'mode', 'dragging', 'cursor', 'working', 'workingLabel', 'log', 'open', 'how', 'next', 'nextOff'];
	}

	static template(this: CadStatusBar) {
		const note = this.dragging || this.live || this.measureText || (this.working ? (this.workingLabel || 'Working…') : '') || this.status || '';
		const items = [...(this.log || [])].reverse();
		return html`
			<style>
				:host { display: flex; flex-direction: column; min-height: 0; background: var(--cad-panel); border-top: 1px solid var(--cad-line); color: var(--cad-muted); font-size: 12px; }
				:host(.float) { max-height: 168px; background: var(--cad-panel-glass); border: 1px solid var(--cad-border); border-radius: 10px; box-shadow: 0 8px 24px var(--cad-overlay); backdrop-filter: var(--cad-panel-blur, blur(14px)); overflow: hidden; transition: opacity 160ms ease; }
				:host(.float.dim) { opacity: var(--cad-panel-fade, 0.42); }
				:host(.float.dim:hover), :host(.float.dim:focus-within) { opacity: 1; }
				:host(.float) .log { flex: 1; min-height: 0; }
				:host(.working) { animation: working-pulse 1.15s ease-in-out infinite; }
				:host(.float.working) { animation-name: working-pulse-float; }
				@keyframes working-pulse {
					0%, 100% { background: color-mix(in srgb, var(--cad-accent) 10%, var(--cad-panel)); }
					50% { background: color-mix(in srgb, var(--cad-accent) 24%, var(--cad-panel)); }
				}
				@keyframes working-pulse-float {
					0%, 100% { background: color-mix(in srgb, var(--cad-accent) 10%, var(--cad-panel-glass)); }
					50% { background: color-mix(in srgb, var(--cad-accent) 24%, var(--cad-panel-glass)); }
				}
				.bar { display: flex; gap: 8px; align-items: center; min-height: 28px; padding: 0 8px 0 12px; }
				.tag { flex: none; display: inline-flex; align-items: center; height: 18px; padding: 0 8px; border-radius: 999px; background: var(--cad-wash); color: var(--cad-accent); border: 1px solid var(--cad-accent); font-size: 11px; }
				.busy { flex: none; width: 14px; height: 14px; border: 2px solid color-mix(in srgb, var(--cad-accent) 35%, var(--cad-border)); border-top-color: var(--cad-accent); border-radius: 50%; animation: spin 0.7s linear infinite; }
				@keyframes spin { to { transform: rotate(360deg); } }
				@media (prefers-reduced-motion: reduce) {
					:host(.working), .busy { animation: none; }
					:host(.float) { transition: none; }
				}
				.grow { flex: 1; min-width: 8px; }
				button.end, button.expand { background: transparent; color: inherit; border: 0; font: inherit; cursor: pointer; }
				button.end { flex: none; min-height: 24px; padding: 2px 8px; border: 1px solid var(--cad-border); border-radius: 3px; color: var(--cad-text); font-size: 11px; line-height: 16px; }
				button.end:disabled { color: var(--cad-faint); cursor: default; }
				button.expand { flex: none; padding: 0 4px; }
				.error { color: var(--cad-error); }
				span.error { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
				span.note { color: var(--cad-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
				@media (pointer: coarse) {
					:host { font-size: 14px; }
					.bar { min-height: 40px; padding: 6px 8px 6px 12px; }
					.tag { height: auto; min-height: 24px; font-size: 13px; }
					button.end { min-height: 32px; padding: 4px 12px; font-size: 14px; }
					button.expand { min-width: 32px; min-height: 32px; }
					.grow { flex: none; width: 0; }
					span.note, span.error { flex: 1; min-width: 0; white-space: normal; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; }
				}
				span.cursor { flex: none; color: var(--cad-cursor); font-variant-numeric: tabular-nums; white-space: pre; }
				.log {
					display: flex;
					flex-direction: column;
					gap: 2px;
					padding: 6px 4px 8px 12px;
					overflow: auto;
					border-top: 1px solid var(--cad-line);
					scrollbar-width: thin;
					scrollbar-color: var(--cad-border) transparent;
				}
				.log::-webkit-scrollbar { width: 6px; }
				.log::-webkit-scrollbar-thumb { background: var(--cad-border); border-radius: 3px; }
				.log::-webkit-scrollbar-track { background: transparent; }
				.log p { margin: 0; color: var(--cad-muted); }
				.log p.error { color: var(--cad-error); }
			</style>
			<div class="bar">
				${this.mode ? html`<span class="tag">${this.mode}</span>` : ''}
				${this.working ? html`<span class="busy" role="status" aria-label=${this.workingLabel || 'Working'}></span>` : ''}
				${this.error ? html`<span class="error">${this.error}</span>` : ''}
				${note ? html`<span class="note">${note}</span>` : ''}
				<span class="grow"></span>
				${this.cursor ? html`<span class="cursor" aria-label="Cursor position">${this.cursor}</span>` : ''}
				${this.how ? html`<button class="end" type="button" @click=${() => this.dispatchEvent(new CustomEvent('how', { bubbles: true }))}>How</button>` : ''}
				${this.next ? html`<button class="end" type="button" ?disabled=${!!this.nextOff} @click=${() => this.dispatchEvent(new CustomEvent('next', { bubbles: true }))}>${this.next}</button>` : ''}
				${this.mode ? html`<button class="end" type="button" @click=${() => this.dispatchEvent(new CustomEvent('end', { bubbles: true }))}>End</button>` : ''}
				<button class="expand" type="button" aria-label=${this.open ? 'Hide actions' : 'Show actions'} aria-expanded=${this.open ? 'true' : 'false'} @click=${() => this.dispatchEvent(new CustomEvent('toggle', { bubbles: true }))}>${this.open ? '▾' : '▸'}</button>
			</div>
			${this.open ? html`<div class="log">
				${items.length ? items.map((item) => html`<p class=${item === this.error ? 'error' : ''}>${item}</p>`) : html`<p>No actions yet.</p>`}
			</div>` : ''}
		`;
	}

	propertyChanged() {
		this.classList.toggle('working', !!this.working);
		this.updateTemplate();
	}
}

if (!customElements.get('cad-status-bar')) customElements.define('cad-status-bar', CadStatusBar);
