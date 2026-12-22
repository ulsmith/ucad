import { html } from 'lit-html';
import { isMovableSolid, solidMates } from '@/library/localShape';
import { formatMeasure } from '@/kernel/measure';
import { matchThreadSize } from '@/kernel/threadSizes';
import { posedSketchFrame, sketchPose } from '@/kernel/sketchPose';
import { fieldMark, SharedInput, SharedKind } from './sharedFields';
import { closedItem, findItem, isCombo, itemAngle, itemFields, itemKey, itemName, nestedItems, ownedBy, readField } from '@/library/sketchItems';
import { CadDocument, Feature, SketchItem } from '@/types/document';

/** Empty hex clears a saved colour and shows the usual grey. The third value is the swatch ink. */
export const bodyPaints: [string, string, string][] = [
	['', 'Grey', '#b7c0cb'],
	['#f4f6f8', 'White', '#f4f6f8'],
	['#8b95a1', 'Silver', '#8b95a1'],
	['#4a5560', 'Slate', '#4a5560'],
	['#1e242b', 'Black', '#1e242b'],
	['#2a4bff', 'Blue', '#2a4bff'],
	['#5aa6ff', 'Sky', '#5aa6ff'],
	['#1a3a8a', 'Navy', '#1a3a8a'],
	['#14a3c7', 'Cyan', '#14a3c7'],
	['#0f8f86', 'Teal', '#0f8f86'],
	['#148f3f', 'Green', '#148f3f'],
	['#6fae2c', 'Lime', '#6fae2c'],
	['#d4a017', 'Yellow', '#d4a017'],
	['#e07a1f', 'Orange', '#e07a1f'],
	['#c45c4a', 'Red', '#c45c4a'],
	['#a32020', 'Crimson', '#a32020'],
	['#d45d8c', 'Pink', '#d45d8c'],
	['#5b2dcc', 'Purple', '#5b2dcc'],
	['#8b5a32', 'Brown', '#8b5a32'],
	['#c4a06a', 'Tan', '#c4a06a'],
];

export const plateLabels: Record<string, string> = {
	width: 'Width',
	depth: 'Depth',
	thickness: 'Thickness',
	hole: 'Hole',
	fillet: 'Fillet',
	rib: 'Rib',
	chamfer: 'Chamfer',
	spacing: 'Spacing',
};

export function referencedParameters(document: CadDocument | null): Set<string> {
	const used = new Set<string>();
	if (!document) return used;
	const take = (value: unknown) => {
		if (typeof value === 'string' && value) used.add(value);
	};
	for (const feature of document.features || []) {
		take(feature.width);
		take(feature.depth);
		take(feature.height);
		take(feature.radius);
		take(feature.inner);
		take(feature.pitch);
		take(feature.distance);
		take(feature.spacing);
		take(feature.x);
		take(feature.y);
		take(feature.z);
		take(feature.rx);
		take(feature.ry);
		take(feature.rz);
		for (const constraint of feature.constraints || []) take(constraint.value);
	}
	return used;
}

export function grouped(document: CadDocument | null, selected?: string): boolean {
	if (!document || !selected) return false;
	if ((document.folders || []).some((folder) => folder.id === selected)) return true;
	return (document.bodies || []).some((item) => item.id === selected);
}

export function editsFor(document: CadDocument, id: string): SharedInput[] {
	return rawFields(document, id).map((field) => ({
		id: fieldMark(field.kind, field.slot, field.label, field.unit),
		label: field.label,
		unit: field.unit,
		key: field.key,
		value: displayValue(document, field.key),
		hint: field.hint,
		kind: field.kind,
	}));
}

