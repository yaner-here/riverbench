import { cards, cardText, parseRange } from '../../data/public/poker.js'
import { StudySeatRangeError } from '../solutions.ts'
import { defaultStudyHoldemRange } from '../../data/public/study-holdem-ranges.ts'
import { conditionStudyHoldemRange } from '../../data/public/study-range-conditioning.ts'
import { getProfileSpec, createInitialForcedSeats, emitProfileGtoModel, type ProfileSpec, type SizeSpec, type StreetTreeSpec } from '../../data/gto/profile-specs.ts'
import { DEFAULT_HOLDEM_BET_PCTS, parseBoardCards, postflopCommitmentTarget, simulateHandProgression, streetForBoardSize, SUITS } from '../../data/public/hand-progression.ts'
import { NL25_LIMP_PROFILE, NL25_SB_COMPLETE_PROFILE } from '../../data/public/nl25-game-modes.ts'
import type { FullTreeAlgorithm, FullTreePlan, SpotPolicyPlan, StudyRangeSource, StudySeatRanges } from '../../data/public/full-tree.ts'
import type { GtoSpotQuery } from '../../data/public/gto-library-types.ts'
import { countHoldemRangeClasses, manualStudyHands, studyRanges } from './study-ranges.ts'

const CHIPS_PER_BB = 100
const CHECKDOWN: StreetTreeSpec = { maxRaises: 0, bets: [], raises: [] }
const POSTFLOP = ['flop', 'turn', 'river'] as const
const CANONICAL_SUITS = ['s', 'c', 'h', 'd'] as const
const ALL_IN = { kind: 'allin' } as const

function studyPreflopSizes(profile: ProfileSpec, first: number) {
  const finish = profile.straddle?.seatIndex ?? profile.bigBlindIndex
  const rules: { publicHistory: string; sizes: SizeSpec[] }[] = []
  const add = (seat: number, publicHistory: string) => {
    const sbComplete = profile.id === NL25_SB_COMPLETE_PROFILE
    const open = { kind: 'bb' as const, bb: sbComplete && seat === profile.smallBlindIndex ? 3 : profile.openSizeBb }
    rules.push({ publicHistory, sizes: sbComplete ? [open, ALL_IN] : [open] })
    if (seat === finish) return
    const next = (seat + 1) % profile.seats.length
    add(next, `${publicHistory}/${seat}=fold`)
    if (profile.allowLimp || (profile.allowSmallBlindComplete && seat === profile.smallBlindIndex)) {
      add(next, `${publicHistory}/${seat}=call`)
    }
  }
  add(first, '')
  return rules
}

function holdemCombos(boardSize: number, holes: number) {
  let count = 1
  for (let i = 0; i < holes; i++) count = count * (52 - boardSize - i) / (i + 1)
  return count
}

export function prepareFullTreePlan(
  query: GtoSpotQuery, algorithm: FullTreeAlgorithm, iterations?: number, requestedTarget?: number | null,
  seatRanges: StudySeatRanges = {}, requestedSeatTarget?: number, rangeSource: StudyRangeSource = 'independent', sampling = true,
): FullTreePlan {
  return { algorithm, ...preparePlan(query, algorithm, iterations, requestedTarget, seatRanges, sampling ? requestedSeatTarget : undefined, rangeSource, sampling ? undefined : algorithm) }
}

export function prepareSpotPolicyPlan(query: GtoSpotQuery, backend: string, options: {
  iterations?: number; seatRanges?: StudySeatRanges; rangeSource?: StudyRangeSource; updateRule?: FullTreeAlgorithm
} = {}): SpotPolicyPlan {
  const { model, trace, canonicalSuitToOriginal } = preparePlan(query, options.updateRule, options.iterations, null,
    options.seatRanges ?? {}, undefined, options.rangeSource ?? 'independent', backend)
  return { backend, model, trace, canonicalSuitToOriginal }
}

