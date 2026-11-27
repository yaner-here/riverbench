/**
 * Remix 3 client entry for River Workbench Study Solution Browser, Custom AI CFR,
 * Aggregated Flop Reports, and PLO.
 *
 * Uses read-only precomputed /game-modes/, /solutions/spot-solution/,
 * /solutions/aggregated-reports/, /solutions/saved-spots/
 * and client-side Web Worker CFR (`runBrowserCfrSolve`) for Custom AI, fallback spots, and Nodelocking.
 */
import { attrs, clientEntry, on, ref, TypedEventTarget } from 'remix/component'
import type { Handle } from 'remix/component'

import { cards, cardText, grid } from '../../../data/public/poker.js'
import { isCfrAbortError, runBrowserCfrSolve } from '../../../data/public/solver-client.ts'
import { routes } from '../../../routes.ts'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../ui/public/dialog-utils.ts'
import { CardMini, WorkbenchIcon } from '../../../ui/public/icons.tsx'
import { routeHref } from '../../../ui/public/navigation.tsx'
import { appearanceKey, parseAppearance } from '../../../ui/public/settings-model.ts'
import { classicRangeExport, copyClassicRange } from './range-export.ts'
import { DEFAULT_SOLVED_PLO4_SPOT, DEFAULT_SOLVED_PLO5_SPOT } from './default-solved-spot.ts'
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
  getCurrentStreetStatus,
  getDefaultPreflopLineForMode,
  inferPlayersCountFromGametype,
  normalizeBrowserSolve,
  normalizeRangeTextForCfr,
  normalizeSpotSolution,
  parseBoardCards,
  parseStudySearchParams,
  pickRandomFlopBoard,
  pickRandomNextBoardCard,
  simulateHandProgression,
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

class MatrixHoverStore extends TypedEventTarget<{ hover: Event }> {
  hoveredHand: string | null = null
  private pendingHand: string | null = null
  private raf = 0

  setHovered(hand: string | null) {
    if (this.hoveredHand === hand && !this.raf) return
    this.pendingHand = hand
    if (typeof requestAnimationFrame !== 'function') {
      this.hoveredHand = hand
      this.dispatchEvent(new Event('hover'))
      return
    }
    if (this.raf) return
    this.raf = requestAnimationFrame(() => {
      this.raf = 0
      if (this.hoveredHand === this.pendingHand) return
      this.hoveredHand = this.pendingHand
      this.dispatchEvent(new Event('hover'))
    })
  }

  dispose() {
    if (this.raf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.raf)
      this.raf = 0
    }
  }
}

