import { CadDocument, Feature, Op, Placement, PrintSettings } from '@/types/model';
import { isPlacedSolid } from '@/kernel/Graph';
import { applyCommand, dropEdge, duplicateFeature, orderFeature, PartCommand, pasteCarried, pickEdge, removePart, setEdgeMode, shiftFeature } from '@/kernel/Part';
import { orderInstances } from '@/kernel/Assembly';
import { copyKept } from '@/kernel/meshCopy';
import { pullFace } from '@/kernel/Plate';
import { editSketch } from '@/kernel/Sketch';
import { applyTie, dropTiesFor, solidLocked } from '@/kernel/Tie';
import { RebuildError } from '@/kernel/RebuildError';
import { featureTurnPivot, followTrims, isGroupFeature, moveGroup, settledPose } from '@/kernel/compoundMove';
import { carryPlacement, fastenedIds, hingePlacement, identityPlacement } from '@/kernel/placementMath';
import { roundMeasure } from '@/kernel/measure';

export function applyOp(document: CadDocument, op: Op): CadDocument {
	const next = applyStored(document, op);
	rememberActive(next);
	return next;
}

function applyStored(document: CadDocument, op: Op): CadDocument {
	if (op.type === 'place') {
		if (op.instance) {
		const instance = document.instances?.find((item) => item.id === op.instance);
		if (!instance) throw new RebuildError('Inserted part not found');
		const before = { ...instance.placement };
		instance.placement = measuredPlacement(op.placement);
		holdTogether(document, op.instance, before, instance.placement);
		return document;
		}
		const body = document.bodies.find((item) => item.id === op.body);
		if (!body) throw new RebuildError('Body not found');
		if (body.features.some((id) => solidLocked(document, id))) throw new RebuildError('That solid is locked. Remove the lock to move it');
		body.placement = measuredPlacement(op.placement);
		return document;
	}
	if (op.type === 'insert') {
		if (document.kind !== 'assembly') throw new RebuildError('Only an assembly can insert a part');
		document.instances = document.instances || [];
		if (document.instances.some((item) => item.id === op.instance.id)) throw new RebuildError('That part is already listed');
		document.instances.push({
			id: op.instance.id,
			name: op.instance.name,
			source: op.instance.source,
			version: op.instance.version,
			placement: measuredPlacement(op.instance.placement),
			bodies: copyKept(op.instance.bodies),
			...(op.instance.features ? { features: structuredClone(op.instance.features) } : {}),
			...(op.instance.folders ? { folders: structuredClone(op.instance.folders) } : {}),
			...(op.instance.parameters ? { parameters: { ...op.instance.parameters } } : {}),
			...(op.instance.muted?.length ? { muted: [...op.instance.muted] } : {}),
			...(op.instance.rollback ? { rollback: op.instance.rollback } : {}),
		});
		return document;
	}
	if (op.type === 'update') {
		const instance = document.instances?.find((item) => item.id === op.instance);
		if (!instance) throw new RebuildError('Inserted part not found');
		instance.version = op.version;
		if (op.source) instance.source = op.source;
		if (op.name) instance.name = op.name;
		instance.bodies = copyKept(op.bodies);
		if (op.features) instance.features = structuredClone(op.features);
		if (op.folders) instance.folders = structuredClone(op.folders);
		if (op.parameters) instance.parameters = { ...op.parameters };
		if (op.muted) {
			if (op.muted.length) instance.muted = [...op.muted];
			else delete instance.muted;
		}
		if (op.rollback !== undefined) {
			if (op.rollback) instance.rollback = op.rollback;
			else delete instance.rollback;
		}
		return document;
	}
	if (op.type === 'grids') {
		if (document.kind === 'assembly') {
			document.grids = { xy: op.xy, xz: op.xz, yz: op.yz };
			return document;
		}
		const body = document.bodies.find((item) => item.id === op.body);
		if (!body) throw new RebuildError('Body not found');
		body.grids = { xy: op.xy, xz: op.xz, yz: op.yz };
		return document;
	}
	if (op.type === 'colour') {
		const colour = String(op.colour || '').toLowerCase();
		if (colour && !/^#[0-9a-f]{6}$/.test(colour)) throw new RebuildError('Colour has to be a hex colour');
		const instance = document.instances?.find((item) => item.id === op.body);
		if (instance) {
			if (colour) instance.colour = colour;
			else delete instance.colour;
			return document;
		}
		const body = document.bodies.find((item) => item.id === op.body);
		if (!body) throw new RebuildError('Body not found');
		if (colour) body.colour = colour;
		else delete body.colour;
		return document;
	}
	if (op.type === 'joint') return fasten(document, op);
	if (op.type === 'tie') return applyTie(document, op);
	if (op.type === 'configurations') return storeConfigurations(document, op);
	if (op.type === 'set') {
		document.parameters[op.name] = roundMeasure(op.value);
		return document;
	}
	if (op.type === 'feature') {
		applyCommand(document, op.command as PartCommand);
		return document;
	}
	if (op.type === 'sketch') {
		const edited = editSketch(document, op.edit);
		document.features = edited.features;
		document.parameters = edited.parameters;
		return document;
	}
	if (op.type === 'pull') {
		pullFace(document, op.pull);
		return document;
	}
	if (op.type === 'print') {
		document.print = keptPrint({ ...document.print, ...op.print });
		return document;
	}
	if (op.type === 'merge') {
		applyCommand(document, { command: 'merge' });
		return document;
	}
	if (op.type === 'diff') {
		applyCommand(document, { command: 'diff' });
		return document;
	}
	if (op.type === 'title') {
		document.name = op.name.trim().slice(0, 120) || document.name;
		return document;
	}
	if (op.type === 'rename') return rename(document, op);
	if (op.type === 'folder') return group(document, op);
	if (op.type === 'body') return addBody(document, op);
	if (op.type === 'file') return fileInto(document, op);
	if (op.type === 'duplicate') {
		const ids = op.features?.length ? op.features : [op.feature];
		for (const id of ids) {
			const isBody = document.bodies.some((body) => body.id === id);
			const exists = isBody || document.features.some((feature) => feature.id === id);
			if (!exists) continue;
			duplicateFeature(document, id, op.folder, isBody ? undefined : op.into);
		}
		return document;
	}
	if (op.type === 'paste') {
		pasteCarried(document, op.carried, op.roots, op.folder, op.into);
		return document;
	}
	if (op.type === 'shift') {
		shiftFeature(document, op.feature, op.into);
		return document;
	}
	if (op.type === 'order') {
		if (op.part) {
			orderInstances(document, op.feature, op.before);
			return document;
		}
		orderFeature(document, op.feature, op.before);
		return document;
	}
	if (op.type === 'mute') {
		if (!document.features.some((feature) => feature.id === op.feature)) throw new RebuildError('Feature not found');
		const muted = new Set(document.muted || []);
		if (op.muted) muted.add(op.feature);
		else muted.delete(op.feature);
		document.muted = [...muted];
		return document;
	}
	if (op.type === 'rollback') {
		if (op.feature && !document.features.some((feature) => feature.id === op.feature)) throw new RebuildError('Feature not found');
		if (op.feature) document.rollback = op.feature;
		else delete document.rollback;
		return document;
	}
	if (op.type === 'remove') {
		const ids = op.ids?.length ? op.ids : [op.id];
		for (const id of ids) {
			if (op.target === 'instance' || document.instances?.some((item) => item.id === id)) {
				document.instances = (document.instances || []).filter((item) => item.id !== id);
				const joints = (document.joints || []).filter((joint) => joint.a !== id && joint.b !== id);
				if (joints.length) document.joints = joints;
				else delete document.joints;
			} else if (document.bodies.some((body) => body.id === id)) removePart(document, 'body', id);
			else if (document.features.some((feature) => feature.id === id)) removePart(document, 'feature', id);
		}
		const gone = new Set<string>();
		for (const tie of document.constraints || []) {
			if (!document.features.some((feature) => feature.id === tie.a)) gone.add(tie.a);
			if (tie.type !== 'lock' && !document.features.some((feature) => feature.id === tie.b)) gone.add(tie.b);
		}
		dropTiesFor(document, gone);
		return document;
	}
	if (op.type === 'offset') return offsetFeature(document, op);
	if (op.type === 'edge') {
		pickEdge(document, op);
		return document;
	}
	if (op.type === 'unedge') {
		dropEdge(document, op.feature, op.edge);
		return document;
	}
	if (op.type === 'edgemode') {
		setEdgeMode(document, op.feature, op.edge, op.mode, op.flip);
		return document;
	}
	if (op.type === 'shown') {
		document.revealed = [...op.revealed];
		document.concealed = [...op.concealed];
		if (op.folded) document.folded = [...op.folded];
		return document;
	}
	document.features = structuredClone(op.features);
	document.parameters = { ...op.parameters };
	document.folders = op.folders ? structuredClone(op.folders) : document.folders;
	if (op.kind) document.kind = op.kind;
	document.instances = op.instances ? copyKept(op.instances) : document.instances;
	if (op.joints?.length) document.joints = structuredClone(op.joints);
	else delete document.joints;
	if (op.constraints?.length) document.constraints = structuredClone(op.constraints);
	else delete document.constraints;
	document.mesh = { positions: [], indices: [], groups: [] };
	document.bodies = op.bodies.map((body) => ({
		id: body.id,
		name: body.name,
		features: [...body.features],
		placement: { ...body.placement },
		joined: body.joined,
		kept: body.kept,
		merged: body.merged,
		apart: body.apart,
		meshRev: body.meshRev,
		colour: body.colour,
		grids: body.grids ? { ...body.grids } : undefined,
	}));
	return document;
}

export function inverse(op: Op, before: CadDocument): Op {
	if (op.type === 'place') {
		if (op.instance) {
			const instance = before.instances?.find((item) => item.id === op.instance);
			if (!instance) throw new RebuildError('Inserted part not found');
			return { type: 'place', instance: op.instance, placement: { ...instance.placement } };
		}
		const body = before.bodies.find((item) => item.id === op.body);
		if (!body) throw new RebuildError('Body not found');
		return { type: 'place', body: op.body, placement: { ...body.placement } };
	}
	if (op.type === 'set') return { type: 'set', name: op.name, value: Number(before.parameters[op.name]) || 0 };
	if (op.type === 'print') return { type: 'print', print: { ...before.print } };
	if (op.type === 'title') return { type: 'title', name: before.name };
	if (op.type === 'rename') return { type: 'rename', target: op.target, id: op.id, name: currentName(before, op.target, op.id) };
	if (op.type === 'shown') return { type: 'shown', revealed: [...(before.revealed || [])], concealed: [...(before.concealed || [])], folded: [...(before.folded || [])] };
	if (op.type === 'mute') return { type: 'mute', feature: op.feature, muted: (before.muted || []).includes(op.feature) };
	if (op.type === 'rollback') return { type: 'rollback', feature: before.rollback || '' };
	if (op.type === 'order' && op.part) {
		const instances = before.instances || [];
		const index = instances.findIndex((item) => item.id === op.feature);
		if (index < 0) throw new RebuildError('Inserted part not found');
		return { type: 'order', feature: op.feature, before: instances[index + 1]?.id || '', part: true };
	}
	if (op.type === 'grids') {
		if (before.kind === 'assembly') {
			const grids = before.grids;
			return { type: 'grids', body: op.body, xy: grids ? grids.xy !== false : true, xz: !!grids?.xz, yz: !!grids?.yz };
		}
		const body = before.bodies.find((item) => item.id === op.body);
		const grids = body?.grids;
		return { type: 'grids', body: op.body, xy: grids ? grids.xy !== false : true, xz: !!grids?.xz, yz: !!grids?.yz };
	}
	if (op.type === 'colour') {
		const instance = before.instances?.find((item) => item.id === op.body);
		if (instance) return { type: 'colour', body: op.body, colour: instance.colour || '' };
		const body = before.bodies.find((item) => item.id === op.body);
		return { type: 'colour', body: op.body, colour: body?.colour || '' };
	}
	if (op.type === 'joint') {
		const joint = before.joints?.find((item) => item.id === op.id);
		if (op.remove) return { type: 'joint', id: op.id, a: joint?.a || op.a, b: joint?.b || op.b, ...(joint?.hinge ? { hinge: structuredClone(joint.hinge) } : {}) };
		if (!joint) return { type: 'joint', id: op.id, a: op.a, b: op.b, remove: true };
		const driven = before.instances?.find((item) => item.id === joint.b);
		return {
			type: 'joint',
			id: joint.id,
			a: joint.a,
			b: joint.b,
			hinge: joint.hinge ? structuredClone(joint.hinge) : null,
			...(op.hinge && driven ? { pose: { ...driven.placement } } : {}),
		};
	}
	if (op.type === 'configurations') {
		return {
			type: 'configurations',
			active: before.configurations?.active || '',
			rows: before.configurations ? structuredClone(before.configurations.rows) : [],
			parameters: numberMap(before.parameters),
		};
	}
	if (op.type === 'folder') {
		if (op.remove) {
			const folder = before.folders?.find((item) => item.id === op.id);
			return { type: 'folder', id: op.id, name: folder?.name || op.name };
		}
		return { type: 'folder', id: op.id, name: op.name, remove: true };
	}
	if (op.type === 'file') {
		const ids = op.features?.length ? op.features : [op.feature];
		if (ids.length === 1) {
			const feature = before.features.find((item) => item.id === ids[0]);
			return { type: 'file', feature: ids[0], folder: feature?.folder || '' };
		}
	}
	if (op.type === 'pull') {
		const name = pulledParameter(before, op.pull.face);
		if (name) return { type: 'set', name, value: Number(before.parameters[name]) || 0 };
	}
	return {
		type: 'restore',
		features: structuredClone(before.features),
		parameters: { ...before.parameters },
		bodies: before.bodies.map((body) => ({
			id: body.id,
			name: body.name,
			features: [...body.features],
			placement: { ...body.placement },
			hash: body.hash,
			stepHashes: body.stepHashes ? [...body.stepHashes] : undefined,
			joined: body.joined,
			kept: body.kept,
			merged: body.merged,
			apart: body.apart,
			meshRev: body.meshRev,
			colour: body.colour,
			grids: body.grids ? { ...body.grids } : undefined,
		})),
		folders: before.folders ? structuredClone(before.folders) : undefined,
		instances: before.instances ? copyKept(before.instances) : undefined,
		joints: before.joints?.length ? structuredClone(before.joints) : undefined,
		constraints: before.constraints?.length ? structuredClone(before.constraints) : undefined,
		kind: before.kind,
	};
}

export function changesGeometry(op: Op): boolean {
	if (op.type === 'place' || op.type === 'print' || op.type === 'insert' || op.type === 'update') return false;
	if (op.type === 'remove' && op.target === 'instance') return false;
	return !arranges(op);
}

export function arranges(op: Op): boolean {
	if (op.type === 'order' && op.part) return true;
	if (op.type === 'insert' || op.type === 'update') return true;
	if (op.type === 'remove' && op.target === 'instance') return true;
	return op.type === 'rename' || op.type === 'folder' || op.type === 'body' || op.type === 'file' || op.type === 'title' || op.type === 'shown' || op.type === 'grids' || op.type === 'colour' || op.type === 'joint';
}

export function placementOf(document: CadDocument, bodyId: string, placement: Partial<Placement>): Placement {
	const body = document.bodies.find((item) => item.id === bodyId);
	const instance = document.instances?.find((item) => item.id === bodyId);
	const current = body?.placement || instance?.placement;
	return measuredPlacement({
		x: placement.x ?? current?.x ?? 0,
		y: placement.y ?? current?.y ?? 0,
		z: placement.z ?? current?.z ?? 0,
		rx: placement.rx ?? current?.rx ?? 0,
		ry: placement.ry ?? current?.ry ?? 0,
		rz: placement.rz ?? current?.rz ?? 0,
	});
}

function holdTogether(document: CadDocument, movedId: string, before: Placement, after: Placement): void {
	if (before.x === after.x && before.y === after.y && before.z === after.z && before.rx === after.rx && before.ry === after.ry && before.rz === after.rz) return;
	for (const id of fastenedIds(document.joints || [], movedId)) {
		const mate = document.instances?.find((item) => item.id === id);
		if (!mate) continue;
		mate.placement = measuredPlacement(carryPlacement(before, after, mate.placement));
	}
}

function fasten(document: CadDocument, op: Extract<Op, { type: 'joint' }>): CadDocument {
	if (document.kind !== 'assembly') throw new RebuildError('Only an assembly can fasten parts');
	const joints = document.joints || [];
	if (op.remove) {
		const next = joints.filter((joint) => joint.id !== op.id);
		if (next.length) document.joints = next;
		else delete document.joints;
		return document;
	}
	if (op.a === op.b) throw new RebuildError('A joint needs two parts');
	const instances = document.instances || [];
	if (!instances.some((item) => item.id === op.a) || !instances.some((item) => item.id === op.b)) throw new RebuildError('Inserted part not found');
	const existing = joints.find((joint) => joint.id === op.id);
	if (!existing && (paired(joints, op.a, op.b) || fastenedIds(joints, op.a).includes(op.b))) throw new RebuildError('Those parts already move together');
	if (existing && op.hinge === undefined && !op.pose) throw new RebuildError('That joint is already listed');
	const pose = op.pose ? op.pose : op.hinge ? hingePlacement(op.hinge.rest, op.hinge.pivot, op.hinge.axis, op.hinge.angle) : null;
	if (pose && existing?.hinge) moveInstance(document, op.b, pose);
	const record = { id: op.id, a: op.a, b: op.b, ...(op.hinge ? { hinge: structuredClone(op.hinge) } : {}) };
	document.joints = existing ? joints.map((joint) => joint.id === op.id ? record : joint) : [...joints, record];
	if (pose && !existing?.hinge) moveInstance(document, op.b, pose);
	return document;
}

function paired(joints: { a: string; b: string }[], left: string, right: string): boolean {
	return joints.some((joint) => (joint.a === left && joint.b === right) || (joint.a === right && joint.b === left));
}

function moveInstance(document: CadDocument, id: string, placement: Placement): void {
	const instance = document.instances?.find((item) => item.id === id);
	if (!instance) throw new RebuildError('Inserted part not found');
	const before = { ...instance.placement };
	instance.placement = measuredPlacement(placement);
	holdTogether(document, id, before, instance.placement);
}

function measuredPlacement(placement: Partial<Placement>): Placement {
	return {
		x: roundMeasure(placement.x || 0),
		y: roundMeasure(placement.y || 0),
		z: roundMeasure(placement.z || 0),
		rx: roundMeasure(placement.rx || 0),
		ry: roundMeasure(placement.ry || 0),
		rz: roundMeasure(placement.rz || 0),
	};
}

function offsetFeature(document: CadDocument, op: Extract<Op, { type: 'offset' }>): CadDocument {
	const feature = document.features.find((item) => item.id === op.feature);
	const turning = [op.rx, op.ry, op.rz].some((value) => Number.isFinite(value));
	const pivot = pivotOf(op) || (turning && feature ? featureTurnPivot(document, feature.id) : null);
	if (feature && isGroupFeature(feature)) {
		const moved = moveGroup(document, feature.id, { x: op.x, y: op.y, z: op.z, rx: op.rx, ry: op.ry, rz: op.rz }, pivot);
		document.features = moved.features;
		document.parameters = moved.parameters;
		return document;
	}
	if (!feature || !isPlacedSolid(feature)) throw new RebuildError('Offset needs a shape');
	if (solidLocked(document, feature.id)) throw new RebuildError('That solid is locked. Remove the lock to move it');
	const current = {
		x: Number(document.parameters[`${feature.id}.x`]) || 0,
		y: Number(document.parameters[`${feature.id}.y`]) || 0,
		z: Number(document.parameters[`${feature.id}.z`]) || 0,
		rx: Number(document.parameters[`${feature.id}.rx`]) || 0,
		ry: Number(document.parameters[`${feature.id}.ry`]) || 0,
		rz: Number(document.parameters[`${feature.id}.rz`]) || 0,
	};
	const pose = settledPose(current, {
		x: op.x,
		y: op.y,
		z: op.z,
		rx: Number.isFinite(op.rx) ? op.rx : current.rx,
		ry: Number.isFinite(op.ry) ? op.ry : current.ry,
		rz: Number.isFinite(op.rz) ? op.rz : current.rz,
	}, pivot);
	followTrims(document.features, [feature.id], {
		x: pose.x - current.x,
		y: pose.y - current.y,
		z: pose.z - current.z,
		rx: pose.rx - current.rx,
		ry: pose.ry - current.ry,
		rz: pose.rz - current.rz,
	}, pivot, current);
	feature.x = `${feature.id}.x`;
	feature.y = `${feature.id}.y`;
	feature.z = `${feature.id}.z`;
	document.parameters[feature.x] = roundMeasure(pose.x);
	document.parameters[feature.y] = roundMeasure(pose.y);
	document.parameters[feature.z] = roundMeasure(pose.z);
	if (Number.isFinite(op.rx)) {
		feature.rx = `${feature.id}.rx`;
		document.parameters[feature.rx] = roundMeasure(pose.rx);
	}
	if (Number.isFinite(op.ry)) {
		feature.ry = `${feature.id}.ry`;
		document.parameters[feature.ry] = roundMeasure(pose.ry);
	}
	if (Number.isFinite(op.rz)) {
		feature.rz = `${feature.id}.rz`;
		document.parameters[feature.rz] = roundMeasure(pose.rz);
	}
	return document;
}

function pivotOf(op: { px?: number; py?: number; pz?: number }) {
	if (!Number.isFinite(op.px) || !Number.isFinite(op.py) || !Number.isFinite(op.pz)) return null;
	return { x: op.px as number, y: op.py as number, z: op.pz as number };
}

function rename(document: CadDocument, op: Extract<Op, { type: 'rename' }>): CadDocument {
	if (op.name && labelTaken(document, op.target, op.id, op.name)) throw new RebuildError('That name is already used');
	if (op.target === 'feature') {
		const feature = document.features.find((item) => item.id === op.id);
		if (!feature) throw new RebuildError('Feature not found');
		if (op.name) feature.name = op.name;
		else delete feature.name;
		return document;
	}
	if (op.target === 'body') {
		const body = document.bodies.find((item) => item.id === op.id);
		if (!body) throw new RebuildError('Body not found');
		if (op.name) body.name = op.name;
		else delete body.name;
		return document;
	}
	if (op.target === 'instance') {
		const instance = document.instances?.find((item) => item.id === op.id);
		if (!instance) throw new RebuildError('Inserted part not found');
		if (op.name) instance.name = op.name;
		return document;
	}
	const folder = document.folders?.find((item) => item.id === op.id);
	if (!folder) throw new RebuildError('Folder not found');
	folder.name = op.name || folder.name;
	return document;
}

function shownLabel(item: { id: string; name?: string }): string {
	return (item.name || item.id).trim();
}

function labelTaken(document: CadDocument, target: 'feature' | 'body' | 'folder' | 'instance', id: string, name: string): boolean {
	const wanted = name.trim().toLowerCase();
	if (!wanted) return false;
	const rows = [
		...document.features.map((feature) => ({ kind: 'feature' as const, id: feature.id, label: shownLabel(feature) })),
		...document.bodies.map((body) => ({ kind: 'body' as const, id: body.id, label: shownLabel(body) })),
		...(document.instances || []).map((instance) => ({ kind: 'instance' as const, id: instance.id, label: shownLabel(instance) })),
		...(document.folders || []).map((folder) => ({ kind: 'folder' as const, id: folder.id, label: shownLabel(folder) })),
	];
	return rows.some((row) => (row.kind !== target || row.id !== id) && row.label.toLowerCase() === wanted);
}

function group(document: CadDocument, op: Extract<Op, { type: 'folder' }>): CadDocument {
	document.folders = document.folders || [];
	if (op.remove) {
		document.folders = document.folders.filter((item) => item.id !== op.id);
		for (const feature of document.features) if (feature.folder === op.id) delete feature.folder;
		return document;
	}
	const existing = document.folders.find((item) => item.id === op.id);
	if (existing) existing.name = op.name || existing.name;
	else document.folders.push({ id: op.id, name: op.name || 'Folder' });
	return document;
}

function addBody(document: CadDocument, op: Extract<Op, { type: 'body' }>): CadDocument {
	if (document.bodies.some((body) => body.id === op.id)) throw new RebuildError('That body already exists');
	const name = op.name?.trim();
	if (name && labelTaken(document, 'body', op.id, name)) throw new RebuildError('That name is already used');
	document.bodies.push({ id: op.id, ...(name ? { name } : {}), features: [], placement: identityPlacement() });
	return document;
}

function fileInto(document: CadDocument, op: Extract<Op, { type: 'file' }>): CadDocument {
	const ids = op.features?.length ? op.features : [op.feature];
	const features = ids.map((id) => document.features.find((item) => item.id === id)).filter((item): item is Feature => !!item);
	if (!features.length) throw new RebuildError('Feature not found');
	if (op.folder && !document.folders?.some((item) => item.id === op.folder)) throw new RebuildError('Folder not found');
	for (const feature of features) {
		if (!op.folder) delete feature.folder;
		else feature.folder = op.folder;
	}
	return document;
}

function currentName(document: CadDocument, target: 'feature' | 'body' | 'folder' | 'instance', id: string): string {
	if (target === 'feature') return document.features.find((item) => item.id === id)?.name || '';
	if (target === 'body') return document.bodies.find((item) => item.id === id)?.name || '';
	if (target === 'instance') return document.instances?.find((item) => item.id === id)?.name || '';
	return document.folders?.find((item) => item.id === id)?.name || '';
}

function keptPrint(print: Partial<PrintSettings>): PrintSettings {
	return {
		layerHeight: Number.isFinite(print.layerHeight) ? Number(print.layerHeight) : 0.2,
		lineWidth: Number.isFinite(print.lineWidth) ? Number(print.lineWidth) : 0.45,
		walls: Number.isFinite(print.walls) ? Number(print.walls) : 2,
		infill: Number.isFinite(print.infill) ? Number(print.infill) : 3,
	};
}

function rememberActive(document: CadDocument): void {
	const table = document.configurations;
	if (!table?.rows.length) return;
	const row = table.rows.find((item) => item.id === table.active);
	if (row) row.values = numberMap(document.parameters);
}

function storeConfigurations(document: CadDocument, op: Extract<Op, { type: 'configurations' }>): CadDocument {
	const rows = op.rows.map((row) => ({
		id: row.id,
		name: row.name.trim().slice(0, 80),
		values: finiteNumbers(row.values),
	}));
	if (!rows.every((row) => row.name)) throw new RebuildError('A version needs a name');
	if (new Set(rows.map((row) => row.id)).size !== rows.length) throw new RebuildError('That version is already listed');
	if (!rows.length) delete document.configurations;
	else if (!rows.some((row) => row.id === op.active)) throw new RebuildError('Choose a version of this part');
	else document.configurations = { active: op.active, rows };
	if (op.parameters) document.parameters = { ...document.parameters, ...finiteNumbers(op.parameters) };
	else if (document.configurations) {
		const active = document.configurations.rows.find((row) => row.id === document.configurations?.active);
		if (active) document.parameters = { ...document.parameters, ...active.values };
	}
	return document;
}

function numberMap(values: Record<string, number | undefined>): Record<string, number> {
	const next: Record<string, number> = {};
	for (const [name, value] of Object.entries(values)) {
		if (typeof value === 'number' && Number.isFinite(value)) next[name] = value;
	}
	return next;
}

function finiteNumbers(values: Record<string, number>): Record<string, number> {
	const names = Object.keys(values);
	if (names.length > 400) throw new RebuildError('That configuration has too many numbers');
	const next: Record<string, number> = {};
	for (const name of names) {
		if (!name || name.length > 80) throw new RebuildError('A parameter name is too long');
		const value = Number(values[name]);
		if (!Number.isFinite(value)) throw new RebuildError('A configuration needs a finite number');
		next[name] = roundMeasure(value);
	}
	return next;
}

function pulledParameter(document: CadDocument, face: string): string {
	const feature = document.features.find((item) => item.id === face.split('.')[0]);
	if (!feature) return '';
	if (feature.type === 'extrude') return feature.distance || '';
	const height = (feature as Feature & { height?: string }).height;
	return height || '';
}
