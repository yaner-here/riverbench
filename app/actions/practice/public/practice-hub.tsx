import { on } from 'remix/component'
import type { Handle } from 'remix/component'

import { GradeBadgeIcon, WorkbenchIcon, type IconName } from '../../../ui/public/icons.tsx'
import { apiGetPracticeTotals } from './practice-api.ts'
import { GRADE_META, type PracticeStatsOverview, type PracticeSub } from './practice-types.ts'

const HUB_CARDS: ReadonlyArray<{
  sub: Exclude<PracticeSub, 'play'>
  tst: string
  title: string
  subTitle: string
  desc: string
  icon: IconName
}> = [
  {
    sub: 'trainer',
    tst: 'practice_dashboard_link_PracticeTrainer',
    title: '训练器 · Trainer',
    subTitle: '对抗 GTO 对手进行游戏',
    desc: '在 1-4 牌桌同时与 GTO 对手进行翻前至河牌实战对抗，支持 RNG 骰子与实时 EV 损失评估。',
    icon: 'trainer',
  },
  {
    sub: 'range-builder',
    tst: 'practice_dashboard_link_PracticeRangeBuilder',
    title: '范围构建 · Range Builder',
    subTitle: '练习 Range construction',
    desc: '按画笔与权重拖拽涂抹 169 格行动范围，支持撤销/重做与 GTO 逐格准确度对照。',
    icon: 'range',
  },
  {
    sub: 'drills',
    tst: 'practice_dashboard_link_PracticeDrills',
    title: '练习预设 · Drills',
    subTitle: '管理练习预设',
    desc: '创建、收藏、筛选、导入/导出自定义场景预设或一键启动 Workbench 官方推荐训练。',
    icon: 'drills',
  },
  {
    sub: 'hands',
    tst: 'practice_dashboard_link_PracticeHands',
    title: '手牌 · Practiced Hands',
    subTitle: '复习练习过的手牌',
    desc: '按底池类型、格式、Hero 位置与评分等级过滤已练手牌并一键跳转 Study 复盘。',
    icon: 'hands',
  },
  {
    sub: 'sessions',
    tst: 'practice_dashboard_link_PracticeSessions',
    title: 'Sessions',
    subTitle: '回顾已练习的 Session',
    desc: '按场次追踪手牌数、Workbench 得分百分比、EV 损失汇总及 5 级决策质量分布。',
    icon: 'sessions',
  },
  {
    sub: 'stats',
    tst: 'practice_dashboard_link_PracticeStats',
    title: '统计数据 · Stats',
    subTitle: '整体表现',
    desc: '按 6 种翻前底池类型（SRP / 3bet / 4bet / 5bet / iso / limp）下钻分析表现曲线。',
    icon: 'stats',
  },
]

