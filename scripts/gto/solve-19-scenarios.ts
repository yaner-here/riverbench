import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { convertNativeSolveToSpotPayload, type NativeActionMapping } from './convert-native-output.ts'
import {
  generateRepresentativeHands,
  projectMultiStreetRanges,
  type MultiStreetStep,
} from './posterior.ts'
import { CANONICAL_85_FLOPS } from '../baseline-gto-generator.ts'
import {
  PROFILE_SPECS_LIST,
  createInitialForcedSeats,
  emitProfileGtoModel,
  emitProfileReplayTrace,
  type ProfileSpec,
  type ReplayTraceStepSpec,
  type SizeSpec,
  type StreetTreeSpec,
} from '../../app/data/gto/profile-specs.ts'

const RANKS_ASC = '23456789TJQKA'
const SUITS_ASC = 'cdhs'
const RANKS_DESC = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'] as const

const CORE_FLOPS: ReadonlyArray<{
  flop: [string, string, string]
  subsetIndex: number
  turnCard?: string
  turnFlopLine?: 'check_check' | 'cbet_call'
  riverCard?: string
}> = [
  { flop: ['As', 'Kd', '7c'], subsetIndex: 0, turnCard: '4h', turnFlopLine: 'cbet_call', riverCard: '2s' },
  { flop: ['Ts', '7h', '3s'], subsetIndex: 9, turnCard: 'Jc', turnFlopLine: 'cbet_call', riverCard: '5d' },
  { flop: ['Kh', '9s', '4h'], subsetIndex: 4, turnCard: '2d', turnFlopLine: 'check_check', riverCard: 'Ah' },
  { flop: ['Qs', 'Js', '2s'], subsetIndex: 5 },
  { flop: ['Jh', 'Jd', '3c'], subsetIndex: 8 },
  { flop: ['6h', '5d', '4c'], subsetIndex: 15 },
]

const r1 = (x: number) => Math.round(x * 10) / 10
const r2 = (x: number) => Math.round(x * 100) / 100
const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex')

function cardToNativeCode(card: string): number {
  return RANKS_ASC.indexOf(card[0]!) * 4 + SUITS_ASC.indexOf(card[1]!)
}

function classifyFlopTexture(flopCards: readonly [string, string, string]) {
  const suits = flopCards.map((c) => c[1]!)
  const suitSet = new Set(suits)
  const suitClass: 'rainbow' | 'flush_draw' | 'monotone' =
    suitSet.size === 1 ? 'monotone' : suitSet.size === 2 ? 'flush_draw' : 'rainbow'

  const rankVals = flopCards.map((c) => RANKS_ASC.indexOf(c[0]!) + 2).sort((a, b) => b - a)
  const rankChars = rankVals.map((v) => RANKS_DESC[14 - v]!)
  const uniq = new Set(rankVals)
  const pairClass: 'unpaired' | 'paired' | 'trips' =
    uniq.size === 1 ? 'trips' : uniq.size === 2 ? 'paired' : 'unpaired'

  const maxSpan = rankVals[0]! - rankVals[2]!
  const step01 = rankVals[0]! - rankVals[1]!
  const step12 = rankVals[1]! - rankVals[2]!
  const isStraightable =
    (uniq.size >= 2 && maxSpan <= 4) ||
    (rankVals.includes(14) && rankVals.filter((r) => r <= 5).length >= 2)
  const connClass: 'connected' | 'oesd' | 'disconnected' =
    pairClass === 'trips'
      ? 'disconnected'
      : step01 <= 2 && step12 <= 2 && isStraightable
        ? 'connected'
        : isStraightable || step01 <= 3 || step12 <= 3
          ? 'oesd'
          : 'disconnected'

  return {
    suitClass,
    pairClass,
    connClass,
    highCard: rankChars[0]!,
    midCard: rankChars[1]!,
    lowCard: rankChars[2]!,
  }
}

function buildPreflopStreetSpec(spec: ProfileSpec, depthBb: number): StreetTreeSpec {
  if (spec.potLimit) {
    return {
      maxRaises: 3,
      raises: [{ kind: 'bb', bb: spec.openSizeBb }, { kind: 'pot', fraction: 1.0 }],
      oopRaises: [{ kind: 'bb', bb: 3.0 }, { kind: 'pot', fraction: 1.0 }],
      ipRaises: [{ kind: 'bb', bb: spec.openSizeBb }, { kind: 'pot', fraction: 1.0 }],
    }
  }
  if (spec.tableRule === 'straddle_ante') {
    return {
      maxRaises: 3,
      raises: [{ kind: 'bb', bb: 4.0 }, { kind: 'bb', bb: 13.0 }, { kind: 'allin' }],
      oopRaises: [{ kind: 'bb', bb: 4.0 }, { kind: 'bb', bb: 14.0 }, { kind: 'allin' }],
      ipRaises: [{ kind: 'bb', bb: 4.0 }, { kind: 'bb', bb: 12.0 }, { kind: 'allin' }],
    }
  }
  if (depthBb <= 25) {
    return {
      maxRaises: 3,
      raises: [{ kind: 'bb', bb: spec.openSizeBb }, { kind: 'bb', bb: 6.0 }, { kind: 'allin' }],
      oopRaises: [{ kind: 'bb', bb: 3.0 }, { kind: 'bb', bb: 6.5 }, { kind: 'allin' }],
      ipRaises: [{ kind: 'bb', bb: spec.openSizeBb }, { kind: 'bb', bb: 6.0 }, { kind: 'allin' }],
    }
  }
  if (depthBb <= 40) {
    return {
      maxRaises: 3,
      raises: [{ kind: 'bb', bb: spec.openSizeBb }, { kind: 'bb', bb: 7.0 }, { kind: 'allin' }],
      oopRaises: [{ kind: 'bb', bb: 3.0 }, { kind: 'bb', bb: 8.5 }, { kind: 'allin' }],
      ipRaises: [{ kind: 'bb', bb: spec.openSizeBb }, { kind: 'bb', bb: 7.0 }, { kind: 'allin' }],
    }
  }
  return {
    maxRaises: 3,
    raises: [{ kind: 'bb', bb: spec.openSizeBb }, { kind: 'bb', bb: 7.5 }, { kind: 'allin' }],
    oopRaises: [{ kind: 'bb', bb: 3.0 }, { kind: 'bb', bb: 10.5 }, { kind: 'allin' }],
    ipRaises: [{ kind: 'bb', bb: spec.openSizeBb }, { kind: 'bb', bb: 7.5 }, { kind: 'allin' }],
  }
}

function buildFlopTrunkOverrides(spec: ProfileSpec): Record<1 | 2 | 3, StreetTreeSpec> {
  if (spec.potLimit) {
    return {
      1: { ...spec.streets[1], maxRaises: 2 },
      2: { maxRaises: 0, oopBets: [], ipBets: [{ kind: 'pot', fraction: 0.75 }], raises: [] },
      3: { maxRaises: 0, bets: [], raises: [] },
    }
  }
  const ipTurnSizes: SizeSpec[] = [{ kind: 'pot', fraction: 0.75 }, { kind: 'allin' }]
  return {
    1: { ...spec.streets[1], maxRaises: 2 },
    2: { maxRaises: 0, oopBets: [], ipBets: ipTurnSizes, raises: [] },
    3: { maxRaises: 0, bets: [], raises: [] },
  }
}

