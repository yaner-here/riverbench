import type { GtoSpotPayload, GtoSpotQuery } from '../storage/interfaces.ts'
import { solveCustomSpotInBrowser } from './browser-cfr.ts'
import { normalizeSampleEvidence } from './gto-sample-evidence.ts'
import {
  analyzePreflopActions,
  derivePostflopRangesFromPreflop,
  holdemActorRole,
  inferPlayersCountFromGametype,
  type PreflopActionAnalysis,
} from './hand-progression.ts'
import { grid } from './poker.js'
import type { BrowserSolveRequest, BrowserSolveResult } from './solver-client.ts'
import type { MatrixCell, SpotAction, SpotSolutionModel } from './spot-solution.ts'

function preflopSpotKey(gametype: string, depth: string, actions: string, historySpot: number) {
  return `${gametype}|${depth}|${actions}|${historySpot}|`
}

interface PreflopFallbackParams {
  gametype: string
  depth: string
  preflopActions: string
  historySpot: number
  playersCount?: number
  solve?: boolean
  multiwayApproximation?: boolean
}

export function computePreflopFallbackSpot(params: PreflopFallbackParams): SpotSolutionModel

export function computePreflopFallbackSpot(
  params: PreflopFallbackParams,
  solve: (request: BrowserSolveRequest) => Promise<BrowserSolveResult>,
): SpotSolutionModel | Promise<SpotSolutionModel>