export function PracticeHubView(handle: Handle<{ onNavigate?: (sub: PracticeSub) => void }>) {
  let totals: PracticeStatsOverview | null = null
  let loading = true
  let error = ''

  const loadTotals = async () => {
    if (handle.signal.aborted) return
    try {
      const res = await apiGetPracticeTotals('any')
      if (handle.signal.aborted) return
      totals = res
      error = ''
    } catch (err) {
      if (handle.signal.aborted) return
      error = err instanceof Error ? err.message : '加载练习数据失败'
    } finally {
      loading = false
      void handle.update()
    }
  }

  handle.queueTask(() => {
    void loadTotals()
    if (typeof window !== 'undefined') {
      window.addEventListener(
        'workbench:practice-updated',
        () => {
          void loadTotals()
        },
        { signal: handle.signal },
      )
    }
  })

  return () => {
    const counts = totals?.gradingCounts ?? { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 }
    const totalMoves = Math.max(1, totals?.movesCount ?? 0)
    const pctOf = (n: number) => ((n / totalMoves) * 100).toFixed(1)

    return (
      <section id="practice" data-view="practice" class="rw-study-container mx-auto max-w-[1220px] px-5 py-6 flex flex-col gap-6" aria-label="练习中心">
        {/* Top Back Link */}
        <div class="flex items-center justify-between gap-3">
          <a
            href="/"
            class="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-paper-elevation2 px-3 py-1.5 text-[12px] font-medium text-text-secondary hover:text-text-primary hover:border-white/20 transition-colors"
          >
            <span>←</span>
            <span>返回首页</span>
          </a>
          <span class="text-[12px] text-text-secondary">
            Practice Hub · 纯客户端 CFR + 预计算 GTO 决策库
          </span>
        </div>

        <header class="flex flex-col gap-2 border-b border-white/10 pb-4">
          <h1 class="font-heading text-[28px] font-bold text-text-primary">站内练习 · Practice</h1>
          <p class="text-[14px] text-text-secondary">选择训练方式，或打开训练记录复盘。</p>
        </header>

        {/* 6 Hub Entry Cards */}
        <div class="rw-practice-hub-grid grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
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
                    {card.title}
                  </h2>
                  <div class="text-[12px] font-medium text-primary-main/90">{card.subTitle}</div>
                  <p class="text-[12px] text-text-secondary leading-snug line-clamp-2">{card.desc}</p>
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
              <h2 class="font-heading text-[16px] font-semibold text-text-primary">整体练习表现</h2>
              {loading ? <span class="text-[11px] text-text-secondary">同步中…</span> : null}
              {error ? <span class="text-[11px] text-error-main">{error}</span> : null}
            </div>
            <a
              href="/practice/stats"
              class="text-[12px] font-medium text-primary-main hover:underline"
              mix={on('click', (e) => {
                if (handle.props.onNavigate) {
                  e.preventDefault()
                  handle.props.onNavigate('stats')
                }
              })}
            >
              查看详细统计 →
            </a>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 tabular-nums">
            <div class="rw-kpi-box rounded-lg bg-paper-elevation2 p-3 border border-white/5">
              <div class="rw-kpi-label text-[11px] text-text-secondary">手牌</div>
              <div class="rw-kpi-value text-[20px] font-semibold">{totals?.handsCount ?? 0}</div>
            </div>
            <div class="rw-kpi-box rounded-lg bg-paper-elevation2 p-3 border border-white/5">
              <div class="rw-kpi-label text-[11px] text-text-secondary">行动</div>
              <div class="rw-kpi-value text-[20px] font-semibold">{totals?.movesCount ?? 0}</div>
            </div>
            <div class="rw-kpi-box rounded-lg bg-paper-elevation2 p-3 border border-white/5">
              <div class="rw-kpi-label text-[11px] text-text-secondary">错误</div>
              <div class="rw-kpi-value text-[20px] font-semibold text-error-main">{totals?.mistakesCount ?? 0}</div>
            </div>
            <div class="rw-kpi-box rounded-lg bg-paper-elevation2 p-3 border border-white/5">
              <div class="rw-kpi-label text-[11px] text-text-secondary">Workbench 分数</div>
              <div class="rw-kpi-value text-[20px] font-semibold text-primary-main">
                {totals ? `${totals.gtoScoreAvg}%` : '—'}
              </div>
            </div>
            <div class="rw-kpi-box rounded-lg bg-paper-elevation2 p-3 border border-white/5">
              <div class="rw-kpi-label text-[11px] text-text-secondary">总 EV 损失</div>
              <div class="rw-kpi-value text-[20px] font-semibold">
                {totals ? `${totals.evLossTotal} bb` : '0 bb'}
              </div>
            </div>
            <div class="rw-kpi-box rounded-lg bg-paper-elevation2 p-3 border border-white/5">
              <div class="rw-kpi-label text-[11px] text-text-secondary">平均频率差异</div>
              <div class="rw-kpi-value text-[20px] font-semibold">
                {totals ? `${totals.freqDiffAvg}%` : '0%'}
              </div>
            </div>
          </div>

          {/* 5-tier grading progress bar */}
          <div class="flex flex-col gap-2">
            <div class="rw-grade-bar h-2.5 w-full rounded-full overflow-hidden flex gap-0.5 bg-paper-elevation4" aria-label="5 级评分进度条">
              {(totals?.movesCount ?? 0) > 0 ? (
                <>
                  <span style={{ width: `${pctOf(counts.best)}%`, background: 'var(--app-clr-best_move)' }} title={`最佳移动 ${counts.best}`} />
                  <span style={{ width: `${pctOf(counts.correct)}%`, background: 'var(--app-clr-correct_move)' }} title={`正确 ${counts.correct}`} />
                  <span style={{ width: `${pctOf(counts.inaccuracy)}%`, background: 'var(--app-clr-inaccuracy)' }} title={`不准确 ${counts.inaccuracy}`} />
                  <span style={{ width: `${pctOf(counts.mistake)}%`, background: 'var(--app-clr-mistake)' }} title={`错误 ${counts.mistake}`} />
                  <span style={{ width: `${pctOf(counts.blunder)}%`, background: 'var(--app-clr-blunder)' }} title={`巨大错误 ${counts.blunder}`} />
                </>
              ) : (
                <span style={{ width: '100%', background: 'rgba(255,255,255,0.06)' }} />
              )}
            </div>
            <div class="flex flex-wrap items-center justify-between gap-3 text-[11px] text-text-secondary tabular-nums">
              {(['best', 'correct', 'inaccuracy', 'mistake', 'blunder'] as const).map((g) => (
                <span key={g} class="inline-flex items-center gap-1.5">
                  <GradeBadgeIcon grade={g} />
                  <span>{GRADE_META[g].label}:</span>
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
