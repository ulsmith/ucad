import { html } from 'lit-html';
import { type ExportKind } from '@/service/files';
import { unpackMeshes } from '@/kernel/meshPack';
import { followTrims, isGroupFeature, moveGroup, settledPose } from '@/kernel/compoundMove';
import { roundMeasure } from '@/kernel/measure';
import { partTree } from '@/kernel/partTree';
import { featureParents, groupGhost } from '@/library/localShape';
import { applyPoint, composePlacements, placementMatrix } from '@/kernel/placementMath';
import { arcPath } from '@/kernel/arcBend';
import { curveSamples } from '@/kernel/curve';
import { closedItem } from '@/library/sketchItems';
import { Body, CadDocument, ConfigurationRow, Feature } from '@/types/document';
import { namedSketchFrame } from '@/kernel/sketchPose';
import { toolbarItemIds, toolbarLabels } from '@/library/toolCatalog';

export type PartialJob = { key: string; bodyId: string; hidden: string[]; recipe: { steps: Record<string, unknown>[] } | null };
export type PartialMesh = { key: string; bodyId: string; mesh?: Body['mesh']; failed?: boolean };

export function instanceGhost(instance: { bodies?: { placement?: { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number }; mesh?: { positions?: ArrayLike<number>; indices?: ArrayLike<number> } }[] }) {
	const positions: number[] = [];
	const indices: number[] = [];
	for (const body of instance.bodies || []) {
		const source = body.mesh?.positions;
		const faces = body.mesh?.indices;
		if (!source?.length || !faces?.length) continue;
		const base = positions.length / 3;
		for (let cursor = 0; cursor < source.length; cursor += 3) {
			const point = applyPoint(body.placement, [Number(source[cursor]) || 0, Number(source[cursor + 1]) || 0, Number(source[cursor + 2]) || 0]);
			positions.push(point[0], point[1], point[2]);
		}
		for (let cursor = 0; cursor < faces.length; cursor += 1) indices.push(Number(faces[cursor]) + base);
	}
	if (!indices.length) return null;
	return { positions, indices };
}

export function nextJointId(joints?: { id: string }[]): string {
	let highest = 0;
	for (const joint of joints || []) {
		const match = /^joint-(\d+)$/.exec(joint.id);
		if (match) highest = Math.max(highest, Number(match[1]));
	}
	return `joint-${highest + 1}`;
}

export function sketchRole(feature: Feature | undefined): 'closed' | 'open' | 'empty' {
	if (!feature || feature.type !== 'sketch') return 'empty';
	const items = feature.items || [];
	if (items.some((item) => closedItem(item))) return 'closed';
	if (feature.profiles?.some((profile) => profile.role === 'outer' && profile.entities.length >= 3)) return 'closed';
	const openKind = (kind: string) => kind === 'line' || kind === 'arc' || kind === 'curve';
	if (items.some((item) => openKind(item.kind)) || (feature.entities || []).some((entity) => openKind(entity.type))) return 'open';
	return 'empty';
}

/** Puts a packed mesh payload back onto the part, its bodies, and its inserted parts. */
export function attachMeshes(document: CadDocument, packed: ReturnType<typeof unpackMeshes>): CadDocument {
	const byId = new Map(packed.map((item) => [item.id, item]));
	const part = byId.get('__part__');

	if (part?.mesh) document.mesh = part.mesh;

	document.bodies = (document.bodies || []).map((body) => {
		const incoming = byId.get(body.id);

		if (!incoming?.mesh) return body;

		return { ...body, mesh: incoming.mesh };
	});
	document.instances = (document.instances || []).map((instance) => ({
		...instance,
		bodies: (instance.bodies || []).map((body) => {
			const incoming = byId.get(`${instance.id}:${body.id}`);

			if (!incoming?.mesh) return body;

			return { ...body, mesh: incoming.mesh };
		}),
	}));
	return document;
}

export type LiveSeat = { id: string; name: string; colour: string; cursor: { x: number; y: number; z: number } | null };

export function exportSpec(kind: string): ExportKind {
	if (kind === 'stl') return { description: 'STL', mime: 'model/stl', extension: '.stl' };
	if (kind === 'step') return { description: 'STEP', mime: 'model/step', extension: '.step' };
	return { description: 'Text', mime: 'text/plain', extension: '.txt' };
}

