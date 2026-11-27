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
  betSizes?: number[] // in % of pot (e.g. [33, 75, 125]) or BB when sizeUnit='bb'
  raiseSizes?: number[] // in % of pot or BB
  sizeUnit?: 'pot_pct' | 'bb'
  iterations?: number
  actor?: 'OOP' | 'IP'
  actorPos?: string
  villainPos?: string
  numOpponents?: number
  displayPotBb?: number
  displayStackBb?: number
  facingBetBb?: number
  customActions?: BrowserAction[]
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
  heroRangeCount: number
  villainRangeCount: number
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

export function isCfrAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError'
}

function makeAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('CFR solve aborted', 'AbortError')
  }
  const err = new Error('CFR solve aborted')
  err.name = 'AbortError'
  return err
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw makeAbortError()
}

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

interface ComboEntry {
  a: number
  b: number
  w: number
  scale?: number
}

interface TreeNode {
  id: number
  actor: 0 | 1 | -1 // 0 = Hero, 1 = Villain, -1 = Terminal
  terminalKind: 'none' | 'fold' | 'showdown'
  winner: 0 | 1 | -1
  inv0: number
  inv1: number
  actionKinds: Array<BrowserAction['kind']>
  children: Int32Array
  nk: number
  H: number
  p: Float64Array
  effP: Float64Array
  reg: Float64Array
  delta: Float64Array
  avg: Float64Array
  multiwayScale: 'none' | 'vil_vs_bet' | 'vil_after_check'
}

/**
 * Stratified range cap: preserves exact class total weights while keeping
 * bounded matchup counts so full `*` wildcard ranges cover all 169 hand classes.
 */
function capRangeStratified(range: ComboEntry[], maxN: number): ComboEntry[] {
  if (range.length <= maxN) {
    return range.map((c) => ({ ...c, scale: 1 }))
  }
  const byClass = new Map<string, ComboEntry[]>()
  for (const c of range) {
    const hc = handClass(c.a, c.b)
    let list = byClass.get(hc)
    if (!list) {
      list = []
      byClass.set(hc, list)
    }
    list.push(c)
  }

  const classes = [...byClass.values()]
  if (classes.length >= maxN) {
    const step = classes.length / maxN
    const picked: ComboEntry[] = []
    for (let i = 0; i < maxN; i++) {
      const grp = classes[Math.floor(i * step)]!
      const sumW = grp.reduce((s, x) => s + x.w, 0)
      const rep = grp[0]!
      picked.push({ a: rep.a, b: rep.b, w: rep.w, scale: rep.w > 0 ? sumW / rep.w : 1 })
    }
    return picked
  }

  const out: ComboEntry[] = []
  const extras: Array<{ grp: ComboEntry[]; idx: number }> = []
  const pickedPerGroup = new Map<ComboEntry[], ComboEntry[]>()

  for (const grp of classes) {
    const first = { ...grp[0]!, scale: 1 }
    out.push(first)
    pickedPerGroup.set(grp, [first])
    for (let i = 1; i < grp.length; i++) {
      extras.push({ grp, idx: i })
    }
  }

  const slotsLeft = maxN - out.length
  if (slotsLeft > 0 && extras.length > 0) {
    const step = extras.length / Math.min(slotsLeft, extras.length)
    const countToTake = Math.min(slotsLeft, extras.length)
    for (let k = 0; k < countToTake; k++) {
      const item = extras[Math.floor(k * step)]!
      const copy = { ...item.grp[item.idx]!, scale: 1 }
      out.push(copy)
      pickedPerGroup.get(item.grp)!.push(copy)
    }
  }

  // Preserve each hand class's total combo weight (`scale`) so `matrix[hc].combos` & `reach` stay exact
  for (const grp of classes) {
    const origSum = grp.reduce((s, x) => s + x.w, 0)
    const chosen = pickedPerGroup.get(grp)!
    const chosenSum = chosen.reduce((s, x) => s + x.w, 0)
    const ratio = chosenSum > 0 ? origSum / chosenSum : 1
    for (const c of chosen) c.scale = ratio
  }

  return out
}

