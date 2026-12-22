import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import '../common/help';
import '../common/sheet';

/**
 * @view @component CadViewShare
 *
 * Share the open part with another account, or show who already has it.
 */
class CadShare extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewShare');
		this.openPart = false;
		this.owner = false;
		this.people = [];
		this.email = '';
	}

	static get observedProperties() {
		return ['openPart', 'owner', 'people', 'email'];
	}

	static template(this: CadShare) {
		const people: { email: string; name?: string }[] = this.people || [];
		if (!this.openPart) {
			return html`
				<style>
					:host { display: contents; }
					p { margin: 0; color: var(--cad-muted); font-size: 13px; }
					.actions { display: flex; justify-content: flex-end; }
					.actions button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 6px 10px; font: inherit; cursor: pointer; }
				</style>
				<cad-sheet .label=${'Share'} @close=${() => this.close()}>
					<header>Share<cad-help .subject=${'Share'} .text=${'Sharing lets another account open this part and edit it with you.'}></cad-help></header>
					<p>Open a part first.</p>
					<div class="actions"><button type="button" @click=${() => this.close()}>Close</button></div>
				</cad-sheet>
			`;
		}
		return html`
			<style>
				:host { display: contents; }
				p { margin: 0; color: var(--cad-muted); font-size: 13px; }
				.config-row { display: flex; align-items: center; gap: 6px; }
				.config-row button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 6px 10px; font: inherit; cursor: pointer; }
				.config-row input { flex: 1; min-width: 0; box-sizing: border-box; background: var(--cad-inset); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 8px; font: inherit; }
				.actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
				.actions button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 6px 10px; font: inherit; cursor: pointer; }
			</style>
			<cad-sheet .label=${'Share'} @close=${() => this.close()}>
				<header>Share<cad-help .subject=${'Share'} .text=${'Share this part with another account so you can both edit it. Their cursor shows in the view, and their edit arrives here. A late save still reloads so the two copies stay the same.'}></cad-help></header>
				${this.owner ? html`
					${people.map((person) => html`
						<div class="config-row">
							<span>${person.email}</span>
							<button type="button" aria-label=${`Remove ${person.email}`} @click=${() => this.share(person.email, true)}>Remove</button>
						</div>
					`)}
					<form class="config-row" @submit=${(event: Event) => this.submit(event)}>
						<input type="email" aria-label="Email" placeholder="Email" .value=${this.email || ''} @input=${(event: Event) => { this.email = (event.target as HTMLInputElement).value; }} />
						<button type="submit">Share</button>
					</form>
				` : html`<p>This part was shared with you.</p>`}
				<div class="actions"><button type="button" @click=${() => this.close()}>Close</button></div>
			</cad-sheet>
		`;
	}

	propertyChanged() {
		this.updateTemplate();
	}

	/** Share with the typed email. */
	submit(event: Event) {
		event.preventDefault();
		const email = String(this.email || '').trim();
		if (!email) return;
		this.email = '';
		this.share(email, false);
	}

	/** Add or remove a person on this part. */
	share(email: string, remove: boolean) {
		this.dispatchEvent(new CustomEvent('share', { detail: { email, remove }, bubbles: true }));
	}

	/** Close the share dialog. */
	close() {
		this.dispatchEvent(new CustomEvent('close', { bubbles: true }));
	}
}

if (!customElements.get('cad-share')) customElements.define('cad-share', CadShare);
