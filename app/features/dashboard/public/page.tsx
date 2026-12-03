/**
 * Remix 3 client entry for the RiverBench Dashboard (/) view.
 * Hydrates live Practice & Analyze telemetry, persists customizable
 * shortcut visibility + drag/button ordering via PATCH /accounts/settings/.
 */
import { clientEntry, on } from 'remix/component'
import type { Handle } from 'remix/component'

import { DEFAULT_DASHBOARD_TILES } from '../../../data/public/settings-defaults.ts'
import { routes } from '../../../routes.ts'
import { closeTopLayerDialog } from '../../../ui/public/dialog-utils.ts'
import { t, type LocaleCode, type TranslationKey } from '../../../ui/public/i18n/i18n.ts'
import { watchLocale } from '../../../ui/public/i18n/locale-scope.tsx'
import { dashboardCopy, type DashboardNote } from './copy.ts'
import { type IconName } from '../../../ui/public/icons.tsx'
import { routeHref, type WorkbenchPage } from '../../../ui/public/navigation/routes.ts'
import {
  DashboardShortcuts,
  DashboardProgress,
  DashboardUpdates,
  DashboardResources,
} from './panels.tsx'
import { DashboardShortcutDialog } from './shortcut-dialog.tsx'

export interface ShortcutTile {
  id: string
  title: string
  subTitle: string
  icon: IconName
  page: WorkbenchPage
  sub?: string
  badge?: string
}

type ShortcutTileSource = ShortcutTile & { en: Pick<ShortcutTile, 'title' | 'subTitle'> }

export const ALL_SHORTCUT_TILES: ReadonlyArray<ShortcutTileSource> = [
  // Default selected tiles
  { id: 'StudySolutions_lib', title: '策略矩阵', subTitle: '研究任意牌面的对抗', en: { title: 'Strategy Matrix', subTitle: 'Study strategy for any board and decision' }, icon: 'study', page: 'study', sub: 'strategy' },
  { id: 'PracticeTrainer', title: '练习模式', subTitle: '对抗GTO对手与管理预设', en: { title: 'Trainer', subTitle: 'Play against GTO opponents and manage your drills' }, icon: 'trainer', page: 'practice', sub: 'trainer' },
  { id: 'AnalyzeFilesV4', title: '上传牌谱', subTitle: '导入并分析你的牌谱', en: { title: 'Import Hand Histories', subTitle: 'Import and analyze your hands' }, icon: 'uploads', page: 'analyze', sub: 'uploads' },
  { id: 'StudyCustomSolutions', title: '自定义解算', subTitle: '浏览器 CFR+ 解算任意场景', en: { title: 'Custom Solver', subTitle: 'Solve custom spots with browser CFR+' }, icon: 'custom', page: 'study', sub: 'custom' },
  { id: 'PracticeRangeBuilder', title: '范围构建', subTitle: '练习 169 格起手牌范围', en: { title: 'Range Builder', subTitle: 'Practice with all 169 starting hand classes' }, icon: 'range', page: 'practice', sub: 'range' },
  { id: 'AnalyzeHandsV4', title: '手牌复盘', subTitle: '学习分析完的手牌', en: { title: 'Review Hands', subTitle: 'Review analyzed hands' }, icon: 'hands', page: 'analyze', sub: 'hands' },
  { id: 'StudyReports', title: '聚合报告', subTitle: '研究已解算翻牌面聚合频率', en: { title: 'Aggregated Reports', subTitle: 'Compare strategy frequencies across flops' }, icon: 'reports', page: 'study', sub: 'reports' },
  { id: 'external_HelpCenter', title: '使用指南', subTitle: 'RiverBench 实战教程', en: { title: 'Guides', subTitle: 'Learn to use RiverBench' }, icon: 'help', page: 'study', sub: 'guide' },
  // 5 Extra Optional Tiles (dashboard-settings-available:*)
  { id: 'PracticeHands', title: '对局记录', subTitle: '按位置与失误级别复盘手牌和决策', en: { title: 'Practice Hands', subTitle: 'Review hands and decisions by position and grade' }, icon: 'hands', page: 'practice', sub: 'hands' },
  { id: 'PracticeSessions', title: '对局集', subTitle: '回顾每次训练对局集与 EV 损失', en: { title: 'Practice Sessions', subTitle: 'Review each training session and its EV loss' }, icon: 'sessions', page: 'practice', sub: 'sessions' },
  { id: 'PracticeStats', title: '练习统计', subTitle: '追踪长期 GTO 分数与底池分布', en: { title: 'Practice Statistics', subTitle: 'Track GTO scores and results by pot type' }, icon: 'stats', page: 'practice', sub: 'stats' },
  { id: 'GtoReports', title: '分析报告', subTitle: '结果曲线、统计数据与 GTO 偏差', en: { title: 'Analysis Reports', subTitle: 'Review results, statistics, and GTO differences' }, icon: 'gtoReports', page: 'analyze', sub: 'reports' },
  { id: 'UserAppearance', title: '外观主题', subTitle: '自定义矩阵配色与扑克牌面', en: { title: 'Appearance', subTitle: 'Customize strategy colors and card designs' }, icon: 'appearance', page: 'user', sub: 'appearance' },
]

