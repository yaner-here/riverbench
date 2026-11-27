import { parseHistory } from './public/history.js'
import { cardText, cards, equity, handClass } from './public/poker.js'
import type { HandHistoryRecord, IGtoLibraryRepository } from './storage/interfaces.ts'

export interface HandGradingProvenance {
  source: 'browser-cfr' | 'native-cfr' | 'heuristic-library' | 'unsolved'
  street: 'preflop' | 'flop' | 'turn' | 'river' | null
  label: string
  provenance: string
  spotKey?: string
  exploitabilityBb100?: number
  iterations?: number
  elapsedMs?: number
  heroAction?: string
  heroFreqPct?: number
  bestAction?: string
  bestFreqPct?: number
}

export type ImporterHandDraft = Omit<HandHistoryRecord, 'id' | 'userId' | 'batchId' | 'createdAt'>

const RAW_BLOCK_HEADER = /^(?:PokerStars|Poker Hand|GGPoker\s+Poker Hand|WPT Global|Game Hand|RiverBench)\b/i

interface BlockMeta {
  startLine: number
  endLine: number
  site: string
  format: string
  rawText: string
  normalizedText: string
}

function detectFormatFromBlock(blockText: string, site: string): string {
  if (/Spin\s*(?:&|and)\s*Go|Spin\s*&\s*Gold/i.test(blockText)) return 'Spin & Go'
  if (/Tournament\s*#|TM\d|MTT\b|\bLevel\s+[IVX\d]+/i.test(blockText)) return 'MTT'
  if (site === 'RiverBench') {
    if (/\b2-max\b|\bHU\b/i.test(blockText)) return 'Hu SnG'
    return 'Cash'
  }
  if (/HU\s*SNG|Heads[- ]?Up\s+Sit/i.test(blockText)) return 'Hu SnG'
  return 'Cash'
}

function normalizeHeaderLine(line: string): { normalized: string; site: string } {
  const trimmed = line.trim()
  if (/^(?:GGPoker\s+)?Poker Hand #/i.test(trimmed)) {
    const normalized = trimmed.replace(
      /^(?:GGPoker\s+)?Poker Hand #([\w-]+):/i,
      'PokerStars Hand #$1:',
    )
    return { normalized, site: 'GGPoker' }
  }
  if (/^(?:WPT Global|Game) Hand #/i.test(trimmed)) {
    const normalized = trimmed.replace(/^(?:WPT Global|Game) Hand #([\w-]+):/i, 'PokerStars Hand #$1:')
    return { normalized, site: 'WPT' }
  }
  if (/^RiverBench Hand #/i.test(trimmed)) {
    const normalized = trimmed.replace(/^RiverBench Hand #([\w-]+):/i, 'PokerStars Hand #$1:')
    return { normalized, site: 'RiverBench' }
  }
  return { normalized: trimmed, site: 'PokerStars' }
}

/**
 * Splits raw multi-hand text into exact line-aligned blocks and normalizes each
 * block's header independently so mixed-site and multi-file uploads preserve
 * per-hand site, format, rawText, and 1-based line numbers.
 */
function normalizeBlocksPreservingLines(rawText: string): {
  normalizedText: string
  blocks: BlockMeta[]
  primarySite: string
} {
  const clean = rawText.replace(/^\uFEFF/, '')
  if (!clean.trim()) {
    return { normalizedText: '', blocks: [], primarySite: 'PokerStars' }
  }
  const lines = clean.split(/\r\n?|\n/)
  const starts: number[] = []
  for (let i = 0; i < lines.length; i++) {
    if (RAW_BLOCK_HEADER.test(lines[i]!.trim())) starts.push(i)
  }

  if (starts.length === 0) {
    const detectedSite = /^GGPoker/im.test(clean)
      ? 'GGPoker'
      : /^WPT Global/im.test(clean)
        ? 'WPT'
        : /^RiverBench/im.test(clean)
          ? 'RiverBench'
          : 'PokerStars'
    return {
      normalizedText: clean,
      blocks: [
        {
          startLine: 1,
          endLine: lines.length,
          site: detectedSite,
          format: detectFormatFromBlock(clean, detectedSite),
          rawText: clean.trim(),
          normalizedText: clean.trim(),
        },
      ],
      primarySite: detectedSite,
    }
  }

  const outLines = [...lines]
  const blocks: BlockMeta[] = []
  for (let idx = 0; idx < starts.length; idx++) {
    const s = starts[idx]!
    const e = idx + 1 < starts.length ? starts[idx + 1]! - 1 : lines.length - 1
    const rawBlock = lines.slice(s, e + 1).join('\n').trim()
    const { normalized, site } = normalizeHeaderLine(lines[s]!)
    outLines[s] = normalized
    const format = detectFormatFromBlock(rawBlock, site)
    const normalizedBlock = outLines.slice(s, e + 1).join('\n').trim()
    blocks.push({
      startLine: s + 1,
      endLine: e + 1,
      site,
      format,
      rawText: rawBlock,
      normalizedText: normalizedBlock,
    })
  }

  return {
    normalizedText: outLines.join('\n'),
    blocks,
    primarySite: blocks[0]?.site ?? 'PokerStars',
  }
}

const ZONE_OFFSETS_MINUTES: Record<string, number> = {
  UTC: 0,
  GMT: 0,
  Z: 0,
  WET: 0,
  ET: -300,
  EST: -300,
  EDT: -240,
  CT: -360,
  CST: -360,
  CDT: -300,
  MT: -420,
  MST: -420,
  MDT: -360,
  PT: -480,
  PST: -480,
  PDT: -420,
  CET: 60,
  CEST: 120,
  EET: 120,
  EEST: 180,
  MSK: 180,
  BRT: -180,
  CCT: 480,
  HKT: 480,
  JST: 540,
  KST: 540,
}

function parseRecordedTimestamp(
  recordedAt: { date?: string; time?: string | null; zone?: string | null } | undefined,
  fallbackMs: number,
): number {
  if (!recordedAt?.date) return fallbackMs
  const dm = recordedAt.date.match(/^(\d{4})\/(\d{2})\/(\d{2})$/)
  if (!dm) return fallbackMs
  const year = Number(dm[1])
  const month = Number(dm[2]) - 1
  const day = Number(dm[3])
  let hour = 0
  let minute = 0
  let second = 0
  if (recordedAt.time) {
    const tm = recordedAt.time.match(/^(\d{2}):(\d{2}):(\d{2})$/)
    if (tm) {
      hour = Number(tm[1])
      minute = Number(tm[2])
      second = Number(tm[3])
    }
  }
  let offsetMinutes = 0
  const zone = recordedAt.zone?.trim().toUpperCase() ?? ''
  if (zone) {
    if (zone in ZONE_OFFSETS_MINUTES) {
      offsetMinutes = ZONE_OFFSETS_MINUTES[zone]!
    } else {
      const zm = zone.match(/^([+-])(\d{2}):?(\d{2})$/)
      if (zm) {
        const sign = zm[1] === '-' ? -1 : 1
        offsetMinutes = sign * (Number(zm[2]) * 60 + Number(zm[3]))
      }
    }
  }
  const utcMs = Date.UTC(year, month, day, hour, minute, second) - offsetMinutes * 60_000
  return Number.isFinite(utcMs) ? utcMs : fallbackMs
}

function deriveHandClass(hole: string[]): string {
  if (hole.length !== 2) return ''
  try {
    const cs = cards(hole.join(' ')) as number[]
    if (cs.length === 2) return handClass(cs[0], cs[1])
  } catch {}
  return ''
}

function mapFormatToGametypeAndDepths(
  format: string,
  playersCount: number,
  effStackBb: number,
): { gametype: string; depths: number[] } {
  if (format === 'MTT') {
    if (effStackBb <= 30) return { gametype: 'Mtt8mClassic_Regular25', depths: [25, 40, 60] }
    if (effStackBb >= 52) return { gametype: 'Mtt8mAnte_60bb', depths: [60, 40, 25] }
    return { gametype: 'Mtt8mClassic_Ante40', depths: [40, 25, 60] }
  }
  if (format === 'Spin & Go') return { gametype: 'Spins3mGeneral_NoLimp', depths: [20] }
  if (format === 'Hu SnG') {
    return effStackBb > 35
      ? { gametype: 'CashHuGeneral_HuNL100R100', depths: [100] }
      : { gametype: 'HuSngGeneral_Hu20', depths: [20] }
  }
  if (playersCount === 2) {
    return effStackBb <= 35
      ? { gametype: 'HuSngGeneral_Hu20', depths: [20] }
      : { gametype: 'CashHuGeneral_HuNL100R100', depths: [100] }
  }
  if (playersCount === 3) return { gametype: 'Spins3mGeneral_NoLimp', depths: [20] }
  if (playersCount === 4) return { gametype: 'Cash4mGeneral_4mNL50R50', depths: [100] }
  if (playersCount >= 8) return { gametype: 'Cash9mAnte_9mNL100R100', depths: [100] }
  return effStackBb <= 45
    ? { gametype: 'Cash6mGeneral_6mNL25R25', depths: [30, 100] }
    : { gametype: 'Cash6mGeneral_6mNL50R50', depths: [100, 30] }
}

function nearestDepthCandidates(effStackBb: number, supportedDepths: number[]): string[] {
  return [...supportedDepths]
    .sort((a, b) => Math.abs(a - effStackBb) - Math.abs(b - effStackBb))
    .map(String)
}

function mapGametypeToSrpPreflopLine(gametype: string): string {
  if (gametype.startsWith('CashHu')) return 'R2.5-C'
  if (gametype.startsWith('HuSng')) return 'R2-C'
  if (gametype.startsWith('Spins3m')) return 'R2-F-C'
  if (gametype.startsWith('Cash4m')) return 'F-R2.5-F-C'
  if (gametype.startsWith('Cash9m')) return 'F-F-F-F-F-F-R2.25-F-C'
  if (gametype.includes('Straddle')) return 'F-F-R4-F-C-F'
  if (gametype.startsWith('Mtt8m')) return 'F-F-F-F-F-R2.1-F-C'
  return 'F-F-F-R2.5-F-C'
}

/**
 * Maps Hero's actual preflop decision point to the corresponding precomputed
 * preflop node key (`preflop_actions`) in the local river-gto solved library.
 */
function mapHeroPreflopNodeCandidates(params: {
  gametype: string
  heroPos: string
  playersCount: number
  heroPreflopAction: string
  potType: HandHistoryRecord['potType']
  heroFaced3Bet: boolean
  heroFaced4Bet: boolean
}): string[] {
  const { gametype, heroPos, playersCount, heroPreflopAction, heroFaced3Bet } = params
  const out: string[] = []
  const push = (s: string) => {
    if (!out.includes(s)) out.push(s)
  }

  const isHu = playersCount === 2 || gametype.startsWith('CashHu') || gametype.startsWith('HuSng')
  const is3m = playersCount === 3 || gametype.startsWith('Spins3m')
  const is4m = playersCount === 4 || gametype.startsWith('Cash4m')
  const is8m = gametype.startsWith('Mtt8m')
  const is9m = gametype.startsWith('Cash9m')

  if (isHu) {
    if (heroFaced3Bet) {
      push('R2-R3')
      push('R2.5-R10.5')
    }
    if (heroPos === 'BTN' || heroPos === 'SB') {
      push('')
    } else {
      push('R2')
      push('R2.5')
    }
    return out
  }

  if (is3m) {
    if (heroFaced3Bet) push('R2-F-R3')
    if (heroPos === 'BTN') push('')
    else if (heroPos === 'SB') push('R2')
    else if (heroPos === 'BB') push('R2-F')
    return out
  }

  if (is4m) {
    if (heroFaced3Bet) push('F-R2.5-F-R10.5')
    if (heroPos === 'CO') push('')
    else if (heroPos === 'BTN') push('F')
    else if (heroPos === 'SB') push('F-R2.5')
    else if (heroPos === 'BB') push('F-R2.5-F')
    return out
  }

  if (is8m) {
    if (heroFaced3Bet) {
      push('F-F-F-F-F-R2.1-F-R8.5')
      push('F-F-F-F-F-R2.1-F-R6.5')
      push('F-F-F-F-F-R2.1-F-R7.5')
    }
    if (heroPos === 'UTG') push('')
    else if (heroPos === 'UTG+1') push('F')
    else if (heroPos === 'MP' || heroPos === 'LJ') push('F-F')
    else if (heroPos === 'HJ') push('F-F-F')
    else if (heroPos === 'CO') push('F-F-F-F')
    else if (heroPos === 'BTN') push('F-F-F-F-F')
    else if (heroPos === 'SB') {
      push('F-F-F-F-F-R2.1')
      push('F-F-F-F-F')
    } else if (heroPos === 'BB') {
      push('F-F-F-F-F-R2.1-F')
    }
    return out
  }

  if (is9m) {
    if (heroFaced3Bet) push('F-F-F-F-F-F-R2.25-F-R10.5')
    if (heroPos === 'UTG') push('')
    else if (heroPos === 'UTG+1') push('F')
    else if (heroPos === 'MP') push('F-F')
    else if (heroPos === 'LJ') push('F-F-F')
    else if (heroPos === 'HJ') push('F-F-F-F')
    else if (heroPos === 'CO') push('F-F-F-F-F')
    else if (heroPos === 'BTN') push('F-F-F-F-F-F')
    else if (heroPos === 'SB') push('F-F-F-F-F-F-R2.25')
    else if (heroPos === 'BB') push('F-F-F-F-F-F-R2.25-F')
    return out
  }

  // Standard 6-max solved tree
  if (heroFaced3Bet) {
    push('F-F-F-R2.5-F-R10.5')
    push('F-F-F-R2.5-F-R8.5')
  }

  if (
    heroPreflopAction === 'called_rfi' ||
    heroPreflopAction === 'fold_to_rfi' ||
    heroPreflopAction === '3bet' ||
    heroPreflopAction === 'squeeze' ||
    heroPreflopAction === 'raised_vs_rfi'
  ) {
    if (heroPos === 'BB') push('F-F-F-R2.5-F')
    else if (heroPos === 'SB') push('F-F-F-R2.5')
  }

  if (heroPos === 'UTG' || heroPos === 'UTG+1') push('')
  else if (heroPos === 'MP' || heroPos === 'LJ' || heroPos === 'HJ') push('F')
  else if (heroPos === 'CO') push('F-F')
  else if (heroPos === 'BTN') push('F-F-F')
  else if (heroPos === 'SB') {
    push('F-F-F-R2.5')
    push('F-F-F')
  } else if (heroPos === 'BB') {
    push('F-F-F-R2.5-F')
  }

  return out
}

function scoreFromSpotCell(
  spot: NonNullable<ReturnType<IGtoLibraryRepository['getSpotSolution']>>,
  hc: string,
  heroAct: string,
  street: 'preflop' | 'flop',
  heroActSizeBb?: number | null,
): {
  gtoScore: number
  evLossBb: number
  evLossPct: number
  gtoResult: HandHistoryRecord['gtoResult']
  freqDiffPct: number
  status: HandHistoryRecord['status']
  grading: HandGradingProvenance
} | null {
  const cell = spot.matrix[hc]
  if (!cell) return null
  const probs = cell.probs ?? {}
  const evs = cell.actionEvs ?? {}
  const entries = Object.entries(probs).filter(([, p]) => Number.isFinite(p))
  const evValues = Object.values(evs).filter((v) => Number.isFinite(v))
  const maxP = entries.length > 0 ? Math.max(...entries.map(([, p]) => p)) : 0
  if (entries.length === 0 || evValues.length === 0 || maxP <= 0) return null

  // Equilibrium EV should be measured against positive-frequency GTO actions (excluding 0-prob outliers)
  const positiveProbEvs = entries
    .filter(([k, p]) => p > 0.01 && Number.isFinite(evs[k]))
    .map(([k]) => evs[k]!)
  const bestEv = positiveProbEvs.length > 0 ? Math.max(...positiveProbEvs) : Math.max(...evValues)
  const matchingEntries = entries.filter(([k]) => {
    if (heroAct === 'fold') return k === 'F'
    if (heroAct === 'call') return k === 'C'
    if (heroAct === 'check') return k === 'X' || k === 'C'
    if (heroAct === 'bet' || heroAct === 'raise') {
      return k.startsWith('B') || k.startsWith('R') || k === 'AI' || k === 'RAI'
    }
    return false
  })
  if (matchingEntries.length === 0) return null

  const sizeMap = new Map<string, number>()
  for (const act of spot.actions ?? []) {
    if (act.sizeBb != null && Number.isFinite(act.sizeBb)) {
      sizeMap.set(act.code, act.sizeBb)
    }
  }
  const matchEntry =
    (heroAct === 'bet' || heroAct === 'raise') && heroActSizeBb != null && heroActSizeBb > 0
      ? matchingEntries.reduce((best, cur) => {
          const bestSz = sizeMap.get(best[0])
          const curSz = sizeMap.get(cur[0])
          if (bestSz != null && curSz != null) {
            const bestDist = Math.abs(bestSz - heroActSizeBb)
            const curDist = Math.abs(curSz - heroActSizeBb)
            if (Math.abs(curDist - bestDist) > 0.1) return curDist < bestDist ? cur : best
          } else if (curSz != null && bestSz == null) {
            return cur
          }
          return cur[1] > best[1] ? cur : best
        }, matchingEntries[0]!)
      : matchingEntries.reduce((best, cur) => (cur[1] > best[1] ? cur : best), matchingEntries[0]!)

  const matchKey = matchEntry[0]
  const chosenP = probs[matchKey] ?? 0
  const chosenEv = Number.isFinite(evs[matchKey]) ? evs[matchKey]! : bestEv
  const rawEvLoss = Math.max(0, bestEv - chosenEv)
  const evSpread = Math.max(...evValues) - Math.min(...evValues)
  const evLossBb =
    street === 'preflop' && evSpread > Math.max(4, spot.potBb * 2.5)
      ? chosenP >= maxP - 0.04
        ? 0
        : Number(Math.min(rawEvLoss, Math.max(0, maxP - chosenP) * Math.max(1.5, spot.potBb)).toFixed(2))
      : Number(rawEvLoss.toFixed(2))
  const freqDiffPct = Number((Math.max(0, maxP - chosenP) * 100).toFixed(1))

  let gtoResult: HandHistoryRecord['gtoResult'] = 'correct'
  if (chosenP >= maxP - 0.04) gtoResult = 'best'
  else if (chosenP >= 0.035) gtoResult = 'correct'
  else if (evLossBb <= 0.15) gtoResult = 'inaccuracy'
  else if (evLossBb <= 0.65) gtoResult = 'mistake'
  else gtoResult = 'blunder'

  const gtoScore = Number(Math.max(0, Math.min(100, 100 - freqDiffPct * 0.65 - evLossBb * 18)).toFixed(1))
  const evLossPct = Number(Math.min(100, (evLossBb / Math.max(1, spot.potBb)) * 100).toFixed(1))
  const isNativeCfr = spot.solverSource === 'native_cfr' || (spot.exactPrecomputed && spot.solverSource !== 'baseline_fallback')
  return {
    gtoScore,
    evLossBb,
    evLossPct,
    gtoResult,
    freqDiffPct,
    status: 'solved',
    grading: {
      source: isNativeCfr ? 'native-cfr' : 'heuristic-library',
      street,
      label: isNativeCfr ? '预计算 GTO 库' : '启发式参考库（近似）',
      spotKey: spot.spotKey,
      heroAction: matchKey,
      heroFreqPct: Number((chosenP * 100).toFixed(1)),
      provenance: isNativeCfr
        ? '基于本地原生 river-gto CFR+ 预计算均衡策略库评估。'
        : '基于本地预计算基线策略表评估（非实时 CFR 均衡求解）。',
    },
  }
}

function gradeAgainstGto(
  gto: IGtoLibraryRepository,
  hole: string[],
  board: string[],
  format: string,
  playersCount: number,
  effStackBb: number,
  heroPos: string,
  potType: HandHistoryRecord['potType'],
  heroPreflopAction: string,
  heroFlopAct: string,
  heroPreflopDecisionAct: string,
  heroFaced3Bet: boolean,
  heroFaced4Bet: boolean,
  heroFlopSizeBb: number | null,
  heroPreSizeBb: number | null,
): {
  gtoScore: number
  evLossBb: number
  evLossPct: number
  gtoResult: HandHistoryRecord['gtoResult']
  freqDiffPct: number
  status: HandHistoryRecord['status']
  grading: HandGradingProvenance
} {
  if (effStackBb < 15 || effStackBb > 200) {
    return {
      gtoScore: 0,
      evLossBb: 0,
      evLossPct: 0,
      gtoResult: 'unsolved',
      freqDiffPct: 0,
      status: 'unsupported_depth',
      grading: {
        source: 'unsolved',
        street: null,
        label: '不支持筹码深度',
        provenance: '有效筹码超出预计算库覆盖范围（15–200 BB）。',
      },
    }
  }

  const hc = deriveHandClass(hole)
  if (!hc) {
    return {
      gtoScore: 0,
      evLossBb: 0,
      evLossPct: 0,
      gtoResult: 'unsolved',
      freqDiffPct: 0,
      status: 'unsolved',
      grading: {
        source: 'unsolved',
        street: null,
        label: '未解算',
        provenance: hole.length === 4 || hole.length === 5
          ? '可在牌谱回放中运行奥马哈浏览器求解。'
          : '缺少有效 Hero 底牌，无法进行 GTO 评估。',
      },
    }
  }

  const primary = mapFormatToGametypeAndDepths(format, playersCount, effStackBb)
  const modeAttempts = [primary]
  if (primary.gametype !== 'Cash6mGeneral_6mNL50R50') {
    modeAttempts.push({ gametype: 'Cash6mGeneral_6mNL50R50', depths: [100] })
  }

  // 1. Try exact 3-card flop root in precomputed river-gto solved library
  if (board.length >= 3 && heroFlopAct && potType === 'SRP') {
    const flopBoard = board.slice(0, 3).join('')
    for (const mode of modeAttempts) {
      const preflopLine = mapGametypeToSrpPreflopLine(mode.gametype)
      for (const depth of nearestDepthCandidates(effStackBb, mode.depths).slice(0, 2)) {
        const spot = gto.getSpotSolution({
          gametype: mode.gametype,
          depth,
          preflopActions: preflopLine,
          flopActions: heroPos === 'BTN' || heroPos === 'CO' ? 'X' : '',
          board: flopBoard,
          historySpot: heroPos === 'BTN' || heroPos === 'CO' ? 1 : 0,
        })
        if (spot) {
          const scored = scoreFromSpotCell(spot, hc, heroFlopAct, 'flop', heroFlopSizeBb)
          if (scored) return scored
        }
      }
    }
  }

  // 2. Grade against precomputed Preflop solved library node for Hero's position & decision point
  if (heroPreflopDecisionAct) {
    for (const mode of modeAttempts) {
      const preflopCandidates = mapHeroPreflopNodeCandidates({
        gametype: mode.gametype,
        heroPos,
        playersCount,
        heroPreflopAction,
        potType,
        heroFaced3Bet,
        heroFaced4Bet,
      })
      const depths = nearestDepthCandidates(effStackBb, mode.depths).slice(0, 2)
      for (const depth of depths) {
        for (const preflopActions of preflopCandidates) {
          const historySpot = preflopActions ? preflopActions.split('-').length : 0
          const spot = gto.getSpotSolution({
            gametype: mode.gametype,
            depth,
            preflopActions,
            flopActions: '',
            board: '',
            historySpot,
          })
          if (spot) {
            const scored = scoreFromSpotCell(spot, hc, heroPreflopDecisionAct, 'preflop', heroPreSizeBb)
            if (scored) return scored
          }
        }
      }
    }
  }

  return {
    gtoScore: 0,
    evLossBb: 0,
    evLossPct: 0,
    gtoResult: 'unsolved',
    freqDiffPct: 0,
    status: 'unsolved',
    grading: {
      source: 'unsolved',
      street: null,
      label: '未解算',
      provenance: '本地 CFR 与预计算参考库均未命中匹配节点。',
    },
  }
}

function computeAllInEvBb(params: {
  actions: any[]
  heroName: string
  hole: string[]
  board: string[]
  wentToSd: boolean
  bb: number
  invested: number
  winLossBb: number
  totalPotChips: number
  rakeChips: number
}): number {
  const { actions, heroName, hole, board, wentToSd, bb, invested, winLossBb, totalPotChips, rakeChips } = params
  if (!wentToSd || hole.length !== 2) return winLossBb

  const foldedPlayers = new Set<string>()
  const bettingStreets = new Set(['preflop', 'flop', 'turn', 'river'])
  const betCommitTypes = new Set(['call', 'bet', 'raise', 'small-blind', 'big-blind'])
  let hasPreRiverAllIn = false
  let lastBettingStreet = 'preflop'

  for (const a of actions) {
    if (a.type === 'fold') foldedPlayers.add(a.player)
    if (bettingStreets.has(a.street) && betCommitTypes.has(a.type)) {
      lastBettingStreet = a.street
      if (a.allIn && a.street !== 'river') {
        hasPreRiverAllIn = true
      }
    }
  }

  // Only adjust EV when an all-in locked action before the river card was dealt
  if (!hasPreRiverAllIn || lastBettingStreet === 'river') return winLossBb

  const shownOpponents = new Map<string, string[]>()
  for (const a of actions) {
    if (a.type === 'show' && Array.isArray(a.shownCards) && a.shownCards.length === 2 && a.player !== heroName && !foldedPlayers.has(a.player)) {
      if (!shownOpponents.has(a.player)) shownOpponents.set(a.player, a.shownCards)
    }
  }

  // Exact/MC heads-up all-in equity requires exactly 1 revealed opponent
  if (shownOpponents.size !== 1) return winLossBb
  const villainHole = [...shownOpponents.values()][0]!
  const boardAtAllIn =
    lastBettingStreet === 'preflop' ? [] : lastBettingStreet === 'flop' ? board.slice(0, 3) : board.slice(0, 4)

  try {
    const res = equity({
      hero: hole.join(' '),
      villain: villainHole.join(' '),
      board: boardAtAllIn.join(' '),
      samples: 4000,
      seed: 42,
    })
    const collectedTotal = actions
      .filter((a) => a.type === 'collect')
      .reduce((s, a) => s + Math.max(0, Number(a.amount ?? 0)), 0)
    const distributablePot = collectedTotal > 0 ? collectedTotal : Math.max(0, totalPotChips - rakeChips)
    return Number(((res.equity * distributablePot - invested) / bb).toFixed(2))
  } catch {
    return winLossBb
  }
}

export function importMultiFormatHands(
  rawText: string,
  gto: IGtoLibraryRepository,
  opts?: { sourceOverride?: string },
): {
  hands: ImporterHandDraft[]
  warnings: string[]
  summary: {
    source: string
    handCount: number
    gradedCount: number
    avgGtoScore: number
    netWonBb: number
    allInEvBb: number
  }
} {
  const { normalizedText, blocks, primarySite } = normalizeBlocksPreservingLines(rawText)
  const explicitSource =
    opts?.sourceOverride && opts.sourceOverride !== 'auto' ? opts.sourceOverride : undefined
  const admittedStartLines: number[] = []
  const parsed = parseHistory(normalizedText, (_id: string, startLine: number) => {
    admittedStartLines.push(startLine)
  })

  const POS_TABLES: Record<number, string[]> = {
    2: ['BTN', 'BB'],
    3: ['BTN', 'SB', 'BB'],
    4: ['BTN', 'SB', 'BB', 'CO'],
    5: ['BTN', 'SB', 'BB', 'HJ', 'CO'],
    6: ['BTN', 'SB', 'BB', 'UTG', 'HJ', 'CO'],
    7: ['BTN', 'SB', 'BB', 'UTG', 'LJ', 'HJ', 'CO'],
    8: ['BTN', 'SB', 'BB', 'UTG', 'MP', 'LJ', 'HJ', 'CO'],
    9: ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO'],
  }
  const VOLUNTARY_TYPES = new Set(['fold', 'check', 'call', 'bet', 'raise'])
  const importBaseTs = Date.now()

  const drafts: ImporterHandDraft[] = parsed.hands.map((h: any, idx: number) => {
    const bb = h.stakes?.bigBlind || 1
    const hole = (h.hole ?? []) as string[]
    const board = (h.board ?? []) as string[]
    const heroName = h.hero || 'Hero'
    const startLine = admittedStartLines[idx]
    const matchedByLine =
      startLine !== undefined
        ? blocks.find((b) => startLine >= b.startLine && startLine <= b.endLine)
        : undefined
    const idEscaped = String(h.id ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const matchedById = idEscaped
      ? blocks.find((b) => new RegExp(`#${idEscaped}(?:[:\\s]|$)`, 'i').test(b.rawText.split('\n', 1)[0] ?? ''))
      : undefined
    const blockMeta = matchedByLine ?? matchedById ?? blocks[idx]
    const rawBlock = blockMeta?.rawText ?? rawText.slice(0, 4000)
    const handSite = explicitSource ?? blockMeta?.site ?? primarySite
    const handFormat = blockMeta?.format ?? detectFormatFromBlock(rawBlock, handSite)

    // --- Preflop action & potType analysis ---
    const preflopVol = h.actions.filter((a: any) => a.street === 'preflop' && VOLUNTARY_TYPES.has(a.type))
    let raiseCount = 0
    let callersBeforeFirstRaise = 0
    let callersAfterFirstRaiseBeforeSecond = 0
    let callersAfterLastRaise = 0
    let lastRaiser = ''

    let raisesBeforeHeroFirst = 0
    let callsBeforeHeroFirst = 0
    let callsAfterFirstRaiseBeforeHero = 0
    let seenHeroFirst = false
    let heroFirstPre = ''
    let heroPreflopCalled = false
    let heroPreflopRaised = false
    let heroFaced3Bet = false
    let heroFaced4Bet = false
    let heroLastPreDecision = ''

    for (const a of preflopVol) {
      const isRaise = a.type === 'raise' || a.type === 'bet'
      const isCall = a.type === 'call'
      if (a.player === heroName && !seenHeroFirst) {
        seenHeroFirst = true
        heroFirstPre = a.type
        raisesBeforeHeroFirst = raiseCount
        callsBeforeHeroFirst = callersBeforeFirstRaise
        callsAfterFirstRaiseBeforeHero = callersAfterFirstRaiseBeforeSecond
      }
      if (a.player === heroName) {
        heroLastPreDecision = a.type
        if (raiseCount === 2 && lastRaiser !== heroName) heroFaced3Bet = true
        if (raiseCount === 3 && lastRaiser !== heroName) heroFaced4Bet = true
        if (isRaise) heroPreflopRaised = true
        if (isCall) heroPreflopCalled = true
      }
      if (isRaise) {
        raiseCount++
        lastRaiser = a.player
        callersAfterLastRaise = 0
      } else if (isCall) {
        if (raiseCount === 0) callersBeforeFirstRaise++
        else if (raiseCount === 1) {
          callersAfterFirstRaiseBeforeSecond++
          callersAfterLastRaise++
        } else {
          callersAfterLastRaise++
        }
      }
    }

    const potType: HandHistoryRecord['potType'] =
      raiseCount >= 4
        ? '5-Bet'
        : raiseCount === 3
          ? '4-Bet'
          : raiseCount === 2
            ? callersAfterFirstRaiseBeforeSecond > 0
              ? 'Squeeze'
              : '3-Bet'
            : raiseCount === 1
              ? callersBeforeFirstRaise > 0
                ? 'Iso'
                : callersAfterLastRaise === 0 && board.length === 0
                  ? 'RFI'
                  : 'SRP'
              : callersBeforeFirstRaise > 0
                ? 'Limp'
                : 'Walk'

    let heroPreflopAction: string
    if (!heroFirstPre) {
      heroPreflopAction = 'walk'
    } else if (heroFirstPre === 'raise' || heroFirstPre === 'bet') {
      if (raisesBeforeHeroFirst === 0 && callsBeforeHeroFirst === 0) heroPreflopAction = 'made_rfi'
      else if (raisesBeforeHeroFirst === 0 && callsBeforeHeroFirst > 0) heroPreflopAction = 'iso'
      else if (raisesBeforeHeroFirst === 1 && callsAfterFirstRaiseBeforeHero > 0) heroPreflopAction = 'squeeze'
      else heroPreflopAction = '3bet'
    } else if (heroFirstPre === 'call') {
      heroPreflopAction = raisesBeforeHeroFirst === 0 ? 'limp' : 'called_rfi'
    } else if (heroFirstPre === 'check') {
      heroPreflopAction = 'checked_bb'
    } else {
      heroPreflopAction = raisesBeforeHeroFirst === 0 && callsBeforeHeroFirst === 0 ? 'fold_unopened' : 'fold_to_rfi'
    }

    // --- Hero chip accounting ---
    const heroActs = h.actions.filter((a: any) => a.player === heroName)
    let invested = 0
    let collected = 0
    let paid = 0
    let curStreet = ''
    for (const a of heroActs) {
      if (a.street !== curStreet) {
        curStreet = a.street
        paid = 0
      }
      if (a.type === 'small-blind' || a.type === 'big-blind' || a.type === 'call' || a.type === 'bet') {
        const amt = Number(a.amount ?? 0)
        invested += amt
        paid += amt
      } else if (a.type === 'ante') {
        invested += Number(a.amount ?? 0)
      } else if (a.type === 'dead-blind') {
        const amt = Number(a.amount ?? 0)
        invested += amt
        // Live BB portion of "posts small & big blinds" counts toward preflop paid amount
        paid += Math.min(amt, bb)
      } else if (a.type === 'raise') {
        const to = Number(a.to ?? a.amount ?? 0)
        const delta = Math.max(0, to - paid)
        invested += delta
        paid = Math.max(paid, to)
      } else if (a.type === 'refund') {
        const ref = Number(a.amount ?? 0)
        invested -= ref
        paid = Math.max(0, paid - ref)
      } else if (a.type === 'collect') {
        collected += Number(a.amount ?? 0)
      }
    }

    const totalPotMatch = rawBlock.match(/Total pot [\$€£]?([\d,.]+)/i)
    const rakeMatch = rawBlock.match(/Rake [\$€£]?([\d,.]+)/i)
    const totalPotChips = totalPotMatch ? Number(totalPotMatch[1]!.replace(/,/g, '')) : Math.max(bb * 1.5, invested * 2)
    const rakeChips = rakeMatch ? Number(rakeMatch[1]!.replace(/,/g, '')) : 0
    const potBb = Number((totalPotChips / bb).toFixed(2))
    const winLossBb = Number(((collected - invested) / bb).toFixed(2))

    const heroFolded = heroActs.some((a: any) => a.type === 'fold')
    const wentToSd = !heroFolded && h.actions.some((a: any) => a.street === 'showdown')
    const wonWithSdBb = wentToSd ? winLossBb : 0
    const wonWithoutSdBb = wentToSd ? 0 : winLossBb

    // --- Seat parsing (STRICTLY before *** HOLE CARDS *** / *** SUMMARY ***) ---
    const preCardsIdx = rawBlock.search(/^\*{3}\s*(?:HOLE CARDS|SUMMARY)\s*\*{3}/im)
    const seatSection = preCardsIdx >= 0 ? rawBlock.slice(0, preCardsIdx) : rawBlock
    const activeActionPlayers = new Set<string>(h.actions.map((a: any) => a.player))
    const seatMatches = [
      ...seatSection.matchAll(
        /^Seat\s+(\d+):\s+(.+?)\s+\([\$€£]?([\d,.]+)(?:\s+in chips)?(?:,\s*[\$€£]?[\d,.]+\s+bounty)?\)(\s+is sitting out)?\s*$/gim,
      ),
    ]
    const allSeats = seatMatches
      .map((m) => ({
        seatNum: Number(m[1]),
        name: m[2]!.trim(),
        chips: Number(m[3]!.replace(/,/g, '')),
        sittingOut: Boolean(m[4]),
      }))
      .sort((a, b) => a.seatNum - b.seatNum)
    const activeSeats = allSeats.filter((s) => !s.sittingOut || activeActionPlayers.has(s.name))
    const seats = activeSeats.length >= 2 ? activeSeats : allSeats

    const playersCount = Math.max(2, seats.length || 6)
    const heroSeatIdx = seats.findIndex((s) => s.name === heroName)
    const btnMatch = seatSection.match(/Seat\s+#(\d+)\s+is\s+the\s+button/i)
    const btnSeatNum = btnMatch ? Number(btnMatch[1]) : null
    let btnIdx = btnSeatNum !== null ? seats.findIndex((s) => s.seatNum === btnSeatNum) : -1
    if (btnIdx < 0 && seats.length > 0) {
      if (seats.length === 2) {
        const sbAct = h.actions.find((a: any) => a.type === 'small-blind')
        const sbIdx = sbAct ? seats.findIndex((s) => s.name === sbAct.player) : -1
        btnIdx = sbIdx >= 0 ? sbIdx : 0
      } else if (btnSeatNum !== null) {
        const nextSeatIdx = seats.findIndex((s) => s.seatNum > btnSeatNum)
        const sbIdx = nextSeatIdx >= 0 ? nextSeatIdx : 0
        btnIdx = (sbIdx - 1 + seats.length) % seats.length
      } else {
        btnIdx = seats.length - 1
      }
    }
    const posTable = POS_TABLES[Math.min(9, Math.max(2, seats.length || playersCount))] ?? POS_TABLES[6]!
    const posAtSeat = (sIdx: number) =>
      seats.length > 0 && sIdx >= 0 && btnIdx >= 0 ? posTable[(sIdx - btnIdx + seats.length) % seats.length]! : 'BTN'
    const postflopOrder = (sIdx: number) =>
      seats.length === 2 ? (sIdx === btnIdx ? 1 : 0) : (sIdx - btnIdx - 1 + seats.length) % seats.length

    let heroPos: string
    if (heroSeatIdx >= 0 && seats.length >= 2) {
      heroPos = posAtSeat(heroSeatIdx)
    } else if (playersCount === 2) {
      heroPos = heroActs.some((a: any) => a.type === 'small-blind') ? 'BTN' : 'BB'
    } else {
      heroPos = 'BTN'
    }

    const postflopVillain = h.actions.findLast(
      (a: any) => a.street !== 'preflop' && a.street !== 'showdown' && a.player !== heroName && VOLUNTARY_TYPES.has(a.type),
    )
    const preflopVillain = preflopVol.findLast((a: any) => a.player !== heroName && a.type !== 'fold')
    const villainName = postflopVillain?.player ?? preflopVillain?.player
    const villainSeatIdx = villainName ? seats.findIndex((s) => s.name === villainName) : -1
    const villainPos =
      villainSeatIdx >= 0 && seats.length >= 2 ? posAtSeat(villainSeatIdx) : heroPos === 'BB' ? 'BTN' : 'BB'

    let relPos: HandHistoryRecord['relPos']
    if (playersCount === 2) {
      relPos = heroPos === 'BB' ? 'OOP' : 'IP'
    } else if (heroSeatIdx >= 0 && villainSeatIdx >= 0 && btnIdx >= 0) {
      relPos = postflopOrder(heroSeatIdx) > postflopOrder(villainSeatIdx) ? 'IP' : 'OOP'
    } else {
      relPos = heroPos === 'BTN' || heroPos === 'CO' ? 'IP' : 'OOP'
    }

    // --- True Effective Stack: min(Hero stack, max involved opponent stack) ---
    let effStackBb = 100
    if (heroSeatIdx >= 0 && seats[heroSeatIdx]?.chips) {
      const heroChips = seats[heroSeatIdx]!.chips
      const nonFoldedOpps = new Set<string>()
      const foldedPreflop = new Set<string>()
      for (const a of preflopVol) {
        if (a.type === 'fold') foldedPreflop.add(a.player)
      }
      for (const s of seats) {
        if (s.name !== heroName && !foldedPreflop.has(s.name)) {
          nonFoldedOpps.add(s.name)
        }
      }
      const oppSeats =
        nonFoldedOpps.size > 0
          ? seats.filter((s) => nonFoldedOpps.has(s.name))
          : seats.filter((s) => s.name !== heroName)
      const maxOppChips = oppSeats.length > 0 ? Math.max(...oppSeats.map((s) => s.chips)) : heroChips
      effStackBb = Number((Math.min(heroChips, maxOppChips) / bb).toFixed(1))
    }

    const streetReached: HandHistoryRecord['streetReached'] =
      board.length >= 5 ? 'river' : board.length === 4 ? 'turn' : board.length >= 3 ? 'flop' : 'preflop'

    // --- Preflop Aggression (based on LAST preflop raiser, not Hero's first action) ---
    let aggression: HandHistoryRecord['aggression']
    if (lastRaiser === heroName) {
      aggression = 'Raiser'
    } else if (heroPreflopCalled || heroPreflopRaised) {
      aggression = 'Caller'
    } else if (heroPos === 'BB' || heroPos === 'SB') {
      aggression = 'Blind'
    } else {
      aggression = 'None'
    }

    const holeStr = hole.join('')
    const boardStr = board.join('')
    const flopVolActs = heroActs.filter((a: any) => a.street === 'flop' && VOLUNTARY_TYPES.has(a.type))
    const primaryFlopObj =
      flopVolActs.find((a: any) => a.type !== 'fold' && a.type !== 'check') ?? flopVolActs[0]
    const heroFlopAct = primaryFlopObj?.type ?? ''
    const heroFlopRaw = primaryFlopObj
      ? primaryFlopObj.type === 'raise'
        ? (primaryFlopObj.to ?? primaryFlopObj.amount)
        : primaryFlopObj.amount
      : null
    const heroFlopSizeBb =
      heroFlopRaw != null && Number.isFinite(Number(heroFlopRaw)) && bb > 0
        ? Number((Number(heroFlopRaw) / bb).toFixed(1))
        : null

    const heroPreActs = heroActs.filter((a: any) => a.street === 'preflop' && VOLUNTARY_TYPES.has(a.type))
    const targetPreObj =
      heroFaced4Bet || heroFaced3Bet ? heroPreActs[heroPreActs.length - 1] : heroPreActs[0]
    const heroPreRaw = targetPreObj
      ? targetPreObj.type === 'raise'
        ? (targetPreObj.to ?? targetPreObj.amount)
        : targetPreObj.amount
      : null
    const heroPreSizeBb =
      heroPreRaw != null && Number.isFinite(Number(heroPreRaw)) && bb > 0
        ? Number((Number(heroPreRaw) / bb).toFixed(1))
        : null

    const heroPreflopDecisionAct = heroFaced4Bet || heroFaced3Bet ? heroLastPreDecision : heroFirstPre
    const grade = gradeAgainstGto(
      gto,
      hole,
      board,
      handFormat,
      playersCount,
      effStackBb,
      heroPos,
      potType,
      heroPreflopAction,
      heroFlopAct,
      heroPreflopDecisionAct,
      heroFaced3Bet,
      heroFaced4Bet,
      heroFlopSizeBb,
      heroPreSizeBb,
    )

    const allInEvBb = computeAllInEvBb({
      actions: h.actions,
      heroName,
      hole,
      board,
      wentToSd,
      bb,
      invested,
      winLossBb,
      totalPotChips,
      rakeChips,
    })

    const playedAt = parseRecordedTimestamp(h.recordedAt, importBaseTs + idx * 1000)

    return {
      externalHandId: String(h.id ?? ''),
      site: handSite,
      format: handFormat,
      playersCount,
      stakes: h.stakes ? `${h.stakes.smallBlind}/${h.stakes.bigBlind}` : '0.50/1.00',
      rake: bb > 0 ? Number((rakeChips / bb).toFixed(2)).toString() : '0',
      heroNickname: heroName,
      heroPos,
      villainPos,
      relPos,
      holeCards: holeStr,
      handClass: deriveHandClass(hole),
      board: boardStr,
      streetReached,
      potType,
      heroPreflopAction,
      aggression,
      effStackBb,
      potBb,
      winLossBb,
      allInEvBb,
      wonWithSdBb,
      wonWithoutSdBb,
      evLossBb: grade.evLossBb,
      evLossPct: grade.evLossPct,
      gtoResult: grade.gtoResult,
      gtoScore: grade.gtoScore,
      freqDiffPct: grade.freqDiffPct,
      status: grade.status,
      actionsJson: JSON.stringify(
        (['preflop', 'flop', 'turn', 'river'] as const).map((st) => ({
          street: st,
          actions: h.actions
            .filter((a: any) => a.street === st && ['fold', 'check', 'call', 'bet', 'raise'].includes(a.type))
            .map((a: any) => {
              const chipVal = a.type === 'raise' ? (a.to ?? a.amount) : a.amount
              return {
                player: a.player,
                type: a.type,
                amountBb: chipVal != null ? Number((Number(chipVal) / bb).toFixed(1)) : null,
              }
            }),
        })),
      ),
      replayJson: JSON.stringify({ hole, board, heroPos, villainPos, potBb, steps: h.actions, grading: grade.grading }),
      rawText: rawBlock,
      tag: '',
      tagColor: '',
      note: '',
      playedAt,
    }
  })

  const solvedDrafts = drafts.filter((d) => d.status === 'solved')
  const gradedCount = solvedDrafts.length
  const avgGtoScore = gradedCount
    ? Number((solvedDrafts.reduce((s, d) => s + d.gtoScore, 0) / gradedCount).toFixed(1))
    : 0
  const netWonBb = Number(drafts.reduce((s, d) => s + d.winLossBb, 0).toFixed(2))
  const allInEvBb = Number(drafts.reduce((s, d) => s + d.allInEvBb, 0).toFixed(2))
  const distinctSites = new Set(drafts.map((d) => d.site))
  const summarySource = explicitSource ?? (distinctSites.size === 1 ? [...distinctSites][0]! : primarySite)

  return {
    hands: drafts,
    warnings: parsed.warnings,
    summary: {
      source: summarySource,
      handCount: drafts.length,
      gradedCount,
      avgGtoScore,
      netWonBb,
      allInEvBb,
    },
  }
}

export function deriveCardsSafe(cs: number[]) {
  return cs.map((c) => cardText(c))
}
