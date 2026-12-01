import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { getAppearanceCopy } from './user-appearance-copy.ts'
import type { AppearancePrefs } from '../../../data/public/settings-defaults.ts'

type AppearanceTableThemeProps = {
  appearance: AppearancePrefs
  updateAppearance: (patch: Partial<AppearancePrefs>, message?: string) => void
}

export function AppearanceTableTheme(handle: Handle<AppearanceTableThemeProps>) {
  return () => {
    const copy = getAppearanceCopy(getUiLocale(handle))
    const { appearance, updateAppearance } = handle.props

    return (
      <div class="rw-surface flex flex-col gap-4 p-5">
        <h2 class="text-[15px] font-semibold text-text-primary">{copy.tabs.text}</h2>

        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <strong class="text-[13px] text-text-primary">{copy.textShadows}</strong>
            <p class="text-[11px] text-text-secondary">{copy.textShadowsDescription}</p>
          </div>
          <div class="rw-toggle-group">
            {(['none', 'drop', 'raised', 'outlined'] as const).map((id) => (
              <button
                key={id}
                type="button"
                class="rw-toggle-btn"
                data-tst={`text-shadow-${id}`}
                aria-pressed={appearance.textShadow === id}
                mix={on('click', () => updateAppearance({ textShadow: id }, copy.shadowSaved(copy.shadows[id])))}
              >
                {copy.shadows[id]}
              </button>
            ))}
          </div>
        </div>

        <label class="flex cursor-pointer items-center justify-between border-t border-white/[0.06] pt-3" for="appearance-show-matrix-numbers">
          <div>
            <strong class="text-[13px] text-text-primary">{copy.matrixNumbers}</strong>
            <div class="text-[11px] text-text-secondary">{copy.matrixNumbersDescription}</div>
          </div>
          <input
            id="appearance-show-matrix-numbers"
            name="showMatrixNumbers"
            type="checkbox"
            checked={appearance.showMatrixNumbers}
            data-tst="toggle-show-numbers"
            mix={on('change', (e) =>
              updateAppearance({ showMatrixNumbers: e.currentTarget.checked }, copy.matrixNumbersSaved),
            )}
          />
        </label>

        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          <div>
            <strong class="text-[13px] text-text-primary">{copy.surfaceTheme}</strong>
            <div class="text-[11px] text-text-secondary">{copy.surfaceThemeDescription}</div>
          </div>
          <div class="rw-toggle-group">
            {(['dark', 'light'] as const).map((th) => (
              <button
                key={th}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={appearance.theme === th}
                mix={on('click', () => updateAppearance({ theme: th }, copy.themeSaved(copy.themes[th])))}
              >
                {copy.themes[th]}
              </button>
            ))}
          </div>
        </div>
      </div>
    )
  }
}

type AppearancePreferredSeatProps = {
  updateAppearance: (patch: Partial<AppearancePrefs>, message?: string) => void
  activeTableSize: number
  seatCount: number
  chosenSeat: number
  appearance: AppearancePrefs
  onActiveTableSizeClick: (size: number) => void
}

export function AppearancePreferredSeat(handle: Handle<AppearancePreferredSeatProps>) {
  return () => {
    const copy = getAppearanceCopy(getUiLocale(handle))
    const {
      updateAppearance,
      activeTableSize,
      seatCount,
      chosenSeat,
      appearance,
      onActiveTableSizeClick,
    } = handle.props

    return (
      <div class="rw-surface flex flex-col gap-4 p-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-[15px] font-semibold text-text-primary">{copy.tabs.seat}</h2>
            <p class="text-[12px] text-text-secondary">
              {copy.preferredSeatDescription}
            </p>
          </div>
          <button
            type="button"
            class="rw-btn rw-btn-sm rw-btn-outline"
            data-tst="appearance-hero-seats-reset"
            mix={on('click', () =>
              updateAppearance(
                { preferredSeat: { 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0 } },
                copy.seatsReset,
              ),
            )}
          >
            {copy.resetSeats}
          </button>
        </div>

        {/* Table Size Pills 2..10 */}
        <div class="flex flex-wrap gap-1.5">
          {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((size) => (
            <button
              key={size}
              type="button"
              data-tst={`appearance-seat-table-${size}`}
              class={
                'h-8 rounded-sm border px-3 text-[12px] font-semibold transition ' +
                (activeTableSize === size
                  ? 'border-primary-main bg-primary-main/15 text-primary-main'
                  : 'border-white/10 bg-paper-elevation3 text-text-secondary hover:text-text-primary')
              }
              mix={on('click', () => onActiveTableSizeClick(size))}
            >
              {copy.tableSize(size)}
            </button>
          ))}
        </div>

        {/* Interactive Table Seat Ring */}
        <div class="rw-surface-2 flex flex-col items-center gap-4 p-5">
          <div class="flex h-36 w-full max-w-md flex-col items-center justify-center rounded-full border-4 border-paper-elevation6 bg-[#132520] shadow-inner">
            <span class="text-[12px] font-semibold text-primary-main">{copy.table(seatCount)}</span>
            <span class="text-[11px] text-text-secondary">{copy.currentSeat(chosenSeat + 1)}</span>
          </div>
          <div class="flex flex-wrap justify-center gap-2">
            {Array.from({ length: seatCount }, (_, idx) => (
              <button
                key={idx}
                type="button"
                aria-pressed={chosenSeat === idx}
                class={
                  'rounded-sm border px-3 py-1.5 text-[12px] font-semibold transition ' +
                  (chosenSeat === idx
                    ? 'border-primary-main bg-primary-main text-button-primary-contrastText'
                    : 'border-white/15 bg-paper-elevation4 text-text-primary hover:border-primary-main/50')
                }
                mix={on('click', () => {
                  const nextSeats = { ...appearance.preferredSeat, [seatCount]: idx }
                  updateAppearance({ preferredSeat: nextSeats }, copy.preferredSeatSaved(seatCount, idx + 1))
                })}
              >
                {copy.seat(idx + 1)}{chosenSeat === idx ? ' (' + copy.hero + ')' : ''}
              </button>
            ))}
          </div>
        </div>
      </div>
    )
  }
}
