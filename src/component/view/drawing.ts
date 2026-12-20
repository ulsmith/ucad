import CustomHTMLElement from 'custom-web-component';
import { html, svg } from 'lit-html';
import { formatMeasure } from '@/kernel/measure';
import { applyPoint, composePlacements } from '@/kernel/placementMath';
import { beginDriveAccess, driveFolderFor, writeDriveBytes } from '@/service/drive';
import { beginExport, finishExport } from '@/service/files';
import { knownHome } from '@/service/mode';
import { CadDocument } from '@/types/document';
import { drawingOf, marksFromSvg, sheetDwg, sheetDxf, sheetPdf } from './sheetExport';
import '../common/help';

/**
 * @view @component CadViewDrawing
 *
 * One orthographic view of the open part, on a third-angle sheet. Front, top, and right switch from the tabs. Export saves the sheet as SVG, PDF, DXF, or DWG.
 */
type Vec = [number, number, number];
type Seg = { a: [number, number]; b: [number, number] };
type Box = { minX: number; minY: number; maxX: number; maxY: number; across: number; up: number };

const SHEET_W = 1100;
const SHEET_H = 760;
const FRAME = 24;
const TITLE_W = 392;
const TITLE_H = 120;
const INK = '#1d1a16';
const DIM = '#9a5414';
const QUIET = '#6d655c';

class CadDrawing extends CustomHTMLElement {
	constructor() {
		super();
		this.setAttribute('data-component', 'CadViewDrawing');
		this.document = null;
		this.view = 'Front';
		this.exportOpen = false;
	}

	static get observedProperties() {
		return ['document', 'view', 'exportOpen'];
	}

	static template(this: CadDrawing) {
		const document = this.document as CadDocument | null;
		const views = document ? sheetViews(document) : [];
		const active = views.find((view) => view.title === this.view) || views[0];
		const part = document?.name || 'Drawing';
		return html`
			<style>
				:host { position: fixed; inset: 0; z-index: 30; display: grid; place-items: center; background: var(--cad-overlay); }
				.page { box-sizing: border-box; width: min(1280px, calc(100vw - 32px)); height: calc(100vh - 32px); display: flex; flex-direction: column; background: var(--cad-panel); color: var(--cad-text); border-radius: 6px; padding: 16px 18px 18px; box-shadow: 0 16px 50px var(--cad-overlay); }
				header { display: flex; align-items: center; gap: 12px; }
				h1 { display: flex; align-items: center; gap: 8px; margin: 0; margin-right: auto; font-size: 20px; font-weight: 600; }
				button { font: inherit; border: 1px solid var(--cad-border); background: var(--cad-inset); color: var(--cad-text); border-radius: 4px; padding: 6px 10px; cursor: pointer; }
				button.backdrop { position: fixed; inset: 0; z-index: 1; margin: 0; padding: 0; border: 0; border-radius: 0; background: transparent; }
				.export { position: relative; z-index: 2; }
				.export .menu { position: absolute; top: calc(100% + 4px); right: 0; z-index: 2; display: grid; min-width: 112px; padding: 4px; background: var(--cad-panel); border: 1px solid var(--cad-border); border-radius: 4px; box-shadow: 0 8px 24px var(--cad-overlay); }
				.export .menu button { border: 0; background: transparent; text-align: left; border-radius: 3px; }
				.export .menu button:hover { background: var(--cad-hover); }
				.board { flex: 1; min-height: 0; display: flex; flex-direction: column; margin-top: 10px; }
				.tabs { display: flex; align-items: flex-end; gap: 4px; margin: 0 10px -1px; position: relative; z-index: 1; }
				.tabs button { border: 1px solid var(--cad-border); border-radius: 6px 6px 0 0; background: var(--cad-hover); color: var(--cad-muted); padding: 8px 16px 7px; }
				.tabs button[aria-selected='true'] { background: var(--cad-inset); color: var(--cad-text); border-bottom-color: var(--cad-inset); padding-bottom: 8px; }
				.sheet { flex: 1; min-height: 0; background: #fff; border: 1px solid var(--cad-border); border-radius: 4px; }
				svg.sheet { width: 100%; height: 100%; display: block; }
				.empty { margin: 28px 12px; color: var(--cad-muted); }
				.foot { display: flex; justify-content: flex-end; padding-top: 12px; }
			</style>
			<div class="page">
				<header>
					<h1>${part}<cad-help .subject=${'Drawing'} .text=${'One view at a time: front, top, or right. The title block carries the third-angle projection mark. Sizes are the model, in millimetres. Export saves this sheet as SVG, PDF, DXF, or DWG.'}></cad-help></h1>
					${views.length ? html`
						${this.exportOpen ? html`<button class="backdrop" type="button" aria-label="Close export" @click=${() => { this.exportOpen = false; }}></button>` : ''}
						<div class="export">
							<button type="button" aria-expanded=${this.exportOpen ? 'true' : 'false'} @click=${() => { this.exportOpen = !this.exportOpen; }}>Export</button>
							${this.exportOpen ? html`
								<div class="menu" role="menu">
									<button type="button" role="menuitem" @click=${() => this.save('svg')}>SVG</button>
									<button type="button" role="menuitem" @click=${() => this.save('pdf')}>PDF</button>
									<button type="button" role="menuitem" @click=${() => this.save('dxf')}>DXF</button>
									<button type="button" role="menuitem" @click=${() => this.save('dwg')}>DWG</button>
								</div>
							` : ''}
						</div>
					` : ''}
				</header>
				<div class="board">
					${views.length ? html`
						<div class="tabs" role="tablist" aria-label="Drawing view">
							${views.map((view) => html`
								<button type="button" role="tab" aria-selected=${view.title === active.title ? 'true' : 'false'} @click=${() => this.show(view.title)}>${view.title}</button>
							`)}
						</div>
					` : ''}
					${active ? html`
						<div class="sheet">
							<svg class="sheet" viewBox=${`0 0 ${SHEET_W} ${SHEET_H}`} width=${SHEET_W} height=${SHEET_H} role="img" aria-label=${`${part}, ${active.title} view`} data-view=${active.title}>${renderView(active.lines, active.box, active.title, part)}</svg>
						</div>
					` : html`<p class="empty">This part has no solid to draw yet.</p>`}
				</div>
				<div class="foot"><button type="button" @click=${() => this.close()}>Close</button></div>
			</div>
		`;
	}

