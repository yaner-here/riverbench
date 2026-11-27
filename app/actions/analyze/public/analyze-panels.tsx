import { attrs, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { grid } from '../../../data/public/poker.js'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../ui/public/dialog-utils.ts'
import { CardMini, GradeBadgeIcon, WorkbenchIcon } from '../../../ui/public/icons.tsx'
import {
  DEFAULT_COLUMNS,
  TAG_COLORS,
  buildHandsCsv,
  buildPracticeDeepLink,
  buildStudyDeepLink,
  formatHandDate,
  getTagColorInfo,
  gradeLabel,
  parseActionsByStreet,
  parseCardPairs,
  parseHandGrading,
  toGradeBadgeKind,
  type AnalysisBatchRow,
  type GtoReportMetric,
  type HandColumnDef,
  type HandHistoryRow,
  type HandResultsData,
  type HandStatsBreakdownRow,
  type HandStatsData,
  type QuotaSummary,
  type SortKey,
} from './analyze-types.ts'

/* ========================================================================== */
/* 1. HANDS TABLE VIEW (/analyze/v4/hands/table)                              */
/* ========================================================================== */

export interface HandsTableViewProps {
  rows: HandHistoryRow[]
  total: number
  loading: boolean
  importingDemo: boolean
  columns: HandColumnDef[]
  visibleColumnKeys: string[]
  sortBy: SortKey
  sortDir: 'asc' | 'desc'
  density: 'compact' | 'normal'
  page: number
  pageSize: number
  savingNote: boolean
  summaryTotals?: { avgEvLossBb: number; netWonBb: number } | null
  onSort: (key: SortKey) => void
  onToggleDensity: () => void
  onToggleColumn: (key: string) => void
  onReorderColumn: (fromKey: string, toKey: string) => void
  onMoveColumnStep: (key: string, delta: -1 | 1) => void
  onResetColumns: () => void
  onPageChange: (nextPage: number) => void
  onOpenReplay: (hand: HandHistoryRow) => void
  onSaveNoteTag: (handId: string, patch: { note?: string; tag?: string; tagColor?: string }) => Promise<boolean | void>
  onExportCsv?: () => void
  cfrBatchStatus?: string
  onBatchBrowserCfr?: () => void
  onImportDemo: () => void
}

export function HandsTableView(handle: Handle<HandsTableViewProps>) {
  let colMenuOpen = false
  let colBtnEl: HTMLButtonElement | undefined
  let colMenuEl: HTMLDivElement | undefined
  let draggingColKey: string | null = null
  let editingHandId: string | null = null
  let editTag = ''
  let editTagColor = ''
  let editNote = ''

  handle.queueTask(() => {
    if (handle.signal.aborted || typeof document === 'undefined') return
    const onDocKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && colMenuOpen) {
        const shouldRestoreFocus =
          e.target instanceof Node && Boolean(colMenuEl?.contains(e.target) || colBtnEl?.contains(e.target))
        colMenuOpen = false
        void handle.update()
        if (shouldRestoreFocus) colBtnEl?.focus()
      }
    }
    document.addEventListener('keydown', onDocKeyDown, { signal: handle.signal })
  })

  const triggerCsvExport = (rows: HandHistoryRow[]) => {
    if (!rows.length || typeof URL === 'undefined' || typeof document === 'undefined') return
    const csv = buildHandsCsv(rows)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'analyze-hands.csv'
    document.body.append(link)
    try {
      link.click()
    } finally {
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
  }

  return () => {
    const {
      rows,
      total,
      loading,
      importingDemo,
      columns,
      visibleColumnKeys,
      sortBy,
      sortDir,
      density,
      page,
      pageSize,
      savingNote,
      summaryTotals,
      onSort,
      onToggleDensity,
      onToggleColumn,
      onReorderColumn,
      onMoveColumnStep,
      onResetColumns,
      onPageChange,
      onOpenReplay,
      onSaveNoteTag,
      onExportCsv,
      cfrBatchStatus,
      onBatchBrowserCfr,
      onImportDemo,
    } = handle.props

    const activeCols = visibleColumnKeys
      .map((k) => columns.find((c) => c.key === k) ?? DEFAULT_COLUMNS.find((c) => c.key === k))
      .filter((c): c is HandColumnDef => Boolean(c))

    const avgEvLoss = summaryTotals
      ? summaryTotals.avgEvLossBb.toFixed(2)
      : rows.length
        ? (rows.reduce((s, r) => s + r.evLossBb, 0) / rows.length).toFixed(2)
        : '0.00'
    const netBb = summaryTotals
      ? summaryTotals.netWonBb.toFixed(2)
      : rows.reduce((s, r) => s + r.winLossBb, 0).toFixed(2)
    const totalPages = Math.max(1, Math.ceil(total / pageSize))
    const cellPad = density === 'compact' ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2.5 text-[12px]'

    return (
      <div class="flex flex-col gap-3">
        {/* Summary Bar */}
        <div
          data-tst="hands-table-summary-row"
          class="rw-surface relative flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-paper-elevation1 px-3.5 py-2.5 text-[12px]"
        >
          <div class="flex flex-wrap items-center gap-4 tabular-nums">
            <span>
              <strong data-tst="hands-table-total-count" class="text-text-primary">
                {total}
              </strong>{' '}
              <span class="text-text-secondary">手牌数</span>
            </span>
            <span>
              <span class="text-text-secondary">平均 EV 损失</span>{' '}
              <strong class="text-text-primary">{avgEvLoss} bb/手</strong>
            </span>
            <span>
              <span class="text-text-secondary">净胜盲注</span>{' '}
              <strong
                style={{
                  color: Number(netBb) < 0 ? 'var(--app-clr-mistake)' : 'var(--app-clr-best_move)',
                }}
              >
                {Number(netBb) > 0 ? `+${netBb}` : netBb} bb
              </strong>
            </span>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            {/* Column Configurator Trigger */}
            <div class="relative">
              <button
                type="button"
                class="rw-btn rw-btn-sm rw-btn-outline"
                data-tst="hands-columns-btn"
                aria-expanded={colMenuOpen}
                mix={[
                  ref((el) => {
                    colBtnEl = el
                  }),
                  on('click', () => {
                    colMenuOpen = !colMenuOpen
                    void handle.update()
                  }),
                ]}
              >
                列 ({activeCols.length}/{columns.length})
              </button>

              {colMenuOpen ? (
                <div
                  role="dialog"
                  aria-label="自定义表格列"
                  class="rw-surface absolute right-0 top-[calc(100%+6px)] z-[45] flex w-[320px] flex-col gap-2.5 rounded-lg border border-white/10 bg-paper-elevation4 p-3.5 shadow-elevation-9"
                  mix={ref((el) => {
                    colMenuEl = el
                  })}
                >
                  <div class="flex items-center justify-between">
                    <strong class="text-[13px] font-semibold">自定义列 (拖拽或点击调整)</strong>
                    <button
                      type="button"
                      class="rw-icon-btn"
                      aria-label="关闭列设置"
                      mix={on('click', () => {
                        colMenuOpen = false
                        void handle.update()
                      })}
                    >
                      <WorkbenchIcon name="close" />
                    </button>
                  </div>
                  <div class="flex max-h-64 flex-col gap-1 overflow-y-auto pr-1">
                    {columns.map((col, idx) => {
                      const visible = visibleColumnKeys.includes(col.key)
                      return (
                        <div
                          key={col.key}
                          draggable
                          class="flex items-center justify-between gap-2 rounded-sm border border-white/10 bg-paper-elevation2 px-2 py-1 text-[12px]"
                          mix={[
                            on('dragstart', () => {
                              draggingColKey = col.key
                            }),
                            on('dragover', (e) => {
                              e.preventDefault()
                            }),
                            on('drop', (e) => {
                              e.preventDefault()
                              if (draggingColKey && draggingColKey !== col.key) {
                                onReorderColumn(draggingColKey, col.key)
                              }
                              draggingColKey = null
                            }),
                          ]}
                        >
                          <label class="flex flex-1 cursor-pointer items-center gap-2">
                            <input
                              type="checkbox"
                              checked={visible}
                              mix={on('change', () => onToggleColumn(col.key))}
                            />
                            <span>{col.label}</span>
                          </label>
                          <div class="flex items-center gap-1">
                            <button
                              type="button"
                              class="rounded-sm px-1 text-[11px] text-text-secondary hover:bg-white/10"
                              aria-label={`上移 ${col.label}`}
                              disabled={idx === 0}
                              mix={on('click', () => onMoveColumnStep(col.key, -1))}
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              class="rounded-sm px-1 text-[11px] text-text-secondary hover:bg-white/10"
                              aria-label={`下移 ${col.label}`}
                              disabled={idx === columns.length - 1}
                              mix={on('click', () => onMoveColumnStep(col.key, 1))}
                            >
                              ↓
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                  <div class="flex items-center justify-between border-t border-white/10 pt-2">
                    <button
                      type="button"
                      class="rw-btn rw-btn-sm rw-btn-outline"
                      mix={on('click', () => onResetColumns())}
                    >
                      恢复默认列
                    </button>
                    <button
                      type="button"
                      class="rw-btn rw-btn-sm rw-btn-primary"
                      mix={on('click', () => {
                        colMenuOpen = false
                        void handle.update()
                      })}
                    >
                      完成
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

            <button
              type="button"
              class="rw-btn rw-btn-sm rw-btn-outline"
              data-tst="hands-density-btn"
              aria-pressed={density === 'compact'}
              mix={on('click', () => onToggleDensity())}
            >
              表格行高：{density === 'compact' ? '紧凑' : '标准'}
            </button>

            {onBatchBrowserCfr ? (
              <button
                type="button"
                class={`rw-btn rw-btn-sm ${cfrBatchStatus ? 'rw-btn-primary' : 'rw-btn-outline'}`}
                data-tst="hands-browser-cfr-btn"
                disabled={rows.length === 0 && !cfrBatchStatus}
                title="在浏览器 Web Worker 中对当前页翻后手牌执行真实 CFR 求解（不占用服务端 CPU）"
                mix={on('click', () => onBatchBrowserCfr())}
              >
                {cfrBatchStatus ? `${cfrBatchStatus} · 停止` : '浏览器 CFR 精算'}
              </button>
            ) : null}

            <button
              type="button"
              class="rw-btn rw-btn-sm rw-btn-outline"
              data-tst="hands-csv-export-btn"
              disabled={total === 0 && rows.length === 0}
              mix={on('click', () => {
                if (onExportCsv) onExportCsv()
                else triggerCsvExport(rows)
              })}
            >
              导出 CSV{total > rows.length ? ` (${total})` : ''}
            </button>

            <div class="flex items-center gap-1.5 text-[12px] tabular-nums">
              <button
                type="button"
                class="rw-btn rw-btn-sm rw-btn-outline"
                disabled={page <= 1}
                mix={on('click', () => onPageChange(Math.max(1, page - 1)))}
              >
                ‹
              </button>
              <span class="px-1 text-text-secondary">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                class="rw-btn rw-btn-sm rw-btn-outline"
                disabled={page >= totalPages}
                mix={on('click', () => onPageChange(Math.min(totalPages, page + 1)))}
              >
                ›
              </button>
            </div>
          </div>
        </div>

        {/* Hands Table */}
        <div class="rw-data-table-wrap rounded-lg border border-white/10 bg-paper-elevation1 overflow-x-auto">
          <table class="rw-data-table w-full border-collapse">
            <thead>
              <tr class="border-b border-white/10 text-left text-[12px] text-text-secondary">
                {activeCols.map((col) => {
                  const headerLabel = col.key === 'gtoScore' ? 'GTO 分数%' : col.label
                  const isSorted = sortBy === col.key
                  return (
                    <th key={col.key} class={`${cellPad} font-semibold whitespace-nowrap`}>
                      {col.sortable ? (
                        <button
                          type="button"
                          class={`inline-flex items-center gap-1 hover:text-text-primary ${
                            isSorted ? 'text-primary-main' : ''
                          }`}
                          mix={on('click', () => onSort(col.key as SortKey))}
                        >
                          <span>{headerLabel}</span>
                          <span class="text-[10px]">
                            {isSorted ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                          </span>
                        </button>
                      ) : (
                        <span>{headerLabel}</span>
                      )}
                    </th>
                  )
                })}
                <th class={`${cellPad} font-semibold whitespace-nowrap`}>动作</th>
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={activeCols.length + 1} class="px-4 py-10 text-center text-[13px] text-text-secondary">
                    正在从本地 SQLite 加载手牌分析记录…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={activeCols.length + 1} class="px-6 py-12 text-center">
                    <div class="mx-auto flex max-w-lg flex-col items-center gap-3">
                      <div class="text-[15px] font-semibold text-text-primary">当前筛选下暂无手牌记录</div>
                      <p class="text-[12px] text-text-secondary leading-relaxed">
                        你可以上传 PokerStars / GGPoker / WPT / RiverBench 手牌历史文件，或一键导入多赛制示例手牌立即体验 GTO 分析、回放与报告。
                      </p>
                      <div class="mt-1 flex flex-wrap items-center justify-center gap-2.5">
                        <button
                          type="button"
                          class="rw-btn rw-btn-md rw-btn-primary"
                          data-tst="hands-import-demo-btn"
                          disabled={importingDemo}
                          mix={on('click', () => onImportDemo())}
                        >
                          {importingDemo
                            ? '正在导入示例手牌…'
                            : '一键导入示例手牌 (PokerStars / GGPoker / RiverBench Demo Batch)'}
                        </button>
                        <button
                          type="button"
                          class="rw-btn rw-btn-md rw-btn-outline"
                          mix={on('click', () => {
                            window.dispatchEvent(new CustomEvent('rwb:open-upload'))
                          })}
                        >
                          上传手牌文件
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                rows.flatMap((r) => {
                  const holePairs = parseCardPairs(r.holeCards)
                  const boardPairs = parseCardPairs(r.board)
                  const streetMap = parseActionsByStreet(r.actionsJson)
                  const tagColorObj = getTagColorInfo(r.tagColor)
                  const isEditing = editingHandId === r.id

                  const mainRow = (
                    <tr
                      key={r.id}
                      data-tst={`hands-table-row-${r.id}`}
                      class="border-b border-white/5 hover:bg-paper-elevation3 transition-colors"
                    >
                      {activeCols.map((col) => {
                        switch (col.key) {
                          case 'playedAt':
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap tabular-nums`}>
                                {formatHandDate(r.playedAt)}
                              </td>
                            )
                          case 'format':
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap`}>
                                <span class="rounded-sm bg-paper-elevation4 px-1.5 py-0.5 text-[11px]">{r.format}</span>
                              </td>
                            )
                          case 'site':
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap text-text-secondary`}>
                                {r.site}
                              </td>
                            )
                          case 'heroPos':
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap font-semibold`}>
                                {r.heroPos}
                              </td>
                            )
                          case 'holeCards':
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap`}>
                                <span class="inline-flex gap-1">
                                  {holePairs.map(([rk, st], k) => (
                                    <CardMini key={k} rank={rk} suit={st} />
                                  ))}
                                </span>
                              </td>
                            )
                          case 'board':
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap`}>
                                {boardPairs.length ? (
                                  <span class="inline-flex gap-1">
                                    {boardPairs.map(([rk, st], k) => (
                                      <CardMini key={k} rank={rk} suit={st} />
                                    ))}
                                  </span>
                                ) : (
                                  <span class="text-text-secondary">—</span>
                                )}
                              </td>
                            )
                          case 'potType':
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap`}>
                                {r.potType}
                              </td>
                            )
                          case 'preflop':
                          case 'flop':
                          case 'turn':
                          case 'river':
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap text-text-secondary`}>
                                {streetMap[col.key]}
                              </td>
                            )
                          case 'potBb':
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap tabular-nums`}>
                                {r.potBb.toFixed(1)}
                              </td>
                            )
                          case 'winLossBb':
                            return (
                              <td
                                key={col.key}
                                class={`${cellPad} whitespace-nowrap font-semibold tabular-nums`}
                                style={{
                                  color: r.winLossBb < 0 ? 'var(--app-clr-mistake)' : 'var(--app-clr-best_move)',
                                }}
                              >
                                {r.winLossBb > 0 ? `+${r.winLossBb.toFixed(2)}` : r.winLossBb.toFixed(2)}
                              </td>
                            )
                          case 'evLossBb':
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap tabular-nums`}>
                                {r.evLossBb.toFixed(2)}
                              </td>
                            )
                          case 'evLossPct':
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap tabular-nums text-text-secondary`}>
                                {r.evLossPct.toFixed(1)}%
                              </td>
                            )
                          case 'gtoResult': {
                            const grading = parseHandGrading(r.replayJson)
                            const sourceTag =
                              grading?.source === 'browser-cfr'
                                ? { text: 'CFR', cls: 'border-primary-main/40 bg-primary-main/15 text-primary-main', tip: grading.provenance }
                                : grading?.source === 'native-cfr'
                                  ? { text: 'GTO库', cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300', tip: grading.provenance }
                                  : grading?.source === 'heuristic-library'
                                    ? { text: '近似库', cls: 'border-white/15 bg-paper-elevation4 text-text-secondary', tip: grading.provenance }
                                    : null
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap`}>
                                <span class="inline-flex items-center gap-1.5">
                                  <GradeBadgeIcon grade={toGradeBadgeKind(r.gtoResult)} />
                                  <span class="text-[11px]">{gradeLabel(r.gtoResult)}</span>
                                  {sourceTag ? (
                                    <span
                                      title={sourceTag.tip}
                                      class={`rounded-xs border px-1 py-0.5 text-[9px] font-medium ${sourceTag.cls}`}
                                    >
                                      {sourceTag.text}
                                    </span>
                                  ) : null}
                                </span>
                              </td>
                            )
                          }
                          case 'gtoScore':
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap font-semibold tabular-nums text-primary-main`}>
                                {r.gtoScore.toFixed(0)}%
                              </td>
                            )
                          case 'freqDiffPct':
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap tabular-nums text-text-secondary`}>
                                {r.freqDiffPct.toFixed(1)}%
                              </td>
                            )
                          case 'stakes':
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap text-text-secondary tabular-nums`}>
                                {r.stakes}
                              </td>
                            )
                          case 'rake':
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap text-text-secondary tabular-nums`}>
                                {r.rake}
                              </td>
                            )
                          case 'heroNickname':
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap text-text-secondary`}>
                                {r.heroNickname}
                              </td>
                            )
                          case 'effStackBb':
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap tabular-nums`}>
                                {r.effStackBb.toFixed(1)}
                              </td>
                            )
                          case 'playersCount':
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap tabular-nums`}>
                                {r.playersCount}
                              </td>
                            )
                          case 'tag':
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap`}>
                                <button
                                  type="button"
                                  data-tst={`hands-row-note-btn-${r.id}`}
                                  aria-expanded={isEditing}
                                  class="inline-flex max-w-[140px] items-center gap-1.5 rounded-sm border border-white/10 bg-paper-elevation3 px-2 py-0.5 text-[11px] hover:border-primary-main"
                                  mix={on('click', () => {
                                    if (isEditing) {
                                      editingHandId = null
                                    } else {
                                      editingHandId = r.id
                                      editTag = r.tag
                                      editTagColor = r.tagColor
                                      editNote = r.note
                                    }
                                    void handle.update()
                                  })}
                                >
                                  <span
                                    class="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-white/20"
                                    style={{ backgroundColor: tagColorObj?.hex ?? 'transparent' }}
                                  />
                                  <span class="truncate text-text-secondary">
                                    {r.tag || r.note || '标签 / 笔记'}
                                  </span>
                                </button>
                              </td>
                            )
                          default:
                            return (
                              <td key={col.key} class={`${cellPad} whitespace-nowrap text-text-secondary`}>
                                —
                              </td>
                            )
                        }
                      })}

                      <td class={`${cellPad} whitespace-nowrap`}>
                        <div class="flex items-center gap-1.5">
                          <button
                            type="button"
                            class="rw-btn rw-btn-sm rw-btn-outline"
                            data-tst={`hands-table-row-replay-button-${r.id}`}
                            mix={on('click', () => onOpenReplay(r))}
                          >
                            回放
                          </button>
                          <a
                            href={buildStudyDeepLink(r)}
                            data-tst="hands-table-row-study-button"
                            aria-label="打开学习链接"
                            class="rw-btn rw-btn-sm rw-btn-secondary"
                          >
                            Study
                          </a>
                          <a
                            href={buildPracticeDeepLink(r)}
                            data-tst="hands-table-row-practice-button"
                            aria-label="打开练习链接"
                            class="rw-btn rw-btn-sm rw-btn-secondary"
                          >
                            Practice
                          </a>
                        </div>
                      </td>
                    </tr>
                  )

                  if (!isEditing) return [mainRow]

                  return [
                    mainRow,
                    <tr key={`${r.id}-editor`} class="border-b border-white/10 bg-paper-elevation3">
                      <td colSpan={activeCols.length + 1} class="px-4 py-3">
                        <div class="flex flex-wrap items-center gap-3">
                          <div class="flex items-center gap-1.5" role="group" aria-label="选择标签颜色">
                            {TAG_COLORS.map((tc) => (
                              <button
                                key={tc.id}
                                type="button"
                                title={tc.label}
                                aria-label={`选择 ${tc.label}`}
                                aria-pressed={editTagColor === tc.id}
                                class={`h-5 w-5 rounded-full border-2 ${
                                  editTagColor === tc.id ? 'border-white scale-110' : 'border-transparent opacity-80'
                                }`}
                                style={{ backgroundColor: tc.hex }}
                                mix={on('click', () => {
                                  editTagColor = editTagColor === tc.id ? '' : tc.id
                                  void handle.update()
                                })}
                              />
                            ))}
                          </div>
                          <input
                            type="text"
                            placeholder="标签名称…"
                            aria-label="编辑标签名称"
                            value={editTag}
                            class="h-8 w-44 rounded-sm border border-white/15 bg-paper-elevation2 px-2.5 text-[12px] focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
                            mix={on('input', (e) => {
                              editTag = e.currentTarget.value
                              void handle.update()
                            })}
                          />
                          <input
                            type="text"
                            placeholder="添加手牌复盘笔记…"
                            aria-label="编辑手牌笔记"
                            value={editNote}
                            class="h-8 min-w-[220px] flex-1 rounded-sm border border-white/15 bg-paper-elevation2 px-2.5 text-[12px] focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
                            mix={on('input', (e) => {
                              editNote = e.currentTarget.value
                              void handle.update()
                            })}
                          />
                          <button
                            type="button"
                            class="rw-btn rw-btn-sm rw-btn-primary"
                            disabled={savingNote}
                            mix={on('click', async () => {
                              const saved = await onSaveNoteTag(r.id, {
                                note: editNote,
                                tag: editTag,
                                tagColor: editTagColor,
                              })
                              if (saved !== false) {
                                editingHandId = null
                              }
                              void handle.update()
                            })}
                          >
                            {savingNote ? '保存中…' : '保存'}
                          </button>
                          <button
                            type="button"
                            class="rw-btn rw-btn-sm rw-btn-outline"
                            mix={on('click', () => {
                              editingHandId = null
                              void handle.update()
                            })}
                          >
                            取消
                          </button>
                        </div>
                      </td>
                    </tr>,
                  ]
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    )
  }
}

