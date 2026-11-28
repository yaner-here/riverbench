import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { GradeBadgeIcon, type GradeKind } from '../../../ui/public/icons.tsx'
import { GRADE_META, SEAT_POSITIONS, type PracticeHandItem, type PracticeSessionItem } from './practice-types.ts'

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
    const { session, hasMoves, pct, counts, GRADE_TEXT_CLASSES } = handle.props

    return (
      <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-4 flex flex-col gap-4">
        <div class="flex flex-wrap gap-3 tabular-nums" data-tst="session-detail-kpis">
          <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
            <div class="text-[11px] text-text-secondary">对局数</div>
            <div class="font-heading text-[20px] font-bold text-text-primary mt-0.5">{session.handsCount}</div>
          </div>
          <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
            <div class="text-[11px] text-text-secondary">Turn 决策数</div>
            <div class="font-heading text-[20px] font-bold text-text-primary mt-0.5">{session.movesCount}</div>
          </div>
          <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
            <div class="text-[11px] text-text-secondary">错误数</div>
            <div class="font-heading text-[20px] font-bold text-error-main mt-0.5">{session.mistakesCount}</div>
          </div>
          <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
            <div class="text-[11px] text-text-secondary">GTO 得分%</div>
            <div class="font-heading text-[20px] font-bold text-primary-main mt-0.5">
              {session.gtoScoreAvg.toFixed(1)}%
            </div>
          </div>
          <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
            <div class="text-[11px] text-text-secondary">总 EV 损失</div>
            <div class="font-heading text-[20px] font-bold text-error-main mt-0.5">
              {session.evLossTotal.toFixed(2)} bb
            </div>
          </div>
          <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
            <div class="text-[11px] text-text-secondary">平均 EV 损失</div>
            <div class="font-heading text-[20px] font-bold text-text-primary mt-0.5">
              {session.evLossAvg.toFixed(2)} bb
            </div>
          </div>
          <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
            <div class="text-[11px] text-text-secondary">频率差异%</div>
            <div class="font-heading text-[20px] font-bold text-text-primary mt-0.5">
              {session.freqDiffAvg.toFixed(1)}%
            </div>
          </div>
        </div>

        <div class="flex flex-col gap-2.5">
          <div class="flex items-center justify-between text-[12px]">
            <span class="font-semibold text-text-primary">5 级决策评分分布</span>
            <span class="text-text-secondary tabular-nums">共 {session.movesCount} 次决策</span>
          </div>
          <div
            class="rw-grade-bar h-3 rounded-full overflow-hidden flex gap-0.5 bg-paper-elevation4"
            aria-label="5 级评分进度条"
          >
            {hasMoves ? (
              <>
                <span
                  style={{ width: `${pct(counts.best ?? 0)}%`, background: 'var(--app-clr-best_move)' }}
                  title={`最佳移动 ${counts.best ?? 0}`}
                />
                <span
                  style={{ width: `${pct(counts.correct ?? 0)}%`, background: 'var(--app-clr-correct_move)' }}
                  title={`正确 ${counts.correct ?? 0}`}
                />
                <span
                  style={{ width: `${pct(counts.inaccuracy ?? 0)}%`, background: 'var(--app-clr-inaccuracy)' }}
                  title={`不准确 ${counts.inaccuracy ?? 0}`}
                />
                <span
                  style={{ width: `${pct(counts.mistake ?? 0)}%`, background: 'var(--app-clr-mistake)' }}
                  title={`错误 ${counts.mistake ?? 0}`}
                />
                <span
                  style={{ width: `${pct(counts.blunder ?? 0)}%`, background: 'var(--app-clr-blunder)' }}
                  title={`巨大错误 ${counts.blunder ?? 0}`}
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
                  <span>{GRADE_META[g].label}</span>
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
            aria-label="评分等级筛选"
            data-tst="session-detail-grade-filter"
            value={gradeFilter}
            class="rounded-md border border-white/15 bg-paper-elevation3 px-2.5 py-1.5 text-[12px] text-text-primary"
            mix={on('change', onGradeFilterChange)}
          >
            <option value="any">评分: 全部</option>
            <option value="best">最佳移动</option>
            <option value="correct">正确</option>
            <option value="inaccuracy">不准确</option>
            <option value="mistake">错误</option>
            <option value="blunder">巨大错误</option>
          </select>

          <select
            aria-label="Hero 位置筛选"
            data-tst="session-detail-pos-filter"
            value={heroPosFilter}
            class="rounded-md border border-white/15 bg-paper-elevation3 px-2.5 py-1.5 text-[12px] text-text-primary"
            mix={on('change', onHeroPosFilterChange)}
          >
            <option value="any">位置: 全部</option>
            {SEAT_POSITIONS.map((pos) => (
              <option key={pos} value={pos}>
                {pos}
              </option>
            ))}
          </select>

          <input
            type="search"
            aria-label="搜索对局底牌"
            data-tst="session-detail-hand-search"
            placeholder="搜索底牌如 AsKd / AK…"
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
            <span>仅收藏</span>
          </button>

          {hasActiveFilter ? (
            <button
              type="button"
              data-tst="session-detail-clear-filters"
              class="rw-btn rw-btn-sm rw-btn-outline"
              mix={on('click', onGradeFilterClick)}
            >
              清除筛选
            </button>
          ) : null}
        </div>

        <span class="text-[12px] text-text-secondary tabular-nums">
          显示 {filteredHands.length} / {hands.length} 局
        </span>
      </div>
    )
  }
}
