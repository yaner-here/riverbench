import {
  PROFILE_ACTIONS, PROFILE_SIZES, PROFILE_STREETS, REVIEW_STRENGTHS,
  type ProfileReview, type ReviewHand, type ReviewMove, type ReviewNode, type ReviewPattern,
} from './public/decision-profile-types.ts'
import type { ReviewOpportunity, ReviewTrace } from './decision-profile-review-trace.ts'
import type { ProfileHand } from './storage/interfaces.ts'

const MIN_TELL_HANDS = 12
const EXACT_NODES_PER_STREET = 12
const COHORTS_PER_PATTERN = 12
const POSTFLOP = ['flop', 'turn', 'river'] as const
const strengthIndex = (item: ReviewOpportunity) => REVIEW_STRENGTHS.indexOf(item.decision.strength)

export function wilson(hits: number, total: number): [number, number] {
  const rate = hits / total
  const shift = 1.96 ** 2 / total
  const center = (rate + shift / 2) / (1 + shift)
  const radius = 1.96 * Math.sqrt((rate * (1 - rate) + shift / 4) / total) / (1 + shift)
  return [Math.max(0, center - radius), Math.min(1, center + radius)]
}

interface NodeEntry {
  opportunity: ReviewOpportunity
  hand: ReviewHand
  opportunities: ReviewOpportunity[]
}

type NodeContext = Omit<ReviewNode, 'branches' | 'drawCounts' | 'matchups' | 'opponentCount' | 'results' | 'focus' | 'comparison' | 'continuation'>
interface NodeGroup {
  context: NodeContext
  entries: Map<string, NodeEntry>
  legal: number[]
}

function depthLabel(trace: ReviewTrace, live: string[]) {
  const hero = trace.hand.hero
  const opponents = live.filter((player) => player !== hero)
  const stacks = trace.startingDepth
  if (!stacks || live.some((player) => !stacks.has(player))) return '起始深度未知'
  const depth = Math.min(stacks.get(hero)!, Math.max(...opponents.map((opponent) => stacks.get(opponent)!)))
  if (depth < 25) return '<25 BB'
  if (depth < 50) return '25–<50 BB'
  if (depth < 100) return '50–<100 BB'
  return '≥100 BB'
}

function matchPattern(opportunity: ReviewOpportunity, prefix: ReviewMove[], hero: string): ReviewPattern | null {
  if (opportunity.relativePosition !== 'IP') return null
  const [villain] = opportunity.live
  const onStreet = (street: ReviewMove['street']) => prefix.filter((move) => move.street === street)
  const matches = (street: ReviewMove['street'], ...moves: Array<[string, ReviewMove['action']]>) => {
    const recorded = onStreet(street)
    return recorded.length === moves.length && moves.every(([player, action], index) =>
      recorded[index].player === player && recorded[index].action === action)
  }

  if (opportunity.street === 'flop' && matches('flop', [villain, 'check'])) {
    const preflop = onStreet('preflop')
    const raises = preflop.filter(({ action }) => action === 'raise')
    const lastCall = preflop.findLast(({ action }) => action === 'call')
    if (raises.length === 2 && raises[0].player === hero && raises[1].player === villain && lastCall?.player === hero) return 'ip-calls-3bet-check'
    if (raises.length === 2 && raises[0].player === villain && raises[1].player === hero && lastCall?.player === villain) return 'ip-3bet-called-check'
  }
  if (!matches('flop', [villain, 'check'], [hero, 'bet'], [villain, 'call'])) return null
  if (opportunity.street === 'turn' && matches('turn', [villain, 'check'])) return 'ip-turn-bet-call-check'
  if (opportunity.street === 'river' && matches('turn', [villain, 'check'], [hero, 'check'])) {
    if (matches('river', [villain, 'check']) || matches('river', [villain, 'bet'])) return 'ip-river-after-check-back'
  }
  return null
}

function makePrefix(prefix: ReviewMove[], hero: string, live: string[]) {
  const otherActors = [...new Set(prefix.filter(({ player }) => player !== hero && !live.includes(player)).map(({ player }) => player))]
  const actors = [hero, ...live.filter((player) => player !== hero), ...otherActors]
  return PROFILE_STREETS.flatMap((street) => {
    const moves = prefix.filter((move) => move.street === street).map(({ player, action }) => ({ actor: actors.indexOf(player), action }))
    return moves.length ? [{ street, moves }] : []
  })
}

