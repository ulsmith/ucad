import { svg } from 'lit-html';
import { partTree } from '@/kernel/partTree';
import { bodyFolder } from '@/library/localShape';
import { isCombo, itemConstraints, itemName, itemRef, nestedItems, parseItemRef } from '@/library/sketchItems';
import { Body, Feature, Instance, Joint, SketchItem, SolidConstraint } from '@/types/document';

export type Folder = { id: string; name: string };
export type Menu = { x: number; y: number; kind: string; id: string };
export type Row = { kind: 'folder' | 'body' | 'feature' | 'item' | 'constraint' | 'instance' | 'member' | 'joint'; id: string; name: string; type: string; depth: number; branch?: boolean; auto?: boolean; stale?: boolean; colour?: string; holds?: number };

export function featureNeeds(feature: Feature | undefined): string[] {
	if (!feature) return [];
	const ids = [feature.sketch, feature.guide, feature.face, feature.edge, feature.feature, feature.target, feature.tool, ...(feature.sketches || []), ...(feature.tools || [])];
	return ids.filter((id): id is string => !!id).map((id) => id.split('.')[0]).filter((id) => id !== feature.id);
}

/** Steps that stay in the tree and drop out of the solid: muted, after the rollback, or waiting on one of those. */
export function heldIds(features: Feature[], bodies: Body[], mutedIds: string[], rollback: string): Set<string> {
	const muted = new Set(mutedIds);
	const held = new Set<string>();
	for (const body of bodies) {
		let ids = [...body.features];
		const at = rollback ? ids.indexOf(rollback) : -1;
		if (at >= 0) {
			for (const id of ids.slice(at + 1)) held.add(id);
			ids = ids.slice(0, at + 1);
		}
		const ready = new Set<string>();
		for (const id of ids) {
			if (muted.has(id)) {
				held.add(id);
				continue;
			}
			const needs = featureNeeds(features.find((feature) => feature.id === id)).filter((need) => body.features.includes(need));
			if (needs.some((need) => !ready.has(need))) {
				held.add(id);
				continue;
			}
			ready.add(id);
		}
	}
	return held;
}

