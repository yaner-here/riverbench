/**
 * Remix 3 client entry for the River Workbench Dashboard (/) view.
 * Hydrates live Practice & Analyze telemetry, persists customizable 20-tile
 * shortcut visibility + drag/button ordering via PUT /account/settings/.
 */
import { attrs, clientEntry, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { routes } from '../../routes.ts'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../../ui/public/dialog-utils.ts'
import { LANG_CHANGE_EVENT, getLocale, t, type LocaleCode, type TranslationKey } from '../../ui/public/i18n.ts'
import { WorkbenchIcon, GradeBadgeIcon, WipOverlay, type IconName } from '../../ui/public/icons.tsx'
import { routeHref, type WorkbenchPage } from '../../ui/public/navigation.tsx'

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
  // 11 Default Selected Tiles
  { id: 'StudySolutions_lib', title: '学习', subTitle: '研究任意牌面的对抗', icon: 'study', page: 'study', sub: 'study' },
  { id: 'PracticeTrainer', title: '练习模式', subTitle: '对抗GTO对手进行游戏', icon: 'trainer', page: 'practice', sub: 'trainer' },
  { id: 'AnalyzeFilesV4', title: '上传', subTitle: '分析你的游戏', icon: 'uploads', page: 'analyze', sub: 'uploads' },
  { id: 'StudyCustomSolutions', title: '自定义解算结果', subTitle: '使用AI解算任何场景', icon: 'custom', page: 'study', sub: 'custom' },
  { id: 'PracticeRangeBuilder', title: '范围构建', subTitle: '练习Range construction', icon: 'range', page: 'practice', sub: 'range' },
  { id: 'AnalyzeHandsV4', title: '手牌', subTitle: '学习分析完的手牌', icon: 'hands', page: 'analyze', sub: 'hands' },
  { id: 'StudyCustomReports', title: '自定义报告', subTitle: '使用AI技术学习所有翻牌', icon: 'reports', page: 'study', sub: 'reports' },
  { id: 'PracticeDrills', title: '练习预设', subTitle: '管理练习预设', icon: 'drills', page: 'practice', sub: 'drills' },
  { id: 'external_HelpCenter', title: '帮助中心', subTitle: 'River Workbench 使用指南与技巧', icon: 'help', page: 'study', sub: 'guide' },
  { id: 'Coaching', title: '学习策略', subTitle: '浏览策略矩阵与决策树', icon: 'coaching', page: 'study', sub: 'study' },
  { id: 'external_Deals', title: '工具箱', subTitle: 'Equity & ICM 计算工具', icon: 'deals', page: 'tools', badge: '新的' },
  // 9 Extra Optional Tiles (dashboard-settings-available:*)
  { id: 'StudySolLibSolutions', title: '翻后求解库', subTitle: '浏览预计算 Cash/MTT 解算库', icon: 'study', page: 'study', sub: 'strategy' },
  { id: 'StudyReports', title: '聚合报告', subTitle: '研究已解算翻牌面聚合频率', icon: 'reports', page: 'study', sub: 'reports' },
  { id: 'StudyPlansDashboard', title: '研究指南', subTitle: '查看策略矩阵与训练指南', icon: 'plans', page: 'study', sub: 'guide' },
  { id: 'PracticeHands', title: '对局', subTitle: '按位置与失误级别复盘单局与 Turn', icon: 'hands', page: 'practice', sub: 'hands' },
  { id: 'PracticeSessions', title: '对局集', subTitle: '回顾每次训练对局集与 EV 损失', icon: 'sessions', page: 'practice', sub: 'sessions' },
  { id: 'PracticeStats', title: '练习统计', subTitle: '追踪长期 GTO 分数与底池分布', icon: 'stats', page: 'practice', sub: 'stats' },
  { id: 'AnalyzeHandsV4Results', title: '牌谱结果', subTitle: '查看实际盈亏与 All-in EV 曲线', icon: 'results', page: 'analyze', sub: 'results' },
  { id: 'GtoReports', title: 'GTO 报告', subTitle: '对比自身频率与 GTO 基准偏差', icon: 'gtoReports', page: 'analyze', sub: 'reports' },
  { id: 'UserAppearance', title: '外观主题', subTitle: '自定义矩阵配色与扑克牌面', icon: 'appearance', page: 'user', sub: 'appearance' },
]

