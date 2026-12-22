import {
	Body,
	CadDocument,
	EdgePick,
	ExtrudeFeature,
	Feature,
	Parameters,
	PatternFeature,
	SketchFeature,
	SketchFrame,
} from '@/types/model';
import { isPrimitive } from '@/kernel/Graph';
import { EdgeStep, SolidRecipe, SolidStep } from '@/kernel/Geometry';
import { identityPlacement, placementMatrix } from '@/kernel/placementMath';
import { keepsApart } from '@/kernel/solidPieces';
import { partTree } from '@/kernel/partTree';
import { sketchNormal } from '@/kernel/sketchPose';
import { RebuildError } from '@/kernel/RebuildError';
import { plateLoop, sketchPath } from '@/kernel/Sketch';
import { regionLoop, sketchRegions, usesItems } from '@/kernel/SketchItems';
import { RIB_WALL, LOFT_TOP, namedFrame, sketchFrame, add } from './plateShared';
import { loftSpan, unit, dot, sub } from './plateRebuild';

export function poseOf(feature: { x?: string; y?: string; z?: string; rx?: string; ry?: string; rz?: string }, parameters: Parameters) {
	const read = (key?: string) => (key ? Number(parameters[key]) || 0 : 0);
	const pose = { x: read(feature.x), y: read(feature.y), z: read(feature.z), rx: read(feature.rx), ry: read(feature.ry), rz: read(feature.rz) };
	if (!pose.x && !pose.y && !pose.z && !pose.rx && !pose.ry && !pose.rz) return {};
	return pose;
}

export function posePoint(point: number[], pose: { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number }, direction: boolean): [number, number, number] {
	let x = point[0] || 0;
	let y = point[1] || 0;
	let z = point[2] || 0;
	const turn = (degrees: number | undefined, axis: 'x' | 'y' | 'z') => {
		if (!degrees) return;
		const rad = (degrees * Math.PI) / 180;
		const c = Math.cos(rad);
		const s = Math.sin(rad);
		if (axis === 'x') {
			const nextY = y * c - z * s;
			const nextZ = y * s + z * c;
			y = nextY;
			z = nextZ;
		} else if (axis === 'y') {
			const nextX = x * c + z * s;
			const nextZ = -x * s + z * c;
			x = nextX;
			z = nextZ;
		} else {
			const nextX = x * c - y * s;
			const nextY = x * s + y * c;
			x = nextX;
			y = nextY;
		}
	};
	turn(pose.rx, 'x');
	turn(pose.ry, 'y');
	turn(pose.rz, 'z');
	if (!direction) {
		x += pose.x || 0;
		y += pose.y || 0;
		z += pose.z || 0;
	}
	return [x, y, z];
}

export function sliceAxis(parameters: Parameters, id: string): 'x' | 'y' | 'z' {
	const code = Number(parameters[`${id}.axis`]);
	if (code === 0) return 'x';
	if (code === 1) return 'y';
	return 'z';
}

/** Degrees from start to end, turning counter-clockwise. A full turn is 360. */
export function wedgeSpan(start: number, end: number): number {
	const raw = end - start;
	if (!Number.isFinite(raw)) return 0;
	if (Math.abs(raw) >= 360) return 360;
	return ((raw % 360) + 360) % 360;
}

export function shellLimit(feature: Feature, parameters: Parameters): number {
	if (feature.type === 'extrude') {
		const height = Number(parameters[feature.distance]) || 0;
		return feature.extent === 'both' ? height * 2 : height;
	}
	if (!isPrimitive(feature)) return 0;
	const values = [feature.width, feature.depth, feature.height, feature.radius]
		.map((key) => (key ? Number(parameters[key]) : 0))
		.filter((value) => value > 0);
	return values.length ? Math.min(...values) : 0;
}

export type CircleSpec = { x: number; y: number; radius: number };

export type Compiled = {
	recipe: SolidRecipe;
	faces: { id: string; feature: string; role: string }[];
	edges: { id: string; feature: string; role: string }[];
};

