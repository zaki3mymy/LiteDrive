import { fileURLToPath, URL } from 'node:url'

import js from '@eslint/js'
import skipFormatting from '@vue/eslint-config-prettier/skip-formatting'
import { defineConfig, includeIgnoreFile } from 'eslint/config'
import pluginVue from 'eslint-plugin-vue'
import globals from 'globals'

export default defineConfig([
  includeIgnoreFile(fileURLToPath(new URL('.gitignore', import.meta.url))),
  js.configs.recommended,
  pluginVue.configs['flat/essential'],
  skipFormatting,
  {
    files: ['src/**/*.{js,vue}'],
    languageOptions: { globals: globals.browser }
  },
  {
    files: ['e2e/**/*.js', '*.config.js'],
    languageOptions: { globals: globals.node }
  }
])