	propertyChanged() {
		this.updateTemplate();
	}

	show(view: string) {
		this.view = view;
	}

	async save(kind: 'svg' | 'pdf' | 'dxf' | 'dwg') {
		const sheet = this.shadowRoot?.querySelector('svg.sheet') as SVGSVGElement | null;
		if (!sheet) return;
		this.exportOpen = false;
		const part = String((this.document as CadDocument | null)?.name || 'Drawing').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Drawing';
		const view = String(sheet.getAttribute('data-view') || this.view || 'view');
		const base = `${part} ${view}`;
		const spec = {
			svg: { description: 'SVG', mime: 'image/svg+xml', extension: '.svg' },
			pdf: { description: 'PDF', mime: 'application/pdf', extension: '.pdf' },
			dxf: { description: 'DXF', mime: 'application/dxf', extension: '.dxf' },
			dwg: { description: 'DWG', mime: 'image/vnd.dwg', extension: '.dwg' },
		}[kind];
		const id = String((this.document as CadDocument | null)?.id || '');
		const drivePending = knownHome(id) === 'drive' ? beginDriveAccess() : null;
		const pending = drivePending ? null : beginExport(id, `${base}${spec.extension}`, spec);
		let data: BlobPart;
		if (kind === 'svg') {
			const clone = sheet.cloneNode(true) as SVGElement;
			stripComments(clone);
			clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
			data = `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}\n`;
		} else {
			const box = sheet.viewBox.baseVal;
			const drawing = drawingOf(marksFromSvg(sheet), box.width, box.height);
			if (kind === 'pdf') data = new Uint8Array(sheetPdf(drawing));
			else if (kind === 'dxf') data = sheetDxf(drawing);
			else data = new Uint8Array(sheetDwg(drawing));
		}
		if (drivePending) {
			const access = await drivePending;
			if (access === 'cancel') return;
			await writeDriveBytes(driveFolderFor(id), `${base}${spec.extension}`, data, spec.mime);
			return;
		}
		if (pending) await finishExport(`${base}${spec.extension}`, data, spec.mime, await pending);
	}