export function compile(document: CadDocument, parameters: Parameters, source?: CadDocument, host?: Body['placement']): Compiled {
	const faces: Compiled['faces'] = [];
	const edges: Compiled['edges'] = [];
	const knownFaces = new Set<string>();
	const knownEdges = new Set<string>();
	const steps: SolidStep[] = [];
	const circles = new Map<string, CircleSpec[]>();
	let base: { x: number; y: number }[] | null = null;
	let extruded = 0;

	const sketches = document.features.filter((feature): feature is SketchFeature => feature.type === 'sketch');
	for (const feature of document.features) {
		if (feature.type === 'merge') {
			rememberEdge(knownEdges, feature.id);
			const tools = feature.tools?.length ? feature.tools : [feature.tool];
			steps.push({ op: 'merge', name: feature.id, tool: feature.tool, tools, target: feature.target });
			continue;
		}
		if (feature.type === 'sketch') continue;
		if (feature.type === 'extrude') {
			const sketch = requireSketch((source || document).features.filter((item): item is SketchFeature => item.type === 'sketch'), feature.sketch);
			const itemized = usesItems(sketch);
			const shapes = itemized ? sketchRegions(sketch, parameters) : undefined;
			if (shapes && !shapes.length) throw new RebuildError(`${sketch.id} has no closed shape to extrude`);
			const circle = itemized ? undefined : sketch.entities.find((entity) => entity.type === 'circle');
			const outer = itemized ? undefined : sketch.profiles.find((profile) => profile.role === 'outer' && profile.entities.length >= 3);
			const loop = outer ? plateLoop(sketch) : [];
			if (loop.length && !base) base = loop;
			const mode = feature.mode || (extruded > 0 ? 'fuse' : 'new');
			if (mode !== 'tool') extruded += 1;
			const plane = featurePlane(sketch);
			const reach = feature.extent === 'face'
				? faceReach(source || document, parameters, sketch, feature.until || '', host || identityPlacement(), new Set([feature.id]), feature.toward)
				: { height: measureParam(parameters, feature.distance), reverse: false };
			const height = reach.height;
			const taper = Number(parameters[`${feature.id}.draft`]);
			const draft = Number.isFinite(taper) ? taper : 0;
			if (Math.abs(draft) > 60) throw new RebuildError('Draft has to stay within 60 degrees');
			steps.push({
				op: 'extrude',
				name: feature.id,
				loop,
				height,
				mode,
				plane,
				frame: sketchFrame(sketch, parameters),
				extent: feature.extent === 'both' ? 'both' : 'one',
				reverse: reach.reverse,
				normal: sketchFrame(sketch, parameters)?.normal || sketchNormal(sketch),
				circle: !outer && circle && circle.type === 'circle' ? circleOf(sketches, circle.id) : undefined,
				shapes,
				...(Math.abs(draft) > 0.05 ? { draft } : {}),
				...poseOf(feature, parameters),
			});
			if (mode !== 'tool') {
				const end = `${feature.id}.end`;
				const start = `${feature.id}.start`;
				faces.push({ id: end, feature: feature.id, role: 'end' }, { id: start, feature: feature.id, role: 'start' });
				knownFaces.add(end);
				knownFaces.add(start);
				rememberEdge(knownEdges, feature.id);
				if (mode === 'fuse') {
					const crest = `${feature.id}.crest`;
					edges.push({ id: crest, feature: feature.id, role: 'crest' });
					knownEdges.add(crest);
				}
			}
			continue;
		}
		if (feature.type === 'revolve') {
			const loop = profileLoop(requireSketch(sketches, feature.sketch), parameters);
			if (loop.some((point) => point.x <= 0)) throw new RebuildError('A revolve profile has to sit off the axis');
			steps.push({ op: 'revolve', name: feature.id, loop, plane: 'XZ', axis: [0, 0, 1], mode: 'fuse', ...poseOf(feature, parameters) });
			continue;
		}
		if (feature.type === 'hole' || feature.type === 'cut') {
			requireRecipe(feature.face, knownFaces, 'face');
			const circle = circleOf(sketches, feature.profile);
			const owner = extrudeById(document.features, feature.face.split('.')[0]);
			const height = measureParam(parameters, owner.distance);
			steps.push({ op: 'cut', name: feature.id, circle, height });
			circles.set(feature.id, [circle]);
			const wall = `${feature.id}.wall`;
			const rim = `${feature.id}.rim`;
			faces.push({ id: wall, feature: feature.id, role: 'wall' });
			edges.push({ id: rim, feature: feature.id, role: 'rim' });
			knownFaces.add(wall);
			knownEdges.add(rim);
			continue;
		}
		if (feature.type === 'pattern') {
			const spacing = measureParam(parameters, feature.spacing);
			if (!Number.isInteger(feature.count) || feature.count < 2 || feature.count > 12) {
				throw new RebuildError('A pattern needs between 2 and 12 copies');
			}
			if (feature.direction === 'z') {
				if (spacing <= 0 || spacing >= 360) throw new RebuildError('Circular spacing is an angle around Z');
				steps.push({ op: 'pattern', name: feature.id, target: feature.feature, count: feature.count, spacing, direction: 'z' });
				continue;
			}
			const source = circles.get(feature.feature);
			if (!source?.length) throw new RebuildError(`Cannot pattern ${feature.feature}`);
			if (spacing <= source[0].radius * 2) throw new RebuildError('Pattern spacing has to clear the hole');
			const made = spread(source, feature, spacing);
			circles.set(feature.id, made);
			steps.push({ op: 'pattern', name: feature.id, target: feature.feature, count: feature.count, spacing, direction: feature.direction });
			continue;
		}
		if (feature.type === 'mirror') {
			const source = circles.get(feature.feature);
			if (!source?.length) {
				const solid = document.features.find((item) => item.id === feature.feature && (item.type === 'extrude' || item.type === 'revolve' || isPrimitive(item)));
				if (!solid) throw new RebuildError(`Cannot mirror ${feature.feature}`);
			} else {
				circles.set(feature.id, source.map((circle) => (feature.plane === 'yz' ? { ...circle, x: -circle.x } : { ...circle, y: -circle.y })));
			}
			steps.push({ op: 'mirror', name: feature.id, target: feature.feature, plane: feature.plane === 'yz' ? 'YZ' : 'XZ' });
			continue;
		}
		if ((feature.type === 'fillet' || feature.type === 'chamfer') && feature.edges?.length) {
			requireRecipe(feature.edge, knownEdges, 'edge');
			const owner = feature.edge.split('.')[0];
			const picks = feature.edges.map((pick) => trimPick(pick, parameters));
			if (feature.type === 'fillet') steps.push({ op: 'fillet', name: feature.id, radius: 0, atZ: 0, picks, owner });
			else steps.push({ op: 'chamfer', name: feature.id, distance: 0, atZ: 0, picks, owner });
			continue;
		}
		if (feature.type === 'fillet') {
			requireRecipe(feature.edge, knownEdges, 'edge');
			const radius = measureParam(parameters, feature.radius);
			if (feature.edge.endsWith('.edge')) {
				const ownerFeature = document.features.find((item) => item.id === feature.edge.split('.')[0]);
				const span = ownerFeature ? trimSpan(ownerFeature, parameters) : 0;
				if (span > 0 && radius >= span / 2) throw new RebuildError('Round has to be smaller than the solid');
				steps.push({ op: 'fillet', name: feature.id, radius, atZ: 0, edges: 'all', owner: feature.edge.split('.')[0] });
				continue;
			}
			const ownerId = feature.edge.split('.')[0];
			const circle = circles.get(ownerId)?.[0];
			if (!circle) throw new RebuildError('Fillet needs the hole it trims');
			const owner = document.features.find((item) => item.id === ownerId);
			const hostId = owner && (owner.type === 'hole' || owner.type === 'cut') ? owner.face.split('.')[0] : ownerId;
			const atZ = solidHeight(document.features, hostId, parameters);
			if (radius >= atZ || radius >= circle.radius) {
				throw new RebuildError('Fillet radius has to be smaller than the thickness and half the hole');
			}
			steps.push({ op: 'fillet', name: feature.id, radius, atZ });
			continue;
		}
		if (feature.type === 'chamfer') {
			requireRecipe(feature.edge, knownEdges, 'edge');
			const distance = measureParam(parameters, feature.distance);
			if (feature.edge.endsWith('.edge')) {
				const ownerFeature = document.features.find((item) => item.id === feature.edge.split('.')[0]);
				const span = ownerFeature ? trimSpan(ownerFeature, parameters) : 0;
				if (span > 0 && distance >= span / 2) throw new RebuildError('Chamfer has to be smaller than the edge it trims');
				steps.push({ op: 'chamfer', name: feature.id, distance, atZ: 0, edges: 'all', owner: feature.edge.split('.')[0] });
				continue;
			}
			const owner = extrudeById(document.features, feature.edge.split('.')[0]);
			const atZ = measureParam(parameters, owner.distance);
			if (distance >= atZ || (owner.distance === 'rib' && distance >= RIB_WALL / 2)) throw new RebuildError('Chamfer has to be smaller than the edge it trims');
			steps.push({ op: 'chamfer', name: feature.id, distance, atZ });
			continue;
		}
		if (feature.type === 'sheet') {
			const sketch = requireSketch((source || document).features.filter((item): item is SketchFeature => item.type === 'sketch'), feature.sketch);
			const shapes = usesItems(sketch) ? sketchRegions(sketch, parameters) : undefined;
			if (shapes && !shapes.length) throw new RebuildError(`${sketch.id} has no closed shape to make a sheet`);
			const loop = profileLoop(sketch, parameters);
			if (loop.length < 3) throw new RebuildError('A sheet needs a closed profile');
			const xs = loop.map((point) => point.x);
			const min = Math.min(...xs);
			const max = Math.max(...xs);
			const span = max - min;
			const thickness = measureParam(parameters, feature.thickness);
			if (thickness >= span) throw new RebuildError('The sheet has to be thinner than the sketch');
			const bends = feature.flat ? [] : feature.bends.map((bend) => {
				const at = Number(parameters[bend.at]);
				const angle = Number(parameters[bend.angle]);
				const radius = Number(parameters[bend.radius]);
				if (!Number.isFinite(at) || at <= min + thickness * 0.25 || at >= max - thickness * 0.25) throw new RebuildError('The bend has to sit on the sheet');
				if (!Number.isFinite(angle) || Math.abs(angle) > 170) throw new RebuildError('A bend stays within 170 degrees');
				if (!Number.isFinite(radius) || radius < 0 || radius > span / 2) throw new RebuildError('The bend radius has to stay smaller than the sheet');
				return { at, angle, radius };
			});
			steps.push({
				op: 'sheet',
				name: feature.id,
				loop,
				height: thickness,
				bends,
				flat: !!feature.flat,
				shapes,
				plane: featurePlane(sketch),
				frame: sketchFrame(sketch, parameters),
				normal: sketchFrame(sketch, parameters)?.normal || sketchNormal(sketch),
			});
			faces.push({ id: `${feature.id}.body`, feature: feature.id, role: 'body' });
			continue;
		}
		if (feature.type === 'import') {
			steps.push({ op: 'import', name: feature.id, format: feature.format, data: feature.data });
			faces.push({ id: `${feature.id}.body`, feature: feature.id, role: 'body' });
			continue;
		}
		if (feature.type === 'shell') {
			requireRecipe(feature.face, knownFaces, 'face');
			const owner = document.features.find((item) => item.id === feature.face.split('.')[0]);
			if (!owner) throw new RebuildError('Shell needs the solid it opens');
			const role = feature.face.endsWith('.start') ? 'start' : 'end';
			const opening = localPlanes(source || document, parameters, owner, role, new Set());
			const plane = opening[0];
			if (!plane) throw new RebuildError('Shell opens a flat face. This shape has none.');
			const wall = measureParam(parameters, feature.wall);
			const limit = shellLimit(owner, parameters);
			if (limit > 0 && wall >= limit / 2) throw new RebuildError('The wall has to be thinner than the solid');
			const pose = poseOf(owner.type === 'extrude' || isPrimitive(owner) ? owner : {}, parameters);
			steps.push({
				op: 'shell',
				name: feature.id,
				thickness: wall,
				at: posePoint(plane.point, pose, false),
				normal: posePoint(plane.normal, pose, true),
				owner: owner.id,
			});
			continue;
		}
		if (feature.type === 'slice') {
			const owner = document.features.find((item) => item.id === feature.target);
			if (!owner) throw new RebuildError('Slice needs the solid it cuts');
			const start = Number(parameters[feature.start]);
			const end = Number(parameters[feature.end]);
			if (!Number.isFinite(start) || !Number.isFinite(end)) throw new RebuildError('Slice angles have to be numbers');
			const span = wedgeSpan(start, end);
			if (!(span > 0.05)) throw new RebuildError('The slice has to be an angle between the start and the end');
			if (span >= 359.95) throw new RebuildError('A slice stays under a full turn');
			steps.push({
				op: 'slice',
				name: feature.id,
				owner: feature.target,
				axis: sliceAxis(parameters, feature.id),
				start,
				end,
				pivot: {
					x: Number(parameters[`${feature.id}.px`]) || 0,
					y: Number(parameters[`${feature.id}.py`]) || 0,
					z: Number(parameters[`${feature.id}.pz`]) || 0,
				},
			});
			continue;
		}
		if (feature.type === 'sweep') {
			const sketch = requireSketch(sketches, feature.sketch);
			const recipe = sketch.points.some((item) => item.id === 'a');
			const path = recipe ? hookPath(parameters.width, parameters.thickness) : sketchPath(sketch);
			if (feature.profile) {
				const profile = requireSketch(sketches, feature.profile);
				const loop = profileLoop(profile, parameters);
				if (loop.length < 3) throw new RebuildError('Sweep needs a closed profile');
				const pathFrame = sketchFrame(sketch, parameters) || namedFrame(sketch.plane);
				const profileFrame = sketchFrame(profile, parameters) || namedFrame(profile.plane);
				profileFacesPath(path, pathFrame, profileFrame);
				steps.push({ op: 'sweep', name: feature.id, path, frame: pathFrame, profile: loop, profileFrame, ...poseOf(feature, parameters) });
			} else {
				const radius = measureParam(parameters, feature.radius || '');
				if (recipe && (radius < 0.8 || radius > parameters.thickness * 0.4 || radius > parameters.width * 0.15)) {
					throw new RebuildError('The swept profile has to stay smaller than the path');
				}
				steps.push({ op: 'sweep', name: feature.id, path, radius, plane: 'XZ', ...poseOf(feature, parameters) });
			}
			faces.push({ id: `${feature.id}.body`, feature: feature.id, role: 'body' });
			continue;
		}
		if (feature.type === 'loft') {
			const height = measureParam(parameters, feature.distance);
			const pool = (source || document).features.filter((item): item is SketchFeature => item.type === 'sketch');
			const bottomSketch = requireSketch(pool, feature.sketches[0]);
			const topSketch = requireSketch(pool, feature.sketches[feature.sketches.length - 1]);
			const bottom = feature.distance === 'thickness' ? rectangleLoop(parameters.width, parameters.depth) : profileLoop(bottomSketch, parameters);
			const top = feature.distance === 'thickness' ? rectangleLoop(parameters.width * LOFT_TOP, parameters.depth * LOFT_TOP) : profileLoop(topSketch, parameters);
			if (feature.distance === 'thickness' && (parameters.width < 8 || parameters.depth < 8)) throw new RebuildError('A loft needs a base wider than 8 mm');
			const rail = feature.guide && feature.distance !== 'thickness' ? railOf(requireSketch(pool, feature.guide), parameters) : undefined;
			const sections = (feature.sketches.length > 2 || rail) && feature.distance !== 'thickness'
				? feature.sketches.map((id) => {
					const sketch = requireSketch(pool, id);
					const loop = profileLoop(sketch, parameters);
					if (loop.length < 3) throw new RebuildError('A loft needs a closed profile');
					return { loop, frame: sketchFrame(sketch, parameters) || namedFrame(sketch.plane) };
				})
				: undefined;
			const span = feature.distance === 'thickness' || sections ? null : loftSpan(bottomSketch, topSketch, parameters);
			if (sections && rail) steps.push({ op: 'loft', name: feature.id, bottom, top, height, sections, rail: rail.path, railFrame: rail.frame, ...poseOf(feature, parameters) });
			else if (sections) steps.push({ op: 'loft', name: feature.id, bottom, top, height, sections, ...poseOf(feature, parameters) });
			else if (span) steps.push({ op: 'loft', name: feature.id, bottom, top, height: span.height, frames: span.frames, ...poseOf(feature, parameters) });
			else steps.push({ op: 'loft', name: feature.id, bottom, top, height, ...poseOf(feature, parameters) });
			faces.push({ id: `${feature.id}.body`, feature: feature.id, role: 'body' });
			continue;
		}
		if (feature.type === 'diff' || feature.type === 'intersect') {
			const tools = feature.tools?.length ? feature.tools : [feature.tool];
			steps.push({ op: feature.type, name: feature.id, tool: feature.tool, tools, target: feature.target });
			faces.push({ id: `${feature.id}.body`, feature: feature.id, role: 'body' });
			rememberEdge(knownEdges, feature.id);
			continue;
		}
		if (isPrimitive(feature)) {
			const width = feature.width ? measureParam(parameters, feature.width) : undefined;
			const depth = feature.depth ? measureParam(parameters, feature.depth) : undefined;
			const height = feature.height ? measureParam(parameters, feature.height) : undefined;
			const radius = feature.type === 'cone' ? coneSize(parameters, feature.radius, 12, 'Bottom radius') : feature.radius ? measureParam(parameters, feature.radius) : undefined;
			const inner = feature.type === 'cone' ? coneSize(parameters, feature.inner, 0, 'Top radius') : feature.inner ? measureParam(parameters, feature.inner) : undefined;
			const oval = (feature.type === 'cylinder' || feature.type === 'sphere' || feature.type === 'cone' || feature.type === 'tube') && Number(parameters[`${feature.id}.oval`]) > 0;
			const radiusY = !oval ? undefined : feature.type === 'cone' ? coneSize(parameters, `${feature.id}.radiusY`, radius ?? 12, 'Bottom radius Y') : positiveOr(parameters, `${feature.id}.radiusY`, radius);
			const innerY = !oval || (feature.type !== 'cone' && feature.type !== 'tube') ? undefined : feature.type === 'cone' ? coneSize(parameters, `${feature.id}.innerY`, inner ?? 0, 'Top radius Y') : positiveOr(parameters, `${feature.id}.innerY`, inner);
			if (feature.type === 'cone' && Math.max(radius ?? 0, inner ?? 0, radiusY ?? 0, innerY ?? 0) < 0.4) throw new RebuildError('A cone needs a radius of at least 0.4 mm');
			if (feature.type === 'pyramid' && (radius ?? 0) < 0.4) throw new RebuildError('A pyramid needs a radius of at least 0.4 mm');
			const sides = feature.sides ? Math.round(Number(parameters[feature.sides])) : undefined;
			if (sides !== undefined && !(sides >= 3 && sides <= 64)) throw new RebuildError(feature.type === 'pyramid' ? 'A pyramid needs 3 to 64 sides' : 'A prism needs 3 to 64 sides');
			if (feature.type === 'tube' && inner !== undefined && radius !== undefined && inner >= radius) throw new RebuildError('A tube needs a thinner wall');
			if (feature.type === 'tube' && oval && innerY !== undefined && radiusY !== undefined && innerY >= radiusY) throw new RebuildError('A tube needs a thinner wall');
			if (feature.type === 'torus' && inner !== undefined && radius !== undefined && inner >= radius) throw new RebuildError('A torus tube has to be smaller than the ring');
			const pitch = feature.pitch ? measureParam(parameters, feature.pitch) : undefined;
			const starts = feature.type === 'thread' ? threadCount(parameters[`${feature.id}.starts`]) : undefined;
			if (feature.type === 'thread') checkThread(radius, height, pitch, depth, starts);
			const mode = feature.mode || 'new';
			steps.push({
				op: 'primitive',
				name: feature.id,
				shape: feature.type,
				mode,
				width,
				depth,
				height,
				radius,
				inner,
				...(oval ? { oval: 1, radiusY, ...(innerY !== undefined ? { innerY } : {}) } : {}),
				...(pitch !== undefined ? { pitch } : {}),
				...(feature.type === 'thread' ? { form: Number(parameters[`${feature.id}.form`]) || 0, hand: Number(parameters[`${feature.id}.hand`]) < 0 ? -1 : 1, starts } : {}),
				...(sides !== undefined ? { sides } : {}),
				x: feature.x ? Number(parameters[feature.x]) || 0 : 0,
				y: feature.y ? Number(parameters[feature.y]) || 0 : 0,
				z: feature.z ? Number(parameters[feature.z]) || 0 : 0,
				rx: feature.rx ? Number(parameters[feature.rx]) || 0 : 0,
				ry: feature.ry ? Number(parameters[feature.ry]) || 0 : 0,
				rz: feature.rz ? Number(parameters[feature.rz]) || 0 : 0,
			});
			if (mode !== 'tool') {
				const cap = feature.type === 'sphere' || feature.type === 'torus' ? 'body' : 'end';
				const id = `${feature.id}.${cap}`;
				faces.push({ id, feature: feature.id, role: cap });
				knownFaces.add(id);
				rememberEdge(knownEdges, feature.id);
				if (cap === 'end') {
					knownFaces.add(`${feature.id}.start`);
					faces.push({ id: `${feature.id}.start`, feature: feature.id, role: 'start' });
				}
			}
			continue;
		}
		const leftover: never = feature;
		throw new RebuildError(`Cannot build ${(leftover as Feature).type}`);
	}

	if (base) {
		for (const group of circles.values()) {
			for (const circle of group) {
				if (!circleInside(base, circle)) throw new RebuildError('Hole has to sit inside the plate');
			}
		}
	}
	const rib = document.features.find((feature) => feature.type === 'extrude' && feature.distance === 'rib');
	if (rib && parameters.rib !== undefined && parameters.rib <= parameters.thickness) {
		throw new RebuildError('The rib has to stand above the base');
	}
	const tree = partTree(document);
	const present = new Set(steps.map((step) => step.name));
	const rooted: typeof steps = [];
	for (const step of steps) {
		const inputs = (tree.children.get(step.name) || []).filter((id: string) => present.has(id));
		if (inputs.length) (step as { inputs?: string[] }).inputs = inputs;
		if (step.op === 'diff' || step.op === 'intersect' || step.op === 'merge') {
			const tools = (step.tools || [step.tool]).filter((id): id is string => !!id && id !== step.target && present.has(id));
			const targetOk = !!step.target && present.has(step.target);
			if (step.op !== 'merge') {
				if (!targetOk || !tools.length) continue;
				step.tools = tools;
				step.tool = tools[0];
			} else {
				const members = [...(targetOk && step.target ? [step.target] : []), ...tools];
				if (!members.length) continue;
				if (!targetOk) step.target = tools[0];
				const rest = (targetOk ? tools : tools.slice(1)).filter((id) => id !== step.target);
				step.tools = rest;
				const tool = rest[0] || step.target;
				if (tool) step.tool = tool;
			}
		}
		rooted.push(step);
	}
	return { recipe: keepsApart(rooted) ? { steps: rooted, apart: true, meshRev: 4 } : { steps: rooted }, faces, edges };
}

