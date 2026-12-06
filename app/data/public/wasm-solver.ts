/**
 * Isomorphic WebAssembly binding for `native/gto` (`river-gto.wasm`).
 * Runs identically in Browser Main Thread, Browser Web Worker, and Bun/Node
 * with zero Node module specifiers so Remix browser asset boundaries remain pure.
 */

export const MAX_WASM_SOLVE_ITERATIONS = 1_200
export const DEFAULT_NASH_CONV_TARGET_BB = 0.05
export const WASM_STOP_LABELS = {
  iteration_limit: '达到迭代上限',
  target_reached: '达到 NashConv 目标',
  work_budget: '达到工作量上限',
} as const
export type WasmStopReason = keyof typeof WASM_STOP_LABELS

export type WasmSolveTrace = {
  abi: number
  input: { model: string; trace?: string; flags?: number }
  calls: { function: string; arguments: number[]; result?: number }[]
  progress?: number[]
  outputJson?: string
  error?: string
}

export type WasmTraceReceiver = (trace: WasmSolveTrace) => void

export function parseNashConvTarget(value: unknown): number | undefined {
  const target = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  return typeof target === 'number' && Number.isFinite(target) && target >= 0 ? target : undefined
}

export function parseWasmIterationBudget(value: unknown): number | undefined {
  const number = typeof value === 'string' ? Number(value) : value
  if (typeof number === 'number' && Number.isInteger(number) && number >= 1 && number <= MAX_WASM_SOLVE_ITERATIONS) return number
}

export interface GtoWasmExports {
  memory: WebAssembly.Memory
  _initialize?: () => void
  gto_engine_abi: () => number
  gto_alloc: (bytes: number) => number
  gto_free: (ptr: number) => void
  gto_last_error: () => number
  gto_output_data: () => number
  gto_output_size: () => number
  gto_rank_hand: (variant: number, handPtr: number, handLen: number, boardPtr: number) => number
  gto_sample_preflop: (modelPtr: number, modelLen: number, tracePtr: number, traceLen: number,
    seed: number, iterations: number, evaluations: number) => number
  gto_sample_preflop_create: (modelPtr: number, modelLen: number, tracePtr: number, traceLen: number, seed: number) => number
  gto_sample_preflop_step: (id: number, iterations: number) => number
  gto_sample_preflop_report: (id: number, evaluationsLow: number, evaluationsHigh: number) => number
  gto_sample_preflop_destroy: (id: number) => void
  gto_solve_full_tree: (modelPtr: number, modelLen: number, tracePtr: number, traceLen: number) => number
  gto_compact_create: (modelPtr: number, modelLen: number, flags: number) => number
  gto_compact_step: (sessionId: number, batchIterations: number) => number
  gto_compact_is_done: (sessionId: number) => number
  gto_compact_finalize: (sessionId: number) => number
  gto_compact_destroy: (sessionId: number) => void
  gto_fast_create: (
    variant: number,
    holeCount: number,
    pot: number,
    numOpponents: number,
    iterations: number,
    drawsNeeded: number,
    boardPtr: number,
    boardLen: number,
    runoutsPtr: number,
    numRunouts: number,
    remDeckPtr: number,
    remDeckLen: number,
    heroCardsPtr: number,
    heroCount: number,
    vilWeightsPtr: number,
    vilCardsPtr: number,
    vilCount: number,
    aaPtr: number,
    bbPtr: number,
    wwPtr: number,
    numPairs: number,
    nodeMetaPtr: number,
    nodeInvPtr: number,
    numNodes: number,
    nodeChildrenPtr: number,
    totalChildren: number,
    lockedMaskPtr: number,
    lockedProbsPtr: number,
    firstAggChildIdx: number,
  ) => number
  gto_fast_step_runouts: (sessionId: number, batchRunouts: number) => number
  gto_fast_step_cfr: (sessionId: number, batchIterations: number) => number
  gto_fast_finalize: (
    sessionId: number,
    outRootProbsPtr: number,
    outRootActionEvsPtr: number,
    outHeroEqPtr: number,
    outHeroCfReachPtr: number,
    outHeroBlockedVilFoldPtr: number,
    outVilFoldProbPtr: number,
    outScalarsPtr: number,
  ) => number
  gto_fast_destroy: (sessionId: number) => void
  gto_solve_river_tree: (
    pot: number,
    iterations: number,
    numRanges0: number,
    numRanges1: number,
    aaPtr: number,
    bbPtr: number,
    dsPtr: number,
    wwPtr: number,
    numPairs: number,
    nodeMetaPtr: number,
    nodeInvPtr: number,
    numNodes: number,
    rootIdx: number,
    nodeChildrenPtr: number,
    frozenMaskPtr: number,
    frozenProbsPtr: number,
    outProbsPtr: number,
    outEvsPtr: number,
    outActualReachPtr: number,
    outCfReachPtr: number,
    outScalarsPtr: number,
  ) => number
  gto_solve_public_tree: (
    iterations: number,
    numRanges0: number,
    numRanges1: number,
    aaPtr: number,
    bbPtr: number,
    wwPtr: number,
    numPairs: number,
    nodeMetaPtr: number,
    numNodes: number,
    rootIdx: number,
    nodeChildrenPtr: number,
    totalChildren: number,
    chanceProbsPtr: number,
    termPayoffsPtr: number,
    outProbsPtr: number,
    outEvsPtr: number,
    outNodeReachPtr: number,
    outChanceEdgeReachPtr: number,
    outActualReachPtr: number,
    outCfReachPtr: number,
    outScalarsPtr: number,
  ) => number
}

