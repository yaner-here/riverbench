import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { analyzeCopy } from './analyze-copy.ts'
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
    const copy = analyzeCopy(getUiLocale(handle))
    const { filters, statusBanner, onFiltersClick } = handle.props

    return (
      <div class="flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex flex-wrap items-center gap-2.5">
          <div class="rw-toggle-group" role="group" aria-label={copy.switchFormat}>
            {(
              [
                ['all', copy.formats.all, 'ALL'],
                ['CASH', copy.formats.CASH, 'CASH'],
                ['TOURNAMENT', copy.formats.TOURNAMENT, 'TOURNAMENT'],
                ['RIVERBENCH', copy.formats.RIVERBENCH, 'RIVERBENCH'],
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