export const featureParameterFields = ['distance', 'radius', 'width', 'depth', 'height', 'inner', 'sides', 'pitch', 'x', 'y', 'z', 'rx', 'ry', 'rz', 'thickness', 'spacing', 'wall'] as const;
export const featureReferenceFields = ['edge', 'face', 'until', 'sketch', 'guide', 'profile', 'feature', 'target', 'tool', 'folder'] as const;

export function prefixToken(instanceId: string, value?: string): string | undefined {
	if (!value) return value;
	const prefix = `${instanceId}:`;
	return value.startsWith(prefix) ? value : `${prefix}${value}`;
}

/** A copy of one inserted feature whose ids match the solids drawn in the assembly. */
export function prefixFeature(feature: Feature, instanceId: string): Feature {
	const next: Feature = { ...feature, id: prefixToken(instanceId, feature.id) || feature.id };
	for (const key of featureParameterFields) {
		const value = next[key];
		if (typeof value === 'string') next[key] = prefixToken(instanceId, value);
	}
	for (const key of featureReferenceFields) {
		const value = next[key];
		if (typeof value === 'string') next[key] = prefixToken(instanceId, value);
	}
	if (next.tools) next.tools = next.tools.map((id) => prefixToken(instanceId, id) || id);
	if (next.sketches) next.sketches = next.sketches.map((id) => prefixToken(instanceId, id) || id);
	if (next.edges) next.edges = next.edges.map((edge) => ({ ...edge, amount: prefixToken(instanceId, edge.amount) || edge.amount }));
	if (next.bends) next.bends = next.bends.map((bend) => ({
		...bend,
		at: prefixToken(instanceId, bend.at) || bend.at,
		angle: prefixToken(instanceId, bend.angle) || bend.angle,
		radius: prefixToken(instanceId, bend.radius) || bend.radius,
	}));
	return next;
}

export function prefixMesh(mesh: Body['mesh'], instanceId: string): Body['mesh'] {
	if (!mesh) return mesh;
	const mark = (id: string) => !id || id.startsWith(`${instanceId}:`) ? id : `${instanceId}:${id}`;
	return {
		...mesh,
		groups: mesh.groups?.map((group) => ({ ...group, id: mark(String(group.id || '')) })),
		parts: mesh.parts?.map((part) => ({ ...part, id: mark(String(part.id || '')) })),
	};
}

export function nextPartLabel(assembly: CadDocument): string {
	const names = new Set((assembly.instances || []).map((item) => (item.name || '').trim().toLowerCase()));
	const taken = (label: string) => names.has(label.toLowerCase()) || names.has(`${assembly.name} - ${label}`.trim().toLowerCase());
	if (!taken('Part')) return 'Part';
	let number = 2;
	while (taken(`Part ${number}`)) number += 1;
	return `Part ${number}`;
}

export function bodyHolding(features: Feature[], bodies: Body[], id: string): Body | undefined {
	const direct = bodies.find((item) => item.id === id || (item.features || []).includes(id));
	if (direct) return direct;
	const parents = featureParents(features, bodies);
	const seen = new Set<string>();
	let cursor = id;
	while (cursor && !seen.has(cursor)) {
		seen.add(cursor);
		const owner = bodies.find((item) => (item.features || []).includes(cursor));
		if (owner) return owner;
		cursor = parents.get(cursor) || '';
	}
	return undefined;
}

export function coveredFeatureIds(features: Feature[], bodies: Body[], id: string): string[] {
	const tree = partTree({ features, bodies });
	const out: string[] = [];
	const walk = (node: string) => {
		if (!node || out.includes(node)) return;
		out.push(node);
		for (const child of tree.children.get(node) || []) walk(child);
	};
	walk(id);
	return out;
}

export function featureMesh(mesh: NonNullable<Body['mesh']>, ids: string[]) {
	return groupGhost(mesh, ids, {});
}

export function placeMesh(mesh: { positions: ArrayLike<number>; indices: ArrayLike<number> }, placement: { x: number; y: number; z: number; rx: number; ry: number; rz: number }) {
	const matrix = placementMatrix(placement);
	const positions = Array.from(mesh.positions);
	for (let index = 0; index < positions.length; index += 3) {
		const x = positions[index];
		const y = positions[index + 1];
		const z = positions[index + 2];
		positions[index] = matrix[0] * x + matrix[1] * y + matrix[2] * z + matrix[3];
		positions[index + 1] = matrix[4] * x + matrix[5] * y + matrix[6] * z + matrix[7];
		positions[index + 2] = matrix[8] * x + matrix[9] * y + matrix[10] * z + matrix[11];
	}
	return { positions, indices: Array.from(mesh.indices) };
}

