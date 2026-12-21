import CustomHTMLElement from 'custom-web-component';
import { html, svg } from 'lit-html';
import { isMovableSolid, solidMates } from '@/library/localShape';
import { formatMeasure } from '@/kernel/measure';
import { matchThreadSize, threadSizes } from '@/kernel/threadSizes';
import { posedSketchFrame, sketchPose } from '@/kernel/sketchPose';
import { fieldMark, shareFields, SharedField, SharedInput, SharedKind } from './sharedFields';
import { closedItem, constraintHosts, constraintLabel, constraintName, findConstraint, findItem, isCombo, itemAngle, itemConstraints, itemFields, itemKey, itemLength, itemName, itemRef, kindName, nestedItems, ownedBy, readField } from '@/library/sketchItems';
import { CadDocument, Feature, SketchItem } from '@/types/document';
import { hideTip, showTip } from '@/library/tip';
import '../common/field';
import '../common/help';
import '../common/select';

/**
 * @view @component CadViewProperties
 *
 * Sizes for the feature selected in the tree.
 * Several selected parts show only the values they all have, and an edit sets each of them.
 */
/** Empty hex clears a saved colour and shows the usual grey. The third value is the swatch ink. */
const bodyPaints: [string, string, string][] = [
	['', 'Grey', '#b7c0cb'],
	['#f4f6f8', 'White', '#f4f6f8'],
	['#8b95a1', 'Silver', '#8b95a1'],
	['#4a5560', 'Slate', '#4a5560'],
	['#1e242b', 'Black', '#1e242b'],
	['#2a4bff', 'Blue', '#2a4bff'],
	['#5aa6ff', 'Sky', '#5aa6ff'],
	['#1a3a8a', 'Navy', '#1a3a8a'],
	['#14a3c7', 'Cyan', '#14a3c7'],
	['#0f8f86', 'Teal', '#0f8f86'],
	['#148f3f', 'Green', '#148f3f'],
	['#6fae2c', 'Lime', '#6fae2c'],
	['#d4a017', 'Yellow', '#d4a017'],
	['#e07a1f', 'Orange', '#e07a1f'],
	['#c45c4a', 'Red', '#c45c4a'],
	['#a32020', 'Crimson', '#a32020'],
	['#d45d8c', 'Pink', '#d45d8c'],
	['#5b2dcc', 'Purple', '#5b2dcc'],
	['#8b5a32', 'Brown', '#8b5a32'],
	['#c4a06a', 'Tan', '#c4a06a'],
];

const plateLabels: Record<string, string> = {
	width: 'Width',
	depth: 'Depth',
	thickness: 'Thickness',
	hole: 'Hole',
	fillet: 'Fillet',
	rib: 'Rib',
	chamfer: 'Chamfer',
	spacing: 'Spacing',
};

