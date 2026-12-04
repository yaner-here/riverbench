import type { BrowserSolveRequest, BrowserSolveResult } from './types.ts'
import type { SpotAction } from '../gto-library-types.ts'
import {
  type ComboEntry,
  parseOmahaBrowserRange,
  combosOverlap,
  compactRangeCaps,
  capRangeStratified,
} from './ranges.ts'
import { nowMs } from './runtime.ts'
import { cards, parseRange, cardText, handClass } from '../poker.js'
import { DEFAULT_HOLDEM_BET_PCTS, postflopBetCode, streetForBoardSize } from '../hand-progression.ts'
import { parseWasmIterationBudget, parseNashConvTarget } from '../wasm-solver.ts'

export interface PreparedWasmContext {
  req: BrowserSolveRequest
  variant: 'nlhe' | 'plo4' | 'plo5'
  useCompactExact: boolean
  startedAt: number
  boardCards: number[]
  street: BrowserSolveResult['street']
  pot: number
  stack: number
  actor: 'OOP' | 'IP'
  numOpponents: number
  facing: number
  uniqueActions: SpotAction[]
  H: ComboEntry[]
  V: ComboEntry[]
  heroFullCount: number
  villainFullCount: number
  heroInputCount: number
  heroInputByClass: Record<string, number>
  villainInputCount: number
  iterations: number
  nashConvTarget?: number
  K: number
  lockedMask: Uint8Array
  lockedProbsFlat: Float64Array
  M: number
  aa: Int32Array
  bb: Int32Array
  ww: Float64Array
}

