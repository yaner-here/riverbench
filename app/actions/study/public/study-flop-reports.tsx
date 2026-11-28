import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { CardMini } from '../../../ui/public/icons.tsx'
import { RANKS_DESC, parseBoardCards } from '../../../data/public/hand-progression.ts'
import type { GtoFlopReportRow } from '../../../data/public/gto-library-types.ts'

type StudyFlopReportsProps = {
  reportSearch: string
  REPORT_COLUMNS: readonly [readonly ['flop', '翻牌面'], readonly ['checkFreq', '过牌 %'], readonly ['betFreq', '下注总频 %'], readonly ['oopEq', 'OOP EQ'], readonly ['ipEq', 'IP EQ'], readonly ['oopEv', 'OOP EV'], readonly ['ipEv', 'IP EV']]
  reportSortBy: 'flop' | 'checkFreq' | 'betFreq' | 'oopEq' | 'ipEq' | 'oopEv' | 'ipEv'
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
    const {
      reportSearch,
      REPORT_COLUMNS,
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
              placeholder="按牌面筛选 (如 AsKd / 7h)…"
              aria-label="筛选翻牌面"
              class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-3 text-[12px] text-text-primary outline-none focus:border-primary-main"
              mix={on('input', onReportSearchInput)}
            />
            <label class="flex items-center gap-1.5 text-[12px] text-text-secondary">
              排序
              <select
                class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary"
                mix={on('change', onReportSortByChange)}
              >
                {REPORT_COLUMNS.map(([key, label]) => (
                  <option key={key} value={key} selected={reportSortBy === key}>{label}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              class="rw-filter-pill"
              aria-label={reportSortDir === 'asc' ? '升序，切换为降序' : '降序，切换为升序'}
              mix={on('click', onToggleReportSortDirection)}
            >
              {reportSortDir === 'asc' ? '↑ 升序' : '↓ 降序'}
            </button>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', '全部翻牌'],
                ['25', '子集 25'],
                ['49', '子集 49'],
                ['85', '子集 85'],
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
                ['unpaired', '高牌'],
                ['paired', '配对'],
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
                ['rainbow', '彩虹面'],
                ['flush_draw', '同花听牌'],
                ['monotone', '单色面'],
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
                ['connected', '连接面'],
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
              aria-label="高牌筛选"
              class="h-[30px] rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-[12px] text-text-primary"
              mix={on('change', onReportHighCardChange)}
            >
              <option value="all" selected={reportHighCard === 'all'}>全部高牌</option>
              {RANKS_DESC.map((r) => (
                <option key={r} value={r} selected={reportHighCard === r}>{r} 高牌面</option>
              ))}
            </select>
          </div>
        </div>
        <div class="rw-data-table-wrap max-h-[540px] overflow-y-auto">
          <table class="rw-data-table">
            <thead>
              <tr>
                {REPORT_COLUMNS.map(([key, label]) => (
                  <th key={key} scope="col" aria-sort={reportSortBy === key ? (reportSortDir === 'asc' ? 'ascending' : 'descending') : undefined}>
                    {label}
                  </th>
                ))}
                <th>动作分布条</th>
              </tr>
            </thead>
            <tbody>
              {reportsLoading ? (
                <tr>
                  <td colspan={8} class="text-center text-text-secondary py-6">
                    正在加载聚合翻牌报告…
                  </td>
                </tr>
              ) : visibleReportRows.length === 0 ? (
                <tr>
                  <td colspan={8} class="text-center text-text-secondary py-6">没有符合筛选条件的翻牌报告</td>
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
                        <button type="button" class="inline-flex items-center gap-1" aria-label={`打开翻牌 ${row.flop}`}>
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
                          <span style={{ width: `${b125 * 100}%`, background: 'var(--clr-R3)' }} />
                          <span style={{ width: `${b75 * 100}%`, background: 'var(--clr-R2)' }} />
                          <span style={{ width: `${b33 * 100}%`, background: 'var(--clr-R1)' }} />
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
