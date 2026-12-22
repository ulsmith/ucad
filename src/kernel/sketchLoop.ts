import {
	SketchArc,
	SketchConstraint,
	SketchFeature,
	SketchLine,
} from '@/types/model';
import { RebuildError } from '@/kernel/RebuildError';
import { usesItems, WELD } from '@/kernel/SketchItems';
import { loopArc } from '@/kernel/arcBend';
import { curveSamples } from '@/kernel/curve';
import type { Curve } from './sketchShared';
import { chain, point, constraintUses, reverseCurve } from './sketchShared';

export type LoopPoint = { x: number; y: number; sagitta?: number; bias?: number };

export function sealProfile(sketch: SketchFeature): void {
	if (usesItems(sketch)) return;
	weldCoincident(sketch);
	const outer = sketch.profiles.find((profile) => profile.role === 'outer');
	if (!outer || outer.entities.length >= 3) return;
	const loop = closedChain(sketch);
	if (loop) outer.entities = loop;
}

export function weldCoincident(sketch: SketchFeature, tolerance = 0.5): void {
	const root = new Map<string, string>();
	const find = (id: string): string => {
		let cursor = id;
		const seen = new Set<string>();
		while (root.has(cursor) && !seen.has(cursor)) {
			seen.add(cursor);
			cursor = root.get(cursor) as string;
		}
		return cursor;
	};
	const endpoints = new Set<string>();
	for (const entity of sketch.entities) {
		if (entity.type === 'line' || entity.type === 'arc') {
			endpoints.add(entity.a);
			endpoints.add(entity.b);
		}
	}
	const candidates = sketch.points.filter((item) => endpoints.has(item.id));
	const byId = new Map(sketch.points.map((item) => [item.id, item]));
	for (let left = 0; left < candidates.length; left++) {
		for (let right = left + 1; right < candidates.length; right++) {
			const a = candidates[left];
			const b = candidates[right];
			if (Math.hypot(a.x - b.x, a.y - b.y) > tolerance) continue;
			const leftRoot = find(a.id);
			const rightRoot = find(b.id);
			if (leftRoot === rightRoot) continue;
			if (byId.get(rightRoot)?.fixed && !byId.get(leftRoot)?.fixed) root.set(leftRoot, rightRoot);
			else root.set(rightRoot, leftRoot);
		}
	}
	if (!root.size) return;
	const mapId = (id: string) => find(id);
	for (const entity of sketch.entities) {
		if (entity.type === 'circle') entity.center = mapId(entity.center);
		else if (entity.type === 'curve') {
			entity.points = entity.points.map(mapId);
			entity.a = entity.points[0];
			entity.b = entity.points[entity.points.length - 1];
		} else {
			entity.a = mapId(entity.a);
			entity.b = mapId(entity.b);
		}
	}
	const collapsed = new Set<string>();
	for (const entity of sketch.entities) if (entity.type !== 'circle' && entity.type !== 'curve' && entity.a === entity.b) collapsed.add(entity.id);
	if (collapsed.size) {
		sketch.entities = sketch.entities.filter((entity) => !collapsed.has(entity.id));
		for (const profile of sketch.profiles) profile.entities = profile.entities.filter((id) => !collapsed.has(id));
		sketch.constraints = sketch.constraints.filter((constraint) => !constraintUses(constraint, collapsed, new Set()));
	}
	const gone = new Set(sketch.points.map((item) => item.id).filter((id) => mapId(id) !== id));
	sketch.points = sketch.points.filter((item) => !gone.has(item.id));
	const references = new Set(['a', 'b', 'line', 'point', 'at']);
	for (const constraint of sketch.constraints) {
		for (const key of Object.keys(constraint) as (keyof SketchConstraint)[]) {
			const value = constraint[key];
			if (references.has(key) && typeof value === 'string' && gone.has(value)) (constraint as unknown as Record<string, string>)[key] = mapId(value);
		}
	}
}

export function closedChain(sketch: SketchFeature): string[] | null {
	const curves = sketch.entities.filter((entity): entity is SketchLine | SketchArc => {
		if (entity.type !== 'line' && entity.type !== 'arc') return false;
		return entity.a !== entity.b;
	});
	if (curves.length < 3) return null;
	const joined = new Map<string, typeof curves>();
	for (const curve of curves) {
		for (const end of [curve.a, curve.b]) {
			const list = joined.get(end) || [];
			list.push(curve);
			joined.set(end, list);
		}
	}
	let best: string[] | null = null;
	for (const first of curves) {
		const chain = [first.id];
		const used = new Set([first.id]);
		let cursor = first.b;
		while (chain.length <= curves.length) {
			if (cursor === first.a && chain.length >= 3) {
				if (!best || chain.length > best.length) best = [...chain];
				break;
			}
			const next = (joined.get(cursor) || []).find((item) => !used.has(item.id));
			if (!next) break;
			used.add(next.id);
			chain.push(next.id);
			cursor = next.a === cursor ? next.b : next.a;
		}
	}
	return best;
}

export function plateLoop(sketch: SketchFeature): LoopPoint[] {
	const outer = sketch.profiles.find((profile) => profile.role === 'outer');
	if (!outer) throw new RebuildError('Sketch needs an outer profile');
	const entities = outer.entities.map((id) => {
		const entity = sketch.entities.find((item) => item.id === id);
		if (!entity || entity.type === 'circle') throw new RebuildError('The outer profile has to be lines and arcs');
		return entity;
	});
	const chained = chain(entities);
	if (chained[chained.length - 1].type !== 'line') throw new RebuildError('The last segment of the outer profile has to be a line');
	const start = point(sketch, chained[0].a);
	const loop: LoopPoint[] = [{ x: start.x, y: start.y }];
	for (const entity of chained.slice(0, -1)) loop.push(...segmentPoints(sketch, entity));
	return loop;
}

export function sketchPath(sketch: SketchFeature): LoopPoint[] {
	const entities = sketch.entities.filter((entity): entity is Curve => entity.type !== 'circle');
	if (!entities.length) throw new RebuildError('Sweep needs a path');
	const unused = entities.map((entity) => ({ ...entity }));
	const ordered: Curve[] = [unused.shift() as Curve];
	const meets = (left: string, right: string) => {
		if (left === right) return true;
		const one = point(sketch, left);
		const other = point(sketch, right);
		return Math.hypot(one.x - other.x, one.y - other.y) < WELD;
	};
	while (unused.length) {
		const end = ordered[ordered.length - 1].b;
		const index = unused.findIndex((entity) => meets(entity.a, end) || meets(entity.b, end));
		if (index < 0) break;
		const entity = unused.splice(index, 1)[0];
		if (!meets(entity.a, end)) ordered.push(reverseCurve(entity));
		else ordered.push(entity);
	}
	const start = point(sketch, ordered[0].a);
	const path: LoopPoint[] = [{ x: start.x, y: start.y }];
	for (const entity of ordered) path.push(...segmentPoints(sketch, entity));
	return path;
}

export function segmentPoints(sketch: SketchFeature, entity: Curve): LoopPoint[] {
	if (entity.type === 'curve') {
		const fit = entity.points.map((id) => point(sketch, id));
		return curveSamples(fit, 16).slice(1).map((sample) => ({ x: sample.x, y: sample.y }));
	}
	const end = point(sketch, entity.b);
	return [entity.type === 'arc' ? loopArc(end, entity.sagitta, entity.bias) : { x: end.x, y: end.y }];
}