const TILE_BY_ID = new Map(ALL_SHORTCUT_TILES.map((t) => [t.id, t]))
const DASHBOARD_TILES_STORAGE_KEY = 'rwb:dashboard-tiles'

export interface FeedArticle {
  title: string
  excerpt: string
  kind: '指南' | '公告' | '文章'
  date: string
  img: string
  href: string
}

const FEED_ARTICLES: Array<FeedArticle & { en: Pick<FeedArticle, 'title' | 'excerpt' | 'date'> }> = [
  {
    title: '原生 river-gto C++ 预计算均衡库已接入',
    excerpt: '本地 SQLite 解算库支持 19 个 NLH / MTT / Spin & Go / HU / PLO4 & PLO5 场景，经过 SHA-256 校验与 Zstd 压缩打包。',
    en: { title: 'Precomputed strategies from the native C++ solver', excerpt: 'The local SQLite library covers 19 NLH, MTT, Spin & Go, HU, PLO4, and PLO5 formats. It uses SHA-256 verification and Zstd compression.', date: 'Local release' },
    kind: '公告',
    date: '本地版本更新',
    img: '/svg/icon-study.svg',
    href: routeHref('study', 'strategy'),
  },
  {
    title: '浏览器双人博弈树 CFR+ 与节点锁定',
    excerpt: '自定义求解与未命中预计算节点的开放局面均在浏览器后台线程 中运行真实双人扩展式 CFR+，并汇报实测 最佳回应可剥削度。',
    en: { title: 'Heads-up CFR+ and node locking in the browser', excerpt: 'The browser worker runs heads-up extensive-form CFR+ for custom and uncached spots and reports measured best-response exploitability.', date: 'Solver architecture' },
    kind: '文章',
    date: '求解器架构',
    img: '/svg/icon-study.svg',
    href: routeHref('study', 'custom'),
  },
  {
    title: 'PLO4 与 PLO5 奥马哈双花色与阻断牌特征分析',
    excerpt: '基于真实 C++ 底池限注 博弈树解算结果，按 AAKK、AAxx、连张 与花色结构展示加注、跟注及牌面阻断牌效应。',
    en: { title: 'Double-suited hands and blockers in PLO4 and PLO5', excerpt: 'Explore bets, calls, and blockers for AAKK, AAxx, connected hands, and different suit patterns using a native C++ pot-limit game tree.', date: 'Omaha' },
    kind: '指南',
    date: '奥马哈模块',
    img: '/svg/icon-study.svg',
    href: routeHref('study', 'plo'),
  },
  {
    title: '奥马哈翻后底池限注加注尺度与坚果听牌权益实现',
    excerpt: '对比 PLO4 与 PLO5 在连接牌面与同花听牌面上的 满池进攻频率、过牌保护以及关键阻断牌偏移。',
    en: { title: 'Pot-limit raise sizes and nut-draw equity', excerpt: 'Compare pot-sized betting, checking protection, and blocker effects on connected boards and flush-draw textures in PLO4 and PLO5.', date: 'Advanced Omaha' },
    kind: '文章',
    date: '奥马哈进阶',
    img: '/svg/icon-study.svg',
    href: routeHref('study', 'plo'),
  },
  {
    title: '翻牌面聚合报告：对比不同牌面结构的权益与下注频率',
    excerpt: '按同花听牌、公对与连接性筛选已解算翻牌面，对比双方范围权益（EQ）、期望收益（EV）与持续下注分布。',
    en: { title: 'Compare equity and bet frequencies across flops', excerpt: 'Filter solved flops by flush texture, pairing, and connectivity to compare range equity, EV, and continuation-bet frequency.', date: 'Study workspace' },
    kind: '指南',
    date: '学习工作台',
    img: '/svg/icon-study.svg',
    href: routeHref('study', 'reports'),
  },
  {
    title: '抓位盲注、前注与多盲注深筹码翻前对抗研究',
    excerpt: '在策略浏览器中切换 6 人桌抓位盲注加前注与 9 人桌前注 预计算场景，观察死钱增加后的开池与 3-Bet 防守阈值变化。',
    en: { title: 'Deep-stack preflop play with straddles and antes', excerpt: 'Compare six-handed straddle and ante games with nine-handed ante games to see how extra dead money affects opening and 3-bet defense.', date: 'Deep-stack play' },
    kind: '文章',
    date: '深筹码场景',
    img: '/svg/icon-study.svg',
    href: routeHref('study', 'strategy'),
  },
  {
    title: '短码锦标赛与 Spin & Go 偷盲及再加注全下边界',
    excerpt: '结合 20bb Spin & Go、25bb/40bb MTT 与 20bb HU SnG 预计算树，定位高前注与浅筹码下的高频加注与全下区间。',
    en: { title: 'Steals and all-in reraises with short stacks', excerpt: 'Use precomputed 20 BB Spin & Go, 25 and 40 BB MTT, and 20 BB heads-up sit-and-go trees to study raises and shoves with shallow stacks and antes.', date: 'Tournament strategy' },
    kind: '文章',
    date: '锦标赛策略',
    img: '/svg/icon-study.svg',
    href: routeHref('study', 'strategy'),
  },
  {
    title: '实战训练器：按均衡策略采样对手行动与混合频率精确评分',
    excerpt: 'GTO 训练器根据对手手牌组合的真实均衡概率采样过牌、下注与加注响应，并在侧栏统一管理练习预设与分底池统计。',
    en: { title: 'Training with solver-based opponents and mixed strategies', excerpt: 'The GTO trainer samples opponent actions from the strategy and provides practice drills and statistics by pot type.', date: 'Trainer' },
    kind: '指南',
    date: '训练模块',
    img: '/svg/icon-study.svg',
    href: routeHref('practice', 'trainer'),
  },
  {
    title: '从对局集、手牌到逐步决策',
    excerpt: '每次训练自动归档为对局集，支持按底池类型与评分等级下钻复盘单手牌及每步决策。',
    en: { title: 'Review sessions, hands, and decisions', excerpt: 'Practice is saved in sessions. Filter hands by pot type and decision grade, then review each decision.', date: 'Training history' },
    kind: '指南',
    date: '训练追踪',
    img: '/svg/icon-study.svg',
    href: routeHref('practice', 'sessions'),
  },
  {
    title: '牌谱复盘与预计算 GTO 基准报告',
    excerpt: '支持导入 PokerStars / GGPoker / WPT 手牌历史，在不窥探摊牌底牌的前提下通过浏览器 CFR+ 评估翻后决策并与均衡基准对照。',
    en: { title: 'Hand history review with precomputed GTO benchmarks', excerpt: 'Import hands from PokerStars, GGPoker, or WPT. Compare postflop decisions with a GTO reference that does not use hidden showdown cards.', date: 'Hand analysis' },
    kind: '公告',
    date: '复盘分析',
    img: '/svg/icon-study.svg',
    href: routeHref('analyze', 'reports'),
  },
  {
    title: '手牌实录逐街回放与 全下 EV 净胜曲线对账',
    excerpt: '逐街回放历史牌谱底池演进，自动核算翻前/翻牌/转牌全下权益调整后的真实 全下 EV 与摊牌/非摊牌盈亏。',
    en: { title: 'Replay a hand and reconcile all-in EV with net winnings', excerpt: 'See the pot develop street by street and compare all-in adjusted EV with showdown and non-showdown winnings.', date: 'Hand replay' },
    kind: '指南',
    date: '牌谱复盘',
    img: '/svg/icon-study.svg',
    href: routeHref('analyze', 'hands'),
  },
]

