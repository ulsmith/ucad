/**
 * Features a copied solid needs in order to stand on its own in another part.
 * A face sketch keeps its stored frame, so the solid it was drawn on stays behind.
 * A hole, shell, or extrude-to-face still brings the solid it refers to.
 *
 * @param {{ id: string, type?: string, sketch?: string, profile?: string, feature?: string, target?: string, tool?: string, edge?: string, face?: string, until?: string, guide?: string, sketches?: string[], tools?: string[] }[]} features
 * @param {string[]} seeds
 * @param {string[]} [bodyOrder]
 * @returns {string[]}
 */
export function closedFeatureIds(features, seeds, bodyOrder = []) {
	const byId = new Map(features.map((feature) => [feature.id, feature]));
	const wanted = new Set();
	const queue = [...seeds];
	while (queue.length) {
		const id = queue.pop();
		if (!id || wanted.has(id) || !byId.has(id)) continue;
		wanted.add(id);
		for (const ref of refsOf(byId.get(id))) queue.push(ref);
	}
	const inBody = [];
	for (const id of bodyOrder) if (wanted.has(id) && !inBody.includes(id)) inBody.push(id);
	const ahead = [];
	for (const feature of features) if (wanted.has(feature.id) && !inBody.includes(feature.id)) ahead.push(feature.id);
	return [...ahead, ...inBody];
}

const linkKeys = ['sketch', 'profile', 'feature', 'target', 'tool', 'edge', 'guide', 'until'];

function refsOf(feature) {
	const refs = [];
	const keys = feature.type === 'sketch' ? linkKeys : [...linkKeys, 'face'];
	for (const key of keys) {
		const value = feature[key];
		if (typeof value === 'string' && value) refs.push(value.split('.')[0]);
	}
	for (const value of feature.sketches || []) if (typeof value === 'string' && value) refs.push(value.split('.')[0]);
	for (const value of feature.tools || []) if (typeof value === 'string' && value) refs.push(value.split('.')[0]);
	return refs;
}
