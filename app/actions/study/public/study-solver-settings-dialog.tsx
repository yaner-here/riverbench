import { on, ref, type Handle } from 'remix/component'
import { DEFAULT_FULL_TREE_NASH_CONV_TARGET_BB } from '../../../data/public/full-tree.ts'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../ui/public/dialog-utils.ts'
import {
  MAX_FAST_WASM_WORK_MULTIPLIER, MAX_WASM_SOLVE_ITERATIONS, MIN_FAST_WASM_WORK_MULTIPLIER,
} from '../../../data/public/wasm-solver.ts'
import {
  parseStudySolverSettings, STUDY_PREFLOP_ALGORITHM_LABELS, POSTFLOP_ALGORITHM_LABELS, STUDY_CACHE_LABELS, STUDY_STREET_LABELS, STUDY_STREETS,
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

const POSTFLOP_OPTION_LABELS = { ...POSTFLOP_ALGORITHM_LABELS, auto: '自动', fast: '快速近似' }

function setNashConvInputDisabled(checkbox: HTMLInputElement, disabled: boolean) {
  const target = checkbox.form?.elements.namedItem(checkbox.name.replace(/-off$/, '-target'))
  if (target instanceof HTMLInputElement) target.disabled = disabled
}

export function StudySolverSettingsDialog(handle: Handle<{
  settings: StudySolverSettings
  currentStreet: StudyStreet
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
    const { settings, currentStreet, setDialogRef, onApply } = handle.props
    if (lastCurrentStreet !== currentStreet) {
      lastCurrentStreet = currentStreet
      activeStreet = currentStreet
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
        <form noValidate aria-labelledby="study-solver-settings-title" class="flex w-[min(620px,92vw)] flex-col gap-4 p-5" mix={[on('reset', (event) => {
          for (const checkbox of event.currentTarget.querySelectorAll<HTMLInputElement>('[data-nash-conv-off]')) {
            setNashConvInputDisabled(checkbox, checkbox.defaultChecked)
          }
        }), on('submit', (event) => {
          event.preventDefault()
          const form = event.currentTarget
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
          const raw = Object.fromEntries(STUDY_STREETS.map((street) => [street, {
            algorithm: data.get(`${street}-algorithm`), cache: data.get(`${street}-cache`),
            wasmBudget: {
              iterations: data.get(`${street}-wasm-iterations`),
              nashConvTarget: data.has(`${street}-wasm-nash-conv-off`) ? null : data.get(`${street}-wasm-nash-conv-target`) ?? undefined,
              fastWorkMultiplier: data.get(`${street}-wasm-fast-work`),
            },
          }]))
          closeTopLayerDialog(form.closest('dialog') ?? undefined)
          onApply(parseStudySolverSettings(raw))
        })]}>
          <h2 id="study-solver-settings-title" class="font-heading text-[17px] font-bold text-text-primary">求解设置</h2>
          <div class="rw-solver-street-tabs" role="tablist" aria-label="求解街道" mix={on('keydown', (event) => {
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
                {STUDY_STREET_LABELS[street]}
              </button>
            ))}
          </div>
          {STUDY_STREETS.map((street) => (
            <div key={street} id={`study-solver-panel-${street}`} role="tabpanel" aria-labelledby={`study-solver-tab-${street}`}
              hidden={activeStreet !== street}>
              <div class="grid min-w-0 grid-cols-1 gap-3 text-[12px] sm:grid-cols-2">
                {solverOptionCards(`${street}-algorithm`, '算法',
                  street === 'preflop' ? STUDY_PREFLOP_ALGORITHM_LABELS : POSTFLOP_OPTION_LABELS, settings[street].algorithm)}
                {solverOptionCards(`${street}-cache`, '缓存', STUDY_CACHE_LABELS, settings[street].cache)}
              </div>
              {solverBudget(street, settings[street].wasmBudget)}
            </div>
          ))}
          <div class="flex justify-end gap-2">
            <button type="button" class="rw-btn rw-btn-md rw-btn-outline" data-tst="study-solver-settings-cancel" mix={on('click', (event) => {
              closeTopLayerDialog(event.currentTarget.closest('dialog') ?? undefined)
            })}>取消</button>
            <button type="submit" class="rw-btn rw-btn-md rw-btn-primary" data-tst="study-solver-settings-apply">应用</button>
          </div>
        </form>
      </dialog>
    )
  }
}

function solverBudget(street: StudyStreet, budget: StudySolverSettings[StudyStreet]['wasmBudget']) {
  const prefix = `${street}-wasm`
  return (
    <fieldset class="mt-4 grid min-w-0 grid-cols-1 gap-3 border-0 p-0 text-[12px] sm:grid-cols-2">
      <legend class="mb-1 font-semibold text-text-primary">WASM 求解预算</legend>
      <div class="grid content-start gap-1">
        <label for={`study-${prefix}-iterations`} class="text-text-secondary">迭代上限</label>
        <input id={`study-${prefix}-iterations`} name={`${prefix}-iterations`} type="number" inputmode="numeric"
          class="w-full rounded border border-white/15 bg-paper-elevation3 px-2 py-1 text-base text-text-primary"
          min="1" max={MAX_WASM_SOLVE_ITERATIONS} step="1" defaultValue={budget.iterations ?? ''}
          aria-describedby={`study-${prefix}-iterations-help`} />
        <p id={`study-${prefix}-iterations-help`} class="text-text-secondary">留空使用默认迭代上限。</p>
      </div>
      <div class="grid content-start gap-1">
        <label for={`study-${prefix}-nash-conv-target`} class="text-text-secondary">全树 NashConv 目标</label>
        <input id={`study-${prefix}-nash-conv-target`} name={`${prefix}-nash-conv-target`} type="number" inputmode="decimal"
          class="w-full rounded border border-white/15 bg-paper-elevation3 px-2 py-1 text-base text-text-primary"
          min="0" step="any" defaultValue={budget.nashConvTarget ?? ''} placeholder="使用默认值" disabled={budget.nashConvTarget === null}
          aria-describedby={`study-${prefix}-nash-conv-help`} />
        <p id={`study-${prefix}-nash-conv-help`} class="text-text-secondary">
          留空使用默认值。BB 局面默认 {DEFAULT_FULL_TREE_NASH_CONV_TARGET_BB} BB，奖金池百分点局面默认关闭。第 20 轮开始，每 10 轮检查。
        </p>
        <div class="flex items-center gap-1.5 text-text-secondary">
          <input id={`study-${prefix}-nash-conv-off`} name={`${prefix}-nash-conv-off`} type="checkbox"
            data-nash-conv-off="" defaultChecked={budget.nashConvTarget === null}
            mix={on('change', ({ currentTarget }) => setNashConvInputDisabled(currentTarget, currentTarget.checked))} />
          <label for={`study-${prefix}-nash-conv-off`}>关闭全树早停</label>
        </div>
      </div>
      {street === 'flop' || street === 'turn' ? (
        <div class="grid content-start gap-1">
          <label for={`study-${prefix}-fast-work`} class="text-text-secondary">快速单街工作量倍率</label>
          <input id={`study-${prefix}-fast-work`} name={`${prefix}-fast-work`} type="number" inputmode="decimal"
            class="w-full rounded border border-white/15 bg-paper-elevation3 px-2 py-1 text-base text-text-primary"
            min={MIN_FAST_WASM_WORK_MULTIPLIER} max={MAX_FAST_WASM_WORK_MULTIPLIER} step="0.25"
            defaultValue={budget.fastWorkMultiplier} aria-describedby={`study-${prefix}-fast-work-help`} />
          <p id={`study-${prefix}-fast-work-help`} class="text-text-secondary">默认 1×，用于需要抽样发牌的 Hold’em 快速单街求解。</p>
        </div>
      ) : null}
    </fieldset>
  )
}
