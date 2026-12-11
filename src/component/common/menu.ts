import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { hideTip, showTip } from '@/library/tip';

/**
 * @common @component CadCommonMenu
 *
 * A menu title and the panel of actions slotted into it.
 */
class CadMenu extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadCommonMenu');
		this.label = '';
		this.open = false;
	}

	static get observedProperties() {
		return ['label', 'open'];
	}

	static template(this: CadMenu) {
		return html`
			<style>
				:host {
					position: relative;
					display: inline-block;
				}
				button.bar {
					background: transparent;
					color: var(--cad-text);
					border: 0;
					border-radius: 4px;
					padding: 6px 10px;
					font: inherit;
					cursor: pointer;
				}
				:host-context(.sheet) button.bar {
					width: 100%;
					box-sizing: border-box;
					text-align: left;
				}
				button.bar[aria-expanded='true'],
				button.bar:hover {
					background: var(--cad-hover);
				}
				.panel {
					display: ${this.open ? 'grid' : 'none'};
					position: absolute;
					top: calc(100% + 4px);
					left: 0;
					min-width: 240px;
					max-height: 70vh;
					overflow: auto;
					padding: 6px;
					background: var(--cad-panel);
					border: 1px solid var(--cad-border);
					border-radius: 6px;
					z-index: 5;
					gap: 2px;
				}
				::slotted(button) {
					display: flex;
					justify-content: space-between;
					align-items: center;
					gap: 24px;
					width: 100%;
					text-align: left;
					background: transparent;
					color: var(--cad-text);
					border: 0;
					border-radius: 4px;
					padding: 6px 8px;
					font: inherit;
					cursor: pointer;
				}
				::slotted(button:hover:not(:disabled)) {
					background: var(--cad-hover);
				}
				::slotted(button:disabled) {
					opacity: 0.4;
					cursor: default;
				}
				::slotted(cad-submenu) {
					display: block;
					width: 100%;
				}
				::slotted(p) {
					margin: 8px 8px 4px;
					color: var(--cad-muted);
					font-size: 11px;
					letter-spacing: 0.04em;
					text-transform: uppercase;
				}
			</style>
			<button class="bar" type="button" aria-expanded=${this.open ? 'true' : 'false'} @click=${() => this.toggle()}>${this.label}</button>
			<div class="panel"><slot></slot></div>
		`;
	}

	propertyChanged() {
		this.updateTemplate();
	}

	/** Keeps an open menu on the screen. */
	templateUpdated() {
		const panel = this.shadowRoot?.querySelector('.panel') as HTMLElement | null;

		if (!panel || !this.open) return;

		panel.style.left = '0px';
		const box = panel.getBoundingClientRect();

		if (box.width < 1) return;

		const limit = window.innerWidth - 8;
		let shift = box.right > limit ? box.right - limit : 0;
		if (box.left - shift < 8) shift = box.left - 8;
		panel.style.left = `${Math.round(-shift)}px`;
	}

	toggle() {
		this.dispatchEvent(new CustomEvent('toggle', { bubbles: true }));
	}
}

if (!customElements.get('cad-menu')) customElements.define('cad-menu', CadMenu);

const submenuArrow = html`<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 11 8 6 12.5" /></svg>`;

/**
 * @common @component CadCommonSubmenu
 *
 * A row inside a menu that opens another menu to the right on hover.
 */
