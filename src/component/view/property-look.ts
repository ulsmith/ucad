import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { CadDocument } from '@/types/document';
import { hideTip, showTip } from '@/library/tip';
import { bodyPaints, partName } from './properties-lib';

/**
 * @view @component CadViewPropertyLook
 *
 * Colour, grids, joints, and locked notes.
 */
export class CadPropertyLook extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewPropertyLook');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	colourMany(bodies: { id: string; name?: string; colour?: string }[]) {
		const first = (bodies[0].colour || '').toLowerCase();
		const current = bodies.every((body) => (body.colour || '').toLowerCase() === first) ? first : null;
		return html`
			<h2>Colour<cad-help .subject=${'Colour'} .text=${'Sets the colour of every selected body. Grey is the usual solid. Custom is any other colour.'}></cad-help></h2>
			${this.page.colourSwatches(current, (hex, name) => { for (const body of bodies) this.page.dispatchEvent(new CustomEvent('colour', { detail: { id: body.id, colour: hex, name }, bubbles: true })); })}
		`;
	}

	gridMany(bodies: { id: string; grids?: { xy?: boolean; xz?: boolean; yz?: boolean } }[]) {
		const row = (plane: 'xy' | 'xz' | 'yz', label: string) => {
			const flags = bodies.map((body) => plane === 'xy' ? body.grids?.xy !== false : !!body.grids?.[plane]);
			const all = flags.every(Boolean);
			const mixed = !all && flags.some(Boolean);
			return html`
				<label class="check">
					<input type="checkbox" .checked=${all} .indeterminate=${mixed} @change=${(event: Event) => {
						const on = (event.target as HTMLInputElement).checked;
						for (const body of bodies) this.page.dispatchEvent(new CustomEvent('grids', { detail: { id: body.id, plane, on }, bubbles: true }));
					}} />
					${label}
				</label>
			`;
		};
		return html`
			<h2>Workspace grids<cad-help .subject=${'Workspace grids'} .text=${'Planes through the origin of every selected body. Ground stays on until you turn it off.'}></cad-help></h2>
			${row('xy', 'Ground (XY)')}
			${row('xz', 'Front (XZ)')}
			${row('yz', 'Side (YZ)')}
		`;
	}

	jointSection(document: CadDocument | null, joint: { id: string; a: string; b: string; hinge?: { axis: 'x' | 'y' | 'z'; angle: number } }) {
		const ground = partName(document, joint.a);
		const driven = partName(document, joint.b);
		const hinge = joint.hinge;
		const send = (detail: { angle?: number; axis?: string; play?: boolean; clear?: boolean; seconds?: number }) => {
			this.page.dispatchEvent(new CustomEvent('hinge', { detail: { id: joint.id, ...detail }, bubbles: true, composed: true }));
		};
		const seconds = Math.max(0.2, Math.min(30, Number(this.page.playSeconds) || 3));
		const axisButton = (axis: 'x' | 'y' | 'z', label: string) => html`
			<button type="button" aria-pressed=${hinge?.axis === axis} @click=${() => send({ axis, play: false })}>${label}</button>
		`;
		const help = hinge
			? 'Play runs that angle over the play time. The grounded part stays put. This is the motion, not a stress result.'
			: 'Move either one and the other follows. A hinge swings the second part around the first. It is not a stress result.';
		return html`
			<h2>${hinge ? 'Hinge' : 'Joint'}<cad-help .subject=${hinge ? 'Hinge' : 'Joint'} .text=${help}></cad-help></h2>
			<p class="note">${hinge ? `${driven} swings around ${ground}.` : `Holds ${ground} and ${driven}.`}</p>
			${hinge ? html`
				<div class="choices">
					${axisButton('x', 'X')}
					${axisButton('y', 'Y')}
					${axisButton('z', 'Z')}
				</div>
				<cad-field .label=${'Angle'} .name=${'hinge-angle'} .unit=${'°'} .type=${'number'} .step=${'1'} .value=${String(hinge.angle)} @field=${(event: CustomEvent) => {
					event.stopPropagation();
					const angle = Number(event.detail.value);
					if (Number.isFinite(angle)) send({ angle, play: false });
				}}></cad-field>
				<cad-field .label=${'Play time'} .hint=${'How long the swing takes.'} .name=${'hinge-speed'} .unit=${'s'} .type=${'number'} .step=${'0.5'} .value=${String(seconds)} @field=${(event: CustomEvent) => {
					event.stopPropagation();
					const next = Number(event.detail.value);
					if (Number.isFinite(next)) this.page.playSeconds = Math.max(0.2, Math.min(30, next));
				}}></cad-field>
				<div class="choices">
					<button type="button" @click=${() => send({ play: true, seconds: Math.max(0.2, Math.min(30, Number(this.page.playSeconds) || 3)) })}>Play</button>
					<button type="button" @click=${() => send({ clear: true })}>Rigid joint</button>
				</div>
			` : html`
				<div class="choices">
					<button type="button" @click=${() => send({ play: true, seconds: Math.max(0.2, Math.min(30, Number(this.page.playSeconds) || 3)) })}>Hinge</button>
				</div>
			`}
		`;
	}

	lockedNote() {
		return html`
			<style>
				:host { display: block; box-sizing: border-box; width: 100%; min-width: 0; min-height: 0; overflow: auto; padding: 12px; }
				h2 { margin: 0 0 8px; font-size: 12px; letter-spacing: 0.04em; text-transform: uppercase; color: var(--cad-muted); }
				p.note { margin: 0; color: var(--cad-muted); font-size: 12px; }
			</style>
			<h2>Part</h2>
			<p class="note">${this.page.locked}</p>
		`;
	}

	colourChoices(body: { id: string; name?: string; colour?: string }, help = 'Colour is for this body. Grey is the usual solid. Custom is any other colour. The shape stays the same.') {
		return html`
			<h2>Colour<cad-help .subject=${'Colour'} .text=${help}></cad-help></h2>
			${this.page.colourSwatches((body.colour || '').toLowerCase(), (hex, name) => this.page.dispatchEvent(new CustomEvent('colour', { detail: { id: body.id, colour: hex, name }, bubbles: true })))}
		`;
	}

	colourSwatches(current: string | null, choose: (hex: string, name: string) => void) {
		const custom = !!current && !bodyPaints.some(([hex]) => hex === current);
		const ink = /^#[0-9a-f]{6}$/.test(current || '') ? current : '#b7c0cb';
		return html`
			<div class="swatches">
				${bodyPaints.map(([hex, name, paint]) => html`
					<button type="button" aria-label=${name} aria-pressed=${current !== null && (hex ? current === hex : !current) ? 'true' : 'false'} style=${`background:${paint}`} @pointerenter=${(event: PointerEvent) => showTip(event.currentTarget as HTMLElement, name)} @pointerleave=${() => hideTip()} @click=${() => choose(hex, name)}></button>
				`)}
				<label class="custom" aria-label="Custom colour" aria-pressed=${custom ? 'true' : 'false'} style=${custom ? `background:${current}` : ''} @pointerenter=${(event: PointerEvent) => showTip(event.currentTarget as HTMLElement, 'Custom')} @pointerleave=${() => hideTip()}>
					<input type="color" aria-label="Custom colour" .value=${ink || '#b7c0cb'} @click=${(event: Event) => event.stopPropagation()} @change=${(event: Event) => {
						const hex = String((event.target as HTMLInputElement).value || '').toLowerCase();
						if (/^#[0-9a-f]{6}$/.test(hex)) choose(hex, hex);
					}} />
				</label>
			</div>
		`;
	}

	gridChoices(body: { id: string; grids?: { xy?: boolean; xz?: boolean; yz?: boolean } }) {
		const grids = body.grids || {};
		const on = (plane: 'xy' | 'xz' | 'yz') => plane === 'xy' ? grids.xy !== false : !!grids[plane];
		const row = (plane: 'xy' | 'xz' | 'yz', label: string) => html`
			<label class="check">
				<input type="checkbox" .checked=${on(plane)} @change=${(event: Event) => this.page.dispatchEvent(new CustomEvent('grids', { detail: { id: body.id, plane, on: (event.target as HTMLInputElement).checked }, bubbles: true }))} />
				${label}
			</label>
		`;
		return html`
			<h2>Workspace grids<cad-help .subject=${'Workspace grids'} .text=${'Planes through the origin. Ground stays on until you turn it off.'}></cad-help></h2>
			${row('xy', 'Ground (XY)')}
			${row('xz', 'Front (XZ)')}
			${row('yz', 'Side (YZ)')}
		`;
	}
}

if (!customElements.get('cad-property-look')) customElements.define('cad-property-look', CadPropertyLook);
