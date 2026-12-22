import {
	SketchArc,
	SketchConstraint,
	SketchCurve,
	SketchEntity,
	SketchFeature,
	SketchLine,
	SketchPoint,
} from '@/types/model';
import { RebuildError } from '@/kernel/RebuildError';
export type Curve = SketchLine | SketchArc | SketchCurve;

export function chain(entities: Curve[]): Curve[] {
	if (!entities.length) throw new RebuildError('Sketch needs an outer profile');
	const unused = entities.map((entity) => ({ ...entity }));
	const ordered: Curve[] = [unused.shift() as Curve];
	while (unused.length) {
		const end = ordered[ordered.length - 1].b;
		const index = unused.findIndex((entity) => entity.a === end || entity.b === end);
		if (index < 0) throw new RebuildError('Outer profile is not a closed loop');
		const entity = unused.splice(index, 1)[0];
		if (entity.a !== end) ordered.push(reverseCurve(entity));
		else ordered.push(entity);
	}
	if (ordered[ordered.length - 1].b !== ordered[0].a) throw new RebuildError('Outer profile is not a closed loop');
	return ordered;
}

export function point(sketch: SketchFeature, id: string): SketchPoint {
	const found = sketch.points.find((item) => item.id === id);
	if (!found) throw new RebuildError(`Unknown point ${id}`);
	return found;
}

export function requireEntity(sketch: SketchFeature, id: string): SketchEntity {
	const found = sketch.entities.find((item) => item.id === id);
	if (!found) throw new RebuildError(`Unknown sketch entity ${id}`);
	return found;
}

export function requireCircle(sketch: SketchFeature, id: string) {
	const found = requireEntity(sketch, id);
	if (found.type !== 'circle') throw new RebuildError(`${id} is not a circle`);
	return found;
}

export function centered(sketch: SketchFeature): boolean {
	return sketch.constraints.some((constraint) => constraint.type === 'coincident' && constraint.at);
}

export function constraintUses(constraint: SketchConstraint, entities: Set<string>, points: Set<string>): boolean {
	const values = Object.values(constraint).filter((value) => typeof value === 'string') as string[];
	return values.some((value) => entities.has(value) || points.has(value));
}

export function reverseCurve(entity: Curve): Curve {
	if (entity.type === 'curve') {
		const points = [...entity.points].reverse();
		return { ...entity, points, a: points[0], b: points[points.length - 1] };
	}
	if (entity.type !== 'arc') return { ...entity, a: entity.b, b: entity.a };
	const next: SketchArc = { ...entity, a: entity.b, b: entity.a, sagitta: -entity.sagitta };
	if (next.bias) next.bias = -next.bias;
	return next;
}
