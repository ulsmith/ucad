import CustomHTMLElement from 'custom-web-component';
import { html, nothing, svg } from 'lit-html';
import { hideTip, showTip } from '@/library/tip';
import { toolGroups, type ToolGroup, type ToolItem } from '@/library/toolCatalog';

export { toolbarItemIds, toolbarLabels } from '@/library/toolCatalog';

/**
 * @view @component CadViewToolbar
 *
 * Sketch tools, constraints, placed solids, the commands that modify solids, and compounds, in groups.
 */
const icons = {
	sketch: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 20.5h17"/><path d="M6 17l1-4 9-9 3 3-9 9z"/><path d="M14 6l3 3"/></svg>`,
	finish: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 20.5h17"/><path d="M6 11.5l4 4 8-9"/></svg>`,
	line: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M6 18 L18 6"/></svg>`,
	curve: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M5 16c2.2 0 3-8 7-8s4.6 8 7 8"/><circle cx="12" cy="8" r="1.15" fill="currentColor" stroke="none"/></svg>`,
	arc: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M5 17a8 8 0 0 1 14-6"/></svg>`,
	'center-arc': svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M15.7 13.9A8 8 0 0 1 4.6 8.8"/><path d="M8 16 15.7 13.9"/><path d="M8 16 4.6 8.8"/><circle cx="8" cy="16" r="1.05" fill="currentColor" stroke="none"/></svg>`,
	circle: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="6.5"/></svg>`,
	rectangle: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="4.5" y="6.5" width="15" height="11"/></svg>`,
	polygon: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 4.5 18.5 8.25v7.5L12 19.5l-6.5-3.75v-7.5z"/></svg>`,
	text: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 5.5h12M12 5.5v13"/></svg>`,
	trim: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 17 L10 11"/><path d="M14 7 L20 13"/></svg>`,
	cube: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 3.5 20 8v8l-8 4.5L4 16V8zM12 12.2 20 8M12 12.2 4 8M12 12.2V20.5"/></svg>`,
	cylinder: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><ellipse cx="12" cy="7" rx="6" ry="2.4"/><path d="M6 7v10M18 7v10"/><ellipse cx="12" cy="17" rx="6" ry="2.4"/></svg>`,
	tube: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><ellipse cx="12" cy="7" rx="6.5" ry="2.5"/><ellipse cx="12" cy="7" rx="2.6" ry="1.1"/><path d="M5.5 7v10M18.5 7v10"/><ellipse cx="12" cy="17" rx="6.5" ry="2.5"/></svg>`,
	cone: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 4 19 17H5z"/><ellipse cx="12" cy="17" rx="7" ry="2.3"/></svg>`,
	sphere: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="7"/><path d="M12 5c2.4 2.2 3.6 4.5 3.6 7s-1.2 4.8-3.6 7c-2.4-2.2-3.6-4.5-3.6-7s1.2-4.8 3.6-7z"/><path d="M5.2 12h13.6"/></svg>`,
	torus: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><ellipse cx="12" cy="12" rx="8" ry="3.2"/><ellipse cx="12" cy="12" rx="3.2" ry="1.3"/></svg>`,
	prism: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M8 4h8l4 3-4 3H8L4 7z"/><path d="M4 7v10l4 3h8l4-3V7M8 10v10M16 10v10"/></svg>`,
	pyramid: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 3.5 20.5 18.5 12 21.5 3.5 18.5z"/><path d="M12 3.5v18M3.5 18.5h17"/></svg>`,
	thread: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3.5h6M9 20.5h6"/><path d="M9 3.5v17M15 3.5v17"/><path d="M9 6.5l6 3.2M9 11.2l6 3.2M9 15.9l6 3.2"/></svg>`,
	extrude: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 11V4M9 6.5 12 4l3 2.5"/><rect x="6.5" y="11" width="11" height="8"/></svg>`,
	cut: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="6.5"/><path d="M8.5 12h7"/></svg>`,
	diff: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M2 3h13v13H2z"/><path d="M8 8h13v13H8z" stroke-dasharray="2 1.3"/><path d="M9 12h5" stroke-width="2.2"/></svg>`,
	merge: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M3 4.5h10.5V9H21v10.5H10.5V15H3z"/></svg>`,
	intersect: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2 3h13v13H2z" opacity="0.35"/><path d="M8 8h13v13H8z" opacity="0.35"/><path d="M8 8h7v8H8z" fill="currentColor" stroke="none"/></svg>`,
	revolve: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M12 4v16M12 8h5l-2 4 2 4h-5"/><path d="M8 7a7 7 0 0 0 0 10"/></svg>`,
	sweep: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="7" cy="16" r="2.2"/><path d="M9 15c2-1 4-5 8-6"/><circle cx="17" cy="8" r="2.2"/></svg>`,
	loft: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><ellipse cx="12" cy="7" rx="6" ry="2.2"/><ellipse cx="12" cy="17" rx="3.2" ry="1.4"/><path d="M6 7c0 4 2.2 8 2.8 10M18 7c0 4-2.2 8-2.8 10"/></svg>`,
	fillet: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M6 18V10a4 4 0 0 1 4-4h8"/></svg>`,
	chamfer: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M6 18V9l3-3h9v12z"/></svg>`,
	shell: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4.5 9h15v10.5h-15zM7.5 9v3h9V9"/></svg>`,
	slice: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 12V5.3"/><path d="M12 12h6.7"/><path d="M12 5.3a6.7 6.7 0 1 0 6.7 6.7"/></svg>`,
	sheet: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M4 15h8l6-7"/><path d="M4 18h8.2a3 3 0 0 0 2.4-1.2L20 9"/></svg>`,
	bend: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M4 16h7"/><path d="M11 16l7-8"/><path d="M11 8v10"/></svg>`,
	flat: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M4 7h16v10H4z"/><path d="M12 7v10" stroke-dasharray="2 1.6"/></svg>`,
	drawing: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M6 3.5h9l4 4V20.5H6z"/><path d="M15 3.5V8h4"/><path d="M8.5 13h7M8.5 16.5h4.5"/></svg>`,
	pattern: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3.5" y="8" width="5" height="8"/><rect x="9.5" y="8" width="5" height="8"/><rect x="15.5" y="8" width="5" height="8"/></svg>`,
	circular: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="5.5" r="1.2" fill="currentColor"/><circle cx="17.6" cy="15.2" r="1.2" fill="currentColor"/><circle cx="6.4" cy="15.2" r="1.2" fill="currentColor"/></svg>`,
	mirror: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 4v16M5 8l5 4-5 4zM19 8l-5 4 5 4z"/></svg>`,
	measure: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 15h16"/><path d="M4 11v8M20 11v8"/><circle cx="4" cy="15" r="1.3" fill="currentColor" stroke="none"/><circle cx="20" cy="15" r="1.3" fill="currentColor" stroke="none"/></svg>`,
	coincident: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="9" cy="12" r="3.2"/><circle cx="15" cy="12" r="3.2"/></svg>`,
	horizontal: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 12h16"/></svg>`,
	vertical: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M12 4v16"/></svg>`,
	tangent: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="14" cy="12" r="5"/><path d="M4 17 L20 7"/></svg>`,
	equal: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M5 9h14M5 15h14"/></svg>`,
	distance: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M5 12h14"/><path d="M5 8v8M19 8v8"/></svg>`,
	diameter: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="6.5"/><path d="M7 12h10"/></svg>`,
	angle: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M5 18 L12 6 L19 18"/><path d="M8.2 14.5a5 5 0 0 0 7.6 0"/></svg>`,
	parallel: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M6 18 L12 6"/><path d="M12 18 L18 6"/></svg>`,
	perpendicular: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M6 18 V6 H18"/></svg>`,
	concentric: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3.2"/></svg>`,
	lock: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="6" y="11" width="12" height="8" rx="1.2"/><path d="M9 11 V8.5 a3 3 0 0 1 6 0 V11"/></svg>`,
	flush: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 6h7v12H4z"/><path d="M13 6h7v12h-7z"/></svg>`,
	centre: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="4" y="7" width="7" height="10"/><rect x="13" y="5" width="7" height="14"/><path d="M7.5 12h9"/></svg>`,
	gap: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 6h6v12H4z"/><path d="M14 6h6v12h-6z"/><path d="M10 12h4"/></svg>`,
	coaxial: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><ellipse cx="12" cy="7" rx="5" ry="2"/><path d="M7 7v10M17 7v10"/><ellipse cx="12" cy="17" rx="5" ry="2"/></svg>`,
	pin: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 21 V11"/><circle cx="12" cy="8" r="3.2"/><path d="M8 21h8"/></svg>`,
	new: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 11V4M9 6.5 12 4l3 2.5"/><rect x="6.5" y="11" width="11" height="8"/><path d="M17 3.5h3.5V7"/></svg>`,
	both: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v4M9.5 6.5 12 4l2.5 2.5"/><rect x="6.5" y="8" width="11" height="8"/><path d="M12 16v4M9.5 17.5 12 20l2.5-2.5"/></svg>`,
	until: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4.5h14"/><path d="M12 16V7M9.5 9.5 12 7l2.5 2.5"/><rect x="6.5" y="16" width="11" height="4.5"/></svg>`,
	more: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10l5 5 5-5"/></svg>`,
} as Record<string, ReturnType<typeof svg>>;

