import CustomHTMLElement from 'custom-web-component';
import { html, svg } from 'lit-html';

/**
 * @view @component CadViewOrientation
 *
 * The view compass. Its own panel, separate from part properties.
 */
class CadOrientation extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewOrientation');
		this.turning = true;
	}

	static get observedProperties() {
		return ['turning'];
	}

	connected() {
		this.watchSize = new ResizeObserver(() => this.fitCube());
		this.watchSize.observe(this);
		this.fitCube();
	}

	disconnected() {
		this.watchSize?.disconnect();
		this.watchSize = null;
	}

	static template(this: CadOrientation) {
		return html`
			<style>
				:host { display: flex; align-items: center; justify-content: center; box-sizing: border-box; width: 100%; min-height: calc(var(--cube, 120px) + 20px); padding: 10px; gap: 10px; overflow: hidden; --mark: min(max(24px, calc(var(--cube, 120px) * 0.236)), calc(var(--cube, 120px) / 3)); --gap: calc((var(--cube, 120px) - 3 * var(--mark)) / 2); }
				.pad { flex: none; display: grid; grid-template-columns: 1fr 1fr 1fr; grid-template-rows: 1fr 1fr 1fr; gap: var(--gap); width: var(--cube, 120px); height: var(--cube, 120px); }
				.compass { flex: none; position: relative; display: block; width: var(--cube, 120px); height: var(--cube, 120px); }
				canvas.compass { position: absolute; top: 8.6%; left: 8.6%; display: block; width: 82.8%; height: 82.8%; border-radius: 4px; background: transparent; cursor: pointer; }
				button.turn, button.nudge {
					box-sizing: border-box;
					padding: 0;
					display: grid;
					place-items: center;
					background: var(--cad-panel-glass);
					color: var(--cad-text);
					border: 1px solid var(--cad-border);
					cursor: pointer;
					touch-action: none;
				}
				button.turn {
					position: absolute;
					z-index: 1;
					width: var(--mark);
					height: var(--mark);
				}
				button.turn:hover, button.nudge:hover, button.turn:active { background: var(--cad-hover-strong); }
				button.turn svg, button.nudge svg { width: 80%; height: 80%; }
				button.turn.up { top: 0; left: 50%; transform: translateX(-50%); }
				button.turn.down { bottom: 0; left: 50%; transform: translateX(-50%); }
				button.turn.left { left: 0; top: 50%; transform: translateY(-50%); }
				button.turn.right { right: 0; top: 50%; transform: translateY(-50%); }
				button.nudge.up, button.turn.up { border-radius: 40% 40% 10% 10%; }
				button.nudge.down, button.turn.down { border-radius: 10% 10% 40% 40%; }
				button.nudge.left, button.turn.left { border-radius: 40% 10% 10% 40%; }
				button.nudge.right, button.turn.right { border-radius: 10% 40% 40% 10%; }
				button.nudge.up { grid-area: 1 / 2; }
				button.nudge.down { grid-area: 3 / 2; }
				button.nudge.left { grid-area: 2 / 1; }
				button.nudge.right { grid-area: 2 / 3; }
				button.nudge:active, button.turn:active { background: var(--cad-hover-strong); }
				button.hub { grid-area: 2 / 2; box-sizing: border-box; display: grid; place-items: center; padding: 0; border-radius: 10%; background: var(--cad-inset); color: var(--cad-text); border: 1px solid var(--cad-border); cursor: pointer; touch-action: none; }
				button.hub svg { width: 58%; height: 58%; }
				button.hub:hover, button.hub:active { background: var(--cad-hover-strong); }
			</style>
			<div class="pad">
				${['up', 'left', 'right', 'down'].map((direction) => html`
					<button type="button" class=${`nudge ${direction}`} aria-label=${nudgeLabel(direction)} @pointerdown=${(event: PointerEvent) => this.nudge(event, direction)}>${turnArrow(direction)}</button>
				`)}
				<button type="button" class="hub" aria-label="Center the workspace" @click=${(event: MouseEvent) => this.center(event)}>${centerMark()}</button>
			</div>
			<div class="compass">
				<canvas class="compass" width="154" height="154" @pointerdown=${(event: PointerEvent) => this.pickCompass(event)}></canvas>
				${this.turning === false ? '' : ['up', 'left', 'right', 'down'].map((direction) => html`
					<button type="button" class=${`turn ${direction}`} aria-label=${turnLabel(direction)} @pointerdown=${(event: PointerEvent) => this.turn(event, direction)}>${turnArrow(direction)}</button>
				`)}
			</div>
		`;
	}

	propertyChanged() {
		this.updateTemplate();
	}

	fitCube() {
		const style = getComputedStyle(this);
		const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
		const padY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
		const gap = parseFloat(style.columnGap) || 0;
		const share = Math.floor((this.clientWidth - padX - gap) / 2);
		if (share < 16) return;
		const size = Math.max(36, share);
		const panel = this.parentElement;
		if (panel?.classList.contains('panel')) {
			const bar = panel.querySelector('.panel-bar') as HTMLElement | null;
			const min = `${size + padY + (bar?.offsetHeight || 0)}px`;
			if (panel.style.minHeight !== min) panel.style.minHeight = min;
		}
		if (this.style.getPropertyValue('--cube') === `${size}px`) return;
		this.style.setProperty('--cube', `${size}px`);
	}

	pickCompass(event: PointerEvent) {
		if (event.button !== 0) return;
		const canvas = event.currentTarget as HTMLCanvasElement;
		const rect = canvas.getBoundingClientRect();
		if (!rect.width || !rect.height) return;
		const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
		const y = -(((event.clientY - rect.top) / rect.height) * 2 - 1);
		this.dispatchEvent(new CustomEvent('compass', { detail: { x, y }, bubbles: true }));
	}

	turn(event: PointerEvent, direction: string) {
		if (event.button !== 0) return;
		event.preventDefault();
		event.stopPropagation();
		this.dispatchEvent(new CustomEvent('turn', { detail: { event, direction }, bubbles: true }));
	}

	nudge(event: PointerEvent, direction: string) {
		if (event.button !== 0) return;
		event.preventDefault();
		event.stopPropagation();
		this.dispatchEvent(new CustomEvent('nudge', { detail: { event, direction }, bubbles: true }));
	}

	center(event: MouseEvent) {
		event.preventDefault();
		event.stopPropagation();
		this.dispatchEvent(new CustomEvent('center', { bubbles: true }));
	}
}

function nudgeLabel(direction: string): string {
	if (direction === 'up') return 'Move the view up';
	if (direction === 'down') return 'Move the view down';
	if (direction === 'left') return 'Move the view left';
	return 'Move the view right';
}

function turnLabel(direction: string): string {
	if (direction === 'up') return 'Tilt up 15 degrees';
	if (direction === 'down') return 'Tilt down 15 degrees';
	if (direction === 'left') return 'Turn left 15 degrees';
	return 'Turn right 15 degrees';
}

function centerMark() {
	return svg`<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M8 2.2 V5.2 M8 10.8 V13.8 M2.2 8 H5.2 M10.8 8 H13.8"/><circle cx="8" cy="8" r="1.35" fill="currentColor" stroke="none"/></svg>`;
}

function turnArrow(direction: string) {
	const path = {
		up: 'M3 10 L8 4 L13 10',
		down: 'M3 6 L8 12 L13 6',
		left: 'M10 3 L4 8 L10 13',
		right: 'M6 3 L12 8 L6 13',
	}[direction];
	return svg`<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
}

if (!customElements.get('cad-orientation')) customElements.define('cad-orientation', CadOrientation);
