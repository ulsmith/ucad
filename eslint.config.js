import eslint from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier/flat';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const browserGlobals = {
	...globals.browser,
	NodeJS: 'readonly',
	RequestInit: 'readonly',
	RequestInfo: 'readonly',
	Response: 'readonly',
};

export default tseslint.config(
	{ ignores: ['node_modules/**', 'dist/**', '.build/**', 'coverage/**'] },
	eslint.configs.recommended,
	tseslint.configs.recommended,
	{
		rules: {
			'no-unused-vars': 'off',
			'no-redeclare': 'off',
			'@typescript-eslint/no-unused-vars': 'error',
			'@typescript-eslint/no-explicit-any': 'off',
			'@typescript-eslint/no-empty-function': 'off',
		},
	},
	eslintConfigPrettier,
	{
		files: ['src/**/*.ts'],
		languageOptions: { globals: browserGlobals },
	},
	{
		files: ['public/**/*.js'],
		languageOptions: { globals: { ...browserGlobals, ...globals.serviceworker } },
	},
	{
		files: ['vite.config.js', 'jest.config.js', 'test/**/*.ts', 'test/**/*.mjs', 'test/**/*.cjs'],
		languageOptions: { globals: { ...globals.node, ...globals.jest } },
	},
);
