import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { formatMeasure } from '@/kernel/measure';

/**
 * @view @component CadViewSection
 *
 * A plane that cuts the open parts so the inside shows. Its own panel.
 */
class CadSection extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewSection');
		this.at = 0;
		this.min = 0;
		this.max = 20;
		this.axis = 'z';
	}

	static get observedProperties() {
		return ['at', 'min', 'max', 'axis'];
	}

	static template(this: CadSection) {
		const axis = String(this.axis || 'z');
		return html`
			<style>
				:host { display: block; min-width: 0; padding: 4px 12px 12px; }
				h2 { margin: 0 0 8px; font-size: 12px; letter-spacing: 0.04em; text-transform: uppercase; color: var(--cad-muted); }
				p.note { margin: 0 0 8px; color: var(--cad-muted); font-size: 12px; }
				.axes { display: flex; gap: 6px; margin-bottom: 8px; }
				.axes button {
					background: transparent;
					color: var(--cad-text);
					border: 1px solid var(--cad-border);
					border-radius: 4px;
					padding: 2px 8px;
					font: inherit;
					font-size: 12px;
					cursor: pointer;
				}
				.axes button[aria-pressed='true'] { color: var(--cad-accent); border-color: var(--cad-accent); }
			</style>
			<h2>Section</h2>
			<p class="note">Cut on ${axis.toUpperCase()} at ${formatMeasure(Number(this.at || 0))} mm</p>
			<div class="axes">
				${['x', 'y', 'z'].map((item) => html`<button type="button" aria-pressed=${item === axis ? 'true' : 'false'} @click=${() => this.pickAxis(item)}>${item.toUpperCase()}</button>`)}
			</div>
			<input type="range" min=${this.min ?? 0} max=${this.max ?? 20} step="0.5" .value=${String(this.at || 0)} @input=${(event: Event) => this.move(event)} />
		`;
	}

	propertyChanged() {
		this.updateTemplate();
	}

	move(event: Event) {
		const at = Number((event.target as HTMLInputElement).value);
		this.at = at;
		this.dispatchEvent(new CustomEvent('section', { detail: { at }, bubbles: true }));
	}

	pickAxis(axis: string) {
		this.dispatchEvent(new CustomEvent('section', { detail: { axis }, bubbles: true }));
	}
}

if (!customElements.get('cad-section')) customElements.define('cad-section', CadSection);
