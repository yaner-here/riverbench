import { attrs, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { cards, handClass, parseRange } from '../../../data/public/poker.js'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../ui/public/dialog-utils.ts'
import { HandMatrix } from '../../../ui/public/hand-matrix.tsx'
import { WorkbenchIcon } from '../../../ui/public/icons.tsx'
import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { studyCopy } from './study-copy.ts'
import { StudySavedRangeImport } from './study-saved-range-import.tsx'
import type { NodelockEntry } from './study-types.ts'
import { type StudyMatrixView } from './study-url.ts'

function previewHoldemRange(range: string, board: string) {
  try {
    const blocked = cards(board)
    const totals = new Map<string, number>()
    const weights = new Map<string, number>()
    for (const { a, b } of parseRange('*', blocked)) {
      const hand = handClass(a, b)
      totals.set(hand, (totals.get(hand) ?? 0) + 1)
    }
    for (const { a, b, w } of parseRange(range, blocked)) {
      const hand = handClass(a, b)
      weights.set(hand, (weights.get(hand) ?? 0) + w)
    }
    for (const [hand, weight] of weights) weights.set(hand, weight / totals.get(hand)!)
    return weights
  } catch {
    return undefined
  }
}

type StudyRangeSettingsDialogProps = {
  solveUnavailable?: string
  board: string
  ranges: Readonly<Record<string, string>>
  estimatedRanges?: Readonly<Record<string, string>>
  setDialogRef: (dialog: HTMLDialogElement) => void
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
  onSolve: () => void
  setSolveButtonLabelRef?: (el: HTMLSpanElement) => void
  onReturnToStrategy: () => void
}

export function StudyRangeSettingsDialog(handle: Handle<StudyRangeSettingsDialogProps>) {
  let previewTarget = ''
  let importedPreview: { label: string; range: string } | undefined
  let cachedPreview: { range: string; board: string; result: ReturnType<typeof previewHoldemRange> } | undefined

  const selectPreviewTarget = (target: string) => {
    if (previewTarget === target && !importedPreview) return
    previewTarget = target
    importedPreview = undefined
    void handle.update()
  }

  return () => {
    const locale = getUiLocale(handle)
    const copy = studyCopy(locale)
    const {
      solveUnavailable,
      board,
      ranges,
      estimatedRanges,
      setDialogRef,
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
      onSolve,
      setSolveButtonLabelRef,
      onReturnToStrategy,
    } = handle.props
    const solveLabel = !solvingCfr ? copy.solve
      : solveProgress === undefined ? copy.solveStatus.running : copy.solving(solveProgress)
    const targets = Object.keys(ranges)
    const target = targets.includes(previewTarget) ? previewTarget : targets[0]
    const fieldLabel = (seat: string) => perSeat ? copy.seatRange(seat) : seat === 'OOP' ? copy.oopRange : copy.ipRange
    const manualRange = target && useCustomRanges ? ranges[target]?.trim() : undefined
    const estimate = target ? estimatedRanges?.[target] ?? '' : ''
    const range = importedPreview?.range ?? (manualRange || estimate)
    const previewSource = importedPreview?.label ?? (manualRange ? copy.rangePreview.manual
      : estimate === '*' ? copy.rangePreview.unacted : copy.rangePreview.estimated)
    if (estimatedRanges && (cachedPreview?.board !== board || cachedPreview.range !== range)) {
      cachedPreview = { range, board, result: previewHoldemRange(range, board) }
    }
    const preview = cachedPreview?.result
    const cellPercent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 })

    return (
      <dialog
        id="study-range-settings-dialog"
        class="rw-dialog"
        data-tst="study-range-settings-dialog"
        aria-labelledby="study-range-settings-title"
        mix={[attrs({ closedby: 'any' }), ref(setDialogRef), on('click', (event) => {
          handleDialogBackdropClick(event, () => closeTopLayerDialog(event.currentTarget))
        })]}
      >
        <div class={estimatedRanges ? 'rw-study-range-dialog' : 'rw-study-range-dialog rw-study-range-dialog--single'}>
          <header class="rw-study-range-dialog-header">
            <h2 id="study-range-settings-title" class="font-heading text-[17px] font-bold text-text-primary">{copy.rangeSettings}</h2>
            <form method="dialog">
              <button type="submit" aria-label={copy.close} class="rw-icon-btn" data-tst="study-range-settings-close">
                <WorkbenchIcon name="close" />
              </button>
            </form>
          </header>
          <div class="rw-study-range-dialog-body">
            <div class="flex min-w-0 flex-col gap-3">
              {!perSeat && onBetSizesChange ? <label class="flex flex-col gap-1">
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
                mix={[attrs({ autofocus: true }), on('click', onUseCustomRangesClick)]}
              >
                <span class="rw-study-range-switch" aria-hidden="true" />
                {copy.customRanges}
              </button>
              {onImportRange ? (
                <StudySavedRangeImport board={board} targets={targets}
                  onImport={(seat, importedRange) => {
                    selectPreviewTarget(seat)
                    onImportRange(seat, importedRange)
                  }}
                  onPreview={(selection) => {
                    importedPreview = selection
                    void handle.update()
                  }}
                />
              ) : null}
              {useCustomRanges ? (
                <div class="grid grid-cols-1 gap-2" data-tst="study-custom-range-fields">
                  {perSeat ? <p class="text-text-secondary">{rangeHelp}</p> : null}
                  {Object.entries(ranges).map(([target, range]) => (
                    <label key={target} class="flex flex-col gap-1">
                      <span class="text-text-secondary">
                        {fieldLabel(target)}
                      </span>
                      <input
                        type="text"
                        data-tst={perSeat ? 'study-custom-seat-range' : `study-custom-${target.toLowerCase()}-range`}
                        data-seat={perSeat ? target : undefined}
                        placeholder={perSeat ? copy.automaticSeatRange : undefined}
                        value={range}
                        class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                        mix={[
                          on('focus', () => selectPreviewTarget(target)),
                          on('input', (e) => {
                            onRangeChange(target, e.currentTarget.value)
                            selectPreviewTarget(target)
                          }),
                        ]}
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
            </div>
            {estimatedRanges ? (
              <section class="rw-study-range-preview" aria-labelledby="study-range-preview-title">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <h3 id="study-range-preview-title" class="font-semibold text-text-primary">{copy.rangePreview.title}</h3>
                  <select class="rw-study-range-preview-target" aria-label={copy.rangePreview.target}
                    data-tst="study-range-preview-target" value={importedPreview ? '' : target}
                    disabled={!targets.length} mix={on('change', (e) => selectPreviewTarget(e.currentTarget.value))}>
                    {importedPreview ? <option value="" disabled>{copy.rangePreview.import}</option> : null}
                    {targets.map((seat) => <option key={seat} value={seat}>{fieldLabel(seat)}</option>)}
                  </select>
                </div>
                <p class="text-text-secondary break-words" data-tst="study-range-preview-source">
                  {previewSource}
                </p>
                <HandMatrix layout="square" aria-label={copy.rangePreview.title} mix={attrs({ 'data-tst': 'study-range-preview' })} renderCell={(hand) => {
                  const weight = preview?.get(hand) ?? 0
                  return <div key={hand} class="rw-matrix-cell" data-preview-hand={hand} data-range-weight={weight}
                    title={`${hand} · ${cellPercent.format(weight)}`} style={{ '--range-weight': String(weight) }}>
                    <span>{hand}</span>
                    <span class="rw-study-range-cell-weight"> {cellPercent.format(weight)}</span>
                  </div>
                }} />
                <p class={preview ? 'text-text-secondary' : 'text-error-light'} role="status">
                  {preview ? copy.rangePreview.legend(preview.size) : copy.rangePreview.invalid}
                </p>
              </section>
            ) : null}
          </div>
          <footer class="rw-study-range-dialog-footer">
            {solveUnavailable ? (
              <p id="study-range-settings-reason" class="text-text-secondary">{solveUnavailable}</p>
            ) : null}
            <div class="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                data-tst="cfr_solve_btn"
                class="rw-btn rw-btn-sm rw-btn-primary"
                disabled={Boolean(solveUnavailable)}
                aria-describedby={solveUnavailable ? 'study-range-settings-reason' : undefined}
                mix={on('click', (event) => {
                  closeTopLayerDialog(event.currentTarget.closest('dialog') ?? undefined)
                  onSolve()
                })}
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
                  mix={on('click', (event) => {
                    closeTopLayerDialog(event.currentTarget.closest('dialog') ?? undefined)
                    onReturnToStrategy()
                  })}
                >
                  {copy.returnToStrategy}
                </button>
              ) : null}
            </div>
          </footer>
        </div>
      </dialog>
    )
  }
}