export const DEFAULT_SELECTED_TILE_IDS: ReadonlyArray<string> = [
  'StudySolutions_lib',
  'PracticeTrainer',
  'AnalyzeFilesV4',
  'StudyCustomSolutions',
  'PracticeRangeBuilder',
  'AnalyzeHandsV4',
  'StudyCustomReports',
  'PracticeDrills',
  'external_HelpCenter',
  'Coaching',
  'external_Deals',
]

const TILE_BY_ID = new Map(ALL_SHORTCUT_TILES.map((t) => [t.id, t]))
const DASHBOARD_TILES_STORAGE_KEY = 'rwb:dashboard-tiles'

interface FeedArticle {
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
    excerpt: 'GTO 训练器根据对手手牌组合的真实均衡概率采样过牌、下注与加注响应，并按动作期望值精确计算混合策略 EV 损失。',
    kind: '指南',
    date: '训练模块',
    img: '/svg/icon-study.svg',
    href: routeHref('practice', 'trainer'),
  },
  {
    title: '自定义练习预设（Drills）与分底池类型训练统计',
    excerpt: '创建针对特定位置、底池类型与街道的专属训练预设，并在练习统计面板中追踪长期 GTO 得分与失误分布。',
    kind: '指南',
    date: '训练追踪',
    img: '/svg/icon-study.svg',
    href: routeHref('practice', 'drills'),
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

interface PracticeTelemetry {
  hydrated: boolean
  handsCount: number
  movesCount: number
  mistakesCount: number
  gtoScoreAvg: number
  gradingCounts: { best: number; correct: number; inaccuracy: number; mistake: number; blunder: number }
}

interface AnalyzeTelemetry {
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

      return (
        <section
          id="dashboard"
          data-view="dashboard"
          class="rw-dashboard mx-auto flex w-full max-w-[1280px] flex-col gap-4 px-5 pt-4 pb-10"
          aria-label="仪表盘"
        >

            {/* Quick Guide */}
          <div class="rw-banner-row grid grid-cols-1 gap-3 md:grid-cols-[1fr_1.6fr]">
            <a href={routeHref('study', 'guide')} class="rw-quick-guide flex items-center justify-between gap-3 rounded-md px-4 py-2.5">
              <div class="flex items-center gap-2.5">
                <span class="inline-flex h-7 w-7 items-center justify-center rounded-md bg-primary-main/15 font-bold text-primary-main">
                  RW
                </span>
                <div>
                  <div class="text-[13px] font-semibold text-text-primary">River Workbench 实战指南</div>
                  <div class="text-[11px] text-text-secondary">查看策略矩阵、训练器与牌谱复盘教程</div>
                </div>
              </div>
              <span class="text-[12px] font-semibold text-primary-main">→</span>
            </a>

          </div>

          {/* Main 2-Column Dashboard Body */}
          <div class="rw-dash-grid">
            {/* Left/Center Main Content */}
            <div class="rw-dash-main">
              {/* Shortcuts Section */}
              <div class="rw-surface flex flex-col gap-3 p-4">
                <div class="flex items-center justify-between">
                  <h1 class="font-heading text-[18px] font-semibold text-text-primary">{tr('dash.title')}</h1>
                  <button
                    type="button"
                    class="rw-icon-btn"
                    data-tst="edit-dashboard-btn"
                    aria-label="编辑仪表盘链接"
                    title="自定义仪表盘"
                    mix={on('click', openEditModal)}
                  >
                    <WorkbenchIcon name="edit" class="h-5 w-5" />
                  </button>
                </div>
                <div class="rw-shortcuts-grid">
                  {selectedTiles.map((tile) => (
                    <a
                      key={tile.id}
                      data-tst={tile.id}
                      class="rw-shortcut-card"
                      href={routeHref(tile.page, tile.sub)}
                    >
                      <div class="rw-shortcut-icon">
                        <WorkbenchIcon name={tile.icon} class="h-5 w-5" />
                      </div>
                      <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-1.5">
                          <span class="truncate text-[14px] font-semibold text-text-primary">{tile.title}</span>
                          {tile.badge ? <span class="rw-badge-new">{tile.badge}</span> : null}
                        </div>
                        <div class="truncate text-[12px] text-text-secondary">{tile.subTitle}</div>
                      </div>
                    </a>
                  ))}
                </div>
              </div>

              {/* Practice & Analyze Overview Telemetry Cards */}
              <div class="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                <a href={routeHref('practice', 'stats')} class="rw-surface rw-stat-card transition hover:border-white/20">
                  <div class="flex items-center justify-between">
                    <div class="flex items-center gap-2">
                      <span class="text-[15px] font-semibold text-text-primary">{tr('dash.practiceStats')}</span>
                      {practiceStats.hydrated ? (
                        <span class="rounded-full bg-primary-main/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary-main">
                          LIVE
                        </span>
                      ) : null}
                    </div>
                    <span class="text-[12px] text-text-secondary">{tr('dash.viewAll')}</span>
                  </div>
                  <div class="rw-kpi-row tabular-nums">
                    <div class="rw-kpi-box">
                      <div class="rw-kpi-label">{tr('dash.hands')}</div>
                      <div class="rw-kpi-value" data-tst="dash-practice-hands">
                        {practiceStats.handsCount}
                      </div>
                    </div>
                    <div class="rw-kpi-box">
                      <div class="rw-kpi-label">{tr('dash.actions')}</div>
                      <div class="rw-kpi-value">{practiceStats.movesCount}</div>
                    </div>
                    <div class="rw-kpi-box">
                      <div class="rw-kpi-label">{tr('dash.mistakes')}</div>
                      <div class="rw-kpi-value">{practiceStats.mistakesCount}</div>
                    </div>
                    <div class="rw-kpi-box">
                      <div class="rw-kpi-label">{tr('dash.gtoScore')}</div>
                      <div class="rw-kpi-value text-primary-main">{practiceStats.gtoScoreAvg}%</div>
                    </div>
                  </div>
                  <div class="rw-grade-bar" aria-label="动作评分分布">
                    {pTotalMoves > 0 ? (
                      <>
                        <span style={{ width: pPct(practiceStats.gradingCounts.best), background: 'var(--app-clr-best_move)' }} />
                        <span style={{ width: pPct(practiceStats.gradingCounts.correct), background: 'var(--app-clr-correct_move)' }} />
                        <span style={{ width: pPct(practiceStats.gradingCounts.inaccuracy), background: 'var(--app-clr-inaccuracy)' }} />
                        <span style={{ width: pPct(practiceStats.gradingCounts.mistake), background: 'var(--app-clr-mistake)' }} />
                        <span style={{ width: pPct(practiceStats.gradingCounts.blunder), background: 'var(--app-clr-blunder)' }} />
                      </>
                    ) : (
                      <span class="w-full bg-white/[0.06]" />
                    )}
                  </div>
                  <div class="flex flex-wrap justify-between gap-2 text-[11px] text-text-secondary tabular-nums">
                    <span class="inline-flex items-center gap-1">
                      <GradeBadgeIcon grade="best" /> 最佳 {practiceStats.gradingCounts.best}
                    </span>
                    <span>正确 {practiceStats.gradingCounts.correct}</span>
                    <span>存疑 {practiceStats.gradingCounts.inaccuracy}</span>
                    <span>错误 {practiceStats.gradingCounts.mistake}</span>
                    <span class="text-[var(--app-clr-blunder)]">巨大错误 {practiceStats.gradingCounts.blunder}</span>
                  </div>
                </a>

                <a href={routeHref('analyze', 'stats')} class="rw-surface rw-stat-card transition hover:border-white/20">
                  <div class="flex items-center justify-between">
                    <div class="flex items-center gap-2">
                      <span class="text-[15px] font-semibold text-text-primary">{tr('dash.analyzeStats')}</span>
                      {analyzeStats.hydrated ? (
                        <span class="rounded-full bg-primary-main/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary-main">
                          LIVE
                        </span>
                      ) : null}
                    </div>
                    <span class="text-[12px] text-text-secondary">{tr('dash.viewAll')}</span>
                  </div>
                  <div class="rw-kpi-row rw-kpi-row-3 tabular-nums">
                    <div class="rw-kpi-box">
                      <div class="rw-kpi-label">{tr('dash.hands')}</div>
                      <div class="rw-kpi-value" data-tst="dash-analyze-hands">
                        {analyzeStats.handsCount}
                      </div>
                    </div>
                    <div class="rw-kpi-box">
                      <div class="rw-kpi-label">{tr('dash.gtoScore')}</div>
                      <div class="rw-kpi-value text-primary-main">{analyzeStats.gtoScorePct}%</div>
                    </div>
                    <div class="rw-kpi-box">
                      <div class="rw-kpi-label">{tr('dash.evLoss')}</div>
                      <div class="rw-kpi-value text-[var(--app-clr-mistake)]">
                        {analyzeStats.evLossBb} bb
                      </div>
                    </div>
                  </div>
                  <div class="rw-grade-bar" aria-label="牌谱评分分布">
                    {aTotalBars > 0 ? (
                      <>
                        <span style={{ width: `${analyzeStats.gradeBars.best}%`, background: 'var(--app-clr-best_move)' }} />
                        <span style={{ width: `${analyzeStats.gradeBars.correct}%`, background: 'var(--app-clr-correct_move)' }} />
                        <span style={{ width: `${analyzeStats.gradeBars.inaccuracy}%`, background: 'var(--app-clr-inaccuracy)' }} />
                        <span style={{ width: `${analyzeStats.gradeBars.mistake}%`, background: 'var(--app-clr-mistake)' }} />
                        <span style={{ width: `${analyzeStats.gradeBars.blunder}%`, background: 'var(--app-clr-blunder)' }} />
                      </>
                    ) : (
                      <span class="w-full bg-white/[0.06]" />
                    )}
                  </div>
                  <div class="flex justify-between text-[11px] text-text-secondary tabular-nums">
                    <span>EV损失/100手 {analyzeStats.avgEvLossPer100HandsBb} bb</span>
                    <span>频率差异 {analyzeStats.freqDiffPct}%</span>
                  </div>
                </a>
              </div>

              {/* Local Documentation & Feature Feed */}
              <div class="rw-surface flex flex-col gap-3.5 p-4">
                <div class="flex flex-wrap items-center justify-between gap-2.5">
                  <div class="flex gap-1">
                    {(['所有', '指南', '公告', '文章'] as const).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        class="rw-toggle-btn"
                        aria-pressed={feedFilter === tab}
                        mix={on('click', () => {
                          feedFilter = tab
                          feedPage = 1
                          void handle.update()
                        })}
                      >
                        {tab}
                      </button>
                    ))}
                  </div>
                  <div class="flex items-center gap-1 text-[12px]">
                    {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                      <button
                        key={p}
                        type="button"
                        class="rw-toggle-btn h-[26px] min-w-[26px] px-2"
                        aria-pressed={page === p}
                        mix={on('click', () => {
                          feedPage = p
                          void handle.update()
                        })}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>

                <div class="flex flex-col gap-2.5">
                  {slice.map((item) => (
                    <a
                      key={item.title}
                      href={item.href}
                      class="rw-feed-card"
                    >
                      <img src={item.img} alt={item.title} class="rw-feed-thumb" />
                      <div class="flex min-w-0 flex-col justify-between gap-1.5">
                        <div>
                          <div class="text-[14px] leading-snug font-semibold text-text-primary">{item.title}</div>
                          <p class="mt-1 text-[12px] leading-relaxed text-text-secondary">{item.excerpt}</p>
                        </div>
                        <div class="flex items-center gap-2.5 text-[11px] text-text-secondary">
                          <span class="rounded-xs bg-paper-elevation5 px-2 py-0.5 text-text-primary">{item.kind}</span>
                          <span>{item.date}</span>
                        </div>
                      </div>
                    </a>
                  ))}
                </div>
              </div>
            </div>

            {/* Right Sidebar Cards */}
            <aside class="rw-dash-aside flex min-w-0 flex-col gap-4" aria-label="推荐活动与学习资源">

              <div class="rw-surface flex flex-col gap-2 p-4">
                <div class="text-[11px] font-semibold text-info-main">词汇表 · Glossary</div>
                <div class="text-[14px] font-semibold text-text-primary">OVERBET</div>
                <p class="text-[12px] text-text-secondary">
                  Any bet made postflop that is larger than the size of the pot.
                </p>
              </div>

              <div class="rw-surface flex flex-col gap-3 p-4">
                <div class="text-[14px] font-semibold text-text-primary">Resources</div>
                <div class="grid grid-cols-2 gap-2 text-[12px]">
                  <a href={routeHref('tools')} class="rw-surface-2 px-2.5 py-2 hover:bg-paper-elevation4">
                    Poker Math / Tools
                  </a>
                  <a href={routeHref('study', 'study')} class="rw-surface-2 px-2.5 py-2 hover:bg-paper-elevation4">
                    策略浏览器
                  </a>
                  <a href={routeHref('study', 'reports')} class="rw-surface-2 px-2.5 py-2 hover:bg-paper-elevation4">
                    聚合报告
                  </a>
                </div>
                <div class="text-[11px] text-text-secondary">Follow us · YouTube · X · Instagram · Twitch · Bilibili</div>
              </div>
            </aside>
          </div>

          {/* Full Customize Dashboard Modal (11 Selected + 9 Available Tiles + Drag/Button Reorder + PUT /account/settings/) */}
          <dialog
            class="rw-dialog"
            data-tst="dashboard-settings-dialog"
            aria-label={tr('dash.editModalTitle')}
            mix={[
              attrs({ closedby: 'any' } as Record<string, string>),
              ref((el) => {
                editDialog = el
              }),
              on('close', () => {
                draggingId = null
              }),
              on('click', (e) => {
                handleDialogBackdropClick(e, () => closeTopLayerDialog(editDialog))
              }),
            ]}
          >
            <div class="flex w-[min(660px,94vw)] flex-col gap-4 p-5">
              <div class="flex items-start justify-between gap-4">
                <div>
                  <h2 class="font-heading text-[18px] font-semibold text-text-primary">{tr('dash.editModalTitle')}</h2>
                  <p class="mt-0.5 text-[12px] text-text-secondary">
                    拖拽或使用上下按钮调整首页磁贴顺序，也可从下方可选库增删直达功能，确认后同步到当前账户。
                  </p>
                </div>
                <button
                  type="button"
                  class="rw-icon-btn"
                  aria-label="关闭"
                  mix={on('click', () => closeTopLayerDialog(editDialog))}
                >
                  <WorkbenchIcon name="close" class="h-5 w-5" />
                </button>
              </div>

              {/* Selected Tiles (Draggable & Reorderable) */}
              <div class="flex flex-col gap-2">
                <div class="flex items-center justify-between text-[12px] font-semibold text-text-secondary">
                  <span>已开启快捷入口（共 {draftSelectedTiles.length} 项）</span>
                  <span>拖拽排序或点击 ↑ / ↓</span>
                </div>
                <div class="grid max-h-[220px] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                  {draftSelectedTiles.map((tile, idx) => (
                    <div
                      key={tile.id}
                      data-tst={`dashboard-settings-selected:${tile.id}`}
                      draggable
                      class="rw-surface-2 flex items-center justify-between gap-2 px-2.5 py-2 transition hover:border-primary-main/40"
                      mix={[
                        on('dragstart', () => {
                          draggingId = tile.id
                        }),
                        on('dragover', (e) => {
                          e.preventDefault()
                        }),
                        on('drop', (e) => {
                          e.preventDefault()
                          reorderDraftDrop(tile.id)
                        }),
                      ]}
                    >
                      <div class="flex min-w-0 items-center gap-2">
                        <span class="cursor-grab text-[12px] text-text-secondary" aria-hidden="true">
                          ⋮⋮
                        </span>
                        <span class="truncate text-[13px] font-medium text-text-primary">{tile.title}</span>
                      </div>
                      <div class="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          class="rounded-xs bg-white/5 px-1.5 py-0.5 text-[11px] text-text-secondary hover:bg-white/15 hover:text-text-primary"
                          aria-label={`上移 ${tile.title}`}
                          disabled={idx === 0}
                          mix={on('click', () => moveDraftTile(tile.id, -1))}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          class="rounded-xs bg-white/5 px-1.5 py-0.5 text-[11px] text-text-secondary hover:bg-white/15 hover:text-text-primary"
                          aria-label={`下移 ${tile.title}`}
                          disabled={idx === draftSelectedTiles.length - 1}
                          mix={on('click', () => moveDraftTile(tile.id, 1))}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          class="rounded-xs bg-error-main/15 px-1.5 py-0.5 text-[11px] text-error-light hover:bg-error-main/25"
                          aria-label={`移除 ${tile.title}`}
                          mix={on('click', () => removeDraftTile(tile.id))}
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Available Tiles Pool (9 Extra Tiles) */}
              <div class="flex flex-col gap-2">
                <div class="text-[12px] font-semibold text-text-secondary">
                  可添加的快捷方式 ({availableTiles.length})
                </div>
                {availableTiles.length > 0 ? (
                  <div class="grid max-h-[160px] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                    {availableTiles.map((tile) => (
                      <button
                        key={tile.id}
                        type="button"
                        data-tst={`dashboard-settings-available:${tile.id}`}
                        class="rw-surface-2 flex items-center justify-between gap-2 px-2.5 py-2 text-left transition hover:border-primary-main/50 hover:bg-paper-elevation4"
                        mix={on('click', () => addDraftTile(tile.id))}
                      >
                        <div class="min-w-0">
                          <div class="truncate text-[13px] font-medium text-text-primary">{tile.title}</div>
                          <div class="truncate text-[11px] text-text-secondary">{tile.subTitle}</div>
                        </div>
                        <span class="shrink-0 rounded-xs bg-primary-main/15 px-2 py-0.5 text-[11px] font-semibold text-primary-main">
                          + 添加
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p class="rounded-sm bg-paper-elevation3 px-3 py-2 text-[12px] text-text-secondary">
                    全部 20 个快捷方式均已添加到首页。
                  </p>
                )}
              </div>

              {note ? (
                <p role="status" class="text-[12px] text-primary-main">
                  {note}
                </p>
              ) : null}

              <div class="flex items-center justify-between pt-1">
                <button
                  type="button"
                  class="rw-btn rw-btn-md rw-btn-outline"
                  data-tst="dashboard-reset-default"
                  mix={on('click', () => {
                    draftSelectedIds = [...DEFAULT_SELECTED_TILE_IDS]
                    note = '已恢复到默认 11 个快捷方式，点击确认后生效。'
                    void handle.update()
                  })}
                >
                  {tr('dash.resetDefault')}
                </button>
                <button
                  type="button"
                  class="rw-btn rw-btn-md rw-btn-primary"
                  data-tst="dashboard-settings-confirm"
                  disabled={savingTiles}
                  mix={on('click', () => {
                    void confirmShortcuts()
                  })}
                >
                  {savingTiles ? '保存中…' : tr('dash.confirm')}
                </button>
              </div>
            </div>
          </dialog>
        </section>
      )
    }
  },
)
