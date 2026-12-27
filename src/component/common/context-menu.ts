import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';

/**
 * @common @component CadCommonContextMenu
 *
 * The menu that replaces the browser menu. The caller decides the items.
 */
export type ContextItem = { id: string; label: string; hint?: string; disabled?: boolean; children?: ContextItem[] };

/** Select offers the furthest feature parent. Select other lists the rest, including the body. */
export function selectChoices(chain: { id: string; name: string }[], lone = true): ContextItem[] {
	if (!chain.length) return [];
	const top = chain[chain.length - 1];
	const choice = { id: `select:${top.id}`, label: `Select ${top.name}` };
	if (chain.length === 1) return lone ? [choice] : [];
	return [
		choice,
		{
			id: 'select-other',
			label: 'Select other',
			children: chain.slice(0, -1).map((item) => ({ id: `select:${item.id}`, label: item.name })),
		},
	];
}

class CadContextMenu extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadCommonContextMenu');
		this.open = false;
		this.x = 0;
		this.y = 0;
		this.items = [];
		this.sub = '';
	}

	static get observedProperties() {
		return ['open', 'x', 'y', 'items', 'sub'];
	}

	static template(this: CadContextMenu) {
		const items: ContextItem[] = this.items || [];
		if (!this.open) return html``;
		return html`
			<style>
				button.backdrop {
					position: fixed;
					inset: 0;
					z-index: 20;
					width: 100%;
					height: 100%;
					margin: 0;
					padding: 0;
					border: 0;
					background: transparent;
					cursor: default;
				}
				.panel {
					position: fixed;
					inset: auto;
					z-index: 21;
					left: ${Number(this.x) || 0}px;
					top: ${Number(this.y) || 0}px;
					right: auto;
					bottom: auto;
					width: max-content;
					height: max-content;
					min-width: 220px;
					margin: 0;
					padding: 4px;
					overflow: visible;
					background: var(--cad-panel);
					color: var(--cad-text);
					border: 1px solid var(--cad-border);
					border-radius: 6px;
				}
				button.item {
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
					font-size: 13px;
					cursor: pointer;
				}
				button.item:hover:not(:disabled), .branch.open > button.item { background: var(--cad-hover); }
				button.item:disabled { color: var(--cad-faint); cursor: default; }
				span.hint, span.arrow { color: var(--cad-muted); font-size: 12px; margin-left: auto; }
				.branch { position: relative; }
				.flyout {
					position: absolute;
					z-index: 22;
					left: calc(100% - 4px);
					top: 0;
					min-width: 160px;
					padding: 4px;
					background: var(--cad-panel);
					border: 1px solid var(--cad-border);
					border-radius: 6px;
				}
			</style>
			<button class="backdrop" type="button" popover="manual" aria-label="Close menu" @click=${() => this.close()} @contextmenu=${(event: Event) => this.block(event)}></button>
			<div class="panel" popover="manual">
				${items.map((item) => item.children?.length ? html`
					<div class=${this.sub === item.id ? 'branch open' : 'branch'} @mouseenter=${() => this.hover(item)} @mouseleave=${() => this.leave(item)}>
						<button class="item" type="button" @click=${() => this.hover(item)}>${item.label}<span class="arrow">▸</span></button>
						${this.sub === item.id ? html`
							<div class="flyout">
								${item.children.map((child) => html`
									<button class="item" type="button" ?disabled=${!!child.disabled} @click=${() => this.pick(child)}>${child.label}</button>
								`)}
							</div>
						` : ''}
					</div>
				` : html`
					<button class="item" type="button" ?disabled=${!!item.disabled} @mouseenter=${() => this.leave()} @click=${() => this.pick(item)}>${item.label}${item.hint ? html`<span class="hint">(${item.hint})</span>` : ''}</button>
				`)}
			</div>
		`;
	}

	propertyChanged(name: string) {
		if (name === 'open' && !this.open) this.sub = '';
		if (name !== 'sub') this.updateTemplate();
	}

	hover(item: ContextItem) {
		if (!item.children?.length || this.sub === item.id) return;
		this.sub = item.id;
		this.updateTemplate();
	}

	leave(item?: ContextItem) {
		if (item && this.sub !== item.id) return;
		if (!this.sub) return;
		this.sub = '';
		this.updateTemplate();
	}

	templateUpdated() {
		this.lift();
		const panel = this.shadowRoot?.querySelector('.panel') as HTMLElement | null;
		if (!panel) return;
		const rect = panel.getBoundingClientRect();
		if (rect.right > window.innerWidth - 8) panel.style.left = `${Math.max(8, window.innerWidth - rect.width - 8)}px`;
		if (rect.bottom > window.innerHeight - 8) panel.style.top = `${Math.max(8, window.innerHeight - rect.height - 8)}px`;
		const flyout = this.shadowRoot?.querySelector('.flyout') as HTMLElement | null;
		if (!flyout) return;
		const box = flyout.getBoundingClientRect();
		if (box.right > window.innerWidth - 8) {
			flyout.style.left = 'auto';
			flyout.style.right = 'calc(100% - 4px)';
		}
		if (box.bottom > window.innerHeight - 8) flyout.style.top = `${Math.max(-4, window.innerHeight - 8 - box.height - rect.top)}px`;
	}

	/** Puts the open menu in the top layer so a dock cannot clip it. */
	lift() {
		const root = this.shadowRoot;

		if (!root) return;
		for (const node of [root.querySelector('button.backdrop'), root.querySelector('.panel')]) {
			const item = node as (HTMLElement & { showPopover?: () => void }) | null;
			if (!item?.showPopover || item.matches(':popover-open')) continue;
			item.showPopover();
		}
	}

	close() {
		this.dispatchEvent(new CustomEvent('close', { bubbles: true }));
	}

	block(event: Event) {
		event.preventDefault();
		event.stopPropagation();
		this.close();
	}

	pick(item: ContextItem) {
		if (item.disabled || item.children?.length) return;
		this.dispatchEvent(new CustomEvent('pick', { detail: { id: item.id }, bubbles: true }));
	}
}

if (!customElements.get('cad-context-menu')) customElements.define('cad-context-menu', CadContextMenu);
