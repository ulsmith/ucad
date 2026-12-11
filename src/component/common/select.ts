import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';

/**
 * @common @component CadCommonSelect
 *
 * A themed list. The open menu uses the page colours in light and dark mode.
 */
class CadSelect extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadCommonSelect');
		this.label = '';
		this.value = '';
		this.options = [];
		this.open = false;
		this.listNode = null;
		this.dismiss = (event: Event) => {
			if (!this.open) return;
			const path = event.composedPath();
			if (path.includes(this) || (this.listNode && path.includes(this.listNode))) return;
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
			if (this.listNode && path.includes(this.listNode)) return;
			this.open = false;
		};
	}

	static get observedProperties() {
		return ['label', 'value', 'options', 'open'];
	}

	static template(this: CadSelect) {
		const current = (this.options || []).find((option: { value: string }) => option.value === String(this.value ?? ''));
		const shown = current?.label || '';
		return html`
			<style>
				:host { display: block; min-width: 0; height: 100%; }
				button.face {
					position: relative;
					display: flex;
					align-items: center;
					width: 100%;
					height: 100%;
					margin: 0;
					padding: 6px 28px 6px 8px;
					border: 0;
					background: transparent;
					color: var(--cad-text);
					font: inherit;
					font-size: 13px;
					text-align: left;
					cursor: pointer;
				}
				button.face span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
				button.face::after {
					content: '';
					position: absolute;
					right: 10px;
					top: 50%;
					width: 6px;
					height: 6px;
					border-right: 1.5px solid currentColor;
					border-bottom: 1.5px solid currentColor;
					transform: translateY(-75%) rotate(45deg);
					opacity: 0.75;
				}
			</style>
			<button class="face" type="button" aria-label=${this.label || shown} aria-haspopup="listbox" aria-expanded=${this.open ? 'true' : 'false'} @click=${(event: Event) => this.toggle(event)}><span>${shown}</span></button>
		`;
	}

	connected() {
		window.addEventListener('pointerdown', this.dismiss, true);
		window.addEventListener('click', this.dismiss, true);
		window.addEventListener('keydown', this.onKey);
		window.addEventListener('cad-select', this.onPeer);
		window.addEventListener('scroll', this.onScroll, true);
	}

	disconnected() {
		window.removeEventListener('pointerdown', this.dismiss, true);
		window.removeEventListener('click', this.dismiss, true);
		window.removeEventListener('keydown', this.onKey);
		window.removeEventListener('cad-select', this.onPeer);
		window.removeEventListener('scroll', this.onScroll, true);
		this.removeList();
	}

	propertyChanged() {
		this.updateTemplate();
	}

	templateUpdated() {
		this.place();
	}

	toggle(event: Event) {
		event.preventDefault();
		event.stopPropagation();
		if (this.open) {
			this.open = false;
			return;
		}
		window.dispatchEvent(new Event('cad-select'));
		this.open = true;
	}

	pick(value: string) {
		this.open = false;
		this.dispatchEvent(new CustomEvent('pick', { detail: { value }, bubbles: true, composed: true }));
	}

	place() {
		if (!this.open) {
			this.removeList();
			return;
		}
		const face = this.shadowRoot?.querySelector('.face') as HTMLElement | null;
		if (!face) return;
		ensureListStyle();
		const list = this.listNode || document.createElement('div');
		if (!this.listNode) {
			list.className = 'cad-select-list';
			list.setAttribute('role', 'listbox');
			document.body.appendChild(list);
			this.listNode = list;
		}
		list.replaceChildren();
		list.setAttribute('aria-label', this.label || 'Choices');
		let group = '';
		for (const option of this.options || []) {
			if (option.group && option.group !== group) {
				group = option.group;
				const head = document.createElement('div');
				head.className = 'group';
				head.textContent = group;
				list.appendChild(head);
			}
			const button = document.createElement('button');
			button.type = 'button';
			button.setAttribute('role', 'option');
			button.textContent = option.label;
			if (option.value === String(this.value ?? '')) button.setAttribute('aria-selected', 'true');
			button.addEventListener('click', (event) => {
				event.preventDefault();
				event.stopPropagation();
				this.pick(option.value);
			});
			list.appendChild(button);
		}
		const box = face.getBoundingClientRect();
		const width = Math.max(Math.round(box.width), 200);
		list.style.width = `${Math.min(width, window.innerWidth - 16)}px`;
		let left = box.left;
		if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
		if (left < 8) left = 8;
		let top = box.bottom + 4;
		const height = list.offsetHeight;
		if (top + height > window.innerHeight - 8) top = Math.max(8, box.top - height - 4);
		list.style.left = `${Math.round(left)}px`;
		list.style.top = `${Math.round(top)}px`;
	}

	removeList() {
		this.listNode?.remove();
		this.listNode = null;
	}
}

function ensureListStyle() {
	if (document.getElementById('cad-select-style')) return;
	const style = document.createElement('style');
	style.id = 'cad-select-style';
	style.textContent = `
		.cad-select-list {
			position: fixed;
			z-index: 80;
			box-sizing: border-box;
			max-height: min(280px, calc(100vh - 16px));
			overflow: auto;
			margin: 0;
			padding: 4px;
			background: var(--cad-panel);
			color: var(--cad-text);
			border: 1px solid var(--cad-border);
			border-radius: 6px;
			box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
			font: 400 13px/1.3 sans-serif;
		}
		.cad-select-list .group {
			padding: 6px 8px 2px;
			color: var(--cad-muted);
			font-size: 10px;
			letter-spacing: 0.05em;
			text-transform: uppercase;
		}
		.cad-select-list button {
			display: block;
			width: 100%;
			margin: 0;
			padding: 6px 8px;
			border: 0;
			border-radius: 4px;
			background: transparent;
			color: inherit;
			font: inherit;
			text-align: left;
			cursor: pointer;
		}
		.cad-select-list button:hover { background: var(--cad-hover); }
		.cad-select-list button[aria-selected='true'] { background: var(--cad-hover); color: var(--cad-text); }
	`;
	document.head.appendChild(style);
}

if (!customElements.get('cad-select')) customElements.define('cad-select', CadSelect);
