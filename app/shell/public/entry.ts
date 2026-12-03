import {
  detectMultipleImportMapSupport,
  importModule,
  preloadShim,
} from 'remix/multiple-import-maps-polyfill'
import { run } from 'remix/component'
import { initializeBrowserLocale } from '../../ui/public/i18n/i18n.ts'

initializeBrowserLocale()

const app = run({
  async loadModule(moduleUrl, exportName) {
    let asset = new URL(moduleUrl, location.href)
    if (asset.origin !== location.origin || !asset.pathname.startsWith('/assets/')) {
      throw new Error('拒绝从未知地址加载组件。')
    }
    let mod = await importModule(moduleUrl)
    let Component = mod[exportName]
    if (typeof Component !== 'function') {
      throw new Error(`Unknown component: ${moduleUrl}#${exportName}`)
    }
    return Component
  },
  async processClientEntryPreloads(preloads) {
    if (await detectMultipleImportMapSupport()) return preloads

    preloadShim(preloads)
    return []
  },
})

app.addEventListener('error', (event) => {
  console.error(event.error)
})

await app.ready()

if (import.meta.hot) {
  import.meta.hot.on('server:update', async () => {
    try {
      await app.ready()
      await app.frames.top.reload()
    } catch (error) {
      console.error('Error reloading top frame on server update', error)
    }
  })
}
