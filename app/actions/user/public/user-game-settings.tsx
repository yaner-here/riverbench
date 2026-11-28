import { on } from 'remix/component'
import type { Handle } from 'remix/component'

type UserGameSettingsProps = {
  cashType: 'Simple' | 'General'
  cashRake: string
  spinsType: 'Simple' | 'General'
  spinsLimps: 'Yes' | 'No'
  mttMode: 'Auto' | 'ICM' | 'ChipEV'
  onCashTypeClick: (tOpt: 'Simple' | 'General') => void
  onCashRakeClick: (r: string) => void
  onSpinsTypeClick: (tOpt: 'Simple' | 'General') => void
  onSpinsLimpsClick: (l: 'Yes' | 'No') => void
  onMttModeClick: (mode: 'Auto' | 'ICM' | 'ChipEV') => void
}

export function UserGameSettings(handle: Handle<UserGameSettingsProps>) {
  return () => {
    const {
      cashType,
      cashRake,
      spinsType,
      spinsLimps,
      mttMode,
      onCashTypeClick,
      onCashRakeClick,
      onSpinsTypeClick,
      onSpinsLimpsClick,
      onMttModeClick,
    } = handle.props

    return (
      <div class="rw-surface flex flex-col gap-5 p-5" data-tst="solver-settings">
        <div data-tst="analyzer-settings-card-cash">
          <strong class="text-[15px] text-text-primary">Cash Default Solution</strong>
          <p class="mt-0.5 text-[12px] text-text-secondary">
            导入 Cash 手牌时默认匹配的求解树类型与抽水结构：
          </p>
          <div class="mt-2.5 flex flex-wrap gap-3">
            <div class="rw-toggle-group">
              {(['General', 'Simple'] as const).map((tOpt) => (
                <button
                  key={tOpt}
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={cashType === tOpt}
                  mix={on('click', () => onCashTypeClick(tOpt))}
                >
                  {tOpt}
                </button>
              ))}
            </div>
            <div class="rw-toggle-group">
              {['NL50', 'NL500', 'GG NL50', 'GG NL500'].map((r) => (
                <button
                  key={r}
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={cashRake === r}
                  mix={on('click', () => onCashRakeClick(r))}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div class="border-t border-white/[0.06] pt-4" data-tst="analyzer-settings-card-spins">
          <strong class="text-[15px] text-text-primary">Spins Default Solution</strong>
          <p class="mt-0.5 text-[12px] text-text-secondary">
            Spin & Go 赛制默认策略复杂度与前位 Limp 开关：
          </p>
          <div class="mt-2.5 flex flex-wrap gap-3">
            <div class="rw-toggle-group">
              {(['General', 'Simple'] as const).map((tOpt) => (
                <button
                  key={tOpt}
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={spinsType === tOpt}
                  mix={on('click', () => onSpinsTypeClick(tOpt))}
                >
                  {tOpt}
                </button>
              ))}
            </div>
            <div class="rw-toggle-group">
              {(['Yes', 'No'] as const).map((l) => (
                <button
                  key={l}
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={spinsLimps === l}
                  mix={on('click', () => onSpinsLimpsClick(l))}
                >
                  Limps: {l}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div class="border-t border-white/[0.06] pt-4" data-tst="analyzer-settings-card-mtt">
          <strong class="text-[15px] text-text-primary">MTT Default Solution</strong>
          <p class="mt-0.5 text-[12px] text-text-secondary">
            锦标赛手牌分析时的默认 ICM / ChipEV 匹配规则：
          </p>
          <div class="mt-2.5 flex flex-wrap gap-3">
            <div class="rw-toggle-group">
              {(['Auto', 'ICM', 'ChipEV'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={mttMode === mode}
                  mix={on('click', () => onMttModeClick(mode))}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    )
  }
}
