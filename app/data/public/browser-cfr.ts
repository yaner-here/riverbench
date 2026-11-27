import { cardText, cards, grid, handClass, parseRange } from './poker.js'
import {
  Arena,
  getGtoWasmSync,
  jsCardToNative,
  preloadGtoWasm,
  readLastWasmError,
  type GtoWasmExports,
} from './wasm-solver.ts'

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

interface TreeTopologyNode {
  actor: 0 | 1 | -1
  terminalKind: 'none' | 'fold' | 'showdown'
  winner: 0 | 1 | -1
  inv0: number
  inv1: number
  children: Int32Array
  multiwayScale: 'none' | 'vil_vs_bet' | 'vil_after_check'
}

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

  for (const grp of classes) {
    const origSum = grp.reduce((s, x) => s + x.w, 0)
    const chosen = pickedPerGroup.get(grp)!
    const chosenSum = chosen.reduce((s, x) => s + x.w, 0)
    const ratio = chosenSum > 0 ? origSum / chosenSum : 1
    for (const c of chosen) c.scale = ratio
  }

  return out
}

function buildBrowserStreetTopology(params: {
  pot: number
  stack: number
  facing: number
  actor: 'OOP' | 'IP'
  numOpponents: number
  uniqueActions: BrowserAction[]
}): TreeTopologyNode[] {
  const { pot, stack, facing, actor, numOpponents, uniqueActions } = params
  const rawNodes: Array<{
    actor: 0 | 1 | -1
    terminalKind: 'none' | 'fold' | 'showdown'
    winner: 0 | 1 | -1
    inv0: number
    inv1: number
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
      children: [],
      multiwayScale: 'none',
    })

  const buildHeroVsRaiseSubtree = (heroInv: number, vilTarget: number, allowRejam: boolean): number => {
    const nodeIdx = addNode({
      actor: 0,
      terminalKind: 'none',
      winner: -1,
      inv0: heroInv,
      inv1: vilTarget,
      children: [],
      multiwayScale: 'none',
    })
    const foldChild = addTerminalFold(1, heroInv, vilTarget)
    const callChild = addTerminalShowdown(vilTarget, vilTarget)
    const children = [foldChild, callChild]

    if (allowRejam && vilTarget < stack - 0.05) {
      const jamNode = addNode({
        actor: 1,
        terminalKind: 'none',
        winner: -1,
        inv0: stack,
        inv1: vilTarget,
        children: [],
        multiwayScale: 'none',
      })
      rawNodes[jamNode]!.children.push(
        addTerminalFold(0, stack, vilTarget),
        addTerminalShowdown(stack, stack),
      )
      children.push(jamNode)
    }

    rawNodes[nodeIdx]!.children = children
    return nodeIdx
  }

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
      children: [],
      multiwayScale: numOpponents > 1 && vilInv === 0 ? 'vil_vs_bet' : 'none',
    })
    const foldChild = addTerminalFold(0, clampedHero, vilInv)
    const callChild = addTerminalShowdown(clampedHero, clampedHero)
    const children = [foldChild, callChild]

    if (allowVillainRaise && clampedHero < stack - 0.05) {
      const potAfterCall = pot + 2 * clampedHero
      const raiseTarget = Number(Math.min(stack, Math.max(clampedHero * 2.2, clampedHero + potAfterCall * 0.75)).toFixed(1))
      if (raiseTarget > clampedHero + 0.05) {
        const isJam = raiseTarget >= stack - 0.05
        const heroResp = buildHeroVsRaiseSubtree(clampedHero, isJam ? stack : raiseTarget, !isJam)
        children.push(heroResp)
      }
    }

    rawNodes[nodeIdx]!.children = children
    return nodeIdx
  }

  const fClamped = facing > 0 ? Math.min(stack, facing) : 0
  const rootIdx = addNode({
    actor: 0,
    terminalKind: 'none',
    winner: -1,
    inv0: 0,
    inv1: fClamped,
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
    const candidateStabs = uniqueActions
      .filter((a) => a.kind === 'bet' || a.kind === 'allin')
      .map((a) => Math.min(stack, Math.max(0.5, Number(a.sizeBb ?? pot * 0.5))))
    const stabSizes = [
      ...new Set(
        candidateStabs.length > 0
          ? [candidateStabs[0]!, candidateStabs[candidateStabs.length - 1]!]
          : [Number(Math.min(stack, pot * 0.5).toFixed(1))],
      ),
    ]
      .filter((s) => s > 0 && s <= stack)
      .sort((a, b) => a - b)

    for (const a of uniqueActions) {
      if (a.kind === 'check') {
        if (actor === 'IP') {
          rootChildren.push(addTerminalShowdown(0, 0))
        } else {
          const vilAfterCheckIdx = addNode({
            actor: 1,
            terminalKind: 'none',
            winner: -1,
            inv0: 0,
            inv1: 0,
            children: [],
            multiwayScale: numOpponents > 1 ? 'vil_after_check' : 'none',
          })
          const vChildren: number[] = [addTerminalShowdown(0, 0)]
          for (const sb of stabSizes) {
            const isJam = sb >= stack - 0.05
            vChildren.push(buildHeroVsRaiseSubtree(0, isJam ? stack : sb, !isJam))
          }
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

  // Parent-first topological order (root = 0, parent index < child index)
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

  return order.map((oldIdx) => {
    const raw = rawNodes[oldIdx]!
    return {
      actor: raw.actor,
      terminalKind: raw.terminalKind,
      winner: raw.winner,
      inv0: raw.inv0,
      inv1: raw.inv1,
      children: Int32Array.from(raw.children.map((c) => oldToNew[c]!)),
      multiwayScale: raw.multiwayScale,
    }
  })
}

interface PreparedWasmContext {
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
  remainingDeck: number[]
  drawsNeeded: number
  iterations: number
  K: number
  comboNames: string[]
  handClasses: string[]
  lockedMask: Uint8Array
  lockedProbsFlat: Float64Array
  M: number
  aa: Int32Array
  bb: Int32Array
  ww: Float64Array
  topology: TreeTopologyNode[]
  runoutBoards: number[][]
  firstAggChildIdx: number
}

function prepareWasmSolveContext(req: BrowserSolveRequest): PreparedWasmContext {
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
  const lockedMask = new Uint8Array(H.length)
  const lockedProbsFlat = new Float64Array(H.length * K)

  for (let h = 0; h < H.length; h++) {
    const comboName = cardText(H[h]!.a) + cardText(H[h]!.b)
    const clsName = handClass(H[h]!.a, H[h]!.b)
    comboNames[h] = comboName
    handClasses[h] = clsName

    const locked = lockMap.get(comboName) ?? lockMap.get(clsName)
    if (locked) {
      lockedMask[h] = 1
      let sumL = 0
      const base = h * K
      for (let k = 0; k < K; k++) {
        const w = Math.max(0, locked[uniqueActions[k]!.code] ?? 0)
        lockedProbsFlat[base + k] = w
        sumL += w
      }
      for (let k = 0; k < K; k++) {
        lockedProbsFlat[base + k] = sumL > 0 ? lockedProbsFlat[base + k]! / sumL : 1 / K
      }
    }
  }

  const topology = buildBrowserStreetTopology({
    pot,
    stack,
    facing,
    actor,
    numOpponents,
    uniqueActions,
  })

  const firstAggChildIdx = uniqueActions.findIndex(
    (a) => a.kind === 'bet' || a.kind === 'raise' || a.kind === 'allin',
  )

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
    remainingDeck,
    drawsNeeded,
    iterations,
    K,
    comboNames,
    handClasses,
    lockedMask,
    lockedProbsFlat,
    M,
    aa,
    bb,
    ww,
    topology,
    runoutBoards,
    firstAggChildIdx,
  }
}

function createWasmFastSession(ctx: PreparedWasmContext, wasm: GtoWasmExports) {
  const arena = new Arena(wasm)
  let sessionId = 0
  try {
    const boardNative = ctx.boardCards.map(jsCardToNative)
    const runoutsFlat = new Uint32Array(ctx.runoutBoards.length * 5)
    for (let r = 0; r < ctx.runoutBoards.length; r++) {
      const b5 = ctx.runoutBoards[r]!
      for (let k = 0; k < 5; k++) runoutsFlat[r * 5 + k] = jsCardToNative(b5[k]!)
    }
    const remDeckNative = ctx.remainingDeck.map(jsCardToNative)

    const heroCardsFlat = new Uint32Array(ctx.H.length * 2)
    for (let i = 0; i < ctx.H.length; i++) {
      heroCardsFlat[i * 2] = jsCardToNative(ctx.H[i]!.a)
      heroCardsFlat[i * 2 + 1] = jsCardToNative(ctx.H[i]!.b)
    }

    const vilWeights = new Float64Array(ctx.V.length)
    const vilCardsFlat = new Uint32Array(ctx.V.length * 2)
    for (let j = 0; j < ctx.V.length; j++) {
      vilWeights[j] = ctx.V[j]!.w * (ctx.V[j]!.scale ?? 1)
      vilCardsFlat[j * 2] = jsCardToNative(ctx.V[j]!.a)
      vilCardsFlat[j * 2 + 1] = jsCardToNative(ctx.V[j]!.b)
    }

    const numNodes = ctx.topology.length
    const nodeMeta = new Int32Array(numNodes * 7)
    const nodeInv = new Float64Array(numNodes * 2)
    const allChildren: number[] = []
    for (let ni = 0; ni < numNodes; ni++) {
      const n = ctx.topology[ni]!
      const off = ni * 7
      nodeMeta[off + 0] = n.actor
      nodeMeta[off + 1] = n.terminalKind === 'fold' ? 1 : n.terminalKind === 'showdown' ? 2 : 0
      nodeMeta[off + 2] = n.winner
      nodeMeta[off + 3] =
        n.multiwayScale === 'vil_vs_bet' ? 1 : n.multiwayScale === 'vil_after_check' ? 2 : 0
      nodeMeta[off + 4] = allChildren.length
      nodeMeta[off + 5] = n.children.length
      nodeMeta[off + 6] = 0
      nodeInv[ni * 2 + 0] = n.inv0
      nodeInv[ni * 2 + 1] = n.inv1
      for (let k = 0; k < n.children.length; k++) allChildren.push(n.children[k]!)
    }

    sessionId = wasm.gto_fast_create(
      0, // Variant::nlhe
      2, // holeCount
      ctx.pot,
      ctx.numOpponents,
      ctx.iterations,
      ctx.drawsNeeded,
      arena.allocU32(boardNative),
      boardNative.length,
      arena.allocU32(runoutsFlat),
      ctx.runoutBoards.length,
      arena.allocU32(remDeckNative),
      remDeckNative.length,
      arena.allocU32(heroCardsFlat),
      ctx.H.length,
      arena.allocF64(vilWeights),
      arena.allocU32(vilCardsFlat),
      ctx.V.length,
      arena.allocI32(ctx.aa),
      arena.allocI32(ctx.bb),
      arena.allocF64(ctx.ww),
      ctx.M,
      arena.allocI32(nodeMeta),
      arena.allocF64(nodeInv),
      numNodes,
      arena.allocI32(allChildren),
      allChildren.length,
      arena.allocU8(ctx.lockedMask),
      arena.allocF64(ctx.lockedProbsFlat),
      ctx.firstAggChildIdx,
    )
  } finally {
    arena.freeAll()
  }

  if (!sessionId) {
    throw new Error(readLastWasmError(wasm))
  }

  let destroyed = false
  return {
    stepRunouts(batch: number): number {
      const done = wasm.gto_fast_step_runouts(sessionId, Math.max(1, batch))
      if (done < 0) throw new Error(readLastWasmError(wasm))
      return done
    },
    stepCfr(batch: number): number {
      const done = wasm.gto_fast_step_cfr(sessionId, Math.max(1, batch))
      if (done < 0) throw new Error(readLastWasmError(wasm))
      return done
    },
    finalize(): BrowserSolveResult {
      const outArena = new Arena(wasm)
      try {
        const HLen = ctx.H.length
        const VLen = ctx.V.length
        const K = ctx.K
        const rootProbsPtr = outArena.allocEmptyF64(HLen * K)
        const rootActionEvsPtr = outArena.allocEmptyF64(HLen * K)
        const heroEqPtr = outArena.allocEmptyF64(HLen)
        const heroCfReachPtr = outArena.allocEmptyF64(HLen)
        const heroBlockedVilFoldPtr = outArena.allocEmptyF64(HLen)
        const vilFoldProbPtr = outArena.allocEmptyF64(VLen)
        const scalarsPtr = outArena.allocEmptyF64(3)

        const rc = wasm.gto_fast_finalize(
          sessionId,
          rootProbsPtr,
          rootActionEvsPtr,
          heroEqPtr,
          heroCfReachPtr,
          heroBlockedVilFoldPtr,
          vilFoldProbPtr,
          scalarsPtr,
        )
        if (rc !== 0) throw new Error(readLastWasmError(wasm))

        return assembleBrowserSolveResult(
          ctx,
          outArena.readF64(rootProbsPtr, HLen * K),
          outArena.readF64(rootActionEvsPtr, HLen * K),
          outArena.readF64(heroEqPtr, HLen),
          outArena.readF64(heroCfReachPtr, HLen),
          outArena.readF64(heroBlockedVilFoldPtr, HLen),
          outArena.readF64(vilFoldProbPtr, VLen),
          outArena.readF64(scalarsPtr, 3),
        )
      } finally {
        outArena.freeAll()
      }
    },
    destroy() {
      if (!destroyed) {
        destroyed = true
        wasm.gto_fast_destroy(sessionId)
      }
    },
  }
}

function assembleBrowserSolveResult(
  ctx: PreparedWasmContext,
  rootProbs: Float64Array,
  rootActionEvSum: Float64Array,
  heroEqVsVillain: Float64Array,
  rootCfReach: Float64Array,
  heroBlockedVilFoldSum: Float64Array,
  vilFoldProbByJ: Float64Array,
  scalars: Float64Array,
): BrowserSolveResult {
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
    iterations,
    K,
    comboNames,
    handClasses,
    lockedMask,
  } = ctx

  const nashConvBb = scalars[1]!
  const avgVilFoldProb = scalars[2]!
  const exploitabilityBb100 = Number((nashConvBb * 100).toFixed(2))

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
      const p = rootProbs[base + k]!
      const aEv = cf > 1e-12 ? rootActionEvSum[base + k]! / cf : 0
      probs[a.code] = Number(p.toFixed(4))
      actionEvs[a.code] = Number(aEv.toFixed(2))
      comboEv += p * aEv
      actionTotals[a.code] += p * hw
      if (a.kind === 'fold' || a.kind === 'check') passiveProb += p
    }

    const isLocked = lockedMask[h] === 1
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
      blockerEvDelta: 0,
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
 * Synchronous extensive-form CFR+ solver powered by `native/gto` WebAssembly SIMD.
 */
export function solveCustomSpotInBrowser(
  req: BrowserSolveRequest,
  onProgress?: (pct: number) => void,
): BrowserSolveResult {
  const wasm = getGtoWasmSync()
  const ctx = prepareWasmSolveContext(req)
  const sess = createWasmFastSession(ctx, wasm)
  try {
    sess.stepRunouts(ctx.runoutBoards.length)
    let done = 0
    while (done < ctx.iterations) {
      done = sess.stepCfr(40)
      if (onProgress) onProgress(Math.round((done / ctx.iterations) * 100))
    }
    return sess.finalize()
  } finally {
    sess.destroy()
  }
}

/**
 * Cooperative time-sliced async CFR+ solver powered by `native/gto` WebAssembly SIMD.
 * Yields between WASM slices so Worker cancellation and UI animations remain responsive.
 */
export async function solveCustomSpotAsync(
  req: BrowserSolveRequest,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal,
): Promise<BrowserSolveResult> {
  throwIfAborted(signal)
  const wasm = await preloadGtoWasm()
  throwIfAborted(signal)

  const ctx = prepareWasmSolveContext(req)
  let lastPct = -1
  const emitProgress = (pct: number) => {
    const clamped = Math.max(1, Math.min(99, Math.round(pct)))
    if (onProgress && clamped !== lastPct) {
      lastPct = clamped
      onProgress(clamped)
    }
  }

  const sess = createWasmFastSession(ctx, wasm)
  try {
    let sliceStart = nowMs()
    const totalRunouts = Math.max(1, ctx.runoutBoards.length)
    let doneRunouts = 0
    while (doneRunouts < totalRunouts) {
      throwIfAborted(signal)
      doneRunouts = sess.stepRunouts(8)
      if (nowMs() - sliceStart >= 8 || doneRunouts >= totalRunouts) {
        emitProgress(5 + (doneRunouts / totalRunouts) * 35)
        await yieldToEventLoop()
        throwIfAborted(signal)
        sliceStart = nowMs()
      }
    }

    sliceStart = nowMs()
    let doneCfr = 0
    while (doneCfr < ctx.iterations) {
      throwIfAborted(signal)
      doneCfr = sess.stepCfr(40)
      emitProgress(40 + (doneCfr / ctx.iterations) * 59)
      if (doneCfr < ctx.iterations && (nowMs() - sliceStart >= 8 || doneCfr % 120 === 0)) {
        await yieldToEventLoop()
        throwIfAborted(signal)
        sliceStart = nowMs()
      }
    }

    throwIfAborted(signal)
    return sess.finalize()
  } finally {
    sess.destroy()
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
