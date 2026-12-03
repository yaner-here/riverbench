import { GradeDistributionBar, GradeDistributionLegend } from '../../../../ui/public/poker/grade-distribution.tsx'
import { MetricCard } from '../../../../ui/public/display/metric-card.tsx'
import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { type GradeKind } from '../../../../ui/public/icons.tsx'
import { SEAT_POSITIONS } from '../trainer/settings/options.ts'
import type { PracticeHandItem, PracticeSessionItem } from '../types.ts'
import { practiceCopy } from '../copy.ts'

type PracticeSessionSummaryProps = {
  session: PracticeSessionItem
  hasMoves: boolean
  pct: (n: number) => string
  counts: Record<GradeKind, number>
}

export function PracticeSessionSummary(handle: Handle<PracticeSessionSummaryProps>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const { session, hasMoves, pct, counts } = handle.props

    return (
      <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-4 flex flex-col gap-4">
        <div class="flex flex-wrap gap-3 tabular-nums" data-tst="session-detail-kpis">
          <MetricCard label={text('对局数', 'Hands')} variant="compact" valueClass="text-text-primary">
            {session.handsCount}
          </MetricCard>
          <MetricCard label={text('决策数', 'Decisions')} variant="compact" valueClass="text-text-primary">
            {session.movesCount}
          </MetricCard>
          <MetricCard label={text('错误数', 'Mistakes')} variant="compact" valueClass="text-error-main">
            {session.mistakesCount}
          </MetricCard>
          <MetricCard label={text('GTO 得分%', 'GTO score (%)')} variant="compact" valueClass="text-primary-main">
            {session.gtoScoreAvg.toFixed(1)}%
          </MetricCard>
          <MetricCard label={text('总 EV 损失', 'Total EV loss')} variant="compact" valueClass="text-error-main">
            {session.evLossTotal.toFixed(2)} bb
          </MetricCard>
          <MetricCard label={text('平均 EV 损失', 'Average EV loss')} variant="compact" valueClass="text-text-primary">
            {session.evLossAvg.toFixed(2)} bb
          </MetricCard>
          <MetricCard label={text('频率差异%', 'Frequency difference (%)')} variant="compact" valueClass="text-text-primary">
            {session.freqDiffAvg.toFixed(1)}%
          </MetricCard>
        </div>

        <div class="flex flex-col gap-2.5">
          <div class="flex items-center justify-between text-[12px]">
            <span class="font-semibold text-text-primary">{text('5 级决策评分分布', 'Decision grades')}</span>
            <span class="text-text-secondary tabular-nums">{text(`共 ${session.movesCount} 次决策`, `${session.movesCount} decisions`)}</span>
          </div>
          <GradeDistributionBar label={text('5 级评分进度条', 'Decision grade distribution')}
            class="h-3 rounded-full overflow-hidden flex gap-0.5 bg-paper-elevation4"
            percent={(grade) => pct(counts[grade] ?? 0)} empty={!hasMoves}
            title={(grade) => `${copy.grade(grade)} ${counts[grade] ?? 0}`} />
          <GradeDistributionLegend label={copy.grade}
            renderValue={(grade) => `${counts[grade] ?? 0} (${hasMoves ? pct(counts[grade] ?? 0) : '0.0'}%)`} />
        </div>
      </div>
    )
  }
}

type PracticeSessionFiltersProps = {
  gradeFilter: string
  heroPosFilter: string
  handSearch: string
  starredOnly: boolean
  hasActiveFilter: boolean
  filteredHands: PracticeHandItem[]
  hands: PracticeHandItem[]
  onGradeFilterChange: (e: Dispatched<Event, HTMLSelectElement>) => void
  onHeroPosFilterChange: (e: Dispatched<Event, HTMLSelectElement>) => void
  onHandSearchInput: (e: Dispatched<Event, HTMLInputElement>) => void
  onStarredOnlyClick: () => void
  onGradeFilterClick: () => void
}

export function PracticeSessionFilters(handle: Handle<PracticeSessionFiltersProps>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const {
      gradeFilter,
      heroPosFilter,
      handSearch,
      starredOnly,
      hasActiveFilter,
      filteredHands,
      hands,
      onGradeFilterChange,
      onHeroPosFilterChange,
      onHandSearchInput,
      onStarredOnlyClick,
      onGradeFilterClick,
    } = handle.props

    return (
      <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex flex-wrap items-center gap-2.5">
          <select
            aria-label={text('评分等级筛选', 'Filter by grade')}
            data-tst="session-detail-grade-filter"
            value={gradeFilter}
            class="rounded-md border border-white/15 bg-paper-elevation3 px-2.5 py-1.5 text-[12px] text-text-primary"
            mix={on('change', onGradeFilterChange)}
          >
            <option value="any">{text('评分：全部', 'Grade: All')}</option>
            <option value="best">{text('最佳移动', 'Best move')}</option>
            <option value="correct">{text('正确', 'Correct')}</option>
            <option value="inaccuracy">{text('不准确', 'Inaccuracy')}</option>
            <option value="mistake">{text('错误', 'Mistake')}</option>
            <option value="blunder">{text('巨大错误', 'Blunder')}</option>
          </select>

          <select
            aria-label={text('Hero 位置筛选', 'Filter by hero position')}
            data-tst="session-detail-pos-filter"
            value={heroPosFilter}
            class="rounded-md border border-white/15 bg-paper-elevation3 px-2.5 py-1.5 text-[12px] text-text-primary"
            mix={on('change', onHeroPosFilterChange)}
          >
            <option value="any">{text('位置：全部', 'Position: All')}</option>
            {SEAT_POSITIONS.map((pos) => (
              <option key={pos} value={pos}>
                {pos}
              </option>
            ))}
          </select>

          <input
            type="search"
            aria-label={text('搜索对局底牌', 'Search hole cards')}
            data-tst="session-detail-hand-search"
            placeholder={text('搜索底牌如 AsKd / AK…', 'Search hole cards, e.g. AsKd or AK…')}
            value={handSearch}
            class="rounded-md border border-white/15 bg-paper-elevation3 px-3 py-1.5 text-[12px] text-text-primary min-w-[165px]"
            mix={on('input', onHandSearchInput)}
          />

          <button
            type="button"
            data-tst="session-detail-starred-only"
            class={`rw-filter-pill ${starredOnly ? 'border-[var(--clr-yellow)] text-[var(--clr-yellow)]' : ''}`}
            aria-pressed={starredOnly}
            mix={on('click', onStarredOnlyClick)}
          >
            <span>{starredOnly ? '★' : '☆'}</span>
            <span>{text('仅收藏', 'Starred only')}</span>
          </button>

          {hasActiveFilter ? (
            <button
              type="button"
              data-tst="session-detail-clear-filters"
              class="rw-btn rw-btn-sm rw-btn-outline"
              mix={on('click', onGradeFilterClick)}
            >
              {text('清除筛选', 'Clear filters')}
            </button>
          ) : null}
        </div>

        <span class="text-[12px] text-text-secondary tabular-nums">
          {text(`显示 ${filteredHands.length} / ${hands.length} 局`, `Showing ${filteredHands.length} of ${hands.length} hands`)}
        </span>
      </div>
    )
  }
}
