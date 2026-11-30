import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { DISPLAY_TOGGLE_DEFS, trainerSimulationStyle, type TrainerSettings } from './practice-types.ts'
import { TrainerTableSetupFields } from './trainer-table-setup.tsx'

type TrainerModeSettingsProps = {
  settings: TrainerSettings
  onUpdate: (patch: Partial<TrainerSettings>) => void
}

export function TrainerModeSettings(handle: Handle<TrainerModeSettingsProps>) {
  return () => {
    const { settings, onUpdate } = handle.props
    const simulated = Boolean(trainerSimulationStyle(settings))

    return (
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[12px]">
        <TrainerTableSetupFields id="trainer-setup" setup={settings} onUpdate={onUpdate} />
        {simulated ? (
          <div class="flex flex-col gap-1.5">
            <label for="trainer-setup-depth" class="text-text-secondary">你的起始筹码（BB）</label>
            <input id="trainer-setup-depth" type="number" min="1" max="1000" step="0.01" value={settings.depth}
              class="rounded-md border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
              mix={on('change', (e) => {
                if (!e.currentTarget.value || !e.currentTarget.checkValidity()) {
                  e.currentTarget.value = settings.depth
                  return
                }
                onUpdate({ depth: e.currentTarget.value })
              })} />
            <span class="text-text-secondary">模拟牌局从翻前开始，进行整手行动训练。</span>
          </div>
        ) : null}
        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">牌桌数量</span>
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
          <span class="text-text-secondary font-medium">游戏模式</span>
          <div class="rw-toggle-group w-fit">
            {(
              [
                ['full_hand', '整手牌'],
                ['street', '街'],
                ['spot', '场景'],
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
          <span class="text-text-secondary font-medium">难度</span>
          <div class="rw-toggle-group w-fit">
            {(
              [
                ['standard', '标准'],
                ['simple', '简单'],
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
          <span class="text-text-secondary font-medium">输入模式</span>
          <div class="rw-toggle-group w-fit">
            {(
              [
                ['actions', '行动'],
                ['frequency', '频率'],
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
          <span class="text-text-secondary font-medium">过后显示结果</span>
          <div class="rw-toggle-group w-fit">
            {(
              [
                ['off', 'Off'],
                ['mistakes', '错误'],
                ['actions', '行动'],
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
          <span class="text-text-secondary font-medium">游戏速度</span>
          <div class="rw-toggle-group w-fit">
            {(
              [
                ['normal', '正常'],
                ['fast', '快速'],
                ['instant', '极速'],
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
          <span class="text-text-secondary font-medium">自动下一手牌</span>
          <div class="rw-toggle-group w-fit">
            {(
              [
                ['off', 'Off'],
                ['3s', '3s'],
                ['instant', '即时'],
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
          <span class="text-text-secondary font-medium">RNG模式</span>
          <div class="rw-toggle-group w-fit">
            {(
              [
                ['off', 'Off'],
                ['low', '低随机数'],
                ['large', '大的随机数'],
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
          <span class="text-text-secondary font-medium">学习模式</span>
          <div class="rw-toggle-group w-fit">
            <button
              type="button"
              class="rw-toggle-btn"
              disabled={simulated}
              aria-pressed={!settings.learningMode}
              mix={on('click', () => onUpdate({ learningMode: false }))}
            >
              Off
            </button>
            <button
              type="button"
              class="rw-toggle-btn"
              disabled={simulated}
              aria-pressed={settings.learningMode}
              mix={on('click', () => onUpdate({ learningMode: true }))}
            >
              On
            </button>
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">时间银行</span>
          <div class="rw-toggle-group w-fit">
            {(['off', '7s', '15s', '25s'] as const).map((val) => (
              <button
                key={val}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={settings.timeBank === val}
                mix={on('click', () => onUpdate({ timeBank: val }))}
              >
                {val === 'off' ? 'Off' : val}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-col gap-1.5 sm:col-span-2">
          <span class="text-text-secondary font-medium">Session 手数</span>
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
    const { settings, onDisplayOptionChange } = handle.props

    return (
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[12px]">
        {DISPLAY_TOGGLE_DEFS.map((item) => {
          const checked = settings[item.key]
          return (
            <label
              key={item.key}
              class="rw-surface-2 p-3 flex items-center justify-between gap-3 cursor-pointer hover:border-white/20"
            >
              <div>
                <div class="font-semibold text-text-primary">{item.label}</div>
                <div class="text-[11px] text-text-secondary mt-0.5">{item.desc}</div>
              </div>
              <input
                type="checkbox"
                checked={checked}
                aria-label={item.label}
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
