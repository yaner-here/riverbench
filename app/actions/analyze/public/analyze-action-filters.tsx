import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { analyzeFilterCopy } from './analyze-filter-copy.ts'
import { analyzeCopy } from './analyze-copy.ts'
import { on } from 'remix/component'
import type { Handle, RemixElement } from 'remix/component'
import { grid } from '../../../data/public/poker.js'
import { WorkbenchIcon } from '../../../ui/public/icons.tsx'
import { HERO_PREFLOP_OPTIONS, type AnalyzeFilterState } from './analyze-types.ts'

type StreetActionFiltersProps = {
  onClosePopovers: () => void
  chipBtn: (selected: boolean) => string
  filters: AnalyzeFilterState
  onChangeFilters: (updater: (prev: AnalyzeFilterState) => AnalyzeFilterState, applyNow?: boolean) => void
  toggleItem: <T>(arr: readonly T[], value: T) => T[]
  footerBar: (onResetSection: () => void) => RemixElement
}

export function StreetActionFilters(handle: Handle<StreetActionFiltersProps>) {
  return () => {
    const locale = getUiLocale(handle)
    const copy = analyzeFilterCopy(locale)
    const analysis = analyzeCopy(locale)
    const { onClosePopovers, chipBtn, filters, onChangeFilters, toggleItem, footerBar } = handle.props

    return (
      <div
        role="dialog"
        aria-label={copy.sections.streets}
        class="rw-surface absolute left-0 top-[calc(100%+6px)] z-40 flex w-[min(700px,95vw)] flex-col gap-4 rounded-lg border border-white/10 bg-paper-elevation4 p-4 shadow-elevation-9"
      >
        <div class="flex items-center justify-between">
          <strong class="text-[14px] font-semibold">{copy.sections.streets}</strong>
          <button type="button" class="rw-icon-btn" aria-label={copy.close} mix={on('click', () => onClosePopovers())}>
            <WorkbenchIcon name="close" />
          </button>
        </div>

        <div class="grid gap-4 md:grid-cols-2">
          <div class="flex flex-col gap-1.5">
            <span class="text-[12px] text-text-secondary">{copy.streets}</span>
            <div class="flex flex-wrap gap-1.5">
              {(
                [
                  ['preflop', analysis.breakdown.preflop],
                  ['flop', analysis.breakdown.flop],
                  ['turn', analysis.breakdown.turn],
                  ['river', analysis.breakdown.river],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  class={chipBtn(filters.streets.includes(val))}
                  aria-pressed={filters.streets.includes(val)}
                  mix={on('click', () =>
                    onChangeFilters((prev) => ({ ...prev, streets: toggleItem(prev.streets, val) })),
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div class="flex flex-col gap-1.5">
            <span class="text-[12px] text-text-secondary">{copy.heroRelativePosition}</span>
            <div class="rw-toggle-group">
              {(
                [
                  ['all', copy.any],
                  ['OOP', 'OOP'],
                  ['IP', 'IP'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  class="rw-toggle-btn flex-1"
                  aria-pressed={filters.relPos === val}
                  mix={on('click', () => onChangeFilters((prev) => ({ ...prev, relPos: val })))}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div class="flex items-center justify-between rounded-sm border border-white/10 bg-paper-elevation2 px-3 py-2">
          <div>
            <div class="text-[12px] font-semibold">{copy.vpipToggle}</div>
            <div class="text-[11px] text-text-secondary">{copy.vpipDescription}</div>
          </div>
          <label class="inline-flex cursor-pointer items-center gap-2 text-[12px]">
            <input
              type="checkbox"
              checked={filters.vpipOnly}
              mix={on('change', (e) => {
                const checked = e.currentTarget.checked
                onChangeFilters((prev) => ({ ...prev, vpipOnly: checked }))
              })}
            />
            <span>{copy.vpipOnly}</span>
          </label>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-[12px] text-text-secondary">{copy.potType}</span>
          <div class="flex flex-wrap gap-1.5">
            {(
              [
                ['RFI', 'RFI'],
                ['SRP', 'SRP'],
                ['Limp', copy.limp],
                ['Iso', 'ISO'],
                ['Squeeze', copy.squeeze],
                ['3-Bet', '3-Bet'],
                ['4-Bet', '4-Bet'],
                ['5-Bet', '5-Bet'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                class={chipBtn(filters.potTypes.includes(val))}
                aria-pressed={filters.potTypes.includes(val)}
                mix={on('click', () =>
                  onChangeFilters((prev) => ({ ...prev, potTypes: toggleItem(prev.potTypes, val) })),
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-[12px] text-text-secondary">{copy.heroPreflopAction}</span>
          <div class="flex flex-wrap gap-1.5">
            {HERO_PREFLOP_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                class={chipBtn(filters.heroPreflopActions.includes(opt.key))}
                aria-pressed={filters.heroPreflopActions.includes(opt.key)}
                mix={on('click', () =>
                  onChangeFilters((prev) => ({
                    ...prev,
                    heroPreflopActions: toggleItem(prev.heroPreflopActions, opt.key),
                  })),
                )}
              >
                {copy.heroActions[opt.key] ?? opt.label}
              </button>
            ))}
          </div>
        </div>

        {footerBar(() =>
          onChangeFilters((prev) => ({
            ...prev,
            streets: [],
            relPos: 'all',
            vpipOnly: false,
            potTypes: [],
            heroPreflopActions: [],
          })),
        )}
      </div>
    )
  }
}

type HandDetailFiltersProps = {
  onClosePopovers: () => void
  filters: AnalyzeFilterState
  onChangeFilters: (updater: (prev: AnalyzeFilterState) => AnalyzeFilterState, applyNow?: boolean) => void
  chipBtn: (selected: boolean) => string
  toggleItem: <T>(arr: readonly T[], value: T) => T[]
  footerBar: (onResetSection: () => void) => RemixElement
}

export function HandDetailFilters(handle: Handle<HandDetailFiltersProps>) {
  return () => {
    const locale = getUiLocale(handle)
    const copy = analyzeFilterCopy(locale)
    const analysis = analyzeCopy(locale)
    const { onClosePopovers, filters, onChangeFilters, chipBtn, toggleItem, footerBar } = handle.props

    return (
      <div
        role="dialog"
        aria-label={copy.sections.details}
        class="rw-surface absolute left-0 top-[calc(100%+6px)] z-40 flex w-[min(760px,95vw)] flex-col gap-4 rounded-lg border border-white/10 bg-paper-elevation4 p-4 shadow-elevation-9"
      >
        <div class="flex items-center justify-between">
          <strong class="text-[14px] font-semibold">{copy.sections.details}</strong>
          <button type="button" class="rw-icon-btn" aria-label={copy.close} mix={on('click', () => onClosePopovers())}>
            <WorkbenchIcon name="close" />
          </button>
        </div>

        <div class="grid gap-4 md:grid-cols-2">
          <div class="flex flex-col gap-2">
            <div class="flex items-center justify-between text-[12px]">
              <span class="text-text-secondary">{copy.startingStack}</span>
              <span class="font-semibold text-primary-main tabular-nums">
                {filters.stackRangeMin} – {filters.stackRangeMax} bb
              </span>
            </div>
            <div class="flex items-center gap-2">
              <input
                type="range"
                min="0"
                max="1000"
                value={String(filters.stackRangeMin)}
                aria-label={copy.minStack}
                class="flex-1 accent-primary-main"
                mix={on('input', (e) => {
                  const val = Math.min(Number(e.currentTarget.value), filters.stackRangeMax)
                  onChangeFilters((prev) => ({ ...prev, stackRangeMin: val }))
                })}
              />
              <input
                type="range"
                min="0"
                max="1000"
                value={String(filters.stackRangeMax)}
                aria-label={copy.maxStack}
                class="flex-1 accent-primary-main"
                mix={on('input', (e) => {
                  const val = Math.max(Number(e.currentTarget.value), filters.stackRangeMin)
                  onChangeFilters((prev) => ({ ...prev, stackRangeMax: val }))
                })}
              />
            </div>
          </div>

          <div class="flex flex-col gap-1.5">
            <span class="text-[12px] text-text-secondary">{analysis.aggression}</span>
            <div class="flex flex-wrap gap-1.5">
              {(
                [
                  ['Raiser', analysis.breakdown.Raiser],
                  ['Caller', analysis.breakdown.Caller],
                  ['Blind', analysis.breakdown.Blind],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  class={chipBtn(filters.aggression.includes(val))}
                  aria-pressed={filters.aggression.includes(val)}
                  mix={on('click', () =>
                    onChangeFilters((prev) => ({ ...prev, aggression: toggleItem(prev.aggression, val) })),
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div class="grid gap-4 md:grid-cols-2">
          <div class="flex flex-col gap-1.5">
            <span class="text-[12px] text-text-secondary">{copy.heroPosition}</span>
            <div class="flex flex-wrap gap-1.5">
              {['SB', 'BB', 'UTG', 'HJ', 'CO', 'BTN', 'MP', 'LJ'].map((pos) => (
                <button
                  key={pos}
                  type="button"
                  class={chipBtn(filters.heroPositions.includes(pos))}
                  aria-pressed={filters.heroPositions.includes(pos)}
                  mix={on('click', () =>
                    onChangeFilters((prev) => ({ ...prev, heroPositions: toggleItem(prev.heroPositions, pos) })),
                  )}
                >
                  {pos}
                </button>
              ))}
            </div>
          </div>

          <div class="flex flex-col gap-1.5">
            <span class="text-[12px] text-text-secondary">{copy.opponentPosition}</span>
            <div class="flex flex-wrap gap-1.5">
              {['SB', 'BB', 'UTG', 'HJ', 'CO', 'BTN', 'MP', 'LJ'].map((pos) => (
                <button
                  key={pos}
                  type="button"
                  class={chipBtn(filters.villainPositions.includes(pos))}
                  aria-pressed={filters.villainPositions.includes(pos)}
                  mix={on('click', () =>
                    onChangeFilters((prev) => ({
                      ...prev,
                      villainPositions: toggleItem(prev.villainPositions, pos),
                    })),
                  )}
                >
                  {pos}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-[12px] text-text-secondary">{copy.effectiveStack}</span>
          <div class="grid grid-cols-9 gap-1 sm:grid-cols-13">
            {Array.from({ length: 25 }, (_, i) => i + 1).map((bb) => {
              const selected = filters.effStackBuckets.includes(bb)
              return (
                <button
                  key={bb}
                  type="button"
                  class={`rounded-sm border py-1 text-[11px] font-medium tabular-nums transition-colors ${
                    selected
                      ? 'border-primary-main bg-primary-main/20 text-primary-main'
                      : 'border-white/10 bg-paper-elevation3 text-text-secondary hover:bg-paper-elevation5'
                  }`}
                  aria-pressed={selected}
                  mix={on('click', () =>
                    onChangeFilters((prev) => ({
                      ...prev,
                      effStackBuckets: toggleItem(prev.effStackBuckets, bb),
                    })),
                  )}
                >
                  {bb === 25 ? '25+' : bb}
                </button>
              )
            })}
          </div>
        </div>

        {footerBar(() =>
          onChangeFilters((prev) => ({
            ...prev,
            stackRangeMin: 0,
            stackRangeMax: 1000,
            heroPositions: [],
            villainPositions: [],
            effStackBuckets: [],
            aggression: [],
          })),
        )}
      </div>
    )
  }
}

type HoleCardFiltersProps = {
  filters: AnalyzeFilterState
  onClosePopovers: () => void
  onChangeFilters: (updater: (prev: AnalyzeFilterState) => AnalyzeFilterState, applyNow?: boolean) => void
  toggleItem: <T>(arr: readonly T[], value: T) => T[]
  footerBar: (onResetSection: () => void) => RemixElement
}

export function HoleCardFilters(handle: Handle<HoleCardFiltersProps>) {
  return () => {
    const copy = analyzeFilterCopy(getUiLocale(handle))
    const { filters, onClosePopovers, onChangeFilters, toggleItem, footerBar } = handle.props

    return (
      <div
        role="dialog"
        aria-label={copy.sections.holeCards}
        class="rw-surface absolute left-0 top-[calc(100%+6px)] z-40 flex w-[min(560px,95vw)] flex-col gap-3 rounded-lg border border-white/10 bg-paper-elevation4 p-4 shadow-elevation-9"
      >
        <div class="flex items-center justify-between">
          <strong class="text-[14px] font-semibold">{copy.handMatrix(filters.handClasses.length)}</strong>
          <button type="button" class="rw-icon-btn" aria-label={copy.close} mix={on('click', () => onClosePopovers())}>
            <WorkbenchIcon name="close" />
          </button>
        </div>

        <div class="flex flex-wrap gap-1.5">
          <button
            type="button"
            class="rw-btn rw-btn-sm rw-btn-outline"
            mix={on('click', () =>
              onChangeFilters((prev) => ({ ...prev, handClasses: grid.filter((h) => h.length === 2) })),
            )}
          >
            {copy.pairs}
          </button>
          <button
            type="button"
            class="rw-btn rw-btn-sm rw-btn-outline"
            mix={on('click', () =>
              onChangeFilters((prev) => ({ ...prev, handClasses: grid.filter((h) => h.endsWith('s')) })),
            )}
          >
            {copy.suited}
          </button>
          <button
            type="button"
            class="rw-btn rw-btn-sm rw-btn-outline"
            mix={on('click', () =>
              onChangeFilters((prev) => ({
                ...prev,
                handClasses: grid.filter((h) => ['A', 'K', 'Q', 'J', 'T'].includes(h[0]!) && ['A', 'K', 'Q', 'J', 'T'].includes(h[1]!)),
              })),
            )}
          >
            {copy.broadway}
          </button>
          <button
            type="button"
            class="rw-btn rw-btn-sm rw-btn-outline"
            mix={on('click', () => onChangeFilters((prev) => ({ ...prev, handClasses: [] })))}
          >
            {copy.clear}
          </button>
        </div>

        <div class="rw-matrix-13x13" role="group" aria-label={copy.handMatrixGroup}>
          {grid.map((hc) => {
            const selected = filters.handClasses.includes(hc)
            const isPair = hc.length === 2
            const isSuited = hc.endsWith('s')
            return (
              <button
                key={hc}
                type="button"
                aria-pressed={selected}
                data-tst={`filter-hole-card-${hc}`}
                class={`rw-matrix-cell flex items-center justify-center text-center ${
                  selected
                    ? 'border-primary-main bg-primary-main/25 text-primary-main'
                    : isPair
                      ? 'bg-paper-elevation6'
                      : isSuited
                        ? 'bg-paper-elevation4'
                        : 'bg-paper-elevation2 text-text-secondary'
                }`}
                mix={on('click', () =>
                  onChangeFilters((prev) => ({ ...prev, handClasses: toggleItem(prev.handClasses, hc) })),
                )}
              >
                <span>{hc}</span>
              </button>
            )
          })}
        </div>

        {footerBar(() => onChangeFilters((prev) => ({ ...prev, handClasses: [] })))}
      </div>
    )
  }
}