function summarizeGroup({ context, entries, legal }: NodeGroup): ReviewNode {
  const rows = [...entries.values()].reverse().sort((a, b) => Number(b.hand.finalPotBb !== null) - Number(a.hand.finalPotBb !== null))
  const drawCounts = REVIEW_STRENGTHS.map(() => [0, 0])
  for (const { opportunity } of rows) drawCounts[strengthIndex(opportunity)][opportunity.decision.draws.length ? 0 : 1]++
  const branches = PROFILE_ACTIONS.flatMap((action, index) => {
    if (!legal[index]) return []
    const items = rows.filter(({ opportunity, hand }) => hand.moves[opportunity.decision.moveIndex].action === action)
    const byStrength = REVIEW_STRENGTHS.map(() => 0)
    const sizes = PROFILE_SIZES.map(() => 0)
    let improved = 0
    const examples = new Map<number, ReviewOpportunity['decision']>()
    for (const { opportunity } of items) {
      const strength = strengthIndex(opportunity)
      const { decision, size } = opportunity
      byStrength[strength]++
      if (size !== null) sizes[size]++
      if (decision.previousStrength && strength < REVIEW_STRENGTHS.indexOf(decision.previousStrength)) improved++
      if (!examples.has(strength)) examples.set(strength, decision)
    }
    return [{ action, byStrength, sizes, improved, examples: [...examples.values()] }]
  })

  const totals = drawCounts.map(([draw, noDraw]) => draw + noDraw)
  let focus: ReviewNode['focus'] = null
  let largestGap = 0.25
  for (const { action, byStrength } of branches) {
    for (const [index, strength] of REVIEW_STRENGTHS.entries()) {
      const total = totals[index]
      const otherTotal = rows.length - total
      if (total < MIN_TELL_HANDS || otherTotal < MIN_TELL_HANDS) continue
      const hits = byStrength[index]
      const otherHits = byStrength.reduce((sum, count) => sum + count, 0) - hits
      const gap = hits / total - otherHits / otherTotal
      if (gap < largestGap) continue
      const interval = wilson(hits, total)
      const otherInterval = wilson(otherHits, otherTotal)
      if (interval[0] <= otherInterval[1]) continue
      focus = { action, strength, hits, total, otherHits, otherTotal, interval, otherInterval }
      largestGap = gap
    }
  }
  const mostCommon = branches.toSorted((a, b) => b.byStrength.reduce((sum, n) => sum + n, 0) - a.byStrength.reduce((sum, n) => sum + n, 0))[0]
  const primary = focus?.action ?? mostCommon.action
  const category = focus?.strength
  const follows = (row: NodeEntry) => row.hand.moves[row.opportunity.decision.moveIndex].action === primary
  const representative = rows.find((row) => follows(row) && row.opportunity.decision.strength === category) ?? rows.find(follows)
  const alternatives = rows.filter((row) => !follows(row))
  const exception = alternatives.find((row) => row.opportunity.decision.strength === representative?.opportunity.decision.strength &&
    row.opportunity.live.some((player) => player !== row.hand.hero && representative?.opportunity.live.includes(player)))
    ?? alternatives.find((row) => row.opportunity.decision.strength === representative?.opportunity.decision.strength)
    ?? alternatives[0]
  const comparison: ReviewNode['comparison'] = []
  if (representative) comparison.push({ role: 'representative', decision: representative.opportunity.decision })
  if (exception) comparison.push({ role: 'exception', decision: exception.opportunity.decision })

  const matchups = new Map<string, ReviewNode['matchups'][number]>()
  const results: ReviewNode['results'] = { wins: 0, losses: 0, even: 0, unknown: 0, netBb: 0, minBb: null, maxBb: null }
  const counts = () => PROFILE_ACTIONS.map(() => 0)
  const continuation = context.pattern === 'ip-turn-bet-call-check' ? {
    total: 0, bet: 0, check: 0, unknown: 0,
    responses: { bet: { counts: counts(), allowed: counts() }, check: { counts: counts(), allowed: counts() } },
  } : null
  for (const { opportunity, hand, opportunities } of rows) {
    const { decision, live } = opportunity
    const net = hand.netBb
    if (net === null) results.unknown++
    else {
      results[net > 0 ? 'wins' : net < 0 ? 'losses' : 'even']++
      results.netBb += net
      results.minBb = Math.min(results.minBb ?? net, net)
      results.maxBb = Math.max(results.maxBb ?? net, net)
    }
    if (live.length === 2) {
      const player = live.find((name) => name !== hand.hero)!
      const matchup = matchups.get(player) ?? { player, hands: 0, counts: PROFILE_ACTIONS.map(() => 0), netBb: null, settled: 0 }
      matchup.hands++
      matchup.counts[PROFILE_ACTIONS.indexOf(hand.moves[decision.moveIndex].action)]++
      if (net !== null) {
        matchup.settled++
        matchup.netBb = (matchup.netBb ?? 0) + net
      }
      matchups.set(player, matchup)
    }
    if (continuation && hand.moves[decision.moveIndex].action === 'check') {
      const next = hand.moves[decision.moveIndex + 1]
      continuation.total++
      if (hand.verifiedMoves > decision.moveIndex + 1 && next?.street === 'river' && next.player !== hand.hero && (next.action === 'check' || next.action === 'bet')) {
        continuation[next.action]++
        const response = opportunities.find(({ decision }) => decision.moveIndex === opportunity.decision.moveIndex + 2)
        if (response) {
          const { counts, allowed } = continuation.responses[next.action]
          counts[PROFILE_ACTIONS.indexOf(hand.moves[response.decision.moveIndex].action)]++
          response.allowed.forEach((legal, index) => { allowed[index] += legal })
        }
      } else continuation.unknown++
    }
  }
  return { ...context, branches, drawCounts, matchups: [...matchups.values()].sort((a, b) => b.hands - a.hands).slice(0, 12),
    opponentCount: matchups.size, results, focus, comparison, continuation }
}

