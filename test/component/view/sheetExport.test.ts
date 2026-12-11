/** @jest-environment jsdom */
import { expect, test } from '@jest/globals';
import { drawingOf, marksFromSvg, sheetDwg, sheetDxf, sheetPdf } from '@/component/view/sheetExport';

const marks = [
	{ kind: 'line', a: { x: 10, y: 10 }, b: { x: 200, y: 80 }, dim: false },
	{ kind: 'line', a: { x: 10, y: 100 }, b: { x: 200, y: 100 }, dim: true },
	{ kind: 'circle', c: { x: 40, y: 40 }, r: 8 },
	{ kind: 'solid', corners: [{ x: 0, y: 0 }, { x: 6, y: 2 }, { x: 6, y: -2 }], dim: true },
	{ kind: 'text', at: { x: 80, y: 20 }, text: 'FRONT', height: 14, align: 'center', rotation: 0, dim: false },
	{ kind: 'text', at: { x: 220, y: 60 }, text: '20', height: 16, align: 'middle', rotation: Math.PI / 2, dim: true },
];

test('a drawing sheet exports as PDF, DXF, and DWG', () => {
	const drawing = drawingOf(marks, 1100, 760);
	expect(drawing.header.insUnits).toBe(4);
	expect(drawing.entities.length).toBe(marks.length);

	const pdf = Buffer.from(sheetPdf(drawing)).toString('latin1');
	expect(pdf).toMatch(/^%PDF-1\.4/);
	expect(pdf).toMatch(/FRONT/);
	expect(pdf).toMatch(/\b20\b/);

	const dxf = sheetDxf(drawing);
	expect(dxf).toMatch(/AC1015/);
	expect(dxf).toMatch(/\$INSUNITS\s+70\s+4/);
	expect(dxf).toMatch(/\nLINE\n/);
	expect(dxf).toMatch(/\nCIRCLE\n/);
	expect(dxf).toMatch(/\nTEXT\n/);
	expect(dxf).toMatch(/FRONT/);

	const dwg = Buffer.from(sheetDwg(drawing)).toString('latin1');
	expect(dwg).toMatch(/^AC1015/);
});

test('marks read back from an svg sheet', () => {
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	document.body.appendChild(svg);
	/** One SVG node, typed as the element the sheet reader checks for. */
	const node = (name: string, kind: { prototype: object }, attributes: Record<string, string>, text = '') => {
		const element = document.createElementNS('http://www.w3.org/2000/svg', name);
		svg.appendChild(element);
		for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
		if (text) element.textContent = text;
		if (!(element instanceof (kind as unknown as new () => Element))) {
			Object.setPrototypeOf(kind.prototype, Object.getPrototypeOf(element));
			Object.setPrototypeOf(element, kind.prototype);
		}
	};
	node('line', SVGLineElement, { x1: '0', y1: '0', x2: '40', y2: '10', stroke: '#9a5414' });
	node('line', SVGLineElement, { x1: '0', y1: '0', x2: '0', y2: '0' });
	node('circle', SVGCircleElement, { cx: '12', cy: '12', r: '4' });
	node('path', SVGPathElement, { d: 'M 0 0 L 20 0 L 20 8 Z', stroke: '#9a5414' });
	node('path', SVGPathElement, { d: 'M 1 1 2 2' });
	node('path', SVGPathElement, { d: 'Q 1 1' });
	node('path', SVGPathElement, { d: '' });
	node('rect', SVGRectElement, { x: '1', y: '2', width: '10', height: '6', stroke: '#9a5414' });
	node('rect', SVGRectElement, { x: '1', y: '2', width: '10', height: '6', stroke: 'none' });
	node('polygon', SVGPolygonElement, { points: '0,0 8,0 4,6', fill: '#9a5414' });
	node('polygon', SVGPolygonElement, { points: '0,0' });
	node('text', SVGTextElement, { x: '8', y: '14', 'font-size': '11', 'text-anchor': 'middle', 'dominant-baseline': 'middle', transform: 'rotate(-90 8 14)', fill: '#9a5414' }, 'FRONT');
	node('text', SVGTextElement, { x: '1', y: '1' }, '   ');
	const marks = marksFromSvg(svg);
	expect(marks.some((mark) => mark.kind === 'circle')).toBe(true);
	expect(marks.some((mark) => mark.kind === 'text' && mark.text === 'FRONT')).toBe(true);
	expect(marks.some((mark) => mark.kind === 'line')).toBe(true);
	expect(marks.some((mark) => mark.kind === 'solid')).toBe(true);
	expect(drawingOf(marks, 400, 280).entities.length).toBe(marks.length);
});
