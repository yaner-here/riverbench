import { on } from 'remix/component'
import type { Handle } from 'remix/component'

import { grid, ranks } from '../../../data/public/poker.js'
import { gradeRangeBuilderGrid } from '../../../data/public/browser-cfr.ts'
import { runRangeBuilderGrade } from '../../../data/public/solver-client.ts'
import { CardMini } from '../../../ui/public/icons.tsx'
import {
  apiListGameModes,
  apiListRangeBuilderAttempts,
  apiSaveRangeBuilderAttempt,
} from './practice-api.ts'
import type {
  GtoGameModeItem,
  PracticeSub,
  RangeBuilderAttemptItem,
  SpotSolutionPayload,
} from './practice-types.ts'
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

interface RangeSpotPreset {
  id: string
  tst: string
  label: string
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
    label: 'UTG RFI (率先加注)',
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
    label: 'CO RFI (率先加注)',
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
    label: 'BTN RFI (按钮位)',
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
    label: 'BB vs BTN RFI 防守',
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
    label: 'SB vs BTN RFI (3-Bet 决策)',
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
    label: 'Flop AsKd7c · BB vs BTN C-Bet',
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
    label: 'Flop Ts7h3s · BTN IP C-Bet',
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

const BRUSH_META: Record<RangeBrush, { label: string; color: string }> = {
  Raise: { label: '加注 Raise / Bet', color: 'var(--clr-R1)' },
  Call: { label: '跟注 Call', color: 'var(--clr-C)' },
  Check: { label: '过牌 Check', color: 'var(--clr-X)' },
  Fold: { label: '弃牌 / 清除', color: 'var(--clr-F)' },
}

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
  let attempts: RangeBuilderAttemptItem[] = []
  let loadingSpot = false
  let grading = false
  let statusMsg = ''
  let loadSeq = 0

  const currentSpotPreset = () => RANGE_SPOTS.find((s) => s.id === activeSpotId) ?? RANGE_SPOTS[0]!

