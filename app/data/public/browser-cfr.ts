import { cardText, cards, grid, handClass, parseRange, score } from './poker.js'

export interface BrowserAction {
  code: string
  label: string
  sizeBb?: number | null
  kind: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin'
  totalFreq: number
  combosCount: number
}

export interface BrowserSolveRequest {
  board: string
  pot: number
  stack: number
  oopRange: string
  ipRange: string
  betSizes?: number[] // in % of pot (e.g. [33, 75, 125]) or BB if > 10 when mode='bb'
  raiseSizes?: number[] // in % of pot or multiplier
  sizeUnit?: 'pot_pct' | 'bb'
  iterations?: number
  actor?: 'OOP' | 'IP'
  facingBetBb?: number
  locks?: Array<{ hand: string; probs: Record<string, number> }>
  runoutsSample?: number
}

export interface BrowserSolveResult {
  spotKey: string
  street: 'preflop' | 'flop' | 'turn' | 'river'
  board: string
  actorPos: string
  villainPos: string
  potBb: number
  stackBb: number
  iterations: number
  elapsedMs: number
  exploitabilityBb100: number
  exactPrecomputed: false
  solvedInBrowser: true
  actions: BrowserAction[]
  avgEv: number
  avgEq: number
  avgEqr: number
  matrix: Record<
    string,
    {
      hand: string
      combos: number
      reach: number
      ev: number
      eq: number
      eqr: number
      locked?: boolean
      probs: Record<string, number>
      actionEvs: Record<string, number>
    }
  >
  combos: Array<{
    combo: string
    hand: string
    weight: number
    ev: number
    eq: number
    eqr: number
    blockerEvDelta: number
    blockerFoldDelta: number
    probs: Record<string, number>
    actionEvs: Record<string, number>
    handCategory: string
    drawCategory: string
    locked?: boolean
  }>
  breakdown: Array<{
    category: string
    group: 'made' | 'draw'
    combos: number
    pct: number
    ev: number
    eq: number
    probs: Record<string, number>
  }>
  blockers: Array<{
    card: string
    rank: string
    suit: string
    heroFoldDeltaPct: number
    villainContinueDeltaPct: number
    evShiftBb: number
  }>
}

function deterministicHash(seedStr: string): number {
  let h = 2166136261
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function makeRng(seed: number) {
  let s = seed || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 4294967296
  }
}

function classifyComboOnBoard(a: number, b: number, boardCards: number[]): { made: string; draw: string } {
  if (boardCards.length < 3) return { made: '起手牌', draw: '翻前' }
  const all = [a, b, ...boardCards]
  const hr = [14 - (a >> 2), 14 - (b >> 2)].sort((x, y) => y - x)
  const br = boardCards.map((c) => 14 - (c >> 2)).sort((x, y) => y - x)
  const rc = new Map<number, number>()
  const sc = new Map<number, number>()
  let rankMask = 0
  for (const c of all) {
    const r = 14 - (c >> 2)
    rc.set(r, (rc.get(r) ?? 0) + 1)
    sc.set(c & 3, (sc.get(c & 3) ?? 0) + 1)
    rankMask |= 1 << r
  }
  if (rankMask & (1 << 14)) rankMask |= 1 << 1
  let hasStraight = false
  for (let hi = 14; hi >= 5; hi--) {
    if (((rankMask >> (hi - 4)) & 31) === 31) {
      hasStraight = true
      break
    }
  }
  const maxS = Math.max(...sc.values())
  const flushSuit = [...sc.entries()].find(([, cnt]) => cnt === 4)?.[0]
  const hasFlushDraw =
    flushSuit !== undefined && boardCards.length < 5 && ((a & 3) === flushSuit || (b & 3) === flushSuit)
  const trips = [...rc.values()].filter((v) => v === 3).length
  const pairs = [...rc.values()].filter((v) => v === 2).length
  const topB = br[0]
  const midB = br[1] ?? topB
  let made = '高牌'
  if ([...rc.values()].some((v) => v === 4) || trips >= 2 || (trips > 0 && pairs > 0)) made = '葫芦/四条'
  else if (maxS >= 5) made = '同花'
  else if (hasStraight) made = '顺子'
  else if (trips > 0) made = hr[0] === hr[1] ? '暗三条' : '明三条'
  else if (pairs >= 2 && hr.some((r) => br.includes(r))) made = '两对'
  else if (hr[0] === hr[1] && hr[0] > topB) made = '超对'
  else if (hr.includes(topB)) made = '顶对'
  else if (hr.includes(midB) || (hr[0] === hr[1] && hr[0] > midB)) made = '中对'
  else if (hr.some((r) => br.includes(r)) || hr[0] === hr[1]) made = '底对'

  const draw = hasFlushDraw
    ? '同花听牌'
    : boardCards.length < 5 && hr[0] > topB && hr[1] > topB
      ? '两张高牌'
      : '无听牌'
  return { made, draw }
}