/* ========================================================================== */
/* 2. RESULTS VIEW (/analyze/v4/hands/results)                                */
/* ========================================================================== */

export interface ResultsViewProps {
  data: HandResultsData | null
  loading: boolean
  importingDemo: boolean
  embedded?: boolean
  selectedHandClass?: string
  drillHands?: HandHistoryRow[] | null
  drillLoading?: boolean
  onSelectHandClass?: (hc: string) => void
  onOpenReplay: (hand: HandHistoryRow) => void
  onOpenReplayById?: (handId: string) => void
  onImportDemo: () => void
}

export function ResultsView(handle: Handle<ResultsViewProps>) {
  let showNet = true
  let showEv = true
  let showSd = true
  let showNoSd = true
  let heatmapMode: 'all' | 'wins' | 'losses' = 'all'
  let localSelectedHandClass = ''
  let activePointIdx: number | null = null
  let lastSeriesSig = ''
  let tablePage = 1
  let shareFeedback = ''

  return () => {
    const {
      data,
      loading,
      importingDemo,
      embedded,
      selectedHandClass: propSelectedHandClass,
      drillHands,
      drillLoading,
      onSelectHandClass,
      onOpenReplay,
      onOpenReplayById,
      onImportDemo,
    } = handle.props
    const summary: HandResultsData = data ?? {
      handsCount: 0,
      netWonBb: 0,
      allInEvBb: 0,
      wonWithSdBb: 0,
      wonWithoutSdBb: 0,
      series: [],
      matrix: {},
      recentHands: [],
    }

    const selectedHandClass = propSelectedHandClass ?? localSelectedHandClass
    const setSelectedHandClass = (nextHc: string) => {
      tablePage = 1
      if (onSelectHandClass) {
        onSelectHandClass(nextHc)
      } else {
        localSelectedHandClass = nextHc
        void handle.update()
      }
    }

    const series = summary.series
    const seriesSig = `${series.length}:${series[0]?.handId ?? ''}:${series.at(-1)?.handId ?? ''}`
    if (seriesSig !== lastSeriesSig) {
      lastSeriesSig = seriesSig
      activePointIdx = null
      tablePage = 1
    }
    const allValues = [0]
    for (const p of series) {
      if (showNet) allValues.push(p.cumWonBb)
      if (showEv) allValues.push(p.cumEvBb)
      if (showSd) allValues.push(p.cumSdBb)
      if (showNoSd) allValues.push(p.cumNoSdBb)
    }
    const minV = Math.min(...allValues, -1)
    const maxV = Math.max(...allValues, 1)
    const span = Math.max(1, maxV - minV)
    const W = 720
    const H = 220
    const padX = 44
    const padY = 20
    const plotW = W - padX * 2
    const plotH = H - padY * 2
    const toX = (i: number) =>
      series.length <= 1 ? padX + plotW / 2 : padX + (i / (series.length - 1)) * plotW
    const toY = (v: number) => padY + plotH - ((v - minV) / span) * plotH
    const zeroY = toY(0)

    const pointsFor = (key: 'cumWonBb' | 'cumEvBb' | 'cumSdBb' | 'cumNoSdBb') =>
      series.map((p, i) => `${toX(i).toFixed(1)},${toY(p[key]).toFixed(1)}`).join(' ')

    const selectedPoint =
      activePointIdx != null && series[activePointIdx] ? series[activePointIdx]! : series.at(-1) ?? null

    // Use full-dataset server byPosition when available; fallback to recentHands for isolated unit tests
    const posStats =
      Array.isArray(summary.byPosition) && summary.byPosition.length > 0
        ? summary.byPosition
        : ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'].map((pos) => {
            const subset = summary.recentHands.filter((h) => h.heroPos === pos)
            const net = subset.reduce((s, h) => s + h.winLossBb, 0)
            const ev = subset.reduce((s, h) => s + h.allInEvBb, 0)
            const solvedSub = subset.filter((h) => h.status === 'solved')
            const gto = solvedSub.length ? solvedSub.reduce((s, h) => s + h.gtoScore, 0) / solvedSub.length : 0
            return { pos, hands: subset.length, net, ev, gto }
          })

    const filteredTableHands = selectedHandClass
      ? (drillHands ?? summary.recentHands.filter((h) => h.handClass === selectedHandClass))
      : summary.recentHands
    const resultsPageSize = 50
    const resultsTotalPages = Math.max(1, Math.ceil(filteredTableHands.length / resultsPageSize))
    const clampedTablePage = Math.max(1, Math.min(tablePage, resultsTotalPages))
    const pagedTableHands = filteredTableHands.slice(
      (clampedTablePage - 1) * resultsPageSize,
      clampedTablePage * resultsPageSize,
    )

    const fmtBb = (v: number) => (v > 0 ? `+${v.toFixed(2)}` : v.toFixed(2))

    return (
      <div class="flex flex-col gap-4">
        {/* Top KPI Strip */}
        <div class="flex flex-wrap items-center justify-between gap-2">
          {embedded ? (
            <h2 class="font-heading text-[16px] font-bold">结果总览 · Results ({summary.handsCount} 手)</h2>
          ) : (
            <h1 class="font-heading text-[18px] font-bold">结果总览 · Results ({summary.handsCount} 手)</h1>
          )}
          <div class="flex items-center gap-2">
            {shareFeedback ? <span class="text-[12px] text-primary-main">{shareFeedback}</span> : null}
            <button
              type="button"
              class="rw-btn rw-btn-sm rw-btn-outline"
              mix={on('click', async () => {
                const txt = `Analyze Results (${summary.handsCount} hands): Win/Loss ${fmtBb(summary.netWonBb)} bb | All-in EV ${fmtBb(summary.allInEvBb)} bb | With SD ${fmtBb(summary.wonWithSdBb)} bb | W/O SD ${fmtBb(summary.wonWithoutSdBb)} bb`
                try {
                  await navigator.clipboard?.writeText(txt)
                  shareFeedback = '已复制结果摘要'
                } catch {
                  shareFeedback = txt
                }
                void handle.update()
              })}
            >
              Share Your Results
            </button>
          </div>
        </div>

        <div class="rw-kpi-row tabular-nums">
          <div class="rw-kpi-box">
            <div class="rw-kpi-label">WIN/LOSS (BB)</div>
            <div
              class={`rw-kpi-value ${summary.netWonBb < 0 ? 'text-[var(--app-clr-mistake)]' : 'text-[var(--app-clr-best_move)]'}`}
            >
              {fmtBb(summary.netWonBb)}
            </div>
          </div>
          <div class="rw-kpi-box">
            <div class="rw-kpi-label">ALL-IN EV (BB)</div>
            <div class="rw-kpi-value text-[var(--clr-yellow)]">
              {fmtBb(summary.allInEvBb)}
            </div>
          </div>
          <div class="rw-kpi-box">
            <div class="rw-kpi-label">WON WITH SD (bb)</div>
            <div class="rw-kpi-value text-[var(--clr-blue)]">
              {fmtBb(summary.wonWithSdBb)}
            </div>
          </div>
          <div class="rw-kpi-box">
            <div class="rw-kpi-label">WON WITHOUT SD (bb)</div>
            <div class="rw-kpi-value text-[var(--clr-error)]">
              {fmtBb(summary.wonWithoutSdBb)}
            </div>
          </div>
        </div>

        {!embedded && summary.handsCount === 0 && !loading ? (
          <div class="rw-surface flex flex-col items-center gap-3 rounded-lg border border-white/10 bg-paper-elevation1 p-8 text-center">
            <div class="text-[15px] font-semibold">尚无结果数据</div>
            <p class="text-[12px] text-text-secondary">导入手牌历史或一键加载示例手牌，立即查看盈亏走势图与 13×13 范围盈亏热力图。</p>
            <button
              type="button"
              class="rw-btn rw-btn-md rw-btn-primary"
              disabled={importingDemo}
              mix={on('click', () => onImportDemo())}
            >
              {importingDemo ? '正在导入…' : '一键导入示例手牌 (Demo Batch)'}
            </button>
          </div>
        ) : null}

        {/* Multi-series SVG Chart + Position Breakdown */}
        <div class="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)]">
          <div
            data-tst="winnings-chart"
            class="rw-surface flex flex-col gap-3 rounded-lg border border-white/10 bg-paper-elevation1 p-4"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <strong class="text-[14px] font-semibold">Winnings Graph</strong>
              <div class="flex flex-wrap items-center gap-2 text-[11px]">
                {(
                  [
                    ['Net Won', showNet, '#5ab966', () => (showNet = !showNet)],
                    ['All-in EV', showEv, '#ffa726', () => (showEv = !showEv)],
                    ['With SD', showSd, '#23b5ef', () => (showSd = !showSd)],
                    ['Without SD', showNoSd, '#f55353', () => (showNoSd = !showNoSd)],
                  ] as const
                ).map(([label, active, color, toggle]) => (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={active}
                    class={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-1 transition-opacity ${
                      active ? 'border-white/20 bg-paper-elevation3 opacity-100' : 'border-white/5 opacity-45'
                    }`}
                    mix={on('click', () => {
                      toggle()
                      void handle.update()
                    })}
                  >
                    <span class="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            <svg
              viewBox={`0 0 ${W} ${H}`}
              class="h-[220px] w-full rounded-md bg-paper-elevation2"
              role="img"
              aria-label="盈亏与 All-in EV 多序列走势图"
            >
              <line
                x1={padX}
                y1={zeroY}
                x2={W - padX}
                y2={zeroY}
                stroke="rgba(255,255,255,0.18)"
                stroke-dasharray="4 4"
              />
              <text x="8" y={padY + 4} fill="rgba(255,255,255,0.55)" font-size="10">
                {maxV.toFixed(1)}
              </text>
              <text x="8" y={zeroY + 3} fill="rgba(255,255,255,0.65)" font-size="10">
                0
              </text>
              <text x="8" y={H - padY + 3} fill="rgba(255,255,255,0.55)" font-size="10">
                {minV.toFixed(1)}
              </text>

              {series.length >= 1 ? (
                <>
                  {showNoSd ? (
                    <polyline fill="none" stroke="#f55353" stroke-width="1.8" points={pointsFor('cumNoSdBb')} />
                  ) : null}
                  {showSd ? (
                    <polyline fill="none" stroke="#23b5ef" stroke-width="1.8" points={pointsFor('cumSdBb')} />
                  ) : null}
                  {showEv ? (
                    <polyline fill="none" stroke="#ffa726" stroke-width="2" points={pointsFor('cumEvBb')} />
                  ) : null}
                  {showNet ? (
                    <polyline fill="none" stroke="#5ab966" stroke-width="2.5" points={pointsFor('cumWonBb')} />
                  ) : null}

                  {series.map((p, idx) => (
                    <circle
                      key={p.handId}
                      cx={toX(idx)}
                      cy={toY(p.cumWonBb)}
                      r={selectedPoint?.index === p.index ? '5' : '3.5'}
                      fill={selectedPoint?.index === p.index ? '#82ded1' : '#5ab966'}
                      class="cursor-pointer"
                      mix={on('click', () => {
                        activePointIdx = idx
                        void handle.update()
                      })}
                    />
                  ))}
                </>
              ) : null}
            </svg>

            {selectedPoint ? (
              <div class="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-white/10 bg-paper-elevation2 px-3 py-1.5 text-[11px] tabular-nums">
                <span>
                  第 <strong>#{selectedPoint.index}</strong> 手 · Net{' '}
                  <strong class="text-primary-main">{fmtBb(selectedPoint.cumWonBb)}</strong> · EV{' '}
                  <strong>{fmtBb(selectedPoint.cumEvBb)}</strong> · With SD{' '}
                  <strong>{fmtBb(selectedPoint.cumSdBb)}</strong> · W/O SD{' '}
                  <strong>{fmtBb(selectedPoint.cumNoSdBb)}</strong>
                </span>
                {(() => {
                  const matched = summary.recentHands.find((h) => h.id === selectedPoint.handId)
                  if (matched) {
                    return (
                      <button
                        type="button"
                        class="rw-btn rw-btn-sm rw-btn-outline"
                        mix={on('click', () => onOpenReplay(matched))}
                      >
                        回放该手
                      </button>
                    )
                  }
                  if (onOpenReplayById) {
                    return (
                      <button
                        type="button"
                        class="rw-btn rw-btn-sm rw-btn-outline"
                        mix={on('click', () => onOpenReplayById(selectedPoint.handId))}
                      >
                        回放该手
                      </button>
                    )
                  }
                  return null
                })()}
              </div>
            ) : null}
          </div>

          {/* Position Breakdown */}
          <div
            data-tst="results-breakdown"
            class="rw-surface flex flex-col gap-3 rounded-lg border border-white/10 bg-paper-elevation1 p-4"
          >
            <strong class="text-[14px] font-semibold">Results Breakdown · 按位置</strong>
            <div class="overflow-x-auto">
              <table class="rw-data-table w-full text-[12px]">
                <thead>
                  <tr>
                    <th>位置</th>
                    <th>手牌</th>
                    <th>盈亏 (bb)</th>
                    <th>All-in EV</th>
                    <th>GTO%</th>
                  </tr>
                </thead>
                <tbody>
                  {posStats.map((row) => (
                    <tr key={row.pos} data-tst={`results-breakdown-row-${row.pos}`}>
                      <td class="font-semibold">{row.pos}</td>
                      <td>{row.hands}</td>
                      <td
                        style={{
                          color: row.net < 0 ? 'var(--app-clr-mistake)' : 'var(--app-clr-best_move)',
                        }}
                      >
                        {fmtBb(row.net)}
                      </td>
                      <td>{fmtBb(row.ev)}</td>
                      <td class="text-primary-main">{row.hands ? `${row.gto.toFixed(1)}%` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* 13x13 Starting Hand Win/Loss Heatmap Matrix */}
        <div
          data-tst="results-heatmap"
          class="rw-surface flex flex-col gap-3 rounded-lg border border-white/10 bg-paper-elevation1 p-4"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <strong class="text-[14px] font-semibold">13×13 起手牌盈亏热力图 (Win/Loss Heatmap)</strong>
              {selectedHandClass ? (
                <button
                  type="button"
                  class="rw-btn rw-btn-sm rw-btn-outline"
                  mix={on('click', () => setSelectedHandClass(''))}
                >
                  仅看 {selectedHandClass} ×
                </button>
              ) : null}
            </div>
            <div class="rw-toggle-group">
              {(
                [
                  ['all', '全部'],
                  ['wins', '盈利'],
                  ['losses', '亏损'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={heatmapMode === mode}
                  mix={on('click', () => {
                    heatmapMode = mode
                    void handle.update()
                  })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div class="rw-matrix-13x13 max-w-[780px]" role="group" aria-label="13×13 盈亏热力图">
            {grid.map((hc) => {
              const cell = summary.matrix[hc]
              const val = cell?.winLossBb ?? 0
              const visibleByMode =
                heatmapMode === 'all' ||
                (heatmapMode === 'wins' && cell && val > 0) ||
                (heatmapMode === 'losses' && cell && val < 0)
              const intensity = cell ? Math.min(0.85, 0.22 + Math.min(1, Math.abs(val) / 25) * 0.63) : 0
              const bg = !cell || !visibleByMode
                ? 'var(--palette-paper-elevation3)'
                : val > 0
                  ? `rgba(34, 197, 94, ${intensity.toFixed(2)})`
                  : val < 0
                    ? `rgba(239, 68, 68, ${intensity.toFixed(2)})`
                    : 'rgba(167, 167, 177, 0.22)'
              return (
                <button
                  key={hc}
                  type="button"
                  data-tst={`results-heatmap-cell-${hc}`}
                  aria-pressed={selectedHandClass === hc}
                  title={cell ? `${hc}: ${cell.count}手 · ${fmtBb(val)} bb` : `${hc}: 0手`}
                  class="rw-matrix-cell"
                  style={{ background: bg, opacity: visibleByMode ? 1 : 0.35 }}
                  mix={on('click', () => setSelectedHandClass(selectedHandClass === hc ? '' : hc))}
                >
                  <span>{hc}</span>
                  <small>{cell ? fmtBb(val) : ''}</small>
                </button>
              )
            })}
          </div>
        </div>

        {/* Filtered Hands Summary Table */}
        <div
          data-tst="results-hands-table"
          class="rw-data-table-wrap rounded-lg border border-white/10 bg-paper-elevation1 overflow-x-auto"
        >
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5">
            <strong class="text-[13px] font-semibold">
              {selectedHandClass
                ? `${selectedHandClass} 匹配 ${filteredTableHands.length} 手牌谱`
                : summary.handsCount > summary.recentHands.length
                  ? `最近 ${filteredTableHands.length} 手牌谱（共筛选 ${summary.handsCount} 手）`
                  : `共筛选出 ${filteredTableHands.length} 手牌谱`}
            </strong>
            {resultsTotalPages > 1 ? (
              <div class="flex items-center gap-1.5 text-[12px] tabular-nums">
                <button
                  type="button"
                  class="rw-btn rw-btn-sm rw-btn-outline"
                  disabled={clampedTablePage <= 1}
                  mix={on('click', () => {
                    tablePage = Math.max(1, clampedTablePage - 1)
                    void handle.update()
                  })}
                >
                  ‹
                </button>
                <span class="px-1 text-text-secondary">
                  {clampedTablePage} / {resultsTotalPages}
                </span>
                <button
                  type="button"
                  class="rw-btn rw-btn-sm rw-btn-outline"
                  disabled={clampedTablePage >= resultsTotalPages}
                  mix={on('click', () => {
                    tablePage = Math.min(resultsTotalPages, clampedTablePage + 1)
                    void handle.update()
                  })}
                >
                  ›
                </button>
              </div>
            ) : null}
          </div>
          <table class="rw-data-table w-full text-[12px]">
            <thead>
              <tr>
                <th>NOTE</th>
                <th>RES</th>
                <th>POS</th>
                <th>HAND</th>
                <th>BOARD</th>
                <th>WIN/LOSS</th>
                <th>ALL-IN EV</th>
                <th>动作</th>
              </tr>
            </thead>
            <tbody>
              {drillLoading ? (
                <tr>
                  <td colSpan={8} class="px-4 py-6 text-center text-text-secondary">
                    正在加载 {selectedHandClass} 手牌明细…
                  </td>
                </tr>
              ) : pagedTableHands.length === 0 ? (
                <tr>
                  <td colSpan={8} class="px-4 py-6 text-center text-text-secondary">
                    暂无匹配的手牌明细
                  </td>
                </tr>
              ) : (
                pagedTableHands.map((h) => {
                  const hole = parseCardPairs(h.holeCards)
                  const board = parseCardPairs(h.board)
                  const tc = getTagColorInfo(h.tagColor)
                  return (
                    <tr key={h.id} data-tst={`results-hands-table-row-${h.id}`}>
                      <td>
                        <span class="inline-flex items-center gap-1.5 text-text-secondary">
                          {tc ? (
                            <span class="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: tc.hex }} />
                          ) : null}
                          <span class="max-w-[110px] truncate">{h.note || h.tag || '—'}</span>
                        </span>
                      </td>
                      <td>
                        <span class="inline-flex items-center gap-1">
                          <GradeBadgeIcon grade={toGradeBadgeKind(h.gtoResult)} />
                          <span>{h.gtoScore.toFixed(0)}%</span>
                        </span>
                      </td>
                      <td class="font-semibold">{h.heroPos}</td>
                      <td>
                        <span class="inline-flex gap-1">
                          {hole.map(([rk, st], k) => (
                            <CardMini key={k} rank={rk} suit={st} />
                          ))}
                        </span>
                      </td>
                      <td>
                        {board.length ? (
                          <span class="inline-flex gap-1">
                            {board.map(([rk, st], k) => (
                              <CardMini key={k} rank={rk} suit={st} />
                            ))}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td
                        class={`font-semibold ${h.winLossBb < 0 ? 'text-[var(--app-clr-mistake)]' : 'text-[var(--app-clr-best_move)]'}`}
                      >
                        {fmtBb(h.winLossBb)}
                      </td>
                      <td>{fmtBb(h.allInEvBb)}</td>
                      <td>
                        <button
                          type="button"
                          class="rw-btn rw-btn-sm rw-btn-outline"
                          mix={on('click', () => onOpenReplay(h))}
                        >
                          回放
                        </button>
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

/* ========================================================================== */
/* 3. STATS VIEW (/analyze/v4/hands/stats)                                    */
/* ========================================================================== */

export interface StatsViewProps {
  data: HandStatsData | null
  loading: boolean
  importingDemo: boolean
  embedded?: boolean
  onImportDemo: () => void
}

type StatsBreakdownTab = 'street' | 'preflopAction' | 'position' | 'aggression'

const BREAKDOWN_LABELS: Record<string, string> = {
  preflop: '翻前 Preflop',
  flop: '翻牌 Flop',
  turn: '转牌 Turn',
  river: '河牌 River',
  Raiser: '加注者 Raiser',
  Caller: '跟注者 Caller',
  Blind: '盲注位 Blind',
  None: '未入池 None',
  Walk: 'Walk (大盲保池)',
}

export function StatsView(handle: Handle<StatsViewProps>) {
  let activeTab: StatsBreakdownTab = 'street'

  return () => {
    const { data, loading, importingDemo, embedded, onImportDemo } = handle.props
    const stats: HandStatsData = data ?? {
      handsCount: 0,
      movesCount: 0,
      gtoScorePct: 0,
      avgEvLossPer100HandsBb: 0,
      avgEvLossPotPct: 0,
      evLossPer100MistakesBb: 0,
      freqDiffPct: 0,
      byStreet: [],
      byPreflopAction: [],
      byPosition: [],
      byAggression: [],
    }

    const activeRows: HandStatsBreakdownRow[] =
      activeTab === 'street'
        ? stats.byStreet
        : activeTab === 'preflopAction'
          ? stats.byPreflopAction
          : activeTab === 'position'
            ? stats.byPosition
            : stats.byAggression

    return (
      <div class="flex flex-col gap-4">
        <div class="flex items-center justify-between">
          {embedded ? (
            <h2 class="font-heading text-[16px] font-bold">统计数据 · Analyzed Hands Statistics</h2>
          ) : (
            <h1 class="font-heading text-[18px] font-bold">统计数据 · Analyzed Hands Statistics</h1>
          )}
          {loading ? <span class="text-[12px] text-text-secondary">加载中…</span> : null}
        </div>

        {/* 5 KPI Cards */}
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 tabular-nums">
          <div data-tst="statistics-gto-score" class="rw-kpi-box">
            <div class="rw-kpi-label">GTO 评分%</div>
            <div class="rw-kpi-value text-primary-main">{stats.gtoScorePct.toFixed(1)}%</div>
          </div>
          <div data-tst="statistics-hands-count" class="rw-kpi-box">
            <div class="rw-kpi-label">手牌 / 行动</div>
            <div class="rw-kpi-value">
              {stats.handsCount} / {stats.movesCount}
            </div>
          </div>
          <div class="rw-kpi-box">
            <div class="rw-kpi-label">平均EV损失 (/100手)</div>
            <div class="rw-kpi-value text-[var(--app-clr-mistake)]">
              {stats.avgEvLossPer100HandsBb.toFixed(2)} bb
            </div>
            <div class="text-[11px] text-text-secondary">底池占比 {stats.avgEvLossPotPct.toFixed(2)}%</div>
          </div>
          <div data-tst="statistics-ev-loss-per-100-mistakes" class="rw-kpi-box">
            <div class="rw-kpi-label">EV损失 / 100错误</div>
            <div class="rw-kpi-value">{stats.evLossPer100MistakesBb.toFixed(2)} bb</div>
          </div>
          <div data-tst="statistics-frequency-diff" class="rw-kpi-box">
            <div class="rw-kpi-label">频率差异%</div>
            <div class="rw-kpi-value">{stats.freqDiffPct.toFixed(1)}%</div>
          </div>
        </div>

        {!embedded && stats.handsCount === 0 && !loading ? (
          <div class="rw-surface flex flex-col items-center gap-3 rounded-lg border border-white/10 bg-paper-elevation1 p-8 text-center">
            <div class="text-[15px] font-semibold">暂无手牌统计数据</div>
            <p class="text-[12px] text-text-secondary">导入手牌后即可按街道、翻前动作、位置和激进度分析失误分布。</p>
            <button
              type="button"
              class="rw-btn rw-btn-md rw-btn-primary"
              disabled={importingDemo}
              mix={on('click', () => onImportDemo())}
            >
              {importingDemo ? '正在导入…' : '一键导入示例手牌 (Demo Batch)'}
            </button>
          </div>
        ) : null}

        {/* 4 Breakdown Tabs */}
        <div class="rw-surface flex flex-col gap-3 rounded-lg border border-white/10 bg-paper-elevation1 p-4">
          <div class="rw-toggle-group w-fit" role="tablist" aria-label="统计维度切换">
            {(
              [
                ['street', '街', 'statistics-tab-moves-by-street'],
                ['preflopAction', '翻牌前动作', 'statistics-tab-preflop-actions-table'],
                ['position', '位置', 'statistics-tab-positions-table'],
                ['aggression', '翻前激进度', 'statistics-tab-aggressor-defender-table'],
              ] as const
            ).map(([id, label, tst]) => (
              <button
                key={id}
                type="button"
                role="tab"
                data-tst={tst}
                class="rw-toggle-btn"
                aria-selected={activeTab === id}
                aria-pressed={activeTab === id}
                mix={on('click', () => {
                  activeTab = id
                  void handle.update()
                })}
              >
                {label}
              </button>
            ))}
          </div>

          <div class="overflow-x-auto">
            <table class="rw-data-table w-full text-[12px]">
              <thead>
                <tr>
                  <th>维度类别</th>
                  <th>手牌/行动</th>
                  <th>平均EV损失</th>
                  <th>GTO 评分%</th>
                  <th class="min-w-[160px]">评分分布条</th>
                  <th>完美%</th>
                  <th>好%</th>
                  <th>不准确%</th>
                  <th>错误%</th>
                  <th>巨大错误%</th>
                </tr>
              </thead>
              <tbody>
                {activeRows.length === 0 ? (
                  <tr>
                    <td colSpan={10} class="px-4 py-6 text-center text-text-secondary">
                      暂无分布统计
                    </td>
                  </tr>
                ) : (
                  activeRows.map((row) => (
                    <tr key={row.key}>
                      <td class="font-semibold">{BREAKDOWN_LABELS[row.label] ?? row.label}</td>
                      <td>{row.totalMoves}</td>
                      <td>{row.avgEvLossBb.toFixed(2)} bb</td>
                      <td class="font-semibold text-primary-main">{row.gtoScorePct.toFixed(1)}%</td>
                      <td>
                        <div class="rw-grade-bar" aria-label={`${row.label} 评分分布`}>
                          <span style={{ width: `${row.bestPct}%`, background: 'var(--app-clr-best_move)' }} />
                          <span style={{ width: `${row.correctPct}%`, background: 'var(--app-clr-correct_move)' }} />
                          <span style={{ width: `${row.inaccuracyPct}%`, background: 'var(--app-clr-inaccuracy)' }} />
                          <span style={{ width: `${row.mistakePct}%`, background: 'var(--app-clr-mistake)' }} />
                          <span style={{ width: `${row.blunderPct}%`, background: 'var(--app-clr-blunder)' }} />
                        </div>
                      </td>
                      <td class="text-[var(--app-clr-best_move)]">{row.bestPct.toFixed(1)}%</td>
                      <td class="text-[var(--app-clr-correct_move)]">{row.correctPct.toFixed(1)}%</td>
                      <td class="text-[var(--app-clr-inaccuracy)]">{row.inaccuracyPct.toFixed(1)}%</td>
                      <td class="text-[var(--app-clr-mistake)]">{row.mistakePct.toFixed(1)}%</td>
                      <td class="text-[var(--app-clr-blunder)]">{row.blunderPct.toFixed(1)}%</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    )
  }
}

/* ========================================================================== */
/* 4. UPLOADS VIEW (/analyze/v4/uploads/all)                                  */
/* ========================================================================== */

export interface UploadsViewProps {
  batches: AnalysisBatchRow[]
  quota: QuotaSummary | null
  loading: boolean
  uploading: boolean
  uploadMessage: string
  uploadError: string
  onUploadFiles: (files: FileList | File[], source?: string) => Promise<void>
  onUploadText: (text: string, filename: string, source?: string) => Promise<boolean>
  onDeleteBatch: (batchId: string) => Promise<void>
  onViewBatchHands: (batchId: string) => void
  onImportDemo: () => void
}

export function UploadsView(handle: Handle<UploadsViewProps>) {
  let statusFilter: '全部' | '已分析' | '正在处理' | '错误' = '全部'
  let sourceFilter = '所有'
  let dragActive = false
  let localDropError = ''
  let pasteDialog: HTMLDialogElement | undefined
  let fileInputEl: HTMLInputElement | undefined
  let pasteText = ''
  let pasteFilename = 'pasted-hands.txt'
  let pasteSource = ''

  return () => {
    const {
      batches,
      quota,
      loading,
      uploading,
      uploadMessage,
      uploadError,
      onUploadFiles,
      onUploadText,
      onDeleteBatch,
      onViewBatchHands,
      onImportDemo,
    } = handle.props

    const filteredBatches = batches.filter((b) => {
      if (statusFilter === '已分析' && b.status !== 'completed') return false
      if (statusFilter === '正在处理' && b.status !== 'processing') return false
      if (statusFilter === '错误' && b.status !== 'failed') return false
      if (sourceFilter !== '所有' && b.source !== sourceFilter) return false
      return true
    })

    const used = quota?.usedHands ?? 0
    const limit = quota?.limitHands ?? 100000
    const quotaPct = Math.min(100, (used / Math.max(1, limit)) * 100)

    return (
      <div class="flex flex-col gap-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 class="font-heading text-[18px] font-bold">上传与分析记录 · Hand History Uploads</h1>
            <p class="mt-0.5 text-[12px] text-text-secondary">
              支持 PokerStars / GGPoker / WPT / RiverBench 手牌历史文本文件（.txt / .hh）或直接粘贴导入
            </p>
          </div>
          <div class="flex items-center gap-2">
            <button
              type="button"
              class="rw-btn rw-btn-sm rw-btn-outline"
              disabled={uploading}
              mix={on('click', () => onImportDemo())}
            >
              导入示例手牌 (Demo)
            </button>
            <button
              type="button"
              class="rw-btn rw-btn-sm rw-btn-primary"
              data-tst="uploads-paste-open-btn"
              mix={on('click', () => pasteDialog?.showModal())}
            >
              粘贴手牌历史
            </button>
          </div>
        </div>

        {/* Monthly Quota Meter */}
        <div class="rw-surface flex flex-col gap-2.5 rounded-lg border border-white/10 bg-paper-elevation1 p-4">
          <div class="flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <strong class="font-semibold">本月分析配额 (Monthly Quota)</strong>
            <span class="text-primary-main font-semibold tabular-nums">
              {used.toLocaleString()} / {limit.toLocaleString()} 手牌
            </span>
          </div>
          <div class="h-2 w-full overflow-hidden rounded-full bg-paper-elevation4">
            <div class="h-full bg-primary-main transition-all" style={{ width: `${quotaPct.toFixed(1)}%` }} />
          </div>
          <div class="flex flex-wrap gap-4 text-[11px] text-text-secondary tabular-nums">
            <span>累计分析 {quota?.totalHands ?? 0} 手</span>
            <span>总决策 {quota?.totalMoves ?? 0} 次</span>
            <span>正确 {quota?.correctMoves ?? 0} 次</span>
            <span>失误 {quota?.mistakeMoves ?? 0} 次</span>
          </div>
        </div>

        {/* Drag-and-Drop Upload Dropzone */}
        <div
          data-tst="uploads-dropzone"
          class={`flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed p-7 text-center transition-colors ${
            dragActive
              ? 'border-primary-main bg-primary-main/10'
              : 'border-primary-main/35 bg-paper-elevation2 hover:border-primary-main/60'
          }`}
          mix={[
            on('dragover', (e) => {
              e.preventDefault()
              dragActive = true
              void handle.update()
            }),
            on('dragleave', () => {
              dragActive = false
              void handle.update()
            }),
            on('drop', (e) => {
              e.preventDefault()
              dragActive = false
              if (uploading) {
                void handle.update()
                return
              }
              const files = e.dataTransfer?.files
              if (files && files.length > 0) {
                const validFiles = Array.from(files).filter((f) => {
                  const lower = f.name.toLowerCase()
                  return lower.endsWith('.txt') || lower.endsWith('.hh') || !lower.includes('.')
                })
                if (validFiles.length === 0) {
                  localDropError = '仅支持 .txt 或 .hh 文本牌谱文件（暂不支持 .xml 或二进制文件）。'
                  void handle.update()
                  return
                }
                localDropError = ''
                void handle.update()
                void onUploadFiles(validFiles)
              } else {
                void handle.update()
              }
            }),
          ]}
        >
          <div class="h-9 w-9 text-primary-main">
            <WorkbenchIcon name="upload" />
          </div>
          <div class="text-[14px] font-semibold">拖放手牌历史文本文件到此处 (.txt / .hh)</div>
          <div class="text-[12px] text-text-secondary">
            自动识别 PokerStars、GGPoker、WPT Global 与 RiverBench 文本格式并执行 GTO 分析
          </div>
          <input
            type="file"
            accept=".txt,.hh"
            multiple
            class="hidden"
            aria-label="选择手牌历史文件"
            mix={[
              ref((el) => {
                fileInputEl = el
              }),
              on('change', (e) => {
                const input = e.currentTarget
                if (input.files && input.files.length > 0) {
                  localDropError = ''
                  void onUploadFiles(input.files)
                  input.value = ''
                }
              }),
            ]}
          />
          <div class="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              class="rw-btn rw-btn-md rw-btn-primary"
              disabled={uploading}
              mix={on('click', () => fileInputEl?.click())}
            >
              {uploading ? '上传并解析中…' : '选择文件 (.txt / .hh)'}
            </button>
            <button
              type="button"
              class="rw-btn rw-btn-md rw-btn-outline"
              mix={on('click', () => pasteDialog?.showModal())}
            >
              打开粘贴框
            </button>
          </div>
        </div>

        {uploadMessage ? (
          <div role="status" class="rounded-sm border border-primary-main/40 bg-primary-main/10 px-3.5 py-2 text-[12px] text-primary-main">
            {uploadMessage}
          </div>
        ) : null}
        {uploadError || localDropError ? (
          <div role="alert" class="rounded-sm border border-error-main/50 bg-error-main/10 px-3.5 py-2 text-[12px] text-error-light">
            {uploadError || localDropError}
          </div>
        ) : null}

        {/* Sub-tabs & Source Filter */}
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="rw-toggle-group" role="tablist" aria-label="上传状态筛选">
            {(['全部', '已分析', '正在处理', '错误'] as const).map((t) => (
              <button
                key={t}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={statusFilter === t}
                mix={on('click', () => {
                  statusFilter = t
                  void handle.update()
                })}
              >
                {t}
              </button>
            ))}
          </div>

          <label class="flex items-center gap-2 text-[12px] text-text-secondary">
            <span>平台来源</span>
            <select
              aria-label="上传来源筛选"
              value={sourceFilter}
              class="h-8 rounded-sm border border-white/15 bg-paper-elevation3 px-2.5 text-[12px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
              mix={on('change', (e) => {
                sourceFilter = e.currentTarget.value
                void handle.update()
              })}
            >
              {['所有', 'PokerStars', 'GGPoker', 'WPT', 'RiverBench'].map((s) => (
                <option key={s} value={s} selected={sourceFilter === s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Real SQLite Batch List */}
        <div class="flex flex-col gap-2.5">
          {loading && batches.length === 0 ? (
            <div class="rw-surface p-6 text-center text-[13px] text-text-secondary">加载上传批次中…</div>
          ) : filteredBatches.length === 0 ? (
            <div class="rw-surface p-6 text-center text-[13px] text-text-secondary">
              当前没有匹配的上传批次记录。
            </div>
          ) : (
            filteredBatches.map((b) => (
              <div
                key={b.id}
                data-tst={`upload-batch-row-${b.id}`}
                class="rw-surface flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-paper-elevation1 p-4"
              >
                <div class="flex flex-col gap-1 min-w-0">
                  <div class="flex flex-wrap items-center gap-2">
                    <strong class="truncate text-[14px] font-semibold">{b.filename}</strong>
                    <span class="rounded-sm bg-paper-elevation4 px-2 py-0.5 text-[11px] font-medium">
                      {b.source}
                    </span>
                    <span
                      class={`rounded-sm px-2 py-0.5 text-[11px] font-medium ${
                        b.status === 'completed'
                          ? 'bg-primary-main/15 text-primary-main'
                          : b.status === 'processing'
                            ? 'bg-warning-main/15 text-warning-main'
                            : 'bg-error-main/15 text-error-light'
                      }`}
                    >
                      {b.status === 'completed' ? '已分析' : b.status === 'processing' ? '正在处理' : '错误'}
                    </span>
                  </div>
                  <div class="flex flex-wrap gap-3 text-[12px] text-text-secondary tabular-nums">
                    <span>{formatHandDate(b.createdAt)}</span>
                    <span>共 {b.handCount} 手牌（已评分 {b.gradedCount}）</span>
                    <span>平均 GTO {b.avgGtoScore.toFixed(1)}%</span>
                    <span>Net {b.netWonBb > 0 ? `+${b.netWonBb.toFixed(2)}` : b.netWonBb.toFixed(2)} bb</span>
                  </div>
                </div>

                <div class="flex items-center gap-2">
                  <button
                    type="button"
                    class="rw-btn rw-btn-sm rw-btn-outline"
                    data-tst={`batch-view-hands-${b.id}`}
                    mix={on('click', () => onViewBatchHands(b.id))}
                  >
                    查看手牌
                  </button>
                  <button
                    type="button"
                    class="rw-btn rw-btn-sm rw-btn-secondary hover:text-error-light"
                    data-tst={`batch-delete-${b.id}`}
                    mix={on('click', () => void onDeleteBatch(b.id))}
                  >
                    删除
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Paste Hand History Modal */}
        <dialog
          class="rw-dialog"
          aria-label="粘贴手牌历史导入"
          mix={[
            attrs({ closedby: 'any' } as Record<string, string>),
            ref((el) => {
              pasteDialog = el
            }),
            on('click', (e) => {
              handleDialogBackdropClick(e, () => closeTopLayerDialog(pasteDialog))
            }),
          ]}
        >
          <div class="flex w-[min(640px,94vw)] flex-col gap-3.5 p-5">
            <div class="flex items-center justify-between">
              <h2 class="font-heading text-[17px] font-bold">粘贴手牌历史 (PokerStars / GGPoker / WPT / RiverBench)</h2>
              <button
                type="button"
                class="rw-icon-btn"
                aria-label="关闭粘贴框"
                mix={on('click', () => closeTopLayerDialog(pasteDialog))}
              >
                <WorkbenchIcon name="close" />
              </button>
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="flex flex-col gap-1 text-[12px] text-text-secondary">
                <span>批次文件名</span>
                <input
                  type="text"
                  value={pasteFilename}
                  class="h-8 rounded-sm border border-white/15 bg-paper-elevation3 px-2.5 text-[12px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
                  mix={on('input', (e) => {
                    pasteFilename = e.currentTarget.value
                    void handle.update()
                  })}
                />
              </label>
              <label class="flex flex-col gap-1 text-[12px] text-text-secondary">
                <span>来源平台</span>
                <select
                  value={pasteSource}
                  class="h-8 rounded-sm border border-white/15 bg-paper-elevation3 px-2.5 text-[12px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
                  mix={on('change', (e) => {
                    pasteSource = e.currentTarget.value
                    void handle.update()
                  })}
                >
                  <option value="">自动识别</option>
                  <option value="PokerStars">PokerStars</option>
                  <option value="GGPoker">GGPoker</option>
                  <option value="WPT">WPT</option>
                  <option value="RiverBench">RiverBench</option>
                </select>
              </label>
            </div>
            <textarea
              rows={9}
              placeholder="在此粘贴一手或多手 PokerStars / GGPoker / WPT / RiverBench 手牌历史文本…"
              aria-label="手牌历史文本"
              value={pasteText}
              class="rounded-sm border border-white/15 bg-paper-elevation3 p-3 font-mono text-[12px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
              mix={on('input', (e) => {
                pasteText = e.currentTarget.value
                void handle.update()
              })}
            />
            <div class="flex items-center justify-end gap-2">
              <button
                type="button"
                class="rw-btn rw-btn-md rw-btn-outline"
                mix={on('click', () => closeTopLayerDialog(pasteDialog))}
              >
                取消
              </button>
              <button
                type="button"
                class="rw-btn rw-btn-md rw-btn-primary"
                disabled={uploading || !pasteText.trim()}
                mix={on('click', async () => {
                  const ok = await onUploadText(pasteText, pasteFilename || 'pasted-hands.txt', pasteSource || undefined)
                  if (ok) {
                    pasteText = ''
                    closeTopLayerDialog(pasteDialog)
                    void handle.update()
                  }
                })}
              >
                {uploading ? '正在导入…' : '解析并保存至 SQLite'}
              </button>
            </div>
          </div>
        </dialog>
      </div>
    )
  }
}

/* ========================================================================== */
/* 5. GTO REPORTS VIEW (/analyze/reports*)                                    */
/* ========================================================================== */

export interface ReportsViewProps {
  metrics: GtoReportMetric[]
  loading: boolean
  embedded?: boolean
  streetFilter: 'all' | 'preflop' | 'flop' | 'turn' | 'river'
  diffFilter: 'all' | 'higher' | 'lower'
  valuesMode: 'relative' | 'diff' | 'gto'
  formatFilter: string
  selectedStatKey: string
  onChangeFilter: (next: {
    street?: 'all' | 'preflop' | 'flop' | 'turn' | 'river'
    diff?: 'all' | 'higher' | 'lower'
    values?: 'relative' | 'diff' | 'gto'
    format?: string
    statKey?: string
  }) => void
}

export function ReportsView(handle: Handle<ReportsViewProps>) {
  let focusedPos = ''

  return () => {
    const {
      metrics,
      loading,
      embedded,
      streetFilter,
      diffFilter,
      valuesMode,
      formatFilter,
      selectedStatKey,
      onChangeFilter,
    } = handle.props

    const activeMetric =
      metrics.find((m) => m.statKey === selectedStatKey) ?? metrics[0] ?? null

    const diffColor = (diff: number | null) =>
      diff === null
        ? 'var(--palette-text-secondary)'
        : diff > 0
          ? 'var(--app-clr-mistake)'
          : diff < 0
            ? 'var(--app-clr-best_move)'
            : 'var(--palette-text-secondary)'

    const fmtDiff = (diff: number | null) =>
      diff === null ? '—' : `${diff > 0 ? '+' : ''}${diff.toFixed(1)}%`

    return (
      <div class="flex flex-col gap-4">
        {embedded ? (
          <div class="flex items-center justify-between">
            <h2 class="font-heading text-[16px] font-bold">GTO 报告 · GTO Reports</h2>
            {loading ? <span class="text-[12px] text-text-secondary">更新中…</span> : null}
          </div>
        ) : null}
        {/* Report Filter Toolbar */}
        <div class="rw-surface flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-paper-elevation1 p-3">
          <div class="flex flex-wrap items-center gap-3">
            <div class="flex items-center gap-1.5">
              <span class="text-[11px] text-text-secondary">阶段</span>
              <div class="rw-toggle-group">
                {(
                  [
                    ['all', '全部'],
                    ['preflop', '翻前'],
                    ['flop', '翻牌'],
                    ['turn', '转牌'],
                    ['river', '河牌'],
                  ] as const
                ).map(([st, label]) => (
                  <button
                    key={st}
                    type="button"
                    class="rw-toggle-btn h-7 px-2.5 text-[12px]"
                    aria-pressed={streetFilter === st}
                    mix={on('click', () => onChangeFilter({ street: st }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div class="flex items-center gap-1.5">
              <span class="text-[11px] text-text-secondary">对比 GTO</span>
              <div class="rw-toggle-group">
                {(
                  [
                    ['all', '所有'],
                    ['higher', '更高'],
                    ['lower', '更低'],
                  ] as const
                ).map(([df, label]) => (
                  <button
                    key={df}
                    type="button"
                    class="rw-toggle-btn h-7 px-2.5 text-[12px]"
                    aria-pressed={diffFilter === df}
                    mix={on('click', () => onChangeFilter({ diff: df }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div class="flex items-center gap-1.5">
              <span class="text-[11px] text-text-secondary">数值视图</span>
              <div class="rw-toggle-group">
                {(
                  [
                    ['relative', 'Hero'],
                    ['diff', '差异'],
                    ['gto', 'GTO'],
                  ] as const
                ).map(([vm, label]) => (
                  <button
                    key={vm}
                    type="button"
                    class="rw-toggle-btn h-7 px-2.5 text-[12px]"
                    aria-pressed={valuesMode === vm}
                    mix={on('click', () => onChangeFilter({ values: vm }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <label class="flex items-center gap-1.5 text-[12px] text-text-secondary">
            <span>赛制</span>
            <select
              aria-label="报告格式筛选"
              value={formatFilter}
              class="h-7 rounded-sm border border-white/15 bg-paper-elevation3 px-2 text-[12px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
              mix={on('change', (e) => onChangeFilter({ format: e.currentTarget.value }))}
            >
              <option value="" selected={formatFilter === ''}>
                全部
              </option>
              <option value="Cash" selected={formatFilter === 'Cash'}>
                Cash
              </option>
              <option value="MTT" selected={formatFilter === 'MTT'}>
                MTT
              </option>
              <option value="Hu SnG" selected={formatFilter === 'Hu SnG'}>
                Hu SnG
              </option>
            </select>
          </label>
        </div>

        {/* Left Metric List + Right Detail Chart */}
        <div class="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
          {/* Metric Pills */}
          <div class="rw-surface flex flex-col gap-1.5 rounded-lg border border-white/10 bg-paper-elevation1 p-3">
            <div class="flex items-center justify-between px-1 pb-1">
              <strong class="text-[13px] font-semibold">统计指标目录</strong>
              {loading ? <span class="text-[11px] text-text-secondary">更新中…</span> : null}
            </div>
            {metrics.length > 0 ? (
              <div class="grid grid-cols-[minmax(0,1fr)_54px_54px_62px] items-center gap-1.5 px-3 pb-0.5 text-[11px] text-text-secondary">
                <span>指标</span>
                <span class="text-right">Hero</span>
                <span class="text-right">GTO</span>
                <span class="text-right">差值</span>
              </div>
            ) : null}
            {metrics.length === 0 ? (
              <div class="p-3 text-[12px] text-text-secondary">当前筛选下没有匹配的指标。</div>
            ) : (
              metrics.map((m) => {
                const isActive = activeMetric?.statKey === m.statKey
                const valueColor = m.sampleCount === 0 ? 'var(--palette-text-secondary)' : diffColor(m.diffPct)
                return (
                  <button
                    key={m.statKey}
                    type="button"
                    data-tst={`open-stat-${m.statKey}`}
                    aria-current={isActive ? 'page' : undefined}
                    class={`grid grid-cols-[minmax(0,1fr)_54px_54px_62px] items-center gap-1.5 rounded-md border px-3 py-2 text-left text-[12px] transition-colors ${
                      isActive
                        ? 'border-primary-main/50 bg-primary-main/10 text-text-primary'
                        : 'border-white/5 bg-paper-elevation2 text-text-secondary hover:bg-paper-elevation4 hover:text-text-primary'
                    }`}
                    mix={on('click', () => onChangeFilter({ statKey: m.statKey }))}
                  >
                    <span class="truncate font-semibold">{m.label}</span>
                    <span
                      class={`text-right tabular-nums ${valuesMode === 'relative' ? 'font-semibold' : 'font-medium'}`}
                      style={{ color: valueColor }}
                    >
                      {m.sampleCount > 0 ? `${m.heroPct.toFixed(1)}%` : '—'}
                    </span>
                    <span
                      class={`text-right tabular-nums ${valuesMode === 'gto' ? 'font-semibold text-text-primary' : 'opacity-75'}`}
                    >
                      {m.gtoPct !== null ? `${m.gtoPct.toFixed(1)}%` : '—'}
                    </span>
                    <span
                      data-tst={`stat-diff-${m.statKey}`}
                      class={`text-right tabular-nums ${valuesMode === 'diff' ? 'font-bold' : 'font-semibold'}`}
                      style={{ color: valueColor }}
                    >
                      {m.sampleCount > 0 && m.diffPct !== null ? fmtDiff(m.diffPct) : '—'}
                    </span>
                  </button>
                )
              })
            )}
          </div>

          {/* Selected Metric Chart + By Position + Definition & Pro Tip */}
          {activeMetric ? (
            <div class="rw-surface flex flex-col gap-4 rounded-lg border border-white/10 bg-paper-elevation1 p-5">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div class="flex flex-wrap items-center gap-2">
                    <h2 class="font-heading text-[20px] font-bold">{activeMetric.label}</h2>
                    <span class="rounded-sm bg-paper-elevation4 px-2 py-0.5 text-[11px] text-text-secondary">
                      {activeMetric.street}
                    </span>
                    {activeMetric.benchmarkLabel ? (
                      <span
                        data-tst="reports-benchmark-label"
                        class={`rounded-sm border px-2 py-0.5 text-[11px] ${
                          activeMetric.gtoPct !== null
                            ? 'border-white/10 bg-paper-elevation3 text-text-secondary'
                            : 'border-warning-main/40 bg-warning-main/10 text-warning-main'
                        }`}
                      >
                        {activeMetric.benchmarkLabel}
                      </span>
                    ) : null}
                  </div>
                  <div class="mt-0.5 text-[12px] text-text-secondary tabular-nums">
                    Hero 均值{' '}
                    <strong style={{ color: activeMetric.sampleCount > 0 ? diffColor(activeMetric.diffPct) : 'var(--palette-text-secondary)' }}>
                      {activeMetric.sampleCount > 0 ? `${activeMetric.heroPct.toFixed(1)}%` : '—'}
                    </strong>{' '}
                    · GTO 基准 <strong>{activeMetric.gtoPct !== null ? `${activeMetric.gtoPct.toFixed(1)}%` : '—'}</strong> · 偏差{' '}
                    <strong style={{ color: activeMetric.sampleCount > 0 ? diffColor(activeMetric.diffPct) : 'var(--palette-text-secondary)' }}>
                      {activeMetric.sampleCount > 0 && activeMetric.diffPct !== null ? fmtDiff(activeMetric.diffPct) : '—'}
                    </strong>{' '}
                    （共 {activeMetric.sampleCount} 次机会样本）
                  </div>
                </div>
                <div class="flex items-center gap-3 text-[11px]">
                  <span class="inline-flex items-center gap-1.5">
                    <span class="inline-block h-2.5 w-2.5 rounded-sm bg-primary-main" />
                    <span>Hero %</span>
                  </span>
                  <span class="inline-flex items-center gap-1.5">
                    <span class="inline-block h-2.5 w-2.5 rounded-sm bg-[#3d7cb8]" />
                    <span>GTO %</span>
                  </span>
                </div>
              </div>

              {/* By Position Comparison Bar Chart */}
              <div
                data-tst="reports-position-chart"
                class="grid gap-3 rounded-lg border border-white/10 bg-paper-elevation2 p-4"
                style={{ gridTemplateColumns: `repeat(${Math.max(1, activeMetric.byPosition.length)}, minmax(0, 1fr))` }}
              >
                {activeMetric.byPosition.map((b) => {
                  const gtoVal = b.gtoPct ?? 0
                  const maxBar = Math.max(100, b.heroPct, gtoVal)
                  const heroH = b.sampleCount > 0 ? Math.max(4, Math.round((b.heroPct / maxBar) * 120)) : 2
                  const gtoH = b.gtoPct !== null ? Math.max(4, Math.round((gtoVal / maxBar) * 120)) : 2
                  const isFocused = focusedPos === b.pos
                  return (
                    <button
                      key={b.pos}
                      type="button"
                      class={`flex flex-col items-center justify-end gap-2 rounded-md p-2 transition-colors ${
                        isFocused ? 'bg-paper-elevation4 ring-1 ring-primary-main' : 'hover:bg-paper-elevation3'
                      }`}
                      mix={on('click', () => {
                        focusedPos = focusedPos === b.pos ? '' : b.pos
                        void handle.update()
                      })}
                    >
                      <div class="text-[10px] text-text-secondary tabular-nums">
                        {b.sampleCount > 0 ? `${b.heroPct.toFixed(0)}%` : '—'} / {b.gtoPct !== null ? `${b.gtoPct.toFixed(0)}%` : '—'}
                      </div>
                      <div class="flex h-[126px] items-end gap-1.5">
                        <span
                          class="w-3.5 rounded-t-sm bg-primary-main transition-all"
                          style={{ height: `${heroH}px`, opacity: b.sampleCount > 0 ? 1 : 0.25 }}
                          title={b.sampleCount > 0 ? `Hero ${b.heroPct}%` : '无样本'}
                        />
                        <span
                          class="w-3.5 rounded-t-sm bg-[#3d7cb8] transition-all"
                          style={{ height: `${gtoH}px`, opacity: b.gtoPct !== null ? 1 : 0.2 }}
                          title={b.gtoPct !== null ? `GTO ${b.gtoPct}%` : '无对应赛制基准'}
                        />
                      </div>
                      <span class="text-[12px] font-semibold">{b.pos}</span>
                    </button>
                  )
                })}
              </div>

              {/* Position Comparison Table */}
              <div class="overflow-x-auto">
                <table class="rw-data-table w-full text-[12px]">
                  <thead>
                    <tr>
                      <th>位置</th>
                      <th>机会样本数</th>
                      <th>Hero %</th>
                      <th>GTO %</th>
                      <th>偏离差值</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeMetric.byPosition.map((b) => (
                      <tr
                        key={b.pos}
                        class={focusedPos === b.pos ? 'bg-paper-elevation4' : ''}
                      >
                        <td class="font-semibold">{b.pos}</td>
                        <td>{b.sampleCount}</td>
                        <td
                          class="font-semibold"
                          style={{ color: b.sampleCount > 0 ? diffColor(b.diffPct) : 'var(--palette-text-secondary)' }}
                        >
                          {b.sampleCount > 0 ? `${b.heroPct.toFixed(1)}%` : '—'}
                        </td>
                        <td>{b.gtoPct !== null ? `${b.gtoPct.toFixed(1)}%` : '—'}</td>
                        <td
                          class="font-semibold"
                          style={{ color: b.sampleCount > 0 ? diffColor(b.diffPct) : 'var(--palette-text-secondary)' }}
                        >
                          {b.sampleCount > 0 && b.diffPct !== null ? fmtDiff(b.diffPct) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Definition Box & Pro Tip */}
              <div class="grid gap-3 md:grid-cols-2">
                <div class="rw-surface-2 flex flex-col gap-1.5 p-3.5 text-[12px] leading-relaxed">
                  <strong class="text-text-primary">定义 · Definition</strong>
                  <p class="text-text-secondary">{activeMetric.definition}</p>
                </div>
                <div class="rw-surface-2 flex flex-col gap-1.5 p-3.5 text-[12px] leading-relaxed">
                  <strong class="text-primary-main">专业提示 · Pro Tip</strong>
                  <p class="text-text-secondary">{activeMetric.proTip}</p>
                  {activeMetric.articleTitle ? (
                    <div class="pt-1 text-[11px] text-text-secondary">
                      参考阅读：
                      <a href={activeMetric.articleUrl || '/analyze/guide'} class="text-primary-main hover:underline">
                        {activeMetric.articleTitle}
                      </a>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          ) : (
            <div class="rw-surface p-8 text-center text-[13px] text-text-secondary">
              请选择或调整筛选条件查看 GTO 报告详情。
            </div>
          )}
        </div>
      </div>
    )
  }
}