export function cssEscape(id: string): string {
	return window.CSS?.escape ? window.CSS.escape(id) : id.replace(/["\\]/g, '\\$&');
}

export function rowDepth(row: HTMLElement): number {
	return Math.max(0, Math.round(((parseFloat(row.style.paddingLeft) || 8) - 8) / 16));
}

/** The row and the nested rows that belong under it. */
export function rowBranch(row: HTMLElement): HTMLElement[] {
	const depth = rowDepth(row);
	const nodes = [row];
	let next = row.nextElementSibling as HTMLElement | null;
	while (next?.tagName === 'LI' && rowDepth(next) > depth) {
		nodes.push(next);
		next = next.nextElementSibling as HTMLElement | null;
	}
	return nodes;
}

/** Rows the pointer can land beside. The ghost is left out, so it cannot sit on top of the slot it is heading for. */
export function openRows(list: HTMLElement, dragId: string): HTMLElement[] {
	const drag = list.querySelector(`li[data-id="${cssEscape(dragId)}"]`) as HTMLElement | null;
	const skip = new Set(drag ? rowBranch(drag) : []);
	return [...list.children].filter((node): node is HTMLElement => node instanceof HTMLElement && node.tagName === 'LI' && !skip.has(node));
}

/** The seat beside the pointer. The bottom half of a row, and anything below the last row, means after that row. */
export function pointerSlot(list: HTMLElement, dragId: string, clientY: number): { id: string; kind: string; place: 'before' | 'after' } | null {
	const rows = openRows(list, dragId);
	if (!rows.length) return null;
	let hit = rows[0];
	for (const el of rows) {
		const rect = el.getBoundingClientRect();
		if (clientY < rect.top) break;
		hit = el;
	}
	const rect = hit.getBoundingClientRect();
	const place = clientY < rect.top + rect.height / 2 ? 'before' : 'after';
	return { id: hit.dataset.id || '', kind: hit.dataset.kind || '', place };
}

export function rowUnder(list: HTMLElement, dragId: string, clientY: number): { el: HTMLElement; id: string } | null {
	for (const el of openRows(list, dragId)) {
		const rect = el.getBoundingClientRect();
		if (clientY >= rect.top && clientY < rect.bottom) return { el, id: el.dataset.id || '' };
	}
	return null;
}

export function sameBody(bodies: Body[], dragId: string, targetId: string): boolean {
	const drag = bodies.find((body) => body.features.includes(dragId));
	const target = bodies.find((body) => body.id === targetId) || bodies.find((body) => body.features.includes(targetId));
	return !!drag && !!target && drag.id === target.id;
}

export function compoundRow(features: Feature[], parentOf: Map<string, string>, id: string): string {
	const feature = features.find((item) => item.id === id);
	if (feature && (feature.type === 'merge' || feature.type === 'diff' || feature.type === 'intersect')) return id;
	return compoundParentId(features, parentOf, id);
}

export function compoundParentId(features: Feature[], parentOf: Map<string, string>, id: string): string {
	const parent = parentOf.get(id) || '';
	const feature = features.find((item) => item.id === parent);
	if (feature && (feature.type === 'merge' || feature.type === 'diff' || feature.type === 'intersect')) return parent;
	return '';
}

export function rootOf(parentOf: Map<string, string>, body: Body, id: string): string {
	let cursor = id;
	const seen = new Set<string>();
	while (!seen.has(cursor)) {
		seen.add(cursor);
		const parent = parentOf.get(cursor) || '';
		if (!parent || !body.features.includes(parent)) return cursor;
		cursor = parent;
	}
	return id;
}

/** Where a dragged row lands. Same body reorders. A body reorders among bodies. Null means the list would not change. */
export function orderMove(features: Feature[], bodies: Body[], dragId: string, row: Row, place: 'before' | 'after'): { feature: string; before: string; ids: string[] } | null {
	const dragged = parseItemRef(dragId);
	if (dragged) {
		if (row.kind !== 'item') return null;
		const target = parseItemRef(row.id);
		if (!target || target.sketch !== dragged.sketch) return null;
		const sketch = features.find((feature) => feature.id === dragged.sketch);
		if (!sketch) return null;
		const nested = nestedItems(sketch);
		if (nested.has(dragged.item) || nested.has(target.item)) return null;
		const ids = (sketch.items || []).filter((item) => !nested.has(item.id)).map((item) => itemRef(sketch.id, item.id));
		return placed(ids, dragId, row.id, place);
	}
	if (row.kind !== 'feature' && row.kind !== 'body') return null;
	if (bodies.some((body) => body.id === dragId)) {
		const target = bodies.find((body) => body.id === row.id) || bodies.find((body) => body.features.includes(row.id));
		if (!target) return null;
		return placed(bodies.map((body) => body.id), dragId, target.id, place);
	}
	const body = bodies.find((item) => item.features.includes(dragId));
	if (!body || !sameBody(bodies, dragId, row.id)) return null;
	const tree = partTree({ features, bodies });
	const parentOf = tree.parent;
	const group = compoundParentId(features, parentOf, dragId);
	const targetGroup = row.kind === 'feature' ? compoundParentId(features, parentOf, row.id) : '';
	if (group && (group === targetGroup || row.id === group)) {
		const anchor = row.id === group ? '' : row.id;
		return placed(tree.children.get(group) || [], dragId, anchor, place);
	}
	const onto = row.kind === 'feature' ? compoundRow(features, parentOf, row.id) : '';
	if (onto && onto !== group) return null;
	const roots = tree.roots.get(body.id) || [];
	if (!roots.includes(dragId)) return null;
	if (row.kind === 'body') return placed(roots, dragId, '', place);
	if (row.id === rootOf(parentOf, body, row.id)) return placed(roots, dragId, row.id, place);
	return null;
}

/** An inserted part moves among the other inserted parts. A row inside a part counts as that part. */
export function instanceMove(instances: Instance[], dragId: string, slotId: string, place: 'before' | 'after'): { feature: string; before: string; ids: string[] } | null {
	const ids = instances.map((item) => item.id);
	const owner = ids.find((id) => id === slotId || slotId.startsWith(`${id}:`));
	if (!owner) return placed(ids, dragId, '', 'after');
	return placed(ids, dragId, owner, place);
}

/** The id that should follow `moving`. Empty means last. Null means the order would not change. */
export function placed(ids: string[], moving: string, anchor: string, place: 'before' | 'after'): { feature: string; before: string; ids: string[] } | null {
	if (!ids.includes(moving)) return null;
	const rest = ids.filter((id) => id !== moving);
	let before: string;
	if (!anchor || anchor === moving) before = place === 'before' ? (rest[0] || '') : '';
	else if (place === 'before') before = anchor;
	else {
		const at = rest.indexOf(anchor);
		if (at < 0) return null;
		before = rest[at + 1] || '';
	}
	const next = [...rest];
	const index = before ? next.indexOf(before) : next.length;
	if (index < 0) return null;
	next.splice(index, 0, moving);
	if (next.length === ids.length && next.every((id, at) => id === ids[at])) return null;
	return { feature: moving, before, ids: next };
}

export function fastenedAlready(joints: Joint[], left: string, right: string): boolean {
	const seen = new Set([left]);
	const queue = [left];
	while (queue.length) {
		const id = queue.pop() as string;
		for (const joint of joints) {
			const other = joint.a === id ? joint.b : joint.b === id ? joint.a : '';
			if (!other || seen.has(other)) continue;
			if (other === right) return true;
			seen.add(other);
			queue.push(other);
		}
	}
	return false;
}

/** Moves the dragged row, and the rows nested under it, to the seat the pointer is holding. */
export function previewRows(rows: Row[], preview: { feature: string; before: string; ids: string[] } | null): Row[] {
	if (!preview?.feature) return rows;
	const start = rows.findIndex((row) => row.id === preview.feature);
	if (start < 0) return rows;
	const depth = rows[start].depth;
	let end = start + 1;
	while (end < rows.length && rows[end].depth > depth) end += 1;
	const block = rows.slice(start, end);
	const rest = [...rows.slice(0, start), ...rows.slice(end)];
	let at = rest.length;
	if (preview.before) {
		const index = rest.findIndex((row) => row.id === preview.before);
		if (index >= 0) at = index;
	} else {
		const tailId = preview.ids.filter((id) => id !== preview.feature).at(-1) || '';
		const tail = tailId ? rest.findIndex((row) => row.id === tailId) : -1;
		if (tail >= 0) {
			const nest = rest[tail].depth;
			let after = tail + 1;
			while (after < rest.length && rest[after].depth > nest) after += 1;
			at = after;
		}
	}
	rest.splice(at, 0, ...block);
	return rest;
}

/** The same tree a part shows, shifted under an inserted part. Ids are prefixed so they stay distinct. */
export function designRows(features: Feature[], bodies: Body[], folders: Folder[], collapsed?: Set<string>, prefix = '', depth = 0): Row[] {
	const tree = partTree({ features, bodies });
	const parentOf = tree.parent;
	const childOrder = tree.children;
	const rows: Row[] = [];
	const placed = new Set<string>();
	const placedBodies = new Set<string>();
	const idOf = (id: string) => prefix ? `${prefix}:${id}` : id;
	const emit = (feature: Feature, level: number) => {
		if (placed.has(feature.id)) return;
		placed.add(feature.id);
		const listed = childOrder.get(feature.id);
		const children = listed
			? listed.flatMap((id) => {
				const child = features.find((item) => item.id === id);
				return child ? [child] : [];
			})
			: features.filter((item) => parentOf.get(item.id) === feature.id);
		const items = feature.type === 'sketch' ? feature.items || [] : [];
		rows.push({
			kind: 'feature',
			id: idOf(feature.id),
			name: feature.name || feature.id,
			type: feature.type,
			depth: level,
			branch: children.length > 0 || items.length > 0,
			auto: parentOf.has(feature.id),
		});
		if (!children.length && !items.length) return;
		if (collapsed?.has(idOf(feature.id))) {
			for (const child of children) hideBranch(child, features, parentOf, placed);
			return;
		}
		if (items.length) emitItems(feature, level + 1);
		for (const child of children) emit(child, level + 1);
	};
	const emitItems = (sketch: Feature, level: number) => {
		const items = sketch.items || [];
		const nested = nestedItems(sketch);
		const walk = (item: SketchItem, itemLevel: number) => {
			const id = idOf(itemRef(sketch.id, item.id));
			const operands = isCombo(item)
				? [item.target, ...(item.tools || [])].map((part) => items.find((entry) => entry.id === part)).filter((entry): entry is SketchItem => !!entry)
				: [];
			rows.push({ kind: 'item', id, name: itemName(item), type: item.kind, depth: itemLevel, branch: operands.length > 0, auto: true, holds: itemConstraints(sketch, item.id).length || undefined });
			if (collapsed?.has(id)) return;
			for (const operand of operands) walk(operand, itemLevel + 1);
		};
		for (const item of items) if (!nested.has(item.id)) walk(item, level);
	};
	const emitBody = (body: Body, level: number) => {
		const members = body.features
			.map((id) => features.find((feature) => feature.id === id))
			.filter((feature): feature is Feature => !!feature && !parentOf.has(feature.id));
		rows.push({ kind: 'body', id: idOf(body.id), name: body.name || body.id, type: 'body', depth: level, branch: members.length > 0, auto: false, colour: body.colour });
		if (collapsed?.has(idOf(body.id))) {
			for (const feature of members) hideBranch(feature, features, parentOf, placed);
			return;
		}
		for (const feature of members) emit(feature, level + 1);
	};
	for (const folder of folders) {
		const grouped = bodies.filter((body) => bodyFolder(body, features) === folder.id);
		rows.push({ kind: 'folder', id: idOf(folder.id), name: folder.name, type: 'folder', depth, branch: true, auto: false });
		for (const body of grouped) placedBodies.add(body.id);
		if (collapsed?.has(idOf(folder.id))) continue;
		for (const body of grouped) emitBody(body, depth + 1);
	}
	for (const body of bodies) {
		if (placedBodies.has(body.id)) continue;
		emitBody(body, depth);
	}
	for (const feature of features) {
		if (placed.has(feature.id) || bodies.some((body) => body.features.includes(feature.id))) continue;
		emit(feature, depth);
	}
	return rows;
}

export function browserRows(features: Feature[], bodies: Body[], folders: Folder[], collapsed?: Set<string>, instances: Instance[] = [], sources: Record<string, number> = {}, joints: Joint[] = [], ties: SolidConstraint[] = []): Row[] {
	const tree = partTree({ features, bodies });
	const parentOf = tree.parent;
	const childOrder = tree.children;
	const rows: Row[] = [];
	const placed = new Set<string>();
	const placedBodies = new Set<string>();
	for (const instance of instances) {
		const partFeatures = instance.features || [];
		const partBodies = instance.bodies || [];
		const stale = Number(sources[instance.source] || 0) > instance.version;
		const nested = designRows(partFeatures, partBodies, instance.folders || [], collapsed, instance.id, 1);
		rows.push({ kind: 'instance', id: instance.id, name: instance.name || instance.id, type: 'instance', depth: 0, branch: nested.length > 0 || partBodies.length > 0, auto: false, stale, colour: instance.colour });
		if (collapsed?.has(instance.id)) continue;
		if (partFeatures.length) {
			rows.push(...nested);
			continue;
		}
		for (const body of partBodies) {
			const featureIds = body.features || [];
			const bodyId = `${instance.id}:${body.id}`;
			rows.push({
				kind: 'member',
				id: bodyId,
				name: body.name || (featureIds.length === 1 ? featureIds[0] : body.id),
				colour: body.colour,
				type: 'body',
				depth: 1,
				branch: featureIds.length > 1,
				auto: true,
			});
			if (featureIds.length <= 1 || collapsed?.has(bodyId)) continue;
			for (const featureId of featureIds) {
				rows.push({ kind: 'member', id: `${instance.id}:${featureId}`, name: featureId, type: 'feature', depth: 2, auto: true });
			}
		}
	}
	for (const joint of joints) {
		const left = instances.find((item) => item.id === joint.a);
		const right = instances.find((item) => item.id === joint.b);
		rows.push({ kind: 'joint', id: joint.id, name: `${left?.name || joint.a} · ${right?.name || joint.b}`, type: 'joint', depth: 0, auto: false });
	}
	const emit = (feature: Feature, depth: number) => {
		if (placed.has(feature.id)) return;
		placed.add(feature.id);
		const listed = childOrder.get(feature.id);
		const children = listed
			? listed.flatMap((id) => {
				const child = features.find((item) => item.id === id);
				return child ? [child] : [];
			})
			: features.filter((item) => parentOf.get(item.id) === feature.id);
		const items = feature.type === 'sketch' ? feature.items || [] : [];
		const heldTies = ties.filter((tie) => tie.a === feature.id || tie.b === feature.id);
		rows.push({
			kind: 'feature',
			id: feature.id,
			name: feature.name || feature.id,
			type: feature.type,
			depth,
			branch: children.length > 0 || items.length > 0,
			auto: parentOf.has(feature.id),
			holds: heldTies.length || undefined,
		});
		if (!children.length && !items.length) return;
		if (collapsed?.has(feature.id)) {
			for (const child of children) hideBranch(child, features, parentOf, placed);
			return;
		}
		if (items.length) emitItems(feature, depth + 1);
		for (const child of children) emit(child, depth + 1);
	};
	const emitItems = (sketch: Feature, depth: number) => {
		const items = sketch.items || [];
		const nested = nestedItems(sketch);
		const walk = (item: SketchItem, level: number) => {
			const id = itemRef(sketch.id, item.id);
			const operands = isCombo(item)
				? [item.target, ...(item.tools || [])].map((part) => items.find((entry) => entry.id === part)).filter((entry): entry is SketchItem => !!entry)
				: [];
			rows.push({ kind: 'item', id, name: itemName(item), type: item.kind, depth: level, branch: operands.length > 0, auto: true, holds: itemConstraints(sketch, item.id).length || undefined });
			if (collapsed?.has(id)) return;
			for (const operand of operands) walk(operand, level + 1);
		};
		for (const item of items) if (!nested.has(item.id)) walk(item, depth);
	};
	const emitBody = (body: Body, depth: number) => {
		const members = body.features
			.map((id) => features.find((feature) => feature.id === id))
			.filter((feature): feature is Feature => !!feature && !parentOf.has(feature.id));
		rows.push({ kind: 'body', id: body.id, name: body.name || body.id, type: 'body', depth, branch: members.length > 0, auto: false, colour: body.colour });
		if (collapsed?.has(body.id)) {
			for (const feature of members) hideBranch(feature, features, parentOf, placed);
			return;
		}
		for (const feature of members) emit(feature, depth + 1);
	};
	for (const folder of folders) {
		const grouped = bodies.filter((body) => bodyFolder(body, features) === folder.id);
		rows.push({ kind: 'folder', id: folder.id, name: folder.name, type: 'folder', depth: 0, branch: true, auto: false });
		for (const body of grouped) placedBodies.add(body.id);
		if (collapsed?.has(folder.id)) continue;
		for (const body of grouped) emitBody(body, 1);
	}
	for (const body of bodies) {
		if (placedBodies.has(body.id)) continue;
		emitBody(body, 0);
	}
	for (const feature of features) {
		if (placed.has(feature.id) || bodies.some((body) => body.features.includes(feature.id))) continue;
		emit(feature, 0);
	}
	return rows;
}

export function hideBranch(feature: Feature, features: Feature[], parentOf: Map<string, string>, placed: Set<string>) {
	placed.add(feature.id);
	for (const nested of features) if (parentOf.get(nested.id) === feature.id) hideBranch(nested, features, parentOf, placed);
}

export function eyeGlyph(mode: 'shown' | 'hidden' | 'locked') {
	if (mode === 'locked') return svg`<svg viewBox="0 0 16 16"><path d="M1.5 8 Q8 3.5 14.5 8 Q8 12.5 1.5 8 M3 3 L13 13" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	return svg`<svg viewBox="0 0 16 16"><path d="M1.5 8 Q8 3.5 14.5 8 Q8 12.5 1.5 8" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="8" r="2" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
}

export function glyph(type: string) {
	if (type === 'folder') return svg`<svg viewBox="0 0 16 16"><path d="M1.5 4.5 H6 L7.2 6 H14.5 V12.5 H1.5 Z" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'body') return svg`<svg viewBox="0 0 16 16"><path d="M3 4.5 H13 V12.5 H3 Z" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'instance') return svg`<svg viewBox="0 0 24 24"><path d="M12 4.5 19.5 8.5v7L12 19.5 4.5 15.5v-7z M12 12.5 19.5 8.5 M12 12.5 4.5 8.5 M12 12.5v7" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
	if (type === 'joint') return svg`<svg viewBox="0 0 16 16"><path d="M2 5.5 H6 V10.5 H2 Z M10 5.5 H14 V10.5 H10 Z M6 8 H10" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'constraint') return svg`<svg viewBox="0 0 16 16"><path d="M3 8 H13 M8 3 V13" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><circle cx="8" cy="8" r="2.2" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'merge') return svg`<svg viewBox="0 0 16 16"><path d="M2 3 H9 V6 H14 V13 H7 V10 H2 Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>`;
	if (type === 'diff' || type === 'intersect') return svg`<svg viewBox="0 0 16 16"><path d="M2 3 H9 V10 H2 Z M7 6 H14 V13 H7 Z" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'sphere') return svg`<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.2" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M3 8 H13 M8 3 C6 5 6 11 8 13 C10 11 10 5 8 3" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'cylinder' || type === 'tube' || type === 'cone') return svg`<svg viewBox="0 0 16 16"><ellipse cx="8" cy="4" rx="4.5" ry="1.8" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M3.5 4 V12 C3.5 13 6 14 8 14 C10 14 12.5 13 12.5 12 V4" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'torus') return svg`<svg viewBox="0 0 16 16"><ellipse cx="8" cy="8" rx="5.5" ry="2.4" fill="none" stroke="currentColor" stroke-width="1.2"/><ellipse cx="8" cy="8" rx="2.2" ry="1" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'sketch') return svg`<svg viewBox="0 0 16 16"><path d="M3 12 L6 11 L12 5 L10 3 L4 9 Z M10 3 L12 5" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'circle' || type === 'hole' || type === 'cut') return svg`<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'line') return svg`<svg viewBox="0 0 16 16"><path d="M3 13 L13 3" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`;
	if (type === 'curve') return svg`<svg viewBox="0 0 16 16"><path d="M3 12c1.6 0 2.2-6 5-6s3.2 6 5 6" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><circle cx="8" cy="6" r="1" fill="currentColor"/></svg>`;
	if (type === 'arc') return svg`<svg viewBox="0 0 16 16"><path d="M3 12 A6.5 6.5 0 0 1 13 6" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`;
	if (type === 'rectangle') return svg`<svg viewBox="0 0 16 16"><path d="M2.5 4.5 H13.5 V11.5 H2.5 Z" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'polygon') return svg`<svg viewBox="0 0 16 16"><path d="M8 2.5 L13 5.25 V10.75 L8 13.5 L3 10.75 V5.25 Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>`;
	if (type === 'text') return svg`<svg viewBox="0 0 16 16"><path d="M3 3.5 H13 M8 3.5 V13" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`;
	if (type === 'prism') return svg`<svg viewBox="0 0 16 16"><path d="M5.5 2.5h5L13 4.5l-2.5 2h-5L3 4.5z M3 4.5v7l2.5 2h5l2.5-2v-7 M5.5 6.5v7 M10.5 6.5v7" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>`;
	if (type === 'pyramid') return svg`<svg viewBox="0 0 16 16"><path d="M8 2 13.5 12.5 8 14.5 2.5 12.5z M8 2v12.5 M2.5 12.5h11" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>`;
	if (type === 'thread') return svg`<svg viewBox="0 0 16 16"><path d="M5.5 2h5M5.5 14h5M5.5 2v12M10.5 2v12M5.5 4.2l5 2.1M5.5 7.6l5 2.1M5.5 11l5 2.1" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
	if (type === 'fillet') return svg`<svg viewBox="0 0 16 16"><path d="M3 13 V6 Q3 3 6 3 H13" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`;
	if (type === 'chamfer') return svg`<svg viewBox="0 0 16 16"><path d="M3 13 V7 L7 3 H13" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
	if (type === 'shell') return svg`<svg viewBox="0 0 16 16"><path d="M3 6 H13 V13 H3 Z M5 6 V8 H11 V6" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	if (type === 'slice') return svg`<svg viewBox="0 0 16 16"><path d="M8 8 V2.6 M8 8 H13.4 M8 2.6 A5.4 5.4 0 1 0 13.4 8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>`;
	if (type === 'sheet') return svg`<svg viewBox="0 0 16 16"><path d="M2 11 H8 L13 5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
	if (type === 'import') return svg`<svg viewBox="0 0 16 16"><path d="M3 3.5 H10 L13 6.5 V13 H3 Z M10 3.5 V6.5 H13" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
	return svg`<svg viewBox="0 0 16 16"><path d="M8 2 L14 5.5 V11 L8 14.5 L2 11 V5.5 Z M8 8.2 L14 5.5 M8 8.2 L2 5.5 M8 8.2 V14.5" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
}
