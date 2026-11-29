import { FULL_TREE_LABELS } from '../../../data/public/full-tree.ts'
import type { GtoSpotPayload } from '../../../data/public/gto-library-types.ts'
import { simulateHandProgression } from '../../../data/public/hand-progression.ts'
import { runBrowserCfrSolve, type BrowserSolveRequest } from '../../../data/public/solver-client.ts'
import type { SpotSolutionModel } from '../../../data/public/spot-solution.ts'
import { routes, spotSolutionSearchParams } from '../../../routes.ts'
import { DEFAULT_SOLVED_NLH_SPOT } from './default-solved-spot.ts'
import { solveStudyFullTree } from './study-full-tree.ts'
import { PLO_SOLVED_SPOT_PRESETS, type PloSolvedSpotPreset } from './study-gmf.ts'
import { fullTreeAlgorithm, postflopBrowserMethod, postflopNashConvTarget, POSTFLOP_ALGORITHM_LABELS, type StudySolverSettings } from './study-solver-settings.ts'
import { createClosedSpotState, normalizeBrowserSolve, normalizeSpotSolution, type NodelockEntry } from './study-types.ts'

type PloSpotRequest = {
  mode: 'plo4' | 'plo5'
  presetId: string
  customBoard: string
  locks?: NodelockEntry[]
  readSettings: () => StudySolverSettings
}

type PloSpotResult = {
  status: string
  spot?: SpotSolutionModel
  locks?: NodelockEntry[]
}

export async function solveStudyPloSpot(
  { mode, presetId, customBoard, locks, readSettings }: PloSpotRequest,
  signal: AbortSignal,
  onProgress: (status: string, phase: 'sampling' | 'solving') => void,
): Promise<PloSpotResult | undefined> {
  const isCustom = presetId === 'custom-river'
  const preset: Omit<PloSolvedSpotPreset, 'id' | 'label'> = isCustom
    ? {
        street: 'river',
        board: customBoard,
        preflopActions: 'F-F-F-R2.5-F-C',
        flopActions: 'X-X',
        turnActions: 'X-X',
        riverActions: '',
        historySpot: 0,
      }
    : PLO_SOLVED_SPOT_PRESETS.find((item) => item.id === presetId) ?? PLO_SOLVED_SPOT_PRESETS[0]!
  const gametype = mode === 'plo5' ? 'PLO5Cash6m500zSimpleAI' : 'PLO4Cash6m500zSimpleAI'
  const meta = { ...preset, gametype, depth: '100' }
  const settings = readSettings()
  const { cache: cachePolicy, algorithm, wasmBudget } = settings[preset.street]
  const fullTree = fullTreeAlgorithm(algorithm)
  if ((!isCustom || fullTree) && (locks === undefined || fullTree) &&
    cachePolicy !== 'bypass') {
    const q = spotSolutionSearchParams(meta)
    if (fullTree) q.set('cache_policy', 'only')
    else if (cachePolicy !== 'prefer') q.set('cache_policy', cachePolicy)
    const res = await fetch(`${routes.workbenchApi.spotSolution.href()}?${q}`, { signal })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = (await res.json()) as { found: boolean; spot: GtoSpotPayload | null }
    if (signal.aborted) return
    if (data.found && data.spot && (preset.street !== 'preflop' || data.spot.solverSource === 'sampled_mccfr')) {
      return { spot: normalizeSpotSolution(data.spot), status: '' }
    }
  }
  if (fullTree && cachePolicy !== 'only') {
    onProgress(`正在实时求解 · ${FULL_TREE_LABELS[fullTree]}`, 'solving')
    const preview = createClosedSpotState(DEFAULT_SOLVED_NLH_SPOT, { ...meta, heroRangeCount: 0, villainRangeCount: 0 })
    const result = await solveStudyFullTree(preview, fullTree, wasmBudget, signal)
    if (signal.aborted) return
    return { spot: result, status: '' }
  }
  if (cachePolicy === 'only' || preset.street === 'preflop') {
    return {
      status: cachePolicy === 'only'
        ? '离线缓存未命中 · 当前设置为仅查离线缓存'
        : '当前翻前节点暂无策略。',
    }
  }

  const progression = simulateHandProgression(meta)
  const positions = progression.currentActivePositions
  const method = postflopBrowserMethod(algorithm, preset.street === 'river')
  const numOpponents = Math.max(1, positions.length - 1)
  if (method.precisionMode === 'exact' && numOpponents !== 1) {
    return { status: '所选 Compact 算法适用于双人底池 · 可在求解设置中改用单街 CFR+' }
  }
  const range = 'AAxx KKxx Broadway Rundown SuitedAx'
  const facingBetBb = progression.facingBetBb
  const request: BrowserSolveRequest = {
    variant: mode,
    ...method,
    iterationBudget: wasmBudget.iterations,
    nashConvTarget: postflopNashConvTarget(wasmBudget),
    numOpponents,
    board: preset.board,
    pot: Math.max(1, progression.currentPotBb - facingBetBb),
    stack: progression.actorStreetStartStackBb,
    actor: progression.actorPos === positions.at(-1) ? 'IP' : 'OOP',
    actorPos: progression.actorPos ?? undefined,
    villainPos: progression.villainPos,
    facingBetBb,
    displayPotBb: progression.currentPotBb,
    displayStackBb: progression.actorStackBeforeBb,
    oopRange: range,
    ipRange: range,
    betSizes: [50, 100],
    locks,
  }
  const methodLabel = method.compactAlgorithm ? POSTFLOP_ALGORITHM_LABELS[method.compactAlgorithm] : '单街 CFR+'
  onProgress(`正在实时求解 · ${methodLabel}`, 'solving')
  const result = await runBrowserCfrSolve(request, undefined, { signal })
  if (signal.aborted) return
  return {
    spot: { ...normalizeBrowserSolve(result, meta), browserSolveRequest: request },
    locks: locks ?? [],
    status: '',
  }
}