export function sketchOrigin(sketch: SketchFeature, parameters: Parameters): number[] {
	const frame = sketchFrame(sketch, parameters);
	if (frame?.origin) return [...frame.origin];
	return sketch.plane === 'face' && sketch.frame?.origin ? [...sketch.frame.origin] : [0, 0, 0];
}

export function railOf(sketch: SketchFeature, parameters: Parameters): { path: { x: number; y: number; sagitta?: number; bias?: number }[]; frame: SketchFrame } {
	const closed = usesItems(sketch)
		? sketchRegions(sketch, parameters).length > 0
		: sketch.profiles.some((profile) => profile.role === 'outer' && profile.entities.length >= 3);
	if (closed) throw new RebuildError('A guide rail has to be an open path');
	let path;
	try {
		path = sketchPath(sketch);
	} catch {
		throw new RebuildError('A guide rail needs an open path');
	}
	if (path.length < 2) throw new RebuildError('A guide rail needs an open path');
	return { path, frame: sketchFrame(sketch, parameters) || namedFrame(sketch.plane) };
}

export function scale(vector: number[], factor: number): number[] {
	return [vector[0] * factor, vector[1] * factor, vector[2] * factor];
}

export function applyPoint(placement: Body['placement'] | undefined, point: number[]): number[] {
	const matrix = placementMatrix(placement);
	const x = point[0] || 0;
	const y = point[1] || 0;
	const z = point[2] || 0;
	return [
		matrix[0] * x + matrix[1] * y + matrix[2] * z + matrix[3],
		matrix[4] * x + matrix[5] * y + matrix[6] * z + matrix[7],
		matrix[8] * x + matrix[9] * y + matrix[10] * z + matrix[11],
	];
}

