import { on } from 'remix/component'
import type { Handle } from 'remix/component'

import type { StudySeatRanges } from '../../../data/public/full-tree.ts'
import { parseBoardCards, simulateHandProgression } from '../../../data/public/hand-progression.ts'
import type { SpotSolutionModel } from '../../../data/public/spot-solution.ts'
import { CardMini } from '../../../ui/public/icons.tsx'
import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { formatStrategySource, studyCopy } from './study-copy.ts'
import { StudyRangeSettingsDialog } from './study-range-settings-dialog.tsx'
import { PLO_SOLVED_SPOT_PRESETS, describeOmahaBucketCategory } from './study-gmf.ts'
import { studyPloCopy } from './study-plo-copy.ts'
import { studyPloNode } from './study-plo-solver.ts'
import { StudyNashConvStatus, StudySolveStatus } from './study-solve-status.tsx'
import { studyLiveMethod, type StudySolverSettings } from './study-solver-settings.ts'
import { actionColorMap, buildMatrixGradient } from './study-types.ts'
import { buildPracticeTrainerHref } from './study-url.ts'

export function PloStudyView(
  handle: Handle<{
    ploMode: 'plo4' | 'plo5'
    spot?: SpotSolutionModel
    onOpenSolverSettings?: () => void
    loading?: boolean
    status?: string
    selectedPresetId?: string
    customBoard: string
    solverSettings: StudySolverSettings
    customRangesApplied: boolean
    onSolveCustomRanges: (seatRanges: StudySeatRanges) => void
    onReturnToDefaultRanges: () => void
    onSelectPreset?: (presetId: string) => void
    onStop?: () => void
    onChooseRiverBoard?: () => void
    onEditLock?: (hand: string) => void
    onRemoveLock?: (hand: string) => void
  }>,
) {
  const drafts: Record<'plo4' | 'plo5', { enabled: boolean; ranges: Record<string, string> }> = {
    plo4: { enabled: false, ranges: {} },
    plo5: { enabled: false, ranges: {} },
  }
  let rangeSettingsDialog: HTMLDialogElement | undefined

  return () => {
    const locale = getUiLocale(handle)
    const study = studyCopy(locale)
    const copy = studyPloCopy(locale)
    const {
      ploMode, loading = false, status, selectedPresetId = 'pre-utg', spot,
      customBoard, solverSettings, customRangesApplied, onSolveCustomRanges, onReturnToDefaultRanges,
      onOpenSolverSettings, onSelectPreset, onStop, onChooseRiverBoard, onEditLock, onRemoveLock,
    } = handle.props
    const node = studyPloNode(ploMode, selectedPresetId, customBoard)
    const activePloModeId = node.gametype
    const holeCardCount = ploMode === 'plo5' ? 5 : 4
    const draft = drafts[ploMode]
    const progression = simulateHandProgression(node)
    const ranges = Object.fromEntries(progression.currentActivePositions.map((seat) => [seat, draft.ranges[seat] ?? '']))
    const settings = solverSettings[node.street]
    const method = studyLiveMethod(settings, { canSample: true, canSolveHeadsUp: false })
    const solveUnavailable = settings.cache === 'only' ? study.solveStatus.offlineOnly
      : !progression.actorPos ? study.solveStatus.noDecision
      : method.kind === 'unavailable' ? study.solveStatus[method.reason] : undefined
    const activeSpot = !loading && spot?.gametype === activePloModeId ? spot : undefined
    const liveEvidence = activeSpot?.livePreflopEvidence
    const fullTree = activeSpot?.fullTreeEvidence
    const sampledBuckets = Boolean(fullTree?.sampledStudy)
    const canLock = activeSpot?.solvedInBrowser && activeSpot.street === 'river' && !fullTree
    const showStats = activeSpot?.sampleEvidence?.conditionalStatsAvailable !== false
    const showEquity = showStats && !fullTree
    const actions = activeSpot?.actions ?? []
    const colorByCode = actionColorMap(actions)
    const boardCards = parseBoardCards(activeSpot?.board ?? '')
    const bucketEntries = Object.entries(activeSpot?.ploBuckets ?? {})
      .filter(([, cell]) => cell.combos > 0)
      .sort((a, b) => (showStats ? b[1].ev - a[1].ev : 0) ||
        (b[1].evaluationSamples ?? b[1].combos) - (a[1].evaluationSamples ?? a[1].combos))

    return (
      <section id="study" data-view="study" class="rw-study-shell" aria-label={copy.browser}>
        <div class="rw-spot-bar">
          <div class="flex flex-wrap items-center gap-2.5">
            <div class="rw-surface-2 px-2.5 py-1 flex items-center gap-2 text-[12px]">
              <span class="rw-badge-new border-[var(--clr-plo4)] text-[var(--clr-plo4)]">
                {copy.variant(ploMode.toUpperCase(), holeCardCount)}
              </span>
              <strong>
                6Max · {activeSpot?.depth ?? 100}bb · 500z SimpleAI ({activePloModeId})
              </strong>
              <span class="text-text-secondary">{copy.switchVariant}</span>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" data-tst="study-range-settings-open"
              aria-haspopup="dialog" aria-controls="study-range-settings-dialog" disabled={!onOpenSolverSettings}
              mix={on('click', () => rangeSettingsDialog?.showModal())}>{study.rangeSettings}</button>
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
              {study.practiceSpot}
            </a> : null}
          </div>
        </div>

        {/* Solved PLO Spot Switcher */}
        <div class="flex flex-wrap items-center gap-1.5 border-b border-white/10 bg-paper-elevation1 px-3.5 py-2 text-[11px]">
          <span class="text-text-secondary font-medium mr-1">{copy.nodes}</span>
          {PLO_SOLVED_SPOT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              class="rw-filter-pill"
              aria-pressed={selectedPresetId === preset.id}
              data-tst={`plo-preset-${preset.id}`}
              mix={on('click', () => onSelectPreset?.(preset.id))}
            >
              {study.streets[preset.street]} · {preset.label}
            </button>
          ))}
          <button
            type="button"
            class="rw-filter-pill"
            data-tst="plo-custom-board"
            aria-pressed={selectedPresetId === 'custom-river'}
            mix={on('click', () => onChooseRiverBoard?.())}
          >
            {copy.customRiver}
          </button>
          <button type="button" class="rw-filter-pill" data-tst="study-solver-settings-open" aria-haspopup="dialog"
            aria-controls="study-solver-settings-dialog" disabled={!onOpenSolverSettings}
            mix={on('click', () => onOpenSolverSettings?.())}>{study.solverSettings}</button>
          <div class="rw-study-solve-status">
            {status ? <span role="status" class="min-w-0 break-words text-primary-main">{status}</span> : null}
            <StudyNashConvStatus spot={activeSpot} pending={loading} />
            {onStop ? <button type="button" class="rw-filter-pill" data-tst="plo-stop-solve" mix={on('click', onStop)}>{study.stop}</button> : null}
          </div>
        </div>

        <StudyRangeSettingsDialog
          setDialogRef={(dialog) => { rangeSettingsDialog = dialog }}
          board={node.board}
          ranges={ranges}
          perSeat
          rangeHelp={copy.seatRangeHelp(holeCardCount)}
          useCustomRanges={draft.enabled}
          onUseCustomRangesClick={() => {
            draft.enabled = !draft.enabled
            void handle.update()
          }}
          onRangeChange={(seat, range) => {
            draft.ranges[seat] = range
            void handle.update()
          }}
          locks={[]}
          removeNodelock={(hand) => onRemoveLock?.(hand)}
          solvingCfr={loading && customRangesApplied}
          view={customRangesApplied ? 'custom' : 'strategy'}
          solveUnavailable={solveUnavailable}
          onSolve={() => {
            const seatRanges = Object.fromEntries(progression.currentActivePositions
              .map((seat) => [seat, draft.ranges[seat]?.trim() ?? ''])
              .filter(([, range]) => range !== ''))
            if (draft.enabled && Object.keys(seatRanges).length > 0) onSolveCustomRanges(seatRanges)
            else onReturnToDefaultRanges()
          }}
          onReturnToStrategy={onReturnToDefaultRanges}
        />

        <div class="rw-study-workspace rw-study-workspace--with-rail" data-tst={activeSpot ? 'plo-study-result' : undefined} data-solver-backend={activeSpot?.solverBackend}>
          {activeSpot ? <div class="rw-surface p-4 flex flex-col gap-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 class="font-heading text-[18px] font-bold text-text-primary">
                  {copy.matrix(ploMode.toUpperCase(), study.streets[activeSpot.street], activeSpot.actorPos, activeSpot.villainPos)}
                </h1>
                {activeSpot.solvedInBrowser && activeSpot.solverEngine === 'cpp17' ? (
                  <StudySolveStatus spot={activeSpot} />
                ) : <p class="text-[12px] text-text-secondary">
                  {formatStrategySource(activeSpot, locale)}
                  {liveEvidence ? ` · ${study.sampling.ranges.uniform}` : null}
                  {' · '}{liveEvidence ? copy.sampledCount(activeSpot.heroRangeCount) : copy.representativeCount(activeSpot.heroRangeCount)}
                </p>}
              </div>
              <span class="rw-badge-new border-[var(--clr-plo4)] text-[var(--clr-plo4)]">
                {copy.potStack(activeSpot.potBb, activeSpot.stackBb)}
              </span>
            </div>

            <div class="rw-data-table-wrap">
              <table class="rw-data-table">
                <thead>
                  <tr>
                    <th>{liveEvidence ? copy.strength : copy.structure}</th>
                    <th>{copy.category}</th>
                    <th>{liveEvidence || sampledBuckets ? copy.evaluationSamples : copy.combinations}</th>
                    <th>{copy.distribution}</th>
                    {actions.map((a) => (
                      <th key={a.code}>{a.label}</th>
                    ))}
                    {showEquity ? <th>EQ</th> : null}
                    {showStats ? <th>EV ({fullTree?.evUnit === '奖金池百分点' ? study.prizePoolPoints : 'BB'})</th> : null}
                    {canLock ? <th>{copy.nodeLock}</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {bucketEntries.length === 0 ? (
                    <tr>
                      <td colSpan={4 + actions.length + Number(showStats) + Number(showEquity) + Number(Boolean(canLock))} class="py-6 text-center text-text-secondary">
                        {copy.noBuckets}
                      </td>
                    </tr>
                  ) : (
                    bucketEntries.map(([bucket, cell]) => (
                      <tr key={bucket} data-locked={cell.locked ? 'true' : undefined}>
                        <td class="font-semibold text-text-primary">{liveEvidence ? Number(bucket.slice(2)) + 1 : bucket}</td>
                        <td class="text-text-secondary">{liveEvidence ? copy.preflopStrength : describeOmahaBucketCategory(bucket, locale)}</td>
                        <td class="tabular-nums">{(cell.evaluationSamples ?? cell.combos).toLocaleString(locale)}</td>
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
                                aria-label={copy.lockHand(bucket)}
                                disabled={loading}
                                mix={on('click', () => onEditLock?.(bucket))}
                              >
                                {cell.locked ? copy.edit : copy.lock}
                              </button>
                              {cell.locked ? (
                                <button
                                  type="button"
                                  class="rw-btn rw-btn-sm rw-btn-outline"
                                  data-tst="plo-remove-lock"
                                  aria-label={study.unlock(bucket)}
                                  disabled={loading}
                                  mix={on('click', () => onRemoveLock?.(bucket))}
                                >
                                  {study.nodelock.unlock}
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
          </div> : null}

          {activeSpot ? <aside class="flex flex-col gap-3">
            <div class="rw-surface p-4 flex flex-col gap-2.5">
              <h2 class="text-[15px] font-semibold text-text-primary">{copy.table}</h2>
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
                    <div class="text-[11px] font-medium text-text-secondary">{copy.emptyBoard}</div>
                  )}
                </div>
                <div class="rw-felt-seat bottom-2 left-1/2 -translate-x-1/2" data-hero="true">
                  {activeSpot.actorPos} ({copy.actor}) · {activeSpot.stackBb} BB
                </div>
                <div class="rw-felt-seat top-2 left-1/2 -translate-x-1/2">
                  {activeSpot.villainPos} ({copy.opponent}) · {activeSpot.stackBb} BB
                </div>
              </div>
            </div>

            <div class="rw-surface p-4 flex flex-col gap-2 text-[12px] text-text-secondary">
              <strong class="text-[14px] text-text-primary">{copy.summary}</strong>
              <div class="flex justify-between tabular-nums">
                <span>{copy.averageEv}</span>
                <strong class="text-primary-main">
                  {activeSpot.avgEv >= 0 ? `+${activeSpot.avgEv.toFixed(2)}` : activeSpot.avgEv.toFixed(2)} bb
                </strong>
              </div>
              <div class="flex justify-between tabular-nums">
                <span>{copy.averageEq}</span>
                <strong class="text-text-primary">
                  {(activeSpot.avgEq * 100).toFixed(1)}% · {(activeSpot.avgEqr * 100).toFixed(0)}%
                </strong>
              </div>
              {activeSpot.blockers.length > 0 ? (
                <div class="pt-1 border-t border-white/10 flex flex-col gap-1">
                  <span class="text-[11px] font-medium text-text-primary">{copy.blockers}</span>
                  {activeSpot.blockers.slice(0, 4).map((b) => (
                    <div key={b.card} class="flex justify-between text-[11px] tabular-nums">
                      <strong>{b.card}</strong>
                      <span>{copy.foldDelta} {b.heroFoldDeltaPct >= 0 ? `+${b.heroFoldDeltaPct}` : b.heroFoldDeltaPct}%</span>
                      <span class="text-primary-main">
                        EV {b.evShiftBb >= 0 ? `+${b.evShiftBb.toFixed(2)}` : b.evShiftBb.toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </aside> : null}
        </div>
      </section>
    )
  }
}