export function joinPlaced(bodies: Body[], placement: { x: number; y: number; z: number; rx: number; ry: number; rz: number }) {
	const positions: number[] = [];
	const indices: number[] = [];
	for (const body of bodies) {
		if (!body.mesh?.indices?.length) continue;
		const placed = placeMesh(body.mesh, composePlacements(placement, body.placement));
		const offset = positions.length / 3;
		for (const value of placed.positions) positions.push(value);
		for (const index of placed.indices) indices.push(index + offset);
	}
	return indices.length ? { positions, indices } : null;
}

export function meshToStl(name: string, mesh: { positions: number[]; indices: number[] }): string {
	const solid = name.replace(/[^A-Za-z0-9_-]/g, '') || 'part';
	const lines = [`solid ${solid}`];
	const { positions, indices } = mesh;
	for (let index = 0; index < indices.length; index += 3) {
		const a = indices[index] * 3;
		const b = indices[index + 1] * 3;
		const c = indices[index + 2] * 3;
		const ux = positions[b] - positions[a];
		const uy = positions[b + 1] - positions[a + 1];
		const uz = positions[b + 2] - positions[a + 2];
		const vx = positions[c] - positions[a];
		const vy = positions[c + 1] - positions[a + 1];
		const vz = positions[c + 2] - positions[a + 2];
		let nx = uy * vz - uz * vy;
		let ny = uz * vx - ux * vz;
		let nz = ux * vy - uy * vx;
		const length = Math.hypot(nx, ny, nz) || 1;
		nx /= length;
		ny /= length;
		nz /= length;
		lines.push(`  facet normal ${nx} ${ny} ${nz}`);
		lines.push('    outer loop');
		lines.push(`      vertex ${positions[a]} ${positions[a + 1]} ${positions[a + 2]}`);
		lines.push(`      vertex ${positions[b]} ${positions[b + 1]} ${positions[b + 2]}`);
		lines.push(`      vertex ${positions[c]} ${positions[c + 1]} ${positions[c + 2]}`);
		lines.push('    endloop');
		lines.push('  endfacet');
	}
	lines.push(`endsolid ${solid}`);
	return lines.join('\n');
}

/**
 * A full reply carries every body, so a body or feature it lacks was deleted.
 * A partial reply (parameter, sketch, or placement edits) only carries the bodies that changed.
 */
export function adoptEdit(local: CadDocument, remote: CadDocument, full = false): CadDocument {
	const remoteBodies = remote.bodies || [];
	const localById = new Map((local.bodies || []).map((body) => [body.id, body]));
	const withMesh = (incoming: Body) => {
		const previous = localById.get(incoming.id);
		if (incoming.mesh?.indices?.length || !previous?.mesh?.indices?.length) return incoming;
		if (full && incoming.hash && previous.hash && incoming.hash !== previous.hash) return incoming;
		return { ...incoming, mesh: previous.mesh, hash: incoming.hash || previous.hash };
	};
	if (full) {
		return withoutOmitted(remote, {
			...local,
			...remote,
			parameters: remote.parameters || local.parameters,
			features: remote.features || [],
			bodies: remoteBodies.map(withMesh),
			instances: keepInstances(local, remote),
			mesh: remote.mesh?.indices?.length ? remote.mesh : (local.mesh?.indices?.length ? local.mesh : remote.mesh || { positions: [], indices: [], groups: [] }),
		});
	}
	const remoteById = new Map(remoteBodies.map((body) => [body.id, body]));
	const liveFeatures = new Set((remote.features || local.features || []).map((feature) => feature.id));
	const seen = new Set<string>();
	const bodies: Body[] = [];
	for (const previous of local.bodies || []) {
		seen.add(previous.id);
		const incoming = remoteById.get(previous.id);
		if (incoming) bodies.push(withMesh(incoming));
		else if (!previous.features.length || previous.features.some((id) => liveFeatures.has(id))) bodies.push(previous);
	}
	for (const incoming of remoteBodies) {
		if (!seen.has(incoming.id)) bodies.push(incoming);
	}
	return withoutOmitted(remote, {
		...local,
		...remote,
		parameters: remote.parameters || local.parameters,
		features: remote.features || local.features,
		bodies,
		instances: keepInstances(local, remote),
		mesh: remote.mesh?.indices?.length ? remote.mesh : local.mesh,
	});
}

