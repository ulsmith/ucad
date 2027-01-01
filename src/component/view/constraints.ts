import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { roundMeasure } from '@/kernel/measure';
import { isDroppedShape } from '@/library/localShape';
import { itemEntities, itemOwning, itemPoints, itemRef, parseItemRef } from '@/library/sketchItems';
import { CadDocument, Feature } from '@/types/document';
import { angleBetween } from './workspace-lib';

/**
 * @view @component CadViewConstraints
 *
 * Sketch constraints and solid ties.
 */
export class CadConstraints extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewConstraints');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	waitConstraint(message: string) {
		this.page.error = '';
		this.page.status = message;
	}

	addConstraint(type: string) {
		this.page.noteUse(type);

		if (type === 'flush' || type === 'centre' || type === 'gap' || type === 'coaxial' || type === 'pin') {
			this.page.addTie(type);

			return;
		}

		if (!this.page.sketching) {
			this.page.status = 'Start a sketch first.';

			return;
		}

		const sketch = this.page.sketchFeature();

		if (!sketch) return;
		this.page.constraint = type;
		this.page.tool = 'select';
		this.page.live = '';
		this.page.sketchAnchor = null;
		const points = this.page.selection?.points || [];
		const entities = (this.page.selection?.entities || []).map((id: string) => sketch.entities?.find((entity) => entity.id === id)).filter(Boolean);
		const lines = entities.filter((entity) => entity.type === 'line');
		const circles = entities.filter((entity) => entity.type === 'circle');
		let constraint: Record<string, unknown> | null = null;
		if (type === 'horizontal' || type === 'vertical') {
			if (!lines[0]) {
				this.page.waitConstraint(`${type} needs a line. Click the line.`);
				return;
			}
			constraint = { type, line: lines[0].id };
		}
		if (type === 'coincident') {
			if (points.length < 2) {
				this.page.waitConstraint('Coincident needs two points. Click them.');
				return;
			}
			constraint = { type, a: points[0], b: points[1] };
		}
		if (type === 'diameter') {
			if (!circles[0]) {
				this.page.waitConstraint('Diameter needs a circle. Click it.');

				return;
			}
			constraint = { type: 'distance', a: circles[0].id, value: roundMeasure((Number(circles[0].radius) || 0) * 2) };
		}
		if (type === 'distance') {
			if (points.length >= 2) {
				const a = sketch.points?.find((point) => point.id === points[0]);
				const b = sketch.points?.find((point) => point.id === points[1]);
				constraint = { type, a: a.id, b: b.id, value: roundMeasure(Math.hypot(a.x - b.x, a.y - b.y)) };
			} else if (lines[0]) {
				const a = sketch.points?.find((point) => point.id === lines[0].a);
				const b = sketch.points?.find((point) => point.id === lines[0].b);
				constraint = { type, a: a.id, b: b.id, value: roundMeasure(Math.hypot(a.x - b.x, a.y - b.y)) };
			} else {
				this.page.waitConstraint('Distance needs two points or a line. Click them.');
				return;
			}
		}
		if (type === 'equal') {
			if (lines.length >= 2) constraint = { type, a: lines[0].id, b: lines[1].id };
			else if (circles.length >= 2) constraint = { type, a: circles[0].id, b: circles[1].id };
			else {
				this.page.waitConstraint('Equal needs two lines or two circles. Click them.');
				return;
			}
		}
		if (type === 'tangent') {
			const pair = entities.filter((entity) => entity.type === 'line' || entity.type === 'circle');
			if (pair.length >= 2 && pair[0].type !== pair[1].type) constraint = { type, a: pair[0].id, b: pair[1].id };
			else if (circles.length >= 2) constraint = { type, a: circles[0].id, b: circles[1].id };
			else {
				this.page.waitConstraint('Tangent needs a line and a circle, or two circles. Click them.');
				return;
			}
		}
		if (type === 'angle') {
			if (lines.length < 2) {
				this.page.waitConstraint('Angle needs two lines. Click them.');
				return;
			}
			constraint = { type, a: lines[0].id, b: lines[1].id, value: roundMeasure(angleBetween(sketch, lines[0], lines[1])) };
		}
		if (type === 'parallel' || type === 'perpendicular') {
			if (lines.length < 2) {
				this.page.waitConstraint(`${type === 'parallel' ? 'Parallel' : 'Perpendicular'} needs two lines. Click them.`);
				return;
			}
			constraint = { type, a: lines[0].id, b: lines[1].id };
		}
		if (type === 'concentric') {
			const rounds = entities.filter((entity) => entity.type === 'circle' || entity.type === 'arc');
			if (rounds.length < 2) {
				this.page.waitConstraint('Concentric needs two circles or arcs. Click them.');
				return;
			}
			constraint = { type, a: rounds[0].id, b: rounds[1].id };
		}
		if (type === 'lock') {
			if (points[0]) constraint = { type, point: points[0] };
			else if (lines[0]) constraint = { type, line: lines[0].id };
			else if (circles[0]?.center) constraint = { type, point: circles[0].center };
			else {
				this.page.waitConstraint('Lock needs a point, a line, or a circle. Click it.');
				return;
			}
		}
		if (!constraint) return;
		this.page.constraint = '';
		this.page.error = '';
		this.page.commit({ sketch: { constraint } });
	}

	waitingTie() {
		const type = String(this.page.constraint || '');
		return type === 'flush' || type === 'centre' || type === 'gap' || type === 'coaxial' || type === 'pin';
	}

	waitingSketchConstraint() {
		return !!this.page.constraint && !!this.page.sketching && !this.page.waitingTie();
	}

	constraintUsesEntity(type: string) {
		return type === 'horizontal' || type === 'vertical' || type === 'equal' || type === 'tangent' || type === 'angle' || type === 'parallel' || type === 'perpendicular' || type === 'concentric' || type === 'diameter';
	}

	constraintEntityAt(sketch: Feature, pointId: string) {
		const type = String(this.page.constraint || '');
		const found = (sketch.entities || []).filter((entity) => {
			if (entity.type === 'line') return entity.a === pointId || entity.b === pointId;
			if (entity.type === 'circle') return entity.center === pointId;
			if (entity.type === 'arc') return entity.a === pointId || entity.b === pointId;
			return false;
		}).filter((entity) => {
			if (type === 'diameter') return entity.type === 'circle';
			if (type === 'concentric') return entity.type === 'circle' || entity.type === 'arc';
			if (type === 'tangent' || type === 'equal') return entity.type === 'line' || entity.type === 'circle';
			return entity.type === 'line';
		});

		return found.length === 1 ? found[0].id : '';
	}

	constraintItemPicks(sketch: Feature, itemId: string) {
		const type = String(this.page.constraint || '');
		const entities = itemEntities(sketch, itemId).map((id) => sketch.entities?.find((entity) => entity.id === id)).filter((entity): entity is NonNullable<typeof entity> => !!entity);
		const lines = entities.filter((entity) => entity.type === 'line');
		const circles = entities.filter((entity) => entity.type === 'circle');
		const rounds = entities.filter((entity) => entity.type === 'circle' || entity.type === 'arc');
		if (type === 'horizontal' || type === 'vertical' || type === 'parallel' || type === 'perpendicular' || type === 'angle' || type === 'distance') {
			return lines.length === 1 ? { points: [] as string[], entities: [lines[0].id] } : null;
		}
		if (type === 'equal') {
			const usable = [...lines, ...circles];
			return usable.length === 1 ? { points: [] as string[], entities: [usable[0].id] } : null;
		}
		if (type === 'diameter') return circles.length === 1 ? { points: [] as string[], entities: [circles[0].id] } : null;
		if (type === 'concentric') return rounds.length === 1 ? { points: [] as string[], entities: [rounds[0].id] } : null;
		if (type === 'tangent') {
			const usable = [...lines, ...circles];
			return usable.length === 1 ? { points: [] as string[], entities: [usable[0].id] } : null;
		}
		if (type === 'lock') {
			if (lines.length === 1) return { points: [] as string[], entities: [lines[0].id] };
			if (circles.length === 1) return { points: [] as string[], entities: [circles[0].id] };
			const points = itemPoints(sketch, itemId);
			return points.length === 1 ? { points, entities: [] as string[] } : null;
		}

		return null;
	}

	holdConstraintPick(id: string) {
		const sketch = this.page.sketchFeature();
		const ref = parseItemRef(id);

		if (!sketch || !ref || ref.sketch !== sketch.id) return;

		const picks = this.page.constraintItemPicks(sketch, ref.item);

		if (!picks) return;

		const selection = {
			points: [...(this.page.selection?.points || [])],
			entities: [...(this.page.selection?.entities || [])],
		};
		for (const point of picks.points) {
			const index = selection.points.indexOf(point);
			if (index >= 0) selection.points.splice(index, 1);
			else selection.points.push(point);
		}
		for (const entity of picks.entities) {
			const index = selection.entities.indexOf(entity);
			if (index >= 0) selection.entities.splice(index, 1);
			else selection.entities.push(entity);
		}
		while (selection.points.length + selection.entities.length > 2) {
			if (selection.points.length) selection.points.shift();
			else selection.entities.shift();
		}
		this.page.selection = selection;
		const owners = [...selection.entities, ...selection.points].map((entry) => itemOwning(sketch, entry)?.id).filter(Boolean);
		this.page.picked = [...new Set(owners.map((item) => itemRef(sketch.id, String(item))))];
		this.page.selected = this.page.picked[this.page.picked.length - 1] || itemRef(sketch.id, ref.item);
		this.page.sketchId = sketch.id;
	}

	tieSolidId(id: string) {
		const document = this.page.document as CadDocument | null;

		if (!document || !id) return '';

		const feature = document.features.find((item) => item.id === id);

		if (feature && (isDroppedShape(feature.type) || feature.type === 'extrude')) return id;

		const body = document.bodies?.find((item) => item.id === id);

		if (!body) return '';
		const solids = body.features.filter((featureId) => {
			const item = document.features.find((entry) => entry.id === featureId);
			return !!item && (isDroppedShape(item.type) || item.type === 'extrude');
		});
		return solids.length === 1 ? solids[0] : '';
	}

	pickTieSolid(id: string) {
		const solid = this.page.tieSolidId(id);

		if (!solid) {
			this.page.status = 'Pick a dropped solid or an extrude.';

			return;
		}

		const current = ((this.page.picked || []) as string[]).map((item) => this.page.tieSolidId(item)).filter(Boolean);

		if (this.page.constraint === 'pin') {
			this.page.picked = [solid];
			this.page.selected = solid;

			return;
		}

		if (current.includes(solid)) {
			this.page.picked = current;
			this.page.selected = solid;

			return;
		}
		this.page.picked = [...current, solid].slice(-2);
		this.page.selected = solid;
	}

	addTie(type: string) {

		if (this.page.sketching) {
			this.page.status = 'Finish the sketch first.';

			return;
		}

		if (this.page.isAssembly()) {
			this.page.status = 'Open a part first.';

			return;
		}

		this.page.constraint = type;
		const ids = [...new Set(((this.page.picked || []) as string[]).map((id) => this.page.tieSolidId(id)).filter(Boolean))];

		if (type === 'pin') {
			if (!ids[0]) {
				this.page.waitConstraint('Lock position needs a solid. Pick it.');

				return;
			}
			this.page.constraint = '';
			void this.page.sendArrange({ type: 'tie', kind: 'lock', a: ids[0] });

			return;
		}

		if (ids.length < 2) {
			this.page.waitConstraint(`${type === 'gap' ? 'Offset' : type === 'coaxial' ? 'Concentric' : type === 'centre' ? 'Centre' : 'Flush'} needs two solids. The first stays. Pick them.`);

			return;
		}
		const kind = type === 'gap' ? 'offset' : type === 'coaxial' ? 'concentric' : type;
		this.page.constraint = '';
		void this.page.sendArrange({ type: 'tie', kind, a: ids[0], b: ids[1] });
	}

	showHeld(detail: { ids?: string[] }) {
		const ids = (detail?.ids || []).map((id) => String(id || '')).filter(Boolean);
		if (!ids.length) return;
		this.page.heldShow = ids;
	}

	dropConstraint(detail: { sketch?: string; id?: string }) {
		const id = String(detail?.id || '');
		const sketch = String(detail?.sketch || '');

		if (!id || !this.page.document) return;

		const row = sketch ? `${sketch}#${id}` : id;
		this.page.picked = ((this.page.picked || []) as string[]).filter((item) => item !== row && item !== id);

		if (this.page.selected === row || this.page.selected === id) this.page.selected = (this.page.picked as string[])[this.page.picked.length - 1] || '';

		if (sketch) {
			void this.page.commit({ sketch: { sketch, drop: { constraint: id } } });

			return;
		}

		void this.page.sendArrange({ type: 'tie', id, remove: true });
	}
}

if (!customElements.get('cad-constraints')) customElements.define('cad-constraints', CadConstraints);
