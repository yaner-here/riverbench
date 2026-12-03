import { on, ref } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { HandMatrix } from '../../../../ui/public/poker/hand-matrix.tsx'
import { getUiLocale } from '../../../../ui/public/i18n/locale-scope.tsx'
import { localizePokerHandCategory } from '../../../../ui/public/poker/poker-hand-category-labels.ts'
import { studyCopy } from '../copy.ts'
import type { CustomSolveDraft } from '../solver/nodelock.ts'
import { actionColorMap, buildMatrixGradient, studyHandCoverageNote } from './matrix.ts'
import type { MatrixCell, SpotAction } from '../../../../data/public/gto-library-types.ts'
import type { SpotSolutionModel } from '../../../../data/public/spot-solution.ts'
import type { CurrentStreetStatus } from '../../../../data/public/hand-progression.ts'
import { cards, grid, handClass, parseRange } from '../../../../data/public/poker.js'

type StudyMatrixActionSummaryProps = {
  currentStreetStatus: CurrentStreetStatus
  actionPreview: boolean
  spot: SpotSolutionModel
  previousStrategy?: SpotSolutionModel
  isRangeView: boolean
  colorByCode: Record<string, string>
  highlightedAction: SpotAction | undefined
  selectedHand: string | null
  handInRange: boolean
  chosenCell: MatrixCell | undefined
  onToggleActionHighlight: (activeHighlight: boolean, a: SpotAction) => void
}

export function StudyMatrixActionSummary(handle: Handle<StudyMatrixActionSummaryProps>) {
  return () => {
    const { matrix: copy, prizePoolPoints } = studyCopy(getUiLocale(handle))
    const {
      currentStreetStatus,
      actionPreview,
      spot,
      previousStrategy,
      isRangeView,
      colorByCode,
      highlightedAction,
      selectedHand,
      handInRange,
      chosenCell,
      onToggleActionHighlight,
    } = handle.props

    return (
      <div class="flex flex-wrap items-center gap-1.5" data-tst="matrix-action-summary">
        {!currentStreetStatus.closed && !actionPreview && spot.actions.length > 0 ? (
          <span class="text-[11px] text-text-secondary" data-tst="matrix-frequency-scope">{selectedHand ?? (spot.fullTreeEvidence && !spot.fullTreeEvidence.sampledPreflop ? copy.modelRange : copy.totalRange)}</span>
        ) : null}
        {currentStreetStatus.closed ? (
          <span
            data-tst="matrix-closed-status"
            class="rounded border border-white/10 bg-paper-elevation2 px-2.5 py-1 text-[11px] font-semibold text-primary-main"
          >
            {currentStreetStatus.needsNextStreetCard
              ? copy.waiting[currentStreetStatus.nextStreet ?? 'river']
              : currentStreetStatus.reason === 'fold'
                ? copy.folded[currentStreetStatus.street]
                : copy.showdown}
          </span>
        ) : actionPreview ? (
          <p class="text-[12px] text-text-secondary" data-tst="study-action-preview">{copy.preview}</p>
        ) : (
          spot.actions.map((a) => {
            const clr = colorByCode[a.code] ?? 'var(--clr-R1)'
            const activeHighlight = highlightedAction === a
            const frequency = selectedHand === null ? a.totalFreq : handInRange ? chosenCell?.probs[a.code] ?? 0 : undefined
            const ev = selectedHand && handInRange && spot.fullTreeEvidence ? chosenCell?.actionEvs[a.code] : undefined
            return (
              <button
                key={a.code}
                type="button"
                aria-pressed={activeHighlight}
                class="flex items-center gap-1.5 whitespace-nowrap rounded border px-2 py-1 text-[11px] font-semibold tabular-nums"
                style={{
                  borderColor: activeHighlight ? '#fff' : 'rgba(255,255,255,0.1)',
                  background: activeHighlight ? 'rgba(255,255,255,0.1)' : 'var(--palette-paper-elevation2)',
                }}
                mix={on('click', () => onToggleActionHighlight(activeHighlight, a))}
              >
                <span class="h-2.5 w-2.5 rounded-xs" style={{ background: clr }} />
                <span class="text-text-primary">{a.label}</span>
                {spot.heroRangeCount > 0 && frequency !== undefined ? (
                  <span data-tst={`matrix-action-frequency-${a.code}`} style={{ color: a.kind === 'fold' ? 'var(--palette-text-secondary)' : clr }}>
                    {(frequency * 100).toFixed(1)}%
                  </span>
                ) : null}
                {ev !== undefined ? (
                  <span data-tst={`matrix-action-ev-${a.code}`} class="text-text-secondary">
                    EV {ev.toFixed(2)} {spot.fullTreeEvidence?.evUnit === '奖金池百分点' ? prizePoolPoints : 'BB'}
                  </span>
                ) : null}
              </button>
            )
          })
        )}
        {previousStrategy ? (
          <StudyPreviousStrategyLegend spot={previousStrategy} />
        ) : null}
        {!currentStreetStatus.closed && !actionPreview && isRangeView && highlightedAction ? (
          <span class="text-[11px] text-text-secondary" data-tst="matrix-range-action-scope">{copy.actionRange(highlightedAction.label)}</span>
        ) : null}
      </div>
    )
  }
}