/** A reply can list an inserted part with an empty mesh. Keep the triangles already on screen. */
export function keepInstances(local: CadDocument, remote: CadDocument) {
	if (!remote.instances) return local.instances;
	const previousById = new Map((local.instances || []).map((instance) => [instance.id, instance]));
	return remote.instances.map((incoming) => {
		const previous = previousById.get(incoming.id);
		const previousBodies = new Map((previous?.bodies || []).map((body) => [body.id, body]));
		return {
			...incoming,
			bodies: (incoming.bodies || []).map((body) => {
				if (body.mesh?.indices?.length) return body;
				const kept = previousBodies.get(body.id);
				return kept?.mesh?.indices?.length ? { ...body, mesh: kept.mesh } : body;
			}),
		};
	});
}

/** A cleared rollback or the last solid constraint is deleted, so the response leaves the key out. Spreading the local document would keep the old mark. */
export function withoutOmitted(remote: CadDocument, merged: CadDocument): CadDocument {
	const next = { ...merged };
	if (remote.rollback === undefined) delete next.rollback;
	if (remote.constraints === undefined) delete next.constraints;
	return next;
}

export function named<T extends { name?: string }>(item: T, name: string): T {
	const next = { ...item };
	if (name) next.name = name;
	else delete next.name;
	return next;
}

export function namedFolder(feature: Feature, folder: string): Feature {
	const next = { ...feature };
	if (folder) next.folder = folder;
	else delete next.folder;
	return next;
}

export function configurationRows(document: CadDocument): ConfigurationRow[] {
	return (document.configurations?.rows || []).map((row) => ({ id: row.id, name: row.name, values: { ...row.values } }));
}

export function nextConfigurationId(rows: ConfigurationRow[]): string {
	let number = rows.length + 1;
	while (rows.some((row) => row.id === `config-${number}`)) number += 1;
	return `config-${number}`;
}

