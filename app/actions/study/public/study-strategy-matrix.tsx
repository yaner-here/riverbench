import { on, ref } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { HandMatrix } from '../../../ui/public/hand-matrix.tsx'
import { actionColorMap, buildMatrixGradient, type CustomSolveDraft } from './study-types.ts'
import type { MatrixCell, SpotAction } from '../../../data/public/gto-library-types.ts'
import type { SpotSolutionModel } from '../../../data/public/spot-solution.ts'
import type { CurrentStreetStatus } from '../../../data/public/hand-progression.ts'
import { cards, grid, handClass, parseRange } from '../../../data/public/poker.js'

const FILTER_CATEGORY_LABELS = new Map([
  ['同花听牌', '同花'],
  ['suited', '同花起手牌'],
  ['offsuit', '非同花起手牌'],
  ['high_card', '翻前高张'],
  ['connected', '其他起手牌'],
])

type StudyMatrixActionSummaryProps = {
  currentStreetStatus: CurrentStreetStatus
  actionPreview: boolean
  spot: SpotSolutionModel
  previousStrategy?: SpotSolutionModel
  colorByCode: Record<string, string>
  highlightedAction: SpotAction | undefined
  selectedHand: string | null
  handInRange: boolean
  chosenCell: MatrixCell | undefined
  onToggleActionHighlight: (activeHighlight: boolean, a: SpotAction) => void
  compactMatrix: boolean
  onToggleCompactMatrix: () => void
}

export function StudyMatrixActionSummary(handle: Handle<StudyMatrixActionSummaryProps>) {
  return () => {
    const {
      currentStreetStatus,
      actionPreview,
      spot,
      previousStrategy,
      colorByCode,
      highlightedAction,
      selectedHand,
      handInRange,
      chosenCell,
      onToggleActionHighlight,
      compactMatrix,
      onToggleCompactMatrix,
    } = handle.props

    return (
      <div class="flex flex-wrap items-center gap-1.5" data-tst="matrix-action-summary">
        {!currentStreetStatus.closed && !actionPreview && spot.actions.length > 0 ? (
          <span class="text-[11px] text-text-secondary" data-tst="matrix-frequency-scope">{selectedHand ?? (spot.fullTreeEvidence ? '模型范围' : '整体范围')}</span>
        ) : null}
        {!currentStreetStatus.closed && !actionPreview && selectedHand && !handInRange && spot.fullTreeEvidence ? (
          <span class="text-[11px] text-text-secondary" data-tst="matrix-hand-unavailable">代表范围暂无此手牌策略</span>
        ) : null}
        {currentStreetStatus.closed ? (
          <span
            data-tst="matrix-closed-status"
            class="rounded border border-white/10 bg-paper-elevation2 px-2.5 py-1 text-[11px] font-semibold text-primary-main"
          >
            {currentStreetStatus.needsNextStreetCard
              ? currentStreetStatus.nextStreet === 'flop'
                ? '等待发出翻牌 · 请在上方行动轨发牌'
                : currentStreetStatus.nextStreet === 'turn'
                  ? '等待发出转牌 · 请在上方行动轨发牌'
                  : '等待发出河牌 · 请在上方行动轨发牌'
              : currentStreetStatus.reason === 'fold'
                ? currentStreetStatus.street === 'preflop'
                  ? '本手已在翻牌前弃牌结束'
                  : currentStreetStatus.street === 'flop'
                    ? '本手已在翻牌圈弃牌结束'
                    : currentStreetStatus.street === 'turn'
                      ? '本手已在转牌圈弃牌结束'
                      : '本手已在河牌圈弃牌结束'
                : '河牌圈行动已结束 · 摊牌结算'}
          </span>
        ) : actionPreview ? (
          <p class="text-[12px] text-text-secondary" data-tst="study-action-preview">在上方行动轨选择动作，继续查看该分支。</p>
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
                  <span data-tst={`matrix-action-frequency-${a.code}`} style={{ color: clr }}>
                    {(frequency * 100).toFixed(1)}%
                  </span>
                ) : null}
                {ev !== undefined ? (
                  <span data-tst={`matrix-action-ev-${a.code}`} class="text-text-secondary">
                    EV {ev.toFixed(2)} {spot.fullTreeEvidence?.evUnit}
                  </span>
                ) : null}
              </button>
            )
          })
        )}
        {previousStrategy ? (
          <StudyPreviousStrategyLegend spot={previousStrategy} />
        ) : null}
        <button
          type="button"
          class="rw-filter-pill rw-study-matrix-compact-toggle ml-auto"
          data-tst="study-matrix-compact"
          aria-pressed={compactMatrix}
          title="开启后始终只显示颜色。关闭时根据格子空间自动切换。"
          mix={on('click', onToggleCompactMatrix)}
        >
          简洁模式
        </button>
      </div>
    )
  }
}

