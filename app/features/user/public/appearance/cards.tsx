import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { getUiLocale } from '../../../../ui/public/i18n/locale-scope.tsx'
import { getAppearanceCopy } from './copy.ts'
import type { AppearancePrefs, CardThemeMode, ColorSlotKey } from '../../../../data/public/settings-defaults.ts'
import { CARD_BACK_SWATCHES } from '../../../../ui/public/preferences/appearance-engine.ts'
import { CardMini } from '../../../../ui/public/icons.tsx'

type AppearanceCardsProps = {
  appearance: AppearancePrefs
  updateAppearance: (patch: Partial<AppearancePrefs>, message?: string) => void
  updateColorSlot: (slot: ColorSlotKey, value: string) => void
}

export function AppearanceCards(handle: Handle<AppearanceCardsProps>) {
  return () => {
    const copy = getAppearanceCopy(getUiLocale(handle))
    const { appearance, updateAppearance, updateColorSlot } = handle.props

    return (
      <div class="flex flex-col gap-4">
        <div class="rw-surface flex flex-col gap-4 p-5" data-tst="appearance-card-themes">
          <h2 class="text-[15px] font-semibold text-text-primary">{copy.deckStyle}</h2>

          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <strong class="text-[13px] text-text-primary">{copy.deckColors}</strong>
              <p class="text-[11px] text-text-secondary">
                {copy.deckColorsDescription}
              </p>
            </div>
            <div class="rw-toggle-group">
              <button
                type="button"
                class="rw-toggle-btn"
                data-tst="deck-colors-4"
                aria-pressed={appearance.deckColors === 4}
                mix={on('click', () => updateAppearance({ deckColors: 4 }, copy.fourColorsSaved))}
              >
                {copy.fourColors}
              </button>
              <button
                type="button"
                class="rw-toggle-btn"
                data-tst="deck-colors-2"
                aria-pressed={appearance.deckColors === 2}
                mix={on('click', () => updateAppearance({ deckColors: 2 }, copy.twoColorsSaved))}
              >
                {copy.twoColors}
              </button>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
            <div>
              <strong class="text-[13px] text-text-primary">{copy.cardTheme}</strong>
              <p class="text-[11px] text-text-secondary">
                {copy.cardThemeDescription}
              </p>
            </div>
            <div class="rw-toggle-group">
              {(['colored', 'blank'] as CardThemeMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  class="rw-toggle-btn"
                  data-tst={`card-theme-${mode}`}
                  aria-pressed={appearance.cardTheme === mode}
                  mix={on('click', () => updateAppearance({ cardTheme: mode }, copy.cardThemeSaved(copy.cardThemes[mode])))}
                >
                  {copy.cardThemes[mode]}
                </button>
              ))}
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
            <div>
              <strong id="board-deal-motion-label" class="text-[13px] text-text-primary">{copy.boardDealMotion}</strong>
              <p class="text-[11px] text-text-secondary">{copy.boardDealMotionDescription}</p>
            </div>
            <div class="rw-toggle-group flex-wrap" role="group" aria-labelledby="board-deal-motion-label">
              {(['system', 'full', 'off'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  class="rw-toggle-btn"
                  data-tst={`board-deal-motion-${mode}`}
                  aria-pressed={appearance.boardDealMotion === mode}
                  mix={on('click', () => updateAppearance({ boardDealMotion: mode }))}
                >
                  {copy.boardDealMotionModes[mode]}
                </button>
              ))}
            </div>
          </div>

          {/* Suit Color Pickers */}
          <div class="grid grid-cols-2 gap-2.5 border-t border-white/[0.06] pt-3 sm:grid-cols-4">
            {(['spades', 'hearts', 'diamonds', 'clubs'] as const).map((key) => (
              <label
                key={key}
                for={`cards-color-${key}`}
                class="flex items-center justify-between rounded-sm bg-paper-elevation3 px-2.5 py-2 text-[12px]"
              >
                <span>{copy.colors[key]}</span>
                <input
                  id={`cards-color-${key}`}
                  name={`cards-color-${key}`}
                  type="color"
                  aria-label={copy.colors[key]}
                  value={appearance.colors[key]}
                  class="h-6 w-8 cursor-pointer rounded border border-white/15 bg-transparent p-0"
                  mix={on('input', (e) => updateColorSlot(key, e.currentTarget.value))}
                />
              </label>
            ))}
          </div>

          {/* Card Back Swatches */}
          <div class="flex flex-col gap-2 border-t border-white/[0.06] pt-3" data-tst="appearance-card-backs">
            <div class="flex items-center justify-between">
              <strong class="text-[13px] text-text-primary">{copy.colors.cardBack}</strong>
              <input
                id="appearance-card-back-color"
                name="cardBackColor"
                type="color"
                data-tst="color-picker-cardBack"
                aria-label={copy.cardBackColor}
                value={appearance.cardBack}
                class="h-6 w-8 cursor-pointer rounded border border-white/15 bg-transparent p-0"
                mix={on('input', (e) => updateColorSlot('cardBack', e.currentTarget.value))}
              />
            </div>
            <div class="flex flex-wrap gap-2">
              {CARD_BACK_SWATCHES.map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  class={
                    'flex items-center gap-2 rounded-sm border px-2.5 py-1.5 text-[12px] transition ' +
                    (appearance.cardBack === sw.color
                      ? 'border-primary-main bg-primary-main/10 text-text-primary'
                      : 'border-white/10 bg-paper-elevation3 text-text-secondary hover:border-white/25')
                  }
                  mix={on('click', () => updateColorSlot('cardBack', sw.color))}
                >
                  <span class="h-4 w-3 rounded-xs border border-white/20" style={{ background: sw.color }} />
                  <span>{copy.cardBacks[sw.id]}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Live Card Preview */}
          <div class="rw-surface-2 flex flex-wrap items-center gap-3 p-4">
            <CardMini rank="A" suit="s" tall />
            <CardMini rank="K" suit="h" tall />
            <CardMini rank="Q" suit="d" tall />
            <CardMini rank="J" suit="c" tall />
            <div
              class="flex h-[48px] w-[34px] items-center justify-center rounded-[5px] border border-white/25 shadow-md"
              style={{ background: appearance.cardBack }}
              aria-label={copy.cardBackPreview}
            >
              <div class="h-[36px] w-[22px] rounded-xs border border-white/25" />
            </div>
          </div>
        </div>
      </div>
    )
  }
}