class CadProperties extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewProperties');
		this.document = null;
		this.selected = '';
		this.picked = [];
		this.error = '';
		this.people = [];
		this.owner = false;
		this.shareEmail = '';
		this.playSeconds = 3;
		this.edgeMarks = [];
		this.openPose = ['position'];
		this.openHeld = false;
		this.locked = '';
	}

	static get observedProperties() {
		return ['document', 'selected', 'picked', 'error', 'live', 'openPose', 'openHeld', 'people', 'owner', 'playSeconds', 'edgeMarks', 'locked'];
	}

	static template(this: CadProperties) {
		if (this.locked) return this.lockedNote();
		const document = this.document as CadDocument | null;
		const feature = document?.features?.find((item) => item.id === this.selected);
		const body = document?.bodies?.find((item) => item.id === this.selected);
		const instance = document?.instances?.find((item) => item.id === this.selected);
		const joint = document?.joints?.find((item) => item.id === this.selected);
		const held = findConstraint(document, this.selected);
		const tied = document?.constraints?.find((item) => item.id === this.selected || String(this.selected || '').startsWith(`${item.id}@`));
		const part = findItem(document, this.selected);
		const fields = feature ? selectionFields(document, feature) : body ? placementFields(body.id) : instance ? instanceFields(instance.id) : [];
		const sizes = fields.filter(([, , key]) => !positionField(key));
		const places = fields.filter(([, , key]) => positionField(key));
		const shown = new Set(fields.map((field) => field[2]));
		const used = referencedParameters(document);
		const named = ['width', 'depth', 'thickness', 'hole', 'fillet', 'rib', 'chamfer', 'spacing'].filter((name) => document?.parameters?.[name] !== undefined && used.has(name) && !shown.has(name));
		const many = this.manyIds();
		return html`
			<style>
				:host { display: block; box-sizing: border-box; width: 100%; min-width: 0; min-height: 0; overflow: auto; padding: 12px; scrollbar-width: thin; scrollbar-color: var(--cad-border) transparent; }
				h2 { display: flex; align-items: center; gap: 6px; margin: 14px 0 8px; font-size: 12px; letter-spacing: 0.04em; text-transform: uppercase; color: var(--cad-muted); }
				h2:first-child { margin-top: 0; }
				.fold-row { display: flex; align-items: center; gap: 6px; margin: 14px 0 8px; }
				.fold-row button.fold { flex: none; width: auto; margin: 0; }
				.fold-row .tally { margin-left: auto; }
				button.fold {
					display: flex;
					align-items: center;
					gap: 6px;
					width: 100%;
					margin: 14px 0 8px;
					padding: 0;
					background: none;
					border: 0;
					color: var(--cad-muted);
					font: inherit;
					font-size: 12px;
					letter-spacing: 0.04em;
					text-transform: uppercase;
					text-align: left;
					cursor: pointer;
				}
				button.fold:hover { color: var(--cad-text); }
				button.fold .twist { width: 14px; flex: none; }
				.tally {
					flex: none;
					min-width: 16px;
					padding: 0 5px;
					border-radius: 8px;
					background: var(--cad-hover);
					color: var(--cad-muted);
					font-size: 11px;
					line-height: 16px;
					text-align: center;
					letter-spacing: 0;
					text-transform: none;
				}
				.held-row { display: flex; align-items: center; gap: 6px; margin: 0 0 6px; }
				.held-row button {
					background: transparent;
					color: var(--cad-text);
					border: 1px solid var(--cad-border);
					border-radius: 4px;
					padding: 4px 8px;
					font: inherit;
					font-size: 12px;
					cursor: pointer;
				}
				.held-row button.name { flex: 1; min-width: 0; padding: 4px 0; border: 0; text-align: left; }
				p.error { color: var(--cad-error); }
				p.note { margin: 0 0 8px; color: var(--cad-muted); font-size: 12px; }
				p.note cad-help { margin-left: 8px; }
				.edges { display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; }
				.edges .edge { display: flex; flex-direction: column; gap: 6px; }
				.edges .row { display: flex; align-items: stretch; gap: 8px; }
				.edges .row.more { padding-left: 21px; }
				.edges cad-select { flex: 1; min-width: 0; min-height: 32px; background: var(--cad-inset); border: 1px solid var(--cad-border); border-radius: 4px; }
				.edges .tick { width: 13px; flex: none; }
				.edges .row input { margin: 0; align-self: center; }
				.edges .row cad-field { flex: 1; min-width: 0; margin: 0; }
				.edges button.trash {
					flex: none;
					display: grid;
					place-items: center;
					width: 32px;
					padding: 0;
				}
				.edges button.trash svg { display: block; width: 14px; height: 14px; }
				.edges button {
					box-sizing: border-box;
					background: transparent;
					color: var(--cad-text);
					border: 1px solid var(--cad-border);
					border-radius: 4px;
					padding: 6px 8px;
					font: inherit;
					font-size: 12px;
					cursor: pointer;
				}
				.layers { margin-bottom: 14px; padding-bottom: 12px; border-bottom: 1px solid var(--cad-line); }
				.layers header { display: flex; align-items: center; justify-content: space-between; }
				.layers header h2 { margin: 0; }
				.choices { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 8px; }
				.choices button {
					background: transparent;
					color: var(--cad-text);
					border: 1px solid var(--cad-border);
					border-radius: 4px;
					padding: 4px 8px;
					font: inherit;
					font-size: 12px;
					cursor: pointer;
				}
				.choices button[aria-pressed='true'] { color: var(--cad-accent); border-color: var(--cad-accent); }
				.size {
					display: grid;
					grid-template-columns: 6.25rem minmax(0, 1fr);
					align-items: stretch;
					width: 100%;
					box-sizing: border-box;
					margin: 0 0 8px;
					background: var(--cad-inset);
					border: 1px solid var(--cad-border);
					border-radius: 4px;
					overflow: hidden;
				}
				.size:focus-within { border-color: var(--cad-accent); }
				.size span {
					display: flex;
					align-items: center;
					gap: 4px;
					padding: 0 8px;
					color: var(--cad-muted);
					font-size: 12px;
					border-right: 1px solid var(--cad-border);
				}
				.check { display: flex; align-items: center; gap: 8px; margin: 0 0 6px; color: var(--cad-text); font-size: 13px; }
				.check input { margin: 0; }
				.swatches { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 8px; }
				.swatches button, .swatches label.custom { width: 22px; height: 22px; padding: 0; border-radius: 4px; border: 1px solid var(--cad-border); cursor: pointer; box-sizing: border-box; }
				.swatches button[aria-pressed='true'], .swatches label.custom[aria-pressed='true'] { outline: 2px solid var(--cad-accent); outline-offset: 1px; }
				.swatches label.custom { position: relative; display: block; overflow: hidden; background: conic-gradient(#c45c4a, #e07a1f, #d4a017, #6fae2c, #14a3c7, #2a4bff, #5b2dcc, #c45c4a); }
				.swatches label.custom input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; padding: 0; border: 0; opacity: 0; cursor: pointer; }
				dl.facts { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; margin: 0 0 10px; font-size: 12px; }
				dl.facts dt { color: var(--cad-muted); }
				dl.facts dd { margin: 0; color: var(--cad-text); }
				.config-row { display: flex; align-items: center; gap: 6px; margin: 0 0 6px; }
				.config-row input { flex: 1; min-width: 0; box-sizing: border-box; background: var(--cad-inset); color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 4px 8px; font: inherit; font-size: 13px; }
				.config-row button { box-sizing: border-box; background: transparent; color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 4px 8px; font: inherit; font-size: 12px; cursor: pointer; }
				.config-row button[aria-pressed='true'] { color: var(--cad-accent); border-color: var(--cad-accent); }
				.layers header button { box-sizing: border-box; background: transparent; color: var(--cad-text); border: 1px solid var(--cad-border); border-radius: 4px; padding: 4px 8px; font: inherit; font-size: 12px; cursor: pointer; }
			</style>
			${many.length > 1 ? this.multiBody(document, many) : html`
			${this.live ? html`<section class="layers"><h2>Live</h2><p class="note">${this.live}</p></section>` : ''}
			${named.length ? html`
				<section class="layers">
					<h2>Parameters<cad-help .subject=${'Parameters'} .text=${'Shared sizes. Another feature in this part uses them.'}></cad-help></h2>
					${named.map((name) => html`
						<cad-field .label=${plateLabels[name] || name} .name=${name} .unit=${'mm'} .type=${'number'} .step=${'1'} .value=${String(document?.parameters?.[name] ?? '')} @field=${(event: CustomEvent) => this.parameter(event)}></cad-field>
					`)}
				</section>
			` : ''}
			${held ? this.constraintSection(document as CadDocument, held.sketch, held.constraint) : tied ? this.tieSection(document as CadDocument, tied) : part ? this.itemSection(document as CadDocument, part.sketch, part.item) : joint ? this.jointSection(document, joint) : feature?.type === 'sketch' ? this.sketchSummary(document as CadDocument, feature) : html`
				<h2>${feature ? featureTitle(feature) : body ? 'Body' : instance ? 'Part' : 'Selection'}${feature ? featureHelp(feature) : ''}</h2>
				${feature ? html`<p class="note">${feature.name || feature.id}</p>` : body ? html`<p class="note">${body.name || body.id}</p>` : instance ? html`<p class="note">${instance.name || instance.id}</p>${heldNote(document, instance.id)}<p class="note">Position, turn, and colour stay in this assembly. Open the part to change its shape.</p>` : html`<p class="note">${grouped(document, this.selected) ? 'That is a group. Pick a part to edit its size.' : 'Select a part to see its size.'}</p>`}
			`}
			${feature && feature.type !== 'sketch' ? this.tieFold(document as CadDocument, feature.id) : ''}
			${feature?.type === 'sketch' && fields.length ? html`<h2>Dimensions</h2>` : ''}
			${feature?.type === 'thread' ? this.threadChoices(feature) : ''}
			${feature && (feature.type === 'cylinder' || feature.type === 'sphere' || feature.type === 'cone' || feature.type === 'tube') ? this.ovalChoice(feature) : ''}
			${feature?.type === 'slice' ? this.sliceAxis(feature) : ''}
			${feature?.type === 'extrude' && feature.extent === 'both' ? html`<p class="note">Both ways from the sketch.</p>` : ''}
			${feature?.type === 'extrude' && feature.extent === 'face' ? html`<p class="note">Stops on ${feature.until || 'the picked face'}.</p>` : ''}
			${feature?.type === 'loft' && loftSpans(document, feature) ? html`<p class="note">Runs from ${(feature.sketches || []).join(' to ')}${feature.guide ? `, along ${feature.guide}` : ''}.<cad-help .subject=${'Loft'} .text=${'Move a sketch to change where the loft passes.'}></cad-help></p>` : ''}
			${sizes.map((field) => this.field(document, field))}
			${feature?.type === 'slice' ? this.slicePivot(feature) : ''}
			${feature && (feature.type === 'fillet' || feature.type === 'chamfer') ? this.edgeList(feature) : ''}
			${feature && feature.type !== 'sketch' && feature.type !== 'fillet' && feature.type !== 'chamfer' && feature.type !== 'import' && feature.type !== 'sheet' && feature.type !== 'slice' && !sizes.length ? html`<p class="note">This feature has no size to edit.</p>` : ''}
			${this.poseSection(document, places)}
			${instance ? this.colourChoices(instance, 'Colour is for this part in the assembly. The part file stays as it is. Grey uses the colours saved on the part. Custom is any other colour.') : ''}
			${body ? this.colourChoices(body) : ''}
			${body ? this.gridChoices(body) : ''}
			`}
		`;
	}

	manyIds(): string[] {
		const ids = [...new Set(((this.picked || []) as unknown[]).map((id) => String(id || '')).filter(Boolean))];
		return ids.length > 1 ? ids : [];
	}

	multiBody(document: CadDocument | null, ids: string[]) {
		if (!document) return html`<h2>Selection</h2><p class="note">Select a part to see its size.</p>`;
		const shared = shareFields(ids.map((id) => editsFor(document, id)));
		const texts = shared.filter((field) => field.kind === 'text');
		const sizes = shared.filter((field) => field.kind === 'value');
		const places = shared.filter((field) => field.kind === 'position' || field.kind === 'pivot' || field.kind === 'rotate');
		const threads = threadsOf(document, ids);
		const bodies = bodiesOf(document, ids);
		const names = ids.map((id) => selectionLabel(document, id));
		const list = names.length <= 4 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`;
		const shown = shared.length > 0 || !!threads || !!bodies;
		return html`
			<h2>Selection<cad-help .subject=${'Selection'} .text=${'Only a value that every selected part has is shown. A blank box means those parts differ. The value you type is set on each of them.'}></cad-help></h2>
			<p class="note">${ids.length} selected: ${list}</p>
			${threads ? this.threadShared(threads) : ''}
			${texts.map((field) => this.sharedInput(field, ids.length))}
			${sizes.map((field) => this.sharedInput(field, ids.length))}
			${this.sharedPose(places, ids.length)}
			${bodies ? this.colourMany(bodies) : ''}
			${bodies ? this.gridMany(bodies) : ''}
			${shown ? '' : html`<p class="note">These parts share nothing you can edit.</p>`}
		`;
	}

	sharedInput(field: SharedField, count: number) {
		const text = field.kind === 'text';
		const step = field.unit === 'mm' || field.unit === '°' || field.unit === '' || field.unit === '%' ? '1' : '0.1';
		return html`<cad-field .label=${field.label} .name=${field.id} .unit=${field.unit} .hint=${field.hint} .type=${text ? 'text' : 'number'} .step=${text ? '' : step} .placeholder=${field.mixed ? 'Mixed' : ''} .value=${field.value} @field=${(event: CustomEvent) => {
			this.dispatchEvent(new CustomEvent('shared', { detail: { names: field.keys, value: event.detail.value, label: field.label, count }, bubbles: true }));
		}}></cad-field>`;
	}

	sharedPose(fields: SharedField[], count: number) {
		const sketch = fields.some((field) => field.keys.some((key) => key.startsWith('sketchpose:')));
		const groups: [string, string, string, SharedField[]][] = [
			['position', 'Position', sketch ? 'Right-click the sketch and choose Move to drag it. Up and down step the focused number. Shift steps further.' : 'Up and down step the focused number. Shift steps further. A ghost follows, and the part draws when you pause.', fields.filter((field) => field.kind === 'position')],
			['pivot', 'Pivot', 'How far the turn point sits from the centre. The part stays put until the next turn.', fields.filter((field) => field.kind === 'pivot')],
			['rotate', 'Rotate', 'Rx, Ry and Rz turn around the pivot. Zero pivot keeps the centre.', fields.filter((field) => field.kind === 'rotate')],
		];
		const present = groups.filter((group) => group[3].length);
		if (!present.length) return '';
		const open = new Set<string>(this.openPose || ['position']);
		return html`
			${present.map(([id, title, note, rows]) => {
				const shown = open.has(id);
				return html`
					<div class="fold-row">
						<button class="fold" type="button" aria-expanded=${shown ? 'true' : 'false'} aria-label=${shown ? `Collapse ${title}` : `Expand ${title}`} @click=${() => this.togglePose(id)}>
							<span class="twist">${shown ? '▾' : '▸'}</span>${title}
						</button>
						<cad-help .subject=${title} .text=${note}></cad-help>
					</div>
					${shown ? rows.map((field) => this.sharedInput(field, count)) : ''}
				`;
			})}
		`;
	}

	threadShared(features: Feature[]) {
		const document = this.document as CadDocument | null;
		const forms = features.map((feature) => String(Math.round(Number(document?.parameters?.[`${feature.id}.form`]) || 0)));
		const hands = features.map((feature) => (Number(document?.parameters?.[`${feature.id}.hand`]) < 0 ? '-1' : '1'));
		const sizes = features.map((feature) => threadSizeId(document, feature));
		const form = forms.every((value) => value === forms[0]) ? forms[0] : '__mixed__';
		const hand = hands.every((value) => value === hands[0]) ? hands[0] : '__mixed__';
		const size = sizes.every((value) => value === sizes[0]) ? sizes[0] : '__mixed__';
		const types = ['V', 'Trapezoid', 'Square', 'Buttress', 'Round'];
		const seriesName: Record<string, string> = { metric: 'Metric', unc: 'American coarse (UNC)', unf: 'American fine (UNF)' };
		const options = [{ value: '', label: 'Custom', group: '' }, ...threadSizes.map((item) => ({ value: item.id, label: item.name, group: seriesName[item.series] || item.series }))];
		return html`
			<label class="size">
				<span>Size<cad-help .subject=${'Size'} .text=${'M5 or 1/4-20 fills the diameter, pitch, and cut depth of every selected thread. Custom keeps whatever you type.'}></cad-help></span>
				<cad-select .label=${'Thread size'} .value=${size} .options=${options} @pick=${(event: CustomEvent) => { for (const feature of features) this.chooseSize(feature, String(event.detail.value || '')); }}></cad-select>
			</label>
			<label class="size">
				<span>Profile</span>
				<cad-select .label=${'Thread profile'} .value=${form} .options=${types.map((label, index) => ({ value: String(index), label }))} @pick=${(event: CustomEvent) => { for (const feature of features) this.chooseThread(feature, Number(event.detail.value)); }}></cad-select>
			</label>
			<label class="size">
				<span>Hand</span>
				<cad-select .label=${'Thread hand'} .value=${hand} .options=${[{ value: '1', label: 'Right' }, { value: '-1', label: 'Left' }]} @pick=${(event: CustomEvent) => { for (const feature of features) this.chooseHand(feature.id, Number(event.detail.value)); }}></cad-select>
			</label>
		`;
	}

	colourMany(bodies: { id: string; name?: string; colour?: string }[]) {
		const first = (bodies[0].colour || '').toLowerCase();
		const current = bodies.every((body) => (body.colour || '').toLowerCase() === first) ? first : null;
		return html`
			<h2>Colour<cad-help .subject=${'Colour'} .text=${'Sets the colour of every selected body. Grey is the usual solid. Custom is any other colour.'}></cad-help></h2>
			${this.colourSwatches(current, (hex, name) => { for (const body of bodies) this.dispatchEvent(new CustomEvent('colour', { detail: { id: body.id, colour: hex, name }, bubbles: true })); })}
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
						for (const body of bodies) this.dispatchEvent(new CustomEvent('grids', { detail: { id: body.id, plane, on }, bubbles: true }));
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
			this.dispatchEvent(new CustomEvent('hinge', { detail: { id: joint.id, ...detail }, bubbles: true, composed: true }));
		};
		const seconds = Math.max(0.2, Math.min(30, Number(this.playSeconds) || 3));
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
					if (Number.isFinite(next)) this.playSeconds = Math.max(0.2, Math.min(30, next));
				}}></cad-field>
				<div class="choices">
					<button type="button" @click=${() => send({ play: true, seconds: Math.max(0.2, Math.min(30, Number(this.playSeconds) || 3)) })}>Play</button>
					<button type="button" @click=${() => send({ clear: true })}>Rigid joint</button>
				</div>
			` : html`
				<div class="choices">
					<button type="button" @click=${() => send({ play: true, seconds: Math.max(0.2, Math.min(30, Number(this.playSeconds) || 3)) })}>Hinge</button>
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
			<p class="note">${this.locked}</p>
		`;
	}

	colourChoices(body: { id: string; name?: string; colour?: string }, help = 'Colour is for this body. Grey is the usual solid. Custom is any other colour. The shape stays the same.') {
		return html`
			<h2>Colour<cad-help .subject=${'Colour'} .text=${help}></cad-help></h2>
			${this.colourSwatches((body.colour || '').toLowerCase(), (hex, name) => this.dispatchEvent(new CustomEvent('colour', { detail: { id: body.id, colour: hex, name }, bubbles: true })))}
		`;
	}

	/** Preset swatches, plus a picker for any other hex colour. Empty current means the colours differ. */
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
				<input type="checkbox" .checked=${on(plane)} @change=${(event: Event) => this.dispatchEvent(new CustomEvent('grids', { detail: { id: body.id, plane, on: (event.target as HTMLInputElement).checked }, bubbles: true }))} />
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

	propertyChanged(name?: string) {
		if (name === 'selected' || name === 'document') this.keepEdgeMarks();
		if (name === 'selected') this.openHeld = false;
		this.updateTemplate();
	}

	/** Sketch facts, and the constraints on that sketch. */
	sketchSummary(document: CadDocument, sketch: Feature) {
		const shapes = closedShapes(sketch);
		const size = sketchSize(sketch);
		const users = (document.features || []).filter((item) => item.sketch === sketch.id || (item.type === 'loft' && (item.sketches || []).includes(sketch.id)));
		const constraints = sketch.constraints || [];
		const poseFields: [string, string, string, string][] = [
			['x', 'X', `sketchpose:${sketch.id}:x`, 'mm'],
			['y', 'Y', `sketchpose:${sketch.id}:y`, 'mm'],
			['z', 'Z', `sketchpose:${sketch.id}:z`, 'mm'],
			['rx', 'Rx', `sketchpose:${sketch.id}:rx`, '°'],
			['ry', 'Ry', `sketchpose:${sketch.id}:ry`, '°'],
			['rz', 'Rz', `sketchpose:${sketch.id}:rz`, '°'],
		];
		addPivot(poseFields, sketch.id);
		return html`
			<h2>Sketch</h2>
			<p class="note">${sketch.name || sketch.id}</p>
			<dl class="facts">
				<dt>Plane</dt><dd>${planeName(sketch.plane)}</dd>
				<dt>Contents</dt><dd>${contentsLabel(sketch)}</dd>
				<dt>Closed shapes</dt><dd>${shapes ? `${shapes}, ready to extrude` : 'None yet'}</dd>
				${size ? html`<dt>Size</dt><dd>${size}</dd>` : ''}
				<dt>Constraints</dt><dd>${constraints.length ? `${constraints.length}${sketch.free === 0 ? ', fully defined' : ''}` : 'None yet. Add them from the Constraints menu.'}</dd>
			</dl>
			${constraints.map((constraint) => html`
				<div class="held-row">
					<button class="name" type="button" @click=${() => this.showHeld(sketch.id, String(constraint.id || ''))}>${constraintName(constraint, document.parameters || {})}</button>
				</div>
			`)}
			<dl class="facts">
				<dt>Used by</dt><dd>${users.length ? users.map((item) => item.name || item.id).join(', ') : 'Nothing yet'}</dd>
			</dl>
			${this.poseSection(document, poseFields)}
		`;
	}

	/** One sketch constraint, with its size when it has one. */
	constraintSection(document: CadDocument, sketch: Feature, constraint: { id?: string; type: string; a?: string; b?: string; line?: string; point?: string; value?: number | string }) {
		const key = typeof constraint.value === 'string' ? constraint.value : '';
		const unit = constraint.type === 'angle' ? '°' : 'mm';
		const value = key ? document.parameters?.[key] : constraint.value;
		return html`
			<h2>${constraint.type === 'distance' && !constraint.b ? 'Diameter' : constraintLabel(constraint.type)}</h2>
			<p class="note">${constraintName(constraint, document.parameters || {})} in ${sketch.name || sketch.id}</p>
			${key && Number.isFinite(value) ? html`<cad-field .label=${constraint.type === 'angle' ? 'Angle' : constraint.b ? 'Distance' : 'Diameter'} .name=${key} .unit=${unit} .type=${'number'} .step=${'1'} .value=${String(value)} @field=${(event: CustomEvent) => this.parameter(event)}></cad-field>` : ''}
			<div class="choices">
				<button type="button" @click=${() => this.dropHeld(sketch.id, String(constraint.id || ''))}>${constraint.type === 'coincident' ? 'Detach' : 'Remove'}</button>
			</div>
		`;
	}

	/** One solid constraint, with the gap when it has one. */
	tieSection(document: CadDocument, tie: { id: string; type: string; a: string; b?: string; value?: string }) {
		const first = document.features?.find((item) => item.id === tie.a);
		const second = tie.b ? document.features?.find((item) => item.id === tie.b) : undefined;
		const key = tie.value || '';
		return html`
			<h2>${tie.type === 'lock' ? 'Lock position' : constraintLabel(tie.type)}</h2>
			<p class="note">${tie.type === 'lock' ? `Holds ${first?.name || tie.a}.` : `${first?.name || tie.a} stays. ${second?.name || tie.b} moves.`}</p>
			${key && document.parameters?.[key] !== undefined ? html`<cad-field .label=${'Gap'} .name=${key} .unit=${'mm'} .type=${'number'} .step=${'1'} .value=${String(document.parameters[key])} @field=${(event: CustomEvent) => this.parameter(event)}></cad-field>` : ''}
			<div class="choices">
				<button type="button" @click=${() => this.dropHeld('', tie.id)}>Remove</button>
			</div>
		`;
	}

	/** Asks the workspace to remove the selected constraint. */
	dropHeld(sketchId: string, id: string) {
		if (!id) return;
		this.dispatchEvent(new CustomEvent('drop', { detail: { sketch: sketchId, id }, bubbles: true }));
	}

	poseSection(document: CadDocument | null, fields: [string, string, string, string][]) {
		const sketch = fields.some((field) => String(field[2]).startsWith('sketchpose:'));
		const groups: [string, string, string, [string, string, string, string][]][] = [
			['position', 'Position', sketch ? 'Right-click the sketch and choose Move to drag it. Up and down step the focused number. Shift steps further.' : 'Up and down step the focused number. Shift steps further. A ghost follows, and the part draws when you pause.', fields.filter((field) => poseKind(field[2]) === 'position')],
			['pivot', 'Pivot', 'How far the turn point sits from the centre. The part stays put until the next turn.', fields.filter((field) => poseKind(field[2]) === 'pivot')],
			['rotate', 'Rotate', 'Rx, Ry and Rz turn around the pivot. Zero pivot keeps the centre.', fields.filter((field) => poseKind(field[2]) === 'rotate')],
		];
		const present = groups.filter((group) => group[3].length);
		if (!present.length) return '';
		const open = new Set<string>(this.openPose || ['position']);
		return html`
			${present.map(([id, title, note, rows]) => {
				const shown = open.has(id);
				return html`
					<div class="fold-row">
						<button class="fold" type="button" aria-expanded=${shown ? 'true' : 'false'} aria-label=${shown ? `Collapse ${title}` : `Expand ${title}`} @click=${() => this.togglePose(id)}>
							<span class="twist">${shown ? '▾' : '▸'}</span>${title}
						</button>
						<cad-help .subject=${title} .text=${note}></cad-help>
					</div>
					${shown ? rows.map((field) => this.field(document, field)) : ''}
				`;
			})}
		`;
	}

	togglePose(id: string) {
		const open = new Set<string>(this.openPose || ['position']);
		if (open.has(id)) open.delete(id);
		else open.add(id);
		this.openPose = [...open];
	}

	itemSection(document: CadDocument, sketch: Feature, item: SketchItem) {
		const parameters = document.parameters || {};
		const operands = isCombo(item)
			? [item.target, ...(item.tools || [])].map((id) => sketch.items?.find((entry) => entry.id === id)).filter((entry): entry is SketchItem => !!entry)
			: [];
		const joins: Record<string, string> = { merge: 'Adds', diff: 'Cuts away', intersect: 'Keeps the overlap with' };
		const along = item.kind === 'line' || item.kind === 'arc' || item.kind === 'curve';
		const angle = item.kind === 'rectangle' || item.kind === 'polygon' ? null : itemAngle(sketch, item, parameters);
		const step = (unit: string) => (unit === 'mm' || unit === '°' || unit === '' || unit === '%' ? '1' : '0.1');
		return html`
			<h2>${kindName(item.kind)}<cad-help .subject=${kindName(item.kind)} .text=${itemNote(item)}></cad-help></h2>
			<p class="note">${itemName(item)} in ${sketch.name || sketch.id}</p>
			${operands.length || along ? html`
				<dl class="facts">
					${operands.length ? html`<dt>Keeps</dt><dd>${itemName(operands[0])}</dd><dt>${joins[item.kind]}</dt><dd>${operands.slice(1).map(itemName).join(', ')}</dd>` : ''}
					${along ? html`<dt>${item.kind === 'arc' ? 'Chord' : 'Length'}</dt><dd>${itemLength(sketch, item, parameters)} mm</dd>` : ''}
				</dl>
			` : ''}
			${item.kind === 'text' ? html`<cad-field .label=${'Letters'} .name=${`letters:${sketch.id}:${item.id}`} .type=${'text'} .value=${item.text || ''} @field=${(event: CustomEvent) => this.parameter(event)}></cad-field>` : ''}
			${itemFields(item.kind, item.count).map(([field, label, unit, hint]) => {
				const key = itemKey(sketch.id, item.id, field);
				return html`<cad-field .label=${label} .name=${key} .unit=${unit} .hint=${hint || ''} .type=${'number'} .step=${step(unit)} .value=${String(readField(parameters, sketch.id, item.id, field))} @field=${(event: CustomEvent) => this.parameter(event)}></cad-field>`;
			})}
			${angle === null ? '' : html`<cad-field .label=${'Angle'} .name=${`turn:${sketch.id}:${item.id}`} .unit=${'°'} .type=${'number'} .step=${'1'} .value=${String(angle)} @field=${(event: CustomEvent) => this.parameter(event)}></cad-field>`}
			${this.heldFold(itemConstraints(sketch, item.id).map((constraint) => ({
				id: String(constraint.id),
				name: constraintName(constraint, parameters),
				sketch: sketch.id,
				drop: constraint.type === 'coincident' ? 'Detach' : 'Remove',
			})))}
		`;
	}

	/** Solid constraints on this feature, collapsed until opened. */
	tieFold(document: CadDocument, featureId: string) {
		const ties = (document.constraints || []).filter((tie) => tie.a === featureId || tie.b === featureId);
		return this.heldFold(ties.map((tie) => ({
			id: tie.id,
			name: tie.type === 'lock' ? 'Lock position' : constraintLabel(tie.type),
			sketch: '',
			drop: 'Remove',
		})));
	}

	/** Constraints on the selection. The list stays shut until the title is opened. */
	heldFold(rows: { id: string; name: string; sketch: string; drop: string }[]) {
		if (!rows.length) return '';
		const open = !!this.openHeld;
		return html`
			<div class="fold-row">
				<button class="fold" type="button" aria-expanded=${open ? 'true' : 'false'} aria-label=${open ? 'Collapse Constraints' : 'Expand Constraints'} @click=${() => this.toggleHeld()}>
					<span class="twist">${open ? '▾' : '▸'}</span>Constraints
				</button>
				<cad-help .subject=${'Constraints'} .text=${'Rules that hold this shape or solid. The number is how many it has. Click a name to highlight every shape it holds. Remove takes the constraint off every shape it holds.'}></cad-help>
				<span class="tally">${rows.length}</span>
			</div>
			${open ? rows.map((row) => html`
				<div class="held-row">
					<button class="name" type="button" @click=${() => this.showHeld(row.sketch, row.id)}>${row.name}</button>
					<button type="button" @click=${() => this.dropHeld(row.sketch, row.id)}>${row.drop}</button>
				</div>
			`) : ''}
		`;
	}

	/** Opens or shuts the constraints list on the selected shape or solid. */
	toggleHeld() {
		this.openHeld = !this.openHeld;
	}

	/** Highlights every shape a constraint holds, without leaving the current properties. */
	showHeld(sketchId: string, id: string) {
		const document = this.document as CadDocument | null;
		if (!document || !id) return;
		let ids: string[] = [];
		if (sketchId) {
			const sketch = document.features?.find((feature) => feature.id === sketchId);
			const constraint = sketch?.constraints?.find((item) => item.id === id);
			if (sketch && constraint) ids = constraintHosts(sketch, constraint).map((itemId) => itemRef(sketch.id, itemId));
		} else {
			const tie = document.constraints?.find((item) => item.id === id);
			if (tie) ids = [tie.a, tie.b].filter(Boolean) as string[];
		}
		if (!ids.length) return;
		this.dispatchEvent(new CustomEvent('hold', { detail: { ids }, bubbles: true }));
	}

	parameter(event: CustomEvent) {
		this.dispatchEvent(new CustomEvent('parameter', { detail: event.detail, bubbles: true }));
	}

	edgeList(feature: Feature) {
		const document = this.document as CadDocument | null;
		const edges = feature.edges || [];
		const radius = feature.type === 'fillet';
		const word = radius ? 'round' : 'chamfer';
		const marked = new Set<string>((this.edgeMarks || []).filter((id: string) => edges.some((edge) => edge.id === id)));
		const chosen = edges.filter((edge) => marked.has(edge.id));
		const amounts = chosen.map((edge) => document?.parameters?.[edge.amount]);
		const shared = amounts.length > 0 && amounts.every((value) => value === amounts[0]) ? String(amounts[0] ?? '') : '';
		const all = edges.length > 0 && chosen.length === edges.length;
		const partial = chosen.length > 0 && !all;
		const what = radius ? 'The number is the radius. Edge uses a radius at each end.' : 'The number is how far the chamfer cuts back along each face. Side uses a distance on each face.';
		const help = edges.length
			? `${what} The box at the top sets every ticked edge. Its tick selects every edge, and clearing it selects none. Click an edge in the view to ${word} it. Remove ${word} takes it off the part.`
			: `${radius ? 'Rounds every edge. The size above is the radius. Add an edge to choose which ones.' : 'Chamfers every edge. The size above is how far it cuts back. Add an edge to choose which ones.'} Click an edge in the view to ${word} it. Remove ${word} takes it off the part.`;
		const modes = radius
			? [{ value: 'uniform', label: 'Uniform' }, { value: 'edge', label: 'Edge' }]
			: [{ value: 'uniform', label: 'Uniform' }, { value: 'side', label: 'Side' }];
		const trash = svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>`;
		return html`
			<h2>Edges<cad-help .subject=${'Edges'} .text=${help}></cad-help></h2>
			<div class="edges">
				${edges.length ? html`
					<div class="row">
						<input type="checkbox" aria-label=${'Select every edge'} .checked=${all} .indeterminate=${partial} @change=${(event: Event) => this.markEdges((event.target as HTMLInputElement).checked ? edges.map((edge) => edge.id) : [])} />
						<cad-field .label=${'Selected'} .name=${`${feature.id}.marked`} .unit=${'mm'} .hint=${radius ? 'Sets the radius of every ticked edge' : 'Sets the chamfer of every ticked edge'} .type=${'number'} .step=${'1'} .placeholder=${chosen.length && shared === '' ? 'Mixed' : ''} .value=${shared} @field=${(event: CustomEvent) => {
							const targets = chosen.length ? chosen : edges;
							if (!chosen.length) this.markEdges(edges.map((edge) => edge.id));
							this.setEdgeAmounts(targets, String(event.detail.value || ''), radius ? 'Radius' : 'Chamfer');
						}}></cad-field>
					</div>
				` : ''}
				${edges.map((edge, index) => {
					const mode = edge.mode === 'edge' || edge.mode === 'side' ? edge.mode : 'uniform';
					const two = mode !== 'uniform' && !!edge.amount2;
					const first = two ? (radius ? 'Start' : `Distance ${index + 1}A`) : (radius ? `Edge ${index + 1}` : `Distance ${index + 1}`);
					const second = radius ? 'End' : `Distance ${index + 1}B`;
					return html`
					<div class="edge">
					<div class="row">
						<input type="checkbox" aria-label=${`Select edge ${index + 1}`} .checked=${marked.has(edge.id)} @change=${(event: Event) => this.toggleEdge(edge.id, (event.target as HTMLInputElement).checked)} />
						<cad-field .label=${first} .name=${edge.amount} .unit=${'mm'} .type=${'number'} .step=${'1'} .value=${String(document?.parameters?.[edge.amount] ?? '')} @field=${(event: CustomEvent) => this.parameter(event)}></cad-field>
						<button type="button" class="trash" aria-label=${`Remove edge ${index + 1}`} @click=${() => this.removeEdge(feature.id, edge.id)}>${trash}</button>
					</div>
					<div class="row more">
						<cad-select .label=${`Edge ${index + 1} mode`} .value=${mode} .options=${modes} @pick=${(event: CustomEvent) => this.chooseEdgeMode(feature.id, edge.id, String(event.detail.value || 'uniform'))}></cad-select>
					</div>
					${two ? html`<div class="row more">
						<cad-field .label=${second} .name=${edge.amount2} .unit=${'mm'} .type=${'number'} .step=${'1'} .value=${String(document?.parameters?.[edge.amount2 || ''] ?? '')} @field=${(event: CustomEvent) => this.parameter(event)}></cad-field>
						<button type="button" aria-pressed=${edge.flip ? 'true' : 'false'} @click=${() => this.flipEdge(feature.id, edge.id, mode, !edge.flip)}>Flip</button>
					</div>` : ''}
					</div>
				`;
				})}
				<button type="button" @click=${() => this.addEdge(feature)}>Add edge</button>
				<button type="button" @click=${() => this.dropTrim(feature.id)}>Remove ${word}</button>
			</div>
		`;
	}

	markEdges(ids: string[]) {
		this.edgeMarks = ids;
		this.publishMarks();
	}

	toggleEdge(id: string, on: boolean) {
		const marks = new Set<string>(this.edgeMarks || []);
		if (on) marks.add(id);
		else marks.delete(id);
		this.edgeMarks = [...marks];
		this.publishMarks();
	}

	keepEdgeMarks() {
		const feature = (this.document?.features || []).find((item: Feature) => item.id === this.selected);
		const live = new Set((feature?.edges || []).map((edge) => edge.id));
		const marks = (this.edgeMarks || []).filter((id: string) => live.has(id));
		const same = marks.length === (this.edgeMarks || []).length && marks.every((id: string, index: number) => id === this.edgeMarks[index]);
		if (same) return;
		this.edgeMarks = marks;
		this.publishMarks();
	}

	publishMarks() {
		this.dispatchEvent(new CustomEvent('edgemarks', { detail: { ids: [...(this.edgeMarks || [])] }, bubbles: true }));
	}

	setEdgeAmounts(edges: { amount: string }[], value: string, label: string) {
		const names = edges.map((edge) => edge.amount).filter(Boolean);
		if (!names.length) return;
		this.dispatchEvent(new CustomEvent('parameters', { detail: { names, value, label }, bubbles: true }));
	}

	addEdge(feature: Feature) {
		this.dispatchEvent(new CustomEvent('edgepick', { detail: { kind: feature.type, feature: feature.id }, bubbles: true }));
	}

	/** Switches one picked edge between a uniform size and two sizes. */
	chooseEdgeMode(featureId: string, edgeId: string, mode: string) {
		this.dispatchEvent(new CustomEvent('edgemode', { detail: { feature: featureId, edge: edgeId, mode }, bubbles: true }));
	}

	/** Swaps the two sizes of a side chamfer, or the two ends of an edge round. */
	flipEdge(featureId: string, edgeId: string, mode: string, flip: boolean) {
		this.dispatchEvent(new CustomEvent('edgemode', { detail: { feature: featureId, edge: edgeId, mode, flip }, bubbles: true }));
	}

	removeEdge(featureId: string, edgeId: string) {
		this.dispatchEvent(new CustomEvent('unedge', { detail: { feature: featureId, edge: edgeId }, bubbles: true }));
	}

	dropTrim(featureId: string) {
		this.dispatchEvent(new CustomEvent('remove', { detail: { target: 'feature', id: featureId }, bubbles: true }));
	}

	threadChoices(feature: Feature) {
		const document = this.document as CadDocument | null;
		const form = Math.round(Number(document?.parameters?.[`${feature.id}.form`]) || 0);
		const hand = Number(document?.parameters?.[`${feature.id}.hand`]) < 0 ? -1 : 1;
		const starts = document?.parameters?.[`${feature.id}.starts`];
		const radius = Number(document?.parameters?.[feature.radius || ''] || 0);
		const pitch = Number(document?.parameters?.[feature.pitch || ''] || 0);
		const size = form === 0 ? matchThreadSize(radius, pitch)?.id || '' : '';
		const types = ['V', 'Trapezoid', 'Square', 'Buttress', 'Round'];
		const seriesName: Record<string, string> = { metric: 'Metric', unc: 'American coarse (UNC)', unf: 'American fine (UNF)' };
		const sizes = [{ value: '', label: 'Custom', group: '' }, ...threadSizes.map((item) => ({ value: item.id, label: item.name, group: seriesName[item.series] || item.series }))];
		return html`
			<label class="size">
				<span>Size<cad-help .subject=${'Size'} .text=${'M5 or 1/4-20 fills the diameter, pitch, and cut depth. Custom keeps whatever you type. Diff the screw into a shape to cut an inside thread.'}></cad-help></span>
				<cad-select .label=${'Thread size'} .value=${size} .options=${sizes} @pick=${(event: CustomEvent) => this.chooseSize(feature, String(event.detail.value || ''))}></cad-select>
			</label>
			<label class="size">
				<span>Profile</span>
				<cad-select .label=${'Thread profile'} .value=${String(form)} .options=${types.map((label, index) => ({ value: String(index), label }))} @pick=${(event: CustomEvent) => this.chooseThread(feature, Number(event.detail.value))}></cad-select>
			</label>
			<label class="size">
				<span>Hand</span>
				<cad-select .label=${'Thread hand'} .value=${String(hand)} .options=${[{ value: '1', label: 'Right' }, { value: '-1', label: 'Left' }]} @pick=${(event: CustomEvent) => this.chooseHand(feature.id, Number(event.detail.value))}></cad-select>
			</label>
			<cad-field .label=${'Starts'} .hint=${'How many ridges wind around the screw. One is a normal thread. Two or more means the screw moves forward that many pitches in a single turn.'} .name=${`${feature.id}.starts`} .type=${'number'} .step=${'1'} .value=${String(starts ?? 1)} @field=${(event: CustomEvent) => this.parameter(event)}></cad-field>
		`;
	}

	chooseSize(feature: Feature, id: string) {
		const size = threadSizes.find((item) => item.id === id);
		if (!size) return;
		this.dispatchEvent(new CustomEvent('parameter', { detail: { name: `${feature.id}.form`, value: '0' }, bubbles: true }));
		if (feature.radius) this.dispatchEvent(new CustomEvent('parameter', { detail: { name: feature.radius, value: String(size.radius) }, bubbles: true }));
		if (feature.pitch) this.dispatchEvent(new CustomEvent('parameter', { detail: { name: feature.pitch, value: String(size.pitch) }, bubbles: true }));
		if (feature.depth) this.dispatchEvent(new CustomEvent('parameter', { detail: { name: feature.depth, value: String(size.depth) }, bubbles: true }));
	}

	chooseThread(feature: Feature, form: number) {
		const document = this.document as CadDocument | null;
		if (!document) return;
		const pitch = Number(document.parameters[feature.pitch || '']) || 1.5;
		const radius = Number(document.parameters[feature.radius || '']) || 5;
		const share = [0.6134, 0.5, 0.5, 0.6, 0.5][form] ?? 0.6;
		const depth = Math.min(radius * 0.45, Math.max(0.08, pitch * share));
		this.dispatchEvent(new CustomEvent('parameter', { detail: { name: `${feature.id}.form`, value: String(form) }, bubbles: true }));
		if (feature.depth) this.dispatchEvent(new CustomEvent('parameter', { detail: { name: feature.depth, value: String(depth) }, bubbles: true }));
	}

	chooseHand(id: string, hand: number) {
		this.dispatchEvent(new CustomEvent('parameter', { detail: { name: `${id}.hand`, value: String(hand) }, bubbles: true }));
	}

	/** Oval cross-section for a round solid. Off keeps the two radii matched. */
	ovalChoice(feature: Feature) {
		const document = this.document as CadDocument | null;
		const on = Number(document?.parameters?.[`${feature.id}.oval`]) > 0;
		return html`
			<label class="check">
				<input type="checkbox" .checked=${on} @change=${(event: Event) => this.chooseOval(feature, (event.target as HTMLInputElement).checked)} />
				Oval
			</label>
		`;
	}

	/** Turns the oval radii on or off, and seeds the second radius from the first. */
	chooseOval(feature: Feature, on: boolean) {
		const document = this.document as CadDocument | null;
		this.dispatchEvent(new CustomEvent('parameter', { detail: { name: `${feature.id}.oval`, value: on ? '1' : '0' }, bubbles: true }));

		if (!on || !document) return;
		if (!(Number(document.parameters[`${feature.id}.radiusY`]) > 0)) {
			this.dispatchEvent(new CustomEvent('parameter', { detail: { name: `${feature.id}.radiusY`, value: String(document.parameters[feature.radius || ''] ?? '') }, bubbles: true }));
		}
		if (feature.type === 'tube' && !(Number(document.parameters[`${feature.id}.innerY`]) > 0)) {
			this.dispatchEvent(new CustomEvent('parameter', { detail: { name: `${feature.id}.innerY`, value: String(document.parameters[feature.inner || ''] ?? '') }, bubbles: true }));
		}
		if (feature.type === 'cone' && document.parameters[`${feature.id}.innerY`] === undefined) {
			this.dispatchEvent(new CustomEvent('parameter', { detail: { name: `${feature.id}.innerY`, value: String(document.parameters[feature.inner || `${feature.id}.inner`] ?? 0) }, bubbles: true }));
		}
	}

	sliceAxis(feature: Feature) {
		const document = this.document as CadDocument | null;
		const code = String(document?.parameters?.[`${feature.id}.axis`] ?? 2);
		const options = [{ value: '0', label: 'X' }, { value: '1', label: 'Y' }, { value: '2', label: 'Z' }];
		return html`
			<label class="size">
				<span>Axis</span>
				<cad-select .label=${'Axis'} .value=${code} .options=${options} @pick=${(event: CustomEvent) => {
					this.dispatchEvent(new CustomEvent('parameter', { detail: { name: `${feature.id}.axis`, value: String(event.detail.value ?? '2') }, bubbles: true }));
				}}></cad-select>
			</label>
		`;
	}

	slicePivot(feature: Feature) {
		const document = this.document as CadDocument | null;
		const axes: [string, string][] = [['x', 'X'], ['y', 'Y'], ['z', 'Z']];
		return html`
			<h2>Pivot<cad-help .subject=${'Pivot'} .text=${'Where the axis passes through. Zero keeps it on the middle of the solid.'}></cad-help></h2>
			${axes.map(([axis, label]) => this.field(document, [`p${axis}`, label, `${feature.id}.p${axis}`, 'mm']))}
		`;
	}

	field(document: CadDocument | null, [name, label, key, unit]: [string, string, string, string]) {
		const whole = unit === 'mm' || unit === '°' || unit === '' || ['x', 'y', 'z', 'px', 'py', 'pz', 'rx', 'ry', 'rz', 'sides'].includes(name);
		return html`<cad-field .label=${label} .name=${key} .unit=${unit} .type=${'number'} .step=${whole ? '1' : '0.1'} .value=${fieldValue(document, key)} @field=${(event: CustomEvent) => this.parameter(event)}></cad-field>`;
	}

}

