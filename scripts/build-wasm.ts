import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const repoRoot = resolve(import.meta.dirname, '..')
const nativeDir = join(repoRoot, 'native', 'gto')
const buildDir = join(repoRoot, 'tmp', 'build-wasm')
const outWasm = join(repoRoot, 'app', 'data', 'public', 'river-gto.wasm')

function findEmcmake(): { cmd: string[]; env: Record<string, string | undefined> } {
  const candidates = [
    resolve(repoRoot, '.emsdk'),
    resolve(repoRoot, '..', '..', '.emsdk'),
    process.env.EMSDK ? resolve(process.env.EMSDK) : '',
  ].filter(Boolean)

  for (const sdk of candidates) {
    const py = join(sdk, 'python', '3.13.3_64bit', 'python.exe')
    const node = join(sdk, 'node', '24.19.0_64bit', 'node.exe')
    const emcmakePy = join(sdk, 'upstream', 'emscripten', 'emcmake.py')
    const emBinDir = join(sdk, 'upstream', 'emscripten')
    if (existsSync(py) && existsSync(emcmakePy)) {
      const sep = process.platform === 'win32' ? ';' : ':'
      return {
        cmd: [py, emcmakePy],
        env: {
          ...process.env,
          EMSDK: sdk,
          EMSDK_PYTHON: py,
          ...(existsSync(node) ? { EMSDK_NODE: node } : {}),
          PATH: `${emBinDir}${sep}${sdk}${sep}${process.env.PATH ?? ''}`,
        },
      }
    }
  }

  return {
    cmd: ['emcmake'],
    env: { ...process.env },
  }
}

mkdirSync(buildDir, { recursive: true })
const { cmd, env } = findEmcmake()

console.log('[wasm:build] Configuring Emscripten CMake build...')
const cfg = Bun.spawnSync(
  [...cmd, 'cmake', '-S', nativeDir, '-B', buildDir, '-G', 'Ninja', '-DCMAKE_BUILD_TYPE=Release'],
  { env, stdout: 'inherit', stderr: 'inherit' },
)
if (cfg.exitCode !== 0) {
  throw new Error(`CMake configure failed with exit code ${cfg.exitCode}`)
}

console.log('[wasm:build] Compiling river-gto.wasm (-O3 -msimd128 -fwasm-exceptions)...')
const bld = Bun.spawnSync(['cmake', '--build', buildDir, '--config', 'Release', '--target', 'river-gto-wasm'], {
  env,
  stdout: 'inherit',
  stderr: 'inherit',
})
if (bld.exitCode !== 0) {
  throw new Error(`CMake build failed with exit code ${bld.exitCode}`)
}

const builtWasm = join(buildDir, 'river-gto.wasm')
if (!existsSync(builtWasm)) {
  throw new Error(`Expected built WASM at ${builtWasm}`)
}

copyFileSync(builtWasm, outWasm)
const sizeKb = (statSync(outWasm).size / 1024).toFixed(1)
console.log(`[wasm:build] Wrote ${outWasm} (${sizeKb} KB)`)