function marginalPrizePerBbForSpec(spec: ProfileSpec, depthBb: number): number {
  if (spec.defaultUtility === 'chip_ev' || spec.defaultUtility === 'chip_ev_pko' || !spec.tournament) return 1
  const totalPool = spec.tournament.prizes.reduce((a, b) => a + b, 0)
  const totalBb = spec.seats.length * depthBb + spec.tournament.offTableStacksBb.reduce((a, b) => a + b, 0)
  return totalBb > 0 ? totalPool / totalBb : 1
}

function formatLegacyRaiseToken(targetChips: number, stackCapChips: number, chipsPerBb: number): string {
  if (targetChips === stackCapChips) return 'RAI'
  const bb = Number((targetChips / chipsPerBb).toFixed(2))
  return `R${bb}`
}

function formatPostflopBetToken(targetChips: number, potBeforeChips: number, stackCapChips: number): string {
  if (targetChips === stackCapChips) return 'RAI'
  const pct = Math.round((targetChips / potBeforeChips) * 100)
  return `B${pct}`
}

async function runSolver(bin: string, args: string[], label: string): Promise<{ stdout: string; elapsedMs: number }> {
  const t0 = performance.now()
  const proc = Bun.spawn([bin, ...args], { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  const elapsedMs = Math.round(performance.now() - t0)
  if (exitCode !== 0) {
    throw new Error(`${label} failed (exit ${exitCode}): ${stderr.trim()}`)
  }
  return { stdout, elapsedMs }
}

function pruneRangeHands(
  hands: ReadonlyArray<{ cards: string[]; weight: number }>,
  maxCombos: number,
  minRelWeight = 0.05,
): Array<{ cards: string[]; weight: number }> {
  if (hands.length === 0) return []
  const maxW = hands.reduce((m, h) => Math.max(m, h.weight), 0)
  const filtered = hands.filter((h) => h.weight >= maxW * minRelWeight)
  const base = filtered.length >= 16 ? filtered : [...hands]
  // Sort descending by weight, preserving deterministic tie-break on card text
  base.sort((a, b) => b.weight - a.weight || a.cards.join('').localeCompare(b.cards.join('')))
  if (base.length <= maxCombos) return base
  return base.slice(0, maxCombos)
}

interface ReplaySnapshot {
  actor_seat: number
  actor_pos: string
  current_bet: number
  last_full_raise: number
  initial_street_raises: number
  pot: number
  action_history: string
  actions: string[]
  seats: Array<{
    position: string
    stack: number
    committed: number
    street_committed: number
    dead_committed: number
    folded: boolean
    last_acted_bet: number | null
  }>
}

async function replayTraceSnapshot(
  bin: string,
  workDir: string,
  tag: string,
  startModelPath: string,
  spec: ProfileSpec,
  chipsPerBb: number,
  steps: ReplayTraceStepSpec[],
  stopStreet: 'preflop' | 'flop' | 'turn' | 'river',
  expectedActorPos = '*',
): Promise<{ snapshot: ReplaySnapshot; traceText: string }> {
  const traceText = emitProfileReplayTrace({
    profileId: spec.id,
    chipsPerBb,
    steps,
    stop: { street: stopStreet, expectedActorPos },
  })
  const tracePath = join(workDir, `${tag}.trace`)
  writeFileSync(tracePath, traceText)
  const { stdout } = await runSolver(bin, ['replay', startModelPath, tracePath], `replay:${spec.id}:${tag}`)
  return { snapshot: JSON.parse(stdout) as ReplaySnapshot, traceText }
}

async function solveSingleScenario(
  spec: ProfileSpec,
  bin: string,
  solverSha256: string,
  outRoot: string,
  workRoot: string,
  threadsPerJob: number,
  flopSelection?: string,
) {
  const profileOutDir = join(outRoot, spec.id)
  const summaryPath = join(profileOutDir, 'profile-summary.json')
  if (existsSync(summaryPath) && existsSync(join(profileOutDir, 'spots.jsonl'))) {
    const cached = JSON.parse(readFileSync(summaryPath, 'utf8'))
    console.log(`[SKIP/REUSE] ${spec.id} (${cached.counts.totalSpots} spots already solved)`)
    return cached
  }

  const tScenarioStart = performance.now()
  const depthBb = spec.defaultDepthBb
  const chipsPerBb = spec.defaultChipsPerBb
  const marginalPrizePerBb = marginalPrizePerBbForSpec(spec, depthBb)
  const scenarioWork = join(workRoot, spec.id)
  mkdirSync(scenarioWork, { recursive: true })
  mkdirSync(join(profileOutDir, 'raw-native'), { recursive: true })

  const preflopTree = buildPreflopStreetSpec(spec, depthBb)
  const flopTrunk = buildFlopTrunkOverrides(spec)

  // Start model for multi-street public replay verification (full profile postflop trees)
  const replayStartModelText = emitProfileGtoModel({
    profileId: spec.id,
    depthBb,
    chipsPerBb,
    iterations: 10,
    threads: 1,
    streetOverrides: { 0: preflopTree },
  })
  const replayStartModelPath = join(scenarioWork, 'replay-start.gto')
  writeFileSync(replayStartModelPath, replayStartModelText)

  // ==================== 1. PREFLOP MULTI-PLAYER MCCFR SOLVE ====================
  const preBuckets = spec.potLimit ? 64 : 48
  const preIterations = spec.seats.length <= 3 ? 25000 : 30000
  const preEvalIterations = 6000
  const preflopModelText = emitProfileGtoModel({
    profileId: spec.id,
    depthBb,
    chipsPerBb,
    iterations: preIterations,
    threads: threadsPerJob,
    maxNodes: 2_500_000,
    maxWork: 250_000_000_000,
    algorithm: 'cfr_plus',
    streetOverrides: {
      0: preflopTree,
      1: {
        maxRaises: 0,
        oopBets: [],
        ipBets: spec.potLimit ? [{ kind: 'pot', fraction: 0.75 }] : [{ kind: 'pot', fraction: 0.75 }, { kind: 'allin' }],
        raises: [],
      },
      2: { maxRaises: 0, bets: [], raises: [] },
      3: { maxRaises: 0, bets: [], raises: [] },
    },
  })
  const preModelPath = join(scenarioWork, 'preflop.gto')
  writeFileSync(preModelPath, preflopModelText)
  writeFileSync(join(profileOutDir, 'raw-native', 'preflop.gto'), preflopModelText)

  const preRun = await runSolver(
    bin,
    [
      'sample',
      preModelPath,
      '20261127',
      '--uniform-private',
      '--buckets',
      String(preBuckets),
      '--cfr+',
      '--initial-street-only',
      '--threads',
      String(threadsPerJob),
      '--eval',
      String(preEvalIterations),
    ],
    `preflop:${spec.id}`,
  )
  const preNative = JSON.parse(preRun.stdout) as Record<string, any>

  // Build canonical SRP preflop step trace (folds to BTN -> BTN Open -> SB Fold -> BB Call [-> Straddle Fold])
  const n = spec.seats.length
  const btnIdx = spec.buttonIndex
  const bbIdx = spec.bigBlindIndex
  const openChips = Math.round(spec.openSizeBb * chipsPerBb)
  const openNative = `raise:${openChips}`

  const preflopSrpSteps: Array<{ seatIdx: number; seatPos: string; nativeAction: string; legacyToken: string }> = []
  const preflopSpotsToExtract: Array<{
    prefixSteps: typeof preflopSrpSteps
    potType: string
    villainPos: string
  }> = []

  // Walk clockwise from firstPreflopIndex to btnIdx (folding early seats, recording RFI spot at each seat!)
  let cursor = spec.firstPreflopIndex
  while (cursor !== btnIdx) {
    preflopSpotsToExtract.push({
      prefixSteps: [...preflopSrpSteps],
      potType: 'RFI',
      villainPos: 'BB',
    })
    preflopSrpSteps.push({
      seatIdx: cursor,
      seatPos: spec.seats[cursor]!,
      nativeAction: 'fold',
      legacyToken: 'F',
    })
    cursor = (cursor + 1) % n
  }

  // Record BTN RFI spot
  preflopSpotsToExtract.push({
    prefixSteps: [...preflopSrpSteps],
    potType: 'RFI',
    villainPos: 'BB',
  })
  const btnCapChips = createInitialForcedSeats(spec, depthBb, chipsPerBb).seats[btnIdx]!
  const btnTotalCap = btnCapChips.stack + btnCapChips.streetCommitted
  preflopSrpSteps.push({
    seatIdx: btnIdx,
    seatPos: spec.seats[btnIdx]!,
    nativeAction: openNative,
    legacyToken: formatLegacyRaiseToken(openChips, btnTotalCap, chipsPerBb),
  })

  // If n > 2, SB faces BTN Open (record SB vs BTN Open spot, then SB folds)
  if (n > 2) {
    preflopSpotsToExtract.push({
      prefixSteps: [...preflopSrpSteps],
      potType: '3-Bet',
      villainPos: 'BTN',
    })
    preflopSrpSteps.push({
      seatIdx: spec.smallBlindIndex,
      seatPos: spec.seats[spec.smallBlindIndex]!,
      nativeAction: 'fold',
      legacyToken: 'F',
    })
  }

  // Record BB vs BTN Open spot!
  const stepsToBbDecision = [...preflopSrpSteps]
  preflopSpotsToExtract.push({
    prefixSteps: stepsToBbDecision,
    potType: 'SRP',
    villainPos: 'BTN',
  })

  // Also check if BB has a 3-bet option at stepsToBbDecision so we can extract BTN vs BB 3-Bet!
  const bbReplay = await replayTraceSnapshot(
    bin,
    scenarioWork,
    'pre-bb-vs-btn',
    replayStartModelPath,
    spec,
    chipsPerBb,
    stepsToBbDecision.map((s) => ({ kind: 'act', seatPos: s.seatPos, action: s.nativeAction })),
    'preflop',
    'BB',
  )
  const bbNonAllin3Bet = bbReplay.snapshot.actions.find(
    (a) => a.startsWith('raise:') && Number(a.slice(6)) < bbReplay.snapshot.seats[bbIdx]!.stack + bbReplay.snapshot.seats[bbIdx]!.street_committed,
  )
  if (bbNonAllin3Bet) {
    const target3b = Number(bbNonAllin3Bet.slice(6))
    const bbCap = bbReplay.snapshot.seats[bbIdx]!.stack + bbReplay.snapshot.seats[bbIdx]!.street_committed
    const steps3Bet = [
      ...stepsToBbDecision,
      {
        seatIdx: bbIdx,
        seatPos: 'BB',
        nativeAction: bbNonAllin3Bet,
        legacyToken: formatLegacyRaiseToken(target3b, bbCap, chipsPerBb),
      },
    ]
    if (spec.straddle) {
      steps3Bet.push({
        seatIdx: spec.straddle.seatIndex,
        seatPos: spec.straddle.seatPos,
        nativeAction: 'fold',
        legacyToken: 'F',
      })
    }
    preflopSpotsToExtract.push({
      prefixSteps: steps3Bet,
      potType: '4-Bet',
      villainPos: 'BB',
    })
  }

  // Complete SRP call line (BB calls; if live straddle exists, straddle folds)
  preflopSrpSteps.push({
    seatIdx: bbIdx,
    seatPos: 'BB',
    nativeAction: 'call',
    legacyToken: 'C',
  })
  if (spec.straddle) {
    preflopSrpSteps.push({
      seatIdx: spec.straddle.seatIndex,
      seatPos: spec.straddle.seatPos,
      nativeAction: 'fold',
      legacyToken: 'F',
    })
  }
  const srpPreflopLine = preflopSrpSteps.map((s) => s.legacyToken).join('-')

  const allSpots: Array<ReturnType<typeof convertNativeSolveToSpotPayload>> = []
  const flopReports: Array<Record<string, unknown>> = []

  // Convert each preflop decision node via native replay snapshot + convertNativeSolveToSpotPayload
  for (let i = 0; i < preflopSpotsToExtract.length; i++) {
    const item = preflopSpotsToExtract[i]!
    const { snapshot } = await replayTraceSnapshot(
      bin,
      scenarioWork,
      `pre-spot-${i}`,
      replayStartModelPath,
      spec,
      chipsPerBb,
      item.prefixSteps.map((s) => ({ kind: 'act', seatPos: s.seatPos, action: s.nativeAction })),
      'preflop',
    )
    const preLine = item.prefixSteps.map((s) => s.legacyToken).join('-')
    const spotKey = `${spec.id}|${depthBb}|${preLine}|${item.prefixSteps.length}|`
    const actorSeatObj = snapshot.seats[snapshot.actor_seat]!
    const stackCapBb = r2((actorSeatObj.stack + actorSeatObj.committed) / chipsPerBb)
    const mappings: NativeActionMapping[] = snapshot.actions.map((na) => {
      if (na === 'fold') return { nativeAction: na, code: 'F', label: 'Fold', kind: 'fold', sizeBb: null }
      if (na === 'check') return { nativeAction: na, code: 'X', label: 'Check', kind: 'check', sizeBb: null }
      if (na === 'call') {
        const isLimp = snapshot.current_bet <= chipsPerBb && !spec.straddle
        return {
          nativeAction: na,
          code: 'C',
          label: isLimp ? 'Limp 1' : 'Call',
          kind: 'call',
          sizeBb: isLimp ? 1 : null,
        }
      }
      const target = Number(na.slice(6))
      const szBb = r2(target / chipsPerBb)
      const capChips = actorSeatObj.stack + actorSeatObj.street_committed
      if (target === capChips) {
        return { nativeAction: na, code: 'RAI', label: `Allin ${szBb}`, kind: 'allin', sizeBb: szBb }
      }
      return { nativeAction: na, code: `R${szBb}`, label: `Raise ${szBb}`, kind: 'raise', sizeBb: szBb }
    })

    try {
      const payload = convertNativeSolveToSpotPayload({
        spotKey,
        actorSeat: snapshot.actor_seat,
        actorPos: snapshot.actor_pos,
        villainPos: item.villainPos,
        potType: item.potType,
        potBb: r2(snapshot.pot / chipsPerBb),
        stackBb: stackCapBb,
        priorCommittedChips: actorSeatObj.committed,
        publicHistory: snapshot.action_history,
        initialBoard: [],
        nativeOutput: preNative,
        actionMappings: mappings,
        marginalPrizePerBb,
        maxExpandedHands: spec.variant === 'nlhe' ? 1326 : 900,
      })
      allSpots.push(payload)
    } catch (err) {
      if (item.potType !== '4-Bet') throw err
    }
  }

  writeFileSync(
    join(profileOutDir, 'raw-native', 'preflop-summary.json'),
    `${JSON.stringify(
      {
        schema: preNative.schema,
        profile: spec.id,
        variant: spec.variant,
        depthBb,
        utility: preNative.utility,
        utilityUnits: preNative.utility_units,
        abstraction: preNative.abstraction,
        buckets: preNative.buckets,
        iterations: preNative.iterations,
        evalIterations: preNative.eval_iterations,
        sampledNashConv: preNative.sampled_nash_conv,
        expectedUtilities: preNative.expected_utilities,
        sampledBestResponseUtilities: preNative.sampled_best_response_utilities,
        strategyRows: preNative.strategy.length,
        elapsedMs: preRun.elapsedMs,
      },
      null,
      2,
    )}\n`,
  )

  // Prepare starting full/representative preflop seat ranges for Bayesian projection to Flop
  const forcedInit = createInitialForcedSeats(spec, depthBb, chipsPerBb)
  const preMaxHands = spec.variant === 'nlhe' ? 1326 : 800
  const startingPreSeats = forcedInit.seats.map((s, idx) => ({
    stack: s.stack,
    streetCommitted: s.streetCommitted,
    folded: false,
    hands: generateRepresentativeHands(spec.variant, [], preMaxHands, idx * 131 + 17),
  }))

  const postflopMetrics: Array<Record<string, unknown>> = []
  const maxFlopCombos = spec.variant === 'nlhe' ? 200 : 140
  const flopIterations = 50
  const turnIterations = 120
  const riverIterations = 300

  // ==================== 2. CORE FLOP SUBSET + TURN + RIVER ====================
  const selectedFlops: ReadonlyArray<(typeof CORE_FLOPS)[number]> = flopSelection
    ? (() => {
        const requested = flopSelection.split(',').map((board) => board.trim()).filter(Boolean)
        if (requested.length === 0) throw new Error('--flop selection cannot be empty')
        const selected = requested.map((board) => {
          const normalized = board.match(/.{2}/g)?.join('')
          const subsetIndex = normalized ? CANONICAL_85_FLOPS.indexOf(normalized) : -1
          if (subsetIndex < 0) throw new Error(`Flop ${board} is not in the canonical 85-board inventory`)
          return { flop: [normalized!.slice(0, 2), normalized!.slice(2, 4), normalized!.slice(4, 6)] as [string, string, string], subsetIndex }
        })
        if (new Set(selected.map((board) => board.flop.join(''))).size !== selected.length) {
          throw new Error('--flop selection contains duplicate boards')
        }
        return selected
      })()
    : CORE_FLOPS
  for (let fIdx = 0; fIdx < selectedFlops.length; fIdx++) {
    const flopCfg = selectedFlops[fIdx]!
    const flopCards = flopCfg.flop
    const flopStr = flopCards.join('')
    const flopCodes = flopCards.map(cardToNativeCode)
    const flopRootHistory = flopCodes.map((c) => `/${c}`).join('')

    // Verify public flop root geometry via native river-gto replay
    const flopReplaySteps: ReplayTraceStepSpec[] = [
      ...preflopSrpSteps.map((s) => ({ kind: 'act' as const, seatPos: s.seatPos, action: s.nativeAction })),
      { kind: 'flop', cards: flopCards },
    ]
    const { snapshot: flopSnap, traceText: flopTraceText } = await replayTraceSnapshot(
      bin,
      scenarioWork,
      `flop-${flopStr}`,
      replayStartModelPath,
      spec,
      chipsPerBb,
      flopReplaySteps,
      'flop',
      'BB',
    )
    if (fIdx === 0) {
      writeFileSync(join(profileOutDir, 'raw-native', `flop-${flopStr}.trace`), flopTraceText)
    }

    // Project BTN & BB ranges from solved preflop strategy onto this exact flop!
    const preToFlopSteps: MultiStreetStep[] = [
      ...preflopSrpSteps.map((s) => ({
        kind: 'action' as const,
        seat: s.seatIdx,
        action: s.nativeAction,
        legacyAction: s.legacyToken,
      })),
      { kind: 'deal', cards: [...flopCards] },
    ]
    const projectedFlop = projectMultiStreetRanges({
      startingRanges: startingPreSeats,
      initialBoard: [],
      steps: preToFlopSteps,
      chipsPerBb,
      strategy: preNative.strategy,
      variant: spec.variant,
      buckets: preBuckets,
      unseenStrategy: 'uniform',
      expectedTargetActor: flopSnap.actor_seat,
      minRelativeWeight: 0.04,
    })

    const btnRangeFlop = pruneRangeHands(projectedFlop.ranges[btnIdx]!.hands, maxFlopCombos, 0.05)
    const bbRangeFlop = pruneRangeHands(projectedFlop.ranges[bbIdx]!.hands, maxFlopCombos, 0.05)

    const flopModelSeats = flopSnap.seats.map((s, idx) => ({
      stack: s.stack,
      committed: s.committed,
      streetCommitted: s.street_committed,
      deadCommitted: s.dead_committed,
      folded: s.folded,
      lastActedBet: s.last_acted_bet,
      hands: idx === btnIdx ? btnRangeFlop : idx === bbIdx ? bbRangeFlop : [],
    }))

    const flopModelText = emitProfileGtoModel({
      profileId: spec.id,
      depthBb,
      chipsPerBb,
      iterations: flopIterations,
      threads: threadsPerJob,
      maxNodes: 5_000_000,
      maxWork: 500_000_000_000,
      algorithm: 'dcfr',
      board: flopCards,
      seats: flopModelSeats,
      firstToAct: flopSnap.actor_seat,
      currentBet: flopSnap.current_bet,
      lastFullRaise: flopSnap.last_full_raise,
      initialStreetRaises: flopSnap.initial_street_raises,
      streetOverrides: flopTrunk,
    })
    const flopModelPath = join(scenarioWork, `flop-${flopStr}.gto`)
    writeFileSync(flopModelPath, flopModelText)
    if (fIdx === 0) writeFileSync(join(profileOutDir, 'raw-native', `flop-${flopStr}.gto`), flopModelText)

    const flopRun = await runSolver(
      bin,
      [
        'compact',
        flopModelPath,
        '--dcfr',
        '--float',
        '--compress-runouts',
        '--initial-street-only',
        '--max-cells',
        '350000000',
      ],
      `flop:${spec.id}:${flopStr}`,
    )
    const flopNative = JSON.parse(flopRun.stdout) as Record<string, any>
    const flopPotChips = flopSnap.pot
    const flopPotBb = r2(flopPotChips / chipsPerBb)
    const effStackBb = r2(Math.min(flopSnap.seats[btnIdx]!.stack, flopSnap.seats[bbIdx]!.stack) / chipsPerBb)

    postflopMetrics.push({
      street: 'flop',
      board: flopStr,
      preflopLine: srpPreflopLine,
      publicNodes: flopNative.public_nodes,
      compatibleDeals: flopNative.compatible_deals,
      supportedHands: flopNative.supported_hands,
      nashConvRaw: flopNative.nash_conv,
      nashConvBb: r2(
        flopNative.utility_units === 'chips'
          ? flopNative.nash_conv / chipsPerBb
          : flopNative.nash_conv / marginalPrizePerBb,
      ),
      expectedUtilities: flopNative.expected_utilities,
      bestResponseUtilities: flopNative.best_response_utilities,
      iterations: flopIterations,
      elapsedMs: flopRun.elapsedMs,
    })

    // 2a. Extract Flop Root (OOP = BB, flopActions = "")
    const rootSpotKey = `${spec.id}|${depthBb}|${srpPreflopLine}|0|${flopStr}|||`
    const oopRootPayload = convertNativeSolveToSpotPayload({
      spotKey: rootSpotKey,
      actorSeat: bbIdx,
      actorPos: 'BB',
      villainPos: 'BTN',
      potType: 'SRP',
      potBb: flopPotBb,
      stackBb: effStackBb,
      priorCommittedChips: flopSnap.seats[bbIdx]!.committed,
      publicHistory: flopRootHistory,
      initialBoard: flopCards,
      nativeOutput: flopNative,
      marginalPrizePerBb,
    })
    allSpots.push(oopRootPayload)

    // 2b. Extract IP vs OOP Check (IP = BTN, flopActions = "X")
    const ipCheckHistory = `${flopRootHistory}/${bbIdx}=check`
    const ipVsCheckPayload = convertNativeSolveToSpotPayload({
      spotKey: `${spec.id}|${depthBb}|${srpPreflopLine}|1|${flopStr}|X||`,
      actorSeat: btnIdx,
      actorPos: 'BTN',
      villainPos: 'BB',
      potType: 'SRP',
      potBb: flopPotBb,
      stackBb: effStackBb,
      priorCommittedChips: flopSnap.seats[btnIdx]!.committed,
      publicHistory: ipCheckHistory,
      initialBoard: flopCards,
      nativeOutput: flopNative,
      marginalPrizePerBb,
    })
    allSpots.push(ipVsCheckPayload)

    // Find IP bet actions at ipCheckHistory so we can extract OOP vs IP C-Bet (and project to Turn!)
    const ipRowSample = (flopNative.strategy as Array<Record<string, any>>).find(
      (r) => r.player === btnIdx && String(r.information_set).endsWith(`|${ipCheckHistory}`),
    )
    const ipBetActions: string[] = (ipRowSample?.actions ?? []).filter((a: string) => a.startsWith('raise:'))
    const btnCapFlop = flopSnap.seats[btnIdx]!.stack
    let primaryIpBetNative: string | null = ipBetActions[0] ?? null
    let primaryIpBetToken: string | null = null

    for (const betAct of ipBetActions.slice(0, 2)) {
      const betChips = Number(betAct.slice(6))
      const betToken = formatPostflopBetToken(betChips, flopPotChips, btnCapFlop)
      if (!primaryIpBetToken) {
        primaryIpBetNative = betAct
        primaryIpBetToken = betToken
      }
      if (betChips >= flopSnap.seats[bbIdx]!.stack) continue
      const oopVsBetHistory = `${ipCheckHistory}/${btnIdx}=${betAct}`
      const hasOopDecision = (flopNative.strategy as Array<Record<string, any>>).some(
        (r) => r.player === bbIdx && String(r.information_set).endsWith(`|${oopVsBetHistory}`),
      )
      if (hasOopDecision) {
        allSpots.push(
          convertNativeSolveToSpotPayload({
            spotKey: `${spec.id}|${depthBb}|${srpPreflopLine}|2|${flopStr}|X-${betToken}||`,
            actorSeat: bbIdx,
            actorPos: 'BB',
            villainPos: 'BTN',
            potType: 'SRP',
            potBb: r2((flopPotChips + betChips) / chipsPerBb),
            stackBb: effStackBb,
            priorCommittedChips: flopSnap.seats[bbIdx]!.committed,
            publicHistory: oopVsBetHistory,
            initialBoard: flopCards,
            nativeOutput: flopNative,
            marginalPrizePerBb,
          }),
        )
      }
    }

    // Build Flop Report row from exact solved OOP root + IP vs check payloads!
    const tex = classifyFlopTexture(flopCards)
    const actionFreqs: Record<string, number> = {}
    for (const a of ipVsCheckPayload.actions) actionFreqs[a.code] = a.totalFreq
    flopReports.push({
      gametype: spec.id,
      depth: String(depthBb),
      preflopActions: srpPreflopLine,
      flop: flopStr,
      ...tex,
      subset25: flopCfg.subsetIndex < 25,
      subset49: flopCfg.subsetIndex < 49,
      subset85: true,
      oopEq: r1(oopRootPayload.avgEq * 100),
      ipEq: r1(ipVsCheckPayload.avgEq * 100),
      oopEv: oopRootPayload.avgEv,
      ipEv: ipVsCheckPayload.avgEv,
      potBb: flopPotBb,
      nashConvBb: postflopMetrics[postflopMetrics.length - 1]!.nashConvBb,
      actionFreqs,
    })

    // ==================== 3. REPRESENTATIVE TURN & RIVER SOLVES ====================
    if (!flopCfg.turnCard) continue

    const turnCard = flopCfg.turnCard
    const useCbetLine = flopCfg.turnFlopLine === 'cbet_call' && primaryIpBetNative && primaryIpBetToken
    const flopLineTokens = useCbetLine ? `X-${primaryIpBetToken}` + '-C' : 'X-X'
    const flopReplayActions: ReplayTraceStepSpec[] = useCbetLine
      ? [
          { kind: 'act', seatPos: 'BB', action: 'check' },
          { kind: 'act', seatPos: 'BTN', action: primaryIpBetNative! },
          { kind: 'act', seatPos: 'BB', action: 'call' },
        ]
      : [
          { kind: 'act', seatPos: 'BB', action: 'check' },
          { kind: 'act', seatPos: 'BTN', action: 'check' },
        ]
    const flopProjectSteps: MultiStreetStep[] = useCbetLine
      ? [
          { kind: 'action', seat: bbIdx, action: 'check', legacyAction: 'X' },
          {
            kind: 'action',
            seat: btnIdx,
            action: primaryIpBetNative!,
            legacyAction: primaryIpBetToken!,
            potBeforeChips: flopPotChips,
            currentPriceChips: 0,
          },
          { kind: 'action', seat: bbIdx, action: 'call', legacyAction: 'C' },
          { kind: 'deal', cards: [turnCard] },
        ]
      : [
          { kind: 'action', seat: bbIdx, action: 'check', legacyAction: 'X' },
          { kind: 'action', seat: btnIdx, action: 'check', legacyAction: 'X' },
          { kind: 'deal', cards: [turnCard] },
        ]

    const turnBoardCards = [...flopCards, turnCard]
    const turnBoardStr = turnBoardCards.join('')
    const turnCodes = turnBoardCards.map(cardToNativeCode)
    const turnRootHistory = turnCodes.map((c) => `/${c}`).join('')

    const { snapshot: turnSnap } = await replayTraceSnapshot(
      bin,
      scenarioWork,
      `turn-${turnBoardStr}`,
      replayStartModelPath,
      spec,
      chipsPerBb,
      [...flopReplaySteps, ...flopReplayActions, { kind: 'turn', card: turnCard }],
      'turn',
      'BB',
    )

    const projectedTurn = projectMultiStreetRanges({
      startingRanges: flopModelSeats.map((s) => ({
        stack: s.stack,
        streetCommitted: s.streetCommitted,
        folded: s.folded,
        hands: s.hands,
      })),
      initialBoard: flopCards,
      steps: flopProjectSteps,
      chipsPerBb,
      strategy: flopNative.strategy,
      variant: spec.variant,
      expectedTargetActor: turnSnap.actor_seat,
      minRelativeWeight: 0.03,
    })

    const btnRangeTurn = pruneRangeHands(projectedTurn.ranges[btnIdx]!.hands, maxFlopCombos, 0.03)
    const bbRangeTurn = pruneRangeHands(projectedTurn.ranges[bbIdx]!.hands, maxFlopCombos, 0.03)

    const turnModelSeats = turnSnap.seats.map((s, idx) => ({
      stack: s.stack,
      committed: s.committed,
      streetCommitted: s.street_committed,
      deadCommitted: s.dead_committed,
      folded: s.folded,
      lastActedBet: s.last_acted_bet,
      hands: idx === btnIdx ? btnRangeTurn : idx === bbIdx ? bbRangeTurn : [],
    }))

    // Solve FULL Turn+River betting tree (zero trunk simplification!)
    const turnModelText = emitProfileGtoModel({
      profileId: spec.id,
      depthBb,
      chipsPerBb,
      iterations: turnIterations,
      threads: threadsPerJob,
      maxNodes: 5_000_000,
      maxWork: 500_000_000_000,
      algorithm: 'dcfr',
      board: turnBoardCards,
      seats: turnModelSeats,
      firstToAct: turnSnap.actor_seat,
      currentBet: turnSnap.current_bet,
      lastFullRaise: turnSnap.last_full_raise,
      initialStreetRaises: turnSnap.initial_street_raises,
    })
    const turnModelPath = join(scenarioWork, `turn-${turnBoardStr}.gto`)
    writeFileSync(turnModelPath, turnModelText)

    const turnRun = await runSolver(
      bin,
      [
        'compact',
        turnModelPath,
        '--dcfr',
        '--float',
        '--compress-runouts',
        '--initial-street-only',
        '--max-cells',
        '350000000',
      ],
      `turn:${spec.id}:${turnBoardStr}`,
    )
    const turnNative = JSON.parse(turnRun.stdout) as Record<string, any>
    const turnPotChips = turnSnap.pot
    const turnPotBb = r2(turnPotChips / chipsPerBb)
    const turnEffStackBb = r2(Math.min(turnSnap.seats[btnIdx]!.stack, turnSnap.seats[bbIdx]!.stack) / chipsPerBb)
    const turnRootHs = flopLineTokens.split('-').length

    postflopMetrics.push({
      street: 'turn',
      board: turnBoardStr,
      preflopLine: srpPreflopLine,
      flopLine: flopLineTokens,
      publicNodes: turnNative.public_nodes,
      compatibleDeals: turnNative.compatible_deals,
      nashConvRaw: turnNative.nash_conv,
      nashConvBb: r2(
        turnNative.utility_units === 'chips'
          ? turnNative.nash_conv / chipsPerBb
          : turnNative.nash_conv / marginalPrizePerBb,
      ),
      expectedUtilities: turnNative.expected_utilities,
      bestResponseUtilities: turnNative.best_response_utilities,
      iterations: turnIterations,
      elapsedMs: turnRun.elapsedMs,
    })

    // Turn root ("")
    allSpots.push(
      convertNativeSolveToSpotPayload({
        spotKey: `${spec.id}|${depthBb}|${srpPreflopLine}|${turnRootHs}|${turnBoardStr}|${flopLineTokens}||`,
        actorSeat: bbIdx,
        actorPos: 'BB',
        villainPos: 'BTN',
        potType: 'SRP',
        potBb: turnPotBb,
        stackBb: turnEffStackBb,
        priorCommittedChips: turnSnap.seats[bbIdx]!.committed,
        publicHistory: turnRootHistory,
        initialBoard: turnBoardCards,
        nativeOutput: turnNative,
        marginalPrizePerBb,
      }),
    )

    // Turn IP vs check ("X")
    const turnIpCheckHist = `${turnRootHistory}/${bbIdx}=check`
    allSpots.push(
      convertNativeSolveToSpotPayload({
        spotKey: `${spec.id}|${depthBb}|${srpPreflopLine}|1|${turnBoardStr}|${flopLineTokens}|X|`,
        actorSeat: btnIdx,
        actorPos: 'BTN',
        villainPos: 'BB',
        potType: 'SRP',
        potBb: turnPotBb,
        stackBb: turnEffStackBb,
        priorCommittedChips: turnSnap.seats[btnIdx]!.committed,
        publicHistory: turnIpCheckHist,
        initialBoard: turnBoardCards,
        nativeOutput: turnNative,
        marginalPrizePerBb,
      }),
    )

    const turnIpRow = (turnNative.strategy as Array<Record<string, any>>).find(
      (r) => r.player === btnIdx && String(r.information_set).endsWith(`|${turnIpCheckHist}`),
    )
    const turnIpBets: string[] = (turnIpRow?.actions ?? []).filter((a: string) => a.startsWith('raise:'))
    let primaryTurnBetNative: string | null = null
    let primaryTurnBetToken: string | null = null

    for (const tBet of turnIpBets.slice(0, 1)) {
      const bChips = Number(tBet.slice(6))
      const bTok = formatPostflopBetToken(bChips, turnPotChips, turnSnap.seats[btnIdx]!.stack)
      if (bChips < turnSnap.seats[bbIdx]!.stack) {
        primaryTurnBetNative = tBet
        primaryTurnBetToken = bTok
        const oopVsTurnBetHist = `${turnIpCheckHist}/${btnIdx}=${tBet}`
        allSpots.push(
          convertNativeSolveToSpotPayload({
            spotKey: `${spec.id}|${depthBb}|${srpPreflopLine}|2|${turnBoardStr}|${flopLineTokens}|X-${bTok}|`,
            actorSeat: bbIdx,
            actorPos: 'BB',
            villainPos: 'BTN',
            potType: 'SRP',
            potBb: r2((turnPotChips + bChips) / chipsPerBb),
            stackBb: turnEffStackBb,
            priorCommittedChips: turnSnap.seats[bbIdx]!.committed,
            publicHistory: oopVsTurnBetHist,
            initialBoard: turnBoardCards,
            nativeOutput: turnNative,
            marginalPrizePerBb,
          }),
        )
      }
    }

    // ==================== 4. REPRESENTATIVE EXACT RIVER SOLVE ====================
    if (!flopCfg.riverCard) continue

    const riverCard = flopCfg.riverCard
    const useTurnBetLine = Boolean(primaryTurnBetNative && primaryTurnBetToken && fIdx === 0)
    const turnLineTokens = useTurnBetLine ? `X-${primaryTurnBetToken}-C` : 'X-X'
    const turnReplayActions: ReplayTraceStepSpec[] = useTurnBetLine
      ? [
          { kind: 'act', seatPos: 'BB', action: 'check' },
          { kind: 'act', seatPos: 'BTN', action: primaryTurnBetNative! },
          { kind: 'act', seatPos: 'BB', action: 'call' },
        ]
      : [
          { kind: 'act', seatPos: 'BB', action: 'check' },
          { kind: 'act', seatPos: 'BTN', action: 'check' },
        ]
    const turnProjectSteps: MultiStreetStep[] = useTurnBetLine
      ? [
          { kind: 'action', seat: bbIdx, action: 'check', legacyAction: 'X' },
          {
            kind: 'action',
            seat: btnIdx,
            action: primaryTurnBetNative!,
            legacyAction: primaryTurnBetToken!,
            potBeforeChips: turnPotChips,
            currentPriceChips: 0,
          },
          { kind: 'action', seat: bbIdx, action: 'call', legacyAction: 'C' },
          { kind: 'deal', cards: [riverCard] },
        ]
      : [
          { kind: 'action', seat: bbIdx, action: 'check', legacyAction: 'X' },
          { kind: 'action', seat: btnIdx, action: 'check', legacyAction: 'X' },
          { kind: 'deal', cards: [riverCard] },
        ]

    const riverBoardCards = [...turnBoardCards, riverCard]
    const riverBoardStr = riverBoardCards.join('')
    const riverCodes = riverBoardCards.map(cardToNativeCode)
    const riverRootHistory = riverCodes.map((c) => `/${c}`).join('')

    const { snapshot: riverSnap } = await replayTraceSnapshot(
      bin,
      scenarioWork,
      `river-${riverBoardStr}`,
      replayStartModelPath,
      spec,
      chipsPerBb,
      [...flopReplaySteps, ...flopReplayActions, { kind: 'turn', card: turnCard }, ...turnReplayActions, { kind: 'river', card: riverCard }],
      'river',
      'BB',
    )

    const projectedRiver = projectMultiStreetRanges({
      startingRanges: turnModelSeats.map((s) => ({
        stack: s.stack,
        streetCommitted: s.streetCommitted,
        folded: s.folded,
        hands: s.hands,
      })),
      initialBoard: turnBoardCards,
      steps: turnProjectSteps,
      chipsPerBb,
      strategy: turnNative.strategy,
      variant: spec.variant,
      expectedTargetActor: riverSnap.actor_seat,
      minRelativeWeight: 0.02,
    })

    const btnRangeRiver = pruneRangeHands(projectedRiver.ranges[btnIdx]!.hands, maxFlopCombos, 0.02)
    const bbRangeRiver = pruneRangeHands(projectedRiver.ranges[bbIdx]!.hands, maxFlopCombos, 0.02)

    const riverModelSeats = riverSnap.seats.map((s, idx) => ({
      stack: s.stack,
      committed: s.committed,
      streetCommitted: s.street_committed,
      deadCommitted: s.dead_committed,
      folded: s.folded,
      lastActedBet: s.last_acted_bet,
      hands: idx === btnIdx ? btnRangeRiver : idx === bbIdx ? bbRangeRiver : [],
    }))

    const riverModelText = emitProfileGtoModel({
      profileId: spec.id,
      depthBb,
      chipsPerBb,
      iterations: riverIterations,
      threads: Math.min(2, threadsPerJob),
      maxNodes: 1_000_000,
      maxWork: 50_000_000_000,
      algorithm: 'dcfr',
      board: riverBoardCards,
      seats: riverModelSeats,
      firstToAct: riverSnap.actor_seat,
      currentBet: riverSnap.current_bet,
      lastFullRaise: riverSnap.last_full_raise,
      initialStreetRaises: riverSnap.initial_street_raises,
    })
    const riverModelPath = join(scenarioWork, `river-${riverBoardStr}.gto`)
    writeFileSync(riverModelPath, riverModelText)
    if (fIdx === 0) writeFileSync(join(profileOutDir, 'raw-native', `river-${riverBoardStr}.gto`), riverModelText)

    const riverRun = await runSolver(bin, ['compact', riverModelPath, '--dcfr'], `river:${spec.id}:${riverBoardStr}`)
    const riverNative = JSON.parse(riverRun.stdout) as Record<string, any>
    const riverPotChips = riverSnap.pot
    const riverPotBb = r2(riverPotChips / chipsPerBb)
    const riverEffStackBb = r2(Math.min(riverSnap.seats[btnIdx]!.stack, riverSnap.seats[bbIdx]!.stack) / chipsPerBb)
    const riverRootHs = flopLineTokens.split('-').length + turnLineTokens.split('-').length

    postflopMetrics.push({
      street: 'river',
      board: riverBoardStr,
      preflopLine: srpPreflopLine,
      flopLine: flopLineTokens,
      turnLine: turnLineTokens,
      publicNodes: riverNative.public_nodes,
      compatibleDeals: riverNative.compatible_deals,
      nashConvRaw: riverNative.nash_conv,
      nashConvBb: Number(
        (
          riverNative.utility_units === 'chips'
            ? riverNative.nash_conv / chipsPerBb
            : riverNative.nash_conv / marginalPrizePerBb
        ).toFixed(6),
      ),
      expectedUtilities: riverNative.expected_utilities,
      bestResponseUtilities: riverNative.best_response_utilities,
      iterations: riverIterations,
      elapsedMs: riverRun.elapsedMs,
    })

    // River root ("")
    allSpots.push(
      convertNativeSolveToSpotPayload({
        spotKey: `${spec.id}|${depthBb}|${srpPreflopLine}|${riverRootHs}|${riverBoardStr}|${flopLineTokens}|${turnLineTokens}|`,
        actorSeat: bbIdx,
        actorPos: 'BB',
        villainPos: 'BTN',
        potType: 'SRP',
        potBb: riverPotBb,
        stackBb: riverEffStackBb,
        priorCommittedChips: riverSnap.seats[bbIdx]!.committed,
        publicHistory: riverRootHistory,
        initialBoard: riverBoardCards,
        nativeOutput: riverNative,
        marginalPrizePerBb,
      }),
    )

    // River IP vs check ("X")
    const riverIpCheckHist = `${riverRootHistory}/${bbIdx}=check`
    allSpots.push(
      convertNativeSolveToSpotPayload({
        spotKey: `${spec.id}|${depthBb}|${srpPreflopLine}|1|${riverBoardStr}|${flopLineTokens}|${turnLineTokens}|X`,
        actorSeat: btnIdx,
        actorPos: 'BTN',
        villainPos: 'BB',
        potType: 'SRP',
        potBb: riverPotBb,
        stackBb: riverEffStackBb,
        priorCommittedChips: riverSnap.seats[btnIdx]!.committed,
        publicHistory: riverIpCheckHist,
        initialBoard: riverBoardCards,
        nativeOutput: riverNative,
        marginalPrizePerBb,
      }),
    )

    const riverIpRow = (riverNative.strategy as Array<Record<string, any>>).find(
      (r) => r.player === btnIdx && String(r.information_set).endsWith(`|${riverIpCheckHist}`),
    )
    const riverIpBets: string[] = (riverIpRow?.actions ?? []).filter((a: string) => a.startsWith('raise:'))
    for (const rBet of riverIpBets.slice(0, 1)) {
      const bChips = Number(rBet.slice(6))
      const bTok = formatPostflopBetToken(bChips, riverPotChips, riverSnap.seats[btnIdx]!.stack)
      if (bChips < riverSnap.seats[bbIdx]!.stack) {
        const oopVsRivBetHist = `${riverIpCheckHist}/${btnIdx}=${rBet}`
        allSpots.push(
          convertNativeSolveToSpotPayload({
            spotKey: `${spec.id}|${depthBb}|${srpPreflopLine}|2|${riverBoardStr}|${flopLineTokens}|${turnLineTokens}|X-${bTok}`,
            actorSeat: bbIdx,
            actorPos: 'BB',
            villainPos: 'BTN',
            potType: 'SRP',
            potBb: r2((riverPotChips + bChips) / chipsPerBb),
            stackBb: riverEffStackBb,
            priorCommittedChips: riverSnap.seats[bbIdx]!.committed,
            publicHistory: oopVsRivBetHist,
            initialBoard: riverBoardCards,
            nativeOutput: riverNative,
            marginalPrizePerBb,
          }),
        )
      }
    }
  }

  // Write non-SQLite outputs for this scenario
  const spotsJsonl = `${allSpots.map((s) => JSON.stringify(s)).join('\n')}\n`
  writeFileSync(join(profileOutDir, 'spots.jsonl'), spotsJsonl)
  writeFileSync(join(profileOutDir, 'flop-reports.json'), `${JSON.stringify(flopReports, null, 2)}\n`)
  writeFileSync(join(profileOutDir, 'raw-native', 'postflop-metrics.json'), `${JSON.stringify(postflopMetrics, null, 2)}\n`)

  const byStreet = { preflop: 0, flop: 0, turn: 0, river: 0 }
  for (const s of allSpots) byStreet[s.street]++

  const profileSummary = {
    schema: 'river-gto-scenario-summary/v1',
    profileId: spec.id,
    variant: spec.variant,
    format: spec.format,
    tableRule: spec.tableRule,
    treeStyle: spec.treeStyle,
    stakesLabel: spec.stakesLabel,
    seats: spec.seats,
    defaultDepthBb: depthBb,
    supportedDepthsBb: spec.depthsBb,
    allowLimp: spec.allowLimp,
    allowColdCall: spec.allowColdCall,
    openSizeBb: spec.openSizeBb,
    ante: spec.ante,
    straddle: spec.straddle,
    rake: spec.rake,
    utility: spec.defaultUtility,
    tournament: spec.tournament,
    solverSha256,
    srpPreflopLine,
    counts: {
      totalSpots: allSpots.length,
      byStreet,
      flopReports: flopReports.length,
    },
    spotsJsonlSha256: sha256(spotsJsonl),
    spotKeys: allSpots.map((s) => s.spotKey),
    elapsedMs: Math.round(performance.now() - tScenarioStart),
  }
  writeFileSync(summaryPath, `${JSON.stringify(profileSummary, null, 2)}\n`)
  rmSync(scenarioWork, { recursive: true, force: true })

  console.log(
    `[DONE] ${spec.id} (${depthBb}bb, ${spec.variant}/${spec.defaultUtility}) -> ${allSpots.length} spots ` +
      `(pre=${byStreet.preflop}, flop=${byStreet.flop}, turn=${byStreet.turn}, river=${byStreet.river}) in ${(profileSummary.elapsedMs / 1000).toFixed(1)}s`,
  )
  return profileSummary
}

async function main() {
  const { values } = parseArgs({
    options: {
      solver: { type: 'string' },
      output: { type: 'string' },
      jobs: { type: 'string', default: '4' },
      threads: { type: 'string', default: '6' },
      profile: { type: 'string' },
      flop: { type: 'string' },
      flops: { type: 'string' },
    },
  })
  if (!values.solver || !values.output) {
    throw new Error('Usage: bun scripts/gto/solve-19-scenarios.ts --solver PATH --output DIR [--jobs 4] [--threads 6] [--profile ID] [--flop BOARD | --flops BOARD1,BOARD2,...]')
  }
  const flopSelection = values.flops ?? values.flop
  if (values.flop && values.flops) throw new Error('Use only one of --flop and --flops')
  if (flopSelection && !values.profile) throw new Error('Flop selection requires --profile so boards are solved for one exact scenario')

  const solverBin = resolve(values.solver)
  const outRoot = resolve(values.output)
  const jobs = Math.max(1, Number(values.jobs ?? 4))
  const threadsPerJob = Math.max(1, Number(values.threads ?? 6))
  const solverSha256 = sha256(readFileSync(solverBin))
  const workRoot = join(outRoot, '.tmp-work')
  mkdirSync(outRoot, { recursive: true })
  mkdirSync(workRoot, { recursive: true })

  const selectedSpecs = values.profile
    ? PROFILE_SPECS_LIST.filter((s) => s.id === values.profile)
    : [...PROFILE_SPECS_LIST]
  if (selectedSpecs.length === 0) throw new Error(`No matching profile for ${values.profile}`)

  const tAllStart = performance.now()
  const summaries: Array<any> = new Array(selectedSpecs.length)
  let nextIdx = 0

  await Promise.all(
    Array.from({ length: Math.min(jobs, selectedSpecs.length) }, async () => {
      while (nextIdx < selectedSpecs.length) {
        const idx = nextIdx++
        const spec = selectedSpecs[idx]!
        summaries[idx] = await solveSingleScenario(spec, solverBin, solverSha256, outRoot, workRoot, threadsPerJob, flopSelection)
      }
    }),
  )

  rmSync(workRoot, { recursive: true, force: true })

  // Aggregate global flop-reports.jsonl & manifest.json (strictly non-SQLite!)
  const allFlopReportLines: string[] = []
  let totalSpots = 0
  const globalByStreet = { preflop: 0, flop: 0, turn: 0, river: 0 }
  for (const s of summaries) {
    totalSpots += s.counts.totalSpots
    globalByStreet.preflop += s.counts.byStreet.preflop
    globalByStreet.flop += s.counts.byStreet.flop
    globalByStreet.turn += s.counts.byStreet.turn
    globalByStreet.river += s.counts.byStreet.river
    const repArr = JSON.parse(readFileSync(join(outRoot, s.profileId, 'flop-reports.json'), 'utf8')) as unknown[]
    for (const r of repArr) allFlopReportLines.push(JSON.stringify(r))
  }
  writeFileSync(join(outRoot, 'flop-reports.jsonl'), `${allFlopReportLines.join('\n')}\n`)

  const manifest = {
    schema: 'river-gto-19-scenarios-manifest/v1',
    generatedAt: new Date().toISOString(),
    storageFormat: 'json+jsonl (no-sqlite)',
    solverBinarySha256: solverSha256,
    scenariosSolved: summaries.length,
    totalSpots,
    byStreet: globalByStreet,
    totalFlopReports: allFlopReportLines.length,
    elapsedSeconds: Number(((performance.now() - tAllStart) / 1000).toFixed(2)),
    scenarios: summaries.map((s) => ({
      profileId: s.profileId,
      variant: s.variant,
      format: s.format,
      tableRule: s.tableRule,
      treeStyle: s.treeStyle,
      defaultDepthBb: s.defaultDepthBb,
      utility: s.utility,
      srpPreflopLine: s.srpPreflopLine,
      counts: s.counts,
      spotsJsonlPath: `${s.profileId}/spots.jsonl`,
      spotsJsonlSha256: s.spotsJsonlSha256,
      flopReportsPath: `${s.profileId}/flop-reports.json`,
      elapsedMs: s.elapsedMs,
    })),
  }
  writeFileSync(join(outRoot, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  console.log(`\n=== COMPLETED ALL ${summaries.length} SCENARIOS: ${totalSpots} SPOTS IN ${manifest.elapsedSeconds}s ===`)
}

if (import.meta.main) {
  await main()
}