export type SpotWasmExports = Pick<GtoWasmExports, 'memory' | 'gto_engine_abi' | 'gto_alloc' | 'gto_free' |
  'gto_last_error' | 'gto_output_data' | 'gto_output_size' | 'gto_solve_full_tree'>

export interface CompactSolveRow {
  player: number
  information_set: string
  actions: string[]
  probabilities: number[]
  reach: number
  counterfactual_reach: number
  action_evs: Array<number | null>
  equity?: number
}

export interface CompactSolveOutput {
  engine: 'cpp17'
  schema: string
  public_nodes: number
  compatible_deals: number
  supported_hands: [number, number]
  compressed_turn_orbits?: number
  compressed_river_orbits?: number
  variant: 'nlhe' | 'plo4' | 'plo5'
  chips_per_bb: number
  algorithm: 'cfr_plus' | 'dcfr'
  iterations: number
  stop_reason: WasmStopReason
  nodes: number
  nash_conv: number
  constrained_nash_conv: number
  locked_information_sets: number
  expected_utilities: number[]
  strategy: CompactSolveRow[]
}

const utf8Encoder = new TextEncoder()
const utf8Decoder = new TextDecoder()

let cachedExports: GtoWasmExports | null = null
let loadingPromise: Promise<GtoWasmExports> | null = null
let configuredWasmUrl: string | null = null
let fullTreeProgress: ((percent: number) => void) | undefined

export function withGtoFullTreeProgress<T>(onProgress: ((percent: number) => void) | undefined, solve: () => T): T {
  const previous = fullTreeProgress
  fullTreeProgress = onProgress
  try {
    return solve()
  } finally {
    fullTreeProgress = previous
  }
}

export function resolveGtoWasmUrl(): string {
  if (configuredWasmUrl) return configuredWasmUrl
  const g = globalThis as Record<string, any>
  if (typeof g.__RW_GTO_WASM_HREF__ === 'string' && g.__RW_GTO_WASM_HREF__) {
    return g.__RW_GTO_WASM_HREF__
  }
  if (typeof document !== 'undefined') {
    const meta = document.querySelector('meta[name="rw-gto-wasm"]')
    const href = meta?.getAttribute('content')
    if (href) return href
  }
  if (typeof self !== 'undefined' && typeof self.location?.href === 'string') {
    try {
      const param = new URL(self.location.href).searchParams.get('wasm')
      if (param) return param
    } catch {}
  }
  return new URL('./river-gto.wasm', import.meta.url).href
}

