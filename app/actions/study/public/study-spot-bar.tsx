import { on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { CardMini } from '../../../ui/public/icons.tsx'
import { type CustomSolveDraft, type GameModeItem, type SavedSpotItem, type SpotSolutionModel } from './study-types.ts'

type StudySpotBarProps = {
  activeModeObj: GameModeItem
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
  multiwayPreflop: boolean
  displayedProgress: number
  solvingCfr: boolean
  cancelActiveCfr: (nextStatus?: string) => void
  practiceHref: string
  onOpenGameModeDialog: () => void
  onSelectPreflopDepth: (depth: string) => void
  onOpenSavedSpots: () => void
  setProgressBarRef: (el: HTMLDivElement) => void
  setProgressLabelRef: (el: HTMLSpanElement) => void
}

export function StudySpotBar(handle: Handle<StudySpotBarProps>) {
  return () => {
    const {
      activeModeObj,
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
      multiwayPreflop,
      displayedProgress,
      solvingCfr,
      cancelActiveCfr,
      practiceHref,
      onOpenGameModeDialog,
      onSelectPreflopDepth,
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

          {activeModeObj.preflopDepths?.length ? (
            <select
              aria-label="翻前筹码深度"
              data-tst="study-preflop-depth"
              class="rw-surface-2 rounded px-2 py-1 text-xs text-text-primary"
              value={boardCardsList.length || !activeModeObj.preflopDepths.includes(Number(depth)) ? '' : depth}
              mix={on('change', (event) => onSelectPreflopDepth(event.currentTarget.value))}
            >
              <option value="" disabled>翻前深度</option>
              {activeModeObj.preflopDepths.map((choice) => (
                <option key={choice} value={String(choice)}>{choice} bb</option>
              ))}
            </select>
          ) : null}

          {/* Board Card Picker Trigger */}
          <button
            type="button"
            data-tst="board_picker_opener"
            aria-label="选择公共牌"
            class="flex items-center gap-1 rounded-md border border-white/10 bg-paper-elevation2 px-2 py-1 hover:border-primary-main/40"
            mix={on('click', () => openBoardPicker())}
          >
            {boardCardsList.length > 0 ? (
              boardCardsList.map((c) => <CardMini key={c.code} rank={c.rank} suit={c.suit} />)
            ) : (
              <span class="text-[11px] text-text-secondary px-1">翻前 · 选择公共牌 +</span>
            )}
          </button>

          <button
            type="button"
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

        {customDraft.locks.length > 0 ? (
          <span class="rw-badge-new border-[var(--clr-yellow)] text-[var(--clr-yellow)]">
            已锁定 {customDraft.locks.length} 组
          </span>
        ) : null}
        <div class="rw-study-solve-status" data-tst="study-solve-header">
          <span role="status" data-tst="study-solve-status" class="min-w-0 break-words text-right text-text-secondary">
            {statusMessage || formatStrategySource(spot)}
          </span>
          {!multiwayPreflop || solvingCfr ? <div class="flex shrink-0 items-center gap-2">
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
            {solvingCfr ? (
              <button
                type="button"
                data-tst="study-stop-solve"
                class="rounded border border-white/15 px-1.5 py-0.5 text-[10px] text-text-secondary hover:border-white/30 hover:text-text-primary"
                mix={on('click', () => cancelActiveCfr('已取消浏览器 CFR 求解'))}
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
