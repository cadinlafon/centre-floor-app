import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['**/.wrangler', 'dist', 'admin/dist', 'public', 'admin/public', '_backup']),
  {
    files: ['src/**/*.{js,jsx}', 'admin/src/**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
  {
    // The UI kit is a bag of styled primitives plus a few helpers; hot-reload purity doesn't matter here.
    files: ['admin/src/ui.jsx'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
  {
    files: ['admin/vite.config.js', 'tests/**/*.mjs', 'scripts/**/*.mjs'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node, sourceType: 'module' },
  },
  {
    files: ['server/**/*.js'],
    extends: [js.configs.recommended],
    languageOptions: {
      globals: globals.node,
      sourceType: 'module',
    },
  },
])