export function computePreflopFallbackSpot(
  params: PreflopFallbackParams,
  solve?: (request: BrowserSolveRequest) => Promise<BrowserSolveResult>,
): SpotSolutionModel | Promise<SpotSolutionModel> {
  const depthVal = Math.max(1, Number(params.depth) || 100)
  const playersCount = params.playersCount ?? inferPlayersCountFromGametype(params.gametype)
  const pf = analyzePreflopActions(params.preflopActions, playersCount, depthVal, params.gametype)
  const spotKey = preflopSpotKey(params.gametype, params.depth, pf.normalized, params.historySpot)
  const actorPos = pf.actorPos ?? pf.winnerPos ?? pf.lastAggressorPos ?? pf.seats[0]!
  const villainPos = pf.villainPos
  const committedActor = pf.committed[actorPos] ?? 0
  const actorRemainingBeforeBb = Math.max(0, Number((depthVal - committedActor).toFixed(1)))
  const toCall = Math.max(0, Number((pf.highestBet - committedActor).toFixed(2)))
  const isBbOption = actorPos === 'BB' && toCall <= 0.01 && pf.raisesCount === 0
  const isPlo = /^PLO/i.test(params.gametype)
  const isNoColdCall = /Simple|NoLimp/i.test(params.gametype)
  const limpersCount = pf.steps.filter((s) => s.kind === 'call').length
  const hasLimpers = limpersCount > 0

  const defaultOpenAmt = /Straddle/i.test(params.gametype)
    ? 4
    : /9m/i.test(params.gametype)
      ? 2.25
      : /8m|Mtt/i.test(params.gametype)
        ? 2.1
        : /Spins|HuSng/i.test(params.gametype)
          ? 2
          : actorPos === 'SB'
            ? 3
            : 2.5

  const rawActions: SpotAction[] = []
  if (!pf.closed) {
    if (pf.raisesCount === 0) {
      if (isBbOption) {
        rawActions.push({ code: 'X', label: 'Check', sizeBb: null, kind: 'check', totalFreq: 0, combosCount: 0 })
        const isoAmt = Math.min(depthVal, Number((3 + limpersCount * 0.5).toFixed(1)))
        if (isoAmt < depthVal) {
          rawActions.push({
            code: `R${isoAmt}`,
            label: `Iso ${isoAmt}`,
            sizeBb: isoAmt,
            kind: 'raise',
            totalFreq: 0,
            combosCount: 0,
          })
        }
        if (!isPlo) {
          rawActions.push({
            code: 'RAI',
            label: `Allin ${depthVal}`,
            sizeBb: depthVal,
            kind: 'allin',
            totalFreq: 0,
            combosCount: 0,
          })
        }
      } else {
        rawActions.push({ code: 'F', label: 'Fold', sizeBb: null, kind: 'fold', totalFreq: 0, combosCount: 0 })
        const allowLimp =
          !isNoColdCall && (hasLimpers || actorPos === 'SB' || playersCount === 2 || isPlo || /General|Ante/i.test(params.gametype))
        if (allowLimp && toCall > 0) {
          rawActions.push({
            code: 'C',
            label: 'Call',
            sizeBb: toCall,
            kind: 'call',
            totalFreq: 0,
            combosCount: 0,
          })
        }
        const openOrIsoAmt = Math.min(
          depthVal,
          hasLimpers ? Number((2.5 + limpersCount * 1.0).toFixed(1)) : defaultOpenAmt,
        )
        if (openOrIsoAmt < depthVal) {
          rawActions.push({
            code: `R${openOrIsoAmt}`,
            label: hasLimpers ? `Iso ${openOrIsoAmt}` : `Raise ${openOrIsoAmt}`,
            sizeBb: openOrIsoAmt,
            kind: 'raise',
            totalFreq: 0,
            combosCount: 0,
          })
        }
        if (!isPlo) {
          rawActions.push({
            code: 'RAI',
            label: `Allin ${depthVal}`,
            sizeBb: depthVal,
            kind: 'allin',
            totalFreq: 0,
            combosCount: 0,
          })
        }
      }
    } else {
      rawActions.push({ code: 'F', label: 'Fold', sizeBb: null, kind: 'fold', totalFreq: 0, combosCount: 0 })
      const allowColdCall = !isNoColdCall || actorPos === 'BB' || pf.raisesCount >= 2
      if (allowColdCall) {
        rawActions.push({ code: 'C', label: 'Call', sizeBb: toCall, kind: 'call', totalFreq: 0, combosCount: 0 })
      }
      if (pf.highestBet < depthVal * 0.85) {
        const coldCallersCount =
          pf.raisesCount === 1
            ? pf.steps.slice(pf.steps.findIndex((s) => s.kind === 'raise') + 1).filter((s) => s.kind === 'call').length
            : 0
        const mult =
          pf.raisesCount === 1
            ? (actorPos === 'SB' || actorPos === 'BB' ? 4 : 3) + coldCallersCount
            : 2.5
        const nextRaise = Number((pf.highestBet * mult).toFixed(1))
        if (nextRaise > pf.highestBet && nextRaise < depthVal * 0.85) {
          rawActions.push({
            code: `R${nextRaise}`,
            label: `Raise ${nextRaise}`,
            sizeBb: nextRaise,
            kind: 'raise',
            totalFreq: 0,
            combosCount: 0,
          })
        }
      }
      if (!isPlo && pf.highestBet < depthVal) {
        rawActions.push({
          code: 'RAI',
          label: `Allin ${depthVal}`,
          sizeBb: depthVal,
          kind: 'allin',
          totalFreq: 0,
          combosCount: 0,
        })
      }
    }
  }

  const basePotType =
    pf.raisesCount === 0
      ? pf.steps.some((s) => s.kind === 'call')
        ? 'Limped'
        : 'Unopened'
      : pf.raisesCount === 1
        ? 'SRP'
        : pf.raisesCount === 2
          ? '3bet'
          : '4bet+'
  const resolvedPotType =
    pf.activePositions.length >= 3 ? `${pf.activePositions.length}人底池 · ${basePotType}` : basePotType

  // Positions with all their chips committed still contest the pot.
  if (pf.closed || rawActions.length === 0 || params.solve === false ||
    (!params.multiwayApproximation && pf.activePositions.length !== 2)) {
    const emptyMatrix: Record<string, MatrixCell> = {}
    for (const hc of grid) {
      emptyMatrix[hc] = {
        hand: hc,
        combos: 0,
        reach: 0,
        ev: 0,
        eq: 0,
        eqr: 0,
        probs: {},
        actionEvs: {},
      }
    }
    return {
      spotKey,
      gametype: params.gametype,
      depth: params.depth,
      street: 'preflop',
      preflopActionPreview: !pf.closed,
      board: '',
      preflopActions: pf.normalized,
      flopActions: '',
      turnActions: '',
      riverActions: '',
      historySpot: params.historySpot,
      actorPos,
      villainPos,
      potType: resolvedPotType,
      potBb: pf.potBb,
      stackBb: actorRemainingBeforeBb || depthVal,
      exactPrecomputed: false,
      solvedInBrowser: false,
      actions: rawActions,
      heroRangeCount: 0,
      villainRangeCount: 0,
      avgEv: 0,
      avgEq: 0.5,
      avgEqr: 0,
      matrix: emptyMatrix,
      combos: [],
      breakdown: [],
      blockers: [],
    }
  }

  // The fast solver uses a two-player tree, with independent-opponent scaling for multiway pots.
  const firstRaiseIndex = pf.steps.findIndex((step) => step.kind === 'raise' || step.kind === 'allin')
  // A limp before the first raise leaves premium hands eligible at the next decision.
  const heroActedInRaisedPot =
    firstRaiseIndex >= 0 && pf.steps.some((step) => step.pos === actorPos && step.index >= firstRaiseIndex)
  const derived = derivePostflopRangesFromPreflop(pf, actorPos, villainPos)
  const cfrActor = holdemActorRole(actorPos, villainPos)
  const heroRangeStr = heroActedInRaisedPot
    ? cfrActor === 'OOP'
      ? derived.oopRange
      : derived.ipRange
    : '*'
  const villainRangeStr =
    pf.raisesCount === 0
      ? '*'
      : cfrActor === 'OOP'
        ? derived.ipRange
        : derived.oopRange

  const request: BrowserSolveRequest = {
    board: '',
    pot: Math.max(0.5, Number((pf.potBb - toCall).toFixed(2))),
    stack: depthVal,
    oopRange: cfrActor === 'OOP' ? heroRangeStr : villainRangeStr,
    ipRange: cfrActor === 'IP' ? heroRangeStr : villainRangeStr,
    actor: cfrActor,
    actorPos,
    villainPos,
    numOpponents: pf.activePositions.length - 1,
    facingBetBb: isBbOption ? 0 : toCall,
    displayPotBb: pf.potBb,
    displayStackBb: actorRemainingBeforeBb || depthVal,
    customActions: rawActions,
    sizeUnit: 'bb',
    iterations: 240,
    // Preflop estimates all five board cards, so use the fast solver's full runout budget.
    runoutsSample: 64,
  }

  const toSpot = (cfrRes: BrowserSolveResult): SpotSolutionModel => ({
    spotKey,
    gametype: params.gametype,
    depth: params.depth,
    street: 'preflop',
    board: '',
    preflopActions: pf.normalized,
    flopActions: '',
    turnActions: '',
    riverActions: '',
    historySpot: params.historySpot,
    actorPos,
    villainPos,
    potType: resolvedPotType,
    potBb: pf.potBb,
    stackBb: actorRemainingBeforeBb || depthVal,
    exactPrecomputed: false,
    solvedInBrowser: true,
    solverBackend: cfrRes.solverBackend,
    browserSolveRequest: request,
    exploitabilityBb100: cfrRes.exploitabilityBb100,
    elapsedMs: cfrRes.elapsedMs,
    iterations: cfrRes.iterations,
    actions: cfrRes.actions,
    heroRangeCount: cfrRes.heroRangeCount,
    villainRangeCount: cfrRes.villainRangeCount,
    avgEv: cfrRes.avgEv,
    avgEq: cfrRes.avgEq,
    avgEqr: cfrRes.avgEqr,
    matrix: cfrRes.matrix,
    combos: cfrRes.combos,
    breakdown: cfrRes.breakdown,
    blockers: cfrRes.blockers,
  })

  return solve ? solve(request).then(toSpot) : toSpot(solveCustomSpotInBrowser(request))
}

