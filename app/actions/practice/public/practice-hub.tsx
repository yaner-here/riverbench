import { on } from 'remix/component'
import type { Handle } from 'remix/component'

import { t, type TranslationKey } from '../../../ui/public/i18n.ts'
import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { GradeBadgeIcon, WorkbenchIcon, type IconName } from '../../../ui/public/icons.tsx'
import { apiGetPracticeTotals } from './practice-api.ts'
import { GRADE_META, type PracticeStatsOverview, type PracticeSub } from './practice-types.ts'

const HUB_CARDS: ReadonlyArray<{
  sub: Exclude<PracticeSub, 'play'>
  tst: string
  title: TranslationKey
  subtitle: TranslationKey
  description: { zh: string; en: string }
  icon: IconName
}> = [
  {
    sub: 'trainer',
    tst: 'practice_dashboard_link_PracticeTrainer',
    title: 'mega.practice.trainer',
    subtitle: 'mega.practice.trainerSub',
    description: {
      zh: '同时在一到四张牌桌训练，并管理自己的练习预设。',
      en: 'Practice at up to four tables and manage your drills.',
    },
    icon: 'trainer',
  },
  {
    sub: 'range-builder',
    tst: 'practice_dashboard_link_PracticeRangeBuilder',
    title: 'mega.practice.range',
    subtitle: 'mega.practice.rangeSub',
    description: {
      zh: '为 169 类起手牌设置行动频率，再逐格与 GTO 策略对照。',
      en: 'Assign action frequencies to 169 hand classes and compare each cell with GTO.',
    },
    icon: 'range',
  },
  {
    sub: 'sessions',
    tst: 'practice_dashboard_link_PracticeSessions',
    title: 'mega.practice.sessions',
    subtitle: 'mega.practice.sessionsSub',
    description: {
      zh: '查看每次练习的结果，打开其中的手牌和具体决策复盘。',
      en: 'Review your practice sessions, then open individual hands and decisions.',
    },
    icon: 'sessions',
  },
  {
    sub: 'stats',
    tst: 'practice_dashboard_link_PracticeStats',
    title: 'mega.practice.stats',
    subtitle: 'mega.practice.statsSub',
    description: {
      zh: '按翻前底池类型比较得分与 EV 损失。',
      en: 'Compare scores and EV loss by preflop pot type.',
    },
    icon: 'stats',
  },
]

const HUB_COPY = {
  zh: {
    label: '练习中心',
    back: '返回首页',
    source: '浏览器 CFR 与预计算 GTO 策略库',
    introduction: '选择训练方式，或打开训练记录复盘。',
    performance: '整体练习表现',
    loading: '同步中…',
    error: '加载练习数据失败',
    totalEvLoss: '总 EV 损失',
    averageFrequencyDifference: '平均频率差异',
    decisionGrades: '决策评分分布',
    grades: { best: '最佳', correct: '正确', inaccuracy: '不准确', mistake: '错误', blunder: '严重错误' },
  },
  en: {
    label: 'Practice hub',
    back: 'Back to Home',
    source: 'Browser CFR and precomputed GTO strategies',
    introduction: 'Choose a way to practice or review your training history.',
    performance: 'Overall Practice Performance',
    loading: 'Syncing…',
    error: 'Could not load practice data',
    totalEvLoss: 'Total EV Loss',
    averageFrequencyDifference: 'Average Frequency Difference',
    decisionGrades: 'Decision grade distribution',
    grades: { best: 'Best', correct: 'Correct', inaccuracy: 'Inaccuracy', mistake: 'Mistake', blunder: 'Blunder' },
  },
}