	close() {
		this.dispatchEvent(new CustomEvent('close', { bubbles: true }));
	}
}

function stripComments(node: Node) {
	for (const child of [...node.childNodes]) {
		if (child.nodeType === Node.COMMENT_NODE) child.remove();
		else stripComments(child);
	}
}

function sheetViews(document: CadDocument): { title: string; lines: Seg[]; box: Box }[] {
	const meshes = modelMeshes(document);
	if (!meshes.length) return [];
	return [
		viewOf('Front', meshes, [0, -1, 0], (x, _y, z) => [x, z]),
		viewOf('Top', meshes, [0, 0, -1], (x, y) => [x, y]),
		viewOf('Right', meshes, [-1, 0, 0], (_x, y, z) => [y, z]),
	].filter((view): view is { title: string; lines: Seg[]; box: Box } => view !== null);
}

function viewOf(title: string, meshes: { positions: number[]; indices: number[] }[], direction: Vec, project: (x: number, y: number, z: number) => [number, number]) {
	const lines = meshes.flatMap((mesh) => creases(mesh, direction, project));
	const box = lineBounds(lines);
	if (!box) return null;
	return { title, lines, box };
}

function renderView(lines: Seg[], box: Box, title: string, part: string) {
	const area = {
		x: FRAME + 56,
		y: FRAME + 42,
		w: SHEET_W - FRAME - 100 - (FRAME + 56),
		h: (SHEET_H - FRAME - TITLE_H) - 52 - (FRAME + 42),
	};
	const scale = Math.min(area.w / box.across, area.h / box.up);
	const drawnW = box.across * scale;
	const drawnH = box.up * scale;
	const ox = area.x + (area.w - drawnW) / 2;
	const oy = area.y + (area.h - drawnH) / 2 + drawnH;
	const paper = (x: number, y: number): [number, number] => [ox + (x - box.minX) * scale, oy - (y - box.minY) * scale];
	const left = ox;
	const right = ox + drawnW;
	const bottom = oy;
	const top = oy - drawnH;
	const paths = lines.map((line) => {
		const a = paper(line.a[0], line.a[1]);
		const b = paper(line.b[0], line.b[1]);
		return `M ${a[0].toFixed(1)} ${a[1].toFixed(1)} L ${b[0].toFixed(1)} ${b[1].toFixed(1)}`;
	}).join(' ');
	const innerX = FRAME;
	const innerY = FRAME;
	const innerW = SHEET_W - FRAME * 2;
	const innerH = SHEET_H - FRAME * 2;
	return svg`
		<g font-family="ui-sans-serif, system-ui, sans-serif">
			<rect width=${SHEET_W} height=${SHEET_H} fill="#fff" />
			<rect x="12" y="12" width=${SHEET_W - 24} height=${SHEET_H - 24} fill="none" stroke=${INK} stroke-width="2.4" />
			<rect x=${innerX} y=${innerY} width=${innerW} height=${innerH} fill="none" stroke=${INK} stroke-width="0.8" />
			<text x=${innerX + innerW / 2} y=${innerY + 28} fill=${QUIET} font-size="14" letter-spacing="0.16em" text-anchor="middle">${title.toUpperCase()}</text>
			<path d=${paths} fill="none" stroke=${INK} stroke-width="1.45" stroke-linejoin="round" stroke-linecap="round" />
			${overallSize(left, right, top, bottom, formatMeasure(box.across), formatMeasure(box.up))}
			${titleBlock(part, title)}
		</g>
	`;
}

