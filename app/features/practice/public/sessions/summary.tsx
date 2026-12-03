import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { GradeBadgeIcon, type GradeKind } from '../../../../ui/public/icons.tsx'
import { GRADE_META } from '../hands/grades.ts'
import { SEAT_POSITIONS } from '../trainer/settings/options.ts'
import type { PracticeHandItem, PracticeSessionItem } from '../types.ts'
import { practiceCopy } from '../copy.ts'

const GRADE_ORDER = ['best', 'correct', 'inaccuracy', 'mistake', 'blunder'] as const

type PracticeSessionSummaryProps = {
  session: PracticeSessionItem
  hasMoves: boolean
  pct: (n: number) => string
  counts: Record<GradeKind, number>
  GRADE_TEXT_CLASSES: Record<GradeKind, string>
}

export function PracticeSessionSummary(handle: Handle<PracticeSessionSummaryProps>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const { session, hasMoves, pct, counts, GRADE_TEXT_CLASSES } = handle.props

    return (
      <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-4 flex flex-col gap-4">
        <div class="flex flex-wrap gap-3 tabular-nums" data-tst="session-detail-kpis">
          <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
            <div class="text-[11px] text-text-secondary">{text('对局数', 'Hands')}</div>
            <div class="font-heading text-[20px] font-bold text-text-primary mt-0.5">{session.handsCount}</div>
          </div>
          <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
            <div class="text-[11px] text-text-secondary">{text('决策数', 'Decisions')}</div>
            <div class="font-heading text-[20px] font-bold text-text-primary mt-0.5">{session.movesCount}</div>
          </div>
          <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
            <div class="text-[11px] text-text-secondary">{text('错误数', 'Mistakes')}</div>
            <div class="font-heading text-[20px] font-bold text-error-main mt-0.5">{session.mistakesCount}</div>
          </div>
          <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
            <div class="text-[11px] text-text-secondary">{text('GTO 得分%', 'GTO score (%)')}</div>
            <div class="font-heading text-[20px] font-bold text-primary-main mt-0.5">
              {session.gtoScoreAvg.toFixed(1)}%
            </div>
          </div>
          <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
            <div class="text-[11px] text-text-secondary">{text('总 EV 损失', 'Total EV loss')}</div>
            <div class="font-heading text-[20px] font-bold text-error-main mt-0.5">
              {session.evLossTotal.toFixed(2)} bb
            </div>
          </div>
          <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
            <div class="text-[11px] text-text-secondary">{text('平均 EV 损失', 'Average EV loss')}</div>
            <div class="font-heading text-[20px] font-bold text-text-primary mt-0.5">
              {session.evLossAvg.toFixed(2)} bb
            </div>
          </div>
          <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
            <div class="text-[11px] text-text-secondary">{text('频率差异%', 'Frequency difference (%)')}</div>
            <div class="font-heading text-[20px] font-bold text-text-primary mt-0.5">
              {session.freqDiffAvg.toFixed(1)}%
            </div>
          </div>
        </div>

        <div class="flex flex-col gap-2.5">
          <div class="flex items-center justify-between text-[12px]">
            <span class="font-semibold text-text-primary">{text('5 级决策评分分布', 'Decision grades')}</span>
            <span class="text-text-secondary tabular-nums">{text(`共 ${session.movesCount} 次决策`, `${session.movesCount} decisions`)}</span>
          </div>
          <div
            class="rw-grade-bar h-3 rounded-full overflow-hidden flex gap-0.5 bg-paper-elevation4"
            aria-label={text('5 级评分进度条', 'Decision grade distribution')}
          >
            {hasMoves ? (
              <>
                <span
                  style={{ width: `${pct(counts.best ?? 0)}%`, background: 'var(--app-clr-best_move)' }}
                  title={`${copy.grade('best')} ${counts.best ?? 0}`}
                />
                <span
                  style={{ width: `${pct(counts.correct ?? 0)}%`, background: 'var(--app-clr-correct_move)' }}
                  title={`${copy.grade('correct')} ${counts.correct ?? 0}`}
                />
                <span
                  style={{ width: `${pct(counts.inaccuracy ?? 0)}%`, background: 'var(--app-clr-inaccuracy)' }}
                  title={`${copy.grade('inaccuracy')} ${counts.inaccuracy ?? 0}`}
                />
                <span
                  style={{ width: `${pct(counts.mistake ?? 0)}%`, background: 'var(--app-clr-mistake)' }}
                  title={`${copy.grade('mistake')} ${counts.mistake ?? 0}`}
                />
                <span
                  style={{ width: `${pct(counts.blunder ?? 0)}%`, background: 'var(--app-clr-blunder)' }}
                  title={`${copy.grade('blunder')} ${counts.blunder ?? 0}`}
                />
              </>
            ) : (
              <span class="w-full bg-white/[0.06]" />
            )}
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-5 gap-2 tabular-nums">
            {GRADE_ORDER.map((g) => (
              <div key={g} class="rw-surface-2 rounded-lg p-2.5 flex items-center justify-between gap-2 text-[12px]">
                <span class="inline-flex items-center gap-1.5">
                  <GradeBadgeIcon grade={g} />
                  <span>{copy.grade(g)}</span>
                </span>
                <strong class={GRADE_TEXT_CLASSES[g]}>
                  {counts[g] ?? 0} ({hasMoves ? pct(counts[g] ?? 0) : '0.0'}%)
                </strong>
              </div>
            ))}
          </div>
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
