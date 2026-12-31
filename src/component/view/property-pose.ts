import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { CadDocument } from '@/types/document';
import { poseKind } from './properties-lib';

/**
 * @view @component CadViewPropertyPose
 *
 * Position, pivot, and turn fields.
 */
export class CadPropertyPose extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewPropertyPose');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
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
					${shown ? rows.map((field) => this.page.field(document, field)) : ''}
				`;
			})}
		`;
	}

	togglePose(id: string) {
		const open = new Set<string>(this.page.openPose || ['position']);
		if (open.has(id)) open.delete(id);
		else open.add(id);
		this.page.openPose = [...open];
	}
}

if (!customElements.get('cad-property-pose')) customElements.define('cad-property-pose', CadPropertyPose);
