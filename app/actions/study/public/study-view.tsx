import type { RailStep, RailStepOption } from './study-types.ts'
import type { SpotAction } from '../../../data/public/spot-solution.ts'
import { DEFAULT_SOLVED_NLH_SPOT as DEFAULT_OFFLINE_SPOT } from './default-solved-spot.ts'
/**
 * Remix 3 client entry for RiverBench Study Solution Browser, Custom AI CFR,
 * Aggregated Flop Reports, and PLO.
 *
 * Uses read-only precomputed /game-modes/, /solutions/spot-solution/,
 * /solutions/aggregated-reports/, /solutions/saved-spots/
 * and client-side Web Worker CFR (`runBrowserCfrSolve`) for Custom AI, fallback spots, and Nodelocking.
 */
import { clientEntry, on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'

import { cards, cardText, grid, handClass, parseRange } from '../../../data/public/poker.js'
import { isCfrAbortError, runBrowserCfrSolve, runLivePreflopSolve, type BrowserSolveRequest } from '../../../data/public/solver-client.ts'
import { FULL_TREE_LABELS } from '../../../data/public/full-tree.ts'
import type { LivePreflopPlan, LiveRangeSource } from '../../../data/public/live-preflop.ts'
import type { GtoFlopReportRow, GtoSpotPayload } from '../../../data/public/gto-library-types.ts'
import { routes } from '../../../routes.ts'
import { closeTopLayerDialog } from '../../../ui/public/dialog-utils.ts'

import { routeHref } from '../../../ui/public/navigation.tsx'
import { appearanceKey, parseAppearance } from '../../../ui/public/settings-model.ts'
import { classicRangeExport, copyClassicRange } from './range-export.ts'
import {
  DEFAULT_GAME_MODES,
  PLO_SOLVED_SPOT_PRESETS,
  type PloSolvedSpotPreset,
} from './study-gmf.ts'
import { PloStudyView } from './study-subpages.tsx'
import { PokerTable } from '../../../ui/public/poker-table.tsx'
import {
  SUITS,
  analyzePreflopActions,
  analyzeStreetActions,
  derivePostflopRangesFromPreflop,
  ensureClosedNonFoldStreet,
  formatBoardCompact,
  getCurrentStreetStatus,
  holdemActorRole,
  inferPlayersCountFromGametype,
  parseBoardCards,
  pickRandomFlopBoard,
  pickRandomNextBoardCard,
  simulateHandProgression,
  streetStatusFromProgression,
} from '../../../data/public/hand-progression.ts'
import {
  actionColorMap,
  buildActionRailNodes,
  buildMatrixGradient,
  buildPracticeTrainerHref,
  buildStudyQueryString,
  buildTableSeatsState,
  createClosedSpotState,
  defaultGmfFilters,
  filterGameModes,
  getBrowserNodelockRequest,
  getDefaultPreflopLineForMode,
  normalizeBrowserSolve,
  normalizeRangeTextForCfr,
  normalizeSpotSolution,
  parseStudySearchParams,
  type CustomSolveDraft,
  type GameModeItem,
  type GameVariant,
  type GmfFilters,
  type NodelockEntry,
  type SavedSpotItem,
  type StudyDataTab,
  type StudyMatrixView,
  type StudyTab,
  type StudyTabs,
  type StudyUrlParams,
} from './study-types.ts'
import { computePreflopFallbackSpot, matchesSampledPreflopSpot } from '../../../data/public/preflop-spot.ts'
import type { ComboItem, SpotSolutionModel } from '../../../data/public/spot-solution.ts'
import {
  StudyBoardPicker,
  StudyNodelockDialog,
  StudySavedSpotsDialog,
  StudyRangeExportDialog,
} from './study-dialogs.tsx'
import { StudySpotBar } from './study-spot-bar.tsx'
import { StudyActionRail } from './study-action-rail.tsx'
import {
  StudyMatrixActionSummary,
  StudyStrategyMatrix,
  StudyMatrixDisplayOptions,
  StudyInlineNodelock,
  StudyHandFilters,
} from './study-strategy-matrix.tsx'
import { StudyCustomSettings } from './study-custom-settings.tsx'
import { StudyBreakdown, StudyHandInspector } from './study-inspector-panels.tsx'
import { StudyFlopReports } from './study-flop-reports.tsx'
import { StudyGameModeDialog, type GameModeOption } from './study-game-mode-dialog.tsx'
import { formatLivePreflopProgress, livePreflopSpot, PREFLOP_ALGORITHM_LABELS } from './study-live-preflop.ts'
import { StudySolverSettingsDialog } from './study-solver-settings-dialog.tsx'
import { projectStudyPostflopRanges } from './study-postflop-ranges.ts'
import { formatFullTreeSource, solveStudyFullTree } from './study-full-tree.ts'
import {
  compactStudyLabel, fullTreeAlgorithm, parseStudySolverSettings, postflopBrowserMethod, postflopRangesFitCompact, POSTFLOP_ALGORITHM_LABELS,
  STUDY_SOLVER_SETTINGS_KEY, type StudySolverSettings, type StudyStreet,
} from './study-solver-settings.ts'

const LIVE_RANGE_SOURCE: Record<LiveRangeSource, string> = {
  uniform: '均匀范围',
  offline: '离线策略后验',
  template: '范围模板',
  mixed: '离线策略后验与范围模板',
  partial: '部分行动已由离线策略更新',
}

const STUDY_DATA_TABS = [
  ['overview', '总览'],
  ['breakdown', '成牌/听牌'],
  ['reports', '翻牌聚合'],
] as const

const REPORT_COLUMNS = [
  ['flop', '翻牌面'],
  ['checkFreq', '过牌 %'],
  ['betFreq', '下注总频 %'],
  ['oopEq', 'OOP EQ'],
  ['ipEq', 'IP EQ'],
  ['oopEv', 'OOP EV'],
  ['ipEv', 'IP EV'],
] as const

const DEFAULT_HOLDEM_SOLVE_RANGES = {
  oopRange: 'QQ+,AKs,AKo,AQs,AJs,KQs,QJs,JTs,T9s,98s,77,33',
  ipRange: 'JJ+,AKs,AKo,AQs,AQo,KQs,QJs,JTs,T9s,98s,87s,66',
}
const UNMODELED_COMBO_WEIGHT = 0.001
const RANGE_COVERAGE_PREFIX = `*:${UNMODELED_COMBO_WEIGHT},`

function boardStreet(cardCount: number): StudyStreet {
  return cardCount >= 5 ? 'river' : cardCount === 4 ? 'turn' : cardCount === 3 ? 'flop' : 'preflop'
}

function hasCompletePostflopMatrix(spot: GtoSpotPayload, board: string) {
  const legalHands = new Set(parseRange('*', cards(board)).map(({ a, b }) => handClass(a, b)))
  return grid.every((hand) => {
    const cell = spot.matrix[hand]
    if (!legalHands.has(hand)) return !(cell && cell.combos > 0)
    return cell && cell.combos > 0 && spot.actions.some((action) => (cell.probs[action.code] ?? 0) > 0)
  })
}

// The fixed options cover the live solver and packed GTO library classifications.
const MADE_FILTER_CATEGORIES = [
  '起手牌', '口袋对子', 'suited', 'offsuit', '同花 Ax', '同花连张/高牌', '非同花高张', '弱非同花杂牌',
  '高牌', '底对', '底对/弱对', '中/底对', '中对', '第二大对子', '顶对', '超对',
  '两对', '三条', '明三条', '暗三条', '顺子', '同花', '葫芦/四条',
]
const DRAW_FILTER_CATEGORIES = ['翻前', 'high_card', 'connected', '同花潜力', '两张高牌', '卡顺+高牌', '双头顺听牌', '同花听牌']

function formatStrategySource(spot: SpotSolutionModel): string {
  if (spot.fullTreeEvidence) return formatFullTreeSource(spot.fullTreeEvidence, spot.elapsedMs ?? 0)
  if (spot.livePreflopEvidence) return `实时采样近似 · ${PREFLOP_ALGORITHM_LABELS[spot.livePreflopEvidence.algorithm]}`
  switch (spot.gtoLibrarySource) {
    case 'sampled_mccfr': {
      const players = spot.sampleEvidence?.livePositions.length === 2 ? '双人' : '多人'
      const range = spot.sampleEvidence?.conditionalStatsAvailable === false ? ' · 先验加权，暂无条件 EV' : ''
      return `策略来源：离线 GTO 数据库 · ${players}翻前 · ${PREFLOP_ALGORITHM_LABELS.sample}${range}`
    }
    case 'native_cfr':
      return `策略来源：离线 GTO 数据库 · 原生 CFR${spot.street !== 'preflop' && spot.libraryReachSource !== 'reported' ? ' · 范围未核实' : ''}`
    case 'baseline_fallback':
      return '策略来源：离线 GTO 数据库 · 基线近似'
    case 'unspecified':
      return '策略来源：离线 GTO 数据库'
  }
  if (spot.solvedInBrowser) {
    const request = spot.browserSolveRequest
    const numOpponents = request?.numOpponents ?? 1
    const actorRange = request?.actor === 'IP' ? request.ipRange : request?.oopRange
    const coverage = actorRange?.startsWith(RANGE_COVERAGE_PREFIX)
      ? ` · 其余合法组合 ${UNMODELED_COMBO_WEIGHT * 100}%`
      : ''
    const solver = compactStudyLabel(spot.solverBackend) ?? (spot.street === 'preflop' ? PREFLOP_ALGORITHM_LABELS.fast
      : numOpponents > 1 ? `单街 CFR+（${numOpponents + 1} 人近似）` : '单街 CFR+')
    const counts = spot.rangeCoverage
    const limited = counts && (counts.heroSolved < counts.heroInput || counts.villainSolved < counts.villainInput)
    const sample = counts ? ` · ${limited ? '代表组合近似 · ' : ''}组合覆盖 ${spot.actorPos} ${counts.heroSolved}/${counts.heroInput}、${spot.villainPos} ${counts.villainSolved}/${counts.villainInput}` : ''
    const posterior = spot.rangeConditioning
    const range = posterior ? ` · 按行动估算范围 ${posterior.applied}/${posterior.total}` : ''
    const details = `${spot.iterations} 次迭代（预算结束） · ${spot.elapsedMs}ms · NashConv ${spot.exploitabilityBb100} bb/100`
    return `策略来源：浏览器实时求解 · ${solver}${coverage}${sample}${range} · ${details}`
  }
  return spot.exactPrecomputed ? '策略来源：内置预计算示例 · 范围未核实' : '当前节点暂无策略'
}

export const StudyPage = clientEntry(
  import.meta.url,
  function StudyPage(handle: Handle<{
    active?: boolean
    subpage?: string
    initialTabs?: StudyTabs
    initialPreflop?: StudyUrlParams
  }>) {
    // Dialog refs
    let gmfDialog: HTMLDialogElement | undefined
    let boardDialog: HTMLDialogElement | undefined
    let savedDialog: HTMLDialogElement | undefined
    let exportDialog: HTMLDialogElement | undefined
    let nodelockDialog: HTMLDialogElement | undefined
    let solverSettingsDialog: HTMLDialogElement | undefined
    let railEl: HTMLElement | undefined

    // Primary Study Solution state
    let activeTab: StudyTab = 'strategy'
    let customMatrixView: StudyMatrixView = 'strategy'
    let activeDataTab: StudyDataTab = 'overview'
    let variant: GameVariant = 'nlholdem'
    const initialPreflop = handle.props.initialPreflop
    let gametype = initialPreflop?.gametype ?? DEFAULT_OFFLINE_SPOT.gametype
    let depth = initialPreflop?.depth ?? DEFAULT_OFFLINE_SPOT.depth
    let board = initialPreflop?.board ?? DEFAULT_OFFLINE_SPOT.board
    let preflopActions = initialPreflop?.preflopActions ?? DEFAULT_OFFLINE_SPOT.preflopActions
    let flopActions = ''
    let turnActions = ''
    let riverActions = ''
    let historySpot = initialPreflop?.historySpot ?? 0

    let spot: SpotSolutionModel = initialPreflop
      ? computePreflopFallbackSpot({ ...initialPreflop, solve: false })
      : DEFAULT_OFFLINE_SPOT
    let waitingStrategy: { key: string; spot: SpotSolutionModel } | undefined
    let chosenHand: string | null = null
    let matrixMetric: 'strategy' | 'ev' | 'eq' | 'eqr' = 'strategy'
    let matrixSearch = ''
    let highlightActionCode: string | null = null
    let loadingSpot = false
    let solvingCfr = false
    let solveProgress = 0
    let livePreflopSampling = false
    let solverSettings = parseStudySolverSettings(null)
    let statusMessage = spot.preflopActionPreview ? '正在查询预计算 GTO 决策库…' : ''

    // Right inspector state
    let showOnlyChosenCombos = true
    let filterMadeCat = 'all'
    let filterDrawCat = 'all'
    let filterSuit: 'all' | 's' | 'h' | 'd' | 'c' = 'all'

    // GMF modal state
    let gameModes: GameModeItem[] = DEFAULT_GAME_MODES
    let gmfFilters: GmfFilters = defaultGmfFilters()
    let gmfSearch = ''
    let gmfStarredIds = new Set<string>(['Cash6mGeneral_6mNL25R25', 'Cash6mGeneral_6mNL50R50'])
    let gmfOnlyStarred = false
    let gmfViewMode: 'table' | 'grid' = 'table'
    let gmfSortBy: 'name' | 'stackBb' | 'nodeCount' = 'stackBb'
    let gmfSortDir: 'asc' | 'desc' = 'desc'
    let gmfResetHistory = true
    let gmfShowPreview = true
    let gmfOpenWindow = false
    let gmfPinned = false

    // Board picker modal draft
    let boardDraft: string[] = []
    let boardSlot = 0

    // Aggregated Flop Reports state
    let reportsRows: GtoFlopReportRow[] = []
    let reportsLoading = false
    let reportSuitClass: 'all' | 'rainbow' | 'flush_draw' | 'monotone' = 'all'
    let reportPairClass: 'all' | 'unpaired' | 'paired' | 'trips' = 'all'
    let reportConnClass: 'all' | 'disconnected' | 'oesd' | 'connected' = 'all'
    let reportSubset: 'all' | '25' | '49' | '85' = '85'
    let reportHighCard = 'all'
    let reportSortBy: (typeof REPORT_COLUMNS)[number][0] = 'betFreq'
    let reportSortDir: 'asc' | 'desc' = 'desc'
    let reportSearch = ''

    // Custom AI & Nodelocking state
    let customDraft: CustomSolveDraft = {
      board: 'Ts7h3s',
      pot: 14.5,
      stack: 23,
      actor: 'OOP',
      facingBetBb: 0,
      ...DEFAULT_HOLDEM_SOLVE_RANGES,
      betSizes: [33, 75, 125],
      iterations: 240,
      locks: [],
    }
    let useCustomRanges = false
    let betSizesText = '33, 75, 125'
    let inlineLockDraft: { spot: SpotSolutionModel; hand: string; probs: Record<string, number> } | undefined
    let lockEditHand = 'AKs'
    let lockEditProbs: Record<string, number> = {}

    // Saved spots & export state
    let savedSpots: SavedSpotItem[] = []
    let saveSpotName = ''
    let saveSpotStatus = ''
    let exportText = ''

    // PLO solved spot state
    let ploSpot: SpotSolutionModel | undefined
    let ploPresetId = 'pre-utg'
    let ploCustomBoard = 'AsKd7c4h2s'
    let ploLocks: NodelockEntry[] = []
    let ploLoading = false
    let ploStatus = ''
    let ploPreflopSampling = false
    let ploSolving = false
    let ploAbortController: AbortController | undefined
    let exportCount = 0
    let copyToast = ''

    // Dynamic appearance colors
    let appearanceVars: Record<string, string> = {}

    let requestSeq = 0
    let reportsSeq = 0
    let lastReportsKey = ''
    let initializedBrowser = false
    let gmfOpen = false
    let boardOpen = false
    let savedOpen = false
    let exportOpen = false
    let nodelockOpen = false
    let cfrAbortController: AbortController | null = null
    let cfrProgressBarEl: HTMLElement | undefined
    let cfrProgressPctEl: HTMLElement | undefined
    let cfrSolveBtnLabelEl: HTMLElement | undefined
    let cfrProgressRaf = 0

    // Per-spot render memoization caches (avoids recomputing 169 gradients, combos, rail & seats on unrelated updates)
    let cachedGradSpot: SpotSolutionModel | null = null
    let cachedGradients: Record<string, string> = {}
    let cachedComboCatsSpot: SpotSolutionModel | null = null
    let cachedUniqueMadeCats: string[] = []
    let cachedUniqueDrawCats: string[] = []
    let cachedRailSpot: SpotSolutionModel | null = null
    let cachedRailPlayers = -1
    let cachedRailNodes: ReturnType<typeof buildActionRailNodes> | null = null
    let cachedSeatsSpot: SpotSolutionModel | null = null
    let cachedSeatsPlayers = -1
    let cachedSeatsClosed: boolean | null = null
    let cachedSeats: ReturnType<typeof buildTableSeatsState> = []

    const spotCache = new Map<string, SpotSolutionModel>()
    const cacheSpot = (key: string, val: SpotSolutionModel) => {
      if (spotCache.size >= 64) {
        const oldest = spotCache.keys().next().value
        if (oldest !== undefined) spotCache.delete(oldest)
      }
      spotCache.set(key, val)
    }

    const flushCfrProgressDom = () => {
      const pct = solvingCfr ? solveProgress : 100
      if (cfrProgressBarEl) {
        cfrProgressBarEl.setAttribute('aria-valuenow', String(pct))
        cfrProgressBarEl.style.setProperty('--study-solve-progress', `${pct}%`)
      }
      // Update the text nodes Remix owns instead of replacing them.
      if (cfrProgressPctEl?.firstChild) cfrProgressPctEl.firstChild.nodeValue = `${pct}%`
      if (cfrSolveBtnLabelEl?.firstChild) {
        cfrSolveBtnLabelEl.firstChild.nodeValue = solvingCfr ? `求解中 ${pct}% · 重新解算` : '运行浏览器 CFR 解算'
      }
    }

    const scheduleCfrProgressDom = (pct: number) => {
      solveProgress = pct
      if (typeof requestAnimationFrame !== 'function') {
        flushCfrProgressDom()
        return
      }
      if (cfrProgressRaf) return
      cfrProgressRaf = requestAnimationFrame(() => {
        cfrProgressRaf = 0
        flushCfrProgressDom()
      })
    }

    const cancelActiveCfr = (nextStatus?: string) => {
      if (cfrProgressRaf && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(cfrProgressRaf)
        cfrProgressRaf = 0
      }
      if (cfrAbortController) {
        cfrAbortController.abort()
        cfrAbortController = null
      }
      solvingCfr = false
      livePreflopSampling = false
      flushCfrProgressDom()
      if (nextStatus !== undefined) {
        ++requestSeq
        statusMessage = nextStatus
        void handle.update()
      }
    }

    let railLoadSeq = 0
    const scheduleAsyncRailLoad = () => {
      cancelActiveCfr()
      ++requestSeq
      const seq = ++railLoadSeq
      queueMicrotask(() => {
        if (handle.signal.aborted || seq !== railLoadSeq) return
        syncBrowserUrl(activeTab)
        void loadSpotSolution()
      })
    }

    handle.signal.addEventListener(
      'abort',
      () => {
        ++railLoadSeq
        cancelActiveCfr()
        ploAbortController?.abort()
      },
      { once: true },
    )

    const applyAppearanceFromStorage = () => {
      if (typeof window === 'undefined') return
      try {
        const raw = window.localStorage.getItem(appearanceKey)
        if (!raw) return
        const parsed = parseAppearance(raw)
        if (!parsed) return
        appearanceVars = {
          '--clr-F': parsed.colors.fold,
          '--clr-C': parsed.colors.call,
          '--clr-X': parsed.colors.check,
          '--clr-R1': parsed.colors.raise,
          '--clr-R2': parsed.colors.small,
          '--clr-R3': parsed.colors.medium,
          '--clr-R4': parsed.colors.large,
          '--clr-hero': parsed.colors.range,
        }
      } catch {}
    }

    const syncBrowserUrl = (tabToWrite: StudyTab) => {
      if (typeof window === 'undefined') return
      if (tabToWrite === 'plo') return
      const qs = buildStudyQueryString({
        tab: tabToWrite,
        customMatrixView,
        dataTab: activeDataTab,
        gametype,
        depth,
        board,
        preflopActions,
        flopActions,
        turnActions,
        riverActions,
        historySpot,
      })
      const basePath = window.location.pathname.startsWith('/solutions') ? '/solutions' : '/study'
      const nextUrl =
        basePath === '/solutions'
          ? `/solutions?${qs}`
          : `${routeHref('study', tabToWrite)}?${qs}`
      window.history.replaceState(null, '', nextUrl)
      if (activeDataTab === 'reports' && lastReportsKey !== currentReportsKey()) {
        void loadAggregatedReports()
      }
    }

    const solveStudySpot = async (
      solve: (onProgress: (pct: number) => void, signal: AbortSignal) => SpotSolutionModel | Promise<SpotSolutionModel>,
      reason: string,
      cacheKeyToSave?: string,
      describeFailure?: (err: unknown) => string,
      livePreflop = false,
    ) => {
      cancelActiveCfr()
      const seq = ++requestSeq
      const ctrl = new AbortController()
      cfrAbortController = ctrl
      loadingSpot = false
      solvingCfr = true
      livePreflopSampling = livePreflop
      solveProgress = 8
      statusMessage = reason
      flushCfrProgressDom()
      void handle.update()
      try {
        const result = await solve((pct) => {
          if (seq !== requestSeq || ctrl.signal.aborted || handle.signal.aborted) return
          scheduleCfrProgressDom(pct)
        }, ctrl.signal)
        if (seq !== requestSeq || ctrl.signal.aborted || handle.signal.aborted) return
        spot = result
        if (cacheKeyToSave) cacheSpot(cacheKeyToSave, spot)
        statusMessage = ''
      } catch (err) {
        if (seq !== requestSeq || ctrl.signal.aborted || isCfrAbortError(err)) return
        statusMessage = describeFailure?.(err) ?? `CFR 求解出错：${err instanceof Error ? err.message : String(err)}`
      } finally {
        if (seq === requestSeq) {
          if (cfrAbortController === ctrl) cfrAbortController = null
          solvingCfr = false
          livePreflopSampling = false
          flushCfrProgressDom()
          void handle.update()
        }
      }
    }

    const runCfrForSpot = (
      overrides?: Partial<CustomSolveDraft>,
      meta?: {
        reason?: string
        actorPos?: string
        villainPos?: string
        numOpponents?: number
        displayPotBb?: number
        displayStackBb?: number
        potType?: string
        cacheKeyToSave?: string
        customActions?: BrowserSolveRequest['customActions']
        estimateRanges?: boolean
      },
      previousRequest?: BrowserSolveRequest,
    ): Promise<void> => {
      const req: CustomSolveDraft = {
        ...customDraft,
        ...(activeTab === 'custom' ? {} : DEFAULT_HOLDEM_SOLVE_RANGES),
        ...overrides,
        board: overrides?.board ?? (board || customDraft.board),
      }
      const street = boardStreet(parseBoardCards(previousRequest?.board ?? req.board).length)
      if (fullTreeAlgorithm(solverSettings[street].algorithm)) {
        if (req.board === board || street === 'preflop') return loadSpotSolution()
        statusMessage = '全树求解需要牌局行动路径。请在行动轨道中选定公共牌和节点。'
        void handle.update()
        return Promise.resolve()
      }
      if (street === 'preflop' && (!previousRequest || solverSettings.preflop.algorithm !== 'fast')) return loadSpotSolution()
      const spotMeta = {
        gametype,
        depth,
        preflopActions,
        flopActions,
        turnActions,
        riverActions,
        historySpot,
        playersCount: getActivePlayersCount(),
        potType: meta?.potType ?? (req.locks.length > 0 ? 'Nodelocked CFR' : 'Custom Web Worker CFR'),
      }
      const progression = previousRequest ? undefined : simulateHandProgression({ ...spotMeta, board: req.board })
      const postflop = progression && progression.street !== 'preflop' ? progression[progression.street] : undefined
      const actorSeat = progression?.actorPos
      const villainSeat = progression?.villainPos
      const matchesNodeActor = progression?.preflop.readyForFlop && postflop &&
        actorSeat && villainSeat && req.actor === holdemActorRole(actorSeat, villainSeat)
      const numOpponents = meta?.numOpponents ?? (progression?.preflop.readyForFlop && progression.street !== 'preflop'
        ? Math.max(1, progression.currentActivePositions.length - 1)
        : undefined)
      const estimateRanges = activeTab === 'custom' ? !useCustomRanges : meta?.estimateRanges
      let ranges: Pick<CustomSolveDraft, 'oopRange' | 'ipRange'> = previousRequest ?? req
      if (progression && estimateRanges) {
        ranges = derivePostflopRangesFromPreflop(
          progression.preflop,
          meta?.actorPos ?? actorSeat ?? progression.currentActivePositions[0] ?? 'OOP',
          meta?.villainPos ?? progression.villainPos,
        )
      }
      const headsUp = (previousRequest?.numOpponents ?? numOpponents ?? 1) === 1
      const autoCompact = previousRequest ? previousRequest.precisionMode === 'exact'
        : headsUp && !progression?.isMultiwayPreflop && street !== 'preflop' &&
          postflopRangesFitCompact(street, { ...req, ...ranges, canRaise: postflop?.canRaise })
      const method: ReturnType<typeof postflopBrowserMethod> = street === 'preflop' ? { precisionMode: 'fast' }
        : postflopBrowserMethod(solverSettings[street].algorithm, autoCompact)
      const tooManyOpponents = method.precisionMode === 'exact' && !headsUp
      const cacheOnly = solverSettings[street].cache === 'only'
      if (tooManyOpponents || cacheOnly) {
        ++requestSeq
        cancelActiveCfr()
        spot = createClosedSpotState(spot, { ...spotMeta, board: req.board, street, heroRangeCount: 0, villainRangeCount: 0 })
        loadingSpot = false
        statusMessage = cacheOnly ? '当前设置仅查离线缓存，无法实时求解该节点。'
          : '所选 Compact 算法适用于双人底池 · 可在求解设置中改用单街 CFR+'
        void handle.update()
        return Promise.resolve()
      }
      if (progression && estimateRanges && progression.street !== 'preflop' && method.precisionMode !== 'exact' &&
        (activeTab === 'custom' || progression.isMultiwayPreflop)) {
        const actorRange = req.actor === 'IP' ? 'ipRange' : 'oopRange'
        // Later entries replace the wildcard weight for hands in the estimated range.
        ranges[actorRange] = RANGE_COVERAGE_PREFIX + ranges[actorRange]
      }
      const request: BrowserSolveRequest = { ...(previousRequest ?? {
        board: req.board,
        pot: req.pot,
        stack: req.stack,
        actor: req.actor,
        actorPos: meta?.actorPos ?? (matchesNodeActor ? actorSeat : undefined),
        villainPos: meta?.villainPos ?? (matchesNodeActor ? villainSeat : undefined),
        numOpponents,
        displayPotBb: meta?.displayPotBb,
        displayStackBb: meta?.displayStackBb,
        facingBetBb: req.facingBetBb,
        canRaise: matchesNodeActor && req.facingBetBb > 0 && req.facingBetBb === postflop.facingBetBb
          ? postflop.canRaise
          : undefined,
        oopRange: normalizeRangeTextForCfr(ranges.oopRange),
        ipRange: normalizeRangeTextForCfr(ranges.ipRange),
        betSizes: req.betSizes,
        iterations: req.iterations,
        locks: req.locks,
        customActions: meta?.customActions,
      }), precisionMode: method.precisionMode, compactAlgorithm: method.compactAlgorithm }
      const methodLabel = method.compactAlgorithm ? POSTFLOP_ALGORITHM_LABELS[method.compactAlgorithm]
        : street === 'preflop' ? PREFLOP_ALGORITHM_LABELS.fast : '单街 CFR+'
      return solveStudySpot(async (onProgress, signal) => {
        const projection = progression && estimateRanges && street !== 'preflop' && headsUp && !progression.isMultiwayPreflop
          ? await projectStudyPostflopRanges(progression, request,
            (prefix) => runBrowserCfrSolve(prefix, undefined, { signal }), signal)
          : undefined
        const conditioned = projection ? { ...request, ...projection.ranges } : request
        const res = await runBrowserCfrSolve(conditioned, onProgress, { signal })
        return {
          ...normalizeBrowserSolve(res, spotMeta), browserSolveRequest: conditioned,
          rangeConditioning: projection?.evidence ?? (previousRequest ? spot.rangeConditioning : undefined),
        }
      }, `${meta?.reason ?? '正在实时求解'} · ${methodLabel}`,
      meta?.cacheKeyToSave)
    }

    const deriveFacingBetFromSpot = (s: SpotSolutionModel): number => {
      const callAct = s.actions.find((a) => a.kind === 'call')
      if (!callAct) return 0
      if ((callAct.sizeBb ?? 0) > 0) return Number(callAct.sizeBb)
      const potVal = s.potBb || 14.5
      const stackVal = s.stackBb || Number(depth) || 30
      if (s.street === 'flop' || s.street === 'turn' || s.street === 'river') {
        const prog = simulateHandProgression({
          gametype: s.gametype,
          depth: s.depth,
          preflopActions: s.preflopActions,
          flopActions: s.flopActions,
          turnActions: s.turnActions,
          riverActions: s.riverActions,
          board: s.board,
          fallbackPotBb: potVal,
          fallbackStackBb: stackVal,
        })
        if (prog.facingBetBb > 0) return prog.facingBetBb
      }
      return Math.min(stackVal, Number((potVal * 0.33).toFixed(1)) || 2)
    }

    const getActivePlayersCount = () =>
      gameModes.find((m) => m.id === gametype)?.players ?? inferPlayersCountFromGametype(gametype)

    const isMultiwayPreflop = () => !board &&
      analyzePreflopActions(preflopActions, getActivePlayersCount(), Number(depth), gametype).activePositions.length >= 3

    const waitingNodeKey = () => JSON.stringify([gametype, depth, board, preflopActions, flopActions, turnActions, riverActions, historySpot])

    const isPreviousDecision = (candidate: SpotSolutionModel, street: SpotSolutionModel['street']) => {
      if (!candidate.actions.length || candidate.preflopActionPreview || candidate.street !== street ||
        candidate.gametype !== gametype || candidate.depth !== depth || candidate.board.toLowerCase() !== board.toLowerCase()) {
        return false
      }
      const lines = { preflopActions, flopActions, turnActions, riverActions }
      const streetActions = `${street}Actions` as const
      const previousLine = lines[streetActions].split('-').slice(0, -1).join('-')
      return candidate[streetActions] === previousLine &&
        Object.entries(lines).every(([key, line]) => key === streetActions || candidate[key as keyof typeof lines] === line)
    }

    const loadSpotSolution = async (): Promise<void> => {
      if (typeof window === 'undefined') return
      const activePlayers = getActivePlayersCount()
      const depthNum = Number(depth) || 100
      const boardCards = parseBoardCards(board)
      const street = boardStreet(boardCards.length)
      const { cache: cachePolicy } = solverSettings[street]
      const fullTree = fullTreeAlgorithm(solverSettings[street].algorithm)
      const preflopAlgorithm = solverSettings.preflop.algorithm
      const handProg = simulateHandProgression({
        gametype,
        depth: depthNum,
        playersCount: activePlayers,
        preflopActions,
        flopActions,
        turnActions,
        riverActions,
        board,
      })

      if (boardCards.length === 0) {
        preflopActions = handProg.preflop.normalized
        flopActions = ''
        turnActions = ''
        riverActions = ''
      } else {
        flopActions = handProg.flop.normalized
        turnActions = boardCards.length >= 4 && handProg.flop.reason !== 'fold' ? handProg.turn.normalized : ''
        riverActions = boardCards.length >= 5 && handProg.flop.reason !== 'fold' && handProg.turn.reason !== 'fold'
          ? handProg.river.normalized
          : ''
      }

      const multiwayPostflop = boardCards.length >= 3 && handProg.isMultiwayPreflop
      const callOrFoldOnly = handProg.preflop.readyForFlop && handProg.street !== 'preflop' &&
        handProg.facingBetBb > 0 && !handProg[handProg.street].canRaise
      const streetStatus = streetStatusFromProgression(boardCards.length, handProg)

      if (streetStatus.needsNextStreetCard) {
        const key = waitingNodeKey()
        if (isPreviousDecision(spot, streetStatus.street)) waitingStrategy = { key, spot }
        else if (waitingStrategy?.key !== key) waitingStrategy = undefined
      } else {
        waitingStrategy = undefined
      }

      if (streetStatus.closed) {
        ++requestSeq
        cancelActiveCfr()
        loadingSpot = false
        if (boardCards.length === 0) {
          spot = computePreflopFallbackSpot({
            gametype,
            depth,
            preflopActions,
            historySpot,
            playersCount: activePlayers,
            solve: false,
          })
          statusMessage =
            streetStatus.reason === 'fold'
              ? `本手已在翻牌前弃牌结束 (${streetStatus.actionsStr})`
              : `翻前行动已结束 (${streetStatus.actionsStr}) · 请发出翻牌继续分析。`
        } else {
          spot = createClosedSpotState(spot, {
            gametype,
            depth,
            potBb: handProg.preflop.readyForFlop ? handProg.currentPotBb : spot.potBb,
            stackBb: handProg.preflop.readyForFlop ? handProg.currentEffectiveStackBb : (depthNum || spot.stackBb || 100),
            potType: handProg.preflop.readyForFlop ? handProg.potType : spot.potType,
            street: streetStatus.street,
            board,
            preflopActions,
            flopActions,
            turnActions,
            riverActions,
            historySpot,
          })
          if (streetStatus.reason === 'fold') {
            const streetLabel = streetStatus.street === 'flop' ? '翻牌圈' : streetStatus.street === 'turn' ? '转牌圈' : '河牌圈'
            statusMessage = `本手已在${streetLabel}弃牌结束 (${streetStatus.actionsStr})`
          } else if (streetStatus.nextStreet === 'turn') {
            statusMessage =
              streetStatus.reason === 'check_check'
                ? handProg.flop.seats.length > 2
                  ? `翻牌圈全员过牌结束 (${streetStatus.actionsStr})，请发出转牌继续分析。`
                  : '翻牌圈双方过牌结束 (X-X)，请发出转牌继续分析。'
                : `翻牌圈跟注结束 (${streetStatus.actionsStr})，请发出转牌继续分析。`
          } else if (streetStatus.nextStreet === 'river') {
            statusMessage =
              streetStatus.reason === 'check_check'
                ? handProg.turn.seats.length > 2
                  ? `转牌圈全员过牌结束 (${streetStatus.actionsStr})，请发出河牌继续分析。`
                  : '转牌圈双方过牌结束 (X-X)，请发出河牌继续分析。'
                : `转牌圈跟注结束 (${streetStatus.actionsStr})，请发出河牌继续分析。`
          } else {
            statusMessage = `河牌圈行动已结束 (${streetStatus.actionsStr}) · 进入摊牌结算。`
          }
        }
        void handle.update()
        return
      }

      cancelActiveCfr()
      const seq = ++requestSeq
      const locksKey = !fullTree && customDraft.locks.length
        ? customDraft.locks.map((l) => `${l.hand}:${JSON.stringify(l.probs)}`).join('|')
        : ''
      const cacheKey = cachePolicy === 'prefer'
        ? `${gametype}|${depth}|${preflopActions}|${flopActions}|${turnActions}|${riverActions}|${historySpot}|${board}|${locksKey}|${solverSettings[street].algorithm}|${fullTree ? solverSettings.fullTreeDeck : ''}`
        : undefined
      const showUnavailable = (message: string) => {
        if (street !== 'preflop') {
          spot = createClosedSpotState(spot, { gametype, depth, board, street, preflopActions, flopActions, turnActions,
            riverActions, historySpot, actorPos: handProg.actorPos ?? spot.actorPos, villainPos: handProg.villainPos,
            potBb: handProg.currentPotBb, stackBb: handProg.actorStackBeforeBb, heroRangeCount: 0, villainRangeCount: 0 })
        }
        loadingSpot = false
        statusMessage = message
        void handle.update()
      }
      const solveFullTreeNode = (algorithm: NonNullable<typeof fullTree>) => {
        const preview = createClosedSpotState(spot, {
          gametype, depth, board, street, preflopActions, flopActions, turnActions, riverActions, historySpot,
          actorPos: handProg.actorPos ?? spot.actorPos, villainPos: handProg.villainPos,
          potBb: handProg.currentPotBb, stackBb: handProg.actorStackBeforeBb, heroRangeCount: 0, villainRangeCount: 0,
        })
        spot = preview
        const deck = solverSettings.fullTreeDeck
        return solveStudySpot((_, signal) => solveStudyFullTree(preview, algorithm, deck, signal),
          `正在实时求解 · ${FULL_TREE_LABELS[algorithm]}`, cacheKey,
          (error) => error instanceof Error ? error.message : String(error))
      }
      const solvePostflopNode = () => {
        const isCustom = activeTab === 'custom'
        const locked = customDraft.locks.length > 0
        const reason = locked ? '正在重新求解锁定策略…' : undefined
        if (!handProg.preflop.readyForFlop) {
          if (isCustom) return runCfrForSpot({ board }, { reason })
          const pot = spot.potBb || 14.5
          const stack = spot.stackBb || depthNum || 30
          return runCfrForSpot({
            board,
            pot: Math.max(1, Number((pot - handProg.facingBetBb).toFixed(2))),
            stack,
            actor: handProg.actorPos === handProg.currentActivePositions.at(-1) ? 'IP' : 'OOP',
            facingBetBb: handProg.facingBetBb,
          }, {
            displayPotBb: handProg.currentPotBb || pot,
            displayStackBb: handProg.actorStackBeforeBb || stack,
            reason,
          })
        }

        const actorPos = handProg.actorPos ?? handProg.currentActivePositions[0] ?? 'OOP'
        const villainPos = handProg.villainPos
        const numOpponents = Math.max(1, handProg.currentActivePositions.length - 1)
        const node = {
          board,
          pot: Math.max(0.5, Number((handProg.currentPotBb - handProg.facingBetBb).toFixed(2))),
          stack: handProg.actorStreetStartStackBb,
          actor: holdemActorRole(actorPos, villainPos),
          facingBetBb: handProg.facingBetBb,
        }
        if (isCustom) customDraft = { ...customDraft, ...node }
        return runCfrForSpot(node, {
          actorPos,
          villainPos,
          numOpponents,
          estimateRanges: true,
          displayPotBb: handProg.currentPotBb,
          displayStackBb: handProg.actorStackBeforeBb,
          potType: locked ? 'Nodelocked CFR' : handProg.potType,
          cacheKeyToSave: !locked && !isCustom ? cacheKey : undefined,
          reason,
        })
      }

      if (activeTab === 'custom' && boardCards.length > 0 && !fullTree) {
        await solvePostflopNode()
        return
      }

      const cached = cacheKey ? spotCache.get(cacheKey) : undefined
      if (cached) {
        spot = cached
        loadingSpot = false
        statusMessage = ''
        void handle.update()
        return
      }

      const draftAtLookup = customDraft
      const preflopParams = { gametype, depth, preflopActions, historySpot, playersCount: activePlayers }
      if (boardCards.length === 0) spot = computePreflopFallbackSpot({ ...preflopParams, solve: false })
      if (fullTree && cachePolicy === 'bypass') {
        await solveFullTreeNode(fullTree)
        return
      }
      if (street === 'preflop' && preflopAlgorithm === 'fast' && cachePolicy !== 'only') {
        if (!gametype.startsWith('Cash')) {
          showUnavailable('快速翻前 CFR+ 适用于 NLHE 现金局 · 请在求解设置中选择采样算法')
          return
        }
        await solveStudySpot(
          (onProgress, signal) => computePreflopFallbackSpot(
            { ...preflopParams, multiwayApproximation: true },
            (request) => runBrowserCfrSolve(request, onProgress, { signal }),
          ),
          `浏览器实时求解 · ${PREFLOP_ALGORITHM_LABELS.fast}`,
          cacheKey,
        )
        return
      }
      if (street !== 'preflop' && cachePolicy === 'bypass') {
        await solvePostflopNode()
        return
      }
      loadingSpot = true
      statusMessage = cachePolicy === 'bypass' ? '正在准备实时采样模型…' : '正在查询预计算 GTO 决策库…'
      void handle.update()

      try {
        const query = { gametype, depth, preflopActions, flopActions, turnActions, riverActions, board, historySpot }
        const q = new URLSearchParams({
          gametype,
          depth,
          preflop_actions: preflopActions,
          flop_actions: flopActions,
          turn_actions: turnActions,
          river_actions: riverActions,
          board,
          history_spot: String(historySpot),
        })
        if (fullTree) q.set('cache_policy', 'only')
        else if (cachePolicy !== 'prefer') q.set('cache_policy', cachePolicy)
        if (boardCards.length === 0 && (fullTree || customDraft.locks.length === 0)) {
          q.set('live_preflop', '1')
          if (preflopAlgorithm === 'mccfr' && cachePolicy !== 'only') q.set('preflop_algorithm', preflopAlgorithm)
        }
        const res = await fetch(`${routes.workbenchApi.spotSolution.href()}?${q.toString()}`, {
          signal: handle.signal,
        })
        if (seq !== requestSeq || handle.signal.aborted) return
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data = (await res.json()) as {
          found: boolean
          precomputed: boolean
          fallbackToClientSolver: boolean
          spot: GtoSpotPayload | null
          livePreflop?: LivePreflopPlan
        }
        if (seq !== requestSeq || handle.signal.aborted) return

        const librarySpot = data.found ? data.spot : null
        const precomputedUsable = librarySpot && (fullTree || customDraft.locks.length === 0) &&
          (!callOrFoldOnly || librarySpot.actions.every((action) => action.kind === 'fold' || action.kind === 'call')) &&
          (!multiwayPostflop || (librarySpot.actorPos === handProg.actorPos && hasCompletePostflopMatrix(librarySpot, board))) &&
          (boardCards.length === 0
            ? matchesSampledPreflopSpot(librarySpot, query, handProg.preflop)
            : true)

        if (precomputedUsable) {
          spot = normalizeSpotSolution(librarySpot)
          if (cacheKey) cacheSpot(cacheKey, spot)
          if (customDraft === draftAtLookup) {
            customDraft = {
              ...customDraft,
              board: spot.board || customDraft.board,
              pot: spot.potBb || 14.5,
              stack: spot.stackBb || 30,
              actor: holdemActorRole(spot.actorPos, spot.villainPos),
              facingBetBb: deriveFacingBetFromSpot(spot),
            }
          }
          statusMessage = ''
          loadingSpot = false
          void handle.update()
          return
        }

        if (cachePolicy === 'only') {
          showUnavailable('离线缓存未命中 · 当前设置为仅查离线缓存')
          return
        }
        if (fullTree) {
          await solveFullTreeNode(fullTree)
          return
        }

        if (boardCards.length === 0) {
          const plan = data.livePreflop
          if (plan && customDraft.locks.length === 0) {
            const preview = spot
            await solveStudySpot(async (onProgress, signal) => {
              const outcome = await runLivePreflopSolve(plan, onProgress, signal, (progress) => {
                if (signal.aborted || handle.signal.aborted) return
                statusMessage = formatLivePreflopProgress(progress, plan.algorithm)
                void handle.update()
              })
              if (outcome.kind === 'ready') return livePreflopSpot(preview, outcome.result)
              throw new Error('当前浏览器无法启动 WASM 实时采样')
            }, `${plan.algorithm === 'sample' && cachePolicy === 'prefer' ? '离线 GTO 未命中 · ' : ''}正在采样翻前策略 · ${PREFLOP_ALGORITHM_LABELS[plan.algorithm]}`, cacheKey,
            () => 'WASM 实时采样失败 · 可切换节点重试', true)
            return
          }
          loadingSpot = false
          statusMessage = '当前翻前行动路径无法生成采样模型 · 仅预览行动'
          void handle.update()
          return
        }

        await solvePostflopNode()
      } catch (err) {
        if (seq !== requestSeq || handle.signal.aborted) return
        if (fullTree && cachePolicy !== 'only') {
          await solveFullTreeNode(fullTree)
          return
        }
        if (street !== 'preflop' && cachePolicy !== 'only') {
          await solvePostflopNode()
          return
        }
        showUnavailable(`加载决策点失败：${err instanceof Error ? err.message : String(err)}`)
      }
    }

    const currentReportsKey = () => `${gametype}|${depth}|${preflopActions}`

    const loadAggregatedReports = async () => {
      if (typeof window === 'undefined') return
      const seq = ++reportsSeq
      lastReportsKey = currentReportsKey()
      reportsLoading = true
      void handle.update()
      try {
        const q = new URLSearchParams({
          gametype,
          depth,
          suitClass: reportSuitClass,
          pairClass: reportPairClass,
          connClass: reportConnClass,
          subset: reportSubset,
          highCard: reportHighCard,
          sortBy: reportSortBy,
          sortDir: reportSortDir,
          limit: '85',
          offset: '0',
        })
        if (preflopActions && preflopActions.includes('C')) {
          q.set('preflop_actions', preflopActions)
        }
        let res = await fetch(`${routes.workbenchApi.aggregatedReports.href()}?${q.toString()}`, {
          signal: handle.signal,
        })
        if (seq !== reportsSeq || handle.signal.aborted) return
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        let data = (await res.json()) as { rows: GtoFlopReportRow[]; total: number }
        if (seq !== reportsSeq || handle.signal.aborted) return
        // Retry within the SAME gametype at its nominal solved depth if preflop line/depth missed — never swap to another gametype
        const modeDefaultDepth = String(gameModes.find((m) => m.id === gametype)?.stackBb ?? depth)
        if ((data.total ?? 0) === 0 && (q.has('preflop_actions') || depth !== modeDefaultDepth)) {
          q.delete('preflop_actions')
          q.set('depth', modeDefaultDepth)
          res = await fetch(`${routes.workbenchApi.aggregatedReports.href()}?${q.toString()}`, {
            signal: handle.signal,
          })
          if (seq !== reportsSeq || handle.signal.aborted) return
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          data = (await res.json()) as { rows: GtoFlopReportRow[]; total: number }
          if (seq !== reportsSeq || handle.signal.aborted) return
        }
        reportsRows = data.rows ?? []
      } catch {
        if (seq !== reportsSeq || handle.signal.aborted) return
        reportsRows = []
      } finally {
        if (seq === reportsSeq && !handle.signal.aborted) {
          reportsLoading = false
          void handle.update()
        }
      }
    }

    const loadPloSpot = async (mode: 'plo4' | 'plo5', presetId: string, locks?: NodelockEntry[]) => {
      ploAbortController?.abort()
      const controller = new AbortController()
      ploAbortController = controller
      const { signal } = controller
      ploPreflopSampling = false
      ploSolving = false
      const isCustom = presetId === 'custom-river'
      const preset: Omit<PloSolvedSpotPreset, 'id' | 'label'> = isCustom
        ? {
            street: 'river',
            board: ploCustomBoard,
            preflopActions: 'F-F-F-R2.5-F-C',
            flopActions: 'X-X',
            turnActions: 'X-X',
            riverActions: '',
            historySpot: 0,
          }
        : PLO_SOLVED_SPOT_PRESETS.find((p) => p.id === presetId) ?? PLO_SOLVED_SPOT_PRESETS[0]!
      const ploGametype = mode === 'plo5' ? 'PLO5Cash6m500zSimpleAI' : 'PLO4Cash6m500zSimpleAI'
      const meta = { ...preset, gametype: ploGametype, depth: '100' }
      const { cache: cachePolicy } = solverSettings[preset.street]
      const fullTree = fullTreeAlgorithm(solverSettings[preset.street].algorithm)
      const preflopAlgorithm = solverSettings.preflop.algorithm
      const algorithm = preflopAlgorithm === 'mccfr' && cachePolicy !== 'only' ? 'mccfr' : 'sample'
      if (locks === undefined) ploLocks = []
      ploSpot = undefined
      ploLoading = true
      ploStatus = isCustom || locks ? '正在浏览器中求解河牌…' : '正在加载预计算节点…'
      void handle.update()
      try {
        if (preset.street === 'preflop' && preflopAlgorithm === 'fast' && cachePolicy !== 'only') {
          ploStatus = '快速翻前 CFR+ 适用于 NLHE 现金局 · 请在求解设置中选择采样算法'
          return
        }
        if ((!isCustom || fullTree) && (locks === undefined || fullTree) &&
          (cachePolicy !== 'bypass' || (preset.street === 'preflop' && !fullTree))) {
          const q = new URLSearchParams({
            gametype: ploGametype,
            depth: meta.depth,
            preflop_actions: preset.preflopActions,
            flop_actions: preset.flopActions,
            turn_actions: preset.turnActions,
            river_actions: preset.riverActions,
            board: preset.board,
            history_spot: String(preset.historySpot),
          })
          if (fullTree) q.set('cache_policy', 'only')
          else if (cachePolicy !== 'prefer') q.set('cache_policy', cachePolicy)
          if (preset.street === 'preflop') {
            q.set('live_preflop', '1')
            if (!fullTree && algorithm === 'mccfr') q.set('preflop_algorithm', algorithm)
          }
          const res = await fetch(`${routes.workbenchApi.spotSolution.href()}?${q.toString()}`, { signal })
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          const data = (await res.json()) as { found: boolean; spot: GtoSpotPayload | null; livePreflop?: LivePreflopPlan }
          if (signal.aborted) return
          if (data.found && data.spot && (preset.street !== 'preflop' || data.spot.solverSource === 'sampled_mccfr')) {
            ploSpot = normalizeSpotSolution(data.spot)
            ploStatus = ''
            return
          }
          if (preset.street === 'preflop' && data.livePreflop) {
            ploPreflopSampling = true
            ploStatus = `${algorithm === 'sample' && cachePolicy === 'prefer' ? '离线 GTO 未命中 · ' : ''}正在采样翻前策略 · ${PREFLOP_ALGORITHM_LABELS[algorithm]}`
            void handle.update()
            const outcome = await runLivePreflopSolve(data.livePreflop, () => {}, signal, (progress) => {
              if (signal.aborted) return
              ploStatus = formatLivePreflopProgress(progress, algorithm)
              void handle.update()
            })
            if (signal.aborted) return
            if (outcome.kind !== 'ready') throw new Error('当前浏览器无法启动 WASM 实时采样')
            const preview = computePreflopFallbackSpot({ ...meta, solve: false })
            ploSpot = livePreflopSpot(preview, outcome.result)
            ploStatus = ''
            return
          }
        }
        if (fullTree && cachePolicy !== 'only') {
          ploSolving = true
          ploStatus = `正在实时求解 · ${FULL_TREE_LABELS[fullTree]}`
          void handle.update()
          const preview = createClosedSpotState(DEFAULT_OFFLINE_SPOT, { ...meta, heroRangeCount: 0, villainRangeCount: 0 })
          const result = await solveStudyFullTree(preview, fullTree, solverSettings.fullTreeDeck, signal)
          if (signal.aborted) return
          ploSpot = result
          ploStatus = ''
          return
        }
        if (cachePolicy === 'only' || preset.street === 'preflop') {
          ploStatus = cachePolicy === 'only' ? '离线缓存未命中 · 当前设置为仅查离线缓存' : '当前翻前节点无法生成采样模型。'
          return
        }
        const progression = simulateHandProgression(meta)
        const positions = progression.currentActivePositions
        const method = postflopBrowserMethod(solverSettings[preset.street].algorithm, preset.street === 'river')
        const numOpponents = Math.max(1, positions.length - 1)
        if (method.precisionMode === 'exact' && numOpponents !== 1) {
          ploStatus = '所选 Compact 算法适用于双人底池 · 可在求解设置中改用单街 CFR+'
          return
        }
        const range = 'AAxx KKxx Broadway Rundown SuitedAx'
        const facingBetBb = progression.facingBetBb
        const request: BrowserSolveRequest = {
          variant: mode,
          ...method,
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
        ploStatus = `正在实时求解 · ${method.compactAlgorithm ? POSTFLOP_ALGORITHM_LABELS[method.compactAlgorithm] : '单街 CFR+'}`
        ploSolving = true
        void handle.update()
        const result = await runBrowserCfrSolve(request, undefined, { signal })
        if (signal.aborted) return
        ploSpot = { ...normalizeBrowserSolve(result, meta), browserSolveRequest: request }
        ploLocks = locks ?? []
        ploStatus = ''
      } catch (err) {
        if (signal.aborted || isCfrAbortError(err)) return
        ploStatus = `加载或求解失败：${err instanceof Error ? err.message : String(err)}`
      } finally {
        if (!signal.aborted) {
          ploAbortController = undefined
          ploLoading = false
          ploPreflopSampling = false
          ploSolving = false
          void handle.update()
        }
      }
    }

    const loadGameModesAndSaved = async () => {
      if (typeof window === 'undefined') return
      try {
        const [gmRes, spRes] = await Promise.all([
          fetch(routes.workbenchApi.gameModes.href(), { signal: handle.signal }),
          fetch(routes.workbenchApi.savedSpotsList.href(), { signal: handle.signal }),
        ])
        if (gmRes.ok) {
          const gmJson = (await gmRes.json()) as { results?: GameModeItem[] }
          if (Array.isArray(gmJson.results) && gmJson.results.length > 0) {
            gameModes = gmJson.results
          }
        }
        if (spRes.ok) {
          const spJson = (await spRes.json()) as { results?: SavedSpotItem[] }
          if (Array.isArray(spJson.results)) savedSpots = spJson.results
        }
      } catch {}
      void handle.update()
    }

    handle.queueTask(() => {
      if (handle.signal.aborted || initializedBrowser) return
      initializedBrowser = true
      try {
        const raw = window.localStorage.getItem(STUDY_SOLVER_SETTINGS_KEY)
        if (raw) solverSettings = parseStudySolverSettings(JSON.parse(raw))
      } catch {}
      applyAppearanceFromStorage()

      const parsed = parseStudySearchParams(window.location.search, handle.props.subpage)
      activeTab = parsed.tab
      customMatrixView = parsed.matrixView
      activeDataTab = parsed.dataTab
      variant = parsed.variant
      gametype = parsed.gametype
      depth = parsed.depth
      board = parsed.board
      preflopActions = parsed.preflopActions
      flopActions = parsed.flopActions
      turnActions = parsed.turnActions
      riverActions = parsed.riverActions
      historySpot = parsed.historySpot

      const initPlayersCount = getActivePlayersCount()
      const initStreetStatus = getCurrentStreetStatus({
        board,
        preflopActions,
        flopActions,
        turnActions,
        riverActions,
        playersCount: initPlayersCount,
        depth,
        gametype,
      })
      if (parseBoardCards(board).length === 0) {
        spot = computePreflopFallbackSpot({
          gametype,
          depth,
          preflopActions,
          historySpot,
          playersCount: initPlayersCount,
          solve: false,
        })
      } else {
        const initProg = simulateHandProgression({
          gametype,
          depth,
          playersCount: initPlayersCount,
          preflopActions,
          flopActions,
          turnActions,
          riverActions,
          board,
        })
        spot = {
          ...spot,
          gametype,
          depth,
          actorPos: initProg.actorPos ?? spot.actorPos,
          villainPos: initProg.villainPos || spot.villainPos,
          potType: initProg.preflop.readyForFlop ? initProg.potType : spot.potType,
          potBb: initProg.preflop.readyForFlop ? initProg.currentPotBb : spot.potBb,
          stackBb: initProg.preflop.readyForFlop
            ? initProg.currentEffectiveStackBb
            : (Number(depth) || spot.stackBb || 100),
          street: initStreetStatus.street,
          board,
          preflopActions,
          flopActions,
          turnActions,
          riverActions,
          historySpot,
        }
      }

      const rawSearchQ = new URLSearchParams(window.location.search)
      if (
        (rawSearchQ.get('flop_actions') ?? '') !== flopActions ||
        (rawSearchQ.get('turn_actions') ?? '') !== turnActions ||
        (rawSearchQ.get('river_actions') ?? '') !== riverActions ||
        (rawSearchQ.has('history_spot') && Number(rawSearchQ.get('history_spot')) !== historySpot)
      ) {
        syncBrowserUrl(activeTab)
      }

      customDraft = {
        ...customDraft,
        board: board || 'Ts7h3s',
        stack: Number(depth) || 30,
      }

      const sub = handle.props.subpage ?? ''
      if (sub !== 'plo') {
        void loadGameModesAndSaved()
        if (activeDataTab === 'reports' && lastReportsKey !== currentReportsKey()) {
          void loadAggregatedReports()
        }
        void loadSpotSolution()
      } else {
        void loadPloSpot(variant === 'plo5' ? 'plo5' : 'plo4', ploPresetId)
      }

      const onVariant = (e: Event) => {
        const detail = (e as CustomEvent<{ variant?: GameVariant }>).detail
        if (!detail?.variant) return
        variant = detail.variant
        if (variant === 'plo4' || variant === 'plo5') {
          ++requestSeq
          cancelActiveCfr()
          loadingSpot = false
          activeTab = 'plo'
          gametype = variant === 'plo5' ? 'PLO5Cash6m500zSimpleAI' : 'PLO4Cash6m500zSimpleAI'
          depth = '100'
          customDraft = { ...customDraft, locks: [] }
          void loadPloSpot(variant, ploPresetId)
        } else if (activeTab === 'plo' || (handle.props.subpage ?? '') === 'plo') {
          ploAbortController?.abort()
          activeTab = 'strategy'
          gametype = 'Cash6mGeneral_6mNL25R25'
          depth = '30'
          board = DEFAULT_OFFLINE_SPOT.board
          preflopActions = getDefaultPreflopLineForMode(gametype)
          flopActions = ''
          turnActions = ''
          riverActions = ''
          historySpot = 0
          spot = DEFAULT_OFFLINE_SPOT
          customDraft = {
            ...customDraft,
            board: DEFAULT_OFFLINE_SPOT.board,
            pot: DEFAULT_OFFLINE_SPOT.potBb,
            stack: DEFAULT_OFFLINE_SPOT.stackBb,
            actor: 'OOP',
            facingBetBb: 0,
            locks: [],
          }
          if (window.location.pathname === '/solutions/plo') {
            window.history.replaceState(null, '', '/solutions?strategy_view=strategy')
          }
          syncBrowserUrl('strategy')
          void loadGameModesAndSaved()
          void loadSpotSolution()
        }
        void handle.update()
      }

      const onStorage = (e: StorageEvent) => {
        if (e.key === appearanceKey) {
          applyAppearanceFromStorage()
          void handle.update()
        }
      }

      window.addEventListener('rwb:variant', onVariant, { signal: handle.signal })
      window.addEventListener('storage', onStorage, { signal: handle.signal })
    })

    const currentSection = (): StudyTab => {
      const sub = handle.props.subpage ?? ''
      if (sub === 'plo') {
        if (initializedBrowser && variant === 'nlholdem') return activeTab
        return 'plo'
      }
      return initializedBrowser ? activeTab : (handle.props.initialTabs?.tab ?? 'strategy')
    }

    const selectMatrixDisplay = (display: typeof matrixMetric | 'ranges') => {
      const view = display === 'ranges' ? 'ranges' : 'strategy'
      if (display !== 'ranges') matrixMetric = display
      const previousView = activeTab === 'custom' ? customMatrixView : activeTab
      if (view !== previousView) {
        if (activeTab === 'custom') customMatrixView = view
        else activeTab = view
        syncBrowserUrl(activeTab)
      }
      void handle.update()
    }

    const selectDataTab = (tab: StudyDataTab) => {
      if (tab === activeDataTab) return
      activeDataTab = tab
      syncBrowserUrl(activeTab)
      void handle.update()
    }

    const handleDataTabKeydown = (event: KeyboardEvent) => {
      const tabs = STUDY_DATA_TABS
      const index = tabs.findIndex(([tab]) => tab === activeDataTab)
      const last = tabs.length - 1
      let next: number
      switch (event.key) {
        case 'ArrowLeft':
          next = index === 0 ? last : index - 1
          break
        case 'ArrowRight':
          next = index === last ? 0 : index + 1
          break
        case 'Home':
          next = 0
          break
        case 'End':
          next = last
          break
        default:
          return
      }
      event.preventDefault()
      const [tab] = tabs[next]!
      selectDataTab(tab)
      document.getElementById(`study-tab-${tab}`)?.focus()
    }

    const selectGameMode = (mode: GameModeItem) => {
      gametype = mode.id
      depth = String(mode.stackBb)
      preflopActions = board ? getDefaultPreflopLineForMode(mode.id) : ''
      flopActions = ''
      turnActions = ''
      riverActions = ''
      historySpot = 0
      customDraft = { ...customDraft, locks: [], stack: mode.stackBb }
      if (mode.variant === 'plo4' || mode.variant === 'plo5') {
        variant = mode.variant
      } else {
        variant = 'nlholdem'
      }
      if (!gmfPinned) closeTopLayerDialog(gmfDialog)
      syncBrowserUrl(activeTab)
      void loadSpotSolution()
    }

    const openBoardPicker = (slotOverride?: number) => {
      const currentBoardStr = currentSection() === 'plo'
        ? (ploSpot?.street === 'river' ? ploSpot.board : ploCustomBoard)
        : initializedBrowser ? board : spot.board
      boardDraft = parseBoardCards(currentBoardStr).map((c) => c.code)
      boardSlot =
        typeof slotOverride === 'number'
          ? Math.min(Math.max(0, slotOverride), Math.min(boardDraft.length, 4))
          : Math.min(boardDraft.length, 4)
      boardOpen = true
      boardDialog?.showModal()
      void handle.update()
    }

    const applyBoardDraft = () => {
      if (currentSection() === 'plo') {
        if (boardDraft.length !== 5) return
        ploCustomBoard = formatBoardCompact(boardDraft)
        ploPresetId = 'custom-river'
        closeTopLayerDialog(boardDialog)
        void loadPloSpot(variant === 'plo5' ? 'plo5' : 'plo4', ploPresetId)
        return
      }
      const prevBoard = board
      const prevCards = parseBoardCards(prevBoard)
      const prevFlop = formatBoardCompact(prevCards.slice(0, 3).map((c) => c.code))
      const nextBoard = formatBoardCompact(boardDraft)
      const nextCards = parseBoardCards(nextBoard)
      const nextFlop = formatBoardCompact(nextCards.slice(0, 3).map((c) => c.code))
      const activePlayers = getActivePlayersCount()
      const depthNum = Number(depth) || 100

      board = nextBoard
      if (nextCards.length >= 3) {
        const pfCheck = analyzePreflopActions(preflopActions, activePlayers, depthNum, gametype)
        if (!pfCheck.readyForFlop) {
          preflopActions = getDefaultPreflopLineForMode(gametype)
        }
      }
      const baseProg = simulateHandProgression({
        gametype,
        depth: depthNum,
        playersCount: activePlayers,
        preflopActions,
        board: nextCards.length >= 3 ? nextBoard : '',
      })
      const flopSeats = baseProg.flopStartSeats

      if (nextCards.length === 0) {
        preflopActions = ''
        flopActions = ''
        turnActions = ''
        riverActions = ''
        historySpot = 0
      } else if (nextCards.length === 3) {
        if (prevCards.length !== 3 || prevFlop !== nextFlop) {
          flopActions = ''
          historySpot = 0
        } else {
          const flAn = analyzeStreetActions(flopActions, flopSeats)
          flopActions = flAn.normalized
          historySpot = flopActions ? flAn.tokens.length : 0
        }
        turnActions = ''
        riverActions = ''
      } else if (nextCards.length === 4) {
        if (prevFlop !== nextFlop) {
          flopActions = ensureClosedNonFoldStreet('', flopSeats, 'B33')
          turnActions = ''
        } else {
          flopActions = ensureClosedNonFoldStreet(flopActions, flopSeats, 'B33')
          const afterFlopProg = simulateHandProgression({
            gametype,
            depth: depthNum,
            playersCount: activePlayers,
            preflopActions,
            flopActions,
            board: nextBoard,
          })
          if (prevCards.length !== 4 || prevBoard !== nextBoard) {
            turnActions = ''
          } else {
            turnActions = analyzeStreetActions(turnActions, afterFlopProg.flop.activePositions).normalized
          }
        }
        riverActions = ''
        const turnProg = simulateHandProgression({
          gametype,
          depth: depthNum,
          playersCount: activePlayers,
          preflopActions,
          flopActions,
          turnActions,
          board: nextBoard,
        })
        historySpot = turnProg.flop.tokens.length + (turnActions ? turnProg.turn.tokens.length : 0)
      } else if (nextCards.length === 5) {
        if (prevFlop !== nextFlop) {
          flopActions = ensureClosedNonFoldStreet('', flopSeats, 'B33')
          const afterFlopProg = simulateHandProgression({
            gametype,
            depth: depthNum,
            playersCount: activePlayers,
            preflopActions,
            flopActions,
            board: nextBoard,
          })
          turnActions = ensureClosedNonFoldStreet('', afterFlopProg.flop.activePositions, 'B75')
          riverActions = ''
        } else {
          flopActions = ensureClosedNonFoldStreet(flopActions, flopSeats, 'B33')
          const afterFlopProg = simulateHandProgression({
            gametype,
            depth: depthNum,
            playersCount: activePlayers,
            preflopActions,
            flopActions,
            board: nextBoard,
          })
          const turnSeats = afterFlopProg.flop.activePositions
          const prevTurnCard = prevCards[3]?.code ?? ''
          const nextTurnCard = nextCards[3]?.code ?? ''
          if (prevTurnCard !== nextTurnCard) {
            turnActions = ensureClosedNonFoldStreet('', turnSeats, 'B75')
          } else {
            turnActions = ensureClosedNonFoldStreet(turnActions, turnSeats, 'B75')
          }
          const afterTurnProg = simulateHandProgression({
            gametype,
            depth: depthNum,
            playersCount: activePlayers,
            preflopActions,
            flopActions,
            turnActions,
            board: nextBoard,
          })
          if (prevCards.length !== 5 || prevBoard !== nextBoard) {
            riverActions = ''
          } else {
            riverActions = analyzeStreetActions(riverActions, afterTurnProg.turn.activePositions).normalized
          }
        }
        const riverProg = simulateHandProgression({
          gametype,
          depth: depthNum,
          playersCount: activePlayers,
          preflopActions,
          flopActions,
          turnActions,
          riverActions,
          board: nextBoard,
        })
        historySpot =
          riverProg.flop.tokens.length +
          riverProg.turn.tokens.length +
          (riverActions ? riverProg.river.tokens.length : 0)
      }
      customDraft = { ...customDraft, board: nextBoard || 'Ts7h3s', actor: 'OOP', facingBetBb: 0, locks: [] }
      closeTopLayerDialog(boardDialog)
      syncBrowserUrl(activeTab)
      void loadSpotSolution()
    }

    const dealRandomFlop = (explicitFlop?: string) => {
      const nextBoard = explicitFlop && parseBoardCards(explicitFlop).length === 3 ? explicitFlop : pickRandomFlopBoard()
      const activePlayers = getActivePlayersCount()
      const depthNum = Number(depth) || 100
      const pf = analyzePreflopActions(preflopActions, activePlayers, depthNum, gametype)
      preflopActions = pf.readyForFlop ? pf.normalized : (pf.normalized || getDefaultPreflopLineForMode(gametype))
      board = nextBoard
      flopActions = ''
      turnActions = ''
      riverActions = ''
      historySpot = 0
      const prog = simulateHandProgression({
        gametype,
        depth: depthNum,
        playersCount: activePlayers,
        preflopActions,
        board: nextBoard,
      })
      customDraft = {
        ...customDraft,
        board: nextBoard,
        pot: prog.currentPotBb || customDraft.pot,
        stack: prog.currentEffectiveStackBb || customDraft.stack,
        actor: 'OOP',
        facingBetBb: 0,
        locks: [],
      }
      spot = {
        ...spot,
        gametype,
        depth,
        actorPos: prog.actorPos ?? spot.actorPos,
        villainPos: prog.villainPos || spot.villainPos,
        potType: prog.potType,
        potBb: prog.currentPotBb,
        stackBb: prog.currentEffectiveStackBb,
        street: 'flop',
        board: nextBoard,
        preflopActions,
        flopActions: '',
        turnActions: '',
        riverActions: '',
        historySpot: 0,
      }
      syncBrowserUrl(activeTab)
      void loadSpotSolution()
    }

    const dealNextStreetCard = (explicitCard?: string) => {
      const currentCards = parseBoardCards(initializedBrowser ? board : spot.board).map((c) => c.code)
      if (currentCards.length === 0) {
        dealRandomFlop()
        return
      }
      if (currentCards.length !== 3 && currentCards.length !== 4) return
      const currentBoardStr = formatBoardCompact(currentCards)
      const nextCard =
        explicitCard && !currentCards.includes(explicitCard)
          ? explicitCard
          : pickRandomNextBoardCard(currentBoardStr)
      if (!nextCard) return

      const activePlayers = getActivePlayersCount()
      const depthNum = Number(depth) || 100
      const nextCards = [...currentCards, nextCard]
      const nextBoard = formatBoardCompact(nextCards)
      const beforeProg = simulateHandProgression({
        gametype,
        depth: depthNum,
        playersCount: activePlayers,
        preflopActions,
        flopActions,
        turnActions,
        board: currentBoardStr,
      })
      if (currentCards.length === 3) {
        flopActions = ensureClosedNonFoldStreet(flopActions, beforeProg.flopStartSeats)
        turnActions = ''
        riverActions = ''
        historySpot = analyzeStreetActions(flopActions, beforeProg.flopStartSeats).tokens.length
      } else {
        flopActions = ensureClosedNonFoldStreet(flopActions, beforeProg.flopStartSeats, 'B33')
        const midProg = simulateHandProgression({
          gametype,
          depth: depthNum,
          playersCount: activePlayers,
          preflopActions,
          flopActions,
          board: nextBoard,
        })
        turnActions = ensureClosedNonFoldStreet(turnActions, midProg.flop.activePositions)
        riverActions = ''
        historySpot =
          midProg.flop.tokens.length +
          analyzeStreetActions(turnActions, midProg.flop.activePositions).tokens.length
      }
      board = nextBoard
      const nextProg = simulateHandProgression({
        gametype,
        depth: depthNum,
        playersCount: activePlayers,
        preflopActions,
        flopActions,
        turnActions,
        riverActions,
        board: nextBoard,
      })
      customDraft = {
        ...customDraft,
        board: nextBoard,
        pot: nextProg.currentPotBb || customDraft.pot,
        stack: nextProg.currentEffectiveStackBb || customDraft.stack,
        actor: 'OOP',
        facingBetBb: 0,
        locks: [],
      }
      spot = {
        ...spot,
        gametype,
        depth,
        actorPos: nextProg.actorPos ?? spot.actorPos,
        villainPos: nextProg.villainPos || spot.villainPos,
        potType: nextProg.potType,
        potBb: nextProg.currentPotBb,
        stackBb: nextProg.currentEffectiveStackBb,
        street: nextCards.length === 4 ? 'turn' : 'river',
        board: nextBoard,
        preflopActions,
        flopActions,
        turnActions,
        riverActions,
        historySpot,
      }
      syncBrowserUrl(activeTab)
      void loadSpotSolution()
    }

    const rewindLastStreetAction = () => {
      const currentBoardStr = initializedBrowser ? board : spot.board
      const activePlayers = getActivePlayersCount()
      const status = getCurrentStreetStatus({
        board: currentBoardStr,
        preflopActions,
        flopActions,
        turnActions,
        riverActions,
        playersCount: activePlayers,
        depth,
        gametype,
      })
      const progBeforeRewind = simulateHandProgression({
        gametype,
        depth,
        playersCount: activePlayers,
        preflopActions,
        flopActions,
        turnActions,
        riverActions,
        board: currentBoardStr,
      })
      const popped = status.analysis.tokens.slice(0, -1).join('-')
      const poppedCount = Math.max(0, status.analysis.tokens.length - 1)
      let nextHist = poppedCount
      const parsedCards = parseBoardCards(currentBoardStr).map((c) => c.code)
      if (status.street === 'preflop') {
        preflopActions = popped
        flopActions = ''
        turnActions = ''
        riverActions = ''
        board = ''
      } else if (status.street === 'flop') {
        flopActions = popped
        turnActions = ''
        riverActions = ''
        if (parsedCards.length > 3) {
          board = formatBoardCompact(parsedCards.slice(0, 3))
        }
      } else if (status.street === 'turn') {
        turnActions = popped
        riverActions = ''
        if (parsedCards.length > 4) {
          board = formatBoardCompact(parsedCards.slice(0, 4))
        }
        nextHist = progBeforeRewind.flop.tokens.length + poppedCount
      } else if (status.street === 'river') {
        riverActions = popped
        nextHist = progBeforeRewind.flop.tokens.length + progBeforeRewind.turn.tokens.length + poppedCount
      }
      historySpot = nextHist
      customDraft = { ...customDraft, locks: [] }
      syncBrowserUrl(activeTab)
      void loadSpotSolution()
    }

    const getLockPercentages = (activeSpot: SpotSolutionModel, hand: string, locks: NodelockEntry[]) => {
      const cell = activeSpot.ploBuckets?.[hand] ?? activeSpot.matrix[hand]
      const probs = locks.find((lock) => lock.hand === hand)?.probs ?? cell?.probs
      return Object.fromEntries(activeSpot.actions.map((action) => [action.code, Math.round((probs?.[action.code] ?? 0) * 100)]))
    }

    const openPloNodelockEditor = (hand: string) => {
      if (!ploSpot) return
      lockEditHand = hand
      lockEditProbs = getLockPercentages(ploSpot, hand, ploLocks)
      nodelockOpen = true
      nodelockDialog?.showModal()
      void handle.update()
    }

    const runHoldemLockSolve = (locks: NodelockEntry[], reason: string) => {
      const meta = { reason, customActions: spot.actions, actorPos: spot.actorPos, villainPos: spot.villainPos, potType: spot.potType }
      const previousRequest = getBrowserNodelockRequest(spot, locks)
      if (previousRequest) return runCfrForSpot(undefined, meta, previousRequest)
      if (activeTab === 'custom') return runCfrForSpot({ locks, board: spot.board }, meta)

      const facingBetBb = deriveFacingBetFromSpot(spot)
      const actor = holdemActorRole(spot.actorPos, spot.villainPos)
      const combos = spot.combos.filter((combo) => combo.weight > 0)
      const handsWithCombos = new Set(combos.map((combo) => combo.hand))
      // Some packed nodes only include combo details for a subset of their matrix.
      const range = [
        ...combos.map((combo) => `${combo.combo}:${Math.min(1, combo.weight)}`),
        ...Object.values(spot.matrix)
          .filter((cell) => cell.combos > 0 && !handsWithCombos.has(cell.hand))
          .map((cell) => `${cell.hand}:${Math.min(1, cell.reach || 1)}`),
      ].join(',')
      return runCfrForSpot({
        locks,
        board: spot.board,
        pot: Math.max(0.5, spot.potBb - facingBetBb),
        stack: spot.stackBb || Number(depth) || customDraft.stack,
        facingBetBb,
        actor,
        ...(range ? { [actor === 'OOP' ? 'oopRange' : 'ipRange']: range } : {}),
      }, {
        ...meta,
        displayPotBb: spot.potBb,
      })
    }

    const applyNodelock = async (hand: string, percentages: Record<string, number>) => {
      const isPlo = currentSection() === 'plo'
      const activeSpot = isPlo ? ploSpot : spot
      if (!activeSpot || fullTreeAlgorithm(solverSettings[activeSpot.street].algorithm)) return
      if (!isPlo && (spot.preflopActionPreview || spot.sampleEvidence || spot.livePreflopEvidence)) return
      const { actions } = activeSpot
      if (!actions.length) return
      const sum = actions.reduce((total, action) => total + Math.max(0, percentages[action.code] ?? 0), 0)
      const norm: Record<string, number> = {}
      for (const action of actions) {
        const value = Math.max(0, percentages[action.code] ?? 0)
        norm[action.code] = sum > 0 ? Number((value / sum).toFixed(4)) : 1 / actions.length
      }
      const nextLocks: NodelockEntry[] = [
        ...(isPlo ? ploLocks : customDraft.locks).filter((lock) => lock.hand !== hand),
        { hand, probs: norm },
      ]
      if (isPlo) {
        closeTopLayerDialog(nodelockDialog)
        await loadPloSpot(variant === 'plo5' ? 'plo5' : 'plo4', ploPresetId, nextLocks)
      } else {
        inlineLockDraft = undefined
        customDraft = { ...customDraft, locks: nextLocks }
        await runHoldemLockSolve(nextLocks, `已锁定 ${hand} 策略并触发浏览器 Web Worker CFR 重新平衡…`)
      }
    }

    const removeNodelock = async (hand: string) => {
      if (currentSection() === 'plo') {
        await loadPloSpot(variant === 'plo5' ? 'plo5' : 'plo4', ploPresetId, ploLocks.filter((l) => l.hand !== hand))
        return
      }
      const nextLocks = customDraft.locks.filter((l) => l.hand !== hand)
      customDraft = { ...customDraft, locks: nextLocks }
      if (nextLocks.length === 0 && activeTab !== 'custom') {
        await loadSpotSolution()
      } else {
        inlineLockDraft = undefined
        await runHoldemLockSolve(nextLocks, `已移除 ${hand} 节点锁并重算平衡…`)
      }
    }

    const openRangeExport = () => {
      if (spot.preflopActionPreview || (isMultiwayPreflop() && !spot.sampleEvidence && !spot.livePreflopEvidence &&
        !spot.fullTreeEvidence && spot.solverBackend !== 'wasm_fast_cfr')) return
      const spacedBoard = parseBoardCards(spot.board)
        .map((c) => c.code)
        .join(' ')
      const out = classicRangeExport(spot.combos, spacedBoard, {
        cards: (t: string) => cards(t).filter((x): x is number => typeof x === 'number'),
        cardText: (c: number) => String(cardText(c) ?? ''),
      })
      const classWeights = Object.values(spot.matrix).filter((cell) => cell.reach > 0)
      exportText = out.text || classWeights.map((cell) => `${cell.hand}:${Number(cell.reach.toPrecision(12))}`).join(', ')
      exportCount = out.count || classWeights.length
      copyToast = ''
      exportOpen = true
      exportDialog?.showModal()
      void handle.update()
    }

    const saveCurrentSpot = async () => {
      if (typeof window === 'undefined') return
      const name = saveSpotName.trim() || `${spot.actorPos} vs ${spot.villainPos} · ${board || 'Preflop'} · ${depth}bb`
      try {
        const res = await fetch(routes.workbenchApi.savedSpotsCreate.href(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            gametype,
            depth,
            urlQuery: buildStudyQueryString({
              tab: activeTab,
              customMatrixView,
              dataTab: activeDataTab,
              gametype,
              depth,
              board,
              preflopActions,
              flopActions,
              turnActions,
              riverActions,
              historySpot,
            }),
            configJson: JSON.stringify({
              gametype,
              depth,
              board,
              preflopActions,
              flopActions,
              turnActions,
              riverActions,
              historySpot,
            }),
            starred: true,
          }),
        })
        if (res.ok) {
          const created = (await res.json()) as SavedSpotItem
          savedSpots = [created, ...savedSpots]
          saveSpotName = ''
          saveSpotStatus = `已保存场景：${created.name}`
          void handle.update()
        }
      } catch {}
    }

    const deleteSavedSpot = async (id: string) => {
      if (typeof window === 'undefined') return
      try {
        const res = await fetch(routes.workbenchApi.savedSpotsDelete.href({ id }), { method: 'DELETE' })
        if (res.ok) {
          savedSpots = savedSpots.filter((s) => s.id !== id)
          void handle.update()
        }
      } catch {}
    }

    const handleRailKeydown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return
      const target = e.target as HTMLElement | null
      if (!target || !railEl) return
      const buttons = Array.from(railEl.querySelectorAll<HTMLButtonElement>('button[data-rail-btn="true"]:not(:disabled)'))
      const idx = buttons.indexOf(target as HTMLButtonElement)
      if (idx < 0) return
      let next = -1
      if (e.key === 'ArrowRight') next = Math.min(buttons.length - 1, idx + 1)
      else if (e.key === 'ArrowLeft') next = Math.max(0, idx - 1)
      else if (e.key === 'Home') next = 0
      else if (e.key === 'End') next = buttons.length - 1
      if (next >= 0 && next !== idx) {
        e.preventDefault()
        buttons[next]?.focus()
      }
    }

    const renderBoardPicker = (riverOnly: boolean) => (
      <StudyBoardPicker
        boardOpen={boardOpen}
        boardSlot={boardSlot}
        boardDraft={boardDraft}
        riverOnly={riverOnly}
        applyBoardDraft={applyBoardDraft}
        setBoardDialogRef={(el) => {
          boardDialog = el
        }}
        onCloseBoardPicker={() => {
  if (boardOpen) {
    boardOpen = false
    void handle.update()
  }
}}
        onSelectBoardSlot={(idx) => {
  boardSlot = idx
  void handle.update()
}}
        onPickBoardCard={(code) => {
  const next = [...boardDraft]
  next[boardSlot] = code
  boardDraft = next
  if (boardSlot < 4) boardSlot = Math.min(next.length, 4)
  void handle.update()
}}
        onClearBoardSlot={() => {
  if (boardDraft.length > 0) {
    boardDraft = boardDraft.slice(0, -1)
    boardSlot = Math.min(boardSlot, boardDraft.length)
    void handle.update()
  }
}}
        onClearBoard={() => {
  boardDraft = []
  boardSlot = 0
  void handle.update()
}}
      />
    )

    const openSolverSettings = () => {
      solverSettingsDialog?.querySelector('form')?.reset()
      solverSettingsDialog?.showModal()
    }

    const renderSolverSettings = () => (
      <StudySolverSettingsDialog settings={solverSettings} setDialogRef={(dialog) => { solverSettingsDialog = dialog }}
        onApply={(settings: StudySolverSettings) => {
          const isPlo = currentSection() === 'plo'
          const street = isPlo ? PLO_SOLVED_SPOT_PRESETS.find((preset) => preset.id === ploPresetId)?.street ?? 'river'
            : boardStreet(parseBoardCards(board).length)
          const previous = solverSettings[street]
          const deckChanged = settings.fullTreeDeck !== solverSettings.fullTreeDeck && Boolean(fullTreeAlgorithm(settings[street].algorithm))
          solverSettings = settings
          try {
            window.localStorage.setItem(STUDY_SOLVER_SETTINGS_KEY, JSON.stringify(settings))
          } catch {}
          if (!deckChanged && previous.algorithm === settings[street].algorithm && previous.cache === settings[street].cache) {
            void handle.update()
          } else if (isPlo) void loadPloSpot(variant === 'plo5' ? 'plo5' : 'plo4', ploPresetId,
            ploLocks.length ? ploLocks : undefined)
          else void loadSpotSolution()
        }} />
    )

    const renderNodelockDialog = (actions: SpotSolutionModel['actions']) => {
      const onCloseNodelock = () => {
        if (nodelockOpen) {
          nodelockOpen = false
          void handle.update()
        }
      }

      return (
        <StudyNodelockDialog
          nodelockOpen={nodelockOpen}
          lockEditHand={lockEditHand}
          actions={actions}
          lockEditProbs={lockEditProbs}
          onLockPercentageChange={(code, value) => {
            lockEditProbs = { ...lockEditProbs, [code]: value }
            void handle.update()
          }}
          applyNodelock={applyNodelock}
          setNodelockDialogRef={(el) => {
            nodelockDialog = el
          }}
          onCloseNodelock={onCloseNodelock}
        />
      )
    }

    return () => {
      const view = currentSection()
      const dataTab = initializedBrowser ? activeDataTab : (handle.props.initialTabs?.dataTab ?? 'overview')
      const reportNeedle = reportSearch.trim().toLowerCase()
      const visibleReportRows = dataTab === 'reports' && reportNeedle
        ? reportsRows.filter((row) => row.flop.toLowerCase().includes(reportNeedle))
        : reportsRows
      if (view === 'plo') {
        const activePloMode = variant === 'plo5' ? 'plo5' : 'plo4'
        return (
          <>
            <PloStudyView
              ploMode={activePloMode}
              spot={ploSpot}
              onOpenSolverSettings={initializedBrowser ? openSolverSettings : undefined}
              loading={ploLoading}
              status={ploStatus}
              onStop={ploPreflopSampling || ploSolving ? () => {
                ploAbortController?.abort()
                ploAbortController = undefined
                ploStatus = ploPreflopSampling ? '已停止实时采样' : '已取消浏览器求解'
                ploPreflopSampling = false
                ploSolving = false
                ploLoading = false
                void handle.update()
              } : undefined}
              selectedPresetId={ploPresetId}
              onSelectPreset={(nextPresetId) => {
                ploPresetId = nextPresetId
                void loadPloSpot(activePloMode, nextPresetId)
              }}
              onChooseRiverBoard={() => openBoardPicker()}
              onEditLock={openPloNodelockEditor}
              onRemoveLock={(hand) => void removeNodelock(hand)}
            />
            {renderBoardPicker(true)}
            {renderSolverSettings()}
            {renderNodelockDialog(ploSpot?.actions ?? [])}
          </>
        )
      }

      const matrixView = view === 'custom'
        ? (initializedBrowser ? customMatrixView : handle.props.initialTabs?.matrixView ?? 'strategy')
        : view
      const isRangeView = matrixView === 'ranges'
      const displayedProgress = solvingCfr ? solveProgress : 100

      // ==================== MAIN STUDY SOLUTION WORKSPACE (/solutions, /study/*) ====================
      const activeModeObj = gameModes.find((m) => m.id === gametype) ?? DEFAULT_GAME_MODES[0]!
      const activePlayersCount = activeModeObj.players ?? inferPlayersCountFromGametype(gametype)
      const activeBoardStr = initializedBrowser ? board : spot.board
      const boardCardsList = parseBoardCards(activeBoardStr)
      const effectivePreflopActions = initializedBrowser ? preflopActions : spot.preflopActions
      const effectiveFlopActions = initializedBrowser ? flopActions : spot.flopActions
      const effectiveTurnActions = initializedBrowser ? turnActions : spot.turnActions
      const effectiveRiverActions = initializedBrowser ? riverActions : spot.riverActions
      const handProg = simulateHandProgression({
        gametype,
        depth: Number(depth) || 100,
        playersCount: activePlayersCount,
        preflopActions: effectivePreflopActions,
        flopActions: effectiveFlopActions,
        turnActions: effectiveTurnActions,
        riverActions: effectiveRiverActions,
        board: activeBoardStr,
        fallbackPotBb: spot.potBb,
        fallbackStackBb: spot.stackBb,
      })
      const preflopAnalysis = handProg.preflop
      const customStreet = boardStreet(parseBoardCards(customDraft.board).length)
      const usesCompact = customStreet !== 'preflop' && postflopBrowserMethod(solverSettings[customStreet].algorithm,
        !handProg.isMultiwayPreflop && handProg.currentActivePositions.length <= 2 && useCustomRanges &&
          postflopRangesFitCompact(customStreet, customDraft)).precisionMode === 'exact'
      const multiwayPreflop = boardCardsList.length === 0 && preflopAnalysis.activePositions.length >= 3
      const sampleEvidence = boardCardsList.length === 0 ? spot.sampleEvidence : undefined
      const livePreflopEvidence = boardCardsList.length === 0 ? spot.livePreflopEvidence : undefined
      const sampledPositions = sampleEvidence?.livePositions ?? livePreflopEvidence?.livePositions
      const actionPreview = Boolean(spot.preflopActionPreview)
      const fullTreeEvidence = spot.fullTreeEvidence
      const fullTreeSelected = Boolean(fullTreeAlgorithm(solverSettings[boardStreet(boardCardsList.length)].algorithm))
      const matrixDraft = fullTreeSelected && customDraft.locks.length ? { ...customDraft, locks: [] } : customDraft
      const showStrategyDetails = spot.actions.length > 0 && !actionPreview && (!multiwayPreflop || Boolean(sampledPositions) ||
        Boolean(fullTreeEvidence) || spot.solverBackend === 'wasm_fast_cfr') &&
        (boardCardsList.length > 0 || !preflopAnalysis.closed)
      const showConditionalStats = sampleEvidence?.conditionalStatsAvailable !== false
      const hideMetric = !showConditionalStats || (Boolean(sampledPositions) && matrixMetric === 'eqr') ||
        (Boolean(fullTreeEvidence) && (matrixMetric === 'eq' || matrixMetric === 'eqr'))
      const matrixDisplay = isRangeView ? 'ranges' : hideMetric ? 'strategy' : matrixMetric
      const flopAnalysis = handProg.flop
      const turnAnalysis = handProg.turn
      const riverAnalysis = handProg.river
      const currentStreetStatus = getCurrentStreetStatus({
        board: activeBoardStr,
        preflopActions: effectivePreflopActions,
        flopActions: effectiveFlopActions,
        turnActions: effectiveTurnActions,
        riverActions: effectiveRiverActions,
        playersCount: activePlayersCount,
        depth,
        gametype,
      })
      const showDecisionDetails = showStrategyDetails && !currentStreetStatus.closed
      const previousStrategy = currentStreetStatus.needsNextStreetCard && waitingStrategy?.key === waitingNodeKey()
        ? waitingStrategy.spot
        : undefined
      const matrixSpot = previousStrategy ?? spot
      const colorByCode = actionColorMap(spot.actions)
      if (cachedRailSpot !== spot || cachedRailPlayers !== activePlayersCount || !cachedRailNodes) {
        cachedRailNodes = buildActionRailNodes(spot, activePlayersCount)
        cachedRailSpot = spot
        cachedRailPlayers = activePlayersCount
      }
      const { preflopSteps, flopSteps, turnSteps, riverSteps, flopPotBb, turnPotBb, riverPotBb } = cachedRailNodes
      if (
        cachedSeatsSpot !== spot ||
        cachedSeatsPlayers !== activePlayersCount ||
        cachedSeatsClosed !== currentStreetStatus.closed
      ) {
        cachedSeats = buildTableSeatsState({
          spot,
          playersCount: activePlayersCount,
          closed: currentStreetStatus.closed,
        })
        cachedSeatsSpot = spot
        cachedSeatsPlayers = activePlayersCount
        cachedSeatsClosed = currentStreetStatus.closed
      }
      const tableSeats = cachedSeats
      if (cachedGradSpot !== matrixSpot) {
        const nextGrads: Record<string, string> = {}
        const noActions = matrixSpot.actions.length === 0
        for (const h of grid) {
          const c = matrixSpot.matrix[h]
          if (c && c.reach > 0.005) {
            nextGrads[h] = noActions
              ? `linear-gradient(90deg, var(--clr-hero) ${(c.reach * 100).toFixed(1)}%, var(--palette-paper-elevation4) ${(c.reach * 100).toFixed(1)}%)`
              : buildMatrixGradient(c.probs, matrixSpot.actions)
          }
        }
        cachedGradients = nextGrads
        cachedGradSpot = matrixSpot
      }
      const selectedHand = chosenHand
      const chosenCell = selectedHand === null ? undefined : spot.matrix[selectedHand]
      const highlightedAction = spot.actions.find((action) => action.code === highlightActionCode)
      const isCellLocked = customDraft.locks.some((lock) => lock.hand === selectedHand)
      if (inlineLockDraft && (inlineLockDraft.spot !== spot || inlineLockDraft.hand !== selectedHand)) inlineLockDraft = undefined
      const lockPercentages = selectedHand === null ? {} : inlineLockDraft?.probs ?? getLockPercentages(spot, selectedHand, customDraft.locks)
      const lockTotal = Object.values(lockPercentages).reduce((sum, value) => sum + value, 0)
      const lockBusy = loadingSpot || solvingCfr || currentStreetStatus.closed
      const handInRange = (chosenCell?.combos ?? 0) > 0
      const showExactCombos = selectedHand !== null && showOnlyChosenCombos

      const showGmfBody = !initializedBrowser || gmfOpen
      const matchingModes = showGmfBody
        ? filterGameModes(gameModes, gmfFilters, gmfSearch, gmfStarredIds, gmfOnlyStarred).sort(
            (a, b) => {
              const dir = gmfSortDir === 'asc' ? 1 : -1
              if (gmfSortBy === 'stackBb') return (a.stackBb - b.stackBb) * dir
              if (gmfSortBy === 'nodeCount') return (a.nodeCount - b.nodeCount) * dir
              return a.name.localeCompare(b.name) * dir
            },
          )
        : []

      const madeCategory = (combo: ComboItem) => combo.handCategory === 'pocket_pair' ? '口袋对子' : combo.handCategory
      const drawCategory = (combo: ComboItem) => combo.drawCategory === '起手牌' ? '翻前' : combo.drawCategory
      const matchesMade = (combo: ComboItem) => filterMadeCat === 'all' || madeCategory(combo) === filterMadeCat
      const matchesDraw = (combo: ComboItem) => filterDrawCat === 'all' || drawCategory(combo) === filterDrawCat
      const matchesSuit = (combo: ComboItem) => filterSuit === 'all' || combo.combo.includes(filterSuit)

      if (cachedComboCatsSpot !== spot) {
        cachedUniqueMadeCats = [...new Set([...MADE_FILTER_CATEGORIES, ...spot.combos.map(madeCategory).filter(Boolean)])]
        cachedUniqueDrawCats = [...new Set([
          ...DRAW_FILTER_CATEGORIES,
          ...spot.combos.map(drawCategory).filter((category) => category && category !== '无听牌'),
        ])]
        cachedComboCatsSpot = spot
        if (filterMadeCat !== 'all' && !spot.combos.some(matchesMade)) filterMadeCat = 'all'
        if (filterDrawCat !== 'all' && !spot.combos.some((combo) => matchesMade(combo) && matchesDraw(combo))) filterDrawCat = 'all'
        if (filterSuit !== 'all' && !spot.combos.some((combo) => matchesMade(combo) && matchesDraw(combo) && matchesSuit(combo))) filterSuit = 'all'
      }

      const availableMadeCats = new Set<string>()
      const availableDrawCats = new Set<string>()
      const availableSuits = new Set<string>()
      const filteredCombos: ComboItem[] = []
      for (const combo of spot.combos) {
        const made = matchesMade(combo)
        const draw = matchesDraw(combo)
        const suit = matchesSuit(combo)
        if (draw && suit) availableMadeCats.add(madeCategory(combo))
        if (made && suit) availableDrawCats.add(drawCategory(combo))
        if (made && draw) {
          for (const key of SUITS) {
            if (combo.combo.includes(key)) availableSuits.add(key)
          }
        }
        if (made && draw && suit && (!showExactCombos || combo.hand === selectedHand)) filteredCombos.push(combo)
      }

      const cellMatchesFilters = (hand: string): boolean => {
        if (matrixSearch.trim() && !hand.toLowerCase().includes(matrixSearch.trim().toLowerCase())) return false
        if (filterMadeCat === 'all' && filterDrawCat === 'all' && filterSuit === 'all') return true
        return spot.combos.some((combo) => combo.hand === hand && matchesMade(combo) && matchesDraw(combo) && matchesSuit(combo))
      }

      const practiceHref = buildPracticeTrainerHref({
        gametype,
        depth,
        board,
        preflopActions,
        flopActions,
        turnActions,
        riverActions,
        historySpot,
        actorPos: spot.actorPos,
        villainPos: spot.villainPos,
      })

      const onOpenGameModeDialog = () => {
        gmfOpen = true
        gmfDialog?.showModal()
        void handle.update()
      }
      const onOpenSavedSpots = () => {
        saveSpotStatus = ''
        savedOpen = true
        savedDialog?.showModal()
        void handle.update()
      }
      const onSelectPreflopAction = (opt: RailStepOption, step: RailStep) => {
        const nextPf = analyzePreflopActions(
          opt.picked ? step.preflopActions : opt.nextActions,
          activePlayersCount,
          Number(depth) || 100,
          gametype,
        )
        preflopActions = nextPf.normalized
        flopActions = ''
        turnActions = ''
        riverActions = ''
        board = ''
        const rawNextHistory = opt.picked ? step.historySpot : opt.nextHistorySpot
        historySpot = Math.min(rawNextHistory, nextPf.tokens.length)
        customDraft = { ...customDraft, locks: [] }
        scheduleAsyncRailLoad()
      }
      const onSelectFlopAction = (opt: RailStepOption, step: RailStep) => {
        const nextAnalysis = analyzeStreetActions(
          opt.picked ? step.flopActions : opt.nextActions,
          handProg.flop.seats,
        )
        flopActions = nextAnalysis.normalized
        turnActions = ''
        riverActions = ''
        if (boardCardsList.length > 3) {
          board = formatBoardCompact(boardCardsList.slice(0, 3).map((c) => c.code))
        }
        const rawNextHistory = opt.picked ? step.historySpot : opt.nextHistorySpot
        historySpot = Math.min(rawNextHistory, nextAnalysis.tokens.length)
        customDraft = { ...customDraft, locks: [] }
        scheduleAsyncRailLoad()
      }
      const onSelectTurnAction = (opt: RailStepOption, step: RailStep) => {
        const nextAnalysis = analyzeStreetActions(
          opt.picked ? step.turnActions : opt.nextActions,
          handProg.turn.seats,
        )
        turnActions = nextAnalysis.normalized
        riverActions = ''
        if (boardCardsList.length > 4) {
          board = formatBoardCompact(boardCardsList.slice(0, 4).map((c) => c.code))
        }
        const baseOffset = handProg.flop.tokens.length
        const rawNextHistory = opt.picked ? step.historySpot : opt.nextHistorySpot
        historySpot = Math.min(rawNextHistory, baseOffset + nextAnalysis.tokens.length)
        customDraft = { ...customDraft, locks: [] }
        scheduleAsyncRailLoad()
      }
      const onSelectRiverAction = (opt: RailStepOption, step: RailStep) => {
        const nextAnalysis = analyzeStreetActions(
          opt.picked ? step.riverActions : opt.nextActions,
          handProg.river.seats,
        )
        riverActions = nextAnalysis.normalized
        const baseOffset = handProg.flop.tokens.length + handProg.turn.tokens.length
        const rawNextHistory = opt.picked ? step.historySpot : opt.nextHistorySpot
        historySpot = Math.min(rawNextHistory, baseOffset + nextAnalysis.tokens.length)
        customDraft = { ...customDraft, locks: [] }
        scheduleAsyncRailLoad()
      }
      const onToggleActionHighlight = (activeHighlight: boolean, a: SpotAction) => {
        highlightActionCode = activeHighlight ? null : a.code
        void handle.update()
      }
      const onMatrixClick = (e: Dispatched<PointerEvent, HTMLDivElement>) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-hand]')
        const hand = btn?.dataset.hand
        if (!hand) return
        chosenHand = hand === chosenHand ? null : hand
        inlineLockDraft = undefined
        void handle.update()
      }
      const onResetLockDraft = () => {
        inlineLockDraft = undefined
        void handle.update()
      }
      const onRemoveLock = (hand: string) => {
        inlineLockDraft = undefined
        void removeNodelock(hand)
      }
      const onMatrixSearchInput = (e: Dispatched<Event, HTMLInputElement>) => {
        matrixSearch = e.currentTarget.value
        void handle.update()
      }
      const onClearMadeCategory = () => {
        filterMadeCat = 'all'
        void handle.update()
      }
      const onToggleMadeCategory = (cat: string) => {
        filterMadeCat = filterMadeCat === cat ? 'all' : cat
        void handle.update()
      }
      const onToggleDrawCategory = (d: string) => {
        filterDrawCat = filterDrawCat === d ? 'all' : d
        void handle.update()
      }
      const onSelectSuit = (s: 's' | 'h' | 'd' | 'c' | 'all') => {
        filterSuit = s
        void handle.update()
      }
      const onUseCustomRangesClick = () => {
        useCustomRanges = !useCustomRanges
        void handle.update()
      }
      const onSolve = () => {
        const parsedSizes = betSizesText
          .split(/[,\s]+/)
          .map(Number)
          .filter((n) => Number.isFinite(n) && n > 0 && n <= 400)
        customDraft = {
          ...customDraft,
          betSizes: parsedSizes.length ? parsedSizes : [33, 75, 125],
        }
        const nextBoard = customDraft.board.replace(/\s+/g, '')
        const nextCards = parseBoardCards(nextBoard)
        board = nextBoard
        if (nextCards.length !== boardCardsList.length || nextBoard !== activeBoardStr) {
          customDraft = { ...customDraft, locks: [] }
          if (nextCards.length <= 3) {
            flopActions = ''
            turnActions = ''
            riverActions = ''
          } else if (nextCards.length === 4) {
            flopActions = ensureClosedNonFoldStreet(flopActions, handProg.flopStartSeats, 'B33')
            turnActions = ''
            riverActions = ''
          } else {
            flopActions = ensureClosedNonFoldStreet(flopActions, handProg.flopStartSeats, 'B33')
            const midProg = simulateHandProgression({
              gametype,
              depth: Number(depth) || 100,
              playersCount: activePlayersCount,
              preflopActions,
              flopActions,
              board: nextBoard,
            })
            turnActions = ensureClosedNonFoldStreet(turnActions, midProg.flop.activePositions, 'B75')
            riverActions = ''
          }
          historySpot = 0
        } else if (currentStreetStatus.closed) {
          if (currentStreetStatus.street === 'flop') flopActions = ''
          else if (currentStreetStatus.street === 'turn') turnActions = ''
          else if (currentStreetStatus.street === 'river') riverActions = ''
          historySpot = 0
        }
        customMatrixView = matrixView
        activeTab = 'custom'
        syncBrowserUrl(activeTab)
        void runCfrForSpot()
      }
      const onReturnToStrategy = () => {
        activeTab = customMatrixView
        customDraft = { ...customDraft, locks: [] }
        syncBrowserUrl(activeTab)
        void loadSpotSolution()
      }
      const onReportSearchInput = (e: Dispatched<Event, HTMLInputElement>) => {
        reportSearch = e.currentTarget.value
        void handle.update()
      }
      const onReportSortByChange = (e: Dispatched<Event, HTMLSelectElement>) => {
        reportSortBy = e.currentTarget.value as typeof reportSortBy
        void loadAggregatedReports()
      }
      const onToggleReportSortDirection = () => {
        reportSortDir = reportSortDir === 'asc' ? 'desc' : 'asc'
        void loadAggregatedReports()
      }
      const onReportSubsetClick = (sub: 'all' | '25' | '49' | '85') => {
        reportSubset = sub
        void loadAggregatedReports()
      }
      const onReportPairClassClick = (pc: 'unpaired' | 'paired') => {
        reportPairClass = reportPairClass === pc ? 'all' : pc
        void loadAggregatedReports()
      }
      const onReportSuitClassClick = (sc: 'rainbow' | 'flush_draw' | 'monotone') => {
        reportSuitClass = reportSuitClass === sc ? 'all' : sc
        void loadAggregatedReports()
      }
      const onReportConnClassClick = (cc: 'connected' | 'oesd') => {
        reportConnClass = reportConnClass === cc ? 'all' : cc
        void loadAggregatedReports()
      }
      const onReportHighCardChange = (e: Dispatched<Event, HTMLSelectElement>) => {
        reportHighCard = e.currentTarget.value
        void loadAggregatedReports()
      }
      const onOpenReportSpot = (row: GtoFlopReportRow) => {
        gametype = row.gametype
        depth = row.depth
        preflopActions = row.preflopActions
        board = row.flop
        flopActions = 'X'
        turnActions = ''
        riverActions = ''
        historySpot = 1
        customDraft = { ...customDraft, locks: [] }
        activeTab = 'strategy'
        syncBrowserUrl('strategy')
        void loadSpotSolution()
      }
      const onShowOnlyChosenCombosClick = () => {
        showOnlyChosenCombos = !showOnlyChosenCombos
        void handle.update()
      }
      const onCloseGameModeDialog = () => {
        if (gmfOpen) {
          gmfOpen = false
          void handle.update()
        }
      }
      const toggleGameModeOption = (option: GameModeOption) => {
        if (option === 'historyReset') gmfResetHistory = !gmfResetHistory
        if (option === 'preview') gmfShowPreview = !gmfShowPreview
        if (option === 'newWindow') gmfOpenWindow = !gmfOpenWindow
        if (option === 'pinned') gmfPinned = !gmfPinned
        void handle.update()
      }
      const updateGameModeFilters = (patch: Partial<GmfFilters>) => {
        gmfFilters = { ...gmfFilters, ...patch }
        void handle.update()
      }
      const onToggleStarredOnly = () => {
        gmfOnlyStarred = !gmfOnlyStarred
        void handle.update()
      }
      const onResetFilters = () => {
        gmfFilters = defaultGmfFilters()
        gmfSearch = ''
        gmfOnlyStarred = false
        void handle.update()
      }
      const onSortByStack = () => {
        gmfSortBy = 'stackBb'
        gmfSortDir = gmfSortDir === 'desc' ? 'asc' : 'desc'
        void handle.update()
      }
      const onToggleModeStar = (m: GameModeItem, e: Dispatched<PointerEvent, HTMLButtonElement>) => {
        e.stopPropagation()
        const next = new Set(gmfStarredIds)
        if (next.has(m.id)) next.delete(m.id)
        else next.add(m.id)
        gmfStarredIds = next
        void handle.update()
      }
      const onCloseSavedSpots = () => {
        if (savedOpen) {
          savedOpen = false
          void handle.update()
        }
      }
      const onSaveSpotNameInput = (e: Dispatched<Event, HTMLInputElement>) => {
        saveSpotName = e.currentTarget.value
        void handle.update()
      }
      const onOpenSavedSpot = (sp: SavedSpotItem) => {
        try {
          const cfg = JSON.parse(sp.configJson) as Record<string, any>
          gametype = cfg.gametype ?? sp.gametype
          depth = String(cfg.depth ?? sp.depth)
          board = cfg.board ?? ''
          preflopActions = cfg.preflopActions ?? ''
          const loadedProg = simulateHandProgression({
            gametype,
            depth,
            preflopActions,
            flopActions: cfg.flopActions ?? '',
            turnActions: cfg.turnActions ?? '',
            riverActions: cfg.riverActions ?? '',
            board,
          })
          flopActions = loadedProg.flop.normalized
          turnActions = loadedProg.turn.normalized
          riverActions = loadedProg.river.normalized
          historySpot = Number(cfg.historySpot ?? 0)
          customDraft = { ...customDraft, locks: [] }
          closeTopLayerDialog(savedDialog)
          syncBrowserUrl(activeTab)
          void loadSpotSolution()
        } catch {}
      }
      const onCloseRangeExport = () => {
        if (exportOpen) {
          exportOpen = false
          void handle.update()
        }
      }
      const onCopyRange = async () => {
        const ok = await copyClassicRange(
          exportText,
          typeof navigator !== 'undefined' ? navigator.clipboard : undefined,
        )
        copyToast = ok ? '✓ 已复制到剪贴板！' : '请全选上方文本框手动复制。'
        void handle.update()
      }

      return (
        <section
          id="study"
          data-view="study"
          class="rw-study-shell"
          aria-label="策略研究"
          style={appearanceVars}
        >
          <div class="rw-study-workspace rw-study-workspace--with-rail">
            <div class="rw-study-action-panel rw-surface flex flex-col min-w-0" data-tst="study-action-panel">
              {/* Top Spot Header Bar */}
              <StudySpotBar
                activeModeObj={activeModeObj}
                depth={depth}
                openBoardPicker={openBoardPicker}
                boardCardsList={boardCardsList}
                savedSpots={savedSpots}
                showDecisionDetails={showDecisionDetails}
                openRangeExport={openRangeExport}
                customDraft={matrixDraft}
                statusMessage={statusMessage}
                formatStrategySource={formatStrategySource}
                spot={spot}
                onOpenSolverSettings={initializedBrowser ? openSolverSettings : undefined}
                multiwayPreflop={multiwayPreflop}
                displayedProgress={displayedProgress}
                solvingCfr={solvingCfr}
                livePreflopSampling={livePreflopSampling}
                fullTreeSolving={solvingCfr && fullTreeSelected}
                cancelActiveCfr={cancelActiveCfr}
                practiceHref={practiceHref}
                onOpenGameModeDialog={onOpenGameModeDialog}
                onOpenSavedSpots={onOpenSavedSpots}
                setProgressBarRef={(el) => { cfrProgressBarEl = el }}
                setProgressLabelRef={(el) => { cfrProgressPctEl = el }}
              />

              {/* Horizontal Street & Action Decision Rail */}
              <StudyActionRail
                handleRailKeydown={handleRailKeydown}
                spot={spot}
                preflopSteps={preflopSteps}
                colorByCode={colorByCode}
                boardCardsList={boardCardsList}
                preflopAnalysis={preflopAnalysis}
                flopSteps={flopSteps}
                flopPotBb={flopPotBb}
                flopAnalysis={flopAnalysis}
                turnSteps={turnSteps}
                turnPotBb={turnPotBb}
                turnAnalysis={turnAnalysis}
                riverSteps={riverSteps}
                riverPotBb={riverPotBb}
                riverAnalysis={riverAnalysis}
                currentStreetStatus={currentStreetStatus}
                openBoardPicker={openBoardPicker}
                dealRandomFlop={dealRandomFlop}
                dealNextStreetCard={dealNextStreetCard}
                rewindLastStreetAction={rewindLastStreetAction}
                setRailRef={(el) => {
                  railEl = el
                }}
                onSelectPreflopAction={onSelectPreflopAction}
                onSelectFlopAction={onSelectFlopAction}
                onSelectTurnAction={onSelectTurnAction}
                onSelectRiverAction={onSelectRiverAction}
              />

            </div>

            <div class="flex flex-col gap-2.5 min-w-0" data-tst="study-controls">
              <div class="rw-surface flex flex-col min-w-0">
                {fullTreeEvidence ? (
                  <details class="border-b border-white/10 px-3 py-2 text-[11px] text-text-secondary" data-tst="study-full-tree-evidence"
                    data-algorithm={fullTreeEvidence.algorithm}>
                    <summary class="cursor-pointer text-text-primary">全树模型 · {spot.iterations} 轮 · {fullTreeEvidence.deck.length ? `限 ${fullTreeEvidence.deck.length} 张后续牌` : '完整牌堆'}</summary>
                    <div class="pt-2">代表底牌 {Object.entries(fullTreeEvidence.combinationsBySeat).map(([pos, count]) => `${pos} ${count}`).join(' · ')}</div>
                    {fullTreeEvidence.deck.length ? <div>后续牌 {fullTreeEvidence.deck.join(' ')}</div> : null}
                    <div>当前街使用简化下注尺寸，后续街过牌至摊牌。EV 单位为 {fullTreeEvidence.evUnit}。</div>
                  </details>
                ) : null}
                {livePreflopEvidence ? (
                  <details class="border-b border-white/10 px-3 py-2 text-[11px] text-text-secondary" data-tst="study-live-preflop-evidence">
                    <summary class="cursor-pointer text-text-primary">实时采样依据 · {livePreflopEvidence.livePositions.join(' / ')}</summary>
                    <dl class="grid gap-1 pt-2">
                      <div><dt class="inline font-semibold">后续模型 </dt><dd class="inline">{livePreflopEvidence.terminalDecision
                        ? '对手均已全下，跟注后直接发牌摊牌' : '翻牌半池下注或过牌，转牌与河牌过牌'}</dd></div>
                      <div><dt class="inline font-semibold">各座范围 </dt><dd class="inline">{Object.entries(livePreflopEvidence.rangeSources)
                        .map(([pos, source]) => `${pos} ${LIVE_RANGE_SOURCE[source]}`).join(' · ')}</dd></div>
                      <div><dt class="inline font-semibold">每个种子的训练 / 评估 </dt><dd class="inline">
                        {livePreflopEvidence.trainingIterations} / {livePreflopEvidence.evaluationIterations}
                        {' · 种子 '}{livePreflopEvidence.seeds.join('、')}
                      </dd></div>
                      <div><dt class="inline font-semibold">稳定手牌覆盖 </dt><dd class="inline">{(livePreflopEvidence.stableMass * 100).toFixed(1)}%</dd></div>
                      {livePreflopEvidence.evUnit === 'prize' ? <div>EV 单位为奖金池百分点，以弃牌或过牌为基准。</div> : null}
                    </dl>
                  </details>
                ) : null}
                {sampleEvidence ? (
                  <details class="border-b border-white/10 px-3 py-2 text-[11px] text-text-secondary" data-tst="study-sampled-evidence">
                    <summary class="cursor-pointer text-text-primary">采样依据 · {sampleEvidence.livePositions.join(' / ')}</summary>
                    <dl class="grid gap-1 pt-2">
                      <div><dt class="inline font-semibold">后续模型 </dt><dd class="inline">{sampleEvidence.continuation}</dd></div>
                      <div><dt class="inline font-semibold">范围来源 </dt><dd class="inline">{sampleEvidence.rangeSource}</dd></div>
                      {sampleEvidence.conditionalStatsAvailable === false ? <div>该节点未获得条件 EV 和权益的评估样本。</div> : null}
                      <div><dt class="inline font-semibold">种子 </dt><dd class="inline">{sampleEvidence.seeds.join(', ')}</dd></div>
                      <div><dt class="inline font-semibold">训练 / 评估迭代 </dt><dd class="inline">{sampleEvidence.trainingIterations} / {sampleEvidence.evaluationIterations}</dd></div>
                      <div><dt class="inline font-semibold">{sampleEvidence.sampledBrEvaluation === 'holdout' ? '模型留出样本 NashConv' : '采样 NashConv'} </dt><dd class="inline">{sampleEvidence.sampledNashConv !== undefined
                        ? `${new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 3 }).format(sampleEvidence.sampledNashConv)} ${sampleEvidence.utilityUnits === 'chips' ? '筹码' : '奖金单位'}`
                        : `${sampleEvidence.sampledNashConvBb100} bb/100`}</dd></div>
                      {sampleEvidence.sampledBrEvaluation === 'holdout' &&
                        (sampleEvidence.sampledNashConv ?? sampleEvidence.sampledNashConvBb100 ?? 0) < 0 ? (
                        <div>负值表示拟合响应在留出样本上的收益低于当前模型策略。</div>
                      ) : null}
                      <div class="break-all"><dt class="inline font-semibold">模型 SHA-256 </dt><dd class="inline">{sampleEvidence.modelSha256}</dd></div>
                    </dl>
                  </details>
                ) : null}

                {/* Strategy and range matrix */}
                <div class="rw-matrix-wrap rw-study-matrix">
                  <StudyMatrixActionSummary
                    currentStreetStatus={currentStreetStatus}
                    actionPreview={actionPreview}
                    spot={spot}
                    previousStrategy={previousStrategy}
                    colorByCode={colorByCode}
                    highlightedAction={highlightedAction}
                    selectedHand={selectedHand}
                    handInRange={handInRange}
                    chosenCell={chosenCell}
                    onToggleActionHighlight={onToggleActionHighlight}
                  />

                  <div class="rw-study-matrix-body">
                    {/* 13x13 GTO Grid */}
                    <StudyStrategyMatrix
                      showStrategyDetails={showStrategyDetails || Boolean(previousStrategy)}
                      readOnly={Boolean(previousStrategy)}
                      spot={matrixSpot}
                      cellMatchesFilters={previousStrategy ? undefined : cellMatchesFilters}
                      customDraft={matrixDraft}
                      isRangeView={isRangeView}
                      highlightedAction={previousStrategy ? undefined : highlightedAction}
                      colorByCode={colorByCode}
                      cachedGradients={cachedGradients}
                      matrixDisplay={matrixDisplay}
                      chosenHand={chosenHand}
                      onMatrixClick={onMatrixClick}
                    />
                    {showStrategyDetails ? <div class="rw-study-matrix-controls flex min-w-0 flex-col gap-5">
                      <StudyMatrixDisplayOptions
                        sampled={Boolean(sampledPositions)}
                        showStats={showConditionalStats}
                        showEquity={!fullTreeEvidence}
                        matrixDisplay={matrixDisplay}
                        selectMatrixDisplay={selectMatrixDisplay}
                      />
                      {!fullTreeSelected ? <StudyInlineNodelock
                        selectedHand={selectedHand}
                        isCellLocked={isCellLocked}
                        sampled={Boolean(sampledPositions)}
                        spot={spot}
                        handInRange={handInRange}
                        lockBusy={lockBusy}
                        lockPercentages={lockPercentages}
                        onLockPercentageChange={(hand, code, value) => {
                          inlineLockDraft = { spot, hand, probs: { ...(inlineLockDraft?.probs ?? lockPercentages), [code]: value } }
                          void handle.update()
                        }}
                        inlineLockDraft={inlineLockDraft}
                        lockTotal={lockTotal}
                        applyNodelock={applyNodelock}
                        onResetLockDraft={onResetLockDraft}
                        onRemoveLock={onRemoveLock}
                      /> : null}
                      <StudyHandFilters
                        matrixSearch={matrixSearch}
                        filterMadeCat={filterMadeCat}
                        cachedUniqueMadeCats={cachedUniqueMadeCats}
                        availableMadeCats={availableMadeCats}
                        cachedUniqueDrawCats={cachedUniqueDrawCats}
                        availableDrawCats={availableDrawCats}
                        filterDrawCat={filterDrawCat}
                        availableSuits={availableSuits}
                        filterSuit={filterSuit}
                        onMatrixSearchInput={onMatrixSearchInput}
                        onClearMadeCategory={onClearMadeCategory}
                        onToggleMadeCategory={onToggleMadeCategory}
                        onToggleDrawCategory={onToggleDrawCategory}
                        onSelectSuit={onSelectSuit}
                      />
                      {!multiwayPreflop && !fullTreeSelected ? <StudyCustomSettings
                        customDraft={customDraft}
                        betSizesText={betSizesText}
                        usesCompact={usesCompact}
                        unmodeledComboWeight={UNMODELED_COMBO_WEIGHT}
                        useCustomRanges={useCustomRanges}
                        removeNodelock={removeNodelock}
                        solvingCfr={solvingCfr}
                        solveProgress={solveProgress}
                        view={view}
                        onDraftChange={(patch) => {
                          customDraft = { ...customDraft, ...patch }
                          void handle.update()
                        }}
                        onBetSizesChange={(value) => {
                          betSizesText = value
                          void handle.update()
                        }}
                        onUseCustomRangesClick={onUseCustomRangesClick}
                        onSolve={onSolve}
                        setSolveButtonLabelRef={(el) => {
                          cfrSolveBtnLabelEl = el
                        }}
                        onReturnToStrategy={onReturnToStrategy}
                      /> : null}
                    </div> : null}
                  </div>
                </div>
              </div>
            </div>

            {/* Right Inspector Panel */}
            <aside class="rw-study-inspector flex flex-col gap-2.5 min-w-0">
              {/* Top Inspector: Live Poker Table */}
              <div class="rw-surface p-3 flex flex-col gap-2.5" data-tst="study-poker-table-panel">
                <PokerTable
                  testId="study-poker-table"
                  activeSeatPos={tableSeats.find((seat) => seat.isHero)?.pos}
                  potBb={spot.potBb}
                  boardCards={boardCardsList}
                  seats={tableSeats}
                  transitionKey={`${spot.street}:${spot.preflopActions}:${spot.flopActions}:${spot.turnActions}:${spot.riverActions}:${spot.historySpot}`}
                />
              </div>

              {/* Bottom Inspector */}
              {showDecisionDetails ? <div class="rw-surface rw-inspector-box p-3 flex-1 min-w-0" data-tst="study-right-inspector">
                <div class="rw-toggle-group" role="tablist" aria-label="牌桌数据" mix={on('keydown', (event) => handleDataTabKeydown(event))}>
                  {STUDY_DATA_TABS.map(([id, label]) => (
                    <button
                      key={id}
                      id={`study-tab-${id}`}
                      type="button"
                      role="tab"
                      data-tst={`tab_${id}`}
                      class="rw-toggle-btn"
                      aria-controls={`study-data-${id}`}
                      aria-selected={dataTab === id}
                      data-active={dataTab === id ? 'true' : 'false'}
                      tabIndex={dataTab === id ? 0 : -1}
                      mix={on('click', () => selectDataTab(id))}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div
                  id={`study-data-${dataTab}`}
                  class="rw-study-data-panel"
                  role="tabpanel"
                  aria-labelledby={`study-tab-${dataTab}`}
                  tabIndex={0}
                >
                  {dataTab === 'breakdown' ? (
                    <StudyBreakdown spot={spot} colorByCode={colorByCode} />
                  ) : dataTab === 'reports' ? (
                    <StudyFlopReports
                      reportSearch={reportSearch}
                      REPORT_COLUMNS={REPORT_COLUMNS}
                      reportSortBy={reportSortBy}
                      reportSortDir={reportSortDir}
                      reportSubset={reportSubset}
                      reportPairClass={reportPairClass}
                      reportSuitClass={reportSuitClass}
                      reportConnClass={reportConnClass}
                      reportHighCard={reportHighCard}
                      reportsLoading={reportsLoading}
                      visibleReportRows={visibleReportRows}
                      onReportSearchInput={onReportSearchInput}
                      onReportSortByChange={onReportSortByChange}
                      onToggleReportSortDirection={onToggleReportSortDirection}
                      onReportSubsetClick={onReportSubsetClick}
                      onReportPairClassClick={onReportPairClassClick}
                      onReportSuitClassClick={onReportSuitClassClick}
                      onReportConnClassClick={onReportConnClassClick}
                      onReportHighCardChange={onReportHighCardChange}
                      onOpenReportSpot={onOpenReportSpot}
                    />
                  ) : (
                    <StudyHandInspector
                      sampledPositions={sampledPositions}
                      spot={spot}
                      showExactCombos={showExactCombos}
                      selectedHand={selectedHand}
                      filteredCombos={filteredCombos}
                      handInRange={handInRange}
                      chosenCell={chosenCell}
                      onShowOnlyChosenCombosClick={onShowOnlyChosenCombosClick}
                    />
                  )}
                </div>
              </div> : null}
            </aside>
          </div>

          {/* Local solver catalog */}
          <StudyGameModeDialog
            gmfPinned={gmfPinned}
            initializedBrowser={initializedBrowser}
            gmfOpen={gmfOpen}
            gmfResetHistory={gmfResetHistory}
            gmfShowPreview={gmfShowPreview}
            gmfOpenWindow={gmfOpenWindow}
            gmfFilters={gmfFilters}
            matchingModes={matchingModes}
            gmfOnlyStarred={gmfOnlyStarred}
            gmfSearch={gmfSearch}
            gmfViewMode={gmfViewMode}
            gametype={gametype}
            selectGameMode={selectGameMode}
            gmfSortBy={gmfSortBy}
            gmfSortDir={gmfSortDir}
            gmfStarredIds={gmfStarredIds}
            setGameModeDialogRef={(el) => {
              gmfDialog = el
            }}
            onCloseGameModeDialog={onCloseGameModeDialog}
            onToggleOption={toggleGameModeOption}
            onFiltersChange={updateGameModeFilters}
            onToggleStarredOnly={onToggleStarredOnly}
            onResetFilters={onResetFilters}
            onSearchChange={(value) => {
              gmfSearch = value
              void handle.update()
            }}
            onViewModeChange={(mode) => {
              gmfViewMode = mode
              void handle.update()
            }}
            onSortByStack={onSortByStack}
            onToggleModeStar={onToggleModeStar}
          />

          {renderBoardPicker(false)}
          {renderSolverSettings()}

          {/* ==================== SAVED SPOTS MODAL ==================== */}
          <StudySavedSpotsDialog
            savedOpen={savedOpen}
            saveSpotName={saveSpotName}
            saveCurrentSpot={saveCurrentSpot}
            saveSpotStatus={saveSpotStatus}
            savedSpots={savedSpots}
            deleteSavedSpot={deleteSavedSpot}
            setSavedDialogRef={(el) => {
              savedDialog = el
            }}
            onCloseSavedSpots={onCloseSavedSpots}
            onSaveSpotNameInput={onSaveSpotNameInput}
            onOpenSavedSpot={onOpenSavedSpot}
          />

          {/* ==================== RANGE COPY / EXPORT MODAL ==================== */}
          <StudyRangeExportDialog
            exportOpen={exportOpen}
            spot={spot}
            exportCount={exportCount}
            exportText={exportText}
            copyToast={copyToast}
            setExportDialogRef={(el) => {
              exportDialog = el
            }}
            onCloseRangeExport={onCloseRangeExport}
            onCopyRange={onCopyRange}
          />

        </section>
      )
    }
  },
)
