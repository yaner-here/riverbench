import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { RangeStrategyImport } from '../../../../../ui/public/ranges/range-strategy-import.tsx'
import { trainerSimulationStyle, type TrainerSettings } from './model.ts'
import { PREFLOP_ACTION_OPTIONS, SEAT_POSITIONS } from './options.ts'
import type { GtoGameModeItem } from '../../types.ts'
import { practiceCopy } from '../../copy.ts'

type TrainerGameSettingsProps = {
  settings: TrainerSettings
  gameModes: GtoGameModeItem[]
  onUpdate: (patch: Partial<TrainerSettings>) => void
  onGameModeChange: (e: Dispatched<Event, HTMLSelectElement>) => void
}

export function TrainerGameSettings(handle: Handle<TrainerGameSettingsProps>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const { settings, gameModes, onUpdate, onGameModeChange } = handle.props
    const boardSize = settings.street === 'river' ? 5 : settings.street === 'turn' ? 4 : 3

    return (
      <div class="flex flex-col gap-4 text-[13px]">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label class="flex flex-col gap-1.5">
            <span class="text-[12px] text-text-secondary font-medium">{text('赛制', 'Game mode')}</span>
            <select
              aria-label={text('解算结果预设', 'Solution presets')}
              value={settings.gametype}
              class="rounded-md border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
              mix={on('change', onGameModeChange)}
            >
              {(gameModes.length
                ? gameModes
                : [
                    { id: 'Cash6mGeneral_6mNL50R50', name: 'Cash • 6Max • NL50 • 允许冷跟 2.5x' },
                    { id: 'Cash6mGeneral_6mNL25R25', name: 'Cash • 6Max • NL25 • 允许冷跟 2.5x' },
                    { id: 'Mtt8mClassic_Ante40', name: 'MTT • 8Max Classic • 40bb' },
                    { id: 'Spins3mGeneral_NoLimp', name: 'Spin & Go • 3Max • No Limp' },
                  ]
              ).map((m) => (
                <option key={m.id} value={m.id}>{copy.modeName(m.name)}</option>
              ))}
            </select>
          </label>

          <label class="flex flex-col gap-1.5">
            <span class="text-[12px] text-text-secondary font-medium">{text('有效筹码深度（BB）', 'Effective stack depth (BB)')}</span>
            <select
              aria-label={text('筹码深度', 'Stack size')}
              value={settings.depth}
              class="rounded-md border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
              mix={on('change', (e) => onUpdate({ depth: e.currentTarget.value }))}
            >
              {['15', '20', '25', '30', '40', '50', '100', '200'].map((d) => (
                <option key={d} value={d}>{d}bb</option>
              ))}
            </select>
          </label>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-[12px] text-text-secondary font-medium">{text('起始场景', 'Starting spot')}</span>
          <div class="rw-toggle-group w-fit">
            {(
              [
                ['preflop', copy.street('preflop')],
                ['flop', copy.street('flop')],
                ['custom', text('自定义', 'Custom')],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                class="rw-toggle-btn"
                data-tst={`trainer-start-spot-${val}`}
                aria-pressed={settings.startSpot === val}
                mix={on('click', () => onUpdate({ startSpot: val }))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-[12px] text-text-secondary font-medium">{text('翻前行动', 'Preflop action')}</span>
          <div class="flex flex-wrap gap-1.5">
            {PREFLOP_ACTION_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                class="rw-filter-pill"
                aria-pressed={settings.preflopAction === opt.value}
                style={settings.preflopAction === opt.value ? { borderColor: 'var(--palette-primary-main)', color: 'var(--palette-primary-main)' } : undefined}
                mix={on('click', () => onUpdate({ preflopAction: opt.value }))}
              >
                {copy.pot(opt.value)}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-[12px] text-text-secondary font-medium">{text('玩家位置', 'Hero position')}</span>
          <div class="rw-toggle-group flex-wrap">
            {(['random', ...SEAT_POSITIONS] as const).map((p) => (
              <button
                key={p}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={settings.heroPos === p}
                mix={on('click', () => onUpdate({ heroPos: p }))}
              >
                {p === 'random' ? text('随机', 'Random') : p}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-[12px] text-text-secondary font-medium">{text('GTO 对手', 'GTO opponent')}</span>
          <div class="rw-toggle-group flex-wrap">
            {(['random', ...SEAT_POSITIONS] as const).map((p) => (
              <button
                key={p}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={settings.villainPos === p}
                mix={on('click', () => onUpdate({ villainPos: p }))}
              >
                {p === 'random' ? text('随机', 'Random') : p}
              </button>
            ))}
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div class="flex flex-col gap-1.5">
            <span class="text-[12px] text-text-secondary font-medium">{text('相对位置', 'Relative position')}</span>
            <div class="rw-toggle-group w-fit">
              {(
                [
                  ['random', text('随机', 'Random')],
                  ['IP', 'IP'],
                  ['OOP', 'OOP'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={settings.relPos === val}
                  mix={on('click', () => onUpdate({ relPos: val }))}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div class="flex flex-col gap-1.5">
            <span class="text-[12px] text-text-secondary font-medium">{text('交换位置', 'Swap positions')}</span>
            <div class="rw-toggle-group w-fit">
              <button
                type="button"
                class="rw-toggle-btn"
                aria-pressed={!settings.swapPositions}
                mix={on('click', () => onUpdate({ swapPositions: false }))}
              >
                {text('关闭', 'Off')}
              </button>
              <button
                type="button"
                class="rw-toggle-btn"
                aria-pressed={settings.swapPositions}
                mix={on('click', () => onUpdate({ swapPositions: true }))}
              >
                {text('开启', 'On')}
              </button>
            </div>
          </div>
        </div>

        {settings.startSpot === 'custom' ? (
          <div class="rounded-lg border border-primary-main/30 bg-paper-elevation3 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div class="sm:col-span-2 text-[12px] font-semibold text-primary-main">
              {text('自定义场景（浏览器后台运行 CFR）', 'Custom spot (CFR runs in a browser worker)')}
            </div>
            <label class="flex flex-col gap-1 text-[12px]">
              <span class="text-text-secondary">{text('底池大小（BB）', 'Pot size (BB)')}</span>
              <input
                type="number"
                step="0.5"
                min="1"
                value={String(settings.customPotBb)}
                class="rounded border border-white/15 bg-paper-elevation1 px-2.5 py-1.5"
                mix={on('input', (e) => onUpdate({ customPotBb: Number(e.currentTarget.value) || 14.5 }))}
              />
            </label>
            <label class="flex flex-col gap-1 text-[12px]">
              <span class="text-text-secondary">{text('有效筹码（BB）', 'Effective stack (BB)')}</span>
              <input
                type="number"
                step="1"
                min="2"
                value={String(settings.customStackBb)}
                class="rounded border border-white/15 bg-paper-elevation1 px-2.5 py-1.5"
                mix={on('input', (e) => onUpdate({ customStackBb: Number(e.currentTarget.value) || 85 }))}
              />
            </label>
          </div>
        ) : null}

        {trainerSimulationStyle(settings) === null ? (
          <div class="rounded-lg border border-white/15 bg-paper-elevation3 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label class="flex flex-col gap-1 text-[12px]">
              <span class="text-text-secondary">{text('玩家范围', 'Hero range')}</span>
              <input
                type="text"
                value={settings.customHeroRange}
                data-tst="trainer-hero-range-input"
                placeholder={text('留空时按行动线和位置估算', 'Leave blank to estimate from position and action history')}
                class="rounded border border-white/15 bg-paper-elevation1 px-2.5 py-1.5"
                mix={on('input', (e) => onUpdate({ customHeroRange: e.currentTarget.value }))}
              />
            </label>
            <label class="flex flex-col gap-1 text-[12px]">
              <span class="text-text-secondary">{text('对手范围', 'Opponent range')}</span>
              <input
                type="text"
                value={settings.customVillainRange}
                data-tst="trainer-opponent-range-input"
                placeholder={text('留空时按行动线和位置估算', 'Leave blank to estimate from position and action history')}
                class="rounded border border-white/15 bg-paper-elevation1 px-2.5 py-1.5"
                mix={on('input', (e) => onUpdate({ customVillainRange: e.currentTarget.value }))}
              />
            </label>
            <div class="min-w-0 sm:col-span-2">
              <RangeStrategyImport testIdPrefix="trainer" board={settings.startSpot === 'preflop' ? '' : settings.specificBoard.slice(0, boardSize).join('')}
                targets={['hero', 'opponent']}
                targetLabel={(target) => target === 'hero' ? text('玩家范围', 'Hero range') : text('对手范围', 'Opponent range')}
                onImport={(target, range) => onUpdate(target === 'hero' ? { customHeroRange: range } : { customVillainRange: range })}
              />
            </div>
          </div>
        ) : null}
      </div>
    )
  }
}
