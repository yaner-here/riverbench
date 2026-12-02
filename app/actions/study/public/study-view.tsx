import type { RailStep, RailStepOption } from './study-types.ts'
/**
 * Remix 3 client entry for RiverBench Study Solution Browser, Custom AI CFR,
 * Aggregated Flop Reports, and PLO.
 *
 * Uses a built-in game mode catalog, optional offline data from /game-modes/, /solutions/spot-solution/,
 * /solutions/aggregated-reports/, /solutions/saved-spots/
 * and client-side Web Worker CFR (`runBrowserCfrSolve`) for Custom AI, fallback spots, and Nodelocking.
 */
import { clientEntry, on, ref } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'

import { cards, cardText, grid, handClass, parseRange } from '../../../data/public/poker.js'
import { isCfrAbortError, runBrowserCfrSolve, type BrowserSolveRequest } from '../../../data/public/solver-client.ts'
import type { GtoFlopReportRow, GtoGameMode, GtoSpotPayload, ComboItem, SpotAction } from '../../../data/public/gto-library-types.ts'
import type { FullTreeAlgorithm, FullTreeBudget, StudySeatRanges } from '../../../data/public/full-tree.ts'
import { routes, spotSolutionSearchParams } from '../../../routes.ts'
import { closeTopLayerDialog } from '../../../ui/public/dialog-utils.ts'
import type { LocaleCode } from '../../../ui/public/i18n.ts'
import { LocaleScope, watchLocale } from '../../../ui/public/locale-scope.tsx'

import { routeHref } from '../../../ui/public/navigation.tsx'
import { appearanceKey, parseAppearance } from '../../../ui/public/settings-model.ts'
import { copyClassicRange, studyRangeExport } from './range-export.ts'
import { formatStudySpotExport, type StudyWasmRun } from './study-spot-export.ts'
import {
  DEFAULT_GAME_MODES,
  PLO_SOLVED_SPOT_PRESETS,
  withOfflineGameModes,
} from './study-gmf.ts'
import { PloStudyView } from './study-subpages.tsx'
import { formatStrategySource, studyCopy, studySampledProgressLabel } from './study-copy.ts'
import { studyPloCopy } from './study-plo-copy.ts'
import { studyGameModeName } from './study-game-mode-copy.ts'
import { PokerTable } from '../../../ui/public/poker-table.tsx'
import {
  SUITS,
  analyzePreflopActions,
  analyzeStreetActions,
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
  type HandProgressionState,
} from '../../../data/public/hand-progression.ts'
import {
  actionColorMap,
  buildActionRailNodes,
  buildMatrixGradient,
  buildTableSeatsState,
  createClosedSpotState,
  createStudySpotPreview,
  defaultGmfFilters,
  filterGameModes,
  getBrowserNodelockRequest,
  normalizeBrowserSolve,
  normalizeRangeTextForCfr,
  normalizeSpotSolution,
  type CustomSolveDraft,
  type GmfFilters,
  type NodelockEntry,
  type SavedSpotItem,
} from './study-types.ts'
import {
  buildPracticeTrainerHref,
  buildStudyQueryString,
  getDefaultPreflopLineForMode,
  getStudyGameModeDestination,
  parseStudySearchParams,
  type GameVariant,
  type StudyDataTab,
  type StudyMatrixView,
  type StudyTab,
  type StudyUrlParams,
} from './study-url.ts'
import { computePreflopFallbackSpot, matchesSampledPreflopSpot } from '../../../data/public/preflop-spot.ts'
import type { SpotSolutionModel } from '../../../data/public/spot-solution.ts'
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
import { StudyRangeSettingsDialog } from './study-range-settings-dialog.tsx'
import { defaultStudyHoldemRange, studyRangeOverview, type StudyRangesByStreet } from './study-range-overview.tsx'
import { StudyBreakdown, StudyHandInspector } from './study-inspector-panels.tsx'
import { StudyFlopReports, type StudyFlopReportSortKey } from './study-flop-reports.tsx'
import { StudyGameModeDialog, type GameModeOption } from './study-game-mode-dialog.tsx'
import { StudySolverSettingsDialog } from './study-solver-settings-dialog.tsx'
import { estimateStudyPreflopRanges, projectStudyPostflopRanges } from './study-postflop-ranges.ts'
import { cashStudyRake } from '../../../data/public/cash-study-rake.ts'
import { NL25_LIMP_PROFILE, NL25_SB_COMPLETE_PROFILE } from '../../../data/public/nl25-game-modes.ts'
import { solveStudyFullTree } from './study-full-tree.ts'
import { solveStudyPloSpot } from './study-plo-solver.ts'
import {
  fullTreeAlgorithm, studyLiveMethod, parseStudySolverSettings, postflopBrowserMethod, postflopNashConvTarget,
  STUDY_SOLVER_SETTINGS_KEY, type StudySolverSettings, type StudyStreet,
} from './study-solver-settings.ts'

const STUDY_DATA_TABS = ['overview', 'breakdown', 'reports'] as const

const DEFAULT_HOLDEM_SOLVE_RANGES = {
  oopRange: 'QQ+,AKs,AKo,AQs,AJs,KQs,QJs,JTs,T9s,98s,77,33',
  ipRange: 'JJ+,AKs,AKo,AQs,AQo,KQs,QJs,JTs,T9s,98s,87s,66',
}

function boardStreet(cardCount: number): StudyStreet {
  return cardCount >= 5 ? 'river' : cardCount === 4 ? 'turn' : cardCount === 3 ? 'flop' : 'preflop'
}

function usesSeatRanges(progression: HandProgressionState): boolean {
  return progression.street === 'preflop' || progression.currentActivePositions.length !== 2
}

function holdemStudyMethod(
  progression: HandProgressionState,
  settings: StudySolverSettings[StudyStreet],
  street: StudyStreet,
  custom: boolean,
) {
  const replayable = progression.preflop.readyForFlop
  return studyLiveMethod(settings, {
    canSample: street === 'preflop' || replayable,
    canSolveHeadsUp: street !== 'preflop' && (progression.currentActivePositions.length === 2 || (!custom && !replayable)),
  })
}