export function buildProfileReview(hands: Array<{ row: ProfileHand; review?: ReviewTrace }>): ProfileReview {
  const groups = new Map<string, NodeGroup>()
  const byId = new Map<string, ReviewHand>()
  let handsWithoutVerifiedNodes = 0
  for (const { row, review } of hands) {
    if (byId.has(row.id)) continue
    if (!review?.opportunities.length) {
      if (review?.hand.board.length || row.board) handsWithoutVerifiedNodes++
      continue
    }
    byId.set(row.id, review.hand)
    for (const opportunity of review.opportunities) {
      const { street, live, pressure, texture, relativePosition, allowed, decision } = opportunity
      const before = review.hand.moves.slice(0, decision.moveIndex)
      const preflopRaises = before.filter(({ street, action }) => street === 'preflop' && action === 'raise').length
      const potType = row.potType || (['Limp', 'SRP', '3-Bet', '4-Bet'][preflopRaises] ?? '5-Bet')
      const pattern = matchPattern(opportunity, before, review.hand.hero)
      const context = { street, format: row.format, tableSize: row.playersCount, position: row.heroPos, relativePosition, potType, straddled: review.straddled,
        depth: depthLabel(review, live), pressure, opponents: live.length - 1 }
      const prefix = makePrefix(before, review.hand.hero, live)
      const add = (node: NodeContext) => {
        const key = JSON.stringify([node, allowed])
        const group = groups.get(key) ?? { context: node, entries: new Map<string, NodeEntry>(), legal: allowed }
        if (!group.entries.has(row.id)) group.entries.set(row.id, { opportunity, hand: review.hand, opportunities: review.opportunities })
        groups.set(key, group)
      }
      add({ ...context, pattern: null, texture, prefix })
      if (pattern) add({ ...context, pattern, texture: null, prefix: [] })
    }
  }

  const ordered = [...groups.values()].sort((a, b) => b.entries.size - a.entries.size)
  const nodes: ReviewNode[] = []
  for (const street of POSTFLOP) {
    const streetGroups = ordered.filter(({ context }) => context.street === street)
    const exact = streetGroups.filter(({ context }) => context.pattern === null).slice(0, EXACT_NODES_PER_STREET)
    const patterns = new Map<string, NodeGroup[]>()
    for (const group of streetGroups) {
      if (!group.context.pattern) continue
      const key = JSON.stringify([group.context.pattern, group.context.pressure])
      const cohorts = patterns.get(key) ?? []
      if (cohorts.length < COHORTS_PER_PATTERN) cohorts.push(group)
      patterns.set(key, cohorts)
    }
    nodes.push(...[...[...patterns.values()].flat(), ...exact].map(summarizeGroup))
  }
  const usedHands = new Set(nodes.flatMap((node) => node.branches.flatMap((branch) => branch.examples.map(({ handId }) => handId))
    .concat(node.comparison.map(({ decision }) => decision.handId))))
  return { nodes, hands: Object.fromEntries([...usedHands].map((id) => [id, byId.get(id)!])), omittedNodes: groups.size - nodes.length, handsWithoutVerifiedNodes }
}
