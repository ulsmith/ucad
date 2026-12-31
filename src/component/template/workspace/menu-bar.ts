import CustomHTMLElement from 'custom-web-component';
import { html, svg } from 'lit-html';
import { hideTip, showTip } from '@/library/tip';
import { menuTools } from '@/library/toolCatalog';
import { session } from '@/store/session';
import '../../common/menu';

/**
 * @template @component CadTemplateMenuBar
 *
 * File, Edit, Sketch, Solids, Constraints, Modify, Compound, Tools, and View.
 */
const constraints = menuTools('Constraints', 'sketch-constraint');
const ties = menuTools('Constraints', 'solid-constraint');

/** The menus keep this order. The toolbar can sort the same tools by how often they are used. */
const sketchTools = menuTools('Sketch', 'tool');
const solids = menuTools('Solids');
const modify = menuTools('Modify');
const compound = menuTools('Compound');

const panels = [
	['left', 'Left panel'],
	['right', 'Right panel'],
	['messages', 'Messages'],
];

const panelItems = [
	['parts', 'Parts'],
	['orientation', 'Orientation'],
	['properties', 'Properties'],
	['section', 'Section'],
	['help', 'Help'],
];

/** Bar order. Fit keeps a prefix of this and parks the rest. */
const menuSlots = ['file', 'settings', 'edit', 'sketch', 'solids', 'constraints', 'modify', 'compound', 'tools', 'view', 'about'];

const eyeOpen = html`<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8Z"/><circle cx="8" cy="8" r="2"/></svg>`;
const eyeShut = html`<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8Z"/><circle cx="8" cy="8" r="2"/><path d="M2.5 13.5l11-11"/></svg>`;