const groupIcons = {
	Sketch: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 17l1-4 9-9 3 3-9 9z"/><path d="M14 6l3 3"/></svg>`,
	Solids: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 3.5 20 8v8l-8 4.5L4 16V8z"/><path d="M12 12.2 20 8M12 12.2 4 8M12 12.2V20.5"/></svg>`,
	Constraints: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M8 8.5a3.5 3.5 0 0 1 0 7H6.5a3.5 3.5 0 0 1 0-7H8"/><path d="M16 8.5a3.5 3.5 0 0 0 0 7h1.5a3.5 3.5 0 0 0 0-7H16"/><path d="M9.5 12h5"/></svg>`,
	Modify: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M5 19V10.5A5.5 5.5 0 0 1 10.5 5H19v14H5z"/></svg>`,
	Compound: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><rect x="3.5" y="5" width="11" height="11" rx="1"/><rect x="9.5" y="8" width="11" height="11" rx="1"/></svg>`,
	Tools: svg`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M15.2 4.6a3.8 3.8 0 0 0-3.4 5.5L5.2 16.7 7.3 18.8l6.6-6.6a3.8 3.8 0 0 0 5.5-3.4l-2.3 2.3-2.4-2.4z"/></svg>`,
} as Record<string, ReturnType<typeof svg>>;

