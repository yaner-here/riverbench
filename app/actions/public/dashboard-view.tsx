/**
 * Remix 3 client entry for the RiverBench Dashboard (/) view.
 * Hydrates live Practice & Analyze telemetry, persists customizable 20-tile
 * shortcut visibility + drag/button ordering via PUT /account/settings/.
 */
import { clientEntry, on } from 'remix/component'
import type { Handle } from 'remix/component'

import { routes } from '../../routes.ts'
import { closeTopLayerDialog } from '../../ui/public/dialog-utils.ts'
import { LANG_CHANGE_EVENT, getLocale, t, type LocaleCode, type TranslationKey } from '../../ui/public/i18n.ts'
import { type IconName } from '../../ui/public/icons.tsx'
import { routeHref, type WorkbenchPage } from '../../ui/public/navigation.tsx'
import {
  DashboardShortcuts,
  DashboardProgress,
  DashboardUpdates,
  DashboardResources,
} from './dashboard-panels.tsx'
import { DashboardShortcutDialog } from './dashboard-shortcut-dialog.tsx'

export interface ShortcutTile {
  id: string
  title: string
  subTitle: string
  icon: IconName
  page: WorkbenchPage
  sub?: string
  badge?: string
}

export const ALL_SHORTCUT_TILES: ReadonlyArray<ShortcutTile> = [
  // 9 Default Selected Tiles (strictly 1-to-1 unique route targets)
  { id: 'StudySolutions_lib', title: '策略矩阵', subTitle: '研究任意牌面的对抗', icon: 'study', page: 'study', sub: 'study' },
  { id: 'PracticeTrainer', title: '练习模式', subTitle: '对抗GTO对手与管理预设', icon: 'trainer', page: 'practice', sub: 'trainer' },
  { id: 'AnalyzeFilesV4', title: '上传牌谱', subTitle: '导入并分析你的牌谱', icon: 'uploads', page: 'analyze', sub: 'uploads' },
  { id: 'StudyCustomSolutions', title: '自定义解算', subTitle: '浏览器 CFR+ 解算任意场景', icon: 'custom', page: 'study', sub: 'custom' },
  { id: 'PracticeRangeBuilder', title: '范围构建', subTitle: '练习 169 格起手牌范围', icon: 'range', page: 'practice', sub: 'range' },
  { id: 'AnalyzeHandsV4', title: '手牌复盘', subTitle: '学习分析完的手牌', icon: 'hands', page: 'analyze', sub: 'hands' },
  { id: 'StudyReports', title: '聚合报告', subTitle: '研究已解算翻牌面聚合频率', icon: 'reports', page: 'study', sub: 'reports' },
  { id: 'external_HelpCenter', title: '使用指南', subTitle: 'RiverBench 实战教程', icon: 'help', page: 'study', sub: 'guide' },
  { id: 'external_Deals', title: '工具箱', subTitle: 'Equity & ICM 计算工具', icon: 'deals', page: 'tools', badge: '新的' },
  // 5 Extra Optional Tiles (dashboard-settings-available:*)
  { id: 'PracticeHands', title: '对局记录', subTitle: '按位置与失误级别复盘单局与 Turn', icon: 'hands', page: 'practice', sub: 'hands' },
  { id: 'PracticeSessions', title: '对局集', subTitle: '回顾每次训练对局集与 EV 损失', icon: 'sessions', page: 'practice', sub: 'sessions' },
  { id: 'PracticeStats', title: '练习统计', subTitle: '追踪长期 GTO 分数与底池分布', icon: 'stats', page: 'practice', sub: 'stats' },
  { id: 'GtoReports', title: '分析报告', subTitle: '结果曲线、统计数据与 GTO 偏差', icon: 'gtoReports', page: 'analyze', sub: 'reports' },
  { id: 'UserAppearance', title: '外观主题', subTitle: '自定义矩阵配色与扑克牌面', icon: 'appearance', page: 'user', sub: 'appearance' },
]

