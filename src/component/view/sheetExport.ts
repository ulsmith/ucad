import { emptyDrawing, writeDwg2000, writeDxf, writePdf } from 'nasjidwg';
import type { Drawing, Entity } from 'nasjidwg';

/**
 * The open drawing sheet, written out as a vector file.
 * PDF, DXF, and DWG share one drawing: an A3 landscape sheet, in millimetres.
 */

type Pt = { x: number; y: number };
type Mark =
	| { kind: 'line'; a: Pt; b: Pt; dim: boolean }
	| { kind: 'circle'; c: Pt; r: number }
	| { kind: 'solid'; corners: [Pt, Pt, Pt]; dim: boolean }
	| { kind: 'text'; at: Pt; text: string; height: number; align: 'left' | 'center' | 'middle'; rotation: number; dim: boolean };

const PAPER_W = 420;
const PAPER_H = 297;
const SHEET = { kind: 'rgb' as const, rgb: 0x1d1a16 };
const DIM = { kind: 'rgb' as const, rgb: 0x9a5414 };

export function marksFromSvg(svg: SVGElement): Mark[] {
	const marks: Mark[] = [];
	for (const node of svg.querySelectorAll('line, circle, path, rect, polygon, text')) {
		if (node instanceof SVGLineElement) marks.push(lineMark(node));
		else if (node instanceof SVGCircleElement) marks.push(circleMark(node));
		else if (node instanceof SVGPathElement) marks.push(...pathMarks(node));
		else if (node instanceof SVGRectElement) marks.push(...rectMarks(node));
		else if (node instanceof SVGPolygonElement) {
			const solid = solidMark(node);
			if (solid) marks.push(solid);
		}
		else if (node instanceof SVGTextElement) {
			const text = textMark(node);
			if (text) marks.push(text);
		}
	}
	return marks.filter((mark) => mark.kind !== 'line' || span(mark.a, mark.b) > 0.05);
}

export function drawingOf(marks: Mark[], sheetW: number, sheetH: number): Drawing {
	const drawing = emptyDrawing();
	const width = sheetW || 1100;
	const height = sheetH || 760;
	const scale = Math.min(PAPER_W / width, PAPER_H / height);
	const ox = (PAPER_W - width * scale) / 2;
	const oy = (PAPER_H - height * scale) / 2;
	const paper = (x: number, y: number) => ({ x: ox + x * scale, y: oy + (height - y) * scale, z: 0 });
	drawing.header.version = 'R2000';
	drawing.header.insUnits = 4;
	drawing.header.extMin = { x: 0, y: 0, z: 0 };
	drawing.header.extMax = { x: PAPER_W, y: PAPER_H, z: 0 };
	drawing.header.limMin = { x: 0, y: 0 };
	drawing.header.limMax = { x: PAPER_W, y: PAPER_H };
	drawing.layers.push(
		{ name: 'SHEET', color: SHEET, on: true, frozen: false, locked: false },
		{ name: 'DIMENSION', color: DIM, on: true, frozen: false, locked: false },
	);
	const entities: Entity[] = [];
	for (const mark of marks) {
		const layer = mark.kind === 'circle' || !mark.dim ? 'SHEET' : 'DIMENSION';
		const color = layer === 'DIMENSION' ? DIM : SHEET;
		if (mark.kind === 'line') {
			entities.push({ type: 'line', layer, color, start: paper(mark.a.x, mark.a.y), end: paper(mark.b.x, mark.b.y) });
		}
		else if (mark.kind === 'circle') {
			entities.push({ type: 'circle', layer, color, center: paper(mark.c.x, mark.c.y), radius: mark.r * scale });
		}
		else if (mark.kind === 'solid') {
			const corners = mark.corners.map((corner) => paper(corner.x, corner.y));
			entities.push({ type: 'solid', layer, color, corners: [corners[0], corners[1], corners[2], corners[2]] });
		}
		else {
			const at = paper(mark.at.x, mark.at.y);
			entities.push({
				type: 'text',
				layer,
				color,
				position: at,
				alignmentPoint: mark.align === 'left' ? undefined : at,
				text: mark.text,
				height: Math.max(mark.height * scale, 1.5),
				rotation: mark.rotation,
				halign: mark.align === 'left' ? 'left' : 'center',
				valign: mark.align === 'middle' ? 'middle' : 'baseline',
			});
		}
	}
	drawing.entities = entities;
	return drawing;
}

