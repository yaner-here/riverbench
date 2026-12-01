import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { analyzeCopy } from './analyze-copy.ts'
import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { StatsSummary, StatsBreakdown } from './analyze-stats-ui.tsx'
import type { HandStatsBreakdownRow, HandStatsSummary } from '../../../data/public/hand-history-types.ts'

export interface StatsViewProps {
  data: HandStatsSummary | null
  loading: boolean
  importingDemo: boolean
  embedded?: boolean
  onImportDemo: () => void
}

export type StatsBreakdownTab = 'street' | 'preflopAction' | 'position' | 'aggression'

export function StatsView(handle: Handle<StatsViewProps>) {
  let activeTab: StatsBreakdownTab = 'street'

  return () => {
    const copy = analyzeCopy(getUiLocale(handle))
    const { data, loading, importingDemo, embedded, onImportDemo } = handle.props
    const stats: HandStatsSummary = data ?? {
      handsCount: 0,
      movesCount: 0,
      gtoScorePct: null,
      avgEvLossPer100HandsBb: null,
      avgEvLossPotPct: null,
      evLossPer100MistakesBb: null,
      freqDiffPct: null,
      byStreet: [],
      byPreflopAction: [],
      byPosition: [],
      byAggression: [],
    }

    const activeRows: HandStatsBreakdownRow[] =
      activeTab === 'street'
        ? stats.byStreet
        : activeTab === 'preflopAction'
          ? stats.byPreflopAction
          : activeTab === 'position'
            ? stats.byPosition
            : stats.byAggression

    const onActiveTabClick = (id: 'position' | 'street' | 'preflopAction' | 'aggression') => {
      activeTab = id
      void handle.update()
    }

    return (
      <div class="flex flex-col gap-4">
        <div class="flex items-center justify-between">
          {embedded ? (
            <h2 class="font-heading text-[16px] font-bold">{copy.statOverview}</h2>
          ) : (
            <h1 class="font-heading text-[18px] font-bold">{copy.statOverview}</h1>
          )}
          {loading ? <span class="text-[12px] text-text-secondary">{copy.loading}</span> : null}
        </div>

        {/* 5 KPI Cards */}
        <StatsSummary stats={stats} />

        {!embedded && stats.handsCount === 0 && !loading ? (
          <div class="rw-surface flex flex-col items-center gap-3 rounded-lg border border-white/10 bg-paper-elevation1 p-8 text-center">
            <div class="text-[15px] font-semibold">{copy.noStatistics}</div>
            <p class="text-[12px] text-text-secondary">{copy.startStatistics}</p>
            <button
              type="button"
              class="rw-btn rw-btn-md rw-btn-primary"
              disabled={importingDemo}
              mix={on('click', () => onImportDemo())}
            >
              {importingDemo ? copy.importing : copy.importDemo}
            </button>
          </div>
        ) : null}

        {/* 4 Breakdown Tabs */}
        <StatsBreakdown activeTab={activeTab} activeRows={activeRows} onActiveTabClick={onActiveTabClick} />
      </div>
    )
  }
}
