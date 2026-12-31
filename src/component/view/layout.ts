import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { api } from '@/service/Api';
import { rememberHome } from '@/service/mode';
import { describeMeasure, roundMeasure } from '@/kernel/measure';
import { applyProjection } from '@/service/projection';
import { applyTheme } from '@/library/theme';
import { hideTip, showTip } from '@/library/tip';
import { CadDocument } from '@/types/document';
import { guideForNote, guideList, guidePart } from '@/help/catalog';
import { nextStep } from '@/library/guideSearch';
import { dockItems, viewFloor, dockWidth, PANEL_MIN, clampPanelHeight, panelFills, openPanelLimit, paintPanel, handleCursor, writeLayout, toolbarIds, tidyToolOrder, writeToolbar, panelIcons } from './workspace-lib';

/**
 * @view @component CadViewLayout
 *
 * Panels, docks, guides, and appearance.
 */
export class CadLayout extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewLayout');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	togglePanel(panel: string) {
		const hidden = new Set<string>(this.page.hiddenPanels || []);
		const shown = this.page.panelsShown();
		if (panel === 'left' || panel === 'right') {
			if (shown[panel]) hidden.add(panel);
			else {
				hidden.delete(panel);
				const list = panel === 'left' ? this.page.leftPanels : this.page.rightPanels;
				if (!list.some((id: string) => !hidden.has(id))) for (const id of list) hidden.delete(id);
			}
		} else if (panel === 'messages') {
			if (shown.messages) {
				hidden.add('messages');
				this.page.commsOpen = false;
			} else hidden.delete('messages');
		} else if (dockItems.includes(panel)) {
			if (!(this.page.leftPanels || []).includes(panel) && !(this.page.rightPanels || []).includes(panel)) this.page.rightPanels = [...(this.page.rightPanels || []), panel];
			if (shown[panel]) hidden.add(panel);
			else {
				hidden.delete(panel);
				hidden.delete(this.page.leftPanels.includes(panel) ? 'left' : 'right');
			}
		}
		this.page.hiddenPanels = [...hidden];
		this.page.saveLayout();
		if (!this.page.panelOpen('help')) this.page.tour = 'stopped';
		if (panel === 'section') {
			if (this.page.panelOpen('section')) this.page.armSection();
			else this.page.status = this.page.kernelNote();
		}
	}

	panelOpen(id: string): boolean {
		return !!this.page.panelsShown()[id];
	}

	panelsShown(): Record<string, boolean> {
		const hidden = new Set<string>(this.page.hiddenPanels || []);
		const left = this.page.panelsOn('left').length > 0;
		const right = this.page.panelsOn('right').length > 0;
		const placed = (id: string) => {
			const side = (this.page.leftPanels || []).includes(id) ? 'left' : (this.page.rightPanels || []).includes(id) ? 'right' : '';
			return !!side && !hidden.has(id) && !hidden.has(side);
		};
		return {
			left,
			right,
			messages: !hidden.has('messages'),
			parts: placed('parts'),
			orientation: placed('orientation'),
			properties: placed('properties'),
			section: placed('section'),
			help: placed('help'),
			'left-empty': !this.page.leftPanels.length,
			'right-empty': !this.page.rightPanels.length,
		};
	}

	panelsOn(side: 'left' | 'right'): string[] {
		const hidden = new Set<string>(this.page.hiddenPanels || []);
		if (hidden.has(side)) return [];
		const list: string[] = side === 'left' ? this.page.leftPanels || [] : this.page.rightPanels || [];
		return list.filter((id) => !hidden.has(id));
	}

	movePanel(panel: string, where: 'up' | 'down' | 'other') {
		const left = [...(this.page.leftPanels || [])];
		const right = [...(this.page.rightPanels || [])];
		const from = left.includes(panel) ? left : right.includes(panel) ? right : null;
		if (!from) return;
		if (where === 'other') {
			const dest = from === left ? right : left;
			from.splice(from.indexOf(panel), 1);
			dest.push(panel);
			const hidden = new Set<string>(this.page.hiddenPanels || []);
			hidden.delete(dest === left ? 'left' : 'right');
			this.page.hiddenPanels = [...hidden];
		} else {
			const side = from === left ? 'left' : 'right';
			const visible = this.page.panelsOn(side);
			const neighbour = visible[visible.indexOf(panel) + (where === 'up' ? -1 : 1)];
			if (!neighbour) return;
			const a = from.indexOf(panel);
			const b = from.indexOf(neighbour);
			from[a] = neighbour;
			from[b] = panel;
		}
		this.page.leftPanels = left;
		this.page.rightPanels = right;
		this.page.saveLayout();
	}

	showHandle(event: PointerEvent, text: string) {
		const handle = event.currentTarget as HTMLElement;
		this.page.armHandle(handle);
		showTip(handle, text);
	}

	hideHandle(event: PointerEvent) {
		this.page.disarmHandle(event.currentTarget as HTMLElement);
		hideTip();
	}

	armHandle(handle: HTMLElement) {
		this.page.disarmHandle(handle, true);
		const cursor = handleCursor(handle);
		const timer = window.setTimeout(() => {
			delete handle.dataset.wait;
			handle.style.cursor = cursor;
		}, 100);
		handle.dataset.wait = String(timer);
	}

	disarmHandle(handle: HTMLElement, keepCursor = false) {
		window.clearTimeout(Number(handle.dataset.wait) || 0);
		delete handle.dataset.wait;
		if (!keepCursor && !handle.classList.contains('on')) handle.style.cursor = '';
	}

	grabHandle(handle: HTMLElement) {
		window.clearTimeout(Number(handle.dataset.wait) || 0);
		delete handle.dataset.wait;
		handle.style.cursor = handleCursor(handle);
	}

	settleHandle(handle: HTMLElement) {
		handle.style.cursor = handle.matches(':hover') ? handleCursor(handle) : '';
	}

	resizeDock(event: PointerEvent, side: 'left' | 'right') {
		if (event.button !== 0) return;
		event.preventDefault();
		const grip = event.currentTarget as HTMLElement;
		grip.classList.add('on');
		const startX = event.clientX;
		const start = side === 'left' ? this.page.leftWidth : this.page.rightWidth;
		const move = (next: PointerEvent) => {
			const delta = next.clientX - startX;
			const width = dockWidth(side === 'left' ? start + delta : start - delta, side);
			if (side === 'left') this.page.leftWidth = width;
			else this.page.rightWidth = width;
		};
		const end = () => {
			grip.classList.remove('on');
			grip.removeEventListener('pointermove', move);
			grip.removeEventListener('pointerup', end);
			grip.removeEventListener('pointercancel', end);
			this.page.settleHandle(grip);
			this.page.saveLayout();
		};
		grip.addEventListener('pointermove', move);
		grip.addEventListener('pointerup', end);
		grip.addEventListener('pointercancel', end);
		try { grip.setPointerCapture(event.pointerId); } catch { /* listeners stay on the grip */ }
	}

	resizePanel(event: PointerEvent, id: string) {
		if (event.button !== 0) return;
		const grip = event.currentTarget as HTMLElement;
		const panel = grip.previousElementSibling as HTMLElement | null;
		const dock = grip.parentElement as HTMLElement | null;
		if (!panel || !dock || !panel.classList.contains('panel')) return;
		event.preventDefault();
		const heights = { ...(this.page.panelHeights || {}) };
		const panels = [...dock.querySelectorAll(':scope > .panel')] as HTMLElement[];
		const visible = panels.map((item) => item.dataset.panel || '').filter(Boolean);
		const start = panel.offsetHeight;
		if (start < 1) return;
		const below = grip.nextElementSibling?.classList.contains('panel') ? grip.nextElementSibling as HTMLElement : null;
		const belowId = below?.dataset.panel || '';
		const fills = visible.some((item) => item !== id && panelFills(item, visible, heights));
		const pair = !fills && !!below && !!belowId;
		const belowStart = pair && below ? below.offsetHeight : 0;
		const room = pair ? start + belowStart - PANEL_MIN : openPanelLimit(dock, panel, visible, heights);
		const ceiling = Math.max(start, PANEL_MIN, room);
		grip.classList.add('on');
		const startY = event.clientY;
		let current = start;
		let painted = false;
		const move = (next: PointerEvent) => {
			const height = Math.round(Math.min(Math.max(start + next.clientY - startY, PANEL_MIN), ceiling));
			if (height === current) return;
			current = height;
			painted = true;
			paintPanel(panel, height);
			if (pair && below) paintPanel(below, start + belowStart - height);
		};
		const end = () => {
			grip.classList.remove('on');
			grip.removeEventListener('pointermove', move);
			grip.removeEventListener('pointerup', end);
			grip.removeEventListener('pointercancel', end);
			this.page.settleHandle(grip);
			if (!painted || current === start) {
				if (painted) this.page.updateTemplate();
				return;
			}
			const next = { ...heights, [id]: clampPanelHeight(current) };
			if (pair && belowId) next[belowId] = clampPanelHeight(start + belowStart - current);
			this.page.panelHeights = next;
			this.page.saveLayout();
		};
		grip.addEventListener('pointermove', move);
		grip.addEventListener('pointerup', end);
		grip.addEventListener('pointercancel', end);
		try { grip.setPointerCapture(event.pointerId); } catch { /* listeners stay on the grip */ }
	}

	resetPanelHeight(id: string) {
		const heights = { ...(this.page.panelHeights || {}) };
		if (!heights[id]) return;
		delete heights[id];
		this.page.panelHeights = heights;
		this.page.saveLayout();
	}

	saveLayout() {
		const glass = Number(this.page.glassChrome);
		const blur = Number(this.page.blurChrome);
		const fade = Number(this.page.fadeChrome);
		writeLayout({
			left: this.page.leftPanels,
			right: this.page.rightPanels,
			hidden: this.page.hiddenPanels,
			leftWidth: this.page.leftWidth,
			rightWidth: this.page.rightWidth,
			heights: this.page.panelHeights || {},
			float: this.page.floatChrome !== false,
			glass: Number.isFinite(glass) ? Math.round(Math.min(100, Math.max(40, glass))) : 80,
			blur: Number.isFinite(blur) ? Math.round(Math.min(24, Math.max(0, blur))) : 14,
			fade: Number.isFinite(fade) ? Math.round(Math.min(100, Math.max(40, fade))) : 42,
			bar: this.page.barPark === 'left' || this.page.barPark === 'right' || this.page.barPark === 'bottom' ? this.page.barPark : 'top',
		});
	}

	arrangeTools(order: string[]) {
		this.page.toolOrder = tidyToolOrder(order);
		this.page.saveToolbar();
	}

	noteUse(id: string) {
		if (!toolbarIds.has(id)) return;
		const usage = { ...(this.page.toolUsage || {}) };
		usage[id] = (Number(usage[id]) || 0) + 1;
		this.page.toolUsage = usage;
		this.page.saveToolbar();
	}

	saveToolbar() {
		writeToolbar({ order: tidyToolOrder(this.page.toolOrder), usage: this.page.toolUsage || {}, frequent: !!this.page.toolFrequent });
	}

	pickCompass(detail: { x?: number; y?: number }) {
		const viewport = this.page.shadowRoot?.querySelector('cad-viewport') as { faceAt?: (x: number, y: number) => string; showFace?: (face: string) => void } | null;
		const face = viewport?.faceAt?.(Number(detail?.x), Number(detail?.y));
		if (face) viewport?.showFace?.(face);
	}

	turnFromPanel(detail: { event?: Event; direction?: string }) {
		const viewport = this.page.shadowRoot?.querySelector('cad-viewport') as { holdTurn?: (event: Event, direction: string) => void } | null;
		if (detail?.event && detail.direction) viewport?.holdTurn?.(detail.event, detail.direction);
	}

	nudgeFromPanel(detail: { event?: Event; direction?: string }) {
		const viewport = this.page.shadowRoot?.querySelector('cad-viewport') as { holdNudge?: (event: Event, direction: string) => void } | null;
		if (detail?.event && detail.direction) viewport?.holdNudge?.(detail.event, detail.direction);
	}

	centerFromPanel() {
		const viewport = this.page.shadowRoot?.querySelector('cad-viewport') as { centerView?: () => void } | null;
		viewport?.centerView?.();
	}

	dockHost(side: 'left' | 'right', over = false) {
		const panels = this.page.panelsOn(side);
		if (!panels.length) return '';
		const width = side === 'left' ? this.page.leftWidth : this.page.rightWidth;
		const floating = this.page.floatChrome !== false && !over && !this.page.displayLimited();
		return html`<cad-docks .side=${side} .panels=${panels} .heights=${this.page.panelHeights || {}} .width=${width} .over=${over} .float=${floating} .parallel=${!!this.page.parallel} @move=${(event: CustomEvent) => this.page.movePanel(String(event.detail.id || ''), event.detail.where)} @hide=${(event: CustomEvent) => this.page.togglePanel(String(event.detail.id || ''))} @heights=${(event: CustomEvent) => { this.page.panelHeights = event.detail.heights || {}; this.page.saveLayout(); }}>${panels.map((id) => this.page.panelBody(id))}</cad-docks>`;
	}

	panelRail(side: 'left' | 'right') {
		const open = this.page.drawer === side;
		const label = open ? `Hide the ${side} panel` : `Show the ${side} panel`;
		const point = side === 'left' ? (open ? 'left' : 'right') : (open ? 'right' : 'left');
		return html`<button type="button" class=${`rail ${side}`} aria-expanded=${open ? 'true' : 'false'} aria-controls=${`dock-${side}`} aria-label=${label} @click=${() => this.page.toggleDrawer(side)}><span aria-hidden="true">${panelIcons[point]}</span></button>`;
	}

	toggleDrawer(side: 'left' | 'right') {
		this.page.drawer = this.page.drawer === side ? '' : side;
	}

	bindDrawerClose() {
		const view = this.page.shadowRoot?.querySelector('cad-viewport');

		if (!view || view === this.page.drawerView) return;

		this.page.drawerView = view;
		view.addEventListener('pointerdown', () => {
			if (this.page.drawer) this.page.drawer = '';
		}, true);
	}

	/** Fade floating docks, tabs, the toolbar, and the status bar while the pointer is on the canvas. */
	bindCanvasFade() {
		const view = this.page.shadowRoot?.querySelector('cad-viewport');

		if (!view || view === this.page.fadeView) return;

		this.page.fadeView = view;
		view.addEventListener('pointerenter', () => this.fadeDocks(true));
		view.addEventListener('pointerleave', () => this.fadeDocks(false));
	}

	/** Dim or restore the floating docks, tabs, toolbar, and status bar. Hover and focus still bring them back. */
	fadeDocks(on: boolean) {
		const root = this.page.getRootNode();
		const chrome = root instanceof ShadowRoot ? root : this.page.shadowRoot;
		const floating = this.page.floatChrome !== false && !this.page.displayLimited();
		const fade = Number(this.page.fadeChrome);
		const amount = Number.isFinite(fade) ? Math.round(Math.min(100, Math.max(40, fade))) : 42;
		chrome?.querySelectorAll('cad-docks.float, cad-document-tabs.float, cad-toolbar.float, cad-status-bar.float').forEach((panel) => panel.classList.toggle('dim', !!on && floating && amount < 100));
	}

	placeDrawer() {
		const root = this.page.getRootNode();
		const chrome = root instanceof ShadowRoot ? root : this.page.shadowRoot;
		const frame = root instanceof ShadowRoot ? root.host as HTMLElement : this.page;
		const host = frame.getBoundingClientRect();
		const toolbar = chrome?.querySelector('cad-toolbar') as HTMLElement | null;
		const bars = toolbar?.getBoundingClientRect();
		const tabs = chrome?.querySelector('cad-document-tabs')?.getBoundingClientRect();
		const status = chrome?.querySelector('cad-status-bar') as HTMLElement | null;
		const floating = this.page.floatChrome !== false && !this.page.displayLimited();
		const park = floating && (this.page.barPark === 'left' || this.page.barPark === 'right' || this.page.barPark === 'bottom') ? this.page.barPark : 'top';
		const top = park === 'top'
			? (bars ? Math.max(0, Math.round(bars.bottom - host.top)) : 0)
			: (tabs ? Math.max(0, Math.round(tabs.bottom - host.top)) : 0);
		const statusShown = !!(status && getComputedStyle(status).display !== 'none');
		const statusH = !floating && statusShown ? status.offsetHeight : 0;
		const dockBottom = floating && park === 'bottom' && bars ? Math.max(0, Math.round(host.bottom - bars.top)) : statusH;
		frame.style.setProperty('--dock-top', `${top}px`);
		frame.style.setProperty('--dock-bottom', `${dockBottom}px`);
		frame.style.setProperty('--status-h', `${statusShown ? status.offsetHeight : 0}px`);
		frame.style.setProperty('--bar-width', `${toolbar?.offsetWidth || 0}px`);
		frame.style.setProperty('--bar-height', `${toolbar?.offsetHeight || 0}px`);

		if (!floating) this.fadeDocks(false);
	}

	displayLimited(): boolean {
		const root = this.page.getRootNode();
		const frame = root instanceof ShadowRoot ? root.host as HTMLElement : this.page;
		const width = frame.clientWidth || this.page.clientWidth || 0;

		if (!width) return !!this.page.narrow;

		const left = this.page.panelsOn('left').length ? Number(this.page.leftWidth) || 0 : 0;
		const right = this.page.panelsOn('right').length ? Number(this.page.rightWidth) || 0 : 0;
		return width - left - right < viewFloor;
	}

	watchDisplay() {
		const narrow = this.page.displayLimited();

		if (narrow === !!this.page.narrow) {
			if (!narrow && this.page.drawer) this.page.drawer = '';

			return;
		}

		this.page.narrow = narrow;
		if (!narrow) this.page.drawer = '';
	}

	panelBody(id: string) {
		const document = this.page.document as CadDocument | null;
		if (id === 'parts') return html`<cad-tree slot="parts" .assembly=${this.page.isAssembly(document)} .sources=${this.page.sourceVersions()} .face=${this.page.face} .heldShow=${this.page.heldShow || []} .clip=${this.page.clip || ''} .edit=${this.page.editId || ''} .revealed=${this.page.revealed || []} .concealed=${this.page.concealed || []} .folded=${this.page.folded || []} @fold=${(event: CustomEvent) => this.page.foldPart(String(event.detail.id || ''))} @select=${(event: CustomEvent) => this.page.onTreeSelect(event.detail)} @sketchstart=${(event: CustomEvent) => this.page.beginSketch(String(event.detail.id || ''))} @compound=${(event: CustomEvent) => this.page.combine(event.detail.command)} @command=${(event: CustomEvent) => this.page.runCommand(event.detail.command)} @rename=${(event: CustomEvent) => this.page.renamePart(event.detail)} @copy=${(event: CustomEvent) => this.page.copyIds(this.page.chosenIds(String(event.detail.id || '')))} @savepart=${(event: CustomEvent) => { void this.page.saveAsPart(String(event.detail.id || '')); }} @paste=${(event: CustomEvent) => this.page.pastePart(event.detail.folder || '', event.detail.into || '')} @newbody=${() => this.page.newBody()} @insert=${() => this.page.beginInsert()} @newpart=${() => { void this.page.addAssemblyPart(); }} @exportstl=${(event: CustomEvent) => { void this.page.exportClicked(String(event.detail.kind || 'stl'), String(event.detail.scope || ''), String(event.detail.id || '')); }} @update=${(event: CustomEvent) => { void this.page.updateInstance(String(event.detail.id || '')); }} @fasten=${(event: CustomEvent) => this.page.fastenParts(String(event.detail.a || ''), String(event.detail.b || ''))} @unfasten=${(event: CustomEvent) => this.page.unfasten(String(event.detail.id || ''))} @open=${(event: CustomEvent) => this.page.openTab(this.page.liveSourceKey(String(event.detail.id || '')))} @file=${(event: CustomEvent) => this.page.filePart(event.detail)} @reveal=${(event: CustomEvent) => this.page.toggleReveal(event.detail.id)} @preview=${(event: CustomEvent) => this.page.previewPart(String(event.detail.id || ''))} @drag=${(event: CustomEvent) => this.page.beginMove(event.detail.id)} @remove=${(event: CustomEvent) => this.page.removeAsked(event.detail)} @order=${(event: CustomEvent) => { void this.page.orderPart(event.detail); }} @mute=${(event: CustomEvent) => { void this.page.mutePart(String(event.detail.id || '')); }} @rollback=${(event: CustomEvent) => { void this.page.rollPart(String(event.detail.id || '')); }} @shift=${(event: CustomEvent) => { void this.page.sendArrange({ type: 'shift', feature: event.detail.feature, into: event.detail.into }); }}></cad-tree>`;
		if (id === 'orientation') return html`<cad-orientation slot="orientation" .turning=${this.page.canTurn()} @compass=${(event: CustomEvent) => this.page.pickCompass(event.detail)} @turn=${(event: CustomEvent) => this.page.turnFromPanel(event.detail)} @nudge=${(event: CustomEvent) => this.page.nudgeFromPanel(event.detail)} @center=${() => this.page.centerFromPanel()}></cad-orientation>`;
		if (id === 'section') return html`<cad-section slot="section" .at=${this.page.sectionAt} .min=${this.page.sectionMin} .max=${this.page.sectionMax} .axis=${this.page.sectionAxis || 'z'} @section=${(event: CustomEvent) => this.page.setSection(event.detail)}></cad-section>`;
		if (id === 'help') return html`<cad-guides slot="help" .guideId=${this.page.guideId || ''} .page=${this.page.guidePage || 0} .step=${this.page.guideStep || 0} .tour=${this.page.tour || 'stopped'} @open=${(event: CustomEvent) => this.page.showGuide(String(event.detail.id || ''), Number(event.detail.page) || 0)} @back=${() => this.page.closeGuide()} @tour=${(event: CustomEvent) => this.page.setGuideTour(String(event.detail.tour || ''))} @turn=${(event: CustomEvent) => this.page.turnGuide(Number(event.detail.delta) || 0)} @part=${() => { void this.page.openGuidePart(); }}></cad-guides>`;
		return html`<cad-properties slot="properties" .locked=${this.page.partInspectLocked()} .showPivot=${!!this.page.showPivot} .live=${this.page.live || ''} .people=${this.page.people || []} .owner=${!!this.page.partOwner} @showpivot=${() => this.page.togglePivot()} @select=${(event: CustomEvent) => this.page.onTreeSelect(event.detail)} @hold=${(event: CustomEvent) => this.page.showHeld(event.detail)} @drop=${(event: CustomEvent) => this.page.dropConstraint(event.detail)} @parameter=${(event: CustomEvent) => this.page.changeParameter(event.detail.name, event.detail.value)} @shared=${(event: CustomEvent) => this.page.applyShared(event.detail.names, String(event.detail.value ?? ''), String(event.detail.label || ''), Number(event.detail.count) || 0)} @parameters=${(event: CustomEvent) => this.page.changeParameters(event.detail.names, event.detail.value, event.detail.label)} @grids=${(event: CustomEvent) => this.page.setBodyGrids(String(event.detail.id || ''), String(event.detail.plane || ''), !!event.detail.on)} @colour=${(event: CustomEvent) => this.page.setBodyColour(String(event.detail.id || ''), String(event.detail.colour || ''), String(event.detail.name || ''))} @edgepick=${(event: CustomEvent) => this.page.beginEdge(event.detail.kind, event.detail.feature || '')} @unedge=${(event: CustomEvent) => { void this.page.sendEdge({ type: 'unedge', feature: event.detail.feature, edge: event.detail.edge }); }} @edgemode=${(event: CustomEvent) => { void this.page.sendEdge({ type: 'edgemode', feature: event.detail.feature, edge: event.detail.edge, mode: event.detail.mode, ...(event.detail.flip === undefined ? {} : { flip: !!event.detail.flip }) }); }} @remove=${(event: CustomEvent) => this.page.removeAsked(event.detail)} @configurations=${(event: CustomEvent) => { void this.page.applyConfigurations(event.detail); }} @share=${(event: CustomEvent) => { void this.page.sharePart(String(event.detail.email || ''), !!event.detail.remove); }} @hinge=${(event: CustomEvent) => this.page.onHinge(event.detail)} @edgemarks=${(event: CustomEvent) => { this.page.edgeMarks = event.detail.ids || []; }}></cad-properties>`;
	}

	guideRing(): string {
		if (this.page.tour !== 'playing') return '';
		const guide = this.page.openGuide();
		const step = guide?.pages?.[Number(this.page.guidePage) || 0]?.steps?.[Number(this.page.guideStep) || 0];
		return step?.tool || '';
	}

	howGuide() {
		return guideForNote(guideList, String(this.page.error || '')) || guideForNote(guideList, String(this.page.status || ''));
	}

	openHow() {
		const guide = this.page.howGuide();
		if (guide) this.page.showGuide(guide.id, 0);
	}

	openGuide() {
		return guideList.find((guide) => guide.id === this.page.guideId) || null;
	}

	showGuide(id: string, page = 0) {
		const guide = guideList.find((item) => item.id === id);
		if (!guide) return;
		const hidden = new Set<string>(this.page.hiddenPanels || []);
		hidden.delete('help');
		hidden.delete((this.page.leftPanels || []).includes('help') ? 'left' : 'right');
		this.page.hiddenPanels = [...hidden];
		this.page.saveLayout();
		this.page.guideId = id;
		this.page.guidePage = Math.min(Math.max(0, page), guide.pages.length - 1);
		this.page.guideStep = 0;
		this.page.tour = 'stopped';
	}

	closeGuide() {
		this.page.guideId = '';
		this.page.guidePage = 0;
		this.page.guideStep = 0;
		this.page.tour = 'stopped';
	}

	setGuideTour(tour: string) {
		if (!this.page.openGuide()) return;
		if (tour === 'playing') {
			this.page.tour = 'playing';
			return;
		}
		if (tour === 'paused') {
			if (this.page.tour === 'playing') this.page.tour = 'paused';
			return;
		}
		this.page.guidePage = 0;
		this.page.guideStep = 0;
		this.page.tour = 'stopped';
	}

	turnGuide(delta: number) {
		const guide = this.page.openGuide();
		if (!guide || !delta) return;
		const page = Math.min(guide.pages.length - 1, Math.max(0, (Number(this.page.guidePage) || 0) + delta));
		this.page.guidePage = page;
		this.page.guideStep = 0;
	}

	advanceGuide(tool: string) {
		if (this.page.tour !== 'playing' || !tool) return;
		const guide = this.page.openGuide();
		if (!guide) return;
		const page = Number(this.page.guidePage) || 0;
		const step = Number(this.page.guideStep) || 0;
		const current = guide.pages[page]?.steps?.[step];
		if (!current?.tool || current.tool !== tool) return;
		const next = nextStep(guide, page, step);
		if (next.done) {
			this.page.tour = 'stopped';
			return;
		}
		this.page.guidePage = next.page;
		this.page.guideStep = next.step;
	}

	async openGuidePart() {
		const guide = this.page.openGuide();
		const source = guide ? guidePart(guide.id) : null;
		if (!guide || !source) return;
		try {
			const name = guide.title;
			const created = await api('/documents', { method: 'POST', body: { name, file: { cad: 1, name, document: { ...source, name } } } });
			rememberHome(created.id, this.page.user?.guest ? 'computer' : 'account');
			await this.page.refreshDocuments();
			this.page.adopt(created);
			this.page.status = `Opened ${created.name}.`;
		} catch (error) {
			this.page.error = (error as Error).message;
		}
	}

	showCursor(text: string) {
		const root = this.page.getRootNode();
		const chrome = root instanceof ShadowRoot ? root : this.page.shadowRoot;
		const bar = chrome?.querySelector('cad-status-bar') as { cursor?: string } | null;
		if (bar) bar.cursor = text;
	}

	toggleMeasure() {
		this.page.noteUse('measure');
		this.page.measuring = !this.page.measuring;
		this.page.measurePoints = [];
		this.page.measureText = '';
		this.page.live = '';
		if (this.page.measuring) {
			this.page.compoundPick = '';
			this.page.compoundAnchor = '';
			this.page.stopMove();
			this.page.tool = 'select';
			this.page.status = 'Click two points. Near an edge it snaps to that edge. A line close to vertical, horizontal, or a face locks to that. Anything else keeps the straight distance. Escape ends measuring.';
			return;
		}
		this.page.status = this.page.kernelNote();
	}

	addMeasure(point: { x: number; y: number; z: number; kind?: string; normal?: number[] }) {
		const held = [...(this.page.measurePoints || [])] as { x: number; y: number; z: number; kind?: string; normal?: number[] }[];
		const next = held.length >= 2 ? [point] : [...held, point];
		this.page.live = '';
		if (next.length < 2) {
			this.page.measurePoints = next;
			this.page.measureText = '';
			this.page.status = point.kind === 'face' ? 'Pick another face, or a point on an edge.' : 'Pick the second point.';
			return;
		}
		const reading = describeMeasure(next[0], next[1]);
		this.page.measurePoints = [reading.from, reading.to];
		this.page.measureText = reading.text;
		this.page.status = reading.text;
	}

	armSection() {
		const box = this.page.axisBounds(this.page.sectionAxis || 'z');
		this.page.sectionMin = box.min;
		this.page.sectionMax = box.max;
		this.page.sectionAt = roundMeasure((box.min + box.max) / 2);
		this.page.status = 'Section is on. Drag the slider to move the plane.';
	}

	setSection(detail: { at?: number; axis?: string }) {
		if (detail.axis && detail.axis !== this.page.sectionAxis) {
			this.page.sectionAxis = detail.axis;
			const box = this.page.axisBounds(detail.axis);
			this.page.sectionMin = box.min;
			this.page.sectionMax = box.max;
			this.page.sectionAt = roundMeasure((box.min + box.max) / 2);
			return;
		}
		if (Number.isFinite(detail.at)) this.page.sectionAt = detail.at as number;
	}

	/** Planes shown in the view. An assembly keeps one set for the workspace. */
	workspaceGrids() {
		const document = this.page.document as CadDocument | null;
		if (document?.kind === 'assembly') {
			const grids = document.grids;

			if (!grids) return { xy: true, xz: false, yz: false };
			return { xy: grids.xy !== false, xz: !!grids.xz, yz: !!grids.yz };
		}
		const bodies = document?.bodies || [];
		if (!bodies.some((body) => body.grids)) return { xy: true, xz: false, yz: false };
		return {
			xy: bodies.some((body) => !body.grids || body.grids.xy !== false),
			xz: bodies.some((body) => !!body.grids?.xz),
			yz: bodies.some((body) => !!body.grids?.yz),
		};
	}

	/** Turn one workspace plane on or off for the selected body, or for the open assembly. */
	setBodyGrids(id: string, plane: string, on: boolean) {
		if (this.page.insidePart(id)) {
			this.page.status = this.page.partTabNote();

			return;
		}
		const document = this.page.document as CadDocument | null;
		if (!document || (plane !== 'xy' && plane !== 'xz' && plane !== 'yz')) return;
		if (this.page.isAssembly()) {
			const grids = {
				xy: document.grids?.xy !== false,
				xz: !!document.grids?.xz,
				yz: !!document.grids?.yz,
				[plane]: on,
			};
			this.page.document = { ...document, grids };
			void this.page.sendArrange({ type: 'grids', body: id || document.id, ...grids });

			return;
		}
		const body = document.bodies?.find((item) => item.id === id);

		if (!body) return;

		const grids = {
			xy: body.grids?.xy !== false,
			xz: !!body.grids?.xz,
			yz: !!body.grids?.yz,
			[plane]: on,
		};
		this.page.document = { ...document, bodies: (document.bodies || []).map((item) => item.id === id ? { ...item, grids } : item) };
		void this.page.sendArrange({ type: 'grids', body: id, ...grids });
	}

	setBodyColour(id: string, colour: string, label: string) {
		const document = this.page.document as CadDocument | null;
		if (!document) return;
		if (this.page.insidePart(id)) {
			this.page.status = this.page.partTabNote();
			return;
		}
		const next = /^#[0-9a-fA-F]{6}$/.test(colour) ? colour.toLowerCase() : '';
		const instance = document.instances?.find((item) => item.id === id);
		if (instance) {
			if ((instance.colour || '') === next) return;
			this.page.document = {
				...document,
				instances: (document.instances || []).map((item) => {
					if (item.id !== id) return item;
					const copy = { ...item };
					if (next) copy.colour = next;
					else delete copy.colour;
					return copy;
				}),
			};
			this.page.status = next ? `${instance.name || id} is ${label || next} in this assembly.` : `${instance.name || id} uses the colours from its part.`;
			void this.page.sendArrange({ type: 'colour', body: id, colour: next });
			return;
		}
		const body = document.bodies?.find((item) => item.id === id);
		if (!document.bodies || !body) return;
		if ((body.colour || '') === next) return;
		this.page.document = {
			...document,
			bodies: document.bodies.map((item) => {
				if (item.id !== id) return item;
				const copy = { ...item };
				if (next) copy.colour = next;
				else delete copy.colour;
				return copy;
			}),
		};
		this.page.status = `${body.name || id} is ${label || (next ? next : 'grey')}.`;
		void this.page.sendArrange({ type: 'colour', body: id, colour: next });
	}

	openSettings() {
		this.page.menu = '';
		this.page.error = '';
		this.page.panelSheet = 'settings';
		void this.page.refreshComputer().catch((error) => { this.page.error = (error as Error).message; });
	}

	openAppearance() {
		this.page.menu = '';
		this.page.error = '';
		this.page.panelSheet = 'appearance';
	}

	keepWelcome(checked: boolean) {
		this.page.welcomeStay = checked;
		try {
			if (checked) localStorage.setItem('cad-welcome', 'off'); else localStorage.removeItem('cad-welcome');
		} catch {
			// A private window can refuse storage. The box still changes for this visit.
		}
	}

	dismissWelcome() {
		this.page.welcome = false;
		this.page.welcomeFocused = false;
	}

	useTheme(next: 'dark' | 'light') {
		applyTheme(next);
		this.page.light = next === 'light';
	}

	useProjection(next: 'perspective' | 'parallel') {
		applyProjection(next);
		this.page.parallel = next === 'parallel';
	}

	toggleFrequent() {
		this.page.toolFrequent = !this.page.toolFrequent;
		this.page.saveToolbar();
	}
}

if (!customElements.get('cad-layout')) customElements.define('cad-layout', CadLayout);