class CadMenuBar extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadTemplateMenuBar');
		this.menu = '';
		this.recent = [];
		this.email = '';
		this.measuring = false;
		this.showPivot = false;
		this.sketching = false;
		this.shown = {};
		this.guest = false;
		this.offline = false;
		this.cloudReady = false;
		this.driveReady = false;
		this.assembly = false;
		this.openPart = false;
		this.menuFit = -1;
		this.menuMore = false;
		this.menuWidths = {};
	}

	static get observedProperties() {
		return ['menu', 'recent', 'email', 'measuring', 'showPivot', 'sketching', 'shown', 'guest', 'offline', 'cloudReady', 'driveReady', 'assembly', 'openPart'];
	}

	static template(this: CadMenuBar) {
		const slots = this.slots();
		const count = this.menuFit < 0 ? slots.length : Math.min(this.menuFit, slots.length);
		const bar = slots.slice(0, count);
		const rest = slots.slice(count);
		const sheet = !!(this.menuMore && rest.length);
		return html`
			<style>
				:host { display: flex; flex-wrap: nowrap; align-items: center; gap: 4px; width: 100%; min-width: 0; min-height: 40px; padding: 0 8px; background: var(--cad-panel); border-bottom: 1px solid var(--cad-line); box-sizing: border-box; }
				strong { margin-right: 8px; font-weight: 600; flex: none; }
				.row { position: relative; z-index: 1; display: flex; flex: 1; align-items: center; gap: 4px; min-width: 0; }
				.row cad-menu, .row button.about, button.more { flex: none; }
				button.more { display: grid; place-items: center; width: 32px; height: 32px; padding: 0; background: transparent; color: var(--cad-text); border: 0; border-radius: 4px; cursor: pointer; }
				button.more:hover, button.more[aria-expanded='true'] { background: var(--cad-hover); }
				button.more:focus-visible { outline: 2px solid var(--cad-accent); outline-offset: 2px; }
				button.more svg { width: 16px; height: 16px; }
				.sheet { position: fixed; z-index: 2; display: grid; justify-items: stretch; gap: 2px; min-width: 160px; max-width: calc(100vw - 16px); padding: 6px; background: var(--cad-panel); border: 1px solid var(--cad-border); border-radius: 6px; box-shadow: 0 8px 24px var(--cad-overlay); }
				.sheet cad-menu, .sheet button.about { display: block; width: 100%; text-align: left; }
				.sheet cad-menu.open { z-index: 3; }
				button.backdrop {
					position: fixed;
					inset: 0;
					z-index: 0;
					margin: 0;
					padding: 0;
					border: 0;
					background: transparent;
					cursor: default;
				}
				cad-menu { position: relative; z-index: 1; }
				cad-menu cad-submenu span.hold button {
					display: flex;
					align-items: center;
					width: 100%;
					box-sizing: border-box;
					text-align: left;
					background: transparent;
					color: var(--cad-text);
					border: 0;
					border-radius: 4px;
					padding: 6px 8px;
					font: inherit;
					cursor: pointer;
				}
				cad-menu cad-submenu span.hold button:hover:not(:disabled) { background: var(--cad-hover); }
				cad-menu cad-submenu span.hold button:disabled { opacity: 0.4; cursor: default; }
				cad-menu span.hint { color: var(--cad-muted); font-size: 12px; margin-left: auto; flex: none; white-space: nowrap; }
				cad-menu cad-submenu div.recent { display: flex; align-items: center; gap: 2px; width: 100%; }
				cad-menu cad-submenu div.recent span.hold { display: flex; flex: 1; min-width: 0; }
				cad-menu cad-submenu div.recent button { display: flex; align-items: center; min-width: 0; background: transparent; color: var(--cad-text); border: 0; border-radius: 4px; padding: 6px 8px; font: inherit; text-align: left; cursor: pointer; }
				cad-menu cad-submenu div.recent button.open { flex: 1; gap: 8px; }
				cad-menu cad-submenu div.recent button.drop { flex: none; padding: 6px; color: var(--cad-muted); }
				cad-menu cad-submenu div.recent button:hover:not(:disabled) { background: var(--cad-hover); }
				cad-menu cad-submenu div.recent button.open:disabled { opacity: 0.45; cursor: default; }
				cad-menu cad-submenu div.recent button.drop svg { width: 14px; height: 14px; }
				cad-menu cad-submenu div.recent span.copy { display: flex; flex-direction: column; align-items: stretch; min-width: 0; flex: 1; }
				cad-menu cad-submenu div.recent span.mark { display: grid; flex: none; width: 16px; height: 16px; color: var(--cad-muted); }
				cad-menu cad-submenu div.recent span.mark svg { width: 16px; height: 16px; }
				cad-menu cad-submenu div.recent span.name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
				cad-menu cad-submenu div.recent span.meta { color: var(--cad-muted); font-size: 0.7em; line-height: 1.4; white-space: nowrap; }
				button.about { background: transparent; color: var(--cad-text); border: 0; border-radius: 4px; padding: 6px 10px; font: inherit; cursor: pointer; }
				button.about:hover { background: var(--cad-hover); }
				.account { flex: none; display: flex; align-items: center; gap: 10px; position: relative; z-index: 1; }
				.who { color: var(--cad-muted); font-size: 12px; }
				button.signout {
					background: var(--cad-hover);
					color: var(--cad-text);
					border: 1px solid var(--cad-border);
					border-radius: 4px;
					padding: 3px 8px;
					font: inherit;
					font-size: 12px;
					cursor: pointer;
				}
				button.signout:hover { background: var(--cad-hover-strong); }
				cad-menu span.hold { display: block; }
				cad-menu span.hold button {
					display: flex;
					align-items: center;
					justify-content: space-between;
					gap: 24px;
					width: 100%;
					box-sizing: border-box;
					text-align: left;
					background: transparent;
					color: var(--cad-text);
					border: 0;
					border-radius: 4px;
					padding: 6px 8px;
					font: inherit;
					cursor: pointer;
				}
				cad-menu span.hold button:hover:not(:disabled) { background: var(--cad-hover); }
				cad-menu span.hold button:disabled { opacity: 0.4; cursor: default; }
				cad-menu span.hold button.toggle {
					display: flex;
					align-items: center;
					justify-content: space-between;
					gap: 24px;
					width: 100%;
					box-sizing: border-box;
					text-align: left;
					background: transparent;
					border: 0;
					border-radius: 4px;
					padding: 6px 8px;
					font: inherit;
					cursor: pointer;
				}
				cad-menu span.hold button.toggle:hover:not(:disabled) { background: var(--cad-hover); }
				cad-menu span.hold button.toggle:disabled { opacity: 0.4; cursor: default; }
				cad-menu span.hold button:disabled { pointer-events: none; }
				cad-menu button.toggle svg { flex: none; width: 16px; height: 16px; fill: none; stroke: var(--cad-muted); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
				cad-menu button.toggle[aria-pressed='true'] { color: var(--cad-accent); }
				cad-menu button.toggle[aria-pressed='true'] svg { stroke: var(--cad-accent); }
				cad-menu button.toggle[aria-pressed='false'] { color: var(--cad-muted); }
			</style>
			${this.menu || sheet ? html`<button class="backdrop" type="button" aria-label="Close menu" @click=${() => this.dismiss()}></button>` : ''}
			<strong>uCad</strong>
			<div class="row">
				${bar.map((slot) => slot.view)}
				${rest.length ? html`<button class="more" type="button" aria-label="More menus" aria-haspopup="dialog" aria-expanded=${sheet ? 'true' : 'false'} aria-controls="menu-more" @click=${(event: Event) => this.toggleMore(event)}>${menuChevron()}</button>` : ''}
			</div>
			${sheet ? html`<div class="sheet" id="menu-more" role="dialog" aria-label="More menus">${rest.map((slot) => slot.view)}</div>` : ''}
			${this.cloudReady ? html`<div class="account">
				${this.guest ? '' : html`<span class="who">${this.email || ''}${this.offline ? ' · offline' : ''}</span>`}
				${this.guest
					? html`<button class="signout" type="button" @click=${() => this.act({ action: 'signin' })}>Sign in</button>`
					: html`<button class="signout" type="button" @click=${() => this.act({ action: 'signout' })}>Sign out</button>`}
			</div>` : ''}
		`;
	}

	/** The menus in bar order. The ones that fit stay on the row. */
	slots() {
		const recent: { id: string; name: string; detail?: string; place?: string; where?: string; disabled?: boolean }[] = (this.recent || []).slice(0, 10);
		return [
			{ id: 'file', view: html`<cad-menu data-slot="file" class=${this.menu === 'file' ? 'open' : ''} .label=${'File'} .open=${this.menu === 'file'} @toggle=${() => this.toggle('file')}>
				<cad-submenu .label=${'New'}>
					<button type="button" @click=${() => this.act({ action: 'new' })}>Part</button>
					<button type="button" @click=${() => this.act({ action: 'new-assembly' })}>Assembly</button>
				</cad-submenu>
				<cad-submenu .label=${'Recent'}>
					${recent.length ? recent.map((item) => {
						const shown = clipName(item.name);
						const tip = item.disabled ? 'Sign in to open a cloud part.' : (shown === item.name ? (item.where || '') : item.name);
						return html`
						<div class="recent">
							<span class="hold" @pointerenter=${(event: PointerEvent) => showTip(event.currentTarget as HTMLElement, tip)} @pointerleave=${() => hideTip()}>
								<button class="open" type="button" data-id=${item.id} aria-label=${item.name} ?disabled=${!!item.disabled} @click=${() => { if (!item.disabled) this.act({ action: 'open', id: item.id }); }}><span class="mark" role="img" aria-label=${item.where || ''}>${placeGlyph(item.place)}</span><span class="copy"><span class="name">${shown}</span>${item.detail ? html`<span class="meta">${item.detail}</span>` : ''}</span></button>
							</span>
							<button class="drop" type="button" aria-label=${`Remove ${item.name} from recent`} @pointerenter=${(event: PointerEvent) => showTip(event.currentTarget as HTMLElement, 'Remove from recent')} @pointerleave=${() => hideTip()} @click=${(event: Event) => this.dropRecent(event, item.id)}>${trashGlyph()}</button>
						</div>
					`;
					}) : html`<p>Nothing recent</p>`}
				</cad-submenu>
				<cad-submenu .label=${'Insert'}>
					<span class="hold" @pointerenter=${(event: PointerEvent) => { if (!this.assembly) showTip(event.currentTarget as HTMLElement, 'Open an assembly first'); }} @pointerleave=${() => hideTip()}>
						<button type="button" ?disabled=${!this.assembly} @click=${() => this.act({ action: 'insert' })}>Insert into assembly</button>
						<button type="button" ?disabled=${!this.assembly} @click=${() => this.act({ action: 'new-part' })}>New part in assembly</button>
					</span>
				</cad-submenu>
				<button type="button" @click=${() => this.act({ action: 'open-account' })}>Open</button>
				${this.driveReady ? html`<button type="button" @click=${() => this.act({ action: 'open-drive' })}>Open from Google Drive</button>` : ''}
				<button type="button" @click=${() => this.act({ action: 'save' })}>Save<span class="hint">(Ctrl+S)</span></button>
				<button type="button" @click=${() => this.act({ action: 'save-as' })}>Save As<span class="hint">(Ctrl+Shift+S)</span></button>
				${this.driveReady ? html`<button type="button" ?disabled=${!this.openPart && !this.assembly} @click=${() => this.act({ action: 'save-drive' })}>Save to Google Drive</button>` : ''}
				<cad-submenu .label=${'Export'}>
					<button type="button" @click=${() => this.act({ action: 'export', kind: 'stl' })}>STL</button>
					<button type="button" @click=${() => this.act({ action: 'export', kind: 'step' })}>STEP</button>
				</cad-submenu>
			</cad-menu>` },
			{ id: 'settings', view: html`<cad-menu data-slot="settings" class=${this.menu === 'settings' ? 'open' : ''} .label=${'Settings'} .open=${this.menu === 'settings'} @toggle=${() => this.toggle('settings')}>
				<button type="button" @click=${() => this.act({ action: 'appearance' })}>Appearance</button>
				<button type="button" @click=${() => this.act({ action: 'settings' })}>Storage</button>
			</cad-menu>` },
			{ id: 'edit', view: html`<cad-menu data-slot="edit" class=${this.menu === 'edit' ? 'open' : ''} .label=${'Edit'} .open=${this.menu === 'edit'} @toggle=${() => this.toggle('edit')}>
				<button type="button" @click=${() => this.act({ action: 'undo' })}>Undo<span class="hint">(Ctrl+Z)</span></button>
				<button type="button" @click=${() => this.act({ action: 'redo' })}>Redo<span class="hint">(Ctrl+Y, Ctrl+Shift+Z)</span></button>
				<button type="button" @click=${() => this.act({ action: 'copy' })}>Copy<span class="hint">(Ctrl+C)</span></button>
				<span class="hold" @pointerenter=${(event: PointerEvent) => { if (!this.openPart) showTip(event.currentTarget as HTMLElement, this.assembly ? 'Open a part to save a piece of it.' : 'Open a part first'); }} @pointerleave=${() => hideTip()}>
					<button type="button" ?disabled=${!this.openPart} @click=${() => this.act({ action: 'save-part' })}>Save as part</button>
				</span>
				<button type="button" @click=${() => this.act({ action: 'paste' })}>Paste<span class="hint">(Ctrl+V)</span></button>
				<button type="button" @click=${() => this.act({ action: 'delete' })}>Delete<span class="hint">(Del)</span></button>
				<cad-submenu .label=${'Part'} .disabled=${!this.openPart} .reason=${this.openPart ? '' : 'Open a part first'}>
					<button type="button" @click=${() => this.act({ action: 'configurations' })}>Versions</button>
				</cad-submenu>
			</cad-menu>` },
			{ id: 'sketch', view: html`<cad-menu data-slot="sketch" class=${this.menu === 'sketch' ? 'open' : ''} .label=${'Sketch'} .open=${this.menu === 'sketch'} @toggle=${() => this.toggle('sketch')}>
				<button type="button" aria-pressed=${this.sketching ? 'true' : 'false'} @click=${() => this.act({ action: 'sketch' })}>${this.sketching ? 'Finish sketch' : 'Start sketch'}</button>
				<p>Tools</p>
				${sketchTools.map(([tool, label]) => html`
					<button type="button" ?disabled=${!this.sketching} @click=${() => this.act({ action: 'tool', tool })}>${label}</button>
				`)}
				<button type="button" ?disabled=${!this.sketching} @click=${() => this.act({ action: 'offset' })}>Offset</button>
				<button type="button" ?disabled=${!this.sketching} @click=${() => this.act({ action: 'mirror' })}>Mirror</button>
			</cad-menu>` },
			{ id: 'solids', view: html`<cad-menu data-slot="solids" class=${this.menu === 'solid' ? 'open' : ''} .label=${'Solids'} .open=${this.menu === 'solid'} @toggle=${() => this.toggle('solid')}>
				${solids.map(([command, label]) => html`
					<button type="button" @click=${() => this.act({ action: 'command', command })}>${label}</button>
				`)}
			</cad-menu>` },
			{ id: 'constraints', view: html`<cad-menu data-slot="constraints" class=${this.menu === 'constraints' ? 'open' : ''} .label=${'Constraints'} .open=${this.menu === 'constraints'} @toggle=${() => this.toggle('constraints')}>
				<p>Sketch</p>
				${constraints.map(([type, label]) => html`
					<span class="hold" @pointerenter=${(event: PointerEvent) => { if (!this.sketching) showTip(event.currentTarget as HTMLElement, 'Start a sketch first'); }} @pointerleave=${() => hideTip()}>
						<button type="button" ?disabled=${!this.sketching} @click=${() => this.act({ action: 'constraint', type })}>${label}</button>
					</span>
				`)}
				<p>Solids</p>
				${ties.map(([type, label]) => html`
					<span class="hold" @pointerenter=${(event: PointerEvent) => { if (this.sketching) showTip(event.currentTarget as HTMLElement, 'Finish the sketch first'); else if (this.assembly) showTip(event.currentTarget as HTMLElement, 'Open a part first'); }} @pointerleave=${() => hideTip()}>
						<button type="button" ?disabled=${!!this.sketching || !!this.assembly} @click=${() => this.act({ action: 'constraint', type })}>${label}</button>
					</span>
				`)}
			</cad-menu>` },
			{ id: 'modify', view: html`<cad-menu data-slot="modify" class=${this.menu === 'modify' ? 'open' : ''} .label=${'Modify'} .open=${this.menu === 'modify'} @toggle=${() => this.toggle('modify')}>
				${modify.map(([command, label]) => html`
					<button type="button" @click=${() => this.act({ action: 'command', command })}>${label}</button>
				`)}
			</cad-menu>` },
			{ id: 'compound', view: html`<cad-menu data-slot="compound" class=${this.menu === 'compound' ? 'open' : ''} .label=${'Compound'} .open=${this.menu === 'compound'} @toggle=${() => this.toggle('compound')}>
				${compound.map(([command, label]) => html`
					<button type="button" @click=${() => this.act({ action: 'command', command })}>${label}</button>
				`)}
			</cad-menu>` },
			{ id: 'tools', view: html`<cad-menu data-slot="tools" class=${this.menu === 'tools' ? 'open' : ''} .label=${'Tools'} .open=${this.menu === 'tools'} @toggle=${() => this.toggle('tools')}>
				<button type="button" @click=${() => this.act({ action: 'measure' })}>${this.measuring ? 'Stop measuring' : 'Measure'}</button>
				<button type="button" @click=${() => this.act({ action: 'drawing' })}>Drawing</button>
			</cad-menu>` },
			{ id: 'view', view: html`<cad-menu data-slot="view" class=${this.menu === 'view' ? 'open' : ''} .label=${'View'} .open=${this.menu === 'view'} @toggle=${() => this.toggle('view')}>
				<p>Panels</p>
				${panels.map(([panel, label]) => this.panelToggle(panel, label))}
				<p>Panel items</p>
				${panelItems.map(([panel, label]) => this.panelToggle(panel, label))}
				<span class="hold">
					<button type="button" class="toggle" aria-pressed=${this.showPivot ? 'true' : 'false'} @click=${() => this.act({ action: 'pivot', keep: '1' })}>Pivot${this.showPivot ? eyeOpen : eyeShut}</button>
				</span>
			</cad-menu>` },
			{ id: 'about', view: html`<button class="about" data-slot="about" type="button" @click=${() => this.act({ action: 'about' })}>About</button>` },
		];
	}

	propertyChanged() {
		this.updateTemplate();
	}

	/** Watches the bar width and Escape. */
	connected() {
		this.onMenuEscape = (event: KeyboardEvent) => this.onMenuKey(event);
		window.addEventListener('keydown', this.onMenuEscape, true);
		this.menuObserver = new ResizeObserver(() => this.fitMenus());
		this.menuObserver.observe(this);
		const root = this.getRootNode();
		if (!(root instanceof ShadowRoot) || (root.host as HTMLElement)?.localName !== 'cad-template-workspace') return;
		this.stopStore = session.subscribe(() => this.readStore());
		this.readStore();
	}

	/** Drops the resize and Escape listeners. */
	disconnected() {
		this.stopStore?.();
		this.stopStore = null;
		window.removeEventListener('keydown', this.onMenuEscape, true);
		this.menuObserver?.disconnect();
		this.menuObserver = null;
	}

	/** Copy the signed-in person onto the menu bar. */
	readStore() {
		this.email = session.user?.email || '';
		this.guest = !!(session.user && 'guest' in session.user && session.user.guest);
		this.offline = !!session.offline;
	}

	/** Places the overflow menu and returns focus when it closes. */
	templateUpdated() {

		if (this.fitMenus()) return;

		this.placeSheet();
		if (this.focusSheet) {
			this.focusSheet = false;
			const slot = this.shadowRoot?.querySelector('.sheet [data-slot]') as HTMLElement | null;
			const button = (slot?.shadowRoot?.querySelector('button') || slot) as HTMLButtonElement | null;
			button?.focus();
		}
		if (this.returnMore) {
			this.returnMore = false;
			(this.shadowRoot?.querySelector('button.more') as HTMLButtonElement | null)?.focus();
		}
	}

	/**
	 * Shows as many menus as the row can hold.
	 * @returns True when another draw was scheduled.
	 */
	fitMenus() {
		const row = this.shadowRoot?.querySelector('.row') as HTMLElement | null;

		if (!row?.clientWidth) return false;

		const menus = [...row.querySelectorAll('cad-menu')] as HTMLElement[];

		if (menus.some((menu) => !menu.shadowRoot?.querySelector('button.bar'))) {
			setTimeout(() => this.fitMenus(), 0);

			return false;
		}

		row.querySelectorAll('[data-slot]').forEach((slot) => {
			const item = slot as HTMLElement;
			const id = item.dataset.slot || '';
			const label = (item.shadowRoot?.querySelector('button.bar') || item) as HTMLElement;
			const width = label.offsetWidth;
			if (id && width) this.menuWidths[id] = width;
		});

		if (menuSlots.some((id) => !this.menuWidths[id])) return false;

		const style = getComputedStyle(row);
		const gap = parseFloat(style.columnGap || style.gap) || 0;
		const more = row.querySelector('button.more') as HTMLElement | null;
		const moreWidth = more?.offsetWidth || 32;
		const available = row.clientWidth;
		let used = 0;
		let count = 0;
		for (let index = 0; index < menuSlots.length; index += 1) {
			const width = this.menuWidths[menuSlots[index]];
			const itemGap = count ? gap : 0;
			const reserve = index < menuSlots.length - 1 ? gap + moreWidth : 0;
			if (used + itemGap + width + reserve > available + 0.5) break;
			used += itemGap + width;
			count += 1;
		}

		if (count === this.menuFit) return false;

		const previous = this.menuFit;
		this.menuFit = count;
		if (count >= menuSlots.length) this.menuMore = false;

		if (previous < 0 && count === menuSlots.length) return false;
		this.updateTemplate();

		return true;
	}

	/** Pins the overflow menu under its button. */
	placeSheet() {
		const sheet = this.shadowRoot?.querySelector('.sheet') as HTMLElement | null;
		const button = this.shadowRoot?.querySelector('button.more') as HTMLButtonElement | null;

		if (!sheet || !button) return;

		const waiting = [...sheet.querySelectorAll('cad-menu')].some((menu) => !(menu as HTMLElement).shadowRoot?.querySelector('button.bar'));

		if (waiting) {
			setTimeout(() => this.placeSheet(), 0);

			return;
		}

		const box = button.getBoundingClientRect();
		const width = Math.max(sheet.offsetWidth, 160);
		let left = box.right - width;
		if (left < 8) left = 8;
		if (left + width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - 8 - width);
		let top = box.bottom + 6;
		const height = sheet.offsetHeight;
		if (height && top + height > window.innerHeight - 8) top = Math.max(8, window.innerHeight - height - 8);
		sheet.style.top = `${top}px`;
		sheet.style.left = `${left}px`;
	}

	/** Opens or closes the menus that did not fit on the bar. */
	toggleMore(event: Event) {
		event.preventDefault();
		event.stopPropagation();
		const opening = !this.menuMore;
		this.menuMore = opening;
		this.focusSheet = opening;
		this.returnMore = !opening;

		if (opening && this.menu) {
			this.toggle(this.menu);

			return;
		}

		this.updateTemplate();
	}

	/** Closes an open menu and the overflow list. */
	dismiss() {
		const open = this.menu;
		this.menuMore = false;
		this.focusSheet = false;
		this.returnMore = false;

		if (open) {
			this.toggle(open);

			return;
		}

		this.updateTemplate();
	}

	/** Closes the overflow list on Escape, before the page handles that key. */
	onMenuKey(event: KeyboardEvent) {

		if (event.key !== 'Escape' || !this.menuMore || this.menu) return;

		event.preventDefault();
		event.stopPropagation();
		this.menuMore = false;
		this.focusSheet = false;
		this.returnMore = true;
		this.updateTemplate();
	}

	toggle(name: string) {
		this.dispatchEvent(new CustomEvent('menu', { detail: { name }, bubbles: true }));
	}

	panelToggle(panel: string, label: string) {
		const shown = this.shown || {};
		const on = !!shown[panel];
		const empty = !!shown[`${panel}-empty`];
		const title = empty ? `Move a panel item to the ${panel} first` : on ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`;
		return html`<span class="hold" @pointerenter=${(event: PointerEvent) => showTip(event.currentTarget as HTMLElement, title)} @pointerleave=${() => hideTip()}>
			<button type="button" class="toggle" data-panel=${panel} aria-pressed=${on ? 'true' : 'false'} ?disabled=${empty} @click=${() => this.act({ action: 'panels', panel, keep: '1' })}>${label}${on ? eyeOpen : eyeShut}</button>
		</span>`;
	}

	tipRecent(event: PointerEvent, item: { name: string; detail?: string }) {
		const button = event.currentTarget as HTMLElement;
		const name = button.querySelector('.name') as HTMLElement | null;
		const meta = button.querySelector('.meta') as HTMLElement | null;
		const clipped = (!!name && name.scrollWidth > name.clientWidth + 1) || (!!meta && meta.scrollWidth > meta.clientWidth + 1);
		if (!clipped) return;
		showTip(button, item.detail ? `${item.name} — ${item.detail}` : item.name);
	}

	dropRecent(event: Event, id: string) {
		event.preventDefault();
		event.stopPropagation();
		hideTip();
		this.act({ action: 'forget-recent', id, keep: '1' });
	}

	act(detail: Record<string, string>) {
		if (!detail.keep && this.menuMore) {
			this.menuMore = false;
			this.updateTemplate();
		}
		this.dispatchEvent(new CustomEvent('action', { detail, bubbles: true }));
	}
}

/** The down arrow that opens the menus which did not fit. */
function menuChevron() {
	return svg`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>`;
}

function clipName(name: string) {
	const limit = 24;
	if (name.length <= limit) return name;
	return name.slice(0, limit).trimEnd() + '...';
}

function trashGlyph() {
	return svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>`;
}

function placeGlyph(place?: string) {
	if (place === 'cloud') return svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>`;
	if (place === 'disk') return svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><path d="M22 12H2"/><path d="M6 16h.01"/><path d="M10 16h.01"/></svg>`;
	if (place === 'drive') return svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4h8l5 8-5 8H8L3 12z"/><path d="M8 4 12 12 8 20"/><path d="M16 4 12 12l4 8"/></svg>`;
	return svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M9 15h6"/><path d="M12 12v6"/></svg>`;
}

if (!customElements.get('cad-menu-bar')) customElements.define('cad-menu-bar', CadMenuBar);
