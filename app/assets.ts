import * as path from 'node:path'
import { createAssetServer } from 'remix/assets'

export const rootDir = path.resolve(import.meta.dirname, '..')
const nodeEnv = process.env.NODE_ENV ?? 'development'
const isDevelopment = nodeEnv === 'development'
const isProduction = nodeEnv === 'production'

const CFR_WORKER_FILE = path.join(rootDir, 'app', 'data', 'public', 'cfr-worker.ts')

async function buildSelfContainedCfrWorker(): Promise<string | null> {
  if (typeof Bun === 'undefined' || typeof Bun.build !== 'function') return null
  try {
    const out = await Bun.build({
      entrypoints: [CFR_WORKER_FILE],
      target: 'browser',
      format: 'esm',
    })
    const artifact = out.outputs[0]
    return artifact ? await artifact.text() : null
  } catch {
    return null
  }
}

const bundledCfrWorkerSource = isProduction ? await buildSelfContainedCfrWorker() : null

export const assets = createAssetServer({
  basePath: '/assets',
  rootDir,
  allowFiles: ['app/routes.ts', 'app/**/public/**'],
  allowPackages: ['remix'],
  denyFiles: ['app/**/*.test.*'],
  files: {
    extensions: ['.svg', '.wasm'],
  },
  scripts: bundledCfrWorkerSource
    ? {
        loaders: [
          (url, context, nextLoad) => {
            if (url.endsWith('/cfr-worker.ts')) {
              return {
                format: 'module',
                shortCircuit: true,
                source: bundledCfrWorkerSource,
              }
            }
            return nextLoad(url, context)
          },
        ],
      }
    : undefined,
  target: { chrome: '109', firefox: '115', safari: '16' },
  sourceMaps: isDevelopment ? 'external' : undefined,
  minify: isProduction,
  fingerprint: isProduction,
  watch: isDevelopment,
})

const SCRIPT_ENTRY = 'app/actions/public/entry.ts'
const CFR_WORKER_ENTRY = 'app/data/public/cfr-worker.ts'
const GTO_WASM_ENTRY = 'app/data/public/river-gto.wasm'
const STYLESHEET = 'app/ui/public/styles/workbench.css'

export async function getMainScriptEntry() {
  return await assets.getScriptEntry(SCRIPT_ENTRY)
}

export async function getCfrWorkerHref() {
  return await assets.getHref(CFR_WORKER_ENTRY)
}

export async function getGtoWasmHref() {
  return await assets.getHref(GTO_WASM_ENTRY)
}

export async function getStylesheetHref() {
  return await assets.getHref(STYLESHEET)
}
