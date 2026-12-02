import { attrs, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { cards, handClass, parseRange } from '../../../data/public/poker.js'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../ui/public/dialog-utils.ts'
import { HandMatrix } from '../../../ui/public/hand-matrix.tsx'
import { WorkbenchIcon } from '../../../ui/public/icons.tsx'
import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { studyCopy } from './study-copy.ts'
import { StudyRangeOverview, type RangeSelection, type StudyRangeOverviewData } from './study-range-overview.tsx'
import { StudySavedRangeImport } from './study-saved-range-import.tsx'
import type { NodelockEntry } from './study-types.ts'
import { type StudyMatrixView } from './study-url.ts'

function rangeBoardCounts(board: string) {
  const blocked = cards(board)
  const totals = new Map<string, number>()
  for (const { a, b } of parseRange('*', blocked)) {
    const hand = handClass(a, b)
    totals.set(hand, (totals.get(hand) ?? 0) + 1)
  }
  return { blocked, totals }
}

function previewHoldemRange(range: string, { blocked, totals }: ReturnType<typeof rangeBoardCounts>) {
  if (range === '*') return new Map([...totals.keys()].map((hand) => [hand, 1]))
  const weights = new Map<string, number>()
  for (const { a, b, w } of parseRange(range, blocked)) {
    const hand = handClass(a, b)
    weights.set(hand, (weights.get(hand) ?? 0) + w)
  }
  for (const [hand, weight] of weights) weights.set(hand, weight / totals.get(hand)!)
  return weights
}

type StudyRangeSettingsDialogProps = {
  solveUnavailable?: string
  seatInputs?: { seats: readonly string[]; drafts: Record<string, string> }
  getOverview?: () => StudyRangeOverviewData
  setOpen: (open: () => void) => void
  perSeat: boolean
  rangeHelp?: string
  locks: readonly NodelockEntry[]
  betSizesText?: string
  unmodeledComboWeight?: number
  customRanges: { enabled: boolean }
  removeNodelock: (hand: string) => void | Promise<void>
  solvingCfr: boolean
  solveProgress?: number
  view: StudyMatrixView | 'custom'
  onBetSizesChange?: (value: string) => void
  onSolve: () => void
  setSolveButtonLabelRef?: (el: HTMLSpanElement) => void
  onReturnToStrategy: () => void
}

export function StudyRangeSettingsDialog(handle: Handle<StudyRangeSettingsDialogProps>) {
  let mounted = false
  let dialog: HTMLDialogElement | undefined
  let selection: RangeSelection | undefined
  let importedPreview: { label: string; range: string } | undefined
  let editor: HTMLInputElement | undefined
  const dialogRef = ref<HTMLDialogElement>((element) => { dialog = element })
  const editorRef = ref<HTMLInputElement>((element) => { editor = element })
  const boards = new Map<string, ReturnType<typeof rangeBoardCounts>>()
  const previews = new Map<string, ReturnType<typeof previewHoldemRange> | undefined>()

  const open = async () => {
    if (handle.signal.aborted || dialog?.open) return
    if (!dialog) {
      mounted = true
      await handle.update()
    }
    if (dialog?.isConnected && !dialog.open) dialog.showModal()
  }
  handle.queueTask((signal) => {
    if (!signal.aborted) handle.props.setOpen(open)
  })

  const selectRange = (next: RangeSelection, focus = false) => {
    selection = next
    importedPreview = undefined
    void handle.update()
    if (focus) handle.queueTask((signal) => { if (!signal.aborted) editor?.focus() })
  }
  const getWeights = (range: string, board: string) => {
    const key = `${board}|${range}`
    if (!previews.has(key)) {
      if (previews.size >= 96) {
        previews.clear()
        boards.clear()
      }
      try {
        const counts = boards.get(board) ?? rangeBoardCounts(board)
        boards.set(board, counts)
        previews.set(key, previewHoldemRange(range, counts))
      } catch {
        previews.set(key, undefined)
      }
    }
    return previews.get(key)
  }

  return () => {
    if (!mounted) return null
    const locale = getUiLocale(handle)
    const copy = studyCopy(locale)
    const {
      solveUnavailable,
      seatInputs,
      getOverview,
      perSeat,
      rangeHelp = copy.seatRangeHelp,
      locks,
      betSizesText,
      unmodeledComboWeight = 0,
      customRanges,
      removeNodelock,
      solvingCfr,
      solveProgress,
      view,
      onBetSizesChange,
      onSolve,
      setSolveButtonLabelRef,
      onReturnToStrategy,
    } = handle.props
    const overview = getOverview?.()
    const useCustomRanges = customRanges.enabled
    const solveLabel = !solvingCfr ? copy.solve
      : solveProgress === undefined ? copy.solveStatus.running : copy.solving(solveProgress)
    const selected = overview && (selection && overview.seats.includes(selection.seat) ? selection : {
      street: overview.street, seat: overview.actor ?? overview.seats[0]!,
    })
    const selectedBoard = overview?.rows.find(({ street }) => street === selected?.street)?.board ?? ''
    const editRange = (seat: string, range: string) => {
      if (!overview || !selected) return
      importedPreview = undefined
      overview.onEdit(selected.street, seat, range)
      customRanges.enabled = true
      void handle.update()
    }
    const fieldLabel = (seat: string) => perSeat ? copy.seatRange(seat) : seat === 'OOP' ? copy.oopRange : copy.ipRange
    const draft = selected ? overview?.drafts[selected.street][selected.seat] ?? '' : ''
    const manualRange = draft.trim()
    const estimate = selected ? overview?.estimates[selected.seat] ?? '' : ''
    const range = importedPreview?.range ?? (manualRange || estimate)
    const estimatedSource = estimate === '*' ? copy.rangePreview.unacted : copy.rangePreview.estimated
    const manualSource = useCustomRanges ? copy.rangePreview.manual : copy.rangePreview.manualOff
    const previewSource = importedPreview?.label ?? (manualRange ? manualSource : estimatedSource)
    const preview = selected ? getWeights(range, selectedBoard) : undefined
    const cellPercent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 })
    const percentages = new Map<number, string>()

    return (
      <dialog
        id="study-range-settings-dialog"
        class="rw-dialog"
        data-tst="study-range-settings-dialog"
        aria-labelledby="study-range-settings-title"
        mix={[attrs({ closedby: 'any' }), dialogRef, on('close', () => {
          if (!selection && !importedPreview) return
          selection = undefined
          importedPreview = undefined
          void handle.update()
        }), on('click', (event) => {
          handleDialogBackdropClick(event, () => closeTopLayerDialog(event.currentTarget))
        })]}
      >
        <div class={overview ? 'rw-study-range-dialog rw-study-range-dialog--overview' : 'rw-study-range-dialog rw-study-range-dialog--single'}>
          <header class="rw-study-range-dialog-header">
            <h2 id="study-range-settings-title" class="font-heading text-[17px] font-bold text-text-primary">{copy.rangeSettings}</h2>
            <form method="dialog">
              <button type="submit" aria-label={copy.close} class="rw-icon-btn" data-tst="study-range-settings-close">
                <WorkbenchIcon name="close" />
              </button>
            </form>
          </header>
          {overview && selected ? <StudyRangeOverview data={overview} selected={selected} useCustomRanges={useCustomRanges}
            getWeights={getWeights} onSelect={(next) => selectRange(next, true)}
            onSelectStreet={(street) => {
              if (street !== selected.street) selectRange({ street, seat: selected.seat })
            }} /> : null}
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
                mix={[attrs({ autofocus: true }), on('click', () => {
                  customRanges.enabled = !customRanges.enabled
                  void handle.update()
                })]}
              >
                <span class="rw-study-range-switch" aria-hidden="true" />
                {copy.customRanges}
              </button>
              {overview && selected ? (
                <>
                  <label class="flex flex-col gap-1">
                    <span class="text-text-secondary">{copy.streets[selected.street]} · {copy.seatRange(selected.seat)}</span>
                    <input type="text" data-tst="study-street-range-input" data-street={selected.street} data-seat={selected.seat}
                      value={draft} placeholder={copy.automaticSeatRange}
                      class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                      mix={[editorRef, on('input', (event) => {
                        editRange(selected.seat, event.currentTarget.value)
                      })]}
                    />
                  </label>
                  <p class="text-text-secondary">{copy.seatRangeHelp}</p>
                  <StudySavedRangeImport board={selectedBoard} targets={overview.seats} preferredTarget={selected.seat}
                    onImport={(seat, importedRange) => {
                      selectRange({ street: selected.street, seat })
                      editRange(seat, importedRange)
                    }}
                    onPreview={(selection) => {
                      importedPreview = selection
                      void handle.update()
                    }}
                  />
                </>
              ) : useCustomRanges ? (
                <div class="grid grid-cols-1 gap-2" data-tst="study-custom-range-fields">
                  {perSeat ? <p class="text-text-secondary">{rangeHelp}</p> : null}
                  {seatInputs?.seats.map((target) => (
                    <label key={target} class="flex flex-col gap-1">
                      <span class="text-text-secondary">
                        {fieldLabel(target)}
                      </span>
                      <input
                        type="text"
                        data-tst={perSeat ? 'study-custom-seat-range' : `study-custom-${target.toLowerCase()}-range`}
                        data-seat={perSeat ? target : undefined}
                        placeholder={perSeat ? copy.automaticSeatRange : undefined}
                        value={seatInputs.drafts[target] ?? ''}
                        class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                        mix={on('input', (e) => { seatInputs.drafts[target] = e.currentTarget.value })}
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
            {selected ? (
              <section class="rw-study-range-preview" aria-labelledby="study-range-preview-title">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <h3 id="study-range-preview-title" class="font-semibold text-text-primary">{copy.rangePreview.title}</h3>
                  <span class="text-text-secondary">{copy.streets[selected.street]} · {selected.seat}</span>
                </div>
                <p class="text-text-secondary break-words" data-tst="study-range-preview-source">
                  {previewSource}
                </p>
                <HandMatrix layout="square" aria-label={copy.rangePreview.title} mix={attrs({ 'data-tst': 'study-range-preview' })} renderCell={(hand) => {
                  const weight = preview?.get(hand) ?? 0
                  const label = percentages.get(weight) ?? cellPercent.format(weight)
                  percentages.set(weight, label)
                  return <div key={hand} class="rw-matrix-cell" data-preview-hand={hand} data-range-weight={weight}
                    title={`${hand} · ${label}`} style={{ '--range-weight': String(weight) }}>
                    <span>{hand}</span>
                    <span class="rw-study-range-cell-weight"> {label}</span>
                  </div>
                }} />
                <p class={preview ? 'text-text-secondary' : 'text-error-light'} role="status">
                  {preview ? copy.rangePreview.legend(preview.size) : copy.rangePreview.invalid}
                </p>
              </section>
            ) : null}
          </div>
          <footer class="rw-study-range-dialog-footer">
            {overview && selected?.street !== overview.street ? (
              <p class="text-text-secondary">{copy.rangePreview.solveCurrent(copy.streets[overview.street])}</p>
            ) : null}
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
