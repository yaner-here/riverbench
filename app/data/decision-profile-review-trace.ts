import { readHandSeats } from './hand-history-seats.ts'
import { cardText, score } from './public/poker.js'
import { PROFILE_ACTIONS, PROFILE_STREETS, type ReviewDecision, type ReviewHand, type ReviewStrength, type ReviewStreet } from './public/decision-profile-types.ts'
import type { StoredReplayStep } from './public/hand-history-types.ts'
import type { ProfileHand } from './storage/interfaces.ts'

const EPSILON = 1e-6
const CATEGORIES = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺']
const rank = (card: number) => 14 - (card >> 2)

function strengthOnBoard(hole: number[], board: number[]) {
  const value = score([...hole, ...board])
  const boardValue = score(board)
  const category = Math.floor(value / 15 ** 5)
  const primary = Math.floor(value / 15 ** 4) % 15
  const boardRanks = board.map(rank)
  // Strip kickers when deciding whether the hole cards changed the made hand.
  const definingRanks = category === 2 || category === 6 ? 2 : category === 5 ? 5 : 1
  const divisor = 15 ** (5 - definingRanks)
  const personalMade = category > 0 && Math.floor(value / divisor) > Math.floor(boardValue / divisor)
  const strong = personalMade && (category >= 2 || primary >= Math.max(...boardRanks))
  const strength: ReviewStrength = strong ? 'strong' : personalMade || hole.some((card) => rank(card) === 14) ? 'showdown' : 'weak'
  return { category, strength, made: CATEGORIES[category] + (category > 0 && !personalMade ? '（公共牌已有）' : '') }
}

function findDraws(hole: number[], board: number[], category: number): string[] {
  if (board.length === 5) return []
  const draws: string[] = []
  const known = [...hole, ...board]
  if (category < 5 && [0, 1, 2, 3].some((suit) =>
    hole.some((card) => card % 4 === suit) && known.filter((card) => card % 4 === suit).length === 4,
  )) draws.push('同花听牌')
  if (category < 4) {
    const withAceLow = (values: number[]) => new Set(values.flatMap((value) => value === 14 ? [1, 14] : [value]))
    const ranks = withAceLow(known.map(rank))
    const publicRanks = withAceLow(board.map(rank))
    const outs = new Set<number>()
    for (let low = 1; low <= 10; low++) {
      const window = Array.from({ length: 5 }, (_, index) => low + index)
      const missing = window.filter((value) => !ranks.has(value))
      if (missing.length === 1 && window.some((value) => ranks.has(value) && !publicRanks.has(value))) {
        outs.add(missing[0] === 1 ? 14 : missing[0])
      }
    }
    if (outs.size) draws.push(outs.size === 1 ? '单卡点顺子听牌' : '多卡点顺子听牌')
  }
  return draws
}

export interface ReviewOpportunity {
  decision: ReviewDecision
  street: ReviewStreet
  live: string[]
  allowed: number[]
  size: number | null
  relativePosition: 'IP' | 'OOP' | ''
  texture: string
  pressure: string
}

