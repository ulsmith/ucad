import { Parameters, SketchComboKind, SketchFeature, SketchItem, SketchShapeKind } from '@/types/model';

/**
 * Sketch items are the parts a sketch is made of: lines, curves, arcs, circles, rectangles, polygons, text, and
 * 2D merges, diffs and intersects of them. Each shape keeps its sizes as parameters named
 * `${sketch}.${item}.${field}`, and its points and entities are laid out from those parameters.
 * A curve keeps one parameter pair per handle, `x0` `y0` then `x1` `y1`, and the count on the item.
 * Text keeps the letters on the item, and x, y, and size as parameters. x and y are the left end of the baseline.
 */

export type ShapeItem = Extract<SketchItem, { kind: SketchShapeKind }>;

export type ComboItem = Extract<SketchItem, { kind: SketchComboKind }>;

export const fields: Record<Exclude<SketchShapeKind, 'curve' | 'text'>, string[]> = {
	line: ['x1', 'y1', 'x2', 'y2'],
	arc: ['x1', 'y1', 'x2', 'y2', 'bulge', 'bias'],
	circle: ['x', 'y', 'radius'],
	rectangle: ['x', 'y', 'width', 'height', 'angle'],
	polygon: ['x', 'y', 'radius', 'sides', 'angle'],
};

export function isCombo(item: SketchItem | undefined): item is ComboItem {
	return !!item && (item.kind === 'merge' || item.kind === 'diff' || item.kind === 'intersect');
}

export function itemKey(sketch: SketchFeature, itemId: string, field: string): string {
	return `${sketch.id}.${itemId}.${field}`;
}

export function closedItem(item: SketchItem): boolean {
	return isCombo(item) || item.kind === 'circle' || item.kind === 'rectangle' || item.kind === 'polygon' || item.kind === 'text';
}

export function readField(sketch: SketchFeature, itemId: string, field: string, parameters: Parameters): number {
	const value = Number(parameters[itemKey(sketch, itemId, field)]);
	return Number.isFinite(value) ? value : defaultValue(field);
}

export function defaultValue(field: string): number {
	if (field === 'sides') return 6;
	if (field === 'radius') return 10;
	if (field === 'width' || field === 'height') return 20;
	if (field === 'bulge') return 2;
	if (field === 'size') return 8;
	return 0;
}

export function sidesOf(value: number): number {
	return Math.min(64, Math.max(3, Math.round(value) || 6));
}

export function ownedBy(itemId: string, geometryId: string): boolean {
	return geometryId === `${itemId}-c` || new RegExp(`^${itemId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-[pe]\\d+$`).test(geometryId);
}

export function rotate(point: { x: number; y: number }, pivot: { x: number; y: number }, degrees: number): { x: number; y: number } {
	if (!degrees) return { x: point.x, y: point.y };
	const turn = (degrees * Math.PI) / 180;
	const cos = Math.cos(turn);
	const sin = Math.sin(turn);
	const dx = point.x - pivot.x;
	const dy = point.y - pivot.y;
	return { x: pivot.x + dx * cos - dy * sin, y: pivot.y + dx * sin + dy * cos };
}

export function round(value: number, places = 2): number {
	const scale = 10 ** places;
	return Math.round(value * scale) / scale;
}
