import { on } from 'remix/component'
import type { Handle, RemixNode } from 'remix/component'

import { ranks } from '../../../data/public/poker.js'
import { CardMini, parseCardCode } from '../icons.tsx'
import type { LocaleCode } from '../i18n/i18n.ts'
import { getUiLocale } from '../i18n/locale-scope.tsx'

const BOARD_SLOTS = {
  zh: ['翻牌 1', '翻牌 2', '翻牌 3', '转牌', '河牌'],
  en: ['Flop 1', 'Flop 2', 'Flop 3', 'Turn', 'River'],
}
const COMPACT_SLOTS = ['F1', 'F2', 'F3', 'T', 'R']
const DECK_SUITS = [
  { code: 's', symbol: '♠', name: 'spades', compactColor: '#454547' },
  { code: 'h', symbol: '♥', name: 'hearts', compactColor: '#8c1810' },
  { code: 'd', symbol: '♦', name: 'diamonds', compactColor: '#1e32a8' },
  { code: 'c', symbol: '♣', name: 'clubs', compactColor: '#0f8624' },
] as const

export function boardSlotLabel(index: number, locale: LocaleCode): string {
  const slots = BOARD_SLOTS[locale === 'zh' ? 'zh' : 'en']
  return slots[index] ?? slots[4]!
}

type BoardCardPickerProps = {
  cards: readonly string[]
  activeSlot: number | null
  lastAvailableSlot?: number
  layout?: 'expanded' | 'compact'
  deckHeader?: RemixNode
  testIdPrefix?: string
  onSelectSlot: (index: number) => void
  onPickCard: (code: string) => void
}

export function BoardCardPicker(handle: Handle<BoardCardPickerProps>) {
  return () => {
    const locale = getUiLocale(handle)
    const { cards, activeSlot, lastAvailableSlot, layout, deckHeader, testIdPrefix, onSelectSlot, onPickCard } = handle.props
    const compact = layout === 'compact'
    const usedCards = new Set(cards.filter((_, index) => index !== activeSlot))
    const selectedCard = activeSlot === null ? undefined : cards[activeSlot]

    return (
      <>
        <div class={compact ? 'flex items-center gap-2 flex-wrap' : 'grid grid-cols-5 gap-2'}>
          {COMPACT_SLOTS.map((abbreviation, index) => {
            const card = cards[index]
            const active = activeSlot === index
            const label = boardSlotLabel(index, locale)
            return (
              <button
                key={index}
                type="button"
                data-tst={testIdPrefix ? `${testIdPrefix}-slot-${index}` : undefined}
                aria-label={compact ? locale === 'zh' ? `公共牌槽位 ${index + 1}` : `Board card slot ${index + 1}` : undefined}
                aria-pressed={active}
                disabled={lastAvailableSlot !== undefined && index > lastAvailableSlot}
                class={compact
                  ? 'w-12 h-16 rounded-md border flex flex-col items-center justify-center font-bold text-[14px]'
                  : 'rounded-lg border p-2 flex flex-col items-center gap-1 bg-paper-elevation3 transition-colors'}
                style={{
                  borderColor: active ? 'var(--palette-primary-main)' : compact ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.1)',
                  background: compact
                    ? card ? 'var(--palette-paper-elevation4)' : 'var(--palette-paper-elevation3)'
                    : active ? 'rgba(130,222,209,0.12)' : undefined,
                  boxShadow: !compact && active ? '0 0 0 1px rgba(130,222,209,0.35)' : undefined,
                }}
                mix={on('click', () => onSelectSlot(index))}
              >
                {compact ? (
                  card ? <span>{card}</span> : <span class="text-[11px] text-text-secondary">{abbreviation}</span>
                ) : (
                  <>
                    <span class="text-[10px]" style={{ color: active ? 'var(--palette-primary-main)' : 'var(--palette-text-secondary)' }}>
                      {locale === 'zh' ? `第 ${index + 1} 张` : `Card ${index + 1}`} · {label}
                    </span>
                    {card ? <CardMini {...parseCardCode(card)} /> : (
                      <span class="text-[14px]" style={{ color: active ? 'var(--palette-primary-main)' : 'var(--palette-text-secondary)' }}>+</span>
                    )}
                  </>
                )}
              </button>
            )
          })}
        </div>

        {activeSlot === null ? null : (
          <div class={compact ? 'rounded-lg border border-white/15 bg-paper-elevation3 p-2.5 flex flex-col gap-1.5' : 'overflow-x-auto'}>
            {deckHeader}
            <div
              class={compact ? 'grid grid-cols-13 gap-1' : 'grid gap-1.5 min-w-[540px]'}
              style={compact ? undefined : { gridTemplateColumns: 'repeat(13, minmax(0, 1fr))', columnGap: '0.25rem' }}
              data-tst={testIdPrefix ? `${testIdPrefix}-deck-grid` : undefined}
            >
              {DECK_SUITS.flatMap(({ code: suit, symbol, name, compactColor }) =>
                [...ranks].map((rank) => {
                  const code = `${rank}${suit}`
                  const selected = selectedCard === code
                  const label = compact ? code : `${rank}${symbol}`
                  return (
                    <button
                      key={code}
                      type="button"
                      data-tst={testIdPrefix ? `${testIdPrefix}-card-${code}` : undefined}
                      disabled={usedCards.has(code)}
                      aria-label={label}
                      aria-pressed={selected}
                      class={compact
                        ? 'rounded px-1 py-1 text-[10px] font-bold border border-white/10 hover:border-primary-main disabled:opacity-25'
                        : 'h-9 rounded border font-bold text-[12px] text-white transition hover:brightness-110 disabled:opacity-25 disabled:cursor-not-allowed'}
                      style={{
                        background: compact ? compactColor : `var(--clr-${name})`,
                        borderColor: selected ? 'var(--palette-primary-main)' : compact ? undefined : 'rgba(255,255,255,0.14)',
                        boxShadow: !compact && selected ? '0 0 0 1px var(--palette-primary-main)' : undefined,
                      }}
                      mix={on('click', () => onPickCard(code))}
                    >
                      {label}
                    </button>
                  )
                }),
              )}
            </div>
          </div>
        )}
      </>
    )
  }
}
