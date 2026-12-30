/** Copy a value and keep the same triangle lists. Groups and parts are copied. */
export function copyKept(value, key = '') {

	if (value == null || typeof value !== 'object') return value;

	if ((key === 'positions' || key === 'indices') && (Array.isArray(value) || ArrayBuffer.isView(value))) return value;

	if (Array.isArray(value)) return value.map((item) => copyKept(item));

	if (ArrayBuffer.isView(value) && 'slice' in value && typeof value.slice === 'function') return value.slice();
	const next = {};
	for (const [name, child] of Object.entries(value)) next[name] = copyKept(child, name);

	return next;
}

/** Point equal triangle lists at one list. Walks a document, its history, and its redo. */
export function shareMeshes(root) {
	const known = new Map();
	walkMeshes(root, known);
}

/** Visit every mesh under a value and share its triangle lists. */
function walkMeshes(value, known) {

	if (!value || typeof value !== 'object') return;

	if (Array.isArray(value)) {
		for (const item of value) walkMeshes(item, known);

		return;
	}

	if (value.positions && value.indices) {
		value.positions = rememberList(value.positions, known);
		value.indices = rememberList(value.indices, known);
	}
	for (const child of Object.values(value)) walkMeshes(child, known);
}

/** Keep the first list that matches these numbers. */
function rememberList(list, known) {

	if (!list?.length) return list;
	const key = listKey(list);
	const bucket = known.get(key) || [];
	for (const previous of bucket) {
		if (sameList(previous, list)) return previous;
	}
	bucket.push(list);
	known.set(key, bucket);

	return list;
}

/** A hash of the numbers in a triangle list. */
function listKey(list) {
	let hash = 2166136261;
	hash ^= list.length;
	hash = Math.imul(hash, 16777619);
	for (let index = 0; index < list.length; index++) {
		hash ^= Math.round(Number(list[index]) * 1000);
		hash = Math.imul(hash, 16777619);
	}

	return hash >>> 0;
}

/** True when two triangle lists hold the same numbers. */
function sameList(left, right) {

	if (left === right) return true;

	if (left.length !== right.length) return false;
	for (let index = 0; index < left.length; index++) {
		if (left[index] !== right[index]) return false;
	}

	return true;
}
