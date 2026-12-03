import type { Handle } from 'remix/component'

import { grid } from '../../../../data/public/poker.js'
import { gradeRangeBuilderGrid } from '../../../../data/public/browser-cfr.ts'
import { RANGE_STRATEGY_PRESETS } from '../../../../data/public/range-strategy-presets.ts'
import { CASH_6MAX_100BB_CHARTS, CASH_6MAX_100BB_OPENERS } from '../../../../data/public/cash-6max-100bb-reference.ts'
import { rangeStrategyActionKind, type RangeStrategyInput, type RangeStrategyRecord } from '../../../../data/public/range-strategies.ts'
import { createRangeStrategy, listRangeStrategies, updateRangeStrategy } from '../../../../ui/public/ranges/range-strategies-api.ts'

import type { SpotSolutionPayload } from '../types.ts'
import {
  cloneGridState,
  createRangeHistory,
  mapUserGridToSpotActions,
  paintRangeCell,
  pushRangeSnapshot,
  rangePaintGroups,
  redoRangeHistory,
  undoRangeHistory,
  type RangeBrush,
  type RangeGridState,
  type RangePaintGroup,
} from './engine.ts'
import { apiGetSpotSolution } from '../api.ts'
import { RangeBuilderGrid, type RangeViewMode } from './range-grid.tsx'
import { RangeBuilderBrushControls, RangeBuilderInspector, type RangeInspectorTab } from './inspector.tsx'
import { RangeStrategyLibrary } from './strategy-library.tsx'
import { practiceCopy } from '../copy.ts'

interface RangeSpotPreset {
  id: string
  label: string
  labelEn: string
  preflopActions: string
  flopActions: string
  board: string
  historySpot: number
  actorPos: string
}

const RANGE_SPOTS: ReadonlyArray<RangeSpotPreset> = [
  ...RANGE_STRATEGY_PRESETS.map(({ id, name, preflopActions, historySpot, actorPos }) => ({
    id, label: name.zh, labelEn: name.en, preflopActions, historySpot, actorPos, flopActions: '', board: '',
  })),
  // Keep the comparison context for analyses saved before the defense templates were removed.
  ...CASH_6MAX_100BB_OPENERS.filter((opener) => opener !== 'BTN').map((opener) => ({
    id: `bb-vs-${opener.toLowerCase()}-srp`,
    label: `BB 对 ${opener} 开池`, labelEn: `BB vs ${opener} open`,
    preflopActions: CASH_6MAX_100BB_OPENERS.map((seat) =>
      seat === opener ? `R${CASH_6MAX_100BB_CHARTS[opener].open.raiseToBb}` : 'F').join('-'),
    historySpot: CASH_6MAX_100BB_OPENERS.length, actorPos: 'BB', flopActions: '', board: '',
  })),
  {
    id: 'btn-vs-co-3bet',
    label: 'SB 对抗 BTN 率先加注',
    labelEn: 'SB vs BTN Open',
    preflopActions: 'F-F-F-R2.5',
    flopActions: '',
    board: '',
    historySpot: 4,
    actorPos: 'SB',
  },
  {
    id: 'bb-flop-cbet-def',
    label: '翻牌 AsKd7c · BB 对抗 BTN 持续下注',
    labelEn: 'Flop AsKd7c · BB vs BTN C-bet',
    preflopActions: 'F-F-F-R2.5-F-C',
    flopActions: 'X-B33',
    board: 'AsKd7c',
    historySpot: 2,
    actorPos: 'BB',
  },
  {
    id: 'btn-flop-t73-cbet',
    label: '翻牌 Ts7h3s · BTN 有位置持续下注',
    labelEn: 'Flop Ts7h3s · BTN C-bet in Position',
    preflopActions: 'F-F-F-R2.5-F-C',
    flopActions: 'X',
    board: 'Ts7h3s',
    historySpot: 1,
    actorPos: 'BTN',
  },
]

type RangeContext = Pick<RangeStrategyInput, 'gametype' | 'depth' | 'spotId'>

