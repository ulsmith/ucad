/**
 * Values that can be edited on every selected part at once.
 * A value stays only when each part has the same kind, slot, label, and unit.
 */

export type SharedKind = 'value' | 'position' | 'pivot' | 'rotate' | 'text';

export type SharedInput = {
	id: string;
	label: string;
	unit: string;
	key: string;
	value: string;
	hint?: string;
	kind: SharedKind;
};

export type SharedField = {
	id: string;
	label: string;
	unit: string;
	keys: string[];
	value: string;
	mixed: boolean;
	hint: string;
	kind: SharedKind;
};

export function fieldMark(kind: string, slot: string, label: string, unit: string): string {
	return `${kind}:${slot}:${label}:${unit}`;
}

/** The intersection of each part's fields, in the order of the first part. */
export function shareFields(groups: SharedInput[][]): SharedField[] {
	if (groups.length < 2) return [];
	const [first, ...rest] = groups;
	const seen = new Set<string>();
	const shared: SharedField[] = [];
	for (const field of first) {
		if (seen.has(field.id)) continue;
		const own = first.filter((item) => item.id === field.id);
		const others = rest.map((group) => group.filter((item) => item.id === field.id));
		if (others.some((list) => !list.length)) continue;
		seen.add(field.id);
		const rows = [...own, ...others.flat()];
		const keys = [...new Set(rows.map((item) => item.key))];
		const values = rows.map((item) => item.value);
		const hints = rows.map((item) => item.hint || '');
		const mixed = values.some((value) => value !== values[0]);
		shared.push({
			id: field.id,
			label: field.label,
			unit: field.unit,
			keys,
			value: mixed ? '' : values[0],
			mixed,
			hint: hints.every((hint) => hint === hints[0]) ? hints[0] : '',
			kind: field.kind,
		});
	}
	return shared;
}
