import { on } from 'remix/component'
import type { Handle } from 'remix/component'

import { grid } from '../../../data/public/poker.js'
import { WorkbenchIcon } from '../../../ui/public/icons.tsx'
import {
  HERO_PREFLOP_OPTIONS,
  TAG_COLORS,
  countActiveFilterBadges,
  type AnalyzeFilterState,
  type FilterPopoverId,
  type SavedFilterRow,
} from './analyze-types.ts'

export interface AnalyzeFilterBarProps {
  filters: AnalyzeFilterState
  openPopover: FilterPopoverId | null
  totalMatched: number
  savedFilters: SavedFilterRow[]
  savedMenuOpen: boolean
  savingFilter: boolean
  onTogglePopover: (id: FilterPopoverId) => void
  onClosePopovers: () => void
  onChangeFilters: (updater: (prev: AnalyzeFilterState) => AnalyzeFilterState, applyNow?: boolean) => void
  onApplyFilters: () => void
  onResetFilters: () => void
  onToggleSavedMenu: () => void
  onSaveFilter: (name: string) => void
  onLoadSavedFilter: (item: SavedFilterRow) => void
  onDeleteSavedFilter: (id: string) => void
}

function toggleItem<T>(arr: readonly T[], value: T): T[] {
  return arr.includes(value) ? arr.filter((x) => x !== value) : [...arr, value]
}

const POPOVER_BUTTONS: ReadonlyArray<{ id: FilterPopoverId; label: string; tst: string }> = [
  { id: 'streets', label: '街道行动', tst: 'hands-filter-streets-and-actions' },
  { id: 'details', label: '手牌细节', tst: 'hands-filter-hands-details' },
  { id: 'stats', label: '统计与结果', tst: 'hands-filter-stats-and-results' },
  { id: 'holeCards', label: '底牌', tst: 'hands-filter-hole-cards' },
  { id: 'gameType', label: '游戏类型', tst: 'hands-filter-game-type' },
  { id: 'other', label: '其他', tst: 'hands-filter-other' },
]