export function unapplyPoint(placement: Body['placement'] | undefined, point: number[]): number[] {
	const matrix = placementMatrix(placement);
	const x = (point[0] || 0) - matrix[3];
	const y = (point[1] || 0) - matrix[4 + 3];
	const z = (point[2] || 0) - matrix[8 + 3];
	return [
		matrix[0] * x + matrix[4] * y + matrix[8] * z,
		matrix[1] * x + matrix[5] * y + matrix[9] * z,
		matrix[2] * x + matrix[6] * y + matrix[10] * z,
	];
}

export function featureShift(feature: Feature, parameters: Parameters): Body['placement'] {
	const read = (key?: string) => key ? Number(parameters[key]) || 0 : 0;
	const record = feature as Feature & { x?: string; y?: string; z?: string; rx?: string; ry?: string; rz?: string };
	return { x: read(record.x), y: read(record.y), z: read(record.z), rx: read(record.rx), ry: read(record.ry), rz: read(record.rz) };
}

export function faceReach(document: CadDocument, parameters: Parameters, sketch: SketchFeature, until: string, host: Body['placement'], stack: Set<string>, toward?: [number, number, number]): { height: number; reverse: boolean } {
	const dotAt = until.lastIndexOf('.');
	if (dotAt < 1) throw new RebuildError('Pick a flat face to extrude to');
	const featureId = until.slice(0, dotAt);
	const role = until.slice(dotAt + 1);
	const feature = document.features.find((item) => item.id === featureId);
	if (!feature) throw new RebuildError('Pick a flat face to extrude to');
	const planes = localPlanes(document, parameters, feature, role, stack);
	const owner = document.bodies.find((body) => body.features.includes(featureId));
	const placed = planes.map((plane) => {
		const shifted = applyPoint(featureShift(feature, parameters), plane.point);
		const shiftedNormal = sub(applyPoint(featureShift(feature, parameters), plane.normal), applyPoint(featureShift(feature, parameters), [0, 0, 0]));
		return {
			point: applyPoint(owner?.placement, shifted),
			normal: unit(sub(applyPoint(owner?.placement, shiftedNormal), applyPoint(owner?.placement, [0, 0, 0]))),
		};
	});
	let chosen = placed[0];
	if (placed.length > 1) {
		if (!toward) throw new RebuildError('Click the side you want the extrude to reach');
		const aim = unit(toward);
		chosen = placed.reduce((best, plane) => dot(plane.normal, aim) > dot(best.normal, aim) ? plane : best);
	}
	const point = unapplyPoint(host, chosen.point);
	const normal = unit(sub(unapplyPoint(host, add(chosen.point, chosen.normal)), unapplyPoint(host, chosen.point)));
	const direction = unit(sketchFrame(sketch, parameters)?.normal || sketchNormal(sketch));
	if (Math.abs(dot(normal, direction)) < 0.7) throw new RebuildError('That face does not face the sketch');
	const signed = dot(sub(point, sketchOrigin(sketch, parameters)), direction);
	if (Math.abs(signed) < 0.05) throw new RebuildError('That face is on the sketch');
	return { height: Math.abs(signed), reverse: signed < 0 };
}