function MatrixTooltipBar(
  handle: Handle<{
    store: MatrixHoverStore
    spot: SpotSolutionModel
    chosenHand: string
    colorByCode: Record<string, string>
    closed: boolean
    nextStreet?: string | null
  }>,
) {
  let handEl: HTMLElement | undefined
  let combosEl: HTMLElement | undefined
  let reachEl: HTMLElement | undefined
  let evEl: HTMLElement | undefined
  let eqEl: HTMLElement | undefined
  let eqrEl: HTMLElement | undefined
  const actionPctEls = new Map<string, HTMLElement>()

  let latestSpot: SpotSolutionModel = DEFAULT_OFFLINE_SPOT
  let latestChosenHand = 'AKs'

  const setSlotText = (el: HTMLElement | undefined, text: string) => {
    if (el && el.textContent !== text) el.textContent = text
  }

  const flushHoverDom = () => {
    const { store } = handle.props
    const inspectedHand = store.hoveredHand ?? latestChosenHand
    const cell = latestSpot.matrix[inspectedHand] ?? latestSpot.matrix[latestChosenHand]
    setSlotText(handEl, inspectedHand)
    setSlotText(combosEl, cell?.combos?.toFixed(1) ?? '0')
    setSlotText(reachEl, `${((cell?.reach ?? 0) * 100).toFixed(0)}%`)
    setSlotText(evEl, cell?.ev?.toFixed(2) ?? '0.00')
    setSlotText(eqEl, `${((cell?.eq ?? 0) * 100).toFixed(1)}%`)
    setSlotText(eqrEl, `${((cell?.eqr ?? 1) * 100).toFixed(0)}%`)
    for (const a of latestSpot.actions) {
      setSlotText(actionPctEls.get(a.code), `${((cell?.probs[a.code] ?? 0) * 100).toFixed(1)}%`)
    }
  }

  handle.queueTask(() => {
    if (handle.signal.aborted) return
    handle.props.store.addEventListener('hover', flushHoverDom, { signal: handle.signal })
  })

  return () => {
    const { store, spot, chosenHand, colorByCode, closed, nextStreet } = handle.props
    latestSpot = spot
    latestChosenHand = chosenHand
    for (const k of actionPctEls.keys()) {
      if (!spot.actions.some((a) => a.code === k)) actionPctEls.delete(k)
    }
    if (typeof window !== 'undefined') {
      queueMicrotask(() => {
        if (!handle.signal.aborted) flushHoverDom()
      })
    }
    const inspectedHand = store.hoveredHand ?? chosenHand
    const cell = spot.matrix[inspectedHand] ?? spot.matrix[chosenHand]
    return (
      <div class="rw-matrix-tooltip flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-paper-elevation2 px-3 py-2 text-[12px] tabular-nums">
        <div class="flex flex-wrap items-center gap-3">
          <strong
            data-tst="matrix-tooltip-hand"
            class="rw-tooltip-slot justify-start text-primary-main text-[13px]"
            style={{ width: '4ch' }}
            mix={ref((el) => {
              handEl = el
            })}
          >
            {inspectedHand}
          </strong>
          <span>
            组合数{' '}
            <strong
              class="rw-tooltip-slot justify-end"
              style={{ width: '4.8ch' }}
              mix={ref((el) => {
                combosEl = el
              })}
            >
              {cell?.combos?.toFixed(1) ?? '0'}
            </strong>
          </span>
          <span>
            到达率{' '}
            <strong
              class="rw-tooltip-slot justify-end"
              style={{ width: '4.8ch' }}
              mix={ref((el) => {
                reachEl = el
              })}
            >
              {((cell?.reach ?? 0) * 100).toFixed(0)}%
            </strong>
          </span>
          <span>
            EV:{' '}
            <strong
              class="rw-tooltip-slot justify-end text-primary-main"
              style={{ width: '7.2ch' }}
              mix={ref((el) => {
                evEl = el
              })}
            >
              {cell?.ev?.toFixed(2) ?? '0.00'}
            </strong>
          </span>
          <span>
            Equity:{' '}
            <strong
              class="rw-tooltip-slot justify-end"
              style={{ width: '6.2ch' }}
              mix={ref((el) => {
                eqEl = el
              })}
            >
              {((cell?.eq ?? 0) * 100).toFixed(1)}%
            </strong>
          </span>
          <span>
            EQR:{' '}
            <strong
              class="rw-tooltip-slot justify-end"
              style={{ width: '4.8ch' }}
              mix={ref((el) => {
                eqrEl = el
              })}
            >
              {((cell?.eqr ?? 1) * 100).toFixed(0)}%
            </strong>
          </span>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          {closed ? (
            <span class="text-primary-main font-semibold">
              {nextStreet
                ? nextStreet === 'flop'
                  ? '等待发出翻牌'
                  : nextStreet === 'turn'
                    ? '等待发出转牌'
                    : '等待发出河牌'
                : '当前街已结束'}
            </span>
          ) : (
            spot.actions.map((a) => (
              <span key={a.code} style={{ color: colorByCode[a.code] }}>
                {a.label}{' '}
                <strong
                  class="rw-tooltip-slot justify-end"
                  style={{ width: '6.2ch' }}
                  mix={ref((el) => {
                    actionPctEls.set(a.code, el)
                  })}
                >
                  {((cell?.probs[a.code] ?? 0) * 100).toFixed(1)}%
                </strong>
              </span>
            ))
          )}
        </div>
      </div>
    )
  }
}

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
    const hoverStore = new MatrixHoverStore()
    let matrixMetric: 'strategy' | 'ev' | 'eq' | 'eqr' = 'strategy'
    let matrixSearch = ''
    let highlightActionCode: string | null = null
    let loadingSpot = false
    let solvingCfr = false
    let solveProgress = 0
    let statusMessage = ''

    // Right inspector state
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

    // PLO solved spot state
    let ploSpot: SpotSolutionModel = DEFAULT_SOLVED_PLO4_SPOT
    let ploPresetId = 'pre-utg'
    let ploLoading = false
    let ploSeq = 0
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
    let cfrStatusWrapEl: HTMLElement | undefined
    let cfrStatusTextEl: HTMLElement | undefined
    let cfrProgressWrapEl: HTMLElement | undefined
    let cfrProgressBarEl: HTMLElement | undefined
    let cfrProgressPctEl: HTMLElement | undefined
    let cfrSolveBtnLabelEl: HTMLElement | undefined
    let cfrCancelBtnEl: HTMLElement | undefined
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

    const flushStatusDom = () => {
      if (cfrStatusTextEl) {
        cfrStatusTextEl.textContent = statusMessage || (spot.solvedInBrowser ? 'Web Worker CFR 已完成' : 'GTO 策略视图已就绪')
      }
      if (cfrProgressWrapEl) cfrProgressWrapEl.style.display = solvingCfr ? 'flex' : 'none'
      if (cfrCancelBtnEl) {
        cfrCancelBtnEl.style.display = solvingCfr ? 'inline-flex' : 'none'
        ;(cfrCancelBtnEl as HTMLButtonElement).disabled = !solvingCfr
      }
      if (cfrProgressBarEl) cfrProgressBarEl.style.width = `${solveProgress}%`
      if (cfrProgressPctEl) cfrProgressPctEl.textContent = `${solveProgress}%`
      if (cfrSolveBtnLabelEl) {
        cfrSolveBtnLabelEl.textContent = solvingCfr ? `求解中 ${solveProgress}% · 重新解算` : '运行浏览器 CFR 解算'
      }
    }

    const spotCache = new Map<string, SpotSolutionModel>()
    const cacheSpot = (key: string, val: SpotSolutionModel) => {
      if (spotCache.size >= 64) {
        const oldest = spotCache.keys().next().value
        if (oldest !== undefined) spotCache.delete(oldest)
      }
      spotCache.set(key, val)
    }

    const flushCfrProgressDom = (pct: number) => {
      if (cfrProgressBarEl) cfrProgressBarEl.style.width = `${pct}%`
      if (cfrProgressPctEl) cfrProgressPctEl.textContent = `${pct}%`
      if (cfrSolveBtnLabelEl) {
        cfrSolveBtnLabelEl.textContent = solvingCfr ? `求解中 ${pct}% · 重新解算` : '运行浏览器 CFR 解算'
      }
    }

    const scheduleCfrProgressDom = (pct: number) => {
      solveProgress = pct
      if (typeof requestAnimationFrame !== 'function') {
        flushCfrProgressDom(pct)
        return
      }
      if (cfrProgressRaf) return
      cfrProgressRaf = requestAnimationFrame(() => {
        cfrProgressRaf = 0
        flushCfrProgressDom(solveProgress)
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
      if (nextStatus !== undefined) {
        ++requestSeq
        solvingCfr = false
        solveProgress = 0
        statusMessage = nextStatus
        flushStatusDom()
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
        hoverStore.dispose()
        cancelActiveCfr()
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
      meta?: {
        reason?: string
        actorPos?: string
        villainPos?: string
        numOpponents?: number
        displayPotBb?: number
        displayStackBb?: number
        potType?: string
        cacheKeyToSave?: string
      },
    ) => {
      cancelActiveCfr()
      const seq = ++requestSeq
      const ctrl = new AbortController()
      cfrAbortController = ctrl
      solvingCfr = true
      solveProgress = 8
      const req: CustomSolveDraft = {
        ...customDraft,
        ...overrides,
        board: overrides?.board ?? (board || customDraft.board),
      }
      statusMessage = meta?.reason ?? '正在浏览器 Web Worker 中异步运行实时 CFR 求解…'
      const solvePromise = runBrowserCfrSolve(
        {
          board: req.board,
          pot: req.pot,
          stack: req.stack,
          actor: req.actor,
          actorPos: meta?.actorPos,
          villainPos: meta?.villainPos,
          numOpponents: meta?.numOpponents,
          displayPotBb: meta?.displayPotBb,
          displayStackBb: meta?.displayStackBb,
          facingBetBb: req.facingBetBb,
          oopRange: normalizeRangeTextForCfr(req.oopRange),
          ipRange: normalizeRangeTextForCfr(req.ipRange),
          betSizes: req.betSizes,
          iterations: req.iterations,
          locks: req.locks,
        },
        (pct) => {
          if (seq !== requestSeq || ctrl.signal.aborted || handle.signal.aborted) return
          scheduleCfrProgressDom(pct)
        },
        { signal: ctrl.signal },
      )
      flushStatusDom()
      try {
        const res = await solvePromise
        if (seq !== requestSeq || ctrl.signal.aborted || handle.signal.aborted) return
        spot = normalizeBrowserSolve(res, {
          gametype,
          depth,
          preflopActions,
          flopActions,
          turnActions,
          riverActions,
          historySpot,
          playersCount: getActivePlayersCount(),
          potType: meta?.potType ?? (req.locks.length > 0 ? 'Nodelocked CFR' : 'Custom Web Worker CFR'),
        })
        if (meta?.cacheKeyToSave) {
          cacheSpot(meta.cacheKeyToSave, spot)
        }
        solveProgress = 100
        statusMessage = `Web Worker CFR 已完成 (${res.iterations} 次迭代 · ${res.elapsedMs}ms · Exploitability ${res.exploitabilityBb100} bb/100)`
      } catch (err) {
        if (seq !== requestSeq || ctrl.signal.aborted || isCfrAbortError(err)) return
        statusMessage = `CFR 求解出错：${err instanceof Error ? err.message : String(err)}`
      } finally {
        if (seq === requestSeq) {
          if (cfrAbortController === ctrl) cfrAbortController = null
          solvingCfr = false
          flushStatusDom()
          void handle.update()
        }
      }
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

    const loadSpotSolution = async (opts?: { forceCfrIfMissing?: boolean }) => {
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
      const cached = spotCache.get(cacheKey)
      if (cached) {
        spot = cached
        loadingSpot = false
        const oppLabel =
          boardCards.length > 0 && handProg.currentActivePositions.length >= 3
            ? handProg.currentActivePositions.filter((p) => p !== spot.actorPos).join('/')
            : spot.villainPos
        statusMessage = cached.exactPrecomputed
          ? `预计算 GTO 库 · ${spot.actorPos} vs ${oppLabel} · 底池 ${spot.potBb} bb`
          : boardCards.length === 0
            ? `翻前推演 · ${spot.actorPos} vs ${oppLabel} · 底池 ${spot.potBb} bb`
            : `Web Worker CFR · ${spot.actorPos} vs ${oppLabel} · 底池 ${spot.potBb} bb`
        flushStatusDom()
        void handle.update()
        return
      }

      loadingSpot = true
      statusMessage = '正在查询预计算 GTO 决策库…'
      flushStatusDom()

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

        const precomputedUsable = Boolean(data.found && data.spot && customDraft.locks.length === 0)

        if (precomputedUsable) {
          spot = normalizeSpotSolution(data.spot)
          cacheSpot(cacheKey, spot)
          const derivedFacing = deriveFacingBetFromSpot(spot)
          customDraft = {
            ...customDraft,
            board: spot.board || customDraft.board,
            pot: spot.potBb || 14.5,
            stack: spot.stackBb || 30,
            actor: spot.actorPos === 'BTN' || spot.actorPos === 'CO' || spot.actorPos === 'IP' ? 'IP' : 'OOP',
            facingBetBb: derivedFacing,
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
          cacheSpot(cacheKey, spot)
          statusMessage = `翻前推演 · ${spot.actorPos} vs ${spot.villainPos} · 底池 ${spot.potBb} bb`
          void handle.update()
          return
        }

        if (opts?.forceCfrIfMissing !== false) {
          if (handProg.preflop.readyForFlop) {
            const activeList = handProg.currentActivePositions
            const actorSeat = handProg.actorPos ?? activeList[0] ?? 'OOP'
            const villainSeat = handProg.villainPos
            const isIp = activeList.length >= 2 && actorSeat === activeList[activeList.length - 1]
            const cfrActor: 'OOP' | 'IP' = isIp ? 'IP' : 'OOP'
            const livePotBb = handProg.currentPotBb
            const facingBetBb = handProg.facingBetBb
            const cfrPot = Math.max(1, Number((livePotBb - facingBetBb).toFixed(2)))
            const streetStartStack = handProg.actorStreetStartStackBb
            const displayStackBb = handProg.actorStackBeforeBb
            const numOpponents = Math.max(1, activeList.length - 1)
            const derivedRanges =
              activeTab === 'custom'
                ? { oopRange: customDraft.oopRange, ipRange: customDraft.ipRange }
                : derivePostflopRangesFromPreflop(handProg.preflop, actorSeat, villainSeat)

            await runCfrForSpot(
              {
                board,
                pot: cfrPot,
                stack: streetStartStack,
                actor: cfrActor,
                facingBetBb,
                oopRange: derivedRanges.oopRange,
                ipRange: derivedRanges.ipRange,
              },
              {
                actorPos: actorSeat,
                villainPos: villainSeat,
                numOpponents,
                displayPotBb: livePotBb,
                displayStackBb,
                potType: customDraft.locks.length > 0 ? 'Nodelocked CFR' : handProg.potType,
                cacheKeyToSave: customDraft.locks.length === 0 && activeTab !== 'custom' ? cacheKey : undefined,
                reason:
                  customDraft.locks.length > 0
                    ? `已应用 ${customDraft.locks.length} 个 Nodelock 节点锁 · Web Worker CFR 重算中…`
                    : numOpponents > 1
                      ? `${activeList.length}人底池 (${actorSeat} 行动) · 浏览器 Web Worker CFR 求解中…`
                      : '该分支超出预计算库覆盖范围，已自动切换浏览器 Web Worker CFR 求解…',
              },
            )
          } else {
            const potVal = spot.potBb || 14.5
            const stackVal = spot.stackBb || depthNum || 30
            await runCfrForSpot(
              {
                board,
                pot: Math.max(1, Number((potVal - handProg.facingBetBb).toFixed(2))),
                stack: stackVal,
                actor:
                  handProg.actorPos === handProg.currentActivePositions[handProg.currentActivePositions.length - 1]
                    ? 'IP'
                    : 'OOP',
                facingBetBb: handProg.facingBetBb,
              },
              {
                displayPotBb: handProg.currentPotBb || potVal,
                displayStackBb: handProg.actorStackBeforeBb || stackVal,
                reason:
                  customDraft.locks.length > 0
                    ? `已应用 ${customDraft.locks.length} 个 Nodelock 节点锁 · Web Worker CFR 重算中…`
                    : '该分支超出预计算库覆盖范围，已自动切换浏览器 Web Worker CFR 求解…',
              },
            )
          }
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
      const seq = ++reportsSeq
      lastReportsKey = `${gametype}|${depth}|${preflopActions}`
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
        reportsTotal = data.total ?? reportsRows.length
      } catch {
        if (seq !== reportsSeq || handle.signal.aborted) return
        reportsRows = []
        reportsTotal = 0
      } finally {
        if (seq === reportsSeq && !handle.signal.aborted) {
          reportsLoading = false
          void handle.update()
        }
      }
    }

    const loadPloSpot = async (mode: 'plo4' | 'plo5', presetId: string) => {
      if (typeof window === 'undefined') return
      const seq = ++ploSeq
      const preset = PLO_SOLVED_SPOT_PRESETS.find((p) => p.id === presetId) ?? PLO_SOLVED_SPOT_PRESETS[0]!
      const ploGametype = mode === 'plo5' ? 'PLO5Cash6m500zSimpleAI' : 'PLO4Cash6m500zSimpleAI'
      ploLoading = true
      void handle.update()
      try {
        const q = new URLSearchParams({
          gametype: ploGametype,
          depth: '100',
          preflop_actions: preset.preflopActions,
          flop_actions: preset.flopActions,
          turn_actions: preset.turnActions,
          river_actions: preset.riverActions,
          board: preset.board,
          history_spot: String(preset.historySpot),
        })
        const res = await fetch(`${routes.workbenchApi.spotSolution.href()}?${q.toString()}`, {
          signal: handle.signal,
        })
        if (seq !== ploSeq || handle.signal.aborted) return
        if (res.ok) {
          const data = (await res.json()) as { found: boolean; spot: any }
          if (data.found && data.spot) {
            ploSpot = normalizeSpotSolution(data.spot)
          }
        }
      } catch {
      } finally {
        if (seq === ploSeq && !handle.signal.aborted) {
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
        if (activeTab === 'custom' && !initStreetStatus.closed) {
          void runCfrForSpot(undefined, { reason: 'Custom AI Web Worker 初始化计算中…' })
        } else if (activeTab === 'reports') {
          void loadAggregatedReports()
          void loadSpotSolution()
        } else {
          void loadSpotSolution()
        }
      } else {
        ploSpot = variant === 'plo5' ? DEFAULT_SOLVED_PLO5_SPOT : DEFAULT_SOLVED_PLO4_SPOT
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
          solvingCfr = false
          activeTab = 'plo'
          gametype = variant === 'plo5' ? 'PLO5Cash6m500zSimpleAI' : 'PLO4Cash6m500zSimpleAI'
          depth = '100'
          ploSpot = variant === 'plo5' ? DEFAULT_SOLVED_PLO5_SPOT : DEFAULT_SOLVED_PLO4_SPOT
          customDraft = { ...customDraft, locks: [] }
          void loadPloSpot(variant, ploPresetId)
        } else if (activeTab === 'plo' || (handle.props.subpage ?? '') === 'plo') {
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
      if (initializedBrowser && (variant === 'plo4' || variant === 'plo5') && activeTab === 'plo') return 'plo'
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
      const reportsKey = `${gametype}|${depth}|${preflopActions}`
      if (tab === 'reports' && (reportsRows.length === 0 || lastReportsKey !== reportsKey)) {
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
      } else {
        variant = 'nlholdem'
      }
      if (!gmfPinned) closeTopLayerDialog(gmfDialog)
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
      boardOpen = true
      boardDialog?.showModal()
      void handle.update()
    }

    const applyBoardDraft = () => {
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
      if (activeTab === 'custom' && nextCards.length >= 3) {
        void runCfrForSpot({ board: customDraft.board, actor: 'OOP', facingBetBb: 0, locks: [] })
      } else {
        void loadSpotSolution()
      }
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
      if (activeTab === 'custom') {
        void runCfrForSpot({ board: nextBoard, actor: 'OOP', facingBetBb: 0, locks: [] })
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
      if (activeTab === 'custom') {
        void runCfrForSpot({ board: nextBoard, actor: 'OOP', facingBetBb: 0, locks: [] })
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

    const openNodelockEditor = (hand: string) => {
      lockEditHand = hand
      if (customDraft.locks.length === 0) {
        const derivedFacing = deriveFacingBetFromSpot(spot)
        customDraft = {
          ...customDraft,
          board: spot.board || customDraft.board,
          pot: spot.potBb || customDraft.pot,
          stack: spot.stackBb || Number(depth) || customDraft.stack,
          actor: spot.actorPos === 'BTN' || spot.actorPos === 'CO' || spot.actorPos === 'IP' ? 'IP' : 'OOP',
          facingBetBb: derivedFacing,
        }
      }
      const cell = spot.matrix[hand]
      const init: Record<string, number> = {}
      const existing = customDraft.locks.find((l) => l.hand === hand)
      for (const a of spot.actions) {
        const val = existing ? (existing.probs[a.code] ?? 0) : (cell?.probs[a.code] ?? 0)
        init[a.code] = Math.round(val * 100)
      }
      lockEditProbs = init
      nodelockOpen = true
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
      closeTopLayerDialog(nodelockDialog)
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

      if (view === 'plo') {
        const activePloMode = variant === 'plo5' ? 'plo5' : 'plo4'
        return (
          <PloStudyView
            ploMode={activePloMode}
            spot={ploSpot}
            loading={ploLoading}
            selectedPresetId={ploPresetId}
            onSwitchMode={(nextMode) => {
              variant = nextMode
              gametype = nextMode === 'plo5' ? 'PLO5Cash6m500zSimpleAI' : 'PLO4Cash6m500zSimpleAI'
              ploSpot = nextMode === 'plo5' ? DEFAULT_SOLVED_PLO5_SPOT : DEFAULT_SOLVED_PLO4_SPOT
              void loadPloSpot(nextMode, ploPresetId)
              void handle.update()
            }}
            onSelectPreset={(nextPresetId) => {
              ploPresetId = nextPresetId
              void loadPloSpot(activePloMode, nextPresetId)
              void handle.update()
            }}
          />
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
      const chosenCell: MatrixCell | undefined = spot.matrix[chosenHand]
      const isCellLocked = Boolean(customDraft.locks.some((l) => l.hand === chosenHand))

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

      if (cachedComboCatsSpot !== spot) {
        cachedUniqueMadeCats = Array.from(new Set(spot.combos.map((c) => c.handCategory))).filter(Boolean)
        cachedUniqueDrawCats = Array.from(new Set(spot.combos.map((c) => c.drawCategory))).filter((d) => d && d !== '无听牌')
        cachedComboCatsSpot = spot
      }
      const uniqueMadeCats = cachedUniqueMadeCats
      const uniqueDrawCats = cachedUniqueDrawCats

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
                  savedOpen = true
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
                  ? `Web Worker CFR+ · Exploitability ${spot.exploitabilityBb100 ?? 0} bb/100`
                  : spot.exactPrecomputed
                    ? `river-gto 原生求解库 · ${spot.gametype}`
                    : '本街行动已闭合'}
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
                  解法库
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
                        class="rw-rail-action-pill"
                        data-picked={opt.picked ? 'true' : 'false'}
                        style={{ background: getActionColorByKind(opt.kind) }}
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

          {/* Status & Progress Bar (always mounted with fixed flex height to eliminate workspace LayoutShift) */}
          <div
            mix={ref((el) => {
              cfrStatusWrapEl = el
            })}
            class="flex items-center justify-between gap-3 border-b border-white/10 bg-paper-elevation1 px-3.5 py-1.5 text-[11px] min-h-[28px]"
          >
            <span
              mix={ref((el) => {
                cfrStatusTextEl = el
              })}
              class="text-text-secondary"
            >
              {statusMessage || (spot.solvedInBrowser ? 'Web Worker CFR 已完成' : 'GTO 策略视图已就绪')}
            </span>
            <div
              mix={ref((el) => {
                cfrProgressWrapEl = el
              })}
              class="items-center gap-2"
              style={{ display: solvingCfr ? 'flex' : 'none' }}
            >
              <div class="h-1.5 w-28 overflow-hidden rounded-full bg-paper-elevation4">
                <div
                  mix={ref((el) => {
                    cfrProgressBarEl = el
                  })}
                  class="h-full bg-button-primary-main transition-[width] duration-75"
                  style={{ width: `${solveProgress}%` }}
                />
              </div>
              <span
                mix={ref((el) => {
                  cfrProgressPctEl = el
                })}
                class="font-semibold text-primary-main tabular-nums"
              >
                {solveProgress}%
              </span>
              <button
                type="button"
                class="rounded border border-white/15 px-1.5 py-0.5 text-[10px] text-text-secondary hover:border-white/30 hover:text-text-primary"
                mix={on('click', () => cancelActiveCfr('已取消浏览器 CFR 求解'))}
              >
                停止
              </button>
            </div>
          </div>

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
                      ['breakdown', '明细', 'tab_breakdown'],
                      ['reports', '报告', 'tab_reports'],
                      ['custom', '自定义', 'tab_custom'],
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
                          ({currentStreetStatus.actionsStr})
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
                        data-tst="cfr_cancel_btn"
                        class="rw-btn rw-btn-sm rw-btn-outline"
                        disabled={!solvingCfr}
                        style={{ display: solvingCfr ? 'inline-flex' : 'none' }}
                        mix={[
                          ref((el) => {
                            cfrCancelBtnEl = el
                          }),
                          on('click', () => cancelActiveCfr('已取消浏览器 CFR 求解')),
                        ]}
                      >
                        停止求解
                      </button>
                      <button
                        type="button"
                        data-tst="cfr_solve_btn"
                        class="rw-btn rw-btn-md rw-btn-primary"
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
                        class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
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
                        class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                        mix={on('input', (e) => {
                          customDraft = { ...customDraft, stack: Math.max(2, Number(e.currentTarget.value) || 23) }
                          void handle.update()
                        })}
                      />
                    </label>
                    <label class="flex flex-col gap-1">
                      <span class="text-text-secondary">行动方 (Actor)</span>
                      <select
                        class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary"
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
                        class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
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
                        class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary outline-none focus:border-primary-main"
                        mix={on('input', (e) => {
                          customDraft = { ...customDraft, facingBetBb: Math.max(0, Number(e.currentTarget.value) || 0) }
                          void handle.update()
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
                          void handle.update()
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
                          void handle.update()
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
                                    customDraft = { ...customDraft, locks: [] }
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

                  {/* 13x13 GTO Grid (single delegated click/hover handlers; zero StudyPage re-render on hover) */}
                  <div
                    class="rw-matrix-13x13"
                    role="group"
                    aria-label="169 手牌策略矩阵"
                    mix={[
                      on('click', (e) => {
                        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-hand]')
                        const h = btn?.dataset.hand
                        if (h && h !== chosenHand) {
                          chosenHand = h
                          void handle.update()
                        }
                      }),
                      on('pointerover', (e) => {
                        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-hand]')
                        const h = btn?.dataset.hand ?? null
                        if (h) hoverStore.setHovered(h)
                      }),
                      on('pointerleave', () => {
                        hoverStore.setHovered(null)
                      }),
                    ]}
                  >
                    {grid.map((hand) => {
                      const cell = spot.matrix[hand]
                      const reach = cell?.reach ?? 0
                      const probs = cell?.probs ?? {}
                      const matches = cellMatchesFilters(hand)
                      const locked = Boolean(cell?.locked || customDraft.locks.some((l) => l.hand === hand))
                      const isRangeView = view === 'ranges'
                      const bg = isRangeView || spot.actions.length === 0
                        ? `linear-gradient(90deg, var(--clr-hero) ${(reach * 100).toFixed(1)}%, var(--palette-paper-elevation4) ${(reach * 100).toFixed(1)}%)`
                        : reach <= 0.005
                          ? 'var(--palette-paper-elevation3)'
                          : highlightActionCode
                            ? `linear-gradient(90deg, ${colorByCode[highlightActionCode] ?? 'var(--clr-R1)'} ${((probs[highlightActionCode] ?? 0) * 100).toFixed(1)}%, var(--palette-paper-elevation4) ${((probs[highlightActionCode] ?? 0) * 100).toFixed(1)}%)`
                            : cachedGradients[hand] ?? buildMatrixGradient(probs, spot.actions)

                      const subMetric = isRangeView || spot.actions.length === 0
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
                          data-hand={hand}
                          class="rw-matrix-cell"
                          aria-pressed={chosenHand === hand}
                          style={{
                            background: bg,
                            opacity: matches ? (reach <= 0.005 && !isRangeView ? 0.4 : 1) : 0.22,
                          }}
                        >
                          <span>{locked ? `${hand} 🔒` : hand}</span>
                          <small class="tabular-nums">{subMetric}</small>
                        </button>
                      )
                    })}
                  </div>

                  {/* Live Hover / Selected Hand Tooltip Bar (isolated TypedEventTarget subscriber) */}
                  <MatrixTooltipBar
                    store={hoverStore}
                    spot={spot}
                    chosenHand={chosenHand}
                    colorByCode={colorByCode}
                    closed={currentStreetStatus.closed}
                    nextStreet={
                      currentStreetStatus.needsNextStreetCard ? currentStreetStatus.nextStreet : undefined
                    }
                  />
                </div>
              )}
            </div>

            {/* Right Inspector Panel */}
            <aside class="flex flex-col gap-2.5 min-w-0">
              {/* Top Inspector: Live Poker Table */}
              <div class="rw-surface p-3 flex flex-col gap-2.5" data-tst="study-poker-table-panel">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[12px] font-semibold text-text-primary">牌桌</span>
                  <span class="text-[12px] text-text-secondary">
                    {spot.actorPos} vs{' '}
                    {handProg.street !== 'preflop' && handProg.currentActivePositions.length >= 3
                      ? handProg.currentActivePositions.filter((p) => p !== spot.actorPos).join('/')
                      : spot.villainPos}{' '}
                    · {spot.potType}
                  </span>
                </div>

                <StudyPokerTable
                  potBb={spot.potBb}
                  boardCards={boardCardsList}
                  seats={tableSeats}
                  transitionKey={`${spot.street}:${spot.preflopActions}:${spot.flopActions}:${spot.turnActions}:${spot.riverActions}:${spot.historySpot}`}
                />
              </div>

              {/* Unified Bottom Inspector: Two-Column Layout (Left: Hands + Filters + Overview, Right: Summary + Blockers) */}
              <div class="rw-surface rw-inspector-box p-3 flex-1 min-w-0" data-tst="study-right-inspector">
                <div class="rw-inspector-grid">
                  {/* Left Column: Hands (Exact Combos) + Filters + Overview */}
                  <div class="rw-inspector-col">
                    {/* Section 1: Hands (Exact Combos) */}
                    <div class="flex flex-col gap-1.5 text-[12px] tabular-nums" data-tst="study-section-hands">
                      <div class="flex items-center justify-between gap-2 text-[11px]">
                        <div class="flex items-center gap-1.5 min-w-0">
                          <span class="font-semibold text-text-primary shrink-0">手牌</span>
                          <span class="text-text-secondary truncate">
                            {showOnlyChosenCombos ? `${chosenHand} 精确组合` : '全范围前 30'}
                          </span>
                        </div>
                        <div class="flex items-center gap-2 shrink-0">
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

                      <div class="flex flex-col gap-1.5 max-h-[240px] overflow-y-auto">
                        {(() => {
                          const hasComboFilters = filterMadeCat !== 'all' || filterDrawCat !== 'all' || filterSuit !== 'all'
                          const displayedCombos =
                            filteredCombos.length > 0
                              ? filteredCombos.slice(0, 24)
                              : hasComboFilters
                                ? []
                                : spot.combos.slice(0, 12)
                          if (displayedCombos.length === 0) {
                            return (
                              <div class="rw-surface-2 px-3 py-4 text-center text-[11px] text-text-secondary">
                                没有符合筛选条件的组合
                              </div>
                            )
                          }
                          return displayedCombos.map((row) => (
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
                          ))
                        })()}
                      </div>
                    </div>

                    {/* Section 3: Filters */}
                    <div class="flex flex-col gap-2 text-[12px] pt-3 border-t border-white/10" data-tst="study-section-filters">
                      <div class="text-[11px] font-semibold text-text-primary">筛选器</div>
                      <div>
                        <div class="text-[11px] text-text-secondary mb-1">成牌类别筛选</div>
                        <div class="flex flex-wrap gap-1">
                          <button
                            type="button"
                            class="rw-filter-pill h-6 px-2 text-[11px]"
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
                              class="rw-filter-pill h-6 px-2 text-[11px]"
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
                                class="rw-filter-pill h-6 px-2 text-[11px]"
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

                    {/* Overview: Action Frequency Cards */}
                    <div class="flex flex-col gap-2 text-[12px] pt-3 border-t border-white/10" data-tst="study-section-overview">
                      <div class="text-[11px] font-semibold text-text-primary">总览</div>
                      <div class="grid grid-cols-2 gap-1.5">
                        {currentStreetStatus.closed ? (
                          <div class="rw-surface-2 p-2.5 col-span-2 text-center text-[11px] text-primary-main font-semibold">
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
                            <div key={a.code} class="rw-surface-2 p-2 text-center">
                              <div class="text-[10px] text-text-secondary truncate">{a.label}</div>
                              <strong class="text-[14px] tabular-nums" style={{ color: colorByCode[a.code] }}>
                                {(a.totalFreq * 100).toFixed(1)}%
                              </strong>
                              <div class="text-[10px] text-text-secondary tabular-nums">{a.combosCount} 组合</div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Summary + Blockers */}
                  <div class="rw-inspector-col">
                    {/* Section 2: Summary */}
                    <div class="flex flex-col gap-2 text-[12px] tabular-nums" data-tst="study-section-summary">
                      <div class="text-[11px] font-semibold text-text-primary">总结</div>
                      <div class="grid grid-cols-3 gap-1.5">
                        <div class="rw-surface-2 p-2 text-center">
                          <div class="text-[10px] text-text-secondary">平均 EV</div>
                          <strong class="text-[13px] text-primary-main">{spot.avgEv.toFixed(2)} bb</strong>
                        </div>
                        <div class="rw-surface-2 p-2 text-center">
                          <div class="text-[10px] text-text-secondary">平均 Equity</div>
                          <strong class="text-[13px] text-text-primary">{(spot.avgEq * 100).toFixed(1)}%</strong>
                        </div>
                        <div class="rw-surface-2 p-2 text-center">
                          <div class="text-[10px] text-text-secondary">平均 EQR</div>
                          <strong class="text-[13px] text-text-primary">{(spot.avgEqr * 100).toFixed(0)}%</strong>
                        </div>
                      </div>
                      <div class="rw-surface-2 p-2.5 flex flex-col gap-1 text-[11px]">
                        <div class="flex justify-between gap-2">
                          <span class="text-text-secondary">Hero 组合 ({spot.actorPos})</span>
                          <strong>{spot.heroRangeCount}</strong>
                        </div>
                        <div class="flex justify-between gap-2">
                          <span class="text-text-secondary">Villain 组合 ({spot.villainPos})</span>
                          <strong>{spot.villainRangeCount}</strong>
                        </div>
                        <div class="flex justify-between gap-2">
                          <span class="text-text-secondary">当前 ({chosenHand})</span>
                          <span class="text-primary-main">
                            EV {chosenCell?.ev.toFixed(2) ?? '0.00'} · EQ {((chosenCell?.eq ?? 0.5) * 100).toFixed(1)}%
                          </span>
                        </div>
                      </div>
                      <div class="flex gap-1.5">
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

                    {/* Section 4: Blockers */}
                    <div class="flex flex-col gap-1.5 text-[12px] tabular-nums pt-3 border-t border-white/10" data-tst="study-section-blockers">
                      <div class="flex items-center justify-between text-[11px]">
                        <span class="font-semibold text-text-primary">阻断牌 · Blockers</span>
                        <span class="rw-badge-new">已解锁</span>
                      </div>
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
              </div>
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
                  <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => closeTopLayerDialog(gmfDialog))}>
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
                        closeTopLayerDialog(gmfDialog)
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
            ) : null}
          </dialog>

          {/* ==================== VISUAL BOARD PICKER MODAL ==================== */}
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
            ) : null}
          </dialog>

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
                  导出精确范围 ({exportCount} Combos)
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

          {/* ==================== NODELOCKING MODAL ==================== */}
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
                <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', () => closeTopLayerDialog(nodelockDialog))}>
                  取消
                </button>
                <button type="button" class="rw-btn rw-btn-md rw-btn-primary" mix={on('click', () => void applyNodelock())}>
                  锁定并 CFR 重算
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