function StudyPreviousStrategyLegend(handle: Handle<{ spot: SpotSolutionModel }>) {
  return () => {
    const copy = studyCopy(getUiLocale(handle)).matrix
    const { spot } = handle.props
    const colors = actionColorMap(spot.actions)
    return (
      <div class="flex flex-wrap items-center gap-1.5" data-tst="study-previous-strategy">
        <span class="text-[12px] text-text-secondary">{copy.previousActor(spot.actorPos)}</span>
        {spot.actions.map((action) => (
          <span key={action.code} class="flex items-center gap-1 whitespace-nowrap text-[11px] text-text-secondary">
            <span class="h-2.5 w-2.5 rounded-xs" aria-hidden="true" style={{ background: colors[action.code] }} />
            {action.label}
          </span>
        ))}
      </div>
    )
  }
}

type StudyStrategyMatrixProps = {
  showStrategyDetails: boolean
  readOnly?: boolean
  spot: SpotSolutionModel
  cellMatchesFilters?: (hand: string) => boolean
  customDraft: CustomSolveDraft
  isRangeView: boolean
  highlightedAction?: SpotAction
  colorByCode: Record<string, string>
  cachedGradients: Record<string, string>
  matrixDisplay: 'strategy' | 'ranges' | 'ev' | 'eq' | 'eqr'
  chosenHand: string | null
  onMatrixClick: (e: Dispatched<PointerEvent, HTMLDivElement>) => void
}

