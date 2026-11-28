import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import type {
  ActionsGroupingMode,
  AppearancePrefs,
  BetDisplayUnit,
  EvDisplayUnit,
  MttEvDisplayUnit,
  RangeChartStyle,
} from '../../../data/public/settings-defaults.ts'
import { formatBetValue, formatEvValue } from '../../../ui/public/appearance-engine.ts'

type AppearanceEvIcmProps = {
  appearance: AppearancePrefs
  updateAppearance: (patch: Partial<AppearancePrefs>, message?: string) => void
}

export function AppearanceEvIcm(handle: Handle<AppearanceEvIcmProps>) {
  return () => {
    const { appearance, updateAppearance } = handle.props

    return (
      <div class="rw-surface flex flex-col gap-4 p-5" data-tst="appearance-ev-icm-preview">
        <h2 class="text-[15px] font-semibold text-text-primary">其他显示设置 · Bet / EV / Grouping</h2>

        <div class="flex flex-wrap items-center justify-between gap-3">
          <strong class="text-[13px] text-text-primary">下注单位显示 (Display Bet As)</strong>
          <div class="rw-toggle-group">
            {(
              [
                ['bb', 'bb'],
                ['pot%', 'pot%'],
                ['bb+pot%', 'bb + pot%'],
                ['pot%+bb', 'pot% + bb'],
              ] as Array<[BetDisplayUnit, string]>
            ).map(([u, label]) => (
              <button
                key={u}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={appearance.displayBetAs === u}
                mix={on('click', () => updateAppearance({ displayBetAs: u }, `下注单位已切换为 ${label}。`))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          <strong class="text-[13px] text-text-primary">EV 单位显示 (Display EV As)</strong>
          <div class="rw-toggle-group">
            {(
              [
                ['bb', 'EV(bb)'],
                ['pct', 'EV%'],
              ] as Array<[EvDisplayUnit, string]>
            ).map(([u, label]) => (
              <button
                key={u}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={appearance.displayEvAs === u}
                mix={on('click', () => updateAppearance({ displayEvAs: u }, `EV 单位已切换为 ${label}。`))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          <strong class="text-[13px] text-text-primary">MTT EV 显示模式</strong>
          <div class="rw-toggle-group">
            {(
              [
                ['cste', '% Prize Pool'],
                ['bb', 'Chip EV (bb)'],
                ['icm', 'ICM $'],
              ] as Array<[MttEvDisplayUnit, string]>
            ).map(([u, label]) => (
              <button
                key={u}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={appearance.displayMttEvAs === u}
                mix={on('click', () => updateAppearance({ displayMttEvAs: u }))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          <strong class="text-[13px] text-text-primary">Range 图表样式</strong>
          <div class="rw-toggle-group">
            {(
              [
                ['centered', '居中对齐'],
                ['left', '左对齐'],
                ['bars', '柱状图'],
              ] as Array<[RangeChartStyle, string]>
            ).map(([st, label]) => (
              <button
                key={st}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={appearance.rangeChartStyle === st}
                mix={on('click', () => updateAppearance({ rangeChartStyle: st }))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          <strong class="text-[13px] text-text-primary">行动分组 (Actions Grouping)</strong>
          <div class="rw-toggle-group">
            {(
              [
                ['none', '不分组 (None)'],
                ['4', '4 组 (4 Groups)'],
                ['all', '全部合并 (All)'],
              ] as Array<[ActionsGroupingMode, string]>
            ).map(([g, label]) => (
              <button
                key={g}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={appearance.actionsGrouping === g}
                mix={on('click', () => updateAppearance({ actionsGrouping: g }, `行动分组已设为 ${label}。`))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div class="rw-surface-2 flex items-center justify-between px-3.5 py-2.5 text-[12px]">
          <span class="text-text-secondary">实时格式化示例 (Pot 10bb · Bet 3.3bb · EV +1.45bb)：</span>
          <strong class="text-primary-main tabular-nums">
            Bet {formatBetValue(3.3, 10, appearance.displayBetAs)} · EV {formatEvValue(1.45, 10, appearance.displayEvAs)}
          </strong>
        </div>
      </div>
    )
  }
}