export function rawFields(document: CadDocument, id: string): { slot: string; label: string; key: string; unit: string; hint: string; kind: SharedKind }[] {
	const found = findItem(document, id);
	if (found) {
		const rows: { slot: string; label: string; key: string; unit: string; hint: string }[] = [];
		if (found.item.kind === 'text') rows.push({ slot: 'letters', label: 'Letters', key: `letters:${found.sketch.id}:${found.item.id}`, unit: '', hint: '' });
		for (const [slot, label, unit, hint] of itemFields(found.item.kind, found.item.count)) {
			rows.push({ slot, label, key: itemKey(found.sketch.id, found.item.id, slot), unit, hint: hint || '' });
		}
		const angle = found.item.kind === 'rectangle' || found.item.kind === 'polygon' ? null : itemAngle(found.sketch, found.item, document.parameters || {});
		if (angle !== null) rows.push({ slot: 'angle', label: 'Angle', key: `turn:${found.sketch.id}:${found.item.id}`, unit: '°', hint: '' });
		return rows.map((field) => ({ ...field, kind: kindFor(field.key) }));
	}
	const feature = document.features.find((item) => item.id === id);
	if (feature?.type === 'sketch') {
		const rows = selectionFields(document, feature).map(tupleField);
		for (const [slot, label, key, unit] of sketchPoseFields(feature.id)) rows.push({ slot, label, key, unit, hint: '', kind: kindFor(key) });
		return rows;
	}
	if (feature) {
		const rows = selectionFields(document, feature).map(tupleField);
		if (feature.type === 'thread' && !rows.some((field) => field.slot === 'starts')) rows.push({ slot: 'starts', label: 'Starts', key: `${feature.id}.starts`, unit: '', hint: 'How many ridges wind around the screw. One is a normal thread. Two or more means the screw moves forward that many pitches in a single turn.', kind: 'value' });
		return rows;
	}
	const body = document.bodies?.find((item) => item.id === id);
	if (body) return placementFields(body.id).map(tupleField);
	const instance = document.instances?.find((item) => item.id === id);
	if (instance) return instanceFields(instance.id).map(tupleField);
	return [];
}

export function tupleField([slot, label, key, unit]: [string, string, string, string]) {
	return { slot, label, key, unit, hint: '', kind: kindFor(key) };
}

export function sketchPoseFields(id: string): [string, string, string, string][] {
	const fields: [string, string, string, string][] = [
		['x', 'X', `sketchpose:${id}:x`, 'mm'],
		['y', 'Y', `sketchpose:${id}:y`, 'mm'],
		['z', 'Z', `sketchpose:${id}:z`, 'mm'],
		['rx', 'Rx', `sketchpose:${id}:rx`, '°'],
		['ry', 'Ry', `sketchpose:${id}:ry`, '°'],
		['rz', 'Rz', `sketchpose:${id}:rz`, '°'],
	];
	addPivot(fields, id);
	return fields;
}

export function kindFor(key: string): SharedKind {
	if (key.startsWith('letters:')) return 'text';
	return poseKind(key) || 'value';
}

export function displayValue(document: CadDocument, key: string): string {
	const letters = /^letters:([^:]+):([^:]+)$/.exec(key);
	if (letters) {
		const found = findItem(document, `${letters[1]}:${letters[2]}`);
		return found?.item.text || '';
	}
	const turn = /^turn:([^:]+):([^:]+)$/.exec(key);
	if (turn) {
		const found = findItem(document, `${turn[1]}:${turn[2]}`);
		if (!found) return '';
		const angle = itemAngle(found.sketch, found.item, document.parameters || {});
		return angle === null ? '' : showNumber(angle);
	}
	if (key.endsWith('.starts') && document.parameters?.[key] === undefined) return '1';
	const item = /^([^:.]+)\.([^:.]+)\.([^:.]+)$/.exec(key);
	if (item && findItem(document, `${item[1]}:${item[2]}`)) return showNumber(readField(document.parameters, item[1], item[2], item[3]));
	return fieldValue(document, key);
}

export function selectionLabel(document: CadDocument, id: string): string {
	const found = findItem(document, id);
	if (found) return itemName(found.item);
	const feature = document.features.find((item) => item.id === id);
	if (feature) return feature.name || feature.id;
	const body = document.bodies?.find((item) => item.id === id);
	if (body) return body.name || body.id;
	const instance = document.instances?.find((item) => item.id === id);
	if (instance) return instance.name || instance.id;
	const folder = (document.folders || []).find((item) => item.id === id);
	if (folder) return folder.name || folder.id;
	const joint = (document.joints || []).find((item) => item.id === id);
	if (joint) return joint.hinge ? 'Hinge' : 'Joint';
	return id;
}

export function threadsOf(document: CadDocument, ids: string[]): Feature[] | null {
	const features = ids.map((id) => document.features.find((item) => item.id === id));
	if (features.some((feature) => !feature || feature.type !== 'thread')) return null;
	return features as Feature[];
}

