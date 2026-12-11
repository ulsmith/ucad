import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';

/**
 * @view @component CadViewAccount
 *
 * Sign in, create an account, or allow an OAuth client.
 */
class CadAccount extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewAccount');
		this.mode = 'login';
		this.error = '';
		this.consent = null;
	}

	static get observedProperties() {
		return ['mode', 'error', 'consent'];
	}

	static template(this: CadAccount) {
		if (this.consent) return this.consentTemplate();
		return this.loginTemplate();
	}

	loginTemplate() {
		const register = this.mode === 'register';
		return html`
			<style>
				:host { display: grid; height: 100%; place-items: center; background: var(--cad-page); color: var(--cad-text); }
				form { width: min(360px, calc(100% - 32px)); display: grid; gap: 12px; padding: 24px; background: var(--cad-panel); border: 1px solid var(--cad-line); border-radius: 8px; }
				h1 { margin: 0; font-size: 20px; }
				label {
					display: grid;
					grid-template-columns: 7.25rem minmax(0, 1fr);
					align-items: stretch;
					background: var(--cad-inset);
					border: 1px solid var(--cad-border);
					border-radius: 4px;
					overflow: hidden;
					color: var(--cad-muted);
					font-size: 12px;
				}
				label:focus-within { border-color: var(--cad-accent); }
				label span { display: flex; align-items: center; min-width: 0; box-sizing: border-box; padding: 0 10px; border-right: 1px solid var(--cad-border); overflow: hidden; }
				input, button { font: inherit; border-radius: 4px; padding: 8px 10px; }
				input { width: 100%; min-width: 0; box-sizing: border-box; margin: 0; border: 0; border-radius: 0; background: transparent; color: var(--cad-text); outline: none; caret-color: var(--cad-text); }
				input:-webkit-autofill { -webkit-text-fill-color: var(--cad-text); box-shadow: 0 0 0 1000px var(--cad-inset) inset; caret-color: var(--cad-text); }
				button { background: var(--cad-inset); color: var(--cad-text); border: 1px solid var(--cad-border); cursor: pointer; }
				button.primary { border-color: var(--cad-accent); color: var(--cad-accent); }
				button.link { background: none; border: none; color: var(--cad-accent); padding: 0; text-align: left; }
				p { margin: 0; color: var(--cad-error); }
			</style>
			<form @submit=${(event: Event) => this.submit(event)}>
				<h1>${register ? 'Create account' : 'Sign in'}</h1>
				${register ? html`<label><span>Name</span><input name="name" autocomplete="name" /></label>` : ''}
				<label><span>Email</span><input name="email" type="email" autocomplete="username" required /></label>
				<label><span>Password</span><input name="password" type="password" autocomplete=${register ? 'new-password' : 'current-password'} required /></label>
				${this.error ? html`<p>${this.error}</p>` : ''}
				<button class="primary" type="submit">${register ? 'Create account' : 'Sign in'}</button>
				<button class="link" type="button" @click=${() => this.switchMode()}>${register ? 'Have an account? Sign in' : 'New here? Create an account'}</button>
			</form>
		`;
	}

	consentTemplate() {
		return html`
			<style>
				:host { display: grid; height: 100%; place-items: center; background: var(--cad-page); color: var(--cad-text); }
				section { width: min(420px, calc(100% - 32px)); display: grid; gap: 12px; padding: 24px; background: var(--cad-panel); border: 1px solid var(--cad-line); border-radius: 8px; }
				button { font: inherit; border-radius: 4px; padding: 8px 10px; background: var(--cad-inset); color: var(--cad-text); border: 1px solid var(--cad-border); cursor: pointer; }
				button.primary { border-color: var(--cad-accent); color: var(--cad-accent); }
				p { margin: 0; color: var(--cad-muted); }
			</style>
			<section>
				<h1>Allow ${this.consent.clientName}</h1>
				<p>${this.consent.clientName} is asking to use your parts. It will return to ${this.consent.redirectUri}.</p>
				${this.error ? html`<p>${this.error}</p>` : ''}
				<button class="primary" type="button" @click=${() => this.decide('approve')}>Allow</button>
				<button type="button" @click=${() => this.decide('deny')}>Deny</button>
			</section>
		`;
	}

	propertyChanged() {
		this.updateTemplate();
	}

	switchMode() {
		this.mode = this.mode === 'register' ? 'login' : 'register';
		this.error = '';
	}

	submit(event: Event) {
		event.preventDefault();
		const data = new FormData(event.currentTarget as HTMLFormElement);
		this.dispatchEvent(new CustomEvent('account', {
			detail: {
				mode: this.mode,
				email: String(data.get('email') || ''),
				password: String(data.get('password') || ''),
				name: String(data.get('name') || ''),
			},
			bubbles: true,
		}));
	}

	decide(decision: string) {
		this.dispatchEvent(new CustomEvent('consent', { detail: { decision }, bubbles: true }));
	}
}

if (!customElements.get('cad-account')) customElements.define('cad-account', CadAccount);
