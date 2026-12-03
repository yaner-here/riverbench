import { attrs, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../../ui/public/dialog-utils.ts'
import { HandMatrix } from '../../../../ui/public/poker/hand-matrix.tsx'
import { WorkbenchIcon } from '../../../../ui/public/icons.tsx'
import { getUiLocale } from '../../../../ui/public/i18n/locale-scope.tsx'
import { BB_VS_BTN_REFERENCE_SOURCE } from '../../../../data/public/bb-vs-btn-reference.ts'
import { rangeCellBoundaries, strategyRangeActions, strategyRangeText, type RangeStrategyAction } from '../../../../data/public/range-strategies.ts'
import { BB_VS_BTN_PRESET_ID, RANGE_STRATEGY_PRESETS } from '../../../../data/public/range-strategy-presets.ts'
import { RangeStrategyImport, type RangeStrategySelection } from '../../../../ui/public/ranges/range-strategy-import.tsx'
import { studyCopy } from '../copy.ts'
import { StudyRangeOverview, type RangeSelection, type StudyRangeOverviewData } from './range-overview.tsx'
import { createStudyRangeWeightResolver } from './thumbnail.tsx'
import { copyClassicRange } from './range-export.ts'
import type { NodelockEntry } from '../solver/nodelock.ts'
import { type StudyMatrixView } from '../url.ts'

// Saved seat ranges contain solver weights. Recover their preset and action on reopen.
const presetRanges = new Map(RANGE_STRATEGY_PRESETS.flatMap(preset => {
  const actions = strategyRangeActions(preset.grid)
  return actions.map(action => [strategyRangeText(preset.grid, action), { preset, action }] as const)
}))

type StudyRangeSettingsDialogProps = {
  solveUnavailable?: string
  seatInputs?: { seats: readonly string[]; drafts: Record<string, string>; defaultRange: string }
  getOverview?: () => StudyRangeOverviewData
  setOpen: (open: () => void) => void
  perSeat: boolean
  rangeHelp?: string
  locks: readonly NodelockEntry[]
  betSizesText?: string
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
  let draft: { value: string; source?: RangeStrategySelection } | undefined
  let pendingLeave: (() => void) | undefined
  let confirmation: HTMLDialogElement | undefined
  let editor: HTMLTextAreaElement | undefined
  let inspectedHand = 'AA'
  let copyStatus = ''
  let copyRequest = 0
  let copyTimer: number | undefined
  const dialogRef = ref<HTMLDialogElement>((element) => { dialog = element })
  const confirmationRef = ref<HTMLDialogElement>((element) => { confirmation = element })
  const editorRef = ref<HTMLTextAreaElement>((element) => { editor = element })
  const getWeights = createStudyRangeWeightResolver()

  const clearCopyStatus = () => {
    ++copyRequest
    window.clearTimeout(copyTimer)
    copyStatus = ''
  }

  const copyRange = async () => {
    const value = editor?.value
    if (!value) return
    clearCopyStatus()
    const request = copyRequest
    const ok = await copyClassicRange(value, navigator.clipboard)
    if (handle.signal.aborted || request !== copyRequest) return
    const copy = studyCopy(getUiLocale(handle))
    copyStatus = ok ? copy.copyDone : copy.copyManually
    void handle.update()
    copyTimer = window.setTimeout(() => {
      clearCopyStatus()
      if (!handle.signal.aborted) void handle.update()
    }, 2500)
  }

  const open = async () => {
    if (handle.signal.aborted || dialog?.open) return
    if (!dialog) {
      mounted = true
      await handle.update()
    }
    if (dialog?.isConnected && !dialog.open) {
      dialog.showModal()
      if (handle.props.getOverview) dialog.scrollTop = 0
      void handle.update()
    }
  }
  handle.queueTask((signal) => {
    if (!signal.aborted) handle.props.setOpen(open)
  })

  const selectRange = (next: RangeSelection, focus = false) => {
    inspectedHand = 'AA'
    selection = next
    draft = undefined
    clearCopyStatus()
    void handle.update()
    if (focus) handle.queueTask((signal) => { if (!signal.aborted) editor?.focus() })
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
    const solveLabel = !solvingCfr ? copy.solve
      : solveProgress === undefined ? copy.solveStatus.running : copy.solving(solveProgress)
    const selected = overview && (selection && overview.seats.includes(selection.seat) ? selection : {
      street: overview.street, seat: overview.actor ?? overview.seats[0]!,
    })
    const selectedBoard = overview?.rows.find(({ street }) => street === selected?.street)?.board ?? ''
    const savedRange = selected && overview?.drafts[selected.street][selected.seat]
    const defaultRange = selected && overview?.getDefaultRange(selected.street, selected.seat)
    const editedRange = draft?.value.trim() || undefined
    // A preset can assign zero weight to every call. Preview that column without
    // treating it as a manually cleared range (which restores the default).
    const emptyProjection = draft?.source?.range === ''
    const dirty = !emptyProjection && draft !== undefined && editedRange !== savedRange && (savedRange !== undefined || editedRange !== defaultRange)
    const manualRange = draft ? editedRange : savedRange
    const range = selected && overview
      ? draft ? editedRange ?? defaultRange ?? '' : overview.getRange(selected.street, selected.seat)
      : ''
    const defaultSource = selected && overview ? overview.defaultSource(selected.street, selected.seat) : 'default'
    const matched = !draft?.source && presetRanges.get(range)
    const strategy = draft?.source?.strategy ?? (matched ? {
      ...matched.preset, id: 'preset:' + matched.preset.id, name: matched.preset.name[locale],
    } : undefined)
    const activeAction = draft?.source?.action ?? (matched ? matched.action : undefined)
    const raiseLabel = strategy?.raiseAction ?? (locale === 'zh' ? '加注' : 'Raise')
    const actions = strategy ? strategyRangeActions(strategy.grid) : []
    const raiseFoldChart = strategy?.id.endsWith('-rfi') && !actions.includes('call')
    const modes: RangeStrategyAction[] = raiseFoldChart ? ['continue', 'call']
      : actions.filter(action => action !== 'continue' || actions.length > 2)
    const callLabel = strategy?.id === 'preset:sb-rfi' ? (locale === 'zh' ? '补齐' : 'Limp')
      : (locale === 'zh' ? '跟注' : 'Call')
    const actionName = (action: RangeStrategyAction) => {
      if (raiseFoldChart) return action === 'continue' ? `${raiseLabel} + ${callLabel}`
        : (locale === 'zh' ? '仅跟注（0%）' : 'Call only (0%)')
      if (action === 'continue') return actions.filter(a => a !== 'continue')
        .map(a => a === 'raise' ? raiseLabel : a === 'call' ? callLabel : 'Check').join(' + ')
      const name = action === 'raise' ? raiseLabel : action === 'call' ? callLabel : 'Check'
      return locale === 'zh' ? `仅 ${name}` : `${name} only`
    }
    const changeAction = (action: RangeStrategyAction) => {
      if (!strategy) return
      const value = strategyRangeText(strategy.grid, action)
      draft = { value, source: { strategy, id: strategy.id, action, range: value,
        label: `${strategy.name} · ${action === 'raise' ? raiseLabel : actionName(action)}${locale === 'zh' ? ' 范围' : ' range'}` } }
      clearCopyStatus()
      void handle.update()
    }
    const previewSource = draft?.source?.label ?? (manualRange ? copy.rangePreview.manual : copy.rangePreview[defaultSource])
    const isPokerPractice = defaultSource === 'bbPresetCall' || defaultSource === 'bbPresetContinue' ||
      defaultSource === 'bbPresetThreeBet' || defaultSource === 'btnPresetCallThreeBet'
    const preview = emptyProjection ? new Map<string, number>() : selected ? getWeights(range, selectedBoard) : undefined
    const canSave = dirty && (editedRange === undefined || Boolean(preview?.size))
    const saveRange = () => {
      if (!overview || !selected || !canSave) return
      overview.onEdit(selected.street, selected.seat, editedRange)
      if (!editedRange) draft = undefined
      void handle.update()
    }
    const leave = (proceed: () => void) => {
      if (!dirty) {
        proceed()
      } else if (confirmation && !confirmation.open) {
        pendingLeave = proceed
        confirmation.showModal()
      }
    }
    const finishLeave = (save: boolean) => {
      if (!pendingLeave || (save && !canSave)) return
      if (save) saveRange()
      const proceed = pendingLeave
      pendingLeave = undefined
      confirmation?.close()
      proceed()
    }
    const closeSettings = () => leave(() => closeTopLayerDialog(dialog))
    const requestSelection = (next: RangeSelection, focus = false) => {
      if (next.street === selected?.street && next.seat === selected.seat) {
        if (focus) editor?.focus()
        return
      }
      leave(() => selectRange(next, focus))
    }
    const cellPercent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 })
    const percentages = new Map<number, string>()
    const handMix = (hand: string) => {
      if (!strategy) return ''
      const [raise, call, check] = rangeCellBoundaries(strategy.grid[hand])
      const parts = []
      if (actions.includes('raise')) parts.push(`${raiseLabel} ${cellPercent.format(raise)}`)
      if (raiseFoldChart || actions.includes('call')) parts.push(`${callLabel} ${cellPercent.format(call - raise)}`)
      if (actions.includes('check')) parts.push(`Check ${cellPercent.format(check - call)}`)
      if (!actions.includes('check') || check < 1) parts.push(`${locale === 'zh' ? '弃牌' : 'Fold'} ${cellPercent.format(1 - check)}`)
      return [hand, ...parts].join(' · ')
    }

    return (
      <dialog
        id="study-range-settings-dialog"
        class="rw-dialog"
        data-tst="study-range-settings-dialog"
        aria-labelledby="study-range-settings-title"
        mix={[attrs({ closedby: 'any' }), dialogRef, on('close', (event) => {
          if (event.target !== event.currentTarget) return
          selection = undefined
          draft = undefined
          clearCopyStatus()
          void handle.update()
        }), on('cancel', (event) => {
          if (event.target !== event.currentTarget) return
          event.preventDefault()
          closeSettings()
        }), on('click', (event) => {
          handleDialogBackdropClick(event, closeSettings)
        })]}
      >
        <div class={overview ? 'rw-study-range-dialog rw-study-range-dialog--overview' : 'rw-study-range-dialog rw-study-range-dialog--single'}>
          <header class="rw-study-range-dialog-header">
            <h2 id="study-range-settings-title" class="font-heading text-[17px] font-bold text-text-primary">{copy.rangeSettings}</h2>
            <button type="button" aria-label={copy.close} class="rw-icon-btn" data-tst="study-range-settings-close"
              mix={[attrs({ autofocus: Boolean(overview) }), on('click', closeSettings)]}>
              <WorkbenchIcon name="close" />
            </button>
          </header>
          {overview && selected ? <StudyRangeOverview data={overview} selected={selected}
            getWeights={getWeights} onSelect={(next) => requestSelection(next, true)}
            onSelectStreet={(street) => requestSelection({ street, seat: selected.seat })} /> : null}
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

              {overview && selected ? (
                dialog?.open ? <RangeStrategyImport testIdPrefix="study" selection={draft?.source}
                  preferredAction={defaultSource === 'bbPresetThreeBet' ? { presetId: BB_VS_BTN_PRESET_ID, action: 'raise' } : undefined}
                  onSelect={(source) => {
                    draft = { value: source.range, source }
                    clearCopyStatus()
                    void handle.update()
                  }} /> : null
              ) : seatInputs ? (
                <div class="grid grid-cols-1 gap-2" data-tst="study-custom-range-fields">
                  <p id="study-seat-range-help" class="text-text-secondary">{rangeHelp}</p>
                  {seatInputs.seats.map((target, index) => (
                    <label key={target} class="flex flex-col gap-1">
                      <span class="text-text-secondary">
                        {copy.seatRange(target)}
                      </span>
                      <input
                        type="text"
                        data-tst="study-custom-seat-range"
                        data-seat={target}
                        value={seatInputs.drafts[target] ?? seatInputs.defaultRange}
                        spellcheck={false}
                        aria-describedby="study-seat-range-help"
                        class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                        mix={[attrs({ autofocus: index === 0 }), on('input', (e) => {
                          seatInputs.drafts[target] = e.currentTarget.value
                        }), on('focusout', (e) => {
                          if (e.currentTarget.value.trim()) return
                          delete seatInputs.drafts[target]
                          void handle.update()
                        })]}
                      />
                    </label>
                  ))}
                </div>
              ) : null}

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
                  {strategy ? <div class="flex flex-wrap gap-1" role="group" aria-label={locale === 'zh' ? '导入行动' : 'Include actions'}>
                    {modes.map(action =>
                      <button key={action} type="button" class="rw-toggle-btn" data-tst={`study-range-action-${action}`}
                        aria-pressed={activeAction === action || (raiseFoldChart && action === 'continue' && activeAction === 'raise') ||
                          (!raiseFoldChart && activeAction === 'continue' && actions.length === 2)}
                        mix={on('click', () => changeAction(action))}>{actionName(action)}</button>)}
                  </div> : null}
                  <span class="text-text-secondary">{copy.streets[selected.street]} · {selected.seat}</span>
                </div>
                <p class="text-text-secondary break-words" data-tst="study-range-preview-source">
                  {!manualRange && !draft?.source && isPokerPractice
                    ? <a href={BB_VS_BTN_REFERENCE_SOURCE} target="_blank" rel="noreferrer" class="underline">{previewSource}</a>
                    : previewSource}
                </p>
                <HandMatrix layout="square" aria-label={copy.rangePreview.title} mix={attrs({ 'data-tst': 'study-range-preview' })} renderCell={(hand) => {
                  const weight = preview?.get(hand) ?? 0
                  const label = percentages.get(weight) ?? cellPercent.format(weight)
                  percentages.set(weight, label)
                  return <button type="button" key={hand} class="rw-matrix-cell" data-preview-hand={hand} data-range-weight={weight}
                    title={handMix(hand) || `${hand} · ${label}`}
                    mix={on('click', () => { inspectedHand = hand; void handle.update() })} style={{ '--range-weight': String(weight) }}>
                    <span>{hand}</span>
                    <span class="rw-study-range-cell-weight"> {label}</span>
                  </button>
                }} />
                {strategy ? <output data-tst="study-range-hand-decisions">{handMix(inspectedHand)}</output> : null}
                <p class={preview?.size ? 'text-text-secondary' : 'text-error-light'} role="status">
                  {preview?.size ? copy.rangePreview.legend(preview.size) : preview ? copy.rangePreview.empty : copy.rangePreview.invalid}
                </p>
                {overview ? (
                  <div class="grid min-w-0 gap-1">
                    <label for="study-street-range-text" class="text-text-secondary">{copy.streets[selected.street]} · {copy.seatRange(selected.seat)}</label>
                    <div class="flex min-w-0 items-start gap-2">
                      <textarea id="study-street-range-text" data-tst="study-street-range-input" data-street={selected.street} data-seat={selected.seat}
                        rows={2} value={draft?.value ?? savedRange ?? defaultRange} spellcheck={false} aria-describedby="study-seat-range-help"
                        class="rw-study-range-editor min-w-0 flex-1 rounded-sm border border-white/10 bg-paper-elevation4 px-2 py-1.5 text-text-primary outline-none focus:border-primary-main"
                        mix={[editorRef, on('input', (event) => {
                          draft = { value: event.currentTarget.value }
                          clearCopyStatus()
                          void handle.update()
                        })]}
                      />
                      <button type="button" class="rw-btn rw-btn-sm rw-btn-outline shrink-0" data-tst="study-range-copy"
                        mix={on('click', copyRange)}>{copy.rangePreview.copy}</button>
                    </div>
                    <p role="status" class="text-text-secondary" data-tst="study-range-copy-status">{copyStatus}</p>
                    <p id="study-seat-range-help" class="text-text-secondary">{rangeHelp}</p>
                  </div>
                ) : null}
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
                class={dirty ? 'rw-btn rw-btn-sm rw-btn-outline' : 'rw-btn rw-btn-sm rw-btn-primary'}
                disabled={Boolean(solveUnavailable)}
                aria-describedby={solveUnavailable ? 'study-range-settings-reason' : undefined}
                mix={on('click', () => leave(() => {
                  closeTopLayerDialog(dialog)
                  onSolve()
                }))}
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
                  mix={on('click', () => leave(() => {
                    closeTopLayerDialog(dialog)
                    onReturnToStrategy()
                  }))}
                >
                  {copy.returnToStrategy}
                </button>
              ) : null}
              {selected ? (
                <button type="button" class={dirty ? 'rw-btn rw-btn-sm rw-btn-primary' : 'rw-btn rw-btn-sm rw-btn-outline'} data-tst="study-range-save"
                  disabled={!canSave} mix={on('click', saveRange)}>{copy.rangePreview.save}</button>
              ) : null}
            </div>
          </footer>
        </div>
        {selected ? (
          <dialog class="rw-dialog" role="alertdialog" aria-labelledby="study-range-confirm-title" aria-describedby="study-range-confirm-message"
            data-tst="study-range-confirm" mix={[confirmationRef, on('close', () => { pendingLeave = undefined })]}>
            <div class="flex max-w-sm flex-col gap-3 p-4">
              <h2 id="study-range-confirm-title" class="font-semibold">{copy.rangePreview.unsaved}</h2>
              <p id="study-range-confirm-message" class="text-text-secondary">
                {copy.rangePreview.confirmLeave(copy.streets[selected.street], selected.seat)}
              </p>
              <div class="flex flex-wrap justify-end gap-2">
                <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" data-tst="study-range-keep-editing"
                  mix={[attrs({ autofocus: true }), on('click', () => confirmation?.close())]}>{copy.rangePreview.keepEditing}</button>
                <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" data-tst="study-range-discard"
                  mix={on('click', () => finishLeave(false))}>{copy.rangePreview.discard}</button>
                <button type="button" class="rw-btn rw-btn-sm rw-btn-primary" data-tst="study-range-confirm-save"
                  disabled={!canSave} mix={on('click', () => finishLeave(true))}>{copy.rangePreview.save}</button>
              </div>
            </div>
          </dialog>
        ) : null}
      </dialog>
    )
  }
}
