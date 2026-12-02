import type { ComboItem, GtoBlockerImpact, GtoBreakdownBucket, MatrixCell, SpotAction } from './gto-library-types.ts'
import { DEFAULT_HOLDEM_BET_PCTS, type headsUpBettingNode } from './hand-progression.ts'
import { cardText, cards, grid, handClass, parseRange } from './poker.js'
import { classifyPostflopCombo } from './postflop-hand-category.ts'
import {
  COMPACT_FLAG_INITIAL_STREET_ONLY,
  createCompactWasmSession,
  getGtoWasmSync,
  jsCardToNative,
  parseNashConvTarget,
  parseWasmIterationBudget,
  preloadGtoWasm,
  rankHandWasm,
  type CompactSolveOutput,
  type GtoWasmExports,
  type WasmStopReason,
  type WasmTraceReceiver,
} from './wasm-solver.ts'

export type CompactBrowserAlgorithm = CompactSolveOutput['algorithm']

export function compactRangeCaps(street: 'preflop' | 'flop' | 'turn' | 'river', heroCount: number, villainCount: number,
  openingSizes: number, heroCap = 112, villainCap = 68): [number, number] {
  if (street === 'flop') return [4, 4]
  if (street !== 'turn') return [heroCap, villainCap]
  const pairBudget = Math.max(1, Math.floor(192 / Math.max(1, openingSizes)))
  const balancedCap = Math.floor(Math.sqrt(pairBudget))
  return [
    Math.min(heroCap, Math.floor(pairBudget / Math.max(1, Math.min(villainCount, balancedCap)))),
    Math.min(villainCap, Math.floor(pairBudget / Math.max(1, Math.min(heroCount, balancedCap)))),
  ]
}

const compactBackends = {
  cfr_plus: 'wasm_compact_cfr_plus',
  dcfr: 'wasm_compact_dcfr',
} as const satisfies Record<CompactBrowserAlgorithm, string>

type BrowserSolverBackend = 'wasm_fast_cfr' | (typeof compactBackends)[CompactBrowserAlgorithm]

export interface BrowserSolveRequest {
  board: string
  pot: number
  stack: number
  rake?: { fraction: number; capBb: number; noFlopNoDrop: boolean }
  oopRange: string
  ipRange: string
  variant?: 'nlhe' | 'plo4' | 'plo5'
  precisionMode?: 'fast' | 'exact'
  compactAlgorithm?: CompactBrowserAlgorithm
  betSizes?: number[] // in % of pot (e.g. [33, 75, 125]) or BB when sizeUnit='bb'
  raiseSizes?: number[] // in % of pot or BB
  sizeUnit?: 'pot_pct' | 'bb'
  iterations?: number
  iterationBudget?: number
  nashConvTarget?: number // BB in the modeled chip-EV game.
  actor?: 'OOP' | 'IP'
  actorPos?: string
  villainPos?: string
  numOpponents?: number
  displayPotBb?: number
  displayStackBb?: number
  bettingNode?: ReturnType<typeof headsUpBettingNode>
  facingBetBb?: number
  canRaise?: boolean
  customActions?: SpotAction[]
  locks?: Array<{ hand: string; probs: Record<string, number> }>
  runoutsSample?: number
  includeActionLikelihoods?: boolean
  preserveHeroClasses?: boolean
  sampleRangeByWeight?: boolean
  preferredHeroHands?: readonly string[] // Existing combinations or classes to retain when the acting range is sampled.
}

export interface BrowserRangeCoverage {
  heroInput: number
  heroSolved: number
  villainInput: number
  villainSolved: number
}

export interface BrowserSolveResult {
  spotKey: string
  variant?: 'nlhe' | 'plo4' | 'plo5'
  solverEngine?: 'cpp17'
  solverBackend?: BrowserSolverBackend
  street: 'preflop' | 'flop' | 'turn' | 'river'
  board: string
  actorPos: string
  villainPos: string
  potBb: number
  stackBb: number
  iterations: number
  elapsedMs: number
  exploitabilityBb100: number
  convergence?: { stopReason: WasmStopReason; iterationBudget?: number; nashConvTarget?: number; nashConvBb: number }
  rangeCoverage?: BrowserRangeCoverage
  handCoverage?: Record<string, { input: number; solved: number }>
  actionLikelihoods?: Record<string, Record<string, number>>
  exactPrecomputed: false
  solvedInBrowser: true
  actions: SpotAction[]
  heroRangeCount: number
  villainRangeCount: number
  avgEv: number
  avgEq: number
  avgEqr: number
  matrix: Record<string, MatrixCell>
  ploBuckets?: Record<string, MatrixCell>
  combos: ComboItem[]
  breakdown: GtoBreakdownBucket[]
  blockers: GtoBlockerImpact[]
}

function deterministicHash(seedStr: string): number {
  let h = 2166136261
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function makeRng(seed: number) {
  let s = seed || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 4294967296
  }
}

export function classifyOmahaBucket(holeJsCards: readonly number[]): string {
  const rankCounts = new Array<number>(15).fill(0)
  const suitCounts = [0, 0, 0, 0]
  const ranksDesc: number[] = []
  let hasAce = false
  let suitedAce = false

  for (const c of holeJsCards) {
    const r = 14 - (c >> 2) // 14=A .. 2=2
    const s = c & 3
    rankCounts[r]!++
    suitCounts[s]!++
  }
  for (const c of holeJsCards) {
    const r = 14 - (c >> 2)
    const s = c & 3
    if (r === 14) {
      hasAce = true
      if (suitCounts[s]! >= 2) suitedAce = true
    }
    ranksDesc.push(r)
  }
  ranksDesc.sort((a, b) => b - a)

  const pairsSuit = suitCounts.filter((cnt) => cnt >= 2).length
  const suitTag = pairsSuit >= 2 ? 'DS' : suitCounts.some((cnt) => cnt >= 2) ? 'SS' : 'R'

  if (rankCounts[14]! >= 2) return `AAxx (${suitTag})`
  if (rankCounts[13]! >= 2) return `KKxx (${suitTag})`

  const uniq = [...new Set(ranksDesc)]
  const top4Span = uniq.length >= 4 ? uniq[0]! - uniq[3]! : 99
  if (top4Span <= 5 && uniq[0]! >= 11) return `Broadway Rundown (${suitTag})`
  if (top4Span <= 5) return `Connected Rundown (${suitTag})`
  if (hasAce && suitedAce) return `Suited Ax (${suitTag})`
  return `Speculative (${suitTag})`
}

const omahaRiverCategories = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺']

function classifyOmahaRiver(holes: number[], board: number[], variant: 'plo4' | 'plo5') {
  // The native rank is the category followed by five base-15 tiebreaker ranks.
  const category = Math.floor(rankHandWasm(variant, holes, board) / 15 ** 5)
  return { made: omahaRiverCategories[category] ?? '高牌', draw: '无听牌' }
}

export function isCfrAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError'
}

function makeAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('CFR solve aborted', 'AbortError')
  }
  const err = new Error('CFR solve aborted')
  err.name = 'AbortError'
  return err
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw makeAbortError()
}

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

interface ComboEntry {
  holes: number[] // sorted ascending poker.js card codes (length 2, 4, or 5)
  w: number
  scale: number
  combo: string
  cls: string
}



