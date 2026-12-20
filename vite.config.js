import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
const root = path.dirname(fileURLToPath(import.meta.url));
const componentRoot = path.resolve(root, 'node_modules/custom-web-component');
// @/ is this UI. Change `source` when a build should read the project from somewhere else.
const source = path.resolve(root, 'src');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));

const litHtml = path.resolve(root, 'node_modules/lit-html/lit-html.js');

/** Serves the static privacy and terms pages, which the CAD app would otherwise take. */
function staticPages() {
	const rewrite = (req, _res, next) => {
		const path = req.url?.split('?')[0];
		if (path === '/privacy' || path === '/privacy/' || path === '/terms' || path === '/terms/') {
			const query = req.url?.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
			req.url = (path.startsWith('/terms') ? '/terms/index.html' : '/privacy/index.html') + query;
		}
		next();
	};
	return {
		name: 'static-pages',
		configureServer(server) {
			server.middlewares.use(rewrite);
		},
		configurePreviewServer(server) {
			server.middlewares.use(rewrite);
		},
	};
}

function replicadOcBinding() {
	// esbuild minify turns replicad's OC.library object into a write-only binding and an
	// always-throwing getOC. Solids then fail with "oppencascade has not been loaded".
	const sourceFrom = `const OC = {
  library: null
};
const setOC = (oc) => {
  OC.library = oc;
};
const getOC = () => {
  if (!OC.library)
    throw new Error("oppencascade has not been loaded");
  return OC.library;
};`;
	const sourceTo = `let ocLibrary = null;
const setOC = (oc) => {
  ocLibrary = oc;
};
const getOC = () => {
  if (!ocLibrary)
    throw new Error("oppencascade has not been loaded");
  return ocLibrary;
};`;
	return {
		name: 'replicad-oc-binding',
		transform(code, id) {
			if (!id.replace(/\\/g, '/').includes('/replicad/dist/replicad.js')) return null;
			if (!code.includes(sourceFrom)) return null;
			return code.replace(sourceFrom, sourceTo);
		},
		generateBundle(_options, bundle) {
			for (const chunk of Object.values(bundle)) {
				if (chunk.type !== 'chunk' || !chunk.code.includes('oppencascade has not been loaded')) continue;
				// After minify: yi=await Uv({locateFile:()=>Rv});Bx(yi) and function Bx(e){Be=e}
				// while getOC became const B=()=>{throw ...} and never reads Be.
				const ready = chunk.code.match(/await \w+\(\{locateFile:[^}]+\}\);(\w+)\(\w+\)/);
				const get = chunk.code.match(/const (\w+)=\(\)=>\{throw new Error\("oppencascade has not been loaded"\)\}/);
				if (!ready || !get) continue;
				const setName = ready[1];
				const set = chunk.code.match(new RegExp(`function ${setName}\\((\\w+)\\)\\{(\\w+)=\\1\\}`));
				if (!set) continue;
				const store = set[2];
				const getName = get[1];
				chunk.code = chunk.code.replace(
					`const ${getName}=()=>{throw new Error("oppencascade has not been loaded")}`,
					`const ${getName}=()=>{if(!${store})throw new Error("oppencascade has not been loaded");return ${store}}`,
				);
			}
		},
	};
}

export default defineConfig(({ mode }) => {
	const env = loadEnv(mode, root, 'VITE_');
	const port = Number(env.VITE_PORT);
	if (!port) throw new Error('VITE_PORT is missing. Set it in .env or .env.local.');
	const apiUrl = String(env.VITE_API_URL || '').trim();
	const appVersion = env.VITE_APP_VERSION || pkg.version || '0.0.0';
	return {
		define: {
			'import.meta.env.VITE_APP_VERSION': JSON.stringify(appVersion),
		},
		plugins: [
			staticPages(),
			{
				name: 'cwc-lit-html',
				resolveId(source) {
					if (source.endsWith('lit-html/lit-html.js')) return litHtml;
				},
			},
			replicadOcBinding(),
		],
		resolve: {
			alias: [
				{ find: '@', replacement: source },
				{ find: 'custom-web-component', replacement: path.join(componentRoot, 'src/CustomHTMLElement.js') },
			],
		},
		build: {
			target: 'esnext',
			assetsInlineLimit: (filePath) => (String(filePath).endsWith('.wasm') ? false : undefined),
			rollupOptions: {
				output: {
					assetFileNames(asset) {
						const name = asset.names?.[0] || asset.name || '';
						if (name.endsWith('.wasm')) return 'replicad_single.wasm';
						return 'assets/[name]-[hash][extname]';
					},
				},
			},
		},
		worker: {
			format: 'es',
			plugins: () => [replicadOcBinding()],
			rollupOptions: {
				output: {
					entryFileNames: 'geometry-worker.js',
				},
			},
		},
		server: {
			port,
			strictPort: true,
			fs: {
				allow: [root, source],
			},
			...(apiUrl
				? {
					proxy: {
						'/api': {
							target: apiUrl,
							rewrite: (value) => value.replace(/^\/api/, ''),
						},
					},
				}
				: {}),
		},
		preview: {
			port,
			strictPort: true,
		},
	};
});