export function sheetPdf(drawing: Drawing): Uint8Array {
	const point = 72 / 25.4;
	return writePdf(drawing, {
		width: PAPER_W * point,
		height: PAPER_H * point,
		margin: 0,
		scale: point,
		center: false,
		clip: { min: { x: 0, y: 0 }, max: { x: PAPER_W, y: PAPER_H } },
	}).data;
}

export function sheetDxf(drawing: Drawing): string {
	return writeDxf(drawing);
}

export function sheetDwg(drawing: Drawing): Uint8Array {
	return writeDwg2000(drawing).data;
}

function lineMark(node: SVGLineElement): Mark {
	return {
		kind: 'line',
		a: { x: num(node, 'x1'), y: num(node, 'y1') },
		b: { x: num(node, 'x2'), y: num(node, 'y2') },
		dim: painted(node, 'stroke'),
	};
}

function circleMark(node: SVGCircleElement): Mark {
	return { kind: 'circle', c: { x: num(node, 'cx'), y: num(node, 'cy') }, r: num(node, 'r') };
}

function pathMarks(node: SVGPathElement): Mark[] {
	const dim = painted(node, 'stroke');
	return pathLines(node.getAttribute('d') || '').map((line) => ({ kind: 'line', ...line, dim }));
}

function rectMarks(node: SVGRectElement): Mark[] {
	const stroke = node.getAttribute('stroke');
	if (!stroke || stroke === 'none') return [];
	const x = num(node, 'x');
	const y = num(node, 'y');
	const w = num(node, 'width');
	const h = num(node, 'height');
	const dim = painted(node, 'stroke');
	const corners = [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
	return corners.map((corner, index) => ({ kind: 'line', a: corner, b: corners[(index + 1) % 4], dim }));
}

function solidMark(node: SVGPolygonElement): Mark | null {
	const pairs = (node.getAttribute('points') || '').trim().split(/\s+/);
	const corners = pairs.map((pair) => {
		const [x, y] = pair.split(',');
		return { x: Number(x), y: Number(y) };
	}).filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
	if (corners.length < 3) return null;
	return { kind: 'solid', corners: [corners[0], corners[1], corners[2]], dim: painted(node, 'fill') };
}

function textMark(node: SVGTextElement): Mark | null {
	const text = (node.textContent || '').trim();
	if (!text) return null;
	const turn = (node.getAttribute('transform') || '').match(/rotate\(\s*([-\d.]+)/);
	const anchor = node.getAttribute('text-anchor');
	const middle = node.getAttribute('dominant-baseline') === 'middle';
	return {
		kind: 'text',
		at: { x: num(node, 'x'), y: num(node, 'y') },
		text,
		height: num(node, 'font-size') || 12,
		align: middle ? 'middle' : anchor === 'middle' ? 'center' : 'left',
		rotation: turn ? -Number(turn[1]) * Math.PI / 180 : 0,
		dim: painted(node, 'fill'),
	};
}

function pathLines(d: string): { a: Pt; b: Pt }[] {
	const tokens = d.match(/[MLZ]|[-+]?(?:\d+\.?\d*|\.\d+)/gi);
	if (!tokens) return [];
	const lines: { a: Pt; b: Pt }[] = [];
	let cursor = { x: 0, y: 0 };
	let start = { x: 0, y: 0 };
	let command = '';
	let index = 0;
	const take = () => Number(tokens[index++]);
	while (index < tokens.length) {
		const token = tokens[index];
		if (/^[MLZ]$/i.test(token)) {
			command = token.toUpperCase();
			index += 1;
			if (command === 'Z' && span(cursor, start) > 0.05) {
				lines.push({ a: cursor, b: start });
				cursor = start;
			}
			continue;
		}
		if (command === 'M') {
			cursor = { x: take(), y: take() };
			start = cursor;
			command = 'L';
		}
		else if (command === 'L') {
			const next = { x: take(), y: take() };
			if (span(cursor, next) > 0.05) lines.push({ a: cursor, b: next });
			cursor = next;
		}
		else break;
	}
	return lines;
}

function painted(node: Element, attribute: string): boolean {
	return (node.getAttribute(attribute) || '').toLowerCase() === '#9a5414';
}

function num(node: Element, name: string): number {
	const value = Number(node.getAttribute(name));
	return Number.isFinite(value) ? value : 0;
}

function span(a: Pt, b: Pt): number {
	return Math.hypot(a.x - b.x, a.y - b.y);
}