function parseOmahaBrowserRange(
  rawRange: string,
  boardCards: readonly number[],
  holeCount: 4 | 5,
  seedTag: string,
): ComboEntry[] {
  const blocked = new Set(boardCards)
  const liveDeck = Array.from({ length: 52 }, (_, i) => i).filter((c) => !blocked.has(c))
  const byKey = new Map<string, ComboEntry>()

  const addCombo = (rawHoles: number[], w: number) => {
    if (w <= 0 || rawHoles.length !== holeCount) return
    const sorted = [...rawHoles].sort((a, b) => a - b)
    for (let i = 0; i < sorted.length; i++) {
      if (blocked.has(sorted[i]!) || (i > 0 && sorted[i] === sorted[i - 1])) return
    }
    const combo = sorted.map(cardText).join('')
    byKey.set(combo, {
      holes: sorted,
      w,
      scale: 1,
      combo,
      cls: classifyOmahaBucket(sorted),
    })
  }

  const tokens = String(rawRange ?? '')
    .trim()
    .split(/[\s,;]+/)
    .filter(Boolean)

  let wantWildcard = tokens.length === 0
  const bucketFilters: Array<(b: string) => boolean> = []

  for (const tok of tokens) {
    const [headRaw, wStr] = tok.split(':')
    const w = wStr === undefined ? 1 : Math.max(0, Math.min(1, Number(wStr)))
    if (!Number.isFinite(w) || w <= 0) continue
    const head = headRaw!.trim()
    const upper = head.toUpperCase()
    if (head === '*' || upper === 'ANY' || upper === 'ALL') {
      wantWildcard = true
      continue
    }
    if (upper.startsWith('AA')) {
      bucketFilters.push((b) => b.startsWith('AAxx'))
      continue
    }
    if (upper.startsWith('KK')) {
      bucketFilters.push((b) => b.startsWith('KKxx'))
      continue
    }
    if (upper.includes('BROADWAY')) {
      bucketFilters.push((b) => b.startsWith('Broadway'))
      continue
    }
    if (upper.includes('RUNDOWN')) {
      bucketFilters.push((b) => b.includes('Rundown'))
      continue
    }
    if (upper.includes('AX') || upper.includes('SUITED')) {
      bucketFilters.push((b) => b.startsWith('Suited Ax'))
      continue
    }
    try {
      const parsed = cards(head) as number[]
      if (parsed.length === holeCount) {
        addCombo(parsed, w)
      }
    } catch {
      // ignore unrecognized shorthand token in mixed range text
    }
  }

  if (wantWildcard || bucketFilters.length > 0 || byKey.size === 0) {
    const rng = makeRng(deterministicHash(`plo|${holeCount}|${seedTag}|${boardCards.join(',')}`))
    const targetCount = 48
    let attempts = 0
    while (byKey.size < targetCount && attempts < 1200 && liveDeck.length >= holeCount) {
      attempts++
      const pool = [...liveDeck]
      for (let k = 0; k < holeCount; k++) {
        const pick = k + Math.floor(rng() * (pool.length - k))
        const tmp = pool[k]!
        pool[k] = pool[pick]!
        pool[pick] = tmp
      }
      const candidate = pool.slice(0, holeCount).sort((a, b) => a - b)
      const bucket = classifyOmahaBucket(candidate)
      if (!wantWildcard && bucketFilters.length > 0 && !bucketFilters.some((fn) => fn(bucket))) {
        continue
      }
      addCombo(candidate, 1)
    }
  }

  return [...byKey.values()]
}

function capRangeStratified(
  range: ComboEntry[],
  maxN: number,
  locks?: ReadonlyMap<string, Record<string, number>>,
  preferHeavier = false,
  priorities?: ReadonlyMap<string, number>,
): ComboEntry[] {
  if (range.length <= maxN) {
    return range.map((c) => ({ ...c, scale: 1 }))
  }
  const byClass = new Map<string, ComboEntry[]>()
  for (const c of range) {
    let list = byClass.get(c.cls)
    if (!list) {
      list = []
      byClass.set(c.cls, list)
    }
    list.push(c)
  }

  const classes = [...byClass.values()]
  const rank = (entry: ComboEntry) =>
    Math.min(priorities?.get(entry.combo) ?? Number.MAX_SAFE_INTEGER, priorities?.get(entry.cls) ?? Number.MAX_SAFE_INTEGER)
  for (const group of classes) {
    group.sort((a, b) => Number(locks?.has(b.combo) ?? false) - Number(locks?.has(a.combo) ?? false) ||
      rank(a) - rank(b) ||
      (preferHeavier ? b.w - a.w : 0))
  }
  if (classes.length >= maxN) {
    const isLocked = (group: ComboEntry[]) => locks?.has(group[0]!.cls) || locks?.has(group[0]!.combo)
    const lockedClasses = classes.filter(isLocked)
    const unlocked = classes.filter((group) => !isLocked(group))
    const available = maxN - lockedClasses.length
    if (available < 0) throw new Error('节点锁超过当前求解范围预算。请减少锁定手牌或缩小范围。')
    const preferred = unlocked.filter(([entry]) => rank(entry!) < Number.MAX_SAFE_INTEGER)
      .sort(([a], [b]) => rank(a!) - rank(b!))
      .slice(0, available)
    const selected = [...lockedClasses, ...preferred]
    const remaining = maxN - selected.length
    const retained = new Set(preferred)
    const otherClasses = unlocked.filter((group) => !retained.has(group))
    if (preferHeavier && remaining > 0) {
      const weights = otherClasses.map((group) => group.reduce((sum, entry) => sum + entry.w, 0))
      const total = weights.reduce((sum, weight) => sum + weight, 0)
      const chosen = new Set<number>()
      let index = 0
      let cumulative = weights[0]!
      for (let i = 0; i < remaining; i++) {
        const target = total * (i + 0.5) / remaining
        while (cumulative < target && index + 1 < weights.length) cumulative += weights[++index]!
        chosen.add(index)
      }
      const byWeight = weights.map((_, i) => i).sort((a, b) => weights[b]! - weights[a]!)
      for (const i of byWeight) {
        if (chosen.size >= remaining) break
        chosen.add(i)
      }
      for (const i of chosen) selected.push(otherClasses[i]!)
    } else {
      for (let i = 0; i < remaining; i++) {
        selected.push(otherClasses[Math.floor(i * otherClasses.length / remaining)]!)
      }
    }
    return selected.map((group) => {
      const totalWeight = group.reduce((sum, entry) => sum + entry.w, 0)
      const representative = group[0]!
      return { ...representative, scale: totalWeight / representative.w }
    })
  }

  const out: ComboEntry[] = []
  const extras: Array<{ grp: ComboEntry[]; idx: number }> = []
  const pickedPerGroup = new Map<ComboEntry[], ComboEntry[]>()

  for (const grp of classes) {
    const first = { ...grp[0]!, scale: 1 }
    out.push(first)
    pickedPerGroup.set(grp, [first])
    for (let i = 1; i < grp.length; i++) {
      extras.push({ grp, idx: i })
    }
  }

  const slotsLeft = maxN - out.length
  if (slotsLeft > 0 && extras.length > 0) {
    const step = extras.length / Math.min(slotsLeft, extras.length)
    const countToTake = Math.min(slotsLeft, extras.length)
    for (let k = 0; k < countToTake; k++) {
      const item = extras[Math.floor(k * step)]!
      const copy = { ...item.grp[item.idx]!, scale: 1 }
      out.push(copy)
      pickedPerGroup.get(item.grp)!.push(copy)
    }
  }

  for (const grp of classes) {
    const origSum = grp.reduce((s, x) => s + x.w, 0)
    const chosen = pickedPerGroup.get(grp)!
    const chosenSum = chosen.reduce((s, x) => s + x.w, 0)
    const ratio = chosenSum > 0 ? origSum / chosenSum : 1
    for (const c of chosen) c.scale = ratio
  }

  return out
}

function combosOverlap(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      if (a[i] === b[j]) return true
    }
  }
  return false
}

interface PreparedWasmContext {
  req: BrowserSolveRequest
  variant: 'nlhe' | 'plo4' | 'plo5'
  useCompactExact: boolean
  startedAt: number
  boardCards: number[]
  street: BrowserSolveResult['street']
  pot: number
  stack: number
  actor: 'OOP' | 'IP'
  numOpponents: number
  facing: number
  uniqueActions: SpotAction[]
  H: ComboEntry[]
  V: ComboEntry[]
  heroFullCount: number
  villainFullCount: number
  heroInputCount: number
  heroInputByClass: Record<string, number>
  villainInputCount: number
  runoutDeck: number[]
  iterations: number
  nashConvTarget?: number
  K: number
  lockedMask: Uint8Array
  lockedProbsFlat: Float64Array
  M: number
  aa: Int32Array
  bb: Int32Array
  ww: Float64Array
}

