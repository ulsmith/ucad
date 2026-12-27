import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { itemName, itemOwning, itemRef, parseItemRef } from '@/library/sketchItems';
import { Feature, SketchItem } from '@/types/document';

/**
 * @view @component CadViewSketch
 *
 * Start a sketch, draw, and finish it.
 */
export class CadSketch extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewSketch');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	endMode() {
		if (this.page.compoundPick) {
			const anchor = String(this.page.compoundAnchor || '');
			this.page.compoundPick = '';
			this.page.compoundAnchor = '';
			if (anchor) {
				this.page.picked = [anchor];
				this.page.selected = anchor;
			}
			this.page.status = this.page.kernelNote();

			return;
		}
		if (this.page.constraint) {
			this.page.constraint = '';
			this.page.live = '';
			this.page.tool = 'select';
			this.page.status = this.page.sketching ? this.page.sketchHint() : this.page.kernelNote();

			return;
		}
		if (this.page.sketching) {
			this.page.finishSketch();
			return;
		}
		this.page.stopEdge();
		this.page.tool = 'select';
		this.page.measuring = false;
		this.page.measurePoints = [];
		this.page.measureText = '';
		this.page.constraint = '';
		this.page.live = '';
		this.page.sketchAnchor = null;
		this.page.status = this.page.kernelNote();
	}

	startSketch(plane: string) {
		this.page.planeAsk = false;
		this.page.compoundPick = '';
		this.page.compoundAnchor = '';
		if (this.page.isAssembly()) {
			this.page.status = this.page.partTabNote();
			return;
		}
		if (plane === 'face') {
			const viewport = this.page.shadowRoot?.querySelector('cad-viewport') as { faceFrame?: () => unknown } | null;
			const frame = viewport?.faceFrame?.();
			if (!frame) {
				this.page.status = 'Pick a face, then sketch on it.';
				return;
			}
			void this.page.runFeature({ command: 'sketch', plane: 'face', frame }).then((ok) => { if (ok) this.page.advanceGuide('sketch'); }, () => undefined);
			return;
		}
		void this.page.runFeature({ command: 'sketch', plane: plane || 'xy' }).then((ok) => { if (ok) this.page.advanceGuide('sketch'); }, () => undefined);
	}

	modeLabel() {
		if (this.page.compoundPick === 'merge') return 'Merge';
		if (this.page.compoundPick === 'diff') return 'Diff';
		if (this.page.compoundPick === 'intersect') return 'Intersect';
		if (this.page.edgePick === 'fillet') return 'Round';
		if (this.page.edgePick === 'chamfer') return 'Chamfer';
		if (this.page.measuring) return 'Measure';
		if (this.page.constraint) return 'Constraint';
		if (this.page.sketching) return 'Sketch';
		return '';
	}

	toggleSketch() {
		this.page.noteUse('sketch');
		if (this.page.isAssembly()) {
			this.page.status = this.page.partTabNote();
			return;
		}
		if (this.page.sketching) {
			this.page.finishSketch();
			return;
		}
		const selectedId = String(this.page.selected || '');
		const owned = this.page.ownerOf(selectedId);
		const linkedSketch = !!owned?.local && (owned.instance.features || []).some((item) => item.id === owned.local && item.type === 'sketch');
		const selected = this.page.document?.features?.find((item: Feature) => item.id === this.page.selected);
		if (linkedSketch || selected?.type === 'sketch') this.page.beginSketch(selectedId);
		else this.page.planeAsk = true;
	}

	beginSketch(id: string) {
		this.page.compoundPick = '';
		this.page.compoundAnchor = '';
		if (this.page.isAssembly()) {
			this.page.status = this.page.partTabNote();
			return;
		}
		const owned = this.page.ownerOf(id);
		const feature = owned?.local
			? (owned.instance.features || []).find((item) => item.id === owned.local)
			: this.page.document?.features?.find((item: Feature) => item.id === id);
		if (!feature || feature.type !== 'sketch') return;
		this.page.stopMove();
		this.page.measuring = false;
		this.page.measurePoints = [];
		this.page.measureText = '';
		this.page.constraint = '';
		this.page.picked = [id];
		this.page.selected = id;
		this.page.sketchId = id;
		this.page.sketching = true;
		this.page.releaseSketchTool();
		this.page.status = this.page.sketchHint();
		this.page.advanceGuide('sketch');
	}

	releaseSketchTool() {
		this.page.tool = 'select';
		this.page.constraint = '';
		this.page.live = '';
		this.page.sketchAnchor = null;
		const picks = ((this.page.picked || []) as string[]).filter((id) => !parseItemRef(String(id)));
		const selected = String(this.page.selected || '');
		const item = parseItemRef(selected);
		if (item && !picks.includes(item.sketch)) picks.push(item.sketch);
		if (picks.length === (this.page.picked || []).length && !item) return;
		this.page.picked = picks;
		if (item) this.page.selected = picks[picks.length - 1] || item.sketch;
	}

	finishSketch() {
		const sketch = this.page.sketchFeature();
		this.page.sketching = false;
		this.page.releaseSketchTool();
		this.page.status = sketch ? `Finished ${sketch.name || sketch.id}. Extrude it from Modify, or start another sketch.` : this.page.kernelNote();
		this.page.advanceGuide('sketch');
	}

	sketchHint() {
		const sketch = this.page.sketchFeature();
		const label = sketch ? sketch.name || sketch.id : 'the sketch';
		return `Sketching on ${label}. Pick a tool and draw. Finish sketch frees the view.`;
	}

	setTool(tool: string) {
		this.page.noteUse(tool);
		if (tool === this.page.tool && tool !== 'select') {
			this.page.tool = 'select';
			this.page.constraint = '';
			this.page.live = '';
			this.page.status = this.page.sketching ? this.page.sketchHint() : this.page.kernelNote();
			return;
		}
		if (tool !== 'select' && (!this.page.sketching || !this.page.sketchFeature())) {
			this.page.tool = 'select';
			this.page.status = 'Start a sketch first. Use Start sketch at the front of the Sketch tools.';
			return;
		}
		if (tool !== 'select') {
			this.page.compoundPick = '';
			this.page.compoundAnchor = '';
			this.page.constraint = '';
			this.page.stopMove();
		}
		this.page.tool = tool;
		const hints: Record<string, string> = {
			select: 'Click a part to select it, then drag that selection to move it. Right-click, or press and hold, to choose the part or its parent.',
			line: 'Click the start, then click the end. The pointer snaps to a nearby point or edge. Right-click cancels.',
			curve: 'Click the start, then the end. Click the curve to add a handle, then drag that handle to bend it. Right-click cancels the length.',
			arc: 'Click the start, then the end, then pull the bulge. The pointer snaps to a nearby point or edge. Near the middle a free pointer snaps to a uniform arc; pull toward either end to bias it.',
			'center-arc': 'Click the centre, then the radius, then where the arc stops. The stop snaps to a point or a line the circle meets, or you can stop anywhere on the circle. Right-click cancels.',
			circle: 'Click the centre, then click the edge. Right-click cancels.',
			rectangle: 'Click one corner, then the opposite corner. Right-click cancels.',
			polygon: 'Click the centre, then click where a corner goes. It has 6 sides; change them in Properties.',
			text: 'Click where the letters start. They read “Text” at 8 mm. Change the letters and the size in Properties. Extrude them, then diff that solid to cut them into a shape.',
			trim: 'Click the piece of a line or shape between two crossings to cut it away.',
		};
		this.page.status = tool === 'select' && this.page.sketching ? this.page.sketchHint() : hints[tool] || this.page.kernelNote();
		if (this.page.compoundPick) this.page.noteCompound();
		this.page.advanceGuide(tool);
	}

	onSketch(event: CustomEvent) {
		const detail = event.detail || {};
		if (detail.dragging !== undefined) {
			this.page.showDrag(String(detail.dragging || ''));
			return;
		}
		if (detail.edge && this.page.edgePick) {
			const edge = detail.edge;
			void this.page.sendEdge({
				type: 'edge',
				kind: this.page.edgePick,
				body: edge.body,
				at: edge.at,
				along: edge.along,
				...(edge.part ? { target: edge.part } : {}),
				...(this.page.edgeFeature ? { feature: this.page.edgeFeature } : {}),
			});
			return;
		}
		if (detail.clearSelection) {
			this.page.clearSelection();
			return;
		}
		if (detail.pickPart) {
			this.page.pickPart(String(detail.pickPart.id || ''), !!detail.pickPart.shift, !!detail.pickPart.keep);
			return;
		}
		if (detail.compound) {
			const hit = String(detail.id || '');
			if (hit) {
				const resolved = this.page.resolvePickId(hit);
				if (!(this.page.picked || []).includes(resolved)) this.page.pickPart(resolved);
			}
			this.page.combine(String(detail.compound));

			return;
		}
		if (detail.pick) {
			const clicked = String(detail.pick.face || '').split('.')[0];
			let part = String(detail.pick.part || clicked);
			const owned = this.page.ownerOf(this.page.resolvePickId(part));
			if (owned) part = owned.instance.id;
			if (part === clicked) {
				this.page.faceTriangle = Number.isInteger(detail.pick.triangle) ? detail.pick.triangle : null;
				this.page.face = detail.pick.face;
				this.page.faceStart = detail.pick.start ?? null;
				this.page.pickPart(part, false, false, true);
			} else {
				this.page.face = '';
				this.page.faceStart = null;
				this.page.faceTriangle = null;
				this.page.pickPart(part);
			}

			if (this.page.compoundPick) return;
			if (this.page.waitingTie()) return;

			const label = this.page.document?.instances?.find((item) => item.id === part)?.name || part;
			this.page.status = `${label}. ${this.page.kernelNote()}`;
			return;
		}
		if (detail.movePart) {
			this.page.beginMove(String(detail.movePart));
			return;
		}
		if (detail.pivot) {
			this.page.setPivot(String(detail.pivot.id || ''), detail.pivot);
			return;
		}
		if (detail.endMove) {
			this.page.showDrag('');
			this.page.stopMove();
			return;
		}
		if (detail.cancelMove) {
			this.page.showDrag('');
			this.page.stopMove();
			this.page.status = this.page.kernelNote();
			return;
		}
		if (detail.solidMenu === 'hide') {
			this.page.toggleReveal(String(detail.id || ''));
			return;
		}
		if (detail.solidMenu === 'copy') {
			this.page.copyIds(this.page.chosenIds(String(detail.id || '')));
			return;
		}
		if (detail.solidMenu === 'save') {
			void this.page.saveAsPart(String(detail.id || ''));
			return;
		}
		if (detail.solidMenu === 'paste') {
			this.page.pastePart('', '');
			return;
		}
		if (detail.solidMenu === 'undo') {
			void this.page.undo();
			return;
		}
		if (detail.solidMenu === 'redo') {
			void this.page.redo();
			return;
		}
		if (detail.solidMenu === 'delete') {
			this.page.removeAsked({ target: 'feature', id: String(detail.id || '') });
			return;
		}
		if (detail.live !== undefined) this.page.live = String(detail.live || '');
		if (detail.select) this.page.toggleSelect(detail.select);
		else if (detail.move) {
			this.page.showDrag('');
			this.page.moveFeature(detail.move);
		}
		else if (detail.measure) this.page.addMeasure(detail.measure);
		else if (detail.pull) this.page.commit({ pull: detail.pull });
		else if (detail.drag) this.page.commit({ sketch: { drag: detail.drag } });
		else if (detail.shift) this.page.commit({ sketch: { shift: detail.shift } });
		else if (detail.line) this.page.commit({ sketch: { line: detail.line } });
		else if (detail.curve) this.page.commit({ sketch: { curve: detail.curve } });
		else if (detail.curvePoint) this.page.commit({ sketch: { curvePoint: detail.curvePoint } });
		else if (detail.arc) this.page.commit({ sketch: { arc: detail.arc } });
		else if (detail.circle) this.page.commit({ sketch: { circle: detail.circle } });
		else if (detail.rectangle) this.page.commit({ sketch: { rectangle: detail.rectangle } });
		else if (detail.polygon) this.page.commit({ sketch: { polygon: detail.polygon } });
		else if (detail.text) this.page.commit({ sketch: { text: detail.text } });
		else if (detail.trim) this.page.commit({ sketch: { trim: detail.trim } });
		else if (detail.status) this.page.status = detail.status;
	}

	toggleSelect(hit: { point?: string; entity?: string }) {
		const sketch = this.page.sketchFeature();
		if (hit.point && !hit.entity && sketch && this.page.constraintUsesEntity(String(this.page.constraint || ''))) {
			const entity = this.page.constraintEntityAt(sketch, hit.point);
			if (entity) hit = { entity };
		}
		const selection = {
			points: [...(this.page.selection?.points || [])],
			entities: [...(this.page.selection?.entities || [])],
		};
		if (hit.point) {
			const index = selection.points.indexOf(hit.point);
			if (index >= 0) selection.points.splice(index, 1);
			else selection.points.push(hit.point);
		}
		if (hit.entity) {
			const index = selection.entities.indexOf(hit.entity);
			if (index >= 0) selection.entities.splice(index, 1);
			else selection.entities.push(hit.entity);
		}
		while (selection.points.length + selection.entities.length > 2) {
			if (selection.points.length) selection.points.shift();
			else selection.entities.shift();
		}
		this.page.selection = selection;
		const owner = itemOwning(sketch, String(hit.entity || hit.point || ''));
		if (sketch && owner) {
			const ref = itemRef(sketch.id, owner.id);
			const chosen = [...selection.entities, ...selection.points].some((id) => itemOwning(sketch, id)?.id === owner.id);
			if (chosen) this.page.selected = ref;
			else if (this.page.selected === ref) this.page.selected = '';
		}
		if (this.page.constraint) this.page.addConstraint(String(this.page.constraint));
	}

	sketchItems(sketchId: string): SketchItem[] {
		return (this.page.document?.features || []).find((feature: Feature) => feature.id === sketchId)?.items || [];
	}

	sketchReport(sketchId: string, before: SketchItem[], edit: Record<string, unknown>): string {
		const after = this.page.sketchItems(sketchId);
		const had = new Set(before.map((item) => item.id));
		const has = new Set(after.map((item) => item.id));
		const added = after.filter((item) => !had.has(item.id));
		const removed = before.filter((item) => !has.has(item.id));
		const names = (items: SketchItem[]) => items.map(itemName).join(', ');
		if (edit.curvePoint) {
			const spot = edit.curvePoint as { item?: string; x?: number; y?: number };
			const itemId = String(spot.item || '');
			const made = after.find((item) => item.id === itemId);
			const sketch = (this.page.document?.features || []).find((feature: Feature) => feature.id === sketchId);
			if (made && sketch) {
				this.page.selected = itemRef(sketchId, made.id);
				this.page.picked = [];
				const handles = (sketch.points || []).filter((point) => point.id.startsWith(`${made.id}-p`));
				let chosen = '';
				let nearest = Infinity;
				for (const handle of handles) {
					const distance = Math.hypot(handle.x - Number(spot.x), handle.y - Number(spot.y));
					if (distance < nearest) {
						chosen = handle.id;
						nearest = distance;
					}
				}
				this.page.selection = { points: chosen ? [chosen] : [], entities: [] };
				return `Added a handle on ${itemName(made)}. Drag it to bend the curve.`;
			}
		}
		if (edit.trim) {
			const loosened = removed.filter((item) => item.kind !== 'line');
			return `Trimmed back to the crossings.${loosened.length ? ` ${names(loosened)} became lines so it could be cut.` : ''}`;
		}
		if (edit.mirror) {
			const across = (edit.mirror as { axis?: string }).axis ? 'the line' : 'the vertical axis';
			if (added.length) {
				this.page.selected = itemRef(sketchId, added[added.length - 1].id);
				this.page.picked = [];
			}
			return added.length ? `Mirrored ${names(added)} across ${across}.` : this.page.kernelNote();
		}
		if (added.length === 1) {
			const made = added[0];
			const ref = itemRef(sketchId, made.id);
			this.page.selected = ref;
			this.page.picked = edit.combine ? [ref] : [];
			if (made.target) {
				const parts = [made.target, ...(made.tools || [])].map((id) => after.find((item) => item.id === id)).filter((item): item is SketchItem => !!item);
				return `Made ${itemName(made)} from ${names(parts)}. Delete it to get them back on their own.`;
			}
			if (made.kind === 'curve') return `Added ${itemName(made)}. Click the curve to add a handle, then drag the handle to bend it.`;
			if (made.kind === 'text') return `Added ${itemName(made)}. Change the letters in Properties, then extrude them.`;
			return `Added ${itemName(made)}. Change its sizes in Properties.`;
		}
		if (added.length) return `Added ${names(added)}.`;
		if (removed.length) return `Deleted ${names(removed)}.`;
		return this.page.kernelNote();
	}
}

if (!customElements.get('cad-sketch')) customElements.define('cad-sketch', CadSketch);
