import { on, ref, type Handle } from 'remix/component'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../../ui/public/dialog-utils.ts'
import { DEFAULT_NASH_CONV_TARGET_BB, MAX_WASM_SOLVE_ITERATIONS } from '../../../../data/public/wasm-solver.ts'
import { getUiLocale } from '../../../../ui/public/i18n/locale-scope.tsx'
import { studyCopy } from '../copy.ts'
import { StudyStreetTabs } from '../spot/street-tabs.tsx'
import {
  STUDY_PRIMARY_ALGORITHMS, studyAlgorithmOptions, studyAlgorithmKey, parseStudySolverSettings, STUDY_STREETS,
  type StudySolverSettings, type StudyStreet,
} from './settings.ts'

function solverOptionCards(name: string, legend: string, options: Record<string, string>, selected: string) {
  return (
    <fieldset class="min-w-0 border-0 p-0 text-text-secondary">
      <legend class="mb-1">{legend}</legend>
      <div class="flex flex-wrap gap-1.5">
        {Object.entries(options).map(([id, label]) => (
          <label key={id} class="rw-solver-setting-card" data-tst={`study-${name}-${id}`}>
            <input type="radio" name={name} value={id} defaultChecked={selected === id} />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function StudySolverSettingsDialog(handle: Handle<{
  settings: StudySolverSettings
  currentStreet: StudyStreet
  canCompact: (street: StudyStreet) => boolean
  canSetPreflopBound?: boolean
  canSetNashConv: (street: StudyStreet, settings: StudySolverSettings[StudyStreet]) => boolean
  setDialogRef: (dialog: HTMLDialogElement) => void
  onApply: (settings: StudySolverSettings) => void
}>) {
  let lastCurrentStreet = handle.props.currentStreet
  let activeStreet = lastCurrentStreet

  const selectStreet = (street: StudyStreet) => {
    activeStreet = street
    void handle.update()
  }

  return () => {
    const copy = studyCopy(getUiLocale(handle))
    const { settings, currentStreet, canSetNashConv, setDialogRef, onApply } = handle.props
    if (lastCurrentStreet !== currentStreet) {
      lastCurrentStreet = currentStreet
      activeStreet = currentStreet
    }
    const readAlgorithm = (form: HTMLFormElement, street: StudyStreet, defaults = false, changed?: EventTarget | null) => {
      const control = (name: string) => form.elements.namedItem(`${street}-${name}`) as HTMLInputElement
      const checked = (input: HTMLInputElement) => defaults ? input.defaultChecked : input.checked
      const primary = [...form.querySelectorAll<HTMLInputElement>(`input[name="${street}-algorithm"]`)]
        .find(checked)!.value as keyof typeof STUDY_PRIMARY_ALGORITHMS
      const compact = control('compact'), sampling = control('sampling')
      if (!defaults) {
        if (primary === 'vanilla' || changed === sampling && sampling.checked) compact.checked = false
        if (changed === compact && compact.checked) sampling.checked = false
      }
      compact.disabled = primary === 'vanilla' || !checked(compact) && !handle.props.canCompact(street)
      const help = form.querySelector<HTMLElement>(`#study-${street}-sampled-nash-conv-help`)
      if (help) help.hidden = !checked(sampling)
      return studyAlgorithmKey(primary, checked(compact), checked(sampling))
    }
    const syncControls = (form: HTMLFormElement, defaults = false, changed?: EventTarget | null) => {
      const checked = (input: HTMLInputElement) => defaults ? input.defaultChecked : input.checked
      for (const street of STUDY_STREETS) {
        const cache = [...form.querySelectorAll<HTMLInputElement>(`input[name="${street}-cache"]`)].find(checked)?.value
        const off = form.elements.namedItem(`${street}-wasm-nash-conv-off`) as HTMLInputElement
        const target = form.elements.namedItem(`${street}-wasm-nash-conv-target`) as HTMLInputElement
        const algorithm = readAlgorithm(form, street, defaults, changed)
        const row = parseStudySolverSettings({ [street]: { algorithm, cache } })[street]
        off.disabled = row.cache === 'only' || !canSetNashConv(street, row)
        target.disabled = off.disabled || checked(off)
        const bound = form.elements.namedItem('preflop-max-seat-target') as HTMLInputElement | null
        if (street === 'preflop' && bound) bound.disabled = row.cache === 'only' || !algorithm.startsWith('full-')
      }
    }
    return (
      <dialog
        id="study-solver-settings-dialog"
        data-tst="study-solver-settings-dialog"
        aria-labelledby="study-solver-settings-title"
        class="rw-dialog rw-solver-dialog"
        mix={[ref(setDialogRef), on('click', (event) => {
          handleDialogBackdropClick(event, () => closeTopLayerDialog(event.currentTarget))
        })]}
      >
        <form noValidate aria-labelledby="study-solver-settings-title" class="flex flex-col gap-4 p-5" mix={[
          on('reset', (event) => syncControls(event.currentTarget, true)),
          on('change', (event) => syncControls(event.currentTarget, false, event.target)),
          on('submit', (event) => {
            event.preventDefault()
            const form = event.currentTarget
            syncControls(form)
            const invalid = form.querySelector<HTMLInputElement>('input:invalid')
            if (invalid) {
              const street = STUDY_STREETS.find((id) => invalid.closest(`#study-solver-panel-${id}`))
              if (street !== undefined) {
                handle.queueTask((signal) => { if (!signal.aborted) invalid.reportValidity() })
                selectStreet(street)
              } else invalid.reportValidity()
              return
            }
            const data = new FormData(form)
            const raw = Object.fromEntries(STUDY_STREETS.map((street) => {
              const off = form.elements.namedItem(`${street}-wasm-nash-conv-off`) as HTMLInputElement
              return [street, {
                algorithm: readAlgorithm(form, street), cache: data.get(`${street}-cache`),
                wasmBudget: {
                  maxSeatGainTarget: data.get('preflop-max-seat-target') ?? settings[street].wasmBudget.maxSeatGainTarget,
                  iterations: data.get(`${street}-wasm-iterations`),
                  nashConvTarget: off.disabled ? settings[street].wasmBudget.nashConvTarget
                    : off.checked ? null : data.get(`${street}-wasm-nash-conv-target`) ?? undefined,
                },
              }]
            }))
            closeTopLayerDialog(form.closest('dialog') ?? undefined)
            onApply(parseStudySolverSettings(raw))
          }),
        ]}>
          <h2 id="study-solver-settings-title" class="font-heading text-[17px] font-bold text-text-primary">{copy.solverSettings}</h2>
          <StudyStreetTabs idPrefix="study-solver" label={copy.solverStreet} selected={activeStreet} onSelect={selectStreet} />
          {STUDY_STREETS.map((street) => {
            const options = studyAlgorithmOptions(settings[street].algorithm)
            return (
              <div key={street} id={`study-solver-panel-${street}`} role="tabpanel" aria-labelledby={`study-solver-tab-${street}`}
                hidden={activeStreet !== street}>
                <div class="grid min-w-0 gap-3 text-[12px]">
                  <div class="rw-solver-methods grid gap-3">
                    {solverOptionCards(`${street}-algorithm`, copy.algorithm,
                      STUDY_PRIMARY_ALGORITHMS, options.primary)}
                    <fieldset class="rw-solver-execution">
                      <legend>{copy.execution}</legend>
                      <dl class="rw-solver-options">
                        <dt>
                          <label class="rw-solver-setting-card" data-tst={`study-${street}-compact`}>
                            <input type="checkbox" name={`${street}-compact`} defaultChecked={options.compact}
                              disabled={options.primary === 'vanilla' || !options.compact && !handle.props.canCompact(street)}
                              aria-describedby={`study-${street}-compact-help`} />
                            <span>Compact</span>
                          </label>
                        </dt>
                        <dd id={`study-${street}-compact-help`}>{copy.compactHelp}</dd>
                        <dt>
                          <label class="rw-solver-setting-card" data-tst={`study-${street}-sampling`}>
                            <input type="checkbox" name={`${street}-sampling`} defaultChecked={options.sampling}
                              aria-describedby={`study-${street}-sampling-help`} />
                            <span>{copy.monteCarlo}</span>
                          </label>
                        </dt>
                        <dd id={`study-${street}-sampling-help`}>{copy.samplingHelp}</dd>
                      </dl>
                      <p>{copy.fullTraversal}</p>
                    </fieldset>
                  </div>
                  {solverOptionCards(`${street}-cache`, copy.cache, copy.cacheModes, settings[street].cache)}
                </div>
                {solverBudget(street, settings[street].wasmBudget, copy, options.sampling,
                  settings[street].cache !== 'only' && canSetNashConv(street, settings[street]),
                  street === 'preflop' && handle.props.canSetPreflopBound
                    ? settings.preflop.cache !== 'only' && options.sampling : undefined)}
              </div>
            )
          })}
          <div class="flex justify-end gap-2">
            <button type="button" class="rw-btn rw-btn-md rw-btn-outline" data-tst="study-solver-settings-cancel" mix={on('click', (event) => {
              closeTopLayerDialog(event.currentTarget.closest('dialog') ?? undefined)
            })}>{copy.cancel}</button>
            <button type="submit" class="rw-btn rw-btn-md rw-btn-primary" data-tst="study-solver-settings-apply">{copy.apply}</button>
          </div>
        </form>
      </dialog>
    )
  }
}

function solverBudget(street: StudyStreet, budget: StudySolverSettings[StudyStreet]['wasmBudget'],
  copy: ReturnType<typeof studyCopy>, sampling: boolean, canSetNashConv: boolean, canSetSeatGain?: boolean) {
  const prefix = `${street}-wasm`
  const sampledPreflop = street === 'preflop'
  return (
    <fieldset class="rw-solver-budget grid min-w-0 gap-3 border-0 p-0 text-[12px]">
      <legend class="mb-2 font-semibold text-text-primary">{copy.budget}</legend>
      <div class="grid content-start gap-1">
        <label for={`study-${prefix}-iterations`} class="text-text-secondary">{copy.iterationLimit}</label>
        <input id={`study-${prefix}-iterations`} name={`${prefix}-iterations`} type="number" inputmode="numeric"
          class="w-full rounded border border-white/15 bg-paper-elevation3 px-2 py-1 text-base text-text-primary"
          min="1" max={MAX_WASM_SOLVE_ITERATIONS} step="1" defaultValue={budget.iterations ?? ''}
          aria-describedby={`study-${prefix}-iterations-help`} />
        <p id={`study-${prefix}-iterations-help`} class="text-text-secondary">{copy.defaultIterationHelp}</p>
      </div>
      <div class="grid content-start gap-1">
        <label for={`study-${prefix}-nash-conv-target`} class="text-text-secondary">{copy.nashConvLimit}</label>
        <input id={`study-${prefix}-nash-conv-target`} name={`${prefix}-nash-conv-target`} type="number" inputmode="decimal"
          class="w-full rounded border border-white/15 bg-paper-elevation3 px-2 py-1 text-base text-text-primary disabled:opacity-40"
          min="0" step="any" defaultValue={budget.nashConvTarget ?? ''} placeholder={copy.useDefault}
          disabled={!canSetNashConv || budget.nashConvTarget === null}
          aria-describedby={sampledPreflop ? `study-${prefix}-nash-conv-help` : `study-${prefix}-nash-conv-help study-${street}-sampled-nash-conv-help`} />
        <p id={`study-${prefix}-nash-conv-help`} class="text-text-secondary"
          data-tst={sampledPreflop ? 'study-preflop-wasm-nash-conv-unavailable' : undefined}>
          {sampledPreflop ? copy.preflopNashConvUnavailable : copy.defaultNashConvHelp(DEFAULT_NASH_CONV_TARGET_BB)}
        </p>
        {!sampledPreflop && <p id={`study-${street}-sampled-nash-conv-help`} hidden={!sampling}
          class="text-text-secondary">{copy.postflopSampledNashConvHelp}</p>}
        <div class="flex items-center gap-1.5 text-text-secondary">
          <input id={`study-${prefix}-nash-conv-off`} name={`${prefix}-nash-conv-off`} type="checkbox"
            class="disabled:opacity-40" defaultChecked={budget.nashConvTarget === null} disabled={!canSetNashConv} />
          <label for={`study-${prefix}-nash-conv-off`}>{copy.disableEarlyStop}</label>
        </div>
      </div>
      {canSetSeatGain !== undefined && <div class="grid content-start gap-1">
        <label for="study-preflop-max-seat-target" class="text-text-secondary">{copy.seatGainTarget}</label>
        <input id="study-preflop-max-seat-target" name="preflop-max-seat-target" type="number" min="0" step="any"
          class="w-full rounded border border-white/15 bg-paper-elevation3 px-2 py-1 text-base text-text-primary disabled:opacity-40"
          defaultValue={budget.maxSeatGainTarget ?? ''} disabled={!canSetSeatGain} placeholder={copy.inactive} />
      </div>}
    </fieldset>
  )
}
