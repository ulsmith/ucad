/**
 * The part tree, read by the API and the portal.
 * A body is walked in feature order. A node claims the roots it is made from,
 * and those stop being roots. Nothing here looks at mesh triangles.
 */

const RESULT = new Set(['fillet', 'chamfer', 'diff', 'intersect', 'merge', 'loft', 'revolve', 'sweep']);
const PRIMITIVE = new Set(['cube', 'cylinder', 'sphere', 'cone', 'tube', 'torus', 'prism', 'pyramid', 'thread']);

function featuresOf(document) {
	return document?.features || [];
}

function bodiesOf(document) {
	return document?.bodies || [];
}

function featureById(features, id) {
	return features.find((feature) => feature.id === id);
}

function operands(feature) {
	const ids = [];
	const push = (id) => {
		if (id && id !== feature.id && !ids.includes(id)) ids.push(id);
	};
	push(feature.target);
	push(feature.tool);
	for (const id of feature.tools || []) push(id);
	return ids;
}

function isTrim(feature) {
	if (feature.type !== 'fillet' && feature.type !== 'chamfer') return false;
	if (Array.isArray(feature.edges) && feature.edges.length) return true;
	return String(feature.edge || '').endsWith('.edge');
}

function emptyState() {
	return { parent: new Map(), children: new Map(), kind: new Map(), roots: [] };
}

function rootHolding(state, owner) {
	let cursor = owner || '';
	const seen = new Set();
	while (cursor && !seen.has(cursor)) {
		seen.add(cursor);
		if (state.roots.includes(cursor)) return cursor;
		cursor = state.parent.get(cursor) || '';
	}
	return '';
}

function claim(state, id, kind, childIds) {
	const children = [];
	for (const child of childIds) {
		if (!child || child === id || state.parent.has(child) || !state.roots.includes(child)) continue;
		state.parent.set(child, id);
		children.push(child);
	}
	state.kind.set(id, kind);
	state.children.set(id, children);
	if (children.length) {
		const taken = new Set(children);
		state.roots = state.roots.filter((root) => !taken.has(root));
	}
	state.roots.push(id);
}

function addLeaf(state, id) {
	state.kind.set(id, 'leaf');
	state.children.set(id, []);
	state.roots.push(id);
}

/** One feature, in the order it sits in its body. Returns false when the feature is not a node. */
function addFeature(state, feature) {
	if (!feature || state.kind.has(feature.id) || feature.type === 'sketch') return;
	if (PRIMITIVE.has(feature.type) || feature.type === 'loft' || feature.type === 'sheet' || feature.type === 'import') {
		addLeaf(state, feature.id);
		return;
	}
	if (feature.type === 'extrude') {
		if (feature.mode === 'fuse') claim(state, feature.id, 'history', state.roots.slice());
		else addLeaf(state, feature.id);
		return;
	}
	if (feature.type === 'merge') {
		claim(state, feature.id, 'merge', operands(feature));
		return;
	}
	if (feature.type === 'diff') {
		claim(state, feature.id, 'cut', operands(feature));
		return;
	}
	if (feature.type === 'intersect') {
		claim(state, feature.id, 'common', operands(feature));
		return;
	}
	if (feature.type === 'shell') {
		const owner = rootHolding(state, String(feature.face || '').split('.')[0]);
		claim(state, feature.id, 'history', owner ? [owner] : []);
		return;
	}
	if (feature.type === 'slice') {
		const owner = rootHolding(state, String(feature.target || ''));
		claim(state, feature.id, 'history', owner ? [owner] : []);
		return;
	}
	if (feature.type === 'fillet' || feature.type === 'chamfer') {
		if (isTrim(feature)) {
			const owner = rootHolding(state, String(feature.edge || '').split('.')[0]);
			claim(state, feature.id, 'trim', owner ? [owner] : []);
			return;
		}
		claim(state, feature.id, 'history', state.roots.slice());
		return;
	}
	if (feature.type === 'revolve' || feature.type === 'sweep' || feature.type === 'hole' || feature.type === 'cut' || feature.type === 'pattern' || feature.type === 'mirror') {
		claim(state, feature.id, 'history', state.roots.slice());
	}
}

export function bodyFolder(body, features) {
	if (!body) return '';
	const marks = (body.features || []).map((id) => featureById(features, id)?.folder).filter(Boolean);
	if (!marks.length || marks.length !== body.features.length) return '';
	return marks.every((id) => id === marks[0]) ? marks[0] : '';
}

