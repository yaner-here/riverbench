import { on } from 'remix/component'
import type { Handle } from 'remix/component'

import { CardMini } from '../../../ui/public/icons.tsx'
import { PREFLOP_ALGORITHM_LABELS } from './study-live-preflop.ts'
import { compactStudyLabel } from './study-solver-settings.ts'
import { formatFullTreeSource } from './study-full-tree.ts'
import { PLO_SOLVED_SPOT_PRESETS, describeOmahaBucketCategory } from './study-gmf.ts'
import { actionColorMap, buildMatrixGradient } from './study-types.ts'
import { buildPracticeTrainerHref } from './study-url.ts'
import { parseBoardCards } from '../../../data/public/hand-progression.ts'
import type { SpotSolutionModel } from '../../../data/public/spot-solution.ts'

export function PloStudyView(
  handle: Handle<{
    ploMode: 'plo4' | 'plo5'
    spot?: SpotSolutionModel
    onOpenSolverSettings?: () => void
    loading?: boolean
    status?: string
    selectedPresetId?: string
    onSelectPreset?: (presetId: string) => void
    onStop?: () => void
    onChooseRiverBoard?: () => void
    onEditLock?: (hand: string) => void
    onRemoveLock?: (hand: string) => void
  }>,
) {
  return () => {
    const {
      ploMode, loading = false, status, selectedPresetId = 'pre-utg', spot,
      onOpenSolverSettings, onSelectPreset, onStop, onChooseRiverBoard, onEditLock, onRemoveLock,
    } = handle.props
    const activePloModeId = ploMode === 'plo5' ? 'PLO5Cash6m500zSimpleAI' : 'PLO4Cash6m500zSimpleAI'
    const activeSpot = spot?.gametype === activePloModeId ? spot : undefined
    const liveEvidence = activeSpot?.livePreflopEvidence
    const fullTree = activeSpot?.fullTreeEvidence
    const canLock = activeSpot?.solvedInBrowser && activeSpot.street === 'river' && !fullTree
    const showStats = activeSpot?.sampleEvidence?.conditionalStatsAvailable !== false
    const showEquity = showStats && !fullTree
    const actions = activeSpot?.actions ?? []
    const colorByCode = actionColorMap(actions)
    const boardCards = parseBoardCards(activeSpot?.board ?? '')
    const bucketEntries = Object.entries(activeSpot?.ploBuckets ?? {})
      .filter(([, cell]) => cell.combos > 0)
      .sort((a, b) => (showStats ? b[1].ev - a[1].ev : 0) || b[1].combos - a[1].combos)

    return (
      <section id="study" data-view="study" class="rw-study-shell" aria-label="PLO 解算浏览器">
        <div class="rw-spot-bar">
          <div class="flex flex-wrap items-center gap-2.5">
            <div class="rw-surface-2 px-2.5 py-1 flex items-center gap-2 text-[12px]">
              <span class="rw-badge-new border-[var(--clr-plo4)] text-[var(--clr-plo4)]">
                {ploMode === 'plo5' ? 'PLO5 · 5张底牌' : 'PLO4 · 4张底牌'}
              </span>
              <strong>
                6Max · {activeSpot?.depth ?? 100}bb · 500z SimpleAI ({activePloModeId})
              </strong>
              <span class="text-text-secondary">（顶部栏切换 Hold&apos;em / PLO4 / PLO5）</span>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            {activeSpot && !liveEvidence ? <a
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
            </a> : null}
          </div>
        </div>

        {/* Solved PLO Spot Switcher */}
        <div class="flex flex-wrap items-center gap-1.5 border-b border-white/10 bg-paper-elevation1 px-3.5 py-2 text-[11px]">
          <span class="text-text-secondary font-medium mr-1">决策节点</span>
          {PLO_SOLVED_SPOT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              class="rw-filter-pill"
              aria-pressed={selectedPresetId === preset.id}
              data-tst={`plo-preset-${preset.id}`}
              mix={on('click', () => onSelectPreset?.(preset.id))}
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            class="rw-filter-pill"
            data-tst="plo-custom-board"
            aria-pressed={selectedPresetId === 'custom-river'}
            mix={on('click', () => onChooseRiverBoard?.())}
          >
            自定义河牌
          </button>
          <button type="button" class="rw-filter-pill" data-tst="study-solver-settings-open" aria-haspopup="dialog"
            aria-controls="study-solver-settings-dialog" disabled={!onOpenSolverSettings}
            mix={on('click', () => onOpenSolverSettings?.())}>求解设置</button>
          <span role="status" class="ml-auto text-primary-main">{status}</span>
          {onStop ? <button type="button" class="rw-filter-pill" data-tst="plo-stop-solve" mix={on('click', onStop)}>停止</button> : null}
        </div>

        {activeSpot ? <div class="rw-study-workspace" data-tst="plo-study-result" data-solver-backend={activeSpot.solverBackend}>
          <div class="rw-surface p-4 flex flex-col gap-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 class="font-heading text-[18px] font-bold text-text-primary">
                  {ploMode.toUpperCase()} 手牌类别矩阵 · {activeSpot.street.toUpperCase()} ({activeSpot.actorPos} vs {activeSpot.villainPos})
                </h1>
                <p class="text-[12px] text-text-secondary">
                  {fullTree ? formatFullTreeSource(fullTree, activeSpot.elapsedMs ?? 0)
                    : liveEvidence ? `实时采样近似 · ${PREFLOP_ALGORITHM_LABELS[liveEvidence.algorithm]} · 均匀范围`
                    : activeSpot.sampleEvidence ? `离线 GTO 数据库 · ${PREFLOP_ALGORITHM_LABELS.sample}`
                    : activeSpot.solvedInBrowser ? `浏览器实时求解 · ${compactStudyLabel(activeSpot.solverBackend) ?? '单街 CFR+'}`
                      : activeSpot.gtoLibrarySource === 'native_cfr' ? '离线 GTO 数据库 · 原生 CFR'
                        : activeSpot.gtoLibrarySource === 'baseline_fallback' ? '离线 GTO 数据库 · 基线近似' : '离线 GTO 数据库'}
                  {' · '}{activeSpot.heroRangeCount}{liveEvidence ? ' 次已展示评估样本' : ' 组代表起手组合'}
                </p>
                {fullTree ? <p class="text-[12px] text-text-secondary">
                  代表底牌 · {activeSpot.iterations} 轮 · {fullTree.deck.length ? `后续牌 ${fullTree.deck.join(' ')}` : '完整牌堆'} · 简化下注树
                </p> : null}
              </div>
              <span class="rw-badge-new border-[var(--clr-plo4)] text-[var(--clr-plo4)]">
                Pot {activeSpot.potBb}bb · Stack {activeSpot.stackBb}bb
              </span>
            </div>

            <div class="rw-data-table-wrap">
              <table class="rw-data-table">
                <thead>
                  <tr>
                    <th>{liveEvidence ? '强度桶' : '手牌结构桶 (Bucket)'}</th>
                    <th>分类</th>
                    <th>{liveEvidence ? '评估样本' : '组合数'}</th>
                    <th>频率分布</th>
                    {actions.map((a) => (
                      <th key={a.code}>{a.label}</th>
                    ))}
                    {showEquity ? <th>EQ</th> : null}
                    {showStats ? <th>EV ({fullTree?.evUnit ?? 'bb'})</th> : null}
                    {canLock ? <th>节点锁</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {bucketEntries.length === 0 ? (
                    <tr>
                      <td colSpan={4 + actions.length + Number(showStats) + Number(showEquity) + Number(Boolean(canLock))} class="py-6 text-center text-text-secondary">
                        当前节点暂无分桶数据
                      </td>
                    </tr>
                  ) : (
                    bucketEntries.map(([bucket, cell]) => (
                      <tr key={bucket} data-locked={cell.locked ? 'true' : undefined}>
                        <td class="font-semibold text-text-primary">{liveEvidence ? Number(bucket.slice(2)) + 1 : bucket}</td>
                        <td class="text-text-secondary">{liveEvidence ? '翻前强度桶' : describeOmahaBucketCategory(bucket)}</td>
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
                        {showEquity ? <td class="tabular-nums">{(cell.eq * 100).toFixed(1)}%</td> : null}
                        {showStats ?
                          <td class="text-primary-main font-semibold tabular-nums">
                            {cell.ev >= 0 ? `+${cell.ev.toFixed(2)}` : cell.ev.toFixed(2)}
                          </td>
                        : null}
                        {canLock ? (
                          <td>
                            <div class="flex items-center gap-1.5">
                              <button
                                type="button"
                                class="rw-btn rw-btn-sm rw-btn-outline"
                                data-tst="plo-edit-lock"
                                aria-label={`锁定 ${bucket}`}
                                disabled={loading}
                                mix={on('click', () => onEditLock?.(bucket))}
                              >
                                {cell.locked ? '编辑锁定' : '锁定'}
                              </button>
                              {cell.locked ? (
                                <button
                                  type="button"
                                  class="rw-btn rw-btn-sm rw-btn-outline"
                                  data-tst="plo-remove-lock"
                                  aria-label={`解锁 ${bucket}`}
                                  disabled={loading}
                                  mix={on('click', () => onRemoveLock?.(bucket))}
                                >
                                  解锁
                                </button>
                              ) : null}
                            </div>
                          </td>
                        ) : null}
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
        </div> : null}
      </section>
    )
  }
}
