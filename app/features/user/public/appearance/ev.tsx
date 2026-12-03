import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { getUiLocale } from '../../../../ui/public/i18n/locale-scope.tsx'
import { getAppearanceCopy } from './copy.ts'
import type {
  AppearancePrefs,
  EvDisplayUnit,
} from '../../../../data/public/settings-defaults.ts'
import { formatBetValue, formatEvValue } from '../../../../ui/public/preferences/appearance-engine.ts'

type AppearanceEvIcmProps = {
  appearance: AppearancePrefs
  updateAppearance: (patch: Partial<AppearancePrefs>, message?: string) => void
}

export function AppearanceEvIcm(handle: Handle<AppearanceEvIcmProps>) {
  return () => {
    const copy = getAppearanceCopy(getUiLocale(handle))
    const { appearance, updateAppearance } = handle.props

    return (
      <div class="rw-surface flex flex-col gap-4 p-5" data-tst="appearance-ev-icm-preview">
        <h2 class="text-[15px] font-semibold text-text-primary">{copy.otherDisplay}</h2>

        <div class="flex flex-wrap items-center justify-between gap-3">
          <strong class="text-[13px] text-text-primary">{copy.betUnit}</strong>
          <div class="rw-toggle-group">
            {(['bb', 'pot%', 'bb+pot%', 'pot%+bb'] as const).map((u) => (
              <button
                key={u}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={appearance.displayBetAs === u}
                mix={on('click', () => updateAppearance({ displayBetAs: u }, copy.betUnitSaved(copy.betUnits[u])))}
              >
                {copy.betUnits[u]}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          <strong class="text-[13px] text-text-primary">{copy.evUnit}</strong>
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
                mix={on('click', () => updateAppearance({ displayEvAs: u }, copy.evUnitSaved(label)))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          <strong class="text-[13px] text-text-primary">{copy.mttEvUnit}</strong>
          <div class="rw-toggle-group">
            {(['cste', 'bb', 'icm'] as const).map((u) => (
              <button
                key={u}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={appearance.displayMttEvAs === u}
                mix={on('click', () => updateAppearance({ displayMttEvAs: u }))}
              >
                {copy.mttEvUnits[u]}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          <strong class="text-[13px] text-text-primary">{copy.rangeChart}</strong>
          <div class="rw-toggle-group">
            {(['centered', 'left', 'bars'] as const).map((st) => (
              <button
                key={st}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={appearance.rangeChartStyle === st}
                mix={on('click', () => updateAppearance({ rangeChartStyle: st }))}
              >
                {copy.chartStyles[st]}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          <strong class="text-[13px] text-text-primary">{copy.actionGrouping}</strong>
          <div class="rw-toggle-group">
            {(['none', '4', 'all'] as const).map((g) => (
              <button
                key={g}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={appearance.actionsGrouping === g}
                mix={on('click', () => updateAppearance({ actionsGrouping: g }, copy.actionGroupingSaved(copy.actionGroups[g])))}
              >
                {copy.actionGroups[g]}
              </button>
            ))}
          </div>
        </div>

        <div class="rw-surface-2 flex items-center justify-between px-3.5 py-2.5 text-[12px]">
          <span class="text-text-secondary">{copy.formattingExample}</span>
          <strong class="text-primary-main tabular-nums">
            {copy.bet} {formatBetValue(3.3, 10, appearance.displayBetAs)} · EV {formatEvValue(1.45, 10, appearance.displayEvAs)}
          </strong>
        </div>
      </div>
    )
  }
}
