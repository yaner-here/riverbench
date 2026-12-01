import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'

const repoRoot = resolve(import.meta.dirname, '..')
const nativeDir = join(repoRoot, 'native', 'gto')
const buildDir = join(repoRoot, 'tmp', 'build-wasm')
const outWasm = join(repoRoot, 'app', 'data', 'public', 'river-gto.wasm')

class WasmBuildError extends Error {}

function isFile(path: string) {
  return existsSync(path) && statSync(path).isFile()
}

function executable(name: string, env: NodeJS.ProcessEnv, windows = process.platform === 'win32') {
  return Bun.which(windows ? `${name}.exe` : name, { PATH: env.PATH ?? env.Path ?? '' })
}

function findPython(sdk: string, env: NodeJS.ProcessEnv, windows: boolean) {
  if (env.EMSDK_PYTHON && isFile(env.EMSDK_PYTHON)) return resolve(env.EMSDK_PYTHON)
  const pythonDir = join(sdk, 'python')
  if (windows && existsSync(pythonDir) && statSync(pythonDir).isDirectory()) {
    const python = readdirSync(pythonDir)
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
      .map((version) => join(pythonDir, version, 'python.exe'))
      .find(isFile)
    if (python) return python
  }
  return executable('python3', env, windows) ?? executable('python', env, windows)
}

export function findEmcmake(root: string, env: NodeJS.ProcessEnv, windows = process.platform === 'win32') {
  const launcher = executable('emcmake', env, windows)
  if (launcher && !windows) return { cmd: [launcher], env }

  const activePath = env.PATH ?? env.Path ?? ''
  const explicitConfig = env.EM_CONFIG ? resolve(env.EM_CONFIG) : undefined
  const pathDirs = activePath.split(delimiter).map((dir) => dir.replace(/^"(.*)"$/, '$1')).filter(Boolean)
  const nearby = [root, dirname(root), resolve(root, '..', '..')]
    .flatMap((dir) => [join(dir, '.emsdk'), join(dir, 'emsdk')])
  const compilerDirs = [
    ...(env.EMSDK ? [join(resolve(env.EMSDK), 'upstream', 'emscripten')] : []),
    ...(explicitConfig ? [join(dirname(explicitConfig), 'upstream', 'emscripten')] : []),
    ...pathDirs,
    ...nearby.map((sdk) => join(sdk, 'upstream', 'emscripten')),
  ]
  let sdkIssue: string | undefined
  for (const compilerDir of new Set(compilerDirs)) {
    const emcmake = resolve(compilerDir, 'emcmake.py')
    if (!isFile(emcmake)) continue
    const sdk = resolve(compilerDir, '..', '..')
    const config = explicitConfig ?? join(sdk, '.emscripten')
    if (!isFile(config)) {
      sdkIssue ??= `Emscripten configuration not found at ${config}. Activate the SDK or set EM_CONFIG to an existing configuration file.`
      continue
    }
    const python = findPython(sdk, env, windows)
    if (!python) {
      sdkIssue ??= `Python 3 not found for the Emscripten SDK at ${sdk}. Install the SDK's bundled Python or put Python 3 on PATH.`
      continue
    }

    // The Windows SDK launchers are scripts. Run Python directly and let the SDK configuration select Node.
    const childEnv: NodeJS.ProcessEnv = {
      ...env, EMSDK: sdk, EM_CONFIG: config, EMSDK_PYTHON: python,
      PATH: [dirname(emcmake), sdk, dirname(python), activePath].filter(Boolean).join(delimiter),
    }
    delete childEnv.Path
    return { cmd: [python, '-E', emcmake], env: childEnv }
  }
  if (launcher) return { cmd: [launcher], env }
  throw new WasmBuildError(sdkIssue ?? 'Emscripten compiler launcher (emcmake) not found. Install and activate the Emscripten SDK, or set EMSDK to your installed SDK directory. See README.md.')
}

function buildWasm() {
  const { cmd, env } = findEmcmake(repoRoot, process.env)
  const cmake = executable('cmake', env)
  if (!cmake) throw new WasmBuildError('CMake (cmake) not found. Install CMake and add it to PATH.')
  if (!executable('ninja', env)) throw new WasmBuildError('Ninja (ninja) not found. Install Ninja and add it to PATH.')
  mkdirSync(buildDir, { recursive: true })

  console.log('[wasm:build] Configuring Emscripten CMake build...')
  const cfg = Bun.spawnSync(
    [...cmd, cmake, '-S', nativeDir, '-B', buildDir, '-G', 'Ninja', '-DCMAKE_BUILD_TYPE=Release'],
    { env, stdout: 'inherit', stderr: 'inherit' },
  )
  if (cfg.exitCode !== 0) throw new WasmBuildError(`CMake configure failed with exit code ${cfg.exitCode}`)

  console.log('[wasm:build] Compiling river-gto.wasm (-O3 -msimd128 -fwasm-exceptions)...')
  const bld = Bun.spawnSync([cmake, '--build', buildDir, '--config', 'Release', '--target', 'river-gto-wasm'], {
    env, stdout: 'inherit', stderr: 'inherit',
  })
  if (bld.exitCode !== 0) throw new WasmBuildError(`CMake build failed with exit code ${bld.exitCode}`)

  const builtWasm = join(buildDir, 'river-gto.wasm')
  if (!isFile(builtWasm)) throw new WasmBuildError(`Expected built WASM at ${builtWasm}`)
  copyFileSync(builtWasm, outWasm)
  const sizeKb = (statSync(outWasm).size / 1024).toFixed(1)
  console.log(`[wasm:build] Wrote ${outWasm} (${sizeKb} KB)`)
}

if (import.meta.main) {
  try {
    buildWasm()
  } catch (error) {
    if (!(error instanceof WasmBuildError)) throw error
    console.error(`[wasm:build] ${error.message}`)
    process.exitCode = 1
  }
}