function StudyPreviousStrategyLegend(handle: Handle<{ spot: SpotSolutionModel }>) {
  return () => {
    const { spot } = handle.props
    const colors = actionColorMap(spot.actions)
    return (
      <div class="flex flex-wrap items-center gap-1.5" data-tst="study-previous-strategy">
        <span class="text-[12px] text-text-secondary">上一决策点 · {spot.actorPos} 行动（只读）</span>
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
  compactMatrix: boolean
  onMatrixClick: (e: Dispatched<PointerEvent, HTMLDivElement>) => void
}

export function StudyStrategyMatrix(handle: Handle<StudyStrategyMatrixProps>) {
  let lastBoard: string | undefined
  let legalHands: Set<string> | undefined
  let labelsOverflow = false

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
      if (overflows === labelsOverflow) return
      labelsOverflow = overflows
      void handle.update()
    })
    observer.observe(measurement, { box: 'border-box' })
    observer.observe(matrix)
    signal.addEventListener('abort', () => observer.disconnect(), { once: true })
  }

  return () => {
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
      compactMatrix,
      onMatrixClick,
    } = handle.props
    if (showStrategyDetails && spot.board !== lastBoard) {
      lastBoard = spot.board
      legalHands = spot.board ? new Set(parseRange('*', cards(spot.board)).map(({ a, b }) => handClass(a, b))) : undefined
    }

    const colorOnly = compactMatrix || labelsOverflow
    const canLock = !readOnly && !spot.fullTreeEvidence
    const lockedHands = new Set(canLock ? customDraft.locks.map(({ hand }) => hand) : [])
    const showReach = isRangeView || spot.actions.length === 0
    const labels = grid.map((hand) => {
      if (!showStrategyDetails) return { label: hand, metric: '' }
      const cell = spot.matrix[hand]
      return {
        label: canLock && (cell?.locked || lockedHands.has(hand)) ? `${hand} 🔒` : hand,
        metric: formatMatrixMetric(cell, showReach, spot.sampleEvidence?.conditionalStatsAvailable !== false, matrixDisplay),
      }
    })

    return (
      <HandMatrix
        layout="square"
        aria-label={readOnly ? '上一决策点策略矩阵' : showStrategyDetails ? '169 手牌策略矩阵' : '169 手牌矩阵（暂无策略）'}
        mix={showStrategyDetails && !readOnly ? on('click', onMatrixClick) : undefined}
        renderCell={(hand, index) => {
          const { label, metric } = labels[index]
          if (!showStrategyDetails) {
            return <div key={hand} data-hand={hand} class="rw-matrix-cell">
              {colorOnly ? null : <span>{hand}</span>}
            </div>
          }
          const cell = spot.matrix[hand]
          const reach = cell?.reach ?? 0
          const hasStrategy = (cell?.combos ?? 0) > 0
          const coverage = spot.handCoverage?.[hand]
          const note = coverage
            ? `已求解 ${coverage.solved} / ${coverage.input} 组合${coverage.solved === 0 ? ' · 求解抽样未覆盖' : ''}`
            : hasStrategy ? undefined
              : legalHands && !legalHands.has(hand) ? '公共牌阻断全部组合'
                : spot.fullTreeEvidence ? '全树代表样本未覆盖或到达权重为零'
                  : spot.gtoLibrarySource ? '离线策略库未提供此手牌的决策数据'
                    : spot.handCoverage ? '当前输入范围无可配对组合' : '暂无决策数据'
          const probs = cell?.probs ?? {}
          const matches = cellMatchesFilters?.(hand) ?? true
          const bg = !hasStrategy
            ? 'var(--palette-paper-elevation3)'
            : showReach
              ? `linear-gradient(90deg, var(--clr-hero) ${(reach * 100).toFixed(1)}%, var(--palette-paper-elevation4) ${(reach * 100).toFixed(1)}%)`
              : highlightedAction
                ? `linear-gradient(90deg, ${colorByCode[highlightedAction.code] ?? 'var(--clr-R1)'} ${((probs[highlightedAction.code] ?? 0) * 100).toFixed(1)}%, var(--palette-paper-elevation4) ${((probs[highlightedAction.code] ?? 0) * 100).toFixed(1)}%)`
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
                background: bg,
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
        {compactMatrix ? null : (
          <div class="rw-study-matrix-measure" aria-hidden="true" mix={ref(observeLabelFit)}>
            <span>{Array.from(new Set(labels.map(({ label }) => label))).join('\n')}</span>
            {showStrategyDetails ? <small class="tabular-nums">{Array.from(new Set(labels.map(({ metric }) => metric))).join('\n')}</small> : null}
          </div>
        )}
      </HandMatrix>
    )
  }
}

