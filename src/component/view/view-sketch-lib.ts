import { advanceSweep, arcCrown, arcPath, sagittaOf } from '@/kernel/arcBend';
import { placementMatrix } from '@/kernel/placementMath';
import { round } from './view-scene';

export function segmentDistance(point, start, end) {
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const length = dx * dx + dy * dy || 1;
	const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / length));
	return Math.hypot(point.x - (start.x + dx * t), point.y - (start.y + dy * t));
}

export function cloneSketch(sketch) {
	return JSON.parse(JSON.stringify(sketch));
}

export function at(sketch, id) {
	return sketch.points.find((point) => point.id === id) || { x: 0, y: 0 };
}

export function outerPoints(sketch) {
	const ids = new Set();
	const outer = sketch.profiles?.find((profile) => profile.role === 'outer');
	if (!outer) return ids;
	for (const id of outer.entities) {
		const entity = sketch.entities.find((item) => item.id === id);
		if (entity?.a) {
			ids.add(entity.a);
			ids.add(entity.b);
		}
	}
	return ids;
}

export function curveFit(sketch, entity) {
	return (entity.points || []).map((id) => at(sketch, id));
}

export function arcSamples(sketch, entity) {
	return arcPath(at(sketch, entity.a), at(sketch, entity.b), entity.sagitta, 32, entity.bias || 0);
}

export function advanceCenterArc(anchor, point) {
	const center = anchor.start;
	const dx = point.x - center.x;
	const dy = point.y - center.y;
	if (Math.hypot(dx, dy) < 1e-9) return anchor;
	const turned = advanceSweep(anchor.angle, anchor.sweep || 0, Math.atan2(dy, dx));
	return { ...anchor, angle: turned.angle, sweep: turned.sweep };
}

export function draftSize(anchor, point) {
	const { tool, start } = anchor;
	const dx = point.x - start.x;
	const dy = point.y - start.y;
	const reach = Math.hypot(dx, dy);
	if (tool === 'circle') return snapNote(`Diameter ${round(reach * 2)} mm`, point);
	if (tool === 'rectangle') return snapNote(`${round(Math.abs(dx))} × ${round(Math.abs(dy))} mm`, point);
	if (tool === 'polygon') return snapNote(`Radius ${round(reach)} mm, 6 sides. Change the sides in Properties after.`, point);
	if (tool === 'arc' && anchor.end) {
		const bulge = round(Math.abs(sagittaOf(start, anchor.end, point)));
		const bias = arcCrown(start, anchor.end, point, bendFree(point));
		const shape = bias ? `${Math.abs(bias)}% toward the ${bias < 0 ? 'start' : 'end'}` : 'uniform';
		return snapNote(`Bulge ${bulge} mm, ${shape}`, point);
	}
	if (tool === 'curve') return snapNote(`Length ${round(reach)} mm`, point);
	if (tool === 'arc') return snapNote(`Chord ${round(reach)} mm`, point);
	if (tool === 'center-arc' && anchor.end) {
		const radius = Math.hypot(anchor.end.x - start.x, anchor.end.y - start.y);
		const sweep = round(Math.abs((anchor.sweep * 180) / Math.PI));
		return snapNote(`Radius ${round(radius)} mm, sweep ${sweep}°`, point);
	}
	if (tool === 'center-arc') return snapNote(`Radius ${round(reach)} mm`, point);
	return snapNote(`${round(reach)} mm at ${round((Math.atan2(dy, dx) * 180) / Math.PI)}°`, point);
}

export function bendFree(point) {
	const kind = point?.snapped;
	return kind !== 'point' && kind !== 'origin' && kind !== 'mid' && kind !== 'edge';
}

export function snapNote(text, point) {
	const where = snapLabel(point).trim();
	return where ? `${text}, ${where}` : text;
}

export function snapLabel(point) {
	const kind = point?.snapped;
	if (kind === 'point' || kind === 'origin') return '  on a point';
	if (kind === 'mid') return '  on a midpoint';
	if (kind === 'edge') return '  on an edge';
	return '';
}

export function placedFrame(frame, placement) {
	if (!placement || !(placement.x || placement.y || placement.z || placement.rx || placement.ry || placement.rz)) return frame;
	const m = placementMatrix(placement);
	const turn = (v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[4] * v[0] + m[5] * v[1] + m[6] * v[2], m[8] * v[0] + m[9] * v[1] + m[10] * v[2]];
	const origin = turn(frame.origin);
	return { ...frame, origin: [origin[0] + m[3], origin[1] + m[7], origin[2] + m[11]], x: turn(frame.x), y: turn(frame.y), normal: turn(frame.normal) };
}
