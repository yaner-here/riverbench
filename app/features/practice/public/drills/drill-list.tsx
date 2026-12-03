import { on, ref } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import {
  parseTrainerDrillConfig,
  readTrainerTableSetup,
  trainerSimulationStyle,
  trainerStartingDepthBb,
} from '../trainer/settings/model.ts'
import type { PracticeDrillItem } from '../types.ts'
import { practiceCopy } from '../copy.ts'

function renderSimulationSetup(configJson: string, text: ReturnType<typeof practiceCopy>['text']) {
  const config = parseTrainerDrillConfig(configJson)
  const setup = readTrainerTableSetup(config)
  return trainerSimulationStyle(setup) ? (
    <div class="text-[11px] text-text-secondary" data-tst="drill-table-setup">
      {text(`${setup.seatCount} 人桌`, `${setup.seatCount}-handed`)} · {trainerStartingDepthBb(config.depth)} BB{setup.stackDistribution === 'mixed' ? text(' · 混合筹码', ' · Mixed stacks') : ''}
    </div>
  ) : null
}

const DRILL_FORMATS = ['any', 'Cash', 'Mtt', 'Spins', 'HuSng', 'Straddle+Ante', 'Custom']

type DrillFiltersProps = {
  scopeTab: 'all' | 'my' | 'public'
  searchText: string
  formatFilter: string
  starredOnly: boolean
  tagsDropdownOpen: boolean
  selectedTags: string[]
  tagsTriggerLabel: string
  availableTags: string[]
  toggleTagSelection: (tag: string) => void
  onScopeTabClick: (id: 'all' | 'my' | 'public') => void
  onSearchTextInput: (e: Dispatched<Event, HTMLInputElement>) => void
  onFormatFilterChange: (e: Dispatched<Event, HTMLSelectElement>) => void
  onStarredOnlyClick: () => void
  setTagsDropdownWrapRef: (el: HTMLDivElement) => void
  onToggleTags: () => void
  onClearTags: () => void
  onCloseTags: () => void
}

