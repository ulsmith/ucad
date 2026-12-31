import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { driveConfigured } from '@/service/drive';
import { apiConfigured } from '@/service/mode';
import { hideTip } from '@/library/tip';
import type { CadDocument } from '@/types/document';
import '@/component/common/context-menu';
import './menu-bar';
import './document-tabs';
import './status-bar';
import './docks';
import '@/component/view/toolbar';
import '@/component/view/workspace';

type CadPage = HTMLElement & {
	document: CadDocument | null;
	menu: string;
	measuring: boolean;
	showPivot: boolean;
	sketching: boolean;
	tool: string;
	constraint: string;
	toolOrder: string[];
	toolUsage: Record<string, number>;
	toolFrequent: boolean;
	status: string;
	error: string;
	live: string;
	measureText: string;
	working: boolean;
	workingLabel: string;
	log: string[];
	commsOpen: boolean;
	compoundPick: string;
	hiddenPanels: string[];
	leftWidth: number;
	rightWidth: number;
	floatChrome: boolean;
	glassChrome: number;
	blurChrome: number;
	fadeChrome: number;
	barPark: string;
	loadingTabs: string[];
	failedTabs: string[];
	drawer: string;
	recentEntries: () => unknown;
	panelsShown: () => Record<string, boolean>;
	panelsOn: (side: 'left' | 'right') => string[];
	isAssembly: () => boolean;
	documentTabs: () => unknown;
	displayLimited: () => boolean;
	panelRail: (side: 'left' | 'right') => unknown;
	dockHost: (side: 'left' | 'right', over?: boolean) => unknown;
	guideRing: () => string;
	modeLabel: () => string;
	howGuide: () => unknown;
	compoundCount: () => number;
	onMenu: (event: CustomEvent) => void;
	onAction: (event: CustomEvent) => void;
	openTab: (id: string) => void;
	closeTab: (id: string) => void;
	closeOtherTabs: (id: string) => void;
	closeAllTabs: () => void;
	renameFile: (name: string, id: string) => void;
	orderTabs: (ids: string[]) => void;
	arrangeTools: (order: string[]) => void;
	toggleSketch: () => void;
	toggleMeasure: () => void;
	setTool: (tool: string) => void;
	addConstraint: (type: string) => void;
	runCommand: (command: string) => void;
	showHandle: (event: PointerEvent, text: string) => void;
	hideHandle: (event: PointerEvent) => void;
	grabHandle: (handle: HTMLElement) => void;
	resizeDock: (event: PointerEvent, side: 'left' | 'right') => void;
	openHow: () => void;
	combine: (command: string) => void;
	endMode: () => void;
	placeDrawer: () => void;
	bindDrawerClose: () => void;
	bindCanvasFade: () => void;
	watchDisplay: () => void;
};

/**
 * @template @component CadTemplateWorkspace
 *
 * The CAD scaffold: menus, tabs, toolbar, docks, and the status bar. The page runs in the middle.
 */