function overallSize(left: number, right: number, top: number, bottom: number, acrossLabel: string, upLabel: string) {
	const drop = 34;
	const gap = 9;
	const over = 7;
	const hy = bottom + drop;
	const vx = right + drop;
	const midX = (left + right) / 2;
	const midY = (top + bottom) / 2;
	return svg`
		<line x1=${left} y1=${bottom + gap} x2=${left} y2=${hy + over} stroke=${DIM} stroke-width="0.8" />
		<line x1=${right} y1=${bottom + gap} x2=${right} y2=${hy + over} stroke=${DIM} stroke-width="0.8" />
		<line x1=${left} y1=${hy} x2=${right} y2=${hy} stroke=${DIM} stroke-width="0.9" />
		<polygon points=${arrow(left, hy, -1, 0)} fill=${DIM} />
		<polygon points=${arrow(right, hy, 1, 0)} fill=${DIM} />
		<text x=${midX} y=${hy - 8} fill=${DIM} font-size="16" text-anchor="middle">${acrossLabel}</text>
		<line x1=${right + gap} y1=${top} x2=${vx + over} y2=${top} stroke=${DIM} stroke-width="0.8" />
		<line x1=${right + gap} y1=${bottom} x2=${vx + over} y2=${bottom} stroke=${DIM} stroke-width="0.8" />
		<line x1=${vx} y1=${top} x2=${vx} y2=${bottom} stroke=${DIM} stroke-width="0.9" />
		<polygon points=${arrow(vx, top, 0, -1)} fill=${DIM} />
		<polygon points=${arrow(vx, bottom, 0, 1)} fill=${DIM} />
		<text x=${vx + 18} y=${midY} fill=${DIM} font-size="16" text-anchor="middle" dominant-baseline="middle" transform=${`rotate(-90 ${vx + 18} ${midY})`}>${upLabel}</text>
	`;
}

function arrow(x: number, y: number, dx: number, dy: number) {
	const length = Math.hypot(dx, dy) || 1;
	const ux = dx / length;
	const uy = dy / length;
	const px = -uy;
	const py = ux;
	const tip = 9;
	const half = 2.7;
	const bx = x - ux * tip;
	const by = y - uy * tip;
	return `${x.toFixed(1)},${y.toFixed(1)} ${(bx + px * half).toFixed(1)},${(by + py * half).toFixed(1)} ${(bx - px * half).toFixed(1)},${(by - py * half).toFixed(1)}`;
}

/** Shortens a title-block value so it stays inside the box, ending with .... */
function fitTitle(name: string, width: number) {
	const max = Math.max(4, Math.floor(width / 9));
	if (name.length <= max) return name;

	return `${name.slice(0, max - 3).trimEnd()}...`;
}

/** Draws the title block, with the part name kept inside its cell. */
function titleBlock(part: string, view: string) {
	const x = SHEET_W - FRAME - TITLE_W;
	const y = SHEET_H - FRAME - TITLE_H;
	const row = TITLE_H / 4;
	const label = 112;
	const rows = [
		['Part', fitTitle(part, TITLE_W - label - 24)],
		['View', view.toUpperCase()],
		['Units', 'mm, not to scale'],
	];
	return svg`
		<rect x=${x} y=${y} width=${TITLE_W} height=${TITLE_H} fill="#fff" stroke=${INK} stroke-width="0.8" />
		<line x1=${x + label} y1=${y} x2=${x + label} y2=${y + TITLE_H} stroke=${INK} stroke-width="0.6" />
		${[1, 2, 3].map((index) => svg`<line x1=${x} y1=${y + row * index} x2=${x + TITLE_W} y2=${y + row * index} stroke=${INK} stroke-width="0.6" />`)}
		${rows.map(([name, value], index) => svg`
			<text x=${x + 12} y=${y + row * index + 20} fill=${QUIET} font-size="13">${name}</text>
			<text x=${x + label + 12} y=${y + row * index + 20} fill=${INK} font-size="15">${value}</text>
		`)}
		<text x=${x + 12} y=${y + row * 3 + 20} fill=${QUIET} font-size="13">Projection</text>
		${thirdAngle(x + label + 14, y + row * 3 + 4)}
	`;
}

function thirdAngle(x: number, y: number) {
	const cy = y + 11;
	return svg`
		<circle cx=${x + 11} cy=${cy} r="9.5" fill="none" stroke=${INK} stroke-width="0.9" />
		<circle cx=${x + 11} cy=${cy} r="4.6" fill="none" stroke=${INK} stroke-width="0.9" />
		<path d=${`M ${x + 26} ${y + 1.5} L ${x + 50} ${y + 5.5} L ${x + 50} ${y + 16.5} L ${x + 26} ${y + 20.5} Z`} fill="none" stroke=${INK} stroke-width="0.9" />
		<text x=${x + 58} y=${y + 16} fill=${INK} font-size="13">Third angle</text>
	`;
}