function preparePlan(
  query: GtoSpotQuery, algorithm: FullTreeAlgorithm | undefined, iterations: number | undefined,
  requestedTarget: number | null | undefined, seatRanges: StudySeatRanges, requestedSeatTarget: number | undefined,
  rangeSource: StudyRangeSource, backend?: string,
): Omit<FullTreePlan, 'algorithm'> {
  const profile = getProfileSpec(query.gametype)
  const depthBb = Number(query.depth)
  if (!profile.depthsBb.includes(depthBb)) throw new Error('该筹码深度不在当前牌桌的原生求解配置中。')
  const rawBoard = (query.board ?? '').replace(/\s+/g, '')
  const parsedBoard = parseBoardCards(rawBoard)
  const streetName = streetForBoardSize(parsedBoard.length)
  if (!streetName || rawBoard.length !== parsedBoard.length * 2) throw new Error('公共牌无效。')

  const suitOrder = [...new Set([...parsedBoard.map(({ suit }) => suit), ...SUITS])]
  const board = parsedBoard.map(({ rank, suit }) => rank + CANONICAL_SUITS[suitOrder.indexOf(suit)]!)
  const suitMap = SUITS.map((suit) => SUITS.indexOf(suitOrder[CANONICAL_SUITS.indexOf(suit)]!))
  const canonicalSuitToOriginal = parsedBoard.length && suitMap.some((suit, index) => suit !== index) ? suitMap : undefined
  const position = simulateHandProgression({ ...query, depth: depthBb, board: rawBoard, playersCount: profile.seats.length })
  const invalid = [position.preflop, position.flop, position.turn, position.river].find((round) => round.invalidAction)?.invalidAction
  if (invalid) throw new Error(`当前行动路径含非法动作 ${invalid}。`)
  if (position.preflop.disallowedOpeningLimp) {
    throw new Error(`${position.preflop.disallowedOpeningLimp} 在此牌桌不能首入跟注。`)
  }
  const street = streetName === 'preflop' ? 0 : POSTFLOP.indexOf(streetName) + 1
  const actor = position.actorPos === null ? -1 : profile.seats.indexOf(position.actorPos)
  if (actor < 0 || (street ? !position.preflop.readyForFlop : position.preflop.closed)) {
    throw new Error('当前行动路径没有可验证的待决策节点。')
  }

  const steps: string[] = []
  const addAction = (pos: string, kind: string, committedBb: number) => {
    const seat = profile.seats.indexOf(pos)
    const aggressive = kind === 'bet' || kind === 'raise' || kind === 'allin'
    steps.push(`act ${seat} ${aggressive ? `raise:${Math.round(committedBb * CHIPS_PER_BB)}` : kind}`)
  }
  for (const step of position.preflop.steps) addAction(step.pos, step.kind, step.committedAfter)
  for (const [index, name] of POSTFLOP.entries()) {
    if (index >= street) break
    if (index > 0 && !position[POSTFLOP[index - 1]!].closed) throw new Error('本街行动结束后才能发下一张公共牌。')
    const seen = index === 0 ? board.slice(0, 3) : board.slice(index + 2, index + 3)
    steps.push(`${name} ${seen.join(' ')}`)
    for (const step of position[name].steps) addAction(step.pos, step.kind, step.committedAfterBb)
  }

  const nl25Limp = profile.id === NL25_LIMP_PROFILE
  const manual = new Set(Object.keys(seatRanges).filter(pos => seatRanges[pos]?.trim()))
  const effective = { ...seatRanges }
  if (profile.variant === 'nlhe') {
    for (const pos of position.currentActivePositions) {
      if (!manual.has(pos)) effective[pos] = conditionStudyHoldemRange(
        defaultStudyHoldemRange(position.preflop, pos, query), position, position.street, pos)
    }
  }
  const overrides = manualStudyHands(profile, position, effective, rawBoard, canonicalSuitToOriginal, rangeSource)
  const calibratedOpening = !manual.size && nl25Limp && depthBb === 30 && !steps.length
  const forced = createInitialForcedSeats(profile, depthBb, CHIPS_PER_BB)
  const ranges = studyRanges(profile, position, board, overrides, manual)
  if (backend === 'vanilla' || backend === 'cfr_plus' || backend === 'dcfr') {
    for (const pos of position.currentActivePositions) {
      const index = profile.seats.indexOf(pos)
      if (ranges.hands[index]!.length) continue
      if (profile.variant !== 'nlhe') throw new StudySeatRangeError(
        `完整枚举需要为 ${pos} 指定奥马哈底牌范围。`, `Enter an explicit Omaha range for ${pos} to enumerate the tree.`)
      ranges.hands[index] = parseRange('*', cards(board.join(''))).map(({ a, b, w }) =>
        ({ cards: [cardText(a), cardText(b)], weight: w }))
    }
  }
  const seats = forced.seats.map((seat, i) => ({ ...seat, hands: ranges.hands[i]! }))
  const sixMaxHoldem = profile.variant === 'nlhe' && profile.seats.length === 6
  const preflopMenu: StreetTreeSpec = {
    // A six-handed Hold’em 3-bet must account for a possible 4-bet.
    maxRaises: nl25Limp || profile.seats.length < 6 || sixMaxHoldem ? 3 : 2,
    bets: [],
    raises: nl25Limp ? [{ kind: 'bb', bb: 8 }, ALL_IN]
      : [{ kind: 'pot', fraction: .75 }, ...(profile.seats.length >= 8 ? [] : [ALL_IN])],
  }
  if (profile.id === NL25_SB_COMPLETE_PROFILE) preflopMenu.maxRaises = 3

  // The current street's menu is a function of its entry state. Visiting a
  // bet, raise or fold cannot add a new reply to the tree that priced it.
  const current = street ? position[POSTFLOP[street - 1]!] : undefined
  const holdEm = profile.variant === 'nlhe'
  const shortTable = (current?.seats.length ?? 0) <= 4
  const percentages = holdEm ? DEFAULT_HOLDEM_BET_PCTS : [50, 100]
  const openingSizes = current ? percentages.map((pct) => ({
    kind: 'bb' as const, bb: postflopCommitmentTarget(`B${pct}`, Infinity, 0, current.startPotBb),
  })) : []
  const streetMenu: StreetTreeSpec = {
    // The opening bet also counts toward the native cap. In no-limit Hold’em,
    // stacks and the minimum raise determine when reraising ends.
    maxRaises: holdEm ? null : 2,
    bets: [...openingSizes, ...(holdEm && street === 3 ? [ALL_IN] : [])],
    raises: [...(holdEm ? [{ kind: 'minraise' } as const] : []), { kind: 'pot', fraction: .75 }, ...(holdEm && (street === 3 || shortTable) ? [ALL_IN] : [])],
  }
  const continuation: StreetTreeSpec = { maxRaises: 1, bets: [{ kind: 'pot', fraction: .66 }], raises: [] }
  const facingPreflopRaise = !street && sixMaxHoldem && position.preflop.raisesCount > 0 && position.currentActivePositions.length > 2
  const defaultIterations = facingPreflopRaise ? 96 : calibratedOpening ? 64 : !holdEm ? 32 : street === 1 && (current?.seats.length ?? 0) >= 3 ? 16 : 48
  const iterationBudget = iterations ?? defaultIterations
  const sizing = (index: number) => index === street ? streetMenu
    : street > 0 && index > street && shortTable ? continuation : CHECKDOWN
  const model = emitProfileGtoModel({
    profileId: profile.id, depthBb, chipsPerBb: CHIPS_PER_BB, seats, algorithm, spotBackend: backend, threads: 1,
    iterations: iterationBudget,
    maxNodes: 'unlimited', maxDepth: 128, maxWork: 0, maxJointHands: 25_000,
    preflopSizes: !street && position.preflop.raisesCount === 0 ? studyPreflopSizes(profile, actor) : [],
    streetOverrides: { 0: preflopMenu, 1: sizing(1), 2: sizing(2), 3: sizing(3) },
  })
  const seatTarget = !street && !calibratedOpening && holdEm && profile.format === 'cash' ? requestedSeatTarget : undefined
  if (seatTarget !== undefined && (!Number.isFinite(seatTarget) || seatTarget < 0)) throw new Error('Invalid response gain target')
  const target = street > 0 && requestedTarget != null ? requestedTarget : undefined
  if (target !== undefined && (!Number.isFinite(target) || target < 0)) throw new Error('Invalid NashConv target')
  const sampled = backend === undefined || backend === 'mccfr'
  const trace = [profile.buttonIndex, profile.smallBlindIndex, profile.bigBlindIndex,
    Math.round(profile.smallBlindBb * CHIPS_PER_BB), Math.round(profile.bigBlindBb * CHIPS_PER_BB),
    street, actor, steps.length, ...steps, 0, ...(target === undefined ? [] : ['target_nash_conv', target]),
    ...(seatTarget === undefined ? [] : ['target_max_seat_gain', seatTarget]), ...(sampled ? [calibratedOpening ? 'sampled_preflop' : 'sampled_study'] : []),
  ].join(' ')
  const holeCount = holdEm ? 2 : profile.variant === 'plo5' ? 5 : 4
  const fullCombos = holdemCombos(board.length, holeCount)
  return {
    iterationBudget, nashConvTarget: target, maxSeatGainTarget: seatTarget, variant: profile.variant, actorPos: profile.seats[actor]!, villainPos: position.villainPos,
    potType: position.potType, model, trace, canonicalSuitToOriginal, sampledOpening: sampled && calibratedOpening || undefined,
    sampledStudy: sampled && !calibratedOpening || undefined, conditionedActions: ranges.conditionedActions,
    actorRangeClasses: holdEm ? countHoldemRangeClasses(ranges.hands[actor]!, board) : undefined,
    combinationsBySeat: Object.fromEntries(profile.seats.map((pos, i) => [
      pos, ranges.hands[i]!.length || (position.currentActivePositions.includes(pos) ? fullCombos : 0),
    ])),
  }
}
