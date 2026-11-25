import * as path from 'node:path'
import { createAssetServer } from 'remix/assets'

export const rootDir = path.resolve(import.meta.dirname, '..')
const nodeEnv = process.env.NODE_ENV ?? 'development'
const isDevelopment = nodeEnv === 'development'
const isProduction = nodeEnv === 'production'

export const assets = createAssetServer({
  basePath: '/assets',
  rootDir,
  allowFiles: ['app/routes.ts', 'app/**/public/**'],
  allowPackages: ['remix'],
  denyFiles: ['app/**/*.test.*'],
  files: {
    extensions: ['.svg'],
  },
  target: { chrome: '109', firefox: '115', safari: '16' },
  sourceMaps: isDevelopment ? 'external' : undefined,
  minify: isProduction,
  fingerprint: isProduction,
  watch: isDevelopment,
})

const SCRIPT_ENTRY = 'app/actions/public/entry.ts'
const CFR_WORKER_ENTRY = 'app/data/public/cfr-worker.ts'
const STYLESHEET = 'app/ui/public/styles/workbench.css'

export async function getMainScriptEntry() {
  return await assets.getScriptEntry(SCRIPT_ENTRY)
}

export async function getCfrWorkerHref() {
  return await assets.getHref(CFR_WORKER_ENTRY)
}

export async function getStylesheetHref() {
  return await assets.getHref(STYLESHEET)
}
