const joining = new Set(['revolve', 'sweep', 'cut', 'pattern', 'mirror']);

/** True when a body's solids stay as separate pieces, each meshed and named on its own so it can be hidden alone. A diff or intersect cuts its own target and does not join the rest. A round or chamfer trims one solid and leaves the others beside it. */
export function keepsApart(steps) {
	const list = steps || [];
	if (list.some((step) => step.mode === 'fuse' || joining.has(step.op))) return false;
	return list.filter((step) => step.op === 'loft' || ((step.op === 'primitive' || step.op === 'extrude') && step.mode !== 'tool')).length > 1;
}
