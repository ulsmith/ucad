import { applyCommand } from '@/kernel/Part';
import { setGeometryTransport } from '@/kernel/Geometry';
import { readPart, savePart } from '@/service/desk';

export const mesh = { positions: [0, 0, 0, 10, 0, 0, 0, 10, 0], indices: [0, 1, 2], groups: [] as { id?: string }[] };

type Feature = { id: string; type: string; name?: string };
type Body = { id: string; features: string[]; mesh?: typeof mesh; placement?: { x: number; y: number; z: number; rx: number; ry: number; rz: number } };
export type Cad = {
	id: string;
	name: string;
	kind?: string;
	version?: number;
	features: Feature[];
	bodies?: Body[];
	instances?: { id: string; name?: string; source?: string; features?: Feature[]; bodies?: Body[]; parameters?: Record<string, number>; placement?: Body['placement']; version?: number }[];
	parameters?: Record<string, number>;
	mesh?: typeof mesh;
	joints?: { id: string; a: string; b: string }[];
	folders?: { id: string; name: string }[];
	constraints?: { id: string; type: string; a: string; b?: string }[];
};

export type Page = HTMLElement & {
	status: string;
	error: string;
	document: Cad | null;
	selected: string;
	picked: string[];
	sketching: boolean;
	sketchId: string;
	constraint: string;
	selection: { points: string[]; entities: string[] };
	tool: string;
	editChain: Promise<unknown>;
	onAction: (event: { detail: Record<string, string> }) => void;
	adopt: (document: Cad) => void;
	remove: () => void;
	[key: string]: unknown;
};

/** One triangle, so a rebuild can finish without Open CASCADE. */
function transport() {
	return {
		connected: () => true,
		close: async () => undefined,
		post: async () => ({ bodies: [mesh], step: 'STEP', fused: { ...mesh, step: 'STEP', volume: 1 }, timings: { totalMs: 1 } }),
	};
}

/** A viewport tag that draws nothing. The real view needs WebGL. */
class QuietViewport extends HTMLElement {}

/** Poll until a page value shows up. */
export async function until(read: () => unknown, ms = 1500) {
	const end = Date.now() + ms;
	while (Date.now() < end && !read()) await new Promise((resolve) => setTimeout(resolve, 20));
}

/** Open the guest page with a geometry stand-in. */
export async function guestPage(): Promise<Page> {
	if (!customElements.get('cad-viewport')) customElements.define('cad-viewport', QuietViewport);
	await import('@/component/template/workspace/index');
	setGeometryTransport(transport());
	localStorage.setItem('cad-welcome', 'off');
	const shell = document.createElement('cad-template-workspace');
	document.body.appendChild(shell);
	await until(() => {
		const page = shell.shadowRoot?.querySelector('cad-workspace') as Page | null;
		return !!page?.status && !(page.loadingTabs as string[] | undefined)?.length;
	}, 5000);
	const page = shell.shadowRoot?.querySelector('cad-workspace') as Page;
	page.remove = () => shell.remove();
	return page;
}

/** Wait until queued edits, file work, and a short paint have finished. */
export async function settled(page: Page) {
	await page.editChain;
	await until(() => !page.editing);
	await page.editChain;
	await new Promise((resolve) => setTimeout(resolve, 30));
}

/** Store a cube and a sketch on a new part, then show that copy. */
export async function seedCube(page: Page) {
	const before = page.document?.id || '';
	page.onAction({ detail: { action: 'new' } });
	await until(() => {
		const id = page.document?.id || '';
		return id && id !== before && page.document?.features;
	});
	const id = page.document?.id || '';
	let document = applyCommand(page.document as never, { command: 'cube' } as never) as Cad;
	document = applyCommand(document as never, { command: 'sketch', plane: 'xy' } as never) as Cad;
	document = {
		...document,
		mesh,
		bodies: (document.bodies || []).map((body) => ({ ...body, mesh, placement: body.placement || { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } })),
	};
	const stored = await readPart('guest', id);
	if (!stored) throw new Error('The new part was not stored.');
	stored.document = document;
	stored.version = document.version || 1;
	stored.name = document.name;
	await savePart(stored);
	page.adopt(document);
	await until(() => page.document?.features?.some((feature) => feature.type === 'cube'));
	return page.document as Cad;
}