export function bodiesOf(document: CadDocument, ids: string[]) {
	const bodies = ids.map((id) => document.bodies?.find((item) => item.id === id));
	if (bodies.some((body) => !body)) return null;
	return bodies as { id: string; name?: string; colour?: string; grids?: { xy?: boolean; xz?: boolean; yz?: boolean } }[];
}

export function threadSizeId(document: CadDocument | null, feature: Feature): string {
	const form = Math.round(Number(document?.parameters?.[`${feature.id}.form`]) || 0);
	if (form !== 0) return '';
	const radius = Number(document?.parameters?.[feature.radius || ''] || 0);
	const pitch = Number(document?.parameters?.[feature.pitch || ''] || 0);
	return matchThreadSize(radius, pitch)?.id || '';
}

export function selectionFields(document: CadDocument | null, feature?: Feature): [string, string, string, string][] {
	if (!document || !feature) return [];
	const fields: [string, string, string, string][] = [];
	const push = (slot: string, label: string, key?: string, unit = 'mm') => {
		if (!key || document.parameters[key] === undefined || fields.some((field) => field[2] === key)) return;
		fields.push([slot, label, key, unit]);
	};
	if (feature.type === 'sketch') {
		for (const constraint of feature.constraints || []) {
			if (typeof constraint.value === 'string') push(constraint.value, constraint.type === 'angle' ? 'Angle' : constraint.b ? 'Distance' : 'Diameter', constraint.value, constraint.type === 'angle' ? '°' : 'mm');
		}
	}
	for (const tie of document.constraints || []) {
		if (tie.type === 'offset' && (tie.a === feature.id || tie.b === feature.id)) push(tie.value, 'Gap', tie.value);
	}
	const oval = (feature.type === 'cylinder' || feature.type === 'sphere' || feature.type === 'cone' || feature.type === 'tube') && Number(document.parameters[`${feature.id}.oval`]) > 0;
	for (const [name, label] of shapeLabels(feature.type)) {
		const key = typeof feature[name] === 'string' ? feature[name] : feature.type === 'cone' && name === 'inner' ? `${feature.id}.inner` : undefined;
		if (typeof key === 'string') push(name, label, key, name === 'sides' ? '' : 'mm');
		if (oval && name === 'radius') fields.push(['radiusY', feature.type === 'tube' ? 'Outer radius Y' : feature.type === 'cone' ? 'Radius 1 Y' : 'Radius Y', `${feature.id}.radiusY`, 'mm']);
		if (oval && name === 'inner' && (feature.type === 'tube' || feature.type === 'cone')) fields.push(['innerY', feature.type === 'tube' ? 'Inner radius Y' : 'Radius 2 Y', `${feature.id}.innerY`, 'mm']);
	}
	const pickedEdges = !!feature.edges?.length;
	if (feature.type === 'fillet' && !pickedEdges) push('radius', feature.edge?.endsWith('.edge') ? 'Round' : 'Radius', feature.radius);
	if (feature.type === 'chamfer' && !pickedEdges) push('distance', 'Chamfer', feature.distance);
	if (feature.type === 'shell') push('wall', 'Wall', feature.wall);
	if (feature.type === 'slice') {
		push('start', 'Start', feature.start, '°');
		push('end', 'End', feature.end, '°');
	}
	if (feature.type === 'sheet') {
		push('thickness', 'Thickness', feature.thickness);
		(feature.bends || []).forEach((bend, index) => {
			const mark = (feature.bends || []).length > 1 ? ` ${index + 1}` : '';
			push('bend', `Bend${mark}`, bend.at);
			push('bendAngle', `Angle${mark}`, bend.angle, '°');
			push('bendRadius', `Radius${mark}`, bend.radius);
		});
	}
	if (feature.type === 'extrude' && feature.extent === 'both') push('distance', 'Each side', feature.distance);
	if (feature.type === 'extrude') fields.push(['draft', 'Draft', `${feature.id}.draft`, '°']);
	if (feature.distance && !(feature.type === 'chamfer' && pickedEdges) && feature.extent !== 'face' && !loftSpans(document, feature)) push('distance', labelFor(feature.distance, 'Height'), feature.distance);
	if (feature.radius && !(feature.type === 'fillet' && pickedEdges)) push('radius', labelFor(feature.radius, 'Radius'), feature.radius);
	if (feature.spacing) push('spacing', labelFor(feature.spacing, 'Spacing'), feature.spacing);
	if (feature.type === 'hole' || feature.type === 'cut') {
		const key = profileParameter(document, feature.profile);
		if (key) push('radius', labelFor(key, 'Size'), key);
	}
	if (feature.type !== 'sketch' && (feature.type === 'merge' || ownPose(document, feature))) addPose(fields, feature.id);
	else if (isMovableSolid(feature.type)) {
		const body = document.bodies?.find((item) => item.features.includes(feature.id));
		if (body) addPlacement(fields, body.id);
	}
	return fields;
}

