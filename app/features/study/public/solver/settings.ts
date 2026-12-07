import type { BrowserSolveRequest, BrowserSolveResult, CompactBrowserAlgorithm } from '../../../../data/public/browser-cfr.ts'
import { FULL_TREE_LABELS, type FullTreeAlgorithm, type FullTreeBudget } from '../../../../data/public/full-tree.ts'
import { DEFAULT_NASH_CONV_TARGET_BB, parseNashConvTarget, parseWasmIterationBudget } from '../../../../data/public/wasm-solver.ts'

export const STUDY_STREETS = ['preflop', 'flop', 'turn', 'river'] as const
export type StudyStreet = typeof STUDY_STREETS[number]

export const STUDY_STREET_LABELS = { preflop: '翻前', flop: '翻牌', turn: '转牌', river: '河牌' } as const
export const STUDY_CACHE_LABELS = { prefer: '缓存优先', only: '仅查离线缓存', bypass: '跳过缓存' } as const
export const STUDY_PRIMARY_ALGORITHMS = { vanilla: 'CFR', cfr_plus: 'CFR+', dcfr: 'DCFR' } as const
const EXACT_METHODS = { 'exact-vanilla': 'vanilla', 'exact-cfr-plus': 'cfr_plus', 'exact-dcfr': 'dcfr' } as const
const FULL_TREE_METHODS = {
  'full-vanilla': 'vanilla', 'full-cfr-plus': 'cfr_plus', 'full-dcfr': 'dcfr',
} as const
const FULL_TREE_OPTIONS = {
  'exact-vanilla': FULL_TREE_LABELS.vanilla, 'exact-cfr-plus': FULL_TREE_LABELS.cfr_plus, 'exact-dcfr': FULL_TREE_LABELS.dcfr,
  'full-vanilla': FULL_TREE_LABELS.vanilla,
  'full-cfr-plus': FULL_TREE_LABELS.cfr_plus,
  'full-dcfr': FULL_TREE_LABELS.dcfr,
} as const
export const STUDY_PREFLOP_ALGORITHM_LABELS = FULL_TREE_OPTIONS
export const POSTFLOP_ALGORITHM_LABELS = {
  fast: '单街 CFR+（摊牌延续）',
  cfr_plus: 'Compact CFR+', dcfr: 'Compact DCFR',
  ...FULL_TREE_OPTIONS,
} as const
export const STUDY_SOLVER_SETTINGS_KEY = 'riverbench.study-solver-settings.v1'
export const DEFAULT_STUDY_ALGORITHMS = {
  preflop: 'full-cfr-plus', flop: 'full-vanilla', turn: 'full-vanilla', river: 'full-vanilla',
} as const

type CachePolicy = keyof typeof STUDY_CACHE_LABELS
type PostflopAlgorithm = keyof typeof POSTFLOP_ALGORITHM_LABELS
type StreetSettings<T> = { algorithm: T; cache: CachePolicy; wasmBudget: FullTreeBudget }
export type StudySolverSettings = {
  preflop: StreetSettings<keyof typeof STUDY_PREFLOP_ALGORITHM_LABELS>
} &
  Record<Exclude<StudyStreet, 'preflop'>, StreetSettings<PostflopAlgorithm>>

export function parseStudySolverSettings(raw: unknown): StudySolverSettings {
  const input = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const read = <T extends string>(street: StudyStreet, options: Record<T, string>, fallback: T): StreetSettings<T> => {
    const row = input[street]
    const { algorithm, cache, allowAutoMccfr, wasmBudget } = row && typeof row === 'object' ? row as Record<string, unknown> : {}
    const budget = wasmBudget && typeof wasmBudget === 'object' ? wasmBudget as Record<string, unknown> : {}
    const maxSeatGainTarget = street === 'preflop' ? parseNashConvTarget(budget.maxSeatGainTarget) : undefined
    const nashConvTarget = budget.nashConvTarget === null ? null : parseNashConvTarget(budget.nashConvTarget)
    // An older setting could explicitly disallow live sampling while using Auto.
    const legacyWithoutSampling = algorithm === 'auto' && allowAutoMccfr === false
    const selected = street === 'preflop' ? algorithm
      : legacyWithoutSampling || algorithm === 'fast' ? 'cfr_plus' : algorithm === 'vanilla' ? 'dcfr' : algorithm
    return {
      algorithm: typeof selected === 'string' && Object.hasOwn(options, selected) ? selected as T : fallback,
      cache: street === 'preflop' && legacyWithoutSampling ? 'only'
        : typeof cache === 'string' && Object.hasOwn(STUDY_CACHE_LABELS, cache) ? cache as CachePolicy : 'prefer',
      wasmBudget: {
        ...(maxSeatGainTarget === undefined ? {} : { maxSeatGainTarget }),
        iterations: parseWasmIterationBudget(budget.iterations),
        ...(nashConvTarget === undefined ? {} : { nashConvTarget }),
      },
    }
  }
  return {
    preflop: read('preflop', STUDY_PREFLOP_ALGORITHM_LABELS, DEFAULT_STUDY_ALGORITHMS.preflop),
    flop: read('flop', POSTFLOP_ALGORITHM_LABELS, DEFAULT_STUDY_ALGORITHMS.flop),
    turn: read('turn', POSTFLOP_ALGORITHM_LABELS, DEFAULT_STUDY_ALGORITHMS.turn),
    river: read('river', POSTFLOP_ALGORITHM_LABELS, DEFAULT_STUDY_ALGORITHMS.river),
  }
}

