import { studyGameModeName } from '../game-modes/copy.ts'
import { on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { CardMini } from '../../../../ui/public/icons.tsx'
import type { GtoGameMode } from '../../../../data/public/gto-library-types.ts'
import type { CustomSolveDraft } from '../solver/nodelock.ts'
import type { SavedSpotItem } from './saved-spot.ts'
import type { SpotSolutionModel } from '../../../../data/public/spot-solution.ts'
import { getUiLocale } from '../../../../ui/public/i18n/locale-scope.tsx'
import { studyCopy } from '../copy.ts'
import { StudyNashConvStatus, StudySolveStatus } from '../solver/solve-status.tsx'

type StudySpotBarProps = {
  activeModeObj: GtoGameMode
  controlsReady: boolean
  depth: string
  openBoardPicker: (slotOverride?: number) => void
  boardCardsList: { rank: string; suit: 's' | 'h' | 'd' | 'c'; code: string; }[]
  savedSpots: SavedSpotItem[]
  showDecisionDetails: boolean
  openRangeExport: () => void
  customDraft: CustomSolveDraft
  statusMessage: string
  formatStrategySource: (spot: SpotSolutionModel) => string
  spot: SpotSolutionModel
  currentSpot?: SpotSolutionModel
  waitingForSpot: boolean
  onOpenSolverSettings?: () => void
  onOpenRangeSettings?: () => void
  onCopySpot?: () => Promise<boolean>
  multiwayPreflop: boolean
  displayedProgress: number
  showSolveProgress: boolean
  solvingCfr: boolean
  livePreflopSampling: boolean
  fullTreeSolving: boolean
  cancelActiveCfr: (nextStatus?: string) => void
  practiceHref: string
  onOpenGameModeDialog: () => void
  onOpenSavedSpots: () => void
  setProgressBarRef: (el: HTMLDivElement) => void
  setProgressLabelRef: (el: HTMLSpanElement) => void
}

export function StudySpotBar(handle: Handle<StudySpotBarProps>) {
  let copyFeedback: { spot: SpotSolutionModel; ok: boolean } | undefined
  let copyFeedbackTimer: number | undefined
  let copyAttempt = 0

  return () => {
    const locale = getUiLocale(handle)
    const copy = studyCopy(locale)
    const {
      activeModeObj,
      controlsReady,
      depth,
      openBoardPicker,
      boardCardsList,
      savedSpots,
      showDecisionDetails,
      openRangeExport,
      customDraft,
      statusMessage,
      formatStrategySource,
      spot,
      currentSpot,
      waitingForSpot,
      onOpenSolverSettings,
      onOpenRangeSettings,
      onCopySpot,
      multiwayPreflop,
      displayedProgress,
      showSolveProgress,
      solvingCfr,
      livePreflopSampling,
      fullTreeSolving,
      cancelActiveCfr,
      practiceHref,
      onOpenGameModeDialog,
      onOpenSavedSpots,
      setProgressBarRef,
      setProgressLabelRef,
    } = handle.props
    const pending = waitingForSpot || solvingCfr

    return (
      <div class="rw-spot-bar">
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-tst="gmf_selector_opener"
            disabled={!controlsReady}
            class="rw-surface-2 flex items-center gap-2 px-2.5 py-1 text-[12px] hover:border-primary-main/40"
            mix={on('click', onOpenGameModeDialog)}
          >
            <span
              class="rw-badge-new"
              style={{
                borderColor:
                  activeModeObj.format === 'Cash'
                    ? 'var(--clr-cash)'
                    : activeModeObj.format === 'Mtt'
                      ? 'var(--clr-mtt)'
                      : activeModeObj.format === 'Spins'
                        ? 'var(--clr-spins)'
                        : 'var(--clr-husng)',
                color:
                  activeModeObj.format === 'Cash'
                    ? 'var(--clr-cash)'
                    : activeModeObj.format === 'Mtt'
                      ? 'var(--clr-mtt)'
                      : activeModeObj.format === 'Spins'
                        ? 'var(--clr-spins)'
                        : 'var(--clr-husng)',
              }}
            >
              {activeModeObj.format}
            </span>
            <strong class="text-text-primary">{studyGameModeName(activeModeObj, locale)}</strong>
            <span class="rounded bg-paper-elevation4 px-1.5 py-0.5 text-[11px] font-semibold text-primary-main tabular-nums">
              {depth}bb
            </span>
            <span class="text-[11px] text-text-secondary">{copy.changeGame} ▾</span>
          </button>

          {/* Board Card Picker Trigger */}
          <button
            type="button"
            data-tst="board_picker_opener"
            aria-label={copy.chooseBoard}
            disabled={!controlsReady}
            class="flex items-center gap-1 rounded-md border border-white/10 bg-paper-elevation2 px-2 py-1 hover:border-primary-main/40"
            mix={on('click', () => openBoardPicker())}
          >
            {boardCardsList.length > 0 ? (
              boardCardsList.map((c) => <CardMini key={c.code} rank={c.rank} suit={c.suit} />)
            ) : (
              <span class="text-[11px] text-text-secondary px-1">{copy.preflopChooseBoard}</span>
            )}
          </button>

          <button type="button" class="rw-btn rw-btn-md rw-btn-primary" data-tst="study-solver-settings-open"
            aria-haspopup="dialog" aria-controls="study-solver-settings-dialog" disabled={!onOpenSolverSettings}
            mix={on('click', () => onOpenSolverSettings?.())}>
            {copy.solverSettings}
          </button>
          <button type="button" class="rw-btn rw-btn-md rw-btn-primary" data-tst="study-range-settings-open"
            aria-haspopup="dialog" aria-controls="study-range-settings-dialog" disabled={!onOpenRangeSettings}
            mix={on('click', () => onOpenRangeSettings?.())}>
            {copy.rangeSettings}
          </button>
          <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" data-tst="study-copy-spot"
            disabled={!onCopySpot || pending} mix={on('click', async () => {
              if (!onCopySpot) return
              const attempt = ++copyAttempt
              const ok = await onCopySpot()
              if (handle.signal.aborted || attempt !== copyAttempt) return
              copyFeedback = { spot, ok }
              void handle.update()
              window.clearTimeout(copyFeedbackTimer)
              copyFeedbackTimer = window.setTimeout(() => {
                copyFeedback = undefined
                if (!handle.signal.aborted) void handle.update()
              }, 3000)
            })}>
            {copy.copySpot}
          </button>
          <span role="status" class="text-[11px] text-text-secondary" data-tst="study-copy-spot-status">
            {!pending && copyFeedback?.spot === spot ? (copyFeedback.ok ? copy.copyDone : copy.copySpotFailed) : ''}
          </span>

          <button
            type="button"
            disabled={!controlsReady}
            class="rw-btn rw-btn-sm rw-btn-outline"
            mix={on('click', onOpenSavedSpots)}
          >
            ★ {copy.savedSpots} ({savedSpots.length})
          </button>

          {showDecisionDetails ? (
            <button type="button" data-tst="study-export-range" class="rw-btn rw-btn-sm rw-btn-outline" mix={on('click', openRangeExport)}>
              {copy.exportRange}
            </button>
          ) : null}
        </div>

        {customDraft.locks.length > 0 && !spot.fullTreeEvidence && !fullTreeSolving ? (
          <span class="rw-badge-new border-[var(--clr-yellow)] text-[var(--clr-yellow)]">
            {copy.lockedGroups(customDraft.locks.length)}
          </span>
        ) : null}
        <div class="rw-study-solve-status" data-tst="study-solve-header">
          {!pending && !statusMessage && currentSpot?.solvedInBrowser && currentSpot.solverEngine === 'cpp17' ? (
            <StudySolveStatus spot={currentSpot} />
          ) : (
            <span role="status" data-tst="study-solve-status" class="min-w-0 break-words text-right text-text-secondary">
              {statusMessage || formatStrategySource(spot)}
            </span>
          )}
          <StudyNashConvStatus spot={currentSpot} pending={pending} />
          {solvingCfr || showSolveProgress ? <div class="flex shrink-0 items-center gap-2">
            {showSolveProgress ? <>
            <div
              role="progressbar"
              aria-label={copy.solveProgress}
              aria-valuenow={displayedProgress}
              class="rw-study-solve-progress"
              style={{ '--study-solve-progress': `${displayedProgress}%` }}
              mix={ref(setProgressBarRef)}
            />
            <span
              class="w-8 text-right font-semibold text-primary-main tabular-nums"
              aria-hidden="true"
              data-tst="study-solve-progress-value"
              mix={ref(setProgressLabelRef)}
            >
              {`${displayedProgress}%`}
            </span>
            </> : null}
            {solvingCfr ? (
              <button
                type="button"
                data-tst="study-stop-solve"
                class="rounded border border-white/15 px-1.5 py-0.5 text-[10px] text-text-secondary hover:border-white/30 hover:text-text-primary"
                mix={on('click', () => cancelActiveCfr(fullTreeSolving ? copy.stoppedFullTree : livePreflopSampling ? copy.stoppedSampling : copy.stoppedBrowserCfr))}
              >
                {copy.stop}
              </button>
            ) : null}
          </div> : null}
        </div>

        {showDecisionDetails && !multiwayPreflop && spot.sampleEvidence?.conditionalStatsAvailable !== false ? (
          <div class="flex flex-wrap items-center gap-2">
            <a href={practiceHref} data-tst="shrtbtn_practice_spot" class="rw-btn rw-btn-md rw-btn-primary">
              {copy.practiceSpot}
            </a>
          </div>
        ) : null}
      </div>
    )
  }
}