function buildBrowserStreetTree(params: {
  pot: number
  stack: number
  facing: number
  actor: 'OOP' | 'IP'
  numOpponents: number
  uniqueActions: BrowserAction[]
  heroCount: number
  villainCount: number
}): TreeNode[] {
  const { pot, stack, facing, actor, numOpponents, uniqueActions, heroCount, villainCount } = params
  const rawNodes: Array<{
    actor: 0 | 1 | -1
    terminalKind: 'none' | 'fold' | 'showdown'
    winner: 0 | 1 | -1
    inv0: number
    inv1: number
    actionKinds: Array<BrowserAction['kind']>
    children: number[]
    multiwayScale: 'none' | 'vil_vs_bet' | 'vil_after_check'
  }> = []

  const addNode = (spec: (typeof rawNodes)[number]): number => {
    const id = rawNodes.length
    rawNodes.push(spec)
    return id
  }

  const addTerminalFold = (winner: 0 | 1, inv0: number, inv1: number) =>
    addNode({
      actor: -1,
      terminalKind: 'fold',
      winner,
      inv0,
      inv1,
      actionKinds: [],
      children: [],
      multiwayScale: 'none',
    })

  const addTerminalShowdown = (inv0: number, inv1: number) =>
    addNode({
      actor: -1,
      terminalKind: 'showdown',
      winner: -1,
      inv0,
      inv1,
      actionKinds: [],
      children: [],
      multiwayScale: 'none',
    })

  // Helper: Hero faces a Villain raise/bet to `vilTarget` after Hero already invested `heroInv`
  const buildHeroVsRaiseSubtree = (heroInv: number, vilTarget: number, allowRejam: boolean): number => {
    const nodeIdx = addNode({
      actor: 0,
      terminalKind: 'none',
      winner: -1,
      inv0: heroInv,
      inv1: vilTarget,
      actionKinds: [],
      children: [],
      multiwayScale: 'none',
    })
    const foldChild = addTerminalFold(1, heroInv, vilTarget)
    const callChild = addTerminalShowdown(vilTarget, vilTarget)
    const kinds: Array<BrowserAction['kind']> = ['fold', 'call']
    const children = [foldChild, callChild]

    if (allowRejam && vilTarget < stack - 0.05) {
      const jamNode = addNode({
        actor: 1,
        terminalKind: 'none',
        winner: -1,
        inv0: stack,
        inv1: vilTarget,
        actionKinds: ['fold', 'call'],
        children: [],
        multiwayScale: 'none',
      })
      rawNodes[jamNode]!.children.push(
        addTerminalFold(0, stack, vilTarget),
        addTerminalShowdown(stack, stack),
      )
      kinds.push('allin')
      children.push(jamNode)
    }

    rawNodes[nodeIdx]!.actionKinds = kinds
    rawNodes[nodeIdx]!.children = children
    return nodeIdx
  }

  // Helper: Villain responds to Hero's bet/raise to `heroTarget` (Villain currently invested `vilInv`)
  const buildVillainVsBetSubtree = (heroTarget: number, vilInv: number, allowVillainRaise: boolean): number => {
    const clampedHero = Math.min(stack, heroTarget)
    if (clampedHero <= vilInv + 1e-6) {
      return addTerminalShowdown(vilInv, vilInv)
    }
    const nodeIdx = addNode({
      actor: 1,
      terminalKind: 'none',
      winner: -1,
      inv0: clampedHero,
      inv1: vilInv,
      actionKinds: [],
      children: [],
      multiwayScale: numOpponents > 1 && vilInv === 0 ? 'vil_vs_bet' : 'none',
    })
    const foldChild = addTerminalFold(0, clampedHero, vilInv)
    const callChild = addTerminalShowdown(clampedHero, clampedHero)
    const kinds: Array<BrowserAction['kind']> = ['fold', 'call']
    const children = [foldChild, callChild]

    if (allowVillainRaise && clampedHero < stack - 0.05) {
      const potAfterCall = pot + 2 * clampedHero
      const raiseTarget = Number(Math.min(stack, Math.max(clampedHero * 2.2, clampedHero + potAfterCall * 0.75)).toFixed(1))
      if (raiseTarget > clampedHero + 0.05) {
        const isJam = raiseTarget >= stack - 0.05
        const heroResp = buildHeroVsRaiseSubtree(clampedHero, isJam ? stack : raiseTarget, !isJam)
        kinds.push(isJam ? 'allin' : 'raise')
        children.push(heroResp)
      }
    }

    rawNodes[nodeIdx]!.actionKinds = kinds
    rawNodes[nodeIdx]!.children = children
    return nodeIdx
  }

  // Root node (id = 0) ALWAYS belongs to Hero (actor = 0) with exact `uniqueActions`
  const fClamped = facing > 0 ? Math.min(stack, facing) : 0
  const rootIdx = addNode({
    actor: 0,
    terminalKind: 'none',
    winner: -1,
    inv0: 0,
    inv1: fClamped,
    actionKinds: uniqueActions.map((a) => a.kind),
    children: [],
    multiwayScale: 'none',
  })

  const rootChildren: number[] = []
  if (fClamped > 0) {
    for (const a of uniqueActions) {
      if (a.kind === 'fold') {
        rootChildren.push(addTerminalFold(1, 0, fClamped))
      } else if (a.kind === 'call') {
        rootChildren.push(addTerminalShowdown(fClamped, fClamped))
      } else {
        const target = Math.min(stack, Math.max(fClamped, Number(a.sizeBb ?? stack)))
        const isJam = target >= stack - 0.05
        rootChildren.push(buildVillainVsBetSubtree(isJam ? stack : target, fClamped, !isJam))
      }
    }
  } else {
    // Derive Villain's probe/stab sizes when OOP checks to IP
    const candidateStabs = uniqueActions
      .filter((a) => a.kind === 'bet' || a.kind === 'allin')
      .map((a) => Math.min(stack, Math.max(0.5, Number(a.sizeBb ?? pot * 0.5))))
    const stabSizes = [...new Set(candidateStabs.length > 0 ? [candidateStabs[0]!, candidateStabs[candidateStabs.length - 1]!] : [Number(Math.min(stack, pot * 0.5).toFixed(1))])]
      .filter((s) => s > 0 && s <= stack)
      .sort((a, b) => a - b)

    for (const a of uniqueActions) {
      if (a.kind === 'check') {
        if (actor === 'IP') {
          // IP checking back closes the street immediately!
          rootChildren.push(addTerminalShowdown(0, 0))
        } else {
          // OOP checks -> Villain IP decides whether to check back or stab
          const vilAfterCheckIdx = addNode({
            actor: 1,
            terminalKind: 'none',
            winner: -1,
            inv0: 0,
            inv1: 0,
            actionKinds: [],
            children: [],
            multiwayScale: numOpponents > 1 ? 'vil_after_check' : 'none',
          })
          const vKinds: Array<BrowserAction['kind']> = ['check']
          const vChildren: number[] = [addTerminalShowdown(0, 0)]
          for (const sb of stabSizes) {
            const isJam = sb >= stack - 0.05
            const heroVsStab = buildHeroVsRaiseSubtree(0, isJam ? stack : sb, !isJam)
            vKinds.push(isJam ? 'allin' : 'bet')
            vChildren.push(heroVsStab)
          }
          rawNodes[vilAfterCheckIdx]!.actionKinds = vKinds
          rawNodes[vilAfterCheckIdx]!.children = vChildren
          rootChildren.push(vilAfterCheckIdx)
        }
      } else {
        const b = Math.min(stack, Math.max(0.5, Number(a.sizeBb ?? pot * 0.5)))
        const isJam = b >= stack - 0.05
        rootChildren.push(buildVillainVsBetSubtree(isJam ? stack : b, 0, !isJam))
      }
    }
  }
  rawNodes[rootIdx]!.children = rootChildren

  // Convert into parent-first topological order (root = 0, parent index < child index)
  const order: number[] = []
  const visited = new Uint8Array(rawNodes.length)
  const dfs = (u: number) => {
    if (visited[u]) return
    visited[u] = 1
    order.push(u)
    for (const ch of rawNodes[u]!.children) dfs(ch)
  }
  dfs(0)

  const oldToNew = new Int32Array(rawNodes.length)
  for (let newIdx = 0; newIdx < order.length; newIdx++) {
    oldToNew[order[newIdx]!] = newIdx
  }

  return order.map((oldIdx, newIdx) => {
    const raw = rawNodes[oldIdx]!
    const nk = raw.children.length
    const H = raw.actor === 0 ? heroCount : raw.actor === 1 ? villainCount : 0
    const len = H * nk
    return {
      id: newIdx,
      actor: raw.actor,
      terminalKind: raw.terminalKind,
      winner: raw.winner,
      inv0: raw.inv0,
      inv1: raw.inv1,
      actionKinds: raw.actionKinds,
      children: Int32Array.from(raw.children.map((c) => oldToNew[c]!)),
      nk,
      H,
      p: new Float64Array(len),
      effP: new Float64Array(len),
      reg: new Float64Array(len),
      delta: new Float64Array(len),
      avg: new Float64Array(len),
      multiwayScale: raw.multiwayScale,
    }
  })
}

