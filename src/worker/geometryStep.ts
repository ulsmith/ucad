import { importSTEP, importSTL } from 'replicad';
declare const Buffer: {
	from(data: string, encoding: string): Uint8Array;
};

import {
	extrudeEntries,
	worldLoop,
	loftRecord,
	circleCutter,
	placeShape,
	markJoined,
	shownSolids,
	shapedPiece,
	deleteShape,
} from './geometryShared';
import { extrudePiece, revolveLoop, sweepPath, loftLoops, makePiece, patternAround } from './geometryDraw';
import { makePrimitive } from './geometrySolid';
import { applySlice, applyShell, applyTrim } from './geometryTrim';
import { sheetPiece } from './geometrySheet';
import { booleanSolid, compoundOf } from './geometryMesh';

export function profileReach(step) {
	const world = worldLoop(step.profile, step.profileFrame);
	let reach = 0;
	for (const point of world) {
		const local = {
			x: point.x - (step.frame?.origin?.[0] || 0),
			y: point.y - (step.frame?.origin?.[1] || 0),
			z: point.z - (step.frame?.origin?.[2] || 0),
		};
		const dot = (axis) => local.x * (axis?.[0] || 0) + local.y * (axis?.[1] || 0) + local.z * (axis?.[2] || 0);
		const along = { x: dot(step.frame?.x), y: dot(step.frame?.y) };
		const off = dot(step.frame?.normal);
		let best = Infinity;
		for (let index = 1; index < step.path.length; index++) {
			best = Math.min(best, pointSegment(along, step.path[index - 1], step.path[index]));
		}
		reach = Math.max(reach, Math.hypot(best, off));
	}
	return reach || 1;
}

export function pointSegment(point, start, end) {
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const span = dx * dx + dy * dy || 1;
	const t = Math.min(1, Math.max(0, ((point.x - start.x) * dx + (point.y - start.y) * dy) / span));
	return Math.hypot(point.x - (start.x + dx * t), point.y - (start.y + dy * t));
}

export function settle(piece, step) {
	if (!piece || !(step.x || step.y || step.z || step.rx || step.ry || step.rz)) return piece;
	return placeShape(piece, step);
}

export function hideOperand(tools, name) {
	if (!name) return;
	const tool = tools.get(name);
	if (!tool) return;
	tool.show = false;
	if (tool.trimmed && tool.owner) {
		const owner = tools.get(tool.owner);
		if (owner) owner.show = false;
	}
}

export async function importSolid(step) {
	const decoded = Buffer.from(String(step.data || ''), 'base64');
	if (decoded.length < 16) throw new Error('That file is empty');
	const bytes = new Uint8Array(decoded.byteLength);
	bytes.set(decoded);
	const blob = new Blob([bytes]);
	const kind = step.format === 'step' ? 'STEP' : 'STL';
	try {
		return step.format === 'step' ? await importSTEP(blob) : await importSTL(blob);
	} catch {
		throw new Error(`Could not read that ${kind} file`);
	}
}