export function localPlanes(document: CadDocument, parameters: Parameters, feature: Feature, role: string, stack: Set<string>): { point: number[]; normal: number[] }[] {
	if (feature.type === 'extrude') {
		if (stack.has(feature.id)) throw new RebuildError('Those extrudes stop on each other');
		const sketch = document.features.find((item): item is SketchFeature => item.type === 'sketch' && item.id === feature.sketch);
		if (!sketch) throw new RebuildError('Pick a flat face to extrude to');
		const origin = sketchOrigin(sketch, parameters);
		const normal = unit(sketchFrame(sketch, parameters)?.normal || sketchNormal(sketch));
		const height = feature.extent === 'face'
			? faceReach(document, parameters, sketch, feature.until || '', document.bodies.find((body) => body.features.includes(feature.id))?.placement || identityPlacement(), new Set([...stack, feature.id]), feature.toward).height
			: measureParam(parameters, feature.distance);
		if (role === 'end') return [{ point: add(origin, scale(normal, height)), normal }];
		if (role === 'start') {
			const down = feature.extent === 'both';
			return [{ point: down ? add(origin, scale(normal, -height)) : origin, normal: scale(normal, -1) }];
		}
		throw new RebuildError('That face does not face the sketch');
	}
	if (!isPrimitive(feature) || feature.type === 'sphere' || feature.type === 'torus') throw new RebuildError('Extrude to a face needs a flat face');
	const width = feature.width ? measureParam(parameters, feature.width) : 20;
	const depth = feature.depth ? measureParam(parameters, feature.depth) : 20;
	const height = feature.height ? measureParam(parameters, feature.height) : 20;
	if (role === 'end') return [{ point: [0, 0, height], normal: [0, 0, 1] }];
	if (role === 'start') return [{ point: [0, 0, 0], normal: [0, 0, -1] }];
	if (role === 'side' && feature.type === 'cube') {
		return [
			{ point: [width / 2, 0, height / 2], normal: [1, 0, 0] },
			{ point: [-width / 2, 0, height / 2], normal: [-1, 0, 0] },
			{ point: [0, depth / 2, height / 2], normal: [0, 1, 0] },
			{ point: [0, -depth / 2, height / 2], normal: [0, -1, 0] },
		];
	}
	throw new RebuildError('Extrude to a face needs a flat face');
}