function buildWasmImports(getMemory: () => WebAssembly.Memory | null): WebAssembly.Imports {
  return {
    env: {
      emscripten_notify_memory_growth: () => {},
      gto_full_tree_progress: (percent: number) => fullTreeProgress?.(percent),
    },
    wasi_snapshot_preview1: {
      proc_exit: (code: number) => {
        throw new Error(`WASM proc_exit(${code})`)
      },
      fd_close: () => 0,
      fd_seek: () => 0,
      fd_read: () => 0,
      fd_write: (_fd: number, _iovs: number, _iovsLen: number, nwrittenPtr: number) => {
        const mem = getMemory()
        if (mem && nwrittenPtr) {
          new DataView(mem.buffer).setUint32(nwrittenPtr, 0, true)
        }
        return 0
      },
      environ_sizes_get: (countPtr: number, bufSizePtr: number) => {
        const mem = getMemory()
        if (mem) {
          const dv = new DataView(mem.buffer)
          dv.setUint32(countPtr, 0, true)
          dv.setUint32(bufSizePtr, 0, true)
        }
        return 0
      },
      environ_get: () => 0,
      clock_time_get: (_id: number, _prec: bigint, outPtr: number) => {
        const mem = getMemory()
        if (mem && outPtr) {
          const ns = BigInt(Math.round(Date.now() * 1_000_000))
          new DataView(mem.buffer).setBigUint64(outPtr, ns, true)
        }
        return 0
      },
      random_get: (bufPtr: number, bufLen: number) => {
        const mem = getMemory()
        if (mem && bufLen > 0) {
          const out = new Uint8Array(mem.buffer, bufPtr, bufLen)
          if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
            crypto.getRandomValues(out)
          } else {
            out.fill(42)
          }
        }
        return 0
      },
    },
  }
}

function finalizeInstance(instance: WebAssembly.Instance): GtoWasmExports {
  const exports = instance.exports as unknown as GtoWasmExports
  exports._initialize?.()
  if (exports.gto_engine_abi?.() !== 0x43505018) {
    throw new Error('C++23 GTO WASM version mismatch. Refresh the page.')
  }
  cachedExports = exports
  return exports
}

export function getGtoWasmSync(): GtoWasmExports {
  if (cachedExports) return cachedExports

  const proc = (globalThis as Record<string, any>).process
  const fs = proc?.getBuiltinModule?.('fs')
  if (fs && typeof fs.readFileSync === 'function') {
    const wasmUrl = new URL('./river-gto.wasm', import.meta.url)
    const bytes: Uint8Array = fs.readFileSync(wasmUrl)
    const mod = new WebAssembly.Module(bytes as BufferSource)
    let memRef: WebAssembly.Memory | null = null
    const inst = new WebAssembly.Instance(mod, buildWasmImports(() => memRef))
    memRef = (inst.exports as unknown as GtoWasmExports).memory
    return finalizeInstance(inst)
  }

  throw new Error('GTO WebAssembly module is not initialized yet; call preloadGtoWasm() first.')
}

export async function preloadGtoWasm(customUrl?: string): Promise<GtoWasmExports> {
  if (cachedExports) return cachedExports
  if (customUrl) configuredWasmUrl = customUrl
  if (loadingPromise) return loadingPromise

  loadingPromise = (async () => {
    // Bun and Node can load directly from disk.
    const proc = (globalThis as Record<string, any>).process
    if (proc?.versions?.bun || proc?.versions?.node) {
      return getGtoWasmSync()
    }

    const url = resolveGtoWasmUrl()
    const response = await fetch(url)
    if (!response.ok) throw new Error(`HTTP ${response.status} fetching ${url}`)
    let memRef: WebAssembly.Memory | null = null
    const imports = buildWasmImports(() => memRef)
    const useStreaming = typeof WebAssembly.instantiateStreaming === 'function' &&
      response.headers.get('content-type')?.includes('wasm')
    const { instance } = useStreaming
      ? await WebAssembly.instantiateStreaming(response, imports)
      : await WebAssembly.instantiate(await response.arrayBuffer(), imports)
    memRef = (instance.exports as unknown as GtoWasmExports).memory
    return finalizeInstance(instance)
  })().catch((error) => {
    loadingPromise = null
    throw error
  })

  return loadingPromise
}

// Kick off non-blocking background preload in browser environments
if (typeof fetch === 'function' && typeof window !== 'undefined' && !(globalThis as any).process?.versions?.bun) {
  void preloadGtoWasm().catch(() => {})
}

