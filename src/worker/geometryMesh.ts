import { cast } from 'replicad';
import { labelFace, planarIslands, sampleGroup } from '@/kernel/labelFace';
import { placementMatrix } from '@/kernel/placementMath';
import { keepsApart } from '@/kernel/solidPieces';
import { oc, THREAD_MESH, withTiming } from './geometryState';

import { extrudeEntries, loftRecord, placeShape, emptyCatalog, localGC } from './geometryShared';
import { makePrimitive } from './geometrySolid';

export function threadMesh(catalog, step = undefined) {
	if (step?.shape === 'thread') return THREAD_MESH;
	if ((catalog?.primitives || []).some((item) => item.shape === 'thread')) return THREAD_MESH;
	return undefined;
}

export function meshOf(solid, catalog, quality = undefined) {
	const linear = quality?.linear ?? 0.08;
	const angular = quality?.angular ?? 0.25;
	return withTiming('meshMs', () => meshOfTimed(solid, catalog, linear, angular));
}

/** Reads a meshed face as vertices and triangles. The viewport rebuilds normals itself. */
export function faceTriangles(face, index0, register) {
	const location = register(new oc.TopLoc_Location_1());
	const triangulation = register(oc.BRep_Tool.Triangulation(face.wrapped, location, 0));
	if (!triangulation || triangulation.IsNull()) return null;
	const transform = register(location.Transformation());
	const tri = triangulation.get();
	const vertices = [];
	for (let index = 1; index <= tri.NbNodes(); index++) {
		const point = register(register(tri.Node(index)).Transformed(transform));
		vertices.push(point.X(), point.Y(), point.Z());
	}
	const trianglesIndexes = [];
	const backward = face.orientation === 'backward';
	for (let index = 1; index <= tri.NbTriangles(); index++) {
		const triangle = register(tri.Triangle(index));
		let a = triangle.Value(1);
		let b = triangle.Value(2);
		const c = triangle.Value(3);
		if (backward) {
			const swap = a;
			a = b;
			b = swap;
		}
		trianglesIndexes.push(a - 1 + index0, b - 1 + index0, c - 1 + index0);
	}
	return { vertices, trianglesIndexes };
}

export function meshOfTimed(solid, catalog, linear, angular) {
	const [register, cleanup] = localGC();
	try {
		register(new oc.BRepMesh_IncrementalMesh_2(solid.wrapped, linear, false, angular, false));
		const positions = [];
		const indices = [];
		const groups = [];
		for (const face of solid.faces) {
			const tri = faceTriangles(face, positions.length / 3, register);
			if (!tri) continue;
			const start = indices.length;
			for (const index of tri.trianglesIndexes) indices.push(index);
			for (const value of tri.vertices) positions.push(value);
			const islands = planarIslands(positions, indices, start, tri.trianglesIndexes.length);
			if (islands.length > 1) {
				const rewritten = [];
				for (const island of islands) {
					for (const index of island) rewritten.push(indices[index], indices[index + 1], indices[index + 2]);
				}
				for (let index = 0; index < rewritten.length; index++) indices[start + index] = rewritten[index];
			}
			let offset = start;
			let joined = null;
			for (const island of islands) {
				const count = island.length * 3;
				const sample = sampleGroup(positions, indices, offset, count);
				const id = (sample ? labelFace(sample, catalog) : '') || soleName(catalog);
				if (joined && joined.id === id) joined.count += count;
				else {
					joined = { id, start: offset, count };
					groups.push(joined);
				}
				offset += count;
			}
		}
		return { positions, indices, groups: mergeFaceGroups(positions, indices, groups) };
	} finally {
		try {
			oc.BRepTools.Clean(solid.wrapped, true);
		} catch {
			// The cached solid stays. A later edit deletes it.
		}
		cleanup();
	}
}