export const DEFAULT_SELECTED_TILE_IDS: ReadonlyArray<string> = [
  'StudySolutions_lib',
  'PracticeTrainer',
  'AnalyzeFilesV4',
  'StudyCustomSolutions',
  'PracticeRangeBuilder',
  'AnalyzeHandsV4',
  'StudyReports',
  'external_HelpCenter',
  'external_Deals',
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

const FEED_ARTICLES: FeedArticle[] = [
  {
    title: '原生 river-gto C++ 预计算均衡库已接入',
    excerpt: '本地 SQLite 解算库支持 19 个 NLH / MTT / Spin & Go / HU / PLO4 & PLO5 场景，经过 SHA-256 校验与 Zstd 压缩打包。',
    kind: '公告',
    date: '本地版本更新',
    img: '/svg/icon-study.svg',
    href: routeHref('study', 'study'),
  },
  {
    title: '浏览器双人博弈树 CFR+ 与节点锁定（Nodelocking）',
    excerpt: '自定义求解与未命中预计算节点的开放局面均在浏览器 Web Worker 中运行真实双人扩展式 CFR+，并汇报实测 Best-Response 可剥削度。',
    kind: '文章',
    date: '求解器架构',
    img: '/svg/icon-study.svg',
    href: routeHref('study', 'custom'),
  },
  {
    title: 'PLO4 与 PLO5 奥马哈双花色与阻断牌特征分析',
    excerpt: '基于真实 C++ Pot-Limit 博弈树解算结果，按 AAKK、AAxx、Rundowns 与花色结构展示加注、跟注及牌面阻断牌效应。',
    kind: '指南',
    date: '奥马哈模块',
    img: '/svg/icon-study.svg',
    href: routeHref('study', 'plo'),
  },
  {
    title: '奥马哈翻后底池限注加注尺度与坚果听牌权益实现',
    excerpt: '对比 PLO4 与 PLO5 在连接牌面与同花听牌面上的 Pot 尺度进攻频率、过牌保护以及关键阻断牌偏移。',
    kind: '文章',
    date: '奥马哈进阶',
    img: '/svg/icon-study.svg',
    href: routeHref('study', 'plo'),
  },
  {
    title: '翻牌面聚合报告：对比不同牌面结构的权益与下注频率',
    excerpt: '按同花听牌、公对与连接性筛选已解算翻牌面，对比双方范围权益（EQ）、期望收益（EV）与持续下注分布。',
    kind: '指南',
    date: '学习工作台',
    img: '/svg/icon-study.svg',
    href: routeHref('study', 'reports'),
  },
  {
    title: 'Straddle + Ante 与多盲注深筹码翻前对抗研究',
    excerpt: '在策略浏览器中切换 6-Max Straddle+Ante 与 9-Max Ante 预计算场景，观察死钱增加后的开池与 3-Bet 防守阈值变化。',
    kind: '文章',
    date: '深筹码场景',
    img: '/svg/icon-study.svg',
    href: routeHref('study', 'study'),
  },
  {
    title: '短码锦标赛与 Spin & Go 偷盲及再加注全下边界',
    excerpt: '结合 20bb Spin & Go、25bb/40bb MTT 与 20bb HU SnG 预计算树，定位高前注与浅筹码下的高频加注与全下区间。',
    kind: '文章',
    date: '锦标赛策略',
    img: '/svg/icon-study.svg',
    href: routeHref('study', 'study'),
  },
  {
    title: '实战训练器：按均衡策略采样对手行动与混合频率精确评分',
    excerpt: 'GTO 训练器根据对手手牌组合的真实均衡概率采样过牌、下注与加注响应，并在侧栏统一管理练习预设与分底池统计。',
    kind: '指南',
    date: '训练模块',
    img: '/svg/icon-study.svg',
    href: routeHref('practice', 'trainer'),
  },
  {
    title: '对局集、对局与 Turn 三级追踪复盘体系',
    excerpt: '每次训练自动归档为对局集，支持按底池类型与评分等级下钻复盘单手牌及每步 Turn 决策。',
    kind: '指南',
    date: '训练追踪',
    img: '/svg/icon-study.svg',
    href: routeHref('practice', 'sessions'),
  },
  {
    title: '牌谱复盘与预计算 GTO 基准报告',
    excerpt: '支持导入 PokerStars / GGPoker / WPT 手牌历史，在不窥探摊牌底牌的前提下通过浏览器 CFR+ 评估翻后决策并与均衡基准对照。',
    kind: '公告',
    date: '复盘分析',
    img: '/svg/icon-study.svg',
    href: routeHref('analyze', 'reports'),
  },
  {
    title: '手牌实录逐街回放与 All-in EV 净胜曲线对账',
    excerpt: '逐街回放历史牌谱底池演进，自动核算翻前/翻牌/转牌全下权益调整后的真实 All-in EV 与摊牌/非摊牌盈亏。',
    kind: '指南',
    date: '牌谱复盘',
    img: '/svg/icon-study.svg',
    href: routeHref('analyze', 'hands'),
  },
  {
    title: '范围构建器与 Equity / Malmuth-Harville ICM 工具箱',
    excerpt: '通过手牌网格默写训练记忆各位置翻前与翻后范围，并随时使用独立工具计算底池赔率、范围权益与锦标赛 ICM 泡沫压力。',
    kind: '指南',
    date: '数学工具',
    img: '/svg/icon-study.svg',
    href: routeHref('tools'),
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
  if (!Array.isArray(raw)) return [...DEFAULT_SELECTED_TILE_IDS]
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    if (typeof item === 'string' && TILE_BY_ID.has(item) && !seen.has(item)) {
      seen.add(item)
      out.push(item)
    }
  }
  return out.length > 0 ? out : [...DEFAULT_SELECTED_TILE_IDS]
}

export const DashboardView = clientEntry(
  import.meta.url,
  function DashboardView(handle: Handle) {
    let feedFilter: '所有' | '指南' | '公告' | '文章' = '所有'
    let feedPage = 1
    let locale: LocaleCode = 'zh'

    let selectedIds: string[] = [...DEFAULT_SELECTED_TILE_IDS]
    let draftSelectedIds: string[] = [...DEFAULT_SELECTED_TILE_IDS]
    let draggingId: string | null = null
    let savingTiles = false

    let editDialog: HTMLDialogElement | undefined
    let note = ''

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
      const savedLocale = getLocale()
      if (savedLocale !== locale) {
        locale = savedLocale
        document.documentElement.lang = savedLocale === 'zh' ? 'zh-CN' : savedLocale
        document.documentElement.setAttribute('data-locale', savedLocale)
        void handle.update()
      }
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
        LANG_CHANGE_EVENT,
        (e: Event) => {
          const next = (e as CustomEvent<{ locale?: LocaleCode }>).detail?.locale
          if (next) {
            locale = next
            void handle.update()
          }
        },
        { signal: handle.signal },
      )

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
      note = '已调整快捷方式排序，点击确认后保存。'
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
      note = '已拖拽调整位置，点击确认后保存。'
      void handle.update()
    }

    function removeDraftTile(id: string) {
      if (draftSelectedIds.length <= 1) {
        note = '至少保留 1 个快捷方式磁贴。'
        void handle.update()
        return
      }
      draftSelectedIds = draftSelectedIds.filter((x) => x !== id)
      note = '已从首页移除所选快捷方式。'
      void handle.update()
    }

    function addDraftTile(id: string) {
      if (draftSelectedIds.includes(id)) return
      draftSelectedIds = [...draftSelectedIds, id]
      note = '已添加到首页快捷方式。'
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
        const res = await fetch(routes.workbenchApi.accountSettingsPut.href(), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dashboardTiles: selectedIds }),
        })
        note = res.ok ? '已保存自定义仪表盘布局。' : '已在本地应用布局。'
      } catch {
        note = '已在本地应用布局。'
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
      const tr = (key: TranslationKey) => t(key, locale)

      const selectedTiles = selectedIds.map((id) => TILE_BY_ID.get(id)).filter((t): t is ShortcutTile => Boolean(t))
      const draftSelectedTiles = draftSelectedIds
        .map((id) => TILE_BY_ID.get(id))
        .filter((t): t is ShortcutTile => Boolean(t))
      const availableTiles = ALL_SHORTCUT_TILES.filter((tile) => !draftSelectedIds.includes(tile.id))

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
        draftSelectedIds = [...DEFAULT_SELECTED_TILE_IDS]
        note = `已恢复到默认 ${DEFAULT_SELECTED_TILE_IDS.length} 个快捷方式，点击确认后生效。`
        void handle.update()
      }

      return (
        <section
          id="dashboard"
          data-view="dashboard"
          class="rw-dashboard mx-auto flex w-full max-w-[1280px] flex-col gap-4 px-5 pt-4 pb-10"
          aria-label="仪表盘"
        >

          {/* Main 2-Column Dashboard Body */}
          <div class="rw-dash-grid">
            {/* Left/Center Main Content */}
            <div class="rw-dash-main">
              {/* Shortcuts Section */}
              <DashboardShortcuts tr={tr} openEditModal={openEditModal} selectedTiles={selectedTiles} />

              {/* Practice & Analyze Overview Telemetry Cards */}
              <DashboardProgress
                tr={tr}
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
                slice={slice}
                onFeedFilterClick={onFeedFilterClick}
                onFeedPageClick={onFeedPageClick}
              />
            </div>

            {/* Right Sidebar Cards */}
            <DashboardResources />
          </div>

          {/* Full Customize Dashboard Modal (9 Selected + 5 Available Tiles + Drag/Button Reorder + PUT /account/settings/) */}
          <DashboardShortcutDialog
            tr={tr}
            draftSelectedTiles={draftSelectedTiles}
            reorderDraftDrop={reorderDraftDrop}
            moveDraftTile={moveDraftTile}
            removeDraftTile={removeDraftTile}
            availableTiles={availableTiles}
            addDraftTile={addDraftTile}
            ALL_SHORTCUT_TILES={ALL_SHORTCUT_TILES}
            note={note}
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
