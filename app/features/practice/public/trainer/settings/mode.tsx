import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { trainerSimulationStyle, type TrainerSettings } from './model.ts'
import { DISPLAY_TOGGLE_DEFS } from './options.ts'
import { TrainerTableSetupFields } from './table-setup.tsx'
import { practiceCopy } from '../../copy.ts'

type TrainerModeSettingsProps = {
  settings: TrainerSettings
  onUpdate: (patch: Partial<TrainerSettings>) => void
}

export function TrainerModeSettings(handle: Handle<TrainerModeSettingsProps>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const { settings, onUpdate } = handle.props
    const simulated = Boolean(trainerSimulationStyle(settings))

    return (
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[12px]">
        <TrainerTableSetupFields id="trainer-setup" setup={settings} onUpdate={onUpdate} />
        {simulated ? (
          <div class="flex flex-col gap-1.5">
            <label for="trainer-setup-depth" class="text-text-secondary">{text('你的起始筹码（BB）', 'Your starting stack (BB)')}</label>
            <input id="trainer-setup-depth" type="number" min="1" max="1000" step="0.01" value={settings.depth}
              class="rounded-md border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
              mix={on('change', (e) => {
                if (!e.currentTarget.value || !e.currentTarget.checkValidity()) {
                  e.currentTarget.value = settings.depth
                  return
                }
                onUpdate({ depth: e.currentTarget.value })
              })} />
            <span class="text-text-secondary">{text('模拟牌局从翻前开始，进行整手行动训练。', 'Simulated hands start preflop and play through the entire hand.')}</span>
          </div>
        ) : null}
        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">{text('牌桌数量', 'Number of tables')}</span>
          <div class="rw-toggle-group w-fit">
            {([1, 2, 3, 4] as const).map((n) => (
              <button
                key={n}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={settings.tablesCount === n}
                mix={on('click', () => onUpdate({ tablesCount: n }))}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">{text('游戏模式', 'Game mode')}</span>
          <div class="rw-toggle-group w-fit">
            {(
              [
                ['full_hand', text('整手牌', 'Full hand')],
                ['street', text('单街', 'Single street')],
                ['spot', text('单点决策', 'Single decision')],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                class="rw-toggle-btn"
                disabled={simulated}
                aria-pressed={(simulated ? 'full_hand' : settings.gameMode) === val}
                mix={on('click', () => onUpdate({ gameMode: val }))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">{text('难度', 'Difficulty')}</span>
          <div class="rw-toggle-group w-fit">
            {(
              [
                ['standard', text('标准', 'Standard')],
                ['simple', text('简单', 'Simple')],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                class="rw-toggle-btn"
                disabled={simulated}
                aria-pressed={settings.difficulty === val}
                mix={on('click', () => onUpdate({ difficulty: val }))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">{text('输入模式', 'Input mode')}</span>
          <div class="rw-toggle-group w-fit">
            {(
              [
                ['actions', text('行动', 'Action')],
                ['frequency', text('频率', 'Frequency')],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                class="rw-toggle-btn"
                disabled={simulated}
                aria-pressed={(simulated ? 'actions' : settings.inputMode) === val}
                mix={on('click', () => onUpdate({ inputMode: val }))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">{text('显示结果的时机', 'Show results after')}</span>
          <div class="rw-toggle-group w-fit">
            {(
              [
                ['off', text('关闭', 'Off')],
                ['mistakes', text('错误', 'Mistakes')],
                ['actions', text('行动', 'Action')],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                class="rw-toggle-btn"
                disabled={simulated}
                aria-pressed={settings.showResultAfter === val}
                mix={on('click', () => onUpdate({ showResultAfter: val }))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">{text('游戏速度', 'Game speed')}</span>
          <div class="rw-toggle-group w-fit">
            {(
              [
                ['normal', text('正常', 'Normal')],
                ['fast', text('快速', 'Fast')],
                ['instant', text('即时', 'Instant')],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={settings.gameSpeed === val}
                mix={on('click', () => onUpdate({ gameSpeed: val }))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">{text('自动下一手牌', 'Auto-deal next hand')}</span>
          <div class="rw-toggle-group w-fit">
            {(
              [
                ['off', text('关闭', 'Off')],
                ['3s', '3s'],
                ['instant', text('即时', 'Instant')],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={settings.autoNextHand === val}
                mix={on('click', () => onUpdate({ autoNextHand: val }))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">{text('RNG 模式', 'RNG mode')}</span>
          <div class="rw-toggle-group w-fit">
            {(
              [
                ['off', text('关闭', 'Off')],
                ['low', text('低随机数', 'Low rolls first')],
                ['large', text('高随机数', 'High rolls first')],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                class="rw-toggle-btn"
                disabled={simulated}
                aria-pressed={settings.rngMode === val}
                mix={on('click', () => onUpdate({ rngMode: val }))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">{text('学习模式', 'Study mode')}</span>
          <div class="rw-toggle-group w-fit">
            <button
              type="button"
              class="rw-toggle-btn"
              disabled={simulated}
              aria-pressed={!settings.learningMode}
              mix={on('click', () => onUpdate({ learningMode: false }))}
            >
              {text('关闭', 'Off')}
            </button>
            <button
              type="button"
              class="rw-toggle-btn"
              disabled={simulated}
              aria-pressed={settings.learningMode}
              mix={on('click', () => onUpdate({ learningMode: true }))}
            >
              {text('开启', 'On')}
            </button>
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">{text('时间银行', 'Time bank')}</span>
          <div class="rw-toggle-group w-fit">
            {(['off', '7s', '15s', '25s'] as const).map((val) => (
              <button
                key={val}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={settings.timeBank === val}
                mix={on('click', () => onUpdate({ timeBank: val }))}
              >
                {val === 'off' ? text('关闭', 'Off') : val}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-col gap-1.5 sm:col-span-2">
          <span class="text-text-secondary font-medium">{text('每组练习手数', 'Hands per session')}</span>
          <div class="rw-toggle-group flex-wrap w-fit">
            {([0, 20, 50, 100, 200, 420] as const).map((n) => (
              <button
                key={n}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={settings.sessionHandsLimit === n}
                mix={on('click', () => onUpdate({ sessionHandsLimit: n }))}
              >
                {n === 0 ? 'Off' : n}
              </button>
            ))}
          </div>
        </div>
      </div>
    )
  }
}

type TrainerDisplaySettingsProps = {
  settings: TrainerSettings
  onDisplayOptionChange: (item: {
    key: keyof Pick<TrainerSettings, 'showHints' | 'showQuickResults' | 'showStreakIcon' | 'showRngIcon' | 'showHeroRange' | 'showVillainRange' | 'showEquityChart' | 'showRangeComparison' | 'showHandInfo' | 'showOverallFreq' | 'showHeroStrategy' | 'showHandTypeStrategy' | 'showDrawTypeStrategy'>
    label: string
    desc: string
  }, e: Dispatched<Event, HTMLInputElement>) => void
}

export function TrainerDisplaySettings(handle: Handle<TrainerDisplaySettingsProps>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const { settings, onDisplayOptionChange } = handle.props

    return (
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[12px]">
        {DISPLAY_TOGGLE_DEFS.map((item) => {
          const checked = settings[item.key]
          const label = text(item.label, item.labelEn)
          return (
            <label
              key={item.key}
              class="rw-surface-2 p-3 flex items-center justify-between gap-3 cursor-pointer hover:border-white/20"
            >
              <div>
                <div class="font-semibold text-text-primary">{label}</div>
                <div class="text-[11px] text-text-secondary mt-0.5">{text(item.desc, item.descEn)}</div>
              </div>
              <input
                type="checkbox"
                checked={checked}
                aria-label={label}
                class="w-4 h-4 accent-[#82ded1]"
                mix={on('change', (e) => onDisplayOptionChange(item, e))}
              />
            </label>
          )
        })}
      </div>
    )
  }
}