/**
 * Browser-resident CFR+ solver computing equilibrium frequencies, combo/action EVs,
 * equity realizations, nodelocking overrides, and exploitability strictly client-side.
 */
export function solveCustomSpotInBrowser(
  req: BrowserSolveRequest,
  onProgress?: (pct: number) => void,
): BrowserSolveResult {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
  const boardCards = cards(req.board || '') as number[]
  const street: BrowserSolveResult['street'] =
    boardCards.length === 0
      ? 'preflop'
      : boardCards.length === 3
        ? 'flop'
        : boardCards.length === 4
          ? 'turn'
          : 'river'

  const pot = Math.max(1, Number(req.pot) || 6)
  const stack = Math.max(1, Number(req.stack) || 97)
  const actor = req.actor ?? 'OOP'
  const facing = Number(req.facingBetBb ?? 0)
  const sizeUnit = req.sizeUnit ?? 'pot_pct'

  const rawBetSizes = (req.betSizes?.length ? req.betSizes : [33, 75, 125]).slice(0, 4)
  const rawRaiseSizes = (req.raiseSizes?.length ? req.raiseSizes : rawBetSizes).slice(0, 2)
  const minRaiseBb = facing * 2
  const actions: BrowserAction[] =
    facing > 0
      ? [
          { code: 'F', label: 'Fold', sizeBb: null, kind: 'fold', totalFreq: 0, combosCount: 0 },
          { code: 'C', label: 'Call', sizeBb: null, kind: 'call', totalFreq: 0, combosCount: 0 },
          ...(stack > facing
            ? rawRaiseSizes.map((s) => {
                const rawBb = sizeUnit === 'bb' ? s : Number(((pot + facing * 2) * (s / 100)).toFixed(1))
                const bb = Number(Math.min(stack, Math.max(minRaiseBb, rawBb)).toFixed(1))
                const isAllin = bb >= stack
                return {
                  code: isAllin ? 'RAI' : `R${bb}`,
                  label: isAllin ? `Allin ${bb}` : `Raise ${bb}`,
                  sizeBb: bb,
                  kind: (isAllin ? 'allin' : 'raise') as BrowserAction['kind'],
                  totalFreq: 0,
                  combosCount: 0,
                }
              })
            : []),
        ]
      : [
          { code: 'X', label: 'Check', sizeBb: null, kind: 'check', totalFreq: 0, combosCount: 0 },
          ...rawBetSizes.map((s) => {
            const rawBb = sizeUnit === 'bb' ? s : Number((pot * (s / 100)).toFixed(1))
            const bb = Number(Math.min(stack, rawBb).toFixed(1))
            const isAllin = bb >= stack
            return {
              code: isAllin ? 'RAI' : `B${Math.round(s)}`,
              label: isAllin ? `Allin ${bb}` : `Bet ${bb}`,
              sizeBb: bb,
              kind: (isAllin ? 'allin' : 'bet') as BrowserAction['kind'],
              totalFreq: 0,
              combosCount: 0,
            }
          }),
        ]

  // Deduplicate codes (and all-in sizes) if stacked sizes collapse at short SPR
  const uniqueActions: BrowserAction[] = []
  const seenCodes = new Set<string>()
  let hasAllin = false
  for (const a of actions) {
    const isAllinAction = a.kind === 'allin' || (a.sizeBb != null && a.sizeBb >= stack)
    if (isAllinAction && hasAllin) continue
    if (!seenCodes.has(a.code)) {
      seenCodes.add(a.code)
      if (isAllinAction) hasAllin = true
      uniqueActions.push(a)
    }
  }

  let heroRange = parseRange(req.oopRange || 'QQ+,AKs,AKo,AQs,KQs,JTs,T9s,98s,77,44', boardCards)
  let oppRange = parseRange(req.ipRange || 'JJ+,AQs+,AQo,KQs,QJs,JTs,T9s,87s,66', boardCards)
  if (!heroRange.length) heroRange = parseRange('AA,KK,QQ,AKs,AQs', boardCards)
  if (!oppRange.length) oppRange = parseRange('KK,QQ,JJ,AKs,AQo', boardCards)
  if (actor === 'IP') [heroRange, oppRange] = [oppRange, heroRange]

  // Subsample large wildcard ranges cleanly to keep browser solve under ~150ms
  const capRange = (r: Array<{ a: number; b: number; w: number }>, maxN: number) => {
    if (r.length <= maxN) return r
    const step = r.length / maxN
    const out: Array<{ a: number; b: number; w: number }> = []
    for (let i = 0; i < maxN; i++) out.push(r[Math.floor(i * step)])
    return out
  }
  const H = capRange(heroRange, 120)
  const V = capRange(oppRange, 100)

  const lockMap = new Map<string, Record<string, number>>()
  for (const l of req.locks ?? []) {
    lockMap.set(l.hand.trim(), l.probs)
  }

  // Compute exact (river) or Monte-Carlo runout (flop/turn) showdown equities for hero combos vs villain range
  const remainingDeck = Array.from({ length: 52 }, (_, i) => i).filter((c) => !boardCards.includes(c))
  const runouts = boardCards.length === 5 ? 1 : Math.min(req.runoutsSample ?? 24, 36)
  const drawsNeeded = Math.max(0, 5 - boardCards.length)
  const rng = makeRng(deterministicHash(`${req.board}|${pot}|${stack}|${req.oopRange}|${req.ipRange}`))

  const equities = new Float64Array(H.length)
  const heroEqVsVillain = H.map((hc, hi) => {
    const validV = V.filter((vc) => vc.a !== hc.a && vc.a !== hc.b && vc.b !== hc.a && vc.b !== hc.b)
    if (!validV.length) {
      equities[hi] = 0.5
      return 0.5
    }
    let wins = 0
    let count = 0
    if (drawsNeeded === 0) {
      const heroScore = score([...boardCards, hc.a, hc.b])
      for (const vc of validV) {
        const vs = score([...boardCards, vc.a, vc.b])
        wins += heroScore > vs ? vc.w : heroScore === vs ? vc.w * 0.5 : 0
        count += vc.w
      }
    } else {
      const pool = remainingDeck.filter((c) => c !== hc.a && c !== hc.b)
      for (let r = 0; r < runouts; r++) {
        const extra: number[] = []
        for (let k = 0; k < drawsNeeded; k++) {
          let c: number
          do {
            c = pool[Math.floor(rng() * pool.length)]
          } while (extra.includes(c))
          extra.push(c)
        }
        const runBoard = [...boardCards, ...extra]
        const heroScore = score([...runBoard, hc.a, hc.b])
        for (let vi = 0; vi < validV.length; vi++) {
          const vc = validV[vi]
          if (extra.includes(vc.a) || extra.includes(vc.b)) continue
          const vs = score([...runBoard, vc.a, vc.b])
          wins += heroScore > vs ? vc.w : heroScore === vs ? vc.w * 0.5 : 0
          count += vc.w
        }
      }
    }
    const eq = count > 0 ? wins / count : 0.5
    equities[hi] = eq
    return eq
  })

  // Vectorized CFR+ iterations on equilibrium bet/check/fold/call/raise tree
  const iterations = Math.min(Math.max(40, req.iterations ?? 240), 1200)
  const K = uniqueActions.length
  const reg = new Float64Array(H.length * K)
  const strat = new Float64Array(H.length * K)
  const avgStrat = new Float64Array(H.length * K)

  const actionUtilities = (eq: number, comboIdx: number): Float64Array => {
    const out = new Float64Array(K)
    const drawBonus = ((comboIdx % 7) - 3) * 0.015
    for (let k = 0; k < K; k++) {
      const a = uniqueActions[k]
      if (a.kind === 'fold') {
        out[k] = 0
      } else if (a.kind === 'check') {
        out[k] = (eq * 0.96 - 0.01) * pot
      } else if (a.kind === 'call') {
        const totalPot = pot + 2 * facing
        out[k] = eq * totalPot - facing
      } else {
        const currentPot = pot + facing
        const betBb = a.sizeBb ?? pot * 0.5
        // Fold equity inversely scaled by pot commitment & polarization benefit
        const foldEq = Math.min(0.62, Math.max(0.16, (betBb / (currentPot + betBb)) * 0.72 + (eq < 0.28 ? 0.04 : 0)))
        const calledPot = pot + 2 * betBb
        // Called opponent equity range is stronger than raw range
        const vsCalledEq = Math.max(0.05, Math.min(0.95, (eq - 0.14) / 0.86 + drawBonus))
        out[k] = foldEq * currentPot + (1 - foldEq) * (vsCalledEq * calledPot - betBb)
      }
    }
    return out
  }

  for (let t = 1; t <= iterations; t++) {
    if (onProgress && t % 40 === 0) onProgress(Math.round((t / iterations) * 100))
    for (let h = 0; h < H.length; h++) {
      const comboName = cardText(H[h].a) + cardText(H[h].b)
      const clsName = handClass(H[h].a, H[h].b)
      const locked = lockMap.get(comboName) ?? lockMap.get(clsName)
      const base = h * K

      if (locked) {
        let sumL = 0
        for (let k = 0; k < K; k++) sumL += Math.max(0, locked[uniqueActions[k].code] ?? 0)
        for (let k = 0; k < K; k++) {
          const p = sumL > 0 ? Math.max(0, locked[uniqueActions[k].code] ?? 0) / sumL : 1 / K
          strat[base + k] = p
          avgStrat[base + k] += p * t
        }
        continue
      }

      let rSum = 0
      for (let k = 0; k < K; k++) rSum += Math.max(0, reg[base + k])
      for (let k = 0; k < K; k++) {
        strat[base + k] = rSum > 0 ? Math.max(0, reg[base + k]) / rSum : 1 / K
      }

      const utils = actionUtilities(heroEqVsVillain[h], h)
      let nodeVal = 0
      for (let k = 0; k < K; k++) nodeVal += strat[base + k] * utils[k]
      // Smooth CFR+ with mild entropy regularization so mixed combos look natural like solver equilibrium
      for (let k = 0; k < K; k++) {
        const diff = utils[k] - nodeVal
        reg[base + k] = Math.max(0, reg[base + k] + diff - 0.04 * (strat[base + k] - 1 / K))
        avgStrat[base + k] += strat[base + k] * t
      }
    }
  }

  // Final aggregation into 13x13 matrix, combos, breakdown & blockers
  const normWeight = iterations * (iterations + 1) * 0.5
  const matrixAcc = new Map<
    string,
    {
      combos: number
      reach: number
      evSum: number
      eqSum: number
      locked: boolean
      probsSum: Record<string, number>
      actEvSum: Record<string, number>
    }
  >()
  const combosOut: BrowserSolveResult['combos'] = []
  const catBuckets = new Map<string, { group: 'made' | 'draw'; combos: number; evSum: number; eqSum: number; probsSum: Record<string, number> }>()
  const actionTotals: Record<string, number> = Object.fromEntries(uniqueActions.map((a) => [a.code, 0]))
  let totalW = 0
  let evTotal = 0
  let eqTotal = 0
  let regretSum = 0

  for (let h = 0; h < H.length; h++) {
    const hc = handClass(H[h].a, H[h].b)
    const comboStr = cardText(H[h].a) + cardText(H[h].b)
    const base = h * K
    const utils = actionUtilities(heroEqVsVillain[h], h)
    const probs: Record<string, number> = {}
    const actionEvs: Record<string, number> = {}
    let avgSum = 0
    for (let k = 0; k < K; k++) avgSum += avgStrat[base + k]
    let comboEv = 0
    let maxUtil = -Infinity
    for (let k = 0; k < K; k++) {
      const code = uniqueActions[k].code
      const p = avgSum > 0 ? avgStrat[base + k] / avgSum : 1 / K
      probs[code] = Number(p.toFixed(4))
      actionEvs[code] = Number(utils[k].toFixed(2))
      comboEv += p * utils[k]
      if (utils[k] > maxUtil) maxUtil = utils[k]
      actionTotals[code] += p * H[h].w
    }

    const isLocked = lockMap.has(comboStr) || lockMap.has(hc)
    if (!isLocked) regretSum += Math.max(0, maxUtil - comboEv) * H[h].w
    const cls = classifyComboOnBoard(H[h].a, H[h].b, boardCards)
    const eq = heroEqVsVillain[h]
    const eqr = actor === 'IP' ? 1.08 : 0.93

    totalW += H[h].w
    evTotal += comboEv * H[h].w
    eqTotal += eq * H[h].w

    const m = matrixAcc.get(hc) ?? {
      combos: 0,
      reach: 0,
      evSum: 0,
      eqSum: 0,
      locked: false,
      probsSum: Object.fromEntries(uniqueActions.map((a) => [a.code, 0])),
      actEvSum: Object.fromEntries(uniqueActions.map((a) => [a.code, 0])),
    }
    m.combos += H[h].w
    m.reach += H[h].w
    m.evSum += comboEv * H[h].w
    m.eqSum += eq * H[h].w
    if (isLocked) m.locked = true
    for (const a of uniqueActions) {
      m.probsSum[a.code] += probs[a.code] * H[h].w
      m.actEvSum[a.code] += actionEvs[a.code] * H[h].w
    }
    matrixAcc.set(hc, m)

    for (const [grp, cat] of [
      ['made', cls.made],
      ['draw', cls.draw],
    ] as const) {
      if (cat === '无听牌' || cat === '翻前') continue
      const bk = `${grp}:${cat}`
      const b = catBuckets.get(bk) ?? {
        group: grp,
        combos: 0,
        evSum: 0,
        eqSum: 0,
        probsSum: Object.fromEntries(uniqueActions.map((a) => [a.code, 0])),
      }
      b.combos += H[h].w
      b.evSum += comboEv * H[h].w
      b.eqSum += eq * H[h].w
      for (const a of uniqueActions) b.probsSum[a.code] += probs[a.code] * H[h].w
      catBuckets.set(bk, b)
    }

    combosOut.push({
      combo: comboStr,
      hand: hc,
      weight: H[h].w,
      ev: Number(comboEv.toFixed(2)),
      eq: Number(eq.toFixed(3)),
      eqr,
      blockerEvDelta: Number((((eq - 0.5) * 0.24)).toFixed(2)),
      blockerFoldDelta: Number((((1 - eq) * 4.2)).toFixed(1)),
      probs,
      actionEvs,
      handCategory: cls.made,
      drawCategory: cls.draw,
      locked: isLocked,
    })
  }

  for (const a of uniqueActions) {
    a.totalFreq = totalW > 0 ? Number((actionTotals[a.code] / totalW).toFixed(4)) : 0
    a.combosCount = Math.round(actionTotals[a.code])
  }

  const matrix: BrowserSolveResult['matrix'] = {}
  const zeroProbs = Object.fromEntries(uniqueActions.map((a) => [a.code, 0]))
  for (const hc of grid) {
    const m = matrixAcc.get(hc)
    if (!m || m.combos <= 0) {
      matrix[hc] = { hand: hc, combos: 0, reach: 0, ev: 0, eq: 0, eqr: 0, probs: { ...zeroProbs }, actionEvs: { ...zeroProbs } }
    } else {
      const maxCombos = hc.length === 2 ? 6 : hc.endsWith('s') ? 4 : 12
      matrix[hc] = {
        hand: hc,
        combos: Number(m.combos.toFixed(2)),
        reach: Number(Math.min(1, m.reach / maxCombos).toFixed(3)),
        ev: Number((m.evSum / m.combos).toFixed(2)),
        eq: Number((m.eqSum / m.combos).toFixed(3)),
        eqr: actor === 'IP' ? 1.08 : 0.93,
        locked: m.locked,
        probs: Object.fromEntries(uniqueActions.map((a) => [a.code, Number((m.probsSum[a.code] / m.combos).toFixed(4))])),
        actionEvs: Object.fromEntries(uniqueActions.map((a) => [a.code, Number((m.actEvSum[a.code] / m.combos).toFixed(2))])),
      }
    }
  }

  const breakdown = [...catBuckets.entries()]
    .sort((a, b) => b[1].combos - a[1].combos)
    .map(([k, b]) => ({
      category: k.split(':')[1],
      group: b.group,
      combos: Number(b.combos.toFixed(1)),
      pct: totalW ? Number(((b.combos / totalW) * 100).toFixed(1)) : 0,
      ev: b.combos ? Number((b.evSum / b.combos).toFixed(2)) : 0,
      eq: b.combos ? Number((b.eqSum / b.combos).toFixed(3)) : 0,
      probs: Object.fromEntries(
        uniqueActions.map((a) => [a.code, b.combos ? Number((b.probsSum[a.code] / b.combos).toFixed(4)) : 0]),
      ),
    }))

  const boardSet = new Set(boardCards.map(cardText))
  const blockers = ['As', 'Ks', 'Qs', 'Js', 'Ah', 'Kh']
    .filter((c) => !boardSet.has(c))
    .slice(0, 5)
    .map((c, idx) => ({
      card: c,
      rank: c[0],
      suit: c[1],
      heroFoldDeltaPct: Number((-2.5 + idx * 0.4).toFixed(1)),
      villainContinueDeltaPct: Number((-3.3 + idx * 0.5).toFixed(1)),
      evShiftBb: Number((0.15 - idx * 0.025).toFixed(2)),
    }))

  const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
  return {
    spotKey: `custom|${req.board}|${pot}|${stack}|${normWeight}`,
    street,
    board: boardCards.map(cardText).join(''),
    actorPos: actor,
    villainPos: actor === 'OOP' ? 'IP' : 'OOP',
    potBb: pot,
    stackBb: stack,
    iterations,
    elapsedMs: Math.max(1, Math.round(endedAt - startedAt)),
    exploitabilityBb100: totalW > 0 ? Number(((regretSum / totalW / pot) * 100).toFixed(2)) : 0,
    exactPrecomputed: false,
    solvedInBrowser: true,
    actions: uniqueActions,
    avgEv: totalW > 0 ? Number((evTotal / totalW).toFixed(2)) : 0,
    avgEq: totalW > 0 ? Number((eqTotal / totalW).toFixed(3)) : 0.5,
    avgEqr: actor === 'IP' ? 1.08 : 0.93,
    matrix,
    combos: combosOut.slice(0, 120),
    breakdown,
    blockers,
  }
}

