// Run from the project root after npm run build. A local subpath exercises
// the same relative URLs the static site will use on GitHub Pages.
import { preview } from 'vite'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const root = process.cwd()
const work = resolve('.local-tools/production-m3')
mkdirSync(work, { recursive: true })
const base = '/rift-quarry/'
const server = await preview({
  configFile: false,
  root,
  base,
  build: { outDir: resolve('dist') },
  preview: { host: '127.0.0.1', port: 0, open: false },
})
try {
  process.env.QUARRY_URL = 'http://127.0.0.1:' + server.httpServer.address().port + base
  console.log('Production subpath', process.env.QUARRY_URL)
  process.chdir(work) // Keep the main acceptance captures intact.
  await import('./capture.mjs')
} finally {
  process.chdir(root)
  await server.close()
}