function referencedParameters(document: CadDocument | null): Set<string> {
	const used = new Set<string>();
	if (!document) return used;
	const take = (value: unknown) => {
		if (typeof value === 'string' && value) used.add(value);
	};
	for (const feature of document.features || []) {
		take(feature.width);
		take(feature.depth);
		take(feature.height);
		take(feature.radius);
		take(feature.inner);
		take(feature.pitch);
		take(feature.distance);
		take(feature.spacing);
		take(feature.x);
		take(feature.y);
		take(feature.z);
		take(feature.rx);
		take(feature.ry);
		take(feature.rz);
		for (const constraint of feature.constraints || []) take(constraint.value);
	}
	return used;
}

function grouped(document: CadDocument | null, selected?: string): boolean {
	if (!document || !selected) return false;
	if ((document.folders || []).some((folder) => folder.id === selected)) return true;
	return (document.bodies || []).some((item) => item.id === selected);
}

function editsFor(document: CadDocument, id: string): SharedInput[] {
	return rawFields(document, id).map((field) => ({
		id: fieldMark(field.kind, field.slot, field.label, field.unit),
		label: field.label,
		unit: field.unit,
		key: field.key,
		value: displayValue(document, field.key),
		hint: field.hint,
		kind: field.kind,
	}));
}