export function posedDocument(document: CadDocument, featureId: string, x: number, y: number, z: number, spin: { rx?: number; ry?: number; rz?: number }, pivot?: { x: number; y: number; z: number } | null): CadDocument {
	const feature = document.features.find((item) => item.id === featureId);
	if (feature && isGroupFeature(feature)) return moveGroup(document, featureId, { x, y, z, rx: spin.rx, ry: spin.ry, rz: spin.rz }, pivot);
	const read = (axis: 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz') => Number(document.parameters[`${featureId}.${axis}`]) || 0;
	const current = { x: read('x'), y: read('y'), z: read('z'), rx: read('rx'), ry: read('ry'), rz: read('rz') };
	const pose = settledPose(current, {
		x,
		y,
		z,
		rx: Number.isFinite(spin.rx) ? spin.rx : current.rx,
		ry: Number.isFinite(spin.ry) ? spin.ry : current.ry,
		rz: Number.isFinite(spin.rz) ? spin.rz : current.rz,
	}, pivot);
	const turned = (['rx', 'ry', 'rz'] as const).filter((axis) => Number.isFinite(spin[axis]));
	const features = document.features.map((item) => {
		if (item.id === featureId) return {
			...item,
			x: `${item.id}.x`,
			y: `${item.id}.y`,
			z: `${item.id}.z`,
			...Object.fromEntries(turned.map((axis) => [axis, `${item.id}.${axis}`])),
		};
		if ((item.type === 'fillet' || item.type === 'chamfer') && item.edges) return { ...item, edges: item.edges.map((edge) => ({ ...edge, at: [...edge.at] as [number, number, number], along: [...edge.along] as [number, number, number] })) };
		return item;
	});
	followTrims(features, [featureId], {
		x: pose.x - current.x,
		y: pose.y - current.y,
		z: pose.z - current.z,
		rx: pose.rx - current.rx,
		ry: pose.ry - current.ry,
		rz: pose.rz - current.rz,
	}, pivot, current);
	const parameters = {
		...document.parameters,
		[`${featureId}.x`]: roundMeasure(pose.x),
		[`${featureId}.y`]: roundMeasure(pose.y),
		[`${featureId}.z`]: roundMeasure(pose.z),
		...Object.fromEntries(turned.map((axis) => [`${featureId}.${axis}`, roundMeasure(pose[axis])])),
	};
	return { ...document, features, parameters };
}

/** Read a .cad.json body. An empty or broken file is not a part. */
export function cadFileJson(text: string): { name?: string; document?: { name?: string } } {
	try {
		return JSON.parse(text);
	} catch {
		throw new Error('That file is not a Cad part.');
	}
}

export function openTabsKey(userId: string) {
	return `cad-open-tabs:${userId || 'guest'}`;
}

export function readOpenTabs(userId: string): { tabs: { id: string; name: string }[]; active: string } | null {
	try {
		const raw = localStorage.getItem(openTabsKey(userId));
		if (raw == null) return null;
		const parsed = JSON.parse(raw);
		if (!parsed || !Array.isArray(parsed.tabs)) return { tabs: [], active: '' };
		const tabs = parsed.tabs
			.filter((tab: { id?: unknown; name?: unknown }) => tab && typeof tab.id === 'string' && tab.id)
			.map((tab: { id: string; name?: unknown }) => ({ id: tab.id, name: typeof tab.name === 'string' && tab.name ? tab.name : 'Part' }));
		const active = typeof parsed.active === 'string' && tabs.some((tab: { id: string }) => tab.id === parsed.active) ? parsed.active : '';
		return { tabs, active };
	} catch {
		return { tabs: [], active: '' };
	}
}

export function writeOpenTabs(userId: string, tabs: { id: string; name: string }[], active: string) {
	try {
		localStorage.setItem(openTabsKey(userId), JSON.stringify({ tabs, active }));
	} catch {
		// A private window can refuse storage. The parts stay open for this visit.
	}
}

/** True until this browser has been asked to keep the welcome hidden. */
export function welcomeShown(): boolean {
	try {
		return localStorage.getItem('cad-welcome') !== 'off';
	} catch {
		return true;
	}
}

export function readRecent(): { id: string; name: string }[] {
	try {
		const parsed = JSON.parse(localStorage.getItem('cad-recent') || '[]');
		if (!Array.isArray(parsed)) return [];
		return parsed.filter((item) => item && typeof item.id === 'string' && typeof item.name === 'string').slice(0, 10);
	} catch {
		return [];
	}
}

export function rememberRecent(id: string, name: string): { id: string; name: string }[] {
	const next = [{ id, name }, ...readRecent().filter((item) => item.id !== id)].slice(0, 10);
	localStorage.setItem('cad-recent', JSON.stringify(next));
	return next;
}

export function forgetRecent(id: string): { id: string; name: string }[] {
	const next = readRecent().filter((item) => item.id !== id);
	localStorage.setItem('cad-recent', JSON.stringify(next));
	return next;
}

export const partialOps = ['set', 'sketch', 'pull', 'place'];

export const dockItems = ['parts', 'orientation', 'properties', 'section', 'help'];
export const dockBase = { left: 240, right: 280 };
export const viewFloor = 560;

export type Layout = { left: string[]; right: string[]; hidden: string[]; leftWidth: number; rightWidth: number; heights: Record<string, number>; float: boolean; glass: number; blur: number; fade: number; bar: 'top' | 'left' | 'right' | 'bottom' };

export function dockWidth(width: number, side: 'left' | 'right'): number {
	const base = dockBase[side];
	return Math.round(Math.min(Math.max(width, base), base * 2));
}

export const PANEL_MIN = 64;
export const PANEL_MAX = 4000;

export function flexPanel(id: string): boolean {
	return id === 'parts' || id === 'properties' || id === 'help';
}

export function clampPanelHeight(height: number): number {
	if (!Number.isFinite(height)) return PANEL_MIN;
	return Math.round(Math.min(Math.max(height, PANEL_MIN), PANEL_MAX));
}

export function readPanelHeights(saved: unknown): Record<string, number> {
	const heights: Record<string, number> = {};
	if (!saved || typeof saved !== 'object') return heights;
	for (const id of dockItems) {
		const value = Number((saved as Record<string, unknown>)[id]);
		if (!Number.isFinite(value) || value <= 0) continue;
		heights[id] = clampPanelHeight(value);
	}
	return heights;
}

/** Parts, properties, and help use leftover space until a height is set. The bottom one keeps filling the column. */
export function panelFills(id: string, visible: string[], heights: Record<string, number>): boolean {
	if (!flexPanel(id)) return false;
	if (!Number(heights[id])) return true;
	return visible[visible.length - 1] === id;
}

export function openPanelLimit(dock: HTMLElement, panel: HTMLElement, visible: string[], heights: Record<string, number>): number {
	const panels = [...dock.querySelectorAll(':scope > .panel')] as HTMLElement[];
	let reserved = dock.querySelectorAll(':scope > .splitter').length;
	for (const item of panels) {
		if (item === panel) continue;
		const itemId = item.dataset.panel || '';
		reserved += panelFills(itemId, visible, heights) ? PANEL_MIN : item.offsetHeight;
	}
	return Math.max(PANEL_MIN, Math.floor(dock.clientHeight - reserved));
}

export function paintPanel(panel: HTMLElement, height: number) {
	panel.classList.add('set');
	panel.style.setProperty('--panel-height', `${Math.round(height)}px`);
}

export function handleCursor(handle: HTMLElement): string {
	return handle.classList.contains('splitter') ? 'row-resize' : 'col-resize';
}

export function readLayout(): Layout {
	const fallback: Layout = { left: ['parts'], right: ['orientation', 'properties', 'section', 'help'], hidden: ['section', 'help'], leftWidth: dockBase.left, rightWidth: dockBase.right, heights: {}, float: true, glass: 80, blur: 14, fade: 42, bar: 'top' };
	try {
		const saved = JSON.parse(localStorage.getItem('cad-layout') || 'null');
		if (!saved || !Array.isArray(saved.left) || !Array.isArray(saved.right)) return fallback;
		const left = saved.left.filter((id: unknown) => typeof id === 'string' && dockItems.includes(id));
		const right = saved.right.filter((id: unknown) => typeof id === 'string' && dockItems.includes(id) && !left.includes(id));
		const hidden = Array.isArray(saved.hidden) ? saved.hidden.filter((id: unknown) => typeof id === 'string' && ['left', 'right', 'messages', ...dockItems].includes(id)) : [];
		const placed = new Set([...left, ...right]);
		for (const id of dockItems) {
			if (placed.has(id)) continue;
			if (id === 'parts') left.push(id);
			else if (id === 'orientation') right.unshift(id);
			else right.push(id);
			if (id === 'section' || id === 'help') hidden.push(id);
		}
		return {
			left,
			right,
			hidden,
			leftWidth: dockWidth(Number(saved.leftWidth) || fallback.leftWidth, 'left'),
			rightWidth: dockWidth(Number(saved.rightWidth) || fallback.rightWidth, 'right'),
			heights: readPanelHeights(saved.heights),
			float: saved.float !== false,
			glass: Number.isFinite(Number(saved.glass)) ? Math.round(Math.min(100, Math.max(40, Number(saved.glass)))) : 80,
			blur: Number.isFinite(Number(saved.blur)) ? Math.round(Math.min(24, Math.max(0, Number(saved.blur)))) : 14,
			fade: saved.fade === false ? 100 : saved.fade === true || saved.fade == null ? 42 : Number.isFinite(Number(saved.fade)) ? Math.round(Math.min(100, Math.max(40, Number(saved.fade)))) : 42,
			bar: saved.bar === 'left' || saved.bar === 'right' || saved.bar === 'bottom' ? saved.bar : 'top',
		};
	} catch {
		return fallback;
	}
}

export function writeLayout(layout: Layout) {
	localStorage.setItem('cad-layout', JSON.stringify(layout));
}

export const toolbarIds = new Set(toolbarItemIds());

export type ToolbarPrefs = { order: string[]; usage: Record<string, number>; frequent: boolean };

/** Puts a group the saved order has not seen yet where it sits in the default order. */
export function tidyToolOrder(order: unknown): string[] {
	const labels = toolbarLabels();
	const given = Array.isArray(order) ? order.filter((label) => typeof label === 'string' && labels.includes(label)) : [];
	labels.forEach((label, index) => {

		if (given.includes(label)) return;

		const earlier = labels.slice(0, index).reverse().find((item) => given.includes(item));
		const at = earlier ? given.indexOf(earlier) + 1 : 0;
		given.splice(at, 0, label);
	});
	return given;
}

export function readToolbar(): ToolbarPrefs {
	const fallback: ToolbarPrefs = { order: toolbarLabels(), usage: {}, frequent: false };
	try {
		const saved = JSON.parse(localStorage.getItem('cad-toolbar') || 'null');
		if (!saved || typeof saved !== 'object') return fallback;
		const usage: Record<string, number> = {};
		if (saved.usage && typeof saved.usage === 'object') {
			Object.entries(saved.usage).forEach(([id, count]) => {
				if (toolbarIds.has(id) && typeof count === 'number' && count > 0) usage[id] = Math.round(count);
			});
		}
		const frequent = !!saved.frequent;
		let order = tidyToolOrder(saved.order);
		if (saved.layout !== 1) {
			order = settledOrder(order);
			writeToolbar({ order, usage, frequent });
		}
		if (order.join() === 'Sketch,Constraints,Solids,Modify,Compound,Tools') {
			order = toolbarLabels();
			writeToolbar({ order, usage, frequent });
		}
		return { order, usage, frequent };
	} catch {
		return fallback;
	}
}

/** The default order, when the saved one is that order with a newer group left on the end. */
export function settledOrder(order: string[]): string[] {
	const labels = toolbarLabels();
	const last = order[order.length - 1];
	const rest = order.slice(0, -1).join();
	const without = labels.filter((label) => label !== last).join();

	if (rest !== without) return order;

	return labels;
}

export function writeToolbar(prefs: ToolbarPrefs) {
	localStorage.setItem('cad-toolbar', JSON.stringify({ order: tidyToolOrder(prefs.order), usage: prefs.usage, frequent: !!prefs.frequent, layout: 1 }));
}

export const panelIcons = {
	up: html`<svg viewBox="0 0 16 16"><path d="M8 12V4M4.5 7.5 8 4l3.5 3.5"/></svg>`,
	down: html`<svg viewBox="0 0 16 16"><path d="M8 4v8M4.5 8.5 8 12l3.5-3.5"/></svg>`,
	left: html`<svg viewBox="0 0 16 16"><path d="M10 3.5 5.5 8 10 12.5"/></svg>`,
	right: html`<svg viewBox="0 0 16 16"><path d="M6 3.5 10.5 8 6 12.5"/></svg>`,
	other: html`<svg viewBox="0 0 16 16"><path d="M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13"/></svg>`,
	hide: html`<svg viewBox="0 0 16 16"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8Z"/><circle cx="8" cy="8" r="2"/><path d="M2.5 13.5l11-11"/></svg>`,
};

export function nameTaken(document: CadDocument, target: 'feature' | 'body' | 'folder' | 'instance', id: string, name: string): boolean {
	const wanted = name.trim().toLowerCase();
	if (!wanted) return false;
	const rows = [
		...document.features.map((feature) => ({ kind: 'feature' as const, id: feature.id, label: (feature.name || feature.id).trim() })),
		...(document.bodies || []).map((body) => ({ kind: 'body' as const, id: body.id, label: (body.name || body.id).trim() })),
		...(document.instances || []).map((instance) => ({ kind: 'instance' as const, id: instance.id, label: (instance.name || instance.id).trim() })),
		...(document.folders || []).map((folder) => ({ kind: 'folder' as const, id: folder.id, label: (folder.name || folder.id).trim() })),
	];
	return rows.some((row) => (row.kind !== target || row.id !== id) && row.label.toLowerCase() === wanted);
}

export function dragBy(move: { axis?: string; dx?: number; dy?: number; dz?: number; turn?: number }): string {
	const signed = (value: number) => `${value > 0 ? '+' : ''}${value}`;
	if (move.axis === 'rx' || move.axis === 'rz') return Number.isFinite(move.turn) ? ` Dragged ${signed(move.turn as number)}°.` : '';
	const parts = [];
	if (Number.isFinite(move.dx) || Number.isFinite(move.dy)) parts.push(`${signed(move.dx || 0)}, ${signed(move.dy || 0)}`);
	if (Number.isFinite(move.dz) && move.dz) parts.push(`${signed(move.dz as number)} up`);
	return parts.length ? ` Dragged ${parts.join(', ')}.` : '';
}

export function sketchGhost(sketch: Feature) {
	const base = sketch.plane === 'face' && sketch.frame ? sketch.frame : namedSketchFrame(sketch.plane);
	const origin = base.origin || [0, 0, 0];
	const map = (u: number, v: number) => [
		base.x[0] * u + base.y[0] * v,
		base.x[1] * u + base.y[1] * v,
		base.x[2] * u + base.y[2] * v,
	];
	const positions: number[] = [];
	const push = (a: number[], b: number[]) => { positions.push(...a, ...b); };
	const point = (id?: string) => sketch.points?.find((item) => item.id === id) || { x: 0, y: 0 };
	for (const entity of sketch.entities || []) {
		if (entity.type === 'line') push(map(point(entity.a).x, point(entity.a).y), map(point(entity.b).x, point(entity.b).y));
		if (entity.type === 'curve') {
			const samples = curveSamples((entity.points || []).map((id) => point(id)), 24);
			for (let index = 1; index < samples.length; index++) push(map(samples[index - 1].x, samples[index - 1].y), map(samples[index].x, samples[index].y));
		}
		if (entity.type === 'arc') {
			const samples = arcPath(point(entity.a), point(entity.b), entity.sagitta || 0, 32, entity.bias || 0);
			for (let index = 1; index < samples.length; index++) push(map(samples[index - 1].x, samples[index - 1].y), map(samples[index].x, samples[index].y));
		}
		if (entity.type === 'circle') {
			const center = point(entity.center);
			let previous: number[] | null = null;
			for (let step = 0; step <= 48; step++) {
				const angle = (Math.PI * 2 * step) / 48;
				const next = map(center.x + Math.cos(angle) * (entity.radius || 0), center.y + Math.sin(angle) * (entity.radius || 0));
				if (previous) push(previous, next);
				previous = next;
			}
		}
	}
	if (!positions.length) {
		push(map(-2, 0), map(2, 0));
		push(map(0, -2), map(0, 2));
	}
	return { positions, pivot: { x: origin[0] || 0, y: origin[1] || 0, z: origin[2] || 0 } };
}

export function libraryFolders(folders: { id: string; name: string; parent?: string }[]): { id: string; name: string; parent: string; depth: number }[] {
	const known = new Set(folders.map((folder) => folder.id));
	const groups = new Map<string, { id: string; name: string; parent?: string }[]>();
	for (const folder of folders) {
		const parent = folder.parent && known.has(folder.parent) ? folder.parent : '';
		const list = groups.get(parent) || [];
		list.push(folder);
		groups.set(parent, list);
	}
	for (const list of groups.values()) list.sort((a, b) => a.name.localeCompare(b.name));
	const rows: { id: string; name: string; parent: string; depth: number }[] = [];
	const walk = (parent: string, depth: number) => {
		for (const folder of groups.get(parent) || []) {
			rows.push({ id: folder.id, name: folder.name, parent, depth });
			walk(folder.id, depth + 1);
		}
	};
	walk('', 0);
	return rows;
}

/** A mesh payload that did not restore any inserted solid should not hide the stored document. */
export function assemblySolids(document: CadDocument): boolean {
	if (document?.kind !== 'assembly') return true;
	const instances = document.instances || [];
	const needed = instances.some((instance) => (instance.bodies || []).some((body) => (body.features || []).length > 0));
	if (!needed) return true;
	return instances.some((instance) => (instance.bodies || []).some((body) => !!body.mesh?.indices?.length));
}

export function formatBytes(bytes?: number): string {
	if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
	const text = (value: number) => value < 10 ? value.toFixed(1).replace(/\.0$/, '') : String(Math.round(value));
	if (bytes < 1024) return `${Math.round(bytes)} B`;
	const kb = bytes / 1024;
	if (kb < 1024) return `${text(kb)} KB`;
	return `${text(kb / 1024)} MB`;
}

export function partWhen(value?: string): string {
	if (!value) return '';
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return '';
	const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	const now = new Date();
	if (date.toDateString() === now.toDateString()) return `Today, ${time}`;
	const yesterday = new Date(now);
	yesterday.setDate(now.getDate() - 1);
	if (date.toDateString() === yesterday.toDateString()) return `Yesterday, ${time}`;
	const day = date.toLocaleDateString([], { day: 'numeric', month: 'short', year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
	return `${day}, ${time}`;
}

export function typingTarget(event: KeyboardEvent): boolean {
	return event.composedPath().some((node) => {
		if (!(node instanceof HTMLElement)) return false;
		const tag = node.tagName;
		return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || node.isContentEditable;
	});
}

export function angleBetween(sketch: Feature, a: { a?: string; b?: string }, b: { a?: string; b?: string }) {
	const vector = (line: { a?: string; b?: string }) => {
		const start = sketch.points?.find((point) => point.id === line.a);
		const end = sketch.points?.find((point) => point.id === line.b);
		return { x: (end?.x || 0) - (start?.x || 0), y: (end?.y || 0) - (start?.y || 0) };
	};
	const first = vector(a);
	const second = vector(b);
	const degrees = Math.atan2(first.x * second.y - first.y * second.x, first.x * second.x + first.y * second.y) * (180 / Math.PI);
	return Math.abs(degrees);
}