interface PreparedCfrContext {
  req: BrowserSolveRequest
  startedAt: number
  boardCards: number[]
  street: BrowserSolveResult['street']
  pot: number
  stack: number
  actor: 'OOP' | 'IP'
  numOpponents: number
  facing: number
  uniqueActions: BrowserAction[]
  H: ComboEntry[]
  V: ComboEntry[]
  heroFullCount: number
  villainFullCount: number
  lockMap: Map<string, Record<string, number>>
  remainingDeck: number[]
  runouts: number
  drawsNeeded: number
  rng: () => number
  iterations: number
  K: number
  comboNames: string[]
  handClasses: string[]
  lockedRows: Array<Float64Array | null>
  // Matchup arrays (length M)
  M: number
  aa: Int32Array
  bb: Int32Array
  ww: Float64Array
  pairEq: Float32Array
  mwCheckEq: Float32Array
  mwCalledEq: Float32Array
  heroEqVsVillain: Float64Array
  rawHeroEq: Float64Array
  // Extensive-form tree
  nodes: TreeNode[]
  valsBuf: Float64Array
  reach0Buf: Float64Array
  reach1Buf: Float64Array
  // Scratch buffers for equity evaluation
  runoutBoards: number[][]
  hScoresScratch: Int32Array
  vScoresScratch: Int32Array
  pairWins: Float64Array
  pairCounts: Float64Array
}