export interface PracticeTelemetry {
  hydrated: boolean
  handsCount: number
  movesCount: number
  mistakesCount: number
  gtoScoreAvg: number
  gradingCounts: { best: number; correct: number; inaccuracy: number; mistake: number; blunder: number }
}

export interface AnalyzeTelemetry {
  hydrated: boolean
  handsCount: number
  gtoScorePct: number
  evLossBb: number
  avgEvLossPer100HandsBb: number
  freqDiffPct: number
  gradeBars: { best: number; correct: number; inaccuracy: number; mistake: number; blunder: number }
}

function normalizeSelectedTileIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [...DEFAULT_DASHBOARD_TILES]
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    if (typeof item === 'string' && TILE_BY_ID.has(item) && !seen.has(item)) {
      seen.add(item)
      out.push(item)
    }
  }
  return out.length > 0 ? out : [...DEFAULT_DASHBOARD_TILES]
}

export const DashboardView = clientEntry(
  import.meta.url,
  function DashboardView(handle: Handle<{ initialLocale?: LocaleCode }>) {
    let feedFilter: '所有' | '指南' | '公告' | '文章' = '所有'
    let feedPage = 1
    const locale = watchLocale(handle, handle.props.initialLocale)

    let selectedIds: string[] = [...DEFAULT_DASHBOARD_TILES]
    let draftSelectedIds: string[] = [...DEFAULT_DASHBOARD_TILES]
    let draggingId: string | null = null
    let savingTiles = false

    let editDialog: HTMLDialogElement | undefined
    let note: DashboardNote | '' = ''

    // Initialize empty baseline (0); live SQLite totals always overwrite cleanly on mount (even when 0)
    let practiceStats: PracticeTelemetry = {
      hydrated: false,
      handsCount: 0,
      movesCount: 0,
      mistakesCount: 0,
      gtoScoreAvg: 0,
      gradingCounts: { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
    }

    let analyzeStats: AnalyzeTelemetry = {
      hydrated: false,
      handsCount: 0,
      gtoScorePct: 0,
      evLossBb: 0,
      avgEvLossPer100HandsBb: 0,
      freqDiffPct: 0,
      gradeBars: { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
    }

    async function fetchTelemetry(signal?: AbortSignal) {
      try {
        const [pRes, aRes, sRes] = await Promise.all([
          fetch(routes.workbenchApi.practiceHandsTotals.href(), { signal }).catch(() => null),
          fetch(routes.workbenchApi.hhHandStatistics.href(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
            signal,
          }).catch(() => null),
          fetch(routes.workbenchApi.availableShortcuts.href(), { signal }).catch(() => null),
        ])
        if (signal?.aborted) return

        if (pRes?.ok) {
          const p = (await pRes.json()) as {
            handsCount?: number
            movesCount?: number
            mistakesCount?: number
            gtoScoreAvg?: number
            gradingCounts?: { best: number; correct: number; inaccuracy: number; mistake: number; blunder: number }
          }
          if (typeof p.handsCount === 'number') {
            practiceStats = {
              hydrated: true,
              handsCount: p.handsCount,
              movesCount: p.movesCount ?? p.handsCount,
              mistakesCount: p.mistakesCount ?? 0,
              gtoScoreAvg: p.gtoScoreAvg ?? 0,
              gradingCounts: p.gradingCounts ?? { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
            }
          }
        }

        if (aRes?.ok) {
          const a = (await aRes.json()) as {
            handsCount?: number
            gtoScorePct?: number
            avgEvLossPer100HandsBb?: number
            evLossPer100MistakesBb?: number
            freqDiffPct?: number
            byStreet?: Array<{
              totalMoves: number
              bestPct: number
              correctPct: number
              inaccuracyPct: number
              mistakePct: number
              blunderPct: number
            }>
          }
          if (typeof a.handsCount === 'number') {
            const totalMoves = (a.byStreet ?? []).reduce((s, r) => s + r.totalMoves, 0)
            const avgBar = (field: 'bestPct' | 'correctPct' | 'inaccuracyPct' | 'mistakePct' | 'blunderPct') =>
              totalMoves > 0
                ? Math.round((a.byStreet ?? []).reduce((s, r) => s + r[field] * r.totalMoves, 0) / totalMoves)
                : 0
            analyzeStats = {
              hydrated: true,
              handsCount: a.handsCount,
              gtoScorePct: a.gtoScorePct ?? 0,
              evLossBb: Number((((a.avgEvLossPer100HandsBb ?? 0) * a.handsCount) / 100).toFixed(2)),
              avgEvLossPer100HandsBb: a.avgEvLossPer100HandsBb ?? 0,
              freqDiffPct: a.freqDiffPct ?? 0,
              gradeBars: {
                best: avgBar('bestPct'),
                correct: avgBar('correctPct'),
                inaccuracy: avgBar('inaccuracyPct'),
                mistake: avgBar('mistakePct'),
                blunder: avgBar('blunderPct'),
              },
            }
          }
        }

        if (sRes?.ok) {
          const s = (await sRes.json()) as { selected?: unknown }
          if (Array.isArray(s.selected)) {
            selectedIds = normalizeSelectedTileIds(s.selected)
            draftSelectedIds = [...selectedIds]
          }
        }

        void handle.update()
      } catch {
        // ignore network errors in offline mode
      }
    }

    handle.queueTask(() => {
      if (handle.signal.aborted) return
      try {
        const local = window.localStorage.getItem(DASHBOARD_TILES_STORAGE_KEY)
        if (local) {
          selectedIds = normalizeSelectedTileIds(JSON.parse(local))
          draftSelectedIds = [...selectedIds]
        }
      } catch {
        // ignore
      }

      window.addEventListener(
        'rwb:hh-uploaded',
        () => {
          void fetchTelemetry(handle.signal)
        },
        { signal: handle.signal },
      )

      window.addEventListener(
        'rwb:practice-updated',
        () => {
          void fetchTelemetry(handle.signal)
        },
        { signal: handle.signal },
      )

      void fetchTelemetry(handle.signal)
    })

    function openEditModal() {
      draftSelectedIds = [...selectedIds]
      note = ''
      editDialog?.showModal()
      void handle.update()
    }

    function moveDraftTile(id: string, delta: -1 | 1) {
      const idx = draftSelectedIds.indexOf(id)
      if (idx < 0) return
      const nextIdx = idx + delta
      if (nextIdx < 0 || nextIdx >= draftSelectedIds.length) return
      const copy = [...draftSelectedIds]
      ;[copy[idx], copy[nextIdx]] = [copy[nextIdx]!, copy[idx]!]
      draftSelectedIds = copy
      note = 'reorder'
      void handle.update()
    }

    function reorderDraftDrop(targetId: string) {
      if (!draggingId || draggingId === targetId) return
      const fromIdx = draftSelectedIds.indexOf(draggingId)
      const toIdx = draftSelectedIds.indexOf(targetId)
      if (fromIdx < 0 || toIdx < 0) return
      const copy = [...draftSelectedIds]
      const [moved] = copy.splice(fromIdx, 1)
      copy.splice(toIdx, 0, moved!)
      draftSelectedIds = copy
      draggingId = null
      note = 'reorder'
      void handle.update()
    }

    function removeDraftTile(id: string) {
      if (draftSelectedIds.length <= 1) {
        note = 'minimum'
        void handle.update()
        return
      }
      draftSelectedIds = draftSelectedIds.filter((x) => x !== id)
      note = 'removed'
      void handle.update()
    }

    function addDraftTile(id: string) {
      if (draftSelectedIds.includes(id)) return
      draftSelectedIds = [...draftSelectedIds, id]
      note = 'added'
      void handle.update()
    }

    async function confirmShortcuts() {
      savingTiles = true
      selectedIds = [...draftSelectedIds]
      try {
        window.localStorage.setItem(DASHBOARD_TILES_STORAGE_KEY, JSON.stringify(selectedIds))
      } catch {
        // ignore
      }
      try {
        const res = await fetch(routes.workbenchApi.accountsSettingsPatch.href(), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dashboardTiles: selectedIds }),
        })
        note = res.ok ? 'saved' : 'local'
      } catch {
        note = 'local'
      } finally {
        savingTiles = false
        closeTopLayerDialog(editDialog)
        void handle.update()
      }
    }

    const filteredFeed = () => {
      const items = feedFilter === '所有' ? FEED_ARTICLES : FEED_ARTICLES.filter((a) => a.kind === feedFilter)
      const perPage = 6
      const totalPages = Math.max(1, Math.ceil(items.length / perPage))
      const page = Math.min(feedPage, totalPages)
      return { slice: items.slice((page - 1) * perPage, page * perPage), totalPages, page }
    }

    return () => {
      const { slice, totalPages, page } = filteredFeed()
      const language = locale()
      const copy = dashboardCopy(language)
      const tr = (key: TranslationKey) => t(key, language)
      const localizeTile = (tile: ShortcutTileSource): ShortcutTile =>
        language === 'zh' ? tile : { ...tile, ...tile.en }

      const selectedTiles = selectedIds.map((id) => TILE_BY_ID.get(id)).filter((tile): tile is ShortcutTileSource => Boolean(tile)).map(localizeTile)
      const draftSelectedTiles = draftSelectedIds
        .map((id) => TILE_BY_ID.get(id))
        .filter((tile): tile is ShortcutTileSource => Boolean(tile)).map(localizeTile)
      const availableTiles = ALL_SHORTCUT_TILES.filter((tile) => !draftSelectedIds.includes(tile.id)).map(localizeTile)

      const pTotalMoves =
        practiceStats.gradingCounts.best +
        practiceStats.gradingCounts.correct +
        practiceStats.gradingCounts.inaccuracy +
        practiceStats.gradingCounts.mistake +
        practiceStats.gradingCounts.blunder
      const pPct = (v: number) => `${pTotalMoves > 0 ? Math.max(0, Math.round((v / pTotalMoves) * 100)) : 0}%`
      const aTotalBars =
        analyzeStats.gradeBars.best +
        analyzeStats.gradeBars.correct +
        analyzeStats.gradeBars.inaccuracy +
        analyzeStats.gradeBars.mistake +
        analyzeStats.gradeBars.blunder

      const onFeedFilterClick = (tab: '所有' | '指南' | '公告' | '文章') => {
        feedFilter = tab
        feedPage = 1
        void handle.update()
      }
      const onFeedPageClick = (p: number) => {
        feedPage = p
        void handle.update()
      }
      const onDraftSelectedIdsClick = () => {
        draftSelectedIds = [...DEFAULT_DASHBOARD_TILES]
        note = 'reset'
        void handle.update()
      }

      return (
        <section
          id="dashboard"
          data-view="dashboard"
          class="rw-dashboard mx-auto flex w-full max-w-[1280px] flex-col gap-4 px-5 pt-4 pb-10"
          aria-label={tr('dash.title')}
        >

          {/* Main 2-Column Dashboard Body */}
          <div class="rw-dash-grid">
            {/* Left/Center Main Content */}
            <div class="rw-dash-main">
              {/* Shortcuts Section */}
              <DashboardShortcuts tr={tr} copy={copy} openEditModal={openEditModal} selectedTiles={selectedTiles} />

              {/* Practice & Analyze Overview Telemetry Cards */}
              <DashboardProgress
                tr={tr}
                copy={copy}
                practiceStats={practiceStats}
                pTotalMoves={pTotalMoves}
                pPct={pPct}
                analyzeStats={analyzeStats}
                aTotalBars={aTotalBars}
              />

              {/* Local Documentation & Feature Feed */}
              <DashboardUpdates
                feedFilter={feedFilter}
                totalPages={totalPages}
                page={page}
                slice={language === 'zh' ? slice : slice.map((item) => ({ ...item, ...item.en }))}
                copy={copy}
                onFeedFilterClick={onFeedFilterClick}
                onFeedPageClick={onFeedPageClick}
              />
            </div>

            {/* Right Sidebar Cards */}
            <DashboardResources copy={copy} />
          </div>

          <DashboardShortcutDialog
            tr={tr}
            copy={copy}
            draftSelectedTiles={draftSelectedTiles}
            reorderDraftDrop={reorderDraftDrop}
            moveDraftTile={moveDraftTile}
            removeDraftTile={removeDraftTile}
            availableTiles={availableTiles}
            addDraftTile={addDraftTile}
            note={note ? copy.notes[note] : ''}
            savingTiles={savingTiles}
            confirmShortcuts={confirmShortcuts}
            setEditDialogRef={(el) => {
              editDialog = el
            }}
            onDraggingIdClose={() => {
              draggingId = null
            }}
            onDraggingIdDragstart={(tile) => {
              draggingId = tile.id
            }}
            onDraftSelectedIdsClick={onDraftSelectedIdsClick}
          />
        </section>
      )
    }
  },
)
