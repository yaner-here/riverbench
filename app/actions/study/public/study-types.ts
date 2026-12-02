import { createEmptyHoldemMatrix, type SpotSolutionModel } from '../../../data/public/spot-solution.ts'
import {
  formatPostflopSeatLabel,
  inferPlayersCountFromGametype,
  orderPostflopPositions,
  parseBoardCards,
  simulateHandProgression,
  simulatePostflopStreet,
  type HandProgressionState,
  type PostflopStreetSimulation,
} from '../../../data/public/hand-progression.ts'
import { normalizeSampleEvidence } from '../../../data/public/gto-sample-evidence.ts'
import type { ComboItem, GtoGameMode, SpotAction } from '../../../data/public/gto-library-types.ts'
import { cards } from '../../../data/public/poker.js'
import { classifyPostflopCombo } from '../../../data/public/postflop-hand-category.ts'
import type { BrowserSolveRequest, BrowserSolveResult } from '../../../data/public/solver-client.ts'
import type { LocaleCode } from '../../../ui/public/i18n.ts'
import { studyCopy } from './study-copy.ts'

export interface SavedSpotItem {
  id: string
  name: string
  gametype: string
  depth: string
  urlQuery: string
  configJson: string
  starred: boolean
  createdAt: number
}

export interface NodelockEntry {
  hand: string
  probs: Record<string, number>
}

export interface CustomSolveDraft {
  betSizes: number[]
  iterations: number
  locks: NodelockEntry[]
}

export interface GmfFilters {
  format: 'all' | 'Cash' | 'Mtt' | 'Spins' | 'HuSng'
  gameType: string
  players: number | 'all'
  postflop: 'all' | 'SingleSize' | 'MultiSize'
  stackBb: number | 'all'
  preflopStyle: string
  stakes: string
  openSize: string
  cashDrop: string
}

export interface RailStepOption {
  code: string
  label: string
  kind: SpotAction['kind']
  freq?: number
  picked: boolean
  nextActions: string
  nextHistorySpot: number
}

export interface RailStep {
  id: string
  street: 'preflop' | 'flop' | 'turn' | 'river'
  pos: string
  seat: string
  stackBb: number
  potBb: number
  active: boolean
  preflopActions: string
  flopActions: string
  turnActions: string
  riverActions: string
  historySpot: number
  options: RailStepOption[]
}

export interface TableSeatInfo {
  pos: string
  isHero: boolean
  isVillain: boolean
  isFolded: boolean
  isDealer: boolean
  committedBb: number
  remainingBb: number
  lastAction?: string
}

export function defaultGmfFilters(): GmfFilters {
  return {
    format: 'all',
    gameType: 'all',
    players: 'all',
    postflop: 'all',
    stackBb: 'all',
    preflopStyle: 'all',
    stakes: 'all',
    openSize: 'all',
    cashDrop: 'all',
  }
}

export function getActionColor(kind: SpotAction['kind'], aggIndex = 0): string {
  if (kind === 'fold') return 'var(--clr-F)'
  if (kind === 'call') return 'var(--clr-C)'
  if (kind === 'check') return 'var(--clr-X)'
  if (kind === 'allin') return 'var(--clr-R4)'
  const raiseVars = ['var(--clr-R1)', 'var(--clr-R2)', 'var(--clr-R3)', 'var(--clr-R4)']
  return raiseVars[Math.min(aggIndex, raiseVars.length - 1)]!
}

function raiseSize(action: SpotAction): number {
  if (action.sizeBb != null && Number.isFinite(action.sizeBb)) return action.sizeBb
  // Older packed actions may only encode their size in the action code.
  const encoded = /^R(\d+(?:\.\d+)?)$/.exec(action.code)
  return encoded ? Number(encoded[1]) : NaN
}

