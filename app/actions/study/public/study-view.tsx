/**
 * Remix 3 client entry for RiverBench Study Solution Browser, Custom AI CFR,
 * Aggregated Flop Reports, and PLO.
 *
 * Uses read-only precomputed /game-modes/, /solutions/spot-solution/,
 * /solutions/aggregated-reports/, /solutions/saved-spots/
 * and client-side Web Worker CFR (`runBrowserCfrSolve`) for Custom AI, fallback spots, and Nodelocking.
 */
import { attrs, clientEntry, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { cards, cardText, grid, handClass, parseRange } from '../../../data/public/poker.js'
import { isCfrAbortError, runBrowserCfrSolve, type BrowserSolveRequest } from '../../../data/public/solver-client.ts'
import type { GtoSpotPayload } from '../../../data/storage/interfaces.ts'
import { routes } from '../../../routes.ts'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../ui/public/dialog-utils.ts'
import { CardMini, WorkbenchIcon } from '../../../ui/public/icons.tsx'
import { routeHref } from '../../../ui/public/navigation.tsx'
import { appearanceKey, parseAppearance } from '../../../ui/public/settings-model.ts'
import { classicRangeExport, copyClassicRange } from './range-export.ts'
import {
  DEFAULT_GAME_MODES,
  GMF_CASH_DROPS,
  GMF_CASH_STACKS,
  GMF_CASH_TYPES,
  GMF_FORMATS,
  GMF_MTT_STACKS,
  GMF_MTT_TYPES,
  GMF_OPEN_SIZES,
  GMF_PLAYERS,
  GMF_PREFLOP_STYLES,
  GMF_STAKES,
  PLO_SOLVED_SPOT_PRESETS,
} from './study-gmf.ts'
import { PloStudyView } from './study-subpages.tsx'
import { StudyPokerTable } from './study-poker-table.tsx'
import {
  DEFAULT_OFFLINE_SPOT,
  RANKS_DESC,
  SUITS,
  actionColorMap,
  analyzePreflopActions,
  analyzeStreetActions,
  buildActionRailNodes,
  buildMatrixGradient,
  buildPracticeTrainerHref,
  buildStudyQueryString,
  buildTableSeatsState,
  computePreflopFallbackSpot,
  createClosedSpotState,
  defaultGmfFilters,
  derivePostflopRangesFromPreflop,
  ensureClosedNonFoldStreet,
  filterGameModes,
  formatBoardCompact,
  getBrowserNodelockRequest,
  getCurrentStreetStatus,
  getDefaultPreflopLineForMode,
  holdemActorRole,
  inferPlayersCountFromGametype,
  matchesSampledPreflopSpot,
  normalizeBrowserSolve,
  normalizeRangeTextForCfr,
  normalizeSpotSolution,
  parseBoardCards,
  parseStudySearchParams,
  pickRandomFlopBoard,
  pickRandomNextBoardCard,
  simulateHandProgression,
  type ComboItem,
  type CustomSolveDraft,
  type FlopReportItem,
  type GameModeItem,
  type GameVariant,
  type GmfFilters,
  type NodelockEntry,
  type SavedSpotItem,
  type SpotSolutionModel,
  type StudyDataTab,
  type StudyMatrixView,
  type StudyTab,
  type StudyTabs,
  type StudyUrlParams,
} from './study-types.ts'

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

function supportsExactStudySolve(board: string, numOpponents: number, requireFullMatrix: boolean) {
  if (numOpponents !== 1 || requireFullMatrix) return false
  try {
    const cardCount = cards(board).length
    return cardCount === 4 || cardCount === 5
  } catch {
    return false
  }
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
const FILTER_CATEGORY_LABELS = new Map([
  ['同花听牌', '同花'],
  ['suited', '同花起手牌'],
  ['offsuit', '非同花起手牌'],
  ['high_card', '翻前高张'],
  ['connected', '其他起手牌'],
])

function formatStrategySource(spot: SpotSolutionModel): string {
  switch (spot.gtoLibrarySource) {
    case 'sampled_mccfr':
      return '策略来源：离线 GTO 数据库 · 多人翻前采样 MCCFR（近似）'
    case 'native_cfr':
      return '策略来源：离线 GTO 数据库 · 原生 CFR'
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
    const solver = spot.solverBackend === 'wasm_compact_dcfr'
      ? spot.street === 'turn' ? '转河 DCFR' : '河牌 DCFR'
      : spot.street === 'preflop' ? '翻前 CFR+（双人摊牌近似）'
        : numOpponents > 1 ? `单街 CFR+（${numOpponents + 1} 人近似）` : '单街 CFR+'
    const details = `${spot.iterations} 次迭代 · ${spot.elapsedMs}ms · Exploitability ${spot.exploitabilityBb100} bb/100`
    return `策略来源：浏览器实时求解 · ${solver}${coverage} · ${details}`
  }
  return spot.exactPrecomputed ? '策略来源：内置预计算示例' : '当前节点暂无策略'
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
    let chosenHand: string | null = null
    let matrixMetric: 'strategy' | 'ev' | 'eq' | 'eqr' = 'strategy'
    let matrixSearch = ''
    let highlightActionCode: string | null = null
    let loadingSpot = false
    let solvingCfr = false
    let solveProgress = 0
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
    let reportsRows: FlopReportItem[] = []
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
      precisionMode: 'fast',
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
      flushCfrProgressDom()
      if (nextStatus !== undefined) {
        ++requestSeq
        statusMessage = nextStatus
        void handle.update()
      }
    }

    let railLoadSeq = 0
    const scheduleAsyncRailLoad = () => {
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
    ) => {
      cancelActiveCfr()
      const seq = ++requestSeq
      const ctrl = new AbortController()
      cfrAbortController = ctrl
      loadingSpot = false
      solvingCfr = true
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
        statusMessage = `CFR 求解出错：${err instanceof Error ? err.message : String(err)}`
      } finally {
        if (seq === requestSeq) {
          if (cfrAbortController === ctrl) cfrAbortController = null
          solvingCfr = false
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
    ) => {
      if (isMultiwayPreflop()) return Promise.resolve()
      const req: CustomSolveDraft = {
        ...customDraft,
        ...(activeTab === 'custom' ? {} : DEFAULT_HOLDEM_SOLVE_RANGES),
        ...overrides,
        board: overrides?.board ?? (board || customDraft.board),
      }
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
      const requireFullMatrix = !useCustomRanges && Boolean(progression?.isMultiwayPreflop)
      const precisionMode = activeTab === 'custom' && supportsExactStudySolve(req.board, numOpponents ?? 1, requireFullMatrix)
        ? req.precisionMode
        : undefined
      let ranges: Pick<CustomSolveDraft, 'oopRange' | 'ipRange'> = req
      const estimateRanges = activeTab === 'custom' ? !useCustomRanges : meta?.estimateRanges
      if (progression && estimateRanges) {
        ranges = derivePostflopRangesFromPreflop(
          progression.preflop,
          meta?.actorPos ?? actorSeat ?? progression.currentActivePositions[0] ?? 'OOP',
          meta?.villainPos ?? progression.villainPos,
        )
        if (progression.street !== 'preflop' && precisionMode !== 'exact' &&
          (activeTab === 'custom' || progression.isMultiwayPreflop)) {
          const actorRange = req.actor === 'IP' ? 'ipRange' : 'oopRange'
          // Later entries replace the wildcard weight for hands in the estimated range.
          ranges[actorRange] = RANGE_COVERAGE_PREFIX + ranges[actorRange]
        }
      }
      const request: BrowserSolveRequest = previousRequest ?? {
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
        precisionMode,
        locks: req.locks,
        customActions: meta?.customActions,
      }
      return solveStudySpot(async (onProgress, signal) => {
        const res = await runBrowserCfrSolve(request, onProgress, { signal })
        return { ...normalizeBrowserSolve(res, spotMeta), browserSolveRequest: request }
      }, meta?.reason ?? '正在浏览器 Web Worker 中异步运行实时 CFR 求解…', meta?.cacheKeyToSave)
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

    const loadSpotSolution = async () => {
      if (typeof window === 'undefined') return
      const activePlayers = getActivePlayersCount()
      const depthNum = Number(depth) || 100
      const boardCards = parseBoardCards(board)
      if (boardCards.length === 0) {
        preflopActions = analyzePreflopActions(preflopActions, activePlayers, depthNum, gametype).normalized
        flopActions = ''
        turnActions = ''
        riverActions = ''
      } else {
        const normProg = simulateHandProgression({
          gametype,
          depth: depthNum,
          playersCount: activePlayers,
          preflopActions,
          flopActions,
          turnActions,
          riverActions,
          board,
        })
        flopActions = normProg.flop.normalized
        turnActions = boardCards.length >= 4 && normProg.flop.reason !== 'fold' ? normProg.turn.normalized : ''
        riverActions =
          boardCards.length >= 5 && normProg.flop.reason !== 'fold' && normProg.turn.reason !== 'fold'
            ? normProg.river.normalized
            : ''
      }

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

      const multiwayPreflop = boardCards.length === 0 && handProg.preflop.activePositions.length >= 3
      const multiwayPostflop = boardCards.length >= 3 && handProg.isMultiwayPreflop
      const callOrFoldOnly = handProg.preflop.readyForFlop && handProg.street !== 'preflop' &&
        handProg.facingBetBb > 0 && !handProg[handProg.street].canRaise
      const streetStatus = getCurrentStreetStatus({
        board,
        preflopActions,
        flopActions,
        turnActions,
        riverActions,
        playersCount: activePlayers,
        depth,
        gametype,
      })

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
      const locksKey = customDraft.locks.length
        ? customDraft.locks.map((l) => `${l.hand}:${JSON.stringify(l.probs)}`).join('|')
        : ''
      const cacheKey = `${gametype}|${depth}|${preflopActions}|${flopActions}|${turnActions}|${riverActions}|${historySpot}|${board}|${locksKey}`
      const solvePostflopNode = () => {
        const isCustom = activeTab === 'custom'
        const locked = customDraft.locks.length > 0
        const reason = locked
          ? `已应用 ${customDraft.locks.length} 个 Nodelock 节点锁 · Web Worker CFR 重算中…`
          : isCustom
            ? 'Custom AI Web Worker 计算中…'
            : '该分支超出预计算库覆盖范围，已自动切换浏览器 Web Worker CFR 求解…'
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

      if (activeTab === 'custom' && boardCards.length > 0) {
        await solvePostflopNode()
        return
      }

      const cached = spotCache.get(cacheKey)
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
      loadingSpot = true
      statusMessage = '正在查询预计算 GTO 决策库…'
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
        }
        if (seq !== requestSeq || handle.signal.aborted) return

        const librarySpot = data.found ? data.spot : null
        const precomputedUsable = librarySpot && customDraft.locks.length === 0 &&
          (!callOrFoldOnly || librarySpot.actions.every((action) => action.kind === 'fold' || action.kind === 'call')) &&
          (!multiwayPostflop || (librarySpot.actorPos === handProg.actorPos && hasCompletePostflopMatrix(librarySpot, board))) &&
          (multiwayPreflop || librarySpot.solverSource === 'sampled_mccfr'
            ? matchesSampledPreflopSpot(librarySpot, query, handProg.preflop)
            : true)

        if (precomputedUsable) {
          spot = normalizeSpotSolution(librarySpot)
          cacheSpot(cacheKey, spot)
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

        if (boardCards.length === 0) {
          if (multiwayPreflop) {
            loadingSpot = false
            statusMessage = '当前多人翻前节点暂无离线采样策略 · 仅预览行动'
            void handle.update()
            return
          }
          await solveStudySpot(
            (onProgress, signal) => computePreflopFallbackSpot(
              preflopParams,
              (request) => runBrowserCfrSolve(request, onProgress, { signal }),
            ),
            '离线 GTO 库未命中，正在浏览器运行翻前 CFR+…',
            cacheKey,
          )
          return
        }

        await solvePostflopNode()
      } catch (err) {
        if (seq !== requestSeq || handle.signal.aborted) return
        if (multiwayPostflop) {
          await solvePostflopNode()
          return
        }
        loadingSpot = false
        statusMessage = `加载决策点失败：${err instanceof Error ? err.message : String(err)}`
        void handle.update()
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
        let data = (await res.json()) as { rows: FlopReportItem[]; total: number }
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
          data = (await res.json()) as { rows: FlopReportItem[]; total: number }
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
      const isCustom = presetId === 'custom-river'
      const preset = isCustom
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
      if (locks === undefined) {
        ploLocks = []
        ploSpot = undefined
      }
      ploLoading = true
      ploStatus = isCustom || locks ? '正在浏览器中求解河牌…' : '正在加载预计算节点…'
      void handle.update()
      try {
        if (!isCustom && locks === undefined) {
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
          const res = await fetch(`${routes.workbenchApi.spotSolution.href()}?${q.toString()}`, { signal })
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          const data = (await res.json()) as { found: boolean; spot: unknown }
          if (signal.aborted) return
          if (data.found && data.spot) {
            ploSpot = normalizeSpotSolution(data.spot)
            ploStatus = ''
            return
          }
        }
        if (preset.street !== 'river') {
          ploStatus = presetId === 'pre-utg' ? '' : '预计算库暂无此节点。'
          return
        }
        const progression = simulateHandProgression(meta)
        const positions = progression.currentActivePositions
        const range = 'AAxx KKxx Broadway Rundown SuitedAx'
        const facingBetBb = progression.facingBetBb
        const request: BrowserSolveRequest = {
          variant: mode,
          precisionMode: 'exact',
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
        ploStatus = '正在浏览器中求解河牌…'
        void handle.update()
        const result = await runBrowserCfrSolve(request, undefined, { signal })
        if (signal.aborted) return
        ploSpot = normalizeBrowserSolve(result, meta)
        ploLocks = locks ?? []
        ploStatus = ''
      } catch (err) {
        if (signal.aborted || isCfrAbortError(err)) return
        ploStatus = `加载或求解失败：${err instanceof Error ? err.message : String(err)}`
      } finally {
        if (!signal.aborted) {
          ploAbortController = undefined
          ploLoading = false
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
      if (!isPlo && (spot.preflopActionPreview || spot.sampleEvidence)) return
      const actions = (isPlo ? ploSpot : spot)?.actions
      if (!actions?.length) return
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
      if (spot.preflopActionPreview || (isMultiwayPreflop() && !spot.sampleEvidence)) return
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
      <dialog
        class="rw-dialog"
        aria-label="公共牌选择器"
        mix={[
          attrs({ closedby: 'any' } as Record<string, string>),
          ref((el) => {
            boardDialog = el
          }),
          on('click', (e) => {
            handleDialogBackdropClick(e, () => closeTopLayerDialog(boardDialog))
          }),
          on('close', () => {
            if (boardOpen) {
              boardOpen = false
              void handle.update()
            }
          }),
        ]}
      >
        {boardOpen ? (
          <div class="w-[min(700px,96vw)] p-5 flex flex-col gap-3.5">
            <div class="flex items-center justify-between gap-2">
              <div class="flex flex-col gap-0.5">
                <h2 class="font-heading text-[17px] font-bold text-text-primary">选择公共牌 (Flop / Turn / River)</h2>
                <p class="text-[12px] text-primary-main font-medium" data-tst="board-picker-active-slot-label">
                  当前正在选择：第 {boardSlot + 1} 张公共牌（{['翻牌 1', '翻牌 2', '翻牌 3', '转牌', '河牌'][boardSlot] ?? '河牌'}）
                </p>
              </div>
              <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => closeTopLayerDialog(boardDialog))}>
                <WorkbenchIcon name="close" />
              </button>
            </div>
            <div class="grid grid-cols-5 gap-2">
              {['翻牌 1', '翻牌 2', '翻牌 3', '转牌', '河牌'].map((lbl, idx) => {
                const code = boardDraft[idx]
                const isActiveSlot = boardSlot === idx
                return (
                  <button
                    key={lbl}
                    type="button"
                    data-tst={`board-picker-slot-${idx}`}
                    aria-pressed={isActiveSlot}
                    class="rounded-lg border p-2 flex flex-col items-center gap-1 bg-paper-elevation3 transition-colors"
                    style={{
                      borderColor: isActiveSlot ? 'var(--palette-primary-main)' : 'rgba(255,255,255,0.1)',
                      background: isActiveSlot ? 'rgba(130,222,209,0.12)' : undefined,
                      boxShadow: isActiveSlot ? '0 0 0 1px rgba(130,222,209,0.35)' : undefined,
                    }}
                    disabled={idx > boardDraft.length}
                    mix={on('click', () => {
                      boardSlot = idx
                      void handle.update()
                    })}
                  >
                    <span class="text-[10px]" style={{ color: isActiveSlot ? 'var(--palette-primary-main)' : 'var(--palette-text-secondary)' }}>
                      第 {idx + 1} 张 · {lbl}
                    </span>
                    {code ? (
                      <CardMini rank={code[0]!} suit={code[1]! as 's' | 'h' | 'd' | 'c'} />
                    ) : (
                      <span class="text-[14px]" style={{ color: isActiveSlot ? 'var(--palette-primary-main)' : 'var(--palette-text-secondary)' }}>+</span>
                    )}
                  </button>
                )
              })}
            </div>

            <div class="overflow-x-auto">
              <div class="flex flex-col gap-1.5 min-w-[540px]" data-tst="board-picker-deck-grid">
                {SUITS.map((suit) => {
                  const suitBg =
                    suit === 's'
                      ? 'var(--clr-spades)'
                      : suit === 'h'
                        ? 'var(--clr-hearts)'
                        : suit === 'd'
                          ? 'var(--clr-diamonds)'
                          : 'var(--clr-clubs)'
                  const suitSym = suit === 's' ? '♠' : suit === 'h' ? '♥' : suit === 'd' ? '♦' : '♣'
                  return (
                    <div key={suit} class="grid gap-1" style={{ gridTemplateColumns: 'repeat(13, minmax(0, 1fr))' }}>
                      {RANKS_DESC.map((rank) => {
                        const code = `${rank}${suit}`
                        const usedElsewhere = boardDraft.some((c, i) => c === code && i !== boardSlot)
                        const isSelectedInSlot = boardDraft[boardSlot] === code
                        return (
                          <button
                            key={code}
                            type="button"
                            data-tst={`board-picker-card-${code}`}
                            disabled={usedElsewhere}
                            aria-label={`${rank}${suitSym}`}
                            aria-pressed={isSelectedInSlot}
                            class="h-9 rounded border font-bold text-[12px] text-white transition hover:brightness-110 disabled:opacity-25 disabled:cursor-not-allowed"
                            style={{
                              background: suitBg,
                              borderColor: isSelectedInSlot ? 'var(--palette-primary-main)' : 'rgba(255,255,255,0.14)',
                              boxShadow: isSelectedInSlot ? '0 0 0 1px var(--palette-primary-main)' : undefined,
                            }}
                            mix={on('click', () => {
                              const next = [...boardDraft]
                              next[boardSlot] = code
                              boardDraft = next
                              if (boardSlot < 4) boardSlot = Math.min(next.length, 4)
                              void handle.update()
                            })}
                          >
                            {rank}
                            {suitSym}
                          </button>
                        )
                      })}
                    </div>
                  )
                })}
              </div>
            </div>

            <div class="flex items-center justify-between pt-2">
              <div class="flex gap-2">
                <button
                  type="button"
                  class="rw-btn rw-btn-sm rw-btn-outline"
                  mix={on('click', () => {
                    if (boardDraft.length > 0) {
                      boardDraft = boardDraft.slice(0, -1)
                      boardSlot = Math.min(boardSlot, boardDraft.length)
                      void handle.update()
                    }
                  })}
                >
                  移除最后一张
                </button>
                <button
                  type="button"
                  class="rw-btn rw-btn-sm rw-btn-outline"
                  mix={on('click', () => {
                    boardDraft = []
                    boardSlot = 0
                    void handle.update()
                  })}
                >
                  {riverOnly ? '清空' : '清空 (查看翻前)'}
                </button>
              </div>
              <button
                type="button"
                class="rw-btn rw-btn-md rw-btn-primary"
                data-tst="board-picker-apply"
                disabled={riverOnly ? boardDraft.length !== 5 : boardDraft.length > 0 && boardDraft.length < 3}
                mix={on('click', applyBoardDraft)}
              >
                {riverOnly ? '求解河牌' : '应用公共牌'}
              </button>
            </div>
          </div>
        ) : null}
      </dialog>
    )

    const renderLockSliders = (
      actions: SpotSolutionModel['actions'],
      percentages: Record<string, number>,
      updatePercentage: (code: string, value: number) => void,
    ) => {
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
                  mix={on('input', (e) => {
                    updatePercentage(a.code, Number(e.currentTarget.value) || 0)
                    void handle.update()
                  })}
                />
                <span class="w-9 shrink-0 text-right tabular-nums">{pct}%</span>
              </label>
            )
          })}
        </div>
      )
    }

    const renderNodelockDialog = (actions: SpotSolutionModel['actions']) => {
      return (
        <dialog
          class="rw-dialog"
          aria-label="节点锁定编辑器"
          mix={[
            attrs({ closedby: 'any' } as Record<string, string>),
            ref((el) => {
              nodelockDialog = el
            }),
            on('click', (e) => {
              handleDialogBackdropClick(e, () => closeTopLayerDialog(nodelockDialog))
            }),
            on('close', () => {
              if (nodelockOpen) {
                nodelockOpen = false
                void handle.update()
              }
            }),
          ]}
        >
          {nodelockOpen ? (
            <div class="w-[min(460px,94vw)] p-5 flex flex-col gap-3.5">
              <div class="flex items-center justify-between">
                <h2 class="font-heading text-[17px] font-bold text-text-primary">
                  Nodelocking · 锁定 {lockEditHand}
                </h2>
                <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => closeTopLayerDialog(nodelockDialog))}>
                  <WorkbenchIcon name="close" />
                </button>
              </div>
              <p class="text-[12px] text-text-secondary">
                自定义 {lockEditHand} 的动作频率，提交后将在浏览器 Web Worker CFR 中实时重新求解其余手牌平衡！
              </p>
              {renderLockSliders(actions, lockEditProbs, (code, value) => { lockEditProbs = { ...lockEditProbs, [code]: value } })}
              <div class="flex justify-end gap-2 pt-2">
                <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', () => closeTopLayerDialog(nodelockDialog))}>
                  取消
                </button>
                <button type="button" class="rw-btn rw-btn-md rw-btn-primary" data-tst="study-apply-nodelock" mix={on('click', () => void applyNodelock(lockEditHand, lockEditProbs))}>
                  锁定并 CFR 重算
                </button>
              </div>
            </div>
          ) : null}
        </dialog>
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
              loading={ploLoading}
              status={ploStatus}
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
      const numOpponents = preflopAnalysis.readyForFlop ? Math.max(1, handProg.currentActivePositions.length - 1) : 1
      const requireFullMatrix = !useCustomRanges && handProg.isMultiwayPreflop
      const exactPrecisionAvailable = supportsExactStudySolve(customDraft.board, numOpponents, requireFullMatrix)
      const exactPrecisionSelected = exactPrecisionAvailable && customDraft.precisionMode === 'exact'
      const multiwayPreflop = boardCardsList.length === 0 && preflopAnalysis.activePositions.length >= 3
      const sampleEvidence = multiwayPreflop ? spot.sampleEvidence : undefined
      const actionPreview = Boolean(spot.preflopActionPreview)
      const showStrategyDetails = !actionPreview && (!multiwayPreflop || Boolean(sampleEvidence)) &&
        (boardCardsList.length > 0 || !preflopAnalysis.closed)
      const matrixDisplay = isRangeView ? 'ranges' : sampleEvidence && matrixMetric === 'eqr' ? 'strategy' : matrixMetric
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
      const quickNextCards =
        currentStreetStatus.needsNextStreetCard && currentStreetStatus.nextStreet !== 'flop'
          ? ['Ah', 'Kd', 'Qc', 'Js', '8h', '5d', '2c', '9s']
              .filter((c) => !boardCardsList.some((bc) => bc.code === c))
              .slice(0, 6)
          : []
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
      if (cachedGradSpot !== spot) {
        const nextGrads: Record<string, string> = {}
        const noActions = spot.actions.length === 0
        for (const h of grid) {
          const c = spot.matrix[h]
          if (c && c.reach > 0.005) {
            nextGrads[h] = noActions
              ? `linear-gradient(90deg, var(--clr-hero) ${(c.reach * 100).toFixed(1)}%, var(--palette-paper-elevation4) ${(c.reach * 100).toFixed(1)}%)`
              : buildMatrixGradient(c.probs, spot.actions)
          }
        }
        cachedGradients = nextGrads
        cachedGradSpot = spot
      }
      const selectedHand = chosenHand
      const chosenCell = selectedHand === null ? undefined : spot.matrix[selectedHand]
      const highlightedAction = spot.actions.find((action) => action.code === highlightActionCode)
      const isCellLocked = customDraft.locks.some((lock) => lock.hand === selectedHand)
      if (inlineLockDraft && (inlineLockDraft.spot !== spot || inlineLockDraft.hand !== selectedHand)) inlineLockDraft = undefined
      const lockPercentages = selectedHand === null ? {} : inlineLockDraft?.probs ?? getLockPercentages(spot, selectedHand, customDraft.locks)
      const lockTotal = Object.values(lockPercentages).reduce((sum, value) => sum + value, 0)
      const lockBusy = loadingSpot || solvingCfr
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

      return (
        <section
          id="study"
          data-view="study"
          class="rw-study-shell"
          aria-label="策略研究"
          style={appearanceVars}
        >
          <div class="rw-study-workspace items-start">
            <div class="rw-study-action-panel rw-surface flex flex-col min-w-0" data-tst="study-action-panel">
              {/* Top Spot Header Bar */}
              <div class="rw-spot-bar">
                <div class="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-tst="gmf_selector_opener"
                    class="rw-surface-2 flex items-center gap-2 px-2.5 py-1 text-[12px] hover:border-primary-main/40"
                    mix={on('click', () => {
                      gmfOpen = true
                      gmfDialog?.showModal()
                      void handle.update()
                    })}
                  >
                    <span
                      class="rw-badge-new"
                      style={{
                        borderColor:
                          activeModeObj.format === 'Cash'
                            ? 'var(--clr-cash)'
                            : activeModeObj.format === 'Mtt'
                              ? 'var(--clr-mtt)'
                              : activeModeObj.format === 'Spins'
                                ? 'var(--clr-spins)'
                                : 'var(--clr-husng)',
                        color:
                          activeModeObj.format === 'Cash'
                            ? 'var(--clr-cash)'
                            : activeModeObj.format === 'Mtt'
                              ? 'var(--clr-mtt)'
                              : activeModeObj.format === 'Spins'
                                ? 'var(--clr-spins)'
                                : 'var(--clr-husng)',
                      }}
                    >
                      {activeModeObj.format}
                    </span>
                    <strong class="text-text-primary">{activeModeObj.name}</strong>
                    <span class="rounded bg-paper-elevation4 px-1.5 py-0.5 text-[11px] font-semibold text-primary-main tabular-nums">
                      {depth}bb
                    </span>
                    <span class="text-[11px] text-text-secondary">改变 ▾</span>
                  </button>

                  {/* Board Card Picker Trigger */}
                  <button
                    type="button"
                    data-tst="board_picker_opener"
                    aria-label="选择公共牌"
                    class="flex items-center gap-1 rounded-md border border-white/10 bg-paper-elevation2 px-2 py-1 hover:border-primary-main/40"
                    mix={on('click', () => openBoardPicker())}
                  >
                    {boardCardsList.length > 0 ? (
                      boardCardsList.map((c) => <CardMini key={c.code} rank={c.rank} suit={c.suit} />)
                    ) : (
                      <span class="text-[11px] text-text-secondary px-1">翻前 · 选择公共牌 +</span>
                    )}
                  </button>

                  <button
                    type="button"
                    class="rw-btn rw-btn-sm rw-btn-outline"
                    mix={on('click', () => {
                      saveSpotStatus = ''
                      savedOpen = true
                      savedDialog?.showModal()
                      void handle.update()
                    })}
                  >
                    ★ 收藏场景 ({savedSpots.length})
                  </button>

                  {showDecisionDetails ? (
                    <button type="button" data-tst="study-export-range" class="rw-btn rw-btn-sm rw-btn-outline" mix={on('click', openRangeExport)}>
                      复制/导出范围
                    </button>
                  ) : null}
                </div>

                {customDraft.locks.length > 0 ? (
                  <span class="rw-badge-new border-[var(--clr-yellow)] text-[var(--clr-yellow)]">
                    已锁定 {customDraft.locks.length} 组
                  </span>
                ) : null}
                <div class="rw-study-solve-status" data-tst="study-solve-header">
                  <span role="status" data-tst="study-solve-status" class="min-w-0 break-words text-right text-text-secondary">
                    {statusMessage || formatStrategySource(spot)}
                  </span>
                  {!multiwayPreflop ? <div class="flex shrink-0 items-center gap-2">
                    <div
                      role="progressbar"
                      aria-label="浏览器求解进度"
                      aria-valuenow={displayedProgress}
                      class="rw-study-solve-progress"
                      style={{ '--study-solve-progress': `${displayedProgress}%` }}
                      mix={ref((el) => { cfrProgressBarEl = el })}
                    />
                    <span
                      class="w-8 text-right font-semibold text-primary-main tabular-nums"
                      aria-hidden="true"
                      data-tst="study-solve-progress-value"
                      mix={ref((el) => { cfrProgressPctEl = el })}
                    >
                      {`${displayedProgress}%`}
                    </span>
                    {solvingCfr ? (
                      <button
                        type="button"
                        data-tst="study-stop-solve"
                        class="rounded border border-white/15 px-1.5 py-0.5 text-[10px] text-text-secondary hover:border-white/30 hover:text-text-primary"
                        mix={on('click', () => cancelActiveCfr('已取消浏览器 CFR 求解'))}
                      >
                        停止
                      </button>
                    ) : null}
                  </div> : null}
                </div>

                {showDecisionDetails && !multiwayPreflop ? (
                  <div class="flex flex-wrap items-center gap-2">
                    <a href={practiceHref} data-tst="shrtbtn_practice_spot" class="rw-btn rw-btn-md rw-btn-primary">
                      练习这个场景
                    </a>
                  </div>
                ) : null}
              </div>

              {/* Horizontal Street & Action Decision Rail */}
              <div
                class="rw-action-rail"
                role="toolbar"
                aria-label="行动线历史"
                aria-orientation="horizontal"
                mix={[
                  ref((el) => {
                    railEl = el
                  }),
                  on('keydown', (e) => handleRailKeydown(e)),
                ]}
              >
                {/* Preflop Rail */}
                <div
                  class="rw-rail-street"
                  style={{ borderColor: spot.street === 'preflop' ? 'rgba(130,222,209,0.58)' : 'rgba(130,222,209,0.35)' }}
                >
                  <div class="text-[11px] font-semibold text-text-secondary px-1">翻前</div>
                  {preflopSteps.map((step) => (
                    <div key={step.id} class="rw-rail-node" data-active={step.active ? 'true' : 'false'}>
                      <div class="flex items-center justify-between gap-2 text-[11px]">
                        <strong class="text-text-primary">{step.pos}</strong>
                        <span class="text-text-secondary tabular-nums">{step.stackBb}</span>
                      </div>
                      <div class="flex flex-col gap-1">
                        {step.options.map((opt) => (
                          <button
                            key={opt.code}
                            type="button"
                            data-rail-btn="true"
                            data-action-code={opt.code}
                            class="rw-rail-action-pill"
                            data-picked={opt.picked ? 'true' : 'false'}
                            style={{ background: (step.active ? colorByCode[opt.code] : undefined) ?? getActionColorByKind(opt.kind) }}
                            mix={on('click', () => {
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
                            })}
                          >
                            <span>{opt.label}</span>
                            {opt.freq !== undefined ? <span>{(opt.freq * 100).toFixed(0)}%</span> : null}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                  {boardCardsList.length === 0 && preflopAnalysis.closed && preflopAnalysis.closeReason === 'fold' ? (
                    <span
                      data-tst="preflop-closed-pill"
                      class="rounded px-2 py-1 text-[11px] font-semibold shrink-0"
                      style={{
                        background: 'rgba(167,167,177,0.16)',
                        color: 'var(--palette-text-secondary)',
                        border: '1px solid rgba(255,255,255,0.1)',
                      }}
                    >
                      弃牌结束
                    </span>
                  ) : null}
                </div>

                {/* Flop Rail */}
                {flopSteps.length > 0 ? (
                  <div
                    class="rw-rail-street"
                    style={{ borderColor: spot.street === 'flop' ? 'rgba(130,222,209,0.58)' : 'rgba(130,222,209,0.35)' }}
                  >
                    <div class="flex flex-col gap-1 pr-1">
                      <span class="text-[11px] font-semibold text-primary-main">翻牌 · {flopPotBb}bb</span>
                      <div class="flex gap-1">
                        {boardCardsList.slice(0, 3).map((c) => (
                          <CardMini key={c.code} rank={c.rank} suit={c.suit} />
                        ))}
                      </div>
                    </div>
                    {flopSteps.map((step) => (
                      <div key={step.id} class="rw-rail-node" data-active={step.active ? 'true' : 'false'}>
                        <div class="flex items-center justify-between gap-2 text-[11px]">
                          <strong class="text-text-primary">{step.pos}</strong>
                          <span class="tabular-nums text-[var(--clr-player_oop)]">{step.stackBb}bb</span>
                        </div>
                        {step.options.map((opt) => (
                          <button
                            key={opt.code}
                            type="button"
                            data-rail-btn="true"
                            data-action-code={opt.code}
                            class="rw-rail-action-pill"
                            data-picked={opt.picked ? 'true' : 'false'}
                            style={{ background: colorByCode[opt.code] ?? getActionColorByKind(opt.kind) }}
                            mix={on('click', () => {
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
                            })}
                          >
                            <span>{opt.label}</span>
                            {opt.freq !== undefined ? <span>{(opt.freq * 100).toFixed(0)}%</span> : null}
                          </button>
                        ))}
                      </div>
                    ))}
                    {flopAnalysis.reason === 'fold' ? (
                      <span
                        data-tst="flop-closed-pill"
                        class="rounded px-2 py-1 text-[11px] font-semibold shrink-0"
                        style={{
                          background: 'rgba(167,167,177,0.16)',
                          color: 'var(--palette-text-secondary)',
                          border: '1px solid rgba(255,255,255,0.1)',
                        }}
                      >
                        弃牌结束
                      </span>
                    ) : null}
                  </div>
                ) : null}

                {/* Turn Rail */}
                {turnSteps.length > 0 ? (
                  <div
                    class="rw-rail-street"
                    style={{ borderColor: spot.street === 'turn' ? 'rgba(130,222,209,0.58)' : 'rgba(130,222,209,0.35)' }}
                  >
                    <div class="flex flex-col gap-1 pr-1">
                      <span class="text-[11px] font-semibold text-primary-main">转牌 · {turnPotBb}bb</span>
                      {boardCardsList[3] ? <CardMini rank={boardCardsList[3].rank} suit={boardCardsList[3].suit} /> : null}
                    </div>
                    {turnSteps.map((step) => (
                      <div key={step.id} class="rw-rail-node" data-active={step.active ? 'true' : 'false'}>
                        <div class="flex items-center justify-between gap-2 text-[11px]">
                          <strong class="text-text-primary">{step.pos}</strong>
                          <span class="text-text-secondary tabular-nums">{step.stackBb}bb</span>
                        </div>
                        {step.options.map((opt) => (
                          <button
                            key={opt.code}
                            type="button"
                            data-rail-btn="true"
                            data-action-code={opt.code}
                            class="rw-rail-action-pill"
                            data-picked={opt.picked ? 'true' : 'false'}
                            style={{ background: colorByCode[opt.code] ?? getActionColorByKind(opt.kind) }}
                            mix={on('click', () => {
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
                            })}
                          >
                            <span>{opt.label}</span>
                            {opt.freq !== undefined ? <span>{(opt.freq * 100).toFixed(0)}%</span> : null}
                          </button>
                        ))}
                      </div>
                    ))}
                    {turnAnalysis.reason === 'fold' ? (
                      <span
                        data-tst="turn-closed-pill"
                        class="rounded px-2 py-1 text-[11px] font-semibold shrink-0"
                        style={{
                          background: 'rgba(167,167,177,0.16)',
                          color: 'var(--palette-text-secondary)',
                          border: '1px solid rgba(255,255,255,0.1)',
                        }}
                      >
                        弃牌结束
                      </span>
                    ) : null}
                  </div>
                ) : null}

                {/* River Rail */}
                {riverSteps.length > 0 ? (
                  <div
                    class="rw-rail-street"
                    style={{ borderColor: spot.street === 'river' ? 'rgba(130,222,209,0.58)' : 'rgba(130,222,209,0.35)' }}
                  >
                    <div class="flex flex-col gap-1 pr-1">
                      <span class="text-[11px] font-semibold text-primary-main">河牌 · {riverPotBb}bb</span>
                      {boardCardsList[4] ? <CardMini rank={boardCardsList[4].rank} suit={boardCardsList[4].suit} /> : null}
                    </div>
                    {riverSteps.map((step) => (
                      <div key={step.id} class="rw-rail-node" data-active={step.active ? 'true' : 'false'}>
                        <div class="flex items-center justify-between gap-2 text-[11px]">
                          <strong class="text-text-primary">{step.pos}</strong>
                          <span class="text-text-secondary tabular-nums">{step.stackBb}bb</span>
                        </div>
                        {step.options.map((opt) => (
                          <button
                            key={opt.code}
                            type="button"
                            data-rail-btn="true"
                            data-action-code={opt.code}
                            class="rw-rail-action-pill"
                            data-picked={opt.picked ? 'true' : 'false'}
                            style={{ background: colorByCode[opt.code] ?? getActionColorByKind(opt.kind) }}
                            mix={on('click', () => {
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
                            })}
                          >
                            <span>{opt.label}</span>
                            {opt.freq !== undefined ? <span>{(opt.freq * 100).toFixed(0)}%</span> : null}
                          </button>
                        ))}
                      </div>
                    ))}
                    {riverAnalysis.closed && riverAnalysis.reason === 'fold' ? (
                      <span
                        data-tst="river-closed-pill"
                        class="rounded px-2 py-1 text-[11px] font-semibold shrink-0"
                        style={{
                          background: 'rgba(167,167,177,0.16)',
                          color: 'var(--palette-text-secondary)',
                          border: '1px solid rgba(255,255,255,0.1)',
                        }}
                      >
                        弃牌结束
                      </span>
                    ) : null}
                  </div>
                ) : null}

                {/* Deal Next Street Card / Street Completion Runout Bar */}
                {currentStreetStatus.needsNextStreetCard && currentStreetStatus.nextStreet === 'flop' ? (
                  <div
                    data-tst="deal-flop-runout-bar"
                    class="rw-rail-street rw-rail-runout shrink-0"
                    style={{ borderColor: 'rgba(130,222,209,0.45)', background: 'rgba(130,222,209,0.08)' }}
                  >
                    <span class="text-[11px] font-bold text-primary-main whitespace-nowrap text-center">发出翻牌 (Deal Flop)</span>
                    <button
                      type="button"
                      data-rail-btn="true"
                      data-tst="btn-pick-flop-cards"
                      class="rw-btn rw-btn-sm rw-btn-primary w-full justify-center"
                      mix={on('click', () => openBoardPicker(0))}
                    >
                      指定翻牌…
                    </button>
                    <button
                      type="button"
                      data-rail-btn="true"
                      data-tst="btn-deal-random-flop"
                      class="rw-btn rw-btn-sm rw-btn-outline w-full justify-center"
                      mix={on('click', () => dealRandomFlop())}
                    >
                      🎲 随机发出翻牌
                    </button>
                  </div>
                ) : currentStreetStatus.needsNextStreetCard && currentStreetStatus.nextStreet === 'turn' ? (
                  <div
                    data-tst="deal-turn-runout-bar"
                    class="rw-rail-street rw-rail-runout shrink-0"
                    style={{ borderColor: 'rgba(130,222,209,0.45)', background: 'rgba(130,222,209,0.08)' }}
                  >
                    <span class="text-[11px] font-bold text-primary-main whitespace-nowrap text-center">发出转牌 (Deal Turn)</span>
                    <button
                      type="button"
                      data-rail-btn="true"
                      data-tst="btn-pick-turn-card"
                      class="rw-btn rw-btn-sm rw-btn-primary w-full justify-center"
                      mix={on('click', () => openBoardPicker(3))}
                    >
                      指定转牌…
                    </button>
                    <button
                      type="button"
                      data-rail-btn="true"
                      data-tst="btn-deal-random-turn"
                      class="rw-btn rw-btn-sm rw-btn-outline w-full justify-center"
                      mix={on('click', () => dealNextStreetCard())}
                    >
                      🎲 随机发出转牌
                    </button>
                  </div>
                ) : currentStreetStatus.needsNextStreetCard && currentStreetStatus.nextStreet === 'river' ? (
                  <div
                    data-tst="deal-river-runout-bar"
                    class="rw-rail-street rw-rail-runout shrink-0"
                    style={{ borderColor: 'rgba(130,222,209,0.45)', background: 'rgba(130,222,209,0.08)' }}
                  >
                    <span class="text-[11px] font-bold text-primary-main whitespace-nowrap text-center">发出河牌 (Deal River)</span>
                    <button
                      type="button"
                      data-rail-btn="true"
                      data-tst="btn-pick-river-card"
                      class="rw-btn rw-btn-sm rw-btn-primary w-full justify-center"
                      mix={on('click', () => openBoardPicker(4))}
                    >
                      指定河牌…
                    </button>
                    <button
                      type="button"
                      data-rail-btn="true"
                      data-tst="btn-deal-random-river"
                      class="rw-btn rw-btn-sm rw-btn-outline w-full justify-center"
                      mix={on('click', () => dealNextStreetCard())}
                    >
                      🎲 随机发出河牌
                    </button>
                  </div>
                ) : currentStreetStatus.isHandComplete ? (
                  <div
                    data-tst="hand-complete-rail-bar"
                    class="rw-rail-street shrink-0"
                    style={{ borderColor: 'rgba(255,255,255,0.16)' }}
                  >
                    <span class="text-[11px] font-semibold text-text-secondary whitespace-nowrap">
                      {currentStreetStatus.reason === 'fold' ? '弃牌结束 · 本手完结' : '摊牌结算 · 本手完结'}
                    </span>
                    <button
                      type="button"
                      data-rail-btn="true"
                      class="rw-btn rw-btn-sm rw-btn-outline"
                      mix={on('click', () => rewindLastStreetAction())}
                    >
                      ↩ 回退
                    </button>
                  </div>
                ) : null}
              </div>

            </div>

            <div class="flex flex-col gap-2.5 min-w-0" data-tst="study-controls">
              <div class="rw-surface flex flex-col min-w-0">
                {sampleEvidence ? (
                  <details class="border-b border-white/10 px-3 py-2 text-[11px] text-text-secondary" data-tst="study-sampled-evidence">
                    <summary class="cursor-pointer text-text-primary">采样依据 · {sampleEvidence.livePositions.join(' / ')}</summary>
                    <dl class="grid gap-1 pt-2">
                      <div><dt class="inline font-semibold">后续模型 </dt><dd class="inline">{sampleEvidence.continuation}</dd></div>
                      <div><dt class="inline font-semibold">范围来源 </dt><dd class="inline">{sampleEvidence.rangeSource}</dd></div>
                      <div><dt class="inline font-semibold">种子 </dt><dd class="inline">{sampleEvidence.seeds.join(', ')}</dd></div>
                      <div><dt class="inline font-semibold">训练 / 评估迭代 </dt><dd class="inline">{sampleEvidence.trainingIterations} / {sampleEvidence.evaluationIterations}</dd></div>
                      <div><dt class="inline font-semibold">采样 NashConv </dt><dd class="inline">{sampleEvidence.sampledNashConvBb100} bb/100</dd></div>
                      <div class="break-all"><dt class="inline font-semibold">模型 SHA-256 </dt><dd class="inline">{sampleEvidence.modelSha256}</dd></div>
                    </dl>
                  </details>
                ) : null}

                {/* Strategy and range matrix */}
                <div class="rw-matrix-wrap rw-study-matrix">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex flex-wrap items-center gap-1.5" data-tst="matrix-action-summary">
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
                              mix={on('click', () => {
                                highlightActionCode = activeHighlight ? null : a.code
                                void handle.update()
                              })}
                            >
                              <span class="h-2.5 w-2.5 rounded-xs" style={{ background: clr }} />
                              <span class="text-text-primary">{a.label}</span>
                              {spot.heroRangeCount > 0 && frequency !== undefined ? (
                                <span data-tst={`matrix-action-frequency-${a.code}`} style={{ color: clr }}>
                                  {(frequency * 100).toFixed(1)}%
                                </span>
                              ) : null}
                            </button>
                          )
                        })
                      )}
                    </div>
                  </div>

                  <div class="rw-study-matrix-body">
                    {/* 13x13 GTO Grid */}
                    <div
                      class="rw-matrix-13x13 rw-matrix-13x13--square"
                      role="group"
                      aria-label={showStrategyDetails ? '169 手牌策略矩阵' : '169 手牌矩阵（暂无策略）'}
                      mix={showStrategyDetails ? on('click', (e) => {
                        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-hand]')
                        const hand = btn?.dataset.hand
                        if (!hand) return
                        chosenHand = hand === chosenHand ? null : hand
                        inlineLockDraft = undefined
                        void handle.update()
                      }) : undefined}
                    >
                      {grid.map((hand) => {
                        if (!showStrategyDetails) {
                          return <div key={hand} data-hand={hand} class="rw-matrix-cell"><span>{hand}</span></div>
                        }
                        const cell = spot.matrix[hand]
                        const reach = cell?.reach ?? 0
                        const reachPct = reach * 100
                        const hasStrategy = (cell?.combos ?? 0) > 0
                        const probs = cell?.probs ?? {}
                        const matches = cellMatchesFilters(hand)
                        const locked = Boolean(cell?.locked || customDraft.locks.some((l) => l.hand === hand))
                        const bg = !hasStrategy
                          ? 'var(--palette-paper-elevation3)'
                          : isRangeView || spot.actions.length === 0
                            ? `linear-gradient(90deg, var(--clr-hero) ${(reach * 100).toFixed(1)}%, var(--palette-paper-elevation4) ${(reach * 100).toFixed(1)}%)`
                            : highlightedAction
                              ? `linear-gradient(90deg, ${colorByCode[highlightedAction.code] ?? 'var(--clr-R1)'} ${((probs[highlightedAction.code] ?? 0) * 100).toFixed(1)}%, var(--palette-paper-elevation4) ${((probs[highlightedAction.code] ?? 0) * 100).toFixed(1)}%)`
                              : cachedGradients[hand] ?? buildMatrixGradient(probs, spot.actions)

                        const subMetric = !hasStrategy ? '—' : isRangeView || spot.actions.length === 0
                          ? reachPct > 0 && reachPct < 0.01 ? '<0.01%' : `${Number(reachPct.toFixed(reachPct < 1 ? 2 : 0))}%`
                          : matrixDisplay === 'ev'
                            ? `${cell ? cell.ev.toFixed(2) : '—'}`
                            : matrixDisplay === 'eq'
                              ? `${cell ? (cell.eq * 100).toFixed(0) + '%' : '—'}`
                              : matrixDisplay === 'eqr'
                                ? `${cell ? (cell.eqr * 100).toFixed(0) + '%' : '—'}`
                                : cell
                                  ? cell.ev >= 0
                                    ? `+${cell.ev.toFixed(1)}`
                                    : cell.ev.toFixed(1)
                                  : '—'

                        return (
                          <button
                            key={hand}
                            type="button"
                            data-hand={hand}
                            class="rw-matrix-cell"
                            aria-pressed={chosenHand === hand}
                            style={{
                              background: bg,
                              opacity: matches ? (hasStrategy ? 1 : 0.4) : 0.22,
                            }}
                          >
                            <span>{locked ? `${hand} 🔒` : hand}</span>
                            <small class="tabular-nums">{subMetric}</small>
                          </button>
                        )
                      })}
                    </div>
                    {showStrategyDetails ? <div class="rw-study-matrix-controls flex min-w-0 flex-col gap-5">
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
                          ).filter(([metric]) => !sampleEvidence || metric !== 'eqr').map(([m, lbl]) => (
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
                      <div class="flex flex-col gap-2 text-[12px]" role="group" aria-label="节点锁定" data-tst="study-inline-nodelock">
                        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-semibold text-text-primary">
                          <span>节点锁定</span>
                          {selectedHand === null ? null : <span class="text-primary-main">{selectedHand}{isCellLocked ? ' · 已锁定' : ''}</span>}
                        </div>
                        {sampleEvidence ? (
                          <p class="text-text-secondary">多人翻前采样策略暂不支持节点锁定</p>
                        ) : selectedHand === null ? (
                          <p class="text-text-secondary">在矩阵中选择一手牌</p>
                        ) : spot.actions.length === 0 ? (
                          <p class="text-text-secondary">当前节点没有可锁定的动作</p>
                        ) : !handInRange ? (
                          <p class="text-text-secondary">此手牌暂无已求解策略</p>
                        ) : (
                          <fieldset class="flex min-w-0 flex-col gap-2 border-0 p-0" disabled={lockBusy} aria-label={`${selectedHand} 动作频率`}>
                            {renderLockSliders(spot.actions, lockPercentages, (code, value) => {
                              inlineLockDraft = { spot, hand: selectedHand, probs: { ...(inlineLockDraft?.probs ?? lockPercentages), [code]: value } }
                            })}
                            {inlineLockDraft && lockTotal !== 100 ? (
                              <p class="text-text-secondary">合计 {lockTotal}% · 应用时按比例归一化</p>
                            ) : null}
                            <div class="flex flex-wrap gap-1.5">
                              <button type="button" class="rw-btn rw-btn-sm rw-btn-primary" data-tst="study-apply-nodelock" disabled={lockTotal === 0} mix={on('click', () => void applyNodelock(selectedHand, lockPercentages))}>
                                锁定并重算
                              </button>
                              {inlineLockDraft ? (
                                <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" mix={on('click', () => {
                                  inlineLockDraft = undefined
                                  void handle.update()
                                })}>
                                  重置
                                </button>
                              ) : null}
                              {isCellLocked ? (
                                <button type="button" class="rw-btn rw-btn-sm rw-btn-secondary" data-tst="study-remove-nodelock" mix={on('click', () => {
                                  inlineLockDraft = undefined
                                  void removeNodelock(selectedHand)
                                })}>
                                  解锁
                                </button>
                              ) : null}
                            </div>
                          </fieldset>
                        )}
                      </div>
                      <div class="rw-study-hand-filters flex flex-col gap-2 text-[12px]" data-tst="study-section-filters">
                        <span class="text-[13px] font-semibold text-text-primary">手牌筛选</span>
                        <input
                          type="search"
                          value={matrixSearch}
                          placeholder="搜索手牌 (AK)…"
                          aria-label="搜索矩阵手牌"
                          class="h-6 w-28 max-w-full rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-[11px] text-text-primary outline-none focus:border-primary-main"
                          mix={on('input', (e) => {
                            matrixSearch = e.currentTarget.value
                            void handle.update()
                          })}
                        />
                        <div>
                          <div class="text-[11px] text-text-secondary mb-1">成牌类别筛选</div>
                          <div class="flex flex-wrap gap-1">
                            <button
                              type="button"
                              class="rw-filter-pill h-6 px-2 text-[11px]"
                              data-tst="study-all-made-categories"
                              aria-pressed={filterMadeCat === 'all'}
                              mix={on('click', () => {
                                filterMadeCat = 'all'
                                void handle.update()
                              })}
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
                                mix={on('click', () => {
                                  filterMadeCat = filterMadeCat === cat ? 'all' : cat
                                  void handle.update()
                                })}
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
                                mix={on('click', () => {
                                  filterDrawCat = filterDrawCat === d ? 'all' : d
                                  void handle.update()
                                })}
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
                                mix={on('click', () => {
                                  filterSuit = s
                                  void handle.update()
                                })}
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                      {!multiwayPreflop ? <div class="flex min-w-0 flex-col gap-2 text-[12px]" role="group" aria-label="自定义设置" data-tst="study-custom-settings">
                        <span class="text-[13px] font-semibold text-text-primary">自定义设置</span>
                        <div class="grid grid-cols-2 gap-2">
                          <label class="flex flex-col gap-1">
                            <span class="text-text-secondary">公共牌 (Board)</span>
                            <input
                              type="text"
                              data-tst="study-custom-board"
                              value={customDraft.board}
                              class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                              mix={on('input', (e) => {
                                customDraft = { ...customDraft, board: e.currentTarget.value }
                                void handle.update()
                              })}
                            />
                          </label>
                          <label class="flex flex-col gap-1">
                            <span class="text-text-secondary">底池 (bb)</span>
                            <input
                              type="number"
                              step="0.5"
                              value={String(customDraft.pot)}
                              class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                              mix={on('input', (e) => {
                                customDraft = { ...customDraft, pot: Math.max(1, Number(e.currentTarget.value) || 14.5) }
                                void handle.update()
                              })}
                            />
                          </label>
                          <label class="flex flex-col gap-1">
                            <span class="text-text-secondary">有效筹码 (bb)</span>
                            <input
                              type="number"
                              step="1"
                              value={String(customDraft.stack)}
                              class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                              mix={on('input', (e) => {
                                customDraft = { ...customDraft, stack: Math.max(2, Number(e.currentTarget.value) || 23) }
                                void handle.update()
                              })}
                            />
                          </label>
                          <label class="flex flex-col gap-1">
                            <span class="text-text-secondary">行动方 (Actor)</span>
                            <select
                              class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary"
                              mix={on('change', (e) => {
                                customDraft = { ...customDraft, actor: e.currentTarget.value === 'IP' ? 'IP' : 'OOP' }
                                void handle.update()
                              })}
                            >
                              <option value="OOP" selected={customDraft.actor === 'OOP'}>OOP 先手</option>
                              <option value="IP" selected={customDraft.actor === 'IP'}>IP 后手</option>
                            </select>
                          </label>
                          <label class="flex flex-col gap-1">
                            <span class="text-text-secondary">下注尺度 (% Pot)</span>
                            <input
                              type="text"
                              value={betSizesText}
                              class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                              mix={on('input', (e) => {
                                betSizesText = e.currentTarget.value
                                void handle.update()
                              })}
                            />
                          </label>
                          <label class="flex flex-col gap-1">
                            <span class="text-text-secondary">面对下注 (bb)</span>
                            <input
                              type="number"
                              step="0.5"
                              value={String(customDraft.facingBetBb)}
                              class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                              mix={on('input', (e) => {
                                customDraft = { ...customDraft, facingBetBb: Math.max(0, Number(e.currentTarget.value) || 0) }
                                void handle.update()
                              })}
                            />
                          </label>
                        </div>

                        <label class="flex flex-col gap-1 text-[12px]">
                          <span class="text-text-secondary">求解精度</span>
                          <select
                            data-tst="custom-solve-precision"
                            aria-describedby="study-custom-precision-help"
                            class="h-8 w-full min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary"
                            mix={on('change', (e) => {
                              customDraft = { ...customDraft, precisionMode: e.currentTarget.value === 'exact' ? 'exact' : 'fast' }
                              void handle.update()
                            })}
                          >
                            <option value="fast" selected={!exactPrecisionSelected}>极速单街 (Fast)</option>
                            <option value="exact" disabled={!exactPrecisionAvailable} selected={exactPrecisionSelected}>
                              精确跨街 (Turn + River DCFR)
                            </option>
                          </select>
                          <span id="study-custom-precision-help" class="text-text-secondary">
                            {exactPrecisionAvailable
                              ? '精确模式支持双人转牌与河牌。宽范围使用代表组合，转牌会为这些组合求解所有合法河牌及后续下注。'
                              : numOpponents > 1
                                ? '多人底池使用单街 CFR 近似。'
                                : requireFullMatrix
                                  ? '多人底池的自动范围使用单街近似以覆盖所有合法手牌。手动设置范围后可选择双人转牌或河牌精确模式。'
                                  : '精确跨街适用于双人转牌和河牌。请在公共牌输入框填入 4 张或 5 张牌。'}
                          </span>
                        </label>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={useCustomRanges}
                          data-tst="study-custom-ranges-toggle"
                          class="flex items-center gap-2 self-start text-text-primary"
                          mix={on('click', () => {
                            useCustomRanges = !useCustomRanges
                            void handle.update()
                          })}
                        >
                          <span class="rw-study-range-switch" aria-hidden="true" />
                          自定义范围
                        </button>
                        {useCustomRanges ? (
                          <div class="grid grid-cols-1 gap-2" data-tst="study-custom-range-fields">
                            <label class="flex flex-col gap-1">
                              <span class="text-text-secondary">OOP Range</span>
                              <input
                                type="text"
                                value={customDraft.oopRange}
                                class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                                mix={on('input', (e) => {
                                  customDraft = { ...customDraft, oopRange: e.currentTarget.value }
                                  void handle.update()
                                })}
                              />
                            </label>
                            <label class="flex flex-col gap-1">
                              <span class="text-text-secondary">IP Range</span>
                              <input
                                type="text"
                                value={customDraft.ipRange}
                                class="h-8 min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                                mix={on('input', (e) => {
                                  customDraft = { ...customDraft, ipRange: e.currentTarget.value }
                                  void handle.update()
                                })}
                              />
                            </label>
                          </div>
                        ) : (
                          <span class="text-text-secondary">
                            按翻前行动估算双方范围。{!exactPrecisionSelected && `极速模式下，行动方的其余合法组合以 ${UNMODELED_COMBO_WEIGHT * 100}% 权重参与求解。`}
                          </span>
                        )}

                        {customDraft.locks.length > 0 ? (
                          <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span class="text-text-secondary">当前已锁定节点</span>
                            {customDraft.locks.map((l) => (
                              <span
                                key={l.hand}
                                class="inline-flex items-center gap-1.5 rounded border border-[var(--clr-yellow)] px-2 py-0.5 bg-paper-elevation3"
                              >
                                <strong>🔒 {l.hand}</strong>
                                <button
                                  type="button"
                                  class="text-text-secondary hover:text-text-primary"
                                  aria-label={`解锁 ${l.hand}`}
                                  mix={on('click', () => {
                                    void removeNodelock(l.hand)
                                  })}
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        ) : null}
                        <div class="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            data-tst="cfr_solve_btn"
                            class="rw-btn rw-btn-sm rw-btn-primary"
                            mix={on('click', () => {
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
                            })}
                          >
                            <span
                              mix={ref((el) => {
                                cfrSolveBtnLabelEl = el
                              })}
                            >
                              {solvingCfr ? `求解中 ${solveProgress}% · 重新解算` : '运行浏览器 CFR 解算'}
                            </span>
                          </button>
                          {view === 'custom' ? (
                            <button
                              type="button"
                              data-tst="study-return-to-library"
                              class="rw-btn rw-btn-sm rw-btn-outline"
                              mix={on('click', () => {
                                activeTab = customMatrixView
                                customDraft = { ...customDraft, locks: [] }
                                syncBrowserUrl(activeTab)
                                void loadSpotSolution()
                              })}
                            >
                              返回常规求解
                            </button>
                          ) : null}
                        </div>
                      </div> : null}
                    </div> : null}
                  </div>
                </div>
              </div>
            </div>

            {/* Right Inspector Panel */}
            <aside class="rw-study-inspector flex flex-col gap-2.5 min-w-0">
              {/* Top Inspector: Live Poker Table */}
              <div class="rw-surface p-3 flex flex-col gap-2.5" data-tst="study-poker-table-panel">
                <StudyPokerTable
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
                    <div class="flex flex-col gap-2">
                      <div class="rw-data-table-wrap">
                        <table class="rw-data-table">
                          <thead>
                            <tr>
                              <th>牌力类别</th>
                              <th>类型</th>
                              <th>组合数</th>
                              <th>占比</th>
                              <th>策略条</th>
                              {spot.actions.map((a) => (
                                <th key={a.code} style={{ color: colorByCode[a.code] }}>{a.label}</th>
                              ))}
                              <th>EQ</th>
                              <th>EV</th>
                            </tr>
                          </thead>
                          <tbody>
                            {spot.breakdown.map((row) => (
                              <tr key={`${row.group}-${row.category}`}>
                                <td class="font-semibold text-text-primary">{row.category}</td>
                                <td class="rw-breakdown-kind" data-kind={row.group}>{row.group === 'made' ? '成牌' : '听牌'}</td>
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
                                  <td>{(row.eq * 100).toFixed(1)}%</td>
                                  <td class="text-primary-main font-semibold">{row.ev.toFixed(2)}</td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : dataTab === 'reports' ? (
                    <div class="flex flex-col gap-2">
                      <div class="flex flex-col gap-2" data-tst="study-report-filters">
                        <div class="flex flex-wrap items-center gap-2">
                          <input
                            type="search"
                            value={reportSearch}
                            placeholder="按牌面筛选 (如 AsKd / 7h)…"
                            aria-label="筛选翻牌面"
                            class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-3 text-[12px] text-text-primary outline-none focus:border-primary-main"
                            mix={on('input', (e) => {
                              reportSearch = e.currentTarget.value
                              void handle.update()
                            })}
                          />
                          <label class="flex items-center gap-1.5 text-[12px] text-text-secondary">
                            排序
                            <select
                              class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary"
                              mix={on('change', (e) => {
                                reportSortBy = e.currentTarget.value as typeof reportSortBy
                                void loadAggregatedReports()
                              })}
                            >
                              {REPORT_COLUMNS.map(([key, label]) => (
                                <option key={key} value={key} selected={reportSortBy === key}>{label}</option>
                              ))}
                            </select>
                          </label>
                          <button
                            type="button"
                            class="rw-filter-pill"
                            aria-label={reportSortDir === 'asc' ? '升序，切换为降序' : '降序，切换为升序'}
                            mix={on('click', () => {
                              reportSortDir = reportSortDir === 'asc' ? 'desc' : 'asc'
                              void loadAggregatedReports()
                            })}
                          >
                            {reportSortDir === 'asc' ? '↑ 升序' : '↓ 降序'}
                          </button>
                        </div>
                        <div class="flex flex-wrap items-center gap-1.5">
                          {(
                            [
                              ['all', '全部翻牌'],
                              ['25', '子集 25'],
                              ['49', '子集 49'],
                              ['85', '子集 85'],
                            ] as const
                          ).map(([sub, lbl]) => (
                            <button
                              key={sub}
                              type="button"
                              class="rw-filter-pill"
                              style={reportSubset === sub ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                              mix={on('click', () => {
                                reportSubset = sub
                                void loadAggregatedReports()
                              })}
                            >
                              {lbl}
                            </button>
                          ))}
                          {(
                            [
                              ['unpaired', '高牌'],
                              ['paired', '配对'],
                            ] as const
                          ).map(([pc, lbl]) => (
                            <button
                              key={pc}
                              type="button"
                              class="rw-filter-pill"
                              style={reportPairClass === pc ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                              mix={on('click', () => {
                                reportPairClass = reportPairClass === pc ? 'all' : pc
                                void loadAggregatedReports()
                              })}
                            >
                              {lbl}
                            </button>
                          ))}
                          {(
                            [
                              ['rainbow', '彩虹面'],
                              ['flush_draw', '同花听牌'],
                              ['monotone', '单色面'],
                            ] as const
                          ).map(([sc, lbl]) => (
                            <button
                              key={sc}
                              type="button"
                              class="rw-filter-pill"
                              style={reportSuitClass === sc ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                              mix={on('click', () => {
                                reportSuitClass = reportSuitClass === sc ? 'all' : sc
                                void loadAggregatedReports()
                              })}
                            >
                              {lbl}
                            </button>
                          ))}
                          {(
                            [
                              ['connected', '连接面'],
                              ['oesd', 'OESD'],
                            ] as const
                          ).map(([cc, lbl]) => (
                            <button
                              key={cc}
                              type="button"
                              class="rw-filter-pill"
                              style={reportConnClass === cc ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                              mix={on('click', () => {
                                reportConnClass = reportConnClass === cc ? 'all' : cc
                                void loadAggregatedReports()
                              })}
                            >
                              {lbl}
                            </button>
                          ))}
                          <select
                            aria-label="高牌筛选"
                            class="h-[30px] rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-[12px] text-text-primary"
                            mix={on('change', (e) => {
                              reportHighCard = e.currentTarget.value
                              void loadAggregatedReports()
                            })}
                          >
                            <option value="all" selected={reportHighCard === 'all'}>全部高牌</option>
                            {RANKS_DESC.map((r) => (
                              <option key={r} value={r} selected={reportHighCard === r}>{r} 高牌面</option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div class="rw-data-table-wrap max-h-[540px] overflow-y-auto">
                        <table class="rw-data-table">
                          <thead>
                            <tr>
                              {REPORT_COLUMNS.map(([key, label]) => (
                                <th key={key} scope="col" aria-sort={reportSortBy === key ? (reportSortDir === 'asc' ? 'ascending' : 'descending') : undefined}>
                                  {label}
                                </th>
                              ))}
                              <th>动作分布条</th>
                            </tr>
                          </thead>
                          <tbody>
                            {reportsLoading ? (
                              <tr>
                                <td colspan={8} class="text-center text-text-secondary py-6">
                                  正在加载聚合翻牌报告…
                                </td>
                              </tr>
                            ) : visibleReportRows.length === 0 ? (
                              <tr>
                                <td colspan={8} class="text-center text-text-secondary py-6">没有符合筛选条件的翻牌报告</td>
                              </tr>
                            ) : (
                              visibleReportRows.map((row) => {
                                const cs = parseBoardCards(row.flop)
                                const chk = row.actionFreqs.X ?? row.actionFreqs.check ?? 0
                                const b33 = row.actionFreqs.B33 ?? 0
                                const b75 = row.actionFreqs.B75 ?? 0
                                const b125 = row.actionFreqs.B125 ?? 0
                                const betTot = Math.max(0, 1 - chk)
                                return (
                                  <tr
                                    key={row.id}
                                    class="cursor-pointer"
                                    mix={on('click', () => {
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
                                    })}
                                  >
                                    <td>
                                      <button type="button" class="inline-flex items-center gap-1" aria-label={`打开翻牌 ${row.flop}`}>
                                        {cs.map((c) => (
                                          <CardMini key={c.code} rank={c.rank} suit={c.suit} />
                                        ))}
                                      </button>
                                    </td>
                                    <td class="text-[var(--clr-X)]">{(chk * 100).toFixed(1)}%</td>
                                    <td class="text-[var(--clr-R1)]">{(betTot * 100).toFixed(1)}%</td>
                                    <td>{row.oopEq.toFixed(1)}%</td>
                                    <td>{row.ipEq.toFixed(1)}%</td>
                                    <td class="text-primary-main">{row.oopEv.toFixed(2)}</td>
                                    <td>{row.ipEv.toFixed(2)}</td>
                                    <td class="min-w-[140px]">
                                      <div class="flex h-2.5 w-full overflow-hidden rounded-sm">
                                        <span style={{ width: `${b125 * 100}%`, background: 'var(--clr-R3)' }} />
                                        <span style={{ width: `${b75 * 100}%`, background: 'var(--clr-R2)' }} />
                                        <span style={{ width: `${b33 * 100}%`, background: 'var(--clr-R1)' }} />
                                        <span style={{ width: `${chk * 100}%`, background: 'var(--clr-X)' }} />
                                      </div>
                                    </td>
                                  </tr>
                                )
                              })
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    <div class="rw-inspector-grid">
                      <div class="rw-inspector-col">
                        <div class="flex flex-1 min-h-0 flex-col gap-1.5 text-[12px] tabular-nums" data-tst="study-section-hands">
                          <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px]">
                            <div class="flex items-center gap-1.5 min-w-0">
                              <span class="font-semibold text-text-primary shrink-0">手牌</span>
                              <span class="text-text-secondary truncate">
                                {sampleEvidence && !spot.combos.length
                                  ? '采样策略按手牌类别显示'
                                  : showExactCombos ? `${selectedHand} 精确组合` : `共 ${filteredCombos.length} 个组合`}
                              </span>
                            </div>
                            {selectedHand !== null ? (
                              <button
                                type="button"
                                data-tst="study-hand-list-scope"
                                class="shrink-0 text-primary-main hover:underline"
                                mix={on('click', () => {
                                  showOnlyChosenCombos = !showOnlyChosenCombos
                                  void handle.update()
                                })}
                              >
                                {showExactCombos ? '查看范围组合' : `仅看 ${selectedHand}`}
                              </button>
                            ) : null}
                          </div>

                          <div class="rw-study-hand-list flex flex-col gap-1.5" role="region" aria-label="手牌组合" tabIndex={0} data-tst="study-hand-list">
                            {filteredCombos.length === 0 ? (
                              <div class="rw-surface-2 px-3 py-4 text-center text-[11px] text-text-secondary">
                                没有符合筛选条件的组合
                              </div>
                            ) : filteredCombos.map((row) => (
                              <div
                                key={row.combo}
                                class="rw-surface-2 px-2 py-1.5 grid grid-cols-[auto_minmax(32px,1fr)_auto_auto] gap-1.5 items-center text-[11px]"
                              >
                                <div class="flex items-center gap-0.5 shrink-0">
                                  <CardMini rank={row.combo[0]!} suit={row.combo[1]! as 's' | 'h' | 'd' | 'c'} />
                                  <CardMini rank={row.combo[2]!} suit={row.combo[3]! as 's' | 'h' | 'd' | 'c'} />
                                </div>
                                <div class="h-2 rounded-sm overflow-hidden" style={{ background: buildMatrixGradient(row.probs, spot.actions) }} />
                                <span class="text-text-secondary whitespace-nowrap">EQ {(row.eq * 100).toFixed(0)}%</span>
                                <span class="text-primary-main text-right font-semibold whitespace-nowrap">EV {row.ev.toFixed(2)}</span>
                              </div>
                            ))}
                          </div>
                        </div>

                      </div>

                      <div class="rw-inspector-col">
                        <div class="flex flex-col gap-2 text-[12px] tabular-nums" data-tst="study-section-summary">
                          <div class="text-[11px] font-semibold text-text-primary">总结</div>
                          <div class={sampleEvidence ? 'grid grid-cols-2 gap-1.5' : 'grid grid-cols-3 gap-1.5'}>
                            <div class="rw-surface-2 p-2 text-center">
                              <div class="text-[10px] text-text-secondary">平均 EV</div>
                              <strong class="text-[13px] text-primary-main">{spot.avgEv.toFixed(2)} bb</strong>
                            </div>
                            <div class="rw-surface-2 p-2 text-center">
                              <div class="text-[10px] text-text-secondary">平均 Equity</div>
                              <strong class="text-[13px] text-text-primary">{(spot.avgEq * 100).toFixed(1)}%</strong>
                            </div>
                            {sampleEvidence ? null : (
                              <div class="rw-surface-2 p-2 text-center">
                                <div class="text-[10px] text-text-secondary">平均 EQR</div>
                                <strong class="text-[13px] text-text-primary">{(spot.avgEqr * 100).toFixed(0)}%</strong>
                              </div>
                            )}
                          </div>
                          <div class="rw-surface-2 p-2.5 flex flex-col gap-1 text-[11px]">
                            <div class="flex justify-between gap-2">
                              <span class="text-text-secondary">Hero 组合 ({spot.actorPos})</span>
                              <strong>{spot.heroRangeCount}</strong>
                            </div>
                            <div class="flex justify-between gap-2">
                              {sampleEvidence ? (
                                <>
                                  <span class="text-text-secondary">底池内玩家</span>
                                  <strong>{sampleEvidence.livePositions.join(' / ')}</strong>
                                </>
                              ) : (
                                <>
                                  <span class="text-text-secondary">Villain 组合 ({spot.villainPos})</span>
                                  <strong>{spot.villainRangeCount}</strong>
                                </>
                              )}
                            </div>
                            {selectedHand !== null ? (
                              <div class="flex justify-between gap-2">
                                <span class="text-text-secondary">当前 ({selectedHand})</span>
                                <span class="text-primary-main">
                                  {handInRange && chosenCell
                                    ? `EV ${chosenCell.ev.toFixed(2)} · EQ ${(chosenCell.eq * 100).toFixed(1)}%`
                                    : '暂无已求解策略'}
                                </span>
                              </div>
                            ) : null}
                          </div>
                        </div>

                        <div class="flex flex-col gap-1.5 text-[12px] tabular-nums pt-3 border-t border-white/10" data-tst="study-section-blockers">
                          <div class="text-[11px] font-semibold text-text-primary">阻断牌 · Blockers</div>
                          <div class="rw-data-table-wrap">
                            <table class="rw-data-table">
                              <thead>
                                <tr>
                                  <th>单牌</th>
                                  <th>弃牌 Δ</th>
                                  <th>继续 Δ</th>
                                  <th>EV 偏移</th>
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
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div> : null}
            </aside>
          </div>

          {/* Local solver catalog */}
          <dialog
            class="rw-dialog"
            data-tst="floating_gmf_selector"
            aria-label="选择解算结果库"
            mix={[
              attrs({ closedby: gmfPinned ? 'closerequest' : 'any' } as Record<string, string>),
              ref((el) => {
                gmfDialog = el
              }),
              on('click', (e) => {
                if (!gmfPinned) handleDialogBackdropClick(e, () => closeTopLayerDialog(gmfDialog))
              }),
              on('close', () => {
                if (gmfOpen) {
                  gmfOpen = false
                  void handle.update()
                }
              }),
            ]}
          >
            {!initializedBrowser || gmfOpen ? (
            <div class="w-[min(980px,96vw)] max-h-[88vh] overflow-y-auto p-5 flex flex-col gap-3.5">
              {/* Modal Header: Title + 4 Toggles */}
              <div class="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div class="flex items-center gap-2">
                  <strong class="text-[14px] font-bold text-text-primary">浏览本地解算库</strong>
                </div>

                <div class="flex flex-wrap items-center gap-2 text-[11px]">
                  {(
                    [
                      ['启用历史重置', gmfResetHistory, () => { gmfResetHistory = !gmfResetHistory }],
                      ['显示预览', gmfShowPreview, () => { gmfShowPreview = !gmfShowPreview }],
                      ['在单独的窗口打开', gmfOpenWindow, () => { gmfOpenWindow = !gmfOpenWindow }],
                      ['固定', gmfPinned, () => { gmfPinned = !gmfPinned }],
                    ] as const
                  ).map(([lbl, active, toggle]) => (
                    <button
                      key={lbl}
                      type="button"
                      class="rw-filter-pill"
                      aria-pressed={active}
                      style={active ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                      mix={on('click', () => {
                        toggle()
                        void handle.update()
                      })}
                    >
                      {lbl}
                    </button>
                  ))}
                  <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => closeTopLayerDialog(gmfDialog))}>
                    <WorkbenchIcon name="close" />
                  </button>
                </div>
              </div>

              <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div class="flex items-center gap-2">
                  <span class="text-[12px] font-semibold text-primary-main tabular-nums">
                    共匹配 {matchingModes.length} 个解算方案
                  </span>
                  <button
                    type="button"
                    class="rw-filter-pill"
                    aria-pressed={gmfOnlyStarred}
                    style={gmfOnlyStarred ? 'border-color:var(--clr-yellow);color:var(--clr-yellow)' : undefined}
                    mix={on('click', () => {
                      gmfOnlyStarred = !gmfOnlyStarred
                      void handle.update()
                    })}
                  >
                    ★ 只显示已标星(收藏)
                  </button>
                  <button
                    type="button"
                    class="rw-filter-pill"
                    mix={on('click', () => {
                      gmfFilters = defaultGmfFilters()
                      gmfSearch = ''
                      gmfOnlyStarred = false
                      void handle.update()
                    })}
                  >
                    重置筛选
                  </button>
                </div>
                <div class="flex items-center gap-2">
                  <input
                    type="search"
                    value={gmfSearch}
                    placeholder="搜索解算库配置…"
                    aria-label="搜索解算结果库"
                    class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-2.5 text-[12px] text-text-primary outline-none focus:border-primary-main"
                    mix={on('input', (e) => {
                      gmfSearch = e.currentTarget.value
                      void handle.update()
                    })}
                  />
                  <div class="rw-toggle-group">
                    <button
                      type="button"
                      class="rw-toggle-btn h-[26px] px-2 text-[11px]"
                      aria-pressed={gmfViewMode === 'table'}
                      mix={on('click', () => {
                        gmfViewMode = 'table'
                        void handle.update()
                      })}
                    >
                      列表
                    </button>
                    <button
                      type="button"
                      class="rw-toggle-btn h-[26px] px-2 text-[11px]"
                      aria-pressed={gmfViewMode === 'grid'}
                      mix={on('click', () => {
                        gmfViewMode = 'grid'
                        void handle.update()
                      })}
                    >
                      网格
                    </button>
                  </div>
                </div>
              </div>

              <details class="rw-surface-2 p-3">
                <summary class="cursor-pointer font-semibold text-text-primary">筛选解算库</summary>
                <div class="flex flex-col gap-3 pt-3">
                  <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12px]">
                    {/* Format */}
                    <div class="flex flex-col gap-1.5">
                      <span class="text-[11px] text-text-secondary">赛制 · Format</span>
                      <div class="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          class="rw-filter-pill"
                          style={gmfFilters.format === 'all' ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                          mix={on('click', () => {
                            gmfFilters = { ...gmfFilters, format: 'all' }
                            void handle.update()
                          })}
                        >
                          全部
                        </button>
                        {GMF_FORMATS.map((f) => (
                          <button
                            key={f.value}
                            type="button"
                            class="rw-filter-pill"
                            style={gmfFilters.format === f.value ? `border-color:${f.color};color:${f.color}` : undefined}
                            mix={on('click', () => {
                              gmfFilters = { ...gmfFilters, format: f.value, gameType: 'all', stackBb: 'all' }
                              void handle.update()
                            })}
                          >
                            <span class="h-2 w-2 rounded-full" style={{ background: f.color }} />
                            <span>{f.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Type */}
                    <div class="flex flex-col gap-1.5">
                      <span class="text-[11px] text-text-secondary">类型 · Game Type</span>
                      <div class="flex flex-wrap gap-1">
                        {(gmfFilters.format === 'Mtt' ? GMF_MTT_TYPES : GMF_CASH_TYPES).map((t) => (
                          <button
                            key={t.value}
                            type="button"
                            class="rw-filter-pill"
                            style={gmfFilters.gameType === t.value ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                            mix={on('click', () => {
                              gmfFilters = { ...gmfFilters, gameType: t.value }
                              void handle.update()
                            })}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Players + Postflop */}
                    <div class="flex flex-col gap-1.5">
                      <span class="text-[11px] text-text-secondary">玩家人数 · Players</span>
                      <div class="flex flex-wrap gap-1">
                        {GMF_PLAYERS.map((p) => (
                          <button
                            key={String(p.value)}
                            type="button"
                            class="rw-filter-pill"
                            style={gmfFilters.players === p.value ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                            mix={on('click', () => {
                              gmfFilters = { ...gmfFilters, players: p.value }
                              void handle.update()
                            })}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div class="flex flex-col gap-1.5">
                      <span class="text-[11px] text-text-secondary">翻后策略树 · Postflop Sizes</span>
                      <div class="flex flex-wrap gap-1.5">
                        {(
                          [
                            ['all', '全部', false],
                            ['SingleSize', 'Single Size', true],
                            ['MultiSize', 'Multi Size', false],
                          ] as const
                        ).map(([val, lbl, isNew]) => (
                          <button
                            key={val}
                            type="button"
                            class="rw-filter-pill"
                            style={gmfFilters.postflop === val ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                            mix={on('click', () => {
                              gmfFilters = { ...gmfFilters, postflop: val }
                              void handle.update()
                            })}
                          >
                            <span>{lbl}</span>
                            {isNew ? <span class="rw-badge-new">新的</span> : null}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Effective Stacks */}
                  <div class="flex flex-col gap-1.5">
                    <span class="text-[11px] text-text-secondary">有效筹码 (bb)</span>
                    <div class="flex flex-wrap gap-1">
                      <button
                        type="button"
                        class="rw-filter-pill"
                        style={gmfFilters.stackBb === 'all' ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                        mix={on('click', () => {
                          gmfFilters = { ...gmfFilters, stackBb: 'all' }
                          void handle.update()
                        })}
                      >
                        随机的
                      </button>
                      {(gmfFilters.format === 'Mtt' ? GMF_MTT_STACKS : GMF_CASH_STACKS).map((bb) => (
                        <button
                          key={bb}
                          type="button"
                          class="rw-filter-pill tabular-nums"
                          style={gmfFilters.stackBb === bb ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                          mix={on('click', () => {
                            gmfFilters = { ...gmfFilters, stackBb: bb }
                            void handle.update()
                          })}
                        >
                          {bb === 72 && gmfFilters.format === 'Mtt' ? '72+' : bb}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Preflop + Stakes + Open Size + Cash Drop */}
                  <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12px]">
                    <div class="flex flex-col gap-1.5">
                      <span class="text-[11px] text-text-secondary">翻前复杂度 · Preflop</span>
                      <div class="flex flex-wrap gap-1">
                        {GMF_PREFLOP_STYLES.map((s) => (
                          <button
                            key={s.value}
                            type="button"
                            class="rw-filter-pill"
                            style={gmfFilters.preflopStyle === s.value ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                            mix={on('click', () => {
                              gmfFilters = { ...gmfFilters, preflopStyle: s.value }
                              void handle.update()
                            })}
                          >
                            {s.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div class="flex flex-col gap-1.5">
                      <span class="text-[11px] text-text-secondary">游戏级别 · Stakes / Rake</span>
                      <div class="flex flex-wrap gap-1">
                        {GMF_STAKES.map((st) => (
                          <button
                            key={st}
                            type="button"
                            class="rw-filter-pill"
                            style={gmfFilters.stakes === st ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                            mix={on('click', () => {
                              gmfFilters = { ...gmfFilters, stakes: st }
                              void handle.update()
                            })}
                          >
                            {st === 'all' ? '随机的' : st}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div class="flex flex-col gap-1.5">
                      <span class="text-[11px] text-text-secondary">开池尺度 · Open Size</span>
                      <div class="flex flex-wrap gap-1">
                        {GMF_OPEN_SIZES.map((op) => (
                          <button
                            key={op}
                            type="button"
                            class="rw-filter-pill"
                            style={gmfFilters.openSize === op ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                            mix={on('click', () => {
                              gmfFilters = { ...gmfFilters, openSize: op }
                              void handle.update()
                            })}
                          >
                            {op === 'all' ? '随机的' : op}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div class="flex flex-col gap-1.5">
                      <span class="text-[11px] text-text-secondary">Cash Drop</span>
                      <div class="flex flex-wrap gap-1">
                        {GMF_CASH_DROPS.map((cd) => (
                          <button
                            key={cd.value}
                            type="button"
                            class="rw-filter-pill"
                            style={gmfFilters.cashDrop === cd.value ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                            mix={on('click', () => {
                              gmfFilters = { ...gmfFilters, cashDrop: cd.value }
                              void handle.update()
                            })}
                          >
                            {cd.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </details>

                  {gmfViewMode === 'grid' ? (
                    <div class="grid grid-cols-1 md:grid-cols-3 gap-2 max-h-[260px] overflow-y-auto">
                      {matchingModes.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          class="rw-surface-2 p-3 text-left flex flex-col gap-1 hover:border-primary-main/50"
                          style={m.id === gametype ? 'border-color:var(--palette-primary-main)' : undefined}
                          mix={on('click', () => selectGameMode(m))}
                        >
                          <div class="flex items-center justify-between text-[11px]">
                            <span class="rw-badge-new">{m.format}</span>
                            <span class="text-primary-main font-semibold tabular-nums">{m.stackBb}bb</span>
                          </div>
                          <strong class="text-[12px] text-text-primary">{m.name}</strong>
                          <span class="text-[11px] text-text-secondary">
                            {m.players}Max · {m.treeStyle} · {m.stakes} · {m.openSize}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div class="rw-data-table-wrap max-h-[260px] overflow-y-auto">
                      <table class="rw-data-table">
                        <thead>
                          <tr>
                            <th>收藏</th>
                            <th>赛制</th>
                            <th>名称</th>
                            <th>
                              <button
                                type="button"
                                mix={on('click', () => {
                                  gmfSortBy = 'stackBb'
                                  gmfSortDir = gmfSortDir === 'desc' ? 'asc' : 'desc'
                                  void handle.update()
                                })}
                              >
                                筹码深度 {gmfSortBy === 'stackBb' ? (gmfSortDir === 'desc' ? '↓' : '↑') : ''}
                              </button>
                            </th>
                            <th>策略树</th>
                            <th>级别</th>
                            <th>开池</th>
                            <th>节点数</th>
                          </tr>
                        </thead>
                        <tbody>
                          {matchingModes.map((m) => {
                            const starred = gmfStarredIds.has(m.id)
                            return (
                              <tr
                                key={m.id}
                                class="cursor-pointer"
                                style={m.id === gametype ? 'background:rgba(130,222,209,0.08)' : undefined}
                              >
                                <td>
                                  <button
                                    type="button"
                                    aria-label={`收藏 ${m.name}`}
                                    style={{ color: starred ? 'var(--clr-yellow)' : undefined }}
                                    mix={on('click', (e) => {
                                      e.stopPropagation()
                                      const next = new Set(gmfStarredIds)
                                      if (next.has(m.id)) next.delete(m.id)
                                      else next.add(m.id)
                                      gmfStarredIds = next
                                      void handle.update()
                                    })}
                                  >
                                    {starred ? '★' : '☆'}
                                  </button>
                                </td>
                                <td><span class="rw-badge-new">{m.format}</span></td>
                                <td>
                                  <button
                                    type="button"
                                    class="font-semibold text-text-primary hover:text-primary-main text-left"
                                    mix={on('click', () => selectGameMode(m))}
                                  >
                                    {m.name}
                                  </button>
                                </td>
                                <td class="text-primary-main font-semibold">{m.stackBb}bb</td>
                                <td>{m.treeStyle}</td>
                                <td>{m.stakes}</td>
                                <td>{m.openSize}</td>
                                <td>{m.nodeCount}</td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
            </div>
            ) : null}
          </dialog>

          {renderBoardPicker(false)}

          {/* ==================== SAVED SPOTS MODAL ==================== */}
          <dialog
            class="rw-dialog"
            aria-label="收藏的场景"
            mix={[
              attrs({ closedby: 'any' } as Record<string, string>),
              ref((el) => {
                savedDialog = el
              }),
              on('click', (e) => {
                handleDialogBackdropClick(e, () => closeTopLayerDialog(savedDialog))
              }),
              on('close', () => {
                if (savedOpen) {
                  savedOpen = false
                  void handle.update()
                }
              }),
            ]}
          >
            {savedOpen ? (
            <div class="w-[min(540px,94vw)] p-5 flex flex-col gap-3">
              <div class="flex items-center justify-between">
                <h2 class="font-heading text-[17px] font-bold text-text-primary">保存与载入场景 · Saved Spots</h2>
                <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => closeTopLayerDialog(savedDialog))}>
                  <WorkbenchIcon name="close" />
                </button>
              </div>
              <div class="flex gap-2">
                <input
                  type="text"
                  value={saveSpotName}
                  placeholder="输入场景名称（如 CO vs BB 3bet Ts7h3s）…"
                  class="h-9 flex-1 rounded-sm border border-white/10 bg-paper-elevation4 px-3 text-[12px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
                  mix={on('input', (e) => {
                    saveSpotName = e.currentTarget.value
                    void handle.update()
                  })}
                />
                <button type="button" class="rw-btn rw-btn-md rw-btn-primary" mix={on('click', () => void saveCurrentSpot())}>
                  保存当前场景
                </button>
              </div>
              {saveSpotStatus ? <p role="status" class="text-[12px] text-primary-main">{saveSpotStatus}</p> : null}
              <div class="flex flex-col gap-1.5 max-h-[260px] overflow-y-auto">
                {savedSpots.length === 0 ? (
                  <p class="text-[12px] text-text-secondary py-4 text-center">暂无已保存的场景。</p>
                ) : (
                  savedSpots.map((sp) => (
                    <div key={sp.id} class="rw-surface-2 p-2.5 flex items-center justify-between gap-2 text-[12px]">
                      <button
                        type="button"
                        class="text-left flex-1 hover:text-primary-main"
                        mix={on('click', () => {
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
                        })}
                      >
                        <strong class="block text-text-primary">{sp.name}</strong>
                        <span class="text-[11px] text-text-secondary">{sp.gametype} · {sp.depth}bb</span>
                      </button>
                      <button
                        type="button"
                        class="rw-btn rw-btn-sm rw-btn-outline"
                        mix={on('click', () => void deleteSavedSpot(sp.id))}
                      >
                        删除
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
            ) : null}
          </dialog>

          {/* ==================== RANGE COPY / EXPORT MODAL ==================== */}
          <dialog
            class="rw-dialog"
            aria-label="导出手牌范围"
            mix={[
              attrs({ closedby: 'any' } as Record<string, string>),
              ref((el) => {
                exportDialog = el
              }),
              on('click', (e) => {
                handleDialogBackdropClick(e, () => closeTopLayerDialog(exportDialog))
              }),
              on('close', () => {
                if (exportOpen) {
                  exportOpen = false
                  void handle.update()
                }
              }),
            ]}
          >
            {exportOpen ? (
            <div class="w-[min(520px,94vw)] p-5 flex flex-col gap-3">
              <div class="flex items-center justify-between">
                <h2 class="font-heading text-[17px] font-bold text-text-primary">
                  {spot.combos.length ? `导出已列出的组合 (${exportCount} Combos)` : `导出起手牌范围 (${exportCount} 类)`}
                </h2>
                <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => closeTopLayerDialog(exportDialog))}>
                  <WorkbenchIcon name="close" />
                </button>
              </div>
              <textarea
                readOnly
                rows={6}
                value={exportText}
                aria-label="导出的范围文本"
                class="w-full rounded-sm border border-white/10 bg-paper-elevation4 p-2.5 text-[11px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
              />
              <div class="flex items-center justify-between">
                <span class="text-[12px] text-primary-main">{copyToast}</span>
                <button
                  type="button"
                  class="rw-btn rw-btn-md rw-btn-primary"
                  mix={on('click', async () => {
                    const ok = await copyClassicRange(
                      exportText,
                      typeof navigator !== 'undefined' ? navigator.clipboard : undefined,
                    )
                    copyToast = ok ? '✓ 已复制到剪贴板！' : '请全选上方文本框手动复制。'
                    void handle.update()
                  })}
                >
                  复制到剪贴板
                </button>
              </div>
            </div>
            ) : null}
          </dialog>

        </section>
      )
    }
  },
)

function getActionColorByKind(kind: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin'): string {
  if (kind === 'fold') return 'var(--clr-F)'
  if (kind === 'call') return 'var(--clr-C)'
  if (kind === 'check') return 'var(--clr-X)'
  if (kind === 'allin') return 'var(--clr-R4)'
  return 'var(--clr-R1)'
}
