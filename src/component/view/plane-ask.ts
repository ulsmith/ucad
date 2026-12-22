import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import '../common/help';
import '../common/sheet';

/**
 * @view @component CadViewPlaneAsk
 *
 * Asks which face a new sketch sits on.
 */
class CadPlaneAsk extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewPlaneAsk');
	}

	static template(this: CadPlaneAsk) {
		return html`
			<style>
				:host { display: contents; }
				.choices { display: grid; gap: 6px; }
				.choices button { text-align: left; background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 8px 10px; font: inherit; cursor: pointer; }
				.choices button small { color: var(--cad-muted); }
				.actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
				.actions button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 6px 10px; font: inherit; cursor: pointer; }
			</style>
			<cad-sheet .label=${'Sketch on which face?'} @close=${() => this.close()}>
				<header>Sketch on which face?<cad-help .subject=${'Sketch'} .text=${'The view locks to that face until you end sketch mode. Zoom and pan stay available.'}></cad-help></header>
				<div class="choices">
					<button type="button" @click=${() => this.pick('xy')}>Top <small>(XY)</small></button>
					<button type="button" @click=${() => this.pick('xz')}>Front <small>(XZ)</small></button>
					<button type="button" @click=${() => this.pick('yz')}>Right <small>(YZ)</small></button>
					<button type="button" @click=${() => this.pick('face')}>The face I picked</button>
				</div>
				<div class="actions"><button type="button" @click=${() => this.close()}>Close</button></div>
			</cad-sheet>
		`;
	}

	/** Start the sketch on the chosen plane. */
	pick(plane: string) {
		this.dispatchEvent(new CustomEvent('plane', { detail: { plane }, bubbles: true }));
	}

	/** Close without starting a sketch. */
	close() {
		this.dispatchEvent(new CustomEvent('close', { bubbles: true }));
	}
}

if (!customElements.get('cad-plane-ask')) customElements.define('cad-plane-ask', CadPlaneAsk);
