import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { constraintHosts, constraintLabel, constraintName, isCombo, itemAngle, itemConstraints, itemFields, itemKey, itemLength, itemName, itemRef, kindName, readField } from '@/library/sketchItems';
import { CadDocument, Feature, SketchItem } from '@/types/document';
import { addPivot, planeName, itemNote, contentsLabel, closedShapes, sketchSize } from './properties-lib';

/**
 * @view @component CadViewPropertySketch
 *
 * Sketch items, constraints, and ties.
 */
export class CadPropertySketch extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewPropertySketch');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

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
					<button class="name" type="button" @click=${() => this.page.showHeld(sketch.id, String(constraint.id || ''))}>${constraintName(constraint, document.parameters || {})}</button>
				</div>
			`)}
			<dl class="facts">
				<dt>Used by</dt><dd>${users.length ? users.map((item) => item.name || item.id).join(', ') : 'Nothing yet'}</dd>
			</dl>
			${this.page.poseSection(document, poseFields)}
		`;
	}

	constraintSection(document: CadDocument, sketch: Feature, constraint: { id?: string; type: string; a?: string; b?: string; line?: string; point?: string; value?: number | string }) {
		const key = typeof constraint.value === 'string' ? constraint.value : '';
		const unit = constraint.type === 'angle' ? '°' : 'mm';
		const value = key ? document.parameters?.[key] : constraint.value;
		return html`
			<h2>${constraint.type === 'distance' && !constraint.b ? 'Diameter' : constraintLabel(constraint.type)}</h2>
			<p class="note">${constraintName(constraint, document.parameters || {})} in ${sketch.name || sketch.id}</p>
			${key && Number.isFinite(value) ? html`<cad-field .label=${constraint.type === 'angle' ? 'Angle' : constraint.b ? 'Distance' : 'Diameter'} .name=${key} .unit=${unit} .type=${'number'} .step=${'1'} .value=${String(value)} @field=${(event: CustomEvent) => this.page.parameter(event)}></cad-field>` : ''}
			<div class="choices">
				<button type="button" @click=${() => this.page.dropHeld(sketch.id, String(constraint.id || ''))}>${constraint.type === 'coincident' ? 'Detach' : 'Remove'}</button>
			</div>
		`;
	}

	tieSection(document: CadDocument, tie: { id: string; type: string; a: string; b?: string; value?: string }) {
		const first = document.features?.find((item) => item.id === tie.a);
		const second = tie.b ? document.features?.find((item) => item.id === tie.b) : undefined;
		const key = tie.value || '';
		return html`
			<h2>${tie.type === 'lock' ? 'Lock position' : constraintLabel(tie.type)}</h2>
			<p class="note">${tie.type === 'lock' ? `Holds ${first?.name || tie.a}.` : `${first?.name || tie.a} stays. ${second?.name || tie.b} moves.`}</p>
			${key && document.parameters?.[key] !== undefined ? html`<cad-field .label=${'Gap'} .name=${key} .unit=${'mm'} .type=${'number'} .step=${'1'} .value=${String(document.parameters[key])} @field=${(event: CustomEvent) => this.page.parameter(event)}></cad-field>` : ''}
			<div class="choices">
				<button type="button" @click=${() => this.page.dropHeld('', tie.id)}>Remove</button>
			</div>
		`;
	}

	dropHeld(sketchId: string, id: string) {
		if (!id) return;
		this.page.dispatchEvent(new CustomEvent('drop', { detail: { sketch: sketchId, id }, bubbles: true }));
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
			${item.kind === 'text' ? html`<cad-field .label=${'Letters'} .name=${`letters:${sketch.id}:${item.id}`} .type=${'text'} .value=${item.text || ''} @field=${(event: CustomEvent) => this.page.parameter(event)}></cad-field>` : ''}
			${itemFields(item.kind, item.count).map(([field, label, unit, hint]) => {
				const key = itemKey(sketch.id, item.id, field);
				return html`<cad-field .label=${label} .name=${key} .unit=${unit} .hint=${hint || ''} .type=${'number'} .step=${step(unit)} .value=${String(readField(parameters, sketch.id, item.id, field))} @field=${(event: CustomEvent) => this.page.parameter(event)}></cad-field>`;
			})}
			${angle === null ? '' : html`<cad-field .label=${'Angle'} .name=${`turn:${sketch.id}:${item.id}`} .unit=${'°'} .type=${'number'} .step=${'1'} .value=${String(angle)} @field=${(event: CustomEvent) => this.page.parameter(event)}></cad-field>`}
			${this.page.heldFold(itemConstraints(sketch, item.id).map((constraint) => ({
				id: String(constraint.id),
				name: constraintName(constraint, parameters),
				sketch: sketch.id,
				drop: constraint.type === 'coincident' ? 'Detach' : 'Remove',
			})))}
		`;
	}

	tieFold(document: CadDocument, featureId: string) {
		const ties = (document.constraints || []).filter((tie) => tie.a === featureId || tie.b === featureId);
		return this.page.heldFold(ties.map((tie) => ({
			id: tie.id,
			name: tie.type === 'lock' ? 'Lock position' : constraintLabel(tie.type),
			sketch: '',
			drop: 'Remove',
		})));
	}

	heldFold(rows: { id: string; name: string; sketch: string; drop: string }[]) {
		if (!rows.length) return '';
		const open = !!this.page.openHeld;
		return html`
			<div class="fold-row">
				<button class="fold" type="button" aria-expanded=${open ? 'true' : 'false'} aria-label=${open ? 'Collapse Constraints' : 'Expand Constraints'} @click=${() => this.page.toggleHeld()}>
					<span class="twist">${open ? '▾' : '▸'}</span>Constraints
				</button>
				<cad-help .subject=${'Constraints'} .text=${'Rules that hold this shape or solid. The number is how many it has. Click a name to highlight every shape it holds. Remove takes the constraint off every shape it holds.'}></cad-help>
				<span class="tally">${rows.length}</span>
			</div>
			${open ? rows.map((row) => html`
				<div class="held-row">
					<button class="name" type="button" @click=${() => this.page.showHeld(row.sketch, row.id)}>${row.name}</button>
					<button type="button" @click=${() => this.page.dropHeld(row.sketch, row.id)}>${row.drop}</button>
				</div>
			`) : ''}
		`;
	}

	toggleHeld() {
		this.page.openHeld = !this.page.openHeld;
	}

	showHeld(sketchId: string, id: string) {
		const document = this.page.document as CadDocument | null;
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
		this.page.dispatchEvent(new CustomEvent('hold', { detail: { ids }, bubbles: true }));
	}
}

if (!customElements.get('cad-property-sketch')) customElements.define('cad-property-sketch', CadPropertySketch);
