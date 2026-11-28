import { on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { type CustomSolveDraft, type StudyMatrixView } from './study-types.ts'

type StudyCustomSettingsProps = {
  onDraftChange: (patch: Partial<CustomSolveDraft>) => void
  customDraft: CustomSolveDraft
  betSizesText: string
  exactPrecisionSelected: boolean
  exactPrecisionAvailable: boolean
  numOpponents: number
  requireFullMatrix: boolean
  unmodeledComboWeight: number
  useCustomRanges: boolean
  removeNodelock: (hand: string) => Promise<void>
  solvingCfr: boolean
  solveProgress: number
  view: StudyMatrixView | 'custom'
  onBetSizesChange: (value: string) => void
  onUseCustomRangesClick: () => void
  onSolve: () => void
  setSolveButtonLabelRef: (el: HTMLSpanElement) => void
  onReturnToStrategy: () => void
}

export function StudyCustomSettings(handle: Handle<StudyCustomSettingsProps>) {
  return () => {
    const {
      onDraftChange,
      customDraft,
      betSizesText,
      exactPrecisionSelected,
      exactPrecisionAvailable,
      numOpponents,
      requireFullMatrix,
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

    return (
      <div class="flex min-w-0 flex-col gap-2 text-[12px]" role="group" aria-label="自定义设置" data-tst="study-custom-settings">
        <span class="text-[13px] font-semibold text-text-primary">自定义设置</span>
        <div class="grid grid-cols-2 gap-2">
          <label class="flex flex-col gap-1">
            <span class="text-text-secondary">公共牌 (Board)</span>
            <input
              type="text"
              data-tst="study-custom-board"
              value={customDraft.board}
              class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
              mix={on('input', (e) => onDraftChange({ board: e.currentTarget.value }))}
            />
          </label>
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

        <label class="flex flex-col gap-1 text-[12px]">
          <span class="text-text-secondary">求解精度</span>
          <select
            data-tst="custom-solve-precision"
            aria-describedby="study-custom-precision-help"
            class="h-8 w-full min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary"
            mix={on('change', (e) => onDraftChange({ precisionMode: e.currentTarget.value === 'exact' ? 'exact' : 'fast' }))}
          >
            <option value="fast" selected={!exactPrecisionSelected}>极速单街 (Fast)</option>
            <option value="exact" disabled={!exactPrecisionAvailable} selected={exactPrecisionSelected}>
              精确跨街 (Turn + River DCFR)
            </option>
          </select>
          <span id="study-custom-precision-help" class="text-text-secondary">
            {exactPrecisionAvailable
              ? '精确模式支持双人转牌与河牌。宽范围使用代表组合，转牌会为这些组合求解所有合法河牌及后续下注。'
              : numOpponents > 1
                ? '多人底池使用单街 CFR 近似。'
                : requireFullMatrix
                  ? '多人底池的自动范围使用单街近似以覆盖所有合法手牌。手动设置范围后可选择双人转牌或河牌精确模式。'
                  : '精确跨街适用于双人转牌和河牌。请在公共牌输入框填入 4 张或 5 张牌。'}
          </span>
        </label>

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
            按翻前行动估算双方范围。{!exactPrecisionSelected && `极速模式下，行动方的其余合法组合以 ${unmodeledComboWeight * 100}% 权重参与求解。`}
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
            mix={on('click', onSolve)}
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
    )
  }
}
