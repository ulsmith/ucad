/* eslint-disable @typescript-eslint/no-require-imports -- ts-jest loads this transformer through require. */
const ts = require('typescript');

const testEnv = {
	VITE_PORT: '5191',
	VITE_API_URL: '',
	VITE_APP_VERSION: '0.0.4',
	VITE_GOOGLE_CLIENT_ID: '',
	VITE_GOOGLE_API_KEY: '',
	VITE_GOOGLE_APP_ID: '',
};

const version = 2;
const name = 'import-meta-env';

function isImportMeta(node) {
	return ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword;
}

function factory() {
	return (context) => (sourceFile) => {
		const visit = (node) => {
			if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'glob' && isImportMeta(node.expression.expression)) {
				const pattern = node.arguments[0] && ts.isStringLiteral(node.arguments[0]) ? node.arguments[0].text : '';
				return ts.factory.createCallExpression(
					ts.factory.createPropertyAccessExpression(ts.factory.createIdentifier('globalThis'), ts.factory.createIdentifier('__cadReadGlob')),
					undefined,
					[ts.factory.createStringLiteral(pattern)],
				);
			}

			if (ts.isPropertyAccessExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'env' && isImportMeta(node.expression.expression)) {
				const key = node.name.text;
				if (key === 'PROD') {
					const prod = ts.factory.createPropertyAccessExpression(
						ts.factory.createPropertyAccessExpression(ts.factory.createIdentifier('globalThis'), '__cadEnv'),
						ts.factory.createIdentifier('PROD'),
					);
					return ts.factory.createParenthesizedExpression(ts.factory.createBinaryExpression(prod, ts.SyntaxKind.EqualsEqualsEqualsToken, ts.factory.createTrue()));
				}
				if (key === 'DEV') return ts.factory.createTrue();
				if (key === 'MODE') return ts.factory.createStringLiteral('test');
				const read = ts.factory.createPropertyAccessExpression(
					ts.factory.createPropertyAccessExpression(ts.factory.createIdentifier('globalThis'), '__cadEnv'),
					ts.factory.createIdentifier(key),
				);
				const fallback = ts.factory.createStringLiteral(key in testEnv ? String(testEnv[key]) : '');
				return ts.factory.createParenthesizedExpression(ts.factory.createBinaryExpression(read, ts.SyntaxKind.BarBarToken, fallback));
			}

			return ts.visitEachChild(node, visit, context);
		};

		const visited = ts.visitNode(sourceFile, visit);
		const file = String(sourceFile.fileName).replace(/\\/g, '/');
		if (!file.endsWith('/src/worker/geometry.ts')) return visited;
		return workerSelf(visited);
	};
}

/** The worker's `self` is the host global. Node modules do not have that name. */
function workerSelf(sourceFile) {
	const statement = ts.factory.createVariableStatement(
		undefined,
		ts.factory.createVariableDeclarationList(
			[
				ts.factory.createVariableDeclaration(
					'self',
					undefined,
					undefined,
					ts.factory.createPropertyAccessExpression(ts.factory.createIdentifier('globalThis'), 'self'),
				),
			],
			ts.NodeFlags.Const,
		),
	);
	const statements = [...sourceFile.statements];
	let at = 0;
	while (at < statements.length && ts.isImportDeclaration(statements[at])) at += 1;
	statements.splice(at, 0, statement);
	return ts.factory.updateSourceFile(sourceFile, statements);
}

module.exports = { name, version, factory };
