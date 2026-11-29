import { on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { CardMini } from '../../../ui/public/icons.tsx'
import type { GtoGameMode } from '../../../data/public/gto-library-types.ts'
import type { CustomSolveDraft, SavedSpotItem } from './study-types.ts'
import type { SpotSolutionModel } from '../../../data/public/spot-solution.ts'
import { StudySolveStatus } from './study-solve-status.tsx'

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
  onOpenSolverSettings?: () => void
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
  return () => {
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
      onOpenSolverSettings,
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
            <strong class="text-text-primary">{activeModeObj.name}</strong>
            <span class="rounded bg-paper-elevation4 px-1.5 py-0.5 text-[11px] font-semibold text-primary-main tabular-nums">
              {depth}bb
            </span>
            <span class="text-[11px] text-text-secondary">改变 ▾</span>
          </button>

          {/* Board Card Picker Trigger */}
          <button
            type="button"
            data-tst="board_picker_opener"
            aria-label="选择公共牌"
            disabled={!controlsReady}
            class="flex items-center gap-1 rounded-md border border-white/10 bg-paper-elevation2 px-2 py-1 hover:border-primary-main/40"
            mix={on('click', () => openBoardPicker())}
          >
            {boardCardsList.length > 0 ? (
              boardCardsList.map((c) => <CardMini key={c.code} rank={c.rank} suit={c.suit} />)
            ) : (
              <span class="text-[11px] text-text-secondary px-1">翻前 · 选择公共牌 +</span>
            )}
          </button>

          <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" data-tst="study-solver-settings-open"
            aria-haspopup="dialog" aria-controls="study-solver-settings-dialog" disabled={!onOpenSolverSettings}
            mix={on('click', () => onOpenSolverSettings?.())}>
            求解设置
          </button>

          <button
            type="button"
            disabled={!controlsReady}
            class="rw-btn rw-btn-sm rw-btn-outline"
            mix={on('click', onOpenSavedSpots)}
          >
            ★ 收藏场景 ({savedSpots.length})
          </button>

          {showDecisionDetails ? (
            <button type="button" data-tst="study-export-range" class="rw-btn rw-btn-sm rw-btn-outline" mix={on('click', openRangeExport)}>
              复制/导出范围
            </button>
          ) : null}
        </div>

        {customDraft.locks.length > 0 && !spot.fullTreeEvidence && !fullTreeSolving ? (
          <span class="rw-badge-new border-[var(--clr-yellow)] text-[var(--clr-yellow)]">
            已锁定 {customDraft.locks.length} 组
          </span>
        ) : null}
        <div class="rw-study-solve-status" data-tst="study-solve-header">
          {!statusMessage && spot.solvedInBrowser && spot.solverEngine === 'cpp17' ? (
            <StudySolveStatus spot={spot} />
          ) : (
            <span role="status" data-tst="study-solve-status" class="min-w-0 break-words text-right text-text-secondary">
              {statusMessage || formatStrategySource(spot)}
            </span>
          )}
          {solvingCfr || showSolveProgress ? <div class="flex shrink-0 items-center gap-2">
            {showSolveProgress ? <>
            <div
              role="progressbar"
              aria-label="浏览器求解进度"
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
                mix={on('click', () => cancelActiveCfr(fullTreeSolving ? '已停止全树求解' : livePreflopSampling ? '已停止实时采样' : '已取消浏览器 CFR 求解'))}
              >
                停止
              </button>
            ) : null}
          </div> : null}
        </div>

        {showDecisionDetails && !multiwayPreflop && spot.sampleEvidence?.conditionalStatsAvailable !== false ? (
          <div class="flex flex-wrap items-center gap-2">
            <a href={practiceHref} data-tst="shrtbtn_practice_spot" class="rw-btn rw-btn-md rw-btn-primary">
              练习这个场景
            </a>
          </div>
        ) : null}
      </div>
    )
  }
}
