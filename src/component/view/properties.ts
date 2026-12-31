import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { findConstraint, findItem } from '@/library/sketchItems';
import { CadDocument } from '@/types/document';
import { cadDocument } from '@/store/document';
import '../common/field';
import '../common/help';
import '../common/select';
import { plateLabels, referencedParameters, grouped, selectionFields, positionField, placementFields, instanceFields, heldNote, loftSpans, featureHelp, featureTitle } from './properties-lib';
import { CadPropertyFields } from './property-fields';
import { CadPropertyLook } from './property-look';
import { CadPropertySketch } from './property-sketch';
import { CadPropertyPose } from './property-pose';
import { CadPropertyEdges } from './property-edges';

/**
 * @view @component CadViewProperties
 *
 * Sizes for the feature selected in the tree.
 * Several selected parts show only the values they all have, and an edit sets each of them.
 */
class CadProperties extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewProperties');
		this.fieldsJob = new CadPropertyFields();
		this.fieldsJob.page = this;
		this.lookJob = new CadPropertyLook();
		this.lookJob.page = this;
		this.sketchJob = new CadPropertySketch();
		this.sketchJob.page = this;
		this.poseJob = new CadPropertyPose();
		this.poseJob.page = this;
		this.edgesJob = new CadPropertyEdges();
		this.edgesJob.page = this;
		this.attachJobs();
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
		this.showPivot = false;
	}

	static get observedProperties() {
		return ['document', 'selected', 'picked', 'error', 'live', 'openPose', 'openHeld', 'people', 'owner', 'playSeconds', 'edgeMarks', 'locked', 'showPivot'];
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
			${document?.kind === 'assembly' ? this.gridChoices({ id: document.id, grids: document.grids }) : body ? this.gridChoices(body) : ''}
			`}
		`;
	}

	propertyChanged(name?: string) {
		if (name === 'selected' || name === 'document') this.keepEdgeMarks();
		if (name === 'selected') this.openHeld = false;
		this.updateTemplate();
	}

	/** Read the open part and selection from the document store. */
	connected() {
		const root = this.getRootNode();
		if (!(root instanceof ShadowRoot) || (root.host as HTMLElement)?.localName !== 'cad-template-workspace') return;
		this.stopStore = cadDocument.subscribe(() => this.readStore());
		this.readStore();
	}

	/** Stop reading the document store. */
	disconnected() {
		this.stopStore?.();
		this.stopStore = null;
	}

	/** Copy the store document and selection onto this panel. */
	readStore() {
		this.document = cadDocument.document;
		this.selected = cadDocument.selected;
		this.picked = cadDocument.picked;
	}

	/** Copy each job view's actions onto the properties panel. */
	attachJobs() {
		const jobs = [this.fieldsJob, this.lookJob, this.sketchJob, this.poseJob, this.edgesJob];
		for (const job of jobs) {
			job.page = this;
			for (const name of Object.getOwnPropertyNames(Object.getPrototypeOf(job))) {
				if (name === 'constructor' || name === 'template') continue;
				if (typeof this[name] === 'function') continue;
				const method = job[name];
				if (typeof method !== 'function') continue;
				this[name] = (...args) => method.apply(job, args);
			}
		}
	}

}

if (!customElements.get('cad-properties')) customElements.define('cad-properties', CadProperties);