export function actionColorMap(actions: readonly SpotAction[]): Record<string, string> {
  const raiseSizes = [...new Set(actions.filter((action) => action.kind === 'raise').map(raiseSize).filter(Number.isFinite))]
    .sort((a, b) => a - b)
  const raiseColors = new Map(raiseSizes.map((size, index) => {
    const tint = raiseSizes.length > 1 ? 32 * (1 - index / (raiseSizes.length - 1)) : 0
    return [size, tint > 0 ? `color-mix(in srgb, var(--clr-R1), white ${tint.toFixed(2)}%)` : 'var(--clr-R1)']
  }))

  const map: Record<string, string> = {}
  let aggIdx = 0
  for (const action of actions) {
    map[action.code] = action.kind === 'raise'
      ? raiseColors.get(raiseSize(action)) ?? getActionColor(action.kind)
      : getActionColor(action.kind, aggIdx)
    if (action.kind === 'bet' || action.kind === 'raise') aggIdx++
  }
  return map
}

export function buildMatrixGradient(probs: Record<string, number>, actions: readonly SpotAction[]): string {
  const colorByCode = actionColorMap(actions)
  // Order left-to-right: aggressive largest-to-smallest -> call -> check -> fold
  const orderWeight = (a: SpotAction, idx: number) => {
    if (a.kind === 'allin') return 0
    if (a.kind === 'raise' || a.kind === 'bet') return 100 - idx
    if (a.kind === 'call') return 200
    if (a.kind === 'check') return 300
    return 400
  }
  const ordered = [...actions]
    .map((a, idx) => ({ a, idx, p: Math.max(0, probs[a.code] ?? 0) }))
    .filter((item) => item.p > 0.0005)
    .sort((u, v) => orderWeight(u.a, u.idx) - orderWeight(v.a, v.idx))

  const total = ordered.reduce((acc, x) => acc + x.p, 0)
  if (total <= 0) return 'var(--palette-paper-elevation4)'

  let cursor = 0
  const stops: string[] = []
  for (const item of ordered) {
    const start = cursor
    const pct = (item.p / total) * 100
    cursor = Math.min(100, start + pct)
    const clr = colorByCode[item.a.code] ?? 'var(--clr-R1)'
    stops.push(`${clr} ${start.toFixed(2)}%`, `${clr} ${cursor.toFixed(2)}%`)
  }
  return `linear-gradient(90deg, ${stops.join(', ')})`
}

export function studyHandCoverageNote(spot: SpotSolutionModel, hand: string, boardBlocked: boolean, locale: LocaleCode): string | undefined {
  const copy = studyCopy(locale).coverage
  const coverage = spot.handCoverage?.[hand]
  if (coverage) return copy.solved(coverage.solved, coverage.input)
  if ((spot.matrix[hand]?.combos ?? 0) > 0) return undefined
  if (boardBlocked) return copy.boardBlocked
  if (spot.fullTreeEvidence) return spot.handCoverage ? copy.outsideInput : copy.fullTreeMissing
  if (spot.gtoLibrarySource) return copy.libraryMissing
  if (spot.handCoverage) return copy.rangeBlocked
  return copy.noData
}

export function getBrowserNodelockRequest(spot: SpotSolutionModel, locks: NodelockEntry[]): BrowserSolveRequest | undefined {
  return spot.browserSolveRequest && { ...spot.browserSolveRequest, locks }
}

type StudySpotLocation = Pick<SpotSolutionModel,
  'gametype' | 'depth' | 'board' | 'preflopActions' | 'flopActions' | 'turnActions' | 'riverActions' | 'historySpot'>

export function createStudySpotPreview(
  location: StudySpotLocation,
  progression: HandProgressionState = simulateHandProgression(location),
): SpotSolutionModel {
  const { gametype, depth, board, preflopActions, flopActions, turnActions, riverActions, historySpot } = location
  return createClosedSpotState({
    gametype, depth, board, preflopActions, flopActions, turnActions, riverActions, historySpot,
    spotKey: [gametype, depth, preflopActions, historySpot, board, flopActions, turnActions, riverActions].join('|'),
    street: progression.street,
    actorPos: progression.actorPos ?? '',
    villainPos: progression.villainPos,
    potType: progression.potType,
    potBb: progression.currentPotBb,
    stackBb: progression.actorPos ? progression.actorStackBeforeBb : progression.currentEffectiveStackBb,
    heroRangeCount: 0,
    villainRangeCount: 0,
  })
}

