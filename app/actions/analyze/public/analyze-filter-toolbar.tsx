import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { WorkbenchIcon } from '../../../ui/public/icons.tsx'
import { type AnalyzeFilterState, type FilterPopoverId } from './analyze-types.ts'
import type { SavedFilterRecord } from '../../../data/public/hand-history-types.ts'

const POPOVER_BUTTONS: ReadonlyArray<{ id: FilterPopoverId; label: string; tst: string }> = [
  { id: 'streets', label: '街道行动', tst: 'hands-filter-streets-and-actions' },
  { id: 'details', label: '手牌细节', tst: 'hands-filter-hands-details' },
  { id: 'stats', label: '统计与结果', tst: 'hands-filter-stats-and-results' },
  { id: 'holeCards', label: '底牌', tst: 'hands-filter-hole-cards' },
  { id: 'gameType', label: '游戏类型', tst: 'hands-filter-game-type' },
  { id: 'other', label: '其他', tst: 'hands-filter-other' },
]

type AnalyzeFilterToolbarProps = {
  counts: Record<FilterPopoverId, number>
  openPopover: FilterPopoverId | null
  pillCls: (active: boolean, hasCount: boolean) => string
  onTogglePopover: (id: FilterPopoverId) => void
  effectiveForBadges: AnalyzeFilterState
  onChangeFilters: (updater: (prev: AnalyzeFilterState) => AnalyzeFilterState, applyNow?: boolean) => void
  totalActive: number
  onResetFilters: () => void
}

export function AnalyzeFilterToolbar(handle: Handle<AnalyzeFilterToolbarProps>) {
  return () => {
    const {
      counts,
      openPopover,
      pillCls,
      onTogglePopover,
      effectiveForBadges,
      onChangeFilters,
      totalActive,
      onResetFilters,
    } = handle.props

    return (
      <div class="rw-filter-bar" role="toolbar" aria-label="手牌筛选栏">
        <span class="inline-flex items-center gap-1 text-[12px] text-text-secondary pr-1">
          <span class="inline-flex h-4 w-4">
            <WorkbenchIcon name="filter" />
          </span>
          <span>筛选</span>
        </span>

        {POPOVER_BUTTONS.map((btn) => {
          const count = counts[btn.id]
          const isOpen = openPopover === btn.id
          return (
            <button
              key={btn.id}
              type="button"
              class={pillCls(isOpen, count > 0)}
              data-tst={btn.tst}
              aria-expanded={isOpen}
              mix={on('click', () => onTogglePopover(btn.id))}
            >
              <span>{btn.label}</span>
              {count > 0 ? (
                <span class="rounded-full bg-primary-main/20 px-1.5 py-0.5 text-[10px] font-semibold text-primary-main tabular-nums">
                  {count}
                </span>
              ) : null}
              <span class="inline-flex h-3.5 w-3.5 opacity-80">
                <WorkbenchIcon name="chevronDown" />
              </span>
            </button>
          )
        })}

        {effectiveForBadges.batchId ? (
          <span class="inline-flex items-center gap-1.5 rounded-sm border border-primary-main/40 bg-primary-main/10 px-2.5 py-1 text-[11px] text-primary-main">
            <span>批次过滤中</span>
            <button
              type="button"
              aria-label="清除批次筛选"
              class="hover:text-text-primary"
              mix={on('click', () => {
                onChangeFilters((prev) => ({ ...prev, batchId: '' }), true)
              })}
            >
              ×
            </button>
          </span>
        ) : null}

        {totalActive > 0 ? (
          <button
            type="button"
            class="rw-btn rw-btn-sm rw-btn-outline text-[11px]"
            mix={on('click', () => onResetFilters())}
          >
            重置全部 ({totalActive})
          </button>
        ) : null}
      </div>
    )
  }
}

type SavedFilterMenuProps = {
  savedMenuOpen: boolean
  onToggleSavedMenu: () => void
  savedFilters: SavedFilterRecord[]
  newFilterName: string
  savingFilter: boolean
  onLoadSavedFilter: (item: SavedFilterRecord) => void
  onDeleteSavedFilter: (id: string) => void
  onNewFilterNameInput: (e: Dispatched<Event, HTMLInputElement>) => void
  onNewFilterNameClick: () => void
}

export function SavedFilterMenu(handle: Handle<SavedFilterMenuProps>) {
  return () => {
    const {
      savedMenuOpen,
      onToggleSavedMenu,
      savedFilters,
      newFilterName,
      savingFilter,
      onLoadSavedFilter,
      onDeleteSavedFilter,
      onNewFilterNameInput,
      onNewFilterNameClick,
    } = handle.props

    return (
      <div class="relative inline-flex items-center gap-2">
        <button
          type="button"
          class="rw-filter-pill"
          data-tst="analyze-saved-filters-btn"
          aria-expanded={savedMenuOpen}
          mix={on('click', () => onToggleSavedMenu())}
        >
          <span class="inline-flex h-3.5 w-3.5">
            <WorkbenchIcon name="star" />
          </span>
          <span>已保存筛选 ({savedFilters.length})</span>
          <span class="inline-flex h-3.5 w-3.5">
            <WorkbenchIcon name="chevronDown" />
          </span>
        </button>

        {savedMenuOpen ? (
          <div
            role="dialog"
            aria-label="已保存筛选管理"
            class="rw-surface absolute right-0 top-[calc(100%+8px)] z-50 flex w-[320px] flex-col gap-3 rounded-lg border border-white/10 bg-paper-elevation4 p-4 shadow-elevation-9"
          >
            <div class="flex items-center justify-between">
              <strong class="text-[13px] font-semibold">已保存的 Analyze 筛选</strong>
              <button
                type="button"
                class="rw-icon-btn"
                aria-label="关闭已保存筛选"
                mix={on('click', () => onToggleSavedMenu())}
              >
                <WorkbenchIcon name="close" />
              </button>
            </div>

            <div class="flex gap-1.5">
              <input
                type="text"
                placeholder="输入筛选名称…"
                aria-label="新筛选名称"
                value={newFilterName}
                class="h-8 flex-1 rounded-sm border border-white/15 bg-paper-elevation2 px-2.5 text-[12px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
                mix={on('input', onNewFilterNameInput)}
              />
              <button
                type="button"
                class="rw-btn rw-btn-sm rw-btn-primary h-8"
                disabled={savingFilter || !newFilterName.trim()}
                mix={on('click', onNewFilterNameClick)}
              >
                保存当前
              </button>
            </div>

            {savedFilters.length === 0 ? (
              <p class="py-2 text-center text-[12px] text-text-secondary">暂无已保存筛选条件</p>
            ) : (
              <ul class="flex max-h-56 flex-col gap-1.5 overflow-y-auto">
                {savedFilters.map((sf) => (
                  <li
                    key={sf.id}
                    class="flex items-center justify-between gap-2 rounded-sm border border-white/10 bg-paper-elevation2 px-2.5 py-1.5 text-[12px]"
                  >
                    <button
                      type="button"
                      class="flex-1 truncate text-left font-medium text-text-primary hover:text-primary-main"
                      mix={on('click', () => onLoadSavedFilter(sf))}
                    >
                      {sf.name}
                    </button>
                    <button
                      type="button"
                      class="rounded-sm px-1.5 py-0.5 text-[11px] text-text-secondary hover:bg-white/10 hover:text-error-main"
                      aria-label={`删除筛选 ${sf.name}`}
                      mix={on('click', () => onDeleteSavedFilter(sf.id))}
                    >
                      删除
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </div>
    )
  }
}
