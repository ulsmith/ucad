import path from 'node:path';

/** The Open CASCADE binary on disk, so the geometry worker can start in a test. */
const wasm = path.join(process.cwd(), 'node_modules/replicad-opencascadejs/src/replicad_single.wasm');

export default wasm;