function formatMatrixMetric(
  cell: MatrixCell | undefined,
  showReach: boolean,
  showStats: boolean,
  display: StudyStrategyMatrixProps['matrixDisplay'],
): string {
  if (!cell || cell.combos <= 0) return '—'
  if (showReach) {
    const reachPct = cell.reach * 100
    return reachPct > 0 && reachPct < 0.01 ? '<0.01%' : `${Number(reachPct.toFixed(reachPct < 1 ? 2 : 0))}%`
  }
  if (!showStats) return '—'
  if (display === 'ev') return cell.ev.toFixed(2)
  if (display === 'eq') return `${(cell.eq * 100).toFixed(0)}%`
  if (display === 'eqr') return `${(cell.eqr * 100).toFixed(0)}%`
  return `${cell.ev >= 0 ? '+' : ''}${cell.ev.toFixed(1)}`
}

type StudyMatrixDisplayOptionsProps = {
  sampled: boolean
  showStats: boolean
  showEquity?: boolean
  matrixDisplay: 'strategy' | 'ranges' | 'ev' | 'eq' | 'eqr'
  selectMatrixDisplay: (display: ('strategy' | 'ev' | 'eq' | 'eqr') | 'ranges') => void
}

export function StudyMatrixDisplayOptions(handle: Handle<StudyMatrixDisplayOptionsProps>) {
  return () => {
    const { sampled, showStats, showEquity = true, matrixDisplay, selectMatrixDisplay } = handle.props

    return (
      <div class="flex flex-col gap-2 text-[12px]" role="group" aria-label="显示内容" data-tst="study-matrix-display">
        <span class="text-[13px] font-semibold text-text-primary">显示内容</span>
        <div class="flex flex-wrap gap-1">
          {(
            [
              ['strategy', '策略'],
              ['ranges', '范围'],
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
  sampled: boolean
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
    const {
      selectedHand,
      isCellLocked,
      sampled,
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
      <div class="flex flex-col gap-2 text-[12px]" role="group" aria-label="节点锁定" data-tst="study-inline-nodelock">
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-semibold text-text-primary">
          <span>节点锁定</span>
          {selectedHand === null ? null : <span class="text-primary-main">{selectedHand}{isCellLocked ? ' · 已锁定' : ''}</span>}
        </div>
        {sampled ? (
          <p class="text-text-secondary">多人翻前采样策略暂不支持节点锁定</p>
        ) : selectedHand === null ? (
          <p class="text-text-secondary">在矩阵中选择一手牌</p>
        ) : spot.actions.length === 0 ? (
          <p class="text-text-secondary">当前节点没有可锁定的动作</p>
        ) : !handInRange ? (
          <p class="text-text-secondary">{spot.handCoverage?.[selectedHand]
            ? '此手牌在输入范围内，当前求解抽样未覆盖'
            : '此手牌暂无已求解策略'}</p>
        ) : (
          <fieldset class="flex min-w-0 flex-col gap-2 border-0 p-0" disabled={lockBusy} aria-label={`${selectedHand} 动作频率`}>
            <StudyLockSliders
              actions={spot.actions}
              percentages={lockPercentages}
              onPercentageChange={(code, value) => onLockPercentageChange(selectedHand, code, value)}
            />
            {inlineLockDraft && lockTotal !== 100 ? (
              <p class="text-text-secondary">合计 {lockTotal}% · 应用时按比例归一化</p>
            ) : null}
            <div class="flex flex-wrap gap-1.5">
              <button type="button" class="rw-btn rw-btn-sm rw-btn-primary" data-tst="study-apply-nodelock" disabled={lockTotal === 0} mix={on('click', () => void applyNodelock(selectedHand, lockPercentages))}>
                锁定并重算
              </button>
              {inlineLockDraft ? (
                <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" mix={on('click', onResetLockDraft)}>
                  重置
                </button>
              ) : null}
              {isCellLocked ? (
                <button type="button" class="rw-btn rw-btn-sm rw-btn-secondary" data-tst="study-remove-nodelock" mix={on('click', () => onRemoveLock(selectedHand))}>
                  解锁
                </button>
              ) : null}
            </div>
          </fieldset>
        )}
      </div>
    )
  }
}

type StudyHandFiltersProps = {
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
  onClearMadeCategory: () => void
  onToggleMadeCategory: (cat: string) => void
  onToggleDrawCategory: (d: string) => void
  onSelectSuit: (s: 's' | 'h' | 'd' | 'c' | 'all') => void
}

export function StudyHandFilters(handle: Handle<StudyHandFiltersProps>) {
  return () => {
    const {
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
      onClearMadeCategory,
      onToggleMadeCategory,
      onToggleDrawCategory,
      onSelectSuit,
    } = handle.props

    return (
      <div class="rw-study-hand-filters flex flex-col gap-2 text-[12px]" data-tst="study-section-filters">
        <span class="text-[13px] font-semibold text-text-primary">手牌筛选</span>
        <input
          type="search"
          value={matrixSearch}
          placeholder="搜索手牌 (AK)…"
          aria-label="搜索矩阵手牌"
          class="h-6 w-28 max-w-full rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-[11px] text-text-primary outline-none focus:border-primary-main"
          mix={on('input', onMatrixSearchInput)}
        />
        <div>
          <div class="text-[11px] text-text-secondary mb-1">成牌类别筛选</div>
          <div class="flex flex-wrap gap-1">
            <button
              type="button"
              class="rw-filter-pill h-6 px-2 text-[11px]"
              data-tst="study-all-made-categories"
              aria-pressed={filterMadeCat === 'all'}
              mix={on('click', onClearMadeCategory)}
            >
              不限类别
            </button>
            {cachedUniqueMadeCats.map((cat) => (
              <button
                key={cat}
                type="button"
                class="rw-filter-pill h-6 px-2 text-[11px]"
                disabled={!availableMadeCats.has(cat)}
                aria-pressed={filterMadeCat === cat}
                mix={on('click', () => onToggleMadeCategory(cat))}
              >
                {FILTER_CATEGORY_LABELS.get(cat) ?? cat}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div class="text-[11px] text-text-secondary mb-1">听牌类别筛选</div>
          <div class="flex flex-wrap gap-1">
            {cachedUniqueDrawCats.map((d) => (
              <button
                key={d}
                type="button"
                class="rw-filter-pill h-6 px-2 text-[11px]"
                disabled={!availableDrawCats.has(d)}
                aria-pressed={filterDrawCat === d}
                mix={on('click', () => onToggleDrawCategory(d))}
              >
                {FILTER_CATEGORY_LABELS.get(d) ?? d}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div class="text-[11px] text-text-secondary mb-1">花色阻断筛选</div>
          <div class="flex flex-wrap gap-1">
            {(
              [
                ['all', '全部'],
                ['s', '♠ 黑桃'],
                ['h', '♥ 红桃'],
                ['d', '♦ 方片'],
                ['c', '♣ 梅花'],
              ] as const
            ).map(([s, lbl]) => (
              <button
                key={s}
                type="button"
                class="rw-filter-pill h-6 px-2 text-[11px]"
                disabled={s !== 'all' && !availableSuits.has(s)}
                aria-pressed={filterSuit === s}
                mix={on('click', () => onSelectSuit(s))}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
      </div>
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