function prepareWasmSolveContext(req: BrowserSolveRequest): PreparedWasmContext {
  const startedAt = nowMs()
  const variant = req.variant ?? 'nlhe'
  const holeCount: 2 | 4 | 5 = variant === 'plo4' ? 4 : variant === 'plo5' ? 5 : 2
  const potLimit = variant !== 'nlhe'

  const boardCards = cards(req.board || '') as number[]
  const street: BrowserSolveResult['street'] =
    boardCards.length === 0
      ? 'preflop'
      : boardCards.length === 3
        ? 'flop'
        : boardCards.length === 4
          ? 'turn'
          : 'river'

  const actor = req.actor ?? 'OOP'
  const node = req.bettingNode
  const hero = node?.seats[actor === 'OOP' ? 0 : 1]
  const stack = hero ? (hero.behind + hero.street) / 1000 : Math.max(1, Number(req.stack) || 97)
  const numOpponents = Math.max(1, Math.min(8, Math.trunc(req.numOpponents ?? 1)))
  if (numOpponents !== 1) throw new Error('双人求解需要两个仍在池中的座位。')
  const facing = node && hero ? Math.min(hero.behind, node.price - hero.street) / 1000 : Math.max(0, Number(req.facingBetBb ?? 0))
  const price = node ? node.price / 1000 : facing
  const pot = node ? (node.deadPot + node.seats.reduce((sum, s) => sum + s.committed, 0)) / 1000 - facing : Math.max(0.5, Number(req.pot) || 6)
  const sizeUnit = req.sizeUnit ?? 'pot_pct'

  const defaultBets = potLimit ? [50, 100] : DEFAULT_HOLDEM_BET_PCTS
  const rawBetSizes = (req.betSizes?.length ? req.betSizes : defaultBets).slice(0, 4)
  const rawRaiseSizes = (req.raiseSizes?.length ? req.raiseSizes : rawBetSizes).slice(0, 2)
  const minRaiseBb = node ? price + node.increment / 1000 : facing * 2
  const maxBetTarget = potLimit ? Math.min(stack, pot) : stack
  const maxRaiseTarget = potLimit ? Math.min(stack, price + pot + 2 * facing) : stack
  const callOrFoldOnly = facing > 0 && req.canRaise === false
  const useCompactExact = req.precisionMode === 'exact' && numOpponents === 1 &&
    (boardCards.length === 4 || boardCards.length === 5 || (boardCards.length === 3 && req.compactAlgorithm !== undefined))
  const exactMinTarget = facing === 0 ? 1 : node ? minRaiseBb : facing + Math.max(1, facing)

  const actions: SpotAction[] =
    facing > 0
      ? [
          { code: 'F', label: 'Fold', sizeBb: null, kind: 'fold', totalFreq: 0, combosCount: 0 },
          { code: 'C', label: 'Call', sizeBb: null, kind: 'call', totalFreq: 0, combosCount: 0 },
          ...(!callOrFoldOnly && maxRaiseTarget > price
            ? (node ? [0, ...rawRaiseSizes] : rawRaiseSizes).map((s) => {
                const fraction = (pot + facing * 2) * (s / 100)
                const rawBb = sizeUnit === 'bb' ? s : node ? price + fraction : Number(fraction.toFixed(1))
                const bb = Number(Math.min(maxRaiseTarget, Math.max(minRaiseBb, rawBb)).toFixed(node ? 2 : 1))
                const isAllin = bb >= stack
                return {
                  code: isAllin ? 'RAI' : `R${bb}`,
                  label: isAllin ? `Allin ${bb}` : `Raise ${bb}`,
                  sizeBb: bb,
                  kind: (isAllin ? 'allin' : 'raise') as SpotAction['kind'],
                  totalFreq: 0,
                  combosCount: 0,
                }
              })
            : []),
        ]
      : [
          { code: 'X', label: 'Check', sizeBb: null, kind: 'check', totalFreq: 0, combosCount: 0 },
          ...rawBetSizes.map((s) => {
            const rawBb = sizeUnit === 'bb' ? s : Number((pot * (s / 100)).toFixed(1))
            const bb = Number(Math.min(maxBetTarget, Math.max(node ? 1 : 0.5, rawBb)).toFixed(node ? 2 : 1))
            const isAllin = bb >= stack
            return {
              code: isAllin ? 'RAI' : `B${Math.round(s)}`,
              label: isAllin ? `Allin ${bb}` : `Bet ${bb}`,
              sizeBb: bb,
              kind: (isAllin ? 'allin' : 'bet') as SpotAction['kind'],
              totalFreq: 0,
              combosCount: 0,
            }
          }),
        ]

  const sourceActions = !callOrFoldOnly && req.customActions?.length ? req.customActions.map((a) => ({ ...a })) : actions
  const uniqueActions: SpotAction[] = []
  const seenCodes = new Set<string>()
  const seenSizes = new Set<number>()
  let hasAllin = false
  for (const a of sourceActions) {
    const clampedSize =
      a.sizeBb != null
        ? Number(Math.min(facing > 0 ? maxRaiseTarget : maxBetTarget, a.sizeBb).toFixed(node ? 2 : 1))
        : null
    const isAllinAction = a.kind === 'allin' || (clampedSize != null && clampedSize >= stack)
    const isAggressive = a.kind === 'bet' || a.kind === 'raise' || a.kind === 'allin'
    if ((node || useCompactExact) && isAggressive && clampedSize != null && clampedSize < exactMinTarget && clampedSize !== stack) continue
    if (isAllinAction && hasAllin) continue
    if (clampedSize != null && !isAllinAction && seenSizes.has(clampedSize)) continue
    if (!seenCodes.has(a.code)) {
      seenCodes.add(a.code)
      if (clampedSize != null) seenSizes.add(clampedSize)
      if (isAllinAction) hasAllin = true
      uniqueActions.push(clampedSize != null ? { ...a, sizeBb: clampedSize } : a)
    }
  }

  // The C++ engine orders passive actions first, then increasing raise-to amounts.
  const nativeOrder = (action: SpotAction) =>
    action.kind === 'check' || action.kind === 'fold' ? -2 : action.kind === 'call' ? -1 : action.sizeBb ?? stack
  uniqueActions.sort((a, b) => nativeOrder(a) - nativeOrder(b))

  let heroRange: ComboEntry[]
  let oppRange: ComboEntry[]
  if (holeCount === 2) {
    const oopCombos = parseRange(req.oopRange || 'QQ+,AKs,AKo,AQs,KQs,JTs,T9s,98s,77,44', boardCards)
    const ipCombos = parseRange(req.ipRange || 'JJ+,AQs+,AQo,KQs,QJs,JTs,T9s,87s,66', boardCards)
    if (!oopCombos.length) throw new Error('OOP 范围剔除公共牌后没有可用组合。')
    if (!ipCombos.length) throw new Error('IP 范围剔除公共牌后没有可用组合。')
    const [h2, v2] = actor === 'IP' ? [ipCombos, oopCombos] : [oopCombos, ipCombos]
    heroRange = h2.map((c) => ({
      holes: [c.a, c.b],
      w: c.w,
      scale: 1,
      combo: cardText(c.a) + cardText(c.b),
      cls: handClass(c.a, c.b),
    }))
    oppRange = v2.map((c) => ({
      holes: [c.a, c.b],
      w: c.w,
      scale: 1,
      combo: cardText(c.a) + cardText(c.b),
      cls: handClass(c.a, c.b),
    }))
  } else {
    let hPlo = parseOmahaBrowserRange(req.oopRange, boardCards, holeCount, `oop|${req.oopRange}`)
    let vPlo = parseOmahaBrowserRange(req.ipRange, boardCards, holeCount, `ip|${req.ipRange}`)
    if (actor === 'IP') [hPlo, vPlo] = [vPlo, hPlo]
    heroRange = hPlo
    oppRange = vPlo
  }

  if (holeCount === 2) {
    // Do this before picking class representatives so a colliding suit cannot hide a legal class.
    const compatibleHero = heroRange.filter((hero) => oppRange.some((opp) => !combosOverlap(hero.holes, opp.holes)))
    oppRange = oppRange.filter((opp) => compatibleHero.some((hero) => !combosOverlap(hero.holes, opp.holes)))
    heroRange = compatibleHero
  }

  const heroFullCount = Math.round(heroRange.reduce((s, c) => s + c.w, 0))
  const villainFullCount = Math.round(oppRange.reduce((s, c) => s + c.w, 0))

  const openingSizes = uniqueActions.filter((action) => (action.sizeBb ?? 0) > 0).length
  const heroCap = holeCount === 2 ? 112 : 56
  const villainCap = holeCount === 2 ? 68 : 44
  const singleStreetCaps: Record<BrowserSolveResult['street'], [number, number]> = {
    preflop: [24, 6], flop: [36, 8], turn: [80, 24],
    river: [holeCount === 2 ? Math.max(heroCap, new Set(heroRange.map(({ cls }) => cls)).size) : heroCap, villainCap],
  }
  const [baseHeroCap, baseVilCap] = useCompactExact
    ? compactRangeCaps(street, heroRange.length, oppRange.length, openingSizes, heroCap, villainCap)
    : singleStreetCaps[street]
  const heroInputByClass: Record<string, number> = {}
  for (const { cls } of heroRange) heroInputByClass[cls] = (heroInputByClass[cls] ?? 0) + 1
  const coverClasses = req.preserveHeroClasses !== false && holeCount === 2 && !useCompactExact && street !== 'preflop'
  const maxHeroCap = coverClasses ? Math.max(baseHeroCap, Object.keys(heroInputByClass).length) : baseHeroCap
  // The fast flop keeps at least four opponent representatives. On later streets,
  // divide the original pair budget across the larger acting range.
  const maxVilCap = coverClasses ? Math.max(4, Math.ceil(baseHeroCap * baseVilCap / maxHeroCap)) : baseVilCap

  const lockMap = new Map<string, Record<string, number>>()
  for (const lock of req.locks ?? []) {
    lockMap.set(lock.hand.trim(), lock.probs)
  }
  const weightSamples = holeCount === 2 && (coverClasses || req.preserveHeroClasses === true || req.sampleRangeByWeight === true)
  const priorities = holeCount === 2 && req.preferredHeroHands?.length
    ? new Map(req.preferredHeroHands.map((hand, index) => [hand, index])) : undefined
  const preferred = (entry: ComboEntry) => priorities?.has(entry.combo) || priorities?.has(entry.cls)
  const H = capRangeStratified(heroRange, maxHeroCap, lockMap, weightSamples, priorities)
  const V = capRangeStratified(oppRange, maxVilCap, undefined, weightSamples)
  let unpaired = H.filter((hero) => V.every((opp) => combosOverlap(hero.holes, opp.holes)))
  if (coverClasses || unpaired.some(preferred) || (useCompactExact && unpaired.length === H.length)) {
    const extraBudget = useCompactExact ? 1 : 3
    const restoredClasses = new Set<string>()
    for (let extra = 0; extra < extraBudget && unpaired.length; extra++) {
      let witness: ComboEntry | undefined
      let mostPairs = 0
      const requested = unpaired.filter(preferred)
      const needsPair = requested.length ? requested : unpaired
      for (const opp of oppRange) {
        const pairs = needsPair.filter((hero) => !combosOverlap(hero.holes, opp.holes)).length
        if (pairs > mostPairs || (pairs > 0 && pairs === mostPairs && witness && opp.w > witness.w)) {
          witness = opp
          mostPairs = pairs
        }
      }
      if (!witness) break
      if (useCompactExact && V.length >= maxVilCap) restoredClasses.add(V.pop()!.cls)
      V.push({ ...witness })
      restoredClasses.add(witness.cls)
      unpaired = unpaired.filter((hero) => combosOverlap(hero.holes, witness!.holes))
    }
    for (const cls of restoredClasses) {
      const selected = V.filter((opp) => opp.cls === cls)
      if (!selected.length) continue
      const sampledMass = selected.reduce((sum, opp) => sum + opp.w, 0)
      const fullMass = oppRange.reduce((sum, opp) => sum + (opp.cls === cls ? opp.w : 0), 0)
      for (const opp of selected) opp.scale = fullMass / sampledMass
    }
  }

  const aaList: number[] = []
  const bbList: number[] = []
  const wwList: number[] = []
  let wTotal = 0
  for (let i = 0; i < H.length; i++) {
    const hi = H[i]!
    const hw = hi.w * hi.scale
    if (hw <= 0) continue
    for (let j = 0; j < V.length; j++) {
      const vj = V[j]!
      if (combosOverlap(hi.holes, vj.holes)) continue
      const vw = vj.w * vj.scale
      const w = hw * vw
      if (w <= 0) continue
      aaList.push(i)
      bbList.push(j)
      wwList.push(w)
      wTotal += w
    }
  }
  if (aaList.length === 0) {
    throw new Error('双方范围没有可同时发出的底牌。请调整范围。')
  }

  const M = aaList.length
  const aa = Int32Array.from(aaList)
  const bb = Int32Array.from(bbList)
  const ww = new Float64Array(M)
  if (wTotal > 0) {
    for (let m = 0; m < M; m++) ww[m] = wwList[m]! / wTotal
  }

  let runoutDeck: number[] = []
  if (street === 'preflop') {
    const remaining = Array.from({ length: 52 }, (_, i) => i)
    const rng = makeRng(deterministicHash(`runouts|${variant}|${req.board}`))
    const deckSize = holeCount === 2 ? 7 : Math.max(2 * holeCount + 5, 10)
    for (let i = 0; i < deckSize; i++) {
      const selected = i + Math.floor(rng() * (remaining.length - i))
      const card = remaining[i]!
      remaining[i] = remaining[selected]!
      remaining[selected] = card
    }
    runoutDeck = remaining.slice(0, deckSize)
  }

  const iterationBudget = parseWasmIterationBudget(req.iterationBudget)
  const nashConvTarget = parseNashConvTarget(req.nashConvTarget)
  // Allow a checkpoint before the default flop cap when a target is enabled.
  const flopIterationLimit = nashConvTarget === undefined ? 16 : 30
  const defaultIterationLimit = street === 'preflop' ? 24 : street === 'flop' ? flopIterationLimit
    : street === 'turn' ? (useCompactExact ? 160 : 60) : 1200
  const iterationLimit = iterationBudget ?? defaultIterationLimit
  const requestedIterations = iterationBudget ?? req.iterations ?? (street === 'river' ? 240 : iterationLimit)
  const iterations = Math.min(iterationLimit, Math.max(1, Math.trunc(requestedIterations)))
  const K = uniqueActions.length
  const lockedMask = new Uint8Array(H.length)
  const lockedProbsFlat = new Float64Array(H.length * K)

  for (let h = 0; h < H.length; h++) {
    const entry = H[h]!
    const locked = lockMap.get(entry.combo) ?? lockMap.get(entry.cls)
    if (locked) {
      lockedMask[h] = 1
      let sumL = 0
      const base = h * K
      for (let k = 0; k < K; k++) {
        const w = Math.max(0, locked[uniqueActions[k]!.code] ?? 0)
        lockedProbsFlat[base + k] = w
        sumL += w
      }
      for (let k = 0; k < K; k++) {
        lockedProbsFlat[base + k] = sumL > 0 ? lockedProbsFlat[base + k]! / sumL : 1 / K
      }
    }
  }

  return {
    req,
    variant,
    useCompactExact,
    startedAt,
    boardCards,
    street,
    pot,
    stack,
    actor,
    numOpponents,
    facing,
    uniqueActions,
    H,
    V,
    heroFullCount,
    villainFullCount,
    heroInputCount: heroRange.length,
    heroInputByClass,
    villainInputCount: oppRange.length,
    runoutDeck,
    iterations,
    nashConvTarget,
    K,
    lockedMask,
    lockedProbsFlat,
    M,
    aa,
    bb,
    ww,
  }
}

