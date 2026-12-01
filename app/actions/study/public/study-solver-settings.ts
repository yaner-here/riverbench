import { compactRangeCaps, type BrowserSolveRequest, type BrowserSolveResult, type CompactBrowserAlgorithm } from '../../../data/public/browser-cfr.ts'
import { FULL_TREE_LABELS, type FullTreeAlgorithm, type FullTreeBudget } from '../../../data/public/full-tree.ts'
import { cards, parseRange } from '../../../data/public/poker.js'
import { DEFAULT_NASH_CONV_TARGET_BB, parseNashConvTarget, parseWasmIterationBudget } from '../../../data/public/wasm-solver.ts'

export const STUDY_STREETS = ['preflop', 'flop', 'turn', 'river'] as const
export type StudyStreet = typeof STUDY_STREETS[number]

export const STUDY_STREET_LABELS = { preflop: '翻前', flop: '翻牌', turn: '转牌', river: '河牌' } as const
export const STUDY_CACHE_LABELS = { prefer: '缓存优先', only: '仅查离线缓存', bypass: '跳过缓存' } as const
const FULL_TREE_METHODS = {
  'full-vanilla': 'vanilla', 'full-cfr-plus': 'cfr_plus', 'full-dcfr': 'dcfr',
} as const
const FULL_TREE_OPTIONS = {
  'full-vanilla': FULL_TREE_LABELS.vanilla,
  'full-cfr-plus': FULL_TREE_LABELS.cfr_plus,
  'full-dcfr': FULL_TREE_LABELS.dcfr,
} as const
export const STUDY_PREFLOP_ALGORITHM_LABELS = { auto: '自动', ...FULL_TREE_OPTIONS } as const
export const POSTFLOP_ALGORITHM_LABELS = {
  auto: '按牌局使用默认算法', fast: '单街 CFR+（摊牌延续）',
  cfr_plus: 'Compact CFR+', dcfr: 'Compact DCFR',
  ...FULL_TREE_OPTIONS,
} as const
export const STUDY_SOLVER_SETTINGS_KEY = 'riverbench.study-solver-settings.v1'

type CachePolicy = keyof typeof STUDY_CACHE_LABELS
type PostflopAlgorithm = keyof typeof POSTFLOP_ALGORITHM_LABELS
type StreetSettings<T> = { algorithm: T; cache: CachePolicy; allowAutoMccfr: boolean; wasmBudget: FullTreeBudget }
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
    const nashConvTarget = budget.nashConvTarget === null ? null : parseNashConvTarget(budget.nashConvTarget)
    const selected = street !== 'preflop' && algorithm === 'vanilla' ? 'dcfr' : algorithm
    return {
      algorithm: typeof selected === 'string' && Object.hasOwn(options, selected) ? selected as T : fallback,
      cache: typeof cache === 'string' && Object.hasOwn(STUDY_CACHE_LABELS, cache) ? cache as CachePolicy : 'prefer',
      allowAutoMccfr: allowAutoMccfr !== false,
      wasmBudget: {
        iterations: parseWasmIterationBudget(budget.iterations),
        ...(nashConvTarget === undefined ? {} : { nashConvTarget }),
      },
    }
  }
  return {
    preflop: read('preflop', STUDY_PREFLOP_ALGORITHM_LABELS, 'full-cfr-plus'),
    flop: read('flop', POSTFLOP_ALGORITHM_LABELS, 'auto'),
    turn: read('turn', POSTFLOP_ALGORITHM_LABELS, 'auto'),
    river: read('river', POSTFLOP_ALGORITHM_LABELS, 'auto'),
  }
}

export function postflopNashConvTarget(budget: FullTreeBudget): number | undefined {
  return budget.nashConvTarget === null ? undefined : budget.nashConvTarget ?? DEFAULT_NASH_CONV_TARGET_BB
}