export function createClosedSpotState(
  base: StudySpotLocation & Pick<SpotSolutionModel,
    'spotKey' | 'street' | 'actorPos' | 'villainPos' | 'potType' | 'potBb' | 'stackBb' | 'heroRangeCount' | 'villainRangeCount'>,
  overrides: Partial<SpotSolutionModel> = {},
): SpotSolutionModel {
  return {
    ...base,
    ...overrides,
    exactPrecomputed: false,
    gtoLibrarySource: undefined,
    libraryReachSource: undefined,
    sampleEvidence: undefined,
    livePreflopEvidence: undefined,
    fullTreeEvidence: undefined,
    preflopActionPreview: undefined,
    solvedInBrowser: false,
    solverBackend: undefined,
    solverEngine: undefined,
    browserSolveRequest: undefined,
    browserConvergence: undefined,
    exploitabilityBb100: undefined,
    rangeCoverage: undefined,
    handCoverage: undefined,
    preflopRangeEvidence: undefined,
    rangeConditioning: undefined,
    elapsedMs: undefined,
    iterations: undefined,
    actions: [],
    avgEv: 0,
    avgEq: 0.5,
    avgEqr: 0,
    matrix: createEmptyHoldemMatrix(),
    ploBuckets: undefined,
    combos: [],
    breakdown: [],
    blockers: [],
  }
}

export function buildTableSeatsState(params: {
  spot: SpotSolutionModel
  playersCount?: number
  closed?: boolean
}): TableSeatInfo[] {
  const { spot, closed = false } = params
  const playersCount = params.playersCount ?? inferPlayersCountFromGametype(spot.gametype)
  const depthVal = Number(spot.depth) || 100
  const isPostflop = spot.street !== 'preflop' && parseBoardCards(spot.board).length >= 3
  const prog = simulateHandProgression({
    gametype: spot.gametype,
    depth: depthVal,
    playersCount,
    preflopActions: spot.preflopActions,
    flopActions: spot.flopActions,
    turnActions: spot.turnActions,
    riverActions: spot.riverActions,
    board: isPostflop ? spot.board : '',
    fallbackPotBb: spot.potBb,
    fallbackStackBb: spot.stackBb,
  })
  const pf = prog.preflop
  const activePF = prog.currentActivePositions

  let resolvedActorPos = spot.actorPos
  let resolvedVillainPos = spot.villainPos
  if (isPostflop) {
    if (prog.actorPos && prog.preflop.readyForFlop && prog.flopStartSeats.length >= 3) {
      resolvedActorPos = prog.actorPos
      resolvedVillainPos = prog.villainPos
    } else if ((spot.actorPos === 'OOP' || spot.actorPos === 'IP') && activePF.length >= 2) {
      const orderedActive = orderPostflopPositions(activePF)
      const oopPos = orderedActive[0]!
      const ipPos = orderedActive[orderedActive.length - 1]!
      resolvedActorPos = spot.actorPos === 'OOP' ? oopPos : ipPos
      resolvedVillainPos = spot.actorPos === 'OOP' ? ipPos : oopPos
    }
  }

  const activeStreetSim =
    spot.street === 'flop' ? prog.flop : spot.street === 'turn' ? prog.turn : spot.street === 'river' ? prog.river : null

  return pf.seats.map((pos) => {
    const isFolded = prog.allFoldedPositions.has(pos)
    const committedPreflop = pf.committed[pos] ?? 0
    const isHero = !isFolded && !closed && resolvedActorPos === pos
    const isVillain =
      !isHero &&
      !isFolded &&
      (resolvedVillainPos === pos ||
        (!pf.closed && pf.lastAggressorPos === pos) ||
        (activePF.length === 2 && activePF.includes(pos) && resolvedActorPos !== pos))
    const remainingBb =
      isPostflop && pf.readyForFlop
        ? (prog.remainingBySeat[pos] ?? spot.stackBb)
        : isPostflop
          ? spot.stackBb
          : Math.max(0, Number((depthVal - committedPreflop).toFixed(1)))
    const streetCommitted = prog.street === spot.street ? (prog.currentStreetCommittedBySeat[pos] ?? 0) : 0

    return {
      pos,
      isHero,
      isVillain,
      isFolded,
      isDealer: pos === 'BTN',
      committedBb: streetCommitted,
      remainingBb,
      lastAction:
        (isPostflop ? activeStreetSim?.lastActionBySeat[pos] : undefined) ?? pf.lastActionBySeat[pos],
    }
  })
}