export function StudyStrategyMatrix(handle: Handle<StudyStrategyMatrixProps>) {
  let lastBoard: string | undefined
  let legalHands: Set<string> | undefined
  let colorOnly = false

  const observeLabelFit = (measurement: HTMLDivElement, signal: AbortSignal) => {
    const matrix = measurement.parentElement!
    // Squares in the same column share a size, up to rounding between columns.
    const observer = new ResizeObserver(() => {
      const needed = measurement.getBoundingClientRect()
      const firstRow = Array.from(matrix.children).slice(0, 13)
      const overflows = firstRow.some((cell) => {
        const available = cell.getBoundingClientRect()
        return needed.width > available.width || needed.height > available.height
      })
      if (overflows === colorOnly) return
      colorOnly = overflows
      void handle.update()
    })
    observer.observe(measurement, { box: 'border-box' })
    observer.observe(matrix)
    signal.addEventListener('abort', () => observer.disconnect(), { once: true })
  }

  return () => {
    const locale = getUiLocale(handle)
    const copy = studyCopy(locale).matrix
    const {
      showStrategyDetails,
      readOnly,
      spot,
      cellMatchesFilters,
      customDraft,
      isRangeView,
      highlightedAction,
      colorByCode,
      cachedGradients,
      matrixDisplay,
      chosenHand,
      onMatrixClick,
    } = handle.props
    if (showStrategyDetails && spot.board !== lastBoard) {
      lastBoard = spot.board
      legalHands = spot.board ? new Set(parseRange('*', cards(spot.board)).map(({ a, b }) => handClass(a, b))) : undefined
    }

    const canLock = !readOnly && !spot.fullTreeEvidence
    const lockedHands = new Set(canLock ? customDraft.locks.map(({ hand }) => hand) : [])
    const showReach = isRangeView || spot.actions.length === 0
    const labels = grid.map((hand) => {
      if (!showStrategyDetails) return { label: hand, metric: '', reach: undefined }
      const cell = spot.matrix[hand]
      const actionShare = highlightedAction ? (cell?.probs[highlightedAction.code] ?? 0) : 1
      const reach = showReach ? (cell?.reach ?? 0) * actionShare : undefined
      return {
        label: canLock && (cell?.locked || lockedHands.has(hand)) ? `${hand} 🔒` : hand,
        metric: formatMatrixMetric(cell, reach, spot.sampleEvidence?.conditionalStatsAvailable !== false, matrixDisplay),
        reach,
      }
    })
    const highlightColor = highlightedAction ? colorByCode[highlightedAction.code] ?? 'var(--clr-R1)' : undefined

    return (
      <HandMatrix
        layout="square"
        aria-label={readOnly ? copy.previousMatrix : showStrategyDetails ? copy.strategyMatrix : copy.emptyMatrix}
        mix={showStrategyDetails && !readOnly ? on('click', onMatrixClick) : undefined}
        renderCell={(hand, index) => {
          const { label, metric, reach } = labels[index]
          if (!showStrategyDetails) {
            return <div key={hand} data-hand={hand} class="rw-matrix-cell">
              {colorOnly ? null : <span>{hand}</span>}
            </div>
          }
          const cell = spot.matrix[hand]
          const hasStrategy = (cell?.combos ?? 0) > 0
          const note = studyHandCoverageNote(spot, hand, legalHands?.has(hand) === false, locale)
          const probs = cell?.probs ?? {}
          const matches = cellMatchesFilters?.(hand) ?? true
          const bg = !hasStrategy
            ? 'var(--palette-paper-elevation3)'
            : reach !== undefined
              ? `linear-gradient(90deg, ${highlightColor ?? 'var(--clr-range)'} ${reach * 100}%, var(--palette-paper-elevation4) ${reach * 100}%)`
              : highlightedAction
                ? `linear-gradient(90deg, ${highlightColor} ${((probs[highlightedAction.code] ?? 0) * 100).toFixed(1)}%, var(--palette-paper-elevation4) ${((probs[highlightedAction.code] ?? 0) * 100).toFixed(1)}%)`
                : cachedGradients[hand] ?? buildMatrixGradient(probs, spot.actions)

          return (
            <button
              key={hand}
              type="button"
              disabled={readOnly}
              data-hand={hand}
              class="rw-matrix-cell"
              aria-pressed={chosenHand === hand}
              aria-label={colorOnly ? `${label} ${metric}` : undefined}
              title={note}
              style={{
                // Prevent the first gradient color from repeating under the far border.
                background: `${bg} no-repeat`,
                opacity: matches ? (hasStrategy ? 1 : 0.4) : 0.22,
              }}
            >
              {colorOnly ? null : <>
                <span>{label}</span>
                <small class="tabular-nums">{metric}</small>
              </>}
            </button>
          )
        }}
      >
        <div class="rw-study-matrix-measure" aria-hidden="true" mix={ref(observeLabelFit)}>
          <span>{Array.from(new Set(labels.map(({ label }) => label))).join('\n')}</span>
          {showStrategyDetails ? <small class="tabular-nums">{Array.from(new Set(labels.map(({ metric }) => metric))).join('\n')}</small> : null}
        </div>
      </HandMatrix>
    )
  }
}

