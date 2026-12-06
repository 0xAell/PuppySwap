import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: {
    license: { fileName: 'THIRD_PARTY_LICENSES.md' },
  },
  plugins: [{
    name: 'puppyswap-public-docs',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'llms.txt',
        source: readFileSync(new URL('../llms.txt', import.meta.url), 'utf8'),
      })
      this.emitFile({
        type: 'asset',
        fileName: 'LICENSE.txt',
        source: readFileSync(new URL('./LICENSE', import.meta.url), 'utf8'),
      })
    },
  }],
})