/**
 * Parent, children, kind and the roots of each body.
 * `kind` is leaf, merge, cut, common, trim or history.
 */
export function partTree(document) {
	const features = featuresOf(document);
	const bodies = bodiesOf(document);
	const parent = new Map();
	const children = new Map();
	const kind = new Map();
	const roots = new Map();
	for (const body of bodies) {
		const state = emptyState();
		for (const id of body.features || []) addFeature(state, featureById(features, id));
		for (const [id, value] of state.parent) parent.set(id, value);
		for (const [id, value] of state.children) children.set(id, value);
		for (const [id, value] of state.kind) kind.set(id, value);
		roots.set(body.id, state.roots.slice());
	}
	for (const feature of features) {
		if (feature.type !== 'diff' && feature.type !== 'intersect' && feature.type !== 'merge') continue;
		const namedBodies = operands(feature).filter((id) => bodies.some((body) => body.id === id) && !featureById(features, id));
		if (!namedBodies.length) continue;
		const claimed = children.get(feature.id) || [];
		for (const bodyId of namedBodies) {
			const body = bodies.find((item) => item.id === bodyId);
			for (const id of body?.features || []) {
				if (parent.has(id) || id === feature.id) continue;
				parent.set(id, feature.id);
				claimed.push(id);
			}
			roots.set(bodyId, []);
		}
		if (!kind.has(feature.id)) {
			const nodeKind = feature.type === 'merge' ? 'merge' : feature.type === 'diff' ? 'cut' : 'common';
			kind.set(feature.id, nodeKind);
		}
		children.set(feature.id, claimed);
	}
	return { parent, children, roots, kind };
}

export function ancestors(document, id) {
	const tree = partTree(document);
	const features = featuresOf(document);
	const bodies = bodiesOf(document);
	const ids = [];
	const seen = new Set();
	let cursor = tree.parent.get(id);
	while (cursor && !seen.has(cursor)) {
		seen.add(cursor);
		ids.push(cursor);
		cursor = tree.parent.get(cursor);
	}
	const body = bodies.find((item) => item.id === id) || bodies.find((item) => item.features?.includes(id));
	if (body && body.id !== id && !seen.has(body.id)) ids.push(body.id);
	const folder = bodyFolder(body, features);
	if (folder && !seen.has(folder)) ids.push(folder);
	const feature = featureById(features, id);
	if (feature?.folder && !ids.includes(feature.folder)) ids.push(feature.folder);
	return ids;
}

/** Highlighted rows, without a row that already sits inside another highlighted row. */
export function selectionRoots(document, ids) {
	const chosen = new Set(ids || []);
	return (ids || []).filter((id) => id && !ancestors(document, id).some((parent) => chosen.has(parent)));
}

const COMPOUND = new Set(['merge', 'cut', 'common']);

function concealedOf(view) {
	return new Set(view?.concealed || []);
}

function compoundParent(tree, id) {
	const parent = tree.parent.get(id) || '';
	return COMPOUND.has(tree.kind.get(parent)) ? parent : '';
}

/**
 * A merge, diff or intersect is open when its result is on screen.
 * An open compound above carries this one too, even if its own eye is shut.
 * A child shown on its own, while its compound is shut, does not open the compound.
 */
function compoundOpen(document, id, view, tree) {
	const parent = compoundParent(tree, id);
	if (parent && compoundOpen(document, parent, view, tree)) return true;
	if (concealedOf(view).has(id)) return false;
	const revealed = (view?.revealed || []).includes(id);
	for (const ancestor of ancestors(document, id)) {
		if (!concealedOf(view).has(ancestor)) continue;
		if (COMPOUND.has(tree.kind.get(ancestor)) && compoundOpen(document, ancestor, view, tree)) continue;
		return revealed && !!parent;
	}
	if (parent && !compoundOpen(document, parent, view, tree)) return revealed;
	return true;
}

/** The eye on a child of an open merge, diff or intersect. A body does not lock the parts on it. */
export function eyeLocked(document, id, view) {
	const tree = partTree(document);
	const parent = compoundParent(tree, id);
	return !!parent && compoundOpen(document, parent, view, tree);
}

