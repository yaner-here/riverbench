import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { analyzeFilterCopy } from './analyze-filter-copy.ts'
import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'

import { countActiveFilterBadges, type AnalyzeFilterState, type FilterPopoverId } from './analyze-types.ts'
import { AnalyzeFilterToolbar, SavedFilterMenu } from './analyze-filter-toolbar.tsx'
import { StreetActionFilters, HandDetailFilters, HoleCardFilters } from './analyze-action-filters.tsx'
import { StatisticsFilters, GameTypeFilters, OtherFilters } from './analyze-report-filters.tsx'
import type { SavedFilterRecord } from '../../../data/public/hand-history-types.ts'

export interface AnalyzeFilterBarProps {
  filters: AnalyzeFilterState
  appliedFilters?: AnalyzeFilterState
  openPopover: FilterPopoverId | null
  totalMatched: number | null
  savedFilters: SavedFilterRecord[]
  savedMenuOpen: boolean
  savingFilter: boolean
  onTogglePopover: (id: FilterPopoverId) => void
  onClosePopovers: () => void
  onChangeFilters: (updater: (prev: AnalyzeFilterState) => AnalyzeFilterState, applyNow?: boolean) => void
  onApplyFilters: () => void
  onResetFilters: () => void
  onToggleSavedMenu: () => void
  onSaveFilter: (name: string) => void
  onLoadSavedFilter: (item: SavedFilterRecord) => void
  onDeleteSavedFilter: (id: string) => void
}

function toggleItem<T>(arr: readonly T[], value: T): T[] {
  return arr.includes(value) ? arr.filter((x) => x !== value) : [...arr, value]
}

