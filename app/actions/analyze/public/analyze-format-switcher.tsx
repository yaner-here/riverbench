import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { type AnalyzeFilterState, type FormatGroup } from './analyze-types.ts'

type AnalyzeFormatSwitcherProps = {
  filters: AnalyzeFilterState
  statusBanner: string
  onFiltersClick: (id: FormatGroup) => void
}

export function AnalyzeFormatSwitcher(handle: Handle<AnalyzeFormatSwitcherProps>) {
  return () => {
    const { filters, statusBanner, onFiltersClick } = handle.props

    return (
      <div class="flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex flex-wrap items-center gap-2.5">
          <div class="rw-toggle-group" role="group" aria-label="赛制切换">
            {(
              [
                ['all', '全部', 'ALL'],
                ['CASH', 'Cash', 'CASH'],
                ['TOURNAMENT', 'MTT', 'TOURNAMENT'],
                ['RIVERBENCH', 'RiverBench', 'RIVERBENCH'],
              ] as ReadonlyArray<readonly [FormatGroup, string, string]>
            ).map(([id, label, tst]) => (
              <button
                key={id}
                type="button"
                class="rw-toggle-btn"
                data-tst={tst}
                aria-pressed={filters.formatGroup === id}
                mix={on('click', () => onFiltersClick(id))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {statusBanner ? (
          <div class="flex items-center gap-2">
            <span role="status" class="text-[12px] text-primary-main">
              {statusBanner}
            </span>
          </div>
        ) : null}
      </div>
    )
  }
}
