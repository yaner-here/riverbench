import { rankHandWasm } from '../wasm-solver.ts'
import { cardText, cards } from '../poker.js'

export function compactRangeCaps(street: 'preflop' | 'flop' | 'turn' | 'river', heroCount: number, villainCount: number,
  openingSizes: number, heroCap = 112, villainCap = 68): [number, number] {
  if (street === 'flop') return [4, 4]
  if (street !== 'turn') return [heroCap, villainCap]
  const pairBudget = Math.max(1, Math.floor(192 / Math.max(1, openingSizes)))
  const balancedCap = Math.floor(Math.sqrt(pairBudget))
  return [
    Math.min(heroCap, Math.floor(pairBudget / Math.max(1, Math.min(villainCount, balancedCap)))),
    Math.min(villainCap, Math.floor(pairBudget / Math.max(1, Math.min(heroCount, balancedCap)))),
  ]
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

export function classifyOmahaBucket(holeJsCards: readonly number[]): string {
  const rankCounts = new Array<number>(15).fill(0)
  const suitCounts = [0, 0, 0, 0]
  const ranksDesc: number[] = []
  let hasAce = false
  let suitedAce = false

  for (const c of holeJsCards) {
    const r = 14 - (c >> 2) // 14=A .. 2=2
    const s = c & 3
    rankCounts[r]!++
    suitCounts[s]!++
  }
  for (const c of holeJsCards) {
    const r = 14 - (c >> 2)
    const s = c & 3
    if (r === 14) {
      hasAce = true
      if (suitCounts[s]! >= 2) suitedAce = true
    }
    ranksDesc.push(r)
  }
  ranksDesc.sort((a, b) => b - a)

  const pairsSuit = suitCounts.filter((cnt) => cnt >= 2).length
  const suitTag = pairsSuit >= 2 ? 'DS' : suitCounts.some((cnt) => cnt >= 2) ? 'SS' : 'R'

  if (rankCounts[14]! >= 2) return `AAxx (${suitTag})`
  if (rankCounts[13]! >= 2) return `KKxx (${suitTag})`

  const uniq = [...new Set(ranksDesc)]
  const top4Span = uniq.length >= 4 ? uniq[0]! - uniq[3]! : 99
  if (top4Span <= 5 && uniq[0]! >= 11) return `Broadway Rundown (${suitTag})`
  if (top4Span <= 5) return `Connected Rundown (${suitTag})`
  if (hasAce && suitedAce) return `Suited Ax (${suitTag})`
  return `Speculative (${suitTag})`
}

const omahaRiverCategories = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺']

export function classifyOmahaRiver(holes: number[], board: number[], variant: 'plo4' | 'plo5') {
  // The native rank is the category followed by five base-15 tiebreaker ranks.
  const category = Math.floor(rankHandWasm(variant, holes, board) / 15 ** 5)
  return { made: omahaRiverCategories[category] ?? '高牌', draw: '无听牌' }
}

export interface ComboEntry {
  holes: number[] // sorted ascending poker.js card codes (length 2, 4, or 5)
  w: number
  scale: number
  combo: string
  cls: string
}

export function parseOmahaBrowserRange(
  rawRange: string,
  boardCards: readonly number[],
  holeCount: 4 | 5,
  seedTag: string,
): ComboEntry[] {
  const blocked = new Set(boardCards)
  const liveDeck = Array.from({ length: 52 }, (_, i) => i).filter((c) => !blocked.has(c))
  const byKey = new Map<string, ComboEntry>()

  const addCombo = (rawHoles: number[], w: number) => {
    if (w <= 0 || rawHoles.length !== holeCount) return
    const sorted = [...rawHoles].sort((a, b) => a - b)
    for (let i = 0; i < sorted.length; i++) {
      if (blocked.has(sorted[i]!) || (i > 0 && sorted[i] === sorted[i - 1])) return
    }
    const combo = sorted.map(cardText).join('')
    byKey.set(combo, {
      holes: sorted,
      w,
      scale: 1,
      combo,
      cls: classifyOmahaBucket(sorted),
    })
  }

  const tokens = String(rawRange ?? '')
    .trim()
    .split(/[\s,;]+/)
    .filter(Boolean)

  let wantWildcard = tokens.length === 0
  const bucketFilters: Array<(b: string) => boolean> = []

  for (const tok of tokens) {
    const [headRaw, wStr] = tok.split(':')
    const w = wStr === undefined ? 1 : Math.max(0, Math.min(1, Number(wStr)))
    if (!Number.isFinite(w) || w <= 0) continue
    const head = headRaw!.trim()
    const upper = head.toUpperCase()
    if (head === '*' || upper === 'ANY' || upper === 'ALL') {
      wantWildcard = true
      continue
    }
    if (upper.startsWith('AA')) {
      bucketFilters.push((b) => b.startsWith('AAxx'))
      continue
    }
    if (upper.startsWith('KK')) {
      bucketFilters.push((b) => b.startsWith('KKxx'))
      continue
    }
    if (upper.includes('BROADWAY')) {
      bucketFilters.push((b) => b.startsWith('Broadway'))
      continue
    }
    if (upper.includes('RUNDOWN')) {
      bucketFilters.push((b) => b.includes('Rundown'))
      continue
    }
    if (upper.includes('AX') || upper.includes('SUITED')) {
      bucketFilters.push((b) => b.startsWith('Suited Ax'))
      continue
    }
    try {
      const parsed = cards(head) as number[]
      if (parsed.length === holeCount) {
        addCombo(parsed, w)
      }
    } catch {
      // ignore unrecognized shorthand token in mixed range text
    }
  }

  if (wantWildcard || bucketFilters.length > 0 || byKey.size === 0) {
    const rng = makeRng(deterministicHash(`plo|${holeCount}|${seedTag}|${boardCards.join(',')}`))
    const targetCount = 48
    let attempts = 0
    while (byKey.size < targetCount && attempts < 1200 && liveDeck.length >= holeCount) {
      attempts++
      const pool = [...liveDeck]
      for (let k = 0; k < holeCount; k++) {
        const pick = k + Math.floor(rng() * (pool.length - k))
        const tmp = pool[k]!
        pool[k] = pool[pick]!
        pool[pick] = tmp
      }
      const candidate = pool.slice(0, holeCount).sort((a, b) => a - b)
      const bucket = classifyOmahaBucket(candidate)
      if (!wantWildcard && bucketFilters.length > 0 && !bucketFilters.some((fn) => fn(bucket))) {
        continue
      }
      addCombo(candidate, 1)
    }
  }

  return [...byKey.values()]
}

export function capRangeStratified(
  range: ComboEntry[],
  maxN: number,
  locks?: ReadonlyMap<string, Record<string, number>>,
  preferHeavier = false,
  priorities?: ReadonlyMap<string, number>,
  suitSeed?: string,
): ComboEntry[] {
  if (range.length <= maxN) {
    return range.map((c) => ({ ...c, scale: 1 }))
  }
  const byClass = new Map<string, ComboEntry[]>()
  for (const c of range) {
    let list = byClass.get(c.cls)
    if (!list) {
      list = []
      byClass.set(c.cls, list)
    }
    list.push(c)
  }

  const classes = [...byClass.values()]
  const rank = (entry: ComboEntry) =>
    Math.min(priorities?.get(entry.combo) ?? Number.MAX_SAFE_INTEGER, priorities?.get(entry.cls) ?? Number.MAX_SAFE_INTEGER)
  for (const group of classes) {
    // Equal-weight combos often arrive in suit order. Spread representatives
    // across suits reproducibly instead of selecting spades in every class.
    if (suitSeed) {
      const rng = makeRng(deterministicHash(suitSeed + group[0]!.cls))
      for (let i = group.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1))
        const tmp = group[i]!
        group[i] = group[j]!
        group[j] = tmp
      }
    }
    group.sort((a, b) => Number(locks?.has(b.combo) ?? false) - Number(locks?.has(a.combo) ?? false) ||
      rank(a) - rank(b) ||
      (preferHeavier ? b.w - a.w : 0))
  }
  if (classes.length >= maxN) {
    const isLocked = (group: ComboEntry[]) => locks?.has(group[0]!.cls) || locks?.has(group[0]!.combo)
    const lockedClasses = classes.filter(isLocked)
    const unlocked = classes.filter((group) => !isLocked(group))
    const available = maxN - lockedClasses.length
    if (available < 0) throw new Error('节点锁超过当前求解范围预算。请减少锁定手牌或缩小范围。')
    const preferred = unlocked.filter(([entry]) => rank(entry!) < Number.MAX_SAFE_INTEGER)
      .sort(([a], [b]) => rank(a!) - rank(b!))
      .slice(0, available)
    const selected = [...lockedClasses, ...preferred]
    const remaining = maxN - selected.length
    const retained = new Set(preferred)
    const otherClasses = unlocked.filter((group) => !retained.has(group))
    if (preferHeavier && remaining > 0) {
      const weights = otherClasses.map((group) => group.reduce((sum, entry) => sum + entry.w, 0))
      const total = weights.reduce((sum, weight) => sum + weight, 0)
      const chosen = new Set<number>()
      let index = 0
      let cumulative = weights[0]!
      for (let i = 0; i < remaining; i++) {
        const target = total * (i + 0.5) / remaining
        while (cumulative < target && index + 1 < weights.length) cumulative += weights[++index]!
        chosen.add(index)
      }
      const byWeight = weights.map((_, i) => i).sort((a, b) => weights[b]! - weights[a]!)
      for (const i of byWeight) {
        if (chosen.size >= remaining) break
        chosen.add(i)
      }
      for (const i of chosen) selected.push(otherClasses[i]!)
    } else {
      for (let i = 0; i < remaining; i++) {
        selected.push(otherClasses[Math.floor(i * otherClasses.length / remaining)]!)
      }
    }
    return selected.map((group) => {
      const totalWeight = group.reduce((sum, entry) => sum + entry.w, 0)
      const representative = group[0]!
      return { ...representative, scale: totalWeight / representative.w }
    })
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

export function combosOverlap(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      if (a[i] === b[j]) return true
    }
  }
  return false
}
