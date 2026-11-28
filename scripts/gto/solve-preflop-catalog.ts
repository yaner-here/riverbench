import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { convertNativeSolveToSpotPayload, type NativeActionMapping } from './convert-native-output.ts'
import { generatePreflopCoverage } from './solve-preflop-coverage.ts'
import {
  PROFILE_SPECS_LIST,
  buildPublicBettingTree,
  createInitialForcedSeats,
  emitProfileGtoModel,
  type ProfileSpec,
  type PublicSeatState,
  type SizeSpec,
  type StreetTreeSpec,
} from '../../app/data/gto/profile-specs.ts'

const r2 = (x: number) => Math.round(x * 100) / 100
const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex')

interface CatalogSpotEntry {
  spotKey: string
  profile: string
  depth: number
  actorPos: string
  seatPositions: string[]
  livePositions: string[]
  publicPotBb: number
  startingStacksBb: number[]
}

interface TracedActionStep {
  seatIdx: number
  seatPos: string
  action: string
}

interface SpotSeatMetrics {
  actorSeat: number
  actorPos: string
  potChips: number
  currentBet: number
  actorStack: number
  actorCommitted: number
  actorStreetCommitted: number
  actions: string[]
  publicHistory: string
}

interface PreparedSpot {
  entry: CatalogSpotEntry
  actorSeat: number
  preLine: string
  tokens: string[]
  raisesCount: number
  tracedSteps: TracedActionStep[]
  zeroChipFoldSeats: Set<number>
  potType: string
  villainPos: string
  childRaiseBb: number | null
  lineRaisesBb: number[]
}

const AUDITED_PREFLOP_RAISES_BB = [
  2, 2.1, 2.25, 2.5, 3, 3.5, 4, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10, 10.5, 11, 13, 14, 19, 21, 22, 24, 36,
] as const