/** Expand Broadway+ shorthand like AQs+ or ATo+ into explicit classes supported by poker.js parseRange */
export function normalizeRangeTextForCfr(input: string): string {
  const rankOrder = 'AKQJT98765432'
  return String(input ?? '')
    .split(/[\s,;]+/)
    .filter(Boolean)
    .flatMap((token) => {
      const m = /^([2-9tjqka])([2-9tjqka])([so])\+(?::([0-9.]+))?$/i.exec(token)
      if (!m) return [token]
      const hi = m[1]!.toUpperCase()
      const lo = m[2]!.toUpperCase()
      const kind = m[3]!.toLowerCase()
      const weight = m[4] ? `:${m[4]}` : ''
      const hiIdx = rankOrder.indexOf(hi)
      const loIdx = rankOrder.indexOf(lo)
      if (hiIdx < 0 || loIdx <= hiIdx) return [token]
      const expanded: string[] = []
      for (let i = loIdx; i > hiIdx; i--) {
        expanded.push(`${hi}${rankOrder[i]}${kind}${weight}`)
      }
      return expanded
    })
    .join(',')
}

export function normalizeSpotSolution(raw: any): SpotSolutionModel {
  const gametype = String(raw.gametype ?? 'Cash6mGeneral_6mNL25R25')
  const depth = String(raw.depth ?? '30')
  const preflopActions = String(raw.preflopActions ?? '')
  const board = String(raw.board ?? '')
  const sampleEvidence = raw.solverSource === 'sampled_mccfr' ? normalizeSampleEvidence(raw.sampleEvidence) : undefined
  const boardCards = cards(parseBoardCards(board).map(({ code }) => code).join('')).filter((card) => card !== undefined)
  const combos = Array.isArray(raw.combos) ? raw.combos as ComboItem[] : []
  const holdemPostflop = boardCards.length >= 3 && !raw.ploBuckets && !/^PLO/i.test(gametype)
  const prog = simulateHandProgression({
    gametype,
    depth,
    preflopActions,
    flopActions: String(raw.flopActions ?? ''),
    turnActions: String(raw.turnActions ?? ''),
    riverActions: String(raw.riverActions ?? ''),
    board,
  })
  return {
    spotKey: String(raw.spotKey ?? ''),
    gametype,
    depth,
    street: (raw.street ?? 'flop') as SpotSolutionModel['street'],
    board,
    preflopActions,
    flopActions: prog.flop.normalized,
    turnActions: prog.turn.normalized,
    riverActions: prog.river.normalized,
    historySpot: Number(raw.historySpot ?? 0),
    actorPos: String(raw.actorPos ?? 'BB'),
    villainPos: String(raw.villainPos ?? 'CO'),
    potType: String(raw.potType ?? 'SRP'),
    potBb: Number(raw.potBb ?? 5.5),
    stackBb: Number(raw.stackBb ?? 30),
    exactPrecomputed: Boolean(raw.exactPrecomputed),
    gtoLibrarySource: sampleEvidence ? 'sampled_mccfr' :
      raw.solverSource === 'native_cfr' || raw.solverSource === 'baseline_fallback' ? raw.solverSource : 'unspecified',
    libraryReachSource: raw.reachSource === 'reported' || raw.reachSource === 'inferred' ? raw.reachSource : undefined,
    sampleEvidence,
    solvedInBrowser: Boolean(raw.solvedInBrowser),
    actions: Array.isArray(raw.actions) ? raw.actions : [],
    heroRangeCount: Number(raw.heroRangeCount ?? 0),
    villainRangeCount: Number(raw.villainRangeCount ?? 0),
    avgEv: Number(raw.avgEv ?? 0),
    avgEq: Number(raw.avgEq ?? 0.5),
    avgEqr: Number(raw.avgEqr ?? 1),
    matrix: raw.matrix ?? {},
    ...(raw.ploBuckets ? { ploBuckets: raw.ploBuckets } : {}),
    combos: holdemPostflop ? combos.map((combo) => {
      const holeCards = parseBoardCards(combo.combo)
      if (holeCards.length !== 2) return combo
      const holes = cards(holeCards.map(({ code }) => code).join('')).filter((card) => card !== undefined)
      if (holes.some((card) => boardCards.includes(card))) return combo
      const { made, draw } = classifyPostflopCombo(holes, boardCards)
      return {
        ...combo,
        handCategory: made === '顺子' ? made : combo.handCategory || made,
        drawCategory: draw.includes('顺') ? draw : combo.drawCategory || draw,
      }
    }) : combos,
    breakdown: Array.isArray(raw.breakdown) ? raw.breakdown : [],
    blockers: Array.isArray(raw.blockers) ? raw.blockers : [],
  }
}

