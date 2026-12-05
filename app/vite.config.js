import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: {
    license: { fileName: 'THIRD_PARTY_LICENSES.md' },
  },
  plugins: [{
    name: 'puppyswap-license',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'LICENSE.txt',
        source: readFileSync(new URL('./LICENSE', import.meta.url), 'utf8'),
      })
    },
  }],
})
