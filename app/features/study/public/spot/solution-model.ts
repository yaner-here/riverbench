import {
  type HandProgressionState,
  simulateHandProgression,
} from '../../../../data/public/hand-progression.ts'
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
    solverCursor: undefined, solverProvenance: undefined,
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

export { normalizeSpotSolution, normalizeBrowserSolve } from '../../../../data/public/normalize-solution.ts'