function prepareCustomSolveContext(req: BrowserSolveRequest): PreparedCfrContext {
  const startedAt = nowMs()
  const boardCards = cards(req.board || '') as number[]
  const street: BrowserSolveResult['street'] =
    boardCards.length === 0
      ? 'preflop'
      : boardCards.length === 3
        ? 'flop'
        : boardCards.length === 4
          ? 'turn'
          : 'river'

  const pot = Math.max(0.5, Number(req.pot) || 6)
  const stack = Math.max(1, Number(req.stack) || 97)
  const actor = req.actor ?? 'OOP'
  const numOpponents = Math.max(1, Math.min(8, Math.trunc(req.numOpponents ?? 1)))
  const facing = Math.max(0, Number(req.facingBetBb ?? 0))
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
  const sourceActions = req.customActions?.length ? req.customActions.map((a) => ({ ...a })) : actions
  const uniqueActions: BrowserAction[] = []
  const seenCodes = new Set<string>()
  let hasAllin = false
  for (const a of sourceActions) {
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

  const heroFullCount = Math.round(heroRange.reduce((s, c) => s + c.w, 0))
  const villainFullCount = Math.round(oppRange.reduce((s, c) => s + c.w, 0))

  const H = capRangeStratified(heroRange, 112)
  const V = capRangeStratified(oppRange, 68)

  // Build valid non-overlapping matchup list (i, j)
  const aaList: number[] = []
  const bbList: number[] = []
  const wwList: number[] = []
  let wTotal = 0
  for (let i = 0; i < H.length; i++) {
    const hi = H[i]!
    const hw = hi.w * (hi.scale ?? 1)
    if (hw <= 0) continue
    for (let j = 0; j < V.length; j++) {
      const vj = V[j]!
      if (hi.a === vj.a || hi.a === vj.b || hi.b === vj.a || hi.b === vj.b) continue
      const vw = vj.w * (vj.scale ?? 1)
      const w = hw * vw
      if (w <= 0) continue
      aaList.push(i)
      bbList.push(j)
      wwList.push(w)
      wTotal += w
    }
  }
  // If ranges completely collide on a tight 1-combo vs 1-combo test (e.g. AsKs vs AsQs), allow relaxed pairing so solver never crashes
  if (aaList.length === 0) {
    for (let i = 0; i < H.length; i++) {
      for (let j = 0; j < V.length; j++) {
        const w = H[i]!.w * V[j]!.w
        if (w <= 0) continue
        aaList.push(i)
        bbList.push(j)
        wwList.push(w)
        wTotal += w
      }
    }
  }

  const M = aaList.length
  const aa = Int32Array.from(aaList)
  const bb = Int32Array.from(bbList)
  const ww = new Float64Array(M)
  if (wTotal > 0) {
    for (let m = 0; m < M; m++) ww[m] = wwList[m]! / wTotal
  }

  const lockMap = new Map<string, Record<string, number>>()
  for (const l of req.locks ?? []) {
    lockMap.set(l.hand.trim(), l.probs)
  }

  const remainingDeck = Array.from({ length: 52 }, (_, i) => i).filter((c) => !boardCards.includes(c))
  const drawsNeeded = Math.max(0, 5 - boardCards.length)
  const rng = makeRng(deterministicHash(`${req.board}|${pot}|${stack}|${req.oopRange}|${req.ipRange}`))

  // Pre-build board runouts: exact all-card enumeration on River (1) and Turn (when not capped), deterministic Fisher-Yates on Flop/Preflop
  const runoutBoards: number[][] = []
  if (drawsNeeded === 0) {
    runoutBoards.push([...boardCards])
  } else if (drawsNeeded === 1 && req.runoutsSample === undefined) {
    for (const c of remainingDeck) {
      runoutBoards.push([...boardCards, c])
    }
  } else {
    const sampleCount = Math.min(
      drawsNeeded === 1 ? remainingDeck.length : 64,
      Math.max(16, req.runoutsSample ?? 32),
    )
    const pool = [...remainingDeck]
    for (let r = 0; r < sampleCount; r++) {
      for (let k = 0; k < drawsNeeded; k++) {
        const pickIdx = k + Math.floor(rng() * (pool.length - k))
        const tmp = pool[k]!
        pool[k] = pool[pickIdx]!
        pool[pickIdx] = tmp
      }
      runoutBoards.push([...boardCards, ...pool.slice(0, drawsNeeded)])
    }
  }

  const iterations = Math.min(Math.max(40, req.iterations ?? 240), 1200)
  const K = uniqueActions.length
  const comboNames = new Array<string>(H.length)
  const handClasses = new Array<string>(H.length)
  const lockedRows = new Array<Float64Array | null>(H.length)

  for (let h = 0; h < H.length; h++) {
    const comboName = cardText(H[h]!.a) + cardText(H[h]!.b)
    const clsName = handClass(H[h]!.a, H[h]!.b)
    comboNames[h] = comboName
    handClasses[h] = clsName

    const locked = lockMap.get(comboName) ?? lockMap.get(clsName)
    if (locked) {
      let sumL = 0
      const row = new Float64Array(K)
      for (let k = 0; k < K; k++) {
        const w = Math.max(0, locked[uniqueActions[k]!.code] ?? 0)
        row[k] = w
        sumL += w
      }
      for (let k = 0; k < K; k++) {
        row[k] = sumL > 0 ? row[k] / sumL : 1 / K
      }
      lockedRows[h] = row
    } else {
      lockedRows[h] = null
    }
  }

  const nodes = buildBrowserStreetTree({
    pot,
    stack,
    facing,
    actor,
    numOpponents,
    uniqueActions,
    heroCount: H.length,
    villainCount: V.length,
  })

  return {
    req,
    startedAt,
    boardCards,
    street,
    pot,
    stack,
    actor,
    numOpponents,
    facing,
    uniqueActions,
    H,
    V,
    heroFullCount,
    villainFullCount,
    lockMap,
    remainingDeck,
    runouts: runoutBoards.length,
    drawsNeeded,
    rng,
    iterations,
    K,
    comboNames,
    handClasses,
    lockedRows,
    M,
    aa,
    bb,
    ww,
    pairEq: new Float32Array(M),
    mwCheckEq: new Float32Array(M),
    mwCalledEq: new Float32Array(M),
    heroEqVsVillain: new Float64Array(H.length),
    rawHeroEq: new Float64Array(H.length),
    nodes,
    valsBuf: new Float64Array(nodes.length),
    reach0Buf: new Float64Array(nodes.length),
    reach1Buf: new Float64Array(nodes.length),
    runoutBoards,
    hScoresScratch: new Int32Array(H.length),
    vScoresScratch: new Int32Array(V.length),
    pairWins: new Float64Array(M),
    pairCounts: new Float64Array(M),
  }
}

function accumulateRunoutBoard(ctx: PreparedCfrContext, rIdx: number) {
  const { H, V, M, aa, bb, drawsNeeded, runoutBoards, hScoresScratch, vScoresScratch, pairWins, pairCounts } = ctx
  const board5 = runoutBoards[rIdx]!
  const eval7 = [board5[0]!, board5[1]!, board5[2]!, board5[3]!, board5[4]!, 0, 0]

  // Mask of extra runout cards (beyond known board) to check hole-card blockers in O(1)
  let maskLo = 0
  let maskHi = 0
  const bStart = 5 - drawsNeeded
  for (let k = bStart; k < 5; k++) {
    const c = board5[k]!
    if (c < 30) maskLo |= 1 << c
    else maskHi |= 1 << (c - 30)
  }
  const hitsExtra = (c: number) =>
    drawsNeeded > 0 && (c < 30 ? (maskLo & (1 << c)) !== 0 : (maskHi & (1 << (c - 30))) !== 0)

  for (let i = 0; i < H.length; i++) {
    const hi = H[i]!
    if (hitsExtra(hi.a) || hitsExtra(hi.b)) {
      hScoresScratch[i] = -1
    } else {
      eval7[5] = hi.a
      eval7[6] = hi.b
      hScoresScratch[i] = score(eval7)
    }
  }

  for (let j = 0; j < V.length; j++) {
    const vj = V[j]!
    if (hitsExtra(vj.a) || hitsExtra(vj.b)) {
      vScoresScratch[j] = -1
    } else {
      eval7[5] = vj.a
      eval7[6] = vj.b
      vScoresScratch[j] = score(eval7)
    }
  }

  for (let m = 0; m < M; m++) {
    const hs = hScoresScratch[aa[m]!]!
    if (hs < 0) continue
    const vs = vScoresScratch[bb[m]!]!
    if (vs < 0) continue
    pairWins[m] += hs > vs ? 1 : hs === vs ? 0.5 : 0
    pairCounts[m] += 1
  }
}

function finalizePairwiseEquities(ctx: PreparedCfrContext) {
  const {
    H,
    V,
    M,
    aa,
    bb,
    ww,
    boardCards,
    drawsNeeded,
    remainingDeck,
    numOpponents,
    pairWins,
    pairCounts,
    pairEq,
    mwCheckEq,
    mwCalledEq,
    rawHeroEq,
    heroEqVsVillain,
  } = ctx

  const heroW = new Float64Array(H.length)
  const heroWinSum = new Float64Array(H.length)

  for (let m = 0; m < M; m++) {
    let eq: number
    if (pairCounts[m]! > 0) {
      eq = pairWins[m]! / pairCounts[m]!
    } else if (drawsNeeded > 0) {
      // Direct deterministic fallback if all sampled runouts collided with these 4 cards
      const hi = H[aa[m]!]!
      const vj = V[bb[m]!]!
      const live = remainingDeck.filter((c) => c !== hi.a && c !== hi.b && c !== vj.a && c !== vj.b)
      let w = 0
      let cnt = 0
      const step = Math.max(1, Math.floor((live.length - drawsNeeded) / 8))
      for (let idx = 0; idx + drawsNeeded <= live.length && cnt < 8; idx += step) {
        const extra = live.slice(idx, idx + drawsNeeded)
        const hs = score([...boardCards, ...extra, hi.a, hi.b])
        const vs = score([...boardCards, ...extra, vj.a, vj.b])
        w += hs > vs ? 1 : hs === vs ? 0.5 : 0
        cnt++
      }
      eq = cnt > 0 ? w / cnt : 0.5
    } else {
      eq = 0.5
    }
    pairEq[m] = eq
    const i = aa[m]!
    heroW[i] += ww[m]!
    heroWinSum[i] += ww[m]! * eq
  }

  for (let i = 0; i < H.length; i++) {
    const raw = heroW[i]! > 0 ? heroWinSum[i]! / heroW[i]! : 0.5
    rawHeroEq[i] = raw
    heroEqVsVillain[i] = numOpponents > 1 ? Math.pow(raw, numOpponents) : raw
  }

  for (let m = 0; m < M; m++) {
    const eq = pairEq[m]!
    if (numOpponents > 1) {
      const i = aa[m]!
      const otherFactor = Math.pow(Math.max(0, rawHeroEq[i]!), numOpponents - 1)
      const mwEq = eq * otherFactor
      mwCheckEq[m] = mwEq
      mwCalledEq[m] = mwEq
    } else {
      mwCheckEq[m] = eq
      mwCalledEq[m] = eq
    }
  }
}

function terminalHeroUtility(
  node: TreeNode,
  m: number,
  pot: number,
  mwCheckEq: Float32Array,
  mwCalledEq: Float32Array,
): number {
  if (node.terminalKind === 'fold') {
    return node.winner === 0 ? pot + node.inv1 : -node.inv0
  }
  const inv = node.inv0
  const eq = inv === 0 ? mwCheckEq[m]! : mwCalledEq[m]!
  return eq * (pot + 2 * inv) - inv
}

function syncNodeEffectiveProbs(n: TreeNode, numOpponents: number) {
  if (numOpponents <= 1 || n.multiwayScale === 'none') {
    n.effP.set(n.p)
    return
  }
  for (let h = 0; h < n.H; h++) {
    const start = h * n.nk
    const p0 = n.p[start]!
    const p0All = Math.pow(p0, numOpponents)
    n.effP[start] = p0All
    const remOrig = 1 - p0
    const remNew = 1 - p0All
    if (remOrig > 1e-9) {
      const scale = remNew / remOrig
      for (let k = 1; k < n.nk; k++) n.effP[start + k] = n.p[start + k]! * scale
    } else {
      for (let k = 1; k < n.nk; k++) n.effP[start + k] = k === 1 ? remNew : 0
    }
  }
}

function updateCurrentStrategiesFromRegrets(ctx: PreparedCfrContext) {
  const { nodes, lockedRows, numOpponents } = ctx
  for (let ni = 0; ni < nodes.length; ni++) {
    const n = nodes[ni]!
    if (n.actor < 0) continue
    n.delta.fill(0)
    const isRootHero = ni === 0 && n.actor === 0
    const uniform = 1 / n.nk
    for (let h = 0; h < n.H; h++) {
      const base = h * n.nk
      if (isRootHero && lockedRows[h] !== null) {
        const locked = lockedRows[h]!
        for (let k = 0; k < n.nk; k++) n.p[base + k] = locked[k]!
        continue
      }
      let rSum = 0
      for (let k = 0; k < n.nk; k++) rSum += n.reg[base + k]!
      if (rSum > 0) {
        for (let k = 0; k < n.nk; k++) n.p[base + k] = n.reg[base + k]! / rSum
      } else {
        for (let k = 0; k < n.nk; k++) n.p[base + k] = uniform
      }
    }
    syncNodeEffectiveProbs(n, numOpponents)
  }
}

function runCfrIteration(ctx: PreparedCfrContext, t: number) {
  updateCurrentStrategiesFromRegrets(ctx)

  const { M, aa, bb, ww, pot, nodes, lockedRows, mwCheckEq, mwCalledEq, valsBuf, reach0Buf, reach1Buf } = ctx
  const L = nodes.length

  for (let m = 0; m < M; m++) {
    const i = aa[m]!
    const j = bb[m]!
    const w = ww[m]!

    // 1. Backward pass: compute Hero node values `valsBuf[ni]`
    for (let ni = L - 1; ni >= 0; ni--) {
      const n = nodes[ni]!
      if (n.actor < 0) {
        valsBuf[ni] = terminalHeroUtility(n, m, pot, mwCheckEq, mwCalledEq)
        continue
      }
      const start = (n.actor === 0 ? i : j) * n.nk
      const effP = n.effP
      const ch = n.children
      let v = 0
      for (let k = 0; k < n.nk; k++) {
        v += effP[start + k]! * valsBuf[ch[k]!]!
      }
      valsBuf[ni] = v
    }

    // 2. Forward pass: accumulate counterfactual regrets & linear-weighted (`t`) average strategy
    for (let ni = 1; ni < L; ni++) {
      reach0Buf[ni] = 0
      reach1Buf[ni] = 0
    }
    reach0Buf[0] = 1
    reach1Buf[0] = 1

    for (let ni = 0; ni < L; ni++) {
      const n = nodes[ni]!
      if (n.actor < 0) continue
      const r0 = reach0Buf[ni]!
      const r1 = reach1Buf[ni]!
      if (r0 === 0 && r1 === 0) continue

      const h = n.actor === 0 ? i : j
      const start = h * n.nk
      const isLockedRoot = ni === 0 && n.actor === 0 && lockedRows[h] !== null
      const effP = n.effP
      const rawP = n.p
      const ch = n.children

      // Constant-sum: Hero maximizes `valsBuf`, Villain maximizes `pot - valsBuf`
      const cfWeight = n.actor === 0 ? w * r1 : -w * r0
      const ownWeight = (n.actor === 0 ? r0 : r1) * w * t
      const nodeVal = valsBuf[ni]!

      if (n.actor === 0) {
        for (let k = 0; k < n.nk; k++) {
          const child = ch[k]!
          reach0Buf[child] += r0 * effP[start + k]!
          reach1Buf[child] += r1
          if (!isLockedRoot) {
            n.delta[start + k] += cfWeight * (valsBuf[child]! - nodeVal)
          }
          n.avg[start + k] += ownWeight * rawP[start + k]!
        }
      } else {
        for (let k = 0; k < n.nk; k++) {
          const child = ch[k]!
          reach0Buf[child] += r0
          reach1Buf[child] += r1 * effP[start + k]!
          n.delta[start + k] += cfWeight * (valsBuf[child]! - nodeVal)
          n.avg[start + k] += ownWeight * rawP[start + k]!
        }
      }
    }
  }

  // CFR+ non-negative regret floor
  for (let ni = 0; ni < L; ni++) {
    const n = nodes[ni]!
    if (n.actor < 0) continue
    for (let idx = 0; idx < n.reg.length; idx++) {
      n.reg[idx] = Math.max(0, n.reg[idx]! + n.delta[idx]!)
    }
  }
}

function finalizeCustomSolveResult(ctx: PreparedCfrContext): BrowserSolveResult {
  const {
    req,
    startedAt,
    boardCards,
    street,
    pot,
    stack,
    actor,
    numOpponents,
    facing,
    uniqueActions,
    H,
    V,
    heroFullCount,
    villainFullCount,
    M,
    aa,
    bb,
    ww,
    mwCheckEq,
    mwCalledEq,
    heroEqVsVillain,
    iterations,
    K,
    comboNames,
    handClasses,
    lockedRows,
    nodes,
    valsBuf,
  } = ctx

  const L = nodes.length

  // 1. Normalize average strategy across all decision nodes
  for (let ni = 0; ni < L; ni++) {
    const n = nodes[ni]!
    if (n.actor < 0) continue
    const isRootHero = ni === 0 && n.actor === 0
    const uniform = 1 / n.nk
    for (let h = 0; h < n.H; h++) {
      const start = h * n.nk
      if (isRootHero && lockedRows[h] !== null) {
        const locked = lockedRows[h]!
        for (let k = 0; k < n.nk; k++) n.p[start + k] = locked[k]!
        continue
      }
      let sum = 0
      for (let k = 0; k < n.nk; k++) sum += n.avg[start + k]!
      if (sum > 0) {
        for (let k = 0; k < n.nk; k++) n.p[start + k] = n.avg[start + k]! / sum
      } else {
        for (let k = 0; k < n.nk; k++) n.p[start + k] = uniform
      }
    }
    syncNodeEffectiveProbs(n, numOpponents)
  }

  // 2. Evaluate exact root conditional action EVs under the converged 2-player strategy profile
  const rootNode = nodes[0]!
  const rootActionEvSum = new Float64Array(H.length * K)
  const rootCfReach = new Float64Array(H.length)

  // Also track Villain's root-bet response fold probability per Villain combo j for exact blocker analysis
  const firstAggChildIdx = uniqueActions.findIndex(
    (a) => a.kind === 'bet' || a.kind === 'raise' || a.kind === 'allin',
  )
  const vilRespNode =
    firstAggChildIdx >= 0 && nodes[rootNode.children[firstAggChildIdx]!]!.actor === 1
      ? nodes[rootNode.children[firstAggChildIdx]!]!
      : null

  const vilFoldProbByJ = new Float64Array(V.length)
  let totalVilWeight = 0
  let avgVilFoldProb = 0
  for (let j = 0; j < V.length; j++) {
    const vw = V[j]!.w * (V[j]!.scale ?? 1)
    const fp = vilRespNode ? vilRespNode.effP[j * vilRespNode.nk]! : 0
    vilFoldProbByJ[j] = fp
    totalVilWeight += vw
    avgVilFoldProb += vw * fp
  }
  avgVilFoldProb = totalVilWeight > 0 ? avgVilFoldProb / totalVilWeight : 0

  const heroBlockedVilFoldSum = new Float64Array(H.length)
  let profileHeroValue = 0

  for (let m = 0; m < M; m++) {
    const i = aa[m]!
    const j = bb[m]!
    const w = ww[m]!

    for (let ni = L - 1; ni >= 0; ni--) {
      const n = nodes[ni]!
      if (n.actor < 0) {
        valsBuf[ni] = terminalHeroUtility(n, m, pot, mwCheckEq, mwCalledEq)
        continue
      }
      const start = (n.actor === 0 ? i : j) * n.nk
      const effP = n.effP
      const ch = n.children
      let v = 0
      for (let k = 0; k < n.nk; k++) {
        v += effP[start + k]! * valsBuf[ch[k]!]!
      }
      valsBuf[ni] = v
    }

    profileHeroValue += w * valsBuf[0]!
    rootCfReach[i] += w
    heroBlockedVilFoldSum[i] += w * vilFoldProbByJ[j]!
    const base = i * K
    for (let k = 0; k < K; k++) {
      rootActionEvSum[base + k] += w * valsBuf[rootNode.children[k]!]!
    }
  }

  // 3. Exact 2-player Best Response (constrained to locks if locks are active) for true NashConv
  const computeBestResponseGain = (target: 0 | 1): number => {
    const vs = new Float64Array(L * M)
    const oppReach = new Float64Array(L * M)
    for (let m = 0; m < M; m++) oppReach[m] = 1

    for (let ni = 0; ni < L; ni++) {
      const n = nodes[ni]!
      if (n.actor < 0) continue
      const baseNi = ni * M
      for (let m = 0; m < M; m++) {
        const r = oppReach[baseNi + m]!
        if (r === 0) continue
        if (n.actor === target) {
          for (let k = 0; k < n.nk; k++) {
            oppReach[n.children[k]! * M + m] += r
          }
        } else {
          const st = (n.actor === 0 ? aa[m]! : bb[m]!) * n.nk
          for (let k = 0; k < n.nk; k++) {
            oppReach[n.children[k]! * M + m] += r * n.effP[st + k]!
          }
        }
      }
    }

    for (let ni = L - 1; ni >= 0; ni--) {
      const n = nodes[ni]!
      const baseNi = ni * M
      if (n.actor < 0) {
        for (let m = 0; m < M; m++) {
          const heroU = terminalHeroUtility(n, m, pot, mwCheckEq, mwCalledEq)
          vs[baseNi + m] = target === 0 ? heroU : pot - heroU
        }
        continue
      }
      if (n.actor !== target) {
        for (let m = 0; m < M; m++) {
          const st = (n.actor === 0 ? aa[m]! : bb[m]!) * n.nk
          let val = 0
          for (let k = 0; k < n.nk; k++) {
            val += n.effP[st + k]! * vs[n.children[k]! * M + m]!
          }
          vs[baseNi + m] = val
        }
        continue
      }

      const cf = new Float64Array(n.H * n.nk)
      const pick = new Uint16Array(n.H)
      for (let m = 0; m < M; m++) {
        const h = target === 0 ? aa[m]! : bb[m]!
        const weight = ww[m]! * oppReach[baseNi + m]!
        const st = h * n.nk
        for (let k = 0; k < n.nk; k++) {
          cf[st + k] += weight * vs[n.children[k]! * M + m]!
        }
      }
      for (let h = 0; h < n.H; h++) {
        const st = h * n.nk
        let bestK = 0
        for (let k = 1; k < n.nk; k++) {
          if (cf[st + k]! > cf[st + bestK]!) bestK = k
        }
        pick[h] = bestK
      }

      const isRootHero = ni === 0 && target === 0
      for (let m = 0; m < M; m++) {
        const h = target === 0 ? aa[m]! : bb[m]!
        if (isRootHero && lockedRows[h] !== null) {
          const fixed = lockedRows[h]!
          let val = 0
          for (let k = 0; k < n.nk; k++) {
            val += fixed[k]! * vs[n.children[k]! * M + m]!
          }
          vs[baseNi + m] = val
        } else if (target === 1 && numOpponents > 1 && n.multiwayScale !== 'none') {
          const kChosen = pick[h]!
          // Pure action by Villain under symmetric multiway means p_k = 1 -> p0^N = 1 if k=0 else 0
          vs[baseNi + m] = vs[n.children[kChosen]! * M + m]!
        } else {
          vs[baseNi + m] = vs[n.children[pick[h]!]! * M + m]!
        }
      }
    }

    let brVal = 0
    for (let m = 0; m < M; m++) brVal += ww[m]! * vs[m]!
    const profileVal = target === 0 ? profileHeroValue : pot - profileHeroValue
    return Math.max(0, brVal - profileVal)
  }

  const nashConvBb = computeBestResponseGain(0) + computeBestResponseGain(1)
  const exploitabilityBb100 = Number((nashConvBb * 100).toFixed(2))

  // 4. Aggregate root strategy, EVs, genuine EQR, Breakdown, and Card-Removal Blockers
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
  const catBuckets = new Map<
    string,
    { group: 'made' | 'draw'; combos: number; evSum: number; eqSum: number; probsSum: Record<string, number> }
  >()
  const actionTotals: Record<string, number> = Object.fromEntries(uniqueActions.map((a) => [a.code, 0]))
  const cardHeroStats = new Map<number, { wSum: number; passiveSum: number; evSum: number }>()

  let totalW = 0
  let evTotal = 0
  let eqTotal = 0
  let heroPassiveTotal = 0

  const displayPot = req.displayPotBb ?? pot + facing

  for (let h = 0; h < H.length; h++) {
    const hc = handClasses[h]!
    const comboStr = comboNames[h]!
    const hw = H[h]!.w * (H[h]!.scale ?? 1)
    const base = h * K
    const cf = rootCfReach[h]!
    const probs: Record<string, number> = {}
    const actionEvs: Record<string, number> = {}

    let comboEv = 0
    let passiveProb = 0
    for (let k = 0; k < K; k++) {
      const a = uniqueActions[k]!
      const p = rootNode.p[base + k]!
      const aEv = cf > 1e-12 ? rootActionEvSum[base + k]! / cf : 0
      probs[a.code] = Number(p.toFixed(4))
      actionEvs[a.code] = Number(aEv.toFixed(2))
      comboEv += p * aEv
      actionTotals[a.code] += p * hw
      if (a.kind === 'fold' || a.kind === 'check') passiveProb += p
    }

    const isLocked = lockedRows[h] !== null
    const cls = classifyComboOnBoard(H[h]!.a, H[h]!.b, boardCards)
    const eq = heroEqVsVillain[h]!
    const eqShareBb = displayPot * eq
    const eqr = eqShareBb > 0.05 ? Number(Math.max(0, comboEv / eqShareBb).toFixed(2)) : 0

    const condVilFold = cf > 1e-12 ? heroBlockedVilFoldSum[h]! / cf : avgVilFoldProb
    const blockerFoldDelta = Number(((condVilFold - avgVilFoldProb) * 100).toFixed(1))

    totalW += hw
    evTotal += comboEv * hw
    eqTotal += eq * hw
    heroPassiveTotal += passiveProb * hw

    for (const cardIdx of [H[h]!.a, H[h]!.b]) {
      let cs = cardHeroStats.get(cardIdx)
      if (!cs) {
        cs = { wSum: 0, passiveSum: 0, evSum: 0 }
        cardHeroStats.set(cardIdx, cs)
      }
      cs.wSum += hw
      cs.passiveSum += passiveProb * hw
      cs.evSum += comboEv * hw
    }

    const m = matrixAcc.get(hc) ?? {
      combos: 0,
      reach: 0,
      evSum: 0,
      eqSum: 0,
      locked: false,
      probsSum: Object.fromEntries(uniqueActions.map((a) => [a.code, 0])),
      actEvSum: Object.fromEntries(uniqueActions.map((a) => [a.code, 0])),
    }
    m.combos += hw
    m.reach += hw
    m.evSum += comboEv * hw
    m.eqSum += eq * hw
    if (isLocked) m.locked = true
    for (const a of uniqueActions) {
      m.probsSum[a.code] += probs[a.code]! * hw
      m.actEvSum[a.code] += actionEvs[a.code]! * hw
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
      b.combos += hw
      b.evSum += comboEv * hw
      b.eqSum += eq * hw
      for (const a of uniqueActions) b.probsSum[a.code] += probs[a.code]! * hw
      catBuckets.set(bk, b)
    }

    combosOut.push({
      combo: comboStr,
      hand: hc,
      weight: Number(H[h]!.w.toFixed(3)),
      ev: Number(comboEv.toFixed(2)),
      eq: Number(eq.toFixed(3)),
      eqr,
      blockerEvDelta: 0, // Populated once class/range averages are finalized below
      blockerFoldDelta,
      probs,
      actionEvs,
      handCategory: cls.made,
      drawCategory: cls.draw,
      locked: isLocked,
    })
  }

  const avgEv = totalW > 0 ? Number((evTotal / totalW).toFixed(2)) : 0
  const avgEq = totalW > 0 ? Number((eqTotal / totalW).toFixed(3)) : 0.5
  const avgEqr =
    displayPot * avgEq > 0.05 ? Number(Math.max(0, avgEv / (displayPot * avgEq)).toFixed(2)) : 0
  const avgHeroPassivePct = totalW > 0 ? (heroPassiveTotal / totalW) * 100 : 0

  // Populate each combo's exact card-removal EV delta relative to its canonical hand class (or range baseline)
  for (let i = 0; i < combosOut.length; i++) {
    const item = combosOut[i]!
    const clsAcc = matrixAcc.get(item.hand)
    const clsAvgEv = clsAcc && clsAcc.combos > 0 ? clsAcc.evSum / clsAcc.combos : avgEv
    item.blockerEvDelta = Number((item.ev - clsAvgEv).toFixed(2))
  }

  for (const a of uniqueActions) {
    a.totalFreq = totalW > 0 ? Number((actionTotals[a.code]! / totalW).toFixed(4)) : 0
    a.combosCount = Math.round(actionTotals[a.code]!)
  }

  const matrix: BrowserSolveResult['matrix'] = {}
  const zeroProbs = Object.fromEntries(uniqueActions.map((a) => [a.code, 0]))
  for (const hc of grid) {
    const m = matrixAcc.get(hc)
    if (!m || m.combos <= 0) {
      matrix[hc] = {
        hand: hc,
        combos: 0,
        reach: 0,
        ev: 0,
        eq: 0,
        eqr: 0,
        probs: { ...zeroProbs },
        actionEvs: { ...zeroProbs },
      }
    } else {
      const maxCombos = hc.length === 2 ? 6 : hc.endsWith('s') ? 4 : 12
      const cellEv = Number((m.evSum / m.combos).toFixed(2))
      const cellEq = Number((m.eqSum / m.combos).toFixed(3))
      const cellEqShare = displayPot * cellEq
      matrix[hc] = {
        hand: hc,
        combos: Number(m.combos.toFixed(2)),
        reach: Number(Math.min(1, m.reach / maxCombos).toFixed(3)),
        ev: cellEv,
        eq: cellEq,
        eqr: cellEqShare > 0.05 ? Number(Math.max(0, cellEv / cellEqShare).toFixed(2)) : 0,
        locked: m.locked,
        probs: Object.fromEntries(
          uniqueActions.map((a) => [a.code, Number((m.probsSum[a.code]! / m.combos).toFixed(4))]),
        ),
        actionEvs: Object.fromEntries(
          uniqueActions.map((a) => [a.code, Number((m.actEvSum[a.code]! / m.combos).toFixed(2))]),
        ),
      }
    }
  }

  const breakdown = [...catBuckets.entries()]
    .sort((a, b) => b[1].combos - a[1].combos)
    .map(([k, b]) => ({
      category: k.split(':')[1]!,
      group: b.group,
      combos: Number(b.combos.toFixed(1)),
      pct: totalW ? Number(((b.combos / totalW) * 100).toFixed(1)) : 0,
      ev: b.combos ? Number((b.evSum / b.combos).toFixed(2)) : 0,
      eq: b.combos ? Number((b.eqSum / b.combos).toFixed(3)) : 0,
      probs: Object.fromEntries(
        uniqueActions.map((a) => [a.code, b.combos ? Number((b.probsSum[a.code]! / b.combos).toFixed(4)) : 0]),
      ),
    }))

  // Genuine strategy & card-removal derived blockers across all non-board cards in H ∪ V
  const boardSet = new Set(boardCards)
  const candidateCards = new Set<number>()
  for (const h of H) {
    if (!boardSet.has(h.a)) candidateCards.add(h.a)
    if (!boardSet.has(h.b)) candidateCards.add(h.b)
  }
  for (const v of V) {
    if (!boardSet.has(v.a)) candidateCards.add(v.a)
    if (!boardSet.has(v.b)) candidateCards.add(v.b)
  }

  const avgVilContPct = (1 - avgVilFoldProb) * 100
  const blockers = [...candidateCards]
    .map((c) => {
      const cText = cardText(c)
      const hStat = cardHeroStats.get(c)
      const heroFoldDeltaPct =
        hStat && hStat.wSum > 0
          ? Number(((hStat.passiveSum / hStat.wSum) * 100 - avgHeroPassivePct).toFixed(1))
          : 0

      // Villain continue % when card `c` is blocked (removed from Villain's range)
      let unblockedVilW = 0
      let unblockedVilContSum = 0
      for (let j = 0; j < V.length; j++) {
        const vj = V[j]!
        if (vj.a === c || vj.b === c) continue
        const vw = vj.w * (vj.scale ?? 1)
        unblockedVilW += vw
        unblockedVilContSum += vw * (1 - vilFoldProbByJ[j]!)
      }
      const vilContWhenBlockedPct = unblockedVilW > 0 ? (unblockedVilContSum / unblockedVilW) * 100 : avgVilContPct
      const villainContinueDeltaPct = Number((vilContWhenBlockedPct - avgVilContPct).toFixed(1))

      const evShiftBb =
        hStat && hStat.wSum > 0
          ? Number((hStat.evSum / hStat.wSum - avgEv).toFixed(2))
          : Number(((-villainContinueDeltaPct / 100) * pot * 0.5).toFixed(2))

      return {
        card: cText,
        rank: cText[0]!,
        suit: cText[1]!,
        heroFoldDeltaPct,
        villainContinueDeltaPct,
        evShiftBb,
      }
    })
    .sort(
      (a, b) =>
        Math.abs(b.evShiftBb) +
        Math.abs(b.villainContinueDeltaPct) * 0.02 -
        (Math.abs(a.evShiftBb) + Math.abs(a.villainContinueDeltaPct) * 0.02) ||
        a.card.localeCompare(b.card),
    )
    .slice(0, 5)

  const normWeight = iterations * (iterations + 1) * 0.5
  const endedAt = nowMs()

  return {
    spotKey: `custom|${req.board}|${pot}|${stack}|${numOpponents > 1 ? `${numOpponents}w|` : ''}${normWeight}`,
    street,
    board: boardCards.map(cardText).join(''),
    actorPos: req.actorPos || actor,
    villainPos: req.villainPos || (actor === 'OOP' ? 'IP' : 'OOP'),
    potBb: displayPot,
    stackBb: req.displayStackBb ?? stack,
    iterations,
    elapsedMs: Math.max(1, Math.round(endedAt - startedAt)),
    exploitabilityBb100,
    exactPrecomputed: false,
    solvedInBrowser: true,
    actions: uniqueActions,
    heroRangeCount: Math.max(1, Math.round(totalW || heroFullCount)),
    villainRangeCount: Math.max(1, villainFullCount),
    avgEv,
    avgEq,
    avgEqr,
    matrix,
    combos: combosOut.slice(0, 120),
    breakdown,
    blockers,
  }
}

/**
 * Genuine two-player extensive-form CFR+ solver running client-side in Web Worker / browser.
 * Computes equilibrium strategies, conditional action EVs, true Best-Response NashConv,
 * nodelocking counter-equilibria, EQR, and card-removal blocker deltas.
 */
export function solveCustomSpotInBrowser(
  req: BrowserSolveRequest,
  onProgress?: (pct: number) => void,
): BrowserSolveResult {
  const ctx = prepareCustomSolveContext(req)
  for (let r = 0; r < ctx.runoutBoards.length; r++) {
    accumulateRunoutBoard(ctx, r)
  }
  finalizePairwiseEquities(ctx)
  for (let t = 1; t <= ctx.iterations; t++) {
    if (onProgress && t % 40 === 0) onProgress(Math.round((t / ctx.iterations) * 100))
    runCfrIteration(ctx, t)
  }
  return finalizeCustomSolveResult(ctx)
}

/**
 * Cooperative time-sliced async CFR+ solver: yields to the event loop every ~8ms so
 * UI animations/inputs stay smooth and Web Workers can process cancellation messages mid-solve.
 */
export async function solveCustomSpotAsync(
  req: BrowserSolveRequest,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal,
): Promise<BrowserSolveResult> {
  throwIfAborted(signal)
  const ctx = prepareCustomSolveContext(req)
  let lastPct = -1
  const emitProgress = (pct: number) => {
    const clamped = Math.max(1, Math.min(99, Math.round(pct)))
    if (onProgress && clamped !== lastPct) {
      lastPct = clamped
      onProgress(clamped)
    }
  }

  let sliceStart = nowMs()
  const totalRunouts = Math.max(1, ctx.runoutBoards.length)
  for (let r = 0; r < ctx.runoutBoards.length; r++) {
    throwIfAborted(signal)
    accumulateRunoutBoard(ctx, r)
    if (nowMs() - sliceStart >= 8) {
      emitProgress(5 + ((r + 1) / totalRunouts) * 35)
      await yieldToEventLoop()
      throwIfAborted(signal)
      sliceStart = nowMs()
    }
  }
  finalizePairwiseEquities(ctx)
  emitProgress(40)

  sliceStart = nowMs()
  for (let t = 1; t <= ctx.iterations; t++) {
    throwIfAborted(signal)
    runCfrIteration(ctx, t)
    if (t === ctx.iterations || nowMs() - sliceStart >= 8 || t % 40 === 0) {
      emitProgress(40 + (t / ctx.iterations) * 59)
      if (nowMs() - sliceStart >= 8 && t < ctx.iterations) {
        await yieldToEventLoop()
        throwIfAborted(signal)
        sliceStart = nowMs()
      }
    }
  }
  throwIfAborted(signal)
  return finalizeCustomSolveResult(ctx)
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
