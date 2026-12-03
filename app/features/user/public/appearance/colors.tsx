import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { getUiLocale } from '../../../../ui/public/i18n/locale-scope.tsx'
import { getAppearanceCopy } from './copy.ts'
import type { AppearancePrefs, AppearancePresetId, ColorSlotKey } from '../../../../data/public/settings-defaults.ts'
import { APPEARANCE_PRESETS, COLOR_SLOT_GROUPS } from '../../../../ui/public/preferences/appearance-engine.ts'

const PREVIEW_CELLS = [
  { hand: 'AA', freqR: 85, freqC: 15, freqX: 0, ev: '+6.42' },
  { hand: 'AKs', freqR: 68, freqC: 24, freqX: 8, ev: '+3.18' },
  { hand: 'J8o', freqR: 35, freqC: 45, freqX: 0, ev: '+0.61' },
  { hand: '77', freqR: 15, freqC: 60, freqX: 25, ev: '+1.05' },
]

type AppearanceColorsProps = {
  appearance: AppearancePrefs
  selectPreset: (presetId: AppearancePresetId) => void
  updateColorSlot: (slot: ColorSlotKey, value: string) => void
}

export function AppearanceColors(handle: Handle<AppearanceColorsProps>) {
  return () => {
    const copy = getAppearanceCopy(getUiLocale(handle))
    const { appearance, selectPreset, updateColorSlot } = handle.props

    return (
      <div class="flex flex-col gap-4">
        <div class="rw-surface flex flex-col gap-4 p-5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-[15px] font-semibold text-text-primary">{copy.colorSlots}</h2>
              <p class="text-[12px] text-text-secondary">
                {copy.colorSlotsDescription}
              </p>
            </div>
            <select
              id="appearance-preset-select"
              name="appearancePreset"
              aria-label={copy.paletteSelect}
              value={appearance.preset}
              class="h-8 rounded-sm border border-white/15 bg-paper-elevation3 px-2.5 text-[12px] text-text-primary"
              mix={on('change', (e) => {
                selectPreset(e.currentTarget.value as AppearancePresetId)
              })}
            >
              {APPEARANCE_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {copy.palettes[p.id]}
                </option>
              ))}
            </select>
          </div>

          <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
            {COLOR_SLOT_GROUPS.filter((group) => group.id !== 'suits').map((group) => (
              <div key={group.id} class="rw-surface-2 flex flex-col gap-2.5 p-3.5">
                <div class="text-[12px] font-semibold text-text-secondary">{copy.colorGroups[group.id]}</div>
                <div class="grid grid-cols-2 gap-2.5">
                  {group.slots.map((slot) => (
                    <label
                      key={slot}
                      for={`appearance-color-${slot}`}
                      class="flex items-center justify-between gap-2 rounded-sm bg-paper-elevation3 px-2.5 py-1.5 text-[12px]"
                    >
                      <span class="truncate text-text-primary">{copy.colors[slot]}</span>
                      <input
                        id={`appearance-color-${slot}`}
                        name={`color-${slot}`}
                        type="color"
                        aria-label={copy.colors[slot]}
                        data-tst={`color-picker-${slot}`}
                        value={appearance.colors[slot]}
                        class="h-6 w-8 cursor-pointer rounded border border-white/15 bg-transparent p-0"
                        mix={on('input', (e) => {
                          updateColorSlot(slot, e.currentTarget.value)
                        })}
                      />
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Live Range Matrix & Equity Buckets Preview */}
        <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div class="rw-surface flex flex-col gap-2.5 p-4" data-tst="appearance-range-grid-preview">
            <div class="flex items-center justify-between">
              <strong class="text-[13px] text-text-primary">{copy.matrixPreview}</strong>
              <span class="text-[11px] text-text-secondary">{copy.palette(copy.palettes[appearance.preset])}</span>
            </div>
            <div class="grid grid-cols-4 gap-1.5">
              {PREVIEW_CELLS.map((c) => {
                const bg = `linear-gradient(90deg, ${appearance.colors.raise} ${c.freqR}%, ${appearance.colors.call} ${c.freqR}% ${c.freqR + c.freqC}%, ${appearance.colors.check} ${c.freqR + c.freqC}% ${c.freqR + c.freqC + c.freqX}%, ${appearance.colors.fold} ${c.freqR + c.freqC + c.freqX}%)`
                return (
                  <div
                    key={c.hand}
                    class="flex h-14 flex-col justify-between rounded-xs border border-white/10 p-1.5 text-[11px] font-bold text-white"
                    style={{
                      background: bg,
                      textShadow: 'var(--range-cell-text-shadow)',
                    }}
                  >
                    <span>{c.hand}</span>
                    {appearance.showMatrixNumbers ? (
                      <span class="text-right text-[10px] font-medium opacity-90">{c.ev}</span>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </div>

          <div class="rw-surface flex flex-col gap-2.5 p-4" data-tst="appearance-eq-buckets-chart">
            <strong class="text-[13px] text-text-primary">{copy.rangePreview}</strong>
            <div
              class="h-5 w-full rounded-sm border border-white/10"
              style={{
                background: `linear-gradient(90deg, ${appearance.colors.gradientStart}, ${appearance.colors.gradientEnd})`,
              }}
            />
            <div class="flex flex-wrap gap-2 text-[11px]">
              <span
                class="rounded-sm px-2.5 py-1 font-semibold text-black"
                style={{ background: appearance.colors.oop }}
              >
                OOP
              </span>
              <span
                class="rounded-sm px-2.5 py-1 font-semibold text-black"
                style={{ background: appearance.colors.ip }}
              >
                IP
              </span>
              <span
                class="rounded-sm px-2.5 py-1 font-semibold text-black"
                style={{ background: appearance.colors.oopPlus }}
              >
                OOP+1
              </span>
              <span
                class="rounded-sm px-2.5 py-1 font-semibold text-black"
                style={{ background: appearance.colors.range }}
              >
                {copy.colors.range}
              </span>
            </div>
          </div>
        </div>
      </div>
    )
  }
}
