import { on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { studyCopy } from './study-copy.ts'
import { StudySavedRangeImport } from './study-saved-range-import.tsx'
import { type CustomSolveDraft } from './study-types.ts'
import { type StudyMatrixView } from './study-url.ts'

type StudyCustomSettingsProps = {
  unavailableReason?: string
  onDraftChange: (patch: Partial<CustomSolveDraft>) => void
  customDraft: CustomSolveDraft
  boardError: boolean
  betSizesText: string
  unmodeledComboWeight: number
  useCustomRanges: boolean
  removeNodelock: (hand: string) => Promise<void>
  solvingCfr: boolean
  solveProgress: number
  view: StudyMatrixView | 'custom'
  onBetSizesChange: (value: string) => void
  onUseCustomRangesClick: () => void
  onImportRange: (side: 'OOP' | 'IP', range: string) => void
  fullTreeSelected: boolean
  onSolve: () => Promise<boolean>
  setSolveButtonLabelRef: (el: HTMLSpanElement) => void
  onReturnToStrategy: () => void
}

export function StudyCustomSettings(handle: Handle<StudyCustomSettingsProps>) {
  let boardInput: HTMLInputElement | undefined
  return () => {
    const locale = getUiLocale(handle)
    const copy = studyCopy(locale)
    const {
      unavailableReason,
      onDraftChange,
      customDraft,
      boardError,
      betSizesText,
      unmodeledComboWeight,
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

    if (unavailableReason) {
      return (
        <div class="rw-surface-2" data-tst="study-custom-settings">
          <button
            type="button"
            class="rw-study-matrix-card-heading w-full text-left"
            aria-describedby="study-custom-settings-reason"
            disabled
          >
            {copy.customSettings}
          </button>
          <p id="study-custom-settings-reason" class="rw-study-matrix-card-body text-[12px] text-text-secondary">
            {unavailableReason}
          </p>
        </div>
      )
    }

    return (
      <details class="rw-surface-2" data-tst="study-custom-settings">
        <summary class="rw-study-matrix-card-heading">{copy.customSettings}</summary>
        <div class="rw-study-matrix-card-body flex min-w-0 flex-col gap-2 text-[12px]">
          <div class="grid grid-cols-2 gap-2">
            <div class="flex min-w-0 flex-col gap-1">
              <label class="flex flex-col gap-1">
                <span class="text-text-secondary">{copy.board}</span>
                <input
                  type="text"
                  data-tst="study-custom-board"
                  value={customDraft.board}
                  aria-invalid={boardError}
                  aria-describedby={boardError ? 'study-custom-board-error' : undefined}
                  class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                  mix={[
                    ref((el) => { boardInput = el }),
                    on('input', (e) => onDraftChange({ board: e.currentTarget.value })),
                  ]}
                />
              </label>
              {boardError ? (
                <span id="study-custom-board-error" class="text-error-light">{copy.invalidBoard}</span>
              ) : null}
            </div>
            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">{copy.pot}</span>
              <input
                type="number"
                step="0.5"
                value={String(customDraft.pot)}
                class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                mix={on('input', (e) => onDraftChange({ pot: Math.max(1, Number(e.currentTarget.value) || 14.5) }))}
              />
            </label>
            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">{copy.effectiveStack}</span>
              <input
                type="number"
                step="1"
                value={String(customDraft.stack)}
                class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                mix={on('input', (e) => onDraftChange({ stack: Math.max(2, Number(e.currentTarget.value) || 23) }))}
              />
            </label>
            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">{copy.actingPlayer}</span>
              <select
                class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary"
                mix={on('change', (e) => onDraftChange({ actor: e.currentTarget.value === 'IP' ? 'IP' : 'OOP' }))}
              >
                <option value="OOP" selected={customDraft.actor === 'OOP'}>{copy.oop}</option>
                <option value="IP" selected={customDraft.actor === 'IP'}>{copy.ip}</option>
              </select>
            </label>
            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">{copy.betSizes}</span>
              <input
                type="text"
                value={betSizesText}
                class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                mix={on('input', (e) => onBetSizesChange(e.currentTarget.value))}
              />
            </label>
            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">{copy.facingBet}</span>
              <input
                type="number"
                step="0.5"
                value={String(customDraft.facingBetBb)}
                class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                mix={on('input', (e) => onDraftChange({ facingBetBb: Math.max(0, Number(e.currentTarget.value) || 0) }))}
              />
            </label>
          </div>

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
          <StudySavedRangeImport board={customDraft.board} disabled={solvingCfr} onImport={onImportRange} />
          {useCustomRanges && fullTreeSelected ? (
            <p class="text-text-secondary">
              {locale === 'zh'
                ? '自定义范围使用双人 Compact 或单街 CFR+ 求解。'
                : 'Custom ranges use a heads-up Compact or single-street CFR+ solve.'}
            </p>
          ) : null}
          {useCustomRanges ? (
            <div class="grid grid-cols-1 gap-2" data-tst="study-custom-range-fields">
              <label class="flex flex-col gap-1">
                <span class="text-text-secondary">{copy.oopRange}</span>
                <input
                  type="text"
                  data-tst="study-custom-oop-range"
                  value={customDraft.oopRange}
                  class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                  mix={on('input', (e) => onDraftChange({ oopRange: e.currentTarget.value }))}
                />
              </label>
              <label class="flex flex-col gap-1">
                <span class="text-text-secondary">{copy.ipRange}</span>
                <input
                  type="text"
                  data-tst="study-custom-ip-range"
                  value={customDraft.ipRange}
                  class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                  mix={on('input', (e) => onDraftChange({ ipRange: e.currentTarget.value }))}
                />
              </label>
            </div>
          ) : (
            <span class="text-text-secondary">
              {copy.estimatedRange(unmodeledComboWeight * 100)}
            </span>
          )}

          {customDraft.locks.length > 0 ? (
            <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span class="text-text-secondary">{copy.lockedNodes}</span>
              {customDraft.locks.map((l) => (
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
              mix={on('click', async () => {
                if (!(await onSolve())) boardInput?.focus()
              })}
            >
              <span
                mix={ref(setSolveButtonLabelRef)}
              >
                {solvingCfr ? copy.solving(solveProgress) : copy.solve}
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
        </div>
      </details>
    )
  }
}
