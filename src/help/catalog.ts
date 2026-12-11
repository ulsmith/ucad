import { toolbarItemIds } from '@/component/view/toolbar';
import { normalizeGuide, type Guide, type RawGuide } from '@/library/guideSearch';

export { guideForNote } from '@/library/guideSearch';

const files = import.meta.glob('./**/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const figures = import.meta.glob('./**/*.svg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

const tools = new Set(toolbarItemIds());
const figureUrl = new Map<string, string>();
for (const [key, url] of Object.entries(figures)) figureUrl.set(bare(key), url);

const parts = new Map<string, Record<string, unknown>>();
const rawGuides: { path: string; raw: RawGuide }[] = [];

for (const [key, value] of Object.entries(files)) {
	const path = bare(key);
	if (path.endsWith('.cad.json')) {
		if (value && typeof value === 'object') parts.set(path, value as Record<string, unknown>);
		continue;
	}
	if (isRawGuide(value)) rawGuides.push({ path, raw: value });
}

const guides: Guide[] = [];
for (const { path, raw } of rawGuides) {
	const guide = normalizeGuide(raw, tools);
	if (!guide.id || !guide.pages.length) continue;
	const folder = path.slice(0, path.lastIndexOf('/') + 1);
	guide.pages = guide.pages.map((page) => ({
		...page,
		figure: page.figure ? figureAt(folder, page.figure) : '',
	}));
	const part = raw.part ? parts.get(folder + raw.part) : undefined;
	guide.part = !!part;
	if (part) parts.set(guide.id, part);
	guides.push(guide);
}

export const guideList: Guide[] = guides;

export function guidePart(id: string): Record<string, unknown> | null {
	const part = parts.get(id);
	return part ? structuredClone(part) : null;
}

function isRawGuide(value: unknown): value is RawGuide {
	if (!value || typeof value !== 'object') return false;
	const record = value as RawGuide;
	return typeof record.id === 'string' && Array.isArray(record.pages);
}

function figureAt(folder: string, name: string): string {
	const exact = figureUrl.get(folder + name);
	if (exact) return exact;
	const needle = folder.replace(/^\.\//, '') + name;
	for (const [key, url] of figureUrl) if (key.endsWith(needle)) return url;
	return '';
}

function bare(key: string): string {
	return key.split('?')[0];
}
