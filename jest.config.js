/** @type {import('jest').Config} */
export default {
	preset: 'ts-jest/presets/default-esm',
	testEnvironment: 'node',
	roots: ['<rootDir>'],
	testMatch: ['<rootDir>/test/**/*.test.ts'],
	coverageProvider: 'v8',
	setupFiles: ['<rootDir>/test/setup.ts'],
	moduleNameMapper: {
		'replicad_single\\.wasm(\\?url)?$': '<rootDir>/test/wasmUrl.ts',
		'^@/.*\\.(css|ttf|wasm|svg)(\\?.*)?$': '<rootDir>/test/fileMock.ts',
		'\\.(css|ttf|wasm|svg)(\\?.*)?$': '<rootDir>/test/fileMock.ts',
		'\\?url$': '<rootDir>/test/fileMock.ts',
		'^custom-web-component$': '<rootDir>/node_modules/custom-web-component/src/CustomHTMLElement.js',
		'^@/(.*)$': '<rootDir>/src/$1',
	},
	transform: {
		'replicad_single\\.js$': '<rootDir>/test/opencascade-dirname.cjs',
		'^.+\\.tsx?$': [
			'ts-jest',
			{
				useESM: true,
				tsconfig: 'tsconfig.jest.json',
				diagnostics: false,
				astTransformers: {
					before: [{ path: '<rootDir>/test/import-meta-env-transformer.cjs' }],
				},
			},
		],
	},
	transformIgnorePatterns: ['/node_modules/(?!(custom-web-component|lit-html|replicad-opencascadejs)/)'],
	extensionsToTreatAsEsm: ['.ts'],
	coverageDirectory: 'coverage',
	coverageReporters: ['text', 'lcov', 'html', 'json-summary'],
	collectCoverageFrom: ['src/**/*.ts', '!src/**/*.d.ts', '!src/types/document.ts', '!src/types/model.ts'],
	testTimeout: 10000,
	maxWorkers: '50%',
};
