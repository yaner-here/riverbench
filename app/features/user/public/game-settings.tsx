import { SegmentedControl } from '../../../ui/public/controls/segmented-control.tsx'
import { getUiLocale } from '../../../ui/public/i18n/locale-scope.tsx'
import { getUserCopy } from './copy.ts'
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
    const locale = getUiLocale(handle)
    const copy = getUserCopy(locale)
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
          <strong class="text-[15px] text-text-primary">{copy.cashTitle}</strong>
          <p class="mt-0.5 text-[12px] text-text-secondary">
            {copy.cashDescription}
          </p>
          <div class="mt-2.5 flex flex-wrap gap-3">
            <SegmentedControl label={copy.cashTitle}
              options={['General', 'Simple']} value={cashType}
              renderLabel={(tOpt) => copy.solutions[tOpt]}
              onChange={onCashTypeClick} />
            <SegmentedControl label={copy.cashRake}
              options={['NL50', 'NL500', 'GG NL50', 'GG NL500']} value={cashRake}
              onChange={onCashRakeClick} />
          </div>
        </div>

        <div class="border-t border-white/[0.06] pt-4" data-tst="analyzer-settings-card-spins">
          <strong class="text-[15px] text-text-primary">{copy.spinsTitle}</strong>
          <p class="mt-0.5 text-[12px] text-text-secondary">
            {copy.spinsDescription}
          </p>
          <div class="mt-2.5 flex flex-wrap gap-3">
            <SegmentedControl label={copy.spinsTitle}
              options={['General', 'Simple']} value={spinsType}
              renderLabel={(tOpt) => copy.solutions[tOpt]}
              onChange={onSpinsTypeClick} />
            <SegmentedControl label={copy.spinsLimps}
              options={['Yes', 'No']} value={spinsLimps}
              renderLabel={(l) => copy.limps[l]}
              onChange={onSpinsLimpsClick} />
          </div>
        </div>

        <div class="border-t border-white/[0.06] pt-4" data-tst="analyzer-settings-card-mtt">
          <strong class="text-[15px] text-text-primary">{copy.mttTitle}</strong>
          <p class="mt-0.5 text-[12px] text-text-secondary">
            {copy.mttDescription}
          </p>
          <div class="mt-2.5 flex flex-wrap gap-3">
            <SegmentedControl label={copy.mttTitle}
              options={['Auto', 'ICM', 'ChipEV']} value={mttMode}
              renderLabel={(mode) => mode === 'Auto' ? copy.automatic : mode === 'ChipEV' ? 'Chip EV' : mode}
              onChange={onMttModeClick} />
          </div>
        </div>
      </div>
    )
  }
}