  const loadGtoSpot = async () => {
    const seq = ++loadSeq
    loadingSpot = true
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

  const paintCell = (hand: string) => {
    const code = resolveBrushCode(brush)
    history = {
      ...history,
      present: paintRangeCell(history.present, hand, code, brush, weightPct),
    }
    activeHand = hand
    dragChanged = true
    void handle.update()
  }

  const paintCategory = (predicate: (hc: string) => boolean) => {
    let next = cloneGridState(history.present)
    const code = resolveBrushCode(brush)
    for (const hc of grid) {
      if (predicate(hc)) next = paintRangeCell(next, hc, code, brush, weightPct)
    }
    history = pushRangeSnapshot(history, next)
    void handle.update()
  }

  const submitAndGrade = async () => {
    grading = true
    statusMsg = ''
    void handle.update()
    try {
      if (!gtoSpot) await loadGtoSpot()
      if (!gtoSpot) throw new Error('未能加载 GTO 参考矩阵')

      const userProbs = mapUserGridToSpotActions(history.present, gtoSpot.actions)
      const res =
        typeof window !== 'undefined' && typeof Worker !== 'undefined'
          ? await runRangeBuilderGrade(userProbs, gtoSpot.matrix, difficulty)
          : gradeRangeBuilderGrid(userProbs, gtoSpot.matrix, difficulty)

      // Compute per-cell delta for visual heatmap overlay
      const cellDeltas: Record<string, number> = {}
      for (const hc of grid) {
        const gto = gtoSpot.matrix[hc]?.probs ?? {}
        const usr = userProbs[hc] ?? {}
        let dSum = 0
        for (const [act, pg] of Object.entries(gto)) {
          dSum += Math.abs(pg - (usr[act] ?? 0)) * 0.5
        }
        cellDeltas[hc] = Number((dSum * 100).toFixed(1))
      }

      gradeResult = { ...res, cellDeltas }
      viewMode = 'diff'
      statusMsg = `范围校验完成：准确度 ${res.accuracyPct}%（发现 ${res.mistakes.length} 处主要偏差）`

      const saved = await apiSaveRangeBuilderAttempt({
        gametype,
        depth,
        spotKey: gtoSpot.spotKey,
        difficulty,
        accuracyPct: res.accuracyPct,
        userGrid: history.present,
      }).catch(() => null)
      if (saved) attempts = [saved, ...attempts]
    } catch (err) {
      statusMsg = err instanceof Error ? err.message : '范围评分失败'
    } finally {
      grading = false
      void handle.update()
    }
  }

  return () => {
    const sp = currentSpotPreset()
    const paintedCount = Object.keys(history.present).length
    const trainerDeepQuery = `fh_start_spot=${sp.board ? 'custom_spot' : 'preflop'}&fh_groups_selection=manual&fh_groups=${encodeURIComponent(Object.keys(history.present).slice(0, 20).join(','))}&gametype=${encodeURIComponent(gametype)}&depth=${encodeURIComponent(depth)}&heroPos=${encodeURIComponent(sp.actorPos)}&preflop_actions=${encodeURIComponent(sp.preflopActions)}&history_spot=${sp.historySpot}${sp.board ? `&board=${encodeURIComponent(sp.board)}` : ''}`

    // Summary counts across 169 cells
    let raiseWeightSum = 0
    let callWeightSum = 0
    for (const hc of grid) {
      const cell = history.present[hc] ?? {}
      for (const [k, v] of Object.entries(cell)) {
        if (k === 'C' || k === 'Call' || k === 'X' || k === 'Check') callWeightSum += v
        else if (k !== 'F') raiseWeightSum += v
      }
    }

    const activeGtoCell = gtoSpot?.matrix[activeHand]

    return (
      <section id="practice" data-view="practice" class="rw-study-container mx-auto max-w-[1320px] px-4 py-5 flex flex-col gap-4" aria-label="范围构建 Range Builder">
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
              ← 练习中心
            </a>
            <div>
              <h1 class="font-heading text-[21px] font-bold text-text-primary">范围构建 · Range Builder</h1>
              <p class="text-[12px] text-text-secondary">
                {sp.label} · {depth}bb · 点击或按住鼠标拖拽批量涂抹 169 格手牌范围
              </p>
            </div>
          </div>

          <div class="flex items-center gap-2 flex-wrap">
            {/* Difficulty Switch */}
            <div class="rw-toggle-group" role="group" aria-label="难度选择">
              {(
                [
                  ['easy', '简易模式'],
                  ['medium', '中级'],
                  ['hard', '困难'],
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
              练习这个场景
            </a>

            <a
              href="/practice/guide"
              class="rw-btn rw-btn-md rw-btn-outline"
            >
              指南 →
            </a>
          </div>
        </div>

        {/* Spot Path & Game Mode Selector */}
        <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-3 flex items-center justify-between flex-wrap gap-2.5">
          <div class="flex items-center gap-2 flex-wrap">
            <select
              aria-label="选择游戏格式"
              data-tst="gmf_selector_opener"
              value={gametype}
              class="rounded border border-white/15 bg-paper-elevation3 px-2.5 py-1.5 text-[12px]"
              mix={on('change', (e) => {
                gametype = e.currentTarget.value
                const m = gameModes.find((x) => x.id === gametype)
                if (m) depth = String(m.stackBb)
                gradeResult = null
                void loadGtoSpot()
              })}
            >
              {(gameModes.length
                ? gameModes
                : [
                    { id: 'Cash6mGeneral_6mNL50R50', name: 'Cash • 6Max • NL50' },
                    { id: 'Cash6mGeneral_6mNL25R25', name: 'Cash • 6Max • NL25' },
                  ]
              ).map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>

            <div class="flex items-center gap-1.5 flex-wrap">
              {RANGE_SPOTS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  data-tst={s.tst}
                  class="rw-filter-pill text-[11px]"
                  aria-pressed={activeSpotId === s.id}
                  style={activeSpotId === s.id ? { borderColor: 'var(--palette-primary-main)', color: 'var(--palette-primary-main)' } : undefined}
                  mix={on('click', () => {
                    activeSpotId = s.id
                    history = createRangeHistory({})
                    gradeResult = null
                    viewMode = 'user'
                    void loadGtoSpot()
                  })}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {gradeResult ? (
            <div class="rw-toggle-group">
              {(
                [
                  ['user', '我的范围'],
                  ['gto', 'GTO 答案'],
                  ['diff', '对比差异'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  class="rw-toggle-btn text-[12px]"
                  aria-pressed={viewMode === m}
                  mix={on('click', () => {
                    viewMode = m
                    void handle.update()
                  })}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {/* Main Grid + Controls */}
        <div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-4 items-start">
          {/* Left: Interactive Drag-to-Paint 13x13 Grid */}
          <div class="rw-surface rw-matrix-wrap rounded-xl border border-white/10 bg-paper-elevation1 p-3 flex flex-col gap-3 select-none">
            <div class="flex items-center justify-between flex-wrap gap-2 text-[12px]">
              <div class="flex items-center gap-2">
                <span class="text-text-secondary">已标记牌型</span>
                <strong class="text-primary-main">{paintedCount} / 169</strong>
                {loadingSpot ? <span class="text-text-secondary">· 加载 GTO 参考中…</span> : null}
              </div>

              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  data-tst="btn-rb-undo"
                  disabled={history.past.length === 0}
                  class="rw-btn rw-btn-sm rw-btn-outline"
                  title="撤销 (Ctrl+Z)"
                  mix={on('click', () => {
                    history = undoRangeHistory(history)
                    void handle.update()
                  })}
                >
                  ↶ 撤回 ({history.past.length})
                </button>
                <button
                  type="button"
                  data-tst="btn-rb-redo"
                  disabled={history.future.length === 0}
                  class="rw-btn rw-btn-sm rw-btn-outline"
                  title="重做 (Ctrl+Y)"
                  mix={on('click', () => {
                    history = redoRangeHistory(history)
                    void handle.update()
                  })}
                >
                  ↷ 重做 ({history.future.length})
                </button>
                <button
                  type="button"
                  data-tst="btn-rb-reset"
                  class="rw-btn rw-btn-sm rw-btn-secondary"
                  mix={on('click', () => {
                    history = pushRangeSnapshot(history, {})
                    gradeResult = null
                    viewMode = 'user'
                    statusMsg = '已清空画布（可通过 Ctrl+Z 撤回）'
                    void handle.update()
                  })}
                >
                  重置
                </button>
              </div>
            </div>

            <div
              class="rw-matrix-13x13 mx-auto"
              role="group"
              aria-label="169格范围绘制矩阵"
              style={{ touchAction: 'none' }}
            >
              {grid.map((hand, idx) => {
                const cell = history.present[hand] ?? {}
                const gtoProbs = gtoSpot?.matrix[hand]?.probs ?? {}
                const delta = gradeResult?.cellDeltas[hand]

                let rPct = 0
                let cPct = 0
                if (viewMode === 'gto') {
                  for (const a of gtoSpot?.actions ?? []) {
                    const p = (gtoProbs[a.code] ?? 0) * 100
                    if (a.kind === 'call' || a.kind === 'check') cPct += p
                    else if (a.kind !== 'fold') rPct += p
                  }
                } else {
                  for (const [k, v] of Object.entries(cell)) {
                    if (k === 'C' || k === 'Call' || k === 'X' || k === 'Check') cPct += v * 100
                    else if (k !== 'F') rPct += v * 100
                  }
                }
                rPct = Math.min(100, Math.round(rPct))
                cPct = Math.min(100 - rPct, Math.round(cPct))

                const bg =
                  rPct + cPct > 0
                    ? `linear-gradient(90deg, var(--clr-R1) 0% ${rPct}%, var(--clr-C) ${rPct}% ${rPct + cPct}%, var(--palette-paper-elevation4) ${rPct + cPct}% 100%)`
                    : 'var(--palette-paper-elevation4)'

                let diffOutline: string | undefined
                if (viewMode === 'diff' && delta !== undefined) {
                  if (delta > 30) diffOutline = '2px solid #e72341'
                  else if (delta > 15) diffOutline = '2px solid #fff176'
                  else if (rPct + cPct > 0) diffOutline = '1px solid rgba(130,222,209,0.55)'
                } else if (activeHand === hand) {
                  diffOutline = '2px solid #fff'
                }

                return (
                  <button
                    key={hand}
                    type="button"
                    data-tst={`range_table_cell_0_${idx}`}
                    aria-pressed={activeHand === hand}
                    class="rw-matrix-cell cursor-crosshair"
                    style={{
                      background: bg,
                      outline: diffOutline,
                      zIndex: activeHand === hand ? 3 : undefined,
                    }}
                    mix={[
                      on('pointerdown', (e) => {
                        e.preventDefault()
                        isDragging = true
                        dragStartSnapshot = cloneGridState(history.present)
                        dragChanged = false
                        paintCell(hand)
                      }),
                      on('pointerenter', () => {
                        if (isDragging) paintCell(hand)
                      }),
                    ]}
                  >
                    <span>{hand}</span>
                    {viewMode === 'diff' && delta !== undefined && delta > 10 ? (
                      <small style={{ color: delta > 30 ? '#ff9ea8' : '#fff176' }}>Δ{Math.round(delta)}%</small>
                    ) : rPct + cPct > 0 ? (
                      <small>{rPct + cPct}%</small>
                    ) : null}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Right: Brush Controls, Weight Slider, Submit & Inspector */}
          <aside class="flex flex-col gap-3 min-w-0">
            {/* Paint Brush & Weight Card */}
            <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-4 flex flex-col gap-3">
              <div class="flex items-center justify-between">
                <strong class="text-[14px]">绘制画笔</strong>
                <span class="text-[12px] text-primary-main font-semibold">权重 {weightPct}%</span>
              </div>

              <div class="grid grid-cols-2 gap-2" data-tst="gwbtn_painter">
                {(['Raise', 'Call', 'Check', 'Fold'] as const).map((b) => (
                  <button
                    key={b}
                    type="button"
                    aria-pressed={brush === b}
                    class="rw-btn rw-btn-md justify-start px-3"
                    style={{
                      background: brush === b ? BRUSH_META[b].color : 'var(--palette-paper-elevation4)',
                      color: '#fff',
                      outline: brush === b ? '2px solid #fff' : undefined,
                    }}
                    mix={on('click', () => {
                      brush = b
                      void handle.update()
                    })}
                  >
                    {BRUSH_META[b].label}
                  </button>
                ))}
              </div>

              {/* Weight Slider + Preset Buttons */}
              <div class="flex flex-col gap-1.5 pt-1">
                <input
                  type="range"
                  aria-label="画笔频率权重"
                  min="0"
                  max="100"
                  step="25"
                  value={String(weightPct)}
                  mix={on('input', (e) => {
                    weightPct = Number(e.currentTarget.value)
                    void handle.update()
                  })}
                />
                <div class="flex justify-between gap-1">
                  {[0, 25, 50, 75, 100].map((w) => (
                    <button
                      key={w}
                      type="button"
                      class="rw-toggle-btn flex-1 text-[11px] h-6 px-1"
                      aria-pressed={weightPct === w}
                      mix={on('click', () => {
                        weightPct = w
                        void handle.update()
                      })}
                    >
                      {w}%
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                disabled={grading}
                data-tst="btn-submit-range-builder"
                class="rw-btn rw-btn-lg rw-btn-primary w-full mt-1"
                mix={on('click', () => {
                  void submitAndGrade()
                })}
              >
                {grading ? '正在评分…' : '提交并检查范围'}
              </button>

              {statusMsg ? (
                <div role="status" class="rounded-lg border border-primary-main/30 bg-paper-elevation2 px-3 py-2 text-[12px] text-primary-main">
                  {statusMsg}
                </div>
              ) : null}
            </div>

            {/* Right Inspector Tabs */}
            <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-3.5 flex flex-col gap-3">
              <div class="rw-toggle-group w-full">
                {(
                  [
                    ['summary', '总结', 'tab_summary'],
                    ['hands', '手牌', 'tab_hands'],
                    ['filters', '筛选器', 'tab_filters'],
                    ['table', '牌桌', 'tab_poker_table'],
                    ['hint', '提示', 'tab_hint'],
                  ] as const
                ).map(([id, label, tst]) => (
                  <button
                    key={id}
                    type="button"
                    data-tst={tst}
                    class="rw-toggle-btn flex-1 px-1 text-[11px]"
                    aria-pressed={inspectorTab === id}
                    mix={on('click', () => {
                      inspectorTab = id
                      void handle.update()
                    })}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {inspectorTab === 'summary' ? (
                <div class="flex flex-col gap-2.5 text-[12px] tabular-nums">
                  {gradeResult ? (
                    <div class="rounded-lg border border-primary-main/35 bg-paper-elevation2 p-3 flex flex-col gap-2">
                      <div class="flex items-center justify-between">
                        <span class="text-text-secondary">GTO 准确度</span>
                        <strong class="text-[20px] text-primary-main">{gradeResult.accuracyPct}%</strong>
                      </div>
                      {gradeResult.mistakes.length > 0 ? (
                        <div class="flex flex-col gap-1 max-h-[140px] overflow-y-auto pt-1 border-t border-white/10">
                          <div class="text-[11px] text-text-secondary">偏差较大的牌型</div>
                          {gradeResult.mistakes.slice(0, 8).map((m) => (
                            <div key={m.hand} class="flex justify-between text-[11px]">
                              <strong>{m.hand}</strong>
                              <span class="text-error-main">偏差 {m.delta}%</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div class="text-[11px] text-primary-main">完美还原 GTO 范围！</div>
                      )}
                    </div>
                  ) : null}

                  <div class="rw-surface-2 p-3 flex flex-col gap-1.5">
                    <div class="flex justify-between">
                      <span class="text-text-secondary">Raise/Bet 类</span>
                      <strong>{((raiseWeightSum / 169) * 100).toFixed(1)}%</strong>
                    </div>
                    <div class="flex justify-between">
                      <span class="text-text-secondary">Call/Check 类</span>
                      <strong>{((callWeightSum / 169) * 100).toFixed(1)}%</strong>
                    </div>
                  </div>

                  {attempts.length > 0 ? (
                    <div class="flex flex-col gap-1 text-[11px]">
                      <div class="text-text-secondary font-medium">最近提交记录</div>
                      {attempts.slice(0, 4).map((a) => (
                        <div key={a.id} class="rw-surface-2 px-2.5 py-1.5 flex justify-between">
                          <span>{a.difficulty} · {a.depth}bb</span>
                          <strong class="text-primary-main">{a.accuracyPct}%</strong>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {inspectorTab === 'hands' ? (
                <div class="rw-surface-2 p-3 flex flex-col gap-2 text-[12px] tabular-nums">
                  <div class="flex justify-between">
                    <strong>当前选中 {activeHand}</strong>
                    <span class="text-text-secondary">{activeGtoCell?.combos ?? 0} 个组合</span>
                  </div>
                  <div class="text-[11px] text-text-secondary">
                    当前策略分配：{JSON.stringify(history.present[activeHand] ?? { Fold: 1 })}
                  </div>
                  {activeGtoCell ? (
                    <div class="flex flex-col gap-1 pt-1 border-t border-white/10">
                      <div class="text-[11px] text-text-secondary">GTO 参考频率（EV {activeGtoCell.ev} bb）</div>
                      {Object.entries(activeGtoCell.probs).map(([code, p]) => (
                        <div key={code} class="flex justify-between">
                          <span>{code}</span>
                          <strong>{(p * 100).toFixed(1)}%</strong>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {inspectorTab === 'filters' ? (
                <div class="flex flex-wrap gap-1.5 text-[11px]">
                  <button
                    type="button"
                    class="rw-filter-pill"
                    mix={on('click', () => paintCategory((hc) => hc.length === 2))}
                  >
                    涂抹所有口袋对
                  </button>
                  <button
                    type="button"
                    class="rw-filter-pill"
                    mix={on('click', () => paintCategory((hc) => hc[0] === 'A' && hc.endsWith('s')))}
                  >
                    涂抹同花 Ax
                  </button>
                  <button
                    type="button"
                    class="rw-filter-pill"
                    mix={on('click', () => paintCategory((hc) => hc.endsWith('s') && Math.abs(ranks.indexOf(hc[0]!) - ranks.indexOf(hc[1]!)) === 1))}
                  >
                    涂抹同花连张
                  </button>
                  <button
                    type="button"
                    class="rw-filter-pill"
                    mix={on('click', () => paintCategory((hc) => 'AKQJT'.includes(hc[0]!) && 'AKQJT'.includes(hc[1]!)))}
                  >
                    涂抹双高张
                  </button>
                </div>
              ) : null}

              {inspectorTab === 'table' ? (
                <div class="rw-surface-2 p-3 flex flex-col gap-2 text-[12px]">
                  <div class="flex justify-between">
                    <span class="text-text-secondary">行动方</span>
                    <strong>{sp.actorPos} ({sp.relPos})</strong>
                  </div>
                  <div class="flex justify-between">
                    <span class="text-text-secondary">对手</span>
                    <strong>{sp.villainPos}</strong>
                  </div>
                  <div class="flex justify-between">
                    <span class="text-text-secondary">底池</span>
                    <strong>{sp.potBb} BB</strong>
                  </div>
                  {sp.board ? (
                    <div class="flex items-center gap-1.5 pt-1">
                      {Array.from({ length: Math.floor(sp.board.length / 2) }, (_, idx) => {
                        const r = sp.board[idx * 2]!
                        const s = sp.board[idx * 2 + 1] as 's' | 'h' | 'd' | 'c'
                        return <CardMini key={`${r}${s}-${idx}`} rank={r} suit={s} />
                      })}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {inspectorTab === 'hint' ? (
                <div class="rw-surface-2 p-3 text-[12px] text-text-secondary leading-relaxed">
                  提示：{sp.actorPos} 在 {depth}bb {sp.potType} 场景下的总入池比例约为{' '}
                  <strong class="text-primary-main">
                    {gtoSpot ? `${((1 - (gtoSpot.actions.find((a) => a.kind === 'fold')?.totalFreq ?? 0)) * 100).toFixed(1)}%` : '—'}
                  </strong>
                  。可点击「提示」结合同花 Ax 与口袋对子先涂抹核心范围再提交对比。
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      </section>
    )
  }
}