export function normalizeBrowserSolve(
  res: BrowserSolveResult,
  meta: {
    gametype: string
    depth: string
    preflopActions: string
    flopActions: string
    turnActions: string
    riverActions: string
    historySpot: number
    potType?: string
    playersCount?: number
  },
): SpotSolutionModel {
  const heroRangeCount = Math.round(
    Object.values(res.matrix).reduce((sum, c) => sum + (c.combos || 0), 0),
  )
  const prog = simulateHandProgression({
    gametype: meta.gametype,
    depth: meta.depth,
    playersCount: meta.playersCount,
    preflopActions: meta.preflopActions,
    flopActions: meta.flopActions,
    turnActions: meta.turnActions,
    riverActions: meta.riverActions,
    board: res.board,
    fallbackPotBb: res.potBb,
    fallbackStackBb: res.stackBb,
  })
  return {
    spotKey: res.spotKey,
    gametype: meta.gametype,
    depth: meta.depth,
    street: res.street,
    board: res.board,
    preflopActions: meta.preflopActions,
    flopActions: prog.flop.normalized,
    turnActions: prog.turn.normalized,
    riverActions: prog.river.normalized,
    historySpot: meta.historySpot,
    actorPos: res.actorPos,
    villainPos: res.villainPos,
    potType: meta.potType ?? 'Custom CFR',
    potBb: res.potBb,
    stackBb: res.stackBb,
    exactPrecomputed: false,
    solvedInBrowser: true,
    solverBackend: res.solverBackend,
    solverEngine: res.solverEngine,
    exploitabilityBb100: res.exploitabilityBb100,
    browserConvergence: res.convergence,
    rangeCoverage: res.rangeCoverage,
    handCoverage: res.handCoverage,
    elapsedMs: res.elapsedMs,
    iterations: res.iterations,
    actions: res.actions,
    heroRangeCount: res.heroRangeCount || heroRangeCount,
    villainRangeCount: res.villainRangeCount || heroRangeCount,
    avgEv: res.avgEv,
    avgEq: res.avgEq,
    avgEqr: res.avgEqr,
    matrix: res.matrix,
    ...(res.ploBuckets ? { ploBuckets: res.ploBuckets } : {}),
    combos: res.combos,
    breakdown: res.breakdown,
    blockers: res.blockers,
  }
}

function formatPlayedAction(code: string, commitmentBb: number): string {
  if (code === 'F') return 'Fold'
  if (code === 'C') return 'Call'
  if (code === 'X') return 'Check'
  if (code.startsWith('RAI') || code === 'AI') return 'Allin'
  if (code.startsWith('R')) return `Raise ${code.slice(1)}`
  if (code.startsWith('B')) return `Bet ${commitmentBb} bb`
  return code
}

