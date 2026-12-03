import { getUiLocale } from '../../../../ui/public/i18n/locale-scope.tsx'
import { localizePokerHandCategory } from '../../../../ui/public/poker/poker-hand-category-labels.ts'
import { studyCopy } from '../copy.ts'
import { on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { CardMini } from '../../../../ui/public/icons.tsx'
import { buildMatrixGradient, studyHandCoverageNote } from './matrix.ts'
import type { ComboItem, MatrixCell, SpotAction } from '../../../../data/public/gto-library-types.ts'
import { cards, parseRange } from '../../../../data/public/poker.js'
import type { SpotSolutionModel } from '../../../../data/public/spot-solution.ts'

type StudyBreakdownProps = {
  spot: SpotSolutionModel
  colorByCode: Record<string, string>
}

export function StudyBreakdown(handle: Handle<StudyBreakdownProps>) {
  return () => {
    const locale = getUiLocale(handle)
    const copy = studyCopy(locale)
    const { spot, colorByCode } = handle.props
    const showStats = spot.sampleEvidence?.conditionalStatsAvailable !== false
    const showEq = showStats && (!spot.fullTreeEvidence || Boolean(spot.fullTreeEvidence.sampledStudy))

    return (
      <div class="flex flex-col gap-2">
        <div class="rw-data-table-wrap">
          <table class="rw-data-table">
            <thead>
              <tr>
                <th>{copy.breakdown.category}</th>
                <th>{copy.breakdown.type}</th>
                <th>{copy.breakdown.combos}</th>
                <th>{copy.breakdown.share}</th>
                <th>{copy.breakdown.strategy}</th>
                {spot.actions.map((a) => (
                  <th key={a.code} style={{ color: colorByCode[a.code] }}>{a.label}</th>
                ))}
                {showEq ? <th>EQ</th> : null}
                {showStats ? <th>EV</th> : null}
              </tr>
            </thead>
            <tbody>
              {spot.breakdown.length === 0 ? (
                <tr>
                  <td class="text-text-secondary" colSpan={5 + spot.actions.length + Number(showEq) + Number(showStats)}>
                    {spot.street === 'preflop' ? copy.breakdown.afterFlop : copy.breakdown.noData}
                  </td>
                </tr>
              ) : null}
              {spot.breakdown.map((row) => (
                <tr key={`${row.group}-${row.category}`}>
                  <td class="font-semibold text-text-primary">{
                    (locale === 'zh' ? undefined : copy.filters.categories[row.category]) ?? localizePokerHandCategory(row.category, locale)
                  }</td>
                  <td class="rw-breakdown-kind" data-kind={row.group}>{row.group === 'made' ? copy.breakdown.made : copy.breakdown.draw}</td>
                  <td>{row.combos}</td>
                  <td>{row.pct}%</td>
                  <td class="min-w-[130px]">
                    <div class="h-2.5 w-full rounded-sm overflow-hidden" style={{ background: buildMatrixGradient(row.probs, spot.actions) }} />
                  </td>
                  {spot.actions.map((a) => (
                    <td key={a.code} style={{ color: colorByCode[a.code] }}>
                      {((row.probs[a.code] ?? 0) * 100).toFixed(1)}%
                    </td>
                  ))}
                  {showEq ? <td>{(row.eq * 100).toFixed(1)}%</td> : null}
                  {showStats ? <td class="text-primary-main font-semibold">{row.ev.toFixed(2)}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    )
  }
}

type StudyHandInspectorProps = {
  sampledPositions?: readonly string[]
  spot: SpotSolutionModel
  showExactCombos: boolean
  selectedHand: string | null
  filteredCombos: readonly ComboItem[]
  handInRange: boolean
  chosenCell?: MatrixCell
  onShowOnlyChosenCombosClick: () => void
}

const COMBO_ROW_HEIGHT = 38
const COMBO_ROW_GAP = 6
const COMBO_ROW_STRIDE = COMBO_ROW_HEIGHT + COMBO_ROW_GAP
const COMBO_OVERSCAN = 4

function StudyComboList(handle: Handle<{
  combos: readonly ComboItem[]
  actions: SpotAction[]
  label: string
  emptyMessage: string
  showEquity: boolean
  showStats: boolean
}>) {
  let viewport: HTMLDivElement | undefined
  let currentCombos: readonly ComboItem[] | undefined
  let viewportHeight = 640
  let scrollTop = 0
  let start = 0
  let end = 0
  let gradientActions: SpotAction[] | undefined
  let gradients = new WeakMap<ComboItem, string>()

  const windowStart = () => Math.max(0, Math.floor(scrollTop / COMBO_ROW_STRIDE) - COMBO_OVERSCAN)
  const windowEnd = (count: number) => Math.min(count, Math.ceil((scrollTop + viewportHeight) / COMBO_ROW_STRIDE) + COMBO_OVERSCAN)

  const syncViewport = (list: HTMLDivElement) => {
    if (list.clientHeight > 0) viewportHeight = list.clientHeight
    scrollTop = Math.max(0, list.scrollTop)
    if (start !== windowStart() || end !== windowEnd(handle.props.combos.length)) void handle.update()
  }
  const observeViewport = ref((node, signal) => {
    const list = node as HTMLDivElement
    viewport = list
    syncViewport(list)
    const observer = new ResizeObserver(() => syncViewport(list))
    observer.observe(list)
    signal.addEventListener('abort', () => {
      observer.disconnect()
      viewport = undefined
    }, { once: true })
  })

  return () => {
    const { combos, actions, label, emptyMessage, showEquity, showStats } = handle.props
    if (currentCombos !== combos) {
      currentCombos = combos
      scrollTop = 0
      handle.queueTask(() => {
        if (!viewport || currentCombos !== combos) return
        viewport.scrollTop = 0
        syncViewport(viewport)
      })
    }
    if (gradientActions !== actions) {
      gradientActions = actions
      gradients = new WeakMap()
    }
    start = windowStart()
    end = windowEnd(combos.length)

    return (
      <div
        class="rw-study-hand-list"
        role="region"
        aria-label={label}
        tabIndex={0}
        data-tst="study-hand-list"
        data-combo-count={combos.length}
        mix={[observeViewport, on('scroll', ({ currentTarget }) => syncViewport(currentTarget as HTMLDivElement))]}
      >
        {combos.length === 0 ? (
          <div class="rw-surface-2 px-3 py-4 text-center text-[11px] text-text-secondary">{emptyMessage}</div>
        ) : (
          <div role="list" class="relative" style={{ blockSize: `${combos.length * COMBO_ROW_STRIDE - COMBO_ROW_GAP}px` }}>
            {combos.slice(start, end).map((row, offset) => {
              const index = start + offset
              let gradient = gradients.get(row)
              if (gradient === undefined) {
                gradient = buildMatrixGradient(row.probs, actions)
                gradients.set(row, gradient)
              }
              return (
                <div
                  key={row.combo}
                  role="listitem"
                  aria-posinset={index + 1}
                  aria-setsize={combos.length}
                  data-tst="study-combo-row"
                  data-combo={row.combo}
                  data-combo-index={index}
                  class="rw-study-combo-row rw-surface-2 px-2 grid grid-cols-[auto_minmax(32px,1fr)_auto_auto] gap-1.5 items-center text-[11px]"
                  style={{ blockSize: `${COMBO_ROW_HEIGHT}px`, insetBlockStart: `${index * COMBO_ROW_STRIDE}px` }}
                >
                  <div class="flex items-center gap-0.5 shrink-0">
                    <CardMini rank={row.combo[0]!} suit={row.combo[1]! as 's' | 'h' | 'd' | 'c'} />
                    <CardMini rank={row.combo[2]!} suit={row.combo[3]! as 's' | 'h' | 'd' | 'c'} />
                  </div>
                  <div class="h-2 rounded-sm overflow-hidden" style={{ background: gradient }} />
                  {showEquity ? <span class="text-text-secondary whitespace-nowrap">EQ {(row.eq * 100).toFixed(0)}%</span> : null}
                  {showStats ? <span class="text-primary-main text-right font-semibold whitespace-nowrap">EV {row.ev.toFixed(2)}</span> : null}
                </div>
              )
            })}
          </div>
        )}
      </div>
    )
  }
}

export function StudyHandInspector(handle: Handle<StudyHandInspectorProps>) {
  let countedCombos: ComboItem[] | undefined
  let countedHand: string | null = null
  let chosenHandComboCount = 0

  return () => {
    const locale = getUiLocale(handle)
    const copy = studyCopy(locale)
    const {
      sampledPositions,
      spot,
      showExactCombos,
      selectedHand,
      filteredCombos,
      handInRange,
      chosenCell,
      onShowOnlyChosenCombosClick,
    } = handle.props
    const showStats = spot.sampleEvidence?.conditionalStatsAvailable !== false
    const showEquity = showStats && !spot.fullTreeEvidence
    const evUnit = spot.fullTreeEvidence?.evUnit === '奖金池百分点' ? copy.prizePoolPoints : 'BB'
    if (showExactCombos && (countedCombos !== spot.combos || countedHand !== selectedHand)) {
      countedCombos = spot.combos
      countedHand = selectedHand
      chosenHandComboCount = spot.combos.reduce((count, { hand }) => count + Number(hand === selectedHand), 0)
    }
    const listedComboCount = showExactCombos ? chosenHandComboCount : spot.combos.length
    const classComboCount = chosenCell?.combos ?? 0
    const partialClass = showExactCombos && Number.isInteger(classComboCount) && classComboCount > listedComboCount
    const selectedHandNote = selectedHand === null ? undefined : studyHandCoverageNote(
      spot, selectedHand, !handInRange && Boolean(spot.board) && parseRange(selectedHand, cards(spot.board)).length === 0, locale,
    )

    return (
      <div class="rw-inspector-grid">
        <div class="rw-inspector-col">
          <div class="flex flex-1 min-h-0 flex-col gap-1.5 text-[12px] tabular-nums" data-tst="study-section-hands">
            <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px]">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="font-semibold text-text-primary shrink-0">{copy.inspector.hands}</span>
                <span class="text-text-secondary" data-tst="study-hand-list-count">
                  {showExactCombos
                    ? copy.inspector.listed(selectedHand ?? '', listedComboCount, partialClass ? classComboCount : undefined)
                    : sampledPositions && !listedComboCount
                    ? copy.inspector.sampled
                    : copy.inspector.count(filteredCombos.length)}
                </span>
              </div>
              {selectedHand !== null && spot.combos.length > 0 ? (
                <button
                  type="button"
                  data-tst="study-hand-list-scope"
                  class="shrink-0 text-primary-main hover:underline"
                  mix={on('click', onShowOnlyChosenCombosClick)}
                >
                  {showExactCombos ? copy.inspector.rangeCombos : copy.inspector.onlyHand(selectedHand)}
                </button>
              ) : null}
            </div>

            <StudyComboList
              combos={filteredCombos}
              actions={spot.actions}
              label={copy.inspector.combos}
              emptyMessage={listedComboCount > 0 ? copy.inspector.noMatches : showExactCombos && handInRange
                ? copy.inspector.useMatrix
                : copy.inspector.noComboDetails}
              showEquity={showEquity}
              showStats={showStats}
            />
          </div>

        </div>

        <div class="rw-inspector-col">
          <div class="flex flex-col gap-2 text-[12px] tabular-nums" data-tst="study-section-summary">
            <div class="text-[11px] font-semibold text-text-primary">{copy.inspector.summary}</div>
            {showStats ? <div class={!showEquity ? 'grid gap-1.5' : sampledPositions ? 'grid grid-cols-2 gap-1.5' : 'grid grid-cols-3 gap-1.5'}>
              <div class="rw-surface-2 p-2 text-center">
                <div class="text-[10px] text-text-secondary">{copy.inspector.avgEv}</div>
                <strong class="text-[13px] text-primary-main">{spot.avgEv.toFixed(2)} {evUnit}</strong>
              </div>
              {showEquity ? <div class="rw-surface-2 p-2 text-center">
                <div class="text-[10px] text-text-secondary">{copy.inspector.avgEq}</div>
                <strong class="text-[13px] text-text-primary">{(spot.avgEq * 100).toFixed(1)}%</strong>
              </div> : null}
              {showEquity && !sampledPositions ? (
                <div class="rw-surface-2 p-2 text-center">
                  <div class="text-[10px] text-text-secondary">{copy.inspector.avgEqr}</div>
                  <strong class="text-[13px] text-text-primary">{(spot.avgEqr * 100).toFixed(0)}%</strong>
                </div>
              ) : null}
            </div> : null}
            <div class="rw-surface-2 p-2.5 flex flex-col gap-1 text-[11px]">
              <div class="flex justify-between gap-2">
                <span class="text-text-secondary">{copy.inspector.heroCombos(spot.actorPos)}</span>
                <strong>{spot.heroRangeCount}</strong>
              </div>
              <div class="flex justify-between gap-2">
                {sampledPositions ? (
                  <>
                    <span class="text-text-secondary">{copy.inspector.inPot}</span>
                    <strong>{sampledPositions.join(' / ')}</strong>
                  </>
                ) : (
                  <>
                    <span class="text-text-secondary">{copy.inspector.opponentCombos(spot.villainPos)}</span>
                    <strong>{spot.villainRangeCount}</strong>
                  </>
                )}
              </div>
              {showStats && selectedHand !== null && handInRange && chosenCell ? (
                <div class="flex justify-between gap-2">
                  <span class="text-text-secondary">{copy.inspector.selected(selectedHand)}</span>
                  <span class="text-primary-main">
                    EV {chosenCell.ev.toFixed(2)}{showEquity ? ` · EQ ${(chosenCell.eq * 100).toFixed(1)}%` : ''}
                  </span>
                </div>
              ) : null}
              {selectedHandNote ? (
                <div class="flex justify-between gap-2" data-tst="study-selected-hand-coverage">
                  <span class="text-text-secondary">{selectedHand}</span>
                  <span>{selectedHandNote}</span>
                </div>
              ) : null}
            </div>
          </div>

          {showEquity ? <div class="flex flex-col gap-1.5 text-[12px] tabular-nums pt-3 border-t border-white/10" data-tst="study-section-blockers">
            <div class="text-[11px] font-semibold text-text-primary">{copy.inspector.blockers}</div>
            <div class="rw-data-table-wrap">
              <table class="rw-data-table">
                <thead>
                  <tr>
                    <th>{copy.inspector.card}</th>
                    <th>{copy.inspector.foldDelta}</th>
                    <th>{copy.inspector.continueDelta}</th>
                    <th>{copy.inspector.evDelta}</th>
                  </tr>
                </thead>
                <tbody>
                  {spot.blockers.map((b) => (
                    <tr key={b.card}>
                      <td>
                        <CardMini rank={b.rank} suit={b.suit as 's' | 'h' | 'd' | 'c'} />
                      </td>
                      <td>{b.heroFoldDeltaPct > 0 ? `+${b.heroFoldDeltaPct}%` : `${b.heroFoldDeltaPct}%`}</td>
                      <td>{b.villainContinueDeltaPct > 0 ? `+${b.villainContinueDeltaPct}%` : `${b.villainContinueDeltaPct}%`}</td>
                      <td class="text-primary-main font-semibold">
                        {b.evShiftBb >= 0 ? `+${b.evShiftBb.toFixed(2)}` : b.evShiftBb.toFixed(2)} bb
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div> : null}
        </div>
      </div>
    )
  }
}