export function createReviewTrace(hand: ProfileHand, steps: StoredReplayStep[], hole: number[], board: number[], bb: number) {
  const raw = hand.rawText ?? ''
  const header = raw.split(/^\*\*\* HOLE CARDS \*\*\*/im, 1)[0]
  const actionPlayers = new Set(steps.map((step) => step?.player))
  const seats = readHandSeats(header, actionPlayers)
  const initial = new Map(seats.filter(({ chips }) => Number.isFinite(chips) && chips > 0).map(({ name, chips }) => [name, chips / bb]))
  const button = Number(header.match(/Seat\s+#(\d+)\s+is\s+the\s+button/i)?.[1])
  const smallBlind = steps.find((step) => step?.type === 'small-blind')?.player
  const seatOrder = seats.length === 2 && !seats.some(({ seatNum }) => seatNum === button)
    ? seats.toSorted((a, b) => Number(a.name === smallBlind) - Number(b.name === smallBlind))
    : seats.toSorted((a, b) => Number(a.seatNum <= button) - Number(b.seatNum <= button) || a.seatNum - b.seatNum)
  const hasOrder = Number.isFinite(button) || (seats.length === 2 && Boolean(smallBlind))
  const invested = new Map<string, number>()
  const summaryPot = raw.match(/^Total pot [\$€£]?([\d,.]+)/im)
  const total = summaryPot ? Number(summaryPot[1].replace(/,/g, '')) / bb : null
  const hero = hand.heroNickname
  const result: ReviewHand = {
    label: hand.externalHandId || hand.id, tournamentId: header.match(/\bTournament\s+#([\w-]+)/i)?.[1] ?? null,
    hero, hole: hole.map(cardText), board: board.map(cardText), moves: [], verifiedMoves: 0,
    shown: steps.filter((step) => step?.type === 'show' && step.player !== hero && step.shownCards?.length === 2)
      .map((step) => ({ player: step.player, cards: step.shownCards! })),
    finalPotBb: total !== null && Number.isFinite(total) ? total : null,
    netBb: steps.some((step) => step?.type === 'collect') ? hand.winLossBb ?? null : null,
  }
  const opportunities: ReviewOpportunity[] = []
  const livePlayers = (folded: ReadonlySet<string>) => seatOrder.map(({ name }) => name).filter((player) => !folded.has(player))
  let valid = hasOrder && seats.length === hand.playersCount && new Set(seats.map(({ name }) => name)).size === seats.length
  let previousPlayer: string | undefined

  function pendingPlayers(folded: ReadonlySet<string>, allIn: ReadonlySet<string>, acted: ReadonlySet<string>, contributions: ReadonlyMap<string, number>, bet: number) {
    const live = livePlayers(folded)
    const able = live.filter((player) => !allIn.has(player))
    if (live.length < 2) return []
    return able.filter((player) => bet - (contributions.get(player) ?? 0) > EPSILON || (able.length > 1 && !acted.has(player)))
  }

  return {
    hand: result, opportunities,
    straddled: steps.some((step) => step?.street === 'preflop' && step.type === 'straddle'),
    startingDepth: initial.has(hero) ? initial : null,
    nextStreet(current: number, next: number, folded: ReadonlySet<string>, allIn: ReadonlySet<string>, acted: ReadonlySet<string>, contributions: ReadonlyMap<string, number>, bet: number) {
      if (current >= 0 && (next !== current + 1 || pendingPlayers(folded, allIn, acted, contributions, bet).length)) valid = false
      if (current < 0 && next !== 0) valid = false
      previousPlayer = undefined
    },
    recordOpeningBlind(player: string) {
      if (!result.moves.length) previousPlayer = player
    },
    move(event: ReviewHand['moves'][number], street: number, committed: number, target: number, bet: number,
      folded: ReadonlySet<string>, allIn: ReadonlySet<string>, acted: ReadonlySet<string>, contributions: ReadonlyMap<string, number>) {
      const { player, action, paidBb } = event
      const call = Math.max(0, bet - committed)
      if (!seats.some(({ name }) => name === player) || folded.has(player) || allIn.has(player) ||
          (action === 'check' && call > EPSILON) || (action === 'fold' && call <= EPSILON) ||
          (action === 'call' && (call <= EPSILON || paidBb === null || paidBb > call + EPSILON || (!event.allIn && paidBb < call - EPSILON))) ||
          (action === 'bet' && (bet > EPSILON || target <= EPSILON)) ||
          (action === 'raise' && (event.raiseToBb === null || target <= bet + EPSILON))) valid = false
      if (valid && (street > 0 || previousPlayer !== undefined)) {
        const pending = pendingPlayers(folded, allIn, acted, contributions, bet)
        const order = seatOrder.map(({ name }) => name)
        const start = previousPlayer === undefined ? 0 : order.indexOf(previousPlayer) + 1
        const expected = [...order.slice(start), ...order.slice(0, start)].find((name) => pending.includes(name))
        if (player !== expected) valid = false
      }
      result.moves.push(event)
      if (valid) result.verifiedMoves++
      previousPlayer = player
      return valid
    },
    pay(player: string, bb: number) {
      invested.set(player, (invested.get(player) ?? 0) + bb)
    },
    decision(street: number, folded: ReadonlySet<string>, allowed: number[], size: number | null, callBb: number, texture: string) {
      const live = livePlayers(folded)
      const visible = board.slice(0, street + 2)
      const { strength, made, category } = strengthOnBoard(hole, visible)
      const remainingStacks = live.flatMap((player) => {
        const start = initial.get(player)
        if (start === undefined) return []
        return [{ player, bb: Math.max(0, start - (invested.get(player) ?? 0)) }]
      })
      const heroBb = remainingStacks.find(({ player }) => player === hero)?.bb
      const contestable = remainingStacks.filter(({ player }) => player !== hero)
      const effectiveBb = heroBb !== undefined && remainingStacks.length === live.length
        ? Math.min(heroBb, Math.max(0, ...contestable.map(({ bb }) => bb))) : null
      const canPutInMore = (heroBb === undefined || heroBb > callBb + EPSILON) &&
        (remainingStacks.length < live.length || contestable.some(({ bb }) => bb > EPSILON))
      const legal = allowed.map((value, index) => index >= 3 && !canPutInMore ? 0 : value)
      const move = result.moves.at(-1)!
      if (!legal[PROFILE_ACTIONS.indexOf(move.action)]) return
      const previous = street > 1 ? strengthOnBoard(hole, visible.slice(0, -1)) : null
      const decision: ReviewDecision = {
        handId: hand.id, moveIndex: result.moves.length - 1, strength, made,
        draws: findDraws(hole, visible, category), previousStrength: previous?.strength ?? null, previousMade: previous?.made ?? null,
        remainingStacks, effectiveBb, callBb: heroBb === undefined ? callBb : Math.min(heroBb, callBb),
      }
      const ratio = move.potBb > EPSILON ? decision.callBb / move.potBb : 0
      const pressure = callBb <= EPSILON ? '无需跟注' : ratio < 1 / 3 ? '< ⅓ 池' : ratio < 2 / 3 ? '⅓–⅔ 池' : '≥ ⅔ 池'
      opportunities.push({
        decision, street: PROFILE_STREETS[street] as ReviewStreet, live, allowed: legal, size, texture, pressure,
        relativePosition: live.length === 2 ? (live[0] === hero ? 'OOP' : 'IP') : '',
      })
    },
  }
}

export type ReviewTrace = ReturnType<typeof createReviewTrace>
