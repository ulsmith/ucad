import CustomHTMLElement from 'custom-web-component';
import { html, svg } from 'lit-html';
import { CadDocument, Feature } from '@/types/document';

/**
 * @view @component CadViewPropertyEdges
 *
 * Fillet and chamfer edges.
 */
export class CadPropertyEdges extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewPropertyEdges');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	edgeList(feature: Feature) {
		const document = this.page.document as CadDocument | null;
		const edges = feature.edges || [];
		const radius = feature.type === 'fillet';
		const word = radius ? 'round' : 'chamfer';
		const marked = new Set<string>((this.page.edgeMarks || []).filter((id: string) => edges.some((edge) => edge.id === id)));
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
						<input type="checkbox" aria-label=${'Select every edge'} .checked=${all} .indeterminate=${partial} @change=${(event: Event) => this.page.markEdges((event.target as HTMLInputElement).checked ? edges.map((edge) => edge.id) : [])} />
						<cad-field .label=${'Selected'} .name=${`${feature.id}.marked`} .unit=${'mm'} .hint=${radius ? 'Sets the radius of every ticked edge' : 'Sets the chamfer of every ticked edge'} .type=${'number'} .step=${'1'} .placeholder=${chosen.length && shared === '' ? 'Mixed' : ''} .value=${shared} @field=${(event: CustomEvent) => {
							const targets = chosen.length ? chosen : edges;
							if (!chosen.length) this.page.markEdges(edges.map((edge) => edge.id));
							this.page.setEdgeAmounts(targets, String(event.detail.value || ''), radius ? 'Radius' : 'Chamfer');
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
						<input type="checkbox" aria-label=${`Select edge ${index + 1}`} .checked=${marked.has(edge.id)} @change=${(event: Event) => this.page.toggleEdge(edge.id, (event.target as HTMLInputElement).checked)} />
						<cad-field .label=${first} .name=${edge.amount} .unit=${'mm'} .type=${'number'} .step=${'1'} .value=${String(document?.parameters?.[edge.amount] ?? '')} @field=${(event: CustomEvent) => this.page.parameter(event)}></cad-field>
						<button type="button" class="trash" aria-label=${`Remove edge ${index + 1}`} @click=${() => this.page.removeEdge(feature.id, edge.id)}>${trash}</button>
					</div>
					<div class="row more">
						<cad-select .label=${`Edge ${index + 1} mode`} .value=${mode} .options=${modes} @pick=${(event: CustomEvent) => this.page.chooseEdgeMode(feature.id, edge.id, String(event.detail.value || 'uniform'))}></cad-select>
					</div>
					${two ? html`<div class="row more">
						<cad-field .label=${second} .name=${edge.amount2} .unit=${'mm'} .type=${'number'} .step=${'1'} .value=${String(document?.parameters?.[edge.amount2 || ''] ?? '')} @field=${(event: CustomEvent) => this.page.parameter(event)}></cad-field>
						<button type="button" aria-pressed=${edge.flip ? 'true' : 'false'} @click=${() => this.page.flipEdge(feature.id, edge.id, mode, !edge.flip)}>Flip</button>
					</div>` : ''}
					</div>
				`;
				})}
				<button type="button" @click=${() => this.page.addEdge(feature)}>Add edge</button>
				<button type="button" @click=${() => this.page.dropTrim(feature.id)}>Remove ${word}</button>
			</div>
		`;
	}

	markEdges(ids: string[]) {
		this.page.edgeMarks = ids;
		this.page.publishMarks();
	}

	toggleEdge(id: string, on: boolean) {
		const marks = new Set<string>(this.page.edgeMarks || []);
		if (on) marks.add(id);
		else marks.delete(id);
		this.page.edgeMarks = [...marks];
		this.page.publishMarks();
	}

	keepEdgeMarks() {
		const feature = (this.page.document?.features || []).find((item: Feature) => item.id === this.page.selected);
		const live = new Set((feature?.edges || []).map((edge) => edge.id));
		const marks = (this.page.edgeMarks || []).filter((id: string) => live.has(id));
		const same = marks.length === (this.page.edgeMarks || []).length && marks.every((id: string, index: number) => id === this.page.edgeMarks[index]);
		if (same) return;
		this.page.edgeMarks = marks;
		this.page.publishMarks();
	}

	publishMarks() {
		this.page.dispatchEvent(new CustomEvent('edgemarks', { detail: { ids: [...(this.page.edgeMarks || [])] }, bubbles: true }));
	}

	setEdgeAmounts(edges: { amount: string }[], value: string, label: string) {
		const names = edges.map((edge) => edge.amount).filter(Boolean);
		if (!names.length) return;
		this.page.dispatchEvent(new CustomEvent('parameters', { detail: { names, value, label }, bubbles: true }));
	}

	addEdge(feature: Feature) {
		this.page.dispatchEvent(new CustomEvent('edgepick', { detail: { kind: feature.type, feature: feature.id }, bubbles: true }));
	}

	chooseEdgeMode(featureId: string, edgeId: string, mode: string) {
		this.page.dispatchEvent(new CustomEvent('edgemode', { detail: { feature: featureId, edge: edgeId, mode }, bubbles: true }));
	}

	flipEdge(featureId: string, edgeId: string, mode: string, flip: boolean) {
		this.page.dispatchEvent(new CustomEvent('edgemode', { detail: { feature: featureId, edge: edgeId, mode, flip }, bubbles: true }));
	}

	removeEdge(featureId: string, edgeId: string) {
		this.page.dispatchEvent(new CustomEvent('unedge', { detail: { feature: featureId, edge: edgeId }, bubbles: true }));
	}

	dropTrim(featureId: string) {
		this.page.dispatchEvent(new CustomEvent('remove', { detail: { target: 'feature', id: featureId }, bubbles: true }));
	}
}

if (!customElements.get('cad-property-edges')) customElements.define('cad-property-edges', CadPropertyEdges);