function rawFields(document: CadDocument, id: string): { slot: string; label: string; key: string; unit: string; hint: string; kind: SharedKind }[] {
	const found = findItem(document, id);
	if (found) {
		const rows: { slot: string; label: string; key: string; unit: string; hint: string }[] = [];
		if (found.item.kind === 'text') rows.push({ slot: 'letters', label: 'Letters', key: `letters:${found.sketch.id}:${found.item.id}`, unit: '', hint: '' });
		for (const [slot, label, unit, hint] of itemFields(found.item.kind, found.item.count)) {
			rows.push({ slot, label, key: itemKey(found.sketch.id, found.item.id, slot), unit, hint: hint || '' });
		}
		const angle = found.item.kind === 'rectangle' || found.item.kind === 'polygon' ? null : itemAngle(found.sketch, found.item, document.parameters || {});
		if (angle !== null) rows.push({ slot: 'angle', label: 'Angle', key: `turn:${found.sketch.id}:${found.item.id}`, unit: '°', hint: '' });
		return rows.map((field) => ({ ...field, kind: kindFor(field.key) }));
	}
	const feature = document.features.find((item) => item.id === id);
	if (feature?.type === 'sketch') {
		const rows = selectionFields(document, feature).map(tupleField);
		for (const [slot, label, key, unit] of sketchPoseFields(feature.id)) rows.push({ slot, label, key, unit, hint: '', kind: kindFor(key) });
		return rows;
	}
	if (feature) {
		const rows = selectionFields(document, feature).map(tupleField);
		if (feature.type === 'thread' && !rows.some((field) => field.slot === 'starts')) rows.push({ slot: 'starts', label: 'Starts', key: `${feature.id}.starts`, unit: '', hint: 'How many ridges wind around the screw. One is a normal thread. Two or more means the screw moves forward that many pitches in a single turn.', kind: 'value' });
		return rows;
	}
	const body = document.bodies?.find((item) => item.id === id);
	if (body) return placementFields(body.id).map(tupleField);
	const instance = document.instances?.find((item) => item.id === id);
	if (instance) return instanceFields(instance.id).map(tupleField);
	return [];
}

