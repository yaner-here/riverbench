import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { grid } from '../../../data/public/poker.js'
import { type TrainerSettings } from './practice-types.ts'

type TrainerHandSettingsProps = {
  settings: TrainerSettings
  onUpdate: (patch: Partial<TrainerSettings>) => void
  toggleManualHand: (hc: string, settings: TrainerSettings) => void
}

export function TrainerHandSettings(handle: Handle<TrainerHandSettingsProps>) {
  return () => {
    const { settings, onUpdate, toggleManualHand } = handle.props

    return (
      <div class="flex flex-col gap-4 text-[13px]">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <div class="rw-toggle-group">
            {(
              [
                ['manual', '手动'],
                ['hand_type', '手牌类型'],
                ['close_decisions', '接近的决策'],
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
              清除已选 ({settings.manualHands.length || '全部'})
            </button>
          ) : null}
        </div>

        {/* Frequency Range Slider */}
        <div class="rounded-lg border border-white/10 bg-paper-elevation3 p-3 flex flex-col gap-2">
          <div class="flex items-center justify-between text-[12px]">
            <span class="text-text-secondary">频率范围筛选</span>
            <strong class="text-primary-main">从 {settings.freqMin}% 到 {settings.freqMax}%</strong>
          </div>
          <div class="grid grid-cols-2 gap-3 text-[12px]">
            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">最小频率 ({settings.freqMin}%)</span>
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
              <span class="text-text-secondary">最大频率 ({settings.freqMax}%)</span>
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
          <div class="grid grid-cols-13 gap-0.5 max-w-[520px]" role="group" aria-label="13x13 手牌过滤矩阵">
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
                ['all', '全部手牌'],
                ['pairs', '口袋对子'],
                ['suited_aces', '同花 Ax'],
                ['suited_broadway', '同花大牌'],
                ['suited_connectors', '同花连张'],
                ['offsuit_broadway', '非同花大牌'],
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
            <strong class="text-primary-main block mb-1">接近的决策模式已启用</strong>
            系统将优先抽取 GTO 最优与次优行动 EV 差值 ≤ 0.45 bb 的边缘手牌，集中训练高难度决策点。
          </div>
        )}
      </div>
    )
  }
}
