/* eslint-disable @typescript-eslint/no-require-imports -- Jest loads this transformer through require. */
const { pathToFileURL } = require('node:url');
const nodeProcess = require('node:process');
const path = require('node:path');

/** Open CASCADE's Node branch expects CommonJS require and __dirname. */
function process(source) {
	const file = path.join(nodeProcess.cwd(), 'node_modules/replicad-opencascadejs/src/replicad_single.js');
	const header = [
		"import { createRequire as __cadCreateRequire } from 'node:module';",
		`const require = __cadCreateRequire(${JSON.stringify(pathToFileURL(file).href)});`,
		`const __filename = ${JSON.stringify(file)};`,
		`const __dirname = ${JSON.stringify(path.dirname(file))};`,
		'',
	].join('\n');
	return { code: header + source };
}

module.exports = { process };
