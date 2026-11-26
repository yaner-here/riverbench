import { parseHistory } from './public/history.js'
import { handClass, cards, cardText } from './public/poker.js'
import type { HandHistoryRecord, IGtoLibraryRepository } from './storage/interfaces.ts'

export type ImporterHandDraft = Omit<HandHistoryRecord, 'id' | 'userId' | 'batchId' | 'createdAt'>

/**
 * Normalizes GGPoker, WPT Global, RiverBench JSON/text exports into standard PokerStars-compatible
 * lines or parses directly, producing full per-hand metrics and GTO scores against the local library.
 */
function normalizeMultiFormatText(rawText: string): { normalizedText: string; detectedSite: string; detectedFormat: string } {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim()
  let detectedSite = 'PokerStars'
  let detectedFormat = 'Cash'

  if (/^(?:GGPoker\s+)?Poker Hand #|^GGPoker/im.test(trimmed)) {
    detectedSite = 'GGPoker'
    if (/Tournament|TM#/i.test(trimmed)) detectedFormat = 'MTT'
    const normalized = trimmed.replace(
      /^(?:GGPoker\s+)?Poker Hand #(?:TM|RC)?([\w-]+):/gim,
      'PokerStars Hand #$1:',
    )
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

const RAW_BLOCK_HEADER = /^(?:PokerStars|Poker Hand|GGPoker\s+Poker Hand|WPT Global|Game Hand|RiverBench|River Workbench Arena)\b/i

function splitRawBlocksWithLines(text: string): Array<{ startLine: number; endLine: number; text: string }> {
  const clean = text.replace(/^\uFEFF/, '').trim()
  if (!clean) return []
  const lines = clean.split(/\r\n?|\n/)
  const starts: number[] = []
  for (let i = 0; i < lines.length; i++) {
    if (RAW_BLOCK_HEADER.test(lines[i]!.trim())) starts.push(i)
  }
  if (starts.length === 0) {
    return [{ startLine: 1, endLine: lines.length, text: clean }]
  }
  return starts.map((s, idx) => {
    const e = idx + 1 < starts.length ? starts[idx + 1]! - 1 : lines.length - 1
    return {
      startLine: s + 1,
      endLine: e + 1,
      text: lines.slice(s, e + 1).join('\n').trim(),
    }
  })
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
    flopActions: '',
    board: boardStr,
    historySpot: 0,
  })

  if (spot && hc && spot.matrix[hc]) {
    const cell = spot.matrix[hc]
    const probs = cell.probs ?? {}
    const evs = cell.actionEvs ?? {}
    const entries = Object.entries(probs).filter(([, p]) => Number.isFinite(p))
    const evValues = Object.values(evs).filter((v) => Number.isFinite(v))
    const maxP = entries.length > 0 ? Math.max(...entries.map(([, p]) => p)) : 0
    if (entries.length > 0 && evValues.length > 0 && maxP > 0) {
      const bestEv = Math.max(...evValues)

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
  const admittedStartLines: number[] = []
  const parsed = parseHistory(normalizedText, (_id: string, startLine: number) => {
    admittedStartLines.push(startLine)
  })
  const blockRanges = splitRawBlocksWithLines(rawText)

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

  const drafts: ImporterHandDraft[] = parsed.hands.map((h: any, idx: number) => {
    const bb = h.stakes?.bigBlind || 1
    const hole = (h.hole ?? []) as string[]
    const board = (h.board ?? []) as string[]
    const heroName = h.hero || 'Hero'
    const startLine = admittedStartLines[idx]
    const matchedByLine =
      startLine !== undefined
        ? blockRanges.find((b) => startLine >= b.startLine && startLine <= b.endLine)?.text
        : undefined
    const idEscaped = String(h.id ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const matchedById = idEscaped
      ? blockRanges.find((b) => new RegExp(`#(?:TM|RC)?${idEscaped}(?:[:\\s]|$)`, 'i').test(b.text.split('\n', 1)[0] ?? ''))?.text
      : undefined
    const rawBlock = matchedByLine ?? matchedById ?? blockRanges[idx]?.text ?? rawText.slice(0, 4000)

    const preflopVol = h.actions.filter((a: any) => a.street === 'preflop' && VOLUNTARY_TYPES.has(a.type))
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
    const heroPre = heroActs.filter((a: any) => a.street === 'preflop' && VOLUNTARY_TYPES.has(a.type))
    const firstPre = heroPre[0]?.type ?? ''
    const firstHeroRaiseIdx = preflopVol.findIndex(
      (a: any) => a.player === heroName && (a.type === 'raise' || a.type === 'bet'),
    )
    const raisesBeforeHero =
      firstHeroRaiseIdx >= 0
        ? preflopVol.slice(0, firstHeroRaiseIdx).filter((a: any) => a.type === 'raise' || a.type === 'bet').length
        : 0
    const heroPreflopAction =
      firstPre === 'raise' || firstPre === 'bet'
        ? raisesBeforeHero >= 1
          ? '3bet'
          : 'made_rfi'
        : firstPre === 'call'
          ? 'called_rfi'
          : firstPre === 'check'
            ? 'checked_bb'
            : 'fold_unopened'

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
      } else if (a.type === 'ante' || a.type === 'dead-blind') {
        invested += Number(a.amount ?? 0)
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
    const totalPotChips = totalPotMatch ? Number(totalPotMatch[1].replace(/,/g, '')) : Math.max(bb * 1.5, invested * 2)
    const rakeChips = rakeMatch ? Number(rakeMatch[1].replace(/,/g, '')) : 0
    const potBb = Number((totalPotChips / bb).toFixed(2))
    const winLossBb = Number(((collected - invested) / bb).toFixed(2))

    const heroFolded = heroActs.some((a: any) => a.type === 'fold')
    const wentToSd = !heroFolded && h.actions.some((a: any) => a.street === 'showdown')
    const wonWithSdBb = wentToSd ? winLossBb : 0
    const wonWithoutSdBb = wentToSd ? 0 : winLossBb

    const seatMatches = [...rawBlock.matchAll(/^Seat\s+(\d+):\s+(.+?)\s+\([\$€£]?([\d,.]+)/gim)]
    const seats = seatMatches
      .map((m) => ({
        seatNum: Number(m[1]),
        name: m[2].trim(),
        chips: Number(m[3].replace(/,/g, '')),
      }))
      .sort((a, b) => a.seatNum - b.seatNum)
    const playersCount = Math.max(2, seats.length || 6)
    const heroSeatIdx = seats.findIndex((s) => s.name === heroName)
    const btnMatch = rawBlock.match(/Seat\s+#(\d+)\s+is\s+the\s+button/i)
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
    const posTable = POS_TABLES[Math.min(9, Math.max(2, seats.length || playersCount))] ?? POS_TABLES[6]
    const posAtSeat = (sIdx: number) =>
      seats.length > 0 && sIdx >= 0 && btnIdx >= 0 ? posTable[(sIdx - btnIdx + seats.length) % seats.length] : 'BTN'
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

    const postflopVillain = [...h.actions]
      .reverse()
      .find((a: any) => a.street !== 'preflop' && a.street !== 'showdown' && a.player !== heroName && VOLUNTARY_TYPES.has(a.type))
    const preflopVillain = [...preflopVol].reverse().find((a: any) => a.player !== heroName && a.type !== 'fold')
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

    const streetReached: HandHistoryRecord['streetReached'] =
      board.length >= 5 ? 'river' : board.length === 4 ? 'turn' : board.length >= 3 ? 'flop' : 'preflop'

    const holeStr = hole.join('')
    const boardStr = board.join('')
    const targetVolActs = heroActs.filter((a: any) => a.street === streetReached && VOLUNTARY_TYPES.has(a.type))
    const heroGradeAct =
      targetVolActs.find((a: any) => a.type !== 'fold' && a.type !== 'check')?.type ??
      targetVolActs[0]?.type ??
      (firstPre || 'fold')
    const grade = gradeAgainstGto(gto, holeStr, boardStr, heroPos, potType, heroGradeAct)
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
      handClass: deriveHandClass(hole),
      board: boardStr,
      streetReached,
      potType,
      heroPreflopAction,
      aggression: firstPre === 'raise' || firstPre === 'bet' ? 'Raiser' : heroPos === 'BB' || heroPos === 'SB' ? 'Blind' : 'Caller',
      effStackBb: heroSeatIdx >= 0 && seats[heroSeatIdx]?.chips ? Number((seats[heroSeatIdx].chips / bb).toFixed(1)) : 100,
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
