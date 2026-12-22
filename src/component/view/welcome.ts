import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import '../common/sheet';

/**
 * @view @component CadViewWelcome
 *
 * Explains the app on startup, with a choice to stay hidden next time.
 */
class CadWelcome extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewWelcome');
		this.stay = false;
		this.focused = false;
	}

	static get observedProperties() {
		return ['stay'];
	}

	static template(this: CadWelcome) {
		return html`
			<style>
				:host { display: contents; }
				.copy { overflow: auto; display: grid; gap: 8px; min-height: 0; }
				h2 { margin: 6px 0 0; font-size: 14px; font-weight: 600; }
				p { margin: 0; color: var(--cad-text); font-size: 13px; }
				a { color: var(--cad-accent); }
				a:focus-visible, button.go:focus-visible, label.keep input:focus-visible { outline: 2px solid var(--cad-accent); outline-offset: 2px; }
				label.keep { display: flex; align-items: center; gap: 8px; min-height: 24px; color: var(--cad-text); font-size: 13px; cursor: pointer; }
				label.keep input { width: 24px; height: 24px; flex: none; margin: 0; padding: 0; background: var(--cad-inset); border: 1px solid var(--cad-border); border-radius: 4px; accent-color: var(--cad-accent); }
				.actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
				.actions button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 6px 10px; font: inherit; cursor: pointer; }
			</style>
			<cad-sheet .labelledBy=${'welcome-title'} .kind=${'welcome'} .front=${true} @close=${() => this.close()}>
				<header id="welcome-title">Welcome to uCad</header>
				<div class="copy">
					<p>uCad is a CAD app in the browser. Sketch a shape, build a solid, and look at it in the 3D view. A part is a file on this computer.</p>
					<h2>How to use it</h2>
					<p>File, New, Part starts an empty part. Sketch draws on a face. Extrude and the other solid commands build from that sketch. The toolbar under the menus has the same commands. Drag in the view to turn the model. The Orientation cube looks straight at a face, and Properties shows the sizes of what you select.</p>
					<h2>Where help lives</h2>
					<p>View, Help opens the Help panel. It walks through each command, and you can search it. A question mark beside a control explains that control. The line along the bottom says what Cad just did, and How when a command needs a closer look.</p>
					<p>Read the <a href="/privacy">privacy policy</a> and <a href="/terms">terms of service</a>.</p>
				</div>
				<label class="keep">
					<input type="checkbox" .checked=${!!this.stay} @change=${(event: Event) => this.keep((event.target as HTMLInputElement).checked)} />
					Don't show this again
				</label>
				<div class="actions"><button class="go" type="button" @click=${() => this.close()}>Get started</button></div>
			</cad-sheet>
		`;
	}

	propertyChanged() {
		this.updateTemplate();
	}

	templateUpdated() {
		if (this.focused) return;
		const button = this.shadowRoot?.querySelector('button.go') as HTMLButtonElement | null;
		if (!button) return;
		this.focused = true;
		button.focus();
	}

	/** Remember whether the welcome should open next time. */
	keep(checked: boolean) {
		this.stay = checked;
		try {
			if (checked) localStorage.setItem('cad-welcome', 'off'); else localStorage.removeItem('cad-welcome');
		} catch {
			// A private window can refuse storage. The box still changes for this visit.
		}
		this.dispatchEvent(new CustomEvent('stay', { detail: { checked }, bubbles: true }));
	}

	/** Close the welcome for this visit. */
	close() {
		this.dispatchEvent(new CustomEvent('close', { bubbles: true }));
	}
}

if (!customElements.get('cad-welcome')) customElements.define('cad-welcome', CadWelcome);
