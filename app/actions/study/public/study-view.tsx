/**
 * Remix 3 client entry for River Workbench Study Solution Browser, Custom AI CFR,
 * Aggregated Flop Reports, PLO, Study Plans, Coaching Archive, and Weekly Practice.
 *
 * Uses read-only precomputed /game-modes/, /solutions/spot-solution/,
 * /solutions/aggregated-reports/, /solutions/saved-spots/
 * and client-side Web Worker CFR (`runBrowserCfrSolve`) for Custom AI, fallback spots, and Nodelocking.
 */
import { clientEntry, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { cards, cardText, grid } from '../../../data/public/poker.js'
import { runBrowserCfrSolve } from '../../../data/public/solver-client.ts'
import { routes } from '../../../routes.ts'
import { CardMini, WorkbenchIcon } from '../../../ui/public/icons.tsx'
import { routeHref } from '../../../ui/public/navigation.tsx'
import { appearanceKey, parseAppearance } from '../../../ui/public/settings-model.ts'
import { classicRangeExport, copyClassicRange } from './range-export.ts'
import {
  COACHING_SESSIONS,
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
  PLO_BUCKETS,
  WEEKLY_PRACTICE_ARCHIVE,
  STUDY_PLANS,
  UPCOMING_COACHINGS,
  getStudyPlanBySlug,
} from './study-gmf.ts'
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
  defaultGmfFilters,
  filterGameModes,
  formatBoardCompact,
  getCurrentStreetStatus,
  getDefaultPreflopLineForMode,
  getTableSeatLayoutCoords,
  inferPlayersCountFromGametype,
  normalizeBrowserSolve,
  normalizeClosedStreetActions,
  normalizeRangeTextForCfr,
  normalizeSpotSolution,
  parseBoardCards,
  parseStudySearchParams,
  pickRandomFlopBoard,
  pickRandomNextBoardCard,
  type CustomSolveDraft,
  type FlopReportItem,
  type GameModeItem,
  type GameVariant,
  type GmfFilters,
  type MatrixCell,
  type NodelockEntry,
  type SavedSpotItem,
  type SpotSolutionModel,
  type StudyTab,
} from './study-types.ts'