export function buildActionRailNodes(
  spot: SpotSolutionModel,
  playersCount = inferPlayersCountFromGametype(spot.gametype),
): {
  preflopSteps: RailStep[]
  flopSteps: RailStep[]
  turnSteps: RailStep[]
  riverSteps: RailStep[]
  flopPotBb: number
  turnPotBb: number
  riverPotBb: number
} {
  const depthVal = Number(spot.depth) || 100
  const boardCards = parseBoardCards(spot.board)
  const prog = simulateHandProgression({
    gametype: spot.gametype,
    depth: depthVal,
    playersCount,
    preflopActions: spot.preflopActions,
    flopActions: spot.flopActions,
    turnActions: spot.turnActions,
    riverActions: spot.riverActions,
    board: spot.board,
    fallbackPotBb: spot.potBb,
    fallbackStackBb: spot.stackBb,
  })
  const pf = prog.preflop
  const tokens = pf.tokens
  const preflopSteps: RailStep[] = []
  const hasActionFrequencies = spot.heroRangeCount > 0 && !spot.preflopActionPreview

  if (tokens.length === 0 && spot.street === 'preflop') {
    const rootPos = spot.actorPos || pf.actorPos || pf.seats[0] || 'UTG'
    const rootStack = Number((pf.remainingBySeat[rootPos] ?? depthVal).toFixed(1))
    preflopSteps.push({
      id: 'pf-0',
      street: 'preflop',
      pos: rootPos,
      seat: rootPos,
      stackBb: rootStack,
      potBb: spot.potBb || pf.potBb || 1.5,
      active: true,
      preflopActions: '',
      flopActions: '',
      turnActions: '',
      riverActions: '',
      historySpot: 0,
      options: spot.actions.map((a) => ({
        code: a.code,
        label: a.label,
        kind: a.kind,
        freq: hasActionFrequencies ? a.totalFreq : undefined,
        picked: false,
        nextActions: a.code,
        nextHistorySpot: 1,
      })),
    })
  } else {
    for (const s of pf.steps) {
      const isCurrentPreflop = spot.street === 'preflop' && s.index === tokens.length - 1 && spot.historySpot === s.index
      preflopSteps.push({
        id: `pf-${s.index}`,
        street: 'preflop',
        pos: s.pos,
        seat: s.pos,
        stackBb: s.stackBeforeBb,
        potBb: s.potBb,
        active: isCurrentPreflop,
        preflopActions: s.prefix,
        flopActions: '',
        turnActions: '',
        riverActions: '',
        historySpot: s.index,
        options: [
          {
            code: s.code,
            label: formatPlayedAction(s.code, s.committedAfter),
            kind: s.kind,
            picked: true,
            nextActions: tokens.slice(0, s.index + 1).join('-'),
            nextHistorySpot: s.index + 1,
          },
        ],
      })
    }
    if (spot.street === 'preflop' && tokens.length > 0 && !pf.closed) {
      const openPos = spot.actorPos || pf.actorPos || pf.seats[0]!
      const openStack = Number((pf.remainingBySeat[openPos] ?? depthVal).toFixed(1))
      preflopSteps.push({
        id: `pf-${tokens.length}`,
        street: 'preflop',
        pos: openPos,
        seat: openPos,
        stackBb: openStack,
        potBb: spot.potBb || pf.potBb,
        active: true,
        preflopActions: pf.normalized,
        flopActions: '',
        turnActions: '',
        riverActions: '',
        historySpot: tokens.length,
        options: spot.actions.map((a) => ({
          code: a.code,
          label: a.label,
          kind: a.kind,
          freq: hasActionFrequencies ? a.totalFreq : undefined,
          picked: false,
          nextActions: `${pf.normalized}-${a.code}`,
          nextHistorySpot: tokens.length + 1,
        })),
      })
    }
  }

  const flopSteps: RailStep[] = []
  const turnSteps: RailStep[] = []
  const riverSteps: RailStep[] = []

  // When a 2-player spot specifies explicit non-generic seats on an incomplete preflop (e.g. Custom/mock), honor them
  const resolveTwoWayOverrideSeats = (baseSeats: string[]): string[] => {
    if (pf.readyForFlop && baseSeats.length >= 2) return baseSeats
    const a = spot.actorPos
    const v = spot.villainPos
    if (
      a &&
      v &&
      a !== 'OOP' &&
      a !== 'IP' &&
      v !== 'OOP' &&
      v !== 'IP' &&
      a !== v
    ) {
      return orderPostflopPositions([a, v])
    }
    return baseSeats
  }

  const buildStreetRail = (
    streetName: 'flop' | 'turn' | 'river',
    sim: PostflopStreetSimulation,
    targetList: RailStep[],
    streetBaseOffset: number,
  ) => {
    const isCurrentStreet = spot.street === streetName
    const streetSeats = resolveTwoWayOverrideSeats(sim.seats)
    const reSim =
      streetSeats !== sim.seats
        ? simulatePostflopStreet(
            streetName === 'flop' ? spot.flopActions : streetName === 'turn' ? spot.turnActions : spot.riverActions,
            streetSeats,
            sim.startPotBb,
            pf.readyForFlop ? undefined : Object.fromEntries(streetSeats.map((s) => [s, spot.stackBb])),
          )
        : sim
    const acts = reSim.tokens

    const resolveActiveStepLabel = (): { label: string; seat: string } => {
      const activeList = reSim.activePositions
      if (pf.readyForFlop && reSim.actorPos) {
        return { label: formatPostflopSeatLabel(reSim.actorPos), seat: reSim.actorPos }
      }
      if (spot.actorPos === 'OOP') {
        const s = activeList[0] ?? 'OOP'
        return { label: formatPostflopSeatLabel(s), seat: s }
      }
      if (spot.actorPos === 'IP') {
        const s = activeList[activeList.length - 1] ?? 'IP'
        return { label: formatPostflopSeatLabel(s), seat: s }
      }
      const fallbackSeat = reSim.actorPos || spot.actorPos || activeList[0] || 'OOP'
      return { label: formatPostflopSeatLabel(fallbackSeat), seat: fallbackSeat }
    }

    if (acts.length === 0) {
      if (!isCurrentStreet) return
      const { label, seat } = resolveActiveStepLabel()
      const stepStack = pf.readyForFlop
        ? Number((reSim.remainingBySeat[seat] ?? spot.stackBb).toFixed(1))
        : spot.stackBb
      targetList.push({
        id: `${streetName}-0`,
        street: streetName,
        pos: label,
        seat,
        stackBb: stepStack,
        potBb: pf.readyForFlop ? reSim.potBb : spot.potBb,
        active: true,
        preflopActions: spot.preflopActions,
        flopActions: streetName === 'flop' ? '' : prog.flop.normalized,
        turnActions: streetName === 'turn' ? '' : prog.turn.normalized,
        riverActions: streetName === 'river' ? '' : prog.river.normalized,
        historySpot: streetBaseOffset,
        options: spot.actions.map((a) => ({
          code: a.code,
          label: a.label,
          kind: a.kind,
          freq: hasActionFrequencies ? a.totalFreq : undefined,
          picked: false,
          nextActions: a.code,
          nextHistorySpot: streetBaseOffset + 1,
        })),
      })
      return
    }

    for (let i = 0; i < reSim.steps.length; i++) {
      const st = reSim.steps[i]!
      targetList.push({
        id: `${streetName}-${i}`,
        street: streetName,
        pos: st.roleLabel,
        seat: st.pos,
        stackBb: pf.readyForFlop ? st.stackBeforeBb : spot.stackBb,
        potBb: pf.readyForFlop ? st.potBeforeBb : spot.potBb,
        active: false,
        preflopActions: spot.preflopActions,
        flopActions: streetName === 'flop' ? st.prefix : prog.flop.normalized,
        turnActions: streetName === 'turn' ? st.prefix : prog.turn.normalized,
        riverActions: streetName === 'river' ? st.prefix : prog.river.normalized,
        historySpot: streetBaseOffset + i,
        options: [
          {
            code: st.code,
            label: formatPlayedAction(st.code, st.committedAfterBb),
            kind: st.kind,
            picked: true,
            nextActions: st.prefix,
            nextHistorySpot: streetBaseOffset + i,
          },
        ],
      })
    }

    if (isCurrentStreet && !reSim.closed) {
      const { label, seat } = resolveActiveStepLabel()
      const stepStack = pf.readyForFlop
        ? Number((reSim.remainingBySeat[seat] ?? spot.stackBb).toFixed(1))
        : spot.stackBb
      targetList.push({
        id: `${streetName}-${acts.length}`,
        street: streetName,
        pos: label,
        seat,
        stackBb: stepStack,
        potBb: pf.readyForFlop ? reSim.potBb : spot.potBb,
        active: true,
        preflopActions: spot.preflopActions,
        flopActions: streetName === 'flop' ? reSim.normalized : prog.flop.normalized,
        turnActions: streetName === 'turn' ? reSim.normalized : prog.turn.normalized,
        riverActions: streetName === 'river' ? reSim.normalized : prog.river.normalized,
        historySpot: streetBaseOffset + acts.length,
        options: spot.actions.map((a) => ({
          code: a.code,
          label: a.label,
          kind: a.kind,
          freq: hasActionFrequencies ? a.totalFreq : undefined,
          picked: false,
          nextActions: `${reSim.normalized}-${a.code}`,
          nextHistorySpot: streetBaseOffset + acts.length + 1,
        })),
      })
    }
  }

  if (boardCards.length >= 3) {
    buildStreetRail('flop', prog.flop, flopSteps, 0)
  }
  if (boardCards.length >= 4 && prog.flop.reason !== 'fold') {
    buildStreetRail('turn', prog.turn, turnSteps, prog.flop.tokens.length)
  }
  if (boardCards.length >= 5 && prog.flop.reason !== 'fold' && prog.turn.reason !== 'fold') {
    buildStreetRail('river', prog.river, riverSteps, prog.flop.tokens.length + prog.turn.tokens.length)
  }

  return {
    preflopSteps,
    flopSteps,
    turnSteps,
    riverSteps,
    flopPotBb: pf.readyForFlop ? prog.flop.startPotBb : spot.potBb,
    turnPotBb: pf.readyForFlop ? prog.turn.startPotBb : spot.potBb,
    riverPotBb: pf.readyForFlop ? prog.river.startPotBb : spot.potBb,
  }
}

