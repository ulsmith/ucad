import CustomHTMLElement from 'custom-web-component';
import { html, nothing } from 'lit-html';
import { guideList } from '@/help/catalog';
import { indexEntries, indexPageSize, pageCount, pageSlice, searchGuides, type Guide } from '@/library/guideSearch';

/**
 * @view @component CadViewGuides
 *
 * Job cards. Search, one page at a time, and play, pause, and stop for the tour.
 */
class CadGuides extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewGuides');
		this.guideId = '';
		this.page = 0;
		this.step = 0;
		this.tour = 'stopped';
		this.query = '';
		this.indexPage = 0;
		this.hitPage = 0;
		this.pageSize = indexPageSize;
	}

	static get observedProperties() {
		return ['guideId', 'page', 'step', 'tour', 'query', 'indexPage', 'hitPage', 'pageSize'];
	}

	connected() {
		this.watchSize = new ResizeObserver(() => this.queueFit());
		this.watchSize.observe(this);
	}

	disconnected() {
		this.watchSize?.disconnect();
		this.watchSize = null;
		if (this.fitFrame) cancelAnimationFrame(this.fitFrame);
		this.fitFrame = 0;
	}

	templateUpdated() {
		this.queueFit();
	}

	static template(this: CadGuides) {
		const guides = guideList;
		const query = String(this.query || '');
		const hits = query.trim() ? searchGuides(guides, query) : [];
		const guide = guides.find((item) => item.id === this.guideId) || null;
		const showList = !guide || !!query.trim();
		return html`
			<style>
				:host { display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; }
				.find { flex: none; padding: 8px 12px 0; }
				.find input {
					width: 100%;
					box-sizing: border-box;
					background: var(--cad-inset);
					color: var(--cad-text);
					border: 1px solid var(--cad-border);
					border-radius: 4px;
					padding: 6px 8px;
					font: inherit;
					font-size: 12px;
				}
				.body { flex: 1; min-height: 0; overflow: auto; padding: 8px 12px 12px; }
				.card, .card.plain { display: flex; flex-direction: column; gap: 6px; }
				h2 { margin: 12px 0 4px; font-size: 11px; letter-spacing: 0.04em; text-transform: uppercase; color: var(--cad-muted); }
				h2:first-child { margin-top: 4px; }
				button.guide, button.hit {
					display: grid;
					gap: 2px;
					width: 100%;
					box-sizing: border-box;
					text-align: left;
					background: transparent;
					color: var(--cad-text);
					border: 0;
					border-radius: 4px;
					padding: 6px 4px;
					font: inherit;
					font-size: 13px;
					cursor: pointer;
				}
				button.guide span { color: var(--cad-muted); font-size: 12px; }
				button.guide:hover, button.hit:hover { background: var(--cad-hover); }
				button.hit { display: grid; grid-template-columns: 72px minmax(0, 1fr); gap: 8px; align-items: center; }
				button.hit img { width: 100%; height: 48px; object-fit: contain; background: var(--cad-inset); border-radius: 4px; }
				button.hit .copy { min-width: 0; display: grid; gap: 2px; }
				button.hit strong, button.guide strong, .head h3 { font-weight: 600; }
				button.hit span, p.rule, p.empty { color: var(--cad-muted); font-size: 12px; }
				p.empty, p.rule { margin: 0 0 8px; }
				.copy p.rule { margin: 0; }
				.figure { height: 48px; margin: 0; }
				.figure img { display: block; width: 100%; height: 48px; object-fit: contain; background: var(--cad-inset); border: 1px solid var(--cad-line); border-radius: 4px; }
				.copy { min-width: 0; display: grid; gap: 4px; align-content: start; }
				.head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
				.head h3 { margin: 0; font-size: 14px; }
				.head button { background: transparent; color: var(--cad-muted); border: 0; padding: 0; font: inherit; font-size: 12px; cursor: pointer; }
				.head button:hover { color: var(--cad-text); }
				ol { margin: 0; padding: 0 0 0 18px; display: grid; gap: 4px; }
				li { font-size: 13px; line-height: 1.35; }
				li.on { color: var(--cad-accent); }
				.foot { flex: none; display: grid; gap: 8px; padding: 8px 12px 12px; border-top: 1px solid var(--cad-line); }
				.transport, .pager { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
				.pager { justify-content: space-between; }
				.foot button, .foot span.count {
					background: var(--cad-hover);
					color: var(--cad-text);
					border: 1px solid var(--cad-border);
					border-radius: 4px;
					padding: 4px 8px;
					font: inherit;
					font-size: 12px;
					cursor: pointer;
				}
				.foot span.count { background: transparent; border: 0; color: var(--cad-muted); cursor: default; }
				.foot button[aria-pressed='true'] { color: var(--cad-accent); border-color: var(--cad-accent); }
				.foot button:disabled { opacity: 0.4; cursor: default; }
				.foot button.open { justify-self: start; }
			</style>
			<div class="find">
				<input type="search" placeholder="How do I…" aria-label="Search help" .value=${query} @input=${(event: Event) => { this.hitPage = 0; this.query = (event.target as HTMLInputElement).value; }} @keydown=${(event: KeyboardEvent) => this.onSearchKey(event, hits)} />
			</div>
			<div class="body">
				${showList ? this.list(guides, hits, query) : this.card(guide as Guide)}
			</div>
			${showList ? this.listFooter(query.trim() ? hits.length : indexEntries(guides).length) : nothing}
			${guide && !query.trim() ? this.footer(guide) : nothing}
		`;
	}

	list(guides: Guide[], hits: { guide: Guide; page: number }[], query: string) {
		const size = this.pageSpan();
		if (query.trim()) {
			if (!hits.length) return html`<p class="empty">Nothing matches.</p>`;
			const slice = pageSlice(hits, Number(this.hitPage) || 0, size);
			return html`${slice.map((hit) => {
				const page = hit.guide.pages[hit.page];
				return html`<button class="hit" type="button" @click=${() => this.choose(hit.guide.id, hit.page)}>
					${page?.figure ? html`<img src=${page.figure} alt="" />` : html`<span></span>`}
					<span class="copy"><strong>${hit.guide.title}</strong><span>${page?.rule || page?.title || ''}</span></span>
				</button>`;
			})}`;
		}
		const entries = indexEntries(guides);
		const slice = pageSlice(entries, Number(this.indexPage) || 0, size);
		let previous = '';
		return html`${slice.map((entry) => {
			const heading = entry.group !== previous;
			previous = entry.group;
			const rule = entry.guide.pages[0]?.rule || '';
			return html`
				${heading ? html`<h2>${entry.group}</h2>` : nothing}
				<button class="guide" type="button" @click=${() => this.choose(entry.guide.id, 0)}>
					<strong>${entry.guide.title}</strong>
					${rule ? html`<span>${rule}</span>` : nothing}
				</button>
			`;
		})}`;
	}

	listFooter(total: number) {
		const pages = pageCount(total, this.pageSpan());
		if (pages <= 1) return nothing;
		const query = String(this.query || '').trim();
		const current = Math.min(pages - 1, Math.max(0, Number(query ? this.hitPage : this.indexPage) || 0));
		return html`<div class="foot">
			<div class="pager">
				<button type="button" ?disabled=${current <= 0} @click=${() => this.turnList(-1)}>Previous</button>
				<span class="count">${current + 1} / ${pages}</span>
				<button type="button" ?disabled=${current >= pages - 1} @click=${() => this.turnList(1)}>Next</button>
			</div>
		</div>`;
	}

	card(guide: Guide) {
		const pages = guide.pages;
		const index = Math.min(Math.max(0, Number(this.page) || 0), Math.max(0, pages.length - 1));
		const page = pages[index];
		const step = Number(this.step) || 0;
		const marking = this.tour === 'playing' || this.tour === 'paused';
		if (!page) return html``;
		return html`
			<div class="card ${page.figure ? '' : 'plain'}">
				<div class="head">
					<h3>${guide.title}</h3>
					<button type="button" @click=${() => this.back()}>Guides</button>
				</div>
				${page.figure ? html`<div class="figure"><img src=${page.figure} alt="" /></div>` : nothing}
				<div class="copy">
					${pages.length > 1 ? html`<p class="rule">${page.title}</p>` : nothing}
					${page.rule ? html`<p class="rule">${page.rule}</p>` : nothing}
					${page.steps.length ? html`<ol>
						${page.steps.map((item, itemIndex) => html`<li class=${marking && itemIndex === step ? 'on' : ''}>${item.text}</li>`)}
					</ol>` : nothing}
				</div>
			</div>
		`;
	}

	footer(guide: Guide) {
		const pages = guide.pages.length;
		const index = Math.min(Math.max(0, Number(this.page) || 0), Math.max(0, pages - 1));
		const tour = String(this.tour || 'stopped');
		return html`<div class="foot">
			<div class="transport">
				<button type="button" aria-pressed=${tour === 'playing' ? 'true' : 'false'} @click=${() => this.setTour('playing')}>Play</button>
				<button type="button" ?disabled=${tour !== 'playing'} @click=${() => this.setTour('paused')}>Pause</button>
				<button type="button" ?disabled=${tour === 'stopped'} @click=${() => this.setTour('stopped')}>Stop</button>
				${guide.part ? html`<button class="open" type="button" @click=${() => this.dispatchEvent(new CustomEvent('part', { bubbles: true }))}>Open this part</button>` : nothing}
			</div>
			${pages > 1 ? html`<div class="pager">
				<button type="button" ?disabled=${index <= 0} @click=${() => this.turn(-1)}>Previous</button>
				<span class="count">${index + 1} / ${pages}</span>
				<button type="button" ?disabled=${index >= pages - 1} @click=${() => this.turn(1)}>Next</button>
			</div>` : nothing}
		</div>`;
	}

	propertyChanged(name?: string) {
		if (name === 'guideId') this.query = '';
		this.updateTemplate();
	}

	pageSpan() {
		return Math.max(1, Number(this.pageSize) || indexPageSize);
	}

	queueFit() {
		if (this.fitFrame) return;
		this.fitFrame = requestAnimationFrame(() => {
			this.fitFrame = 0;
			this.fitPage();
		});
	}

	fitPage() {
		const body = this.shadowRoot?.querySelector('.body') as HTMLElement | null;
		if (!body || body.clientHeight < 8 || body.querySelector('.card')) return;
		const buttons = [...body.querySelectorAll('button.guide, button.hit')] as HTMLElement[];
		if (!buttons.length) return;
		const height = Math.round(body.clientHeight);
		if (height !== this.fitHeight) {
			this.pageCap = 0;
			this.fitHeight = height;
		}
		const style = getComputedStyle(body);
		const padBottom = parseFloat(style.paddingBottom) || 0;
		const hostBottom = this.getBoundingClientRect().bottom;
		const foot = this.shadowRoot?.querySelector('.foot') as HTMLElement | null;
		const reserve = foot ? 0 : 52;
		const limit = Math.min(body.getBoundingClientRect().bottom, hostBottom) - padBottom - reserve;
		let fit = 0;
		for (const button of buttons) {
			if (button.getBoundingClientRect().bottom > limit + 0.5) break;
			fit += 1;
		}
		const current = this.pageSpan();
		let next = current;
		if (fit < buttons.length) {
			next = Math.max(1, fit);
			this.pageCap = next;
		} else {
			const last = buttons[buttons.length - 1].getBoundingClientRect();
			const heading = body.querySelector('h2') as HTMLElement | null;
			const head = heading ? heading.getBoundingClientRect().height + 16 : 28;
			const slack = limit - last.bottom;
			if (slack >= last.height + head) {
				const cap = Number(this.pageCap) || 0;
				next = current + Math.floor(slack / (last.height + head));
				if (cap) next = Math.min(next, cap);
			}
		}
		const query = String(this.query || '').trim();
		const total = query ? searchGuides(guideList, query).length : indexEntries(guideList).length;
		next = Math.max(1, Math.min(next, Math.max(1, total)));
		const pages = pageCount(total, next);
		const key = query ? 'hitPage' : 'indexPage';
		const page = Math.min(pages - 1, Math.max(0, Number(this[key]) || 0));
		if (page !== (Number(this[key]) || 0)) this[key] = page;
		if (next !== current) this.pageSize = next;
	}

	choose(id: string, page: number) {
		this.query = '';
		this.dispatchEvent(new CustomEvent('open', { detail: { id, page }, bubbles: true }));
	}

	back() {
		this.dispatchEvent(new CustomEvent('back', { bubbles: true }));
	}

	setTour(tour: string) {
		this.dispatchEvent(new CustomEvent('tour', { detail: { tour }, bubbles: true }));
	}

	turn(delta: number) {
		this.dispatchEvent(new CustomEvent('turn', { detail: { delta }, bubbles: true }));
	}

	turnList(delta: number) {
		const query = String(this.query || '').trim();
		const total = query ? searchGuides(guideList, query).length : indexEntries(guideList).length;
		const pages = pageCount(total, this.pageSpan());
		const next = Math.min(pages - 1, Math.max(0, (Number(query ? this.hitPage : this.indexPage) || 0) + delta));
		if (query) this.hitPage = next;
		else this.indexPage = next;
	}

	onSearchKey(event: KeyboardEvent, hits: { guide: Guide; page: number }[]) {
		if (event.key !== 'Enter' || hits.length !== 1) return;
		event.preventDefault();
		this.choose(hits[0].guide.id, hits[0].page);
	}
}

if (!customElements.get('cad-guides')) customElements.define('cad-guides', CadGuides);
