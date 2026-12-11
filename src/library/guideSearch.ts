/** Search, paging, and refusal matching for the help guides. */

export type GuideStep = { tool: string; text: string };

export type GuidePage = { title: string; rule: string; figure: string; steps: GuideStep[] };

export type Guide = {
	id: string;
	title: string;
	group: string;
	tool: string;
	words: string[];
	refusals: string[];
	part: boolean;
	pages: GuidePage[];
};

export type RawGuide = {
	id?: string;
	title?: string;
	group?: string;
	tool?: string;
	words?: string[];
	refusals?: string[];
	part?: string;
	pages?: { title?: string; rule?: string; figure?: string; steps?: { tool?: string; text?: string }[] }[];
};

export type GuideHit = { guide: Guide; page: number; score: number };

export const guideGroupOrder = ['File', 'Edit', 'Settings', 'View', 'Draw', 'Make', 'Modify', 'Blend', 'Compound', 'Tools', 'Shapes'];

/** How many index rows fit on one page of the panel. */
export const indexPageSize = 5;

export function normalizeGuide(raw: RawGuide, tools?: Set<string>): Guide {
	const pages = (raw.pages || []).map((page) => ({
		title: String(page.title || '').trim(),
		rule: String(page.rule || '').trim(),
		figure: String(page.figure || '').trim(),
		steps: (page.steps || []).map((step) => ({
			tool: knownTool(String(step.tool || '').trim(), tools),
			text: String(step.text || '').trim(),
		})).filter((step) => step.text),
	}));
	return {
		id: String(raw.id || '').trim(),
		title: String(raw.title || '').trim(),
		group: String(raw.group || '').trim(),
		tool: knownTool(String(raw.tool || '').trim(), tools),
		words: (raw.words || []).map((word) => String(word).trim()).filter(Boolean),
		refusals: (raw.refusals || []).map((line) => String(line).trim()).filter(Boolean),
		part: !!String(raw.part || '').trim(),
		pages,
	};
}

export type IndexEntry = { group: string; guide: Guide };

export function indexEntries(guides: Guide[]): IndexEntry[] {
	return groupGuides(guides).flatMap((group) => group.guides.map((guide) => ({ group: group.group, guide })));
}

export function pageCount(count: number, size = indexPageSize): number {
	if (count <= 0) return 1;
	return Math.ceil(count / size);
}

export function pageSlice<T>(items: T[], page: number, size = indexPageSize): T[] {
	const pages = pageCount(items.length, size);
	const index = Math.min(pages - 1, Math.max(0, page));
	return items.slice(index * size, index * size + size);
}

export function groupGuides(guides: Guide[]): { group: string; guides: Guide[] }[] {
	const buckets = new Map<string, Guide[]>();
	for (const guide of guides) {
		const name = guide.group || 'Guides';
		const list = buckets.get(name) || [];
		list.push(guide);
		buckets.set(name, list);
	}
	const names = [...buckets.keys()].sort((a, b) => groupIndex(a) - groupIndex(b) || a.localeCompare(b));
	return names.map((group) => ({
		group,
		guides: (buckets.get(group) || []).slice().sort((a, b) => a.title.localeCompare(b.title)),
	}));
}

export function searchGuides(guides: Guide[], query: string): GuideHit[] {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	if (!words.length) return [];
	const hits: GuideHit[] = [];
	for (const guide of guides) {
		let best: GuideHit | null = null;
		guide.pages.forEach((page, index) => {
			const score = scorePage(guide, page, words);
			if (!score) return;
			if (!best || score > best.score || (score === best.score && index < best.page)) best = { guide, page: index, score };
		});
		if (best) hits.push(best);
	}
	return hits.sort(byRank);
}

export function guideForNote(guides: Guide[], note: string): Guide | null {
	const text = note.trim();
	if (!text) return null;
	const ordered = groupGuides(guides).flatMap((group) => group.guides);
	return ordered.find((guide) => guide.refusals.some((phrase) => text.includes(phrase))) || null;
}

export function nextStep(guide: Guide, page: number, step: number): { page: number; step: number; done: boolean } {
	const current = guide.pages[page];
	const count = current?.steps.length || 0;
	if (step + 1 < count) return { page, step: step + 1, done: false };
	if (page + 1 < guide.pages.length) return { page: page + 1, step: 0, done: false };
	return { page, step, done: true };
}

function knownTool(tool: string, tools?: Set<string>): string {
	if (!tool) return '';
	if (tools && !tools.has(tool)) return '';
	return tool;
}

function groupIndex(group: string): number {
	const index = guideGroupOrder.indexOf(group);
	return index < 0 ? guideGroupOrder.length : index;
}

function scorePage(guide: Guide, page: GuidePage, words: string[]): number {
	let score = 0;
	for (const word of words) {
		const inTitle = has(guide.title, word);
		const inGroup = has(guide.group, word);
		const inWords = guide.words.some((item) => has(item, word));
		const inPage = has(page.title, word);
		const inRule = has(page.rule, word);
		const inSteps = page.steps.some((step) => has(step.text, word));
		if (!inTitle && !inGroup && !inWords && !inPage && !inRule && !inSteps) return 0;
		if (inTitle) score += 10;
		else if (inPage) score += 6;
		else if (inWords || inGroup) score += 4;
		else score += 1;
	}
	return score;
}

function has(text: string, word: string): boolean {
	return text.toLowerCase().includes(word);
}

function byRank(a: GuideHit, b: GuideHit): number {
	if (b.score !== a.score) return b.score - a.score;
	const group = groupIndex(a.guide.group) - groupIndex(b.guide.group);
	if (group) return group;
	return a.guide.title.localeCompare(b.guide.title);
}
