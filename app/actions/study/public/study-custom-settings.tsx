import { on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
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
  onSolve: () => Promise<boolean>
  setSolveButtonLabelRef: (el: HTMLSpanElement) => void
  onReturnToStrategy: () => void
}

export function StudyCustomSettings(handle: Handle<StudyCustomSettingsProps>) {
  let boardInput: HTMLInputElement | undefined
  return () => {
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
            自定义设置
          </button>
          <p id="study-custom-settings-reason" class="rw-study-matrix-card-body text-[12px] text-text-secondary">
            {unavailableReason}
          </p>
        </div>
      )
    }

    return (
      <details class="rw-surface-2" data-tst="study-custom-settings">
        <summary class="rw-study-matrix-card-heading">自定义设置</summary>
        <div class="rw-study-matrix-card-body flex min-w-0 flex-col gap-2 text-[12px]">
          <div class="grid grid-cols-2 gap-2">
            <div class="flex min-w-0 flex-col gap-1">
              <label class="flex flex-col gap-1">
                <span class="text-text-secondary">公共牌 (Board)</span>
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
                <span id="study-custom-board-error" class="text-error-light">请输入 3–5 张不同的公共牌，例如 As Kd 7c。</span>
              ) : null}
            </div>
            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">底池 (bb)</span>
              <input
                type="number"
                step="0.5"
                value={String(customDraft.pot)}
                class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                mix={on('input', (e) => onDraftChange({ pot: Math.max(1, Number(e.currentTarget.value) || 14.5) }))}
              />
            </label>
            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">有效筹码 (bb)</span>
              <input
                type="number"
                step="1"
                value={String(customDraft.stack)}
                class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                mix={on('input', (e) => onDraftChange({ stack: Math.max(2, Number(e.currentTarget.value) || 23) }))}
              />
            </label>
            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">行动方 (Actor)</span>
              <select
                class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary"
                mix={on('change', (e) => onDraftChange({ actor: e.currentTarget.value === 'IP' ? 'IP' : 'OOP' }))}
              >
                <option value="OOP" selected={customDraft.actor === 'OOP'}>OOP 先手</option>
                <option value="IP" selected={customDraft.actor === 'IP'}>IP 后手</option>
              </select>
            </label>
            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">下注尺度 (% Pot)</span>
              <input
                type="text"
                value={betSizesText}
                class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                mix={on('input', (e) => onBetSizesChange(e.currentTarget.value))}
              />
            </label>
            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">面对下注 (bb)</span>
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
            自定义范围
          </button>
          {useCustomRanges ? (
            <div class="grid grid-cols-1 gap-2" data-tst="study-custom-range-fields">
              <label class="flex flex-col gap-1">
                <span class="text-text-secondary">OOP Range</span>
                <input
                  type="text"
                  value={customDraft.oopRange}
                  class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                  mix={on('input', (e) => onDraftChange({ oopRange: e.currentTarget.value }))}
                />
              </label>
              <label class="flex flex-col gap-1">
                <span class="text-text-secondary">IP Range</span>
                <input
                  type="text"
                  value={customDraft.ipRange}
                  class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                  mix={on('input', (e) => onDraftChange({ ipRange: e.currentTarget.value }))}
                />
              </label>
            </div>
          ) : (
            <span class="text-text-secondary">
              按翻前行动估算双方范围。未核实的合法组合以 ${unmodeledComboWeight * 100}% 的基础权重估算。
            </span>
          )}

          {customDraft.locks.length > 0 ? (
            <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span class="text-text-secondary">当前已锁定节点</span>
              {customDraft.locks.map((l) => (
                <span
                  key={l.hand}
                  class="inline-flex items-center gap-1.5 rounded border border-[var(--clr-yellow)] px-2 py-0.5 bg-paper-elevation3"
                >
                  <strong>🔒 {l.hand}</strong>
                  <button
                    type="button"
                    class="text-text-secondary hover:text-text-primary"
                    aria-label={`解锁 ${l.hand}`}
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
                {solvingCfr ? `求解中 ${solveProgress}% · 重新解算` : '运行浏览器 CFR 解算'}
              </span>
            </button>
            {view === 'custom' ? (
              <button
                type="button"
                data-tst="study-return-to-library"
                class="rw-btn rw-btn-sm rw-btn-outline"
                mix={on('click', onReturnToStrategy)}
              >
                返回常规求解
              </button>
            ) : null}
          </div>
        </div>
      </details>
    )
  }
}
