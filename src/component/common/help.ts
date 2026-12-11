import CustomHTMLElement from 'custom-web-component';
import { html, svg } from 'lit-html';

/**
 * @common @component CadCommonHelp
 *
 * A help mark. The explanation stays hidden until the mark is clicked.
 */
class CadHelp extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadCommonHelp');
		this.text = '';
		this.subject = '';
		this.open = false;
		this.popNode = null;
		this.dismiss = (event: Event) => {
			if (!this.open) return;
			const path = event.composedPath();
			if (path.includes(this) || (this.popNode && path.includes(this.popNode))) return;
			this.open = false;
		};
		this.onKey = (event: KeyboardEvent) => {
			if (!this.open || event.key !== 'Escape') return;
			this.open = false;
			event.stopPropagation();
		};
		this.onPeer = () => {
			if (this.open) this.open = false;
		};
		this.onScroll = (event: Event) => {
			if (!this.open) return;
			const path = event.composedPath();
			if (path.includes(this) || (this.popNode && path.includes(this.popNode))) return;
			this.open = false;
		};
	}

	static get observedProperties() {
		return ['text', 'subject', 'open'];
	}

	static template(this: CadHelp) {
		const label = this.subject ? `Help for ${this.subject}` : 'Help';
		if (!this.text) return html``;
		return html`
			<style>
				:host { display: inline-flex; align-items: center; flex: none; vertical-align: middle; line-height: 0; margin-left: 4px; transform: translateY(-1px); }
				button.mark {
					display: grid;
					place-items: center;
					width: 14px;
					height: 14px;
					margin: 0;
					padding: 0;
					border: 0;
					border-radius: 50%;
					background: transparent;
					opacity: 0.8;
					cursor: pointer;
				}
				button.mark svg { display: block; }
				button.mark .disc { fill: var(--cad-help); }
				button.mark .mark { fill: none; stroke: var(--cad-help-mark); stroke-width: 2.1; stroke-linecap: round; stroke-linejoin: round; }
				button.mark .dot { fill: var(--cad-help-mark); }
				button.mark:hover, button.mark[aria-expanded='true'] { opacity: 1; }
				button.mark:hover .disc, button.mark[aria-expanded='true'] .disc { fill: var(--cad-text); }
			</style>
			<button class="mark" type="button" aria-label=${label} aria-expanded=${this.open ? 'true' : 'false'} @click=${(event: Event) => this.toggle(event)}>${svg`<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle class="disc" cx="8" cy="8" r="8"/><path class="mark" d="M5.5 6.5a2.5 2.5 0 1 1 4.1 1.9C8.8 9.1 8.1 9.5 8.1 10.6"/><circle class="dot" cx="8.1" cy="12.7" r="1.15"/></svg>`}</button>
		`;
	}

	connected() {
		window.addEventListener('pointerdown', this.dismiss, true);
		window.addEventListener('click', this.dismiss, true);
		window.addEventListener('keydown', this.onKey);
		window.addEventListener('cad-help', this.onPeer);
		window.addEventListener('scroll', this.onScroll, true);
	}

	disconnected() {
		window.removeEventListener('pointerdown', this.dismiss, true);
		window.removeEventListener('click', this.dismiss, true);
		window.removeEventListener('keydown', this.onKey);
		window.removeEventListener('cad-help', this.onPeer);
		window.removeEventListener('scroll', this.onScroll, true);
		this.removePop();
	}

	propertyChanged() {
		this.updateTemplate();
	}

	templateUpdated() {
		this.place();
	}

	place() {
		if (!this.open || !this.text) {
			this.removePop();
			return;
		}
		const mark = this.shadowRoot?.querySelector('.mark') as HTMLElement | null;
		if (!mark) return;
		ensurePopStyle();
		const pop = this.popNode || document.createElement('div');
		if (!this.popNode) {
			pop.className = 'cad-help-pop';
			pop.setAttribute('role', 'dialog');
			document.body.appendChild(pop);
			this.popNode = pop;
		}
		const label = this.subject ? `Help for ${this.subject}` : 'Help';
		pop.setAttribute('aria-label', label);
		pop.textContent = this.text;
		const box = mark.getBoundingClientRect();
		const width = Math.min(260, window.innerWidth - 16);
		pop.style.width = `${Math.round(width)}px`;
		let left = box.left;
		if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
		if (left < 8) left = 8;
		let top = box.bottom + 6;
		const height = pop.offsetHeight;
		if (top + height > window.innerHeight - 8) top = Math.max(8, box.top - height - 6);
		pop.style.left = `${Math.round(left)}px`;
		pop.style.top = `${Math.round(top)}px`;
	}

	removePop() {
		this.popNode?.remove();
		this.popNode = null;
	}

	toggle(event: Event) {
		event.preventDefault();
		event.stopPropagation();
		if (this.open) {
			this.open = false;
			return;
		}
		window.dispatchEvent(new Event('cad-help'));
		this.open = true;
	}
}

function ensurePopStyle() {
	if (document.getElementById('cad-help-style')) return;
	const style = document.createElement('style');
	style.id = 'cad-help-style';
	style.textContent = `
		.cad-help-pop {
			position: fixed;
			z-index: 80;
			box-sizing: border-box;
			max-width: min(260px, calc(100vw - 16px));
			max-height: min(240px, calc(100vh - 16px));
			overflow: auto;
			margin: 0;
			padding: 8px 10px;
			background: var(--cad-panel);
			color: var(--cad-text);
			border: 1px solid var(--cad-border);
			border-radius: 6px;
			box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
			font: 400 12px/1.45 sans-serif;
			letter-spacing: 0;
			text-transform: none;
			text-align: left;
		}
	`;
	document.head.appendChild(style);
}

if (!customElements.get('cad-help')) customElements.define('cad-help', CadHelp);