function buildCompactModelFromContext(ctx: PreparedWasmContext): {
  modelText: string
  rootHistory: string
  scale: number
  heroSeat: 0 | 1
  heroPriorChips: number
  nativeIdToHeroIdx: Map<string, number>
  nativeIdToVilIdx: Map<string, number>
} {
  const S = 1000 // Milli-BB integer chips.
  const heroSeat: 0 | 1 = ctx.actor === 'OOP' ? 0 : 1
  const vilSeat: 0 | 1 = heroSeat === 0 ? 1 : 0
  const halfPotChips = Math.max(1, Math.round((ctx.pot * S) / 2))
  const fChips = Math.max(0, Math.min(Math.round(ctx.stack * S), Math.round(ctx.facing * S)))
  const stackChips = Math.round(ctx.stack * S)

  const seatRanges = [ctx.actor === 'OOP' ? ctx.H : ctx.V, ctx.actor === 'OOP' ? ctx.V : ctx.H]
  const seatStacks = [0, 0]
  const seatCommitted = [0, 0]
  const seatStreet = [0, 0]
  const seatLastActed = [-1, -1]

  seatStacks[heroSeat] = stackChips
  seatCommitted[heroSeat] = halfPotChips
  seatStreet[heroSeat] = 0
  seatLastActed[heroSeat] = -1

  seatStacks[vilSeat] = Math.max(0, stackChips - fChips)
  seatCommitted[vilSeat] = halfPotChips + fChips
  seatStreet[vilSeat] = fChips
  if (fChips > 0) {
    seatLastActed[vilSeat] = fChips
  } else if (heroSeat === 1) {
    // OOP checked to IP
    seatLastActed[0] = 0
  }

  const node = ctx.req.bettingNode
  node?.seats.forEach((seat, index) => {
    seatStacks[index] = seat.behind
    seatCommitted[index] = seat.committed
    seatStreet[index] = seat.street
    seatLastActed[index] = seat.lastActed
  })
  const price = node?.price ?? fChips
  const aggressionCount = node?.raises ?? (fChips > 0 ? 1 : 0)
  const nativeIdentity = (holes: readonly number[]) =>
    holes
      .map(jsCardToNative)
      .sort((a, b) => a - b)
      .map((c) => `${c},`)
      .join('')

  const nativeIdToHeroIdx = new Map<string, number>()
  for (let i = 0; i < ctx.H.length; i++) nativeIdToHeroIdx.set(nativeIdentity(ctx.H[i]!.holes), i)
  const nativeIdToVilIdx = new Map<string, number>()
  for (let j = 0; j < ctx.V.length; j++) nativeIdToVilIdx.set(nativeIdentity(ctx.V[j]!.holes), j)

  const streetIdx = ctx.boardCards.length ? ctx.boardCards.length - 2 : 0
  const aggTargetsChips = ctx.uniqueActions
    .filter((a) => a.kind === 'bet' || a.kind === 'raise' || a.kind === 'allin')
    .map((a) => Math.min(stackChips, Math.max(fChips + 1, Math.round((a.sizeBb ?? ctx.stack) * S))))

  const formatOptSizes = (key: string, sizesChips: number[] | null) => {
    if (!sizesChips) return `${key} 0`
    if (sizesChips.length === 0) return `${key} 1 0`
    return `${key} 1 ${sizesChips.length} ${sizesChips.map((c) => `to ${c}`).join(' ')}`
  }

  const streetLines: string[] = []
  for (let st = 0; st < 4; st++) {
    if (st < streetIdx || (st > streetIdx && !ctx.useCompactExact)) {
      streetLines.push(
        `street_tree ${st} max_raises 0 bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0`,
      )
    } else if (st === streetIdx) {
      if (fChips > 0) {
        streetLines.push(
          `street_tree ${st} max_raises ${aggressionCount + 1} ${formatOptSizes('bets', [price])} oop_bets 0 ip_bets 0 ${formatOptSizes('raises', aggTargetsChips)} oop_raises 0 ip_raises 0`,
        )
      } else {
        streetLines.push(
          `street_tree ${st} max_raises 1 ${formatOptSizes('bets', aggTargetsChips)} oop_bets 0 ip_bets 0 ${formatOptSizes('raises', null)} oop_raises 0 ip_raises 0`,
        )
      }
    } else if (streetIdx === 1) {
      // Keep a three-street browser solve bounded while enumerating all legal runouts.
      streetLines.push(st === 2
        ? `street_tree ${st} max_raises 0 bets 1 0 oop_bets 0 ip_bets 0 raises 1 0 oop_raises 0 ip_raises 0`
        : `street_tree ${st} max_raises 1 bets 1 1 pot 0.66 oop_bets 0 ip_bets 0 raises 1 0 oop_raises 0 ip_raises 0`)
    } else {
      // River continuation street inside a 2-street Turn+River solve: 66% pot bet + all-in raise
      streetLines.push(
        `street_tree ${st} max_raises 2 bets 1 2 pot 0.66 allin oop_bets 0 ip_bets 0 raises 1 1 allin oop_raises 0 ip_raises 0`,
      )
    }
  }

  // Native public histories start with the ordered cards at the root.
  const rootHistory = ctx.boardCards.map((card) => `/${jsCardToNative(card)}`).join('')
  const lockLines: string[] = []
  const expectedActionCount = 1 + aggTargetsChips.length + (fChips > 0 ? 1 : 0)
  if (expectedActionCount === ctx.K) {
    for (let h = 0; h < ctx.H.length; h++) {
      if (!ctx.lockedMask[h]) continue
      const probs: number[] = []
      for (let k = 0; k < ctx.K; k++) probs.push(ctx.lockedProbsFlat[h * ctx.K + k]!)
      lockLines.push(`lock ${heroSeat} ${nativeIdentity(ctx.H[h]!.holes)} ${rootHistory || '-'} ${ctx.K} ${probs.join(' ')}`)
    }
  }

  const boardTokens = ctx.boardCards.map(cardText).join(' ')
  const iters = ctx.iterations
  const rake = ctx.req.rake
  const lines: string[] = [
    'river-gto-v2',
    `mode custom 0 ${S}`,
    `variant ${ctx.variant}`,
    'utility chip_ev',
    `limits ${iters} 1 250000 0 512 200000`,
    `algorithm ${ctx.useCompactExact ? ctx.req.compactAlgorithm ?? 'dcfr' : 'cfr_plus'}`,
    `state ${heroSeat} 0 0 ${S} ${price} ${node?.increment ?? Math.max(S, fChips)} ${node?.deadPot ?? 0} 1 1 ${aggressionCount}`,
    'straddle -1 0',
    rake ? `rake 1 ${rake.fraction} ${Math.round(rake.capBb * S)} ${rake.noFlopNoDrop ? 1 : 0}` : 'rake 0',
    `board ${ctx.boardCards.length}${boardTokens ? ` ${boardTokens}` : ''}`,
    `deck ${ctx.runoutDeck.length} ${ctx.runoutDeck.map(cardText).join(' ')}`,
    'seats 2',
  ]

  for (let s = 0; s < 2; s++) {
    const r = seatRanges[s]!
    lines.push(`seat ${seatStacks[s]} ${seatCommitted[s]} ${seatStreet[s]} ${node?.seats[s]?.dead ?? 0} 0 ${seatLastActed[s]} ${r.length}`)
    for (const item of r) {
      lines.push(`hand ${item.w * item.scale} ${item.holes.map(cardText).join(' ')}`)
    }
  }

  lines.push(...streetLines)
  lines.push(`locks ${lockLines.length}`)
  lines.push(...lockLines)
  if (!ctx.useCompactExact && (ctx.street === 'flop' || ctx.street === 'turn')) {
    // Sample independently for each compatible private deal. 52 includes
    // every legal river after the public cards and both hands are removed.
    lines.push(`checkdown_samples ${ctx.street === 'turn' ? 52 : 64}`)
  }
  if (ctx.nashConvTarget !== undefined) lines.push(`target_nash_conv ${ctx.nashConvTarget}`)

  return {
    modelText: lines.join('\n'),
    rootHistory,
    scale: S,
    heroSeat,
    heroPriorChips: seatCommitted[heroSeat]!,
    nativeIdToHeroIdx,
    nativeIdToVilIdx,
  }
}

