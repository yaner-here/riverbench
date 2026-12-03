import { betSizeColor } from './matrix.ts'
import { getUiLocale } from '../../../../ui/public/i18n/locale-scope.tsx'
import { studyCopy } from '../copy.ts'
import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { CardMini } from '../../../../ui/public/icons.tsx'
import { RANKS_DESC, parseBoardCards } from '../../../../data/public/hand-progression.ts'
import type { GtoFlopReportRow } from '../../../../data/public/gto-library-types.ts'

const FLOP_REPORT_COLUMNS = ['flop', 'checkFreq', 'betFreq', 'oopEq', 'ipEq', 'oopEv', 'ipEv'] as const
export type StudyFlopReportSortKey = (typeof FLOP_REPORT_COLUMNS)[number]

type StudyFlopReportsProps = {
  reportSearch: string
  reportSortBy: StudyFlopReportSortKey
  reportSortDir: 'asc' | 'desc'
  reportSubset: 'all' | '25' | '49' | '85'
  reportPairClass: 'all' | 'unpaired' | 'paired' | 'trips'
  reportSuitClass: 'all' | 'rainbow' | 'flush_draw' | 'monotone'
  reportConnClass: 'all' | 'connected' | 'oesd' | 'disconnected'
  reportHighCard: string
  reportsLoading: boolean
  visibleReportRows: GtoFlopReportRow[]
  onReportSearchInput: (e: Dispatched<Event, HTMLInputElement>) => void
  onReportSortByChange: (e: Dispatched<Event, HTMLSelectElement>) => void
  onToggleReportSortDirection: () => void
  onReportSubsetClick: (sub: 'all' | '25' | '49' | '85') => void
  onReportPairClassClick: (pc: 'unpaired' | 'paired') => void
  onReportSuitClassClick: (sc: 'rainbow' | 'flush_draw' | 'monotone') => void
  onReportConnClassClick: (cc: 'connected' | 'oesd') => void
  onReportHighCardChange: (e: Dispatched<Event, HTMLSelectElement>) => void
  onOpenReportSpot: (row: GtoFlopReportRow) => void
}

