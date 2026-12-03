import { SegmentedControl } from '../../../../../ui/public/controls/segmented-control.tsx'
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
        {!simulated && <div class="flex flex-col gap-1.5">
          <span>{text('策略来源', 'Strategy source')}</span>
          <SegmentedControl label={text('策略来源', 'Strategy source')} value={settings.cachePolicy}
            options={[[ 'prefer', text('缓存优先', 'Prefer cache') ], [ 'only', text('仅缓存', 'Cache only') ],
              [ 'bypass', text('浏览器求解', 'Browser WASM') ]]} onChange={(cachePolicy) => onUpdate({ cachePolicy })} />
        </div>}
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
          <SegmentedControl label={text('牌桌数量', 'Number of tables')} class="w-fit"
            options={[1, 2, 3, 4]} value={settings.tablesCount}
            onChange={(n) => onUpdate({ tablesCount: n })} />
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">{text('游戏模式', 'Game mode')}</span>
          <SegmentedControl label={text('游戏模式', 'Game mode')} class="w-fit" disabled={simulated}
            options={[
              ['full_hand', text('整手牌', 'Full hand')],
              ['street', text('单街', 'Single street')],
              ['spot', text('单点决策', 'Single decision')],
            ]} value={simulated ? 'full_hand' : settings.gameMode}
            onChange={(val) => onUpdate({ gameMode: val })} />
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">{text('难度', 'Difficulty')}</span>
          <SegmentedControl label={text('难度', 'Difficulty')} class="w-fit" disabled={simulated}
            options={[
              ['standard', text('标准', 'Standard')],
              ['simple', text('简单', 'Simple')],
            ]} value={settings.difficulty}
            onChange={(val) => onUpdate({ difficulty: val })} />
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">{text('输入模式', 'Input mode')}</span>
          <SegmentedControl label={text('输入模式', 'Input mode')} class="w-fit" disabled={simulated}
            options={[
              ['actions', text('行动', 'Action')],
              ['frequency', text('频率', 'Frequency')],
            ]} value={simulated ? 'actions' : settings.inputMode}
            onChange={(val) => onUpdate({ inputMode: val })} />
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">{text('显示结果的时机', 'Show results after')}</span>
          <SegmentedControl label={text('显示结果的时机', 'Show results after')} class="w-fit" disabled={simulated}
            options={[
              ['off', text('关闭', 'Off')],
              ['mistakes', text('错误', 'Mistakes')],
              ['actions', text('行动', 'Action')],
            ]} value={settings.showResultAfter}
            onChange={(val) => onUpdate({ showResultAfter: val })} />
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">{text('游戏速度', 'Game speed')}</span>
          <SegmentedControl label={text('游戏速度', 'Game speed')} class="w-fit"
            options={[
              ['normal', text('正常', 'Normal')],
              ['fast', text('快速', 'Fast')],
              ['instant', text('即时', 'Instant')],
            ]} value={settings.gameSpeed}
            onChange={(val) => onUpdate({ gameSpeed: val })} />
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">{text('自动下一手牌', 'Auto-deal next hand')}</span>
          <SegmentedControl label={text('自动下一手牌', 'Auto-deal next hand')} class="w-fit"
            options={[
              ['off', text('关闭', 'Off')],
              ['3s', '3s'],
              ['instant', text('即时', 'Instant')],
            ]} value={settings.autoNextHand}
            onChange={(val) => onUpdate({ autoNextHand: val })} />
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">{text('RNG 模式', 'RNG mode')}</span>
          <SegmentedControl label={text('RNG 模式', 'RNG mode')} class="w-fit" disabled={simulated}
            options={[
              ['off', text('关闭', 'Off')],
              ['low', text('低随机数', 'Low rolls first')],
              ['large', text('高随机数', 'High rolls first')],
            ]} value={settings.rngMode}
            onChange={(val) => onUpdate({ rngMode: val })} />
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">{text('学习模式', 'Study mode')}</span>
          <SegmentedControl label={text('学习模式', 'Study mode')} class="w-fit" disabled={simulated}
            options={[[false, text('关闭', 'Off')], [true, text('开启', 'On')]]} value={settings.learningMode}
            onChange={(learningMode) => onUpdate({ learningMode })} />
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-text-secondary font-medium">{text('时间银行', 'Time bank')}</span>
          <SegmentedControl label={text('时间银行', 'Time bank')} class="w-fit"
            options={['off', '7s', '15s', '25s']} value={settings.timeBank}
            renderLabel={(val) => val === 'off' ? text('关闭', 'Off') : val}
            onChange={(val) => onUpdate({ timeBank: val })} />
        </div>

        <div class="flex flex-col gap-1.5 sm:col-span-2">
          <span class="text-text-secondary font-medium">{text('每组练习手数', 'Hands per session')}</span>
          <SegmentedControl label={text('每组练习手数', 'Hands per session')} class="flex-wrap w-fit"
            options={[0, 20, 50, 100, 200, 420]} value={settings.sessionHandsLimit}
            renderLabel={(n) => n === 0 ? 'Off' : n}
            onChange={(n) => onUpdate({ sessionHandsLimit: n })} />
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
