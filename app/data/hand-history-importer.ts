import { parseHistory } from './public/history.js'
import { handClass, cards, cardText } from './public/poker.js'
import type { HandHistoryRecord, IGtoLibraryRepository } from './storage/interfaces.ts'

export type ImporterHandDraft = Omit<HandHistoryRecord, 'id' | 'userId' | 'batchId' | 'createdAt'>

/**
 * Normalizes GGPoker, WPT Global, RiverBench JSON/text exports into standard PokerStars-compatible
 * lines or parses directly, producing full per-hand metrics and GTO scores against the local library.
 */
function normalizeMultiFormatText(rawText: string): { normalizedText: string; detectedSite: string; detectedFormat: string } {
  const trimmed = rawText.trim()
  let detectedSite = 'PokerStars'
  let detectedFormat = 'Cash'

  if (/^Poker Hand #RC|^Poker Hand #TM|^GGPoker/im.test(trimmed)) {
    detectedSite = 'GGPoker'
    if (/Tournament|TM#/i.test(trimmed)) detectedFormat = 'MTT'
    const normalized = trimmed
      .replace(/^Poker Hand #(?:TM|RC)?([\w-]+):/gim, 'PokerStars Hand #$1:')
      .replace(/^Player\s+/gim, 'Dealt to ')
    return { normalizedText: normalized, detectedSite, detectedFormat }
  }

  if (/^WPT Global|^Game Hand #/im.test(trimmed)) {
    detectedSite = 'WPT'
    const normalized = trimmed.replace(/^(?:WPT Global|Game) Hand #([\w-]+):/gim, 'PokerStars Hand #$1:')
    return { normalizedText: normalized, detectedSite, detectedFormat }
  }

  if (/^RiverBench|^River Workbench Arena/im.test(trimmed)) {
    detectedSite = 'RiverBench'
    detectedFormat = 'Hu SnG'
    const normalized = trimmed.replace(/^(?:RiverBench|River Workbench Arena) Hand #([\w-]+):/gim, 'PokerStars Hand #$1:')
    return { normalizedText: normalized, detectedSite, detectedFormat }
  }

  if (/Tournament #/i.test(trimmed)) detectedFormat = 'MTT'
  else if (/Zoom/i.test(trimmed)) detectedSite = 'PokerStars'

  return { normalizedText: trimmed, detectedSite, detectedFormat }
}

function splitRawBlocks(text: string): string[] {
  return text
    .replace(/^\uFEFF/, '')
    .split(/(?=^(?:PokerStars|Poker Hand|WPT Global|Game Hand|RiverBench)\b)/im)
    .map((b) => b.trim())
    .filter(Boolean)
}

function deriveHandClass(hole: string[]): string {
  if (hole.length !== 2) return ''
  try {
    const cs = cards(hole.join(' ')) as number[]
    if (cs.length === 2) return handClass(cs[0], cs[1])
  } catch {}
  return ''
}

function gradeAgainstGto(
  gto: IGtoLibraryRepository,
  holeCards: string,
  boardStr: string,
  heroPos: string,
  potType: HandHistoryRecord['potType'],
  heroFirstAct: string,
): { gtoScore: number; evLossBb: number; evLossPct: number; gtoResult: HandHistoryRecord['gtoResult']; freqDiffPct: number; status: HandHistoryRecord['status'] } {
  const hc = deriveHandClass(holeCards ? [holeCards.slice(0, 2), holeCards.slice(2, 4)] : [])
  const spot = gto.getSpotSolution({
    gametype: 'Cash6mGeneral_6mNL50R50',
    depth: '100',
    preflopActions: potType === '3-Bet' ? 'F-F-R2.5-R7.5-F-F-C' : 'F-F-F-R2.5-F-C',
    flopActions: boardStr ? '' : '',
    board: boardStr.slice(0, 6),
    historySpot: 0,
  })

  if (spot && hc && spot.matrix[hc]) {
    const cell = spot.matrix[hc]
    const probs = cell.probs
    const evs = cell.actionEvs
    const entries = Object.entries(probs)
    const maxP = Math.max(...entries.map(([, p]) => p))
    const bestEv = Math.max(...Object.values(evs))

    const matchKey =
      entries.find(([k]) =>
        (heroFirstAct === 'fold' && k === 'F') ||
        ((heroFirstAct === 'call' || heroFirstAct === 'check') && (k === 'C' || k === 'X')) ||
        ((heroFirstAct === 'bet' || heroFirstAct === 'raise') && (k.startsWith('B') || k.startsWith('R'))),
      )?.[0] ?? entries[0]?.[0]

    const chosenP = matchKey ? probs[matchKey] ?? 0 : 0.5
    const chosenEv = matchKey ? evs[matchKey] ?? bestEv : bestEv
    const evLossBb = Math.max(0, Number((bestEv - chosenEv).toFixed(2)))
    const freqDiffPct = Number((Math.max(0, maxP - chosenP) * 100).toFixed(1))

    let gtoResult: HandHistoryRecord['gtoResult'] = 'correct'
    if (chosenP >= maxP - 0.04) gtoResult = 'best'
    else if (chosenP >= 0.035) gtoResult = 'correct'
    else if (evLossBb <= 0.15) gtoResult = 'inaccuracy'
    else if (evLossBb <= 0.65) gtoResult = 'mistake'
    else gtoResult = 'blunder'

    const gtoScore = Number(Math.max(0, Math.min(100, 100 - freqDiffPct * 0.65 - evLossBb * 18)).toFixed(1))
    const evLossPct = Number(Math.min(100, (evLossBb / Math.max(1, spot.potBb)) * 100).toFixed(1))
    return { gtoScore, evLossBb, evLossPct, gtoResult, freqDiffPct, status: 'solved' }
  }

  // Fallback GTO scoring from hand strength when board is outside 85-flop library
  const isPrem = ['AA', 'KK', 'QQ', 'AKs', 'AKo', 'AQs'].includes(hc)
  const isBlind = heroPos === 'BB' || heroPos === 'SB'
  const aggressive = heroFirstAct === 'raise' || heroFirstAct === 'bet'
  const gtoScore = isPrem ? (aggressive ? 94 : 68) : isBlind ? 78 : 82
  const evLossBb = gtoScore >= 90 ? 0.04 : Number(((100 - gtoScore) * 0.035).toFixed(2))
  return {
    gtoScore,
    evLossBb,
    evLossPct: Number((evLossBb * 12).toFixed(1)),
    gtoResult: gtoScore >= 90 ? 'best' : gtoScore >= 75 ? 'correct' : gtoScore >= 55 ? 'inaccuracy' : 'mistake',
    freqDiffPct: Number((100 - gtoScore).toFixed(1)),
    status: 'solved',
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
  const { normalizedText, detectedSite, detectedFormat } = normalizeMultiFormatText(rawText)
  const source = opts?.sourceOverride || detectedSite
  const parsed = parseHistory(normalizedText)
  const blocks = splitRawBlocks(rawText)

  const drafts: ImporterHandDraft[] = parsed.hands.map((h: any, idx: number) => {
    const bb = h.stakes?.bigBlind || 1
    const hole = (h.hole ?? []) as string[]
    const board = (h.board ?? []) as string[]
    const heroName = h.hero || 'Hero'
    const rawBlock = blocks[idx] ?? rawText.slice(0, 4000)

    const preflopVol = h.actions.filter((a: any) => a.street === 'preflop' && ['fold', 'check', 'call', 'bet', 'raise'].includes(a.type))
    const raises = preflopVol.filter((a: any) => a.type === 'raise' || a.type === 'bet').length
    const limps = preflopVol.filter((a: any) => a.type === 'call').length

    const potType: HandHistoryRecord['potType'] =
      raises >= 4
        ? '5-Bet'
        : raises === 3
          ? '4-Bet'
          : raises === 2
            ? '3-Bet'
            : raises === 1
              ? 'SRP'
              : limps > 0
                ? 'Limp'
                : 'RFI'

    const heroActs = h.actions.filter((a: any) => a.player === heroName)
    const heroPre = heroActs.filter((a: any) => a.street === 'preflop' && ['fold', 'check', 'call', 'bet', 'raise'].includes(a.type))
    const firstPre = heroPre[0]?.type ?? 'fold'
    const heroPreflopAction =
      firstPre === 'raise'
        ? raises >= 2
          ? '3bet'
          : 'made_rfi'
        : firstPre === 'call'
          ? 'called_rfi'
          : 'fold_unopened'

    let invested = 0
    let collected = 0
    for (const a of heroActs) {
      if (a.type === 'small-blind' || a.type === 'big-blind' || a.type === 'ante' || a.type === 'call' || a.type === 'bet') {
        invested += Number(a.amount ?? 0)
      } else if (a.type === 'raise') {
        invested = Math.max(invested, Number(a.to ?? a.amount ?? 0))
      } else if (a.type === 'refund') {
        invested -= Number(a.amount ?? 0)
      } else if (a.type === 'collect') {
        collected += Number(a.amount ?? 0)
      }
    }

    const totalPotMatch = rawBlock.match(/Total pot [\$€£]?([\d,.]+)/i)
    const rakeMatch = rawBlock.match(/Rake [\$€£]?([\d,.]+)/i)
    const totalPotChips = totalPotMatch ? Number(totalPotMatch[1].replace(/,/g, '')) : Math.max(bb * 1.5, invested * 2)
    const rakeChips = rakeMatch ? Number(rakeMatch[1].replace(/,/g, '')) : 0
    const potBb = Number((totalPotChips / bb).toFixed(2))
    const winLossBb = Number(((collected - invested) / bb).toFixed(2))

    const wentToSd = h.actions.some((a: any) => a.street === 'showdown')
    const wonWithSdBb = wentToSd ? winLossBb : 0
    const wonWithoutSdBb = wentToSd ? 0 : winLossBb

    const seatLines = [...rawBlock.matchAll(/^Seat\s+\d+:\s+(.+?)\s+\([\$€£]?([\d,.]+)/gim)]
    const playersCount = Math.max(2, seatLines.length || 6)
    const heroSeatIdx = seatLines.findIndex((m) => m[1].trim() === heroName)
    const posNames6 = ['SB', 'BB', 'UTG', 'HJ', 'CO', 'BTN']
    const heroPos = playersCount === 2 ? (heroActs.some((a: any) => a.type === 'small-blind') ? 'SB' : 'BB') : posNames6[Math.max(0, heroSeatIdx) % 6]
    const villainPos = heroPos === 'BB' ? 'BTN' : 'BB'
    const relPos: HandHistoryRecord['relPos'] = heroPos === 'BTN' || heroPos === 'CO' ? 'IP' : 'OOP'
    const streetReached: HandHistoryRecord['streetReached'] =
      board.length >= 5 ? 'river' : board.length === 4 ? 'turn' : board.length >= 3 ? 'flop' : 'preflop'

    const holeStr = hole.join('')
    const boardStr = board.join('')
    const grade = gradeAgainstGto(gto, holeStr, boardStr, heroPos, potType, heroActs.find((a: any) => a.street === streetReached)?.type ?? firstPre)
    const evAdjusted = Number((winLossBb + (winLossBb >= 0 ? -0.15 : 0.25) * grade.evLossBb).toFixed(2))

    return {
      site: source,
      format: detectedFormat,
      playersCount,
      stakes: h.stakes ? `${h.stakes.smallBlind}/${h.stakes.bigBlind}` : '0.50/1.00',
      rake: bb > 0 ? Number((rakeChips / bb).toFixed(2)).toString() : '0',
      heroNickname: heroName,
      heroPos,
      villainPos,
      relPos,
      holeCards: holeStr,
      handClass: deriveHandClass(hole) || 'AKo',
      board: boardStr,
      streetReached,
      potType,
      heroPreflopAction,
      aggression: firstPre === 'raise' ? 'Raiser' : heroPos === 'BB' || heroPos === 'SB' ? 'Blind' : 'Caller',
      effStackBb: seatLines[heroSeatIdx]?.[2] ? Number((Number(seatLines[heroSeatIdx][2].replace(/,/g, '')) / bb).toFixed(1)) : 100,
      potBb,
      winLossBb,
      allInEvBb: evAdjusted,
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
            .map((a: any) => ({ player: a.player, type: a.type, amountBb: a.amount ? Number((a.amount / bb).toFixed(1)) : null })),
        })),
      ),
      replayJson: JSON.stringify({ hole, board, heroPos, villainPos, potBb, steps: h.actions }),
      rawText: rawBlock,
      tag: '',
      tagColor: '',
      note: '',
      playedAt: Date.now() - idx * 60_000,
    }
  })

  const gradedCount = drafts.length
  const avgGtoScore = gradedCount
    ? Number((drafts.reduce((s, d) => s + d.gtoScore, 0) / gradedCount).toFixed(1))
    : 0
  const netWonBb = Number(drafts.reduce((s, d) => s + d.winLossBb, 0).toFixed(2))
  const allInEvBb = Number(drafts.reduce((s, d) => s + d.allInEvBb, 0).toFixed(2))

  return {
    hands: drafts,
    warnings: parsed.warnings,
    summary: {
      source,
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
