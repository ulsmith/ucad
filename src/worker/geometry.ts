import wasmUrl from 'replicad-opencascadejs/src/replicad_single.wasm?url';
import initOpenCascade from 'replicad-opencascadejs';
import { setOC } from 'replicad';
import { bindOc, handleGeometry } from '@/worker/geometryCore';

const started = Date.now();
// STEP writes print a transfer report on stdout. The kernel copies that hook at startup.
const oc = await initOpenCascade({ locateFile: () => wasmUrl, print() {} });
setOC(oc);
bindOc(oc);

self.onmessage = async (event: MessageEvent) => {
	const message = event.data || {};
	try {
		const result = await handleGeometry(message);
		self.postMessage({ id: message.id, ok: true, result });
	} catch (error) {
		self.postMessage({ id: message.id, ok: false, message: error instanceof Error ? error.message : String(error) });
	}
};

self.postMessage({ type: 'ready', ms: Date.now() - started, heap: oc.HEAP8 ? oc.HEAP8.length : 0 });
