import { ranks, deck, parseRange, cards, handClass, cardText, score } from '../../../../../data/public/poker.js'
import type { TrainerSettings } from '../settings/model.ts'
import type { SpotSolutionPayload } from '../../types.ts'
import type { GtoFlopReportRow, GtoSpotAction } from '../../../../../data/public/gto-library-types.ts'
import { getTrainerActionMix, lookupHandStrategy } from './grading.ts'
import { analyzePreflopActions, inferPlayersCountFromGametype, derivePreflopRangeForSeat } from '../../../../../data/public/hand-progression.ts'

export function classifyFlopBoard(board3: string[]): {
  suitClass: 'rainbow' | 'flush_draw' | 'monotone'
  pairClass: 'unpaired' | 'paired' | 'trips'
  connClass: 'disconnected' | 'oesd' | 'connected'
  highCard: string
  midCard: string
  lowCard: string
} {
  const rankVals = board3
    .map((c) => 14 - ranks.indexOf(c[0] ?? '2'))
    .sort((a, b) => b - a)
  const rankChars = rankVals.map((v) => ranks[14 - v] ?? '2')
  const suits = new Set(board3.map((c) => c[1]))
  const suitClass = suits.size === 1 ? 'monotone' : suits.size === 2 ? 'flush_draw' : 'rainbow'
  const uniq = new Set(rankVals)
  const pairClass = uniq.size === 1 ? 'trips' : uniq.size === 2 ? 'paired' : 'unpaired'
  const span = rankVals[0] - rankVals[2]
  const straightable = (uniq.size >= 2 && span <= 4) || (rankVals.includes(14) && rankVals.filter((r) => r <= 5).length >= 2)
  const connClass =
    pairClass === 'trips'
      ? 'disconnected'
      : rankVals[0] - rankVals[1] <= 2 && rankVals[1] - rankVals[2] <= 2 && straightable
        ? 'connected'
        : straightable || rankVals[0] - rankVals[1] <= 3 || rankVals[1] - rankVals[2] <= 3
          ? 'oesd'
          : 'disconnected'

  return {
    suitClass,
    pairClass,
    connClass,
    highCard: rankChars[0] ?? 'A',
    midCard: rankChars[1] ?? 'K',
    lowCard: rankChars[2] ?? '2',
  }
}

export function boardMatchesFilters(board3: string[], settings: TrainerSettings): boolean {
  if (board3.length < 3) return false
  const info = classifyFlopBoard(board3)
  if (settings.suitClass !== 'all' && info.suitClass !== settings.suitClass) return false
  if (settings.pairClass !== 'all' && info.pairClass !== settings.pairClass) return false
  if (settings.connClass !== 'all' && info.connClass !== settings.connClass) return false
  if (settings.highCard !== 'all' && info.highCard !== settings.highCard) return false
  if (settings.midCard !== 'all' && info.midCard !== settings.midCard) return false
  if (settings.lowCard !== 'all' && info.lowCard !== settings.lowCard) return false
  return true
}

export function dealPracticeBoard(
  settings: TrainerSettings,
  reportRows: GtoFlopReportRow[],
  rand = Math.random,
): string[] {
  if (settings.startSpot === 'preflop') return []
  const targetLen = settings.street === 'river' ? 5 : settings.street === 'turn' ? 4 : 3

  // Respect any user-specified specific board slots first
  const board = Array<string>(targetLen).fill('')
  const used = new Set<string>()
  for (let i = 0; i < targetLen; i++) {
    const slot = settings.specificBoard[i]?.trim()
    if (slot && deck.includes(slot) && !used.has(slot)) {
      board[i] = slot
      used.add(slot)
    }
  }

  // If flop isn't fully pinned and report rows match filters, sample a canonical report flop
  let openFlopSlots = [0, 1, 2].filter((index) => !board[index])
  if (openFlopSlots.length === 3 && reportRows.length > 0) {
    const matching = reportRows.filter((row) => {
      const b3 = [row.flop.slice(0, 2), row.flop.slice(2, 4), row.flop.slice(4, 6)]
      return b3.every((card) => !used.has(card)) && boardMatchesFilters(b3, settings)
    })
    if (matching.length > 0) {
      const picked = matching[Math.min(matching.length - 1, Math.floor(rand() * matching.length))]
      if (picked) {
        for (const index of openFlopSlots) {
          board[index] = picked.flop.slice(index * 2, index * 2 + 2)
          used.add(board[index]!)
        }
        openFlopSlots = []
      }
    }
  }

  // Otherwise try sampling random 3-card flop matching texture filters (bounded attempts)
  if (openFlopSlots.length > 0) {
    const hasRankPin = settings.highCard !== 'all' || settings.midCard !== 'all' || settings.lowCard !== 'all'
    const rankTargets = [settings.highCard, settings.midCard, settings.lowCard]
    const maxAttempts = hasRankPin ? 600 : 250
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const temp = board.slice(0, 3)
      const open = [...openFlopSlots]
      const tempSet = new Set(used)
      if (hasRankPin && openFlopSlots.length === 3) {
        for (const reqR of rankTargets) {
          if (reqR !== 'all') {
            const matchingDeck = deck.filter((c) => c[0] === reqR && !tempSet.has(c))
            if (matchingDeck.length > 0) {
              const c = matchingDeck[Math.floor(rand() * matchingDeck.length)]!
              temp[open.shift()!] = c
              tempSet.add(c)
            }
          }
        }
      }
      const avail = deck.filter((c) => !tempSet.has(c))
      for (const slot of open) {
        const idx = Math.floor(rand() * avail.length)
        const c = avail.splice(idx, 1)[0]!
        temp[slot] = c
      }
      if (boardMatchesFilters(temp, settings) || attempt === maxAttempts - 1) {
        board.splice(0, 3, ...temp)
        for (const c of temp) used.add(c)
        break
      }
    }
  }

  // Fill turn / river if street requires 4 or 5 cards
  const avail = deck.filter((c) => !used.has(c))
  for (let i = 3; i < targetLen; i++) {
    if (board[i]) continue
    const idx = Math.floor(rand() * avail.length)
    board[i] = avail.splice(idx, 1)[0]!
  }

  return board
}