export function featurePlane(sketch: SketchFeature): 'XY' | 'XZ' | 'YZ' | 'FACE' {
	if (sketch.plane === 'yz') return 'YZ';
	if (sketch.plane === 'xz') return 'XZ';
	if (sketch.plane === 'face') return 'FACE';
	return 'XY';
}

export function spread(source: CircleSpec[], feature: PatternFeature, spacing: number): CircleSpec[] {
	const made = source.map((circle) => ({ ...circle }));
	for (let index = 1; index < feature.count; index++) {
		for (const circle of source) {
			made.push({
				x: circle.x + (feature.direction === 'x' ? spacing * index : 0),
				y: circle.y + (feature.direction === 'y' ? spacing * index : 0),
				radius: circle.radius,
			});
		}
	}
	return made;
}

export function hookPath(width: number, thickness: number): { x: number; y: number; sagitta?: number }[] {
	const run = Math.max(width, 8);
	const rise = Math.max(thickness, 4);
	const sagitta = Math.round(Math.min(rise * 0.45, run * 0.16) * 100) / 100;
	return [
		{ x: 0, y: 0 },
		{ x: Math.round(run * 0.62 * 100) / 100, y: 0 },
		{ x: run, y: rise, sagitta },
	];
}

export function rectangleLoop(width: number, depth: number) {
	const halfWidth = width / 2;
	const halfDepth = depth / 2;
	return [
		{ x: -halfWidth, y: -halfDepth },
		{ x: halfWidth, y: -halfDepth },
		{ x: halfWidth, y: halfDepth },
		{ x: -halfWidth, y: halfDepth },
	];
}

