import { GradeDistributionBar } from '../../../ui/public/poker/grade-distribution.tsx'
import { MetricCard } from '../../../ui/public/display/metric-card.tsx'
import type { AnalyzeTelemetry, FeedArticle, PracticeTelemetry, ShortcutTile } from './page.tsx'
import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { type TranslationKey } from '../../../ui/public/i18n/i18n.ts'
import { WorkbenchIcon, GradeBadgeIcon } from '../../../ui/public/icons.tsx'
import { routeHref } from '../../../ui/public/navigation/routes.ts'
import type { dashboardCopy } from './copy.ts'

type DashboardShortcutsProps = {
  tr: (key: TranslationKey) => string
  copy: ReturnType<typeof dashboardCopy>
  openEditModal: () => void
  selectedTiles: ShortcutTile[]
}

export function DashboardShortcuts(handle: Handle<DashboardShortcutsProps>) {
  return () => {
    const { tr, copy, openEditModal, selectedTiles } = handle.props

    return (
      <div class="rw-surface flex flex-col gap-3 p-4">
        <div class="flex items-center justify-between">
          <h1 class="font-heading text-[18px] font-semibold text-text-primary">{tr('dash.title')}</h1>
          <button
            type="button"
            class="rw-icon-btn"
            data-tst="edit-dashboard-btn"
            aria-label={copy.editLinks}
            title={tr('dash.editModalTitle')}
            mix={on('click', openEditModal)}
          >
            <WorkbenchIcon name="edit" class="h-5 w-5" />
          </button>
        </div>
        <div class="rw-shortcuts-grid">
          {selectedTiles.map((tile) => (
            <a
              key={tile.id}
              data-tst={tile.id}
              class="rw-shortcut-card"
              href={routeHref(tile.page, tile.sub)}
            >
              <div class="rw-shortcut-icon">
                <WorkbenchIcon name={tile.icon} class="h-5 w-5" />
              </div>
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5">
                  <span class="truncate text-[14px] font-semibold text-text-primary">{tile.title}</span>
                  {tile.badge ? <span class="rw-badge-new">{tile.badge}</span> : null}
                </div>
                <div class="truncate text-[12px] text-text-secondary">{tile.subTitle}</div>
              </div>
            </a>
          ))}
        </div>
      </div>
    )
  }
}

type DashboardProgressProps = {
  tr: (key: TranslationKey) => string
  copy: ReturnType<typeof dashboardCopy>
  practiceStats: PracticeTelemetry
  pTotalMoves: number
  pPct: (v: number) => number
  analyzeStats: AnalyzeTelemetry
  aTotalBars: number
}

export function DashboardProgress(handle: Handle<DashboardProgressProps>) {
  return () => {
    const { tr, copy, practiceStats, pTotalMoves, pPct, analyzeStats, aTotalBars } = handle.props

    return (
      <div class="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        <a href={routeHref('practice', 'stats')} class="rw-surface rw-stat-card transition hover:border-white/20">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2">
              <span class="text-[15px] font-semibold text-text-primary">{tr('dash.practiceStats')}</span>
              {practiceStats.hydrated ? (
                <span class="rounded-full bg-primary-main/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary-main">
                  {copy.live}
                </span>
              ) : null}
            </div>
            <span class="text-[12px] text-text-secondary">{tr('dash.viewAll')}</span>
          </div>
          <div class="rw-kpi-row tabular-nums">
            <MetricCard label={tr('dash.hands')} valueTestId="dash-practice-hands">
              {practiceStats.handsCount}
            </MetricCard>
            <MetricCard label={tr('dash.actions')}>
              {practiceStats.movesCount}
            </MetricCard>
            <MetricCard label={tr('dash.mistakes')}>
              {practiceStats.mistakesCount}
            </MetricCard>
            <MetricCard label={tr('dash.gtoScore')} valueClass="text-primary-main">
              {practiceStats.gtoScoreAvg}%
            </MetricCard>
          </div>
          <GradeDistributionBar label={copy.practiceGrades}
            percent={(grade) => pPct(practiceStats.gradingCounts[grade])} empty={pTotalMoves === 0} />
          <div class="flex flex-wrap justify-between gap-2 text-[11px] text-text-secondary tabular-nums">
            <span class="inline-flex items-center gap-1">
              <GradeBadgeIcon grade="best" /> {copy.grades.best} {practiceStats.gradingCounts.best}
            </span>
            <span>{copy.grades.correct} {practiceStats.gradingCounts.correct}</span>
            <span>{copy.grades.inaccuracy} {practiceStats.gradingCounts.inaccuracy}</span>
            <span>{copy.grades.mistake} {practiceStats.gradingCounts.mistake}</span>
            <span class="text-[var(--app-clr-blunder)]">{copy.grades.blunder} {practiceStats.gradingCounts.blunder}</span>
          </div>
        </a>

        <a href={routeHref('analyze', 'reports')} class="rw-surface rw-stat-card transition hover:border-white/20">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2">
              <span class="text-[15px] font-semibold text-text-primary">{tr('dash.analyzeStats')}</span>
              {analyzeStats.hydrated ? (
                <span class="rounded-full bg-primary-main/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary-main">
                  {copy.live}
                </span>
              ) : null}
            </div>
            <span class="text-[12px] text-text-secondary">{tr('dash.viewAll')}</span>
          </div>
          <div class="rw-kpi-row rw-kpi-row-3 tabular-nums">
            <MetricCard label={tr('dash.hands')} valueTestId="dash-analyze-hands">
              {analyzeStats.handsCount}
            </MetricCard>
            <MetricCard label={tr('dash.gtoScore')} valueClass="text-primary-main">
              {analyzeStats.gtoScorePct}%
            </MetricCard>
            <MetricCard label={tr('dash.evLoss')} valueClass="text-[var(--app-clr-mistake)]">
              {analyzeStats.evLossBb} bb
            </MetricCard>
          </div>
          <GradeDistributionBar label={copy.analyzeGrades}
            percent={(grade) => analyzeStats.gradeBars[grade]} empty={aTotalBars === 0} />
          <div class="flex justify-between text-[11px] text-text-secondary tabular-nums">
            <span>{copy.lossPer100Hands} {analyzeStats.avgEvLossPer100HandsBb} bb</span>
            <span>{copy.frequencyDifference} {analyzeStats.freqDiffPct}%</span>
          </div>
        </a>
      </div>
    )
  }
}