function matchesHandType(hc: string, type: TrainerSettings['handType']): boolean {
  if (type === 'all') return true
  if (type === 'pairs') return hc.length === 2
  if (type === 'suited_aces') return hc[0] === 'A' && hc.endsWith('s')
  if (type === 'suited_broadway') return hc.endsWith('s') && 'AKQJT'.includes(hc[0] ?? '') && 'AKQJT'.includes(hc[1] ?? '')
  if (type === 'offsuit_broadway') return hc.endsWith('o') && 'AKQJT'.includes(hc[0] ?? '') && 'AKQJT'.includes(hc[1] ?? '')
  if (type === 'suited_connectors') {
    if (!hc.endsWith('s')) return false
    const i0 = ranks.indexOf(hc[0] ?? '')
    const i1 = ranks.indexOf(hc[1] ?? '')
    return Math.abs(i0 - i1) === 1
  }
  return true
}

export function dealHeroHand(
  settings: TrainerSettings,
  spot: SpotSolutionPayload,
  boardCards: string[],
  rand = Math.random,
): string[] {
  const omaha = /^PLO[45]/i.test(spot.gametype)
  const holeCount = omaha ? Number(spot.gametype[3]) : 2
  const blocked = new Set(boardCards)
  const manualSet = settings.handsMode === 'manual' && settings.manualHands.length > 0 ? new Set(settings.manualHands) : null

  const minFreq = Math.min(settings.freqMin, settings.freqMax) / 100
  const maxFreq = Math.max(settings.freqMin, settings.freqMax) / 100

  type Candidate = { hole: string[]; weight: number; evDelta: number }
  const candidates: Candidate[] = []
  const allCombos: Array<{ combo: string; hand: string; probs: Record<string, number>; actionEvs: Record<string, number>; reach: number }> = []
  const seenHands = new Set<string>()

  for (const c of spot.combos) {
    if (blocked.has(c.combo.slice(0, 2)) || blocked.has(c.combo.slice(2, 4)) ||
      !getTrainerActionMix(spot.actions, c.probs)) continue
    allCombos.push({ combo: c.combo, hand: c.hand, probs: c.probs, actionEvs: c.actionEvs, reach: c.weight })
    seenHands.add(c.hand)
  }

  // Some stored spots provide only class-level strategies.
  for (const { a, b } of omaha ? [] : parseRange(spot.heroInputRange ?? '*', cards(boardCards.join('')))) {
    const hc = handClass(a, b)
    if (seenHands.has(hc) || (manualSet && !manualSet.has(hc))) continue
    const cell = spot.matrix[hc]
    if (!cell || !getTrainerActionMix(spot.actions, cell.probs)) continue
    allCombos.push({ combo: cardText(a) + cardText(b), hand: hc, probs: cell.probs, actionEvs: cell.actionEvs, reach: cell.reach })
  }

  for (const item of allCombos) {
    const hole = item.combo.match(/../g) ?? []
    if (hole.length !== holeCount || new Set(hole).size !== holeCount || hole.some(card => blocked.has(card))) continue
    if (manualSet && !manualSet.has(item.hand)) continue
    if (settings.handsMode === 'hand_type' && !matchesHandType(item.hand, settings.handType)) continue

    const playFreq = 1 - (item.probs.F ?? 0)
    if (playFreq < minFreq - 0.001 || playFreq > maxFreq + 0.001) continue

    const evs = Object.values(item.actionEvs).sort((a, b) => b - a)
    const evDelta = evs.length >= 2 ? Math.abs(evs[0]! - evs[1]!) : 1
    if (settings.handsMode === 'close_decisions' && evDelta > 0.45) continue

    candidates.push({
      hole,
      weight: Math.max(0.05, item.reach),
      evDelta,
    })
  }

  if (candidates.length === 0) throw new Error('当前节点没有符合筛选且有策略数据的手牌。请调整手牌筛选或输入范围。')

  if (settings.handsMode === 'close_decisions') {
    candidates.sort((a, b) => a.evDelta - b.evDelta)
    const topSlice = candidates.slice(0, Math.max(4, Math.ceil(candidates.length * 0.35)))
    const pick = topSlice[Math.floor(rand() * topSlice.length)]!
    return pick.hole
  }

  const totalW = candidates.reduce((s, c) => s + c.weight, 0)
  let r = rand() * totalW
  for (const c of candidates) {
    r -= c.weight
    if (r <= 0) return c.hole
  }
  const last = candidates[candidates.length - 1]!
  return last.hole
}

