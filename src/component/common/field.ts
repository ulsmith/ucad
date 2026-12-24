import CustomHTMLElement from 'custom-web-component';
import { html } from 'lit-html';
import { formatMeasure, roundMeasure } from '@/kernel/measure';
import { hideTip, showTip } from '@/library/tip';
import './help';

/**
 * @common @component CadCommonField
 *
 * One box: the name, the value, and the unit, each split by a line.
 */
class CadField extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadCommonField');
		this.label = '';
		this.name = '';
		this.type = 'text';
		this.value = '';
		this.step = '';
		this.placeholder = '';
		this.unit = '';
		this.hint = '';
	}

	static get observedProperties() {
		return ['label', 'name', 'type', 'value', 'step', 'placeholder', 'unit', 'hint'];
	}

	static template(this: CadField) {
		return html`
			<style>
				:host { display: block; width: 100%; margin: 0 0 6px; }
				label {
					display: grid;
					grid-template-columns: ${this.unit ? '6.25rem minmax(0, 1fr) 2.25rem' : '6.25rem minmax(0, 1fr)'};
					align-items: stretch;
					width: 100%;
					box-sizing: border-box;
					background: var(--cad-inset);
					border: 1px solid var(--cad-border);
					border-radius: 4px;
					overflow: hidden;
				}
				label:focus-within { border-color: var(--cad-accent); }
				.name, .unit {
					display: flex;
					align-items: center;
					padding: 0 6px;
					color: var(--cad-muted);
					font-size: 12px;
					line-height: 1.2;
					white-space: nowrap;
				}
				.name { gap: 4px; border-right: 1px solid var(--cad-border); }
				.name .text { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
				.unit { justify-content: center; border-left: 1px solid var(--cad-border); }
				input {
					width: 100%;
					min-width: 0;
					box-sizing: border-box;
					margin: 0;
					border: 0;
					background: transparent;
					color: var(--cad-text);
					padding: 6px 8px;
					font: inherit;
					font-size: 13px;
					outline: none;
				}
				input::-webkit-outer-spin-button, input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
				input[type='number'] { -moz-appearance: textfield; appearance: textfield; }
			</style>
			<label>
				<span class="name" @pointerenter=${(event: PointerEvent) => this.tipLabel(event)} @pointerleave=${() => hideTip()}><span class="text">${this.label}</span>${this.hint ? html`<cad-help .text=${this.hint} .subject=${this.label}></cad-help>` : ''}</span>
				<input
					name=${this.name}
					type=${this.type || 'text'}
					step=${this.step || 'any'}
					placeholder=${this.placeholder || ''}
					autocomplete="off"
					aria-label=${this.label}
					.value=${this.kept()}
					@change=${(event: Event) => this.changed(event)}
					@keydown=${(event: KeyboardEvent) => this.onKey(event)}
				/>
				${this.unit ? html`<span class="unit">${this.unit}</span>` : ''}
			</label>
		`;
	}

	propertyChanged(property: string) {
		if (property === 'value') {
			const input = this.shadowRoot?.querySelector('input') as HTMLInputElement | null;
			const focused = !!input && this.shadowRoot?.activeElement === input;
			if (focused && this.sent !== undefined && this.shown() !== this.sent) {
				if (input.value !== this.sent) input.value = this.sent;

				return;
			}
			this.sent = undefined;
		}
		this.updateTemplate();
	}

	tipLabel(event: PointerEvent) {
		const name = (event.currentTarget as HTMLElement).querySelector('.text') as HTMLElement | null;
		if (!name || name.scrollWidth <= name.clientWidth + 1) return;
		showTip(name, this.label);
	}

	changed(event: Event) {
		const input = event.target as HTMLInputElement;
		this.commit(input.value);
	}

	onKey(event: KeyboardEvent) {
		const input = event.target as HTMLInputElement;
		if (event.key === 'Enter') {
			event.preventDefault();
			this.changed(event);
			input.blur();
			return;
		}
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			input.value = this.shown();
			input.blur();
			return;
		}
		if (this.type !== 'number' || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
		event.preventDefault();
		event.stopPropagation();
		const step = Number(this.step) || 1;
		const jump = event.shiftKey ? step * 10 : step;
		const current = Number(input.value);
		if (!Number.isFinite(current)) return;
		const next = formatMeasure(roundMeasure(current + (event.key === 'ArrowUp' ? jump : -jump)));
		input.value = next;
		this.commit(next);
	}

	shown() {
		if (this.type !== 'number') return this.value ?? '';
		const raw = this.value ?? '';
		if (raw === '') return '';
		const number = Number(raw);
		if (!Number.isFinite(number)) return String(raw);
		return formatMeasure(number);
	}

	/** Keep the focused box on the last step while the bound value is still catching up. */
	kept() {
		const input = this.shadowRoot?.querySelector('input') as HTMLInputElement | null;
		if (this.sent !== undefined && (!input || this.shadowRoot?.activeElement === input)) return this.sent;
		return this.shown();
	}

	commit(value: string) {
		let next = value;
		if (this.type === 'number' && value.trim() !== '') {
			const number = Number(value);
			if (Number.isFinite(number)) next = formatMeasure(number);
		}
		const current = this.type === 'number' ? this.shown() : String(this.value ?? '');
		if (next === this.sent || (this.sent === undefined && next === current)) return;
		this.sent = next;
		this.dispatchEvent(new CustomEvent('field', { detail: { name: this.name, value: next }, bubbles: true }));
	}
}

if (!customElements.get('cad-field')) customElements.define('cad-field', CadField);