export function PracticeHubView(handle: Handle<{ onNavigate?: (sub: PracticeSub) => void }>) {
  let totals: PracticeStatsOverview | null = null
  let loading = true
  let failed = false

  const loadTotals = async () => {
    if (handle.signal.aborted) return
    try {
      const res = await apiGetPracticeTotals('any')
      if (handle.signal.aborted) return
      totals = res
      failed = false
    } catch {
      if (handle.signal.aborted) return
      failed = true
    } finally {
      loading = false
      void handle.update()
    }
  }

  handle.queueTask(() => {
    void loadTotals()
    if (typeof window !== 'undefined') {
      window.addEventListener(
        'rwb:practice-updated',
        () => {
          void loadTotals()
        },
        { signal: handle.signal },
      )
    }
  })

  return () => {
    const locale = getUiLocale(handle)
    const language = locale === 'zh' ? 'zh' : 'en'
    const copy = HUB_COPY[language]
    const tr = (key: TranslationKey) => t(key, locale)
    const counts = totals?.gradingCounts ?? { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 }
    const totalMoves = Math.max(1, totals?.movesCount ?? 0)
    const pctOf = (n: number) => ((n / totalMoves) * 100).toFixed(1)

    return (
      <section id="practice" data-view="practice" class="rw-study-container mx-auto max-w-[1220px] px-5 py-6 flex flex-col gap-6" aria-label={copy.label}>
        {/* Top Back Link */}
        <div class="flex items-center justify-between gap-3">
          <a
            href="/"
            class="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-paper-elevation2 px-3 py-1.5 text-[12px] font-medium text-text-secondary hover:text-text-primary hover:border-white/20 transition-colors"
          >
            <span>←</span>
            <span>{copy.back}</span>
          </a>
          <span class="text-[12px] text-text-secondary">
            {copy.source}
          </span>
        </div>

        <header class="flex flex-col gap-2 border-b border-white/10 pb-4">
          <h1 class="font-heading text-[28px] font-bold text-text-primary">{tr('page.practice')}</h1>
          <p class="text-[14px] text-text-secondary">{copy.introduction}</p>
        </header>

        {/* 4 Unified Hub Entry Cards */}
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {HUB_CARDS.map((card) => (
            <a
              key={card.sub}
              data-tst={card.tst}
              href={`/practice/${card.sub}`}
              class="rw-surface group rounded-xl border border-white/10 bg-paper-elevation1 p-4 flex items-center justify-between gap-3 hover:border-primary-main/40 hover:bg-paper-elevation2 transition-all"
              mix={on('click', (e) => {
                if (handle.props.onNavigate) {
                  e.preventDefault()
                  handle.props.onNavigate(card.sub)
                }
              })}
            >
              <div class="flex items-start gap-3 min-w-0">
                <div class="rw-shortcut-icon w-10 h-10 rounded-lg bg-paper-elevation4 border border-white/10 flex items-center justify-center text-primary-main shrink-0">
                  <WorkbenchIcon name={card.icon} />
                </div>
                <div class="min-w-0 flex flex-col gap-1">
                  <h2 class="font-heading text-[15px] font-semibold text-text-primary group-hover:text-primary-main transition-colors">
                    {tr(card.title)}
                  </h2>
                  <div class="text-[12px] font-medium text-primary-main/90">{tr(card.subtitle)}</div>
                  <p class="text-[12px] text-text-secondary leading-snug line-clamp-2">{card.description[language]}</p>
                </div>
              </div>
              <span class="w-4 h-4 text-text-secondary group-hover:text-primary-main shrink-0">
                <WorkbenchIcon name="chevronRight" />
              </span>
            </a>
          ))}
        </div>

        {/* Bottom Live KPI Performance Bar */}
        <div class="rw-surface rw-stat-card rounded-xl border border-white/10 bg-paper-elevation1 p-5 flex flex-col gap-4" data-tst="practice-hub-performance">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <div class="flex items-center gap-2">
              <h2 class="font-heading text-[16px] font-semibold text-text-primary">{copy.performance}</h2>
              {loading ? <span class="text-[11px] text-text-secondary">{copy.loading}</span> : null}
              {failed ? <span class="text-[11px] text-error-main">{copy.error}</span> : null}
            </div>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 tabular-nums">
            <div class="rw-kpi-box rounded-lg bg-paper-elevation2 p-3 border border-white/5">
              <div class="rw-kpi-label text-[11px] text-text-secondary">{tr('dash.hands')}</div>
              <div class="rw-kpi-value text-[20px] font-semibold">{totals?.handsCount ?? 0}</div>
            </div>
            <div class="rw-kpi-box rounded-lg bg-paper-elevation2 p-3 border border-white/5">
              <div class="rw-kpi-label text-[11px] text-text-secondary">{tr('dash.actions')}</div>
              <div class="rw-kpi-value text-[20px] font-semibold">{totals?.movesCount ?? 0}</div>
            </div>
            <div class="rw-kpi-box rounded-lg bg-paper-elevation2 p-3 border border-white/5">
              <div class="rw-kpi-label text-[11px] text-text-secondary">{tr('dash.mistakes')}</div>
              <div class="rw-kpi-value text-[20px] font-semibold text-error-main">{totals?.mistakesCount ?? 0}</div>
            </div>
            <div class="rw-kpi-box rounded-lg bg-paper-elevation2 p-3 border border-white/5">
              <div class="rw-kpi-label text-[11px] text-text-secondary">{tr('dash.gtoScore')}</div>
              <div class="rw-kpi-value text-[20px] font-semibold text-primary-main">
                {totals ? `${totals.gtoScoreAvg}%` : '—'}
              </div>
            </div>
            <div class="rw-kpi-box rounded-lg bg-paper-elevation2 p-3 border border-white/5">
              <div class="rw-kpi-label text-[11px] text-text-secondary">{copy.totalEvLoss}</div>
              <div class="rw-kpi-value text-[20px] font-semibold">
                {totals ? `${totals.evLossTotal} bb` : '0 bb'}
              </div>
            </div>
            <div class="rw-kpi-box rounded-lg bg-paper-elevation2 p-3 border border-white/5">
              <div class="rw-kpi-label text-[11px] text-text-secondary">{copy.averageFrequencyDifference}</div>
              <div class="rw-kpi-value text-[20px] font-semibold">
                {totals ? `${totals.freqDiffAvg}%` : '0%'}
              </div>
            </div>
          </div>

          {/* 5-tier grading progress bar */}
          <div class="flex flex-col gap-2">
            <div class="rw-grade-bar h-2.5 w-full rounded-full overflow-hidden flex gap-0.5 bg-paper-elevation4" aria-label={copy.decisionGrades}>
              {(totals?.movesCount ?? 0) > 0 ? (
                <>
                  <span style={{ width: `${pctOf(counts.best)}%`, background: 'var(--app-clr-best_move)' }} title={`${copy.grades.best} ${counts.best}`} />
                  <span style={{ width: `${pctOf(counts.correct)}%`, background: 'var(--app-clr-correct_move)' }} title={`${copy.grades.correct} ${counts.correct}`} />
                  <span style={{ width: `${pctOf(counts.inaccuracy)}%`, background: 'var(--app-clr-inaccuracy)' }} title={`${copy.grades.inaccuracy} ${counts.inaccuracy}`} />
                  <span style={{ width: `${pctOf(counts.mistake)}%`, background: 'var(--app-clr-mistake)' }} title={`${copy.grades.mistake} ${counts.mistake}`} />
                  <span style={{ width: `${pctOf(counts.blunder)}%`, background: 'var(--app-clr-blunder)' }} title={`${copy.grades.blunder} ${counts.blunder}`} />
                </>
              ) : (
                <span style={{ width: '100%', background: 'rgba(255,255,255,0.06)' }} />
              )}
            </div>
            <div class="flex flex-wrap items-center justify-between gap-3 text-[11px] text-text-secondary tabular-nums">
              {(['best', 'correct', 'inaccuracy', 'mistake', 'blunder'] as const).map((g) => (
                <span key={g} class="inline-flex items-center gap-1.5">
                  <GradeBadgeIcon grade={g} />
                  <span>{copy.grades[g]}:</span>
                  <strong style={{ color: GRADE_META[g].textHex }}>{counts[g]}</strong>
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>
    )
  }
}
