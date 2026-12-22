export let oc;

/** Store the Open CASCADE module the worker loaded. */
export function bindOc(next) {
	oc = next;
}

/** Per-build cost counters. Reset at the start of each buildCached / fuse / compound. */
export let timings = emptyTimings();
export const primitiveCache = new Map();
export const THREAD_MESH = { linear: 0.28, angular: 0.45 };
export let pendingFits = [];
export const parts = new Map();
export const shapes = new Map();
export let made = 0;
export const IDLE_MS = 5 * 60 * 1000;
export const MESH_JOIN = 'join2';

/** Empty timing buckets for one build. */
export function emptyTimings() {
	return { threadMs: 0, booleanMs: 0, meshMs: 0, stepsMs: 0, totalMs: 0 };
}

/** Clock used for the timing buckets. */
export function nowMs() {
	return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}

/** Clear the timing buckets before a build. */
export function resetTimings() {
	timings = emptyTimings();
}

/** Finish the timing buckets and return a copy. */
export function takeTimings(started) {
	timings.totalMs = Math.max(0, Math.round((nowMs() - started) * 10) / 10);
	for (const key of ['threadMs', 'booleanMs', 'meshMs', 'stepsMs']) timings[key] = Math.round(timings[key] * 10) / 10;
	const out = { ...timings };
	resetTimings();
	return out;
}

/** Add the time of one synchronous step to a timing bucket. */
export function withTiming(bucket, run) {
	const started = nowMs();
	try {
		return run();
	} finally {
		timings[bucket] += nowMs() - started;
	}
}

/** Add the time of one asynchronous step to a timing bucket. */
export async function withTimingAsync(bucket, run) {
	const started = nowMs();
	try {
		return await run();
	} finally {
		timings[bucket] += nowMs() - started;
	}
}

/** Drops round and chamfer sizes left over from an earlier build. */
export function resetFits() {
	pendingFits = [];
}

/** Returns the sizes this build had to reduce, and clears them. */
export function takeFits() {
	const rows = pendingFits;
	pendingFits = [];
	return rows;
}

/** Records a round or chamfer that had to be smaller than the number stored on the edge. */
export function noteFits(original, used) {
	for (const pick of original || []) {
		const next = (used || []).find((row) => row.id === pick.id);
		noteFit(pick?.key, pick?.amount, next?.amount);
		noteFit(pick?.key2, pick?.amount2, next?.amount2);
	}
}

/** Records one size that had to come down. */
export function noteFit(key, asked, amount) {

	if (!key) return;

	const next = Number(amount);

	if (!(next > 0) || next + 0.001 >= Number(asked)) return;
	const fit = { key, amount: next };
	const index = pendingFits.findIndex((row) => row.key === key);
	if (index >= 0) pendingFits[index] = fit;
	else pendingFits.push(fit);
}

/** Count one more cached build. */
export function bumpMade() {
	made += 1;
	return made;
}
