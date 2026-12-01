import { on, ref, type Handle } from 'remix/component'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../ui/public/dialog-utils.ts'
import { DEFAULT_NASH_CONV_TARGET_BB, MAX_WASM_SOLVE_ITERATIONS } from '../../../data/public/wasm-solver.ts'
import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { studyCopy } from './study-copy.ts'
import {
  parseStudySolverSettings, STUDY_STREETS,
  type StudySolverSettings, type StudyStreet,
} from './study-solver-settings.ts'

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
    const syncControls = (form: HTMLFormElement, defaults = false) => {
      const checked = (input: HTMLInputElement) => defaults ? input.defaultChecked : input.checked
      for (const street of STUDY_STREETS) {
        const selected = (name: string) => [...form.querySelectorAll<HTMLInputElement>(`input[name="${street}-${name}"]`)]
          .find(checked)?.value
        const auto = form.elements.namedItem(`${street}-allow-auto-mccfr`) as HTMLInputElement
        const off = form.elements.namedItem(`${street}-wasm-nash-conv-off`) as HTMLInputElement
        const target = form.elements.namedItem(`${street}-wasm-nash-conv-target`) as HTMLInputElement
        const row = parseStudySolverSettings({ [street]: {
          algorithm: selected('algorithm'), cache: selected('cache'), allowAutoMccfr: checked(auto),
        } })[street]
        auto.disabled = row.algorithm !== 'auto'
        off.disabled = row.cache === 'only' || !canSetNashConv(street, row)
        target.disabled = off.disabled || checked(off)
      }
    }
    return (
      <dialog
        id="study-solver-settings-dialog"
        data-tst="study-solver-settings-dialog"
        aria-labelledby="study-solver-settings-title"
        class="rw-dialog"
        mix={[ref(setDialogRef), on('click', (event) => {
          handleDialogBackdropClick(event, () => closeTopLayerDialog(event.currentTarget))
        })]}
      >
        <form noValidate aria-labelledby="study-solver-settings-title" class="flex w-[min(620px,92vw)] flex-col gap-4 p-5" mix={[
          on('reset', (event) => syncControls(event.currentTarget, true)),
          on('change', (event) => syncControls(event.currentTarget)),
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
              const auto = form.elements.namedItem(`${street}-allow-auto-mccfr`) as HTMLInputElement
              const off = form.elements.namedItem(`${street}-wasm-nash-conv-off`) as HTMLInputElement
              return [street, {
                algorithm: data.get(`${street}-algorithm`), cache: data.get(`${street}-cache`),
                allowAutoMccfr: auto.checked,
                wasmBudget: {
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
          <div class="rw-solver-street-tabs" role="tablist" aria-label={copy.solverStreet} mix={on('keydown', (event) => {
            const count = STUDY_STREETS.length
            const current = STUDY_STREETS.indexOf(activeStreet)
            const index = event.key === 'Home' ? 0 : event.key === 'End' ? count - 1
              : event.key === 'ArrowLeft' ? (current + count - 1) % count
                : event.key === 'ArrowRight' ? (current + 1) % count : -1
            if (index < 0) return
            event.preventDefault()
            selectStreet(STUDY_STREETS[index])
            event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[index]?.focus()
          })}>
            {STUDY_STREETS.map((street) => (
              <button key={street} id={`study-solver-tab-${street}`} type="button" role="tab" class="rw-solver-street-tab"
                aria-selected={activeStreet === street} tabIndex={activeStreet === street ? 0 : -1}
                mix={on('click', () => selectStreet(street))}>
                {copy.streets[street]}
              </button>
            ))}
          </div>
          {STUDY_STREETS.map((street) => (
            <div key={street} id={`study-solver-panel-${street}`} role="tabpanel" aria-labelledby={`study-solver-tab-${street}`}
              hidden={activeStreet !== street}>
              <div class="grid min-w-0 gap-3 text-[12px]">
                {solverOptionCards(`${street}-algorithm`, copy.algorithm,
                  street === 'preflop' ? { auto: copy.postflop.auto, ...copy.sampledAlgorithms }
                    : { ...copy.postflop, ...copy.sampledAlgorithms }, settings[street].algorithm)}
                <div class="grid gap-1 text-text-secondary">
                  <label class="flex items-center gap-1.5 text-text-primary">
                    <input type="checkbox" name={`${street}-allow-auto-mccfr`}
                      data-tst={`study-${street}-allow-auto-mccfr`} defaultChecked={settings[street].allowAutoMccfr}
                      disabled={settings[street].algorithm !== 'auto'}
                      aria-describedby={`study-${street}-auto-mccfr-help`} />
                    {copy.allowAutoMccfr}
                  </label>
                  <p id={`study-${street}-auto-mccfr-help`}>{copy.autoMccfrHelp}</p>
                  <p>{copy.explicitSolverHelp}</p>
                  <p id={`study-${street}-sampled-nash-conv-help`}>{copy.postflopSampledNashConvHelp}</p>
                </div>
                {solverOptionCards(`${street}-cache`, copy.cache, copy.cacheModes, settings[street].cache)}
              </div>
              {solverBudget(street, settings[street].wasmBudget, copy,
                settings[street].cache !== 'only' && canSetNashConv(street, settings[street]))}
            </div>
          ))}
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
  copy: ReturnType<typeof studyCopy>, canSetNashConv: boolean) {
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
        <div class="flex items-center gap-1.5 text-text-secondary">
          <input id={`study-${prefix}-nash-conv-off`} name={`${prefix}-nash-conv-off`} type="checkbox"
            class="disabled:opacity-40" defaultChecked={budget.nashConvTarget === null} disabled={!canSetNashConv} />
          <label for={`study-${prefix}-nash-conv-off`}>{copy.disableEarlyStop}</label>
        </div>
      </div>
    </fieldset>
  )
}
