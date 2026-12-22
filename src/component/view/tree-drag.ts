import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { hostId, shiftChanges } from '@/library/localShape';
import { Body, Feature, Instance } from '@/types/document';
import { Row, pointerSlot, rowUnder, orderMove, instanceMove } from './tree-lib';

/**
 * @view @component CadViewTreeDrag
 *
 * Drag a part to a new place in the tree.
 */
export class CadTreeDrag extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewTreeDrag');
		this.page = null;
	}

	static template() {
		return html`<style>:host { display: none; }</style>`;
	}

	press(event: PointerEvent, row: Row) {
		if (event.button !== 0) return;
		if (row.kind !== 'feature' && row.kind !== 'body' && row.kind !== 'instance' && row.kind !== 'item') return;
		if (((this.page.instances || []) as Instance[]).some((item) => row.id.startsWith(`${item.id}:`))) return;
		const target = event.target as HTMLElement | null;
		if (target?.closest('button, input')) return;
		this.page.pressId = row.id;
		this.page.pressX = event.clientX;
		this.page.pressY = event.clientY;
		this.page.pointerId = event.pointerId;
		this.page.listen();
		this.page.armHold();
	}

	armHold() {
		this.page.disarmHold();
		this.page.holdTimer = window.setTimeout(() => {
			this.page.holdTimer = 0;
			if (this.page.pressId) this.page.classList.add('held');
		}, 250);
	}

	disarmHold() {
		if (this.page.holdTimer) window.clearTimeout(this.page.holdTimer);
		this.page.holdTimer = 0;
		this.page.classList.remove('held');
	}

	track(event: PointerEvent) {
		if (event.pointerId !== this.page.pointerId || !this.page.pressId) return;
		if (!this.page.dragId) {
			const dx = event.clientX - this.page.pressX;
			const dy = event.clientY - this.page.pressY;
			if (dx * dx + dy * dy < 16) return;
			this.page.dragId = this.page.pressId;
			this.page.ghostAt = '';
			this.page.seat = null;
			this.page.shiftInto = '';
			this.page.classList.add('dragging');
		}
		event.preventDefault();
		this.page.placeAt(event.clientY);
	}

	placeAt(clientY: number) {
		const list = this.page.shadowRoot?.querySelector('ul');
		if (!list || !this.page.dragId) return;
		const features = (this.page.features || []) as Feature[];
		const bodies = (this.page.bodies || []) as Body[];
		const instances = (this.page.instances || []) as Instance[];
		const slot = pointerSlot(list, this.page.dragId, clientY);
		if (instances.some((item) => item.id === this.page.dragId)) {
			const ordering = slot ? instanceMove(instances, this.page.dragId, slot.id, slot.place) : null;
			if (ordering) {
				const key = `${ordering.feature}>${ordering.before}`;
				if (this.page.shiftInto) this.page.shiftInto = '';
				if (key === this.page.ghostAt) return;
				this.page.ghostAt = key;
				this.page.seat = ordering;
				this.page.updateTemplate();
				return;
			}
			if (!this.page.seat && !this.page.shiftInto) return;
			this.page.seat = null;
			this.page.ghostAt = '';
			this.page.shiftInto = '';
			this.page.updateTemplate();
			return;
		}
		const ordering = slot ? orderMove(features, bodies, this.page.dragId, { kind: slot.kind, id: slot.id } as Row, slot.place) : null;
		if (ordering) {
			const key = `${ordering.feature}>${ordering.before}`;
			if (this.page.shiftInto) this.page.shiftInto = '';
			if (key === this.page.ghostAt) return;
			this.page.ghostAt = key;
			this.page.seat = ordering;
			this.page.updateTemplate();
			return;
		}
		const under = rowUnder(list, this.page.dragId, clientY);
		const into = under && shiftChanges(features, bodies, this.page.dragId, under.id) ? hostId(features, bodies, under.id) : '';
		if (!this.page.seat && into === this.page.shiftInto) return;
		this.page.seat = null;
		this.page.ghostAt = '';
		this.page.shiftInto = into;
		this.page.updateTemplate();
	}

	finish(commit: boolean) {
		this.page.disarmHold();
		if (!this.page.listening && !this.page.dragId) return;
		this.page.unlisten();
		const started = !!this.page.dragId;
		const feature = String(this.page.dragId || '');
		const seated = this.page.seat as { feature: string; before: string; ids: string[] } | null;
		const into = String(this.page.shiftInto || '');
		let sent = false;
		if (started && commit && seated) {
			this.page.dispatchEvent(new CustomEvent('order', { detail: { feature: seated.feature, before: seated.before }, bubbles: true }));
			sent = true;
		} else if (started && commit && into) {
			const features = (this.page.features || []) as Feature[];
			const bodies = (this.page.bodies || []) as Body[];
			if (shiftChanges(features, bodies, feature, into)) {
				this.page.dispatchEvent(new CustomEvent('shift', { detail: { feature, into: hostId(features, bodies, into) }, bubbles: true }));
				sent = true;
			}
		}
		if (!sent) this.page.seat = null;
		this.page.ghostAt = '';
		this.page.shiftInto = '';
		this.page.dragId = '';
		this.page.pressId = '';
		this.page.classList.remove('dragging');
		if (started) this.page.updateTemplate();
		if (!started) return;
		this.page.dragMoved = true;
		const stopClick = (event: Event) => {
			event.preventDefault();
			event.stopPropagation();
			window.removeEventListener('click', stopClick, true);
			this.page.dragMoved = false;
		};
		window.addEventListener('click', stopClick, true);
	}

	listen() {
		if (this.page.listening) return;
		this.page.listening = true;
		window.addEventListener('pointermove', this.page.followPointer);
		window.addEventListener('pointerup', this.page.endPointer);
		window.addEventListener('pointercancel', this.page.cancelPointer);
		window.addEventListener('keydown', this.page.onDragKey);
	}

	unlisten() {
		if (!this.page.listening) return;
		this.page.listening = false;
		window.removeEventListener('pointermove', this.page.followPointer);
		window.removeEventListener('pointerup', this.page.endPointer);
		window.removeEventListener('pointercancel', this.page.cancelPointer);
		window.removeEventListener('keydown', this.page.onDragKey);
	}
}

if (!customElements.get('cad-tree-drag')) customElements.define('cad-tree-drag', CadTreeDrag);
