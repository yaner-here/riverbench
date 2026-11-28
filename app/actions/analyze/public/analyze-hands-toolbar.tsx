import { on, ref } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { WorkbenchIcon } from '../../../ui/public/icons.tsx'
import type { HandColumnDef } from './hand-columns.ts'
import type { HandHistoryRecord } from '../../../data/public/hand-history-types.ts'

type HandsTableToolbarProps = {
  total: number
  avgEvLoss: string
  netBb: string
  colMenuOpen: boolean
  activeCols: HandColumnDef[]
  columns: HandColumnDef[]
  visibleColumnKeys: string[]
  onToggleColumn: (key: string) => void
  onMoveColumnStep: (key: string, delta: -1 | 1) => void
  onResetColumns: () => void
  density: 'compact' | 'normal'
  onToggleDensity: () => void
  onBatchBrowserCfr?: () => void
  cfrBatchStatus?: string
  rows: HandHistoryRecord[]
  onExportCsv?: () => void
  triggerCsvExport: (rows: HandHistoryRecord[]) => void
  page: number
  onPageChange: (nextPage: number) => void
  totalPages: number
  setColumnButtonRef: (el: HTMLButtonElement) => void
  onToggleColumnMenu: () => void
  setColumnMenuRef: (el: HTMLDivElement) => void
  onDraggingColKeyDragstart: (col: HandColumnDef) => void
  onDraggingColKeyDrop: (col: HandColumnDef, e: Dispatched<DragEvent, HTMLDivElement>) => void
  onCloseColumnMenu: () => void
}

export function HandsTableToolbar(handle: Handle<HandsTableToolbarProps>) {
  return () => {
    const {
      total,
      avgEvLoss,
      netBb,
      colMenuOpen,
      activeCols,
      columns,
      visibleColumnKeys,
      onToggleColumn,
      onMoveColumnStep,
      onResetColumns,
      density,
      onToggleDensity,
      onBatchBrowserCfr,
      cfrBatchStatus,
      rows,
      onExportCsv,
      triggerCsvExport,
      page,
      onPageChange,
      totalPages,
      setColumnButtonRef,
      onToggleColumnMenu,
      setColumnMenuRef,
      onDraggingColKeyDragstart,
      onDraggingColKeyDrop,
      onCloseColumnMenu,
    } = handle.props

    return (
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
                ref(setColumnButtonRef),
                on('click', onToggleColumnMenu),
              ]}
            >
              列 ({activeCols.length}/{columns.length})
            </button>

            {colMenuOpen ? (
              <div
                role="dialog"
                aria-label="自定义表格列"
                class="rw-surface absolute right-0 top-[calc(100%+6px)] z-[45] flex w-[320px] flex-col gap-2.5 rounded-lg border border-white/10 bg-paper-elevation4 p-3.5 shadow-elevation-9"
                mix={ref(setColumnMenuRef)}
              >
                <div class="flex items-center justify-between">
                  <strong class="text-[13px] font-semibold">自定义列 (拖拽或点击调整)</strong>
                  <button
                    type="button"
                    class="rw-icon-btn"
                    aria-label="关闭列设置"
                    mix={on('click', onCloseColumnMenu)}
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
                          on('dragstart', () => onDraggingColKeyDragstart(col)),
                          on('dragover', (e) => {
                            e.preventDefault()
                          }),
                          on('drop', (e) => onDraggingColKeyDrop(col, e)),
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
                    mix={on('click', onCloseColumnMenu)}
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
    )
  }
}