function assembleFromCompactOutput(
  ctx: PreparedWasmContext,
  out: CompactSolveOutput,
  meta: ReturnType<typeof buildCompactModelFromContext>,
): BrowserSolveResult {
  const { rootHistory, scale, heroSeat, heroPriorChips, nativeIdToHeroIdx, nativeIdToVilIdx } = meta
  const vilSeat = heroSeat === 0 ? 1 : 0
  const rootRows = out.strategy.filter((r) => r.player === heroSeat && r.information_set.endsWith(`|${rootHistory}`))

  // Align actions with CompactSolver's actual legal root edges so action codes & probs match 1:1
  const templateRow = rootRows[0]
  if (!templateRow) throw new Error('C++17 WASM 没有返回当前决策点的策略。')
  {
    const mappedActions: SpotAction[] = templateRow.actions.map((actStr) => {
      const target = actStr.startsWith('raise:') ? Number(actStr.slice(6)) : null
      const existing = ctx.uniqueActions.find((action) => target === null ? action.kind === actStr
        : action.sizeBb != null && Math.round(action.sizeBb * scale) === target)
      if (existing) return existing
      if (actStr === 'fold') return { code: 'F', label: 'Fold', sizeBb: null, kind: 'fold', totalFreq: 0, combosCount: 0 }
      if (actStr === 'call') return { code: 'C', label: 'Call', sizeBb: null, kind: 'call', totalFreq: 0, combosCount: 0 }
      if (actStr === 'check') return { code: 'X', label: 'Check', sizeBb: null, kind: 'check', totalFreq: 0, combosCount: 0 }
      const targetChips = Number(actStr.split(':')[1] ?? 0)
      const bb = Number((targetChips / scale).toFixed(2))
      const isAllin = bb >= ctx.stack - 0.05
      const isRaise = ctx.facing > 0
      const pct = Math.round((bb / Math.max(0.5, ctx.pot)) * 100)
      return {
        code: isAllin ? 'RAI' : isRaise ? `R${bb}` : `B${pct}`,
        label: isAllin ? `Allin ${bb}` : isRaise ? `Raise ${bb}` : `Bet ${bb}`,
        sizeBb: bb,
        kind: isAllin ? 'allin' : isRaise ? 'raise' : 'bet',
        totalFreq: 0,
        combosCount: 0,
      }
    })
    ctx.uniqueActions = mappedActions
    ctx.K = mappedActions.length
  }

  const HLen = ctx.H.length
  const VLen = ctx.V.length
  const K = ctx.K
  const rootProbs = new Float64Array(HLen * K)
  const rootActionEvSum = new Float64Array(HLen * K)
  const heroEq = new Float64Array(HLen).fill(0.5)
  const heroCfReach = new Float64Array(HLen)
  const vilFoldProbByJ = new Float64Array(VLen)

  // Default uniform for any blocked combo
  for (let h = 0; h < HLen; h++) {
    for (let k = 0; k < K; k++) rootProbs[h * K + k] = 1 / Math.max(1, K)
  }

  const priorShiftBb = heroPriorChips / scale
  let firstAggNativeLabel = ''
  if (templateRow) {
    firstAggNativeLabel = templateRow.actions.find((a) => a.startsWith('raise:')) ?? ''
  }

  for (const row of rootRows) {
    const bar = row.information_set.indexOf('|')
    const idKey = bar >= 0 ? row.information_set.slice(0, bar) : ''
    const hIdx = nativeIdToHeroIdx.get(idKey)
    if (hIdx === undefined) continue
    const cf = row.counterfactual_reach
    heroCfReach[hIdx] = cf
    if (row.equity !== undefined && Number.isFinite(row.equity)) {
      heroEq[hIdx] = row.equity
    }
    for (let k = 0; k < K && k < row.probabilities.length; k++) {
      rootProbs[hIdx * K + k] = row.probabilities[k]!
      const rawEv = row.action_evs[k]
      const shiftedEvBb = rawEv != null ? rawEv / scale + priorShiftBb : 0
      rootActionEvSum[hIdx * K + k] = shiftedEvBb * cf
    }
  }

  if (firstAggNativeLabel) {
    const respSuffix = `|${rootHistory}/${heroSeat}=${firstAggNativeLabel}`
    for (const row of out.strategy) {
      if (row.player !== vilSeat || !row.information_set.endsWith(respSuffix)) continue
      const bar = row.information_set.indexOf('|')
      const vIdx = nativeIdToVilIdx.get(bar >= 0 ? row.information_set.slice(0, bar) : '')
      if (vIdx === undefined) continue
      const foldIdx = row.actions.indexOf('fold')
      if (foldIdx >= 0) vilFoldProbByJ[vIdx] = row.probabilities[foldIdx] ?? 0
    }
  }

  let totalVilW = 0
  let avgVilFold = 0
  for (let j = 0; j < VLen; j++) {
    const vw = ctx.V[j]!.w * ctx.V[j]!.scale
    totalVilW += vw
    avgVilFold += vw * vilFoldProbByJ[j]!
  }
  avgVilFold = totalVilW > 0 ? avgVilFold / totalVilW : 0

  const heroBlockedVilFoldSum = new Float64Array(HLen)
  const heroPairWSum = new Float64Array(HLen)
  for (let m = 0; m < ctx.M; m++) {
    const i = ctx.aa[m]!
    const j = ctx.bb[m]!
    const w = ctx.ww[m]!
    heroPairWSum[i] += w
    heroBlockedVilFoldSum[i] += w * vilFoldProbByJ[j]!
  }
  for (let h = 0; h < HLen; h++) {
    const condFold = heroPairWSum[h]! > 0 ? heroBlockedVilFoldSum[h]! / heroPairWSum[h]! : avgVilFold
    heroBlockedVilFoldSum[h] = condFold * heroCfReach[h]!
  }

  const effectiveNashBb =
    (out.locked_information_sets > 0 ? out.constrained_nash_conv : out.nash_conv) / scale
  const heroProfileEvBb = (out.expected_utilities[heroSeat] ?? 0) / scale + priorShiftBb

  return assembleBrowserSolveResult(
    ctx,
    rootProbs,
    rootActionEvSum,
    heroEq,
    heroCfReach,
    heroBlockedVilFoldSum,
    vilFoldProbByJ,
    Float64Array.from([heroProfileEvBb, effectiveNashBb, avgVilFold]),
    ctx.useCompactExact ? compactBackends[out.algorithm] : 'wasm_fast_cfr',
    out,
  )
}

