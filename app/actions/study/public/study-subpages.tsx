import { on } from 'remix/component'
import type { Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import { CardMini } from '../../../ui/public/icons.tsx'
import { DEFAULT_SOLVED_PLO4_SPOT, DEFAULT_SOLVED_PLO5_SPOT } from './default-solved-spot.ts'
import { PLO_SOLVED_SPOT_PRESETS, describeOmahaBucketCategory } from './study-gmf.ts'
import {
  actionColorMap,
  buildMatrixGradient,
  buildPracticeTrainerHref,
  parseBoardCards,
  type SpotSolutionModel,
} from './study-types.ts'

export function PloStudyView(
  handle: Handle<{
    ploMode: 'plo4' | 'plo5'
    spot?: SpotSolutionModel
    loading?: boolean
    selectedPresetId?: string
    onSwitchMode: (mode: 'plo4' | 'plo5') => void
    onSelectPreset?: (presetId: string) => void
  }>,
) {
  return () => {
    const { ploMode, loading = false, selectedPresetId = 'pre-utg', onSwitchMode, onSelectPreset } = handle.props
    const activePloModeId = ploMode === 'plo5' ? 'PLO5Cash6m500zSimpleAI' : 'PLO4Cash6m500zSimpleAI'
    const fallbackSpot = ploMode === 'plo5' ? DEFAULT_SOLVED_PLO5_SPOT : DEFAULT_SOLVED_PLO4_SPOT
    const activeSpot = handle.props.spot && handle.props.spot.gametype === activePloModeId ? handle.props.spot : fallbackSpot

    const actions = activeSpot.actions
    const colorByCode = actionColorMap(actions)
    const boardCards = parseBoardCards(activeSpot.board)
    const bucketEntries = Object.entries(activeSpot.ploBuckets ?? {})
      .filter(([, cell]) => cell.combos > 0)
      .sort((a, b) => b[1].ev - a[1].ev || b[1].combos - a[1].combos)

    return (
      <section id="study" data-view="study" class="rw-study-shell" aria-label="PLO 解算浏览器">
        <div class="rw-spot-bar">
          <div class="flex flex-wrap items-center gap-2.5">
            <div class="rw-toggle-group">
              <button
                type="button"
                class="rw-toggle-btn"
                aria-pressed={ploMode === 'plo4'}
                mix={on('click', () => onSwitchMode('plo4'))}
              >
                PLO4 · 4张底牌
              </button>
              <button
                type="button"
                class="rw-toggle-btn"
                aria-pressed={ploMode === 'plo5'}
                mix={on('click', () => onSwitchMode('plo5'))}
              >
                PLO5 · 5张底牌 <span class="rw-badge-new">新的</span>
              </button>
            </div>
            <div class="rw-surface-2 px-2.5 py-1 flex items-center gap-2 text-[12px]">
              <span class="rw-badge-new border-[var(--clr-plo4)] text-[var(--clr-plo4)]">PLO Cash</span>
              <strong>
                6Max · {activeSpot.depth}bb · 500z SimpleAI ({activePloModeId})
              </strong>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <a href={routes.solutions.index.href()} class="rw-btn rw-btn-sm rw-btn-outline">
              切回 NL Hold'em
            </a>
            <a
              href={buildPracticeTrainerHref({
                gametype: activePloModeId,
                depth: activeSpot.depth,
                board: activeSpot.board || 'AsKd7c',
                preflopActions: activeSpot.preflopActions || 'F-F-F-R2.5-F-C',
                flopActions: activeSpot.flopActions,
                turnActions: activeSpot.turnActions,
                riverActions: activeSpot.riverActions,
                historySpot: activeSpot.historySpot,
                actorPos: activeSpot.actorPos,
                villainPos: activeSpot.villainPos,
              })}
              data-tst="shrtbtn_practice_spot"
              class="rw-btn rw-btn-md rw-btn-primary"
            >
              练习这个场景
            </a>
          </div>
        </div>

        {/* Solved PLO Spot Switcher */}
        <div class="flex flex-wrap items-center gap-1.5 border-b border-white/10 bg-paper-elevation1 px-3.5 py-2 text-[11px]">
          <span class="text-text-secondary font-medium mr-1">已求解节点：</span>
          {PLO_SOLVED_SPOT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              class="rw-filter-pill"
              aria-pressed={selectedPresetId === preset.id}
              mix={on('click', () => onSelectPreset?.(preset.id))}
            >
              {preset.label}
            </button>
          ))}
          {loading ? <span class="ml-auto text-primary-main">正在加载原生解算节点…</span> : null}
        </div>

        <div class="rw-study-workspace">
          <div class="rw-surface p-4 flex flex-col gap-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 class="font-heading text-[18px] font-bold text-text-primary">
                  {ploMode.toUpperCase()} 手牌类别矩阵 · {activeSpot.street.toUpperCase()} ({activeSpot.actorPos} vs {activeSpot.villainPos})
                </h1>
                <p class="text-[12px] text-text-secondary">
                  源自 river-gto 原生 Pot-Limit Omaha 求解结果 · 当前节点覆盖 {activeSpot.heroRangeCount} 组代表起手组合
                </p>
              </div>
              <span class="rw-badge-new border-[var(--clr-plo4)] text-[var(--clr-plo4)]">
                Pot {activeSpot.potBb}bb · Stack {activeSpot.stackBb}bb
              </span>
            </div>

            <div class="rw-data-table-wrap">
              <table class="rw-data-table">
                <thead>
                  <tr>
                    <th>手牌结构桶 (Bucket)</th>
                    <th>分类</th>
                    <th>组合数</th>
                    <th>频率分布</th>
                    {actions.map((a) => (
                      <th key={a.code}>{a.label}</th>
                    ))}
                    <th>EQ</th>
                    <th>EV (bb)</th>
                  </tr>
                </thead>
                <tbody>
                  {bucketEntries.length === 0 ? (
                    <tr>
                      <td colSpan={6 + actions.length} class="py-6 text-center text-text-secondary">
                        当前节点暂无分桶数据
                      </td>
                    </tr>
                  ) : (
                    bucketEntries.map(([bucket, cell]) => (
                      <tr key={bucket}>
                        <td class="font-semibold text-text-primary">{bucket}</td>
                        <td class="text-text-secondary">{describeOmahaBucketCategory(bucket)}</td>
                        <td class="tabular-nums">{cell.combos}</td>
                        <td class="min-w-[140px]">
                          <div
                            class="h-2.5 w-full overflow-hidden rounded-sm"
                            style={{ background: buildMatrixGradient(cell.probs, actions) }}
                          />
                        </td>
                        {actions.map((a) => {
                          const pct = ((cell.probs[a.code] ?? 0) * 100).toFixed(1)
                          return (
                            <td key={a.code} class="tabular-nums" style={{ color: colorByCode[a.code] }}>
                              {pct}%
                            </td>
                          )
                        })}
                        <td class="tabular-nums">{(cell.eq * 100).toFixed(1)}%</td>
                        <td class="text-primary-main font-semibold tabular-nums">
                          {cell.ev >= 0 ? `+${cell.ev.toFixed(2)}` : cell.ev.toFixed(2)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <aside class="flex flex-col gap-3">
            <div class="rw-surface p-4 flex flex-col gap-2.5">
              <h2 class="text-[15px] font-semibold text-text-primary">PLO 节点牌桌状态</h2>
              <div class="rw-felt-box">
                <div class="rw-felt-ring">
                  <div class="text-[11px] text-text-secondary">
                    POT {activeSpot.potBb} BB · {ploMode.toUpperCase()}
                  </div>
                  {boardCards.length > 0 ? (
                    <div class="flex gap-1">
                      {boardCards.map((c) => (
                        <CardMini key={c.code} rank={c.rank} suit={c.suit} />
                      ))}
                    </div>
                  ) : (
                    <div class="text-[11px] font-medium text-text-secondary">Preflop · 翻前决策</div>
                  )}
                </div>
                <div class="rw-felt-seat bottom-2 left-1/2 -translate-x-1/2" data-hero="true">
                  {activeSpot.actorPos} (Hero) · {activeSpot.stackBb}bb
                </div>
                <div class="rw-felt-seat top-2 left-1/2 -translate-x-1/2">
                  {activeSpot.villainPos} (Villain) · {activeSpot.stackBb}bb
                </div>
              </div>
            </div>

            <div class="rw-surface p-4 flex flex-col gap-2 text-[12px] text-text-secondary">
              <strong class="text-[14px] text-text-primary">当前节点均衡汇总</strong>
              <div class="flex justify-between tabular-nums">
                <span>范围平均 EV</span>
                <strong class="text-primary-main">
                  {activeSpot.avgEv >= 0 ? `+${activeSpot.avgEv.toFixed(2)}` : activeSpot.avgEv.toFixed(2)} bb
                </strong>
              </div>
              <div class="flex justify-between tabular-nums">
                <span>范围平均 EQ / EQR</span>
                <strong class="text-text-primary">
                  {(activeSpot.avgEq * 100).toFixed(1)}% · {(activeSpot.avgEqr * 100).toFixed(0)}%
                </strong>
              </div>
              {activeSpot.blockers.length > 0 ? (
                <div class="pt-1 border-t border-white/10 flex flex-col gap-1">
                  <span class="text-[11px] font-medium text-text-primary">关键阻断牌偏移 (实算)</span>
                  {activeSpot.blockers.slice(0, 4).map((b) => (
                    <div key={b.card} class="flex justify-between text-[11px] tabular-nums">
                      <strong>{b.card}</strong>
                      <span>弃牌差 {b.heroFoldDeltaPct >= 0 ? `+${b.heroFoldDeltaPct}` : b.heroFoldDeltaPct}%</span>
                      <span class="text-primary-main">
                        EV {b.evShiftBb >= 0 ? `+${b.evShiftBb.toFixed(2)}` : b.evShiftBb.toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      </section>
    )
  }
}
