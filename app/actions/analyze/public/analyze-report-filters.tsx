import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { analyzeFilterCopy } from './analyze-filter-copy.ts'
import { analyzeCopy } from './analyze-copy.ts'
import { on } from 'remix/component'
import type { Handle, RemixElement } from 'remix/component'
import { WorkbenchIcon } from '../../../ui/public/icons.tsx'
import { TAG_COLORS, type AnalyzeFilterState } from './analyze-types.ts'

type StatisticsFiltersProps = {
  onClosePopovers: () => void
  chipBtn: (selected: boolean) => string
  filters: AnalyzeFilterState
  onChangeFilters: (updater: (prev: AnalyzeFilterState) => AnalyzeFilterState, applyNow?: boolean) => void
  toggleItem: <T>(arr: readonly T[], value: T) => T[]
  footerBar: (onResetSection: () => void) => RemixElement
}

export function StatisticsFilters(handle: Handle<StatisticsFiltersProps>) {
  return () => {
    const locale = getUiLocale(handle)
    const copy = analyzeFilterCopy(locale)
    const analysis = analyzeCopy(locale)
    const { onClosePopovers, chipBtn, filters, onChangeFilters, toggleItem, footerBar } = handle.props

    return (
      <div
        role="dialog"
        aria-label={copy.sections.stats}
        class="rw-surface absolute left-0 top-[calc(100%+6px)] z-40 flex w-[min(740px,95vw)] flex-col gap-4 rounded-lg border border-white/10 bg-paper-elevation4 p-4 shadow-elevation-9"
      >
        <div class="flex items-center justify-between">
          <strong class="text-[14px] font-semibold">{copy.sections.stats}</strong>
          <button type="button" class="rw-icon-btn" aria-label={copy.close} mix={on('click', () => onClosePopovers())}>
            <WorkbenchIcon name="close" />
          </button>
        </div>

        <div class="grid gap-4 md:grid-cols-2">
          <div class="flex flex-col gap-1.5">
            <span class="text-[12px] text-text-secondary">{copy.gtoResults}</span>
            <div class="flex flex-wrap gap-1.5">
              {(
                [
                  ['best', copy.grades.best],
                  ['correct', copy.grades.correct],
                  ['inaccuracy', copy.grades.inaccuracy],
                  ['mistake', copy.grades.mistake],
                  ['blunder', copy.grades.blunder],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  class={chipBtn(filters.gtoResults.includes(val))}
                  aria-pressed={filters.gtoResults.includes(val)}
                  mix={on('click', () =>
                    onChangeFilters((prev) => ({ ...prev, gtoResults: toggleItem(prev.gtoResults, val) })),
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div class="flex flex-col gap-1.5">
            <span class="text-[12px] text-text-secondary">{copy.status}</span>
            <div class="flex flex-wrap gap-1.5">
              {(
                [
                  ['solved', copy.states.solved],
                  ['unsupported_depth', copy.states.unsupported_depth],
                  ['unsolved', copy.states.unsolved],
                  ['no_gto', copy.states.no_gto],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  class={chipBtn(filters.statuses.includes(val))}
                  aria-pressed={filters.statuses.includes(val)}
                  mix={on('click', () =>
                    onChangeFilters((prev) => ({ ...prev, statuses: toggleItem(prev.statuses, val) })),
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div class="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
          {(
            [
              [copy.evLoss, 'evLossMin', 'evLossMax', '0', '148'],
              [copy.evLossPercent, 'evLossPctMin', 'evLossPctMax', '0', '100'],
              [analysis.gtoScore, 'gtoScoreMin', 'gtoScoreMax', '0', '100'],
              [analysis.frequencyDiff, 'freqDiffMin', 'freqDiffMax', '0', '100'],
              [analysis.netBb, 'winLossMin', 'winLossMax', '-100', '100'],
              [copy.potSize, 'potMin', 'potMax', '0', '200'],
            ] as const
          ).map(([title, minKey, maxKey, phMin, phMax]) => (
            <div key={title} class="flex flex-col gap-1 rounded-sm border border-white/10 bg-paper-elevation2 p-2.5">
              <span class="text-[11px] font-medium text-text-secondary">{title}</span>
              <div class="flex items-center gap-1.5">
                <input
                  type="number"
                  step="any"
                  placeholder={phMin}
                  aria-label={copy.minValue(title)}
                  value={filters[minKey]}
                  class="h-7 w-full rounded-sm border border-white/10 bg-paper-elevation3 px-2 text-[12px] tabular-nums focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
                  mix={on('input', (e) => {
                    const v = e.currentTarget.value
                    onChangeFilters((prev) => ({ ...prev, [minKey]: v }))
                  })}
                />
                <span class="text-text-secondary">–</span>
                <input
                  type="number"
                  step="any"
                  placeholder={phMax}
                  aria-label={copy.maxValue(title)}
                  value={filters[maxKey]}
                  class="h-7 w-full rounded-sm border border-white/10 bg-paper-elevation3 px-2 text-[12px] tabular-nums focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
                  mix={on('input', (e) => {
                    const v = e.currentTarget.value
                    onChangeFilters((prev) => ({ ...prev, [maxKey]: v }))
                  })}
                />
              </div>
            </div>
          ))}
        </div>

        {footerBar(() =>
          onChangeFilters((prev) => ({
            ...prev,
            gtoResults: [],
            statuses: [],
            onlySolved: false,
            evLossMin: '',
            evLossMax: '',
            evLossPctMin: '',
            evLossPctMax: '',
            gtoScoreMin: '',
            gtoScoreMax: '',
            freqDiffMin: '',
            freqDiffMax: '',
            winLossMin: '',
            winLossMax: '',
            potMin: '',
            potMax: '',
          })),
        )}
      </div>
    )
  }
}

type GameTypeFiltersProps = {
  onClosePopovers: () => void
  chipBtn: (selected: boolean) => string
  filters: AnalyzeFilterState
  onChangeFilters: (updater: (prev: AnalyzeFilterState) => AnalyzeFilterState, applyNow?: boolean) => void
  toggleItem: <T>(arr: readonly T[], value: T) => T[]
  footerBar: (onResetSection: () => void) => RemixElement
}

export function GameTypeFilters(handle: Handle<GameTypeFiltersProps>) {
  return () => {
    const copy = analyzeFilterCopy(getUiLocale(handle))
    const { onClosePopovers, chipBtn, filters, onChangeFilters, toggleItem, footerBar } = handle.props

    return (
      <div
        role="dialog"
        aria-label={copy.sections.gameType}
        class="rw-surface absolute left-0 top-[calc(100%+6px)] z-40 flex w-[min(560px,95vw)] flex-col gap-4 rounded-lg border border-white/10 bg-paper-elevation4 p-4 shadow-elevation-9"
      >
        <div class="flex items-center justify-between">
          <strong class="text-[14px] font-semibold">{copy.sections.gameType}</strong>
          <button type="button" class="rw-icon-btn" aria-label={copy.close} mix={on('click', () => onClosePopovers())}>
            <WorkbenchIcon name="close" />
          </button>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-[12px] text-text-secondary">{copy.site}</span>
          <div class="flex flex-wrap gap-1.5">
            {['PokerStars', 'GGPoker', 'WPT', 'RiverBench'].map((site) => (
              <button
                key={site}
                type="button"
                class={chipBtn(filters.sites.includes(site))}
                aria-pressed={filters.sites.includes(site)}
                mix={on('click', () =>
                  onChangeFilters((prev) => ({ ...prev, sites: toggleItem(prev.sites, site) })),
                )}
              >
                {site}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-[12px] text-text-secondary">{copy.players}</span>
          <div class="flex flex-wrap gap-1.5">
            {(
              [
                [2, copy.headsUp],
                [6, '6Max'],
                [8, '8Max'],
                [9, '9Max'],
              ] as const
            ).map(([cnt, label]) => (
              <button
                key={cnt}
                type="button"
                class={chipBtn(filters.playersCounts.includes(cnt))}
                aria-pressed={filters.playersCounts.includes(cnt)}
                mix={on('click', () =>
                  onChangeFilters((prev) => ({
                    ...prev,
                    playersCounts: toggleItem(prev.playersCounts, cnt),
                  })),
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-[12px] text-text-secondary">{copy.format}</span>
          <div class="flex flex-wrap gap-1.5">
            {['Cash', 'Hu SnG', 'MTT', 'Spin & Go'].map((fmt) => (
              <button
                key={copy.formats[fmt] ?? fmt}
                type="button"
                class={chipBtn(filters.formats.includes(fmt))}
                aria-pressed={filters.formats.includes(fmt)}
                mix={on('click', () =>
                  onChangeFilters((prev) => ({ ...prev, formats: toggleItem(prev.formats, fmt) })),
                )}
              >
                {copy.formats[fmt] ?? fmt}
              </button>
            ))}
          </div>
        </div>

        {footerBar(() =>
          onChangeFilters((prev) => ({ ...prev, sites: [], playersCounts: [], formats: [] })),
        )}
      </div>
    )
  }
}

type OtherFiltersProps = {
  onClosePopovers: () => void
  filters: AnalyzeFilterState
  onChangeFilters: (updater: (prev: AnalyzeFilterState) => AnalyzeFilterState, applyNow?: boolean) => void
  toggleItem: <T>(arr: readonly T[], value: T) => T[]
  footerBar: (onResetSection: () => void) => RemixElement
}

export function OtherFilters(handle: Handle<OtherFiltersProps>) {
  return () => {
    const copy = analyzeFilterCopy(getUiLocale(handle))
    const { onClosePopovers, filters, onChangeFilters, toggleItem, footerBar } = handle.props

    return (
      <div
        role="dialog"
        aria-label={copy.otherFilters}
        class="rw-surface absolute left-0 top-[calc(100%+6px)] z-40 flex w-[min(560px,95vw)] flex-col gap-4 rounded-lg border border-white/10 bg-paper-elevation4 p-4 shadow-elevation-9"
      >
        <div class="flex items-center justify-between">
          <strong class="text-[14px] font-semibold">{copy.otherFilters}</strong>
          <button type="button" class="rw-icon-btn" aria-label={copy.close} mix={on('click', () => onClosePopovers())}>
            <WorkbenchIcon name="close" />
          </button>
        </div>

        <div class="grid gap-3 sm:grid-cols-2">
          <label class="flex flex-col gap-1 text-[12px] text-text-secondary">
            <span>{copy.nickname}</span>
            <input
              type="text"
              placeholder={copy.nicknamePlaceholder}
              value={filters.nickname}
              class="h-8 rounded-sm border border-white/15 bg-paper-elevation2 px-2.5 text-[12px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
              mix={on('input', (e) => {
                const v = e.currentTarget.value
                onChangeFilters((prev) => ({ ...prev, nickname: v }))
              })}
            />
          </label>

          <label class="flex flex-col gap-1 text-[12px] text-text-secondary">
            <span>{copy.search}</span>
            <input
              type="search"
              placeholder={copy.searchPlaceholder}
              value={filters.search}
              class="h-8 rounded-sm border border-white/15 bg-paper-elevation2 px-2.5 text-[12px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
              mix={on('input', (e) => {
                const v = e.currentTarget.value
                onChangeFilters((prev) => ({ ...prev, search: v }))
              })}
            />
          </label>
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-[12px] text-text-secondary">{copy.tagColors}</span>
          <div class="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
            {TAG_COLORS.map((tc) => {
              const selected = filters.tagColors.includes(tc.id)
              return (
                <button
                  key={tc.id}
                  type="button"
                  aria-pressed={selected}
                  class={`flex items-center gap-2 rounded-sm border px-2.5 py-1.5 text-[12px] transition-colors ${
                    selected
                      ? 'border-primary-main bg-primary-main/15 text-text-primary'
                      : 'border-white/10 bg-paper-elevation2 text-text-secondary hover:bg-paper-elevation5'
                  }`}
                  mix={on('click', () =>
                    onChangeFilters((prev) => ({ ...prev, tagColors: toggleItem(prev.tagColors, tc.id) })),
                  )}
                >
                  <span
                    class="inline-block h-3 w-3 shrink-0 rounded-full"
                    style={{ backgroundColor: tc.hex }}
                  />
                  <span>{copy.tagColorNames[tc.id] ?? tc.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        {footerBar(() =>
          onChangeFilters((prev) => ({ ...prev, nickname: '', tagColors: [], search: '' })),
        )}
      </div>
    )
  }
}