function tupleField([slot, label, key, unit]: [string, string, string, string]) {
	return { slot, label, key, unit, hint: '', kind: kindFor(key) };
}

function sketchPoseFields(id: string): [string, string, string, string][] {
	const fields: [string, string, string, string][] = [
		['x', 'X', `sketchpose:${id}:x`, 'mm'],
		['y', 'Y', `sketchpose:${id}:y`, 'mm'],
		['z', 'Z', `sketchpose:${id}:z`, 'mm'],
		['rx', 'Rx', `sketchpose:${id}:rx`, '°'],
		['ry', 'Ry', `sketchpose:${id}:ry`, '°'],
		['rz', 'Rz', `sketchpose:${id}:rz`, '°'],
	];
	addPivot(fields, id);
	return fields;
}

function kindFor(key: string): SharedKind {
	if (key.startsWith('letters:')) return 'text';
	return poseKind(key) || 'value';
}

function displayValue(document: CadDocument, key: string): string {
	const letters = /^letters:([^:]+):([^:]+)$/.exec(key);
	if (letters) {
		const found = findItem(document, `${letters[1]}:${letters[2]}`);
		return found?.item.text || '';
	}
	const turn = /^turn:([^:]+):([^:]+)$/.exec(key);
	if (turn) {
		const found = findItem(document, `${turn[1]}:${turn[2]}`);
		if (!found) return '';
		const angle = itemAngle(found.sketch, found.item, document.parameters || {});
		return angle === null ? '' : showNumber(angle);
	}
	if (key.endsWith('.starts') && document.parameters?.[key] === undefined) return '1';
	const item = /^([^:.]+)\.([^:.]+)\.([^:.]+)$/.exec(key);
	if (item && findItem(document, `${item[1]}:${item[2]}`)) return showNumber(readField(document.parameters, item[1], item[2], item[3]));
	return fieldValue(document, key);
}

