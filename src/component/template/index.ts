import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { api } from '@/service/Api';
import { cachedUser, rememberUser } from '@/service/desk';
import { apiConfigured, guestPerson, networkError, setMode, setOnline } from '@/service/mode';
import { session } from '@/store/session';
import '../view/account';

/**
 * @template @component CadTemplate
 *
 * Bootstrap: verify the session, then show the account gate or the CAD scaffold.
 */
class CadTemplate extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadTemplate');
		this.error = '';
		this.returnTo = '';
		this.consentId = '';
		this.ready = false;
		this.stop = null;
	}

	static get observedProperties() {
		return ['error', 'ready'];
	}

	static template(this: CadTemplate) {
		const account = apiConfigured() && (session.consent || session.signing || !session.user);
		return html`
			<style>
				:host { display: grid; height: 100%; min-height: 0; }
				:host([hidden]) { display: none; }
				.guest { text-align: center; margin: 12px; }
				.guest button { font: inherit; background: transparent; color: var(--cad-accent); border: 0; cursor: pointer; min-height: 24px; }
				.guest button:focus-visible { outline: 2px solid var(--cad-accent); outline-offset: 2px; }
			</style>
			${account
				? html`
					<cad-account .error=${this.error} .consent=${session.consent} @account=${(event: CustomEvent) => this.submitAccount(event.detail)} @consent=${(event: CustomEvent) => this.decide(event.detail.decision)}></cad-account>
					${session.signing && !session.consent ? html`<p class="guest"><button type="button" @click=${() => this.continueGuest()}>Continue on this computer</button></p>` : ''}
				`
				: this.ready ? html`<cad-template-workspace></cad-template-workspace>` : ''}
		`;
	}

	propertyChanged() {
		this.updateTemplate();
	}

	/** Hear session changes, then verify the signed-in person. */
	async connected() {
		this.stop = session.subscribe(() => this.updateTemplate());
		await this.verify();
	}

	disconnected() {
		this.stop?.();
		this.stop = null;
	}

	/** Load the session, or stay on this computer when there is no account. */
	async verify() {
		if (!apiConfigured()) {
			await this.enterGuest();
			await this.loadWorkspace();
			return;
		}
		const params = new URLSearchParams(location.search);
		this.returnTo = params.get('return') || '';
		this.consentId = params.get('consent') || '';
		if (this.consentId) {
			try {
				const next = await api('/session');
				session.setUser(next.user);
				if (!next.user) {
					this.updateTemplate();
					return;
				}
				session.setConsent(await api('/oauth/consent/' + this.consentId));
			} catch (error) {
				this.error = (error as Error).message;
			}
			this.updateTemplate();
			return;
		}
		try {
			const next = await api('/session');
			if (next.user) {
				setMode('account');
				setOnline(true);
				session.setUser(next.user);
				session.setOffline(false);
				session.setSigning(false);
				session.setConsent(null);
				await rememberUser(next.user);
				if (this.returnTo) {
					location.href = this.returnTo;
					return;
				}
				await this.loadWorkspace();
				return;
			}
		} catch (error) {
			const saved = await cachedUser();
			if (saved && networkError(error)) {
				setMode('account');
				setOnline(false);
				session.setUser(saved);
				session.setOffline(true);
				session.setSigning(false);
				await this.loadWorkspace();
				return;
			}
		}
		await this.enterGuest();
		await this.loadWorkspace();
	}

	/** Stay on this computer as a guest. */
	async enterGuest() {
		setMode('guest');
		setOnline(navigator.onLine);
		session.setUser(guestPerson());
		session.setOffline(false);
		session.setSigning(false);
		session.setConsent(null);
		this.error = '';
	}

	/** Leave the account screen and keep working on this computer. */
	async continueGuest() {
		await this.enterGuest();
		await this.loadWorkspace();
	}

	/** Sign in or create an account, then open the CAD page. */
	async submitAccount(detail: { mode: string; email: string; password: string; name: string }) {
		if (!apiConfigured()) return;
		try {
			const path = detail.mode === 'register' ? '/account' : '/session';
			const next = await api(path, { method: 'POST', body: { email: detail.email, password: detail.password, name: detail.name } });
			setMode('account');
			setOnline(true);
			session.setUser(next.user);
			session.setOffline(false);
			session.setSigning(false);
			session.setConsent(null);
			this.error = '';
			await rememberUser(next.user);
			if (this.returnTo) {
				location.href = this.returnTo;
				return;
			}
			await this.loadWorkspace();
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	/** Allow or deny an OAuth client, then follow its return address. */
	async decide(decision: string) {
		if (!apiConfigured()) return;
		try {
			const result = await api('/oauth/consent/' + this.consentId, { method: 'POST', body: { decision } });
			location.href = result.redirect;
		} catch (error) {
			this.error = (error as Error).message;
		}
	}

	/** Load the CAD scaffold the first time it is shown. */
	async loadWorkspace() {
		await import('./workspace/index');
		this.ready = true;
	}
}

if (!customElements.get('cad-template')) customElements.define('cad-template', CadTemplate);
