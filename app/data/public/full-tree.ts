import { Arena, jsCardToNative, nativeCardToJs, readLastWasmError, readWasmOutputString, WASM_STOP_LABELS, withGtoFullTreeProgress, type CompactSolveRow, type GtoWasmExports, type SpotWasmExports, type WasmSolveTrace, type WasmStopReason, type WasmTraceReceiver } from './wasm-solver.ts'

export type FullTreeAlgorithm = 'vanilla' | 'cfr_plus' | 'dcfr'
export type StudyRangeSource = 'independent' | 'parent-action'
export type StudySeatRanges = Readonly<Record<string, string>>
export const FULL_TREE_LABELS = {
  vanilla: '全树 Vanilla CFR', cfr_plus: '全树 CFR+', dcfr: '全树 DCFR',
} as const satisfies Record<FullTreeAlgorithm, string>

export interface FullTreeBudget {
  maxSeatGainTarget?: number
  iterations?: number
  nashConvTarget?: number | null // Omitted uses the profile default, null disables the target.
}

interface SampledOpeningEvidence {
  updateRule: FullTreeAlgorithm
  maxRegretBatch?: number
  trainingDealsPerSeed: number
  evaluationDealsPerSeed: number
  maxFrequencyDrift: number
  unstableClasses: number
  continuationCoverage?: { evaluated: number; trainedAverage: number }
  lastStrategyStreet: number
  modelNashConv?: { value: number; deals: number; exhaustive: boolean; upper95?: number }
  nashConvEstimate?: { gain: number; standardError?: number; validationDealsPerSeed: number }
  responseUpperBound?: { deployedPolicy?: boolean; maxGain: number; confidence: number; validationDealsPerSeed: number }
}

export interface FullTreeEvidence {
  maxSeatGainTarget?: number
  algorithm: FullTreeAlgorithm | 'mccfr'
  iterationBudget?: number
  nashConvTarget?: number
  stopReason: WasmStopReason
  nodes: number
  nashConv: number | null
  sampledPreflop?: SampledOpeningEvidence
  sampledStudy?: SampledOpeningEvidence
  evUnit: 'BB' | '奖金池百分点'
  combinationsBySeat: Record<string, number>
  conditionedActions?: number
  actorClassCoverage?: { solved: number; input: number }
  checkdownSamples: number
  jointHands: number
}

export interface FullTreePlan {
  maxSeatGainTarget?: number
  iterationBudget?: number
  algorithm: FullTreeAlgorithm
  variant: 'nlhe' | 'plo4' | 'plo5'
  actorPos: string
  villainPos: string
  potType: string
  combinationsBySeat: Record<string, number>
  actorRangeClasses?: number
  sampledOpening?: true
  sampledStudy?: true
  conditionedActions?: number
  nashConvTarget?: number
  model: string
  trace: string
  canonicalSuitToOriginal?: number[] // Indices in poker.js suit order.
}

export interface FullTreeResult {
  engine: 'cpp17'
  algorithm: FullTreeAlgorithm | 'mccfr'
  iterations: number
  stopReason: WasmStopReason
  nodes: number
  jointHands: number
  checkdownSamples: number
  nashConv: number | null
  sampledPreflop?: SampledOpeningEvidence
  sampledStudy?: SampledOpeningEvidence
  chipsPerBb: number
  prizePool: number
  pot: number
  stack: number
  allInTo: number
  call: number
  rows: CompactSolveRow[]
  elapsedMs: number
}

export interface SpotPolicyPlan {
  backend: string
  model: string
  trace: string
  canonicalSuitToOriginal?: number[]
}

export interface SpotPolicyResult extends Omit<FullTreeResult, 'algorithm' | 'stopReason' | 'rows'> {
  rows: (Omit<CompactSolveRow, 'reach' | 'counterfactual_reach'> & {
    reach: number | null; counterfactual_reach: number | null
  })[]
  algorithm: string
  stopReason: WasmStopReason | 'completed'
}