const groups = toolGroups;

/** Icons kept on the bar before a group folds into its menu. Zero leaves the group icon and the arrow. */
const shownFloor = 0;

function fullest(listed: ToolGroup[]): number {
	return listed.reduce((max, group) => Math.max(max, group.items.length), shownFloor);
}

/** The same count for every group. A shorter group shows everything it has. */
function shownCounts(listed: ToolGroup[], count: number): number[] {
	return listed.map((group) => Math.min(count, group.items.length));
}

function barWidth(listed: ToolGroup[], caps: number[]): number {
	let total = 20;
	listed.forEach((group, index) => {
		if (index) total += 10;
		total += 10;
		if (group.label) total += 32;
		total += caps[index] * 36;
		if (group.items.length > caps[index]) total += 32;
	});
	return total;
}

/** Guess the stacked height of a side-parked bar from the icons each group still shows. */
function barHeight(listed: ToolGroup[], caps: number[]): number {
	let total = 8;
	listed.forEach((group, index) => {
		if (index) total += 10;
		total += 8;
		if (group.label) total += 32;
		total += caps[index] * 36;
		if (group.items.length > caps[index]) total += 36;
	});
	return total;
}

/** One more icon on every group that still has one hidden. The last icon replaces that group's menu button. */
function stepCost(listed: ToolGroup[], count: number, icon: number, gap: number): number {
	let cost = 0;
	listed.forEach((group) => {
		if (group.items.length <= count) return;
		cost += icon + gap;
		if (count + 1 === group.items.length) cost -= icon + gap;
	});
	return cost;
}

function widthAt(listed: ToolGroup[], from: number, to: number, used: number, icon: number, gap: number): number {
	let width = used;
	if (to >= from) {
		for (let count = from; count < to; count += 1) width += stepCost(listed, count, icon, gap);
		return width;
	}
	for (let count = from; count > to; count -= 1) width -= stepCost(listed, count - 1, icon, gap);
	return width;
}