class CadTemplateWorkspace extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadTemplateWorkspace');
		this.page = null;
		this.tabMenu = null;
	}

	static get observedProperties() {
		return ['page'];
	}

	static template(this: CadTemplateWorkspace) {
		const page = this.page as CadPage | null;
		const document = page?.document || null;
		const tabMenu = this.tabMenu as { id: string; x: number; y: number } | null;
		const tabCount = page?.documentTabs ? (page.documentTabs() as unknown[]).length : 0;
		const left = page?.panelsOn('left') || [];
		const right = page?.panelsOn('right') || [];
		const messages = !(page?.hiddenPanels || []).includes('messages');
		const narrow = !!page?.displayLimited();
		const floating = !!page && page.floatChrome !== false && !narrow;
		const park = floating && (page?.barPark === 'left' || page?.barPark === 'right' || page?.barPark === 'bottom') ? page.barPark : 'top';
		const glass = Math.round(Math.min(100, Math.max(40, Number(page?.glassChrome) || 80)));
		const blur = Math.round(Math.min(24, Math.max(0, Number.isFinite(Number(page?.blurChrome)) ? Number(page?.blurChrome) : 14)));
		const fade = Math.round(Math.min(100, Math.max(40, Number.isFinite(Number(page?.fadeChrome)) ? Number(page?.fadeChrome) : 42)));
		const tab = 28;
		const keep = tab + 48;
		const leftWidth = Number(page?.leftWidth) || 240;
		const rightWidth = Number(page?.rightWidth) || 280;
		const columns = floating
			? 'minmax(0, 1fr)'
			: narrow
				? '0px minmax(0, 1fr) 0px'
				: `${left.length ? `${leftWidth}px` : '0px'} minmax(0, 1fr) ${right.length ? `${rightWidth}px` : '0px'}`;
		const rows = floating
			? 'auto auto minmax(0, 1fr)'
			: `auto auto auto minmax(0, 1fr) ${messages ? (page?.commsOpen ? '168px' : 'auto') : '0px'}`;
		const canvasRow = floating ? 3 : 4;
		const statusRow = floating ? 3 : 5;
		const canvasColumn = floating ? 1 : 2;
		const statusInsetLeft = left.length ? leftWidth + 16 : 8;
		const statusInsetRight = right.length ? rightWidth + 16 : 8;
		const dockInsetLeft = floating && park === 'left' ? 'calc(var(--bar-width, 56px) + 16px)' : floating ? '8px' : '0px';
		const dockInsetRight = floating && park === 'right' ? 'calc(var(--bar-width, 56px) + 16px)' : floating ? '8px' : '0px';
		const statusLeft = floating ? `calc(${statusInsetLeft}px + ${park === 'left' ? 'calc(var(--bar-width, 56px) + 8px)' : '0px'})` : '0px';
		const statusRight = floating ? `calc(${statusInsetRight}px + ${park === 'right' ? 'calc(var(--bar-width, 56px) + 8px)' : '0px'})` : '0px';
		const statusBottom = floating && park === 'bottom' ? 'calc(var(--bar-height, 48px) + 16px)' : '8px';
		return html`
			<style>
				:host {
					display: grid;
					position: relative;
					height: 100%;
					min-height: 0;
					min-width: 0;
					overflow: hidden;
					grid-template-columns: ${columns};
					grid-template-rows: ${rows};
					background: var(--cad-page);
					color: var(--cad-text);
					--cad-panel-glass: color-mix(in srgb, var(--cad-panel) ${glass}%, transparent);
					--cad-panel-blur: ${blur > 0 ? `blur(${blur}px)` : 'none'};
					--cad-panel-fade: ${fade / 100};
					--dock-inset-left: ${dockInsetLeft};
					--dock-inset-right: ${dockInsetRight};
				}
				cad-menu-bar { grid-column: 1 / -1; grid-row: 1; position: relative; z-index: 8; min-width: 0; }
				cad-document-tabs { grid-column: 1 / -1; grid-row: 2; position: relative; z-index: 7; min-width: 0; }
				cad-document-tabs.float { margin: 8px 8px 0; }
				cad-context-menu { position: absolute; left: 0; top: 0; width: 0; height: 0; overflow: visible; z-index: 20; }
				cad-toolbar { grid-column: 1 / -1; grid-row: 3; position: relative; z-index: 7; min-width: 0; }
				cad-toolbar.float { grid-column: 1; grid-row: 3; align-self: start; justify-self: stretch; margin: 8px 8px 0; }
				cad-toolbar.float.park-left { position: absolute; grid-column: auto; grid-row: auto; align-self: stretch; left: 8px; top: calc(var(--dock-top, 48px) + 8px); bottom: 8px; margin: 0; width: max-content; height: auto; }
				cad-toolbar.float.park-right { position: absolute; grid-column: auto; grid-row: auto; align-self: stretch; right: 8px; left: auto; top: calc(var(--dock-top, 48px) + 8px); bottom: 8px; margin: 0; width: max-content; height: auto; }
				cad-toolbar.float.park-bottom { position: absolute; grid-column: auto; grid-row: auto; align-self: end; left: 8px; right: 8px; bottom: 8px; margin: 0; height: auto; }
				cad-status-bar { grid-column: ${floating ? '1' : '2'}; grid-row: ${statusRow}; min-height: 0; }
				cad-status-bar.float { position: absolute; z-index: 6; left: ${statusLeft}; right: ${statusRight}; bottom: ${statusBottom}; grid-column: auto; grid-row: auto; }
				cad-status-bar.hidden { display: none; }
				cad-docks { grid-row: 4 / 6; min-height: 0; min-width: 0; }
				cad-docks[side='left'] { grid-column: 1; }
				cad-docks[side='right'] { grid-column: 3; }
				cad-docks.over, cad-docks.float { grid-row: auto; grid-column: auto; width: min(var(--dock-width), calc(100% - ${keep}px)); }
				.rail { position: absolute; z-index: 6; top: calc(var(--dock-top, 0px) + (100% - var(--dock-top, 0px) - var(--dock-bottom, 0px)) / 2); transform: translateY(-50%); box-sizing: border-box; width: ${tab}px; height: 40px; padding: 0; display: grid; place-items: center; border: 1px solid var(--cad-border); background: var(--cad-panel); color: var(--cad-text); cursor: pointer; transition: left 160ms ease, right 160ms ease; }
				.rail.left { left: 0; border-left: 0; border-radius: 0 10px 10px 0; box-shadow: 2px 0 10px var(--cad-overlay); }
				.rail.right { right: 0; border-right: 0; border-radius: 10px 0 0 10px; box-shadow: -2px 0 10px var(--cad-overlay); }
				.rail.left[aria-expanded='true'] { left: min(${leftWidth}px, calc(100% - ${keep}px)); }
				.rail.right[aria-expanded='true'] { right: min(${rightWidth}px, calc(100% - ${keep}px)); }
				.rail:hover, .rail[aria-expanded='true'] { background: var(--cad-hover); }
				.rail:focus-visible { outline: 2px solid var(--cad-accent); outline-offset: 2px; }
				.rail svg { display: block; width: 20px; height: 20px; transform: translateY(1px); fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
				@media (prefers-reduced-motion: reduce) {
					.rail { transition: none; }
				}
				.grip { grid-row: 4 / 6; grid-column: 2; width: 7px; z-index: 2; cursor: default; touch-action: none; background: transparent; transition: background-color 0s; }
				.grip.left { justify-self: start; margin-left: -4px; }
				.grip.right { justify-self: end; margin-right: -4px; }
				.grip.float { position: absolute; grid-row: auto; grid-column: auto; top: calc(var(--dock-top, 0px) + 8px); bottom: calc(var(--dock-bottom, 0px) + 8px); z-index: 6; }
				.grip.float.left { left: calc(var(--dock-inset-left, 8px) + ${leftWidth}px); margin-left: -4px; }
				.grip.float.right { right: calc(var(--dock-inset-right, 8px) + ${rightWidth}px); margin-right: -4px; }
				.grip:hover { background: var(--cad-grip); transition-delay: 0.1s; }
				.grip.on { background: var(--cad-grip); cursor: col-resize; transition-delay: 0s; }
				cad-workspace { grid-column: ${canvasColumn}; grid-row: ${floating ? '2 / 4' : canvasRow}; min-width: 0; min-height: 0; }
			</style>
			${page ? html`
				<cad-menu-bar .menu=${page.menu} .recent=${page.recentEntries()} .cloudReady=${apiConfigured()} .driveReady=${driveConfigured()} .measuring=${page.measuring} .showPivot=${!!page.showPivot} .sketching=${!!page.sketching} .assembly=${page.isAssembly()} .openPart=${!!document && !page.isAssembly()} .shown=${page.panelsShown()} @menu=${(event: CustomEvent) => page.onMenu(event)} @action=${(event: CustomEvent) => page.onAction(event)}></cad-menu-bar>
				<cad-document-tabs class=${floating ? 'float' : ''} .tabs=${page.documentTabs()} .active=${document?.id || ''} @pick=${(event: CustomEvent) => page.openTab(event.detail.id)} @close=${(event: CustomEvent) => page.closeTab(event.detail.id)} @tab-menu=${(event: CustomEvent) => this.openTabMenu(event)} @title=${(event: CustomEvent) => page.renameFile(event.detail.name, event.detail.id)} @order=${(event: CustomEvent) => page.orderTabs(event.detail.ids || [])}></cad-document-tabs>
				<cad-context-menu .open=${!!tabMenu} .x=${tabMenu?.x || 0} .y=${tabMenu?.y || 0} .items=${[{ id: 'close', label: 'Close' }, { id: 'close-others', label: 'Close others', disabled: tabCount < 2 }, { id: 'close-all', label: 'Close all' }]} @pick=${(event: CustomEvent) => this.pickTabMenu(String(event.detail.id || ''))} @close=${() => this.shutTabMenu()}></cad-context-menu>
				<cad-toolbar class=${floating ? `float park-${park}` : ''} .tool=${page.tool} .sketching=${!!page.sketching} .measuring=${!!page.measuring} .assembly=${page.isAssembly()} .constraint=${page.constraint || ''} .order=${page.toolOrder || []} .usage=${page.toolUsage || {}} .frequent=${!!page.toolFrequent} .guide=${page.guideRing()} @arrange=${(event: CustomEvent) => page.arrangeTools(event.detail.order)} @sketch=${() => page.toggleSketch()} @measure=${() => page.toggleMeasure()} @tool=${(event: CustomEvent) => page.setTool(event.detail.tool)} @constraint=${(event: CustomEvent) => page.addConstraint(String(event.detail.type || ''))} @command=${(event: CustomEvent) => page.runCommand(event.detail.command)}></cad-toolbar>
				${narrow && left.length ? page.panelRail('left') : ''}
				${narrow ? (page.drawer === 'left' ? page.dockHost('left', true) : '') : page.dockHost('left')}
			` : ''}
			<cad-workspace></cad-workspace>
			${page ? html`
				${narrow && right.length ? page.panelRail('right') : ''}
				${narrow ? (page.drawer === 'right' ? page.dockHost('right', true) : '') : page.dockHost('right')}
				${left.length && !narrow ? html`<div class=${floating ? 'grip left float' : 'grip left'} role="separator" aria-orientation="vertical" aria-label="Resize the left panel" @pointerenter=${(event: PointerEvent) => page.showHandle(event, 'Drag to resize the left panel')} @pointerleave=${(event: PointerEvent) => page.hideHandle(event)} @pointerdown=${(event: PointerEvent) => { page.grabHandle(event.currentTarget as HTMLElement); hideTip(); page.resizeDock(event, 'left'); }}></div>` : ''}
				${right.length && !narrow ? html`<div class=${floating ? 'grip right float' : 'grip right'} role="separator" aria-orientation="vertical" aria-label="Resize the right panel" @pointerenter=${(event: PointerEvent) => page.showHandle(event, 'Drag to resize the right panel')} @pointerleave=${(event: PointerEvent) => page.hideHandle(event)} @pointerdown=${(event: PointerEvent) => { page.grabHandle(event.currentTarget as HTMLElement); hideTip(); page.resizeDock(event, 'right'); }}></div>` : ''}
				<cad-status-bar class=${`${floating ? 'float' : ''}${messages ? '' : ' hidden'}`.trim()} .status=${page.status} .error=${page.error || ''} .live=${page.live || ''} .measureText=${page.measureText || ''} .mode=${page.modeLabel()} .working=${!!page.working} .workingLabel=${page.workingLabel || ''} .log=${page.log || []} .open=${!!page.commsOpen} .how=${page.howGuide() ? 'How' : ''} .next=${page.compoundPick ? 'Continue' : ''} .nextOff=${!!page.compoundPick && page.compoundCount() < 2} @how=${() => page.openHow()} @next=${() => { if (page.compoundPick) page.combine(page.compoundPick); }} @end=${() => page.endMode()} @toggle=${() => { page.commsOpen = !page.commsOpen; }}></cad-status-bar>
			` : ''}
		`;
	}

	propertyChanged() {
		this.updateTemplate();
	}

	/** Place the overlay docks after the scaffold has drawn. */
	templateUpdated() {
		const page = this.shadowRoot?.querySelector('cad-workspace') as CadPage | null;
		if (page && page !== this.page) {
			this.page = page;
			this.updateTemplate();
			return;
		}
		page?.placeDrawer();
		requestAnimationFrame(() => (this.page as CadPage | null)?.placeDrawer());
		page?.bindDrawerClose();
		page?.bindCanvasFade();
	}

	/** Watch the scaffold size so the page can fold the docks. */
	connected() {
		this.displayObserver = new ResizeObserver(() => (this.page as CadPage | null)?.watchDisplay());
		this.displayObserver.observe(this);
	}

	/** Stop watching the scaffold size. */
	disconnected() {
		this.displayObserver?.disconnect();
		this.displayObserver = null;
	}

	/** Show the tab menu at the pointer. */
	openTabMenu(event: CustomEvent) {
		this.tabMenu = { id: String(event.detail.id || ''), x: Number(event.detail.x) || 0, y: Number(event.detail.y) || 0 };
		this.updateTemplate();
	}

	/** Hide the tab menu. */
	shutTabMenu() {
		this.tabMenu = null;
		this.updateTemplate();
	}

	/** Close this tab, the other tabs, or every tab. */
	pickTabMenu(id: string) {
		const page = this.page as CadPage | null;
		const tabId = this.tabMenu?.id || '';
		this.shutTabMenu();

		if (!page) return;

		if (id === 'close' && tabId) page.closeTab(tabId);
		else if (id === 'close-others' && tabId) page.closeOtherTabs(tabId);
		else if (id === 'close-all') page.closeAllTabs();
	}
}

if (!customElements.get('cad-template-workspace')) customElements.define('cad-template-workspace', CadTemplateWorkspace);
