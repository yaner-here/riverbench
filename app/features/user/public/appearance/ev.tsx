import { SegmentedControl } from '../../../../ui/public/controls/segmented-control.tsx'
import type { Handle } from 'remix/component'
import { getUiLocale } from '../../../../ui/public/i18n/locale-scope.tsx'
import { getAppearanceCopy } from './copy.ts'
import type { AppearancePrefs } from '../../../../data/public/settings-defaults.ts'
import { formatBetValue, formatEvValue } from '../../../../ui/public/preferences/appearance-engine.ts'

const evUnitLabels = { bb: 'EV(bb)', pct: 'EV%' }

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
          <SegmentedControl label={copy.betUnit}
            options={['bb', 'pot%', 'bb+pot%', 'pot%+bb']} value={appearance.displayBetAs}
            renderLabel={(u) => copy.betUnits[u]}
            onChange={(u) => updateAppearance({ displayBetAs: u }, copy.betUnitSaved(copy.betUnits[u]))} />
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          <strong class="text-[13px] text-text-primary">{copy.evUnit}</strong>
          <SegmentedControl label={copy.evUnit}
            options={['bb', 'pct']} value={appearance.displayEvAs}
            renderLabel={(unit) => evUnitLabels[unit]}
            onChange={(u) => updateAppearance({ displayEvAs: u }, copy.evUnitSaved(evUnitLabels[u]))} />
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          <strong class="text-[13px] text-text-primary">{copy.mttEvUnit}</strong>
          <SegmentedControl label={copy.mttEvUnit}
            options={['cste', 'bb', 'icm']} value={appearance.displayMttEvAs}
            renderLabel={(u) => copy.mttEvUnits[u]}
            onChange={(u) => updateAppearance({ displayMttEvAs: u })} />
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          <strong class="text-[13px] text-text-primary">{copy.rangeChart}</strong>
          <SegmentedControl label={copy.rangeChart}
            options={['centered', 'left', 'bars']} value={appearance.rangeChartStyle}
            renderLabel={(st) => copy.chartStyles[st]}
            onChange={(st) => updateAppearance({ rangeChartStyle: st })} />
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          <strong class="text-[13px] text-text-primary">{copy.actionGrouping}</strong>
          <SegmentedControl label={copy.actionGrouping}
            options={['none', '4', 'all']} value={appearance.actionsGrouping}
            renderLabel={(g) => copy.actionGroups[g]}
            onChange={(g) => updateAppearance({ actionsGrouping: g }, copy.actionGroupingSaved(copy.actionGroups[g]))} />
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