export function filterGameModes(
  modes: readonly GtoGameMode[],
  filters: GmfFilters,
  search: string,
  starredIds: ReadonlySet<string>,
  onlyStarred: boolean,
  displayName?: (mode: GtoGameMode) => string,
): GtoGameMode[] {
  const q = search.trim().toLowerCase()
  return modes.filter((m) => {
    if (onlyStarred && !starredIds.has(m.id)) return false
    if (filters.format !== 'all' && m.format !== filters.format) return false
    if (filters.gameType !== 'all' && m.gameType !== filters.gameType) return false
    if (filters.players !== 'all' && m.players !== filters.players) return false
    if (filters.postflop === 'SingleSize' && m.treeStyle !== 'SingleSize') return false
    if (filters.postflop === 'MultiSize' && m.treeStyle === 'SingleSize') return false
    if (filters.stackBb !== 'all' && m.stackBb !== filters.stackBb) return false
    if (filters.preflopStyle !== 'all' && m.treeStyle !== filters.preflopStyle) return false
    if (filters.stakes !== 'all' && m.stakes !== filters.stakes) return false
    if (filters.openSize !== 'all' && m.openSize !== filters.openSize) return false
    if (filters.cashDrop !== 'all' && m.cashDrop !== filters.cashDrop) return false
    if (q) {
      const hay = `${m.id} ${m.name} ${displayName?.(m) ?? ''} ${m.format} ${m.stakes} ${m.treeStyle} ${m.stackBb}bb`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
}