class CadSubmenu extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadCommonSubmenu');
		this.label = '';
		this.disabled = false;
		this.reason = '';
		this.onEnter = () => {
			if (this.disabled && this.reason) showTip(this, this.reason);
		};
		this.onLeave = () => hideTip();
	}

	static get observedProperties() {
		return ['label', 'disabled', 'reason'];
	}

	static template(this: CadSubmenu) {
		return html`
			<style>
				:host {
					display: block;
					width: 100%;
				}
				.item {
					display: flex;
					justify-content: space-between;
					align-items: center;
					gap: 24px;
					width: 100%;
					text-align: left;
					background: transparent;
					color: var(--cad-text);
					border: 0;
					border-radius: 4px;
					padding: 6px 8px;
					font: inherit;
					cursor: pointer;
				}
				.item:hover:not(:disabled),
				.item.open {
					background: var(--cad-hover);
				}
				.item:disabled {
					opacity: 0.4;
					cursor: default;
					pointer-events: none;
				}
				.item svg {
					flex: none;
					width: 14px;
					height: 14px;
					fill: none;
					stroke: var(--cad-muted);
					stroke-width: 1.6;
					stroke-linecap: round;
					stroke-linejoin: round;
				}
				.fly {
					display: none;
					position: fixed;
					z-index: 30;
					min-width: 180px;
					max-width: 280px;
					max-height: 70vh;
					overflow-x: hidden;
					overflow-y: auto;
					grid-template-columns: minmax(0, 1fr);
					padding: 6px;
					background: var(--cad-panel);
					border: 1px solid var(--cad-border);
					border-radius: 6px;
					box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
					gap: 2px;
				}
				.fly.open {
					display: grid;
				}
				::slotted(button) {
					display: flex;
					justify-content: space-between;
					align-items: center;
					gap: 16px;
					width: 100%;
					text-align: left;
					background: transparent;
					color: var(--cad-text);
					border: 0;
					border-radius: 4px;
					padding: 6px 8px;
					font: inherit;
					cursor: pointer;
					overflow: hidden;
					white-space: nowrap;
				}
				::slotted(button:hover:not(:disabled)) {
					background: var(--cad-hover);
				}
				::slotted(button:disabled) {
					opacity: 0.4;
					cursor: default;
				}
				::slotted(*) {
					min-width: 0;
					max-width: 100%;
				}
				::slotted(p) {
					margin: 4px 8px;
					color: var(--cad-muted);
					font-size: 12px;
				}
			</style>
			<button
				class="item"
				type="button"
				aria-haspopup="menu"
				aria-expanded="false"
				?disabled=${!!this.disabled}
				@mouseenter=${() => this.show()}
				@mouseleave=${(event: MouseEvent) => this.hide(event)}
				@focus=${() => this.show()}
				@focusout=${(event: FocusEvent) => this.hide(event)}
				@click=${(event: Event) => event.preventDefault()}
			>
				<span>${this.label}</span>${submenuArrow}
			</button>
			<div class="fly" @mouseenter=${() => this.show()} @mouseleave=${(event: MouseEvent) => this.hide(event)}><slot></slot></div>
		`;
	}

	propertyChanged() {
		if (this.disabled) this.close();
		this.updateTemplate();
	}

	connected() {
		this.addEventListener('pointerenter', this.onEnter);
		this.addEventListener('pointerleave', this.onLeave);
	}

	disconnected() {
		this.removeEventListener('pointerenter', this.onEnter);
		this.removeEventListener('pointerleave', this.onLeave);
		hideTip();
	}

	show() {
		if (this.disabled) return;
		this.parentElement?.querySelectorAll('cad-submenu').forEach((menu) => {
			if (menu !== this) (menu as CadSubmenu).close();
		});
		const item = this.shadowRoot?.querySelector('.item') as HTMLElement | null;
		const fly = this.shadowRoot?.querySelector('.fly') as HTMLElement | null;
		if (!item || !fly) return;
		const box = item.getBoundingClientRect();
		fly.style.top = `${Math.round(box.top - 7)}px`;
		fly.style.left = `${Math.round(box.right - 10)}px`;
		fly.classList.add('open');
		item.classList.add('open');
		item.setAttribute('aria-expanded', 'true');
	}

	hide(event: MouseEvent | FocusEvent) {
		const next = event.relatedTarget as Node | null;
		if (next && (this.contains(next) || this.shadowRoot?.contains(next))) return;
		if (event instanceof MouseEvent) {
			const hit = document.elementFromPoint(event.clientX, event.clientY);
			if (hit && (this.contains(hit) || this.shadowRoot?.contains(hit))) return;
		}
		this.close();
	}

	close() {
		const item = this.shadowRoot?.querySelector('.item');
		const fly = this.shadowRoot?.querySelector('.fly');
		fly?.classList.remove('open');
		item?.classList.remove('open');
		item?.setAttribute('aria-expanded', 'false');
	}
}

if (!customElements.get('cad-submenu')) customElements.define('cad-submenu', CadSubmenu);