type DashboardUpdatesProps = {
  copy: ReturnType<typeof dashboardCopy>
  feedFilter: '所有' | '指南' | '公告' | '文章'
  totalPages: number
  page: number
  slice: FeedArticle[]
  onFeedFilterClick: (tab: '所有' | '指南' | '公告' | '文章') => void
  onFeedPageClick: (p: number) => void
}

export function DashboardUpdates(handle: Handle<DashboardUpdatesProps>) {
  return () => {
    const { copy, feedFilter, totalPages, page, slice, onFeedFilterClick, onFeedPageClick } = handle.props

    return (
      <div class="rw-surface flex flex-col gap-3.5 p-4">
        <div class="flex flex-wrap items-center justify-between gap-2.5">
          <div class="flex gap-1">
            {(['所有', '指南', '公告', '文章'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={feedFilter === tab}
                mix={on('click', () => onFeedFilterClick(tab))}
              >
                {copy.filter[tab]}
              </button>
            ))}
          </div>
          <div class="flex items-center gap-1 text-[12px]">
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
              <button
                key={p}
                type="button"
                class="rw-toggle-btn h-[26px] min-w-[26px] px-2"
                aria-pressed={page === p}
                mix={on('click', () => onFeedPageClick(p))}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-col gap-2.5">
          {slice.map((item) => (
            <a
              key={item.title}
              href={item.href}
              class="rw-feed-card"
            >
              <img src={item.img} alt={item.title} class="rw-feed-thumb" />
              <div class="flex min-w-0 flex-col justify-between gap-1.5">
                <div>
                  <div class="text-[14px] leading-snug font-semibold text-text-primary">{item.title}</div>
                  <p class="mt-1 text-[12px] leading-relaxed text-text-secondary">{item.excerpt}</p>
                </div>
                <div class="flex items-center gap-2.5 text-[11px] text-text-secondary">
                  <span class="rounded-xs bg-paper-elevation5 px-2 py-0.5 text-text-primary">{copy.filter[item.kind]}</span>
                  <span>{item.date}</span>
                </div>
              </div>
            </a>
          ))}
        </div>
      </div>
    )
  }
}

export function DashboardResources(handle: Handle<{ copy: ReturnType<typeof dashboardCopy> }>) {
  return () => {
    const { copy } = handle.props
    return (
      <aside class="rw-dash-aside flex min-w-0 flex-col gap-4" aria-label={copy.resources}>

        <div class="rw-surface flex flex-col gap-2 p-4">
          <div class="text-[11px] font-semibold text-info-main">{copy.glossary}</div>
          <div class="text-[14px] font-semibold text-text-primary">{copy.overbet}</div>
          <p class="text-[12px] text-text-secondary">
            {copy.overbetDefinition}
          </p>
        </div>
      </aside>
    )
  }
}
