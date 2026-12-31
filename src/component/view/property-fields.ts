import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { matchThreadSize, threadSizes } from '@/kernel/threadSizes';
import { shareFields, SharedField } from './sharedFields';
import { CadDocument, Feature } from '@/types/document';
import { editsFor, selectionLabel, threadsOf, bodiesOf, threadSizeId, fieldValue } from './properties-lib';

/**
 * @view @component CadViewPropertyFields
 *
 * Size fields for the selected feature.
 */
export class CadPropertyFields extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewPropertyFields');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	manyIds(): string[] {
		const ids = [...new Set(((this.page.picked || []) as unknown[]).map((id) => String(id || '')).filter(Boolean))];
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
		const shown = shared.length > 0 || !!threads || !!bodies || document.kind === 'assembly';
		return html`
			<h2>Selection<cad-help .subject=${'Selection'} .text=${'Only a value that every selected part has is shown. A blank box means those parts differ. The value you type is set on each of them.'}></cad-help></h2>
			<p class="note">${ids.length} selected: ${list}</p>
			${threads ? this.page.threadShared(threads) : ''}
			${texts.map((field) => this.page.sharedInput(field, ids.length))}
			${sizes.map((field) => this.page.sharedInput(field, ids.length))}
			${this.page.sharedPose(places, ids.length)}
			${bodies ? this.page.colourMany(bodies) : ''}
			${bodies ? this.page.gridMany(bodies) : document?.kind === 'assembly' ? this.page.gridMany([{ id: document.id, grids: document.grids }]) : ''}
			${shown ? '' : html`<p class="note">These parts share nothing you can edit.</p>`}
		`;
	}

	sharedInput(field: SharedField, count: number) {
		const text = field.kind === 'text';
		const step = field.unit === 'mm' || field.unit === '°' || field.unit === '' || field.unit === '%' ? '1' : '0.1';
		return html`<cad-field .label=${field.label} .name=${field.id} .unit=${field.unit} .hint=${field.hint} .type=${text ? 'text' : 'number'} .step=${text ? '' : step} .placeholder=${field.mixed ? 'Mixed' : ''} .value=${field.value} @field=${(event: CustomEvent) => {
			this.page.dispatchEvent(new CustomEvent('shared', { detail: { names: field.keys, value: event.detail.value, label: field.label, count }, bubbles: true }));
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
		const open = new Set<string>(this.page.openPose || ['position']);
		return html`
			${present.map(([id, title, note, rows]) => {
				const shown = open.has(id);
				return html`
					<div class="fold-row">
						<button class="fold" type="button" aria-expanded=${shown ? 'true' : 'false'} aria-label=${shown ? `Collapse ${title}` : `Expand ${title}`} @click=${() => this.page.togglePose(id)}>
							<span class="twist">${shown ? '▾' : '▸'}</span>${title}
						</button>
						<cad-help .subject=${title} .text=${note}></cad-help>
					</div>
					${shown && id === 'pivot' ? html`
						<label class="check">
							<input type="checkbox" .checked=${!!this.page.showPivot} @change=${() => this.page.dispatchEvent(new CustomEvent('showpivot', { bubbles: true }))} />
							Show pivot
						</label>
					` : ''}
					${shown ? rows.map((field) => this.page.sharedInput(field, count)) : ''}
				`;
			})}
		`;
	}

	threadShared(features: Feature[]) {
		const document = this.page.document as CadDocument | null;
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
				<cad-select .label=${'Thread size'} .value=${size} .options=${options} @pick=${(event: CustomEvent) => { for (const feature of features) this.page.chooseSize(feature, String(event.detail.value || '')); }}></cad-select>
			</label>
			<label class="size">
				<span>Profile</span>
				<cad-select .label=${'Thread profile'} .value=${form} .options=${types.map((label, index) => ({ value: String(index), label }))} @pick=${(event: CustomEvent) => { for (const feature of features) this.page.chooseThread(feature, Number(event.detail.value)); }}></cad-select>
			</label>
			<label class="size">
				<span>Hand</span>
				<cad-select .label=${'Thread hand'} .value=${hand} .options=${[{ value: '1', label: 'Right' }, { value: '-1', label: 'Left' }]} @pick=${(event: CustomEvent) => { for (const feature of features) this.page.chooseHand(feature.id, Number(event.detail.value)); }}></cad-select>
			</label>
		`;
	}

	parameter(event: CustomEvent) {
		this.page.dispatchEvent(new CustomEvent('parameter', { detail: event.detail, bubbles: true }));
	}

	threadChoices(feature: Feature) {
		const document = this.page.document as CadDocument | null;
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
				<cad-select .label=${'Thread size'} .value=${size} .options=${sizes} @pick=${(event: CustomEvent) => this.page.chooseSize(feature, String(event.detail.value || ''))}></cad-select>
			</label>
			<label class="size">
				<span>Profile</span>
				<cad-select .label=${'Thread profile'} .value=${String(form)} .options=${types.map((label, index) => ({ value: String(index), label }))} @pick=${(event: CustomEvent) => this.page.chooseThread(feature, Number(event.detail.value))}></cad-select>
			</label>
			<label class="size">
				<span>Hand</span>
				<cad-select .label=${'Thread hand'} .value=${String(hand)} .options=${[{ value: '1', label: 'Right' }, { value: '-1', label: 'Left' }]} @pick=${(event: CustomEvent) => this.page.chooseHand(feature.id, Number(event.detail.value))}></cad-select>
			</label>
			<cad-field .label=${'Starts'} .hint=${'How many ridges wind around the screw. One is a normal thread. Two or more means the screw moves forward that many pitches in a single turn.'} .name=${`${feature.id}.starts`} .type=${'number'} .step=${'1'} .value=${String(starts ?? 1)} @field=${(event: CustomEvent) => this.page.parameter(event)}></cad-field>
		`;
	}

	chooseSize(feature: Feature, id: string) {
		const size = threadSizes.find((item) => item.id === id);
		if (!size) return;
		this.page.dispatchEvent(new CustomEvent('parameter', { detail: { name: `${feature.id}.form`, value: '0' }, bubbles: true }));
		if (feature.radius) this.page.dispatchEvent(new CustomEvent('parameter', { detail: { name: feature.radius, value: String(size.radius) }, bubbles: true }));
		if (feature.pitch) this.page.dispatchEvent(new CustomEvent('parameter', { detail: { name: feature.pitch, value: String(size.pitch) }, bubbles: true }));
		if (feature.depth) this.page.dispatchEvent(new CustomEvent('parameter', { detail: { name: feature.depth, value: String(size.depth) }, bubbles: true }));
	}

	chooseThread(feature: Feature, form: number) {
		const document = this.page.document as CadDocument | null;
		if (!document) return;
		const pitch = Number(document.parameters[feature.pitch || '']) || 1.5;
		const radius = Number(document.parameters[feature.radius || '']) || 5;
		const share = [0.6134, 0.5, 0.5, 0.6, 0.5][form] ?? 0.6;
		const depth = Math.min(radius * 0.45, Math.max(0.08, pitch * share));
		this.page.dispatchEvent(new CustomEvent('parameter', { detail: { name: `${feature.id}.form`, value: String(form) }, bubbles: true }));
		if (feature.depth) this.page.dispatchEvent(new CustomEvent('parameter', { detail: { name: feature.depth, value: String(depth) }, bubbles: true }));
	}

	chooseHand(id: string, hand: number) {
		this.page.dispatchEvent(new CustomEvent('parameter', { detail: { name: `${id}.hand`, value: String(hand) }, bubbles: true }));
	}

	ovalChoice(feature: Feature) {
		const document = this.page.document as CadDocument | null;
		const on = Number(document?.parameters?.[`${feature.id}.oval`]) > 0;
		return html`
			<label class="check">
				<input type="checkbox" .checked=${on} @change=${(event: Event) => this.page.chooseOval(feature, (event.target as HTMLInputElement).checked)} />
				Oval
			</label>
		`;
	}

	chooseOval(feature: Feature, on: boolean) {
		const document = this.page.document as CadDocument | null;
		this.page.dispatchEvent(new CustomEvent('parameter', { detail: { name: `${feature.id}.oval`, value: on ? '1' : '0' }, bubbles: true }));

		if (!on || !document) return;
		if (!(Number(document.parameters[`${feature.id}.radiusY`]) > 0)) {
			this.page.dispatchEvent(new CustomEvent('parameter', { detail: { name: `${feature.id}.radiusY`, value: String(document.parameters[feature.radius || ''] ?? '') }, bubbles: true }));
		}
		if (feature.type === 'tube' && !(Number(document.parameters[`${feature.id}.innerY`]) > 0)) {
			this.page.dispatchEvent(new CustomEvent('parameter', { detail: { name: `${feature.id}.innerY`, value: String(document.parameters[feature.inner || ''] ?? '') }, bubbles: true }));
		}
		if (feature.type === 'cone' && document.parameters[`${feature.id}.innerY`] === undefined) {
			this.page.dispatchEvent(new CustomEvent('parameter', { detail: { name: `${feature.id}.innerY`, value: String(document.parameters[feature.inner || `${feature.id}.inner`] ?? 0) }, bubbles: true }));
		}
	}

	sliceAxis(feature: Feature) {
		const document = this.page.document as CadDocument | null;
		const code = String(document?.parameters?.[`${feature.id}.axis`] ?? 2);
		const options = [{ value: '0', label: 'X' }, { value: '1', label: 'Y' }, { value: '2', label: 'Z' }];
		return html`
			<label class="size">
				<span>Axis</span>
				<cad-select .label=${'Axis'} .value=${code} .options=${options} @pick=${(event: CustomEvent) => {
					this.page.dispatchEvent(new CustomEvent('parameter', { detail: { name: `${feature.id}.axis`, value: String(event.detail.value ?? '2') }, bubbles: true }));
				}}></cad-select>
			</label>
		`;
	}

	slicePivot(feature: Feature) {
		const document = this.page.document as CadDocument | null;
		const axes: [string, string][] = [['x', 'X'], ['y', 'Y'], ['z', 'Z']];
		return html`
			<h2>Pivot<cad-help .subject=${'Pivot'} .text=${'Where the axis passes through. Zero keeps it on the middle of the solid.'}></cad-help></h2>
			${axes.map(([axis, label]) => this.page.field(document, [`p${axis}`, label, `${feature.id}.p${axis}`, 'mm']))}
		`;
	}

	field(document: CadDocument | null, [name, label, key, unit]: [string, string, string, string]) {
		const whole = unit === 'mm' || unit === '°' || unit === '' || ['x', 'y', 'z', 'px', 'py', 'pz', 'rx', 'ry', 'rz', 'sides'].includes(name);
		return html`<cad-field .label=${label} .name=${key} .unit=${unit} .type=${'number'} .step=${whole ? '1' : '0.1'} .value=${fieldValue(document, key)} @field=${(event: CustomEvent) => this.page.parameter(event)}></cad-field>`;
	}
}

if (!customElements.get('cad-property-fields')) customElements.define('cad-property-fields', CadPropertyFields);