function marginalPrizePerBbForSpec(spec: ProfileSpec, depthBb: number): number {
  if (spec.defaultUtility === 'chip_ev' || spec.defaultUtility === 'chip_ev_pko' || !spec.tournament) return 1
  const totalPool = spec.tournament.prizes.reduce((a, b) => a + b, 0)
  const totalBb = spec.seats.length * depthBb + spec.tournament.offTableStacksBb.reduce((a, b) => a + b, 0)
  return totalBb > 0 ? totalPool / totalBb : 1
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

function raiseTier(bb: number): number {
  if (bb <= 4.0) return 0
  if (bb <= 14.0) return 1
  if (bb <= 28.0) return 2
  return 3
}

function traceLegacyPreflopLine(
  spec: ProfileSpec,
  depthBb: number,
  entry: CatalogSpotEntry,
  allLinesInGroup: ReadonlySet<string>,
): PreparedSpot {
  const chipsPerBb = spec.defaultChipsPerBb
  const preLine = entry.spotKey.split('|')[2] ?? ''
  const tokens = preLine ? preLine.split('-') : []

  const init = createInitialForcedSeats(spec, depthBb, chipsPerBb)
  const n = spec.seats.length
  const initStreetCommitted = init.seats.map((s) => s.streetCommitted)
  const liveCap = init.seats.map((s) => s.stack + s.streetCommitted)
  const street = init.seats.map((s) => s.streetCommitted)
  const folded = init.seats.map((s) => s.folded)
  const acted: Array<number | null> = new Array(n).fill(null)

  let currentBet = Math.max(...street)
  let fullRaise = chipsPerBb
  let cursor = spec.firstPreflopIndex
  let lastAggressorIdx = spec.straddle ? spec.straddle.seatIndex : spec.bigBlindIndex
  let raisesCount = 0
  let limpsCount = 0

  const nextActor = (start: number): { actor: number; solvent: number; price: number } => {
    const live = init.seats.map((_, i) => i).filter((i) => !folded[i])
    const solvent = live.filter((i) => liveCap[i]! - street[i]! > 0).length
    const fundedPrice = Math.max(...live.map((i) => street[i]!))
    const price = solvent < 2 ? fundedPrice : currentBet
    for (let off = 0; off < n; off++) {
      const p = (start + off) % n
      if (folded[p] || liveCap[p]! - street[p]! <= 0) continue
      if (street[p]! < price || (solvent >= 2 && acted[p] === null)) {
        return { actor: p, solvent, price }
      }
    }
    throw new Error(`No legal preflop actor while stepping ${entry.spotKey}`)
  }

  const tracedSteps: TracedActionStep[] = []
  const zeroChipFoldSeats = new Set<number>()
  const lineRaisesBb: number[] = []

  for (const tok of tokens) {
    const { actor, price } = nextActor(cursor)
    const seatPos = spec.seats[actor]!
    const cap = liveCap[actor]!
    const owed = Math.max(0, price - street[actor]!)
    const call = Math.min(owed, cap - street[actor]!)
    const openingPreflop = currentBet <= chipsPerBb

    if (tok === 'F') {
      folded[actor] = true
      if (initStreetCommitted[actor] === 0 && street[actor] === 0) {
        zeroChipFoldSeats.add(actor)
      }
      tracedSteps.push({ seatIdx: actor, seatPos, action: 'fold' })
    } else if (tok === 'X') {
      acted[actor] = currentBet
      tracedSteps.push({ seatIdx: actor, seatPos, action: 'check' })
    } else if (tok === 'C') {
      street[actor] = street[actor]! + call
      acted[actor] = currentBet
      if (openingPreflop) limpsCount++
      tracedSteps.push({ seatIdx: actor, seatPos, action: 'call' })
    } else if (tok === 'RAI' || tok.startsWith('R')) {
      const targetChips = tok === 'RAI' ? cap : Math.round(Number(tok.slice(1)) * chipsPerBb)
      const inc = targetChips - currentBet
      if (inc >= fullRaise) fullRaise = inc
      currentBet = targetChips
      street[actor] = targetChips
      acted[actor] = currentBet
      lastAggressorIdx = actor
      raisesCount++
      tracedSteps.push({ seatIdx: actor, seatPos, action: `raise:${targetChips}` })
      if (tok !== 'RAI') {
        lineRaisesBb.push(Number(tok.slice(1)))
      }
    } else {
      throw new Error(`Unsupported preflop token "${tok}" in ${entry.spotKey}`)
    }
    cursor = (actor + 1) % n
  }

  const root = nextActor(cursor)
  const actor = root.actor
  const actorPos = spec.seats[actor]!
  if (actorPos !== entry.actorPos) {
    throw new Error(`Actor mismatch on ${entry.spotKey}: expected ${entry.actorPos}, traced ${actorPos}`)
  }

  const liveIndices = init.seats.map((_, i) => i).filter((i) => !folded[i])
  const villainPos =
    lastAggressorIdx !== actor && !folded[lastAggressorIdx]
      ? spec.seats[lastAggressorIdx]!
      : actor !== spec.bigBlindIndex && !folded[spec.bigBlindIndex]
        ? spec.seats[spec.bigBlindIndex]!
        : spec.seats[liveIndices.find((i) => i !== actor) ?? spec.smallBlindIndex]!

  const callers = street.filter((s, idx) => !folded[idx] && idx !== lastAggressorIdx && s >= currentBet).length
  const potType =
    raisesCount === 0
      ? limpsCount > 0
        ? 'Limp'
        : 'RFI'
      : raisesCount === 1
        ? callers > 0
          ? 'Squeeze'
          : actorPos === 'BB'
            ? 'SRP'
            : '3-Bet'
        : raisesCount === 2
          ? '4-Bet'
          : '5-Bet'

  let childRaiseBb: number | null = null
  const prefix = preLine ? `${preLine}-` : ''
  for (const sz of AUDITED_PREFLOP_RAISES_BB) {
    if (allLinesInGroup.has(`${prefix}R${sz}`)) {
      childRaiseBb = sz
      break
    }
  }

  if (childRaiseBb === null) {
    const capBb = liveCap[actor]! / chipsPerBb
    const owedBb = Math.max(0, root.price - street[actor]!) / chipsPerBb
    const callBb = Math.min(owedBb, capBb - street[actor]! / chipsPerBb)
    const canCheck = owedBb <= 1e-6
    const openingPreflop = currentBet <= chipsPerBb
    const facingAllin =
      !canCheck &&
      (root.solvent < 2 ||
        Math.abs(callBb - (capBb - street[actor]! / chipsPerBb)) <= 1e-6 ||
        (acted[actor] !== null && (currentBet - acted[actor]!) / chipsPerBb < fullRaise / chipsPerBb - 1e-6))

    if (!facingAllin && root.solvent >= 2 && callBb < capBb - street[actor]! / chipsPerBb - 1e-6) {
      const anteTotalBb = init.seats.reduce((s, x) => s + x.deadCommitted, 0) / chipsPerBb
      const potAfterCallBb = anteTotalBb + callBb + street.reduce((a, b) => a + b, 0) / chipsPerBb
      const curBetBb = currentBet / chipsPerBb
      const maxTargetBb = spec.potLimit ? Math.min(capBb, curBetBb + potAfterCallBb) : capBb
      const minTargetBb = (currentBet + fullRaise) / chipsPerBb

      let desired = spec.openSizeBb
      if (canCheck) desired = spec.potLimit ? 3.0 : n === 2 ? 3.0 : 3.5
      else if (openingPreflop)
        desired = actorPos === 'SB' && n > 2 ? 3.0 : limpsCount > 0 ? (spec.potLimit ? 3.0 : 3.5) : spec.openSizeBb
      else if (spec.straddle && raisesCount === 0) desired = 4.0
      else if (raisesCount === 1) {
        if (callers > 0) desired = 11.0
        else if (actorPos === 'SB') desired = curBetBb <= 2.1 ? 7.0 : 10.0
        else if (actorPos === 'BB') desired = curBetBb <= 2.1 ? 7.0 : curBetBb >= 3.0 ? 9.0 : 10.5
        else desired = curBetBb <= 2.1 ? 6.5 : 7.5
      } else if (raisesCount === 2) {
        desired = curBetBb <= 7.5 ? 19.0 : 22.0
      } else {
        desired = 36.0
      }

      const legal = AUDITED_PREFLOP_RAISES_BB.filter(
        (sz) => sz > curBetBb + 1e-6 && sz >= minTargetBb - 1e-6 && sz <= maxTargetBb + 1e-6 && sz < capBb - 1e-6,
      )
      if (legal.length > 0) {
        childRaiseBb = legal.reduce((best, cur) => (Math.abs(cur - desired) < Math.abs(best - desired) ? cur : best))
      }
    }
  }

  if (childRaiseBb !== null) {
    lineRaisesBb.push(childRaiseBb)
  }

  return {
    entry,
    actorSeat: actor,
    preLine,
    tokens,
    raisesCount,
    tracedSteps,
    zeroChipFoldSeats,
    potType,
    villainPos,
    childRaiseBb,
    lineRaisesBb: [...new Set(lineRaisesBb)].sort((a, b) => a - b),
  }
}

interface SubtreeCluster {
  preFoldSeats: Set<number>
  preFoldKey: string
  maxRaises: number
  raisesBb: Set<number>
  spots: PreparedSpot[]
}

function countByTier(sizes: Iterable<number>): Map<number, Set<number>> {
  const map = new Map<number, Set<number>>()
  for (const x of sizes) {
    const t = raiseTier(x)
    let s = map.get(t)
    if (!s) {
      s = new Set()
      map.set(t, s)
    }
    s.add(x)
  }
  return map
}

function exceedsTierCap(unionSizes: Iterable<number>, maxPerTier: number): boolean {
  for (const s of countByTier(unionSizes).values()) {
    if (s.size > maxPerTier) return true
  }
  return false
}

function selectPreFoldSeats(spec: ProfileSpec, sp: PreparedSpot): Set<number> {
  const n = spec.seats.length
  if (n <= 6) {
    return sp.raisesCount >= 2 ? new Set(sp.zeroChipFoldSeats) : new Set()
  }
  // 8-max / 9-max: pre-fold in coarse buckets of 0, 2, 4, 6 folded zero-chip seats so spots share clusters
  if (sp.raisesCount >= 2) return new Set(sp.zeroChipFoldSeats)
  const z = [...sp.zeroChipFoldSeats]
  const bucketLen = Math.floor(z.length / 2) * 2
  return new Set(z.slice(0, bucketLen))
}

function desiredMaxRaisesForSpot(spec: ProfileSpec, sp: PreparedSpot, preFoldCount: number): number {
  const activeSeats = spec.seats.length - preFoldCount
  if (sp.raisesCount >= 3) return 4
  if (sp.raisesCount === 2) return 3
  if (sp.raisesCount === 1) return activeSeats <= 5 ? 3 : 2
  return 2
}

function makeInitialStateWithPreFoldSeats(spec: ProfileSpec, depthBb: number, preFoldSeats: ReadonlySet<number>) {
  const chipsPerBb = spec.defaultChipsPerBb
  const init = createInitialForcedSeats(spec, depthBb, chipsPerBb)
  const seats: PublicSeatState[] = init.seats.map((s, idx) => ({
    ...s,
    folded: s.folded || preFoldSeats.has(idx),
  }))
  const n = spec.seats.length
  let firstToAct = init.firstToAct
  for (let off = 0; off < n; off++) {
    const p = (init.firstToAct + off) % n
    if (!seats[p]!.folded && seats[p]!.stack > 0) {
      firstToAct = p
      break
    }
  }
  return {
    seats,
    firstToAct,
    currentBet: init.currentBet,
    lastFullRaise: init.lastFullRaise,
  }
}

function clusterPreparedSpots(spec: ProfileSpec, spots: PreparedSpot[]): SubtreeCluster[] {
  const clusters: SubtreeCluster[] = []
  const ordered = [...spots].sort((a, b) => b.tokens.length - a.tokens.length)

  for (const sp of ordered) {
    const preFoldSeats = selectPreFoldSeats(spec, sp)
    const preFoldKey = [...preFoldSeats].sort((a, b) => a - b).join(',')
    const reqMaxRaises = desiredMaxRaisesForSpot(spec, sp, preFoldSeats.size)
    const activeSeats = spec.seats.length - preFoldSeats.size
    const maxPerTier = activeSeats <= 4 ? 4 : activeSeats <= 6 ? 2 : 1
    const maxTotalSizes = activeSeats <= 4 ? 7 : activeSeats <= 6 ? 4 : 2

    let placed = false
    for (const cl of clusters) {
      if (cl.preFoldKey !== preFoldKey) continue
      const mergedMaxRaises = Math.max(cl.maxRaises, reqMaxRaises)
      const unionRaises = new Set([...cl.raisesBb, ...sp.lineRaisesBb])
      if (activeSeats >= 7 && mergedMaxRaises > 2) continue
      if (activeSeats === 6 && mergedMaxRaises > 2) continue
      if (unionRaises.size > maxTotalSizes) continue
      if (!exceedsTierCap(unionRaises, maxPerTier)) {
        for (const x of sp.lineRaisesBb) cl.raisesBb.add(x)
        cl.maxRaises = mergedMaxRaises
        cl.spots.push(sp)
        placed = true
        break
      }
    }
    if (!placed) {
      clusters.push({
        preFoldSeats,
        preFoldKey,
        maxRaises: reqMaxRaises,
        raisesBb: new Set(sp.lineRaisesBb),
        spots: [sp],
      })
    }
  }

  const default3Bet =
    spec.tableRule === 'straddle_ante' ? 13.0 : spec.openSizeBb <= 2.1 ? 7.0 : spec.potLimit ? 8.5 : 9.0
  for (const cl of clusters) {
    const activeSeats = spec.seats.length - cl.preFoldSeats.size
    if (![...cl.raisesBb].some((x) => raiseTier(x) === 0)) {
      cl.raisesBb.add(spec.tableRule === 'straddle_ante' ? 4.0 : spec.openSizeBb)
    }
    if (activeSeats <= 7 && ![...cl.raisesBb].some((x) => raiseTier(x) === 1)) {
      cl.raisesBb.add(default3Bet)
    }
  }

  return clusters
}

function buildClusterStreetSpec(
  spec: ProfileSpec,
  depthBb: number,
  raisesBb: Iterable<number>,
  maxRaises: number,
): StreetTreeSpec {
  const allSorted = [...new Set(raisesBb)].filter((bb) => bb < depthBb - 1e-6).sort((a, b) => a - b)
  const tail: SizeSpec[] = spec.potLimit ? [{ kind: 'pot', fraction: 1.0 }, { kind: 'allin' }] : [{ kind: 'allin' }]
  const list: SizeSpec[] = [...allSorted.map((bb): SizeSpec => ({ kind: 'bb', bb })), ...tail]
  return {
    maxRaises,
    raises: list,
    ipRaises: null,
    oopRaises: null,
  }
}

/**
 * Walks the exact public betting tree of `(initState, preTree)` along `sp`'s active steps
 * and returns exact seat commitment, pot, legal actions, and `river-gto` `publicHistory`.
 */
function evaluateSpotInTree(
  spec: ProfileSpec,
  depthBb: number,
  preFoldSeats: ReadonlySet<number>,
  preTree: StreetTreeSpec,
  sp: PreparedSpot,
  cachedNodes?: ReturnType<typeof buildPublicBettingTree>,
): { metrics: SpotSeatMetrics; treeNodeCount: number } {
  const chipsPerBb = spec.defaultChipsPerBb
  const initState = makeInitialStateWithPreFoldSeats(spec, depthBb, preFoldSeats)
  const nodes =
    cachedNodes ??
    buildPublicBettingTree({
      profileId: spec.id,
      depthBb,
      chipsPerBb,
      initialSeats: initState.seats,
      firstToAct: initState.firstToAct,
      currentBet: initState.currentBet,
      lastFullRaise: initState.lastFullRaise,
      singleStreetOnly: true,
      maxNodes: 2_500_000,
      streetOverrides: { 0: preTree },
    })

  const curSeats = initState.seats.map((s) => ({ ...s }))
  const activeSteps = sp.tracedSteps.filter((ts) => !preFoldSeats.has(ts.seatIdx))
  let nodeId = 0
  let history = ''

  for (const st of activeSteps) {
    const cur = nodes[nodeId]!
    if (cur.kind !== 'decision' || cur.actorSeat !== st.seatIdx || cur.actorPos !== st.seatPos) {
      throw new Error(
        `Tree actor mismatch at ${sp.entry.spotKey}: expected ${st.seatPos}(${st.seatIdx}), got ${cur.actorPos}(${cur.actorSeat})`,
      )
    }
    const edge = cur.actions.find((a) => a.label === st.action)
    if (!edge) {
      throw new Error(
        `Illegal move "${st.action}" at ${sp.entry.spotKey} (available: ${cur.actions.map((a) => a.label).join(',')})`,
      )
    }
    const seatObj = curSeats[st.seatIdx]!
    if (edge.kind === 'fold') {
      seatObj.folded = true
    } else {
      const debit = edge.targetChips - seatObj.streetCommitted
      seatObj.stack -= debit
      seatObj.committed += debit
      seatObj.streetCommitted = edge.targetChips
    }
    history += `/${st.seatIdx}=${st.action}`
    nodeId = edge.childId
  }

  const target = nodes[nodeId]!
  if (target.kind !== 'decision' || target.actorPos !== sp.entry.actorPos || target.actorSeat === undefined) {
    throw new Error(`Target mismatch at ${sp.entry.spotKey}: got ${target.kind}/${target.actorPos}`)
  }

  const actorObj = curSeats[target.actorSeat]!
  return {
    treeNodeCount: nodes.length,
    metrics: {
      actorSeat: target.actorSeat,
      actorPos: target.actorPos,
      potChips: target.potChips,
      currentBet: target.currentBet,
      actorStack: actorObj.stack,
      actorCommitted: actorObj.committed,
      actorStreetCommitted: actorObj.streetCommitted,
      actions: target.actions.map((a) => a.label),
      publicHistory: history,
    },
  }
}

function verifyClustersAgainstPublicTree(spec: ProfileSpec, depthBb: number, clusters: SubtreeCluster[]): number {
  const chipsPerBb = spec.defaultChipsPerBb
  let maxNodesSeen = 0
  for (const cl of clusters) {
    const preTree = buildClusterStreetSpec(spec, depthBb, cl.raisesBb, cl.maxRaises)
    const initState = makeInitialStateWithPreFoldSeats(spec, depthBb, cl.preFoldSeats)
    const nodes = buildPublicBettingTree({
      profileId: spec.id,
      depthBb,
      chipsPerBb,
      initialSeats: initState.seats,
      firstToAct: initState.firstToAct,
      currentBet: initState.currentBet,
      lastFullRaise: initState.lastFullRaise,
      singleStreetOnly: true,
      maxNodes: 2_500_000,
      streetOverrides: { 0: preTree },
    })
    if (nodes.length > maxNodesSeen) maxNodesSeen = nodes.length
    for (const sp of cl.spots) {
      evaluateSpotInTree(spec, depthBb, cl.preFoldSeats, preTree, sp, nodes)
    }
  }
  return maxNodesSeen
}

function buildMappingsFromMetrics(
  spec: ProfileSpec,
  metrics: SpotSeatMetrics,
  chipsPerBb: number,
): NativeActionMapping[] {
  const capChips = metrics.actorStack + metrics.actorStreetCommitted
  return metrics.actions.map((na) => {
    if (na === 'fold') return { nativeAction: na, code: 'F', label: 'Fold', kind: 'fold', sizeBb: null }
    if (na === 'check') return { nativeAction: na, code: 'X', label: 'Check', kind: 'check', sizeBb: null }
    if (na === 'call') {
      const isLimp = metrics.currentBet <= chipsPerBb && !spec.straddle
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
    if (target === capChips) {
      return { nativeAction: na, code: 'RAI', label: `Allin ${szBb}`, kind: 'allin', sizeBb: szBb }
    }
    return { nativeAction: na, code: `R${szBb}`, label: `Raise ${szBb}`, kind: 'raise', sizeBb: szBb }
  })
}

async function solveGroup(
  spec: ProfileSpec,
  depthBb: number,
  entries: CatalogSpotEntry[],
  bin: string,
  outRoot: string,
  workRoot: string,
  threadsPerJob: number,
) {
  const groupId = `${spec.id}__d${depthBb}`
  const groupOutDir = join(outRoot, groupId)
  const summaryPath = join(groupOutDir, 'group-summary.json')
  const spotsJsonlPath = join(groupOutDir, 'spots.jsonl')
  if (existsSync(summaryPath) && existsSync(spotsJsonlPath)) {
    const cached = JSON.parse(readFileSync(summaryPath, 'utf8'))
    if (cached.counts?.totalSpots === entries.length) {
      console.log(`[SKIP/REUSE] ${groupId} (${entries.length} spots already solved)`)
      return cached
    }
  }

  const t0 = performance.now()
  const chipsPerBb = spec.defaultChipsPerBb
  const marginalPrizePerBb = marginalPrizePerBbForSpec(spec, depthBb)
  const groupWork = join(workRoot, groupId)
  mkdirSync(groupWork, { recursive: true })
  mkdirSync(groupOutDir, { recursive: true })

  const allLines = new Set(entries.map((e) => e.spotKey.split('|')[2] ?? ''))
  const prepared = entries.map((e) => traceLegacyPreflopLine(spec, depthBb, e, allLines))
  const clusters = clusterPreparedSpots(spec, prepared)

  const preBuckets = spec.potLimit ? 48 : 36
  const solvedPayloads = new Map<string, ReturnType<typeof convertNativeSolveToSpotPayload>>()

  for (let cIdx = 0; cIdx < clusters.length; cIdx++) {
    const cl = clusters[cIdx]!
    const initState = makeInitialStateWithPreFoldSeats(spec, depthBb, cl.preFoldSeats)
    const activePlayers = initState.seats.filter((s) => !s.folded).length
    const baseIterations = activePlayers <= 3 ? 6500 : activePlayers <= 6 ? 7500 : 8500
    const evalIterations = 1800

    const preTree = buildClusterStreetSpec(spec, depthBb, cl.raisesBb, cl.maxRaises)
    const clusterNodes = buildPublicBettingTree({
      profileId: spec.id,
      depthBb,
      chipsPerBb,
      initialSeats: initState.seats,
      firstToAct: initState.firstToAct,
      currentBet: initState.currentBet,
      lastFullRaise: initState.lastFullRaise,
      singleStreetOnly: true,
      maxNodes: 2_500_000,
      streetOverrides: { 0: preTree },
    })

    const modelText = emitProfileGtoModel({
      profileId: spec.id,
      depthBb,
      chipsPerBb,
      seats: initState.seats.map((s) => ({ ...s, hands: [] })),
      firstToAct: initState.firstToAct,
      currentBet: initState.currentBet,
      lastFullRaise: initState.lastFullRaise,
      iterations: baseIterations,
      threads: threadsPerJob,
      maxNodes: 2_500_000,
      maxWork: 250_000_000_000,
      algorithm: 'cfr_plus',
      streetOverrides: {
        0: preTree,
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
    const modelPath = join(groupWork, `cluster-${cIdx}.gto`)
    writeFileSync(modelPath, modelText)

    const run = await runSolver(
      bin,
      [
        'sample',
        modelPath,
        String(20261128 + cIdx),
        '--uniform-private',
        '--buckets',
        String(preBuckets),
        '--cfr+',
        '--initial-street-only',
        '--threads',
        String(threadsPerJob),
        '--eval',
        String(evalIterations),
      ],
      `sample:${groupId}:c${cIdx}`,
    )
    const nativeOut = JSON.parse(run.stdout) as Record<string, unknown>

    for (let sIdx = 0; sIdx < cl.spots.length; sIdx++) {
      const sp = cl.spots[sIdx]!
      const { metrics } = evaluateSpotInTree(spec, depthBb, cl.preFoldSeats, preTree, sp, clusterNodes)
      const stackCapBb = r2((metrics.actorStack + metrics.actorCommitted) / chipsPerBb)
      const mappings = buildMappingsFromMetrics(spec, metrics, chipsPerBb)

      try {
        const payload = convertNativeSolveToSpotPayload({
          spotKey: sp.entry.spotKey,
          actorSeat: metrics.actorSeat,
          actorPos: metrics.actorPos,
          villainPos: sp.villainPos,
          potType: sp.potType,
          potBb: r2(metrics.potChips / chipsPerBb),
          stackBb: stackCapBb,
          priorCommittedChips: metrics.actorCommitted,
          publicHistory: metrics.publicHistory,
          initialBoard: [],
          nativeOutput: nativeOut,
          actionMappings: mappings,
          marginalPrizePerBb,
          maxExpandedHands: 1326,
        })
        solvedPayloads.set(sp.entry.spotKey, payload)
      } catch {
        const fFoldSeats = sp.zeroChipFoldSeats
        const fInit = makeInitialStateWithPreFoldSeats(spec, depthBb, fFoldSeats)
        const focusedTree = buildClusterStreetSpec(
          spec,
          depthBb,
          sp.lineRaisesBb,
          desiredMaxRaisesForSpot(spec, sp, fFoldSeats.size),
        )
        const { metrics: fMetrics } = evaluateSpotInTree(spec, depthBb, fFoldSeats, focusedTree, sp)
        const fMappings = buildMappingsFromMetrics(spec, fMetrics, chipsPerBb)

        const focusedModelText = emitProfileGtoModel({
          profileId: spec.id,
          depthBb,
          chipsPerBb,
          seats: fInit.seats.map((s) => ({ ...s, hands: [] })),
          firstToAct: fInit.firstToAct,
          currentBet: fInit.currentBet,
          lastFullRaise: fInit.lastFullRaise,
          iterations: 6000,
          threads: threadsPerJob,
          maxNodes: 2_500_000,
          maxWork: 250_000_000_000,
          algorithm: 'vanilla',
          streetOverrides: {
            0: focusedTree,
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
        const focusedModelPath = join(groupWork, `focused-c${cIdx}-s${sIdx}.gto`)
        writeFileSync(focusedModelPath, focusedModelText)

        const fRun = await runSolver(
          bin,
          [
            'sample',
            focusedModelPath,
            String(20269000 + sIdx),
            '--uniform-private',
            '--buckets',
            '32',
            '--initial-street-only',
            '--threads',
            String(threadsPerJob),
            '--eval',
            '3500',
          ],
          `focused:${sp.entry.spotKey}`,
        )
        const fNative = JSON.parse(fRun.stdout) as Record<string, unknown>
        const payload = convertNativeSolveToSpotPayload({
          spotKey: sp.entry.spotKey,
          actorSeat: fMetrics.actorSeat,
          actorPos: fMetrics.actorPos,
          villainPos: sp.villainPos,
          potType: sp.potType,
          potBb: r2(fMetrics.potChips / chipsPerBb),
          stackBb: r2((fMetrics.actorStack + fMetrics.actorCommitted) / chipsPerBb),
          priorCommittedChips: fMetrics.actorCommitted,
          publicHistory: fMetrics.publicHistory,
          initialBoard: [],
          nativeOutput: fNative,
          actionMappings: fMappings,
          marginalPrizePerBb,
          maxExpandedHands: 1326,
        })
        solvedPayloads.set(sp.entry.spotKey, payload)
      }
    }
  }

  const orderedSpots = entries.map((e) => {
    const p = solvedPayloads.get(e.spotKey)
    if (!p) throw new Error(`Missing solved payload for ${e.spotKey}`)
    return p
  })

  const jsonl = `${orderedSpots.map((s) => JSON.stringify(s)).join('\n')}\n`
  writeFileSync(spotsJsonlPath, jsonl)

  const elapsedMs = Math.round(performance.now() - t0)
  const summary = {
    groupId,
    profileId: spec.id,
    depthBb,
    clustersSolved: clusters.length,
    counts: {
      totalSpots: orderedSpots.length,
      byStreet: { preflop: orderedSpots.length, flop: 0, turn: 0, river: 0 },
      flopReports: 0,
    },
    spotsJsonlPath: `${groupId}/spots.jsonl`,
    spotsJsonlSha256: sha256(jsonl),
    elapsedMs,
  }
  writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`)
  console.log(
    `[DONE] ${groupId}: ${orderedSpots.length} preflop spots across ${clusters.length} cluster(s) in ${(elapsedMs / 1000).toFixed(1)}s`,
  )
  return summary
}

async function main() {
  const { values } = parseArgs({
    options: {
      bin: { type: 'string' },
      catalog: { type: 'string' },
      out: { type: 'string' },
      work: { type: 'string' },
      jobs: { type: 'string', default: '6' },
      threads: { type: 'string', default: '4' },
      profile: { type: 'string' },
      depth: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
    },
  })

  const depth = values.depth === undefined ? undefined : Number(values.depth)
  if (depth !== undefined && (!Number.isFinite(depth) || depth <= 0)) throw new Error('--depth must be positive')

  if (!values.catalog) {
    if (!values.bin || !values.out) {
      throw new Error('Usage: bun scripts/gto/solve-preflop-catalog.ts --bin <river-gto> --out <dir> [--dry-run]')
    }
    const out = resolve(values.out)
    const jobs = Number(values.jobs)
    const threads = Number(values.threads)
    if (![jobs, threads].every(n => Number.isSafeInteger(n) && n > 0)) throw new Error('--jobs and --threads must be positive integers')
    await generatePreflopCoverage({
      bin: resolve(values.bin), out, work: resolve(values.work ?? join(out, '.work')), jobs, threads,
      profile: values.profile, depth, dryRun: values['dry-run'] ?? false,
    })
    return
  }

  const catalogPath = resolve(values.catalog)
  const catalog = JSON.parse(readFileSync(catalogPath, 'utf8')) as { spots: CatalogSpotEntry[] }
  const specMap = new Map(PROFILE_SPECS_LIST.map((s) => [s.id, s]))

  const groups = new Map<string, { spec: ProfileSpec; depthBb: number; entries: CatalogSpotEntry[] }>()
  for (const sp of catalog.spots) {
    if (values.profile && sp.profile !== values.profile) continue
    if (depth !== undefined && sp.depth !== depth) continue
    const spec = specMap.get(sp.profile)
    if (!spec) throw new Error(`Unknown profile ${sp.profile}`)
    const key = `${sp.profile}|${sp.depth}`
    let g = groups.get(key)
    if (!g) {
      g = { spec, depthBb: sp.depth, entries: [] }
      groups.set(key, g)
    }
    g.entries.push(sp)
  }

  const taskList = [...groups.values()]

  if (values['dry-run']) {
    let totalClusters = 0
    let maxPreNodes = 0
    for (const task of taskList) {
      const allLines = new Set(task.entries.map((e) => e.spotKey.split('|')[2] ?? ''))
      const prepared = task.entries.map((e) => traceLegacyPreflopLine(task.spec, task.depthBb, e, allLines))
      const clusters = clusterPreparedSpots(task.spec, prepared)
      const maxNodes = verifyClustersAgainstPublicTree(task.spec, task.depthBb, clusters)
      totalClusters += clusters.length
      if (maxNodes > maxPreNodes) maxPreNodes = maxNodes
    }
    console.log(
      `[DRY-RUN OK] Verified ${taskList.reduce((sum, task) => sum + task.entries.length, 0)} spots across ${taskList.length} groups (${totalClusters} total clusters, maxPreflopNodes=${maxPreNodes})`,
    )
    return
  }

  if (!values.bin || !values.out) {
    throw new Error('Usage: bun scripts/gto/solve-preflop-catalog.ts --bin <river-gto> --catalog <corrected-preflop-catalog.json> --out <dir>')
  }

  const bin = resolve(values.bin)
  const outRoot = resolve(values.out)
  const workRoot = resolve(values.work ?? join(outRoot, '.work'))
  const jobs = Math.max(1, Number(values.jobs ?? 6))
  const threads = Math.max(1, Number(values.threads ?? 4))

  mkdirSync(outRoot, { recursive: true })
  mkdirSync(workRoot, { recursive: true })

  const solverSha256 = sha256(readFileSync(bin))
  console.log(
    `[solve-preflop-catalog] Solving ${catalog.spots.length} preflop spots across ${taskList.length} (profile, depth) groups (jobs=${jobs}, threads=${threads})`,
  )

  const summaries: Array<Awaited<ReturnType<typeof solveGroup>>> = new Array(taskList.length)
  let cursor = 0

  await Promise.all(
    Array.from({ length: Math.min(jobs, taskList.length) }, async () => {
      while (cursor < taskList.length) {
        const idx = cursor++
        const task = taskList[idx]!
        summaries[idx] = await solveGroup(task.spec, task.depthBb, task.entries, bin, outRoot, workRoot, threads)
      }
    }),
  )

  const totalSpots = summaries.reduce((s, x) => s + x.counts.totalSpots, 0)
  const manifest = {
    schema: 'river-gto-preflop-65depths-manifest/v1',
    solverBinarySha256: solverSha256,
    groupsSolved: summaries.length,
    totalSpots,
    totalFlopReports: 0,
    scenarios: summaries,
  }
  writeFileSync(join(outRoot, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  console.log(`[COMPLETE] Solved ${totalSpots} preflop spots across ${summaries.length} groups -> ${join(outRoot, 'manifest.json')}`)
}

if (import.meta.main) {
  await main()
}