function customHoldemSolveUnavailable(
  progression: HandProgressionState,
  settings: StudySolverSettings[StudyStreet],
  street: StudyStreet,
  closed: boolean,
  locale: LocaleCode,
): string | undefined {
  const copy = studyCopy(locale).solveStatus
  const openingLimp = progression.preflop.disallowedOpeningLimp
  if (openingLimp) return copy.disallowedLimp(openingLimp)
  const invalidAction = [progression.preflop, progression.flop, progression.turn, progression.river]
    .find((round) => round.invalidAction)?.invalidAction
  if (invalidAction) return copy.invalidAction(invalidAction)
  if (closed || !progression.actorPos) return copy.noDecision
  if (settings.cache === 'only') return copy.offlineOnly
  const method = holdemStudyMethod(progression, settings, street, true)
  if (method.kind === 'unavailable') return copy[method.reason]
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
const DRAW_FILTER_CATEGORIES = ['翻前', 'high_card', 'connected', '同花潜力', '两张高牌', '卡顺+高牌', '卡顺听牌', '双卡顺听牌', '双头顺听牌', '同花听牌']
const EMPTY_COMBOS: readonly ComboItem[] = []

export const StudyPage = clientEntry(
  import.meta.url,
  function StudyPage(handle: Handle<{
    active?: boolean
    subpage?: string
    initialLocation?: StudyUrlParams
    initialLocale?: LocaleCode
  }>) {
    const locale = watchLocale(handle, handle.props.initialLocale)
    // Dialog refs
    let gmfDialog: HTMLDialogElement | undefined
    let boardDialog: HTMLDialogElement | undefined
    let savedDialog: HTMLDialogElement | undefined
    let exportDialog: HTMLDialogElement | undefined
    let nodelockDialog: HTMLDialogElement | undefined
    let solverSettingsDialog: HTMLDialogElement | undefined
    let showRangeSettings: (() => void) | undefined
    let solverSettingsMounted = false
    let railEl: HTMLElement | undefined

    // Primary Study Solution state
    const initialLocation = handle.props.initialLocation ?? parseStudySearchParams(
      typeof window === 'undefined' ? '' : window.location.search, handle.props.subpage,
    )
    let { tab: activeTab, matrixView: customMatrixView, dataTab: activeDataTab, variant,
      gametype, depth, board, preflopActions, flopActions, turnActions, riverActions, historySpot } = initialLocation

    let spot: SpotSolutionModel = parseBoardCards(board).length === 0
      ? computePreflopFallbackSpot({ ...initialLocation, solve: false })
      : createStudySpotPreview(initialLocation)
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
    let statusMessage = studyCopy(locale()).loadingNode

    // Right inspector state
    let showOnlyChosenCombos = true
    let filterMadeCat = 'all'
    let filterDrawCat = 'all'
    let filterSuit: 'all' | 's' | 'h' | 'd' | 'c' = 'all'

    // GMF modal state
    let gameModes: GtoGameMode[] = DEFAULT_GAME_MODES
    let gmfFilters: GmfFilters = defaultGmfFilters()
    let gmfSearch = ''
    let gmfStarredIds = new Set<string>(['Cash6mGeneral_6mNL25R25', 'Cash6mGeneral_6mNL50R50'])
    let gmfOnlyStarred = false
    let gmfViewMode: 'table' | 'grid' = 'table'
    let gmfSortBy: 'name' | 'stackBb' | 'nodeCount' = 'stackBb'
    let gmfSortDir: 'asc' | 'desc' = 'desc'
    let gmfResetHistory = true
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
    let reportSortBy: StudyFlopReportSortKey = 'betFreq'
    let reportSortDir: 'asc' | 'desc' = 'desc'
    let reportSearch = ''

    // Custom AI & Nodelocking state
    let customDraft: CustomSolveDraft = {
      ...DEFAULT_HOLDEM_SOLVE_RANGES,
      betSizes: [33, 75, 125],
      iterations: 240,
      locks: [],
    }
    const customSeatRanges: StudyRangesByStreet = { preflop: {}, flop: {}, turn: {}, river: {} }
    const appliedSeatRanges = new WeakMap<SpotSolutionModel, StudySeatRanges>()
    let fullTreeLockSource: SpotSolutionModel | undefined
    let betSizesText = '33, 75, 125'
    let inlineLockDraft: { spot: SpotSolutionModel; hand: string; probs: Record<string, number> } | undefined
    let lockEditHand = 'AKs'
    let lockEditProbs: Record<string, number> = {}

    const savedHoldemSeatRange = (street: StudyStreet, seat: string) =>
      customSeatRanges[street][seat]?.trim() || undefined
    const holdemSeatRange = (progression: HandProgressionState, seat: string) =>
      savedHoldemSeatRange(progression.street, seat) ?? defaultStudyHoldemRange(progression.preflop, seat)

    // Saved spots & export state
    let savedSpots: SavedSpotItem[] = []
    let saveSpotName = ''
    let saveSpotStatus = ''
    let exportTitle = ''
    let exportText = ''

    // PLO solved spot state
    let ploSpot: SpotSolutionModel | undefined
    let ploPresetId = 'pre-utg'
    let ploCustomBoard = 'AsKd7c4h2s'
    let ploAppliedRanges: StudySeatRanges | undefined
    let ploLocks: NodelockEntry[] = []
    let ploLoading = false
    let ploStatus = ''
    let ploPreflopSampling = false
    let ploSolving = false
    let ploAbortController: AbortController | undefined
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
    let cfrRailProgressEl: HTMLDivElement | undefined
    let cfrProgressPctEl: HTMLElement | undefined
    let cfrSolveBtnLabelEl: HTMLElement | undefined
    let cfrProgressRaf = 0

    // Per-spot render memoization caches (avoids recomputing 169 gradients, combos, rail & seats on unrelated updates)
    let cachedGradSpot: SpotSolutionModel | null = null
    let cachedGradients: Record<string, string> = {}
    let cachedComboCatsSpot: SpotSolutionModel | null = null
    let cachedUniqueMadeCats: string[] = []
    let cachedUniqueDrawCats: string[] = []
    let cachedComboFilters: {
      combos: ComboItem[]
      madeFilter: string
      drawFilter: string
      suitFilter: string
      availableMadeCats: Set<string>
      availableDrawCats: Set<string>
      availableSuits: Set<string>
      matchingCombos: ComboItem[]
      matchingCombosByHand: Map<string, ComboItem[]>
    } | undefined
    let cachedRailSpot: SpotSolutionModel | null = null
    let cachedRailPlayers = -1
    let cachedRailNodes: ReturnType<typeof buildActionRailNodes> | null = null
    let cachedSeatsSpot: SpotSolutionModel | null = null
    let cachedSeatsPlayers = -1
    let cachedSeatsClosed: boolean | null = null
    let cachedSeats: ReturnType<typeof buildTableSeatsState> = []

    const spotCache = new Map<string, SpotSolutionModel>()
    const wasmRunsByResult = new WeakMap<SpotSolutionModel, StudyWasmRun[]>()
    let failedWasmSolve: { nodeKey: string; runs: StudyWasmRun[]; error: string } | undefined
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
      if (cfrRailProgressEl) {
        cfrRailProgressEl.dataset.progress = String(pct)
        cfrRailProgressEl.style.setProperty('--study-rail-progress', String(pct / 100))
      }
      // Update the text nodes Remix owns instead of replacing them.
      if (cfrProgressPctEl?.firstChild) cfrProgressPctEl.firstChild.nodeValue = `${pct}%`
      if (cfrSolveBtnLabelEl?.firstChild) {
        const copy = studyCopy(locale())
        cfrSolveBtnLabelEl.firstChild.nodeValue = solvingCfr ? copy.solving(pct) : copy.solve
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
        syncBrowserUrl(activeTab, 'push')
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

    const studyLocation = () => ({ variant, gametype, depth, board, preflopActions, flopActions, turnActions, riverActions, historySpot })

    const studyLocationHref = (tabToWrite: StudyTab, location = studyLocation()) => {
      const qs = buildStudyQueryString({
        tab: tabToWrite,
        customMatrixView,
        dataTab: activeDataTab,
        ...location,
      })
      return `${routeHref('study', tabToWrite)}?${qs}`
    }

    const syncBrowserUrl = (tabToWrite: StudyTab, mode: 'push' | 'replace' = 'replace') => {
      if (typeof window === 'undefined' || tabToWrite === 'plo') return
      const nextUrl = studyLocationHref(tabToWrite)
      if (nextUrl !== window.location.pathname + window.location.search) {
        if (mode === 'push') window.history.pushState(null, '', nextUrl)
        else window.history.replaceState(null, '', nextUrl)
      }
      if (activeDataTab === 'reports' && lastReportsKey !== currentReportsKey()) {
        void loadAggregatedReports()
      }
    }

    const solveStudySpot = async (
      solve: (onProgress: (pct: number) => void, signal: AbortSignal, runs: StudyWasmRun[]) => SpotSolutionModel | Promise<SpotSolutionModel>,
      reason: string,
      cacheKeyToSave?: string,
      describeFailure?: (err: unknown) => string,
      livePreflop = false,
    ) => {
      cancelActiveCfr()
      const seq = ++requestSeq
      const ctrl = new AbortController()
      const nodeKey = waitingNodeKey()
      const runs: StudyWasmRun[] = []
      failedWasmSolve = undefined
      cfrAbortController = ctrl
      loadingSpot = false
      solvingCfr = true
      livePreflopSampling = livePreflop
      solveProgress = 0
      statusMessage = reason
      flushCfrProgressDom()
      void handle.update()
      try {
        const result = await solve((pct) => {
          if (seq !== requestSeq || ctrl.signal.aborted || handle.signal.aborted) return
          scheduleCfrProgressDom(pct)
        }, ctrl.signal, runs)
        if (seq !== requestSeq || ctrl.signal.aborted || handle.signal.aborted) return
        spot = result
        if (runs.length) wasmRunsByResult.set(spot, runs)
        if (cacheKeyToSave) cacheSpot(cacheKeyToSave, spot)
        statusMessage = ''
      } catch (err) {
        if (seq !== requestSeq || ctrl.signal.aborted || isCfrAbortError(err)) return
        statusMessage = describeFailure?.(err) ?? studyCopy(locale()).solveStatus.failed(err instanceof Error ? err.message : String(err))
        failedWasmSolve = { nodeKey, runs, error: err instanceof Error ? err.message : String(err) }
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

    const runStudyFullTree = (
      preview: SpotSolutionModel,
      algorithm: FullTreeAlgorithm,
      budget: FullTreeBudget,
      reason: string,
      options?: { cacheKey?: string; locks?: readonly NodelockEntry[]; seatRanges?: StudySeatRanges },
    ) => {
      return solveStudySpot(async (onProgress, signal, runs) => {
        const solved = await solveStudyFullTree(preview, algorithm, budget, signal, onProgress, options?.locks, options?.seatRanges,
          ({ model, trace, ...workerInput }, wasm) => { runs.push({ phase: 'solve', workerInput, wasm }) })
        signal.throwIfAborted()
        if (options?.seatRanges) appliedSeatRanges.set(solved, options.seatRanges)
        if (options?.locks?.length) fullTreeLockSource = solved
        return solved
      }, reason, options?.cacheKey, (error) => error instanceof Error ? error.message : String(error))
    }

    const runCfrForSpot = (
      input: {
        node: Pick<BrowserSolveRequest, 'board' | 'pot' | 'stack' | 'actor' | 'facingBetBb'> & Partial<CustomSolveDraft>
      } | { previousRequest: BrowserSolveRequest },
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
    ): Promise<void> => {
      const previousRequest = 'previousRequest' in input ? input.previousRequest : undefined
      const req = {
        ...customDraft,
        ...(activeTab === 'custom' ? {} : DEFAULT_HOLDEM_SOLVE_RANGES),
        ...('node' in input ? input.node : input.previousRequest),
      }
      const street = boardStreet(parseBoardCards(req.board).length)
      if (street === 'preflop') return loadSpotSolution()
      const rangeSettings = solverSettings[street]
      const method = postflopBrowserMethod(rangeSettings.algorithm)
      if (!method) {
        if (req.board === board) return loadSpotSolution()
        statusMessage = studyCopy(locale()).solveStatus.missingLine
        void handle.update()
        return Promise.resolve()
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
      const facingBetBb = req.facingBetBb ?? 0
      const actorSeat = progression?.actorPos
      const villainSeat = progression?.villainPos
      const matchesNodeActor = postflop &&
        actorSeat && villainSeat && req.actor === holdemActorRole(actorSeat, villainSeat)
      const numOpponents = meta?.numOpponents ?? (progression?.preflop.readyForFlop && progression.street !== 'preflop'
        ? Math.max(1, progression.currentActivePositions.length - 1)
        : undefined)
      const custom = activeTab === 'custom'
      const [oopSeat, ipSeat] = progression?.currentActivePositions ?? []
      const oopOverride = !custom && oopSeat ? savedHoldemSeatRange(street, oopSeat) : undefined
      const ipOverride = !custom && ipSeat ? savedHoldemSeatRange(street, ipSeat) : undefined
      const automaticRanges = Boolean(progression && !custom && meta?.estimateRanges && (!oopOverride || !ipOverride))
      const headsUp = (previousRequest?.numOpponents ?? numOpponents ?? 1) === 1
      const tooManyOpponents = !headsUp
      const cacheOnly = rangeSettings.cache === 'only'
      const request: BrowserSolveRequest = { ...(previousRequest ?? {
        board: req.board,
        pot: req.pot,
        stack: req.stack,
        rake: cashStudyRake(gametype),
        actor: req.actor,
        actorPos: meta?.actorPos ?? (matchesNodeActor ? actorSeat : undefined),
        villainPos: meta?.villainPos ?? (matchesNodeActor ? villainSeat : undefined),
        numOpponents,
        displayPotBb: meta?.displayPotBb,
        displayStackBb: meta?.displayStackBb,
        facingBetBb,
        canRaise: matchesNodeActor && facingBetBb > 0 && facingBetBb === postflop.facingBetBb
          ? postflop.canRaise
          : undefined,
        oopRange: automaticRanges ? '*' : normalizeRangeTextForCfr(
          custom && progression && oopSeat ? holdemSeatRange(progression, oopSeat) : req.oopRange),
        ipRange: automaticRanges ? '*' : normalizeRangeTextForCfr(
          custom && progression && ipSeat ? holdemSeatRange(progression, ipSeat) : req.ipRange),
        betSizes: req.betSizes,
        iterations: req.iterations,
        locks: req.locks,
        customActions: meta?.customActions,
        preserveHeroClasses: automaticRanges || undefined,
      }), precisionMode: method.precisionMode, compactAlgorithm: method.compactAlgorithm }
      if (spot.gametype !== gametype || spot.depth !== depth || spot.board !== request.board ||
        spot.preflopActions !== preflopActions || spot.flopActions !== flopActions || spot.turnActions !== turnActions ||
        spot.riverActions !== riverActions || spot.historySpot !== historySpot) {
        spot = {
          ...createStudySpotPreview({ ...spotMeta, board: request.board }, progression),
          potBb: request.displayPotBb ?? request.pot + (request.facingBetBb ?? 0),
          stackBb: request.displayStackBb ?? request.stack,
        }
      }
      if (tooManyOpponents || cacheOnly) {
        ++requestSeq
        cancelActiveCfr()
        spot = createClosedSpotState(spot, { ...spotMeta, board: req.board, street, heroRangeCount: 0, villainRangeCount: 0 })
        loadingSpot = false
        const { solveStatus } = studyCopy(locale())
        statusMessage = cacheOnly ? solveStatus.offlineOnly : solveStatus.customHeadsUp
        void handle.update()
        return Promise.resolve()
      }
      const copy = studyCopy(locale())
      const methodLabel = method.compactAlgorithm
        ? copy.postflop[method.compactAlgorithm] : copy.solveStatus.fastMethod
      return solveStudySpot(async (onProgress, signal, runs) => {
        const preflop = progression?.preflop.readyForFlop && automaticRanges ? await estimateStudyPreflopRanges(
          progression.preflop,
          request.actorPos ?? actorSeat ?? 'OOP',
          request.villainPos ?? progression.villainPos,
          { gametype: spotMeta.gametype, depth: spotMeta.depth },
          async (query) => {
            if (rangeSettings.cache === 'bypass') return null
            const params = spotSolutionSearchParams(query)
            params.set('cache_policy', 'only')
            try {
              const response = await fetch(`${routes.workbenchApi.spotSolution.href()}?${params}`, { signal })
              if (!response.ok) return null
              const data = (await response.json()) as { found: boolean; spot: GtoSpotPayload | null }
              return data.found ? data.spot : null
            } catch {
              signal.throwIfAborted()
              return null
            }
          },
        ) : undefined
        const prior = preflop ? { ...request, ...preflop.ranges } : request
        const projection = progression?.preflop.readyForFlop && automaticRanges && headsUp && !progression.isMultiwayPreflop
          ? await projectStudyPostflopRanges(progression, prior,
            (prefix) => runBrowserCfrSolve(prefix, undefined, {
              signal,
              onWasmTrace: (wasm) => { runs.push({ phase: 'range-conditioning', workerInput: prefix, wasm }) },
            }), signal)
          : undefined
        const conditioned = {
          ...prior, ...projection?.ranges,
          // Saved overrides describe this decision, after any earlier action conditioning.
          ...(oopOverride ? { oopRange: normalizeRangeTextForCfr(oopOverride) } : {}),
          ...(ipOverride ? { ipRange: normalizeRangeTextForCfr(ipOverride) } : {}),
          iterationBudget: rangeSettings.wasmBudget.iterations,
          nashConvTarget: postflopNashConvTarget(rangeSettings.wasmBudget),
        }
        const res = await runBrowserCfrSolve(conditioned, onProgress, {
          signal,
          onWasmTrace: (wasm) => { runs.push({ phase: 'solve', workerInput: conditioned, wasm }) },
        })
        return {
          ...normalizeBrowserSolve(res, spotMeta), browserSolveRequest: conditioned,
          rangeConditioning: projection?.evidence ?? (previousRequest ? spot.rangeConditioning : undefined),
          preflopRangeEvidence: preflop?.evidence ?? (previousRequest ? spot.preflopRangeEvidence
            : automaticRanges ? { matched: 0, total: 0 } : undefined),
        }
      }, `${meta?.reason ?? copy.solveStatus.running} · ${methodLabel}`,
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
      const settings = solverSettings[street]
      const { cache: cachePolicy, algorithm, wasmBudget } = settings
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

      const invalidAction = [handProg.preflop, handProg.flop, handProg.turn, handProg.river]
        .find((round) => round.invalidAction)?.invalidAction
      if (handProg.preflop.disallowedOpeningLimp || invalidAction) {
        ++requestSeq
        cancelActiveCfr()
        waitingStrategy = undefined
        loadingSpot = false
        spot = createStudySpotPreview({ gametype, depth, board, preflopActions, flopActions, turnActions, riverActions, historySpot }, handProg)
        const { solveStatus } = studyCopy(locale())
        statusMessage = invalidAction ? solveStatus.invalidAction(invalidAction)
          : solveStatus.disallowedLimp(handProg.preflop.disallowedOpeningLimp!)
        void handle.update()
        return
      }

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
      const liveMultiwayHoldem = variant === 'nlholdem' && handProg.street !== 'preflop' &&
        handProg.currentActivePositions.length > 2
      const custom = activeTab === 'custom'
      const seatRanges: StudySeatRanges = Object.fromEntries(handProg.currentActivePositions.flatMap((seat) => {
        const range = custom ? holdemSeatRange(handProg, seat) : savedHoldemSeatRange(street, seat)
        return range ? [[seat, range]] : []
      }))
      const useRangeInputs = custom || Object.keys(seatRanges).length > 0
      const method = holdemStudyMethod(handProg, settings, street, useRangeInputs)
      const fullTree = method.kind === 'sampled' ? method.algorithm : undefined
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
        const { matrix, solveStatus, streets } = studyCopy(locale())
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
              ? `${matrix.folded.preflop} (${streetStatus.actionsStr})`
              : solveStatus.preflopEnded(streetStatus.actionsStr)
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
            statusMessage = `${matrix.folded[streetStatus.street]} (${streetStatus.actionsStr})`
          } else if (streetStatus.nextStreet === 'turn' || streetStatus.nextStreet === 'river') {
            const current = streetStatus.nextStreet === 'turn' ? 'flop' : 'turn'
            statusMessage = solveStatus.nextStreet(
              streets[current], streets[streetStatus.nextStreet], streetStatus.actionsStr,
              streetStatus.reason === 'check_check', handProg[current].seats.length > 2,
            )
          } else {
            statusMessage = solveStatus.riverEnded(streetStatus.actionsStr)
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
      const nashConvKey = method.kind === 'heads-up' ? postflopNashConvTarget(wasmBudget) ?? '' : ''
      const cacheKey = cachePolicy === 'prefer' && !useRangeInputs
        ? `cpp17|${gametype}|${depth}|${preflopActions}|${flopActions}|${turnActions}|${riverActions}|${historySpot}|${board}|${locksKey}|${algorithm}|${wasmBudget.iterations ?? ''}|${nashConvKey}`
        : undefined
      const location = { gametype, depth, board, preflopActions, flopActions, turnActions, riverActions, historySpot }
      const createCurrentNodePreview = () => createStudySpotPreview(location, handProg)
      const showUnavailable = (message: string) => {
        loadingSpot = false
        statusMessage = message
        void handle.update()
      }
      const solveFullTreeNode = (algorithm: FullTreeAlgorithm, seatRanges?: StudySeatRanges) => {
        const preview = createCurrentNodePreview()
        const lockPreview = useRangeInputs && customDraft.locks.length
          ? [spot, fullTreeLockSource].find((candidate) => candidate?.fullTreeEvidence?.sampledStudy &&
            Object.entries(location).every(([key, value]) => candidate[key as keyof typeof location] === value))
          : undefined
        spot = preview
        const reason = `${studyCopy(locale()).solveStatus.running} · ${studySampledProgressLabel(algorithm, locale())}`
        if (lockPreview) fullTreeLockSource = lockPreview
        return runStudyFullTree(lockPreview ?? preview, algorithm, wasmBudget, reason, {
          cacheKey,
          locks: lockPreview ? customDraft.locks : undefined,
          seatRanges,
        })
      }
      const solvePostflopNode = async () => {
        if (method.kind === 'unavailable') {
          spot = createCurrentNodePreview()
          showUnavailable(studyCopy(locale()).solveStatus[method.reason])
          return
        }
        const isCustom = activeTab === 'custom'
        const locked = customDraft.locks.length > 0
        const reason = locked ? studyCopy(locale()).solveStatus.rerunningLock : undefined
        if (!isCustom && !handProg.preflop.readyForFlop) {
          const pot = spot.potBb || 14.5
          const stack = spot.stackBb || depthNum || 30
          return runCfrForSpot({
            node: {
              board,
              pot: Math.max(1, Number((pot - handProg.facingBetBb).toFixed(2))),
              stack,
              actor: handProg.actorPos === handProg.currentActivePositions.at(-1) ? 'IP' : 'OOP',
              facingBetBb: handProg.facingBetBb,
            },
          }, {
            displayPotBb: handProg.currentPotBb || pot,
            displayStackBb: handProg.actorStackBeforeBb || stack,
            estimateRanges: true,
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
        return runCfrForSpot({ node }, {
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

      if (useRangeInputs) {
        const unavailable = customHoldemSolveUnavailable(handProg, settings, street, streetStatus.closed, locale())
        if (unavailable) {
          spot = createCurrentNodePreview()
          showUnavailable(unavailable)
        } else if (fullTree) {
          await solveFullTreeNode(fullTree, seatRanges)
        } else {
          spot = createCurrentNodePreview()
          await solvePostflopNode()
        }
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

      const preflopParams = { gametype, depth, preflopActions, historySpot, playersCount: activePlayers }
      const calibratedOpening = street === 'preflop' && gametype === NL25_LIMP_PROFILE &&
        depthNum === 30 && handProg.preflop.steps.length === 0
      spot = street === 'preflop'
        ? computePreflopFallbackSpot({ ...preflopParams, solve: false })
        : createCurrentNodePreview()
      // The opening libraries have no update-rule metadata. Only reuse a
      // live result keyed to the requested rule, unless offline-only was chosen.
      if (fullTree && (cachePolicy === 'bypass' || (cachePolicy === 'prefer' && calibratedOpening))) {
        await solveFullTreeNode(fullTree)
        return
      }
      if (cachePolicy === 'bypass') {
        await solvePostflopNode()
        return
      }
      loadingSpot = true
      const { solveStatus } = studyCopy(locale())
      statusMessage = solveStatus.querying
      void handle.update()

      try {
        const query = location
        const q = spotSolutionSearchParams(query)
        q.set('cache_policy', 'only')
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
        const precomputedUsable = librarySpot && !liveMultiwayHoldem && (fullTree || customDraft.locks.length === 0) &&
          (!callOrFoldOnly || librarySpot.actions.every((action) => action.kind === 'fold' || action.kind === 'call')) &&
          (!multiwayPostflop || (librarySpot.actorPos === handProg.actorPos && hasCompletePostflopMatrix(librarySpot, board))) &&
          (boardCards.length === 0
            ? matchesSampledPreflopSpot(librarySpot, query, handProg.preflop)
            : true)

        if (precomputedUsable) {
          spot = normalizeSpotSolution(librarySpot)
          if (cacheKey) cacheSpot(cacheKey, spot)
          statusMessage = ''
          loadingSpot = false
          void handle.update()
          return
        }

        if (cachePolicy === 'only') {
          const { solveStatus } = studyCopy(locale())
          showUnavailable(liveMultiwayHoldem ? solveStatus.unverifiedMultiway : solveStatus.cacheMiss)
          return
        }
        if (fullTree) {
          await solveFullTreeNode(fullTree)
          return
        }

        await solvePostflopNode()
      } catch (err) {
        if (seq !== requestSeq || handle.signal.aborted) return
        if (fullTree && cachePolicy !== 'only') {
          await solveFullTreeNode(fullTree)
          return
        }
        if (cachePolicy !== 'only') {
          await solvePostflopNode()
          return
        }
        showUnavailable(studyCopy(locale()).solveStatus.loadFailed(err instanceof Error ? err.message : String(err)))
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

    const loadPloSpot = async (mode: 'plo4' | 'plo5', presetId: string, locks?: NodelockEntry[], seatRanges?: StudySeatRanges) => {
      ploAbortController?.abort()
      const controller = new AbortController()
      ploAbortController = controller
      const { signal } = controller
      const previousSpot = ploSpot
      ploAppliedRanges = seatRanges
      ploPreflopSampling = false
      ploSolving = false
      if (locks === undefined) ploLocks = []
      ploSpot = undefined
      ploLoading = true
      const copy = studyPloCopy(locale())
      ploStatus = seatRanges ? studyCopy(locale()).solveStatus.preparing
        : presetId === 'custom-river' || locks ? copy.solvingRiver : copy.loading
      void handle.update()
      try {
        const result = await solveStudyPloSpot({
          mode, presetId, customBoard: ploCustomBoard, locks, previousSpot, seatRanges, readSettings: () => solverSettings, locale: locale(),
        }, signal, (status, phase) => {
          if (signal.aborted) return
          ploStatus = status
          ploPreflopSampling = phase === 'sampling'
          ploSolving = phase === 'solving'
          void handle.update()
        })
        if (signal.aborted || !result) return
        ploSpot = result.spot
        ploStatus = result.status
        if (result.locks !== undefined) ploLocks = result.locks
      } catch (err) {
        if (signal.aborted || isCfrAbortError(err)) return
        ploStatus = studyPloCopy(locale()).failure(err instanceof Error ? err.message : String(err))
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
          const gmJson = (await gmRes.json()) as { results?: GtoGameMode[] }
          if (Array.isArray(gmJson.results)) {
            gameModes = withOfflineGameModes(gmJson.results)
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

      const rawSearchQ = new URLSearchParams(window.location.search)
      if (
        (rawSearchQ.get('flop_actions') ?? '') !== flopActions ||
        (rawSearchQ.get('turn_actions') ?? '') !== turnActions ||
        (rawSearchQ.get('river_actions') ?? '') !== riverActions ||
        (rawSearchQ.has('history_spot') && Number(rawSearchQ.get('history_spot')) !== historySpot)
      ) {
        syncBrowserUrl(activeTab)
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
          const defaultLocation = parseStudySearchParams('')
          ;({ gametype, depth, board, preflopActions, flopActions, turnActions, riverActions, historySpot } = defaultLocation)
          spot = createStudySpotPreview(defaultLocation)
          customDraft = { ...customDraft, locks: [] }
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

      const onPopState = () => {
        const [, section, subpage] = window.location.pathname.split('/')
        if (section !== 'study' && section !== 'solutions') return
        const next = parseStudySearchParams(window.location.search, subpage)
        if (next.tab === 'plo') return
        ++railLoadSeq
        ;({ gametype, depth, board, preflopActions, flopActions, turnActions, riverActions, historySpot, variant } = next)
        activeTab = next.tab
        activeDataTab = next.dataTab
        customMatrixView = next.matrixView
        waitingStrategy = undefined
        inlineLockDraft = undefined
        customDraft = { ...customDraft, locks: [] }
        if (activeDataTab === 'reports' && lastReportsKey !== currentReportsKey()) void loadAggregatedReports()
        void loadSpotSolution()
      }

      window.addEventListener('rwb:variant', onVariant, { signal: handle.signal })
      window.addEventListener('storage', onStorage, { signal: handle.signal })
      window.addEventListener('popstate', onPopState, { signal: handle.signal })
    })

    const currentSection = (): StudyTab => {
      const sub = handle.props.subpage ?? ''
      if (sub === 'plo') {
        if (initializedBrowser && variant === 'nlholdem') return activeTab
        return 'plo'
      }
      return activeTab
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
      const index = tabs.indexOf(activeDataTab)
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
      const tab = tabs[next]!
      selectDataTab(tab)
      document.getElementById(`study-tab-${tab}`)?.focus()
    }

    const selectGameMode = (mode: GtoGameMode) => {
      const location = getStudyGameModeDestination(studyLocation(), mode, gmfResetHistory)
      const targetTab = location.variant === 'nlholdem' ? activeTab : 'plo'
      if (gmfOpenWindow) {
        window.open(studyLocationHref(targetTab, location), '_blank', 'noopener')
        if (!gmfPinned) closeTopLayerDialog(gmfDialog)
        return
      }
      if (targetTab === 'plo') {
        window.location.assign(studyLocationHref(targetTab, location))
        return
      }
      ;({ gametype, depth, variant, preflopActions, flopActions, turnActions, riverActions, historySpot } = location)
      customDraft = { ...customDraft, locks: [] }
      if (!gmfPinned) closeTopLayerDialog(gmfDialog)
      syncBrowserUrl(activeTab, 'push')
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
      customDraft = { ...customDraft, locks: [] }
      closeTopLayerDialog(boardDialog)
      syncBrowserUrl(activeTab, 'push')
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
      customDraft = { ...customDraft, locks: [] }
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
      syncBrowserUrl(activeTab, 'push')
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
      customDraft = { ...customDraft, locks: [] }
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
      syncBrowserUrl(activeTab, 'push')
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
      syncBrowserUrl(activeTab, 'push')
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
      if (spot.fullTreeEvidence?.sampledStudy && spot.street !== 'preflop') {
        const settings = solverSettings[spot.street]
        const progression = simulateHandProgression({ ...spot, playersCount: getActivePlayersCount() })
        const method = holdemStudyMethod(progression, settings, spot.street, activeTab === 'custom')
        if (method.kind !== 'sampled' || settings.cache === 'only') return
        return runStudyFullTree(spot, method.algorithm, settings.wasmBudget, reason, { locks, seatRanges: appliedSeatRanges.get(spot) })
      }
      const meta = { reason, customActions: spot.actions, actorPos: spot.actorPos, villainPos: spot.villainPos, potType: spot.potType }
      const previousRequest = getBrowserNodelockRequest(spot, locks)
      if (previousRequest) return runCfrForSpot({ previousRequest }, meta)
      if (activeTab === 'custom') return loadSpotSolution()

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
        node: {
          locks,
          board: spot.board,
          pot: Math.max(0.5, spot.potBb - facingBetBb),
          stack: spot.stackBb || Number(depth) || 30,
          facingBetBb,
          actor,
          ...(range ? { [actor === 'OOP' ? 'oopRange' : 'ipRange']: range } : {}),
        },
      }, {
        ...meta,
        displayPotBb: spot.potBb,
      })
    }

    const applyNodelock = async (hand: string, percentages: Record<string, number>) => {
      const isPlo = currentSection() === 'plo'
      const activeSpot = isPlo ? ploSpot : spot
      if (!activeSpot) return
      const canLockSampled = activeSpot.street !== 'preflop' && Boolean(activeSpot.fullTreeEvidence?.sampledStudy)
      if (!canLockSampled && (activeSpot.fullTreeEvidence || fullTreeAlgorithm(solverSettings[activeSpot.street].algorithm))) return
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
        await loadPloSpot(variant === 'plo5' ? 'plo5' : 'plo4', ploPresetId, nextLocks, ploAppliedRanges)
      } else {
        inlineLockDraft = undefined
        customDraft = { ...customDraft, locks: nextLocks }
        await runHoldemLockSolve(nextLocks, studyCopy(locale()).nodelock.applying(hand))
      }
    }

    const removeNodelock = async (hand: string) => {
      if (currentSection() === 'plo') {
        const locks = ploLocks.filter((lock) => lock.hand !== hand)
        await loadPloSpot(variant === 'plo5' ? 'plo5' : 'plo4', ploPresetId, locks, ploAppliedRanges)
        return
      }
      const nextLocks = customDraft.locks.filter((l) => l.hand !== hand)
      customDraft = { ...customDraft, locks: nextLocks }
      if (nextLocks.length === 0 && activeTab !== 'custom') {
        await loadSpotSolution()
      } else {
        inlineLockDraft = undefined
        await runHoldemLockSolve(nextLocks, studyCopy(locale()).nodelock.removing(hand))
      }
    }

    const openRangeExport = () => {
      if (spot.preflopActionPreview || (isMultiwayPreflop() && !spot.sampleEvidence && !spot.livePreflopEvidence &&
        !spot.fullTreeEvidence && spot.solverBackend !== 'wasm_fast_cfr')) return
      const spacedBoard = parseBoardCards(spot.board)
        .map((c) => c.code)
        .join(' ')
      const rangeView = activeTab === 'ranges' || (activeTab === 'custom' && customMatrixView === 'ranges')
      const action = rangeView ? spot.actions.find(({ code }) => code === highlightActionCode) : undefined
      const out = studyRangeExport(spot, spacedBoard, {
        cards: (t: string) => cards(t).filter((x): x is number => typeof x === 'number'),
        cardText: (c: number) => String(cardText(c) ?? ''),
      }, action?.code)
      const copy = studyCopy(locale()).rangeExport
      const list = out.source === 'combos' ? copy.listedCombos(out.count) : copy.handClasses(out.count)
      exportTitle = copy.heading(list, action?.label)
      exportText = out.text
      copyToast = ''
      exportOpen = true
      exportDialog?.showModal()
      void handle.update()
    }

    const saveCurrentSpot = async () => {
      if (typeof window === 'undefined') return
      const copy = studyCopy(locale())
      const name = saveSpotName.trim() || `${spot.actorPos} vs ${spot.villainPos} · ${board || copy.streets.preflop} · ${depth}bb`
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
          saveSpotStatus = studyCopy(locale()).saved.success(created.name)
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

    const openSolverSettings = async () => {
      if (!solverSettingsDialog?.isConnected) {
        solverSettingsMounted = true
        await handle.update()
      }
      const dialog = solverSettingsDialog
      if (!dialog?.isConnected || dialog.open) return
      dialog.querySelector('form')?.reset()
      dialog.showModal()
    }

    const renderSolverSettings = (street: StudyStreet, progression?: HandProgressionState) => {
      if (!solverSettingsMounted) return null
      const isPlo = progression === undefined
      const liveMethod = (settings: StudySolverSettings[StudyStreet]) => progression
        ? holdemStudyMethod(progression, settings, street, activeTab === 'custom')
        : studyLiveMethod(settings, { canSample: true, canSolveHeadsUp: false })
      return <StudySolverSettingsDialog settings={solverSettings} currentStreet={street}
        canSetNashConv={(id, settings) => !isPlo && id !== 'preflop' &&
          (id === street ? liveMethod(settings).kind === 'heads-up' : !fullTreeAlgorithm(settings.algorithm))}
        setDialogRef={(dialog) => { solverSettingsDialog = dialog }}
        onApply={(settings: StudySolverSettings) => {
          const previous = solverSettings[street]
          const next = settings[street]
          const nextMethod = liveMethod(next)
          const methodChanged = previous.algorithm !== next.algorithm || previous.cache !== next.cache
          const locked = isPlo ? ploLocks.length > 0 : customDraft.locks.length > 0 && spot.board === board
          const sampledLock = locked && Boolean((isPlo ? ploSpot : spot)?.fullTreeEvidence?.sampledStudy)
          const nashConvChanged = nextMethod.kind === 'heads-up' &&
            postflopNashConvTarget(previous.wasmBudget) !== postflopNashConvTarget(next.wasmBudget)
          const budgetChanged = next.cache !== 'only' && nextMethod.kind !== 'unavailable' &&
            (previous.wasmBudget.iterations !== next.wasmBudget.iterations || nashConvChanged)
          if (locked && (next.cache === 'only' || nextMethod.kind !== (sampledLock ? 'sampled' : 'heads-up'))) {
            const message = studyCopy(locale()).nodelock.solverChange
            if (isPlo) ploStatus = message
            else statusMessage = message
            void handle.update()
            return
          }
          solverSettings = settings
          try {
            window.localStorage.setItem(STUDY_SOLVER_SETTINGS_KEY, JSON.stringify(settings))
          } catch {}
          if (!methodChanged && !budgetChanged) {
            void handle.update()
          } else if (isPlo) void loadPloSpot(variant === 'plo5' ? 'plo5' : 'plo4', ploPresetId,
            ploLocks.length ? ploLocks : undefined, ploAppliedRanges)
          else if (sampledLock) {
            void runHoldemLockSolve(customDraft.locks, studyCopy(locale()).nodelock.recalculate)
          } else if (nextMethod.kind === 'heads-up' && spot.board === board && spot.browserSolveRequest &&
            (locked || (!methodChanged && !solvingCfr && activeTab === 'custom'))) {
            void runCfrForSpot({ previousRequest: spot.browserSolveRequest }, { potType: spot.potType })
          }
          else void loadSpotSolution()
        }} />
    }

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
      const copy = studyCopy(locale())
      const view = currentSection()
      const dataTab = activeDataTab
      const reportNeedle = reportSearch.trim().toLowerCase()
      const visibleReportRows = dataTab === 'reports' && reportNeedle
        ? reportsRows.filter((row) => row.flop.toLowerCase().includes(reportNeedle))
        : reportsRows
      if (view === 'plo') {
        const activePloMode = variant === 'plo5' ? 'plo5' : 'plo4'
        return (
          <LocaleScope locale={locale()}>
            <PloStudyView
              ploMode={activePloMode}
              spot={ploSpot}
              onOpenSolverSettings={initializedBrowser ? openSolverSettings : undefined}
              loading={ploLoading}
              status={ploStatus}
              onStop={ploPreflopSampling || ploSolving ? () => {
                ploAbortController?.abort()
                ploAbortController = undefined
                ploStatus = ploPreflopSampling ? copy.stoppedSampling : studyPloCopy(locale()).stopped
                ploPreflopSampling = false
                ploSolving = false
                ploLoading = false
                void handle.update()
              } : undefined}
              selectedPresetId={ploPresetId}
              customBoard={ploCustomBoard}
              solverSettings={solverSettings}
              customRangesApplied={ploAppliedRanges !== undefined}
              onSolveCustomRanges={(seatRanges: StudySeatRanges) => void loadPloSpot(activePloMode, ploPresetId, undefined, seatRanges)}
              onReturnToDefaultRanges={() => void loadPloSpot(activePloMode, ploPresetId)}
              onSelectPreset={(nextPresetId) => {
                ploPresetId = nextPresetId
                void loadPloSpot(activePloMode, nextPresetId)
              }}
              onChooseRiverBoard={() => openBoardPicker()}
              onEditLock={openPloNodelockEditor}
              onRemoveLock={(hand) => void removeNodelock(hand)}
            />
            {renderBoardPicker(true)}
            {renderSolverSettings(PLO_SOLVED_SPOT_PRESETS.find((preset) => preset.id === ploPresetId)?.street ?? 'river')}
            {renderNodelockDialog(ploSpot?.actions ?? [])}
          </LocaleScope>
        )
      }

      const matrixView = view === 'custom' ? customMatrixView : view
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
      const multiwayPreflop = boardCardsList.length === 0 && preflopAnalysis.activePositions.length >= 3
      const sampleEvidence = boardCardsList.length === 0 ? spot.sampleEvidence : undefined
      const livePreflopEvidence = boardCardsList.length === 0 ? spot.livePreflopEvidence : undefined
      const sampledPositions = sampleEvidence?.livePositions ?? livePreflopEvidence?.livePositions
      const actionPreview = Boolean(spot.preflopActionPreview)
      const fullTreeEvidence = spot.fullTreeEvidence
      const currentStreet = boardStreet(boardCardsList.length)
      const currentSolveSettings = solverSettings[currentStreet]
      const fullTreeSelected = holdemStudyMethod(handProg, currentSolveSettings, currentStreet, activeTab === 'custom').kind === 'sampled'
      const customFullTreeSelected = holdemStudyMethod(handProg, currentSolveSettings, currentStreet, true).kind === 'sampled'
      const matrixDraft = fullTreeSelected && customDraft.locks.length && !fullTreeEvidence?.sampledStudy
        ? { ...customDraft, locks: [] } : customDraft
      const showStrategyDetails = spot.actions.length > 0 && !actionPreview && (!multiwayPreflop || Boolean(sampledPositions) ||
        Boolean(fullTreeEvidence) || spot.solverBackend === 'wasm_fast_cfr') &&
        (boardCardsList.length > 0 || !preflopAnalysis.closed)
      const showConditionalStats = sampleEvidence?.conditionalStatsAvailable !== false
      const hideMetric = !showConditionalStats || (Boolean(sampledPositions) && matrixMetric === 'eqr') ||
        (Boolean(fullTreeEvidence) && (matrixMetric === 'eqr' || (matrixMetric === 'eq' && !fullTreeEvidence?.sampledStudy)))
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
      const currentSpot = !currentStreetStatus.closed && spot.gametype === gametype && spot.depth === depth &&
        spot.board.toLowerCase() === activeBoardStr.toLowerCase() && spot.historySpot === historySpot &&
        spot.preflopActions === effectivePreflopActions && spot.flopActions === effectiveFlopActions &&
        spot.turnActions === effectiveTurnActions && spot.riverActions === effectiveRiverActions ? spot : undefined
      const showSolveProgress = !livePreflopSampling && (solvingCfr || (showDecisionDetails && !multiwayPreflop))
      const showPostflopWorkspace = boardCardsList.length >= 3 && !currentStreetStatus.closed
      const matrixOptionsAvailable = showStrategyDetails || showPostflopWorkspace
      const nodelockModeSupported = (!fullTreeSelected && !fullTreeEvidence) ||
        (Boolean(fullTreeEvidence?.sampledStudy) && spot.street !== 'preflop')
      const nodelockUnavailableReason = !matrixOptionsAvailable
        ? copy.nodelock.unavailable
        : sampledPositions
          ? copy.nodelock.multiwaySampling
          : nodelockModeSupported ? undefined : copy.nodelock.unsupported
      const customSolveUnavailable = customHoldemSolveUnavailable(handProg, currentSolveSettings, currentStreet, currentStreetStatus.closed, locale())
      const customRangesBySeat = usesSeatRanges(handProg) || customFullTreeSelected
      const fullTreeSolving = solvingCfr && fullTreeSelected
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
        ? filterGameModes(gameModes, gmfFilters, gmfSearch, gmfStarredIds, gmfOnlyStarred, (mode) =>
            studyGameModeName(mode, locale()),
          ).sort(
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

      if (!cachedComboFilters || cachedComboFilters.combos !== spot.combos ||
        cachedComboFilters.madeFilter !== filterMadeCat || cachedComboFilters.drawFilter !== filterDrawCat ||
        cachedComboFilters.suitFilter !== filterSuit) {
        const availableMadeCats = new Set<string>()
        const availableDrawCats = new Set<string>()
        const availableSuits = new Set<string>()
        const matchingCombos: ComboItem[] = []
        const matchingCombosByHand = new Map<string, ComboItem[]>()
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
          if (made && draw && suit) {
            matchingCombos.push(combo)
            const sameHand = matchingCombosByHand.get(combo.hand)
            if (sameHand) sameHand.push(combo)
            else matchingCombosByHand.set(combo.hand, [combo])
          }
        }
        cachedComboFilters = {
          combos: spot.combos,
          madeFilter: filterMadeCat,
          drawFilter: filterDrawCat,
          suitFilter: filterSuit,
          availableMadeCats,
          availableDrawCats,
          availableSuits,
          matchingCombos,
          matchingCombosByHand,
        }
      }
      const { availableMadeCats, availableDrawCats, availableSuits, matchingCombos, matchingCombosByHand } = cachedComboFilters
      const filteredCombos = showExactCombos ? matchingCombosByHand.get(selectedHand) ?? EMPTY_COMBOS : matchingCombos
      const handSearch = matrixSearch.trim().toLowerCase()
      const hasComboFilter = filterMadeCat !== 'all' || filterDrawCat !== 'all' || filterSuit !== 'all'
      const cellMatchesFilters = (hand: string): boolean => {
        if (handSearch && !hand.toLowerCase().includes(handSearch)) return false
        return !hasComboFilter || matchingCombosByHand.has(hand)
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
      const selectPostflopHistory = (history: number, available: number) => {
        historySpot = Math.min(history, available)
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
        selectPostflopHistory(opt.picked ? step.historySpot : opt.nextHistorySpot, nextAnalysis.tokens.length)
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
        selectPostflopHistory(opt.picked ? step.historySpot : opt.nextHistorySpot, baseOffset + nextAnalysis.tokens.length)
      }
      const onSelectRiverAction = (opt: RailStepOption, step: RailStep) => {
        const nextAnalysis = analyzeStreetActions(
          opt.picked ? step.riverActions : opt.nextActions,
          handProg.river.seats,
        )
        riverActions = nextAnalysis.normalized
        const baseOffset = handProg.flop.tokens.length + handProg.turn.tokens.length
        selectPostflopHistory(opt.picked ? step.historySpot : opt.nextHistorySpot, baseOffset + nextAnalysis.tokens.length)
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
      const onSelectMadeCategory = (cat: string) => {
        if (filterMadeCat === cat) return
        filterMadeCat = cat
        void handle.update()
      }
      const onSelectDrawCategory = (draw: string) => {
        if (filterDrawCat === draw) return
        filterDrawCat = draw
        void handle.update()
      }
      const onSelectSuit = (s: 's' | 'h' | 'd' | 'c' | 'all') => {
        if (filterSuit === s) return
        filterSuit = s
        void handle.update()
      }
      const onSolve = () => {
        if (customSolveUnavailable) return
        if (!customRangesBySeat) {
          const parsedSizes = betSizesText
            .split(/[,\s]+/)
            .map(Number)
            .filter((n) => Number.isFinite(n) && n > 0 && n <= 400)
          customDraft = {
            ...customDraft,
            betSizes: parsedSizes.length ? parsedSizes : [33, 75, 125],
          }
        }
        customMatrixView = matrixView
        activeTab = 'custom'
        syncBrowserUrl(activeTab)
        void loadSpotSolution()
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
      const onToggleModeStar = (m: GtoGameMode, e: Dispatched<PointerEvent, HTMLButtonElement>) => {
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
          syncBrowserUrl(activeTab, 'push')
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
        copyToast = ok ? copy.copyDone : copy.copyManually
        void handle.update()
      }

      let rangeOverview: ReturnType<typeof studyRangeOverview> | undefined
      const workspace = (
        <section
          id="study"
          data-view="study"
          class="rw-study-shell"
          aria-label={copy.workspace}
          style={appearanceVars}
        >
          <div class="rw-study-workspace rw-study-workspace--with-rail">
            <div class="rw-study-action-panel rw-surface flex flex-col min-w-0" data-tst="study-action-panel">
              {/* Top Spot Header Bar */}
              <StudySpotBar
                activeModeObj={activeModeObj}
                controlsReady={initializedBrowser}
                depth={depth}
                openBoardPicker={openBoardPicker}
                boardCardsList={boardCardsList}
                savedSpots={savedSpots}
                showDecisionDetails={showDecisionDetails}
                openRangeExport={openRangeExport}
                customDraft={matrixDraft}
                statusMessage={statusMessage}
                formatStrategySource={(model) => formatStrategySource(model, locale())}
                spot={spot}
                currentSpot={currentSpot}
                waitingForSpot={!initializedBrowser || loadingSpot}
                onOpenSolverSettings={initializedBrowser ? openSolverSettings : undefined}
                onOpenRangeSettings={initializedBrowser ? () => showRangeSettings?.() : undefined}
                onCopySpot={initializedBrowser ? () => {
                  const failure = failedWasmSolve?.nodeKey === waitingNodeKey() ? failedWasmSolve : undefined
                  const text = formatStudySpotExport({
                    gametype, depth, playersCount: activePlayersCount, street: currentStreet, board: activeBoardStr,
                    preflopActions: effectivePreflopActions, flopActions: effectiveFlopActions,
                    turnActions: effectiveTurnActions, riverActions: effectiveRiverActions, historySpot,
                    actorPos: handProg.actorPos, villainPos: handProg.villainPos, potBb: handProg.currentPotBb,
                    facingBetBb: handProg.facingBetBb,
                    stacksBb: handProg.remainingBySeat, activeSeats: handProg.currentActivePositions,
                  }, currentSolveSettings, failure?.runs ?? (currentSpot && wasmRunsByResult.get(currentSpot)) ?? [], failure?.error)
                  return copyClassicRange(text, navigator.clipboard)
                } : undefined}
                multiwayPreflop={multiwayPreflop}
                displayedProgress={displayedProgress}
                showSolveProgress={showSolveProgress}
                solvingCfr={solvingCfr}
                livePreflopSampling={livePreflopSampling}
                fullTreeSolving={fullTreeSolving}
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
                savedRanges={customSeatRanges}
                solvingCfr={solvingCfr}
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
              <div
                class="rw-study-rail-progress"
                data-tst="study-rail-progress"
                data-solving={solvingCfr ? 'true' : undefined}
                data-progress={displayedProgress}
                style={{ '--study-rail-progress': displayedProgress / 100 }}
                aria-hidden="true"
                mix={ref((el) => { cfrRailProgressEl = el })}
              />
            </div>

            <div class="flex flex-col gap-2.5 min-w-0" data-tst="study-controls">
              <div class="rw-surface flex flex-col min-w-0">
                {livePreflopEvidence ? (
                  <details class="border-b border-white/10 px-3 py-2 text-[11px] text-text-secondary" data-tst="study-live-preflop-evidence">
                    <summary class="cursor-pointer text-text-primary">{copy.sampling.live} · {livePreflopEvidence.livePositions.join(' / ')}</summary>
                    <dl class="grid gap-1 pt-2">
                      <div><dt class="inline font-semibold">{copy.sampling.continuation}{' '}</dt><dd class="inline">{livePreflopEvidence.terminalDecision
                        ? copy.sampling.terminal : copy.sampling.halfPot}</dd></div>
                      <div><dt class="inline font-semibold">{copy.sampling.rangesBySeat}{' '}</dt><dd class="inline">{Object.entries(livePreflopEvidence.rangeSources)
                        .map(([pos, source]) => `${pos} ${copy.sampling.ranges[source]}`).join(' · ')}</dd></div>
                      <div><dt class="inline font-semibold">{copy.sampling.iterationsPerSeed}{' '}</dt><dd class="inline">
                        {livePreflopEvidence.trainingIterations} / {livePreflopEvidence.evaluationIterations}
                        {' · '}{copy.sampling.seeds}{' '}{livePreflopEvidence.seeds.join(copy.sampling.seedSeparator)}
                      </dd></div>
                      <div><dt class="inline font-semibold">{copy.sampling.stableCoverage}{' '}</dt><dd class="inline">{(livePreflopEvidence.stableMass * 100).toFixed(1)}%</dd></div>
                      {livePreflopEvidence.evUnit === 'prize' ? <div>{copy.sampling.prizeBaseline}</div> : null}
                    </dl>
                  </details>
                ) : null}
                {sampleEvidence ? (
                  <details class="border-b border-white/10 px-3 py-2 text-[11px] text-text-secondary" data-tst="study-sampled-evidence">
                    <summary class="cursor-pointer text-text-primary">{copy.sampling.offline} · {sampleEvidence.livePositions.join(' / ')}</summary>
                    <dl class="grid gap-1 pt-2">
                      <div><dt class="inline font-semibold">{copy.sampling.continuation}{' '}</dt><dd class="inline">{sampleEvidence.continuation}</dd></div>
                      <div><dt class="inline font-semibold">{copy.sampling.rangeSource}{' '}</dt><dd class="inline">{sampleEvidence.rangeSource}</dd></div>
                      {sampleEvidence.conditionalStatsAvailable === false ? <div>{copy.sampling.noConditionalStats}</div> : null}
                      <div><dt class="inline font-semibold">{copy.sampling.seeds}{' '}</dt><dd class="inline">{sampleEvidence.seeds.join(copy.sampling.seedSeparator)}</dd></div>
                      <div><dt class="inline font-semibold">{copy.sampling.iterations}{' '}</dt><dd class="inline">{sampleEvidence.trainingIterations} / {sampleEvidence.evaluationIterations}</dd></div>
                      <div><dt class="inline font-semibold">{sampleEvidence.sampledBrEvaluation === 'holdout' ? copy.sampling.holdout : copy.sampling.nashConv}{' '}</dt><dd class="inline">{sampleEvidence.sampledNashConv !== undefined
                        ? `${new Intl.NumberFormat(locale(), { maximumFractionDigits: 3 }).format(sampleEvidence.sampledNashConv)} ${sampleEvidence.utilityUnits === 'chips' ? copy.sampling.chipUnits : copy.sampling.prizeUnits}`
                        : `${sampleEvidence.sampledNashConvBb100} bb/100`}</dd></div>
                      {sampleEvidence.sampledBrEvaluation === 'holdout' &&
                        (sampleEvidence.sampledNashConv ?? sampleEvidence.sampledNashConvBb100 ?? 0) < 0 ? (
                        <div>{copy.sampling.negativeHoldout}</div>
                      ) : null}
                      <div class="break-all"><dt class="inline font-semibold">{copy.sampling.hash}{' '}</dt><dd class="inline">{sampleEvidence.modelSha256}</dd></div>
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
                    isRangeView={isRangeView}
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
                    <div class="rw-study-matrix-controls flex min-w-0 flex-col gap-2.5">
                      <StudyMatrixDisplayOptions
                        disabled={!matrixOptionsAvailable}
                        sampled={Boolean(sampledPositions)}
                        showStats={showConditionalStats}
                        showEquity={!fullTreeEvidence || Boolean(fullTreeEvidence.sampledStudy)}
                        matrixDisplay={matrixDisplay}
                        selectMatrixDisplay={selectMatrixDisplay}
                      />
                      <StudyHandFilters
                        disabled={!matrixOptionsAvailable}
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
                        onSelectMadeCategory={onSelectMadeCategory}
                        onSelectDrawCategory={onSelectDrawCategory}
                        onSelectSuit={onSelectSuit}
                      />
                      <StudyInlineNodelock
                        selectedHand={selectedHand}
                        isCellLocked={isCellLocked}
                        unavailableReason={nodelockUnavailableReason}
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
                      />
                    </div>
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
                  showChipStacks
                  activeSeatPos={tableSeats.find((seat) => seat.isHero)?.pos}
                  potBb={spot.potBb}
                  boardCards={boardCardsList}
                  seats={tableSeats}
                  transitionKey={`${spot.street}:${spot.preflopActions}:${spot.flopActions}:${spot.turnActions}:${spot.riverActions}:${spot.historySpot}`}
                />
              </div>

              {/* Bottom Inspector */}
              {showDecisionDetails || showPostflopWorkspace ? <div class="rw-surface rw-inspector-box p-3 flex-1 min-w-0" data-tst="study-right-inspector">
                <div class="rw-toggle-group" role="tablist" aria-label={copy.tableData} mix={on('keydown', (event) => handleDataTabKeydown(event))}>
                  {STUDY_DATA_TABS.map((id) => (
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
                      {copy.dataTabs[id]}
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
                  {dataTab === 'breakdown' && showDecisionDetails ? (
                    <StudyBreakdown spot={spot} colorByCode={colorByCode} />
                  ) : dataTab === 'reports' ? (
                    <StudyFlopReports
                      reportSearch={reportSearch}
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
                  ) : showDecisionDetails ? (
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
                  ) : <p class="p-3 text-[12px] text-text-secondary">{copy.noStrategy}</p>}
                </div>
              </div> : null}
            </aside>
          </div>

          {/* Game mode selector */}
          <StudyGameModeDialog
            gmfPinned={gmfPinned}
            initializedBrowser={initializedBrowser}
            gmfOpen={gmfOpen}
            gmfResetHistory={gmfResetHistory}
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
          {renderSolverSettings(currentStreet, handProg)}
          <StudyRangeSettingsDialog
            solveUnavailable={customSolveUnavailable}
            getOverview={() => rangeOverview ??= studyRangeOverview(handProg, boardCardsList, customSeatRanges, (street, seat, range) => {
              if (range === undefined) delete customSeatRanges[street][seat]
              else customSeatRanges[street][seat] = range
              if (street !== currentStreet || !handProg.currentActivePositions.includes(seat)) {
                void handle.update()
                return
              }
              // Confirming an unsaved edit can also start a solve in the same click.
              const seq = requestSeq
              queueMicrotask(() => {
                if (!handle.signal.aborted && seq === requestSeq) void loadSpotSolution()
              })
            })}
            setOpen={(open) => { showRangeSettings = open }}
            perSeat={customRangesBySeat}
            locks={customDraft.locks}
            betSizesText={betSizesText}
            removeNodelock={removeNodelock}
            solvingCfr={solvingCfr}
            solveProgress={solveProgress}
            view={view}
            onBetSizesChange={(value) => {
              betSizesText = value
              void handle.update()
            }}
            onSolve={onSolve}
            setSolveButtonLabelRef={(el) => {
              cfrSolveBtnLabelEl = el
            }}
            onReturnToStrategy={onReturnToStrategy}
          />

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
            exportTitle={exportTitle}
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
      return <LocaleScope locale={locale()}>{workspace}</LocaleScope>
    }
  },
)
