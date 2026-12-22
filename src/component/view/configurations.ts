import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import type { CadDocument, ConfigurationRow } from '@/types/document';
import '../common/help';
import '../common/sheet';

/** The saved versions of this part. */
function configurationRows(document: CadDocument): ConfigurationRow[] {
	return (document.configurations?.rows || []).map((row) => ({ id: row.id, name: row.name, values: { ...row.values } }));
}

/**
 * @view @component CadViewConfigurations
 *
 * Named versions of one part, each with its own sizes.
 */
class CadConfigurations extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewConfigurations');
		this.document = null;
	}

	static get observedProperties() {
		return ['document'];
	}

	static template(this: CadConfigurations) {
		const document = this.document as CadDocument | null;
		if (!document) {
			return html`
				<style>
					:host { display: contents; }
					p { margin: 0; color: var(--cad-muted); font-size: 13px; }
					.actions { display: flex; justify-content: flex-end; }
					.actions button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 6px 10px; font: inherit; cursor: pointer; }
				</style>
				<cad-sheet .label=${'Part versions'} @close=${() => this.close()}>
					<header>Part versions<cad-help .subject=${'Part versions'} .text=${'Part versions let one part come in several sizes, such as a short one and a long one.'}></cad-help></header>
					<p>Open a part first.</p>
					<div class="actions"><button type="button" @click=${() => this.close()}>Close</button></div>
				</cad-sheet>
			`;
		}
		if (document.kind === 'assembly') {
			return html`
				<style>
					:host { display: contents; }
					p { margin: 0; color: var(--cad-muted); font-size: 13px; }
					.actions { display: flex; justify-content: flex-end; }
					.actions button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 6px 10px; font: inherit; cursor: pointer; }
				</style>
				<cad-sheet .label=${'Part versions'} @close=${() => this.close()}>
					<header>Part versions<cad-help .subject=${'Part versions'} .text=${'Versions belong to parts, not assemblies.'}></cad-help></header>
					<p>Open one of the inserted parts to choose which version it uses.</p>
					<div class="actions"><button type="button" @click=${() => this.close()}>Close</button></div>
				</cad-sheet>
			`;
		}
		const rows = configurationRows(document);
		const active = document.configurations?.active || '';
		return html`
			<style>
				:host { display: contents; }
				p { margin: 0; color: var(--cad-muted); font-size: 13px; }
				.config-row { display: flex; align-items: center; gap: 6px; }
				.config-row button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 6px 10px; font: inherit; cursor: pointer; }
				.config-row input { flex: 1; min-width: 0; box-sizing: border-box; background: var(--cad-inset); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 8px; font: inherit; }
				.config-row button[aria-pressed='true'] { color: var(--cad-accent); border-color: var(--cad-accent); }
				.actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
				.actions button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 6px 10px; font: inherit; cursor: pointer; }
			</style>
			<cad-sheet .label=${'Part versions'} @close=${() => this.close()}>
				<header>Part versions<cad-help .subject=${'Part versions'} .text=${'Keep several versions of this part, such as a short one and a long one. Each version remembers its own sizes. Press Add to make a copy, switch to it, and change its sizes. The one you were on stays as it is. Click a name to switch. The highlighted one is what you see, and any size you change is saved to it.'}></cad-help></header>
				${rows.length ? rows.map((row) => html`
					<div class="config-row">
						<button type="button" aria-pressed=${row.id === active ? 'true' : 'false'} @click=${() => this.use(row.id)}>${row.name}</button>
						<input aria-label=${`Name of ${row.name}`} .value=${row.name} @change=${(event: Event) => this.rename(row.id, (event.target as HTMLInputElement).value)} />
						${row.id === active ? '' : html`<button type="button" aria-label=${`Remove ${row.name}`} @click=${() => this.drop(row.id)}>Remove</button>`}
					</div>
				`) : html`<p>This part has one version.</p>`}
				<div class="actions">
					<button type="button" @click=${() => this.add()}>Add</button>
					<button type="button" @click=${() => this.close()}>Close</button>
				</div>
			</cad-sheet>
		`;
	}

	propertyChanged() {
		this.updateTemplate();
	}

	/** Switch to this version. */
	use(id: string) {
		this.dispatchEvent(new CustomEvent('use', { detail: { id }, bubbles: true }));
	}

	/** Rename this version. */
	rename(id: string, name: string) {
		this.dispatchEvent(new CustomEvent('rename', { detail: { id, name }, bubbles: true }));
	}

	/** Remove this version. */
	drop(id: string) {
		this.dispatchEvent(new CustomEvent('remove', { detail: { id }, bubbles: true }));
	}

	/** Add a copy of the current sizes. */
	add() {
		this.dispatchEvent(new CustomEvent('add', { bubbles: true }));
	}

	/** Close part versions. */
	close() {
		this.dispatchEvent(new CustomEvent('close', { bubbles: true }));
	}
}

if (!customElements.get('cad-configurations')) customElements.define('cad-configurations', CadConfigurations);