function assembleBrowserSolveResult(
  ctx: PreparedWasmContext,
  rootProbs: Float64Array,
  rootActionEvSum: Float64Array,
  heroEqVsVillain: Float64Array,
  rootCfReach: Float64Array,
  heroBlockedVilFoldSum: Float64Array,
  vilFoldProbByJ: Float64Array,
  scalars: Float64Array,
  solverBackend: BrowserSolverBackend,
  { engine: solverEngine, iterations, stop_reason }: Pick<CompactSolveOutput, 'engine' | 'iterations' | 'stop_reason'>,
): BrowserSolveResult {
  const {
    req,
    variant,
    startedAt,
    boardCards,
    street,
    pot,
    stack,
    actor,
    numOpponents,
    facing,
    uniqueActions,
    H,
    V,
    heroFullCount,
    villainFullCount,
    K,
    lockedMask,
  } = ctx

  const nashConvBb = scalars[1]!
  const avgVilFoldProb = scalars[2]!
  const exploitabilityBb100 = Number((nashConvBb * 100).toFixed(2))

  const matrixAcc = new Map<
    string,
    {
      combos: number
      reach: number
      evSum: number
      eqSum: number
      locked: boolean
      probsSum: Record<string, number>
      actEvSum: Record<string, number>
    }
  >()
  const combosOut: BrowserSolveResult['combos'] = []
  const catBuckets = new Map<
    string,
    { group: 'made' | 'draw'; combos: number; evSum: number; eqSum: number; probsSum: Record<string, number> }
  >()
  const actionTotals: Record<string, number> = Object.fromEntries(uniqueActions.map((a) => [a.code, 0]))
  const cardHeroStats = new Map<number, { wSum: number; passiveSum: number; evSum: number }>()

  let totalW = 0
  let evTotal = 0
  let eqTotal = 0
  let heroPassiveTotal = 0

  const displayPot = req.displayPotBb ?? pot + facing
  const pairedHero = new Set(H.flatMap((_, index) => rootCfReach[index]! > 0 ? [index] : []))
  const handCoverage: BrowserSolveResult['handCoverage'] = variant === 'nlhe' ? {} : undefined
  if (handCoverage) {
    for (const [hand, input] of Object.entries(ctx.heroInputByClass)) handCoverage[hand] = { input, solved: 0 }
    for (const index of pairedHero) handCoverage[H[index]!.cls]!.solved++
  }
  const actionLikelihoods: BrowserSolveResult['actionLikelihoods'] = req.includeActionLikelihoods ? {} : undefined

  for (let h = 0; h < H.length; h++) {
    if (!pairedHero.has(h)) continue
    const entry = H[h]!
    const hc = entry.cls
    const comboStr = entry.combo
    const hw = entry.w * entry.scale
    const base = h * K
    const cf = rootCfReach[h]!
    const probs: Record<string, number> = {}
    const actionEvs: Record<string, number> = {}
    const rawProbs: Record<string, number> | undefined = actionLikelihoods ? {} : undefined

    let comboEv = 0
    let passiveProb = 0
    for (let k = 0; k < K; k++) {
      const a = uniqueActions[k]!
      const p = rootProbs[base + k]!
      const aEv = cf > 0 ? rootActionEvSum[base + k]! / cf : 0
      if (rawProbs) rawProbs[a.code] = p
      probs[a.code] = Number(p.toFixed(4))
      actionEvs[a.code] = Number(aEv.toFixed(2))
      comboEv += p * aEv
      actionTotals[a.code] += p * hw
      if (a.kind === 'fold' || a.kind === 'check') passiveProb += p
    }
    if (actionLikelihoods && rawProbs) actionLikelihoods[comboStr] = rawProbs

    const isLocked = lockedMask[h] === 1
    const cls = variant !== 'nlhe' && boardCards.length === 5
      ? classifyOmahaRiver(entry.holes, boardCards, variant)
      : classifyPostflopCombo(entry.holes, boardCards)
    const eq = heroEqVsVillain[h]!
    const eqShareBb = displayPot * eq
    const eqr = eqShareBb > 0.05 ? Number(Math.max(0, comboEv / eqShareBb).toFixed(2)) : 0

    const condVilFold = cf > 0 ? heroBlockedVilFoldSum[h]! / cf : avgVilFoldProb
    const blockerFoldDelta = Number(((condVilFold - avgVilFoldProb) * 100).toFixed(1))

    totalW += hw
    evTotal += comboEv * hw
    eqTotal += eq * hw
    heroPassiveTotal += passiveProb * hw

    for (const cardIdx of entry.holes) {
      let cs = cardHeroStats.get(cardIdx)
      if (!cs) {
        cs = { wSum: 0, passiveSum: 0, evSum: 0 }
        cardHeroStats.set(cardIdx, cs)
      }
      cs.wSum += hw
      cs.passiveSum += passiveProb * hw
      cs.evSum += comboEv * hw
    }

    const m = matrixAcc.get(hc) ?? {
      combos: 0,
      reach: 0,
      evSum: 0,
      eqSum: 0,
      locked: false,
      probsSum: Object.fromEntries(uniqueActions.map((a) => [a.code, 0])),
      actEvSum: Object.fromEntries(uniqueActions.map((a) => [a.code, 0])),
    }
    m.combos += hw
    m.reach += hw
    m.evSum += comboEv * hw
    m.eqSum += eq * hw
    if (isLocked) m.locked = true
    for (const a of uniqueActions) {
      m.probsSum[a.code] += probs[a.code]! * hw
      m.actEvSum[a.code] += actionEvs[a.code]! * hw
    }
    matrixAcc.set(hc, m)

    for (const [grp, cat] of [
      ['made', cls.made],
      ['draw', cls.draw],
    ] as const) {
      if (cat === '无听牌' || cat === '翻前') continue
      const bk = `${grp}:${cat}`
      const b = catBuckets.get(bk) ?? {
        group: grp,
        combos: 0,
        evSum: 0,
        eqSum: 0,
        probsSum: Object.fromEntries(uniqueActions.map((a) => [a.code, 0])),
      }
      b.combos += hw
      b.evSum += comboEv * hw
      b.eqSum += eq * hw
      for (const a of uniqueActions) b.probsSum[a.code] += probs[a.code]! * hw
      catBuckets.set(bk, b)
    }

    combosOut.push({
      combo: comboStr,
      hand: hc,
      weight: entry.w,
      ev: Number(comboEv.toFixed(2)),
      eq: Number(eq.toFixed(3)),
      eqr,
      blockerEvDelta: 0,
      blockerFoldDelta,
      probs,
      actionEvs,
      handCategory: cls.made,
      drawCategory: cls.draw,
      locked: isLocked,
    })
  }

  const avgEv = totalW > 0 ? Number((evTotal / totalW).toFixed(2)) : 0
  const avgEq = totalW > 0 ? Number((eqTotal / totalW).toFixed(3)) : 0.5
  const avgEqr =
    displayPot * avgEq > 0.05 ? Number(Math.max(0, avgEv / (displayPot * avgEq)).toFixed(2)) : 0
  const avgHeroPassivePct = totalW > 0 ? (heroPassiveTotal / totalW) * 100 : 0

  for (let i = 0; i < combosOut.length; i++) {
    const item = combosOut[i]!
    const clsAcc = matrixAcc.get(item.hand)
    const clsAvgEv = clsAcc && clsAcc.combos > 0 ? clsAcc.evSum / clsAcc.combos : avgEv
    item.blockerEvDelta = Number((item.ev - clsAvgEv).toFixed(2))
  }

  for (const a of uniqueActions) {
    a.totalFreq = totalW > 0 ? Number((actionTotals[a.code]! / totalW).toFixed(4)) : 0
    a.combosCount = Math.round(actionTotals[a.code]!)
  }

  const matrix: BrowserSolveResult['matrix'] = {}
  const zeroProbs = Object.fromEntries(uniqueActions.map((a) => [a.code, 0]))
  for (const hc of grid) {
    const m = matrixAcc.get(hc)
    if (!m || m.combos <= 0) {
      matrix[hc] = {
        hand: hc,
        combos: 0,
        reach: 0,
        ev: 0,
        eq: 0,
        eqr: 0,
        probs: { ...zeroProbs },
        actionEvs: { ...zeroProbs },
      }
    } else {
      const maxCombos = hc.length === 2 ? 6 : hc.endsWith('s') ? 4 : 12
      const cellEv = Number((m.evSum / m.combos).toFixed(2))
      const cellEq = Number((m.eqSum / m.combos).toFixed(3))
      const cellEqShare = displayPot * cellEq
      matrix[hc] = {
        hand: hc,
        combos: m.combos,
        reach: Math.min(1, m.reach / maxCombos),
        ev: cellEv,
        eq: cellEq,
        eqr: cellEqShare > 0.05 ? Number(Math.max(0, cellEv / cellEqShare).toFixed(2)) : 0,
        locked: m.locked,
        probs: Object.fromEntries(
          uniqueActions.map((a) => [a.code, Number((m.probsSum[a.code]! / m.combos).toFixed(4))]),
        ),
        actionEvs: Object.fromEntries(
          uniqueActions.map((a) => [a.code, Number((m.actEvSum[a.code]! / m.combos).toFixed(2))]),
        ),
      }
    }
  }

  let ploBuckets: Record<string, MatrixCell> | undefined
  if (variant !== 'nlhe') {
    ploBuckets = {}
    for (const [bucket, m] of matrixAcc.entries()) {
      if (m.combos <= 0) continue
      const cellEv = Number((m.evSum / m.combos).toFixed(2))
      const cellEq = Number((m.eqSum / m.combos).toFixed(3))
      const cellEqShare = displayPot * cellEq
      ploBuckets[bucket] = {
        hand: bucket,
        combos: Number(m.combos.toFixed(1)),
        reach: Number(Math.min(1, m.combos / Math.max(1, totalW)).toFixed(3)),
        ev: cellEv,
        eq: cellEq,
        eqr: cellEqShare > 0.05 ? Number(Math.max(0, cellEv / cellEqShare).toFixed(2)) : 0,
        locked: m.locked,
        probs: Object.fromEntries(
          uniqueActions.map((a) => [a.code, Number((m.probsSum[a.code]! / m.combos).toFixed(4))]),
        ),
        actionEvs: Object.fromEntries(
          uniqueActions.map((a) => [a.code, Number((m.actEvSum[a.code]! / m.combos).toFixed(2))]),
        ),
      }
    }
  }

  const breakdown = [...catBuckets.entries()]
    .sort((a, b) => b[1].combos - a[1].combos)
    .map(([k, b]) => ({
      category: k.split(':')[1]!,
      group: b.group,
      combos: Number(b.combos.toFixed(1)),
      pct: totalW ? Number(((b.combos / totalW) * 100).toFixed(1)) : 0,
      ev: b.combos ? Number((b.evSum / b.combos).toFixed(2)) : 0,
      eq: b.combos ? Number((b.eqSum / b.combos).toFixed(3)) : 0,
      probs: Object.fromEntries(
        uniqueActions.map((a) => [a.code, b.combos ? Number((b.probsSum[a.code]! / b.combos).toFixed(4)) : 0]),
      ),
    }))

  const boardSet = new Set(boardCards)
  const candidateCards = new Set<number>()
  for (const h of H) {
    for (const c of h.holes) if (!boardSet.has(c)) candidateCards.add(c)
  }
  for (const v of V) {
    for (const c of v.holes) if (!boardSet.has(c)) candidateCards.add(c)
  }

  const avgVilContPct = (1 - avgVilFoldProb) * 100
  const blockers = [...candidateCards]
    .map((c) => {
      const cText = cardText(c)
      const hStat = cardHeroStats.get(c)
      const heroFoldDeltaPct =
        hStat && hStat.wSum > 0
          ? Number(((hStat.passiveSum / hStat.wSum) * 100 - avgHeroPassivePct).toFixed(1))
          : 0

      let unblockedVilW = 0
      let unblockedVilContSum = 0
      for (let j = 0; j < V.length; j++) {
        const vj = V[j]!
        if (vj.holes.includes(c)) continue
        const vw = vj.w * vj.scale
        unblockedVilW += vw
        unblockedVilContSum += vw * (1 - vilFoldProbByJ[j]!)
      }
      const vilContWhenBlockedPct = unblockedVilW > 0 ? (unblockedVilContSum / unblockedVilW) * 100 : avgVilContPct
      const villainContinueDeltaPct = Number((vilContWhenBlockedPct - avgVilContPct).toFixed(1))

      const evShiftBb =
        hStat && hStat.wSum > 0
          ? Number((hStat.evSum / hStat.wSum - avgEv).toFixed(2))
          : Number(((-villainContinueDeltaPct / 100) * pot * 0.5).toFixed(2))

      return {
        card: cText,
        rank: cText[0]!,
        suit: cText[1]!,
        heroFoldDeltaPct,
        villainContinueDeltaPct,
        evShiftBb,
      }
    })
    .sort(
      (a, b) =>
        Math.abs(b.evShiftBb) +
        Math.abs(b.villainContinueDeltaPct) * 0.02 -
        (Math.abs(a.evShiftBb) + Math.abs(a.villainContinueDeltaPct) * 0.02) ||
        a.card.localeCompare(b.card),
    )
    .slice(0, 5)

  const normWeight = iterations * (iterations + 1) * 0.5
  const endedAt = nowMs()
  const variantTag = variant !== 'nlhe' ? `${variant}|` : ''
  const modeTag = ctx.useCompactExact ? `${solverBackend === 'wasm_compact_dcfr' ? 'exact' : solverBackend}|` : ''

  return {
    spotKey: `custom|${variantTag}${modeTag}${req.board}|${pot}|${stack}|${numOpponents > 1 ? `${numOpponents}w|` : ''}${normWeight}`,
    variant,
    solverBackend,
    solverEngine,
    street,
    board: boardCards.map(cardText).join(''),
    actorPos: req.actorPos || actor,
    villainPos: req.villainPos || (actor === 'OOP' ? 'IP' : 'OOP'),
    potBb: displayPot,
    stackBb: req.displayStackBb ?? stack,
    iterations,
    elapsedMs: Math.max(1, Math.round(endedAt - startedAt)),
    exploitabilityBb100,
    convergence: {
      stopReason: stop_reason,
      iterationBudget: ctx.iterations,
      nashConvTarget: ctx.nashConvTarget,
      nashConvBb,
    },
    rangeCoverage: {
      heroInput: ctx.heroInputCount,
      heroSolved: pairedHero.size,
      villainInput: ctx.villainInputCount,
      villainSolved: new Set(ctx.bb).size,
    },
    ...(handCoverage ? { handCoverage } : {}),
    ...(actionLikelihoods ? { actionLikelihoods } : {}),
    exactPrecomputed: false,
    solvedInBrowser: true,
    actions: uniqueActions,
    heroRangeCount: Math.max(1, Math.round(totalW || heroFullCount)),
    villainRangeCount: Math.max(1, villainFullCount),
    avgEv,
    avgEq,
    avgEqr,
    matrix,
    ...(ploBuckets ? { ploBuckets } : {}),
    combos: combosOut,
    breakdown,
    blockers,
  }
}

