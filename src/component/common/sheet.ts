import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';

/**
 * @common @component CadCommonSheet
 *
 * A dimmed overlay and a dialog. Welcome, settings, share, and the file browser all use this chrome.
 */
class CadSheet extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadCommonSheet');
		this.label = '';
		this.front = false;
		this.kind = '';
		this.labelledBy = '';
	}

	static get observedProperties() {
		return ['label', 'front', 'kind', 'labelledBy'];
	}

	static template(this: CadSheet) {
		const kind = String(this.kind || '');
		return html`
			<style>
				:host { display: contents; }
				.sheet { position: fixed; inset: 0; z-index: 30; background: var(--cad-overlay); display: grid; place-items: center; }
				.sheet.front { z-index: 50; }
				.dialog { width: min(420px, calc(100% - 32px)); max-height: 70vh; overflow: auto; background: var(--cad-panel); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 8px; padding: 16px; display: grid; gap: 8px; }
				.dialog.about { width: min(320px, calc(100% - 32px)); gap: 12px; }
				.dialog.welcome { box-sizing: border-box; width: min(520px, calc(100% - 32px)); max-height: min(70vh, 560px); overflow: hidden; gap: 12px; }
				.dialog.settings { width: min(480px, calc(100% - 32px)); gap: 16px; }
				.dialog.library { width: min(840px, calc(100% - 32px)); overflow: hidden; }
				.dialog header { display: flex; align-items: center; gap: 8px; font-weight: 600; }
				.dialog.about header, .dialog.welcome header { font-size: 18px; }
				.dialog.settings header { font-size: 16px; }
			</style>
			<div class=${this.front ? 'sheet front' : 'sheet'} @click=${(event: Event) => { if (event.target === event.currentTarget) this.close(); }}>
				<div class=${kind ? `dialog ${kind}` : 'dialog'} role="dialog" aria-label=${this.labelledBy ? undefined : (this.label || 'Dialog')} aria-labelledby=${this.labelledBy || undefined} @click=${(event: Event) => event.stopPropagation()}>
					<slot></slot>
				</div>
			</div>
		`;
	}

	propertyChanged() {
		this.updateTemplate();
	}

	/** Close when the dimmed backdrop is pressed. */
	close() {
		this.dispatchEvent(new CustomEvent('close', { bubbles: true }));
	}
}

if (!customElements.get('cad-sheet')) customElements.define('cad-sheet', CadSheet);