export function profileFacesPath(path: { x: number; y: number }[], pathFrame: SketchFrame, profileFrame: SketchFrame): void {
	const start = placedPoint(pathFrame, path[0]);
	const next = path.slice(1).find((point) => Math.hypot(point.x - path[0].x, point.y - path[0].y) > 0.2);
	if (!next) throw new RebuildError('Sweep needs a path');
	const tangent = unit(sub(placedPoint(pathFrame, next), start));
	const normal = unit(profileFrame.normal);
	if (Math.abs(dot(tangent, normal)) < 0.85) throw new RebuildError('Put the profile across the path');
}

export function placedPoint(frame: SketchFrame, point: { x: number; y: number }): number[] {
	const origin = frame.origin || [0, 0, 0];
	return [
		origin[0] + frame.x[0] * point.x + frame.y[0] * point.y,
		origin[1] + frame.x[1] * point.x + frame.y[1] * point.y,
		origin[2] + frame.x[2] * point.x + frame.y[2] * point.y,
	];
}

export function profileLoop(sketch: SketchFeature, parameters: Parameters): { x: number; y: number; sagitta?: number }[] {
	if (!usesItems(sketch)) return plateLoop(sketch);
	const region = sketchRegions(sketch, parameters)[0];
	if (!region) throw new RebuildError(`${sketch.id} has no closed shape`);
	return regionLoop(region);
}

export function requireSketch(sketches: SketchFeature[], id: string): SketchFeature {
	const sketch = sketches.find((item) => item.id === id);
	if (!sketch) throw new RebuildError(`Sketch ${id} is not on this part`);
	return sketch;
}