export function StudyFlopReports(handle: Handle<StudyFlopReportsProps>) {
  return () => {
    const copy = studyCopy(getUiLocale(handle)).flopReport
    const {
      reportSearch,
      reportSortBy,
      reportSortDir,
      reportSubset,
      reportPairClass,
      reportSuitClass,
      reportConnClass,
      reportHighCard,
      reportsLoading,
      visibleReportRows,
      onReportSearchInput,
      onReportSortByChange,
      onToggleReportSortDirection,
      onReportSubsetClick,
      onReportPairClassClick,
      onReportSuitClassClick,
      onReportConnClassClick,
      onReportHighCardChange,
      onOpenReportSpot,
    } = handle.props

    return (
      <div class="flex flex-col gap-2">
        <div class="flex flex-col gap-2" data-tst="study-report-filters">
          <div class="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={reportSearch}
              placeholder={copy.search}
              aria-label={copy.filter}
              class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-3 text-[12px] text-text-primary outline-none focus:border-primary-main"
              mix={on('input', onReportSearchInput)}
            />
            <label class="flex items-center gap-1.5 text-[12px] text-text-secondary">
              {copy.sort}
              <select
                class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary"
                mix={on('change', onReportSortByChange)}
              >
                {FLOP_REPORT_COLUMNS.map((key) => (
                  <option key={key} value={key} selected={reportSortBy === key}>{copy.columns[key]}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              class="rw-filter-pill"
              aria-label={reportSortDir === 'asc' ? copy.sortAsc : copy.sortDesc}
              mix={on('click', onToggleReportSortDirection)}
            >
              {reportSortDir === 'asc' ? copy.asc : copy.desc}
            </button>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', copy.allFlops],
                ['25', copy.subset('25')],
                ['49', copy.subset('49')],
                ['85', copy.subset('85')],
              ] as const
            ).map(([sub, lbl]) => (
              <button
                key={sub}
                type="button"
                class="rw-filter-pill"
                style={reportSubset === sub ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                mix={on('click', () => onReportSubsetClick(sub))}
              >
                {lbl}
              </button>
            ))}
            {(
              [
                ['unpaired', copy.pairClass.unpaired],
                ['paired', copy.pairClass.paired],
              ] as const
            ).map(([pc, lbl]) => (
              <button
                key={pc}
                type="button"
                class="rw-filter-pill"
                style={reportPairClass === pc ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                mix={on('click', () => onReportPairClassClick(pc))}
              >
                {lbl}
              </button>
            ))}
            {(
              [
                ['rainbow', copy.suitClass.rainbow],
                ['flush_draw', copy.suitClass.flush_draw],
                ['monotone', copy.suitClass.monotone],
              ] as const
            ).map(([sc, lbl]) => (
              <button
                key={sc}
                type="button"
                class="rw-filter-pill"
                style={reportSuitClass === sc ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                mix={on('click', () => onReportSuitClassClick(sc))}
              >
                {lbl}
              </button>
            ))}
            {(
              [
                ['connected', copy.connected],
                ['oesd', 'OESD'],
              ] as const
            ).map(([cc, lbl]) => (
              <button
                key={cc}
                type="button"
                class="rw-filter-pill"
                style={reportConnClass === cc ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                mix={on('click', () => onReportConnClassClick(cc))}
              >
                {lbl}
              </button>
            ))}
            <select
              aria-label={copy.highCards}
              class="h-[30px] rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-[12px] text-text-primary"
              mix={on('change', onReportHighCardChange)}
            >
              <option value="all" selected={reportHighCard === 'all'}>{copy.allHighCards}</option>
              {RANKS_DESC.map((r) => (
                <option key={r} value={r} selected={reportHighCard === r}>{copy.highCard(r)}</option>
              ))}
            </select>
          </div>
        </div>
        <div class="rw-data-table-wrap max-h-[540px] overflow-y-auto">
          <table class="rw-data-table">
            <thead>
              <tr>
                {FLOP_REPORT_COLUMNS.map((key) => (
                  <th key={key} scope="col" aria-sort={reportSortBy === key ? (reportSortDir === 'asc' ? 'ascending' : 'descending') : undefined}>
                    {copy.columns[key]}
                  </th>
                ))}
                <th>{copy.distribution}</th>
              </tr>
            </thead>
            <tbody>
              {reportsLoading ? (
                <tr>
                  <td colspan={8} class="text-center text-text-secondary py-6">
                    {copy.loading}
                  </td>
                </tr>
              ) : visibleReportRows.length === 0 ? (
                <tr>
                  <td colspan={8} class="text-center text-text-secondary py-6">{copy.empty}</td>
                </tr>
              ) : (
                visibleReportRows.map((row) => {
                  const cs = parseBoardCards(row.flop)
                  const chk = row.actionFreqs.X ?? row.actionFreqs.check ?? 0
                  const b33 = row.actionFreqs.B33 ?? 0
                  const b75 = row.actionFreqs.B75 ?? 0
                  const b125 = row.actionFreqs.B125 ?? 0
                  const betTot = Math.max(0, 1 - chk)
                  return (
                    <tr
                      key={row.id}
                      class="cursor-pointer"
                      mix={on('click', () => onOpenReportSpot(row))}
                    >
                      <td>
                        <button type="button" class="inline-flex items-center gap-1" aria-label={copy.openFlop(row.flop)}>
                          {cs.map((c) => (
                            <CardMini key={c.code} rank={c.rank} suit={c.suit} />
                          ))}
                        </button>
                      </td>
                      <td class="text-[var(--clr-X)]">{(chk * 100).toFixed(1)}%</td>
                      <td class="text-[var(--clr-R1)]">{(betTot * 100).toFixed(1)}%</td>
                      <td>{row.oopEq.toFixed(1)}%</td>
                      <td>{row.ipEq.toFixed(1)}%</td>
                      <td class="text-primary-main">{row.oopEv.toFixed(2)}</td>
                      <td>{row.ipEv.toFixed(2)}</td>
                      <td class="min-w-[140px]">
                        <div class="flex h-2.5 w-full overflow-hidden rounded-sm">
                          <span style={{ width: `${b125 * 100}%`, background: betSizeColor(125) }} />
                          <span style={{ width: `${b75 * 100}%`, background: betSizeColor(75) }} />
                          <span style={{ width: `${b33 * 100}%`, background: betSizeColor(33) }} />
                          <span style={{ width: `${chk * 100}%`, background: 'var(--clr-X)' }} />
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    )
  }
}
