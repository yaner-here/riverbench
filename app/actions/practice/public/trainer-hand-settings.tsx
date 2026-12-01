import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { grid } from '../../../data/public/poker.js'
import { type TrainerSettings } from './practice-types.ts'
import { practiceCopy } from './practice-copy.ts'

type TrainerHandSettingsProps = {
  settings: TrainerSettings
  onUpdate: (patch: Partial<TrainerSettings>) => void
  toggleManualHand: (hc: string, settings: TrainerSettings) => void
}

export function TrainerHandSettings(handle: Handle<TrainerHandSettingsProps>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const { settings, onUpdate, toggleManualHand } = handle.props

    return (
      <div class="flex flex-col gap-4 text-[13px]">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <div class="rw-toggle-group">
            {(
              [
                ['manual', text('手动', 'Manual')],
                ['hand_type', text('手牌类型', 'Hand type')],
                ['close_decisions', text('接近的决策', 'Close decisions')],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={settings.handsMode === val}
                mix={on('click', () => onUpdate({ handsMode: val }))}
              >
                {label}
              </button>
            ))}
          </div>
          {settings.handsMode === 'manual' ? (
            <button
              type="button"
              class="rw-btn rw-btn-sm rw-btn-outline"
              mix={on('click', () => onUpdate({ manualHands: [] }))}
            >
              {text('清除已选 (', 'Clear selected (')}{settings.manualHands.length || '全部'})
            </button>
          ) : null}
        </div>

        {/* Frequency Range Slider */}
        <div class="rounded-lg border border-white/10 bg-paper-elevation3 p-3 flex flex-col gap-2">
          <div class="flex items-center justify-between text-[12px]">
            <span class="text-text-secondary">{text('频率范围筛选', 'Frequency filter')}</span>
            <strong class="text-primary-main">{text(`从 ${settings.freqMin}% 到 ${settings.freqMax}%`, `${settings.freqMin}% to ${settings.freqMax}%`)}</strong>
          </div>
          <div class="grid grid-cols-2 gap-3 text-[12px]">
            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">{text('最小频率 (', 'Minimum frequency (')}{settings.freqMin}%)</span>
              <input
                type="range"
                min="0"
                max="100"
                step="25"
                value={String(settings.freqMin)}
                mix={on('input', (e) => onUpdate({ freqMin: Number(e.currentTarget.value) as any }))}
              />
            </label>
            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">{text('最大频率 (', 'Maximum frequency (')}{settings.freqMax}%)</span>
              <input
                type="range"
                min="0"
                max="100"
                step="25"
                value={String(settings.freqMax)}
                mix={on('input', (e) => onUpdate({ freqMax: Number(e.currentTarget.value) as any }))}
              />
            </label>
          </div>
        </div>

        {settings.handsMode === 'manual' ? (
          <div class="grid grid-cols-13 gap-0.5 max-w-[520px]" role="group" aria-label={text('13×13 手牌过滤矩阵', '13 × 13 hand filter')}>
            {grid.map((hc) => {
              const active = settings.manualHands.includes(hc)
              return (
                <button
                  key={hc}
                  type="button"
                  aria-pressed={active}
                  class="h-7 rounded-[3px] text-[10px] font-semibold flex items-center justify-center border border-white/5"
                  style={{
                    background: active ? 'var(--clr-hero)' : 'var(--palette-paper-elevation4)',
                    color: active ? '#fff' : 'var(--palette-text-secondary)',
                  }}
                  mix={on('click', () => toggleManualHand(hc, settings))}
                >
                  {hc}
                </button>
              )
            })}
          </div>
        ) : settings.handsMode === 'hand_type' ? (
          <div class="flex flex-wrap gap-2">
            {(
              [
                ['all', text('全部手牌', 'All hands')],
                ['pairs', text('口袋对子', 'Pocket pairs')],
                ['suited_aces', text('同花 Ax', 'Suited aces')],
                ['suited_broadway', text('同花大牌', 'Suited broadways')],
                ['suited_connectors', text('同花连张', 'Suited connectors')],
                ['offsuit_broadway', text('非同花大牌', 'Offsuit broadways')],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                class="rw-filter-pill"
                aria-pressed={settings.handType === val}
                style={settings.handType === val ? { borderColor: 'var(--palette-primary-main)', color: 'var(--palette-primary-main)' } : undefined}
                mix={on('click', () => onUpdate({ handType: val }))}
              >
                {label}
              </button>
            ))}
          </div>
        ) : (
          <div class="rounded-lg border border-primary-main/25 bg-paper-elevation3 p-4 text-[12px] text-text-secondary">
            <strong class="text-primary-main block mb-1">{text('接近的决策模式已启用', 'Close-decision mode is on')}</strong>
            {text('练习最优与次优行动 EV 相差不超过 0.45 BB 的手牌。', 'Practice close decisions where the EV gap between the two best actions is at most 0.45 BB.')}
          </div>
        )}
      </div>
    )
  }
}