export function matchesSampledPreflopSpot(
  spot: GtoSpotPayload,
  query: GtoSpotQuery,
  replay: PreflopActionAnalysis,
): boolean {
  if (
    spot.solverSource !== 'sampled_mccfr' ||
    spot.spotKey !== preflopSpotKey(query.gametype, query.depth, query.preflopActions, query.historySpot ?? 0) ||
    (query.board ?? '') !== '' ||
    (query.flopActions ?? '') !== '' ||
    (query.turnActions ?? '') !== '' ||
    (query.riverActions ?? '') !== '' ||
    replay.closed ||
    spot.street !== 'preflop' ||
    spot.board !== '' ||
    spot.flopActions !== '' ||
    spot.turnActions !== '' ||
    spot.riverActions !== '' ||
    spot.gametype !== query.gametype ||
    spot.depth !== query.depth ||
    spot.historySpot !== (query.historySpot ?? 0) ||
    spot.preflopActions !== query.preflopActions ||
    spot.preflopActions !== replay.normalized ||
    spot.actorPos !== replay.actorPos ||
    !Array.isArray(spot.actions) || !spot.actions.length ||
    !(spot.heroRangeCount > 0) || !Object.keys(spot.matrix ?? {}).length
  ) return false

  const evidence = normalizeSampleEvidence(spot.sampleEvidence)
  return !!evidence && evidence.livePositions.length === replay.activePositions.length &&
    replay.activePositions.every((position) => evidence.livePositions.includes(position))
}