export function postflopNashConvTarget(budget: FullTreeBudget): number | undefined {
  return budget.nashConvTarget === null ? undefined : budget.nashConvTarget ?? DEFAULT_NASH_CONV_TARGET_BB
}

export function postflopBrowserMethod(algorithm: PostflopAlgorithm):
  Pick<BrowserSolveRequest, 'precisionMode' | 'compactAlgorithm'> | undefined {
  if (algorithm === 'fast') return { precisionMode: 'fast' }
  if (algorithm === 'cfr_plus' || algorithm === 'dcfr') {
    return { precisionMode: 'exact', compactAlgorithm: algorithm }
  }
}

export function fullTreeAlgorithm(algorithm: string): FullTreeAlgorithm | undefined {
  if (Object.hasOwn(EXACT_METHODS, algorithm)) return EXACT_METHODS[algorithm as keyof typeof EXACT_METHODS]
  return Object.hasOwn(FULL_TREE_METHODS, algorithm) ? FULL_TREE_METHODS[algorithm as keyof typeof FULL_TREE_METHODS] : undefined
}

export function studyAlgorithmOptions(algorithm: PostflopAlgorithm) {
  return {
    primary: fullTreeAlgorithm(algorithm) ?? (algorithm === 'dcfr' ? 'dcfr' : 'cfr_plus'),
    compact: algorithm === 'cfr_plus' || algorithm === 'dcfr',
    sampling: algorithm.startsWith('full-'),
  }
}

export function studyAlgorithmKey(primary: FullTreeAlgorithm, compact: boolean, sampling: boolean) {
  if (compact && primary !== 'vanilla') return primary
  const suffix = primary === 'cfr_plus' ? 'cfr-plus' : primary
  return sampling ? `full-${suffix}` as const : `exact-${suffix}` as const
}

type StudyLiveMethod =
  | { kind: 'sampled' | 'full'; algorithm: FullTreeAlgorithm }
  | { kind: 'heads-up' }
  | { kind: 'unavailable'; reason: 'headsUpSolverOnly' | 'missingLine' }

export function studyLiveMethod(
  { algorithm }: StudySolverSettings[StudyStreet],
  { canSample, canSolveHeadsUp, requiresTableUtility }: { canSample: boolean; canSolveHeadsUp: boolean; requiresTableUtility?: boolean },
): StudyLiveMethod {
  const rule = fullTreeAlgorithm(algorithm)
  if (rule) return canSample ? { kind: algorithm.startsWith('exact-') ? 'full' : 'sampled', algorithm: rule } : { kind: 'unavailable', reason: 'missingLine' }
  return canSolveHeadsUp && !requiresTableUtility ? { kind: 'heads-up' } : { kind: 'unavailable', reason: 'headsUpSolverOnly' }
}

export function compactStudyLabel(backend: BrowserSolveResult['solverBackend'] | 'wasm_sampled_mccfr' | 'wasm_full_tree'): string | undefined {
  const names: Partial<Record<NonNullable<BrowserSolveResult['solverBackend']>, CompactBrowserAlgorithm>> = {
    wasm_compact_cfr_plus: 'cfr_plus', wasm_compact_dcfr: 'dcfr',
  }
  const algorithm = backend && backend !== 'wasm_sampled_mccfr' && backend !== 'wasm_full_tree' && names[backend]
  return algorithm ? POSTFLOP_ALGORITHM_LABELS[algorithm] : undefined
}
