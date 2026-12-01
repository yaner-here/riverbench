import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { PREFLOP_ACTION_OPTIONS, SEAT_POSITIONS, type GtoGameModeItem, type TrainerSettings } from './practice-types.ts'

type TrainerGameSettingsProps = {
  settings: TrainerSettings
  gameModes: GtoGameModeItem[]
  onUpdate: (patch: Partial<TrainerSettings>) => void
  onGameModeChange: (e: Dispatched<Event, HTMLSelectElement>) => void
}

export function TrainerGameSettings(handle: Handle<TrainerGameSettingsProps>) {
  return () => {
    const { settings, gameModes, onUpdate, onGameModeChange } = handle.props

    return (
      <div class="flex flex-col gap-4 text-[13px]">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label class="flex flex-col gap-1.5">
            <span class="text-[12px] text-text-secondary font-medium">解算结果 (Game Mode)</span>
            <select
              aria-label="解算结果预设"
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
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          </label>

          <label class="flex flex-col gap-1.5">
            <span class="text-[12px] text-text-secondary font-medium">有效筹码深度 (bb)</span>
            <select
              aria-label="筹码深度"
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
          <span class="text-[12px] text-text-secondary font-medium">起始场景</span>
          <div class="rw-toggle-group w-fit">
            {(
              [
                ['preflop', '翻前'],
                ['flop', '翻牌'],
                ['custom', '自定义'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={settings.startSpot === val}
                mix={on('click', () => onUpdate({ startSpot: val }))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-[12px] text-text-secondary font-medium">翻前行动</span>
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
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-[12px] text-text-secondary font-medium">Hero 位置</span>
          <div class="rw-toggle-group flex-wrap">
            {(['random', ...SEAT_POSITIONS] as const).map((p) => (
              <button
                key={p}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={settings.heroPos === p}
                mix={on('click', () => onUpdate({ heroPos: p }))}
              >
                {p === 'random' ? '随机的' : p}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-[12px] text-text-secondary font-medium">GTO-对手</span>
          <div class="rw-toggle-group flex-wrap">
            {(['random', ...SEAT_POSITIONS] as const).map((p) => (
              <button
                key={p}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={settings.villainPos === p}
                mix={on('click', () => onUpdate({ villainPos: p }))}
              >
                {p === 'random' ? '随机的' : p}
              </button>
            ))}
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div class="flex flex-col gap-1.5">
            <span class="text-[12px] text-text-secondary font-medium">相对位置</span>
            <div class="rw-toggle-group w-fit">
              {(
                [
                  ['random', '随机的'],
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
            <span class="text-[12px] text-text-secondary font-medium">交换位置</span>
            <div class="rw-toggle-group w-fit">
              <button
                type="button"
                class="rw-toggle-btn"
                aria-pressed={!settings.swapPositions}
                mix={on('click', () => onUpdate({ swapPositions: false }))}
              >
                Off
              </button>
              <button
                type="button"
                class="rw-toggle-btn"
                aria-pressed={settings.swapPositions}
                mix={on('click', () => onUpdate({ swapPositions: true }))}
              >
                On
              </button>
            </div>
          </div>
        </div>

        {settings.startSpot === 'custom' ? (
          <div class="rounded-lg border border-primary-main/30 bg-paper-elevation3 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div class="sm:col-span-2 text-[12px] font-semibold text-primary-main">
              自定义场景参数（由浏览器 Web Worker CFR 求解）
            </div>
            <label class="flex flex-col gap-1 text-[12px]">
              <span class="text-text-secondary">底池大小 (bb)</span>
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
              <span class="text-text-secondary">有效筹码 (bb)</span>
              <input
                type="number"
                step="1"
                min="2"
                value={String(settings.customStackBb)}
                class="rounded border border-white/15 bg-paper-elevation1 px-2.5 py-1.5"
                mix={on('input', (e) => onUpdate({ customStackBb: Number(e.currentTarget.value) || 85 }))}
              />
            </label>
            <label class="flex flex-col gap-1 text-[12px]">
              <span class="text-text-secondary">Hero 范围</span>
              <input
                type="text"
                value={settings.customHeroRange}
                placeholder="留空时按行动线和位置估算"
                class="rounded border border-white/15 bg-paper-elevation1 px-2.5 py-1.5"
                mix={on('input', (e) => onUpdate({ customHeroRange: e.currentTarget.value }))}
              />
            </label>
            <label class="flex flex-col gap-1 text-[12px]">
              <span class="text-text-secondary">对手范围</span>
              <input
                type="text"
                value={settings.customVillainRange}
                placeholder="留空时按行动线和位置估算"
                class="rounded border border-white/15 bg-paper-elevation1 px-2.5 py-1.5"
                mix={on('input', (e) => onUpdate({ customVillainRange: e.currentTarget.value }))}
              />
            </label>
          </div>
        ) : null}
      </div>
    )
  }
}