/** Joins coplanar groups that share an edge, so a boolean split still picks as one face. */
export function mergeFaceGroups(positions, indices, groups) {
	if (groups.length < 2) return groups;

	const parent = groups.map((_, index) => index);
	const find = (index) => {
		let cursor = index;
		while (parent[cursor] !== cursor) {
			parent[cursor] = parent[parent[cursor]];
			cursor = parent[cursor];
		}
		return cursor;
	};
	const unite = (left, right) => {
		const a = find(left);
		const b = find(right);
		if (a !== b) parent[b] = a;
	};
	const pointKey = (vertex) => `${Math.round(positions[vertex * 3] * 100)},${Math.round(positions[vertex * 3 + 1] * 100)},${Math.round(positions[vertex * 3 + 2] * 100)}`;
	const samples = groups.map((group) => sampleGroup(positions, indices, group.start, group.count));
	const edges = new Map();
	groups.forEach((group, ordinal) => {
		const end = group.start + group.count;
		for (let index = group.start; index + 2 < end; index += 3) {
			const corners = [indices[index], indices[index + 1], indices[index + 2]];
			for (const pair of [[corners[0], corners[1]], [corners[1], corners[2]], [corners[2], corners[0]]]) {
				const left = pointKey(pair[0]);
				const right = pointKey(pair[1]);
				const key = left < right ? `${left}|${right}` : `${right}|${left}`;
				const list = edges.get(key) || [];
				list.push(ordinal);
				edges.set(key, list);
			}
		}
	});
	for (const list of edges.values()) {
		for (let i = 0; i < list.length; i++) {
			for (let j = i + 1; j < list.length; j++) {
				const left = samples[list[i]];
				const right = samples[list[j]];
				if (!left || !right || left.type !== 'PLANE' || right.type !== 'PLANE') continue;
				if (groups[list[i]].id !== groups[list[j]].id) continue;
				const dot = left.nx * right.nx + left.ny * right.ny + left.nz * right.nz;
				if (dot < 0.985) continue;
				const gap = Math.abs((left.x - right.x) * left.nx + (left.y - right.y) * left.ny + (left.z - right.z) * left.nz);
				if (gap > 0.05) continue;
				unite(list[i], list[j]);
			}
		}
	}
	const buckets = new Map();
	groups.forEach((group, ordinal) => {
		const root = find(ordinal);
		const list = buckets.get(root) || [];
		list.push(group);
		buckets.set(root, list);
	});

	if (buckets.size === groups.length) return groups;

	const nextIndices = [];
	const nextGroups = [];
	for (const list of buckets.values()) {
		const start = nextIndices.length;
		let count = 0;
		for (const group of list) {
			for (let index = group.start; index < group.start + group.count; index++) nextIndices.push(indices[index]);
			count += group.count;
		}
		nextGroups.push({ id: list[0].id, start, count });
	}
	indices.length = 0;
	for (const index of nextIndices) indices.push(index);
	return nextGroups;
}

/** Cuts, fuses, or intersects a solid with one tool or several. Operands are set first so the result is built once. */
export function booleanSolid(kind, a, b, timed = true) {
	const extras = Array.isArray(b) ? b : [b];
	const run = () => {
		const progress = new oc.Message_ProgressRange_1();
		const maker = kind === 'cut'
			? new oc.BRepAlgoAPI_Cut_1()
			: kind === 'intersect'
				? new oc.BRepAlgoAPI_Common_1()
				: new oc.BRepAlgoAPI_Fuse_1();
		const args = new oc.TopTools_ListOfShape_1();
		const tools = new oc.TopTools_ListOfShape_1();
		try {
			args.Append_1(a.wrapped);
			for (const extra of extras) tools.Append_1(extra.wrapped);
			maker.SetArguments(args);
			maker.SetTools(tools);
			maker.SetNonDestructive(true);
			maker.Build(progress);
			try {
				// Face unify can crack a bore when the cutter matches the tube and another solid overlaps the hole.
				maker.SimplifyResult(true, false, 1e-3);
			} catch {
				// The boolean result is already built. Simplify is only a cleanup.
			}
			const shape = maker.Shape();
			if (shape.IsNull()) {
				if (kind === 'intersect') throw new Error('Intersect needs the parts to overlap');
				throw new Error('Open CASCADE could not build that solid');
			}
			return cast(shape);
		} catch (error) {
			if (error instanceof Error && error.message === 'Intersect needs the parts to overlap') throw error;
			if (kind === 'intersect') throw new Error('Intersect needs the parts to overlap', { cause: error });
			if (error instanceof Error) throw error;
			throw new Error('Open CASCADE could not build that solid', { cause: error });
		} finally {
			try { maker.delete(); } catch { /* The result is already copied. */ }
			try { progress.delete(); } catch { /* The progress range can already be gone. */ }
			try { args.delete(); } catch { /* The argument list can already be gone. */ }
			try { tools.delete(); } catch { /* The tool list can already be gone. */ }
		}
	};
	return timed ? withTiming('booleanMs', run) : run();
}

export function soleName(catalog) {
	const busy = (catalog.extrudes?.length || 0) + (catalog.primitives?.length || 0) + (catalog.circles?.length || 0) + (catalog.fillets?.length || 0) + (catalog.chamfers?.length || 0);
	const shaped = [...(catalog.lofts || []), ...(catalog.sweeps || []), ...(catalog.revolves || [])];
	if (busy || shaped.length !== 1) return '';
	const name = String(shaped[0].name || '');
	if (!name) return '';
	return name.includes('.') ? name : `${name}.body`;
}

