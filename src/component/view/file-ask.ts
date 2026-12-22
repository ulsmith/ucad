import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { driveConfigured } from '@/service/drive';
import { apiConfigured } from '@/service/mode';
import '../common/sheet';

/**
 * @view @component CadViewFileAsk
 *
 * Asks whether Open, Save as, or Insert uses this computer, Google Drive, or the account.
 */
class CadFileAsk extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewFileAsk');
		this.ask = 'open';
		this.guest = true;
	}

	static get observedProperties() {
		return ['ask', 'guest'];
	}

	static template(this: CadFileAsk) {
		const ask = String(this.ask || 'open');
		const title = ask === 'save-as' ? 'Save as' : ask === 'insert' ? 'Insert part' : 'Open';
		const local = ask === 'save-as' ? 'Save on this computer' : 'Local file';
		const cloud = ask === 'save-as' ? 'Save to cloud account' : 'Cloud file';
		const drive = ask === 'save-as' ? 'Save to Google Drive' : 'Google Drive';
		return html`
			<style>
				:host { display: contents; }
				p { margin: 0; color: var(--cad-muted); font-size: 13px; }
				.choices { display: grid; gap: 6px; }
				.choices button { text-align: left; background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 8px 10px; font: inherit; cursor: pointer; }
				.actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
				.actions button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 6px 10px; font: inherit; cursor: pointer; }
			</style>
			<cad-sheet .label=${title} @close=${() => this.close()}>
				<header>${title}</header>
				<p>${ask === 'save-as' ? 'Choose where the copy goes.' : 'Choose where to open the file from.'}</p>
				<div class="choices">
					<button type="button" @click=${() => this.choose('local')}>${local}</button>
					${driveConfigured() ? html`<button type="button" @click=${() => this.choose('drive')}>${drive}</button>` : ''}
					${apiConfigured() && !this.guest ? html`<button type="button" @click=${() => this.choose('cloud')}>${cloud}</button>` : ''}
				</div>
				<div class="actions"><button type="button" @click=${() => this.close()}>Close</button></div>
			</cad-sheet>
		`;
	}

	propertyChanged() {
		this.updateTemplate();
	}

	/** Open the chosen source. */
	choose(source: 'local' | 'cloud' | 'drive') {
		this.dispatchEvent(new CustomEvent('source', { detail: { source }, bubbles: true }));
	}

	/** Close without choosing a source. */
	close() {
		this.dispatchEvent(new CustomEvent('close', { bubbles: true }));
	}
}

if (!customElements.get('cad-file-ask')) customElements.define('cad-file-ask', CadFileAsk);
