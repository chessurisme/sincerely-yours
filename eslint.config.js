// Catches mistakes before they ship: names used but never defined, imports
// and variables left unused. Run with `npm run lint`.
import js from "@eslint/js";
import globals from "globals";

export default [
	{ ignores: ["dist/", "node_modules/", "public/", "extension/", "test-results/", "playwright-report/", "work/"] },
	js.configs.recommended,
	{
		languageOptions: {
			ecmaVersion: 2024,
			sourceType: "module",
			// `chrome`: the Chrome extension's API, used only where it exists.
			// `__APP_VERSION__`: filled in at build time by `define` in vite.config.js.
			globals: { ...globals.browser, ...globals.serviceworker, chrome: "readonly", __APP_VERSION__: "readonly" },
		},
		rules: {
			"no-unused-vars": ["error", { args: "none", caughtErrors: "none", varsIgnorePattern: "^_", ignoreRestSiblings: true }],
			"no-irregular-whitespace": ["error", { skipRegExps: true, skipStrings: true }],
			"no-empty": ["error", { allowEmptyCatch: true }],
		},
	},
	{ files: ["api/**", "scripts/**", "tests/**", "vite.config.js", "eslint.config.js", "playwright.config.js"], languageOptions: { globals: { ...globals.node } } },
];
