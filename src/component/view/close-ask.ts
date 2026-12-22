import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import '../common/sheet';

/**
 * @view @component CadViewCloseAsk
 *
 * Asks before a tab with unsaved changes closes.
 */
class CadCloseAsk extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewCloseAsk');
		this.name = '';
	}

	static get observedProperties() {
		return ['name'];
	}

	static template(this: CadCloseAsk) {
		const name = String(this.name || 'This part');
		return html`
			<style>
				:host { display: contents; }
				p { margin: 0; color: var(--cad-muted); font-size: 13px; }
				.actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
				.actions button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 6px 10px; font: inherit; cursor: pointer; }
				.actions button.quiet { background: transparent; }
			</style>
			<cad-sheet .label=${'Are you sure?'} @close=${() => this.dismiss()}>
				<header>Are you sure?</header>
				<p>${name} has changes that are not saved.</p>
				<div class="actions">
					<button class="quiet" type="button" @click=${() => this.dismiss()}>Cancel</button>
					<button type="button" @click=${() => this.confirm()}>Close</button>
				</div>
			</cad-sheet>
		`;
	}

	propertyChanged() {
		this.updateTemplate();
	}

	/** Leave the tab open. */
	dismiss() {
		this.dispatchEvent(new CustomEvent('dismiss', { bubbles: true }));
	}

	/** Close the tab even though it has unsaved changes. */
	confirm() {
		this.dispatchEvent(new CustomEvent('confirm', { bubbles: true }));
	}
}

if (!customElements.get('cad-close-ask')) customElements.define('cad-close-ask', CadCloseAsk);
