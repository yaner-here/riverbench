import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'

import { grid } from '../../../data/public/poker.js'
import { gradeRangeBuilderGrid } from '../../../data/public/browser-cfr.ts'
import { runRangeBuilderGrade } from '../../../data/public/solver-client.ts'
import { RANGE_STRATEGY_PRESETS } from '../../../data/public/range-strategy-presets.ts'
import { rangeStrategyActionKind, type RangeStrategyInput, type RangeStrategyRecord } from '../../../data/public/range-strategies.ts'
import { createRangeStrategy, listRangeStrategies, updateRangeStrategy } from '../../../ui/public/range-strategies-api.ts'

import {
  apiListGameModes,
  apiListRangeBuilderAttempts,
  apiSaveRangeBuilderAttempt,
} from './practice-api.ts'
import type { GtoGameModeItem, PracticeSub, SpotSolutionPayload } from './practice-types.ts'
import {
  cloneGridState,
  createRangeHistory,
  mapUserGridToSpotActions,
  paintRangeCell,
  pushRangeSnapshot,
  redoRangeHistory,
  undoRangeHistory,
  type RangeBrush,
  type RangeDifficulty,
  type RangeGridState,
} from './range-builder-engine.ts'
import { resolveTrainerSpotSolution } from './trainer-engine.ts'
import { RangeBuilderToolbar, RangeBuilderGrid } from './practice-range-grid.tsx'
import { RangeBuilderBrushControls, RangeBuilderInspector } from './practice-range-inspector.tsx'
import { RangeStrategyLibrary } from './practice-range-strategy-library.tsx'
import type { RangeBuilderAttemptRecord } from '../../../data/public/practice-records.ts'
import { practiceCopy } from './practice-copy.ts'

export interface RangeSpotPreset {
  id: string
  tst: string
  label: string
  labelEn: string
  preflopActions: string
  flopActions: string
  board: string
  historySpot: number
  actorPos: string
  villainPos: string
  relPos: 'IP' | 'OOP'
  potType: string
  potBb: number
}

const RANGE_SPOTS: ReadonlyArray<RangeSpotPreset> = [
  {
    id: 'utg-rfi',
    tst: 'hs_0_preflop_UTG_active',
    label: 'UTG 率先加注',
    labelEn: 'UTG Raise First In',
    preflopActions: '',
    flopActions: '',
    board: '',
    historySpot: 0,
    actorPos: 'UTG',
    villainPos: 'BB',
    relPos: 'IP',
    potType: 'RFI',
    potBb: 1.5,
  },
  {
    id: 'co-rfi',
    tst: 'hs_2_preflop_CO',
    label: 'CO 率先加注',
    labelEn: 'CO Raise First In',
    preflopActions: 'F-F',
    flopActions: '',
    board: '',
    historySpot: 2,
    actorPos: 'CO',
    villainPos: 'BB',
    relPos: 'IP',
    potType: 'RFI',
    potBb: 1.5,
  },
  {
    id: 'btn-rfi',
    tst: 'hs_3_preflop_BTN',
    label: 'BTN 率先加注',
    labelEn: 'BTN Raise First In',
    preflopActions: 'F-F-F',
    flopActions: '',
    board: '',
    historySpot: 3,
    actorPos: 'BTN',
    villainPos: 'BB',
    relPos: 'IP',
    potType: 'RFI',
    potBb: 1.5,
  },
  {
    id: 'bb-vs-btn-srp',
    tst: 'hs_5_preflop_BB',
    label: 'BB 对抗 BTN 率先加注',
    labelEn: 'BB Defense vs BTN Open',
    preflopActions: 'F-F-F-R2.5-F',
    flopActions: '',
    board: '',
    historySpot: 5,
    actorPos: 'BB',
    villainPos: 'BTN',
    relPos: 'OOP',
    potType: 'SRP',
    potBb: 4.0,
  },
  {
    id: 'btn-vs-co-3bet',
    tst: 'hs_3_preflop_BTN_3bet',
    label: 'SB 对抗 BTN 率先加注',
    labelEn: 'SB vs BTN Open',
    preflopActions: 'F-F-F-R2.5',
    flopActions: '',
    board: '',
    historySpot: 4,
    actorPos: 'SB',
    villainPos: 'BTN',
    relPos: 'OOP',
    potType: '3bet',
    potBb: 4.0,
  },
  {
    id: 'bb-flop-cbet-def',
    tst: 'hs_flop_BB_SRP',
    label: '翻牌 AsKd7c · BB 对抗 BTN 持续下注',
    labelEn: 'Flop AsKd7c · BB vs BTN C-bet',
    preflopActions: 'F-F-F-R2.5-F-C',
    flopActions: 'X-B33',
    board: 'AsKd7c',
    historySpot: 2,
    actorPos: 'BB',
    villainPos: 'BTN',
    relPos: 'OOP',
    potType: 'SRP',
    potBb: 7.3,
  },
  {
    id: 'btn-flop-t73-cbet',
    tst: 'hs_flop_BTN_SRP_T73',
    label: '翻牌 Ts7h3s · BTN 有位置持续下注',
    labelEn: 'Flop Ts7h3s · BTN C-bet in Position',
    preflopActions: 'F-F-F-R2.5-F-C',
    flopActions: 'X',
    board: 'Ts7h3s',
    historySpot: 1,
    actorPos: 'BTN',
    villainPos: 'BB',
    relPos: 'IP',
    potType: 'SRP',
    potBb: 5.5,
  },
]