/** A solid that shares its body, or has been moved within it, is placed on its own instead of moving the body. */
export function ownPose(document: CadDocument, feature: Feature): boolean {
	if (!isMovableSolid(feature.type)) return false;
	return !!feature.x || solidMates(document, feature.id) > 1;
}

export function addPose(fields: [string, string, string, string][], featureId: string) {
	for (const [axis, label] of [['x', 'X'], ['y', 'Y'], ['z', 'Z'], ['rx', 'Rx'], ['ry', 'Ry'], ['rz', 'Rz']]) fields.push([axis, label, `pose:${featureId}:${axis}`, axis.startsWith('r') ? '°' : 'mm']);
	addPivot(fields, featureId);
}

export function addPivot(fields: [string, string, string, string][], id: string) {
	fields.push(['px', 'X', `pivot:${id}:x`, 'mm']);
	fields.push(['py', 'Y', `pivot:${id}:y`, 'mm']);
	fields.push(['pz', 'Z', `pivot:${id}:z`, 'mm']);
}

export function positionField(key: string): boolean {
	return /^(placement|pose|pivot):/.test(key);
}

export function placementFields(bodyId: string): [string, string, string, string][] {
	const fields: [string, string, string, string][] = [];
	addPlacement(fields, bodyId);
	return fields;
}

export function addPlacement(fields: [string, string, string, string][], bodyId: string) {
	if (fields.some((field) => field[0] === 'x')) return;
	fields.push(['x', 'X', `placement:${bodyId}:x`, 'mm']);
	fields.push(['y', 'Y', `placement:${bodyId}:y`, 'mm']);
	fields.push(['z', 'Z', `placement:${bodyId}:z`, 'mm']);
	fields.push(['rx', 'Rx', `placement:${bodyId}:rx`, '°']);
	fields.push(['ry', 'Ry', `placement:${bodyId}:ry`, '°']);
	fields.push(['rz', 'Rz', `placement:${bodyId}:rz`, '°']);
	addPivot(fields, bodyId);
}

export function poseKind(key: string): 'position' | 'pivot' | 'rotate' | '' {
	if (key.startsWith('pivot:')) return 'pivot';
	if (!/^(placement|pose|sketchpose):/.test(key)) return '';
	const axis = key.split(':').pop() || '';
	if (axis === 'x' || axis === 'y' || axis === 'z') return 'position';
	if (axis === 'rx' || axis === 'ry' || axis === 'rz') return 'rotate';
	return '';
}

export function showNumber(value: unknown): string {
	if (value === '' || value == null) return '';
	const number = Number(value);
	if (!Number.isFinite(number)) return String(value);
	return formatMeasure(number);
}