const DEFAULT_RANGE_CONTEXT: RangeContext = { gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', spotId: 'utg-rfi' }

type RangeReference =
  | { status: 'idle' | 'loading' | 'unavailable' | 'error' }
  | { status: 'ready'; spot: SpotSolutionPayload }

function assessRangeDraft(draft: RangeGridState, reference: SpotSolutionPayload) {
  const userProbs = mapUserGridToSpotActions(draft, reference.actions)
  const modeledCells: Record<string, { probs: Record<string, number> }> = {}
  const cellDeltas: Record<string, number> = {}
  for (const [hand, cell] of Object.entries(reference.matrix)) {
    if (!reference.actions.some(({ code }) => (cell.probs[code] ?? 0) > 0)) continue
    const probs = Object.fromEntries(reference.actions.map(({ code }) => [code, cell.probs[code] ?? 0]))
    modeledCells[hand] = { probs }
    const delta = Object.entries(probs).reduce((sum, [code, prob]) =>
      sum + Math.abs(prob - (userProbs[hand]?.[code] ?? 0)), 0)
    cellDeltas[hand] = Number((delta * 50).toFixed(1))
  }
  return { ...gradeRangeBuilderGrid(userProbs, modeledCells, 'exact'), cellDeltas }
}

export function PracticeRangeBuilderView(handle: Handle) {
  let context = DEFAULT_RANGE_CONTEXT

  let brush: RangeBrush = 'Raise'
  let weightPct = 100
  let history = createRangeHistory({})
  let isDragging = false
  let dragStartSnapshot: RangeGridState | null = null
  let dragChanged = false

  let activeHand = 'AKs'
  let viewMode: RangeViewMode = 'user'
  let inspectorTab: RangeInspectorTab = 'summary'
  let reference: RangeReference = { status: 'idle' }
  let loadSeq = 0
  let savedStrategies: RangeStrategyRecord[] = []
  let strategyListState: 'loading' | 'ready' | 'error' = 'loading'
  let editingStrategyId: string | undefined
  let strategyName = ''
  let savingStrategy = false
  let strategyStatus = ''
  let draftRevision = 0

  const loadReference = async () => {
    if (reference.status === 'loading' || reference.status === 'ready') return
    const { gametype, depth, spotId } = context
    const sp = RANGE_SPOTS.find(({ id }) => id === spotId)
    if (!sp) {
      reference = { status: 'unavailable' }
      void handle.update()
      return
    }
    const seq = ++loadSeq
    reference = { status: 'loading' }
    void handle.update()
    try {
      const { precomputed, spot } = await apiGetSpotSolution({
        gametype,
        depth,
        preflopActions: sp.preflopActions,
        flopActions: sp.flopActions,
        board: sp.board,
        historySpot: sp.historySpot,
      }, { cacheOnly: true, signal: handle.signal })
      if (seq === loadSeq && !handle.signal.aborted) {
        // The legacy preflop exports lack independent evaluation. Baseline rows are synthetic.
        const hasReferenceSource = sp.board
          ? spot?.solverSource === 'native_cfr'
          : spot?.solverSource === 'sampled_mccfr' && spot.sampleEvidence?.sampledBrEvaluation === 'holdout'
        const hasPolicy = precomputed && spot?.exactPrecomputed && spot.actorPos === sp.actorPos && hasReferenceSource &&
          Object.values(spot.matrix).some(({ probs }) => spot.actions.some(({ code }) => (probs[code] ?? 0) > 0))
        reference = hasPolicy ? { status: 'ready', spot } : { status: 'unavailable' }
      }
    } catch {
      if (seq === loadSeq && !handle.signal.aborted) reference = { status: 'error' }
    } finally {
      if (seq === loadSeq && !handle.signal.aborted) void handle.update()
    }
  }

  const loadSavedStrategies = async () => {
    strategyListState = 'loading'
    void handle.update()
    try {
      const { results } = await listRangeStrategies(handle.signal)
      if (handle.signal.aborted) return
      savedStrategies = results
      strategyListState = 'ready'
    } catch {
      if (handle.signal.aborted) return
      strategyListState = 'error'
    }
    void handle.update()
  }

  const loadStrategyDraft = (item?: RangeStrategyInput, id?: string) => {
    draftRevision++
    editingStrategyId = id
    strategyName = item?.name ?? ''
    strategyStatus = ''
    isDragging = false
    dragStartSnapshot = null
    dragChanged = false
    history = createRangeHistory(item?.grid)
    viewMode = 'user'
    activeHand = 'AKs'
    inspectorTab = 'summary'
    const next = item ?? DEFAULT_RANGE_CONTEXT
    if (next.gametype !== context.gametype || next.depth !== context.depth || next.spotId !== context.spotId) {
      context = { gametype: next.gametype, depth: next.depth, spotId: next.spotId }
      ++loadSeq
      reference = { status: 'idle' }
    }
    void handle.update()
  }

  const saveStrategy = async () => {
    const name = strategyName.trim()
    if (savingStrategy || strategyListState === 'loading' || !name) return
    const editingId = editingStrategyId
    const revision = draftRevision
    const input = { name, ...context, grid: cloneGridState(history.present) }
    savingStrategy = true
    strategyStatus = ''
    void handle.update()
    try {
      const saved = editingId
        ? await updateRangeStrategy(editingId, input, handle.signal)
        : await createRangeStrategy(input, handle.signal)
      if (handle.signal.aborted) return
      savedStrategies = [saved, ...savedStrategies.filter(({ id }) => id !== saved.id)]
      if (revision === draftRevision) {
        editingStrategyId = saved.id
        strategyName = saved.name
        strategyStatus = practiceCopy(handle).text('策略已保存。', 'Strategy saved.')
      }
    } catch {
      if (!handle.signal.aborted && revision === draftRevision) {
        strategyStatus = practiceCopy(handle).text('保存策略失败，请重试。', 'Could not save the strategy. Try again.')
      }
    } finally {
      savingStrategy = false
      if (!handle.signal.aborted) void handle.update()
    }
  }

  handle.queueTask(() => {
    if (handle.signal.aborted) return

    const onPointerUp = () => {
      if (isDragging) {
        isDragging = false
        if (dragChanged && dragStartSnapshot) {
          history = {
            past: [...history.past.slice(-49), dragStartSnapshot],
            present: history.present,
            future: [],
          }
        }
        dragStartSnapshot = null
        dragChanged = false
        void handle.update()
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (viewMode === 'gto') return
        e.preventDefault()
        history = e.shiftKey ? redoRangeHistory(history) : undoRangeHistory(history)
        void handle.update()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        if (viewMode === 'gto') return
        e.preventDefault()
        history = redoRangeHistory(history)
        void handle.update()
      }
    }

    window.addEventListener('pointerup', onPointerUp, { signal: handle.signal })
    window.addEventListener('pointercancel', onPointerUp, { signal: handle.signal })
    window.addEventListener('keydown', onKeyDown, { signal: handle.signal })

    void loadSavedStrategies()
  })

  const resolveBrushCode = (b: RangeBrush): string => {
    const acts = reference.status === 'ready' ? reference.spot.actions : []
    if (b === 'Fold') return acts.find((a) => a.kind === 'fold')?.code ?? 'F'
    if (b === 'Call') return acts.find((a) => a.kind === 'call')?.code ?? 'C'
    if (b === 'Check') return acts.find((a) => a.kind === 'check')?.code ?? 'X'
    return acts.find((a) => a.kind === 'raise' || a.kind === 'bet' || a.kind === 'allin')?.code ?? 'Raise'
  }

  const paintWithBrush = (state: RangeGridState, hand: string, code: string) => {
    const cell = state[hand] ?? {}
    const kind = rangeStrategyActionKind(brush)
    const matching = Object.keys(cell).filter((action) => rangeStrategyActionKind(action) === kind)
    // Replace the existing frequency when a loaded strategy uses an alias for this brush.
    const action = Object.hasOwn(cell, code) || matching.length !== 1 ? code : matching[0]!
    return paintRangeCell(state, hand, action, brush, weightPct)
  }

  const paintCell = (hand: string) => {
    const code = resolveBrushCode(brush)
    history = {
      ...history,
      present: paintWithBrush(history.present, hand, code),
    }
    activeHand = hand
    dragChanged = true
    void handle.update()
  }

  const paintCategory = (group: RangePaintGroup) => {
    let next = history.present
    const code = resolveBrushCode(brush)
    for (const hand of rangePaintGroups[group]) {
      next = paintWithBrush(next, hand, code)
    }
    history = pushRangeSnapshot(history, next)
    void handle.update()
  }

  return () => {
    const { text } = practiceCopy(handle)
    const sp = RANGE_SPOTS.find(({ id }) => id === context.spotId)
    const paintedCount = Object.keys(history.present).length
    const gtoSpot = reference.status === 'ready' ? reference.spot : null
    const gradeResult = viewMode === 'diff' && gtoSpot ? assessRangeDraft(history.present, gtoSpot) : null

    // Summary counts across 169 cells
    let raiseWeightSum = 0
    let callWeightSum = 0
    for (const hc of grid) {
      const cell = viewMode === 'gto' ? gtoSpot?.matrix[hc]?.probs : history.present[hc]
      for (const [k, v] of Object.entries(cell ?? {})) {
        const kind = rangeStrategyActionKind(k)
        if (kind === 'call' || kind === 'check') callWeightSum += v
        else if (kind === 'raise') raiseWeightSum += v
      }
    }

    const onViewModeClick = (m: RangeViewMode) => {
      viewMode = m
      if (m === 'diff') inspectorTab = 'summary'
      if (m === 'gto') inspectorTab = 'hands'
      if (m !== 'user' && reference.status === 'idle') void loadReference()
      void handle.update()
    }
    const onUndo = () => {
      history = undoRangeHistory(history)
      void handle.update()
    }
    const onRedo = () => {
      history = redoRangeHistory(history)
      void handle.update()
    }
    const onClearRange = () => {
      history = pushRangeSnapshot(history, {})
      void handle.update()
    }
    const onSelectHand = (hand: string) => {
      activeHand = hand
      inspectorTab = 'hands'
      void handle.update()
    }
    const onPaintHand = (hand: string) => {
      const code = resolveBrushCode(brush)
      history = pushRangeSnapshot(history, paintWithBrush(history.present, hand, code))
      activeHand = hand
      void handle.update()
    }
    const onStartPainting = (hand: string) => {
      isDragging = true
      dragStartSnapshot = cloneGridState(history.present)
      dragChanged = false
      paintCell(hand)
    }
    const onBrushClick = (b: 'Raise' | 'Call' | 'Check' | 'Fold') => {
      brush = b
      void handle.update()
    }
    const onWeightPctClick = (w: number) => {
      weightPct = w
      void handle.update()
    }
    const onInspectorTabClick = (id: RangeInspectorTab) => {
      inspectorTab = id
      void handle.update()
    }

    return (
      <section id="practice" data-view="practice" class="rw-study-container mx-auto max-w-[1320px] px-4 py-5 flex flex-col gap-4" aria-label={text('范围构建', 'Range Builder')}>
        <h1 class="font-heading text-[21px] font-bold text-text-primary">{text('范围构建', 'Range Builder')}</h1>

        <RangeStrategyLibrary
          strategies={savedStrategies}
          listState={strategyListState}
          selectedId={editingStrategyId ?? ''}
          editing={editingStrategyId !== undefined}
          name={strategyName}
          saving={savingStrategy}
          status={strategyStatus}
          onRetry={loadSavedStrategies}
          onLoad={(strategyId) => {
            const item = savedStrategies.find(({ id }) => id === strategyId)
            if (item) loadStrategyDraft(item, item.id)
          }}
          onNew={() => loadStrategyDraft()}
          onNameChange={(value) => {
            strategyName = value
            strategyStatus = ''
            void handle.update()
          }}
          onPreset={(id) => {
            const preset = RANGE_STRATEGY_PRESETS.find((item) => item.id === id)
            if (!preset) return
            loadStrategyDraft({ ...preset, name: text(preset.name.zh, preset.name.en) })
          }}
          onSave={saveStrategy}
        />

        <div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-4 items-start">
          <RangeBuilderGrid
            paintedCount={paintedCount}
            referenceStatus={reference.status}
            referenceLabel={sp ? `${text(sp.label, sp.labelEn)} · ${context.depth} BB` : undefined}
            history={history}
            gtoSpot={gtoSpot}
            gradeResult={gradeResult}
            viewMode={viewMode}
            activeHand={activeHand}
            onViewModeClick={onViewModeClick}
            onRetryReference={loadReference}
            onSelectHand={onSelectHand}
            onPaintHand={onPaintHand}
            onUndo={onUndo}
            onRedo={onRedo}
            onClearRange={onClearRange}
            onStartPainting={onStartPainting}
            onEnterCell={(hand) => {
              if (isDragging) paintCell(hand)
            }}
          />

          <aside class="flex flex-col gap-3 min-w-0">
            <RangeBuilderBrushControls
              weightPct={weightPct}
              brush={brush}
              readOnly={viewMode === 'gto'}
              onBrushClick={onBrushClick}
              onWeightPctClick={onWeightPctClick}
              onPaintCategory={paintCategory}
            />

            <RangeBuilderInspector
              inspectorTab={inspectorTab}
              gradeResult={gradeResult}
              raiseWeightSum={raiseWeightSum}
              callWeightSum={callWeightSum}
              activeHand={activeHand}
              history={history}
              gtoSpot={gtoSpot}
              readOnly={viewMode === 'gto'}
              onInspectorTabClick={onInspectorTabClick}
            />
          </aside>
        </div>
      </section>
    )
  }
}
