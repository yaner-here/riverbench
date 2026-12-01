import { on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { studyCopy } from './study-copy.ts'
import { StudySavedRangeImport } from './study-saved-range-import.tsx'
import type { NodelockEntry } from './study-types.ts'
import { type StudyMatrixView } from './study-url.ts'

type StudyCustomSettingsProps = {
  solveUnavailable?: string
  board: string
  ranges: Readonly<Record<string, string>>
  perSeat: boolean
  rangeHelp?: string
  onRangeChange: (target: string, range: string) => void
  locks: readonly NodelockEntry[]
  betSizesText?: string
  unmodeledComboWeight?: number
  useCustomRanges: boolean
  removeNodelock: (hand: string) => void | Promise<void>
  solvingCfr: boolean
  solveProgress?: number
  view: StudyMatrixView | 'custom'
  onBetSizesChange?: (value: string) => void
  onUseCustomRangesClick: () => void
  onImportRange?: (target: string, range: string) => void
  fullTreeSelected: boolean
  onSolve: () => void
  setSolveButtonLabelRef?: (el: HTMLSpanElement) => void
  onReturnToStrategy: () => void
}

export function StudyCustomSettings(handle: Handle<StudyCustomSettingsProps>) {
  return () => {
    const locale = getUiLocale(handle)
    const copy = studyCopy(locale)
    const {
      solveUnavailable,
      board,
      ranges,
      perSeat,
      rangeHelp = copy.seatRangeHelp,
      onRangeChange,
      locks,
      betSizesText,
      unmodeledComboWeight = 0,
      useCustomRanges,
      removeNodelock,
      solvingCfr,
      solveProgress,
      view,
      onBetSizesChange,
      onUseCustomRangesClick,
      onImportRange,
      fullTreeSelected,
      onSolve,
      setSolveButtonLabelRef,
      onReturnToStrategy,
    } = handle.props
    const solveLabel = !solvingCfr ? copy.solve
      : solveProgress === undefined ? copy.solveStatus.running : copy.solving(solveProgress)

    return (
      <details class="rw-surface-2" data-tst="study-custom-settings">
        <summary class="rw-study-matrix-card-heading">{copy.customSettings}</summary>
        <div class="rw-study-matrix-card-body flex min-w-0 flex-col gap-2 text-[12px]">
          {!perSeat && onBetSizesChange && (!fullTreeSelected || useCustomRanges) ? <label class="flex flex-col gap-1">
            <span class="text-text-secondary">{copy.betSizes}</span>
            <input
              type="text"
              value={betSizesText}
              class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
              mix={on('input', (e) => onBetSizesChange(e.currentTarget.value))}
            />
          </label> : null}

          <button
            type="button"
            role="switch"
            aria-checked={useCustomRanges}
            data-tst="study-custom-ranges-toggle"
            class="flex items-center gap-2 self-start text-text-primary"
            mix={on('click', onUseCustomRangesClick)}
          >
            <span class="rw-study-range-switch" aria-hidden="true" />
            {copy.customRanges}
          </button>
          {onImportRange ? <StudySavedRangeImport board={board} targets={Object.keys(ranges)} onImport={onImportRange} /> : null}
          {useCustomRanges && fullTreeSelected && !perSeat ? (
            <p class="text-text-secondary">
              {locale === 'zh'
                ? '自定义范围使用双人 Compact 或单街 CFR+ 求解。'
                : 'Custom ranges use a heads-up Compact or single-street CFR+ solve.'}
            </p>
          ) : null}
          {useCustomRanges ? (
            <div class="grid grid-cols-1 gap-2" data-tst="study-custom-range-fields">
              {perSeat ? <p class="text-text-secondary">{rangeHelp}</p> : null}
              {Object.entries(ranges).map(([target, range]) => (
                <label key={target} class="flex flex-col gap-1">
                  <span class="text-text-secondary">
                    {perSeat ? copy.seatRange(target) : target === 'OOP' ? copy.oopRange : copy.ipRange}
                  </span>
                  <input
                    type="text"
                    data-tst={perSeat ? 'study-custom-seat-range' : `study-custom-${target.toLowerCase()}-range`}
                    data-seat={perSeat ? target : undefined}
                    placeholder={perSeat ? copy.automaticSeatRange : undefined}
                    value={range}
                    class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                    mix={on('input', (e) => onRangeChange(target, e.currentTarget.value))}
                  />
                </label>
              ))}
            </div>
          ) : (
            <span class="text-text-secondary">
              {perSeat ? copy.estimatedSeatRanges : copy.estimatedRange(unmodeledComboWeight * 100)}
            </span>
          )}

          {locks.length > 0 ? (
            <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span class="text-text-secondary">{copy.lockedNodes}</span>
              {locks.map((l) => (
                <span
                  key={l.hand}
                  class="inline-flex items-center gap-1.5 rounded border border-[var(--clr-yellow)] px-2 py-0.5 bg-paper-elevation3"
                >
                  <strong>🔒 {l.hand}</strong>
                  <button
                    type="button"
                    class="text-text-secondary hover:text-text-primary"
                    aria-label={copy.unlock(l.hand)}
                    mix={on('click', () => {
                      void removeNodelock(l.hand)
                    })}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-tst="cfr_solve_btn"
              class="rw-btn rw-btn-sm rw-btn-primary"
              disabled={Boolean(solveUnavailable)}
              aria-describedby={solveUnavailable ? 'study-custom-settings-reason' : undefined}
              mix={on('click', onSolve)}
            >
              <span
                mix={setSolveButtonLabelRef ? ref(setSolveButtonLabelRef) : undefined}
              >
                {solveLabel}
              </span>
            </button>
            {view === 'custom' ? (
              <button
                type="button"
                data-tst="study-return-to-library"
                class="rw-btn rw-btn-sm rw-btn-outline"
                mix={on('click', onReturnToStrategy)}
              >
                {copy.returnToStrategy}
              </button>
            ) : null}
          </div>
          {solveUnavailable ? (
            <p id="study-custom-settings-reason" class="text-text-secondary">{solveUnavailable}</p>
          ) : null}
        </div>
      </details>
    )
  }
}
