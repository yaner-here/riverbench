import { CANONICAL_85_FLOPS } from '../../../../../data/public/canonical-flops.ts'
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
  const targetLen = settings.street === 'river' ? 5 : settings.street === 'turn' ? 4 : 3

  const pins = settings.specificBoard.map(card => card.trim())
  const board = pins.slice(0, targetLen)
  const pinned = pins.filter(Boolean)
  if (pinned.some(card => !deck.includes(card)) || new Set(pinned).size !== pinned.length) {
    throw new Error('指定的公共牌包含无效或重复的牌。')
  }
  if (settings.startSpot === 'preflop') return []
  const open = [0, 1, 2].filter(i => !board[i])
  const available = deck.filter(card => !pinned.includes(card))
  const pick = (n: number) => Math.min(n - 1, Math.floor(rand() * n))
  const matches = () => boardMatchesFilters(board.slice(0, 3), settings)
  let found = !open.length && matches()
  if (settings.subset !== 'all' || open.length === 3) {
    const limited = settings.subset !== 'all'
    const source = limited ? CANONICAL_85_FLOPS.slice(0, Number(settings.subset)) : reportRows.map(row => row.flop)
    const fixedFlop = board.slice(0, 3).filter(Boolean)
    const flops = source.map<string[]>(flop => flop.match(/../g) ?? []).filter(cards =>
      cards.length === 3 && new Set(cards).size === 3 && cards.every(card => deck.includes(card) && !pins.slice(3).includes(card)) &&
      fixedFlop.every(card => cards.includes(card)) && boardMatchesFilters(cards, settings))
    if (flops.length) {
      const extras = flops[pick(flops.length)]!.filter(card => !fixedFlop.includes(card))
      open.forEach((slot, i) => { board[slot] = extras[i]! })
      found = true
    } else if (limited) throw new Error('所选翻牌子集中没有同时满足指定公共牌和纹理的牌面。')
  }
  // Shuffle once, then visit combinations without replacement. Even a rare legal flop will be found.
  if (!found && open.length) {
    for (let i = available.length - 1; i > 0; i--) {
      const j = pick(i + 1)
      ;[available[i], available[j]] = [available[j]!, available[i]!]
    }
    const fill = (slot: number, start: number): boolean => {
      if (slot === open.length) return matches()
      for (let j = start; j <= available.length - (open.length - slot); j++) {
        board[open[slot]!] = available[j]!
        if (fill(slot + 1, j + 1)) return true
      }
      return false
    }
    found = fill(0, 0)
  }
  if (!found) throw new Error('指定的公共牌与翻牌筛选条件无法同时满足，请调整花色、牌面或点数。')
  const remaining = available.filter(card => !board.includes(card))
  for (let i = 3; i < targetLen; i++) {
    if (!board[i]) board[i] = remaining.splice(pick(remaining.length), 1)[0]!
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
  opponentRange?: string,
): string[] {
  const omaha = /^PLO[45]/i.test(spot.gametype)
  const holeCount = omaha ? Number(spot.gametype[3]) : 2
  const blocked = new Set(boardCards)
  const opponent = opponentRange && !omaha ? parseRange(opponentRange, cards(boardCards.join(''))) : undefined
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
    const hole: string[] = item.combo.match(/../g) ?? []
    if (hole.length !== holeCount || new Set(hole).size !== holeCount || hole.some(card => blocked.has(card))) continue
    if (opponent && !opponent.some(({ a, b }) => !hole.includes(deck[a]!) && !hole.includes(deck[b]!))) continue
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
    const blockedIndices = cards([...blockedCards].join(' ')) as number[]
    const parsed = parseRange(rangeStr, blockedIndices)
    if (!parsed.length) throw new Error('对手范围中的组合全部被阻挡，请调整范围或底牌。')
    const totalW = parsed.reduce((s, c) => s + c.w, 0)
    let r = rand() * totalW
    for (const c of parsed) {
      r -= c.w
      if (r <= 0) return [deck[c.a]!, deck[c.b]!]
    }
    const last = parsed[parsed.length - 1]!
    return [deck[last.a]!, deck[last.b]!]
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

export function drawTrainerBoardTo(board: string[], target: number, holes: readonly string[], pins: readonly string[] = []) {
  const used = new Set([...holes, ...board, ...pins.filter(Boolean)])
  while (board.length < target) {
    const card = pins[board.length] || dealRandomCardExcluding(used)
    if (holes.includes(card) || board.includes(card)) throw new Error('指定公共牌与已发的牌冲突。')
    used.add(card)
    board.push(card)
  }
}

export function trainerRunoutEquity(
  boardCards: readonly string[], heroHole: readonly string[], villainHole: readonly string[],
): number {
  const dealt = [...boardCards, ...heroHole, ...villainHole]
  if (boardCards.length < 3 || boardCards.length > 5 || heroHole.length !== 2 || villainHole.length !== 2 ||
    dealt.some(card => !deck.includes(card)) || new Set(dealt).size !== dealt.length) {
    throw new Error('权益计算需要三至五张公共牌和两手互不重复的德州底牌。')
  }
  const board = cards(boardCards.join('')) as number[]
  const hero = cards(heroHole.join('')) as number[]
  const villain = cards(villainHole.join('')) as number[]
  const used = new Set([...board, ...hero, ...villain])
  const remaining = Array.from({ length: 52 }, (_, i) => i).filter(c => !used.has(c))
  let potShares = 0
  let runouts = 0
  const visit = (start: number) => {
    if (board.length === 5) {
      const h = score([...board, ...hero])
      const v = score([...board, ...villain])
      potShares += h > v ? 1 : h === v ? .5 : 0
      runouts++
      return
    }
    for (let i = start; i < remaining.length; i++) {
      board.push(remaining[i]!)
      visit(i + 1)
      board.pop()
    }
  }
  visit(0)
  return potShares / runouts
}

export function evaluateShowdownWinner(
  boardCards: string[], heroHole: readonly string[], villainHole: readonly string[],
): 'hero' | 'villain' | 'tie' {
  if (boardCards.length !== 5) throw new Error('摊牌需要五张公共牌。')
  const share = trainerRunoutEquity(boardCards, heroHole, villainHole)
  return share === 1 ? 'hero' : share === 0 ? 'villain' : 'tie'
}
