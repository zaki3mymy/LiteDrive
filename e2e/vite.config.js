import { fileURLToPath, URL } from 'node:url'

import { mergeConfig } from 'vite'

import baseConfig from '../vite.config.js'

export default mergeConfig(baseConfig, {
  resolve: {
    alias: {
      './aws-exports': fileURLToPath(new URL('./support/aws-config.js', import.meta.url))
    }
  },
  build: {
    outDir: 'dist-e2e'
  }
})