export function solveFullTree(plan: FullTreePlan, wasm: GtoWasmExports, onProgress?: (percent: number) => void,
  onWasmTrace?: WasmTraceReceiver): FullTreeResult {
  const backend = plan.sampledOpening || plan.sampledStudy ? 'mccfr' : plan.algorithm
  const result = solveSpotPolicy({ ...plan, backend }, wasm, onProgress, onWasmTrace)
  const sampled = result.sampledPreflop ?? result.sampledStudy
  if ((sampled && sampled.updateRule !== plan.algorithm) ||
    Boolean(result.sampledPreflop) !== Boolean(plan.sampledOpening) ||
    Boolean(result.sampledStudy) !== Boolean(plan.sampledStudy) ||
    !Object.hasOwn(WASM_STOP_LABELS, result.stopReason)) {
    throw new Error('C++17 WASM 没有返回当前模型的根节点策略。')
  }
  return result as FullTreeResult
}

export function solveSpotPolicy(plan: SpotPolicyPlan, wasm: SpotWasmExports, onProgress?: (percent: number) => void,
  onWasmTrace?: WasmTraceReceiver): SpotPolicyResult {
  if (typeof wasm.gto_solve_full_tree !== 'function') throw new Error('全树求解器未加载，请刷新页面。')
  const start = performance.now()
  const progress: number[] | undefined = onWasmTrace ? [] : undefined
  const wasmTrace: WasmSolveTrace | undefined = onWasmTrace && {
    abi: wasm.gto_engine_abi(), input: { model: plan.model, trace: plan.trace }, calls: [], progress,
  }
  if (wasmTrace) onWasmTrace?.(wasmTrace)
  const arena = new Arena(wasm, wasmTrace)
  try {
    const model = arena.allocString(plan.model)
    const trace = arena.allocString(plan.trace)
    const status = withGtoFullTreeProgress(progress ? (percent) => {
      progress.push(percent)
      onProgress?.(percent)
    } : onProgress,
      () => wasm.gto_solve_full_tree(model.ptr, model.len, trace.ptr, trace.len))
    wasmTrace?.calls.push({
      function: 'gto_solve_full_tree', arguments: [model.ptr, model.len, trace.ptr, trace.len], result: status,
    })
    if (status !== 0) {
      const reason = readLastWasmError(wasm, wasmTrace)
      if (wasmTrace) wasmTrace.error = reason
      if (status !== 2) throw new Error(reason)
      const limit = reason === 'std::bad_alloc' || reason === 'WASM allocation failed' ? '内存不足'
        : reason.replace(/^nodes? budget exceeded/, '节点数超限')
          .replace(/^depth budget exceeded/, '行动树深度超限')
          .replace(/^work budget exceeded/, '训练工作量超限')
      throw new Error(`全树求解超出预算（${limit}）。可在求解算法设置中选择其他算法。`)
    }
    const outputJson = readWasmOutputString(wasm, wasmTrace)
    if (wasmTrace) wasmTrace.outputJson = outputJson
    const result = JSON.parse(outputJson) as Omit<SpotPolicyResult, 'elapsedMs'>
    if (result.engine !== 'cpp17' || result.algorithm !== plan.backend || !Array.isArray(result.rows) || !result.rows.length ||
      !(result.stopReason === 'completed' || Object.hasOwn(WASM_STOP_LABELS, result.stopReason))) {
      throw new Error('C++17 WASM 没有返回当前模型的根节点策略。')
    }
    const suitMap = plan.canonicalSuitToOriginal
    if (suitMap) {
      const restoreCard = (nativeId: string) => {
        const card = nativeCardToJs(Number(nativeId))
        return jsCardToNative((card & ~3) + suitMap[card % 4]!)
      }
      for (const row of result.rows) {
        const [hole, board] = row.information_set.split('|')
        const cards = hole!.split(',').filter(Boolean).map(restoreCard).sort((a, b) => a - b)
        const originalBoard = board!.replace(/\/(\d+)/g, (_, id: string) => `/${restoreCard(id)}`)
        row.information_set = `${cards.join(',')},|${originalBoard}`
      }
    }
    return { ...result, elapsedMs: Math.round(performance.now() - start) }
  } finally {
    arena.freeAll()
  }
}