export function circleOf(sketches: SketchFeature[], id: string): CircleSpec {
	for (const sketch of sketches) {
		const circle = sketch.entities.find((entity) => entity.id === id);
		if (!circle) continue;
		if (circle.type !== 'circle') throw new RebuildError(`Profile ${id} is not a circle`);
		const center = sketch.points.find((point) => point.id === circle.center);
		if (!center) throw new RebuildError(`Profile ${id} has no center`);
		return { x: center.x, y: center.y, radius: circle.radius };
	}
	throw new RebuildError(`Profile ${id} is not a circle`);
}

export function extrudeById(features: Feature[], id: string): ExtrudeFeature {
	const feature = features.find((item) => item.id === id);
	if (!feature || feature.type !== 'extrude') throw new RebuildError(`Cannot find extrude ${id}`);
	return feature;
}

export function rememberEdge(known: Set<string>, featureId: string): void {
	known.add(`${featureId}.edge`);
}

export function trimSpan(feature: Feature, parameters: Parameters): number {
	if (isPrimitive(feature)) {
		const values = [feature.width, feature.depth, feature.height, feature.radius, feature.inner]
			.map((key) => (key ? Number(parameters[key]) : 0))
			.filter((value) => value > 0);
		return values.length ? Math.min(...values) : 0;
	}
	if (feature.type === 'extrude' || feature.type === 'loft') return Number(parameters[feature.distance]) || 0;
	return 0;
}

export function solidHeight(features: Feature[], id: string, parameters: Parameters): number {
	const feature = features.find((item) => item.id === id);
	if (feature?.type === 'extrude') return measureParam(parameters, feature.distance);
	if (feature && isPrimitive(feature) && feature.height) return measureParam(parameters, feature.height) + (feature.z ? Number(parameters[feature.z]) || 0 : 0);
	return parameters.thickness;
}

export function threadCount(value: unknown): number {
	if (value === undefined) return 1;
	const count = Math.round(Number(value));
	if (!(count >= 1 && count <= 4)) throw new RebuildError('A thread can have 1 to 4 starts');
	return count;
}

export function checkThread(radius: number | undefined, height: number | undefined, pitch: number | undefined, depth: number | undefined, starts: number | undefined): void {
	const count = starts && starts > 1 ? starts : 1;
	if (!(radius !== undefined && radius >= 0.4)) throw new RebuildError('A thread needs a radius of at least 0.4 mm');
	if (!(pitch !== undefined && pitch >= 0.2 && pitch <= radius)) throw new RebuildError('Pitch has to be between 0.2 mm and the radius');
	if (count <= 1) {
		if (!(height !== undefined && height >= pitch * 2)) throw new RebuildError('A thread has to be at least two pitches long');
	} else if (!(height !== undefined && height >= pitch * (count + 1))) throw new RebuildError('A multi-start thread needs a longer screw');
	if (!(depth !== undefined && depth >= 0.08 && depth <= radius * 0.45)) throw new RebuildError('Cut depth has to stay under half the radius');
}

/** A stored Y radius, or the matching X radius when it is missing or not positive. */
export function positiveOr(parameters: Parameters, key: string, fallback: number | undefined): number | undefined {

	const value = Number(parameters[key]);

	if (parameters[key] === undefined || !Number.isFinite(value) || value <= 0) return fallback;

	return value;
}

export function coneSize(parameters: Parameters, key: string | undefined, fallback: number, label: string): number {
	if (!key || parameters[key] === undefined) return fallback;
	const value = Number(parameters[key]);
	if (!Number.isFinite(value) || value < 0) throw new RebuildError(`${label} has to be zero or more`);
	return value;
}

export function measureParam(parameters: Parameters, name: string): number {
	const value = Number(parameters[name]);
	if (!Number.isFinite(value) || value <= 0) throw new RebuildError(`${name} has to be a positive number`);
	return value;
}

/** One picked edge, with the second size when that edge is not uniform. */
export function trimPick(pick: EdgePick, parameters: Parameters): EdgeStep {
	const row: EdgeStep = { id: pick.id, at: pick.at, along: pick.along, amount: measureParam(parameters, pick.amount), key: pick.amount };
	if ((pick.mode !== 'edge' && pick.mode !== 'side') || !pick.amount2) return row;
	row.mode = pick.mode;
	row.amount2 = measureParam(parameters, pick.amount2);
	row.key2 = pick.amount2;
	if (pick.flip) row.flip = true;
	return row;
}

export function circleInside(loop: { x: number; y: number }[], circle: { x: number; y: number; radius: number }): boolean {
	for (let step = 0; step < 24; step++) {
		const angle = (Math.PI * 2 * step) / 24;
		const x = circle.x + Math.cos(angle) * (circle.radius + 0.05);
		const y = circle.y + Math.sin(angle) * (circle.radius + 0.05);
		if (!pointInPolygon(x, y, loop)) return false;
	}
	return true;
}

export function pointInPolygon(x: number, y: number, loop: { x: number; y: number }[]): boolean {
	let inside = false;
	for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
		const a = loop[i];
		const b = loop[j];
		const crosses = a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y || 1e-12) + a.x;
		if (crosses) inside = !inside;
	}
	return inside;
}

export function requireRecipe(id: string, known: Set<string>, kind: string) {
	if (/^Face\d+$/i.test(id) || /^Edge\d+$/i.test(id)) {
		throw new RebuildError(`${id} is a kernel index. References name the feature that made them`);
	}
	if (!known.has(id)) throw new RebuildError(`Cannot resolve ${kind} ${id}`);
}