function selectionLabel(document: CadDocument, id: string): string {
	const found = findItem(document, id);
	if (found) return itemName(found.item);
	const feature = document.features.find((item) => item.id === id);
	if (feature) return feature.name || feature.id;
	const body = document.bodies?.find((item) => item.id === id);
	if (body) return body.name || body.id;
	const instance = document.instances?.find((item) => item.id === id);
	if (instance) return instance.name || instance.id;
	const folder = (document.folders || []).find((item) => item.id === id);
	if (folder) return folder.name || folder.id;
	const joint = (document.joints || []).find((item) => item.id === id);
	if (joint) return joint.hinge ? 'Hinge' : 'Joint';
	return id;
}

function threadsOf(document: CadDocument, ids: string[]): Feature[] | null {
	const features = ids.map((id) => document.features.find((item) => item.id === id));
	if (features.some((feature) => !feature || feature.type !== 'thread')) return null;
	return features as Feature[];
}

function bodiesOf(document: CadDocument, ids: string[]) {
	const bodies = ids.map((id) => document.bodies?.find((item) => item.id === id));
	if (bodies.some((body) => !body)) return null;
	return bodies as { id: string; name?: string; colour?: string; grids?: { xy?: boolean; xz?: boolean; yz?: boolean } }[];
}

function threadSizeId(document: CadDocument | null, feature: Feature): string {
	const form = Math.round(Number(document?.parameters?.[`${feature.id}.form`]) || 0);
	if (form !== 0) return '';
	const radius = Number(document?.parameters?.[feature.radius || ''] || 0);
	const pitch = Number(document?.parameters?.[feature.pitch || ''] || 0);
	return matchThreadSize(radius, pitch)?.id || '';
}

