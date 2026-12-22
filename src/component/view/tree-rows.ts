import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { combineId, isMovableSolid, partHidden, partLocked } from '@/library/localShape';
import { closedItem, parseItemRef } from '@/library/sketchItems';
import { Body, Feature, Instance } from '@/types/document';
import { Folder, browserRows } from './tree-lib';

/**
 * @view @component CadViewTreeRows
 *
 * Tree rows, selection, and visibility.
 */
export class CadTreeRows extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewTreeRows');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	clearClick(event: MouseEvent) {
		if (event.button !== 0) return;
		if (event.composedPath().some((node) => node instanceof HTMLElement && (node.tagName === 'LI' || node.tagName === 'BUTTON' || node.tagName === 'INPUT' || node.tagName === 'CAD-CONTEXT-MENU'))) return;
		this.page.anchor = '';
		this.page.dispatchEvent(new CustomEvent('select', { detail: { clear: true }, bubbles: true }));
	}

	rowKey(event: KeyboardEvent, id: string) {
		if (event.target !== event.currentTarget) return;

		if (event.key !== 'Enter' && event.key !== ' ') return;

		event.preventDefault();
		this.page.choose(id, event);
	}

	choose(id: string, event?: MouseEvent | KeyboardEvent) {
		if (this.page.dragMoved) {
			this.page.dragMoved = false;
			return;
		}
		const toggle = !!(event?.ctrlKey || event?.metaKey);
		const shift = !!event?.shiftKey && !toggle;
		if (shift) window.getSelection()?.removeAllRanges();
		if (shift && this.page.anchor) {
			const rows = browserRows(this.page.features || [], this.page.bodies || [], this.page.folders || [], new Set(this.page.folded || []), this.page.instances || [], this.page.sources || {}, this.page.joints || [], this.page.ties || []).map((row) => row.id);
			const start = rows.indexOf(String(this.page.anchor));
			const end = rows.indexOf(id);
			if (start >= 0 && end >= 0) {
				const low = Math.min(start, end);
				const high = Math.max(start, end);
				const span = rows.slice(low, high + 1);
				const ids = span[0] === this.page.anchor ? span : span.reverse();
				this.page.dispatchEvent(new CustomEvent('select', { detail: { ids }, bubbles: true }));
				return;
			}
		}
		if (!shift || !this.page.anchor) this.page.anchor = id;
		this.page.dispatchEvent(new CustomEvent('select', { detail: { id, toggle }, bubbles: true }));
	}

	combineIds(): string[] {
		const features = (this.page.features || []) as Feature[];
		const shapes = this.page.combineItems();
		if (shapes.length) return shapes;
		const seen = new Set<string>();
		const ids: string[] = [];
		for (const id of this.page.picked || []) {
			const next = combineId(features, id);
			if (!next || seen.has(next)) continue;
			seen.add(next);
			ids.push(next);
		}
		return ids;
	}

	combineItems(): string[] {
		const features = (this.page.features || []) as Feature[];
		const picked: string[] = this.page.picked || [];
		const refs = picked.map(parseItemRef);
		if (!refs.length || refs.some((ref) => !ref || ref.sketch !== refs[0]?.sketch)) return [];
		const sketch = features.find((feature) => feature.id === refs[0]?.sketch);
		const closed = refs.every((ref) => closedItem(sketch?.items?.find((item) => item.id === ref?.item)));
		return closed ? picked : [];
	}

	rowHidden(id: string) {
		const item = parseItemRef(id);
		if (item) {
			if ((this.page.concealed || []).includes(id) || (this.page.concealed || []).includes(item.sketch)) return true;
			return partHidden(item.sketch, this.page.features || [], this.page.bodies || [], this.page.revealed || [], this.page.concealed || []);
		}
		return partHidden(id, this.page.features || [], this.page.bodies || [], this.page.revealed || [], this.page.concealed || []);
	}

	rowLocked(id: string) {
		return partLocked(id, this.page.features || [], this.page.bodies || [], this.page.revealed || [], this.page.concealed || []);
	}

	rowEyeHidden(id: string) {
		return this.page.rowLocked(id) ? false : this.page.rowHidden(id);
	}

	reveal(id: string, event: Event) {
		event.preventDefault();
		event.stopPropagation();
		this.page.dispatchEvent(new CustomEvent('reveal', { detail: { id }, bubbles: true }));
	}

	preview(id: string) {
		this.page.dispatchEvent(new CustomEvent('preview', { detail: { id }, bubbles: true }));
	}

	toggle(id: string, event: Event) {
		event.preventDefault();
		event.stopPropagation();
		this.page.dispatchEvent(new CustomEvent('fold', { detail: { id }, bubbles: true }));
	}

	featureAt(id: string): Feature | undefined {
		const direct = ((this.page.features || []) as Feature[]).find((item) => item.id === id);
		if (direct) return direct;
		for (const instance of (this.page.instances || []) as Instance[]) {
			const prefix = `${instance.id}:`;
			if (!id.startsWith(prefix)) continue;
			return (instance.features || []).find((item) => item.id === id.slice(prefix.length));
		}
		return undefined;
	}

	foldersAt(id: string): Folder[] {
		for (const instance of (this.page.instances || []) as Instance[]) {
			const prefix = `${instance.id}:`;
			if (!id.startsWith(prefix)) continue;
			return (instance.folders || []).map((folder) => ({ id: `${instance.id}:${folder.id}`, name: folder.name }));
		}
		return (this.page.folders || []) as Folder[];
	}

	movableShape(bodyId: string): string {
		const body = ((this.page.bodies || []) as Body[]).find((item) => item.id === bodyId);
		if (!body || body.features.length !== 1) return '';
		const feature = ((this.page.features || []) as Feature[]).find((item) => item.id === body.features[0]);
		return feature && isMovableSolid(feature.type) ? feature.id : '';
	}
}

if (!customElements.get('cad-tree-rows')) customElements.define('cad-tree-rows', CadTreeRows);