export function DrillFilters(handle: Handle<DrillFiltersProps>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const {
      scopeTab,
      searchText,
      formatFilter,
      starredOnly,
      tagsDropdownOpen,
      selectedTags,
      tagsTriggerLabel,
      availableTags,
      toggleTagSelection,
      onScopeTabClick,
      onSearchTextInput,
      onFormatFilterChange,
      onStarredOnlyClick,
      setTagsDropdownWrapRef,
      onToggleTags,
      onClearTags,
      onCloseTags,
    } = handle.props

    return (
      <div class="flex flex-col gap-2 pb-2 border-b border-white/10">
        {/* Scope Tabs */}
        <div class="rw-toggle-group w-full" data-tst="drill_type_opener" role="group" aria-label={text('预设归属', 'Drill source')}>
          {(
            [
              ['all', text('全部预设', 'All drills')],
              ['my', text('我的预设', 'My drills')],
              ['public', text('系统预设', 'Built-in drills')],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              class="rw-toggle-btn flex-1 text-[11px] px-1 whitespace-nowrap"
              aria-pressed={scopeTab === id}
              mix={on('click', () => onScopeTabClick(id))}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Search Input */}
        <input
          type="search"
          aria-label={text('搜索练习预设', 'Search drills')}
          placeholder={text('搜索预设名称或标签…', 'Search drill names or tags…')}
          value={searchText}
          class="w-full min-w-0 rounded-md border border-white/15 bg-paper-elevation3 px-2.5 py-1.5 text-[12px] text-text-primary"
          mix={on('input', onSearchTextInput)}
        />

        {/* Format Dropdown + Starred Toggle */}
        <div class="flex items-center gap-1.5">
          <select
            aria-label={text('赛制格式过滤', 'Filter by format')}
            data-tst="l_gmf_format_opener"
            value={formatFilter}
            class="flex-1 min-w-0 rounded-md border border-white/15 bg-paper-elevation3 px-2 py-1 text-[11px] text-text-primary h-[28px]"
            mix={on('change', onFormatFilterChange)}
          >
            {DRILL_FORMATS.map((format) => (
              <option key={format} value={format}>
                {format === 'any' ? text('全部赛制', 'All formats') : copy.format(format)}
              </option>
            ))}
          </select>

          <button
            type="button"
            data-tst="btn_filter_starred"
            class="rw-filter-pill shrink-0 h-[28px] px-2 text-[11px]"
            aria-pressed={starredOnly}
            style={starredOnly ? { borderColor: 'var(--clr-yellow)', color: 'var(--clr-yellow)' } : undefined}
            mix={on('click', onStarredOnlyClick)}
          >
            <span>{starredOnly ? '★' : '☆'}</span>
            <span>{text('仅收藏', 'Starred only')}</span>
          </button>
        </div>

        {/* Multi-Select Tag Filter Dropdown */}
        <div
          class="relative"
          mix={ref(setTagsDropdownWrapRef)}
        >
          <button
            type="button"
            data-tst="tags_opener"
            aria-label={text('标签筛选', 'Filter by tag')}
            aria-haspopup="listbox"
            aria-expanded={tagsDropdownOpen}
            title={selectedTags.length > 0
              ? text(`已选标签：${selectedTags.join('、')}`, `Selected tags: ${selectedTags.join(', ')}`)
              : text('点击选择多个标签进行筛选', 'Choose one or more tags to filter the list')}
            class="w-full h-[28px] rounded-md border border-white/15 bg-paper-elevation3 px-2.5 text-[11px] flex items-center justify-between gap-2 transition-colors hover:border-primary-main/50"
            style={
              selectedTags.length > 0
                ? { borderColor: 'var(--palette-primary-main)', color: 'var(--palette-primary-main)' }
                : { color: 'var(--palette-text-primary)' }
            }
            mix={on('click', onToggleTags)}
          >
            <span class="truncate">{tagsTriggerLabel}</span>
            <span class="flex items-center gap-1 shrink-0 text-[10px] text-text-secondary">
              {selectedTags.length > 0 ? (
                <span class="rounded-full bg-primary-main/20 px-1.5 py-0.5 text-[10px] font-semibold text-primary-main tabular-nums">
                  {selectedTags.length}
                </span>
              ) : null}
              <span aria-hidden="true">{tagsDropdownOpen ? '▴' : '▾'}</span>
            </span>
          </button>

          {tagsDropdownOpen ? (
            <div
              role="listbox"
              aria-multiselectable="true"
              aria-label={text('选择筛选标签', 'Choose tags')}
              data-tst="tags_dropdown_panel"
              class="absolute left-0 right-0 top-full mt-1 z-30 rounded-lg border border-white/15 bg-paper-elevation2 shadow-xl p-2 flex flex-col gap-1.5"
            >
              <div class="flex items-center justify-between gap-2 pb-1 border-b border-white/10 text-[11px]">
                <span class="text-text-secondary tabular-nums">
                  {text('多选标签 (', 'Select tags (')}{selectedTags.length}/{availableTags.length})
                </span>
                <button
                  type="button"
                  data-tst="btn_clear_tags"
                  disabled={selectedTags.length === 0}
                  class="text-[11px] text-primary-main hover:underline disabled:opacity-40"
                  mix={on('click', onClearTags)}
                >
                  {text('清空', 'Clear')}
                </button>
              </div>

              <div class="max-h-[180px] overflow-y-auto flex flex-col gap-0.5">
                {availableTags.length === 0 ? (
                  <div class="py-3 text-center text-[11px] text-text-secondary">{text('暂无可用标签', 'No tags available')}</div>
                ) : (
                  availableTags.map((t) => {
                    const checked = selectedTags.includes(t)
                    return (
                      <label
                        key={t}
                        class="flex items-center gap-2 rounded px-2 py-1 text-[12px] cursor-pointer hover:bg-paper-elevation3 select-none"
                        style={checked ? { background: 'rgba(130,222,209, 0.08)', color: 'var(--palette-primary-main)' } : undefined}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          class="shrink-0 accent-primary-main"
                          mix={on('change', () => {
                            toggleTagSelection(t)
                          })}
                        />
                        <span class="truncate">{t}</span>
                      </label>
                    )
                  })
                )}
              </div>

              <div class="flex justify-end pt-1 border-t border-white/10">
                <button
                  type="button"
                  data-tst="btn_close_tags_dropdown"
                  class="rw-btn rw-btn-sm rw-btn-outline h-6 px-2.5 text-[11px]"
                  mix={on('click', onCloseTags)}
                >
                  {text('完成', 'Completed')}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    )
  }
}

type DrillListProps = {
  loading: boolean
  filtered: PracticeDrillItem[]
  activeDrillId: string | null
  toggleStar: (d: PracticeDrillItem) => Promise<void>
  openEditModal: (d: PracticeDrillItem) => void
  deleteDrill: (d: PracticeDrillItem) => Promise<void>
  onStartDrill: (d: PracticeDrillItem) => void
}

export function DrillList(handle: Handle<DrillListProps>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const {
      loading,
      filtered,
      activeDrillId,
      toggleStar,
      openEditModal,
      deleteDrill,
      onStartDrill,
    } = handle.props

    return (
      <div class="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2 pr-0.5">
        {loading && filtered.length === 0 ? (
          <div class="rounded-lg border border-dashed border-white/10 p-4 text-center text-[11px] text-text-secondary">
            {text('正在加载练习预设…', 'Loading drills…')}
          </div>
        ) : filtered.length === 0 ? (
          <div class="rounded-lg border border-dashed border-white/10 p-4 text-center text-[11px] text-text-secondary leading-relaxed">
            {text('暂无匹配的练习预设。点击上方「+ 新建预设」创建自定义练习。', 'No drills match these filters. Select “New drill” to create one.')}
          </div>
        ) : (
          filtered.map((d) => (
            <div
              key={d.id}
              data-tst="drill-card"
              class="rw-surface-2 p-2.5 flex flex-col gap-1.5 hover:border-primary-main/40 transition-colors"
              style={activeDrillId === d.id ? { borderColor: 'var(--palette-primary-main)' } : undefined}
            >
              {/* Row 1: Name + Star */}
              <div class="flex items-start justify-between gap-1.5">
                <strong class="text-left text-[12px] font-semibold text-text-primary leading-snug flex-1 min-w-0 break-words">
                  {copy.drillName(d)}
                </strong>
                <button
                  type="button"
                  aria-label={`${d.starred ? text('取消收藏', 'Unstar') : text('收藏', 'Star')} ${copy.drillName(d)}`}
                  class="text-[14px] leading-none shrink-0"
                  style={{ color: d.starred ? 'var(--clr-yellow)' : 'var(--palette-text-secondary)' }}
                  mix={on('click', () => {
                    void toggleStar(d)
                  })}
                >
                  {d.starred ? '★' : '☆'}
                </button>
              </div>

              {/* Row 2: Source Badge, Format, Hands Played & Avg GTO Score */}
              <div class="flex items-center justify-between gap-1.5 text-[10px] text-text-secondary tabular-nums flex-wrap">
                <div class="flex items-center gap-1.5 min-w-0">
                  <span class="rw-badge-new" style={d.isPublic ? undefined : { borderColor: '#23b5ef', color: '#23b5ef' }}>
                    {d.isPublic ? text('预设', 'Built-in') : text('我的', 'Mine')}
                  </span>
                  <span class="truncate">{copy.format(d.format)}</span>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <span title={text('已练手牌', 'Hands practiced')}>{d.handsPlayed} {text('手', d.handsPlayed === 1 ? 'hand' : 'hands')}</span>
                  <span>·</span>
                  <span class="font-semibold text-primary-main" title={text('平均 GTO 得分', 'Average GTO score')}>
                    {d.avgGtoScore ? `${d.avgGtoScore.toFixed(1)}%` : '—'}
                  </span>
                </div>
              </div>

              {renderSimulationSetup(d.configJson, text)}

              {/* Row 3: Tags (compact, capped at 3 visible pills) */}
              {d.tags.length > 0 ? (
                <div class="flex flex-wrap gap-1" title={d.tags.join(', ')}>
                  {d.tags.slice(0, 3).map((t) => (
                    <span
                      key={t}
                      class="rounded bg-paper-elevation4 px-1.5 py-0.5 text-[10px] text-text-secondary border border-white/5"
                    >
                      {t}
                    </span>
                  ))}
                  {d.tags.length > 3 ? (
                    <span class="rounded bg-paper-elevation4 px-1.5 py-0.5 text-[10px] text-text-secondary border border-white/5">
                      +{d.tags.length - 3}
                    </span>
                  ) : null}
                </div>
              ) : null}

              {/* Row 4: Action Buttons */}
              <div class="flex items-center gap-1 flex-wrap pt-0.5">
                <button
                  type="button"
                  data-tst="btn_start_drill"
                  class="rw-btn rw-btn-sm rw-btn-primary px-2 h-6 text-[11px]"
                  mix={on('click', () => onStartDrill(d))}
                >
                  {text('开始练习', 'Start drill')}
                </button>
                <button
                  type="button"
                  data-tst="btn_edit_drill"
                  class="rw-btn rw-btn-sm rw-btn-outline px-2 h-6 text-[11px]"
                  mix={on('click', () => openEditModal(d))}
                >
                  {d.isPublic ? text('克隆', 'Clone') : text('编辑', 'Edit')}
                </button>
                {!d.isPublic ? (
                  <button
                    type="button"
                    data-tst="btn_delete_drill"
                    class="rw-btn rw-btn-sm rw-btn-secondary px-2 h-6 text-[11px] text-error-main"
                    mix={on('click', () => {
                      void deleteDrill(d)
                    })}
                  >
                    {text('删除', 'Delete')}
                  </button>
                ) : null}
              </div>
            </div>
          ))
        )}
      </div>
    )
  }
}