export function readLastWasmError(wasm: SpotWasmExports, trace?: WasmSolveTrace): string {
  const ptr = wasm.gto_last_error()
  trace?.calls.push({ function: 'gto_last_error', arguments: [], result: ptr })
  if (!ptr) return 'Unknown GTO WASM error'
  const u8 = new Uint8Array(wasm.memory.buffer)
  let end = ptr
  while (end < u8.length && u8[end] !== 0) end++
  return utf8Decoder.decode(u8.subarray(ptr, end)) || 'Unknown GTO WASM error'
}

export function readWasmOutputString(wasm: SpotWasmExports, trace?: WasmSolveTrace): string {
  const ptr = wasm.gto_output_data()
  const len = wasm.gto_output_size()
  trace?.calls.push(
    { function: 'gto_output_data', arguments: [], result: ptr },
    { function: 'gto_output_size', arguments: [], result: len },
  )
  if (!ptr || len === 0) return ''
  return utf8Decoder.decode(new Uint8Array(wasm.memory.buffer, ptr, len))
}

/**
 * Bijection between `poker.js` card index (`0 = As .. 51 = 2c`) and
 * `native/gto` card index (`0 = 2c .. 51 = As`).
 */
export function jsCardToNative(jsCard: number): number {
  return 51 - jsCard
}

export function nativeCardToJs(nativeCard: number): number {
  return 51 - nativeCard
}

export class Arena {
  private ptrs: number[] = []
  constructor(private readonly wasm: SpotWasmExports, private readonly trace?: WasmSolveTrace) {}

  allocBytes(src: Uint8Array): number {
    const size = Math.max(1, src.byteLength)
    const ptr = this.wasm.gto_alloc(size)
    this.trace?.calls.push({ function: 'gto_alloc', arguments: [size], result: ptr })
    if (!ptr) throw new Error('GTO WASM ran out of memory')
    this.ptrs.push(ptr)
    new Uint8Array(this.wasm.memory.buffer, ptr, src.byteLength).set(src)
    return ptr
  }

  allocString(str: string): { ptr: number; len: number } {
    const bytes = utf8Encoder.encode(str)
    return { ptr: this.allocBytes(bytes), len: bytes.byteLength }
  }

  allocU32(arr: ArrayLike<number>): number {
    const byteLen = Math.max(4, arr.length * 4)
    const ptr = this.wasm.gto_alloc(byteLen)
    this.ptrs.push(ptr)
    new Uint32Array(this.wasm.memory.buffer, ptr, arr.length).set(arr)
    return ptr
  }

  allocI32(arr: ArrayLike<number>): number {
    const byteLen = Math.max(4, arr.length * 4)
    const ptr = this.wasm.gto_alloc(byteLen)
    this.ptrs.push(ptr)
    new Int32Array(this.wasm.memory.buffer, ptr, arr.length).set(arr)
    return ptr
  }

  allocI8(arr: ArrayLike<number>): number {
    const byteLen = Math.max(1, arr.length)
    const ptr = this.wasm.gto_alloc(byteLen)
    this.ptrs.push(ptr)
    new Int8Array(this.wasm.memory.buffer, ptr, arr.length).set(arr)
    return ptr
  }

  allocU8(arr: ArrayLike<number>): number {
    const byteLen = Math.max(1, arr.length)
    const ptr = this.wasm.gto_alloc(byteLen)
    this.ptrs.push(ptr)
    new Uint8Array(this.wasm.memory.buffer, ptr, arr.length).set(arr)
    return ptr
  }

  allocF64(arr: ArrayLike<number>): number {
    const byteLen = Math.max(8, arr.length * 8)
    const ptr = this.wasm.gto_alloc(byteLen)
    this.ptrs.push(ptr)
    new Float64Array(this.wasm.memory.buffer, ptr, arr.length).set(arr)
    return ptr
  }

  allocEmptyF64(count: number): number {
    const byteLen = Math.max(8, count * 8)
    const ptr = this.wasm.gto_alloc(byteLen)
    this.ptrs.push(ptr)
    new Float64Array(this.wasm.memory.buffer, ptr, count).fill(0)
    return ptr
  }

  readF64(ptr: number, count: number): Float64Array {
    return new Float64Array(this.wasm.memory.buffer.slice(ptr, ptr + count * 8))
  }