export function namedPieces(built, recipe) {
	const pieces = [];
	const consumed = new Set();
	const trimmed = new Set();
	const trims = [];
	const slices = [];
	const cuts = [];
	const steps = recipe.steps || [];
	const byName = new Map<string, any>(steps.map((step) => [step.name, step]));
	// A later cut hides the earlier one. The earlier cut's own cubes and chamfer have to stay out of the mesh, or they fill the hollow back in.
	const swallow = (name) => {
		const step = byName.get(name);
		if (!step) return;
		const next = [];
		if (step.op === 'diff' || step.op === 'intersect' || step.op === 'merge') {
			next.push(step.target);
			const tools = Array.isArray(step.tools) && step.tools.length ? step.tools : [step.tool];
			next.push(...tools);
		} else if ((step.op === 'fillet' || step.op === 'chamfer' || step.op === 'shell' || step.op === 'slice') && step.owner) next.push(step.owner);
		for (const child of next) {
			if (!child || consumed.has(child)) continue;
			consumed.add(child);
			swallow(child);
		}
	};
	for (const step of steps) {
		if ((step.op === 'fillet' || step.op === 'chamfer') && step.owner && built.tools.get(step.name)?.trimmed) {
			trimmed.add(step.owner);
			trims.push(step);
		}
		if (step.op === 'slice' && built.tools.get(step.name)?.piece) slices.push(step);
		if (step.op !== 'diff' && step.op !== 'intersect' && step.op !== 'merge') continue;
		if (!step.target || !built.tools.get(step.name)?.show) continue;
		cuts.push(step);
		consumed.add(step.target);
		const names = Array.isArray(step.tools) && step.tools.length ? step.tools : [step.tool];
		for (const name of names) if (name) consumed.add(name);
	}
	for (const name of consumed) swallow(name);
	const sliceRoot = (step) => built.tools.get(step.name)?.owner || step.owner || '';
	const latestSlice = new Map();
	for (const step of slices) {
		const root = sliceRoot(step);
		if (root) trimmed.add(root);
		latestSlice.set(root, step);
	}
	const underSlice = new Set();
	for (const step of slices) {
		const root = sliceRoot(step);
		if (step.owner && step.owner !== root) underSlice.add(step.owner);
		if (latestSlice.get(root) !== step) underSlice.add(step.name);
	}
	for (const step of recipe.steps) {
		if (consumed.has(step.name) || trimmed.has(step.name)) continue;
		if (step.op === 'loft') {
			const solid = built.tools.get(step.name)?.piece || null;
			if (!solid) continue;
			const catalog = emptyCatalog();
			catalog.lofts.push(loftRecord(step));
			pieces.push({ name: step.name, solid, catalog, owned: false, step });
			continue;
		}
		if ((step.op !== 'primitive' && step.op !== 'extrude') || step.mode === 'tool') continue;
		const catalog = emptyCatalog();
		let solid;
		let owned = false;
		if (step.op === 'primitive' && step.shape === 'cube') {
			catalog.primitives.push(step);
			pieces.push({ name: step.name, solid: null, catalog, owned: false, step });
			continue;
		}
		if (step.op === 'primitive') {
			// Prefer the solid from runSteps so threads are not built a second time for meshing.
			solid = built.tools.get(step.name)?.piece || null;
			if (!solid) {
				solid = placeShape(makePrimitive(step), step);
				owned = true;
			}
			catalog.primitives.push(step);
		} else {
			solid = built.tools.get(step.name)?.piece || null;
			catalog.extrudes.push(...extrudeEntries(step, step.plane === 'XY' && step.frame ? step.frame.origin[2] : 0));
		}
		if (!solid) continue;
		pieces.push({ name: step.name, solid, catalog, owned, step });
	}
	for (const step of cuts) {
		if (trimmed.has(step.name)) continue;
		const solid = built.tools.get(step.name)?.piece;
		if (!solid) continue;
		pieces.push({ name: step.name, solid, catalog: emptyCatalog(), owned: false, step });
	}
	for (const step of trims) {
		if (consumed.has(step.name) || underSlice.has(step.name) || (step.owner && consumed.has(step.owner))) continue;
		const solid = built.tools.get(step.name)?.piece;
		if (!solid) continue;
		pieces.push({ name: step.name, solid, catalog: emptyCatalog(), owned: false, step });
	}
	for (const step of slices) {
		if (underSlice.has(step.name) || consumed.has(step.name)) continue;
		const solid = built.tools.get(step.name)?.piece;
		if (!solid) continue;
		pieces.push({ name: step.name, solid, catalog: emptyCatalog(), owned: false, step });
	}
	return pieces;
}

