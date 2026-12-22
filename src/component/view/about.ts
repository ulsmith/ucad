import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import '../common/sheet';

/**
 * @view @component CadViewAbout
 *
 * The app name, stage, and version, with links to privacy and terms.
 */
class CadAbout extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewAbout');
	}

	static template(this: CadAbout) {
		return html`
			<style>
				:host { display: contents; }
				p { margin: 0; color: var(--cad-muted); font-size: 13px; }
				dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 16px; margin: 0; font-size: 13px; }
				dt { color: var(--cad-muted); }
				dd { margin: 0; }
				a { color: var(--cad-accent); display: inline-flex; align-items: center; min-height: 24px; }
				a:focus-visible { outline: 2px solid var(--cad-accent); outline-offset: 2px; }
				.actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
				.actions button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 6px 10px; font: inherit; cursor: pointer; }
			</style>
			<cad-sheet .label=${'About uCad'} .kind=${'about'} .front=${true} @close=${() => this.close()}>
				<header>uCad</header>
				<p>Ulsmith CAD</p>
				<dl>
					<dt>Stage</dt><dd>Alpha</dd>
					<dt>Version</dt><dd>${import.meta.env.VITE_APP_VERSION || ''}</dd>
				</dl>
				<p><a href="/privacy">Privacy policy</a> · <a href="/terms">Terms of service</a></p>
				<div class="actions"><button type="button" @click=${() => this.close()}>Close</button></div>
			</cad-sheet>
		`;
	}

	/** Tell the workspace to close this dialog. */
	close() {
		this.dispatchEvent(new CustomEvent('close', { bubbles: true }));
	}
}

if (!customElements.get('cad-about')) customElements.define('cad-about', CadAbout);