export const StudyPage = clientEntry(
  import.meta.url,
  function StudyPage(handle: Handle<{ active?: boolean; subpage?: string }>) {
    // Dialog refs
    let gmfDialog: HTMLDialogElement | undefined
    let boardDialog: HTMLDialogElement | undefined
    let savedDialog: HTMLDialogElement | undefined
    let exportDialog: HTMLDialogElement | undefined
    let nodelockDialog: HTMLDialogElement | undefined
    let railEl: HTMLElement | undefined

    // Primary Study Solution state
    let activeTab: StudyTab = 'strategy'
    let variant: GameVariant = 'nlholdem'
    let gametype = DEFAULT_OFFLINE_SPOT.gametype
    let depth = DEFAULT_OFFLINE_SPOT.depth
    let board = DEFAULT_OFFLINE_SPOT.board
    let preflopActions = DEFAULT_OFFLINE_SPOT.preflopActions
    let flopActions = ''
    let turnActions = ''
    let riverActions = ''
    let historySpot = 0

    let spot: SpotSolutionModel = DEFAULT_OFFLINE_SPOT
    let chosenHand = 'AKs'
    let hoveredHand: string | null = null
    let matrixMetric: 'strategy' | 'ev' | 'eq' | 'eqr' = 'strategy'
    let matrixSearch = ''
    let highlightActionCode: string | null = null
    let loadingSpot = false
    let solvingCfr = false
    let solveProgress = 0
    let statusMessage = ''

    // Right inspector state
    let rightTopTab: 'table' | 'overview' = 'table'
    let rightBottomTab: 'hands' | 'summary' | 'filters' | 'blockers' = 'hands'
    let showOnlyChosenCombos = true
    let filterMadeCat = 'all'
    let filterDrawCat = 'all'
    let filterSuit: 'all' | 's' | 'h' | 'd' | 'c' = 'all'

    // GMF modal state
    let gameModes: GameModeItem[] = DEFAULT_GAME_MODES
    let gmfTab: 'library' | 'ai_sols' = 'library'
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
    let boardSuit: 's' | 'h' | 'd' | 'c' = 's'

    // Aggregated Flop Reports state
    let reportsRows: FlopReportItem[] = []
    let reportsTotal = 0
    let reportsLoading = false
    let reportSuitClass: 'all' | 'rainbow' | 'flush_draw' | 'monotone' = 'all'
    let reportPairClass: 'all' | 'unpaired' | 'paired' | 'trips' = 'all'
    let reportConnClass: 'all' | 'disconnected' | 'oesd' | 'connected' = 'all'
    let reportSubset: 'all' | '25' | '49' | '85' = '85'
    let reportHighCard = 'all'
    let reportSortBy: 'flop' | 'oopEq' | 'ipEq' | 'oopEv' | 'ipEv' | 'betFreq' | 'checkFreq' = 'betFreq'
    let reportSortDir: 'asc' | 'desc' = 'desc'
    let reportSearch = ''

    // Custom AI & Nodelocking state
    let customDraft: CustomSolveDraft = {
      board: 'Ts7h3s',
      pot: 14.5,
      stack: 23,
      actor: 'OOP',
      facingBetBb: 0,
      oopRange: 'QQ+,AKs,AKo,AQs,AJs,KQs,QJs,JTs,T9s,98s,77,33',
      ipRange: 'JJ+,AKs,AKo,AQs,AQo,KQs,QJs,JTs,T9s,98s,87s,66',
      betSizes: [33, 75, 125],
      iterations: 240,
      locks: [],
    }
    let betSizesText = '33, 75, 125'
    let lockEditHand = 'AKs'
    let lockEditProbs: Record<string, number> = {}
    let breakdownGroupFilter: 'all' | 'made' | 'draw' = 'all'

    // Saved spots & export state
    let savedSpots: SavedSpotItem[] = []
    let saveSpotName = ''
    let exportText = ''
    let exportCount = 0
    let copyToast = ''

    // Static sections state (Plans / Coaching / WEEKLY_PRACTICE / PLO)
    let expandedPlanSlug = ''
    let completedStepsByPlan: Record<string, number[]> = {}
    let coachingTab: 'previous' | 'upcoming' = 'previous'
    let coachingFormat: '全部' | 'Cash' | 'MTT' | 'Spin & Go' | '理论' = '全部'
    let coachingCoach = '全部'
    let coachingSearch = ''
    let coachingOnlyFav = false
    let coachingOnlyUnwatched = false
    let coachingSort: 'newest' | 'oldest' = 'newest'
    let coachingFavorites = new Set<string>(['0552ee89-90cf-4c40-b3ec-cfdf8f748b40'])
    let coachingWatched = new Set<string>()
    let activeCoachingId = COACHING_SESSIONS[0]!.id
    let weeklyPracticeTab: 'current' | 'archive' = 'current'
    let weeklyPracticeExpanded = false
    let weeklyPracticeChecklist = new Set<string>()
    let ploMode: 'plo4' | 'plo5' = 'plo4'

    // Dynamic appearance colors
    let appearanceVars: Record<string, string> = {}

    let requestSeq = 0
    let initializedBrowser = false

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
      if (tabToWrite === 'plans' || tabToWrite === 'coaching' || tabToWrite === 'spot' || tabToWrite === 'plo') return
      const qs = buildStudyQueryString({
        tab: tabToWrite,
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
          : `${routeHref('study', tabToWrite === 'strategy' ? 'strategy' : tabToWrite)}?${qs}`
      window.history.replaceState(null, '', nextUrl)
    }

    const runCfrForSpot = async (
      overrides?: Partial<CustomSolveDraft>,
      meta?: { reason?: string },
    ) => {
      const seq = ++requestSeq
      solvingCfr = true
      solveProgress = 8
      const req: CustomSolveDraft = {
        ...customDraft,
        ...overrides,
        board: overrides?.board ?? (board || customDraft.board),
      }
      statusMessage = meta?.reason ?? '正在浏览器 Web Worker 中运行实时 CFR 求解…'
      void handle.update()
      try {
        const res = await runBrowserCfrSolve(
          {
            board: req.board,
            pot: req.pot,
            stack: req.stack,
            actor: req.actor,
            facingBetBb: req.facingBetBb,
            oopRange: normalizeRangeTextForCfr(req.oopRange),
            ipRange: normalizeRangeTextForCfr(req.ipRange),
            betSizes: req.betSizes,
            iterations: req.iterations,
            locks: req.locks,
          },
          (pct) => {
            if (seq !== requestSeq || handle.signal.aborted) return
            solveProgress = pct
            void handle.update()
          },
        )
        if (seq !== requestSeq || handle.signal.aborted) return
        spot = normalizeBrowserSolve(res, {
          gametype,
          depth,
          preflopActions,
          flopActions,
          turnActions,
          riverActions,
          historySpot,
          potType: req.locks.length > 0 ? 'Nodelocked CFR' : 'Custom Web Worker CFR',
        })
        solveProgress = 100
        statusMessage = `Web Worker CFR 已完成 (${res.iterations} 次迭代 · ${res.elapsedMs}ms · Exploitability ${res.exploitabilityBb100} bb/100)`
      } catch (err) {
        if (seq !== requestSeq) return
        statusMessage = `CFR 求解出错：${err instanceof Error ? err.message : String(err)}`
      } finally {
        if (seq === requestSeq) {
          solvingCfr = false
          void handle.update()
        }
      }
    }

    const deriveOpenStreetCfrContext = (actionsStr: string, potVal: number, stackVal: number) => {
      const analysis = analyzeStreetActions(actionsStr)
      const tokens = analysis.tokens
      const actor: 'OOP' | 'IP' = tokens.length % 2 === 0 ? 'OOP' : 'IP'
      const lastTok = (tokens[tokens.length - 1] ?? '').toUpperCase()
      let facingBetBb = 0
      if (lastTok.startsWith('B')) {
        const pct = Number(lastTok.slice(1)) || 33
        facingBetBb = Math.min(stackVal, Number(((potVal * pct) / 100).toFixed(1)))
      } else if (lastTok.startsWith('R') && lastTok !== 'RAI') {
        facingBetBb = Math.min(stackVal, Number(lastTok.slice(1)) || Number((potVal * 0.75).toFixed(1)))
      } else if (lastTok === 'RAI' || lastTok === 'AI') {
        facingBetBb = stackVal
      }
      return { actor, facingBetBb }
    }

    const getActivePlayersCount = () =>
      gameModes.find((m) => m.id === gametype)?.players ?? inferPlayersCountFromGametype(gametype)

    const loadSpotSolution = async (opts?: { forceCfrIfMissing?: boolean }) => {
      if (typeof window === 'undefined') return
      const activePlayers = getActivePlayersCount()
      const boardCards = parseBoardCards(board)
      if (boardCards.length === 0) {
        preflopActions = analyzePreflopActions(preflopActions, activePlayers, Number(depth) || 100).normalized
        flopActions = ''
        turnActions = ''
        riverActions = ''
      } else {
        flopActions = normalizeClosedStreetActions(flopActions)
        turnActions = normalizeClosedStreetActions(turnActions)
        riverActions = normalizeClosedStreetActions(riverActions)
      }

      const streetStatus = getCurrentStreetStatus({
        board,
        preflopActions,
        flopActions,
        turnActions,
        riverActions,
        playersCount: activePlayers,
        depth,
      })

      if (streetStatus.closed) {
        ++requestSeq
        loadingSpot = false
        solvingCfr = false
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
          spot = {
            ...spot,
            gametype,
            depth,
            street: streetStatus.street,
            board,
            preflopActions,
            flopActions,
            turnActions,
            riverActions,
            historySpot,
          }
          if (streetStatus.reason === 'fold') {
            const streetLabel = streetStatus.street === 'flop' ? '翻牌圈' : streetStatus.street === 'turn' ? '转牌圈' : '河牌圈'
            statusMessage = `本手已在${streetLabel}弃牌结束 (${streetStatus.actionsStr})`
          } else if (streetStatus.nextStreet === 'turn') {
            statusMessage =
              streetStatus.reason === 'check_check'
                ? '翻牌圈双方过牌结束 (X-X)，请发出转牌继续分析。'
                : `翻牌圈跟注结束 (${streetStatus.actionsStr})，请发出转牌继续分析。`
          } else if (streetStatus.nextStreet === 'river') {
            statusMessage =
              streetStatus.reason === 'check_check'
                ? '转牌圈双方过牌结束 (X-X)，请发出河牌继续分析。'
                : `转牌圈跟注结束 (${streetStatus.actionsStr})，请发出河牌继续分析。`
          } else {
            statusMessage = `河牌圈行动已结束 (${streetStatus.actionsStr}) · 进入摊牌结算。`
          }
        }
        void handle.update()
        return
      }

      const seq = ++requestSeq
      loadingSpot = true
      statusMessage = '正在查询预计算 GTO 决策库…'
      void handle.update()

      try {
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
          spot: any
        }

        const precomputedUsable =
          Boolean(data.found && data.spot && customDraft.locks.length === 0) &&
          (boardCards.length > 0 || activePlayers === 6)

        if (precomputedUsable) {
          spot = normalizeSpotSolution(data.spot)
          customDraft = {
            ...customDraft,
            board: spot.board || customDraft.board,
            pot: spot.potBb || 14.5,
            stack: spot.stackBb || 30,
            actor: spot.actorPos === 'BTN' || spot.actorPos === 'CO' || spot.actorPos === 'IP' ? 'IP' : 'OOP',
          }
          statusMessage = `预计算 GTO 库 · ${spot.actorPos} vs ${spot.villainPos} · 底池 ${spot.potBb} bb`
          loadingSpot = false
          void handle.update()
          return
        }

        loadingSpot = false
        if (boardCards.length === 0) {
          spot = computePreflopFallbackSpot({
            gametype,
            depth,
            preflopActions,
            historySpot,
            playersCount: activePlayers,
          })
          statusMessage = `翻前推演 · ${spot.actorPos} vs ${spot.villainPos} · 底池 ${spot.potBb} bb`
          void handle.update()
          return
        }

        if (opts?.forceCfrIfMissing !== false) {
          const potVal = spot.potBb || 14.5
          const stackVal = spot.stackBb || Number(depth) || 30
          const cfrCtx =
            streetStatus.street === 'flop' || streetStatus.street === 'turn' || streetStatus.street === 'river'
              ? deriveOpenStreetCfrContext(streetStatus.actionsStr, potVal, stackVal)
              : { actor: customDraft.actor, facingBetBb: customDraft.facingBetBb }

          await runCfrForSpot(
            {
              board,
              pot: potVal,
              stack: stackVal,
              actor: cfrCtx.actor,
              facingBetBb: cfrCtx.facingBetBb,
            },
            {
              reason:
                customDraft.locks.length > 0
                  ? `已应用 ${customDraft.locks.length} 个 Nodelock 节点锁 · Web Worker CFR 重算中…`
                  : '该分支超出预计算库覆盖范围，已自动切换浏览器 Web Worker CFR 求解…',
            },
          )
        }
      } catch (err) {
        if (seq !== requestSeq) return
        loadingSpot = false
        statusMessage = `加载决策点失败：${err instanceof Error ? err.message : String(err)}`
        void handle.update()
      }
    }

    const loadAggregatedReports = async () => {
      if (typeof window === 'undefined') return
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
        let data = (await res.json()) as { rows: FlopReportItem[]; total: number }
        // If current gamemode/depth has no pre-aggregated report rows, fall back to Cash 100bb canonical 85 flops
        if ((data.total ?? 0) === 0 && (gametype !== 'Cash6mGeneral_6mNL50R50' || depth !== '100')) {
          q.set('gametype', 'Cash6mGeneral_6mNL50R50')
          q.set('depth', '100')
          q.delete('preflop_actions')
          res = await fetch(`${routes.workbenchApi.aggregatedReports.href()}?${q.toString()}`, {
            signal: handle.signal,
          })
          data = (await res.json()) as { rows: FlopReportItem[]; total: number }
        }
        reportsRows = data.rows ?? []
        reportsTotal = data.total ?? reportsRows.length
      } catch {
        reportsRows = []
        reportsTotal = 0
      } finally {
        reportsLoading = false
        void handle.update()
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
      variant = parsed.variant
      gametype = parsed.gametype
      depth = parsed.depth
      board = parsed.board
      preflopActions = parsed.preflopActions
      flopActions = parsed.flopActions
      turnActions = parsed.turnActions
      riverActions = parsed.riverActions
      historySpot = parsed.historySpot
      if (variant === 'plo5') ploMode = 'plo5'
      else if (variant === 'plo4') ploMode = 'plo4'

      const initPlayersCount = getActivePlayersCount()
      const initStreetStatus = getCurrentStreetStatus({
        board,
        preflopActions,
        flopActions,
        turnActions,
        riverActions,
        playersCount: initPlayersCount,
        depth,
      })
      if (parseBoardCards(board).length === 0) {
        spot = computePreflopFallbackSpot({
          gametype,
          depth,
          preflopActions,
          historySpot,
          playersCount: initPlayersCount,
        })
      } else {
        spot = {
          ...spot,
          gametype,
          depth,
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
      if (!sub.startsWith('plan:') && sub !== 'plans' && sub !== 'coaching' && sub !== 'spot') {
        void loadGameModesAndSaved()
        if (activeTab === 'custom' && !initStreetStatus.closed) {
          void runCfrForSpot(undefined, { reason: 'Custom AI Web Worker 初始化计算中…' })
        } else if (activeTab === 'reports') {
          void loadAggregatedReports()
          void loadSpotSolution()
        } else {
          void loadSpotSolution()
        }
      }

      const onVariant = (e: Event) => {
        const detail = (e as CustomEvent<{ variant?: GameVariant }>).detail
        if (!detail?.variant) return
        variant = detail.variant
        if (variant === 'plo4' || variant === 'plo5') {
          ploMode = variant
          activeTab = 'plo'
          gametype = variant === 'plo5' ? 'PLO5Cash6m500zSimpleAI' : 'PLO4Cash6m500zSimpleAI'
          depth = '100'
        } else if (activeTab === 'plo') {
          activeTab = 'strategy'
          gametype = 'Cash6mGeneral_6mNL25R25'
          depth = '30'
        }
        void handle.update()
      }

      const onStorage = (e: StorageEvent) => {
        if (e.key === appearanceKey) {
          applyAppearanceFromStorage()
          void handle.update()
        }
      }

      window.addEventListener('workbench:variant', onVariant, { signal: handle.signal })
      window.addEventListener('storage', onStorage, { signal: handle.signal })
    })

    const currentSection = (): StudyTab | `plan:${string}` => {
      const sub = handle.props.subpage ?? ''
      if (sub.startsWith('plan:')) return sub as `plan:${string}`
      if (sub === 'plans' || sub === 'coaching' || sub === 'spot' || sub === 'plo') return sub
      if (
        !initializedBrowser &&
        (sub === 'reports' || sub === 'ranges' || sub === 'breakdown' || sub === 'custom' || sub === 'strategy')
      ) {
        return sub
      }
      return activeTab
    }

    const selectTab = (tab: StudyTab) => {
      activeTab = tab
      syncBrowserUrl(tab)
      if (tab === 'reports' && reportsRows.length === 0) {
        void loadAggregatedReports()
      }
      if (tab === 'custom') {
        void runCfrForSpot(undefined, { reason: 'Custom AI Web Worker 求解中…' })
      }
      void handle.update()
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
        ploMode = mode.variant
      } else {
        variant = 'nlholdem'
      }
      if (!gmfPinned) gmfDialog?.close()
      syncBrowserUrl(activeTab)
      void loadSpotSolution()
      if (activeTab === 'reports') void loadAggregatedReports()
    }

    const openBoardPicker = (slotOverride?: number) => {
      const currentBoardStr = initializedBrowser ? board : spot.board
      boardDraft = parseBoardCards(currentBoardStr).map((c) => c.code)
      boardSlot =
        typeof slotOverride === 'number'
          ? Math.min(Math.max(0, slotOverride), Math.min(boardDraft.length, 4))
          : Math.min(boardDraft.length, 4)
      boardSuit = (boardDraft[boardSlot]?.[1] as 's' | 'h' | 'd' | 'c') ?? 's'
      boardDialog?.showModal()
      void handle.update()
    }

    const applyBoardDraft = () => {
      const prevBoard = board
      const prevCards = parseBoardCards(prevBoard)
      const nextBoard = formatBoardCompact(boardDraft)
      const nextCards = parseBoardCards(nextBoard)
      board = nextBoard
      if (nextCards.length >= 3 && !preflopActions) {
        preflopActions = getDefaultPreflopLineForMode(gametype)
      }
      if (nextCards.length === 0) {
        preflopActions = ''
        flopActions = ''
        turnActions = ''
        riverActions = ''
        historySpot = 0
      } else if (nextCards.length === 3) {
        flopActions = normalizeClosedStreetActions(flopActions)
        turnActions = ''
        riverActions = ''
        historySpot = flopActions ? analyzeStreetActions(flopActions).tokens.length : 0
      } else if (nextCards.length === 4) {
        const normFlop = normalizeClosedStreetActions(flopActions)
        flopActions = normFlop || 'X-B33-C'
        if (prevCards.length !== 4 || prevBoard !== nextBoard) {
          turnActions = ''
          historySpot = 0
        } else {
          turnActions = normalizeClosedStreetActions(turnActions)
        }
        riverActions = ''
      } else if (nextCards.length === 5) {
        const normFlop = normalizeClosedStreetActions(flopActions)
        const normTurn = normalizeClosedStreetActions(turnActions)
        flopActions = normFlop || 'X-B33-C'
        turnActions = normTurn || 'X-B75-C'
        if (prevCards.length !== 5 || prevBoard !== nextBoard) {
          riverActions = ''
          historySpot = 0
        } else {
          riverActions = normalizeClosedStreetActions(riverActions)
        }
      }
      customDraft = { ...customDraft, board: nextBoard || 'Ts7h3s', actor: 'OOP', facingBetBb: 0 }
      boardDialog?.close()
      syncBrowserUrl(activeTab)
      if (activeTab === 'custom' && nextCards.length >= 3) {
        void runCfrForSpot({ board: customDraft.board, actor: 'OOP', facingBetBb: 0 })
      } else {
        void loadSpotSolution()
      }
    }

    const dealRandomFlop = (explicitFlop?: string) => {
      const nextBoard = explicitFlop && parseBoardCards(explicitFlop).length === 3 ? explicitFlop : pickRandomFlopBoard()
      const activePlayers = getActivePlayersCount()
      const pf = analyzePreflopActions(preflopActions, activePlayers, Number(depth) || 100)
      preflopActions = pf.normalized || getDefaultPreflopLineForMode(gametype)
      board = nextBoard
      flopActions = ''
      turnActions = ''
      riverActions = ''
      historySpot = 0
      customDraft = {
        ...customDraft,
        board: nextBoard,
        actor: 'OOP',
        facingBetBb: 0,
      }
      spot = {
        ...spot,
        gametype,
        depth,
        street: 'flop',
        board: nextBoard,
        preflopActions,
        flopActions: '',
        turnActions: '',
        riverActions: '',
        historySpot: 0,
      }
      syncBrowserUrl(activeTab)
      if (activeTab === 'custom') {
        void runCfrForSpot({ board: nextBoard, actor: 'OOP', facingBetBb: 0 })
      } else {
        void loadSpotSolution()
      }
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

      const nextCards = [...currentCards, nextCard]
      const nextBoard = formatBoardCompact(nextCards)
      if (currentCards.length === 3) {
        flopActions = normalizeClosedStreetActions(flopActions) || 'X-X'
        turnActions = ''
        riverActions = ''
      } else {
        flopActions = normalizeClosedStreetActions(flopActions) || 'X-B33-C'
        turnActions = normalizeClosedStreetActions(turnActions) || 'X-X'
        riverActions = ''
      }
      board = nextBoard
      historySpot = 0
      customDraft = {
        ...customDraft,
        board: nextBoard,
        actor: 'OOP',
        facingBetBb: 0,
      }
      spot = {
        ...spot,
        gametype,
        depth,
        street: nextCards.length === 4 ? 'turn' : 'river',
        board: nextBoard,
        preflopActions,
        flopActions,
        turnActions,
        riverActions,
        historySpot: 0,
      }
      syncBrowserUrl(activeTab)
      if (activeTab === 'custom') {
        void runCfrForSpot({ board: nextBoard, actor: 'OOP', facingBetBb: 0 })
      } else {
        void loadSpotSolution()
      }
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
      })
      const popped = status.analysis.tokens.slice(0, -1).join('-')
      const nextHist = Math.max(0, status.analysis.tokens.length - 1)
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
      } else if (status.street === 'river') {
        riverActions = popped
      }
      historySpot = nextHist
      syncBrowserUrl(activeTab)
      void loadSpotSolution()
    }

    const openNodelockEditor = (hand: string) => {
      lockEditHand = hand
      const cell = spot.matrix[hand]
      const init: Record<string, number> = {}
      const existing = customDraft.locks.find((l) => l.hand === hand)
      for (const a of spot.actions) {
        const val = existing ? (existing.probs[a.code] ?? 0) : (cell?.probs[a.code] ?? 0)
        init[a.code] = Math.round(val * 100)
      }
      lockEditProbs = init
      nodelockDialog?.showModal()
      void handle.update()
    }

    const applyNodelock = async () => {
      const sum = Object.values(lockEditProbs).reduce((a, b) => a + Math.max(0, b), 0)
      const norm: Record<string, number> = {}
      for (const a of spot.actions) {
        norm[a.code] = sum > 0 ? Number((Math.max(0, lockEditProbs[a.code] ?? 0) / sum).toFixed(4)) : 1 / Math.max(1, spot.actions.length)
      }
      const nextLocks: NodelockEntry[] = [
        ...customDraft.locks.filter((l) => l.hand !== lockEditHand),
        { hand: lockEditHand, probs: norm },
      ]
      customDraft = { ...customDraft, locks: nextLocks }
      nodelockDialog?.close()
      await runCfrForSpot(
        { locks: nextLocks, board: board || customDraft.board },
        { reason: `已锁定 ${lockEditHand} 策略并触发浏览器 Web Worker CFR 重新平衡…` },
      )
    }

    const removeNodelock = async (hand: string) => {
      const nextLocks = customDraft.locks.filter((l) => l.hand !== hand)
      customDraft = { ...customDraft, locks: nextLocks }
      if (nextLocks.length === 0 && activeTab !== 'custom') {
        await loadSpotSolution()
      } else {
        await runCfrForSpot({ locks: nextLocks }, { reason: `已移除 ${hand} 节点锁并重算平衡…` })
      }
    }

    const openRangeExport = () => {
      const handsPayload = spot.combos.map((c) => ({
        combo: c.combo,
        reach: (spot.matrix[c.hand]?.reach ?? c.weight) || 0,
      }))
      const spacedBoard = parseBoardCards(spot.board)
        .map((c) => c.code)
        .join(' ')
      const out = classicRangeExport(handsPayload, spacedBoard, {
        cards: (t: string) => cards(t).filter((x): x is number => typeof x === 'number'),
        cardText: (c: number) => String(cardText(c) ?? ''),
      })
      exportText = out.text || Object.values(spot.matrix).filter((m) => m.reach > 0.1).map((m) => `${m.hand}:${m.reach.toFixed(2)}`).join(', ')
      exportCount = out.count || Object.values(spot.matrix).filter((m) => m.reach > 0.1).length
      copyToast = ''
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
          statusMessage = `已保存场景：${created.name}`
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

    return () => {
      const view = currentSection()

      // ==================== STUDY PLANS DETAIL (/study-plans/plan/:slug) ====================
      if (typeof view === 'string' && view.startsWith('plan:')) {
        const slug = view.slice(5)
        const plan = getStudyPlanBySlug(slug)
        const doneList = completedStepsByPlan[plan.slug] ?? []
        return (
          <section id="study" data-view="study" class="rw-study-container" aria-label={plan.title}>
            <div class="flex flex-wrap items-center justify-between gap-3">
              <a
                href={routes.studyPlans.dashboard.href()}
                class="rw-btn rw-btn-md rw-btn-outline inline-flex items-center gap-1.5"
              >
                <span>← 返回学习计划总览</span>
              </a>
              <div class="flex items-center gap-2">
                <span class="rw-badge-new">{plan.format}</span>
                <span class="rounded-full border border-white/10 bg-paper-elevation3 px-2.5 py-0.5 text-[11px] font-semibold text-text-secondary">
                  {plan.tier} · {doneList.length} / {plan.steps} 已完成
                </span>
              </div>
            </div>

            <div class="rw-plan-card bg-paper-elevation1 border border-white/10 rounded-xl p-6">
              <div class="flex flex-col gap-3">
                <span class="text-[12px] font-semibold text-primary-main">{plan.audience}</span>
                <h1 class="font-heading text-[24px] font-bold text-text-primary">{plan.title}</h1>
                <p class="text-[13px] text-text-secondary leading-relaxed">{plan.sub}</p>
                <div class="h-2 w-full overflow-hidden rounded-full bg-paper-elevation4">
                  <div
                    class="h-full bg-button-primary-main transition-all"
                    style={{ width: `${Math.round((doneList.length / plan.steps) * 100)}%` }}
                  />
                </div>
                <div class="flex flex-wrap gap-2.5 pt-1">
                  <a href={routeHref('practice', 'trainer')} class="rw-btn rw-btn-md rw-btn-primary">
                    开始第一步训练
                  </a>
                  <a href={routes.solutions.index.href()} class="rw-btn rw-btn-md rw-btn-outline">
                    打开解算浏览器
                  </a>
                </div>
              </div>
              <img src={plan.img} alt={plan.title} class="w-full max-h-[160px] object-contain" />
            </div>

            <div class="flex flex-col gap-2.5">
              <h2 class="font-heading text-[16px] font-semibold text-text-primary">
                课程大纲 · Curriculum ({plan.lessons.length} 节精选核心课 / 共 {plan.steps} 步)
              </h2>
              {plan.lessons.map((lesson) => {
                const done = doneList.includes(lesson.step)
                return (
                  <div
                    key={lesson.step}
                    class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-paper-elevation2 p-4"
                  >
                    <div class="flex items-start gap-3 min-w-0 flex-1">
                      <button
                        type="button"
                        aria-pressed={done}
                        aria-label={`标记第 ${lesson.step} 课完成`}
                        class="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/15 bg-paper-elevation4 text-[11px] font-bold"
                        style={{
                          borderColor: done ? 'var(--palette-primary-main)' : undefined,
                          color: done ? 'var(--palette-primary-main)' : undefined,
                        }}
                        mix={on('click', () => {
                          const cur = new Set(completedStepsByPlan[plan.slug] ?? [])
                          if (cur.has(lesson.step)) cur.delete(lesson.step)
                          else cur.add(lesson.step)
                          completedStepsByPlan = { ...completedStepsByPlan, [plan.slug]: [...cur] }
                          void handle.update()
                        })}
                      >
                        {done ? '✓' : lesson.step}
                      </button>
                      <div class="flex flex-col gap-1 min-w-0">
                        <div class="flex flex-wrap items-center gap-2">
                          <span class="text-[11px] font-semibold text-primary-main">{lesson.module}</span>
                          <span class="rounded bg-paper-elevation4 px-1.5 py-0.5 text-[10px] text-text-secondary">
                            {lesson.kind} · {lesson.duration}
                          </span>
                        </div>
                        <strong class="text-[14px] font-semibold text-text-primary">{lesson.title}</strong>
                        <p class="text-[12px] text-text-secondary">{lesson.summary}</p>
                      </div>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                      {lesson.studyQuery ? (
                        <a
                          href={`/solutions?${lesson.studyQuery}`}
                          class="rw-btn rw-btn-sm rw-btn-outline"
                        >
                          在 Study 中查看
                        </a>
                      ) : null}
                      <a href={routeHref('practice', 'trainer')} class="rw-btn rw-btn-sm rw-btn-primary">
                        去训练
                      </a>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        )
      }

      // ==================== STUDY PLANS DASHBOARD (/study-plans/dashboard) ====================
      if (view === 'plans') {
        return (
          <section id="study" data-view="study" class="rw-study-container" aria-label="学习计划">
            <div class="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div class="flex items-center gap-2 mb-1">
                  <span class="rw-badge-new">STRUCTURED PATHS</span>
                </div>
                <h1 class="font-heading text-[24px] font-bold text-text-primary">学习计划 · Study Plans</h1>
                <p class="mt-1 text-[13px] text-text-secondary">
                  学习计划提供了一套结构化的课程、精选内容和训练练习，帮助你成为真正的 River Workbench！
                </p>
              </div>
              <a href={routes.solutions.index.href()} class="rw-btn rw-btn-md rw-btn-outline">
                返回策略浏览器
              </a>
            </div>

            {STUDY_PLANS.map((plan) => {
              const isExpanded = expandedPlanSlug === plan.slug
              const completed = (completedStepsByPlan[plan.slug] ?? []).length
              return (
                <article
                  key={plan.slug}
                  data-tst={`study-plan-card-${plan.slug}`}
                  class="rw-plan-card rounded-xl border border-white/10 bg-paper-elevation1 p-6"
                >
                  <div class="flex flex-col gap-2.5">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="rw-badge-new">{plan.format}</span>
                      <span class="rounded-full border border-white/10 bg-paper-elevation3 px-2 py-0.5 text-[11px] font-semibold text-text-secondary">
                        {plan.tier}
                      </span>
                      <span class="text-[12px] text-text-secondary tabular-nums">
                        Steps completed {completed} / {plan.steps}
                      </span>
                    </div>
                    <h2 class="font-heading text-[20px] font-bold text-text-primary">{plan.title}</h2>
                    <p class="text-[13px] leading-relaxed text-text-secondary">{plan.sub}</p>

                    {isExpanded ? (
                      <div class="mt-2 flex flex-col gap-2 rounded-lg border border-white/10 bg-paper-elevation2 p-3">
                        <div class="text-[11px] font-semibold text-primary-main">课程路线预览 · {plan.audience}</div>
                        {plan.lessons.map((l) => (
                          <div key={l.step} class="flex items-center justify-between gap-2 text-[12px]">
                            <span class="text-text-primary">
                              <strong class="text-primary-main mr-1.5">{l.step}.</strong>
                              {l.title}
                            </span>
                            <span class="text-text-secondary shrink-0">{l.kind} · {l.duration}</span>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    <div class="flex flex-wrap gap-2.5 pt-1.5">
                      <a
                        href={routes.studyPlans.plan.href({ slug: plan.slug })}
                        class="rw-btn rw-btn-md rw-btn-primary"
                      >
                        开始计划
                      </a>
                      <button
                        type="button"
                        class="rw-btn rw-btn-md rw-btn-outline"
                        aria-expanded={isExpanded}
                        mix={on('click', () => {
                          expandedPlanSlug = isExpanded ? '' : plan.slug
                          void handle.update()
                        })}
                      >
                        {isExpanded ? '收起大纲' : `See ${plan.steps} steps`}
                      </button>
                    </div>
                  </div>
                  <img src={plan.img} alt={plan.title} class="w-full max-h-[155px] object-contain" />
                </article>
              )
            })}

            <div class="rw-surface p-5 text-center rounded-xl border border-white/10 bg-paper-elevation1">
              <strong class="text-[15px] text-text-primary">即将上线 · Coming Soon</strong>
              <p class="mt-1 text-[12px] text-text-secondary">
                更多专项学习计划（PLO4/PLO5 进阶、Straddle+Ante 高额桌策略）正在筹备中。敬请期待！
              </p>
            </div>
          </section>
        )
      }

      // ==================== COACHING (/coaching/previous) ====================
      if (view === 'coaching') {
        const coaches = ['全部', ...Array.from(new Set(COACHING_SESSIONS.map((s) => s.coach)))]
        const filteredSessions = COACHING_SESSIONS.filter((s) => {
          if (coachingFormat !== '全部' && s.format !== coachingFormat) return false
          if (coachingCoach !== '全部' && s.coach !== coachingCoach) return false
          if (coachingOnlyFav && !coachingFavorites.has(s.id)) return false
          if (coachingOnlyUnwatched && coachingWatched.has(s.id)) return false
          if (coachingSearch.trim()) {
            const q = coachingSearch.trim().toLowerCase()
            if (!s.title.toLowerCase().includes(q) && !s.coach.toLowerCase().includes(q)) return false
          }
          return true
        }).sort((a, b) => (coachingSort === 'newest' ? b.num - a.num : a.num - b.num))

        const featured =
          COACHING_SESSIONS.find((s) => s.id === activeCoachingId) ?? filteredSessions[0] ?? COACHING_SESSIONS[0]!

        return (
          <section id="study" data-view="study" class="rw-study-container" aria-label="教练课">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 class="font-heading text-[24px] font-bold text-text-primary">教练课 · Coaching</h1>
                <p class="text-[13px] text-text-secondary">每周由顶级职业牌手带领拆解 GTO 实战与高额桌牌谱 · Archive &amp; Schedule</p>
              </div>
              <div class="rw-toggle-group" role="tablist" aria-label="教练课视图">
                <button
                  type="button"
                  role="tab"
                  data-tst="tab_previous_coachings"
                  class="rw-toggle-btn"
                  aria-selected={coachingTab === 'previous'}
                  aria-pressed={coachingTab === 'previous'}
                  mix={on('click', () => {
                    coachingTab = 'previous'
                    void handle.update()
                  })}
                >
                  上一个 (往期录像)
                </button>
                <button
                  type="button"
                  role="tab"
                  data-tst="tab_upcoming_coachings"
                  class="rw-toggle-btn"
                  aria-selected={coachingTab === 'upcoming'}
                  aria-pressed={coachingTab === 'upcoming'}
                  mix={on('click', () => {
                    coachingTab = 'upcoming'
                    void handle.update()
                  })}
                >
                  即将到来 (日程)
                </button>
              </div>
            </div>

            {coachingTab === 'upcoming' ? (
              <div class="flex flex-col gap-3" data-tst="coaching-sessions-view-upcoming">
                <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-paper-elevation1 p-4">
                  <div>
                    <strong class="text-[15px] text-text-primary">即将开始的教练直播排期</strong>
                    <p class="text-[12px] text-text-secondary mt-0.5">静态本地排期预览（未连接第三方日历或直播流）</p>
                  </div>
                  <div class="flex gap-2">
                    <span class="rw-filter-pill">Google Calendar</span>
                    <span class="rw-filter-pill">Apple Calendar</span>
                  </div>
                </div>
                <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {UPCOMING_COACHINGS.map((u) => (
                    <div key={u.title} class="rounded-xl border border-white/10 bg-paper-elevation2 p-4 flex flex-col gap-2">
                      <div class="flex items-center justify-between">
                        <span class="rw-badge-new">{u.format}</span>
                        <span class="text-[11px] text-primary-main tabular-nums">{u.date}</span>
                      </div>
                      <h2 class="text-[15px] font-semibold text-text-primary">{u.title}</h2>
                      <p class="text-[12px] text-text-secondary leading-relaxed">{u.desc}</p>
                      <div class="mt-auto pt-2 text-[12px] text-text-secondary">主讲教练：<strong class="text-text-primary">{u.coach}</strong></div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div class="flex flex-col gap-4" data-tst="coaching-sessions-view-previous">
                {/* Featured Session Preview Stage */}
                <div
                  data-tst="coaching-featured-player"
                  class="grid grid-cols-1 md:grid-cols-[1.35fr_1fr] gap-4 rounded-xl border border-white/10 bg-paper-elevation1 p-4"
                >
                  <div class="relative overflow-hidden rounded-lg border border-white/10 bg-paper-elevation0">
                    <img src={featured.img} alt={featured.title} class="w-full aspect-video object-cover" />
                    <div
                      class="absolute inset-0 flex flex-col justify-end p-4"
                      style={{ background: 'linear-gradient(180deg, transparent 35%, rgba(9,9,12,0.92) 100%)' }}
                    >
                      <div class="flex items-center gap-2 mb-1">
                        <span class="rw-badge-new">#{featured.num}</span>
                        <span class="rounded bg-paper-elevation4 px-2 py-0.5 text-[11px] font-semibold text-text-primary">
                          {featured.format}
                        </span>
                        <span class="text-[11px] text-text-secondary tabular-nums">{featured.duration}</span>
                      </div>
                      <h2 class="font-heading text-[18px] font-bold text-text-primary">{featured.title}</h2>
                    </div>
                  </div>
                  <div class="flex flex-col justify-between gap-3">
                    <div class="flex flex-col gap-2">
                      <div class="flex items-center justify-between text-[12px] text-text-secondary">
                        <span>教练：<strong class="text-primary-main">{featured.coach}</strong></span>
                        <span class="tabular-nums">{featured.date}</span>
                      </div>
                      <p class="text-[13px] text-text-secondary leading-relaxed">{featured.summary}</p>
                      <div class="rounded-lg border border-white/10 bg-paper-elevation2 p-3 flex flex-col gap-1.5">
                        <div class="text-[11px] font-semibold text-primary-main">本节核心要点</div>
                        {featured.keyTakeaways.map((pt, i) => (
                          <div key={i} class="text-[12px] text-text-secondary leading-snug">
                            • {pt}
                          </div>
                        ))}
                      </div>
                    </div>
                    <div class="flex flex-wrap gap-2">
                      <button
                        type="button"
                        class="rw-btn rw-btn-md rw-btn-primary"
                        mix={on('click', () => {
                          const next = new Set(coachingWatched)
                          if (next.has(featured.id)) next.delete(featured.id)
                          else next.add(featured.id)
                          coachingWatched = next
                          void handle.update()
                        })}
                      >
                        {coachingWatched.has(featured.id) ? '✓ 已标记观看' : '标记为已观看'}
                      </button>
                      <a href={routes.solutions.index.href()} class="rw-btn rw-btn-md rw-btn-outline">
                        在 Study 中对照演练
                      </a>
                    </div>
                  </div>
                </div>

                {/* Coaches Filter Marquee */}
                <div data-tst="coaching-coaches-marquee" class="flex flex-wrap items-center gap-1.5">
                  <span class="text-[11px] font-semibold text-text-secondary mr-1">按教练筛选</span>
                  {coaches.map((coach) => (
                    <button
                      key={coach}
                      type="button"
                      class="rw-filter-pill"
                      style={
                        coachingCoach === coach
                          ? 'border-color: var(--palette-primary-main); color: var(--palette-primary-main); background: var(--palette-action-selected)'
                          : undefined
                      }
                      mix={on('click', () => {
                        coachingCoach = coach
                        void handle.update()
                      })}
                    >
                      {coach}
                    </button>
                  ))}
                </div>

                {/* Filter Bar */}
                <div
                  data-tst="coaching-filter-bar"
                  class="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-white/10 bg-paper-elevation1 p-3"
                >
                  <div class="flex flex-wrap items-center gap-2">
                    <div class="rw-toggle-group">
                      {(['全部', 'Cash', 'MTT', 'Spin & Go', '理论'] as const).map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={coachingFormat === fmt}
                          mix={on('click', () => {
                            coachingFormat = fmt
                            void handle.update()
                          })}
                        >
                          {fmt}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      data-tst="coaching-filter-chip-favorites"
                      class="rw-filter-pill"
                      aria-pressed={coachingOnlyFav}
                      style={coachingOnlyFav ? 'border-color:var(--clr-yellow);color:var(--clr-yellow)' : undefined}
                      mix={on('click', () => {
                        coachingOnlyFav = !coachingOnlyFav
                        void handle.update()
                      })}
                    >
                      ★ 仅收藏
                    </button>
                    <button
                      type="button"
                      data-tst="coaching-filter-chip-not_watched"
                      class="rw-filter-pill"
                      aria-pressed={coachingOnlyUnwatched}
                      style={coachingOnlyUnwatched ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                      mix={on('click', () => {
                        coachingOnlyUnwatched = !coachingOnlyUnwatched
                        void handle.update()
                      })}
                    >
                      未观看
                    </button>
                  </div>
                  <div class="flex items-center gap-2">
                    <input
                      type="search"
                      data-tst="coaching-playlist-search-input"
                      value={coachingSearch}
                      placeholder="搜索教练或课程标题…"
                      aria-label="搜索教练课程"
                      class="h-8 min-w-[220px] rounded-sm border border-white/10 bg-paper-elevation4 px-3 text-[12px] text-text-primary outline-none focus:border-primary-main"
                      mix={on('input', (e) => {
                        coachingSearch = e.currentTarget.value
                        void handle.update()
                      })}
                    />
                    <button
                      type="button"
                      class="rw-filter-pill"
                      mix={on('click', () => {
                        coachingSort = coachingSort === 'newest' ? 'oldest' : 'newest'
                        void handle.update()
                      })}
                    >
                      {coachingSort === 'newest' ? '最新优先 ↓' : '最旧优先 ↑'}
                    </button>
                  </div>
                </div>

                {/* Video Archive Grid */}
                <div class="rw-coaching-grid">
                  {filteredSessions.map((c) => {
                    const isFav = coachingFavorites.has(c.id)
                    const isWatched = coachingWatched.has(c.id)
                    const isSelected = c.id === featured.id
                    return (
                      <article
                        key={c.id}
                        data-tst={`coaching-session-row-${c.id}`}
                        class="rw-coach-card"
                        style={isSelected ? 'border-color: var(--palette-primary-main)' : undefined}
                      >
                        <div class="relative">
                          <img src={c.img} alt={c.title} />
                          <span class="absolute top-2 left-2 rounded bg-black/80 px-1.5 py-0.5 text-[11px] font-bold text-text-primary tabular-nums">
                            #{c.num}
                          </span>
                          <span class="rw-badge-new absolute top-2 right-2 bg-black/85">{c.format}</span>
                          <span class="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 text-[10px] text-text-secondary tabular-nums">
                            {c.duration}
                          </span>
                        </div>
                        <div class="flex flex-1 flex-col justify-between gap-2 p-3">
                          <button
                            type="button"
                            class="text-left"
                            mix={on('click', () => {
                              activeCoachingId = c.id
                              void handle.update()
                            })}
                          >
                            <h2 class="text-[13px] font-semibold leading-snug text-text-primary hover:text-primary-main">
                              {c.title}
                            </h2>
                          </button>
                          <div class="flex items-center justify-between text-[11px] text-text-secondary">
                            <span>{c.date} · {c.coach}</span>
                            <div class="flex items-center gap-1.5">
                              <button
                                type="button"
                                aria-label={`收藏 ${c.title}`}
                                aria-pressed={isFav}
                                style={{ color: isFav ? 'var(--clr-yellow)' : undefined }}
                                mix={on('click', () => {
                                  const next = new Set(coachingFavorites)
                                  if (next.has(c.id)) next.delete(c.id)
                                  else next.add(c.id)
                                  coachingFavorites = next
                                  void handle.update()
                                })}
                              >
                                {isFav ? '★' : '☆'}
                              </button>
                              <button
                                type="button"
                                aria-label={`已看 ${c.title}`}
                                aria-pressed={isWatched}
                                style={{ color: isWatched ? 'var(--palette-primary-main)' : undefined }}
                                mix={on('click', () => {
                                  const next = new Set(coachingWatched)
                                  if (next.has(c.id)) next.delete(c.id)
                                  else next.add(c.id)
                                  coachingWatched = next
                                  void handle.update()
                                })}
                              >
                                {isWatched ? '✓' : '○'}
                              </button>
                            </div>
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              </div>
            )}
          </section>
        )
      }

      // ==================== Weekly Practice (/weekly-practice) ====================
      if (view === 'spot') {
        const currentSpotWeek = WEEKLY_PRACTICE_ARCHIVE[0]!
        return (
          <section id="study" data-view="study" class="rw-study-container" aria-label="Weekly Practice">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="flex items-center gap-2">
                <span class="rw-badge-new">SEASON 14</span>
                <h1 class="font-heading text-[20px] font-bold text-text-primary">Weekly Practice</h1>
              </div>
              <div class="rw-toggle-group">
                <button
                  type="button"
                  data-tst="weekly-practice-v3-current-week"
                  class="rw-toggle-btn"
                  aria-pressed={weeklyPracticeTab === 'current'}
                  mix={on('click', () => {
                    weeklyPracticeTab = 'current'
                    void handle.update()
                  })}
                >
                  Current Week
                </button>
                <button
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={weeklyPracticeTab === 'archive'}
                  mix={on('click', () => {
                    weeklyPracticeTab = 'archive'
                    void handle.update()
                  })}
                >
                  All Weeks ({WEEKLY_PRACTICE_ARCHIVE.length})
                </button>
              </div>
            </div>

            {weeklyPracticeTab === 'archive' ? (
              <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                {WEEKLY_PRACTICE_ARCHIVE.map((wk) => (
                  <article key={wk.week} class="rounded-xl border border-white/10 bg-paper-elevation1 overflow-hidden flex flex-col">
                    <img src={wk.img} alt={wk.title} class="w-full h-40 object-cover" />
                    <div class="p-4 flex flex-col gap-2 flex-1 justify-between">
                      <div>
                        <div class="flex items-center justify-between text-[11px] mb-1">
                          <span class="font-semibold text-primary-main">{wk.week}</span>
                          <span class="text-text-secondary">{wk.timeLeft}</span>
                        </div>
                        <h2 class="text-[16px] font-bold text-text-primary">{wk.title}</h2>
                        <p class="mt-1.5 text-[12px] text-text-secondary leading-relaxed">{wk.context}</p>
                      </div>
                      <a href={`/solutions?${wk.studyQuery}`} class="rw-btn rw-btn-md rw-btn-primary w-full">
                        Go to Study
                      </a>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <>
                <div
                  class="grid grid-cols-1 md:grid-cols-[1.25fr_1fr] gap-5 items-center rounded-xl border p-6 bg-paper-elevation1"
                  style={{ borderColor: 'rgba(130,222,209,0.28)' }}
                >
                  <div class="flex flex-col gap-3">
                    <div class="flex items-center gap-2.5">
                      <span class="rw-badge-new">Free This Week</span>
                      <span class="text-[12px] font-semibold text-primary-main">{currentSpotWeek.timeLeft}</span>
                    </div>
                    <h2 data-tst="weekly-practice-hero-title" class="font-heading text-[26px] font-bold text-text-primary leading-tight">
                      Weekly Practice: {currentSpotWeek.title}
                    </h2>
                    <p class="text-[13px] leading-relaxed text-text-secondary">{currentSpotWeek.context}</p>
                    {weeklyPracticeExpanded ? (
                      <div class="rounded-lg border border-white/10 bg-paper-elevation2 p-3 text-[12px] leading-relaxed text-text-secondary">
                        {currentSpotWeek.deepDive}
                      </div>
                    ) : null}
                    <div class="flex flex-wrap gap-2.5 pt-1">
                      <a
                        href={`/solutions?${currentSpotWeek.studyQuery}`}
                        data-tst="weekly-practice-task-study-link"
                        class="rw-btn rw-btn-md rw-btn-primary"
                      >
                        Go to Study
                      </a>
                      <button
                        type="button"
                        data-tst="weekly-practice-hero-story-toggle"
                        class="rw-btn rw-btn-md rw-btn-outline"
                        mix={on('click', () => {
                          weeklyPracticeExpanded = !weeklyPracticeExpanded
                          void handle.update()
                        })}
                      >
                        {weeklyPracticeExpanded ? 'Read Less' : 'Read More'}
                      </button>
                    </div>
                  </div>
                  <img
                    data-tst="weekly-practice-hero-still-preview"
                    src={currentSpotWeek.img}
                    alt="Weekly Practice Preview"
                    class="w-full max-h-[240px] rounded-lg object-cover border border-white/10"
                  />
                </div>

                <div data-tst="weekly-practice-tasks" class="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  {[
                    {
                      id: 'coaching',
                      label: 'Coaching Clip',
                      status: 'Not Started',
                      desc: 'Compare legal betting options in the local strategy view.',
                      cta: 'Watch the Clip',
                      tst: 'weekly-practice-task-coaching-link',
                      href: routes.coaching.previous.href(),
                    },
                    {
                      id: 'study',
                      label: 'Solution in Study',
                      status: 'Free',
                      desc: 'Explore the full solution for this spot, free only this week.',
                      cta: 'Go to Study',
                      tst: 'weekly-practice-task-study-link',
                      href: `/solutions?${currentSpotWeek.studyQuery}`,
                    },
                    {
                      id: 'drill',
                      label: 'Ranked Drill',
                      status: '0 / 25 hands',
                      desc: 'Play hands from SB and BB against a limp. New hands every day.',
                      cta: 'Start the Run',
                      tst: 'weekly-practice-task-drill-link',
                      href: buildPracticeTrainerHref({
                        gametype: 'Cash6mGeneral_6mNL50R50',
                        depth: '100',
                        board: '',
                        preflopActions: 'F-F-F-F-C',
                        historySpot: 5,
                        actorPos: 'BB',
                        villainPos: 'SB',
                      }),
                    },
                    {
                      id: 'deep-dive',
                      label: 'Theory Content',
                      status: 'Article',
                      desc: 'Andrew Brokos digs into solver logic behind attacking limpers.',
                      cta: 'Read Article',
                      tst: 'weekly-practice-task-deep-dive-link',
                      href: routeHref('study', 'guide'),
                    },
                    {
                      id: 'discussion',
                      label: 'Discussion',
                      status: 'Community',
                      desc: 'Share your line and compare it with the community.',
                      cta: 'Open Discussion',
                      tst: 'weekly-practice-task-discussion-link',
                      href: routeHref('study', 'coaching'),
                    },
                  ].map((card) => {
                    const checked = weeklyPracticeChecklist.has(card.id)
                    return (
                      <div
                        key={card.id}
                        data-weekly-practice-task={card.id}
                        class="flex flex-col justify-between gap-3 rounded-xl border border-white/10 bg-paper-elevation1 p-4"
                      >
                        <div>
                          <div class="flex items-center justify-between text-[11px] mb-1.5">
                            <span class="font-semibold text-primary-main">{card.status}</span>
                            <button
                              type="button"
                              aria-pressed={checked}
                              class="text-[11px] text-text-secondary hover:text-primary-main"
                              mix={on('click', () => {
                                const next = new Set(weeklyPracticeChecklist)
                                if (next.has(card.id)) next.delete(card.id)
                                else next.add(card.id)
                                weeklyPracticeChecklist = next
                                void handle.update()
                              })}
                            >
                              {checked ? '✓ 已完成' : '标记完成'}
                            </button>
                          </div>
                          <h3 class="text-[16px] font-semibold text-text-primary">{card.label}</h3>
                          <p class="mt-1.5 text-[12px] text-text-secondary leading-relaxed">{card.desc}</p>
                        </div>
                        <a href={card.href} data-tst={card.tst} class="rw-btn rw-btn-md rw-btn-outline w-full">
                          {card.cta}
                        </a>
                      </div>
                    )
                  })}

                  <div
                    data-tst="weekly-practice-v3-draw"
                    class="flex flex-col justify-between gap-3 rounded-xl border border-white/10 bg-paper-elevation1 p-4"
                  >
                    <div>
                      <div class="flex items-center justify-between text-[11px] mb-1.5">
                        <span class="font-semibold text-primary-main">{weeklyPracticeChecklist.size} / 5</span>
                        <span class="text-text-secondary">Weekly Draw</span>
                      </div>
                      <h3 class="text-[16px] font-semibold text-text-primary">Weekly Giveaway</h3>
                      <p class="mt-1.5 text-[12px] text-text-secondary leading-relaxed">
                        Finish all 5 activities this week to review the complete SB vs Limp solver breakdown.
                      </p>
                    </div>
                    <a href={routes.studyPlans.dashboard.href()} class="rw-btn rw-btn-md rw-btn-primary w-full">
                      View Study Plans
                    </a>
                  </div>
                </div>
              </>
            )}
          </section>
        )
      }

      // ==================== PLO4 / PLO5 VIEW (/solutions/plo) ====================
      if (view === 'plo') {
        const rows = PLO_BUCKETS[ploMode]
        const activePloModeId = ploMode === 'plo5' ? 'PLO5Cash6m500zSimpleAI' : 'PLO4Cash6m500zSimpleAI'
        return (
          <section id="study" data-view="study" class="rw-study-shell" aria-label="PLO 解算浏览器">
            <div class="rw-spot-bar">
              <div class="flex flex-wrap items-center gap-2.5">
                <div class="rw-toggle-group">
                  <button
                    type="button"
                    class="rw-toggle-btn"
                    aria-pressed={ploMode === 'plo4'}
                    mix={on('click', () => {
                      ploMode = 'plo4'
                      variant = 'plo4'
                      gametype = 'PLO4Cash6m500zSimpleAI'
                      void handle.update()
                    })}
                  >
                    PLO4 · 4张底牌
                  </button>
                  <button
                    type="button"
                    class="rw-toggle-btn"
                    aria-pressed={ploMode === 'plo5'}
                    mix={on('click', () => {
                      ploMode = 'plo5'
                      variant = 'plo5'
                      gametype = 'PLO5Cash6m500zSimpleAI'
                      void handle.update()
                    })}
                  >
                    PLO5 · 5张底牌 <span class="rw-badge-new">新的</span>
                  </button>
                </div>
                <div class="rw-surface-2 px-2.5 py-1 flex items-center gap-2 text-[12px]">
                  <span class="rw-badge-new border-[var(--clr-plo4)] text-[var(--clr-plo4)]">PLO Cash</span>
                  <strong>6Max · 100bb · 500z SimpleAI ({activePloModeId})</strong>
                </div>
              </div>
              <div class="flex items-center gap-2">
                <a href={routes.solutions.index.href()} class="rw-btn rw-btn-sm rw-btn-outline">
                  切回 NL Hold'em
                </a>
                <a
                  href={buildPracticeTrainerHref({
                    gametype: activePloModeId,
                    depth: '100',
                    board: 'AsKd7c',
                    preflopActions: 'F-F-F-R2.5-F-C',
                    historySpot: 1,
                    actorPos: 'BTN',
                    villainPos: 'BB',
                  })}
                  data-tst="shrtbtn_practice_spot"
                  class="rw-btn rw-btn-md rw-btn-primary"
                >
                  练习这个场景
                </a>
              </div>
            </div>

            <div class="rw-study-workspace">
              <div class="rw-surface p-4 flex flex-col gap-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h1 class="font-heading text-[18px] font-bold text-text-primary">
                      {ploMode.toUpperCase()} 手牌类别矩阵 · Postflop &amp; Preflop Buckets
                    </h1>
                    <p class="text-[12px] text-text-secondary">
                      覆盖 270,725 组 PLO4 / 2,598,960 组 PLO5 起手组合的分桶 equilibrium 频率与 EV
                    </p>
                  </div>
                  <span class="rw-badge-new border-[var(--clr-plo4)] text-[var(--clr-plo4)]">
                    SimpleAI · 100bb
                  </span>
                </div>

                <div class="rw-data-table-wrap">
                  <table class="rw-data-table">
                    <thead>
                      <tr>
                        <th>手牌结构桶 (Bucket)</th>
                        <th>分类</th>
                        <th>组合数</th>
                        <th>频率分布</th>
                        <th>过牌/弃牌</th>
                        <th>跟注/Bet 33%</th>
                        <th>加注/Bet 75%</th>
                        <th>EQ</th>
                        <th>EV (bb)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.bucket}>
                          <td class="font-semibold text-text-primary">{r.bucket}</td>
                          <td class="text-text-secondary">{r.category}</td>
                          <td>{r.combos}</td>
                          <td class="min-w-[140px]">
                            <div class="flex h-2.5 w-full overflow-hidden rounded-sm">
                              <span style={{ width: `${r.raiseOrBet75}%`, background: 'var(--clr-R1)' }} />
                              <span style={{ width: `${r.callOrBet33}%`, background: 'var(--clr-X)' }} />
                              <span style={{ width: `${r.checkOrFold}%`, background: 'var(--clr-F)' }} />
                            </div>
                          </td>
                          <td class="text-[var(--clr-F)]">{r.checkOrFold}%</td>
                          <td class="text-[var(--clr-X)]">{r.callOrBet33}%</td>
                          <td class="text-[var(--clr-R1)]">{r.raiseOrBet75}%</td>
                          <td>{r.eq}</td>
                          <td class="text-primary-main font-semibold">{r.ev}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <aside class="flex flex-col gap-3">
                <div class="rw-surface p-4 flex flex-col gap-2.5">
                  <h2 class="text-[15px] font-semibold text-text-primary">PLO 公共牌面板预览</h2>
                  <div class="rw-felt-box">
                    <div class="rw-felt-ring">
                      <div class="text-[11px] text-text-secondary">POT 6.5 BB · {ploMode.toUpperCase()}</div>
                      <div class="flex gap-1">
                        <CardMini rank="A" suit="s" />
                        <CardMini rank="K" suit="d" />
                        <CardMini rank="7" suit="c" />
                      </div>
                    </div>
                    <div class="rw-felt-seat bottom-2 left-1/2 -translate-x-1/2" data-hero="true">
                      BTN (Hero) · 97bb
                    </div>
                    <div class="rw-felt-seat top-2 left-1/2 -translate-x-1/2">BB (Villain) · 97bb</div>
                  </div>
                </div>
                <div class="rw-surface p-4 flex flex-col gap-2 text-[12px] text-text-secondary">
                  <strong class="text-[14px] text-text-primary">PLO 关键策略提示</strong>
                  <p>• 双同花（Double Suited）结构相比无同花杂牌具备显著翻后权益实现优势（EQR +14%）。</p>
                  <p>• 在底池限注（Pot-Limit）下，坚果顺听牌（Wrap）与同花听牌可高频执行 75%-100% 底池持续下注。</p>
                </div>
              </aside>
            </div>
          </section>
        )
      }

      // ==================== MAIN STUDY SOLUTION WORKSPACE (/solutions, /study/*) ====================
      const activeModeObj = gameModes.find((m) => m.id === gametype) ?? DEFAULT_GAME_MODES[0]!
      const activePlayersCount = activeModeObj.players ?? inferPlayersCountFromGametype(gametype)
      const activeBoardStr = initializedBrowser ? board : spot.board
      const boardCardsList = parseBoardCards(activeBoardStr)
      const effectivePreflopActions = initializedBrowser ? preflopActions : spot.preflopActions
      const effectiveFlopActions = initializedBrowser ? flopActions : spot.flopActions
      const effectiveTurnActions = initializedBrowser ? turnActions : spot.turnActions
      const effectiveRiverActions = initializedBrowser ? riverActions : spot.riverActions
      const preflopAnalysis = analyzePreflopActions(
        effectivePreflopActions,
        activePlayersCount,
        Number(depth) || 100,
      )
      const flopAnalysis = analyzeStreetActions(effectiveFlopActions)
      const turnAnalysis = analyzeStreetActions(effectiveTurnActions)
      const riverAnalysis = analyzeStreetActions(effectiveRiverActions)
      const currentStreetStatus = getCurrentStreetStatus({
        board: activeBoardStr,
        preflopActions: effectivePreflopActions,
        flopActions: effectiveFlopActions,
        turnActions: effectiveTurnActions,
        riverActions: effectiveRiverActions,
        playersCount: activePlayersCount,
        depth,
      })
      const quickNextCards =
        currentStreetStatus.needsNextStreetCard && currentStreetStatus.nextStreet !== 'flop'
          ? ['Ah', 'Kd', 'Qc', 'Js', '8h', '5d', '2c', '9s']
              .filter((c) => !boardCardsList.some((bc) => bc.code === c))
              .slice(0, 6)
          : []
      const colorByCode = actionColorMap(spot.actions)
      const { preflopSteps, flopSteps, turnSteps, riverSteps } = buildActionRailNodes(spot, activePlayersCount)
      const tableSeats = buildTableSeatsState({
        spot,
        playersCount: activePlayersCount,
        closed: currentStreetStatus.closed,
      })
      const seatCoords = getTableSeatLayoutCoords(tableSeats.length)
      const inspectedHand = hoveredHand ?? chosenHand
      const selectedCell: MatrixCell | undefined = spot.matrix[inspectedHand] ?? spot.matrix[chosenHand]
      const isCellLocked = Boolean(customDraft.locks.some((l) => l.hand === chosenHand))

      const matchingModes = filterGameModes(gameModes, gmfFilters, gmfSearch, gmfStarredIds, gmfOnlyStarred).sort(
        (a, b) => {
          const dir = gmfSortDir === 'asc' ? 1 : -1
          if (gmfSortBy === 'stackBb') return (a.stackBb - b.stackBb) * dir
          if (gmfSortBy === 'nodeCount') return (a.nodeCount - b.nodeCount) * dir
          return a.name.localeCompare(b.name) * dir
        },
      )

      const filteredCombos = spot.combos.filter((c) => {
        if (showOnlyChosenCombos && chosenHand && c.hand !== chosenHand) return false
        if (filterMadeCat !== 'all' && c.handCategory !== filterMadeCat) return false
        if (filterDrawCat !== 'all' && c.drawCategory !== filterDrawCat) return false
        if (filterSuit !== 'all' && !c.combo.includes(filterSuit)) return false
        return true
      })

      const cellMatchesFilters = (hand: string): boolean => {
        if (matrixSearch.trim() && !hand.toLowerCase().includes(matrixSearch.trim().toLowerCase())) return false
        if (filterMadeCat === 'all' && filterDrawCat === 'all' && filterSuit === 'all') return true
        const matching = spot.combos.some(
          (c) =>
            c.hand === hand &&
            (filterMadeCat === 'all' || c.handCategory === filterMadeCat) &&
            (filterDrawCat === 'all' || c.drawCategory === filterDrawCat) &&
            (filterSuit === 'all' || c.combo.includes(filterSuit)),
        )
        return matching
      }

      const uniqueMadeCats = Array.from(new Set(spot.combos.map((c) => c.handCategory))).filter(Boolean)
      const uniqueDrawCats = Array.from(new Set(spot.combos.map((c) => c.drawCategory))).filter((d) => d && d !== '无听牌')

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
          {/* Top Spot Header Bar */}
          <div class="rw-spot-bar">
            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-tst="gmf_selector_opener"
                class="rw-surface-2 flex items-center gap-2 px-2.5 py-1 text-[12px] hover:border-primary-main/40"
                mix={on('click', () => {
                  gmfTab = view === 'custom' ? 'ai_sols' : 'library'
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
                  savedDialog?.showModal()
                  void handle.update()
                })}
              >
                ★ 收藏场景 ({savedSpots.length})
              </button>

              <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" mix={on('click', openRangeExport)}>
                复制/导出范围
              </button>

              <span class="text-[11px] text-primary-main font-medium">
                {spot.solvedInBrowser
                  ? `Web Worker CFR · Exploitability ${spot.exploitabilityBb100 ?? 0} bb/100`
                  : 'All GTO Features Unlocked · 14MB Precomputed Library'}
              </span>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <div class="rw-toggle-group">
                <button
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={view !== 'custom'}
                  mix={on('click', () => {
                    if (view === 'custom') selectTab('strategy')
                  })}
                >
                  Workbench 解法
                </button>
                <button
                  type="button"
                  data-tst="hsboard_btn_prefill_ai"
                  class="rw-toggle-btn"
                  aria-pressed={view === 'custom'}
                  mix={on('click', () => selectTab('custom'))}
                >
                  AI 解算 · Custom
                </button>
              </div>
              <a href={practiceHref} data-tst="shrtbtn_practice_spot" class="rw-btn rw-btn-md rw-btn-primary">
                练习这个场景
              </a>
            </div>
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
              style={{ borderColor: spot.street === 'preflop' ? 'rgba(130,222,209,0.35)' : undefined }}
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
                        class="rw-rail-action-pill"
                        data-picked={opt.picked ? 'true' : 'false'}
                        style={{ background: getActionColorByKind(opt.kind) }}
                        mix={on('click', () => {
                          const nextPf = analyzePreflopActions(
                            opt.picked ? step.preflopActions : opt.nextActions,
                            activePlayersCount,
                            Number(depth) || 100,
                          )
                          preflopActions = nextPf.normalized
                          flopActions = ''
                          turnActions = ''
                          riverActions = ''
                          board = ''
                          const rawNextHistory = opt.picked ? step.historySpot : opt.nextHistorySpot
                          historySpot = Math.min(rawNextHistory, nextPf.tokens.length)
                          syncBrowserUrl(activeTab)
                          void loadSpotSolution()
                        })}
                      >
                        <span>{opt.label}</span>
                        {opt.freq !== undefined ? <span>{(opt.freq * 100).toFixed(0)}%</span> : null}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {boardCardsList.length === 0 && preflopAnalysis.closed ? (
                <span
                  data-tst="preflop-closed-pill"
                  class="rounded px-2 py-1 text-[11px] font-semibold shrink-0"
                  style={{
                    background:
                      preflopAnalysis.closeReason === 'fold' ? 'rgba(167,167,177,0.16)' : 'rgba(130,222,209,0.12)',
                    color:
                      preflopAnalysis.closeReason === 'fold'
                        ? 'var(--palette-text-secondary)'
                        : 'var(--palette-primary-main)',
                    border: '1px solid rgba(255,255,255,0.1)',
                  }}
                >
                  {preflopAnalysis.closeReason === 'fold' ? '弃牌结束' : '跟注进入翻牌'}
                </span>
              ) : null}
            </div>

            {/* Flop Rail */}
            {flopSteps.length > 0 ? (
              <div class="rw-rail-street" style={{ borderColor: spot.street === 'flop' ? 'rgba(130,222,209,0.35)' : undefined }}>
                <div class="flex flex-col gap-1 pr-1">
                  <span class="text-[11px] font-semibold text-primary-main">翻牌 · {spot.potBb}bb</span>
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
                        class="rw-rail-action-pill"
                        data-picked={opt.picked ? 'true' : 'false'}
                        style={{ background: colorByCode[opt.code] ?? getActionColorByKind(opt.kind) }}
                        mix={on('click', () => {
                          const nextAnalysis = analyzeStreetActions(opt.picked ? step.flopActions : opt.nextActions)
                          flopActions = nextAnalysis.normalized
                          turnActions = ''
                          riverActions = ''
                          if (boardCardsList.length > 3) {
                            board = formatBoardCompact(boardCardsList.slice(0, 3).map((c) => c.code))
                          }
                          const rawNextHistory = opt.picked ? step.historySpot : opt.nextHistorySpot
                          historySpot = Math.min(rawNextHistory, nextAnalysis.tokens.length)
                          syncBrowserUrl(activeTab)
                          void loadSpotSolution()
                        })}
                      >
                        <span>{opt.label}</span>
                        {opt.freq !== undefined ? <span>{(opt.freq * 100).toFixed(0)}%</span> : null}
                      </button>
                    ))}
                  </div>
                ))}
                {flopAnalysis.closed ? (
                  <span
                    data-tst="flop-closed-pill"
                    class="rounded px-2 py-1 text-[11px] font-semibold shrink-0"
                    style={{
                      background: flopAnalysis.reason === 'fold' ? 'rgba(167,167,177,0.16)' : 'rgba(130,222,209,0.12)',
                      color: flopAnalysis.reason === 'fold' ? 'var(--palette-text-secondary)' : 'var(--palette-primary-main)',
                      border: '1px solid rgba(255,255,255,0.1)',
                    }}
                  >
                    {flopAnalysis.reason === 'fold'
                      ? '弃牌结束'
                      : flopAnalysis.reason === 'call'
                        ? '跟注进入转牌'
                        : '过牌至下一街'}
                  </span>
                ) : null}
              </div>
            ) : null}

            {/* Turn Rail */}
            {turnSteps.length > 0 ? (
              <div class="rw-rail-street" style={{ borderColor: spot.street === 'turn' ? 'rgba(130,222,209,0.35)' : undefined }}>
                <div class="flex flex-col gap-1 pr-1">
                  <span class="text-[11px] font-semibold text-primary-main">转牌</span>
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
                        class="rw-rail-action-pill"
                        data-picked={opt.picked ? 'true' : 'false'}
                        style={{ background: colorByCode[opt.code] ?? getActionColorByKind(opt.kind) }}
                        mix={on('click', () => {
                          const nextAnalysis = analyzeStreetActions(opt.picked ? step.turnActions : opt.nextActions)
                          turnActions = nextAnalysis.normalized
                          riverActions = ''
                          if (boardCardsList.length > 4) {
                            board = formatBoardCompact(boardCardsList.slice(0, 4).map((c) => c.code))
                          }
                          const rawNextHistory = opt.picked ? step.historySpot : opt.nextHistorySpot
                          historySpot = Math.min(rawNextHistory, nextAnalysis.tokens.length)
                          syncBrowserUrl(activeTab)
                          void loadSpotSolution()
                        })}
                      >
                        <span>{opt.label}</span>
                        {opt.freq !== undefined ? <span>{(opt.freq * 100).toFixed(0)}%</span> : null}
                      </button>
                    ))}
                  </div>
                ))}
                {turnAnalysis.closed ? (
                  <span
                    data-tst="turn-closed-pill"
                    class="rounded px-2 py-1 text-[11px] font-semibold shrink-0"
                    style={{
                      background: turnAnalysis.reason === 'fold' ? 'rgba(167,167,177,0.16)' : 'rgba(130,222,209,0.12)',
                      color: turnAnalysis.reason === 'fold' ? 'var(--palette-text-secondary)' : 'var(--palette-primary-main)',
                      border: '1px solid rgba(255,255,255,0.1)',
                    }}
                  >
                    {turnAnalysis.reason === 'fold'
                      ? '弃牌结束'
                      : turnAnalysis.reason === 'call'
                        ? '跟注进入河牌'
                        : '过牌至下一街'}
                  </span>
                ) : null}
              </div>
            ) : null}

            {/* River Rail */}
            {riverSteps.length > 0 ? (
              <div class="rw-rail-street" style={{ borderColor: spot.street === 'river' ? 'rgba(130,222,209,0.35)' : undefined }}>
                <div class="flex flex-col gap-1 pr-1">
                  <span class="text-[11px] font-semibold text-primary-main">河牌</span>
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
                        class="rw-rail-action-pill"
                        data-picked={opt.picked ? 'true' : 'false'}
                        style={{ background: colorByCode[opt.code] ?? getActionColorByKind(opt.kind) }}
                        mix={on('click', () => {
                          const nextAnalysis = analyzeStreetActions(opt.picked ? step.riverActions : opt.nextActions)
                          riverActions = nextAnalysis.normalized
                          const rawNextHistory = opt.picked ? step.historySpot : opt.nextHistorySpot
                          historySpot = Math.min(rawNextHistory, nextAnalysis.tokens.length)
                          syncBrowserUrl(activeTab)
                          void loadSpotSolution()
                        })}
                      >
                        <span>{opt.label}</span>
                        {opt.freq !== undefined ? <span>{(opt.freq * 100).toFixed(0)}%</span> : null}
                      </button>
                    ))}
                  </div>
                ))}
                {riverAnalysis.closed ? (
                  <span
                    data-tst="river-closed-pill"
                    class="rounded px-2 py-1 text-[11px] font-semibold shrink-0"
                    style={{
                      background: riverAnalysis.reason === 'fold' ? 'rgba(167,167,177,0.16)' : 'rgba(130,222,209,0.12)',
                      color: riverAnalysis.reason === 'fold' ? 'var(--palette-text-secondary)' : 'var(--palette-primary-main)',
                      border: '1px solid rgba(255,255,255,0.1)',
                    }}
                  >
                    {riverAnalysis.reason === 'fold'
                      ? '弃牌结束'
                      : riverAnalysis.reason === 'call'
                        ? '跟注至摊牌'
                        : '过牌至摊牌'}
                  </span>
                ) : null}
              </div>
            ) : null}

            {/* Deal Next Street Card / Street Completion Runout Bar */}
            {currentStreetStatus.needsNextStreetCard && currentStreetStatus.nextStreet === 'flop' ? (
              <div
                data-tst="deal-flop-runout-bar"
                class="rw-rail-street shrink-0"
                style={{ borderColor: 'rgba(130,222,209,0.45)', background: 'rgba(130,222,209,0.08)' }}
              >
                <span class="text-[11px] font-bold text-primary-main whitespace-nowrap">发出翻牌 (Deal Flop)</span>
                <button
                  type="button"
                  data-rail-btn="true"
                  data-tst="btn-deal-random-flop"
                  class="rw-btn rw-btn-sm rw-btn-primary"
                  mix={on('click', () => dealRandomFlop())}
                >
                  🎲 随机发出翻牌
                </button>
                <button
                  type="button"
                  data-rail-btn="true"
                  data-tst="btn-pick-flop-cards"
                  class="rw-btn rw-btn-sm rw-btn-outline"
                  mix={on('click', () => openBoardPicker(0))}
                >
                  指定翻牌…
                </button>
              </div>
            ) : currentStreetStatus.needsNextStreetCard && currentStreetStatus.nextStreet === 'turn' ? (
              <div
                data-tst="deal-turn-runout-bar"
                class="rw-rail-street shrink-0"
                style={{ borderColor: 'rgba(130,222,209,0.45)', background: 'rgba(130,222,209,0.08)' }}
              >
                <span class="text-[11px] font-bold text-primary-main whitespace-nowrap">发出转牌 (Deal Turn)</span>
                <button
                  type="button"
                  data-rail-btn="true"
                  data-tst="btn-deal-random-turn"
                  class="rw-btn rw-btn-sm rw-btn-primary"
                  mix={on('click', () => dealNextStreetCard())}
                >
                  🎲 随机发出转牌
                </button>
                <button
                  type="button"
                  data-rail-btn="true"
                  data-tst="btn-pick-turn-card"
                  class="rw-btn rw-btn-sm rw-btn-outline"
                  mix={on('click', () => openBoardPicker(3))}
                >
                  指定转牌…
                </button>
              </div>
            ) : currentStreetStatus.needsNextStreetCard && currentStreetStatus.nextStreet === 'river' ? (
              <div
                data-tst="deal-river-runout-bar"
                class="rw-rail-street shrink-0"
                style={{ borderColor: 'rgba(130,222,209,0.45)', background: 'rgba(130,222,209,0.08)' }}
              >
                <span class="text-[11px] font-bold text-primary-main whitespace-nowrap">发出河牌 (Deal River)</span>
                <button
                  type="button"
                  data-rail-btn="true"
                  data-tst="btn-deal-random-river"
                  class="rw-btn rw-btn-sm rw-btn-primary"
                  mix={on('click', () => dealNextStreetCard())}
                >
                  🎲 随机发出河牌
                </button>
                <button
                  type="button"
                  data-rail-btn="true"
                  data-tst="btn-pick-river-card"
                  class="rw-btn rw-btn-sm rw-btn-outline"
                  mix={on('click', () => openBoardPicker(4))}
                >
                  指定河牌…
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
            ) : boardCardsList.length >= 3 && boardCardsList.length < 5 ? (
              <button
                type="button"
                data-rail-btn="true"
                class="rw-filter-pill self-center shrink-0"
                mix={on('click', () => openBoardPicker(boardCardsList.length))}
              >
                + {boardCardsList.length === 3 ? '发出转牌' : '发出河牌'}
              </button>
            ) : null}
          </div>

          {/* Status & Progress Bar */}
          {statusMessage || solvingCfr || loadingSpot ? (
            <div class="flex items-center justify-between gap-3 border-b border-white/10 bg-paper-elevation1 px-3.5 py-1.5 text-[11px]">
              <span class="text-text-secondary">{statusMessage}</span>
              {solvingCfr ? (
                <div class="flex items-center gap-2">
                  <div class="h-1.5 w-28 overflow-hidden rounded-full bg-paper-elevation4">
                    <div class="h-full bg-button-primary-main" style={{ width: `${solveProgress}%` }} />
                  </div>
                  <span class="font-semibold text-primary-main tabular-nums">{solveProgress}%</span>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Main Center Stage + Right Inspector */}
          <div class="rw-study-workspace">
            {/* Left / Center Primary Pane */}
            <div class="rw-surface flex flex-col min-w-0">
              {/* Main Tablist Header */}
              <div class="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-3 py-2">
                <div class="rw-toggle-group" role="tablist" aria-label="Study Views">
                  {(
                    [
                      ['strategy', '策略', 'tab_strategy'],
                      ['ranges', '范围', 'tab_range'],
                      ['breakdown', 'Breakdown · 明细', 'tab_breakdown'],
                      ['reports', '报告：翻牌 · 聚合报告', 'tab_reports'],
                      ['custom', 'Custom AI', 'tab_custom'],
                    ] as const
                  ).map(([id, label, tst]) => {
                    const isActive = view === id || ((view as string) === 'study' && id === 'strategy')
                    return (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        data-tst={tst}
                        class="rw-toggle-btn"
                        aria-selected={isActive}
                        data-active={isActive ? 'true' : 'false'}
                        mix={on('click', () => selectTab(id))}
                      >
                        {label}
                      </button>
                    )
                  })}
                </div>

                <div class="flex items-center gap-2 text-[12px] text-text-secondary">
                  <span>
                    当前选中手牌 <strong class="text-primary-main">{chosenHand}</strong>
                  </span>
                  {customDraft.locks.length > 0 ? (
                    <span class="rw-badge-new border-[var(--clr-yellow)] text-[var(--clr-yellow)]">
                      已锁定 {customDraft.locks.length} 组
                    </span>
                  ) : null}
                </div>
              </div>

              {/* CLOSED STREET / DEAL NEXT CARD PANEL BANNER */}
              {view !== 'reports' && currentStreetStatus.closed ? (
                <div
                  data-tst="study-street-closed-banner"
                  class="border-b border-white/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
                  style={{
                    background: currentStreetStatus.needsNextStreetCard
                      ? 'rgba(130,222,209, 0.08)'
                      : 'rgba(255, 255, 255, 0.03)',
                  }}
                >
                  {currentStreetStatus.needsNextStreetCard ? (
                    <>
                      <div class="flex flex-wrap items-center gap-2 text-[12px]">
                        <span class="rw-badge-new">
                          {currentStreetStatus.nextStreet === 'flop'
                            ? '发出翻牌 (Deal Flop)'
                            : currentStreetStatus.nextStreet === 'turn'
                              ? '发出转牌 (Deal Turn)'
                              : '发出河牌 (Deal River)'}
                        </span>
                        <strong class="text-primary-main">
                          {currentStreetStatus.nextStreet === 'flop'
                            ? '等待发出翻牌 · 选择上方/下方翻牌'
                            : currentStreetStatus.nextStreet === 'turn'
                              ? '等待发出转牌 · 选择上方/下方转牌'
                              : '等待发出河牌 · 选择上方/下方河牌'}
                        </strong>
                        <span class="text-text-secondary">
                          ({currentStreetStatus.actionsStr} ·{' '}
                          {currentStreetStatus.reason === 'check_check'
                            ? '过牌至下一街'
                            : currentStreetStatus.nextStreet === 'flop'
                              ? '跟注进入翻牌'
                              : currentStreetStatus.nextStreet === 'turn'
                                ? '跟注进入转牌'
                                : '跟注进入河牌'}
                          )
                        </span>
                      </div>
                      <div class="flex flex-wrap items-center gap-1.5">
                        {currentStreetStatus.nextStreet === 'flop'
                          ? ['Ts7h3s', 'AsKd7c', 'Qd8c3h'].map((presetFlop) => (
                              <button
                                key={presetFlop}
                                type="button"
                                class="rounded border border-white/15 bg-paper-elevation3 px-2 py-1 text-[11px] font-semibold text-text-primary hover:border-primary-main"
                                mix={on('click', () => dealRandomFlop(presetFlop))}
                              >
                                {presetFlop}
                              </button>
                            ))
                          : quickNextCards.map((cardCode) => (
                              <button
                                key={cardCode}
                                type="button"
                                class="rounded border border-white/15 bg-paper-elevation3 px-1.5 py-1 hover:border-primary-main"
                                aria-label={`发出 ${cardCode}`}
                                mix={on('click', () => dealNextStreetCard(cardCode))}
                              >
                                <CardMini rank={cardCode[0]!} suit={cardCode[1]! as 's' | 'h' | 'd' | 'c'} />
                              </button>
                            ))}
                        <button
                          type="button"
                          data-tst={
                            currentStreetStatus.nextStreet === 'flop'
                              ? 'panel-deal-random-flop'
                              : currentStreetStatus.nextStreet === 'turn'
                                ? 'panel-deal-random-turn'
                                : 'panel-deal-random-river'
                          }
                          class="rw-btn rw-btn-sm rw-btn-primary"
                          mix={on('click', () =>
                            currentStreetStatus.nextStreet === 'flop' ? dealRandomFlop() : dealNextStreetCard(),
                          )}
                        >
                          {currentStreetStatus.nextStreet === 'flop'
                            ? '🎲 随机翻牌'
                            : currentStreetStatus.nextStreet === 'turn'
                              ? '🎲 随机转牌'
                              : '🎲 随机河牌'}
                        </button>
                        <button
                          type="button"
                          data-tst={
                            currentStreetStatus.nextStreet === 'flop'
                              ? 'panel-pick-flop-cards'
                              : currentStreetStatus.nextStreet === 'turn'
                                ? 'panel-pick-turn-card'
                                : 'panel-pick-river-card'
                          }
                          class="rw-btn rw-btn-sm rw-btn-outline"
                          mix={on('click', () =>
                            openBoardPicker(
                              currentStreetStatus.nextStreet === 'flop'
                                ? 0
                                : currentStreetStatus.nextStreet === 'turn'
                                  ? 3
                                  : 4,
                            ),
                          )}
                        >
                          {currentStreetStatus.nextStreet === 'flop'
                            ? '指定翻牌…'
                            : currentStreetStatus.nextStreet === 'turn'
                              ? '指定转牌…'
                              : '指定河牌…'}
                        </button>
                        <button
                          type="button"
                          class="rw-btn rw-btn-sm rw-btn-outline"
                          mix={on('click', () => rewindLastStreetAction())}
                        >
                          ↩ 回退
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div class="flex flex-wrap items-center gap-2 text-[12px]">
                        <span class="rw-badge-new">
                          {currentStreetStatus.reason === 'fold' ? '弃牌结束' : '摊牌结算 · Showdown'}
                        </span>
                        <strong class="text-text-primary">
                          {currentStreetStatus.reason === 'fold'
                            ? currentStreetStatus.street === 'preflop'
                              ? '本手已在翻牌前弃牌结束'
                              : currentStreetStatus.street === 'flop'
                                ? '本手已在翻牌圈弃牌结束'
                                : currentStreetStatus.street === 'turn'
                                  ? '本手已在转牌圈弃牌结束'
                                  : '本手已在河牌圈弃牌结束'
                            : '河牌圈行动已结束 · 进入摊牌结算 (Showdown)'}
                        </strong>
                        <span class="text-text-secondary">({currentStreetStatus.actionsStr})</span>
                      </div>
                      <button
                        type="button"
                        class="rw-btn rw-btn-sm rw-btn-outline"
                        mix={on('click', () => rewindLastStreetAction())}
                      >
                        ↩ 回退上一动作
                      </button>
                    </>
                  )}
                </div>
              ) : null}

              {/* CUSTOM AI BUILDER PANEL (collapsible top or side inside Custom AI tab) */}
              {view === 'custom' ? (
                <div class="border-b border-white/10 bg-paper-elevation2 p-3 flex flex-col gap-3">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center gap-2">
                      <span class="rw-badge-new">WEB WORKER CFR</span>
                      <h2 class="font-heading text-[15px] font-bold text-text-primary">自定义场景 &amp; 节点锁 (Nodelocking)</h2>
                    </div>
                    <div class="flex items-center gap-2">
                      <button
                        type="button"
                        class="rw-btn rw-btn-sm rw-btn-outline"
                        mix={on('click', () => openNodelockEditor(chosenHand))}
                      >
                        🔒 锁定 {chosenHand} 频率
                      </button>
                      <button
                        type="button"
                        class="rw-btn rw-btn-md rw-btn-primary"
                        disabled={solvingCfr}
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
                            if (nextCards.length <= 3) {
                              flopActions = ''
                              turnActions = ''
                              riverActions = ''
                            } else if (nextCards.length === 4) {
                              flopActions = normalizeClosedStreetActions(flopActions) || 'X-B33-C'
                              turnActions = ''
                              riverActions = ''
                            } else {
                              flopActions = normalizeClosedStreetActions(flopActions) || 'X-B33-C'
                              turnActions = normalizeClosedStreetActions(turnActions) || 'X-B75-C'
                              riverActions = ''
                            }
                            historySpot = 0
                          } else if (currentStreetStatus.closed) {
                            if (currentStreetStatus.street === 'flop') flopActions = ''
                            else if (currentStreetStatus.street === 'turn') turnActions = ''
                            else if (currentStreetStatus.street === 'river') riverActions = ''
                            historySpot = 0
                          }
                          syncBrowserUrl(activeTab)
                          void runCfrForSpot()
                        })}
                      >
                        {solvingCfr ? `求解中 ${solveProgress}%…` : '运行浏览器 CFR 解算'}
                      </button>
                    </div>
                  </div>

                  <div class="grid grid-cols-2 md:grid-cols-6 gap-2 text-[12px]">
                    <label class="flex flex-col gap-1">
                      <span class="text-text-secondary">公共牌 (Board)</span>
                      <input
                        type="text"
                        value={customDraft.board}
                        class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                        mix={on('input', (e) => {
                          customDraft = { ...customDraft, board: e.currentTarget.value }
                        })}
                      />
                    </label>
                    <label class="flex flex-col gap-1">
                      <span class="text-text-secondary">底池 (bb)</span>
                      <input
                        type="number"
                        step="0.5"
                        value={String(customDraft.pot)}
                        class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                        mix={on('input', (e) => {
                          customDraft = { ...customDraft, pot: Math.max(1, Number(e.currentTarget.value) || 14.5) }
                        })}
                      />
                    </label>
                    <label class="flex flex-col gap-1">
                      <span class="text-text-secondary">有效筹码 (bb)</span>
                      <input
                        type="number"
                        step="1"
                        value={String(customDraft.stack)}
                        class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                        mix={on('input', (e) => {
                          customDraft = { ...customDraft, stack: Math.max(2, Number(e.currentTarget.value) || 23) }
                        })}
                      />
                    </label>
                    <label class="flex flex-col gap-1">
                      <span class="text-text-secondary">行动方 (Actor)</span>
                      <select
                        class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary"
                        mix={on('change', (e) => {
                          customDraft = { ...customDraft, actor: e.currentTarget.value === 'IP' ? 'IP' : 'OOP' }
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
                        class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                        mix={on('input', (e) => {
                          betSizesText = e.currentTarget.value
                        })}
                      />
                    </label>
                    <label class="flex flex-col gap-1">
                      <span class="text-text-secondary">面对下注 (bb)</span>
                      <input
                        type="number"
                        step="0.5"
                        value={String(customDraft.facingBetBb)}
                        class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                        mix={on('input', (e) => {
                          customDraft = { ...customDraft, facingBetBb: Math.max(0, Number(e.currentTarget.value) || 0) }
                        })}
                      />
                    </label>
                  </div>

                  <div class="grid grid-cols-1 md:grid-cols-2 gap-2 text-[12px]">
                    <label class="flex flex-col gap-1">
                      <span class="text-text-secondary">OOP Range</span>
                      <input
                        type="text"
                        value={customDraft.oopRange}
                        class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                        mix={on('input', (e) => {
                          customDraft = { ...customDraft, oopRange: e.currentTarget.value }
                        })}
                      />
                    </label>
                    <label class="flex flex-col gap-1">
                      <span class="text-text-secondary">IP Range</span>
                      <input
                        type="text"
                        value={customDraft.ipRange}
                        class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                        mix={on('input', (e) => {
                          customDraft = { ...customDraft, ipRange: e.currentTarget.value }
                        })}
                      />
                    </label>
                  </div>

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
                </div>
              ) : null}

              {/* BREAKDOWN TAB */}
              {view === 'breakdown' ? (
                <div class="p-4 flex flex-col gap-3">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 class="text-[16px] font-semibold text-text-primary">成牌与听牌分布 · Breakdown</h2>
                      <p class="text-[12px] text-text-secondary">
                        已解锁完整分类明细 · {spot.actorPos} 范围共 {spot.heroRangeCount} 组合
                      </p>
                    </div>
                    <div class="rw-toggle-group">
                      {(
                        [
                          ['all', '全部类别'],
                          ['made', '成牌 Made'],
                          ['draw', '听牌 Draws'],
                        ] as const
                      ).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={breakdownGroupFilter === k}
                          mix={on('click', () => {
                            breakdownGroupFilter = k
                            void handle.update()
                          })}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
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
                        {spot.breakdown
                          .filter((b) => breakdownGroupFilter === 'all' || b.group === breakdownGroupFilter)
                          .map((row) => (
                            <tr key={`${row.group}-${row.category}`}>
                              <td class="font-semibold text-text-primary">{row.category}</td>
                              <td class="text-text-secondary">{row.group === 'made' ? '成牌' : '听牌'}</td>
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
              ) : view === 'reports' ? (
                /* AGGREGATED FLOP REPORTS TAB */
                <div class="p-4 flex flex-col gap-3">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 class="text-[16px] font-semibold text-text-primary">
                        报告：翻牌聚合分析 ({reportsTotal} Flops)
                      </h2>
                      <p class="text-[12px] text-text-secondary">
                        点击任意翻牌面即可载入该精确翻牌场景进行深入研究
                      </p>
                    </div>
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
                  </div>

                  {/* Interactive Flop Texture Filter Chips */}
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

                  {/* Reports Table */}
                  <div class="rw-data-table-wrap max-h-[540px] overflow-y-auto">
                    <table class="rw-data-table">
                      <thead>
                        <tr>
                          {(
                            [
                              ['flop', '翻牌面'],
                              ['checkFreq', '过牌 %'],
                              ['betFreq', '下注总频 %'],
                              ['oopEq', 'OOP EQ'],
                              ['ipEq', 'IP EQ'],
                              ['oopEv', 'OOP EV'],
                              ['ipEv', 'IP EV'],
                            ] as const
                          ).map(([colKey, lbl]) => (
                            <th key={colKey}>
                              <button
                                type="button"
                                class="flex items-center gap-1 hover:text-primary-main"
                                mix={on('click', () => {
                                  if (reportSortBy === colKey) reportSortDir = reportSortDir === 'desc' ? 'asc' : 'desc'
                                  else {
                                    reportSortBy = colKey
                                    reportSortDir = 'desc'
                                  }
                                  void loadAggregatedReports()
                                })}
                              >
                                <span>{lbl}</span>
                                {reportSortBy === colKey ? <span>{reportSortDir === 'desc' ? '↓' : '↑'}</span> : null}
                              </button>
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
                        ) : (
                          reportsRows
                            .filter((r) => !reportSearch.trim() || r.flop.toLowerCase().includes(reportSearch.trim().toLowerCase()))
                            .map((row) => {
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
                                    activeTab = 'strategy'
                                    syncBrowserUrl('strategy')
                                    void loadSpotSolution()
                                  })}
                                >
                                  <td>
                                    <span class="inline-flex items-center gap-1">
                                      {cs.map((c) => (
                                        <CardMini key={c.code} rank={c.rank} suit={c.suit} />
                                      ))}
                                    </span>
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
                /* STRATEGY / RANGES / CUSTOM AI 13x13 GTO MATRIX */
                <div class="rw-matrix-wrap">
                  {/* Action Frequency Legend + Matrix Toolbar */}
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex flex-wrap items-center gap-1.5">
                      {currentStreetStatus.closed ? (
                        <span
                          data-tst="matrix-closed-status"
                          class="rounded border border-white/10 bg-paper-elevation2 px-2.5 py-1 text-[11px] font-semibold text-primary-main"
                        >
                          {currentStreetStatus.needsNextStreetCard
                            ? currentStreetStatus.nextStreet === 'flop'
                              ? '等待发出翻牌 · 选择上方/下方翻牌'
                              : currentStreetStatus.nextStreet === 'turn'
                                ? '等待发出转牌 · 选择上方/下方转牌'
                                : '等待发出河牌 · 选择上方/下方河牌'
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
                      ) : (
                        spot.actions.map((a) => {
                          const clr = colorByCode[a.code] ?? 'var(--clr-R1)'
                          const activeHighlight = highlightActionCode === a.code
                          return (
                            <button
                              key={a.code}
                              type="button"
                              class="flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] font-semibold tabular-nums"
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
                              <span style={{ color: clr }}>{(a.totalFreq * 100).toFixed(1)}%</span>
                              <span class="text-text-secondary">({a.combosCount})</span>
                            </button>
                          )
                        })
                      )}
                    </div>

                    <div class="flex flex-wrap items-center gap-1.5">
                      <div class="rw-toggle-group">
                        {(
                          [
                            ['strategy', '策略'],
                            ['ev', 'EV'],
                            ['eq', 'EQ'],
                            ['eqr', 'EQR'],
                          ] as const
                        ).map(([m, lbl]) => (
                          <button
                            key={m}
                            type="button"
                            class="rw-toggle-btn h-6 px-2 text-[11px]"
                            aria-pressed={matrixMetric === m}
                            mix={on('click', () => {
                              matrixMetric = m
                              void handle.update()
                            })}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                      <input
                        type="search"
                        value={matrixSearch}
                        placeholder="搜索手牌 (AK)…"
                        aria-label="搜索矩阵手牌"
                        class="h-6 w-28 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-[11px] text-text-primary outline-none focus:border-primary-main"
                        mix={on('input', (e) => {
                          matrixSearch = e.currentTarget.value
                          void handle.update()
                        })}
                      />
                      <button
                        type="button"
                        class="rw-btn rw-btn-sm rw-btn-outline"
                        mix={on('click', () => openNodelockEditor(chosenHand))}
                      >
                        🔒 锁定 {chosenHand}
                      </button>
                    </div>
                  </div>

                  {/* 13x13 GTO Grid */}
                  <div class="rw-matrix-13x13" role="group" aria-label="169 手牌策略矩阵">
                    {grid.map((hand) => {
                      const cell = spot.matrix[hand]
                      const reach = cell?.reach ?? 0
                      const probs = cell?.probs ?? {}
                      const matches = cellMatchesFilters(hand)
                      const locked = Boolean(cell?.locked || customDraft.locks.some((l) => l.hand === hand))
                      const isRangeView = view === 'ranges'
                      const bg = isRangeView
                        ? `linear-gradient(90deg, var(--clr-hero) ${(reach * 100).toFixed(1)}%, var(--palette-paper-elevation4) ${(reach * 100).toFixed(1)}%)`
                        : reach <= 0.005
                          ? 'var(--palette-paper-elevation3)'
                          : highlightActionCode
                            ? `linear-gradient(90deg, ${colorByCode[highlightActionCode] ?? 'var(--clr-R1)'} ${((probs[highlightActionCode] ?? 0) * 100).toFixed(1)}%, var(--palette-paper-elevation4) ${((probs[highlightActionCode] ?? 0) * 100).toFixed(1)}%)`
                            : buildMatrixGradient(probs, spot.actions)

                      const subMetric = isRangeView
                        ? `${(reach * 100).toFixed(0)}%`
                        : matrixMetric === 'ev'
                          ? `${cell ? cell.ev.toFixed(2) : '—'}`
                          : matrixMetric === 'eq'
                            ? `${cell ? (cell.eq * 100).toFixed(0) + '%' : '—'}`
                            : matrixMetric === 'eqr'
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
                          class="rw-matrix-cell"
                          aria-pressed={chosenHand === hand}
                          style={{
                            background: bg,
                            opacity: matches ? (reach <= 0.005 && !isRangeView ? 0.4 : 1) : 0.22,
                          }}
                          mix={[
                            on('click', () => {
                              chosenHand = hand
                              void handle.update()
                            }),
                            on('pointerenter', () => {
                              hoveredHand = hand
                              void handle.update()
                            }),
                            on('pointerleave', () => {
                              if (hoveredHand === hand) {
                                hoveredHand = null
                                void handle.update()
                              }
                            }),
                          ]}
                        >
                          <span class="flex items-center justify-between w-full">
                            <span>{hand}</span>
                            {locked ? <span class="text-[9px]">🔒</span> : null}
                          </span>
                          <small class="tabular-nums">{subMetric}</small>
                        </button>
                      )
                    })}
                  </div>

                  {/* Live Hover / Selected Hand Tooltip Bar */}
                  <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-paper-elevation2 px-3 py-2 text-[12px] tabular-nums">
                    <div class="flex flex-wrap items-center gap-3">
                      <strong class="text-primary-main text-[13px]">{inspectedHand}</strong>
                      <span>组合数 <strong>{selectedCell?.combos?.toFixed(1) ?? '0'}</strong></span>
                      <span>到达率 <strong>{((selectedCell?.reach ?? 0) * 100).toFixed(0)}%</strong></span>
                      <span>EV: <strong class="text-primary-main">{selectedCell?.ev?.toFixed(2) ?? '0.00'}</strong></span>
                      <span>Equity: <strong>{((selectedCell?.eq ?? 0) * 100).toFixed(1)}%</strong></span>
                      <span>EQR: <strong>{((selectedCell?.eqr ?? 1) * 100).toFixed(0)}%</strong></span>
                    </div>
                    <div class="flex flex-wrap items-center gap-2">
                      {currentStreetStatus.closed ? (
                        <span class="text-primary-main font-semibold">
                          {currentStreetStatus.needsNextStreetCard
                            ? currentStreetStatus.nextStreet === 'flop'
                              ? '等待发出翻牌'
                              : currentStreetStatus.nextStreet === 'turn'
                                ? '等待发出转牌'
                                : '等待发出河牌'
                            : '当前街已结束'}
                        </span>
                      ) : (
                        spot.actions.map((a) => (
                          <span key={a.code} style={{ color: colorByCode[a.code] }}>
                            {a.label} <strong>{((selectedCell?.probs[a.code] ?? 0) * 100).toFixed(1)}%</strong>
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Right Inspector Panel */}
            <aside class="flex flex-col gap-2.5 min-w-0">
              {/* Top Inspector: Poker Table / Overview */}
              <div class="rw-surface p-3 flex flex-col gap-2.5">
                <div class="flex items-center justify-between">
                  <div class="rw-toggle-group">
                    <button
                      type="button"
                      data-tst="tab_poker_table"
                      class="rw-toggle-btn"
                      aria-pressed={rightTopTab === 'table'}
                      mix={on('click', () => {
                        rightTopTab = 'table'
                        void handle.update()
                      })}
                    >
                      牌桌
                    </button>
                    <button
                      type="button"
                      data-tst="tab_poker_table_tile"
                      class="rw-toggle-btn"
                      aria-pressed={rightTopTab === 'overview'}
                      mix={on('click', () => {
                        rightTopTab = 'overview'
                        void handle.update()
                      })}
                    >
                      总览
                    </button>
                  </div>
                  <span class="text-[12px] text-text-secondary">
                    {spot.actorPos} vs {spot.villainPos} · {spot.potType}
                  </span>
                </div>

                {rightTopTab === 'table' ? (
                  <div
                    class="rw-felt-box"
                    data-players={tableSeats.length}
                    style={{ height: tableSeats.length >= 8 ? '268px' : '242px' }}
                  >
                    <div
                      class="rw-felt-ring"
                      style={{ inset: tableSeats.length >= 8 ? '40px 64px' : '36px 54px' }}
                    >
                      <div class="text-[11px] font-semibold text-text-secondary tabular-nums">
                        POT {spot.potBb} BB
                      </div>
                      <div class="flex gap-1">
                        {boardCardsList.length > 0 ? (
                          boardCardsList.map((c) => <CardMini key={c.code} rank={c.rank} suit={c.suit} />)
                        ) : (
                          <span class="text-[11px] text-text-secondary">翻前决策</span>
                        )}
                      </div>
                    </div>
                    {tableSeats.map((seat, idx) => {
                      const coords = seatCoords[idx] ?? { x: 50, y: 50 }
                      return (
                        <div
                          key={seat.pos}
                          data-tst={`table-seat-${seat.pos}`}
                          data-seat-pos={seat.pos}
                          data-hero={seat.isHero ? 'true' : 'false'}
                          data-villain={seat.isVillain ? 'true' : 'false'}
                          data-folded={seat.isFolded ? 'true' : 'false'}
                          class="rw-felt-seat flex flex-col items-center leading-tight"
                          style={{
                            left: `${coords.x}%`,
                            top: `${coords.y}%`,
                            transform: 'translate(-50%, -50%)',
                            opacity: seat.isFolded ? 0.42 : 1,
                            borderColor: seat.isHero
                              ? 'var(--clr-hero)'
                              : seat.isVillain
                                ? 'rgba(255, 193, 7, 0.55)'
                                : 'rgba(255, 255, 255, 0.12)',
                            zIndex: seat.isHero ? 4 : seat.isVillain ? 3 : 2,
                          }}
                        >
                          <div class="flex items-center gap-1">
                            <strong class="text-[11px] font-bold text-text-primary">{seat.pos}</strong>
                            {seat.isHero ? (
                              <span class="text-[9px] font-semibold text-primary-main">Hero</span>
                            ) : seat.isVillain ? (
                              <span class="text-[9px] font-semibold text-[var(--clr-yellow)]">Villain</span>
                            ) : null}
                          </div>
                          <div class="flex items-center gap-1 text-[10px] tabular-nums text-text-secondary">
                            <span>{seat.isFolded ? 'Fold' : `${seat.remainingBb}bb`}</span>
                            {!seat.isFolded && seat.committedBb > 0 ? (
                              <span class="text-primary-main">· {seat.committedBb}</span>
                            ) : null}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <div class="grid grid-cols-2 gap-2">
                    {currentStreetStatus.closed ? (
                      <div class="rw-surface-2 p-3 col-span-2 text-center text-[12px] text-primary-main font-semibold">
                        {currentStreetStatus.needsNextStreetCard
                          ? currentStreetStatus.nextStreet === 'flop'
                            ? '翻前行动已结束 · 等待发出翻牌'
                            : currentStreetStatus.nextStreet === 'turn'
                              ? '翻牌圈行动已结束 · 等待发出转牌'
                              : '转牌圈行动已结束 · 等待发出河牌'
                          : currentStreetStatus.reason === 'fold'
                            ? '本手已弃牌结束'
                            : '河牌圈行动已结束 · 摊牌结算'}
                      </div>
                    ) : (
                      spot.actions.map((a) => (
                        <div key={a.code} class="rw-surface-2 p-2.5 text-center">
                          <div class="text-[11px] text-text-secondary">{a.label}</div>
                          <strong class="text-[16px] tabular-nums" style={{ color: colorByCode[a.code] }}>
                            {(a.totalFreq * 100).toFixed(1)}%
                          </strong>
                          <div class="text-[10px] text-text-secondary tabular-nums">{a.combosCount} 组合</div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* Bottom Inspector: Hands / Summary / Filters / Blockers */}
              <div class="rw-surface p-3 flex flex-col gap-2.5 flex-1">
                <div class="rw-toggle-group w-full">
                  {(
                    [
                      ['hands', '手牌', 'tab_hands'],
                      ['summary', '总结', 'tab_summary'],
                      ['filters', '筛选器', 'tab_filters'],
                      ['blockers', '阻断牌', 'tab_blockers'],
                    ] as const
                  ).map(([id, label, tst]) => (
                    <button
                      key={id}
                      type="button"
                      data-tst={tst}
                      class="rw-toggle-btn flex-1 px-1.5 text-[12px]"
                      aria-pressed={rightBottomTab === id}
                      mix={on('click', () => {
                        rightBottomTab = id
                        void handle.update()
                      })}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {rightBottomTab === 'hands' ? (
                  <div class="flex flex-col gap-1.5 text-[12px] tabular-nums">
                    <div class="flex items-center justify-between text-[11px] text-text-secondary">
                      <span>{showOnlyChosenCombos ? `${chosenHand} 精确组合` : '全范围前 30 组合'}</span>
                      <div class="flex items-center gap-2">
                        <button
                          type="button"
                          class="text-primary-main hover:underline"
                          mix={on('click', () => {
                            showOnlyChosenCombos = !showOnlyChosenCombos
                            void handle.update()
                          })}
                        >
                          {showOnlyChosenCombos ? '显示全部' : `仅看 ${chosenHand}`}
                        </button>
                        <button
                          type="button"
                          class="text-text-primary hover:text-primary-main"
                          mix={on('click', () => openNodelockEditor(chosenHand))}
                        >
                          🔒 锁定
                        </button>
                      </div>
                    </div>

                    <div class="flex flex-col gap-1.5 max-h-[340px] overflow-y-auto">
                      {(filteredCombos.length > 0 ? filteredCombos : spot.combos.slice(0, 12)).slice(0, 24).map((row) => (
                        <div
                          key={row.combo}
                          class="rw-surface-2 px-2.5 py-2 grid grid-cols-[1.15fr_1fr_0.75fr_0.75fr] gap-2 items-center"
                        >
                          <div class="flex items-center gap-1">
                            <CardMini rank={row.combo[0]!} suit={row.combo[1]! as 's' | 'h' | 'd' | 'c'} />
                            <CardMini rank={row.combo[2]!} suit={row.combo[3]! as 's' | 'h' | 'd' | 'c'} />
                          </div>
                          <div class="h-2 rounded-sm overflow-hidden" style={{ background: buildMatrixGradient(row.probs, spot.actions) }} />
                          <span class="text-text-secondary">EQ {(row.eq * 100).toFixed(0)}%</span>
                          <span class="text-primary-main text-right font-semibold">EV {row.ev.toFixed(2)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : rightBottomTab === 'summary' ? (
                  <div class="flex flex-col gap-2 text-[12px] tabular-nums">
                    <div class="grid grid-cols-3 gap-2">
                      <div class="rw-surface-2 p-2.5 text-center">
                        <div class="text-[11px] text-text-secondary">平均 EV</div>
                        <strong class="text-[15px] text-primary-main">{spot.avgEv.toFixed(2)} bb</strong>
                      </div>
                      <div class="rw-surface-2 p-2.5 text-center">
                        <div class="text-[11px] text-text-secondary">平均 Equity</div>
                        <strong class="text-[15px] text-text-primary">{(spot.avgEq * 100).toFixed(1)}%</strong>
                      </div>
                      <div class="rw-surface-2 p-2.5 text-center">
                        <div class="text-[11px] text-text-secondary">平均 EQR</div>
                        <strong class="text-[15px] text-text-primary">{(spot.avgEqr * 100).toFixed(0)}%</strong>
                      </div>
                    </div>
                    <div class="rw-surface-2 p-3 flex flex-col gap-1.5">
                      <div class="flex justify-between">
                        <span class="text-text-secondary">Hero 组合数 ({spot.actorPos})</span>
                        <strong>{spot.heroRangeCount}</strong>
                      </div>
                      <div class="flex justify-between">
                        <span class="text-text-secondary">Villain 组合数 ({spot.villainPos})</span>
                        <strong>{spot.villainRangeCount}</strong>
                      </div>
                      <div class="flex justify-between">
                        <span class="text-text-secondary">当前选中 ({chosenHand})</span>
                        <span class="text-primary-main">
                          EV {selectedCell?.ev.toFixed(2) ?? '0.00'} · EQ {((selectedCell?.eq ?? 0.5) * 100).toFixed(1)}%
                        </span>
                      </div>
                    </div>
                    <div class="flex gap-2">
                      <button
                        type="button"
                        class="rw-btn rw-btn-sm rw-btn-outline flex-1"
                        mix={on('click', () => openNodelockEditor(chosenHand))}
                      >
                        {isCellLocked ? `编辑锁定 ${chosenHand}` : `🔒 Nodelock ${chosenHand}`}
                      </button>
                      {isCellLocked ? (
                        <button
                          type="button"
                          class="rw-btn rw-btn-sm rw-btn-secondary"
                          mix={on('click', () => {
                            void removeNodelock(chosenHand)
                          })}
                        >
                          解锁
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : rightBottomTab === 'filters' ? (
                  <div class="flex flex-col gap-2.5 text-[12px]">
                    <div>
                      <div class="text-[11px] text-text-secondary mb-1">成牌类别筛选</div>
                      <div class="flex flex-wrap gap-1">
                        <button
                          type="button"
                          class="rw-filter-pill"
                          style={filterMadeCat === 'all' ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                          mix={on('click', () => {
                            filterMadeCat = 'all'
                            void handle.update()
                          })}
                        >
                          全部
                        </button>
                        {uniqueMadeCats.map((cat) => (
                          <button
                            key={cat}
                            type="button"
                            class="rw-filter-pill"
                            style={filterMadeCat === cat ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                            mix={on('click', () => {
                              filterMadeCat = filterMadeCat === cat ? 'all' : cat
                              void handle.update()
                            })}
                          >
                            {cat}
                          </button>
                        ))}
                      </div>
                    </div>
                    {uniqueDrawCats.length > 0 ? (
                      <div>
                        <div class="text-[11px] text-text-secondary mb-1">听牌类别筛选</div>
                        <div class="flex flex-wrap gap-1">
                          {uniqueDrawCats.map((d) => (
                            <button
                              key={d}
                              type="button"
                              class="rw-filter-pill"
                              style={filterDrawCat === d ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                              mix={on('click', () => {
                                filterDrawCat = filterDrawCat === d ? 'all' : d
                                void handle.update()
                              })}
                            >
                              {d}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                    <div>
                      <div class="text-[11px] text-text-secondary mb-1">花色阻断筛选</div>
                      <div class="flex gap-1">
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
                            class="rw-filter-pill"
                            style={filterSuit === s ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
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
                ) : (
                  /* BLOCKERS TAB (UNLOCKED) */
                  <div class="flex flex-col gap-1.5 text-[12px] tabular-nums">
                    <div class="flex items-center justify-between text-[11px] text-text-secondary">
                      <span>阻断牌效应 · Card Removal Impact</span>
                      <span class="rw-badge-new">已解锁</span>
                    </div>
                    <div class="rw-data-table-wrap">
                      <table class="rw-data-table">
                        <thead>
                          <tr>
                            <th>单牌</th>
                            <th>Hero 弃牌 Δ</th>
                            <th>对手继续 Δ</th>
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
                )}
              </div>
            </aside>
          </div>

          {/* Local solver catalog */}
          <dialog
            class="rw-dialog"
            data-tst="floating_gmf_selector"
            aria-label="选择解算结果库"
            mix={[
              ref((el) => {
                gmfDialog = el
              }),
              on('click', (e) => {
                if (e.target === e.currentTarget && !gmfPinned) gmfDialog?.close()
              }),
            ]}
          >
            <div class="w-[min(980px,96vw)] max-h-[88vh] overflow-y-auto p-5 flex flex-col gap-3.5">
              {/* Modal Header: Tabs + Try PLO + 4 Toggles */}
              <div class="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div class="flex items-center gap-2">
                  <div class="rw-toggle-group">
                    <button
                      type="button"
                      data-tst="tab_library"
                      class="rw-toggle-btn"
                      aria-pressed={gmfTab === 'library'}
                      mix={on('click', () => {
                        gmfTab = 'library'
                        void handle.update()
                      })}
                    >
                      解算结果库
                    </button>
                    <button
                      type="button"
                      data-tst="tab_ai_sols"
                      class="rw-toggle-btn"
                      aria-pressed={gmfTab === 'ai_sols'}
                      mix={on('click', () => {
                        gmfTab = 'ai_sols'
                        void handle.update()
                      })}
                    >
                      自定义解算结果
                    </button>
                  </div>
                  <a
                    href="/solutions/plo"
                    data-tst="gmf_selector_try_plo"
                    class="rw-btn rw-btn-sm rw-btn-outline border-[var(--clr-plo4)] text-[var(--clr-plo4)]"
                  >
                    尝试PLO
                  </a>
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
                  <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => gmfDialog?.close())}>
                    <WorkbenchIcon name="close" />
                  </button>
                </div>
              </div>

              {gmfTab === 'ai_sols' ? (
                <div class="flex flex-col gap-3 rounded-lg border border-white/10 bg-paper-elevation2 p-4">
                  <div class="flex items-center justify-between">
                    <div>
                      <h3 class="text-[16px] font-bold text-text-primary">River Workbench Custom AI Solutions</h3>
                      <p class="text-[12px] text-text-secondary">
                        使用内置浏览器 Web Worker CFR 求解任意自定义底池、双方范围与节点锁。
                      </p>
                    </div>
                    <button
                      type="button"
                      class="rw-btn rw-btn-md rw-btn-primary"
                      mix={on('click', () => {
                        gmfDialog?.close()
                        selectTab('custom')
                      })}
                    >
                      打开 Custom AI 求解器
                    </button>
                  </div>
                </div>
              ) : (
                <>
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
                </>
              )}
            </div>
          </dialog>

          {/* ==================== VISUAL BOARD PICKER MODAL ==================== */}
          <dialog
            class="rw-dialog"
            aria-label="公共牌选择器"
            mix={[
              ref((el) => {
                boardDialog = el
              }),
              on('click', (e) => {
                if (e.target === e.currentTarget) boardDialog?.close()
              }),
            ]}
          >
            <div class="w-[min(580px,94vw)] p-5 flex flex-col gap-3.5">
              <div class="flex items-center justify-between">
                <h2 class="font-heading text-[17px] font-bold text-text-primary">选择公共牌 (Flop / Turn / River)</h2>
                <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => boardDialog?.close())}>
                  <WorkbenchIcon name="close" />
                </button>
              </div>
              <div class="grid grid-cols-5 gap-2">
                {['翻牌 1', '翻牌 2', '翻牌 3', '转牌', '河牌'].map((lbl, idx) => {
                  const code = boardDraft[idx]
                  return (
                    <button
                      key={lbl}
                      type="button"
                      class="rounded-lg border p-2 flex flex-col items-center gap-1 bg-paper-elevation3"
                      style={{ borderColor: boardSlot === idx ? 'var(--palette-primary-main)' : 'rgba(255,255,255,0.1)' }}
                      disabled={idx > boardDraft.length}
                      mix={on('click', () => {
                        boardSlot = idx
                        void handle.update()
                      })}
                    >
                      <span class="text-[10px] text-text-secondary">{lbl}</span>
                      {code ? (
                        <CardMini rank={code[0]!} suit={code[1]! as 's' | 'h' | 'd' | 'c'} />
                      ) : (
                        <span class="text-[14px] text-text-secondary">+</span>
                      )}
                    </button>
                  )
                })}
              </div>

              <div class="flex gap-1.5">
                {(
                  [
                    ['s', '♠ 黑桃'],
                    ['h', '♥ 红桃'],
                    ['d', '♦ 方片'],
                    ['c', '♣ 梅花'],
                  ] as const
                ).map(([s, lbl]) => (
                  <button
                    key={s}
                    type="button"
                    class="rw-filter-pill flex-1 justify-center"
                    style={boardSuit === s ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                    mix={on('click', () => {
                      boardSuit = s
                      void handle.update()
                    })}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div class="grid grid-cols-7 gap-1.5">
                {RANKS_DESC.map((rank) => {
                  const code = `${rank}${boardSuit}`
                  const usedElsewhere = boardDraft.some((c, i) => c === code && i !== boardSlot)
                  return (
                    <button
                      key={code}
                      type="button"
                      disabled={usedElsewhere}
                      class="h-9 rounded border border-white/10 bg-paper-elevation4 font-bold text-[13px] hover:border-primary-main"
                      mix={on('click', () => {
                        const next = [...boardDraft]
                        next[boardSlot] = code
                        boardDraft = next
                        if (boardSlot < 4) boardSlot = Math.min(next.length, 4)
                        void handle.update()
                      })}
                    >
                      {rank}
                      {boardSuit === 's' ? '♠' : boardSuit === 'h' ? '♥' : boardSuit === 'd' ? '♦' : '♣'}
                    </button>
                  )
                })}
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
                    清空 (查看翻前)
                  </button>
                </div>
                <button
                  type="button"
                  class="rw-btn rw-btn-md rw-btn-primary"
                  disabled={boardDraft.length > 0 && boardDraft.length < 3}
                  mix={on('click', applyBoardDraft)}
                >
                  应用公共牌
                </button>
              </div>
            </div>
          </dialog>

          {/* ==================== SAVED SPOTS MODAL ==================== */}
          <dialog
            class="rw-dialog"
            aria-label="收藏的场景"
            mix={[
              ref((el) => {
                savedDialog = el
              }),
              on('click', (e) => {
                if (e.target === e.currentTarget) savedDialog?.close()
              }),
            ]}
          >
            <div class="w-[min(540px,94vw)] p-5 flex flex-col gap-3">
              <div class="flex items-center justify-between">
                <h2 class="font-heading text-[17px] font-bold text-text-primary">保存与载入场景 · Saved Spots</h2>
                <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => savedDialog?.close())}>
                  <WorkbenchIcon name="close" />
                </button>
              </div>
              <div class="flex gap-2">
                <input
                  type="text"
                  value={saveSpotName}
                  placeholder="输入场景名称（如 CO vs BB 3bet Ts7h3s）…"
                  class="h-9 flex-1 rounded-sm border border-white/10 bg-paper-elevation4 px-3 text-[12px] text-text-primary outline-none focus:border-primary-main"
                  mix={on('input', (e) => {
                    saveSpotName = e.currentTarget.value
                  })}
                />
                <button type="button" class="rw-btn rw-btn-md rw-btn-primary" mix={on('click', () => void saveCurrentSpot())}>
                  保存当前场景
                </button>
              </div>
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
                            flopActions = normalizeClosedStreetActions(cfg.flopActions ?? '')
                            turnActions = normalizeClosedStreetActions(cfg.turnActions ?? '')
                            riverActions = normalizeClosedStreetActions(cfg.riverActions ?? '')
                            historySpot = Number(cfg.historySpot ?? 0)
                            savedDialog?.close()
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
          </dialog>

          {/* ==================== RANGE COPY / EXPORT MODAL ==================== */}
          <dialog
            class="rw-dialog"
            aria-label="导出手牌范围"
            mix={[
              ref((el) => {
                exportDialog = el
              }),
              on('click', (e) => {
                if (e.target === e.currentTarget) exportDialog?.close()
              }),
            ]}
          >
            <div class="w-[min(520px,94vw)] p-5 flex flex-col gap-3">
              <div class="flex items-center justify-between">
                <h2 class="font-heading text-[17px] font-bold text-text-primary">
                  导出精确范围 ({exportCount} Combos)
                </h2>
                <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => exportDialog?.close())}>
                  <WorkbenchIcon name="close" />
                </button>
              </div>
              <textarea
                readOnly
                rows={6}
                value={exportText}
                aria-label="导出的范围文本"
                class="w-full rounded-sm border border-white/10 bg-paper-elevation4 p-2.5 text-[11px] text-text-primary outline-none"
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
          </dialog>

          {/* ==================== NODELOCKING MODAL ==================== */}
          <dialog
            class="rw-dialog"
            aria-label="节点锁定编辑器"
            mix={[
              ref((el) => {
                nodelockDialog = el
              }),
              on('click', (e) => {
                if (e.target === e.currentTarget) nodelockDialog?.close()
              }),
            ]}
          >
            <div class="w-[min(460px,94vw)] p-5 flex flex-col gap-3.5">
              <div class="flex items-center justify-between">
                <h2 class="font-heading text-[17px] font-bold text-text-primary">
                  Nodelocking · 锁定 {lockEditHand}
                </h2>
                <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => nodelockDialog?.close())}>
                  <WorkbenchIcon name="close" />
                </button>
              </div>
              <p class="text-[12px] text-text-secondary">
                自定义 {lockEditHand} 的动作频率，提交后将在浏览器 Web Worker CFR 中实时重新求解其余手牌平衡！
              </p>
              <div class="flex flex-col gap-2">
                {spot.actions.map((a) => {
                  const pct = lockEditProbs[a.code] ?? 0
                  return (
                    <label key={a.code} class="flex items-center justify-between gap-3 text-[12px]">
                      <span class="font-semibold min-w-[90px]" style={{ color: colorByCode[a.code] }}>{a.label}</span>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        value={String(pct)}
                        class="flex-1"
                        mix={on('input', (e) => {
                          lockEditProbs = { ...lockEditProbs, [a.code]: Number(e.currentTarget.value) || 0 }
                          void handle.update()
                        })}
                      />
                      <span class="w-12 text-right tabular-nums">{pct}%</span>
                    </label>
                  )
                })}
              </div>
              <div class="flex justify-end gap-2 pt-2">
                <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', () => nodelockDialog?.close())}>
                  取消
                </button>
                <button type="button" class="rw-btn rw-btn-md rw-btn-primary" mix={on('click', () => void applyNodelock())}>
                  锁定并 CFR 重算
                </button>
              </div>
            </div>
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