function selectionFields(document: CadDocument | null, feature?: Feature): [string, string, string, string][] {
	if (!document || !feature) return [];
	const fields: [string, string, string, string][] = [];
	const push = (slot: string, label: string, key?: string, unit = 'mm') => {
		if (!key || document.parameters[key] === undefined || fields.some((field) => field[2] === key)) return;
		fields.push([slot, label, key, unit]);
	};
	if (feature.type === 'sketch') {
		for (const constraint of feature.constraints || []) {
			if (typeof constraint.value === 'string') push(constraint.value, constraint.type === 'angle' ? 'Angle' : constraint.b ? 'Distance' : 'Diameter', constraint.value, constraint.type === 'angle' ? '°' : 'mm');
		}
	}
	for (const tie of document.constraints || []) {
		if (tie.type === 'offset' && (tie.a === feature.id || tie.b === feature.id)) push(tie.value, 'Gap', tie.value);
	}
	const oval = (feature.type === 'cylinder' || feature.type === 'sphere' || feature.type === 'cone' || feature.type === 'tube') && Number(document.parameters[`${feature.id}.oval`]) > 0;
	for (const [name, label] of shapeLabels(feature.type)) {
		const key = typeof feature[name] === 'string' ? feature[name] : feature.type === 'cone' && name === 'inner' ? `${feature.id}.inner` : undefined;
		if (typeof key === 'string') push(name, label, key, name === 'sides' ? '' : 'mm');
		if (oval && name === 'radius') fields.push(['radiusY', feature.type === 'tube' ? 'Outer radius Y' : feature.type === 'cone' ? 'Radius 1 Y' : 'Radius Y', `${feature.id}.radiusY`, 'mm']);
		if (oval && name === 'inner' && (feature.type === 'tube' || feature.type === 'cone')) fields.push(['innerY', feature.type === 'tube' ? 'Inner radius Y' : 'Radius 2 Y', `${feature.id}.innerY`, 'mm']);
	}
	const pickedEdges = !!feature.edges?.length;
	if (feature.type === 'fillet' && !pickedEdges) push('radius', feature.edge?.endsWith('.edge') ? 'Round' : 'Radius', feature.radius);
	if (feature.type === 'chamfer' && !pickedEdges) push('distance', 'Chamfer', feature.distance);
	if (feature.type === 'shell') push('wall', 'Wall', feature.wall);
	if (feature.type === 'slice') {
		push('start', 'Start', feature.start, '°');
		push('end', 'End', feature.end, '°');
	}
	if (feature.type === 'sheet') {
		push('thickness', 'Thickness', feature.thickness);
		(feature.bends || []).forEach((bend, index) => {
			const mark = (feature.bends || []).length > 1 ? ` ${index + 1}` : '';
			push('bend', `Bend${mark}`, bend.at);
			push('bendAngle', `Angle${mark}`, bend.angle, '°');
			push('bendRadius', `Radius${mark}`, bend.radius);
		});
	}
	if (feature.type === 'extrude' && feature.extent === 'both') push('distance', 'Each side', feature.distance);
	if (feature.type === 'extrude') fields.push(['draft', 'Draft', `${feature.id}.draft`, '°']);
	if (feature.distance && !(feature.type === 'chamfer' && pickedEdges) && feature.extent !== 'face' && !loftSpans(document, feature)) push('distance', labelFor(feature.distance, 'Height'), feature.distance);
	if (feature.radius && !(feature.type === 'fillet' && pickedEdges)) push('radius', labelFor(feature.radius, 'Radius'), feature.radius);
	if (feature.spacing) push('spacing', labelFor(feature.spacing, 'Spacing'), feature.spacing);
	if (feature.type === 'hole' || feature.type === 'cut') {
		const key = profileParameter(document, feature.profile);
		if (key) push('radius', labelFor(key, 'Size'), key);
	}
	if (feature.type !== 'sketch' && (feature.type === 'merge' || ownPose(document, feature))) addPose(fields, feature.id);
	else if (isMovableSolid(feature.type)) {
		const body = document.bodies?.find((item) => item.features.includes(feature.id));
		if (body) addPlacement(fields, body.id);
	}
	return fields;
}

/** A solid that shares its body, or has been moved within it, is placed on its own instead of moving the body. */
function ownPose(document: CadDocument, feature: Feature): boolean {
	if (!isMovableSolid(feature.type)) return false;
	return !!feature.x || solidMates(document, feature.id) > 1;
}

function addPose(fields: [string, string, string, string][], featureId: string) {
	for (const [axis, label] of [['x', 'X'], ['y', 'Y'], ['z', 'Z'], ['rx', 'Rx'], ['ry', 'Ry'], ['rz', 'Rz']]) fields.push([axis, label, `pose:${featureId}:${axis}`, axis.startsWith('r') ? '°' : 'mm']);
	addPivot(fields, featureId);
}

function addPivot(fields: [string, string, string, string][], id: string) {
	fields.push(['px', 'X', `pivot:${id}:x`, 'mm']);
	fields.push(['py', 'Y', `pivot:${id}:y`, 'mm']);
	fields.push(['pz', 'Z', `pivot:${id}:z`, 'mm']);
}

function positionField(key: string): boolean {
	return /^(placement|pose|pivot):/.test(key);
}

function placementFields(bodyId: string): [string, string, string, string][] {
	const fields: [string, string, string, string][] = [];
	addPlacement(fields, bodyId);
	return fields;
}

function addPlacement(fields: [string, string, string, string][], bodyId: string) {
	if (fields.some((field) => field[0] === 'x')) return;
	fields.push(['x', 'X', `placement:${bodyId}:x`, 'mm']);
	fields.push(['y', 'Y', `placement:${bodyId}:y`, 'mm']);
	fields.push(['z', 'Z', `placement:${bodyId}:z`, 'mm']);
	fields.push(['rx', 'Rx', `placement:${bodyId}:rx`, '°']);
	fields.push(['ry', 'Ry', `placement:${bodyId}:ry`, '°']);
	fields.push(['rz', 'Rz', `placement:${bodyId}:rz`, '°']);
	addPivot(fields, bodyId);
}

function poseKind(key: string): 'position' | 'pivot' | 'rotate' | '' {
	if (key.startsWith('pivot:')) return 'pivot';
	if (!/^(placement|pose|sketchpose):/.test(key)) return '';
	const axis = key.split(':').pop() || '';
	if (axis === 'x' || axis === 'y' || axis === 'z') return 'position';
	if (axis === 'rx' || axis === 'ry' || axis === 'rz') return 'rotate';
	return '';
}

function showNumber(value: unknown): string {
	if (value === '' || value == null) return '';
	const number = Number(value);
	if (!Number.isFinite(number)) return String(value);
	return formatMeasure(number);
}

