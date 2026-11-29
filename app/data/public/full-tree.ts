import { Arena, readLastWasmError, readWasmOutputString, withGtoFullTreeProgress, type CompactSolveRow, type GtoWasmExports } from './wasm-solver.ts'

export type FullTreeAlgorithm = 'vanilla' | 'cfr_plus' | 'dcfr'
export const FULL_TREE_LABELS = {
  vanilla: '全树 Vanilla CFR', cfr_plus: '全树 CFR+', dcfr: '全树 DCFR',
} as const satisfies Record<FullTreeAlgorithm, string>

export const FULL_TREE_STOP_LABELS = {
  iteration_limit: '达到迭代上限',
  target_reached: '达到 NashConv 目标',
  work_budget: '达到工作量上限',
} as const
export type FullTreeStopReason = keyof typeof FULL_TREE_STOP_LABELS

export const DEFAULT_FULL_TREE_NASH_CONV_TARGET_BB = 0.05

export interface FullTreeBudget {
  iterations?: number
  nashConvTarget?: number | null // Omitted uses the profile default, null disables the target.
}

export function parseFullTreeNashConvTarget(value: unknown): number | undefined {
  const target = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  return typeof target === 'number' && Number.isFinite(target) && target >= 0 ? target : undefined
}

export interface FullTreeEvidence {
  algorithm: FullTreeAlgorithm
  iterationBudget?: number
  nashConvTarget?: number
  stopReason: FullTreeStopReason
  nodes: number
  nashConv: number
  evUnit: 'BB' | '奖金池百分点'
  combinationsBySeat: Record<string, number>
  actorClassCoverage?: { solved: number; input: number }
  checkdownSamples: number
  jointHands: number
}

export interface FullTreePlan {
  algorithm: FullTreeAlgorithm
  variant: 'nlhe' | 'plo4' | 'plo5'
  actorPos: string
  villainPos: string
  potType: string
  combinationsBySeat: Record<string, number>
  actorRangeClasses?: number
  nashConvTarget?: number
  model: string
  trace: string
}

export interface FullTreeResult {
  engine: 'cpp17'
  algorithm: FullTreeAlgorithm
  iterations: number
  stopReason: FullTreeStopReason
  nodes: number
  jointHands: number
  checkdownSamples: number
  nashConv: number
  chipsPerBb: number
  prizePool: number
  pot: number
  stack: number
  allInTo: number
  call: number
  rows: CompactSolveRow[]
  elapsedMs: number
}

export function solveFullTree(plan: FullTreePlan, wasm: GtoWasmExports, onProgress?: (percent: number) => void): FullTreeResult {
  if (typeof wasm.gto_solve_full_tree !== 'function') throw new Error('全树求解器未加载，请刷新页面。')
  const start = performance.now()
  const arena = new Arena(wasm)
  try {
    const model = arena.allocString(plan.model)
    const trace = arena.allocString(plan.trace)
    const status = withGtoFullTreeProgress(onProgress,
      () => wasm.gto_solve_full_tree(model.ptr, model.len, trace.ptr, trace.len))
    if (status !== 0) {
      const reason = readLastWasmError(wasm)
      if (status !== 2) throw new Error(reason)
      const limit = reason === 'poker tree exceeds the node, work or depth budget' ? '达到节点、训练工作量或深度上限'
        : reason === 'std::bad_alloc' ? '内存不足' : reason
      throw new Error(`全树求解超出预算（${limit}）。可在求解设置中选择其他算法。`)
    }
    const result = JSON.parse(readWasmOutputString(wasm)) as Omit<FullTreeResult, 'elapsedMs'>
    if (result.engine !== 'cpp17' || result.algorithm !== plan.algorithm || !result.rows.length ||
      !Object.hasOwn(FULL_TREE_STOP_LABELS, result.stopReason)) {
      throw new Error('C++17 WASM 全树求解没有返回当前算法的根节点策略。')
    }
    return { ...result, elapsedMs: Math.round(performance.now() - start) }
  } finally {
    arena.freeAll()
  }
}