export function deriveTrainerDefaultRange(pos: string, potType: string, isPreflop: boolean): string {
  if (isPreflop && (potType === 'RFI' || potType === 'SRP' || potType === 'limp' || potType === 'iso')) {
    return '*'
  }
  if (potType === '4bet' || potType === '5bet') {
    return 'AA,KK,QQ,JJ,TT,AKs,AQs,A5s,A4s,AKo'
  }
  if (potType === '3bet') {
    return 'AA,KK,QQ,JJ,TT,99,88,77,AKs,AQs,AJs,ATs,A5s,A4s,KQs,KJs,QJs,JTs,T9s,98s,AKo,AQo'
  }
  if (potType === 'limp' || potType === 'iso') {
    return 'TT,99,88,77,66,55,44,33,22,AJs,ATs,A9s,A8s,A7s,A6s,A5s,A4s,A3s,A2s,KQs,KJs,KTs,K9s,QJs,QTs,Q9s,JTs,J9s,T9s,98s,87s,76s,65s,54s,AQo,AJo,ATo,KQo,KJo,QJo,JTo'
  }
  if (pos === 'UTG' || pos === 'HJ') {
    return 'AA,KK,QQ,JJ,TT,99,88,77,66,AKs,AQs,AJs,ATs,A5s,A4s,KQs,KJs,KTs,QJs,QTs,JTs,T9s,98s,AKo,AQo,AJo,KQo'
  }
  if (pos === 'BB') {
    return 'JJ,TT,99,88,77,66,55,44,33,22,AQs,AJs,ATs,A9s,A8s,A7s,A6s,A5s,A4s,A3s,A2s,KQs,KJs,KTs,K9s,K8s,QJs,QTs,Q9s,JTs,J9s,T9s,T8s,98s,87s,76s,65s,54s,AQo,AJo,ATo,KQo,KJo,QJo,JTo'
  }
  return 'AA,KK,QQ,JJ,TT,99,88,77,66,55,44,33,22,AKs,AQs,AJs,ATs,A9s,A8s,A7s,A6s,A5s,A4s,A3s,A2s,KQs,KJs,KTs,K9s,QJs,QTs,Q9s,JTs,J9s,T9s,98s,87s,76s,65s,54s,AKo,AQo,AJo,ATo,KQo,KJo,QJo'
}

export function getTrainerInputRanges(params: {
  gametype: string
  depth: string
  preflopActions: string
  board?: string
  actorPos: string
  villainPos: string
  potType: string
  heroRange?: string
  villainRange?: string
}): { heroRange: string; villainRange: string } {
  const board = cards(params.board ?? '')
  const isPreflop = board.length < 3
  const preflop = isPreflop ? undefined : analyzePreflopActions(
    params.preflopActions, inferPlayersCountFromGametype(params.gametype), Number(params.depth), params.gametype,
  )
  const rangeForSeat = (position: string, override?: string) => {
    const raw = override?.trim()
    if (raw) {
      if (!parseRange(raw, board).length) throw new Error(`${position} 范围没有权重大于零且未被公共牌阻挡的组合。`)
      return raw
    }
    return preflop?.readyForFlop && !preflop.invalidAction && preflop.activePositions.includes(position)
      ? derivePreflopRangeForSeat(preflop, position)
      : deriveTrainerDefaultRange(position, params.potType, isPreflop)
  }

  return {
    heroRange: rangeForSeat(params.actorPos, params.heroRange),
    villainRange: rangeForSeat(params.villainPos, params.villainRange),
  }
}