export function fieldValue(document: CadDocument | null, key: string): string {
	if (!document) return '';
	const sketchKey = /^sketchpose:([^:]+):(x|y|z|rx|ry|rz)$/.exec(key);
	if (sketchKey) {
		const sketch = document.features.find((item) => item.id === sketchKey[1]);
		if (!sketch) return '0';
		const pose = sketchPose(sketch as { id: string }, document.parameters || {}) as Record<string, number>;
		return showNumber(pose[sketchKey[2]] || 0);
	}
	const pose = /^pose:([^:]+):(x|y|z|rx|ry|rz)$/.exec(key);
	if (pose) {
		const ref = document.features.find((item) => item.id === pose[1])?.[pose[2] as 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz'];
		return showNumber(ref ? Number(document.parameters?.[ref]) || 0 : 0);
	}
	const pivot = /^pivot:([^:]+):(x|y|z)$/.exec(key);
	if (pivot) return showNumber(Number(document.parameters?.[`${pivot[1]}.p${pivot[2]}`]) || 0);
	const match = /^placement:([^:]+):(x|y|z|rx|ry|rz)$/.exec(key);
	if (key.endsWith('.draft')) return showNumber(Number(document.parameters?.[key]) || 0);
	if (!match) {
		const value = document.parameters?.[key];
		if (value === undefined && key.endsWith('.inner') && document.features.find((item) => item.id === key.slice(0, -'.inner'.length))?.type === 'cone') return showNumber(0);
		if (value === undefined && key.endsWith('.radiusY')) {
			const owner = document.features.find((item) => item.id === key.slice(0, -'.radiusY'.length));
			return showNumber(owner?.radius ? document.parameters?.[owner.radius] ?? '' : '');
		}
		if (value === undefined && key.endsWith('.innerY')) {
			const owner = document.features.find((item) => item.id === key.slice(0, -'.innerY'.length));
			if (owner?.type === 'cone') return showNumber(document.parameters?.[owner.inner || `${owner.id}.inner`] ?? 0);
			return showNumber(owner?.inner ? document.parameters?.[owner.inner] ?? '' : '');
		}
		if (value === undefined && /\.p[xyz]$/.test(key)) return showNumber(0);
		return showNumber(value ?? '');
	}
	const body = document.bodies?.find((item) => item.id === match[1]);
	const instance = document.instances?.find((item) => item.id === match[1]);
	const axis = match[2] as 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz';
	return showNumber((body || instance)?.placement?.[axis] ?? '');
}

export function instanceFields(id: string): [string, string, string, string][] {
	const fields: [string, string, string, string][] = [];
	for (const [axis, label] of [['x', 'X'], ['y', 'Y'], ['z', 'Z'], ['rx', 'Rx'], ['ry', 'Ry'], ['rz', 'Rz']]) {
		fields.push([axis, label, `placement:${id}:${axis}`, axis.startsWith('r') ? '°' : 'mm']);
	}
	addPivot(fields, id);
	return fields;
}

export function partName(document: CadDocument | null, id: string): string {
	return document?.instances?.find((item) => item.id === id)?.name || id;
}

export function heldNote(document: CadDocument | null, id: string) {
	const names: string[] = [];
	const seen = new Set([id]);
	const queue = [id];
	while (queue.length) {
		const current = queue.pop() as string;
		for (const joint of document?.joints || []) {
			if (joint.hinge) continue;
			const other = joint.a === current ? joint.b : joint.b === current ? joint.a : '';
			if (!other || seen.has(other)) continue;
			seen.add(other);
			queue.push(other);
			names.push(partName(document, other));
		}
	}
	const hinged = (document?.joints || []).flatMap((joint) => {
		if (!joint.hinge) return [];
		if (joint.b === id) return [`Swings around ${partName(document, joint.a)}.`];
		if (joint.a === id) return [`${partName(document, joint.b)} swings around this part.`];
		return [];
	});
	if (!names.length && !hinged.length) return '';
	return html`${names.length ? html`<p class="note">Fastened to ${names.join(', ')}.<cad-help .subject=${'Fastened'} .text=${'Move either one and the other follows.'}></cad-help></p>` : ''}${hinged.map((line) => html`<p class="note">${line}</p>`)}`;
}

export function planeName(plane?: string): string {
	if (plane === 'xz') return 'Front (XZ)';
	if (plane === 'yz') return 'Right (YZ)';
	if (plane === 'face') return 'Picked face';
	return 'Top (XY)';
}

export function loftSpans(document: CadDocument | null, feature: Feature): boolean {
	if (!document || feature.type !== 'loft' || feature.distance === 'thickness') return false;
	const ids = feature.sketches || [];
	const low = document.features.find((item) => item.id === ids[0]);
	const high = document.features.find((item) => item.id === ids[ids.length - 1]);
	if (!low || !high) return false;
	const place = (sketch: Feature) => {
		const frame = posedSketchFrame(sketch, document.parameters || {}) || fallbackFrame(sketch);
		const normal = frame.normal || [0, 0, 1];
		const length = Math.hypot(normal[0], normal[1], normal[2]) || 1;
		return { unit: normal.map((value: number) => value / length), origin: frame.origin || [0, 0, 0] };
	};
	const a = place(low);
	const b = place(high);
	const height = (b.origin[0] - a.origin[0]) * a.unit[0] + (b.origin[1] - a.origin[1]) * a.unit[1] + (b.origin[2] - a.origin[2]) * a.unit[2];
	const parallel = a.unit[0] * b.unit[0] + a.unit[1] * b.unit[1] + a.unit[2] * b.unit[2] > 0.9999;
	return !(parallel && Math.abs(height) < 0.01);
}

export function fallbackFrame(sketch: Feature) {
	if (sketch.plane === 'face' && sketch.frame) return sketch.frame;
	if (sketch.plane === 'yz') return { origin: [0, 0, 0], normal: [1, 0, 0] };
	if (sketch.plane === 'xz') return { origin: [0, 0, 0], normal: [0, -1, 0] };
	return { origin: [0, 0, 0], normal: [0, 0, 1] };
}

export function itemNote(item: SketchItem): string {
	if (isCombo(item)) return 'Turning it turns every shape inside about its middle. Delete it to get the shapes back on their own.';
	if (item.kind === 'rectangle' || item.kind === 'polygon') return 'It keeps its shape. Change it here, drag a corner, or trim it to break it into lines.';
	if (item.kind === 'text') return 'The anchor is the left end of the baseline. Extrude the letters, then diff that solid to cut them into a shape. Merge and intersect use the same solid.';
	if (item.kind === 'circle') return 'Drag the centre to move it. Ctrl-click or Shift-click another closed shape to merge, diff, or intersect.';
	if (item.kind === 'curve') return 'Click the curve with the Curve tool to add a handle. Drag a handle to bend it. The ends move like a line.';
	if (item.kind === 'arc') return 'While drawing, it snaps uniform near the middle. Constraints can tie its ends to other lines and corners.';
	return 'Constraints can tie its ends to other lines and corners. Angle turns it about its middle.';
}

export function contentsLabel(sketch: Feature): string {
	const counts = new Map<string, number>();
	if (sketch.items?.length) for (const item of sketch.items) counts.set(item.kind, (counts.get(item.kind) || 0) + 1);
	else for (const entity of sketch.entities || []) counts.set(entity.type, (counts.get(entity.type) || 0) + 1);
	if (!counts.size) return 'Empty';
	const words: Record<string, [string, string]> = { line: ['line', 'lines'], curve: ['curve', 'curves'], arc: ['arc', 'arcs'], circle: ['circle', 'circles'], rectangle: ['rectangle', 'rectangles'], polygon: ['polygon', 'polygons'], text: ['text', 'text'], merge: ['merge', 'merges'], diff: ['diff', 'diffs'], intersect: ['intersect', 'intersects'] };
	return [...counts].map(([type, count]) => `${count} ${(words[type] || [type, `${type}s`])[count === 1 ? 0 : 1]}`).join(', ');
}

/** Closed shapes that would extrude: whole items, plus loops the loose lines and arcs make. Ends within 0.02 mm meet. */
export function closedShapes(sketch: Feature): number {
	const items = sketch.items || [];
	const nested = nestedItems(sketch);
	const whole = items.filter((item) => closedItem(item) && !nested.has(item.id)).length;
	const inShape = (id: string) => items.some((item) => closedItem(item) && !isCombo(item) && ownedBy(item.id, id));
	const entities = (sketch.entities || []).filter((entity) => !inShape(entity.id));
	const points = new Map((sketch.points || []).map((point) => [point.id, point]));
	const spots: { x: number; y: number; key: string }[] = [];
	const key = (id: string) => {
		const point = points.get(id);
		if (!point) return id;
		const near = spots.find((spot) => Math.hypot(spot.x - point.x, spot.y - point.y) < 0.02);
		if (near) return near.key;
		spots.push({ x: point.x, y: point.y, key: `spot-${spots.length}` });
		return `spot-${spots.length - 1}`;
	};
	const parent = new Map<string, string>();
	const find = (id: string): string => {
		while (parent.has(id) && parent.get(id) !== id) id = parent.get(id) as string;
		return id;
	};
	const degree = new Map<string, number>();
	const curves = entities.filter((entity) => (entity.type === 'line' || entity.type === 'arc' || entity.type === 'curve') && entity.a && entity.b);
	for (const curve of curves) {
		const a = key(String(curve.a));
		const b = key(String(curve.b));
		if (a === b) continue;
		degree.set(a, (degree.get(a) || 0) + 1);
		degree.set(b, (degree.get(b) || 0) + 1);
		if (!parent.has(a)) parent.set(a, a);
		if (!parent.has(b)) parent.set(b, b);
		parent.set(find(a), find(b));
	}
	const open = new Set<string>();
	const groups = new Set<string>();
	for (const [point, count] of degree) {
		const root = find(point);
		groups.add(root);
		if (count !== 2) open.add(root);
	}
	const loops = [...groups].filter((root) => !open.has(root)).length;
	return whole + loops + entities.filter((entity) => entity.type === 'circle').length;
}

export function sketchSize(sketch: Feature): string {
	const xs: number[] = [];
	const ys: number[] = [];
	const points = new Map((sketch.points || []).map((point) => [point.id, point]));
	for (const entity of sketch.entities || []) {
		for (const id of [entity.a, entity.b, entity.center, ...(entity.points || [])]) {
			const point = id ? points.get(id) : undefined;
			if (!point) continue;
			const radius = entity.type === 'circle' ? Number(entity.radius) || 0 : 0;
			xs.push(point.x - radius, point.x + radius);
			ys.push(point.y - radius, point.y + radius);
		}
	}
	if (!xs.length) return '';
	const span = (values: number[]) => formatMeasure(Math.max(...values) - Math.min(...values));
	return `${span(xs)} × ${span(ys)} mm`;
}

export function profileParameter(document: CadDocument, profile?: string): string | undefined {
	if (!profile) return undefined;
	for (const feature of document.features) {
		if (feature.type !== 'sketch') continue;
		const constraint = feature.constraints?.find((item) => item.a === profile && typeof item.value === 'string');
		if (constraint && typeof constraint.value === 'string') return constraint.value;
	}
	return undefined;
}

export function labelFor(key: string, fallback = 'Size'): string {
	return plateLabels[key] || fallback;
}

export function featureHelp(feature: Feature) {
	let text = '';
	if (feature.type === 'shell') text = 'Opens the top, or the bottom when that face was picked. The wall is the thickness that stays.';
	else if (feature.type === 'slice') text = 'Cuts a wedge out of the solid. Start and end are degrees around the axis, turning counter-clockwise. Pivot moves where the axis passes through. Zero keeps it on the middle. Slice again to cut another wedge from what is left.';
	else if (feature.type === 'sheet') text = feature.flat ? 'Flat pattern. This is the blank, with the bends turned off.' : 'Folded across the sketch. The radius is the inside of the fold. Flat pattern shows the blank.';
	else if (feature.type === 'import') text = `Brought in from a ${feature.format === 'step' ? 'STEP' : 'STL'} file.`;
	else if (feature.type === 'cone') text = 'Radius 1 and Radius 2 are the two ends. Use 0 on either end to come to a point.';
	else if (feature.type === 'extrude') text = 'Draft leans the sides, in degrees. A positive angle makes the far end smaller. The sketch keeps its size.';
	if (!text) return '';
	return html`<cad-help .subject=${featureTitle(feature)} .text=${text}></cad-help>`;
}

export function featureTitle(feature: Feature): string {
	if (feature.type === 'thread') return 'Thread';
	if (feature.type === 'fillet') return 'Round';
	if (feature.type === 'chamfer') return 'Chamfer';
	if (feature.type === 'shell') return 'Shell';
	if (feature.type === 'slice') return 'Slice';
	if (feature.type === 'sheet') return feature.flat ? 'Flat pattern' : 'Sheet';
	if (feature.type === 'import') return feature.format === 'step' ? 'STEP' : 'STL';
	if (feature.type === 'merge') return 'Merge';
	return feature.type.charAt(0).toUpperCase() + feature.type.slice(1);
}

export function shapeLabels(type: string): ['width' | 'depth' | 'height' | 'radius' | 'inner' | 'sides' | 'pitch', string][] {
	if (type === 'cube') return [['width', 'Width'], ['depth', 'Depth'], ['height', 'Height']];
	if (type === 'cylinder') return [['radius', 'Radius'], ['height', 'Height']];
	if (type === 'cone') return [['radius', 'Radius 1'], ['inner', 'Radius 2'], ['height', 'Height']];
	if (type === 'sphere') return [['radius', 'Radius']];
	if (type === 'tube') return [['radius', 'Outer radius'], ['inner', 'Inner radius'], ['height', 'Height']];
	if (type === 'torus') return [['radius', 'Ring'], ['inner', 'Tube']];
	if (type === 'prism' || type === 'pyramid') return [['radius', 'Radius'], ['sides', 'Sides'], ['height', 'Height']];
	if (type === 'thread') return [['radius', 'Radius'], ['height', 'Length'], ['pitch', 'Pitch'], ['depth', 'Cut depth']];
	return [];
}
