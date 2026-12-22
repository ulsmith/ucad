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
		const turning = this.turning !== false;
		return html`
			<style>
				:host { position: relative; display: flex; align-items: center; justify-content: center; box-sizing: border-box; width: 100%; height: 100%; min-height: calc(var(--cube, 120px) + 12px); padding: 6px; overflow: hidden; --mark: max(24px, min(calc(var(--cube, 120px) * 0.15), calc(var(--cube, 120px) / 4))); }
				.compass { flex: none; position: relative; display: block; width: var(--cube, 120px); height: var(--cube, 120px); }
				canvas.compass { position: absolute; top: calc(var(--mark) * 0.62); left: calc(var(--mark) * 0.62); display: block; width: calc(100% - var(--mark) * 1.24); height: calc(100% - var(--mark) * 1.24); border-radius: 4px; background: transparent; cursor: pointer; }
				.pair { position: absolute; z-index: 1; display: flex; }
				.pair.up, .pair.down { left: 50%; transform: translateX(-50%); }
				.pair.up { top: 0; }
				.pair.down { bottom: 0; }
				.pair.left, .pair.right { top: 50%; flex-direction: column; transform: translateY(-50%); }
				.pair.left { left: 0; }
				.pair.right { right: 0; }
				button.turn, button.nudge, button.hub {
					box-sizing: border-box;
					padding: 0;
					display: grid;
					place-items: center;
					width: var(--mark);
					height: var(--mark);
					min-width: 24px;
					min-height: 24px;
					background: var(--cad-panel-glass);
					color: var(--cad-text);
					border: 1px solid var(--cad-border);
					cursor: pointer;
					touch-action: none;
				}
				button.hub { position: absolute; z-index: 2; top: 6px; right: 6px; width: auto; min-width: 24px; height: 24px; padding: 0 8px; font: inherit; font-size: 12px; line-height: 1; white-space: nowrap; border-radius: 6px; background: var(--cad-inset); }
				button.turn:hover, button.nudge:hover, button.hub:hover, button.turn:active, button.nudge:active, button.hub:active { background: var(--cad-hover-strong); }
				button.turn:disabled { opacity: 0.35; cursor: default; }
				button.turn svg { width: 60%; height: 60%; }
				button.nudge svg { width: 60%; height: 60%; }
				.pair.up button.turn { border-radius: 40% 0 0 10%; }
				.pair.up button.nudge { border-radius: 0 40% 10% 0; }
				.pair.down button.turn { border-radius: 10% 0 0 40%; }
				.pair.down button.nudge { border-radius: 0 10% 40% 0; }
				.pair.left button.turn { border-radius: 40% 10% 0 0; }
				.pair.left button.nudge { border-radius: 0 0 10% 40%; }
				.pair.right button.turn { border-radius: 10% 40% 0 0; }
				.pair.right button.nudge { border-radius: 0 0 40% 10%; }
			</style>
			<button type="button" class="hub" @click=${(event: MouseEvent) => this.center(event)}>Center</button>
			<div class="compass">
				<canvas class="compass" width="154" height="154" @pointerdown=${(event: PointerEvent) => this.pickCompass(event)}></canvas>
				${['up', 'left', 'right', 'down'].map((direction) => html`
					<div class=${`pair ${direction}`}>
						<button type="button" class=${`turn ${direction}`} aria-label=${turnLabel(direction)} ?disabled=${!turning} @pointerdown=${(event: PointerEvent) => this.turn(event, direction)} @click=${(event: MouseEvent) => this.keyTurn(event, direction)}>${rotateArrow(direction)}</button>
						<button type="button" class=${`nudge ${direction}`} aria-label=${nudgeLabel(direction)} @pointerdown=${(event: PointerEvent) => this.nudge(event, direction)} @click=${(event: MouseEvent) => this.keyNudge(event, direction)}>${moveArrow(direction)}</button>
					</div>
				`)}
			</div>
		`;
	}

	propertyChanged() {
		this.updateTemplate();
	}

	/** Size the cube to the panel, using both width and height so a resize does not clip. */
	fitCube() {
		const style = getComputedStyle(this);
		const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
		const padY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
		const availW = this.clientWidth - padX;
		const availH = this.clientHeight - padY;

		if (availW < 16) return;
		const size = Math.max(72, Math.floor(availH > 16 ? Math.min(availW, availH) : availW));
		const panel = this.assignedSlot?.parentElement || this.parentElement;
		if (panel?.classList.contains('panel') && !panel.classList.contains('set')) {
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

	/** Keyboard activation turns the view. */
	keyTurn(event: MouseEvent, direction: string) {

		if (event.detail !== 0 || this.turning === false) return;
		const press = { button: 0, preventDefault() {}, stopPropagation() {} } as PointerEvent;
		this.turn(press, direction);
		window.dispatchEvent(new PointerEvent('pointerup', { button: 0, bubbles: true }));
	}

	/** Keyboard activation moves the workspace. */
	keyNudge(event: MouseEvent, direction: string) {

		if (event.detail !== 0) return;
		const press = { button: 0, preventDefault() {}, stopPropagation() {} } as PointerEvent;
		this.nudge(press, direction);
		window.dispatchEvent(new PointerEvent('pointerup', { button: 0, bubbles: true }));
	}

	turn(event: PointerEvent, direction: string) {

		if (event.button !== 0 || this.turning === false) return;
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

function turnLabel(direction: string): string {
	if (direction === 'up') return 'Tilt up 15 degrees';
	if (direction === 'down') return 'Tilt down 15 degrees';
	if (direction === 'left') return 'Turn left 15 degrees';
	return 'Turn right 15 degrees';
}

function nudgeLabel(direction: string): string {
	if (direction === 'up') return 'Move the view up';
	if (direction === 'down') return 'Move the view down';
	if (direction === 'left') return 'Move the view left';
	return 'Move the view right';
}

/** Circular arrow that turns the view. */
function rotateArrow(direction: string) {
	const clockwise = direction !== 'left';
	const spin = direction === 'up' ? -90 : direction === 'down' ? 90 : 0;
	const arc = clockwise ? 'M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8' : 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8';
	const head = clockwise ? 'M21 3v5h-5' : 'M3 3v5h5';
	return svg`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><g transform=${`rotate(${spin} 12 12)`}><path d="${arc}"/><path d="${head}"/></g></svg>`;
}

/** Chevron that moves the workspace. */
function moveArrow(direction: string) {
	const path = {
		up: 'M3.2 10.2 L8 4.6 L12.8 10.2',
		down: 'M3.2 5.8 L8 11.4 L12.8 5.8',
		left: 'M10.2 3.2 L4.6 8 L10.2 12.8',
		right: 'M5.8 3.2 L11.4 8 L5.8 12.8',
	}[direction];
	return svg`<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
}

if (!customElements.get('cad-orientation')) customElements.define('cad-orientation', CadOrientation);