export function meshCube(step) {
	const width = step.width ?? 20;
	const depth = step.depth ?? 20;
	const height = step.height ?? 20;
	const x = step.x || 0;
	const y = step.y || 0;
	const z = step.z || 0;
	const corner = (dx, dy, dz) => [x + dx, y + dy, z + dz];
	const points = [
		corner(0, 0, 0), corner(width, 0, 0), corner(width, depth, 0), corner(0, depth, 0),
		corner(0, 0, height), corner(width, 0, height), corner(width, depth, height), corner(0, depth, height),
	];
	const faces = [
		{ id: `${step.name}.side`, quad: [0, 1, 5, 4] },
		{ id: `${step.name}.side`, quad: [1, 2, 6, 5] },
		{ id: `${step.name}.side`, quad: [2, 3, 7, 6] },
		{ id: `${step.name}.side`, quad: [3, 0, 4, 7] },
		{ id: `${step.name}.start`, quad: [0, 3, 2, 1] },
		{ id: `${step.name}.end`, quad: [4, 5, 6, 7] },
	];
	const positions = [];
	const indices = [];
	const groups = [];
	for (const face of faces) {
		const start = indices.length;
		const base = positions.length / 3;
		for (const index of face.quad) positions.push(...points[index]);
		indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
		groups.push({ id: face.id, start, count: 6 });
	}
	return { positions, indices, groups };
}

/** Meshes each shown piece. A thread cut uses the coarser thread mesh, because the cut catalog is empty. */
export function meshNamedPieces(pieces, recipe = undefined) {
	const positions = [];
	const indices = [];
	const groups = [];
	const threaded = (recipe?.steps || []).some((step) => step.shape === 'thread');
	for (const piece of pieces) {
		const known = threadMesh(piece.catalog, piece.step);
		const cut = piece.step?.op === 'diff' || piece.step?.op === 'intersect' || piece.step?.op === 'merge' || piece.step?.op === 'fillet' || piece.step?.op === 'chamfer' || piece.step?.op === 'shell' || piece.step?.op === 'slice';
		const mesh = piece.step?.shape === 'cube'
			? meshCube(piece.step)
			: meshOf(piece.solid, piece.catalog, known || (threaded && cut ? THREAD_MESH : undefined));
		const vertexBase = positions.length / 3;
		const indexBase = indices.length;
		for (const value of mesh.positions) positions.push(value);
		for (const index of mesh.indices) indices.push(index + vertexBase);
		if (piece.owned && piece.solid) {
			try {
				piece.solid.delete();
			} catch {
				// The fresh primitive was only needed for its triangles.
			}
		}
		const fallback = `${piece.name}.body`;
		if (!mesh.groups?.length) {
			groups.push({ id: fallback, start: indexBase, count: mesh.indices.length });
			continue;
		}
		for (const group of mesh.groups) {
			const id = group.id && String(group.id).startsWith(piece.name) ? group.id : fallback;
			groups.push({ id, start: group.start + indexBase, count: group.count });
		}
	}
	return { positions, indices, groups };
}

export function meshResult(built, recipe) {
	const steps = recipe?.steps || [];
	const split = !!(recipe && (recipe.apart || keepsApart(steps)));
	const cuts = steps.some((step) => (step.op === 'diff' || step.op === 'intersect') && step.target);
	if (split || cuts) {
		const pieces = namedPieces(built, recipe);
		const loneCut = pieces.length === 1 && (pieces[0].step?.op === 'diff' || pieces[0].step?.op === 'intersect');
		if ((split && pieces.length > 1) || loneCut) return meshNamedPieces(pieces, recipe);
	}
	const mesh = meshOf(built.solid, built.catalog, threadMesh(built.catalog));
	const root = steps[steps.length - 1];
	const owner = root?.owner;
	if ((root?.op === 'fillet' || root?.op === 'chamfer') && owner) {
		const groups = mesh.groups || [];
		const ids = new Set(groups.map((group) => String(group.id || '').split('.')[0]).filter(Boolean));
		const foreign = [...ids].some((id) => id !== owner && id !== root.name);
		if (!foreign && ids.has(owner)) {
			return {
				...mesh,
				groups: groups.map((group) => {
					const [feature, role] = String(group.id || '').split('.');
					if (feature && feature !== owner) return group;
					return { ...group, id: `${root.name}.${role || 'body'}` };
				}),
			};
		}
	}
	return mesh;
}

export function copySolid(shape, placement = undefined) {
	const matrix = placementMatrix(placement || {});
	const trsf = new oc.gp_Trsf_1();
	trsf.SetValues(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5], matrix[6], matrix[7], matrix[8], matrix[9], matrix[10], matrix[11]);
	const builder = new oc.BRepBuilderAPI_Transform_2(shape.wrapped, trsf, true);
	try {
		return cast(builder.Shape());
	} finally {
		builder.delete();
		trsf.delete();
	}
}

export function compoundOf(shapes) {
	const Builder = oc.BRep_Builder || oc.TopoDS_Builder;
	const builder = new Builder();
	const compound = new oc.TopoDS_Compound();
	try {
		builder.MakeCompound(compound);
		for (const shape of shapes) builder.Add(compound, shape.wrapped);
		return cast(compound);
	} finally {
		builder.delete();
	}
}