function lineBounds(lines: Seg[]): Box | null {
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (const line of lines) {
		for (const point of [line.a, line.b]) {
			minX = Math.min(minX, point[0]);
			minY = Math.min(minY, point[1]);
			maxX = Math.max(maxX, point[0]);
			maxY = Math.max(maxY, point[1]);
		}
	}
	if (!Number.isFinite(minX)) return null;
	return { minX, minY, maxX, maxY, across: Math.max(maxX - minX, 0.001), up: Math.max(maxY - minY, 0.001) };
}

function creases(mesh: { positions: number[]; indices: number[] }, direction: Vec, project: (x: number, y: number, z: number) => [number, number]): Seg[] {
	const edges = new Map<string, { a: Vec; b: Vec; normals: Vec[] }>();
	const positions = mesh.positions;
	const indices = mesh.indices;
	const at = (index: number): Vec => [positions[index * 3] || 0, positions[index * 3 + 1] || 0, positions[index * 3 + 2] || 0];
	for (let triangle = 0; triangle < indices.length; triangle += 3) {
		const a = at(indices[triangle]);
		const b = at(indices[triangle + 1]);
		const c = at(indices[triangle + 2]);
		const normal = faceNormal(a, b, c);
		addEdge(edges, a, b, normal);
		addEdge(edges, b, c, normal);
		addEdge(edges, c, a, normal);
	}
	const lines: Seg[] = [];
	for (const edge of edges.values()) {
		const normals = edge.normals;
		const facing = normals.map((normal) => dot(normal, direction));
		const boundary = normals.length < 2;
		const silhouette = facing.some((value) => value >= 0) && facing.some((value) => value < 0);
		const crease = normals.length >= 2 && dot(normals[0], normals[1]) < 0.55;
		if (!boundary && !silhouette && !crease) continue;
		lines.push({ a: project(...edge.a), b: project(...edge.b) });
	}
	return lines;
}

function addEdge(edges: Map<string, { a: Vec; b: Vec; normals: Vec[] }>, a: Vec, b: Vec, normal: Vec) {
	const ka = key(a);
	const kb = key(b);
	const id = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
	const found = edges.get(id);
	if (found) found.normals.push(normal);
	else edges.set(id, { a, b, normals: [normal] });
}

function key(point: Vec): string {
	return `${Math.round(point[0] * 40)},${Math.round(point[1] * 40)},${Math.round(point[2] * 40)}`;
}

function faceNormal(a: Vec, b: Vec, c: Vec): Vec {
	const u: Vec = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
	const v: Vec = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
	const cross: Vec = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
	const length = Math.hypot(...cross) || 1;
	return [cross[0] / length, cross[1] / length, cross[2] / length];
}

function dot(a: Vec, b: Vec): number {
	return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function modelMeshes(document: CadDocument): { positions: number[]; indices: number[] }[] {
	const meshes: { positions: number[]; indices: number[] }[] = [];
	const take = (mesh: { positions?: ArrayLike<number>; indices?: ArrayLike<number> } | null | undefined, placement: { x: number; y: number; z: number; rx: number; ry: number; rz: number }) => {
		const positions = mesh?.positions ? Array.from(mesh.positions) : [];
		const indices = mesh?.indices ? Array.from(mesh.indices) : [];
		if (!positions.length || !indices.length) return;
		const placed: number[] = [];
		for (let index = 0; index < positions.length; index += 3) {
			const point = applyPoint(placement, [positions[index], positions[index + 1], positions[index + 2]]);
			placed.push(point[0], point[1], point[2]);
		}
		meshes.push({ positions: placed, indices });
	};
	for (const body of document.bodies || []) take(body.mesh, body.placement);
	for (const instance of document.instances || []) {
		for (const body of instance.bodies || []) take(body.mesh, composePlacements(instance.placement, body.placement));
	}
	return meshes;
}

if (!customElements.get('cad-drawing')) customElements.define('cad-drawing', CadDrawing);
