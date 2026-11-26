import { on } from 'remix/component'
import type { Handle } from 'remix/component'

import { GradeBadgeIcon } from '../../../ui/public/icons.tsx'
import { apiGetPracticeTotals } from './practice-api.ts'
import { GRADE_META, POT_TYPE_CARDS, type PracticeStatsOverview, type PracticeSub } from './practice-types.ts'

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
      error = err instanceof Error ? err.message : '加载统计数据失败'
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
        'workbench:practice-updated',
        () => {
          void loadTotals(handle.signal)
        },
        { signal: handle.signal },
      )
    }
  })

  return () => {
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
      <section id="practice" data-view="practice" class="rw-study-container mx-auto max-w-[1220px] px-5 py-6 flex flex-col gap-5" aria-label="练习统计">
        {/* Header & Format Filter */}
        <div class="flex items-center justify-between flex-wrap gap-3">
          <div class="flex items-center gap-3 flex-wrap">
            <a
              href="/practice/play"
              class="inline-flex items-center gap-1 rounded-md border border-white/10 bg-paper-elevation2 px-2.5 py-1.5 text-[12px] text-text-secondary hover:text-text-primary"
              mix={on('click', (e) => {
                if (handle.props.onNavigate) {
                  e.preventDefault()
                  handle.props.onNavigate('play')
                }
              })}
            >
              ← 练习中心
            </a>
            <div>
              <h1 class="font-heading text-[22px] font-bold text-text-primary">统计数据 · Stats</h1>
              <p class="text-[12px] text-text-secondary">
                追踪整体 Workbench 得分、EV 损失、5 级评分分布与翻前底池类型下钻
              </p>
            </div>
          </div>

          <div class="flex items-center gap-2 flex-wrap">
            <div class="rw-toggle-group" role="group" aria-label="赛制筛选">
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
                  {f.label}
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
              显示手牌
            </a>
            <a
              href=""
              target="_blank"
              rel="noopener noreferrer"
              class="rw-btn rw-btn-md rw-btn-secondary"
            >
              评分说明 ↗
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
          <div class="rw-kpi-box rounded-lg bg-paper-elevation1 border border-white/10 p-4">
            <div class="text-[11px] text-text-secondary">手牌数</div>
            <div class="font-heading text-[24px] font-bold text-text-primary mt-1">
              {loading && !totals ? '…' : (totals?.handsCount ?? 0)}
            </div>
          </div>
          <div class="rw-kpi-box rounded-lg bg-paper-elevation1 border border-white/10 p-4">
            <div class="text-[11px] text-text-secondary">Workbench 分数</div>
            <div class="font-heading text-[24px] font-bold text-primary-main mt-1">
              {totals ? `${totals.gtoScoreAvg}%` : '0%'}
            </div>
          </div>
          <div class="rw-kpi-box rounded-lg bg-paper-elevation1 border border-white/10 p-4">
            <div class="text-[11px] text-text-secondary">总体 EV 损失</div>
            <div class="font-heading text-[24px] font-bold text-error-main mt-1">
              {totals ? `${totals.evLossTotal} bb` : '0 bb'}
            </div>
            <div class="text-[11px] text-text-secondary mt-0.5">
              平均 {totals?.evLossAvg ?? 0} bb/手 · 每错 {totals?.evLossPerMistake ?? 0} bb
            </div>
          </div>
          <div class="rw-kpi-box rounded-lg bg-paper-elevation1 border border-white/10 p-4">
            <div class="text-[11px] text-text-secondary">错误 / 频率差异</div>
            <div class="font-heading text-[24px] font-bold text-text-primary mt-1">
              {totals?.mistakesCount ?? 0} <span class="text-[13px] font-normal text-text-secondary">/ {totals?.freqDiffAvg ?? 0}%</span>
            </div>
          </div>
        </div>

        {/* 5-Level Grading Distribution Bar */}
        <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-4 flex flex-col gap-3">
          <div class="flex items-center justify-between">
            <h2 class="text-[15px] font-semibold text-text-primary">5 级动作评分分布</h2>
            <span class="text-[12px] text-text-secondary tabular-nums">共 {totals?.movesCount ?? 0} 个决策</span>
          </div>
          <div class="rw-grade-bar h-3 rounded-full overflow-hidden flex gap-0.5 bg-paper-elevation4">
            {(totals?.movesCount ?? 0) > 0 ? (
              <>
                <span style={{ width: `${pct(counts.best)}%`, background: 'var(--app-clr-best_move)' }} />
                <span style={{ width: `${pct(counts.correct)}%`, background: 'var(--app-clr-correct_move)' }} />
                <span style={{ width: `${pct(counts.inaccuracy)}%`, background: 'var(--app-clr-inaccuracy)' }} />
                <span style={{ width: `${pct(counts.mistake)}%`, background: 'var(--app-clr-mistake)' }} />
                <span style={{ width: `${pct(counts.blunder)}%`, background: 'var(--app-clr-blunder)' }} />
              </>
            ) : (
              <span style={{ width: '100%', background: 'rgba(255,255,255,0.06)' }} />
            )}
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-5 gap-2 tabular-nums">
            {(['best', 'correct', 'inaccuracy', 'mistake', 'blunder'] as const).map((g) => (
              <div key={g} class="rw-surface-2 rounded-lg p-2.5 flex items-center justify-between gap-2 text-[12px]">
                <span class="inline-flex items-center gap-1.5">
                  <GradeBadgeIcon grade={g} />
                  <span>{GRADE_META[g].label}</span>
                </span>
                <strong style={{ color: GRADE_META[g].textHex }}>
                  {counts[g]} ({(totals?.movesCount ?? 0) > 0 ? pct(counts[g]) : '0.0'}%)
                </strong>
              </div>
            ))}
          </div>
        </div>

        {/* SVG Score Progression Chart */}
        <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-4 flex flex-col gap-3">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <h2 class="text-[15px] font-semibold text-text-primary">GTO 得分进度（最近 100 手）</h2>
            <span class="text-[12px] text-text-secondary">随训练手数实时更新</span>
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
                  <title>{`手 #${p.handIndex}: ${p.score}%`}</title>
                </circle>
              ))}
            </svg>
          ) : (
            <div class="rounded-lg border border-dashed border-white/10 bg-paper-elevation2 py-10 text-center text-[13px] text-text-secondary">
              暂无已记录的练习手牌 — 前往 <a href="/practice/trainer" class="text-primary-main underline">训练器</a> 作答后将自动生成得分曲线。
            </div>
          )}
        </div>

        {/* ALL 6 Pot-Type Drilldown Cards */}
        <div class="flex flex-col gap-3">
          <div class="flex items-center justify-between">
            <h2 class="text-[16px] font-semibold text-text-primary">按底池类型下钻复盘</h2>
            <span class="text-[12px] text-text-secondary">点击任意底池卡片查看对应手牌</span>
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
                      {card.label}
                    </strong>
                    <span class="text-[12px] text-primary-main font-medium">查看手牌 →</span>
                  </div>
                  <div class="grid grid-cols-3 gap-2 text-[12px]">
                    <div class="rounded bg-paper-elevation2 p-2">
                      <div class="text-[10px] text-text-secondary">手牌</div>
                      <div class="font-semibold text-[14px]">{row.handsCount}</div>
                    </div>
                    <div class="rounded bg-paper-elevation2 p-2">
                      <div class="text-[10px] text-text-secondary">Workbench 分数</div>
                      <div class="font-semibold text-[14px] text-primary-main">
                        {row.handsCount > 0 ? `${row.gtoScoreAvg}%` : '—'}
                      </div>
                    </div>
                    <div class="rounded bg-paper-elevation2 p-2">
                      <div class="text-[10px] text-text-secondary">EV 损失</div>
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