function formatMatrixMetric(
  cell: MatrixCell | undefined,
  reach: number | undefined,
  showStats: boolean,
  display: StudyStrategyMatrixProps['matrixDisplay'],
): string {
  if (!cell || cell.combos <= 0) return '—'
  if (reach !== undefined) {
    const reachPct = reach * 100
    return reachPct > 0 && reachPct < 0.01 ? '<0.01%' : `${Number(reachPct.toFixed(reachPct < 1 ? 2 : 0))}%`
  }
  if (!showStats) return '—'
  if (display === 'ev') return cell.ev.toFixed(2)
  if (display === 'eq') return `${(cell.eq * 100).toFixed(0)}%`
  if (display === 'eqr') return `${(cell.eqr * 100).toFixed(0)}%`
  return `${cell.ev >= 0 ? '+' : ''}${cell.ev.toFixed(1)}`
}

type StudyMatrixDisplayOptionsProps = {
  disabled: boolean
  sampled: boolean
  showStats: boolean
  showEquity?: boolean
  matrixDisplay: 'strategy' | 'ranges' | 'ev' | 'eq' | 'eqr'
  selectMatrixDisplay: (display: ('strategy' | 'ev' | 'eq' | 'eqr') | 'ranges') => void
}

export function StudyMatrixDisplayOptions(handle: Handle<StudyMatrixDisplayOptionsProps>) {
  return () => {
    const copy = studyCopy(getUiLocale(handle)).matrix
    const { disabled, sampled, showStats, showEquity = true, matrixDisplay, selectMatrixDisplay } = handle.props

    return (
      <div class="rw-surface-2" role="group" aria-label={copy.display} data-tst="study-matrix-display">
        <div class="rw-study-matrix-card-heading">{copy.display}</div>
        <div class="rw-study-matrix-card-body flex flex-wrap gap-1">
          {(
            [
              ['strategy', copy.strategy],
              ['ranges', copy.ranges],
              ['ev', 'EV'],
              ['eq', 'EQ'],
              ['eqr', 'EQR'],
            ] as const
          ).filter(([metric]) => {
            if (metric === 'strategy' || metric === 'ranges') return true
            if (!showEquity && (metric === 'eq' || metric === 'eqr')) return false
            return showStats && (!sampled || metric !== 'eqr')
          }).map(([m, lbl]) => (
            <button
              key={m}
              type="button"
              class="rw-filter-pill h-6 px-2 text-[11px]"
              data-tst={`matrix-display-${m}`}
              disabled={disabled}
              aria-pressed={matrixDisplay === m}
              mix={on('click', () => selectMatrixDisplay(m))}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>
    )
  }
}

type StudyInlineNodelockProps = {
  selectedHand: string | null
  isCellLocked: boolean
  unavailableReason?: string
  spot: SpotSolutionModel
  handInRange: boolean
  lockBusy: boolean

  lockPercentages: Record<string, number>
  onLockPercentageChange: (hand: string, code: string, value: number) => void
  inlineLockDraft: { spot: SpotSolutionModel; hand: string; probs: Record<string, number>; } | undefined
  lockTotal: number
  applyNodelock: (hand: string, percentages: Record<string, number>) => Promise<void>
  onResetLockDraft: () => void
  onRemoveLock: (hand: string) => void
}

export function StudyInlineNodelock(handle: Handle<StudyInlineNodelockProps>) {
  return () => {
    const copy = studyCopy(getUiLocale(handle)).nodelock
    const {
      selectedHand,
      isCellLocked,
      unavailableReason,
      spot,
      handInRange,
      lockBusy,

      lockPercentages,
      onLockPercentageChange,
      inlineLockDraft,
      lockTotal,
      applyNodelock,
      onResetLockDraft,
      onRemoveLock,
    } = handle.props

    return (
      <details class="rw-surface-2" open data-tst="study-inline-nodelock">
        <summary class="rw-study-matrix-card-heading">
          {copy.title}
          {selectedHand === null ? null : <span class="ml-2 text-primary-main">{isCellLocked ? copy.locked(selectedHand) : selectedHand}</span>}
        </summary>
        <div class="rw-study-matrix-card-body flex flex-col gap-2 text-[12px]">
          {unavailableReason ? (
            <p class="text-text-secondary">{unavailableReason}</p>
          ) : selectedHand === null ? (
            <p class="text-text-secondary">{copy.chooseHand}</p>
          ) : spot.actions.length === 0 ? (
            <p class="text-text-secondary">{copy.noActions}</p>
          ) : !handInRange ? (
            <p class="text-text-secondary">{spot.handCoverage?.[selectedHand] ? copy.unsampled : copy.unsolved}</p>
          ) : (
            <fieldset class="flex min-w-0 flex-col gap-2 border-0 p-0" disabled={lockBusy} aria-label={copy.frequencies(selectedHand)}>
              <StudyLockSliders
                actions={spot.actions}
                percentages={lockPercentages}
                onPercentageChange={(code, value) => onLockPercentageChange(selectedHand, code, value)}
              />
              {inlineLockDraft && lockTotal !== 100 ? (
                <p class="text-text-secondary">{copy.normalize(lockTotal)}</p>
              ) : null}
              <div class="flex flex-wrap gap-1.5">
                <button type="button" class="rw-btn rw-btn-sm rw-btn-primary" data-tst="study-apply-nodelock" disabled={lockTotal === 0} mix={on('click', () => void applyNodelock(selectedHand, lockPercentages))}>
                  {copy.apply}
                </button>
                {inlineLockDraft ? (
                  <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" mix={on('click', onResetLockDraft)}>
                    {copy.reset}
                  </button>
                ) : null}
                {isCellLocked ? (
                  <button type="button" class="rw-btn rw-btn-sm rw-btn-secondary" data-tst="study-remove-nodelock" mix={on('click', () => onRemoveLock(selectedHand))}>
                    {copy.unlock}
                  </button>
                ) : null}
              </div>
            </fieldset>
          )}
        </div>
      </details>
    )
  }
}

type StudyHandFiltersProps = {
  disabled: boolean
  matrixSearch: string
  filterMadeCat: string
  cachedUniqueMadeCats: string[]
  availableMadeCats: Set<string>
  cachedUniqueDrawCats: string[]
  availableDrawCats: Set<string>
  filterDrawCat: string
  availableSuits: Set<string>
  filterSuit: 's' | 'h' | 'd' | 'c' | 'all'
  onMatrixSearchInput: (e: Dispatched<Event, HTMLInputElement>) => void
  onSelectMadeCategory: (cat: string) => void
  onSelectDrawCategory: (draw: string) => void
  onSelectSuit: (s: 's' | 'h' | 'd' | 'c' | 'all') => void
}

function selectFilterOnHoverOrClick(select: () => void) {
  return [
    on<HTMLButtonElement, 'pointerenter'>('pointerenter', ({ pointerType, currentTarget }) => {
      if (pointerType === 'mouse' && !currentTarget.matches(':disabled')) select()
    }),
    on<HTMLButtonElement, 'click'>('click', ({ currentTarget }) => {
      if (!currentTarget.matches(':disabled')) select()
    }),
  ]
}

export function StudyHandFilters(handle: Handle<StudyHandFiltersProps>) {
  return () => {
    const locale = getUiLocale(handle)
    const copy = studyCopy(locale).filters
    const categoryLabel = (category: string) => copy.categories[category] ?? localizePokerHandCategory(category, locale)
    const {
      disabled,
      matrixSearch,
      filterMadeCat,
      cachedUniqueMadeCats,
      availableMadeCats,
      cachedUniqueDrawCats,
      availableDrawCats,
      filterDrawCat,
      availableSuits,
      filterSuit,
      onMatrixSearchInput,
      onSelectMadeCategory,
      onSelectDrawCategory,
      onSelectSuit,
    } = handle.props

    return (
      <details class="rw-surface-2" open data-tst="study-section-filters">
        <summary class="rw-study-matrix-card-heading">{copy.label}</summary>
        <fieldset class="rw-study-matrix-card-body rw-study-hand-filters flex min-w-0 flex-col gap-2 border-0 text-[12px]" disabled={disabled}>
          <input
            type="search"
            value={matrixSearch}
            placeholder={copy.search}
            aria-label={copy.searchLabel}
            class="h-6 w-28 max-w-full rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-[11px] text-text-primary outline-none focus:border-primary-main"
            mix={on('input', onMatrixSearchInput)}
          />
          <div>
            <div class="text-[11px] text-text-secondary mb-1">{copy.made}</div>
            <div class="flex flex-wrap gap-1">
              <button
                type="button"
                class="rw-filter-pill h-6 px-2 text-[11px]"
                data-tst="study-all-made-categories"
                aria-pressed={filterMadeCat === 'all'}
                mix={selectFilterOnHoverOrClick(() => onSelectMadeCategory('all'))}
              >
                {copy.allMade}
              </button>
              {cachedUniqueMadeCats.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  class="rw-filter-pill h-6 px-2 text-[11px]"
                  disabled={!availableMadeCats.has(cat)}
                  aria-pressed={filterMadeCat === cat}
                  mix={selectFilterOnHoverOrClick(() => onSelectMadeCategory(cat))}
                >
                  {categoryLabel(cat)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div class="text-[11px] text-text-secondary mb-1">{copy.draws}</div>
            <div class="flex flex-wrap gap-1">
              <button
                type="button"
                class="rw-filter-pill h-6 px-2 text-[11px]"
                data-tst="study-all-draw-categories"
                aria-pressed={filterDrawCat === 'all'}
                mix={selectFilterOnHoverOrClick(() => onSelectDrawCategory('all'))}
              >
                {copy.allDraws}
              </button>
              {cachedUniqueDrawCats.map((d) => (
                <button
                  key={d}
                  type="button"
                  class="rw-filter-pill h-6 px-2 text-[11px]"
                  disabled={!availableDrawCats.has(d)}
                  aria-pressed={filterDrawCat === d}
                  mix={selectFilterOnHoverOrClick(() => onSelectDrawCategory(d))}
                >
                  {categoryLabel(d)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div class="text-[11px] text-text-secondary mb-1">{copy.suitBlockers}</div>
            <div class="flex flex-wrap gap-1">
              {(['all', 's', 'h', 'd', 'c'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  class="rw-filter-pill h-6 px-2 text-[11px]"
                  disabled={s !== 'all' && !availableSuits.has(s)}
                  aria-pressed={filterSuit === s}
                  mix={selectFilterOnHoverOrClick(() => onSelectSuit(s))}
                >
                  {copy.suits[s]}
                </button>
              ))}
            </div>
          </div>
        </fieldset>
      </details>
    )
  }
}

export function StudyLockSliders(handle: Handle<{
  actions: SpotSolutionModel['actions']
  percentages: Record<string, number>
  onPercentageChange: (code: string, value: number) => void
}>) {
  return () => {
    const { actions, percentages, onPercentageChange } = handle.props
    const colors = actionColorMap(actions)
    return (
      <div class="flex flex-col gap-2">
        {actions.map((a) => {
          const pct = percentages[a.code] ?? 0
          return (
            <label key={a.code} class="flex min-w-0 items-center gap-2 text-[12px]">
              <span class="min-w-0 basis-1/3 break-words font-semibold" style={{ color: colors[a.code] }}>{a.label}</span>
              <input
                type="range"
                data-tst={`study-lock-frequency-${a.code}`}
                min="0"
                max="100"
                value={String(pct)}
                class="min-w-0 flex-1"
                mix={on('input', (e) => onPercentageChange(a.code, Number(e.currentTarget.value) || 0))}
              />
              <span class="w-9 shrink-0 text-right tabular-nums">{pct}%</span>
            </label>
          )
        })}
      </div>
    )
  }
}