function fieldValue(document: CadDocument | null, key: string): string {
	if (!document) return '';
	const sketchKey = /^sketchpose:([^:]+):(x|y|z|rx|ry|rz)$/.exec(key);
	if (sketchKey) {
		const sketch = document.features.find((item) => item.id === sketchKey[1]);
		if (!sketch) return '0';
		const pose = sketchPose(sketch as { id: string }, document.parameters || {}) as Record<string, number>;
		return showNumber(pose[sketchKey[2]] || 0);
	}
	const pose = /^pose:([^:]+):(x|y|z|rx|ry|rz)$/.exec(key);
	if (pose) {
		const ref = document.features.find((item) => item.id === pose[1])?.[pose[2] as 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz'];
		return showNumber(ref ? Number(document.parameters?.[ref]) || 0 : 0);
	}
	const pivot = /^pivot:([^:]+):(x|y|z)$/.exec(key);
	if (pivot) return showNumber(Number(document.parameters?.[`${pivot[1]}.p${pivot[2]}`]) || 0);
	const match = /^placement:([^:]+):(x|y|z|rx|ry|rz)$/.exec(key);
	if (key.endsWith('.draft')) return showNumber(Number(document.parameters?.[key]) || 0);
	if (!match) {
		const value = document.parameters?.[key];
		if (value === undefined && key.endsWith('.inner') && document.features.find((item) => item.id === key.slice(0, -'.inner'.length))?.type === 'cone') return showNumber(0);
		if (value === undefined && key.endsWith('.radiusY')) {
			const owner = document.features.find((item) => item.id === key.slice(0, -'.radiusY'.length));
			return showNumber(owner?.radius ? document.parameters?.[owner.radius] ?? '' : '');
		}
		if (value === undefined && key.endsWith('.innerY')) {
			const owner = document.features.find((item) => item.id === key.slice(0, -'.innerY'.length));
			if (owner?.type === 'cone') return showNumber(document.parameters?.[owner.inner || `${owner.id}.inner`] ?? 0);
			return showNumber(owner?.inner ? document.parameters?.[owner.inner] ?? '' : '');
		}
		if (value === undefined && /\.p[xyz]$/.test(key)) return showNumber(0);
		return showNumber(value ?? '');
	}
	const body = document.bodies?.find((item) => item.id === match[1]);
	const instance = document.instances?.find((item) => item.id === match[1]);
	const axis = match[2] as 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz';
	return showNumber((body || instance)?.placement?.[axis] ?? '');
}

function instanceFields(id: string): [string, string, string, string][] {
	const fields: [string, string, string, string][] = [];
	for (const [axis, label] of [['x', 'X'], ['y', 'Y'], ['z', 'Z'], ['rx', 'Rx'], ['ry', 'Ry'], ['rz', 'Rz']]) {
		fields.push([axis, label, `placement:${id}:${axis}`, axis.startsWith('r') ? '°' : 'mm']);
	}
	addPivot(fields, id);
	return fields;
}

function partName(document: CadDocument | null, id: string): string {
	return document?.instances?.find((item) => item.id === id)?.name || id;
}

function heldNote(document: CadDocument | null, id: string) {
	const names: string[] = [];
	const seen = new Set([id]);
	const queue = [id];
	while (queue.length) {
		const current = queue.pop() as string;
		for (const joint of document?.joints || []) {
			if (joint.hinge) continue;
			const other = joint.a === current ? joint.b : joint.b === current ? joint.a : '';
			if (!other || seen.has(other)) continue;
			seen.add(other);
			queue.push(other);
			names.push(partName(document, other));
		}
	}
	const hinged = (document?.joints || []).flatMap((joint) => {
		if (!joint.hinge) return [];
		if (joint.b === id) return [`Swings around ${partName(document, joint.a)}.`];
		if (joint.a === id) return [`${partName(document, joint.b)} swings around this part.`];
		return [];
	});
	if (!names.length && !hinged.length) return '';
	return html`${names.length ? html`<p class="note">Fastened to ${names.join(', ')}.<cad-help .subject=${'Fastened'} .text=${'Move either one and the other follows.'}></cad-help></p>` : ''}${hinged.map((line) => html`<p class="note">${line}</p>`)}`;
}

function planeName(plane?: string): string {
	if (plane === 'xz') return 'Front (XZ)';
	if (plane === 'yz') return 'Right (YZ)';
	if (plane === 'face') return 'Picked face';
	return 'Top (XY)';
}

function loftSpans(document: CadDocument | null, feature: Feature): boolean {
	if (!document || feature.type !== 'loft' || feature.distance === 'thickness') return false;
	const ids = feature.sketches || [];
	const low = document.features.find((item) => item.id === ids[0]);
	const high = document.features.find((item) => item.id === ids[ids.length - 1]);
	if (!low || !high) return false;
	const place = (sketch: Feature) => {
		const frame = posedSketchFrame(sketch, document.parameters || {}) || fallbackFrame(sketch);
		const normal = frame.normal || [0, 0, 1];
		const length = Math.hypot(normal[0], normal[1], normal[2]) || 1;
		return { unit: normal.map((value: number) => value / length), origin: frame.origin || [0, 0, 0] };
	};
	const a = place(low);
	const b = place(high);
	const height = (b.origin[0] - a.origin[0]) * a.unit[0] + (b.origin[1] - a.origin[1]) * a.unit[1] + (b.origin[2] - a.origin[2]) * a.unit[2];
	const parallel = a.unit[0] * b.unit[0] + a.unit[1] * b.unit[1] + a.unit[2] * b.unit[2] > 0.9999;
	return !(parallel && Math.abs(height) < 0.01);
}

function fallbackFrame(sketch: Feature) {
	if (sketch.plane === 'face' && sketch.frame) return sketch.frame;
	if (sketch.plane === 'yz') return { origin: [0, 0, 0], normal: [1, 0, 0] };
	if (sketch.plane === 'xz') return { origin: [0, 0, 0], normal: [0, -1, 0] };
	return { origin: [0, 0, 0], normal: [0, 0, 1] };
}

function itemNote(item: SketchItem): string {
	if (isCombo(item)) return 'Turning it turns every shape inside about its middle. Delete it to get the shapes back on their own.';
	if (item.kind === 'rectangle' || item.kind === 'polygon') return 'It keeps its shape. Change it here, drag a corner, or trim it to break it into lines.';
	if (item.kind === 'text') return 'The anchor is the left end of the baseline. Extrude the letters, then diff that solid to cut them into a shape. Merge and intersect use the same solid.';
	if (item.kind === 'circle') return 'Drag the centre to move it. Ctrl-click or Shift-click another closed shape to merge, diff, or intersect.';
	if (item.kind === 'curve') return 'Click the curve with the Curve tool to add a handle. Drag a handle to bend it. The ends move like a line.';
	if (item.kind === 'arc') return 'While drawing, it snaps uniform near the middle. Constraints can tie its ends to other lines and corners.';
	return 'Constraints can tie its ends to other lines and corners. Angle turns it about its middle.';
}

function contentsLabel(sketch: Feature): string {
	const counts = new Map<string, number>();
	if (sketch.items?.length) for (const item of sketch.items) counts.set(item.kind, (counts.get(item.kind) || 0) + 1);
	else for (const entity of sketch.entities || []) counts.set(entity.type, (counts.get(entity.type) || 0) + 1);
	if (!counts.size) return 'Empty';
	const words: Record<string, [string, string]> = { line: ['line', 'lines'], curve: ['curve', 'curves'], arc: ['arc', 'arcs'], circle: ['circle', 'circles'], rectangle: ['rectangle', 'rectangles'], polygon: ['polygon', 'polygons'], text: ['text', 'text'], merge: ['merge', 'merges'], diff: ['diff', 'diffs'], intersect: ['intersect', 'intersects'] };
	return [...counts].map(([type, count]) => `${count} ${(words[type] || [type, `${type}s`])[count === 1 ? 0 : 1]}`).join(', ');
}

/** Closed shapes that would extrude: whole items, plus loops the loose lines and arcs make. Ends within 0.02 mm meet. */
function closedShapes(sketch: Feature): number {
	const items = sketch.items || [];
	const nested = nestedItems(sketch);
	const whole = items.filter((item) => closedItem(item) && !nested.has(item.id)).length;
	const inShape = (id: string) => items.some((item) => closedItem(item) && !isCombo(item) && ownedBy(item.id, id));
	const entities = (sketch.entities || []).filter((entity) => !inShape(entity.id));
	const points = new Map((sketch.points || []).map((point) => [point.id, point]));
	const spots: { x: number; y: number; key: string }[] = [];
	const key = (id: string) => {
		const point = points.get(id);
		if (!point) return id;
		const near = spots.find((spot) => Math.hypot(spot.x - point.x, spot.y - point.y) < 0.02);
		if (near) return near.key;
		spots.push({ x: point.x, y: point.y, key: `spot-${spots.length}` });
		return `spot-${spots.length - 1}`;
	};
	const parent = new Map<string, string>();
	const find = (id: string): string => {
		while (parent.has(id) && parent.get(id) !== id) id = parent.get(id) as string;
		return id;
	};
	const degree = new Map<string, number>();
	const curves = entities.filter((entity) => (entity.type === 'line' || entity.type === 'arc' || entity.type === 'curve') && entity.a && entity.b);
	for (const curve of curves) {
		const a = key(String(curve.a));
		const b = key(String(curve.b));
		if (a === b) continue;
		degree.set(a, (degree.get(a) || 0) + 1);
		degree.set(b, (degree.get(b) || 0) + 1);
		if (!parent.has(a)) parent.set(a, a);
		if (!parent.has(b)) parent.set(b, b);
		parent.set(find(a), find(b));
	}
	const open = new Set<string>();
	const groups = new Set<string>();
	for (const [point, count] of degree) {
		const root = find(point);
		groups.add(root);
		if (count !== 2) open.add(root);
	}
	const loops = [...groups].filter((root) => !open.has(root)).length;
	return whole + loops + entities.filter((entity) => entity.type === 'circle').length;
}

function sketchSize(sketch: Feature): string {
	const xs: number[] = [];
	const ys: number[] = [];
	const points = new Map((sketch.points || []).map((point) => [point.id, point]));
	for (const entity of sketch.entities || []) {
		for (const id of [entity.a, entity.b, entity.center, ...(entity.points || [])]) {
			const point = id ? points.get(id) : undefined;
			if (!point) continue;
			const radius = entity.type === 'circle' ? Number(entity.radius) || 0 : 0;
			xs.push(point.x - radius, point.x + radius);
			ys.push(point.y - radius, point.y + radius);
		}
	}
	if (!xs.length) return '';
	const span = (values: number[]) => formatMeasure(Math.max(...values) - Math.min(...values));
	return `${span(xs)} × ${span(ys)} mm`;
}

function profileParameter(document: CadDocument, profile?: string): string | undefined {
	if (!profile) return undefined;
	for (const feature of document.features) {
		if (feature.type !== 'sketch') continue;
		const constraint = feature.constraints?.find((item) => item.a === profile && typeof item.value === 'string');
		if (constraint && typeof constraint.value === 'string') return constraint.value;
	}
	return undefined;
}

function labelFor(key: string, fallback = 'Size'): string {
	return plateLabels[key] || fallback;
}

function featureHelp(feature: Feature) {
	let text = '';
	if (feature.type === 'shell') text = 'Opens the top, or the bottom when that face was picked. The wall is the thickness that stays.';
	else if (feature.type === 'slice') text = 'Cuts a wedge out of the solid. Start and end are degrees around the axis, turning counter-clockwise. Pivot moves where the axis passes through. Zero keeps it on the middle. Slice again to cut another wedge from what is left.';
	else if (feature.type === 'sheet') text = feature.flat ? 'Flat pattern. This is the blank, with the bends turned off.' : 'Folded across the sketch. The radius is the inside of the fold. Flat pattern shows the blank.';
	else if (feature.type === 'import') text = `Brought in from a ${feature.format === 'step' ? 'STEP' : 'STL'} file.`;
	else if (feature.type === 'cone') text = 'Radius 1 and Radius 2 are the two ends. Use 0 on either end to come to a point.';
	else if (feature.type === 'extrude') text = 'Draft leans the sides, in degrees. A positive angle makes the far end smaller. The sketch keeps its size.';
	if (!text) return '';
	return html`<cad-help .subject=${featureTitle(feature)} .text=${text}></cad-help>`;
}

function featureTitle(feature: Feature): string {
	if (feature.type === 'thread') return 'Thread';
	if (feature.type === 'fillet') return 'Round';
	if (feature.type === 'chamfer') return 'Chamfer';
	if (feature.type === 'shell') return 'Shell';
	if (feature.type === 'slice') return 'Slice';
	if (feature.type === 'sheet') return feature.flat ? 'Flat pattern' : 'Sheet';
	if (feature.type === 'import') return feature.format === 'step' ? 'STEP' : 'STL';
	if (feature.type === 'merge') return 'Merge';
	return feature.type.charAt(0).toUpperCase() + feature.type.slice(1);
}

function shapeLabels(type: string): ['width' | 'depth' | 'height' | 'radius' | 'inner' | 'sides' | 'pitch', string][] {
	if (type === 'cube') return [['width', 'Width'], ['depth', 'Depth'], ['height', 'Height']];
	if (type === 'cylinder') return [['radius', 'Radius'], ['height', 'Height']];
	if (type === 'cone') return [['radius', 'Radius 1'], ['inner', 'Radius 2'], ['height', 'Height']];
	if (type === 'sphere') return [['radius', 'Radius']];
	if (type === 'tube') return [['radius', 'Outer radius'], ['inner', 'Inner radius'], ['height', 'Height']];
	if (type === 'torus') return [['radius', 'Ring'], ['inner', 'Tube']];
	if (type === 'prism' || type === 'pyramid') return [['radius', 'Radius'], ['sides', 'Sides'], ['height', 'Height']];
	if (type === 'thread') return [['radius', 'Radius'], ['height', 'Length'], ['pitch', 'Pitch'], ['depth', 'Cut depth']];
	return [];
}

if (!customElements.get('cad-properties')) customElements.define('cad-properties', CadProperties);
