import type { ComboItem } from '../../../../data/public/gto-library-types.ts'
import { normalizeSampleEvidence } from '../../../../data/public/gto-sample-evidence.ts'
import {
  type HandProgressionState,
  simulateHandProgression,
  parseBoardCards,
} from '../../../../data/public/hand-progression.ts'
import { cards } from '../../../../data/public/poker.js'
import { classifyPostflopCombo } from '../../../../data/public/postflop-hand-category.ts'
import type { BrowserSolveResult } from '../../../../data/public/solver-client.ts'
import { type SpotSolutionModel, createEmptyHoldemMatrix } from '../../../../data/public/spot-solution.ts'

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