function createCompactSolveSession(ctx: PreparedWasmContext, wasm: GtoWasmExports, onWasmTrace?: WasmTraceReceiver) {
  const built = buildCompactModelFromContext(ctx)
  const sess = createCompactWasmSession(built.modelText, COMPACT_FLAG_INITIAL_STREET_ONLY, wasm, onWasmTrace)
  return { built, sess }
}

/**
 * Synchronous extensive-form CFR+/DCFR solver powered by `native/gto` WebAssembly SIMD.
 */
export function solveCustomSpotInBrowser(
  req: BrowserSolveRequest,
  onProgress?: (pct: number) => void,
): BrowserSolveResult {
  const wasm = getGtoWasmSync()
  const ctx = prepareWasmSolveContext(req)
  const { built, sess } = createCompactSolveSession(ctx, wasm)
  try {
    let complete = false
    while (!complete) {
      const done = sess.step(25)
      complete = sess.isDone()
      onProgress?.(complete ? 100 : Math.round((done / ctx.iterations) * 100))
    }
    return assembleFromCompactOutput(ctx, sess.finalize(), built)
  } finally {
    sess.destroy()
  }
}

/**
 * Cooperative time-sliced async CFR+/DCFR solver powered by `native/gto` WebAssembly SIMD.
 */
