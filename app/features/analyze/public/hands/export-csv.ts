import type { HandHistoryRecord } from '../../../../data/public/hand-history-types.ts'
import { formatHandDate } from './format.ts'
import { HAND_EXPORT_CHUNK_SIZE } from '../../../../routes.ts'

export function buildHandsCsv(rows: HandHistoryRecord[], includeHeader = true): string {
  const esc = (v: unknown) => {
    const raw = String(v ?? '')
    const isSignedNumber = /^[+-]?\d+(?:\.\d+)?$/.test(raw.trim())
    const safe = !isSignedNumber && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw
    return `"${safe.replaceAll('"', '""')}"`
  }
  const headers = [
    'id',
    'played_at',
    'site',
    'format',
    'stakes',
    'hero_pos',
    'villain_pos',
    'rel_pos',
    'hole_cards',
    'board',
    'pot_type',
    'eff_stack_bb',
    'pot_bb',
    'win_loss_bb',
    'all_in_ev_bb',
    'ev_loss_bb',
    'ev_loss_pct',
    'gto_result',
    'gto_score',
    'freq_diff_pct',
    'tag',
    'note',
  ]
  const lines = includeHeader ? [headers.join(',')] : []
  for (const r of rows) {
    lines.push(
      [
        r.id,
        formatHandDate(r.playedAt),
        r.site,
        r.format,
        r.stakes,
        r.heroPos,
        r.villainPos,
        r.relPos,
        r.holeCards,
        r.board,
        r.potType,
        r.effStackBb,
        r.potBb,
        r.winLossBb,
        r.allInEvBb,
        r.evLossBb,
        r.evLossPct,
        r.gtoResult,
        r.gtoScore,
        r.freqDiffPct,
        r.tag,
        r.note,
      ]
        .map(esc)
        .join(','),
    )
  }
  return lines.join('\r\n') + '\r\n'
}

export async function buildFilteredHandsCsv(
  ids: string[],
  loadRows: (ids: string[]) => Promise<HandHistoryRecord[]>,
): Promise<string[]> {
  const chunks: string[] = []
  for (let offset = 0; offset < ids.length; offset += HAND_EXPORT_CHUNK_SIZE) {
    const pageIds = ids.slice(offset, offset + HAND_EXPORT_CHUNK_SIZE)
    const byId = new Map((await loadRows(pageIds)).map((row) => [row.id, row]))
    const rows = pageIds.map((id) => {
      const row = byId.get(id)
      if (!row) throw new Error('导出期间手牌列表已变化，请重试。')
      return row
    })
    chunks.push(buildHandsCsv(rows, offset === 0))
  }
  return chunks
}