class CadToolbar extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewToolbar');
		this.tool = 'select';
		this.sketching = false;
		this.measuring = false;
		this.assembly = false;
		this.constraint = '';
		this.more = '';
		this.order = [];
		this.usage = {};
		this.frequent = false;
		this.guide = '';
		const listed = this.orderedGroups();
		this.caps = shownCounts(listed, fullest(listed));
		this.capKey = '';
	}

	static get observedProperties() {
		return ['tool', 'sketching', 'measuring', 'assembly', 'constraint', 'order', 'usage', 'frequent', 'guide'];
	}

	static template(this: CadToolbar) {
		const count = this.sharedCount();
		const listed = this.orderedGroups();
		return html`
			<style>
				:host { position: relative; display: flex; flex-wrap: nowrap; gap: 10px; align-items: center; min-width: 0; padding: 4px 6px; border-bottom: 1px solid var(--cad-line); background: var(--cad-panel); overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; scrollbar-color: var(--cad-border) transparent; }
				:host(.float) { border: 1px solid var(--cad-border); border-radius: 10px; background: var(--cad-panel-glass); box-shadow: 0 8px 24px var(--cad-overlay); backdrop-filter: var(--cad-panel-blur, blur(14px)); transition: opacity 160ms ease; }
				:host(.float.dim) { opacity: var(--cad-panel-fade, 0.42); }
				:host(.float.dim:hover), :host(.float.dim:focus-within) { opacity: 1; }
				:host(.park-left), :host(.park-right) { flex-direction: column; align-items: stretch; overflow-x: hidden; overflow-y: auto; padding: 4px; }
				:host(.park-left) button[aria-label^="More "] svg { transform: rotate(-90deg); }
				:host(.park-right) button[aria-label^="More "] svg { transform: rotate(90deg); }
				:host(.park-left.wrap), :host(.park-right.wrap) { flex-wrap: wrap; align-content: flex-start; align-items: flex-start; overflow: hidden; }
				:host(.menu-open), :host(.park-left.wrap.menu-open), :host(.park-right.wrap.menu-open) { overflow: visible; }
				:host(.park-left) .group, :host(.park-right) .group { flex-direction: column; align-items: center; }
				button.backdrop { position: fixed; inset: 0; z-index: 6; margin: 0; padding: 0; border: 0; background: transparent; cursor: default; }
				.group { position: relative; display: flex; flex: none; align-items: center; gap: 4px; padding: 3px; background: var(--cad-inset); border: 1px solid var(--cad-line); border-radius: 8px; }
				.group.ghost { z-index: 8; opacity: 0.92; background: var(--cad-wash); box-shadow: 0 8px 18px var(--cad-overlay), inset 0 0 0 1px var(--cad-accent); }
				.group button.name { display: grid; place-items: center; box-sizing: border-box; width: 32px; height: 32px; padding: 0; background: transparent; color: var(--cad-muted); border: 1px solid var(--cad-border); border-radius: 6px; cursor: grab; user-select: none; touch-action: none; }
				.group button.name:focus-visible { outline: 2px solid var(--cad-accent); outline-offset: 2px; }
				.group.ghost button.name { cursor: grabbing; }
				@media (prefers-reduced-motion: reduce) {
					:host(.float) { transition: none; }
				}
				button.icon {
					position: relative;
					display: grid;
					place-items: center;
					width: 32px;
					height: 32px;
					padding: 0;
					background: transparent;
					color: var(--cad-text);
					border: 1px solid transparent;
					border-radius: 6px;
					cursor: pointer;
				}
				button.icon:hover:not(:disabled), button.row:hover:not(:disabled) { background: var(--cad-hover); }
				button.icon.active { color: var(--cad-accent); background: var(--cad-wash); border-color: var(--cad-accent); }
				button.icon:disabled, button.row:disabled { opacity: 0.35; cursor: default; }
				button.icon.guide, button.row.guide { box-shadow: inset 0 0 0 2px var(--cad-accent); }
				button.icon.guide:disabled, button.row.guide:disabled { opacity: 1; color: var(--cad-accent); }
				.popup {
					position: fixed;
					z-index: 8;
					display: grid;
					min-width: 180px;
					max-height: min(320px, 60vh);
					overflow: auto;
					padding: 6px;
					background: var(--cad-panel);
					border: 1px solid var(--cad-border);
					border-radius: 6px;
					box-shadow: 0 8px 24px var(--cad-overlay);
				}
				button.row {
					display: flex;
					align-items: center;
					gap: 8px;
					width: 100%;
					padding: 6px 8px;
					background: transparent;
					color: var(--cad-text);
					border: 0;
					border-radius: 4px;
					font: inherit;
					text-align: left;
					cursor: pointer;
				}
				button.row svg { width: 18px; height: 18px; flex: none; }
			</style>
			${this.more ? html`<button class="backdrop" type="button" aria-label="Close toolbar menu" @click=${() => this.closeMore()}></button>` : ''}
			${listed.map((group) => {
				const shown = group.items.slice(0, Math.min(count, group.items.length));
				const rest = group.items.slice(shown.length);
				const open = this.more === group.label;
				return html`
					<div class="group" data-group=${group.label}>
						<button class="name" type="button" aria-label=${`${group.label}. Press and hold to move this group`} @pointerenter=${(event: PointerEvent) => showTip(event.currentTarget as HTMLElement, `${group.label}. Press and hold to move this group`)} @pointerleave=${() => hideTip()} @pointerdown=${(event: PointerEvent) => { hideTip(); this.grabGroup(event, group.label); }}><span aria-hidden="true">${groupIcons[group.label]}</span></button>
						${shown.map((item) => {
							const look = this.look(item);
							const rung = this.guide === item.id;
							return html`
								<button class=${`${look.active ? 'icon active' : 'icon'}${rung ? ' guide' : ''}`} type="button" data-tool=${item.id} aria-label=${look.label} aria-pressed=${item.kind === 'sketch' || item.kind === 'measure' ? String(look.active) : nothing} ?disabled=${look.disabled} @pointerenter=${(event: PointerEvent) => showTip(event.currentTarget as HTMLElement, look.tip)} @pointerleave=${() => hideTip()} @click=${() => this.press(item)}>
									${look.icon}
								</button>
							`;
						})}
						${rest.length ? html`
							<button class="icon" type="button" aria-label=${`More ${group.label}`} aria-expanded=${open ? 'true' : 'false'} @click=${(event: Event) => this.toggleMore(group.label, event)}>
								${icons.more}
							</button>
							${open ? html`
								<div class="popup">
									${rest.map((item) => {
										const look = this.look(item);
										const rung = this.guide === item.id;
										return html`
											<button class=${rung ? 'row guide' : 'row'} type="button" data-tool=${item.id} aria-label=${look.label} ?disabled=${look.disabled} @click=${() => this.press(item)}>
												${look.icon || icons.extrude}
												<span>${look.label}</span>
											</button>
										`;
									})}
								</div>
							` : ''}
						` : ''}
					</div>
				`;
			})}
		`;
	}

	propertyChanged() {
		this.parkGuide();
		this.updateTemplate();
	}

	/** Closes an open group menu when the bar scrolls. */
	connected() {
		this.onBarScroll = () => {
			if (this.more) this.closeMore();
		};
		this.addEventListener('scroll', this.onBarScroll);
		if (!this.classWatch) {
			this.classWatch = new MutationObserver(() => {
				this.classList.toggle('menu-open', !!this.more);
				this.queueFit();
			});
			this.classWatch.observe(this, { attributes: true, attributeFilter: ['class'] });
		}
	}

	templateUpdated() {
		if (!this.observer) {
			this.observer = new ResizeObserver(() => this.queueFit());
			this.observer.observe(this);
		}
		this.classList.toggle('menu-open', !!this.more);
		this.queueFit();
		this.placeMore();
		const place = this.guidePlace();
		if (place && !place.shown && this.more !== place.group) {
			this.more = place.group;
			this.updateTemplate();
		}
	}

	/** Pins the open group menu to its button. A side bar opens the menu beside the stack. */
	placeMore() {
		const popup = this.shadowRoot?.querySelector('.popup') as HTMLElement | null;
		const button = this.shadowRoot?.querySelector(`button[aria-label="More ${this.more}"]`) as HTMLElement | null;
		if (!popup || !button) return;
		const box = button.getBoundingClientRect();
		const width = Math.max(popup.offsetWidth, 180);
		const side = this.classList.contains('park-left') || this.classList.contains('park-right');
		const host = this.getBoundingClientRect();
		let left = side
			? (this.classList.contains('park-right') ? host.left - width - 6 : host.right + 6)
			: box.right - width;
		if (left < 8) left = 8;
		if (left + width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - 8 - width);
		const height = popup.offsetHeight || 0;
		const bottom = this.classList.contains('park-bottom');
		let top = side ? box.top : (bottom ? host.top - height - 6 : box.bottom + 6);
		if (top < 8) top = 8;
		if (top + height > window.innerHeight - 8) top = Math.max(8, window.innerHeight - 8 - height);
		popup.style.top = '0px';
		popup.style.left = '0px';
		const origin = popup.getBoundingClientRect();
		popup.style.top = `${top - origin.top}px`;
		popup.style.left = `${left - origin.left}px`;
	}

	parkGuide() {
		const place = this.guidePlace();
		if (place && !place.shown) this.more = place.group;
	}

	guidePlace(): { group: string; shown: boolean } | null {
		const id = String(this.guide || '');
		if (!id) return null;
		const count = this.sharedCount();
		for (const group of this.orderedGroups()) {
			const index = group.items.findIndex((item) => item.id === id);
			if (index < 0) continue;
			return { group: group.label, shown: index < Math.min(count, group.items.length) };
		}
		return null;
	}

	disconnected() {
		this.releaseGroup();
		this.observer?.disconnect();
		this.observer = null;
		this.classWatch?.disconnect();
		this.classWatch = null;
		if (this.fitFrame) cancelAnimationFrame(this.fitFrame);
		this.fitFrame = 0;
		if (this.onBarScroll) this.removeEventListener('scroll', this.onBarScroll);
	}

	/** Fit after the current layout has painted, so a fold is not measured against the last size. */
	queueFit() {

		if (this.fitFrame) return;

		this.fitFrame = requestAnimationFrame(() => {
			this.fitFrame = 0;
			this.fit();
			this.packSide();
		});
	}

	/** Fit as many tools as the bar can hold. A side-parked bar folds against its height. */
	fit() {

		if (this.pressLabel) return;

		const side = this.classList.contains('park-left') || this.classList.contains('park-right');
		const size = side ? this.clientHeight : this.clientWidth;
		if (!size) return;
		const listed = this.orderedGroups();
		const room = fullest(listed);
		if (side !== this.fitSide) {
			this.fitCeiling = room;
			this.fitSide = side;
		}
		if (size !== this.fitWidth) {
			if (size > (this.fitWidth || 0)) this.fitCeiling = room;
			this.fitWidth = size;
		}
		const rendered = this.sharedCount();
		const used = side ? this.usedHeight() : this.usedWidth();
		const step = this.iconStep();
		let count = rendered;
		if (used && step) {
			if (used > size + 0.5) this.fitCeiling = Math.max(shownFloor, Math.min(this.fitCeiling ?? room, rendered - 1));
			else if (count < room && widthAt(listed, rendered, count + 1, used, step.icon, step.gap) <= size + 0.5) this.fitCeiling = Math.max(this.fitCeiling ?? shownFloor, count + 1);
			const ceiling = Math.max(shownFloor, Math.min(room, this.fitCeiling ?? room));
			if (used > size + 0.5) {
				while (count > shownFloor && widthAt(listed, rendered, count, used, step.icon, step.gap) > size + 0.5) count -= 1;
			} else {
				while (count < ceiling && widthAt(listed, rendered, count + 1, used, step.icon, step.gap) <= size + 0.5) count += 1;
			}
			count = Math.max(shownFloor, Math.min(count, ceiling));
		} else {
			count = room;
			let guessed = shownCounts(listed, count);
			while (count > shownFloor && (side ? barHeight(listed, guessed) : barWidth(listed, guessed)) > size) {
				count -= 1;
				guessed = shownCounts(listed, count);
			}
		}
		const caps = shownCounts(listed, count);
		const key = caps.join(',');
		if (key === this.capKey) {

			this.packSide();
			return;
		}
		this.capKey = key;
		this.caps = caps;
		this.updateTemplate();
	}

	/** When a side bar is too short for one column, wrap the groups into the next column. */
	packSide() {
		const side = this.classList.contains('park-left') || this.classList.contains('park-right');
		const wrap = side && this.clientHeight > 0 && this.usedHeight() > this.clientHeight + 0.5;

		if (wrap === this.classList.contains('wrap')) return;

		this.classList.toggle('wrap', wrap);
		const root = this.getRootNode();
		if (root instanceof ShadowRoot) (root.querySelector('cad-workspace') as { placeDrawer?: () => void } | null)?.placeDrawer?.();
	}

	sharedCount(): number {
		const listed = this.orderedGroups();
		const caps: number[] = this.caps || shownCounts(listed, fullest(listed));
		return caps.reduce((max, count) => Math.max(max, count), shownFloor);
	}

	usedWidth(): number {
		const groupsOnBar = this.shadowRoot?.querySelectorAll('.group');
		if (!groupsOnBar?.length) return 0;
		const style = getComputedStyle(this);
		const gap = parseFloat(style.columnGap || style.gap) || 0;
		const pad = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
		let total = pad;
		groupsOnBar.forEach((group, index) => {
			if (index) total += gap;
			total += group.getBoundingClientRect().width;
		});
		return total;
	}

	/** Height of the stacked groups, including the bar padding and the gaps between them. */
	usedHeight(): number {
		const groupsOnBar = this.shadowRoot?.querySelectorAll('.group');
		if (!groupsOnBar?.length) return 0;
		const style = getComputedStyle(this);
		const gap = parseFloat(style.rowGap || style.gap) || 0;
		const pad = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
		let total = pad;
		groupsOnBar.forEach((group, index) => {
			if (index) total += gap;
			total += group.getBoundingClientRect().height;
		});
		return total;
	}

	iconStep(): { icon: number; gap: number } | null {
		const group = this.shadowRoot?.querySelector('.group');
		const icon = group?.querySelector('button.icon') as HTMLElement | null;
		if (!group || !icon) return null;
		const gap = parseFloat(getComputedStyle(group).gap || getComputedStyle(group).columnGap || getComputedStyle(group).rowGap) || 0;
		const size = icon.getBoundingClientRect().height || icon.getBoundingClientRect().width;
		if (!size) return null;
		return { icon: size, gap };
	}

	/** Groups and tools for the current mode: sketch, part, or assembly. */
	orderedGroups(): { label: string; items: ToolItem[] }[] {
		const byLabel = new Map(groups.map((group) => [group.label, group]));
		return this.groupOrder().map((label) => {
			const group = byLabel.get(label);
			return { label, items: group ? this.orderedItems(group.items) : [] };
		}).filter((group) => {
			if (!group.items.length) return false;
			if (this.sketching) return group.label === 'Sketch' || group.label === 'Constraints' || group.label === 'Tools';
			if (this.assembly) return group.label === 'Constraints' || group.label === 'Compound' || group.label === 'Tools';
			return true;
		});
	}

	groupOrder(): string[] {
		const known = groups.map((group) => group.label);
		const given = Array.isArray(this.order) ? this.order.filter((label: string) => known.includes(label)) : [];
		known.forEach((label) => {
			if (!given.includes(label)) given.push(label);
		});
		return given;
	}

	orderedItems(items: ToolItem[]): ToolItem[] {
		const ready = items.filter((item) => {
			if (item.kind === 'tool' || item.kind === 'sketch-constraint') return !!this.sketching;
			if (item.kind === 'solid-constraint') return !this.sketching;
			return true;
		});
		if (!this.frequent) return ready;
		const pinned = ready.filter((item) => item.kind === 'sketch');
		const usage = this.usage || {};
		const sorted = ready
			.filter((item) => item.kind !== 'sketch')
			.map((item, index) => ({ item, index, count: Number(usage[item.id]) || 0 }))
			.sort((a, b) => b.count - a.count || a.index - b.index)
			.map((row) => row.item);
		return [...pinned, ...sorted];
	}

	/** A still hold can reorder the group. Movement before the hold is a scroll. */
	grabGroup(event: PointerEvent, label: string) {

		if (event.button !== 0 || this.pressLabel) return;

		const group = (event.currentTarget as HTMLElement).closest('.group') as HTMLElement | null;

		if (!group) return;

		event.preventDefault();
		const box = group.getBoundingClientRect();
		this.pressLabel = label;
		this.pressX = event.clientX;
		this.pressY = event.clientY;
		this.pointerId = event.pointerId;
		this.dragOffsetX = event.clientX - box.left;
		this.dragTop = box.top;
		this.dragWidth = box.width;
		this.dragArmed = false;
		this.dragOrder = null;
		this.lastX = event.clientX;
		this.onGroupMove = (next: PointerEvent) => this.moveGroup(next);
		this.onGroupEnd = (next: PointerEvent) => this.endGroup(next);
		this.onGroupTouch = (next: TouchEvent) => { if (this.pressLabel) next.preventDefault(); };
		window.addEventListener('pointermove', this.onGroupMove);
		window.addEventListener('pointerup', this.onGroupEnd);
		window.addEventListener('pointercancel', this.onGroupEnd);
		window.addEventListener('touchmove', this.onGroupTouch, { passive: false });
		this.armGroupHold();
	}

	/** The group stays put until the finger has been still for a second. */
	armGroupHold() {
		this.disarmGroupHold();
		this.holdTimer = window.setTimeout(() => {
			this.holdTimer = 0;

			if (this.pressLabel) this.liftGroup();
		}, 1000);
	}

	/** Forgets a hold that has not lifted the group yet. */
	disarmGroupHold() {

		if (this.holdTimer) window.clearTimeout(this.holdTimer);

		this.holdTimer = 0;
	}

	/** A swipe before the hold scrolls the bar. After the hold, the finger moves the ghost and the bar stays put. */
	moveGroup(event: PointerEvent) {

		if (event.pointerId !== this.pointerId || !this.pressLabel) return;

		if (!this.dragArmed) {
			this.scrollLeft += this.lastX - event.clientX;
			this.lastX = event.clientX;
			const dx = event.clientX - this.pressX;
			const dy = event.clientY - this.pressY;

			if (dx * dx + dy * dy > 100) this.disarmGroupHold();

			return;
		}
		event.preventDefault();
		this.parkGroup(event.clientX);
	}

	/** Lifts the group out of the row and opens a gap where it will land. */
	liftGroup() {
		const group = this.groupNode(this.pressLabel);

		if (!group) return;

		this.dragArmed = true;
		this.style.overflowX = 'hidden';
		group.classList.add('ghost');
		group.style.position = 'fixed';
		group.style.top = `${this.dragTop}px`;
		group.style.width = `${this.dragWidth}px`;
		group.style.left = `${this.pressX - this.dragOffsetX}px`;
		group.style.pointerEvents = 'none';
		try { this.setPointerCapture(this.pointerId); } catch { /* The pointer may already be gone. */ }
		this.parkGroup(this.pressX);
	}

	/**
	 * The held group is out of the row, so the place it will land is the slot under the pointer.
	 * A margin shows that slot without moving the edges the pointer is measured against.
	 */
	parkGroup(clientX: number) {
		const group = this.groupNode(this.pressLabel);
		const flow = this.groupFlow();

		if (!group) return;

		group.style.left = `${clientX - this.dragOffsetX}px`;
		for (const node of flow) {
			node.style.marginLeft = '';
			node.style.marginRight = '';
		}
		let index = flow.length;
		for (let i = 0; i < flow.length; i += 1) {
			const spot = flow[i].getBoundingClientRect();
			if (clientX < spot.left + spot.width / 2) {
				index = i;
				break;
			}
		}
		const hole = `${this.dragWidth + 10}px`;
		if (flow[index]) flow[index].style.marginLeft = hole;
		else if (flow.length) flow[flow.length - 1].style.marginRight = hole;
		const labels = flow.map((node) => node.getAttribute('data-group') || '').filter(Boolean);
		this.dragOrder = [...labels.slice(0, index), this.pressLabel, ...labels.slice(index)];
	}

	/** Drops the group into the gap it was tracking. A swipe that never held leaves the order alone. */
	endGroup(event: PointerEvent) {

		if (event.pointerId !== this.pointerId) return;

		const order = this.dragArmed && Array.isArray(this.dragOrder) ? this.dragOrder as string[] : null;
		const same = !order || order.join(',') === this.groupOrder().join(',');
		this.releaseGroup();

		if (!order || same) return;

		this.order = order;
		this.dispatchEvent(new CustomEvent('arrange', { detail: { order: this.groupOrder() }, bubbles: true }));
	}

	/** Puts the groups back in the row and drops the hold. */
	releaseGroup() {
		this.disarmGroupHold();
		if (this.onGroupMove) window.removeEventListener('pointermove', this.onGroupMove);
		if (this.onGroupEnd) {
			window.removeEventListener('pointerup', this.onGroupEnd);
			window.removeEventListener('pointercancel', this.onGroupEnd);
		}
		if (this.onGroupTouch) window.removeEventListener('touchmove', this.onGroupTouch);
		this.style.overflowX = '';
		if (this.pointerId) {
			try { this.releasePointerCapture(this.pointerId); } catch { /* Capture was not set. */ }
		}
		for (const node of this.shadowRoot?.querySelectorAll('.group') || []) {

			if (!(node instanceof HTMLElement)) continue;

			node.classList.remove('ghost');
			node.style.position = '';
			node.style.left = '';
			node.style.top = '';
			node.style.width = '';
			node.style.pointerEvents = '';
			node.style.marginLeft = '';
			node.style.marginRight = '';
		}
		this.pressLabel = '';
		this.dragArmed = false;
		this.dragOrder = null;
		this.pointerId = 0;
	}

	/** The group being held, still in the shadow tree while it floats. */
	groupNode(label: string) {
		const node = this.shadowRoot?.querySelector(`.group[data-group="${CSS.escape(label)}"]`);
		return node instanceof HTMLElement ? node : null;
	}

	/** Groups still in the row. The ghost is left out, so the gap cannot sit on top of it. */
	groupFlow() {
		const nodes = [...(this.shadowRoot?.querySelectorAll('.group') || [])] as HTMLElement[];
		return nodes.filter((node) => node.getAttribute('data-group') !== this.pressLabel);
	}

	toggleMore(label: string, event: Event) {
		event.preventDefault();
		event.stopPropagation();
		this.more = this.more === label ? '' : label;
		this.updateTemplate();
	}

	closeMore() {
		this.more = '';
		this.updateTemplate();
	}

	/** Label, tip, and whether a toolbar item can be pressed. */
	look(item: ToolItem) {
		if (item.kind === 'sketch') {
			const on = !!this.sketching;
			return { label: on ? 'Finish sketch' : 'Start sketch', tip: on ? 'Finish the sketch and free the view' : item.tip, icon: on ? icons.finish : icons.sketch, active: on, disabled: false };
		}
		if (item.kind === 'measure') {
			const on = !!this.measuring;
			return { label: on ? 'Stop measuring' : item.label, tip: item.tip, icon: icons.measure, active: on, disabled: false };
		}
		if (item.kind === 'sketch-constraint') {
			const disabled = !this.sketching;
			return { label: item.label, tip: disabled ? `${item.tip}. Start a sketch first.` : item.tip, icon: icons[item.id], active: this.constraint === item.id, disabled };
		}
		if (item.kind === 'solid-constraint') {
			const disabled = !!this.sketching || !!this.assembly;
			const reason = this.assembly ? 'Open a part first.' : 'Finish the sketch first.';
			return { label: item.label, tip: disabled ? `${item.tip}. ${reason}` : item.tip, icon: icons[item.id], active: this.constraint === item.id, disabled };
		}
		const disabled = item.kind === 'tool' && !this.sketching;
		return { label: item.label, tip: disabled ? `${item.tip}. Start a sketch first.` : item.tip, icon: icons[item.id], active: item.kind === 'tool' && this.tool === item.id, disabled };
	}

	/** Sends the toolbar item that was pressed. */
	press(item: ToolItem) {
		this.more = '';
		hideTip();
		if (item.kind === 'sketch') this.dispatchEvent(new CustomEvent('sketch', { bubbles: true }));
		else if (item.kind === 'measure') this.dispatchEvent(new CustomEvent('measure', { bubbles: true }));
		else if (item.kind === 'tool') this.dispatchEvent(new CustomEvent('tool', { detail: { tool: item.id }, bubbles: true }));
		else if (item.kind === 'sketch-constraint' || item.kind === 'solid-constraint') this.dispatchEvent(new CustomEvent('constraint', { detail: { type: item.id }, bubbles: true }));
		else this.dispatchEvent(new CustomEvent('command', { detail: { command: item.id }, bubbles: true }));
	}
}

if (!customElements.get('cad-toolbar')) customElements.define('cad-toolbar', CadToolbar);
