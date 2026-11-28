import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import type { AppearancePrefs, CardThemeMode, ColorSlotKey } from '../../../data/public/settings-defaults.ts'
import { CARD_BACK_SWATCHES } from '../../../ui/public/appearance-engine.ts'
import { CardMini } from '../../../ui/public/icons.tsx'

type AppearanceCardsProps = {
  appearance: AppearancePrefs
  updateAppearance: (patch: Partial<AppearancePrefs>, message?: string) => void
  updateColorSlot: (slot: ColorSlotKey, value: string) => void
}

export function AppearanceCards(handle: Handle<AppearanceCardsProps>) {
  return () => {
    const { appearance, updateAppearance, updateColorSlot } = handle.props

    return (
      <div class="flex flex-col gap-4">
        <div class="rw-surface flex flex-col gap-4 p-5" data-tst="appearance-card-themes">
          <h2 class="text-[15px] font-semibold text-text-primary">牌面花色与样式 · Cards</h2>

          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <strong class="text-[13px] text-text-primary">花色颜色模式 (Deck Colors)</strong>
              <p class="text-[11px] text-text-secondary">
                4 色牌面为方块(♦)使用蓝色、梅花(♣)使用绿色；2 色牌面采用经典红黑配色。
              </p>
            </div>
            <div class="rw-toggle-group">
              <button
                type="button"
                class="rw-toggle-btn"
                data-tst="deck-colors-4"
                aria-pressed={appearance.deckColors === 4}
                mix={on('click', () => updateAppearance({ deckColors: 4 }, '已切换为 4 色牌面。'))}
              >
                Four-Color Deck (4色)
              </button>
              <button
                type="button"
                class="rw-toggle-btn"
                data-tst="deck-colors-2"
                aria-pressed={appearance.deckColors === 2}
                mix={on('click', () => updateAppearance({ deckColors: 2 }, '已切换为 2 色经典牌面。'))}
              >
                Two-Color Classic (2色)
              </button>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
            <div>
              <strong class="text-[13px] text-text-primary">扑克牌底色风格 (Card Theme)</strong>
              <p class="text-[11px] text-text-secondary">
                Colored 全彩底牌或 Blank 极简素净样式。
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
                  mix={on('click', () => updateAppearance({ cardTheme: mode }, `已切换牌面样式为 ${mode}。`))}
                >
                  {mode === 'colored' ? 'Colored (全彩)' : 'Blank (极简)'}
                </button>
              ))}
            </div>
          </div>

          {/* Suit Color Pickers */}
          <div class="grid grid-cols-2 gap-2.5 border-t border-white/[0.06] pt-3 sm:grid-cols-4">
            {(
              [
                ['spades', '黑桃 ♠'],
                ['hearts', '红桃 ♥'],
                ['diamonds', '方块 ♦'],
                ['clubs', '梅花 ♣'],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                for={`cards-color-${key}`}
                class="flex items-center justify-between rounded-sm bg-paper-elevation3 px-2.5 py-2 text-[12px]"
              >
                <span>{label}</span>
                <input
                  id={`cards-color-${key}`}
                  name={`cards-color-${key}`}
                  type="color"
                  aria-label={label}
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
              <strong class="text-[13px] text-text-primary">牌背风格 · Card Back</strong>
              <input
                id="appearance-card-back-color"
                name="cardBackColor"
                type="color"
                data-tst="color-picker-cardBack"
                aria-label="自定义牌背颜色"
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
                  <span>{sw.label}</span>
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
              aria-label="Card back preview"
            >
              <div class="h-[36px] w-[22px] rounded-xs border border-white/25" />
            </div>
          </div>
        </div>
      </div>
    )
  }
}