export function AnalyzeFilterBar(handle: Handle<AnalyzeFilterBarProps>) {
  let newFilterName = ''

  return () => {
    const {
      filters,
      openPopover,
      totalMatched,
      savedFilters,
      savedMenuOpen,
      savingFilter,
      onTogglePopover,
      onClosePopovers,
      onChangeFilters,
      onApplyFilters,
      onResetFilters,
      onToggleSavedMenu,
      onSaveFilter,
      onLoadSavedFilter,
      onDeleteSavedFilter,
    } = handle.props

    const counts = countActiveFilterBadges(filters)
    const totalActive =
      Object.values(counts).reduce((a, b) => a + b, 0) + (filters.batchId ? 1 : 0)

    const pillCls = (active: boolean, hasCount: boolean) =>
      `rw-filter-pill inline-flex items-center gap-1.5 rounded-sm border px-3 text-[12px] font-medium transition-colors ${
        active
          ? 'border-primary-main bg-paper-elevation5 text-text-primary'
          : hasCount
            ? 'border-primary-main/60 bg-paper-elevation4 text-primary-main'
            : 'border-white/10 bg-paper-elevation4 text-text-primary hover:bg-paper-elevation5'
      }`

    const chipBtn = (selected: boolean) =>
      `rounded-sm border px-2.5 py-1 text-[12px] font-medium transition-colors ${
        selected
          ? 'border-primary-main bg-primary-main/15 text-primary-main'
          : 'border-white/10 bg-paper-elevation3 text-text-secondary hover:bg-paper-elevation5 hover:text-text-primary'
      }`

    const footerBar = (onResetSection: () => void) => (
      <div class="flex items-center justify-between gap-3 border-t border-white/10 pt-3 text-[12px]">
        <span class="text-text-secondary tabular-nums">已筛选的牌局: {totalMatched}</span>
        <div class="flex items-center gap-2">
          <button
            type="button"
            class="rw-btn rw-btn-sm rw-btn-outline"
            mix={on('click', () => onResetSection())}
          >
            重置本栏
          </button>
          <button
            type="button"
            class="rw-btn rw-btn-sm rw-btn-primary"
            mix={on('click', () => onApplyFilters())}
          >
            应用筛选
          </button>
        </div>
      </div>
    )

    return (
      <div class="relative flex flex-col gap-2" style="position:relative">
        <div class="flex flex-wrap items-center justify-between gap-2">
          {/* Keep exact class="rw-filter-bar" for narrow-screen/contract tests */}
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

            {filters.batchId ? (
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

          {/* Saved Filters Dropdown (GET/POST/DELETE /poker/saved-filters/?scope=analyze) */}
          <div class="relative inline-flex items-center gap-2" style="position:relative">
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
                style="position:absolute;right:0;top:calc(100% + 8px);z-index:50;width:320px;padding:16px;background:var(--palette-paper-elevation4);box-shadow:var(--shadow-9)"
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
                    class="h-8 flex-1 rounded-sm border border-white/15 bg-paper-elevation2 px-2.5 text-[12px] text-text-primary outline-none focus:border-primary-main"
                    mix={on('input', (e) => {
                      newFilterName = e.currentTarget.value
                      void handle.update()
                    })}
                  />
                  <button
                    type="button"
                    class="rw-btn rw-btn-sm rw-btn-primary h-8"
                    disabled={savingFilter || !newFilterName.trim()}
                    mix={on('click', () => {
                      const trimmed = newFilterName.trim()
                      if (!trimmed) return
                      newFilterName = ''
                      onSaveFilter(trimmed)
                    })}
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
        </div>

        {/* 1. Streets & Actions Popover */}
        {openPopover === 'streets' ? (
          <div
            role="dialog"
            aria-label="街道行动筛选"
            class="rw-surface absolute left-0 top-[calc(100%+4px)] z-40 flex w-[min(700px,95vw)] flex-col gap-4 rounded-lg border border-white/10 bg-paper-elevation4 p-4 shadow-elevation-9"
            style="position:absolute;left:0;top:calc(100% + 6px);z-index:40;width:min(700px,95vw);padding:16px;background:var(--palette-paper-elevation4);box-shadow:var(--shadow-9)"
          >
            <div class="flex items-center justify-between">
              <strong class="text-[14px] font-semibold">街道行动 (Streets &amp; Actions)</strong>
              <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => onClosePopovers())}>
                <WorkbenchIcon name="close" />
              </button>
            </div>

            <div class="grid gap-4 md:grid-cols-2">
              <div class="flex flex-col gap-1.5">
                <span class="text-[12px] text-text-secondary">街 (Streets)</span>
                <div class="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['preflop', '翻前'],
                      ['flop', '翻牌'],
                      ['turn', '转牌'],
                      ['river', '河牌'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      class={chipBtn(filters.streets.includes(val))}
                      aria-pressed={filters.streets.includes(val)}
                      mix={on('click', () =>
                        onChangeFilters((prev) => ({ ...prev, streets: toggleItem(prev.streets, val) })),
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div class="flex flex-col gap-1.5">
                <span class="text-[12px] text-text-secondary">Hero 的位置</span>
                <div class="rw-toggle-group">
                  {(
                    [
                      ['all', '任何'],
                      ['OOP', 'OOP'],
                      ['IP', 'IP'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      class="rw-toggle-btn flex-1"
                      aria-pressed={filters.relPos === val}
                      mix={on('click', () => onChangeFilters((prev) => ({ ...prev, relPos: val })))}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div class="flex items-center justify-between rounded-sm border border-white/10 bg-paper-elevation2 px-3 py-2">
              <div>
                <div class="text-[12px] font-semibold">VPIP 开关</div>
                <div class="text-[11px] text-text-secondary">仅保留自愿投入底池 (Voluntarily Put Money In Pot) 的手牌</div>
              </div>
              <label class="inline-flex cursor-pointer items-center gap-2 text-[12px]">
                <input
                  type="checkbox"
                  checked={filters.vpipOnly}
                  mix={on('change', (e) => {
                    const checked = e.currentTarget.checked
                    onChangeFilters((prev) => ({ ...prev, vpipOnly: checked }))
                  })}
                />
                <span>仅 VPIP</span>
              </label>
            </div>

            <div class="flex flex-col gap-1.5">
              <span class="text-[12px] text-text-secondary">底池类型 (Pot Type)</span>
              <div class="flex flex-wrap gap-1.5">
                {(
                  [
                    ['RFI', 'RFI'],
                    ['Limp', '溜入'],
                    ['Iso', 'ISO'],
                    ['Squeeze', '挤压'],
                    ['3-Bet', '3-Bet'],
                    ['4-Bet', '4-Bet'],
                    ['5-Bet', '5-Bet'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    class={chipBtn(filters.potTypes.includes(val))}
                    aria-pressed={filters.potTypes.includes(val)}
                    mix={on('click', () =>
                      onChangeFilters((prev) => ({ ...prev, potTypes: toggleItem(prev.potTypes, val) })),
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div class="flex flex-col gap-1.5">
              <span class="text-[12px] text-text-secondary">Hero 翻前行动</span>
              <div class="flex flex-wrap gap-1.5">
                {HERO_PREFLOP_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    class={chipBtn(filters.heroPreflopActions.includes(opt.key))}
                    aria-pressed={filters.heroPreflopActions.includes(opt.key)}
                    mix={on('click', () =>
                      onChangeFilters((prev) => ({
                        ...prev,
                        heroPreflopActions: toggleItem(prev.heroPreflopActions, opt.key),
                      })),
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {footerBar(() =>
              onChangeFilters((prev) => ({
                ...prev,
                streets: [],
                relPos: 'all',
                vpipOnly: false,
                potTypes: [],
                heroPreflopActions: [],
              })),
            )}
          </div>
        ) : null}

        {/* 2. Hand Details Popover */}
        {openPopover === 'details' ? (
          <div
            role="dialog"
            aria-label="手牌细节筛选"
            class="rw-surface absolute left-0 top-[calc(100%+4px)] z-40 flex w-[min(760px,95vw)] flex-col gap-4 rounded-lg border border-white/10 bg-paper-elevation4 p-4 shadow-elevation-9"
            style="position:absolute;left:0;top:calc(100% + 6px);z-index:40;width:min(760px,95vw);padding:16px;background:var(--palette-paper-elevation4);box-shadow:var(--shadow-9)"
          >
            <div class="flex items-center justify-between">
              <strong class="text-[14px] font-semibold">手牌细节 (Hand Details)</strong>
              <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => onClosePopovers())}>
                <WorkbenchIcon name="close" />
              </button>
            </div>

            <div class="grid gap-4 md:grid-cols-2">
              <div class="flex flex-col gap-2">
                <div class="flex items-center justify-between text-[12px]">
                  <span class="text-text-secondary">起始筹码范围 (Starting Stack bb)</span>
                  <span class="font-semibold text-primary-main tabular-nums">
                    {filters.stackRangeMin} – {filters.stackRangeMax} bb
                  </span>
                </div>
                <div class="flex items-center gap-2">
                  <input
                    type="range"
                    min="0"
                    max="1000"
                    value={String(filters.stackRangeMin)}
                    aria-label="最小起始筹码"
                    class="flex-1 accent-primary-main"
                    mix={on('input', (e) => {
                      const val = Math.min(Number(e.currentTarget.value), filters.stackRangeMax)
                      onChangeFilters((prev) => ({ ...prev, stackRangeMin: val }))
                    })}
                  />
                  <input
                    type="range"
                    min="0"
                    max="1000"
                    value={String(filters.stackRangeMax)}
                    aria-label="最大起始筹码"
                    class="flex-1 accent-primary-main"
                    mix={on('input', (e) => {
                      const val = Math.max(Number(e.currentTarget.value), filters.stackRangeMin)
                      onChangeFilters((prev) => ({ ...prev, stackRangeMax: val }))
                    })}
                  />
                </div>
              </div>

              <div class="flex flex-col gap-1.5">
                <span class="text-[12px] text-text-secondary">翻前激进度 (Preflop Aggression)</span>
                <div class="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['Raiser', '加注者'],
                      ['Caller', '跟注者'],
                      ['Blind', '盲注位'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      class={chipBtn(filters.aggression.includes(val))}
                      aria-pressed={filters.aggression.includes(val)}
                      mix={on('click', () =>
                        onChangeFilters((prev) => ({ ...prev, aggression: toggleItem(prev.aggression, val) })),
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div class="flex flex-col gap-1.5">
              <span class="text-[12px] text-text-secondary">底池类型 (Preflop / Limp / SRP / Iso / 3-Bet / 4-Bet / 5-Bet / Squeeze)</span>
              <div class="flex flex-wrap gap-1.5">
                {(
                  [
                    ['RFI', 'Preflop'],
                    ['Limp', 'Limp'],
                    ['SRP', 'SRP'],
                    ['Iso', 'Iso'],
                    ['3-Bet', '3-Bet'],
                    ['4-Bet', '4-Bet'],
                    ['5-Bet', '5-Bet'],
                    ['Squeeze', 'Squeeze'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    class={chipBtn(filters.potTypes.includes(val))}
                    aria-pressed={filters.potTypes.includes(val)}
                    mix={on('click', () =>
                      onChangeFilters((prev) => ({ ...prev, potTypes: toggleItem(prev.potTypes, val) })),
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div class="grid gap-4 md:grid-cols-2">
              <div class="flex flex-col gap-1.5">
                <span class="text-[12px] text-text-secondary">Hero 位置</span>
                <div class="flex flex-wrap gap-1.5">
                  {['SB', 'BB', 'UTG', 'HJ', 'CO', 'BTN', 'MP', 'LJ'].map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      class={chipBtn(filters.heroPositions.includes(pos))}
                      aria-pressed={filters.heroPositions.includes(pos)}
                      mix={on('click', () =>
                        onChangeFilters((prev) => ({ ...prev, heroPositions: toggleItem(prev.heroPositions, pos) })),
                      )}
                    >
                      {pos}
                    </button>
                  ))}
                </div>
              </div>

              <div class="flex flex-col gap-1.5">
                <span class="text-[12px] text-text-secondary">对手位置 (Villain Positions)</span>
                <div class="flex flex-wrap gap-1.5">
                  {['SB', 'BB', 'UTG', 'HJ', 'CO', 'BTN', 'MP', 'LJ'].map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      class={chipBtn(filters.villainPositions.includes(pos))}
                      aria-pressed={filters.villainPositions.includes(pos)}
                      mix={on('click', () =>
                        onChangeFilters((prev) => ({
                          ...prev,
                          villainPositions: toggleItem(prev.villainPositions, pos),
                        })),
                      )}
                    >
                      {pos}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div class="flex flex-col gap-1.5">
              <span class="text-[12px] text-text-secondary">有效筹码网格 (Effective Stack 1–25+ bb)</span>
              <div class="grid grid-cols-9 gap-1 sm:grid-cols-13">
                {Array.from({ length: 25 }, (_, i) => i + 1).map((bb) => {
                  const selected = filters.effStackBuckets.includes(bb)
                  return (
                    <button
                      key={bb}
                      type="button"
                      class={`rounded-sm border py-1 text-[11px] font-medium tabular-nums transition-colors ${
                        selected
                          ? 'border-primary-main bg-primary-main/20 text-primary-main'
                          : 'border-white/10 bg-paper-elevation3 text-text-secondary hover:bg-paper-elevation5'
                      }`}
                      aria-pressed={selected}
                      mix={on('click', () =>
                        onChangeFilters((prev) => ({
                          ...prev,
                          effStackBuckets: toggleItem(prev.effStackBuckets, bb),
                        })),
                      )}
                    >
                      {bb === 25 ? '25+' : bb}
                    </button>
                  )
                })}
              </div>
            </div>

            {footerBar(() =>
              onChangeFilters((prev) => ({
                ...prev,
                stackRangeMin: 0,
                stackRangeMax: 1000,
                heroPositions: [],
                villainPositions: [],
                effStackBuckets: [],
                aggression: [],
                potTypes: [],
              })),
            )}
          </div>
        ) : null}

        {/* 3. Stats & Results Popover */}
        {openPopover === 'stats' ? (
          <div
            role="dialog"
            aria-label="统计与结果筛选"
            class="rw-surface absolute left-0 top-[calc(100%+4px)] z-40 flex w-[min(740px,95vw)] flex-col gap-4 rounded-lg border border-white/10 bg-paper-elevation4 p-4 shadow-elevation-9"
            style="position:absolute;left:0;top:calc(100% + 6px);z-index:40;width:min(740px,95vw);padding:16px;background:var(--palette-paper-elevation4);box-shadow:var(--shadow-9)"
          >
            <div class="flex items-center justify-between">
              <strong class="text-[14px] font-semibold">统计与结果 (Stats &amp; Results)</strong>
              <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => onClosePopovers())}>
                <WorkbenchIcon name="close" />
              </button>
            </div>

            <div class="grid gap-4 md:grid-cols-2">
              <div class="flex flex-col gap-1.5">
                <span class="text-[12px] text-text-secondary">GTO 结果</span>
                <div class="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['best', '最佳行动'],
                      ['correct', '正确行动'],
                      ['inaccuracy', '存疑超低频行动'],
                      ['mistake', '错误行动'],
                      ['blunder', '巨大错误'],
                      ['unsolved', '未解算'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      class={chipBtn(filters.gtoResults.includes(val))}
                      aria-pressed={filters.gtoResults.includes(val)}
                      mix={on('click', () =>
                        onChangeFilters((prev) => ({ ...prev, gtoResults: toggleItem(prev.gtoResults, val) })),
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div class="flex flex-col gap-1.5">
                <span class="text-[12px] text-text-secondary">状况 (Status)</span>
                <div class="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['solved', '完全解算'],
                      ['unsupported_depth', '不支持筹码深度'],
                      ['unsolved', '未解算'],
                      ['no_gto', '无GTO解'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      class={chipBtn(filters.statuses.includes(val))}
                      aria-pressed={filters.statuses.includes(val)}
                      mix={on('click', () =>
                        onChangeFilters((prev) => ({ ...prev, statuses: toggleItem(prev.statuses, val) })),
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div class="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
              {(
                [
                  ['EV损失 (bb)', 'evLossMin', 'evLossMax', '0', '148'],
                  ['EV损失%', 'evLossPctMin', 'evLossPctMax', '0', '100'],
                  ['Workbench分数%', 'gtoScoreMin', 'gtoScoreMax', '0', '100'],
                  ['频率差值%', 'freqDiffMin', 'freqDiffMax', '0', '100'],
                  ['盈亏 (bb)', 'winLossMin', 'winLossMax', '-100', '100'],
                  ['底池大小 (bb)', 'potMin', 'potMax', '0', '200'],
                ] as const
              ).map(([title, minKey, maxKey, phMin, phMax]) => (
                <div key={title} class="flex flex-col gap-1 rounded-sm border border-white/10 bg-paper-elevation2 p-2.5">
                  <span class="text-[11px] font-medium text-text-secondary">{title}</span>
                  <div class="flex items-center gap-1.5">
                    <input
                      type="number"
                      step="any"
                      placeholder={phMin}
                      aria-label={`${title} 最小值`}
                      value={filters[minKey]}
                      class="h-7 w-full rounded-sm border border-white/10 bg-paper-elevation3 px-2 text-[12px] tabular-nums outline-none focus:border-primary-main"
                      mix={on('input', (e) => {
                        const v = e.currentTarget.value
                        onChangeFilters((prev) => ({ ...prev, [minKey]: v }))
                      })}
                    />
                    <span class="text-text-secondary">–</span>
                    <input
                      type="number"
                      step="any"
                      placeholder={phMax}
                      aria-label={`${title} 最大值`}
                      value={filters[maxKey]}
                      class="h-7 w-full rounded-sm border border-white/10 bg-paper-elevation3 px-2 text-[12px] tabular-nums outline-none focus:border-primary-main"
                      mix={on('input', (e) => {
                        const v = e.currentTarget.value
                        onChangeFilters((prev) => ({ ...prev, [maxKey]: v }))
                      })}
                    />
                  </div>
                </div>
              ))}
            </div>

            <label class="flex cursor-pointer items-center justify-between rounded-sm border border-white/10 bg-paper-elevation2 px-3 py-2 text-[12px]">
              <span>仅完全解算的牌局 (Only Completely Solved)</span>
              <input
                type="checkbox"
                checked={filters.onlySolved}
                mix={on('change', (e) => {
                  const checked = e.currentTarget.checked
                  onChangeFilters((prev) => ({ ...prev, onlySolved: checked }))
                })}
              />
            </label>

            {footerBar(() =>
              onChangeFilters((prev) => ({
                ...prev,
                gtoResults: [],
                statuses: [],
                onlySolved: false,
                evLossMin: '',
                evLossMax: '',
                evLossPctMin: '',
                evLossPctMax: '',
                gtoScoreMin: '',
                gtoScoreMax: '',
                freqDiffMin: '',
                freqDiffMax: '',
                winLossMin: '',
                winLossMax: '',
                potMin: '',
                potMax: '',
              })),
            )}
          </div>
        ) : null}

        {/* 4. Hole Cards 13x13 Matrix Popover */}
        {openPopover === 'holeCards' ? (
          <div
            role="dialog"
            aria-label="底牌筛选矩阵"
            class="rw-surface absolute left-0 top-[calc(100%+4px)] z-40 flex w-[min(560px,95vw)] flex-col gap-3 rounded-lg border border-white/10 bg-paper-elevation4 p-4 shadow-elevation-9"
            style="position:absolute;left:0;top:calc(100% + 6px);z-index:40;width:min(560px,95vw);padding:16px;background:var(--palette-paper-elevation4);box-shadow:var(--shadow-9)"
          >
            <div class="flex items-center justify-between">
              <strong class="text-[14px] font-semibold">底牌 13×13 矩阵 ({filters.handClasses.length} 已选)</strong>
              <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => onClosePopovers())}>
                <WorkbenchIcon name="close" />
              </button>
            </div>

            <div class="flex flex-wrap gap-1.5">
              <button
                type="button"
                class="rw-btn rw-btn-sm rw-btn-outline"
                mix={on('click', () =>
                  onChangeFilters((prev) => ({ ...prev, handClasses: grid.filter((h) => h.length === 2) })),
                )}
              >
                口袋对 (Pairs)
              </button>
              <button
                type="button"
                class="rw-btn rw-btn-sm rw-btn-outline"
                mix={on('click', () =>
                  onChangeFilters((prev) => ({ ...prev, handClasses: grid.filter((h) => h.endsWith('s')) })),
                )}
              >
                同花 (Suited)
              </button>
              <button
                type="button"
                class="rw-btn rw-btn-sm rw-btn-outline"
                mix={on('click', () =>
                  onChangeFilters((prev) => ({
                    ...prev,
                    handClasses: grid.filter((h) => ['A', 'K', 'Q', 'J', 'T'].includes(h[0]!) && ['A', 'K', 'Q', 'J', 'T'].includes(h[1]!)),
                  })),
                )}
              >
                Broadway
              </button>
              <button
                type="button"
                class="rw-btn rw-btn-sm rw-btn-outline"
                mix={on('click', () => onChangeFilters((prev) => ({ ...prev, handClasses: [] })))}
              >
                清空
              </button>
            </div>

            <div class="rw-matrix-13x13" role="group" aria-label="底牌起手牌多选矩阵">
              {grid.map((hc) => {
                const selected = filters.handClasses.includes(hc)
                const isPair = hc.length === 2
                const isSuited = hc.endsWith('s')
                return (
                  <button
                    key={hc}
                    type="button"
                    aria-pressed={selected}
                    data-tst={`filter-hole-card-${hc}`}
                    class={`rw-matrix-cell flex items-center justify-center text-center ${
                      selected
                        ? 'border-primary-main bg-primary-main/25 text-primary-main'
                        : isPair
                          ? 'bg-paper-elevation6'
                          : isSuited
                            ? 'bg-paper-elevation4'
                            : 'bg-paper-elevation2 text-text-secondary'
                    }`}
                    mix={on('click', () =>
                      onChangeFilters((prev) => ({ ...prev, handClasses: toggleItem(prev.handClasses, hc) })),
                    )}
                  >
                    <span>{hc}</span>
                  </button>
                )
              })}
            </div>

            {footerBar(() => onChangeFilters((prev) => ({ ...prev, handClasses: [] })))}
          </div>
        ) : null}

        {/* 5. Game Type Popover */}
        {openPopover === 'gameType' ? (
          <div
            role="dialog"
            aria-label="游戏类型筛选"
            class="rw-surface absolute left-0 top-[calc(100%+4px)] z-40 flex w-[min(560px,95vw)] flex-col gap-4 rounded-lg border border-white/10 bg-paper-elevation4 p-4 shadow-elevation-9"
            style="position:absolute;left:0;top:calc(100% + 6px);z-index:40;width:min(560px,95vw);padding:16px;background:var(--palette-paper-elevation4);box-shadow:var(--shadow-9)"
          >
            <div class="flex items-center justify-between">
              <strong class="text-[14px] font-semibold">游戏类型 (Game Type)</strong>
              <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => onClosePopovers())}>
                <WorkbenchIcon name="close" />
              </button>
            </div>

            <div class="flex flex-col gap-1.5">
              <span class="text-[12px] text-text-secondary">扑克平台 (Site)</span>
              <div class="flex flex-wrap gap-1.5">
                {['PokerStars', 'GGPoker', 'WPT', 'RiverBench'].map((site) => (
                  <button
                    key={site}
                    type="button"
                    class={chipBtn(filters.sites.includes(site))}
                    aria-pressed={filters.sites.includes(site)}
                    mix={on('click', () =>
                      onChangeFilters((prev) => ({ ...prev, sites: toggleItem(prev.sites, site) })),
                    )}
                  >
                    {site}
                  </button>
                ))}
              </div>
            </div>

            <div class="flex flex-col gap-1.5">
              <span class="text-[12px] text-text-secondary">玩家人数 (Players)</span>
              <div class="flex flex-wrap gap-1.5">
                {(
                  [
                    [2, '单挑'],
                    [6, '6Max'],
                    [8, '8Max'],
                    [9, '9Max'],
                  ] as const
                ).map(([cnt, label]) => (
                  <button
                    key={cnt}
                    type="button"
                    class={chipBtn(filters.playersCounts.includes(cnt))}
                    aria-pressed={filters.playersCounts.includes(cnt)}
                    mix={on('click', () =>
                      onChangeFilters((prev) => ({
                        ...prev,
                        playersCounts: toggleItem(prev.playersCounts, cnt),
                      })),
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div class="flex flex-col gap-1.5">
              <span class="text-[12px] text-text-secondary">格式 (Format)</span>
              <div class="flex flex-wrap gap-1.5">
                {['Cash', 'Hu SnG', 'MTT', 'Spin & Go'].map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    class={chipBtn(filters.formats.includes(fmt))}
                    aria-pressed={filters.formats.includes(fmt)}
                    mix={on('click', () =>
                      onChangeFilters((prev) => ({ ...prev, formats: toggleItem(prev.formats, fmt) })),
                    )}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>

            {footerBar(() =>
              onChangeFilters((prev) => ({ ...prev, sites: [], playersCounts: [], formats: [] })),
            )}
          </div>
        ) : null}

        {/* 6. Other Popover */}
        {openPopover === 'other' ? (
          <div
            role="dialog"
            aria-label="其他条件筛选"
            class="rw-surface absolute left-0 top-[calc(100%+4px)] z-40 flex w-[min(560px,95vw)] flex-col gap-4 rounded-lg border border-white/10 bg-paper-elevation4 p-4 shadow-elevation-9"
            style="position:absolute;left:0;top:calc(100% + 6px);z-index:40;width:min(560px,95vw);padding:16px;background:var(--palette-paper-elevation4);box-shadow:var(--shadow-9)"
          >
            <div class="flex items-center justify-between">
              <strong class="text-[14px] font-semibold">其他筛选 (Other Filters)</strong>
              <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => onClosePopovers())}>
                <WorkbenchIcon name="close" />
              </button>
            </div>

            <div class="grid gap-3 sm:grid-cols-2">
              <label class="flex flex-col gap-1 text-[12px] text-text-secondary">
                <span>Hero 昵称 (Nickname)</span>
                <input
                  type="text"
                  placeholder="输入玩家昵称…"
                  value={filters.nickname}
                  class="h-8 rounded-sm border border-white/15 bg-paper-elevation2 px-2.5 text-[12px] text-text-primary outline-none focus:border-primary-main"
                  mix={on('input', (e) => {
                    const v = e.currentTarget.value
                    onChangeFilters((prev) => ({ ...prev, nickname: v }))
                  })}
                />
              </label>

              <label class="flex flex-col gap-1 text-[12px] text-text-secondary">
                <span>笔记 / 牌面 / 底牌搜索</span>
                <input
                  type="search"
                  placeholder="搜索笔记、标签、AsKd…"
                  value={filters.search}
                  class="h-8 rounded-sm border border-white/15 bg-paper-elevation2 px-2.5 text-[12px] text-text-primary outline-none focus:border-primary-main"
                  mix={on('input', (e) => {
                    const v = e.currentTarget.value
                    onChangeFilters((prev) => ({ ...prev, search: v }))
                  })}
                />
              </label>
            </div>

            <div class="flex flex-col gap-1.5">
              <span class="text-[12px] text-text-secondary">12 种标签颜色 (Tag Colors)</span>
              <div class="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                {TAG_COLORS.map((tc) => {
                  const selected = filters.tagColors.includes(tc.id)
                  return (
                    <button
                      key={tc.id}
                      type="button"
                      aria-pressed={selected}
                      class={`flex items-center gap-2 rounded-sm border px-2.5 py-1.5 text-[12px] transition-colors ${
                        selected
                          ? 'border-primary-main bg-primary-main/15 text-text-primary'
                          : 'border-white/10 bg-paper-elevation2 text-text-secondary hover:bg-paper-elevation5'
                      }`}
                      mix={on('click', () =>
                        onChangeFilters((prev) => ({ ...prev, tagColors: toggleItem(prev.tagColors, tc.id) })),
                      )}
                    >
                      <span
                        class="inline-block h-3 w-3 shrink-0 rounded-full"
                        style={{ backgroundColor: tc.hex }}
                      />
                      <span>{tc.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {footerBar(() =>
              onChangeFilters((prev) => ({ ...prev, nickname: '', tagColors: [], search: '' })),
            )}
          </div>
        ) : null}
      </div>
    )
  }
}