export function dealVillainHand(
  boardCards: string[],
  heroHole: readonly string[],
  randOrRange: (() => number) | string = Math.random,
  randArg = Math.random,
): [string, string] {
  const rangeStr = typeof randOrRange === 'string' ? randOrRange : ''
  const rand = typeof randOrRange === 'function' ? randOrRange : randArg
  const blockedCards = new Set([...boardCards, ...heroHole])
  if (rangeStr.trim()) {
    try {
      const blockedIndices = cards([...blockedCards].join(' ')) as number[]
      const parsed = parseRange(rangeStr, blockedIndices)
      if (parsed.length > 0) {
        const totalW = parsed.reduce((s, c) => s + c.w, 0)
        let r = rand() * totalW
        for (const c of parsed) {
          r -= c.w
          if (r <= 0) return [deck[c.a]!, deck[c.b]!]
        }
        const last = parsed[parsed.length - 1]!
        return [deck[last.a]!, deck[last.b]!]
      }
    } catch {}
  }
  const live = deck.filter((c) => !blockedCards.has(c))
  const i1 = Math.floor(rand() * live.length)
  const c1 = live.splice(i1, 1)[0] ?? 'Qh'
  const i2 = Math.floor(rand() * live.length)
  const c2 = live.splice(i2, 1)[0] ?? 'Jd'
  return [c1, c2]
}

export function sampleSpotActionForHand(
  spot: SpotSolutionPayload,
  hole: readonly string[],
  rand = Math.random,
): GtoSpotAction | null {
  if (spot.actions.length === 0) return null
  const { probs } = lookupHandStrategy(spot, hole)
  let sum = 0
  const weights = spot.actions.map((a) => {
    const p = Math.max(0, Number(probs[a.code] ?? a.totalFreq ?? 0))
    sum += p
    return p
  })
  if (sum <= 0) {
    sum = 0
    for (let i = 0; i < spot.actions.length; i++) {
      const tf = Math.max(0, Number(spot.actions[i]!.totalFreq ?? 0))
      weights[i] = tf
      sum += tf
    }
  }
  if (sum <= 0) return spot.actions[0]!
  let target = rand() * sum
  for (let i = 0; i < spot.actions.length; i++) {
    const weight = weights[i]!
    if (weight <= 0) continue
    target -= weight
    if (target <= 0) return spot.actions[i]!
  }
  return spot.actions[spot.actions.length - 1]!
}

export function dealRandomCardExcluding(used: Set<string>, rand = Math.random): string {
  const pool = deck.filter((c) => !used.has(c))
  if (pool.length === 0) return '2c'
  return pool[Math.floor(rand() * pool.length)]!
}

export function evaluateShowdownWinner(
  boardCards: string[],
  heroHole: readonly string[],
  villainHole: readonly string[],
): 'hero' | 'villain' | 'tie' {
  const b = cards(boardCards.join('')) as number[]
  const h = cards(heroHole.join('')) as number[]
  const v = cards(villainHole.join('')) as number[]
  if (h.length < 2 || v.length < 2) return 'tie'
  if (b.length >= 5) {
    const hs = score([...b.slice(0, 5), h[0]!, h[1]!])
    const vs = score([...b.slice(0, 5), v[0]!, v[1]!])
    return hs > vs ? 'hero' : hs < vs ? 'villain' : 'tie'
  }
  if (b.length < 3) return 'tie'
  const used = new Set([...b, ...h, ...v])
  const remaining = Array.from({ length: 52 }, (_, i) => i).filter((c) => !used.has(c))
  let heroWins = 0
  let villainWins = 0
  if (b.length === 4) {
    for (const r of remaining) {
      const hs = score([...b, r, h[0]!, h[1]!])
      const vs = score([...b, r, v[0]!, v[1]!])
      if (hs > vs) heroWins++
      else if (vs > hs) villainWins++
    }
  } else {
    // 3-card flop: exact enumeration of all C(45, 2) = 990 two-card runouts
    const evalHero = [b[0]!, b[1]!, b[2]!, 0, 0, h[0]!, h[1]!]
    const evalVil = [b[0]!, b[1]!, b[2]!, 0, 0, v[0]!, v[1]!]
    for (let i = 0; i < remaining.length; i++) {
      const t = remaining[i]!
      evalHero[3] = t
      evalVil[3] = t
      for (let j = i + 1; j < remaining.length; j++) {
        const r = remaining[j]!
        evalHero[4] = r
        evalVil[4] = r
        const hs = score(evalHero)
        const vs = score(evalVil)
        if (hs > vs) heroWins++
        else if (vs > hs) villainWins++
      }
    }
  }
  return heroWins > villainWins ? 'hero' : villainWins > heroWins ? 'villain' : 'tie'
}
