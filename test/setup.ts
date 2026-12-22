import 'fake-indexeddb/auto';
import { Buffer } from 'node:buffer';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { TextDecoder, TextEncoder } from 'node:util';

globalThis.Buffer = Buffer;

/** The help files Vite would glob. Keys match the paths catalog.ts expects. */
function readHelpGlob(pattern: string): Record<string, unknown> {
	const root = path.join(process.cwd(), 'src/help');
	const found: Record<string, unknown> = {};
	const walk = (dir: string) => {
		if (!existsSync(dir)) return;
		for (const name of readdirSync(dir)) {
			const full = path.join(dir, name);
			if (statSync(full).isDirectory()) {
				walk(full);
				continue;
			}
			const json = pattern.includes('json') && name.endsWith('.json');
			const svg = pattern.includes('svg') && name.endsWith('.svg');
			if (!json && !svg) continue;
			const key = `./${path.relative(root, full).split(path.sep).join('/')}`;
			found[key] = json ? JSON.parse(readFileSync(full, 'utf8')) : '/mock-file';
		}
	};
	walk(root);
	return found;
}

(globalThis as typeof globalThis & { __cadReadGlob: typeof readHelpGlob }).__cadReadGlob = readHelpGlob;
if (typeof globalThis.TextEncoder === 'undefined') globalThis.TextEncoder = TextEncoder as typeof globalThis.TextEncoder;
if (typeof globalThis.TextDecoder === 'undefined') globalThis.TextDecoder = TextDecoder as typeof globalThis.TextDecoder;

if (typeof globalThis.structuredClone !== 'function') globalThis.structuredClone = ((value: unknown) => value) as typeof structuredClone;

/** Watches nothing. The page shell measures tabs, and jsdom has no ResizeObserver. */
function idleResize(this: { observe: () => void; unobserve: () => void; disconnect: () => void }) {
	this.observe = () => undefined;
	this.unobserve = () => undefined;
	this.disconnect = () => undefined;
}

if (typeof globalThis.ResizeObserver === 'undefined') globalThis.ResizeObserver = idleResize as unknown as typeof ResizeObserver;

/** A worker that never replies, so opening the page does not load Open CASCADE. */
function idleWorker(this: { onmessage: unknown; onerror: unknown; postMessage: () => void; terminate: () => void }) {
	this.onmessage = null;
	this.onerror = null;
	this.postMessage = () => undefined;
	this.terminate = () => undefined;
}

if (typeof globalThis.Worker === 'undefined') globalThis.Worker = idleWorker as unknown as typeof Worker;

if (typeof document !== 'undefined' && typeof document.elementFromPoint !== 'function') document.elementFromPoint = () => null;

if (typeof HTMLAnchorElement !== 'undefined') {
	/** A download link does not navigate. jsdom would log that as an error. */
	HTMLAnchorElement.prototype.click = function click() {
		return undefined;
	};
}

if (typeof document !== 'undefined' && typeof globalThis.SVGLineElement === 'undefined' && typeof globalThis.SVGElement === 'function') {
	/** jsdom has no SVG line node. The drawing export checks for one. */
	class SVGLineElement extends SVGElement {}
	/** jsdom has no SVG circle node. The drawing export checks for one. */
	class SVGCircleElement extends SVGElement {}
	/** jsdom has no SVG path node. The drawing export checks for one. */
	class SVGPathElement extends SVGElement {}
	/** jsdom has no SVG rectangle node. The drawing export checks for one. */
	class SVGRectElement extends SVGElement {}
	/** jsdom has no SVG polygon node. The drawing export checks for one. */
	class SVGPolygonElement extends SVGElement {}
	/** jsdom has no SVG text node. The drawing export checks for one. */
	class SVGTextElement extends SVGElement {}
	Object.assign(globalThis, { SVGLineElement, SVGCircleElement, SVGPathElement, SVGRectElement, SVGPolygonElement, SVGTextElement });
}

if (typeof document !== 'undefined' && typeof URL.createObjectURL !== 'function') {
	/** A blob address for a downloaded file. jsdom does not provide one. */
	URL.createObjectURL = () => 'blob:cad';
	/** Drop a blob address. The page calls this after a download. */
	URL.revokeObjectURL = () => undefined;
}

if (typeof globalThis.CSS === 'undefined' || typeof globalThis.CSS.escape !== 'function') {
	/** Escape an id for a selector. jsdom does not provide CSS.escape. */
	function cssEscape(value: string) {
		return value.replace(/[^a-zA-Z0-9_-]/g, (char) => `\\${char}`);
	}
	globalThis.CSS = { ...(globalThis.CSS || {}), escape: cssEscape } as unknown as typeof CSS;
}

if (typeof globalThis.PointerEvent === 'undefined' && typeof globalThis.MouseEvent === 'function') {
	/** jsdom has no pointer events. Mouse fields plus a pointer id are enough for a tab drag. */
	class IdlePointerEvent extends MouseEvent {
		pointerId: number;
		/** Copy the mouse event and keep the pointer id. */
		constructor(type: string, init: PointerEventInit = {}) {
			super(type, init);
			this.pointerId = init.pointerId ?? 0;
		}
	}
	globalThis.PointerEvent = IdlePointerEvent as unknown as typeof PointerEvent;
}

if (typeof Element !== 'undefined') {
	const nativeSet = Element.prototype.setAttribute;
	/** Keep the constructor free of attributes. jsdom drops a custom element that sets one while it is being created. */
	Element.prototype.setAttribute = function setAttribute(name: string, value: string) {
		if (!this.isConnected) {
			queueMicrotask(() => nativeSet.call(this, name, value));
			return;
		}
		nativeSet.call(this, name, value);
	};
}

const env = { VITE_PORT: '5191', VITE_API_URL: '', VITE_APP_VERSION: '0.0.10', VITE_GOOGLE_CLIENT_ID: '', VITE_GOOGLE_API_KEY: '', VITE_GOOGLE_APP_ID: '', PROD: false };
(globalThis as typeof globalThis & { __cadEnv: typeof env }).__cadEnv = env;

const fontBytes = readFileSync(path.join(process.cwd(), 'src/assets/fonts/LiberationSans-Regular.ttf'));

if (typeof globalThis.Response === 'undefined') {
	/** The font fetch needs a body. jsdom does not provide Response. */
	class FontResponse {
		private bytes: Uint8Array;
		/** Keep the font bytes for the parser. */
		constructor(body: Uint8Array) {
			this.bytes = body;
		}
		/** Copy the bytes into an array buffer. */
		arrayBuffer() {
			const copy = this.bytes.buffer.slice(this.bytes.byteOffset, this.bytes.byteOffset + this.bytes.byteLength);
			return Promise.resolve(copy);
		}
	}
	globalThis.Response = FontResponse as unknown as typeof Response;
}

const realFetch = globalThis.fetch?.bind(globalThis);
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
	if (String(input) === '/mock-file') return new Response(fontBytes);
	if (realFetch) return realFetch(input, init);
	throw new Error(`No fetch for ${String(input)}`);
}) as typeof fetch;

if (typeof globalThis.localStorage === 'undefined') {
	const data = new Map<string, string>();
	globalThis.localStorage = {
		get length() {
			return data.size;
		},
		clear: () => data.clear(),
		getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
		key: (index: number) => [...data.keys()][index] ?? null,
		removeItem: (key: string) => {
			data.delete(key);
		},
		setItem: (key: string, value: string) => {
			data.set(key, String(value));
		},
	};
}