export async function solveCustomSpotAsync(
  req: BrowserSolveRequest,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal,
  onWasmTrace?: WasmTraceReceiver,
): Promise<BrowserSolveResult> {
  throwIfAborted(signal)
  const wasm = await preloadGtoWasm()
  throwIfAborted(signal)

  const ctx = prepareWasmSolveContext(req)
  let lastPct = -1
  const emitProgress = (pct: number) => {
    const clamped = Math.max(1, Math.min(99, Math.round(pct)))
    if (onProgress && clamped !== lastPct) {
      lastPct = clamped
      onProgress(clamped)
    }
  }

  emitProgress(5)
  await yieldToEventLoop()
  throwIfAborted(signal)
  const { built, sess } = createCompactSolveSession(ctx, wasm, onWasmTrace)
  try {
    let sliceStart = nowMs()
    while (true) {
      throwIfAborted(signal)
      const done = sess.step(ctx.street === 'river' ? 10 : 1)
      emitProgress(10 + (done / ctx.iterations) * 88)
      if (sess.isDone()) break
      if (nowMs() - sliceStart >= 8) {
        await yieldToEventLoop()
        sliceStart = nowMs()
      }
    }
    throwIfAborted(signal)
    return assembleFromCompactOutput(ctx, sess.finalize(), built)
  } finally {
    sess.destroy()
  }
}

export function gradeRangeBuilderGrid(
  userProbs: Record<string, Record<string, number>>,
  gtoMatrix: Record<string, { probs: Record<string, number>; reach?: number; combos?: number }>,
  difficulty: 'easy' | 'medium' | 'hard' | 'exact' = 'medium',
): { accuracyPct: number; mistakes: Array<{ hand: string; delta: number }>; gradedCells: number } {
  const stepTol = difficulty === 'exact' ? 0 : difficulty === 'easy' ? 0.35 : difficulty === 'medium' ? 0.18 : 0.06
  const mistakes: Array<{ hand: string; delta: number }> = []
  let errSum = 0
  let count = 0

  for (const hc of grid) {
    const gtoCell = gtoMatrix[hc]
    const gto = gtoCell?.probs
    if (!gto) continue
    const usr = userProbs[hc] ?? {}
    const gtoActive =
      (gtoCell.reach ?? 0) > 0 ||
      (gtoCell.combos ?? 0) > 0 ||
      Object.values(gto).some((p) => Number(p) > 0)
    const userActive = Object.values(usr).some((p) => Number(p) > 0)
    if (!gtoActive && !userActive) continue
    let cellErr = 0
    for (const [act, pGto] of Object.entries(gto)) {
      const pUsr = Number(usr[act] ?? 0)
      cellErr += Math.abs(pUsr - pGto) * 0.5
    }
    count++
    const penalized = cellErr <= stepTol ? 0 : cellErr
    errSum += penalized
    const delta = Number((cellErr * 100).toFixed(1))
    if (difficulty === 'exact' ? delta > 0 : penalized > 0.25) mistakes.push({ hand: hc, delta })
  }
  const accuracyPct = count > 0 ? Math.max(0, Number(((1 - errSum / count) * 100).toFixed(1))) : 100
  mistakes.sort((a, b) => b.delta - a.delta)
  return { accuracyPct, mistakes: mistakes.slice(0, 25), gradedCells: count }
}