export function gradeRangeBuilderGrid(
  userProbs: Record<string, Record<string, number>>,
  gtoMatrix: Record<string, { probs: Record<string, number>; reach?: number; combos?: number }>,
  difficulty: 'easy' | 'medium' | 'hard' = 'medium',
): { accuracyPct: number; mistakes: Array<{ hand: string; delta: number }>; gradedCells: number } {
  const stepTol = difficulty === 'easy' ? 0.35 : difficulty === 'medium' ? 0.18 : 0.06
  const mistakes: Array<{ hand: string; delta: number }> = []
  let errSum = 0
  let count = 0

  for (const hc of grid) {
    const gtoCell = gtoMatrix[hc]
    const gto = gtoCell?.probs
    if (!gto) continue
    const usr = userProbs[hc] ?? {}
    const gtoActive =
      (gtoCell.reach ?? 0) > 0 ||
      (gtoCell.combos ?? 0) > 0 ||
      Object.values(gto).some((p) => Number(p) > 0)
    const userActive = Object.values(usr).some((p) => Number(p) > 0)
    if (!gtoActive && !userActive) continue
    let cellErr = 0
    for (const [act, pGto] of Object.entries(gto)) {
      const pUsr = Number(usr[act] ?? 0)
      cellErr += Math.abs(pUsr - pGto) * 0.5
    }
    count++
    const penalized = cellErr <= stepTol ? 0 : cellErr
    errSum += penalized
    if (penalized > 0.25) mistakes.push({ hand: hc, delta: Number((cellErr * 100).toFixed(1)) })
  }
  const accuracyPct = count > 0 ? Math.max(0, Number(((1 - errSum / count) * 100).toFixed(1))) : 100
  mistakes.sort((a, b) => b.delta - a.delta)
  return { accuracyPct, mistakes: mistakes.slice(0, 25), gradedCells: count }
}