export function prepareWasmSolveContext(req: BrowserSolveRequest): PreparedWasmContext {
  const startedAt = nowMs()
  const variant = req.variant ?? 'nlhe'
  const holeCount: 2 | 4 | 5 = variant === 'plo4' ? 4 : variant === 'plo5' ? 5 : 2
  const potLimit = variant !== 'nlhe'

  const boardCards = cards(req.board || '') as number[]
  const street = streetForBoardSize(boardCards.length)
  if (!street) throw new Error('公共牌必须为 0、3、4 或 5 张。')

  const actor = req.actor ?? 'OOP'
  const node = req.bettingNode
  const hero = node?.seats[actor === 'OOP' ? 0 : 1]
  const snapshotStack = Number(req.stack)
  const stack = hero ? (hero.behind + hero.street) / 1000 : snapshotStack > 0 && Number.isFinite(snapshotStack) ? snapshotStack : 97
  const numOpponents = Math.max(1, Math.min(8, Math.trunc(req.numOpponents ?? 1)))
  if (numOpponents !== 1) throw new Error('双人求解需要两个仍在池中的座位。')
  const facing = node && hero ? Math.min(hero.behind, node.price - hero.street) / 1000 : Math.max(0, Number(req.facingBetBb ?? 0))
  const price = node ? node.price / 1000 : facing
  const pot = node ? (node.deadPot + node.seats.reduce((sum, s) => sum + s.committed, 0)) / 1000 - facing : Math.max(0.5, Number(req.pot) || 6)
  // pot excludes the outstanding wager. Add it and the actor’s call to size a raise.
  const potAfterCall = pot + 2 * facing
  const sizeUnit = req.sizeUnit ?? 'pot_pct'

  const sizeDecimals = node || sizeUnit === 'bb' ? 2 : 1
  const defaultBets = potLimit ? [50, 100] : DEFAULT_HOLDEM_BET_PCTS
  const rawBetSizes = (req.betSizes?.length ? req.betSizes : defaultBets).slice(0, 4)
  const rawRaiseSizes = (req.raiseSizes?.length ? req.raiseSizes : rawBetSizes).slice(0, 2)
  const minRaiseBb = node ? price + node.increment / 1000 : facing * 2
  const maxBetTarget = potLimit ? Math.min(stack, pot) : stack
  const maxRaiseTarget = potLimit ? Math.min(stack, price + potAfterCall) : stack
  const callOrFoldOnly = facing > 0 && req.canRaise === false
  const useCompactExact = req.precisionMode === 'exact' && numOpponents === 1 &&
    (boardCards.length === 4 || boardCards.length === 5 || (boardCards.length === 3 && req.compactAlgorithm !== undefined))
  const exactMinTarget = facing === 0 ? 1 : node ? minRaiseBb : facing + Math.max(1, facing)

  const actions: SpotAction[] =
    facing > 0
      ? [
          { code: 'F', label: 'Fold', sizeBb: null, kind: 'fold', totalFreq: 0, combosCount: 0 },
          { code: 'C', label: 'Call', sizeBb: null, kind: 'call', totalFreq: 0, combosCount: 0 },
          ...(!callOrFoldOnly && maxRaiseTarget > price
            ? (node ? [0, ...rawRaiseSizes] : rawRaiseSizes).map((s) => {
                const rawBb = sizeUnit === 'bb' ? s : price + potAfterCall * (s / 100)
                const requestedBb = Number(rawBb.toFixed(sizeDecimals))
                const bb = Number(Math.min(maxRaiseTarget, Math.max(minRaiseBb, requestedBb)).toFixed(2))
                const isAllin = bb >= stack
                return {
                  code: isAllin ? 'RAI' : `R${bb}`,
                  label: isAllin ? `Allin ${bb}` : `Raise ${bb}`,
                  sizeBb: bb,
                  kind: (isAllin ? 'allin' : 'raise') as SpotAction['kind'],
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
            const bb = Number(Math.min(maxBetTarget, Math.max(node ? 1 : 0.5, rawBb)).toFixed(2))
            const isAllin = bb >= stack
            return {
              code: isAllin ? 'RAI' : postflopBetCode(bb, pot, sizeUnit === 'pot_pct' ? `B${s}` : undefined),
              label: isAllin ? `Allin ${bb}` : `Bet ${bb}`,
              sizeBb: bb,
              kind: (isAllin ? 'allin' : 'bet') as SpotAction['kind'],
              totalFreq: 0,
              combosCount: 0,
            }
          }),
        ]

  const sourceActions = !callOrFoldOnly && req.customActions?.length ? req.customActions : actions
  // Native edges are identified by passive action or absolute raise-to amount.
  // Keep the source codes so locks on two sizes clipped to the same edge add together.
  const edges = new Map<number | string, SpotAction>()
  const lockCodes = new Map<SpotAction, Set<string>>()
  for (const source of sourceActions) {
    let action = source
    let edge: number | string = source.kind
    if (source.kind === 'bet' || source.kind === 'raise' || source.kind === 'allin') {
      const cap = facing > 0 ? maxRaiseTarget : maxBetTarget
      const target = Number(Math.min(cap, source.sizeBb ?? stack).toFixed(2))
      if ((node || useCompactExact) && target < exactMinTarget && target !== stack) continue
      edge = target
      const raisesPrice = facing > 0 || (street === 'preflop' && source.kind === 'raise')
      const kind = target === stack ? 'allin' : raisesPrice ? 'raise' : 'bet'
      const code = kind === 'allin' ? 'RAI' : kind === 'bet' ? postflopBetCode(target, pot, source.code) : `R${target}`
      if (source.kind !== kind || source.code !== code || source.sizeBb !== target) {
        const label = kind === 'allin' ? 'Allin' : kind === 'raise' ? 'Raise' : 'Bet'
        action = { ...source, kind, code, sizeBb: target, label: `${label} ${target}` }
      }
    }
    const existing = edges.get(edge)
    if (existing) {
      lockCodes.get(existing)!.add(source.code)
    } else {
      edges.set(edge, action)
      lockCodes.set(action, new Set([action.code, source.code]))
    }
  }
  const uniqueActions = [...edges.values()]

  // The C++ engine orders passive actions first, then increasing raise-to amounts.
  const nativeOrder = (action: SpotAction) =>
    action.kind === 'check' || action.kind === 'fold' ? -2 : action.kind === 'call' ? -1 : action.sizeBb ?? stack
  uniqueActions.sort((a, b) => nativeOrder(a) - nativeOrder(b))

  let heroRange: ComboEntry[]
  let oppRange: ComboEntry[]
  if (holeCount === 2) {
    const oopCombos = parseRange(req.oopRange || 'QQ+,AKs,AKo,AQs,KQs,JTs,T9s,98s,77,44', boardCards)
    const ipCombos = parseRange(req.ipRange || 'JJ+,AQs+,AQo,KQs,QJs,JTs,T9s,87s,66', boardCards)
    if (!oopCombos.length) throw new Error('OOP 范围剔除公共牌后没有可用组合。')
    if (!ipCombos.length) throw new Error('IP 范围剔除公共牌后没有可用组合。')
    const [h2, v2] = actor === 'IP' ? [ipCombos, oopCombos] : [oopCombos, ipCombos]
    heroRange = h2.map((c) => ({
      holes: [c.a, c.b],
      w: c.w,
      scale: 1,
      combo: cardText(c.a) + cardText(c.b),
      cls: handClass(c.a, c.b),
    }))
    oppRange = v2.map((c) => ({
      holes: [c.a, c.b],
      w: c.w,
      scale: 1,
      combo: cardText(c.a) + cardText(c.b),
      cls: handClass(c.a, c.b),
    }))
  } else {
    let hPlo = parseOmahaBrowserRange(req.oopRange, boardCards, holeCount, `oop|${req.oopRange}`)
    let vPlo = parseOmahaBrowserRange(req.ipRange, boardCards, holeCount, `ip|${req.ipRange}`)
    if (actor === 'IP') [hPlo, vPlo] = [vPlo, hPlo]
    heroRange = hPlo
    oppRange = vPlo
  }

  if (holeCount === 2) {
    // Do this before picking class representatives so a colliding suit cannot hide a legal class.
    const compatibleHero = heroRange.filter((hero) => oppRange.some((opp) => !combosOverlap(hero.holes, opp.holes)))
    oppRange = oppRange.filter((opp) => compatibleHero.some((hero) => !combosOverlap(hero.holes, opp.holes)))
    heroRange = compatibleHero
  }

  const heroFullCount = Math.round(heroRange.reduce((s, c) => s + c.w, 0))
  const villainFullCount = Math.round(oppRange.reduce((s, c) => s + c.w, 0))

  const openingSizes = uniqueActions.filter((action) => (action.sizeBb ?? 0) > 0).length
  const heroCap = holeCount === 2 ? 112 : 56
  const villainCap = holeCount === 2 ? 68 : 44
  const singleStreetCaps: Record<BrowserSolveResult['street'], [number, number]> = {
    preflop: [24, 6], flop: [36, 8], turn: [80, 24],
    river: [holeCount === 2 ? Math.max(heroCap, new Set(heroRange.map(({ cls }) => cls)).size) : heroCap, villainCap],
  }
  const [baseHeroCap, baseVilCap] = useCompactExact
    ? compactRangeCaps(street, heroRange.length, oppRange.length, openingSizes, heroCap, villainCap)
    : singleStreetCaps[street]
  const heroInputByClass: Record<string, number> = {}
  for (const { cls } of heroRange) heroInputByClass[cls] = (heroInputByClass[cls] ?? 0) + 1
  const coverClasses = req.preserveHeroClasses !== false && holeCount === 2 && !useCompactExact && (street !== 'preflop' || req.preserveHeroClasses === true)
  const maxHeroCap = coverClasses ? Math.max(baseHeroCap, Object.keys(heroInputByClass).length) : baseHeroCap
  // The fast flop keeps at least four opponent representatives. On later streets,
  // divide the original pair budget across the larger acting range.
  const maxVilCap = coverClasses ? Math.max(4, Math.ceil(baseHeroCap * baseVilCap / maxHeroCap)) : baseVilCap

  const lockMap = new Map<string, Record<string, number>>()
  for (const lock of req.locks ?? []) {
    lockMap.set(lock.hand.trim(), lock.probs)
  }
  const weightSamples = holeCount === 2 && (coverClasses || req.preserveHeroClasses === true || req.sampleRangeByWeight === true)
  const priorities = holeCount === 2 && req.preferredHeroHands?.length
    ? new Map(req.preferredHeroHands.map((hand, index) => [hand, index])) : undefined
  const preferred = (entry: ComboEntry) => priorities?.has(entry.combo) || priorities?.has(entry.cls)
  const H = capRangeStratified(heroRange, maxHeroCap, lockMap, weightSamples, priorities)
  // A retained response strategy needs a representative of each opponent hand class as well.
  const responseCap = req.retainStrategyTree && !useCompactExact && holeCount === 2
    ? Math.max(maxVilCap, new Set(oppRange.map(entry => entry.cls)).size) : maxVilCap
  const V = capRangeStratified(oppRange, responseCap, undefined, weightSamples, undefined,
    req.retainStrategyTree && !useCompactExact ? req.board : undefined)
  let unpaired = H.filter((hero) => V.every((opp) => combosOverlap(hero.holes, opp.holes)))
  if (coverClasses || unpaired.some(preferred) || (useCompactExact && unpaired.length === H.length)) {
    const extraBudget = useCompactExact ? 1 : 3
    const restoredClasses = new Set<string>()
    for (let extra = 0; extra < extraBudget && unpaired.length; extra++) {
      let witness: ComboEntry | undefined
      let mostPairs = 0
      const requested = unpaired.filter(preferred)
      const needsPair = requested.length ? requested : unpaired
      for (const opp of oppRange) {
        const pairs = needsPair.filter((hero) => !combosOverlap(hero.holes, opp.holes)).length
        if (pairs > mostPairs || (pairs > 0 && pairs === mostPairs && witness && opp.w > witness.w)) {
          witness = opp
          mostPairs = pairs
        }
      }
      if (!witness) break
      if (useCompactExact && V.length >= maxVilCap) restoredClasses.add(V.pop()!.cls)
      V.push({ ...witness })
      restoredClasses.add(witness.cls)
      unpaired = unpaired.filter((hero) => combosOverlap(hero.holes, witness!.holes))
    }
    for (const cls of restoredClasses) {
      const selected = V.filter((opp) => opp.cls === cls)
      if (!selected.length) continue
      const sampledMass = selected.reduce((sum, opp) => sum + opp.w, 0)
      const fullMass = oppRange.reduce((sum, opp) => sum + (opp.cls === cls ? opp.w : 0), 0)
      for (const opp of selected) opp.scale = fullMass / sampledMass
    }
  }

  const aaList: number[] = []
  const bbList: number[] = []
  const wwList: number[] = []
  let wTotal = 0
  for (let i = 0; i < H.length; i++) {
    const hi = H[i]!
    const hw = hi.w * hi.scale
    if (hw <= 0) continue
    for (let j = 0; j < V.length; j++) {
      const vj = V[j]!
      if (combosOverlap(hi.holes, vj.holes)) continue
      const vw = vj.w * vj.scale
      const w = hw * vw
      if (w <= 0) continue
      aaList.push(i)
      bbList.push(j)
      wwList.push(w)
      wTotal += w
    }
  }
  if (aaList.length === 0) {
    throw new Error('双方范围没有可同时发出的底牌。请调整范围。')
  }

  const M = aaList.length
  const aa = Int32Array.from(aaList)
  const bb = Int32Array.from(bbList)
  const ww = new Float64Array(M)
  if (wTotal > 0) {
    for (let m = 0; m < M; m++) ww[m] = wwList[m]! / wTotal
  }

  const iterationBudget = parseWasmIterationBudget(req.iterationBudget)
  const nashConvTarget = parseNashConvTarget(req.nashConvTarget)
  // Allow a checkpoint before the default flop cap when a target is enabled.
  const flopIterationLimit = nashConvTarget === undefined ? 16 : 30
  const defaultIterationLimit = street === 'preflop' ? 24 : street === 'flop' ? flopIterationLimit
    : street === 'turn' ? (useCompactExact ? 160 : 60) : 1200
  const iterationLimit = iterationBudget ?? defaultIterationLimit
  const requestedIterations = iterationBudget ?? req.iterations ?? (street === 'river' ? 240 : iterationLimit)
  const iterations = Math.min(iterationLimit, Math.max(1, Math.trunc(requestedIterations)))
  const K = uniqueActions.length
  const lockedMask = new Uint8Array(H.length)
  const lockedProbsFlat = new Float64Array(H.length * K)

  for (let h = 0; h < H.length; h++) {
    const entry = H[h]!
    const locked = lockMap.get(entry.combo) ?? lockMap.get(entry.cls)
    if (locked) {
      lockedMask[h] = 1
      let sumL = 0
      const base = h * K
      for (let k = 0; k < K; k++) {
        let w = 0
        for (const code of lockCodes.get(uniqueActions[k]!)!) w += Math.max(0, locked[code] ?? 0)
        lockedProbsFlat[base + k] = w
        sumL += w
      }
      for (let k = 0; k < K; k++) {
        lockedProbsFlat[base + k] = sumL > 0 ? lockedProbsFlat[base + k]! / sumL : 1 / K
      }
    }
  }

  return {
    req,
    variant,
    useCompactExact,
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
    heroInputCount: heroRange.length,
    heroInputByClass,
    villainInputCount: oppRange.length,
    iterations,
    nashConvTarget,
    K,
    lockedMask,
    lockedProbsFlat,
    M,
    aa,
    bb,
    ww,
  }
}
