import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { applyTheme } from '@/library/theme';
import { applyProjection } from '@/service/projection';
import '../common/help';
import '../common/sheet';

/**
 * @view @component CadViewAppearance
 *
 * Light or dark, perspective or parallel, floating chrome, panel opacity, panel blur, canvas fade amount, toolbar park, and whether often-used tools rise to the front.
 */
class CadAppearance extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewAppearance');
		this.light = false;
		this.parallel = false;
		this.frequent = false;
		this.float = true;
		this.glass = 80;
		this.panelBlur = 14;
		this.fade = 42;
		this.bar = 'top';
	}

	static get observedProperties() {
		return ['light', 'parallel', 'frequent', 'float', 'glass', 'panelBlur', 'fade', 'bar'];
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
				.actions button { background: var(--cad-hover); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 2px 8px; min-height: 24px; font: inherit; font-size: 12px; line-height: 1.2; cursor: pointer; }
				.actions button[aria-pressed='true'] { border-color: var(--cad-accent); color: var(--cad-accent); }
				.actions button:focus-visible, input[type='range']:focus-visible { outline: 2px solid var(--cad-accent); outline-offset: 2px; }
				input[type='range'] { width: 140px; min-height: 24px; accent-color: var(--cad-accent); }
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
				<section>
					<h3>Panel opacity<cad-help .subject=${'Panel opacity'} .text=${'How solid the floating panels, tabs, toolbar, and status bar look over the model. This still applies when they fade over the canvas. Cad keeps the choice on this computer.'}></cad-help></h3>
					<div class="setting">
						<span class="value">Panel opacity <small>${Number(this.glass) || 80}%</small></span>
						<div class="actions">
							<input type="range" min="40" max="100" step="1" aria-label="Panel opacity" .value=${String(Number(this.glass) || 80)} @input=${(event: Event) => this.setGlass(Number((event.target as HTMLInputElement).value))} />
						</div>
					</div>
				</section>
				<section>
					<h3>Panel blur<cad-help .subject=${'Panel blur'} .text=${'How much the model is blurred behind the floating panels, tabs, toolbar, and status bar. Cad keeps the choice on this computer.'}></cad-help></h3>
					<div class="setting">
						<span class="value">Panel blur <small>${Number.isFinite(Number(this.panelBlur)) ? Number(this.panelBlur) : 14}px</small></span>
						<div class="actions">
							<input type="range" min="0" max="24" step="1" aria-label="Panel blur" .value=${String(Number.isFinite(Number(this.panelBlur)) ? Number(this.panelBlur) : 14)} @input=${(event: Event) => this.setBlur(Number((event.target as HTMLInputElement).value))} />
						</div>
					</div>
				</section>
				<section>
					<h3>Fade on canvas<cad-help .subject=${'Fade on canvas'} .text=${'How solid the floating panels, tabs, toolbar, and status bar stay while the pointer is on the model. 100% keeps them as they are. Hover or focus brings a panel back. Cad keeps the choice on this computer.'}></cad-help></h3>
					<div class="setting">
						<span class="value">Fade on canvas <small>${Number.isFinite(Number(this.fade)) ? Number(this.fade) : 42}%</small></span>
						<div class="actions">
							<input type="range" min="40" max="100" step="1" aria-label="Fade on canvas" .value=${String(Number.isFinite(Number(this.fade)) ? Number(this.fade) : 42)} @input=${(event: Event) => this.setFade(Number((event.target as HTMLInputElement).value))} />
						</div>
					</div>
				</section>
				<section>
					<h3>Toolbar<cad-help .subject=${'Toolbar'} .text=${'Park the floating toolbar at the top, left, right, or bottom of the model. Left, right, and bottom keep the same margin as the other floating panels. Docked layout keeps the toolbar under the tabs. Cad keeps the choice on this computer.'}></cad-help></h3>
					<div class="setting">
						<span class="value">Toolbar <small>${this.bar === 'left' ? 'Left' : this.bar === 'right' ? 'Right' : this.bar === 'bottom' ? 'Bottom' : 'Top'}</small></span>
						<div class="actions">
							<button type="button" aria-pressed=${this.bar !== 'left' && this.bar !== 'right' && this.bar !== 'bottom' ? 'true' : 'false'} @click=${() => this.setBar('top')}>Top</button>
							<button type="button" aria-pressed=${this.bar === 'left' ? 'true' : 'false'} @click=${() => this.setBar('left')}>Left</button>
							<button type="button" aria-pressed=${this.bar === 'right' ? 'true' : 'false'} @click=${() => this.setBar('right')}>Right</button>
							<button type="button" aria-pressed=${this.bar === 'bottom' ? 'true' : 'false'} @click=${() => this.setBar('bottom')}>Bottom</button>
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

	/** Set how solid the floating chrome looks, from 40 to 100. */
	setGlass(value: number) {
		this.glass = Number.isFinite(value) ? Math.round(Math.min(100, Math.max(40, value))) : 80;
		this.dispatchEvent(new CustomEvent('glass', { detail: { glass: this.glass }, bubbles: true }));
	}

	/** Set how much the model is blurred behind the floating chrome, from 0 to 24. */
	setBlur(value: number) {
		this.panelBlur = Number.isFinite(value) ? Math.round(Math.min(24, Math.max(0, value))) : 14;
		this.dispatchEvent(new CustomEvent('blur', { detail: { blur: this.panelBlur }, bubbles: true }));
	}

	/** Set how solid the floating chrome stays over the canvas, from 40 to 100. */
	setFade(value: number) {
		this.fade = Number.isFinite(value) ? Math.round(Math.min(100, Math.max(40, value))) : 42;
		this.dispatchEvent(new CustomEvent('fade', { detail: { fade: this.fade }, bubbles: true }));
	}

	/** Park the floating toolbar at the top, left, right, or bottom. */
	setBar(next: 'top' | 'left' | 'right' | 'bottom') {
		this.bar = next === 'left' || next === 'right' || next === 'bottom' ? next : 'top';
		this.dispatchEvent(new CustomEvent('bar', { detail: { bar: this.bar }, bubbles: true }));
	}

	/** Close appearance. */
	close() {
		this.dispatchEvent(new CustomEvent('close', { bubbles: true }));
	}
}

if (!customElements.get('cad-appearance')) customElements.define('cad-appearance', CadAppearance);