/**
 * A node, body or folder the eye has closed, or a member a compound has used up.
 * An open merge draws every member. A member's own eye is remembered for when that merge shuts.
 * An open diff or intersect still draws only its result, so a revealed member waits until the compound shuts.
 */
export function nodeHidden(document, id, view) {
	const tree = partTree(document);
	const parent = tree.parent.get(id) || '';
	const parentKind = parent ? tree.kind.get(parent) : '';
	const parentOpen = !!parent && COMPOUND.has(parentKind) && compoundOpen(document, parent, view, tree);
	if (parentOpen && parentKind === 'merge') return false;
	const concealed = concealedOf(view);
	if (concealed.has(id)) return true;
	if ((view?.revealed || []).includes(id) && !parentOpen) return false;
	if (ancestors(document, id).some((ancestor) => concealed.has(ancestor))) return true;
	if (!parent) return false;
	return true;
}

function keepsResult(feature, features) {
	if (!feature || feature.type !== 'merge') return false;
	return operands(feature).some((id) => RESULT.has(featureById(features, id)?.type));
}

/** Per body: roots and merge members that draw, and revealed members drawn on their own. */
export function viewOf(document, view) {
	const tree = partTree(document);
	const features = featuresOf(document);
	const bodies = bodiesOf(document).map((body) => {
		const hidden = [];
		const shown = [];
		const visit = (id) => {
			const feature = featureById(features, id);
			if (!feature || feature.type === 'sketch') return;
			if (nodeHidden(document, id, view)) {
				hidden.push(id);
				return;
			}
			if (feature.type !== 'merge' || keepsResult(feature, features)) {
				shown.push(id);
				return;
			}
			for (const child of body.features || []) if (tree.parent.get(child) === id) visit(child);
		};
		for (const id of body.features || []) if (!tree.parent.has(id)) visit(id);
		const revealed = (view?.revealed || []).filter((id) => (body.features || []).includes(id) && !shown.includes(id) && !nodeHidden(document, id, view));
		return { id: body.id, hidden, shown, revealed };
	});
	return { bodies };
}

/**
 * A hovered or selected node drawn as a ghost.
 * A selected node that is already drawn is not ghosted. A visible merge is drawn
 * even though `shown` lists its members, so selecting it adds nothing.
 * Hover still ghosts a member, and a merge, so either can be told apart from the solid on screen.
 * A drawn root that is itself in `shown` is the solid, so hovering it adds nothing.
 */
export function ghostsOf(document, view, focus) {
	const tree = partTree(document);
	const shown = new Set(viewOf(document, view).bodies.flatMap((body) => body.shown));
	const revealed = new Set(view?.revealed || []);
	const selected = focus?.selected || [];
	const hovered = String(focus?.hovered || '');
	const drawn = (id) => {
		if (nodeHidden(document, id, view)) return false;
		if (shown.has(id)) return true;
		return tree.kind.get(id) === 'merge' && !tree.parent.has(id);
	};
	const out = [];
	const add = (id) => {
		if (!id || out.includes(id) || revealed.has(id) || !tree.kind.has(id)) return;
		out.push(id);
	};
	for (const id of selected) {
		if (drawn(id)) continue;
		add(id);
	}
	if (hovered && !(shown.has(hovered) && !tree.parent.has(hovered))) add(hovered);
	return out;
}

/**
 * The eye conceals a root, a visible merge member, a body or a folder.
 * It reveals a member a compound has used up, and a member whose compound is hidden,
 * so that member can be drawn on its own.
 * While the compound is open the eye is locked, and this choice is only used after it shuts.
 */
export function eyeOf(document, id, view = undefined) {
	const tree = partTree(document);
	const parent = tree.parent.get(id);
	if (!parent) return 'conceal';
	if (tree.kind.get(parent) !== 'merge') return 'reveal';
	const concealed = concealedOf(view);
	const mergeHidden = ancestors(document, id).some((ancestor) => tree.kind.get(ancestor) === 'merge' && concealed.has(ancestor));
	return mergeHidden ? 'reveal' : 'conceal';
}

export function treeSnapshot(document) {
	const tree = partTree(document);
	const parent = {};
	for (const [id, value] of tree.parent) parent[id] = value;
	const kind = {};
	for (const [id, value] of tree.kind) kind[id] = value;
	const roots = {};
	for (const [id, value] of tree.roots) roots[id] = value;
	return { parent, kind, roots };
}