export function postflopBrowserMethod(algorithm: PostflopAlgorithm, defaultCompact = false):
  Pick<BrowserSolveRequest, 'precisionMode' | 'compactAlgorithm'> {
  if (algorithm === 'auto') return defaultCompact ? { precisionMode: 'exact', compactAlgorithm: 'dcfr' } : { precisionMode: 'fast' }
  if (algorithm === 'cfr_plus' || algorithm === 'dcfr') {
    return { precisionMode: 'exact', compactAlgorithm: algorithm }
  }
  return { precisionMode: 'fast' }
}

export function postflopRangesFitCompact(street: Exclude<StudyStreet, 'preflop'>,
  request: Pick<BrowserSolveRequest, 'board' | 'oopRange' | 'ipRange' | 'actor' | 'betSizes' | 'facingBetBb' | 'canRaise'>): boolean {
  const { board, oopRange, ipRange, actor, betSizes, facingBetBb, canRaise } = request
  if (!oopRange || !ipRange) return false
  try {
    const blocked = cards(board)
    const oop = parseRange(oopRange, blocked).length
    const ip = parseRange(ipRange, blocked).length
    const [hero, villain] = actor === 'IP' ? [ip, oop] : [oop, ip]
    const openings = facingBetBb && facingBetBb > 0 ? (canRaise === false ? 0 : 2) : Math.min(betSizes?.length || 3, 4)
    const [heroCap, villainCap] = compactRangeCaps(street, hero, villain, openings)
    return hero > 0 && villain > 0 && hero <= heroCap && villain <= villainCap
  } catch {
    return false
  }
}

export function fullTreeAlgorithm(algorithm: string): FullTreeAlgorithm | undefined {
  return Object.hasOwn(FULL_TREE_METHODS, algorithm) ? FULL_TREE_METHODS[algorithm as keyof typeof FULL_TREE_METHODS] : undefined
}

type StudyLiveMethod =
  | { kind: 'sampled'; algorithm: FullTreeAlgorithm }
  | { kind: 'heads-up' }
  | { kind: 'unavailable'; reason: 'autoMccfrUnavailable' | 'headsUpSolverOnly' | 'missingLine' }

export function studyLiveMethod(
  { algorithm, allowAutoMccfr }: StudySolverSettings[StudyStreet],
  { street, canSample, canSolveHeadsUp, preferHeadsUp = false }: {
    street: StudyStreet; canSample: boolean; canSolveHeadsUp: boolean; preferHeadsUp?: boolean
  },
): StudyLiveMethod {
  const sampled = fullTreeAlgorithm(algorithm)
  if (sampled) return canSample ? { kind: 'sampled', algorithm: sampled } : { kind: 'unavailable', reason: 'missingLine' }
  if (algorithm !== 'auto') {
    return canSolveHeadsUp ? { kind: 'heads-up' } : { kind: 'unavailable', reason: 'headsUpSolverOnly' }
  }
  if (allowAutoMccfr && canSample && !(preferHeadsUp && canSolveHeadsUp)) {
    return { kind: 'sampled', algorithm: street === 'preflop' ? 'cfr_plus' : 'vanilla' }
  }
  if (canSolveHeadsUp) return { kind: 'heads-up' }
  return { kind: 'unavailable', reason: allowAutoMccfr ? 'missingLine' : 'autoMccfrUnavailable' }
}

export function compactStudyLabel(backend: BrowserSolveResult['solverBackend'] | 'wasm_sampled_mccfr' | 'wasm_full_tree'): string | undefined {
  const names: Partial<Record<NonNullable<BrowserSolveResult['solverBackend']>, CompactBrowserAlgorithm>> = {
    wasm_compact_cfr_plus: 'cfr_plus', wasm_compact_dcfr: 'dcfr',
  }
  const algorithm = backend && backend !== 'wasm_sampled_mccfr' && backend !== 'wasm_full_tree' && names[backend]
  return algorithm ? POSTFLOP_ALGORITHM_LABELS[algorithm] : undefined
}