export function PracticeRangeBuilderView(handle: Handle<{
  onNavigate?: (sub: PracticeSub, query?: string) => void
}>) {
  let gameModes: GtoGameModeItem[] = []
  let gametype = 'Cash6mGeneral_6mNL50R50'
  let depth = '100'
  let activeSpotId = 'utg-rfi'
  let difficulty: RangeDifficulty = 'easy'

  let brush: RangeBrush = 'Raise'
  let weightPct = 100
  let history = createRangeHistory({})
  let isDragging = false
  let dragStartSnapshot: RangeGridState | null = null
  let dragChanged = false

  let activeHand = 'AKs'
  let viewMode: 'user' | 'gto' | 'diff' = 'user'
  let inspectorTab: 'summary' | 'hands' | 'filters' | 'table' | 'hint' = 'summary'
  let gtoSpot: SpotSolutionPayload | null = null
  let gradeResult: {
    accuracyPct: number
    mistakes: Array<{ hand: string; delta: number }>
    gradedCells: number
    cellDeltas: Record<string, number>
  } | null = null
  let attempts: RangeBuilderAttemptRecord[] = []
  let loadingSpot = false
  let grading = false
  let statusMsg = ''
  let loadSeq = 0
  let savedStrategies: RangeStrategyRecord[] = []
  let strategyListState: 'loading' | 'ready' | 'error' = 'loading'
  let selectedStrategyId = ''
  let editingStrategyId: string | undefined
  let strategyName = ''
  let savingStrategy = false
  let strategyStatus = ''
  let draftRevision = 0

  const currentSpotPreset = () => RANGE_SPOTS.find((s) => s.id === activeSpotId) ?? RANGE_SPOTS[0]!

  const loadGtoSpot = async () => {
    const seq = ++loadSeq
    loadingSpot = true
    gtoSpot = null
    void handle.update()
    try {
      const sp = currentSpotPreset()
      const res = await resolveTrainerSpotSolution({
        gametype,
        depth,
        preflopActions: sp.preflopActions,
        flopActions: sp.flopActions,
        board: sp.board,
        historySpot: sp.historySpot,
        potBb: sp.potBb,
        stackBb: Number(depth) || 100,
        actorPos: sp.actorPos,
        villainPos: sp.villainPos,
        heroRelPos: sp.relPos,
        potType: sp.potType,
        isFacingBet: sp.flopActions.includes('B') || sp.preflopActions.includes('R'),
      })
      if (seq === loadSeq && !handle.signal.aborted) gtoSpot = res.spot
    } catch {
      // handled gracefully
    } finally {
      if (seq === loadSeq && !handle.signal.aborted) {
        loadingSpot = false
        void handle.update()
      }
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

  const startStrategyDraft = (name = '', id?: string) => {
    draftRevision++
    editingStrategyId = id
    selectedStrategyId = id ?? ''
    strategyName = name
    strategyStatus = ''
  }

  const replaceRangeGrid = (grid: RangeGridState) => {
    isDragging = false
    dragStartSnapshot = null
    dragChanged = false
    history = createRangeHistory(grid)
    gradeResult = null
    viewMode = 'user'
    statusMsg = ''
  }

  const loadStrategyDraft = (item: RangeStrategyInput, id?: string) => {
    startStrategyDraft(item.name, id)
    gametype = item.gametype
    depth = item.depth
    activeSpotId = item.spotId
    replaceRangeGrid(item.grid)
    void loadGtoSpot()
  }

  const saveStrategy = async () => {
    const name = strategyName.trim()
    if (savingStrategy || strategyListState === 'loading' || !name) return
    const editingId = editingStrategyId
    const revision = draftRevision
    const input = { name, gametype, depth, spotId: activeSpotId, grid: cloneGridState(history.present) }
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
        selectedStrategyId = saved.id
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

  handle.queueTask(async () => {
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
        e.preventDefault()
        history = e.shiftKey ? redoRangeHistory(history) : undoRangeHistory(history)
        void handle.update()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        history = redoRangeHistory(history)
        void handle.update()
      }
    }

    window.addEventListener('pointerup', onPointerUp, { signal: handle.signal })
    window.addEventListener('keydown', onKeyDown, { signal: handle.signal })

    void loadSavedStrategies()
    try {
      const [modesRes, attemptsRes] = await Promise.all([
        apiListGameModes().catch(() => ({ results: [] })),
        apiListRangeBuilderAttempts().catch(() => ({ attempts: [] })),
      ])
      if (handle.signal.aborted) return
      gameModes = modesRes.results
      attempts = attemptsRes.attempts
    } catch {}
    await loadGtoSpot()
  })

  const resolveBrushCode = (b: RangeBrush): string => {
    const acts = gtoSpot?.actions ?? []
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

  const paintCategory = (predicate: (hc: string) => boolean) => {
    let next = cloneGridState(history.present)
    const code = resolveBrushCode(brush)
    for (const hc of grid) {
      if (predicate(hc)) next = paintWithBrush(next, hc, code)
    }
    history = pushRangeSnapshot(history, next)
    void handle.update()
  }

  const submitAndGrade = async () => {
    if (grading) return
    const revision = draftRevision
    grading = true
    statusMsg = ''
    void handle.update()
    try {
      if (!gtoSpot) await loadGtoSpot()
      if (revision !== draftRevision || handle.signal.aborted) return
      if (!gtoSpot) throw new Error(practiceCopy(handle).text('未能加载 GTO 参考矩阵', 'Could not load the GTO reference'))

      const userGrid = history.present
      const { actions, matrix, spotKey } = gtoSpot
      const gradingDifficulty = difficulty
      const userProbs = mapUserGridToSpotActions(userGrid, actions)
      const res =
        typeof window !== 'undefined' && typeof Worker !== 'undefined'
          ? await runRangeBuilderGrade(userProbs, matrix, gradingDifficulty)
          : gradeRangeBuilderGrid(userProbs, matrix, gradingDifficulty)
      if (revision !== draftRevision || userGrid !== history.present || handle.signal.aborted) return

      // Compute per-cell delta for visual heatmap overlay
      const cellDeltas: Record<string, number> = {}
      for (const hc of grid) {
        const gto = matrix[hc]?.probs ?? {}
        const usr = userProbs[hc] ?? {}
        let dSum = 0
        for (const [act, pg] of Object.entries(gto)) {
          dSum += Math.abs(pg - (usr[act] ?? 0)) * 0.5
        }
        cellDeltas[hc] = Number((dSum * 100).toFixed(1))
      }

      gradeResult = { ...res, cellDeltas }
      viewMode = 'diff'
      statusMsg = practiceCopy(handle).text(`范围准确度 ${res.accuracyPct}% · ${res.mistakes.length} 处主要偏差`, `Range accuracy ${res.accuracyPct}% · ${res.mistakes.length} major differences`)

      const saved = await apiSaveRangeBuilderAttempt({
        gametype,
        depth,
        spotKey,
        difficulty: gradingDifficulty,
        accuracyPct: res.accuracyPct,
        userGrid,
      }).catch(() => null)
      if (saved) attempts = [saved, ...attempts]
    } catch (err) {
      if (revision === draftRevision && !handle.signal.aborted) {
        statusMsg = err instanceof Error ? err.message : practiceCopy(handle).text('范围评分失败', 'Could not grade this range')
      }
    } finally {
      grading = false
      if (!handle.signal.aborted) void handle.update()
    }
  }

  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const sp = currentSpotPreset()
    const paintedCount = Object.keys(history.present).length
    const trainerDeepQuery = `fh_start_spot=${sp.board ? 'custom_spot' : 'preflop'}&fh_groups_selection=manual&fh_groups=${encodeURIComponent(Object.keys(history.present).slice(0, 20).join(','))}&gametype=${encodeURIComponent(gametype)}&depth=${encodeURIComponent(depth)}&heroPos=${encodeURIComponent(sp.actorPos)}&preflop_actions=${encodeURIComponent(sp.preflopActions)}&history_spot=${sp.historySpot}${sp.board ? `&board=${encodeURIComponent(sp.board)}` : ''}`

    // Summary counts across 169 cells
    let raiseWeightSum = 0
    let callWeightSum = 0
    for (const hc of grid) {
      const cell = history.present[hc] ?? {}
      for (const [k, v] of Object.entries(cell)) {
        const kind = rangeStrategyActionKind(k)
        if (kind === 'call' || kind === 'check') callWeightSum += v
        else if (kind === 'raise') raiseWeightSum += v
      }
    }

    const activeGtoCell = gtoSpot?.matrix[activeHand]

    const onGametypeChange = (e: Dispatched<Event, HTMLSelectElement>) => {
      if (gametype === e.currentTarget.value) return
      startStrategyDraft()
      gametype = e.currentTarget.value
      const m = gameModes.find((x) => x.id === gametype)
      if (m) depth = String(m.stackBb)
      gradeResult = null
      viewMode = 'user'
      void loadGtoSpot()
    }
    const onActiveSpotIdClick = (s: RangeSpotPreset) => {
      if (activeSpotId === s.id) return
      startStrategyDraft()
      activeSpotId = s.id
      replaceRangeGrid({})
      void loadGtoSpot()
    }
    const onViewModeClick = (m: 'user' | 'diff' | 'gto') => {
      viewMode = m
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
      gradeResult = null
      viewMode = 'user'
      statusMsg = text('已清空画布（可通过 Ctrl+Z 撤回）', 'Range cleared. Use Ctrl+Z to undo.')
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
    const onInspectorTabClick = (id: 'table' | 'hint' | 'filters' | 'summary' | 'hands') => {
      inspectorTab = id
      void handle.update()
    }

    return (
      <section id="practice" data-view="practice" class="rw-study-container mx-auto max-w-[1320px] px-4 py-5 flex flex-col gap-4" aria-label={text('范围构建', 'Range Builder')}>
        {/* Top Navigation & Spot Bar */}
        <div class="flex items-center justify-between flex-wrap gap-3">
          <div class="flex items-center gap-3 flex-wrap">
            <a
              href="/practice/play"
              class="inline-flex items-center gap-1 rounded-md border border-white/10 bg-paper-elevation2 px-2.5 py-1.5 text-[12px] text-text-secondary hover:text-text-primary"
              mix={on('click', (e) => {
                if (handle.props.onNavigate) {
                  e.preventDefault()
                  handle.props.onNavigate('play')
                }
              })}
            >
              {text('← 练习中心', '← Practice')}
            </a>
            <div>
              <h1 class="font-heading text-[21px] font-bold text-text-primary">{text('范围构建', 'Range Builder')}</h1>
              <p class="text-[12px] text-text-secondary">
                {text(sp.label, sp.labelEn)} · {depth} BB · {text('单击或拖动即可绘制 169 类手牌范围。', 'Click or drag across the grid to paint your range.')}
              </p>
            </div>
          </div>

          <div class="flex items-center gap-2 flex-wrap">
            {/* Difficulty Switch */}
            <div class="rw-toggle-group" role="group" aria-label={text('难度选择', 'Difficulty')}>
              {(
                [
                  ['easy', text('简易模式', 'Easy')],
                  ['medium', text('中级', 'Medium')],
                  ['hard', text('困难', 'Hard')],
                ] as const
              ).map(([d, label]) => (
                <button
                  key={d}
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={difficulty === d}
                  mix={on('click', () => {
                    difficulty = d
                    void handle.update()
                  })}
                >
                  {label}
                </button>
              ))}
            </div>

            <a
              href={`/practice/trainer?${trainerDeepQuery}`}
              data-tst="shrtbtn_practice_spot"
              class="rw-btn rw-btn-md rw-btn-primary"
              mix={on('click', (e) => {
                if (handle.props.onNavigate) {
                  e.preventDefault()
                  handle.props.onNavigate('trainer', trainerDeepQuery)
                }
              })}
            >
              {text('练习这个场景', 'Train this spot')}
            </a>

            <a
              href="/practice/guide"
              class="rw-btn rw-btn-md rw-btn-outline"
            >
              {text('指南 →', 'Guide →')}
            </a>
          </div>
        </div>

        {/* Spot Path & Game Mode Selector */}
        <RangeBuilderToolbar
          gametype={gametype}
          gameModes={gameModes}
          RANGE_SPOTS={RANGE_SPOTS}
          activeSpotId={activeSpotId}
          gradeResult={gradeResult}
          viewMode={viewMode}
          onGametypeChange={onGametypeChange}
          onActiveSpotIdClick={onActiveSpotIdClick}
          onViewModeClick={onViewModeClick}
        />

        <RangeStrategyLibrary
          strategies={savedStrategies}
          listState={strategyListState}
          selectedId={selectedStrategyId}
          editing={editingStrategyId !== undefined}
          name={strategyName}
          saving={savingStrategy}
          status={strategyStatus}
          onRetry={loadSavedStrategies}
          onSelect={(id) => {
            selectedStrategyId = id
            void handle.update()
          }}
          onLoad={() => {
            const item = savedStrategies.find(({ id }) => id === selectedStrategyId)
            if (item) loadStrategyDraft(item, item.id)
          }}
          onNew={() => {
            startStrategyDraft()
            replaceRangeGrid({})
            void handle.update()
          }}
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

        {/* Main Grid + Controls */}
        <div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-4 items-start">
          {/* Left: Interactive Drag-to-Paint 13x13 Grid */}
          <RangeBuilderGrid
            paintedCount={paintedCount}
            loadingSpot={loadingSpot}
            history={history}
            gtoSpot={gtoSpot}
            gradeResult={gradeResult}
            viewMode={viewMode}
            activeHand={activeHand}
            onUndo={onUndo}
            onRedo={onRedo}
            onClearRange={onClearRange}
            onStartPainting={onStartPainting}
            onEnterCell={(hand) => {
              if (isDragging) paintCell(hand)
            }}
          />

          {/* Right: Brush Controls, Weight Slider, Submit & Inspector */}
          <aside class="flex flex-col gap-3 min-w-0">
            {/* Paint Brush & Weight Card */}
            <RangeBuilderBrushControls
              weightPct={weightPct}
              brush={brush}
              grading={grading}
              submitAndGrade={submitAndGrade}
              statusMsg={statusMsg}
              onBrushClick={onBrushClick}
              onWeightPctClick={onWeightPctClick}
            />

            {/* Right Inspector Tabs */}
            <RangeBuilderInspector
              inspectorTab={inspectorTab}
              gradeResult={gradeResult}
              raiseWeightSum={raiseWeightSum}
              callWeightSum={callWeightSum}
              attempts={attempts}
              activeHand={activeHand}
              activeGtoCell={activeGtoCell}
              history={history}
              paintCategory={paintCategory}
              sp={sp}
              depth={depth}
              gtoSpot={gtoSpot}
              onInspectorTabClick={onInspectorTabClick}
            />
          </aside>
        </div>
      </section>
    )
  }
}