  freeAll() {
    for (let i = this.ptrs.length - 1; i >= 0; i--) {
      const ptr = this.ptrs[i]!
      this.wasm.gto_free(ptr)
      this.trace?.calls.push({ function: 'gto_free', arguments: [ptr] })
    }
    this.ptrs.length = 0
  }
}

export function rankHandWasm(
  variant: 'nlhe' | 'plo4' | 'plo5',
  jsHandCards: readonly number[],
  jsBoardCards: readonly number[],
  wasm = getGtoWasmSync(),
): number {
  if (jsBoardCards.length !== 5) throw new Error('GTO hand ranking requires five board cards')
  const vCode = variant === 'nlhe' ? 0 : variant === 'plo4' ? 1 : 2
  const arena = new Arena(wasm)
  try {
    const handPtr = arena.allocU32(jsHandCards.map(jsCardToNative))
    const boardPtr = arena.allocU32(jsBoardCards.map(jsCardToNative))
    const rank = wasm.gto_rank_hand(vCode, handPtr, jsHandCards.length, boardPtr)
    if (rank === 0) throw new Error(readLastWasmError(wasm))
    return rank
  } finally {
    arena.freeAll()
  }
}

export const COMPACT_FLAG_SINGLE_PRECISION = 1
export const COMPACT_FLAG_COMPRESS_RUNOUTS = 2
export const COMPACT_FLAG_INITIAL_STREET_ONLY = 4

export function createCompactWasmSession(
  modelText: string,
  flags = 0,
  wasm = getGtoWasmSync(),
  onWasmTrace?: WasmTraceReceiver,
): {
  step: (batchIterations: number) => number
  isDone: () => boolean
  finalize: () => CompactSolveOutput
  destroy: () => void
} {
  const trace: WasmSolveTrace | undefined = onWasmTrace && {
    abi: wasm.gto_engine_abi(), input: { model: modelText, flags }, calls: [],
  }
  if (trace) onWasmTrace?.(trace)
  const wasmError = () => {
    const message = readLastWasmError(wasm, trace)
    if (trace) trace.error = message
    return new Error(message)
  }
  const arena = new Arena(wasm, trace)
  let sessionId = 0
  try {
    const { ptr, len } = arena.allocString(modelText)
    sessionId = wasm.gto_compact_create(ptr, len, flags)
    trace?.calls.push({ function: 'gto_compact_create', arguments: [ptr, len, flags], result: sessionId })
  } finally {
    arena.freeAll()
  }
  if (!sessionId) {
    throw wasmError()
  }

  let destroyed = false
  return {
    step(batchIterations: number): number {
      if (destroyed) throw new Error('Compact WASM session already destroyed')
      const batch = Math.max(1, batchIterations)
      const done = wasm.gto_compact_step(sessionId, batch)
      trace?.calls.push({ function: 'gto_compact_step', arguments: [sessionId, batch], result: done })
      if (done < 0) throw wasmError()
      return done
    },
    isDone(): boolean {
      if (destroyed) throw new Error('Compact WASM session already destroyed')
      const done = wasm.gto_compact_is_done(sessionId)
      trace?.calls.push({ function: 'gto_compact_is_done', arguments: [sessionId], result: done })
      if (done < 0) throw wasmError()
      return done === 1
    },
    finalize(): CompactSolveOutput {
      if (destroyed) throw new Error('Compact WASM session already destroyed')
      const rc = wasm.gto_compact_finalize(sessionId)
      trace?.calls.push({ function: 'gto_compact_finalize', arguments: [sessionId], result: rc })
      if (rc !== 0) throw wasmError()
      const jsonText = readWasmOutputString(wasm, trace)
      if (trace) trace.outputJson = jsonText
      const result = JSON.parse(jsonText) as CompactSolveOutput
      if (result.engine !== 'cpp17' || !Object.hasOwn(WASM_STOP_LABELS, result.stop_reason)) {
        throw new Error('Invalid C++23 WASM solve result')
      }
      return result
    },
    destroy() {
      if (!destroyed) {
        destroyed = true
        wasm.gto_compact_destroy(sessionId)
        trace?.calls.push({ function: 'gto_compact_destroy', arguments: [sessionId] })
      }
    },
  }
}