export function AnalyzeFilterBar(handle: Handle<AnalyzeFilterBarProps>) {
  let newFilterName = ''

  return () => {
    const copy = analyzeFilterCopy(getUiLocale(handle))
    const {
      filters,
      appliedFilters,
      openPopover,
      totalMatched,
      savedFilters,
      savedMenuOpen,
      savingFilter,
      onTogglePopover,
      onClosePopovers,
      onChangeFilters,
      onApplyFilters,
      onResetFilters,
      onToggleSavedMenu,
      onSaveFilter,
      onLoadSavedFilter,
      onDeleteSavedFilter,
    } = handle.props

    const effectiveForBadges = appliedFilters ?? filters
    const hasUnappliedDraft =
      appliedFilters !== undefined && JSON.stringify(filters) !== JSON.stringify(appliedFilters)
    const counts = countActiveFilterBadges(effectiveForBadges)
    const totalActive =
      Object.values(counts).reduce((a, b) => a + b, 0) + (effectiveForBadges.batchId ? 1 : 0)

    const pillCls = (active: boolean, hasCount: boolean) =>
      `rw-filter-pill inline-flex items-center gap-1.5 rounded-sm border px-3 text-[12px] font-medium transition-colors ${
        active
          ? 'border-primary-main bg-paper-elevation5 text-text-primary'
          : hasCount
            ? 'border-primary-main/60 bg-paper-elevation4 text-primary-main'
            : 'border-white/10 bg-paper-elevation4 text-text-primary hover:bg-paper-elevation5'
      }`

    const chipBtn = (selected: boolean) =>
      `rounded-sm border px-2.5 py-1 text-[12px] font-medium transition-colors ${
        selected
          ? 'border-primary-main bg-primary-main/15 text-primary-main'
          : 'border-white/10 bg-paper-elevation3 text-text-secondary hover:bg-paper-elevation5 hover:text-text-primary'
      }`

    const footerBar = (onResetSection: () => void) => (
      <div class="flex items-center justify-between gap-3 border-t border-white/10 pt-3 text-[12px]">
        <span class="text-text-secondary tabular-nums">
          {totalMatched === null ? copy.noCount : copy.matchedCount(totalMatched)}{hasUnappliedDraft ? copy.unapplied : ''}
        </span>
        <div class="flex items-center gap-2">
          <button
            type="button"
            class="rw-btn rw-btn-sm rw-btn-outline"
            mix={on('click', () => onResetSection())}
          >
            {copy.resetSection}
          </button>
          <button
            type="button"
            class="rw-btn rw-btn-sm rw-btn-primary"
            mix={on('click', () => onApplyFilters())}
          >
            {copy.apply}
          </button>
        </div>
      </div>
    )

    const onNewFilterNameInput = (e: Dispatched<Event, HTMLInputElement>) => {
      newFilterName = e.currentTarget.value
      void handle.update()
    }
    const onNewFilterNameClick = () => {
      const trimmed = newFilterName.trim()
      if (!trimmed) return
      newFilterName = ''
      onSaveFilter(trimmed)
    }

    return (
      <div class="relative flex flex-col gap-2" data-analyze-popover-zone="true">
        <div class="flex flex-wrap items-center justify-between gap-2">
          {/* Keep exact class="rw-filter-bar" for narrow-screen/contract tests */}
          <AnalyzeFilterToolbar
            counts={counts}
            openPopover={openPopover}
            pillCls={pillCls}
            onTogglePopover={onTogglePopover}
            effectiveForBadges={effectiveForBadges}
            onChangeFilters={onChangeFilters}
            totalActive={totalActive}
            onResetFilters={onResetFilters}
          />

          {/* Saved Filters Dropdown (GET/POST/DELETE /poker/saved-filters/?scope=analyze) */}
          <SavedFilterMenu
            savedMenuOpen={savedMenuOpen}
            onToggleSavedMenu={onToggleSavedMenu}
            savedFilters={savedFilters}
            newFilterName={newFilterName}
            savingFilter={savingFilter}
            onLoadSavedFilter={onLoadSavedFilter}
            onDeleteSavedFilter={onDeleteSavedFilter}
            onNewFilterNameInput={onNewFilterNameInput}
            onNewFilterNameClick={onNewFilterNameClick}
          />
        </div>

        {/* 1. Streets & Actions Popover */}
        {openPopover === 'streets' ? (
          <StreetActionFilters
            onClosePopovers={onClosePopovers}
            chipBtn={chipBtn}
            filters={filters}
            onChangeFilters={onChangeFilters}
            toggleItem={toggleItem}
            footerBar={footerBar}
          />
        ) : null}

        {/* 2. Hand Details Popover */}
        {openPopover === 'details' ? (
          <HandDetailFilters
            onClosePopovers={onClosePopovers}
            filters={filters}
            onChangeFilters={onChangeFilters}
            chipBtn={chipBtn}
            toggleItem={toggleItem}
            footerBar={footerBar}
          />
        ) : null}

        {/* 3. Stats & Results Popover */}
        {openPopover === 'stats' ? (
          <StatisticsFilters
            onClosePopovers={onClosePopovers}
            chipBtn={chipBtn}
            filters={filters}
            onChangeFilters={onChangeFilters}
            toggleItem={toggleItem}
            footerBar={footerBar}
          />
        ) : null}

        {/* 4. Hole Cards 13x13 Matrix Popover */}
        {openPopover === 'holeCards' ? (
          <HoleCardFilters
            filters={filters}
            onClosePopovers={onClosePopovers}
            onChangeFilters={onChangeFilters}
            toggleItem={toggleItem}
            footerBar={footerBar}
          />
        ) : null}

        {/* 5. Game Type Popover */}
        {openPopover === 'gameType' ? (
          <GameTypeFilters
            onClosePopovers={onClosePopovers}
            chipBtn={chipBtn}
            filters={filters}
            onChangeFilters={onChangeFilters}
            toggleItem={toggleItem}
            footerBar={footerBar}
          />
        ) : null}

        {/* 6. Other Popover */}
        {openPopover === 'other' ? (
          <OtherFilters
            onClosePopovers={onClosePopovers}
            filters={filters}
            onChangeFilters={onChangeFilters}
            toggleItem={toggleItem}
            footerBar={footerBar}
          />
        ) : null}
      </div>
    )
  }
}