export async function applyStep(solid, step, tools, catalog) {
	if (step.op === 'sheet') {
		const piece = sheetPiece(step);
		tools.set(step.name, { kind: 'solid', op: 'sheet', piece, show: true });
		if (solid) return compoundOf([solid, piece]);
		return piece;
	}
	if (step.op === 'import') {
		const piece = await importSolid(step);
		tools.set(step.name, { kind: 'solid', op: 'import', piece, show: true });
		if (solid) return compoundOf([solid, piece]);
		return piece;
	}
	if (step.op === 'extrude') {
		const piece = settle(extrudePiece(step), step);
		tools.set(step.name, { kind: 'solid', op: 'extrude', loop: step.loop, height: step.height, plane: step.plane, frame: step.frame, circle: step.circle, shapes: step.shapes, extent: step.extent, reverse: step.reverse, normal: step.normal, piece, show: step.mode !== 'tool' });
		const base = step.plane === 'XY' && step.frame ? step.frame.origin[2] : 0;
		catalog.extrudes.push(...extrudeEntries(step, base));
		if (step.mode === 'tool') return solid;
		if (solid && step.mode === 'fuse') {
			markJoined(tools);
			return booleanSolid('fuse', solid, piece);
		}
		if (solid) return compoundOf([solid, piece]);
		return piece;
	}
	if (step.op === 'revolve') {
		const piece = settle(revolveLoop(step.loop, step.plane, step.axis), step);
		tools.set(step.name, { kind: 'solid', op: 'revolve', loop: step.loop, plane: step.plane, axis: step.axis });
		const radii = step.loop.map((point) => point.x);
		const heights = step.loop.map((point) => point.y);
		catalog.revolves.push({
			name: step.name,
			minR: Math.min(...radii),
			maxR: Math.max(...radii),
			minZ: Math.min(...heights),
			maxZ: Math.max(...heights),
		});
		if (!solid) return piece;
		markJoined(tools);
		return booleanSolid('fuse', solid, piece);
	}
	if (step.op === 'cut') {
		const circle = { owner: step.name, x: step.circle.x, y: step.circle.y, radius: step.circle.radius };
		tools.set(step.name, { kind: 'cut', circles: [circle], height: step.height });
		catalog.circles.push(circle);
		markJoined(tools);
		return booleanSolid('cut', solid, circleCutter(circle, step.height));
	}
	if (step.op === 'pattern') {
		markJoined(tools);
		if (step.direction === 'z') return patternAround(solid, step, tools, catalog);
		const source = tools.get(step.target);
		if (!source || source.kind !== 'cut') throw new Error(`Cannot pattern ${step.target}`);
		const circles = source.circles.map((circle) => ({ ...circle }));
		for (let index = 1; index < step.count; index++) {
			for (const circle of source.circles) {
				const copy = {
					owner: step.name,
					x: circle.x + (step.direction === 'x' ? step.spacing * index : 0),
					y: circle.y + (step.direction === 'y' ? step.spacing * index : 0),
					radius: circle.radius,
				};
				solid = booleanSolid('cut', solid, circleCutter(copy, source.height));
				circles.push(copy);
				catalog.circles.push(copy);
			}
		}
		tools.set(step.name, { kind: 'cut', circles, height: source.height });
		return solid;
	}
	if (step.op === 'mirror') {
		markJoined(tools);
		const source = tools.get(step.target);
		if (!source) throw new Error(`Cannot mirror ${step.target}`);
		if (source.kind === 'cut') {
			const circles = [];
			for (const circle of source.circles) {
				const copy = step.plane === 'YZ'
					? { owner: step.name, x: -circle.x, y: circle.y, radius: circle.radius }
					: { owner: step.name, x: circle.x, y: -circle.y, radius: circle.radius };
				solid = booleanSolid('cut', solid, circleCutter(copy, source.height));
				circles.push(copy);
				catalog.circles.push(copy);
			}
			tools.set(step.name, { kind: 'cut', circles, height: source.height });
			return solid;
		}
		return booleanSolid('fuse', solid, makePiece(source).mirror(step.plane));
	}
	if (step.op === 'sweep') {
		const piece = settle(sweepPath(step), step);
		catalog.sweeps.push(step.profile
			? { name: `${step.name}.body`, radius: profileReach(step), path: step.path, frame: step.frame }
			: { name: `${step.name}.body`, radius: step.radius, path: step.path });
		if (!solid) return piece;
		markJoined(tools);
		return booleanSolid('fuse', solid, piece);
	}
	if (step.op === 'loft') {
		const piece = settle(loftLoops(step), step);
		tools.set(step.name, { kind: 'solid', op: 'loft', piece, show: true });
		catalog.lofts.push(loftRecord(step));
		if (solid) return compoundOf([solid, piece]);
		return piece;
	}
	if (step.op === 'shell') return applyShell(solid, step, tools);
	if (step.op === 'slice') return applySlice(solid, step, tools);
	if ((step.op === 'fillet' || step.op === 'chamfer') && (step.picks?.length || step.edges === 'all')) {
		const label = step.op === 'fillet' ? 'Round' : 'Chamfer';
		return applyTrim(solid, step, tools, label);
	}
	if (step.op === 'fillet') {
		catalog.fillets.push({ radius: step.radius, atZ: step.atZ });
		markJoined(tools);
		return solid.fillet(step.radius, (finder) => finder.ofCurveType('CIRCLE').inPlane('XY', step.atZ));
	}
	if (step.op === 'chamfer') {
		try {
			catalog.chamfers.push({ atZ: step.atZ, distance: step.distance });
			markJoined(tools);
			return solid.chamfer(step.distance, (finder) => finder.ofCurveType('LINE').inPlane('XY', step.atZ));
		} catch (error) {
			if (error instanceof Error && (error.message.startsWith('Chamfer needs') || error.message.startsWith('Chamfer could not'))) throw error;
			throw new Error('Chamfer could not trim that edge', { cause: error });
		}
	}
	if (step.op === 'diff' || step.op === 'intersect' || step.op === 'merge') {
		const listed = Array.isArray(step.tools) ? step.tools : [step.tool];
		const names = listed.filter((name) => name && name !== step.target && shapedPiece(tools, name));
		const targetPiece = shapedPiece(tools, step.target);
		if (step.op === 'merge' && (targetPiece ? 1 : 0) + names.length < 2) {
			const onlyName = targetPiece ? step.target : names[0];
			const only = onlyName ? shapedPiece(tools, onlyName) : null;
			if (!only) throw new Error('Cannot merge');
			tools.set(step.name, { kind: 'solid', op: 'merge', piece: only, show: true });
			hideOperand(tools, onlyName);
			return only;
		}
		const local = !!targetPiece;
		const base = local ? targetPiece : solid;
		if (!base) throw new Error(`Cannot ${step.op}`);
		let next = base;
		const temps = [];
		const kind = step.op === 'diff' ? 'cut' : step.op === 'intersect' ? 'intersect' : 'fuse';
		try {
			if (names.length > 1) {
				const pieces = names.map((name) => {
					const piece = shapedPiece(tools, name);
					if (!piece) throw new Error(`Cannot ${step.op} ${name}`);
					return piece;
				});
				next = booleanSolid(kind, base, pieces);
			} else {
				for (const name of names) {
					const piece = shapedPiece(tools, name);
					if (!piece) throw new Error(`Cannot ${step.op} ${name}`);
					const cut = booleanSolid(kind, next, piece);
					if (next !== base) temps.push(next);
					next = cut;
				}
			}
		} catch (error) {
			for (const temp of temps) deleteShape(temp, new Set());
			throw error;
		}
		next = settle(next, step);
		tools.set(step.name, { kind: 'solid', op: step.op, piece: next, show: local, temps });
		if (!local) return next;
		hideOperand(tools, step.target);
		for (const name of names) hideOperand(tools, name);
		const shapes = shownSolids(tools);
		if (shapes.length <= 1) return shapes[0] || next;
		return compoundOf(shapes);
	}
	if (step.op === 'primitive') {
		const piece = placeShape(makePrimitive(step), step);
		tools.set(step.name, { kind: 'solid', op: 'primitive', piece, primitive: step, show: step.mode !== 'tool' });
		catalog.primitives.push(step);
		if (step.mode === 'tool') return solid || piece;
		if (solid && step.mode === 'fuse') {
			markJoined(tools);
			return booleanSolid('fuse', solid, piece);
		}
		if (solid) return compoundOf([solid, piece]);
		return piece;
	}
	throw new Error(`Unknown solid step ${step.op}`);
}
