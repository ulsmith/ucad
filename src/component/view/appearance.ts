import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { applyTheme } from '@/library/theme';
import { applyProjection } from '@/service/projection';
import '../common/help';
import '../common/sheet';

/**
 * @view @component CadViewAppearance
 *
 * Light or dark, perspective or parallel, floating chrome, and whether often-used tools rise to the front.
 */
class CadAppearance extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewAppearance');
		this.light = false;
		this.parallel = false;
		this.frequent = false;
		this.float = true;
	}

	static get observedProperties() {
		return ['light', 'parallel', 'frequent', 'float'];
	}

	static template(this: CadAppearance) {
		return html`
			<style>
				:host { display: contents; }
				section { display: grid; gap: 6px; }
				h3 { display: flex; align-items: center; gap: 6px; margin: 0; color: var(--cad-muted); font-size: 11px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; }
				.setting { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; background: var(--cad-inset); border: 1px solid var(--cad-border); border-radius: 6px; }
				.setting .value { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
				.setting .value small { color: var(--cad-muted); font-weight: 400; }
				.actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
				.actions button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 6px 10px; font: inherit; cursor: pointer; }
			</style>
			<cad-sheet .label=${'Appearance'} .kind=${'settings'} .front=${true} @close=${() => this.close()}>
				<header>Appearance</header>
				<section>
					<h3>Light mode<cad-help .subject=${'Light mode'} .text=${'Light mode uses a light background for the menus, panels, and the model view. Dark mode is the usual look. Cad keeps the choice on this computer.'}></cad-help></h3>
					<div class="setting">
						<span class="value">Light mode <small>${this.light ? 'On' : 'Off'}</small></span>
						<div class="actions">
							<button type="button" @click=${() => this.useTheme(this.light ? 'dark' : 'light')}>${this.light ? 'Use dark mode' : 'Use light mode'}</button>
						</div>
					</div>
				</section>
				<section>
					<h3>Model view<cad-help .subject=${'Model view'} .text=${'Parallel keeps a part the same size wherever it sits. Two equal cubes, one above the other, stay equal when you look down. Perspective makes the nearer cube look larger. Cad keeps the choice on this computer.'}></cad-help></h3>
					<div class="setting">
						<span class="value">Model view <small>${this.parallel ? 'Parallel' : 'Perspective'}</small></span>
						<div class="actions">
							<button type="button" @click=${() => this.useProjection(this.parallel ? 'perspective' : 'parallel')}>${this.parallel ? 'Use perspective' : 'Use parallel'}</button>
						</div>
					</div>
				</section>
				<section>
					<h3>Often used tools<cad-help .subject=${'Often used tools'} .text=${'When this is on, each toolbar group puts the tools you use most first. Start sketch stays where it is. Turn it off and the tools go back to their usual order.'}></cad-help></h3>
					<div class="setting">
						<span class="value">Often used tools <small>${this.frequent ? 'On' : 'Off'}</small></span>
						<div class="actions">
							<button type="button" @click=${() => this.toggleFrequent()}>${this.frequent ? 'Turn off' : 'Turn on'}</button>
						</div>
					</div>
				</section>
				<section>
					<h3>Floating panels<cad-help .subject=${'Floating panels'} .text=${'Floating panels and the toolbar sit over the model, so the view uses the full width. Docked layout keeps the panels in columns beside the view. Cad keeps the choice on this computer.'}></cad-help></h3>
					<div class="setting">
						<span class="value">Floating panels <small>${this.float !== false ? 'On' : 'Off'}</small></span>
						<div class="actions">
							<button type="button" @click=${() => this.toggleFloat()}>${this.float !== false ? 'Use docked layout' : 'Use floating layout'}</button>
						</div>
					</div>
				</section>
				<div class="actions"><button type="button" @click=${() => this.close()}>Close</button></div>
			</cad-sheet>
		`;
	}

	propertyChanged() {
		this.updateTemplate();
	}

	/** Switch the page between light and dark. */
	useTheme(next: 'dark' | 'light') {
		applyTheme(next);
		this.light = next === 'light';
		this.dispatchEvent(new CustomEvent('theme', { detail: { light: this.light }, bubbles: true }));
	}

	/** Switch the model view between perspective and parallel. */
	useProjection(next: 'perspective' | 'parallel') {
		applyProjection(next);
		this.parallel = next === 'parallel';
		this.dispatchEvent(new CustomEvent('projection', { detail: { parallel: this.parallel }, bubbles: true }));
	}

	/** Turn the often-used tool order on or off. */
	toggleFrequent() {
		this.frequent = !this.frequent;
		this.dispatchEvent(new CustomEvent('frequent', { detail: { frequent: this.frequent }, bubbles: true }));
	}

	/** Switch the panels and toolbar between floating and docked. */
	toggleFloat() {
		this.float = this.float === false;
		this.dispatchEvent(new CustomEvent('float', { detail: { float: this.float !== false }, bubbles: true }));
	}

	/** Close appearance. */
	close() {
		this.dispatchEvent(new CustomEvent('close', { bubbles: true }));
	}
}

if (!customElements.get('cad-appearance')) customElements.define('cad-appearance', CadAppearance);
