import { GradeDistributionBar, GradeDistributionLegend } from '../../../ui/public/poker/grade-distribution.tsx'
import { MetricCard } from '../../../ui/public/display/metric-card.tsx'
import { on } from 'remix/component'
import type { Handle } from 'remix/component'

import { apiGetPracticeTotals } from './api.ts'
import { POT_TYPE_CARDS } from './trainer/settings/options.ts'
import type { PracticeStatsOverview, PracticeSub } from './types.ts'
import { practiceCopy } from './copy.ts'

const FORMAT_TABS = [
  { id: 'any', label: '任意' },
  { id: 'Cash', label: 'Cash' },
  { id: 'Mtt', label: 'MTT' },
  { id: 'Spins', label: 'Spin & Go' },
  { id: 'HuSng', label: 'Hu SnG' },
] as const

export function PracticeStatsView(handle: Handle<{ onNavigate?: (sub: PracticeSub, query?: string) => void }>) {
  let format = 'any'
  let totals: PracticeStatsOverview | null = null
  let loading = true
  let error = ''
  let loadSeq = 0

  const loadTotals = async (signal?: AbortSignal) => {
    const seq = ++loadSeq
    loading = true
    void handle.update()
    try {
      const res = await apiGetPracticeTotals(format)
      if (seq !== loadSeq || signal?.aborted || handle.signal.aborted) return
      totals = res
      error = ''
    } catch (err) {
      if (seq !== loadSeq || signal?.aborted || handle.signal.aborted) return
      error = err instanceof Error ? err.message : practiceCopy(handle).text('加载统计数据失败', 'Could not load practice stats')
    } finally {
      if (seq === loadSeq && !signal?.aborted && !handle.signal.aborted) {
        loading = false
        void handle.update()
      }
    }
  }

  handle.queueTask(() => {
    void loadTotals(handle.signal)
    if (typeof window !== 'undefined') {
      window.addEventListener(
        'rwb:practice-updated',
        () => {
          void loadTotals(handle.signal)
        },
        { signal: handle.signal },
      )
    }
  })

  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const counts = totals?.gradingCounts ?? { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 }
    const totalMoves = Math.max(1, totals?.movesCount ?? 0)
    const pct = (n: number) => ((n / totalMoves) * 100).toFixed(1)

    const prog = totals?.scoreProgression ?? []
    const svgW = 640
    const svgH = 170
    const padX = 32
    const padY = 18
    const plotW = svgW - padX * 2
    const plotH = svgH - padY * 2
    const points = prog.map((pt, i) => {
      const x = prog.length <= 1 ? padX + plotW / 2 : padX + (i / (prog.length - 1)) * plotW
      const y = padY + (1 - Math.max(0, Math.min(100, pt.gtoScore)) / 100) * plotH
      return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), score: pt.gtoScore, handIndex: pt.handIndex }
    })
    const polylineStr = points.map((p) => `${p.x},${p.y}`).join(' ')

    const byPotMap = new Map((totals?.byPotType ?? []).map((row) => [row.potType, row]))

    return (
      <section id="practice" data-view="practice" class="rw-study-container mx-auto max-w-[1220px] px-5 py-6 flex flex-col gap-5" aria-label={text('练习统计', 'Practice stats')}>
        {/* Header & Format Filter */}
        <div class="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 class="font-heading text-[22px] font-bold text-text-primary">{text('练习统计', 'Practice stats')}</h1>
            <p class="text-[12px] text-text-secondary">
              {text('追踪整体 GTO 得分、EV 损失、5 级评分分布与翻前底池类型下钻', 'Track GTO score, EV loss, and decision grades across pot types.')}
            </p>
          </div>

          <div class="flex items-center gap-2 flex-wrap">
            <div class="rw-toggle-group" role="group" aria-label={text('赛制筛选', 'Filter by game format')}>
              {FORMAT_TABS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={format === f.id}
                  mix={on('click', () => {
                    format = f.id
                    void loadTotals()
                  })}
                >
                  {f.id === 'any' ? text('任意', 'All') : copy.format(f.id)}
                </button>
              ))}
            </div>
            <a
              href="/practice/hands"
              data-tst="stats-show-hands-link"
              class="rw-btn rw-btn-md rw-btn-outline"
              mix={on('click', (e) => {
                if (handle.props.onNavigate) {
                  e.preventDefault()
                  handle.props.onNavigate('hands')
                }
              })}
            >
              {text('查看全部对局', 'View all hands')}
            </a>
            <a
              href="/practice/guide"
              class="rw-btn rw-btn-md rw-btn-secondary"
            >
              {text('评分说明 →', 'Grading guide →')}
            </a>
          </div>
        </div>

        {error ? (
          <div role="alert" class="rounded-lg border border-error-main/40 bg-paper-elevation2 px-4 py-2.5 text-[13px] text-error-main">
            {error}
          </div>
        ) : null}

        {/* KPI Cards Row */}
        <div class="grid grid-cols-2 md:grid-cols-4 gap-3 tabular-nums">
          <MetricCard label={text('手牌数', 'Hands')} variant="prominent" valueClass="text-text-primary">
            {loading && !totals ? '…' : (totals?.handsCount ?? 0)}
          </MetricCard>
          <MetricCard label={text('GTO 分数', 'GTO score')} variant="prominent" valueClass="text-primary-main">
            {totals ? `${totals.gtoScoreAvg}%` : '0%'}
          </MetricCard>
          <MetricCard label={text('总体 EV 损失', 'Total EV loss')} variant="prominent" valueClass="text-error-main"
            description={<div class="text-[11px] text-text-secondary mt-0.5"> {text(`平均 ${totals?.evLossAvg ?? 0} BB/手 · 每次错误 ${totals?.evLossPerMistake ?? 0} BB`, `Average ${totals?.evLossAvg ?? 0} BB per hand · ${totals?.evLossPerMistake ?? 0} BB per mistake`)} </div>}>
            {totals ? `${totals.evLossTotal} bb` : '0 bb'}
          </MetricCard>
          <MetricCard label={text('错误 / 频率差异', 'Mistakes / frequency difference')} variant="prominent" valueClass="text-text-primary">
            {totals?.mistakesCount ?? 0} <span class="text-[13px] font-normal text-text-secondary">/ {totals?.freqDiffAvg ?? 0}%</span>
          </MetricCard>
        </div>

        {/* 5-Level Grading Distribution Bar */}
        <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-4 flex flex-col gap-3">
          <div class="flex items-center justify-between">
            <h2 class="text-[15px] font-semibold text-text-primary">{text('5 级动作评分分布', 'Decision grades')}</h2>
            <span class="text-[12px] text-text-secondary tabular-nums">{text(`共 ${totals?.movesCount ?? 0} 个决策`, `${totals?.movesCount ?? 0} decisions`)}</span>
          </div>
          <GradeDistributionBar label={text('5 级评分进度条', 'Decision grade distribution')}
            class="h-3 rounded-full overflow-hidden flex gap-0.5 bg-paper-elevation4"
            percent={(grade) => pct(counts[grade])} empty={!totals?.movesCount} />
          <GradeDistributionLegend label={copy.grade}
            renderValue={(grade) => `${counts[grade] ?? 0} (${totals?.movesCount ? pct(counts[grade] ?? 0) : '0.0'}%)`} />
        </div>

        {/* SVG Score Progression Chart */}
        <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-4 flex flex-col gap-3">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <h2 class="text-[15px] font-semibold text-text-primary">{text('GTO 得分进度（最近 100 手）', 'GTO score over the last 100 hands')}</h2>
            <span class="text-[12px] text-text-secondary">{text('随训练手数实时更新', 'Updates with each recorded hand')}</span>
          </div>
          {points.length > 0 ? (
            <svg viewBox={`0 0 ${svgW} ${svgH}`} class="w-full h-[180px] rounded-lg bg-paper-elevation2">
              {[0, 25, 50, 75, 100].map((v) => {
                const y = padY + (1 - v / 100) * plotH
                return (
                  <g key={`grid-${v}`}>
                    <line x1={padX} y1={y} x2={svgW - padX} y2={y} stroke="rgba(255,255,255,0.08)" stroke-dasharray="3 3" />
                    <text x={8} y={y + 3} fill="rgba(255,255,255,0.45)" font-size="10">
                      {v}%
                    </text>
                  </g>
                )
              })}
              {points.length > 1 ? (
                <polyline fill="none" stroke="#82ded1" stroke-width="2.5" stroke-linejoin="round" points={polylineStr} />
              ) : null}
              {points.map((p) => (
                <circle key={`pt-${p.handIndex}`} cx={p.x} cy={p.y} r="3.5" fill="#82ded1">
                  <title>{text(`第 ${p.handIndex} 手：${p.score}%`, `Hand #${p.handIndex}: ${p.score}%`)}</title>
                </circle>
              ))}
            </svg>
          ) : (
            <div class="rounded-lg border border-dashed border-white/10 bg-paper-elevation2 py-10 text-center text-[13px] text-text-secondary">
              {text('暂无已记录的练习手牌 — 前往', 'No recorded hands yet. Open')} <a href="/practice/trainer" class="text-primary-main underline">{text('训练器', 'Trainer')}</a> {text('作答后将自动生成得分曲线。', 'and make a decision to start tracking your score.')}
            </div>
          )}
        </div>

        {/* ALL 6 Pot-Type Drilldown Cards */}
        <div class="flex flex-col gap-3">
          <div class="flex items-center justify-between">
            <h2 class="text-[16px] font-semibold text-text-primary">{text('按底池类型下钻复盘', 'Review by pot type')}</h2>
            <span class="text-[12px] text-text-secondary">{text('点击任意底池卡片查看对应对局', 'Select a pot type to review its hands.')}</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3" data-tst="stats-pot-type-grid">
            {POT_TYPE_CARDS.map((card) => {
              const row = byPotMap.get(card.key) ?? {
                potType: card.key,
                label: card.label,
                handsCount: 0,
                gtoScoreAvg: 0,
                evLossTotal: 0,
              }
              const href = `/practice/hands?ffph_shortcut_type=${encodeURIComponent(card.key)}`
              return (
                <a
                  key={card.key}
                  href={href}
                  data-tst={`stats-pot-card-${card.key}`}
                  class="rw-surface group rounded-xl border border-white/10 bg-paper-elevation1 p-4 flex flex-col gap-3 hover:border-primary-main/50 hover:bg-paper-elevation2 transition-all tabular-nums"
                  mix={on('click', (e) => {
                    if (handle.props.onNavigate) {
                      e.preventDefault()
                      handle.props.onNavigate('hands', `ffph_shortcut_type=${encodeURIComponent(card.key)}`)
                    }
                  })}
                >
                  <div class="flex items-center justify-between gap-2">
                    <strong class="text-[15px] font-semibold text-text-primary group-hover:text-primary-main">
                      {copy.pot(card.key)}
                    </strong>
                    <span class="text-[12px] text-primary-main font-medium">{text('查看对局 →', 'View hands →')}</span>
                  </div>
                  <div class="grid grid-cols-3 gap-2 text-[12px]">
                    <div class="rounded bg-paper-elevation2 p-2">
                      <div class="text-[10px] text-text-secondary">{text('手牌', 'Hands')}</div>
                      <div class="font-semibold text-[14px]">{row.handsCount}</div>
                    </div>
                    <div class="rounded bg-paper-elevation2 p-2">
                      <div class="text-[10px] text-text-secondary">{text('GTO 分数', 'GTO score')}</div>
                      <div class="font-semibold text-[14px] text-primary-main">
                        {row.handsCount > 0 ? `${row.gtoScoreAvg}%` : '—'}
                      </div>
                    </div>
                    <div class="rounded bg-paper-elevation2 p-2">
                      <div class="text-[10px] text-text-secondary">{text('EV 损失', 'EV loss')}</div>
                      <div class="font-semibold text-[14px] text-error-main">{row.evLossTotal} bb</div>
                    </div>
                  </div>
                </a>
              )
            })}
          </div>
        </div>
      </section>
    )
  }
}
