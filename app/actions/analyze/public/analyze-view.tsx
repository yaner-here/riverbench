import { clientEntry, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import { WorkbenchIcon, type IconName } from '../../../ui/public/icons.tsx'
import { AnalyzeFilterBar } from './analyze-filters.tsx'
import {
  HandsTableView,
  ReportsView,
  ResultsView,
  StatsView,
  UploadsView,
} from './analyze-panels.tsx'
import { HandReplayDrawer } from './analyze-replay-drawer.tsx'
import {
  DEFAULT_COLUMNS,
  DEMO_BATCHES,
  applyClientRangeRefinements,
  buildApiFilterPayload,
  createDefaultFilterState,
  type AnalysisBatchRow,
  type AnalyzeFilterState,
  type AnalyzeSection,
  type FilterPopoverId,
  type FormatGroup,
  type GtoReportMetric,
  type HandColumnDef,
  type HandHistoryRow,
  type HandResultsData,
  type HandStatsData,
  type QuotaSummary,
  type SavedFilterRow,
  type SortKey,
} from './analyze-types.ts'

const COLUMNS_STORAGE_KEY = 'rw-analyze-v4-columns'
const DENSITY_STORAGE_KEY = 'rw-analyze-v4-density'
const PAGE_SIZE = 50

const RAIL_ITEMS: ReadonlyArray<{
  id: AnalyzeSection
  label: string
  icon: IconName
  href: () => string
  badge?: string
}> = [
  { id: 'hands', label: '手牌', icon: 'hands', href: () => routes.analyze.v4Hands.href({ tab: 'table' }) },
  {
    id: 'results',
    label: '结果',
    icon: 'results',
    href: () => routes.analyze.v4Hands.href({ tab: 'results' }),
    badge: '新的',
  },
  { id: 'stats', label: '统计数据', icon: 'stats', href: () => routes.analyze.v4Hands.href({ tab: 'stats' }) },
  {
    id: 'reports',
    label: 'GTO报告',
    icon: 'gtoReports',
    href: () => routes.analyze.reportsStat.href({ group: 'general', street: 'preflop', stat: 'VPIP' }),
  },
  { id: 'uploads', label: '上传', icon: 'uploads', href: () => routes.analyze.v4UploadsAll.href() },
]

function parseSectionFromLocation(pathname: string): AnalyzeSection | null {
  if (pathname.startsWith('/analyze/v4/hands/results') || pathname === '/analyze/results') return 'results'
  if (pathname.startsWith('/analyze/v4/hands/stats') || pathname === '/analyze/stats') return 'stats'
  if (pathname.startsWith('/analyze/v4/uploads') || pathname === '/analyze/uploads') return 'uploads'
  if (pathname.startsWith('/analyze/reports')) return 'reports'
  if (pathname.startsWith('/analyze/v4/hands/table') || pathname === '/analyze/hands' || pathname === '/analyze') {
    return 'hands'
  }
  return null
}

function parseReportParamsFromPath(pathname: string): {
  street?: 'all' | 'preflop' | 'flop' | 'turn' | 'river'
  statKey?: string
} {
  const parts = pathname.split('/').filter(Boolean)
  // /analyze/reports/:group/:street/:stat
  if (parts[0] === 'analyze' && parts[1] === 'reports') {
    const stat = parts[4]
    return { statKey: stat || 'VPIP' }
  }
  return {}
}

export const AnalyzePage = clientEntry(
  import.meta.url,
  function AnalyzePage(handle: Handle<{ active?: boolean; subpage?: string }>) {
    let sectionOverride: AnalyzeSection | null = null
    let lastPropSubpage: string | undefined
    let rootEl: HTMLElement | undefined

    let filters: AnalyzeFilterState = createDefaultFilterState()
    let openPopover: FilterPopoverId | null = null
    let savedMenuOpen = false
    let savedFilters: SavedFilterRow[] = []
    let savingFilter = false

    let columns: HandColumnDef[] = [...DEFAULT_COLUMNS]
    let visibleColumnKeys: string[] = DEFAULT_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.key)
    let density: 'compact' | 'normal' = 'normal'
    let sortBy: SortKey = 'playedAt'
    let sortDir: 'asc' | 'desc' = 'desc'
    let page = 1

    let handsRows: HandHistoryRow[] = []
    let handsTotal = 0
    let loadingHands = false

    let resultsData: HandResultsData | null = null
    let loadingResults = false

    let statsData: HandStatsData | null = null
    let loadingStats = false

    let batches: AnalysisBatchRow[] = []
    let quota: QuotaSummary | null = null
    let loadingUploads = false
    let uploading = false
    let importingDemo = false
    let uploadMessage = ''
    let uploadError = ''

    let reportMetrics: GtoReportMetric[] = []
    let loadingReports = false
    let reportStreet: 'all' | 'preflop' | 'flop' | 'turn' | 'river' = 'all'
    let reportDiff: 'all' | 'higher' | 'lower' = 'all'
    let reportValues: 'relative' | 'diff' | 'gto' = 'relative'
    let reportFormat = ''
    let reportStatKey = 'VPIP'

    let replayHand: HandHistoryRow | null = null
    let savingNote = false
    let statusBanner = ''

    const currentSection = (): AnalyzeSection => {
      if (sectionOverride) return sectionOverride
      const s = handle.props.subpage as AnalyzeSection | undefined
      return RAIL_ITEMS.some((i) => i.id === s) ? s! : 'hands'
    }

    const persistColumns = () => {
      try {
        window.localStorage.setItem(
          COLUMNS_STORAGE_KEY,
          JSON.stringify({ order: columns.map((c) => c.key), visible: visibleColumnKeys }),
        )
      } catch {}
    }

    const restoreColumnsFromStorage = (serverCols: HandColumnDef[]) => {
      columns = [...serverCols]
      visibleColumnKeys = serverCols.filter((c) => c.defaultVisible).map((c) => c.key)
      try {
        const raw = window.localStorage.getItem(COLUMNS_STORAGE_KEY)
        if (raw) {
          const parsed = JSON.parse(raw) as { order?: string[]; visible?: string[] }
          if (Array.isArray(parsed.order)) {
            const byKey = new Map(serverCols.map((c) => [c.key, c]))
            const ordered: HandColumnDef[] = []
            for (const k of parsed.order) {
              const found = byKey.get(k)
              if (found) {
                ordered.push(found)
                byKey.delete(k)
              }
            }
            for (const rest of byKey.values()) ordered.push(rest)
            columns = ordered
          }
          if (Array.isArray(parsed.visible)) {
            const valid = new Set(serverCols.map((c) => c.key))
            const nextVis = parsed.visible.filter((k) => valid.has(k))
            if (nextVis.length > 0) visibleColumnKeys = nextVis
          }
        }
        const savedDensity = window.localStorage.getItem(DENSITY_STORAGE_KEY)
        if (savedDensity === 'compact' || savedDensity === 'normal') density = savedDensity
      } catch {}
    }

    const fetchJson = async <T,>(url: string, init?: RequestInit): Promise<T> => {
      const res = await fetch(url, init)
      const data = (await res.json().catch(() => ({}))) as T & { error?: string }
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
      return data
    }

    const loadColumns = async () => {
      try {
        const res = await fetchJson<{ columns: HandColumnDef[] }>(routes.workbenchApi.hhReportsColumns.href())
        if (Array.isArray(res.columns) && res.columns.length > 0) {
          restoreColumnsFromStorage(res.columns)
          void handle.update()
        }
      } catch {}
    }

    const loadSavedFilters = async () => {
      try {
        const res = await fetchJson<{ results: SavedFilterRow[] }>(
          `${routes.workbenchApi.savedFiltersList.href()}?scope=analyze`,
        )
        savedFilters = res.results ?? []
        void handle.update()
      } catch {}
    }

    const loadHands = async () => {
      loadingHands = true
      void handle.update()
      try {
        const body = buildApiFilterPayload(filters, {
          sortBy,
          sortDir,
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        })
        const res = await fetchJson<{ rows: HandHistoryRow[]; total: number }>(routes.workbenchApi.hhHandsQuery.href(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        const refined = applyClientRangeRefinements(res.rows ?? [], filters)
        handsRows = refined
        handsTotal = refined.length === (res.rows?.length ?? 0) ? (res.total ?? refined.length) : refined.length
      } catch {
        handsRows = []
        handsTotal = 0
      } finally {
        loadingHands = false
        void handle.update()
      }
    }

    const loadResults = async () => {
      loadingResults = true
      void handle.update()
      try {
        const body = buildApiFilterPayload(filters)
        resultsData = await fetchJson<HandResultsData>(routes.workbenchApi.hhHandsResults.href(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
      } catch {
        resultsData = null
      } finally {
        loadingResults = false
        void handle.update()
      }
    }

    const loadStats = async () => {
      loadingStats = true
      void handle.update()
      try {
        const body = buildApiFilterPayload(filters)
        statsData = await fetchJson<HandStatsData>(routes.workbenchApi.hhHandStatistics.href(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
      } catch {
        statsData = null
      } finally {
        loadingStats = false
        void handle.update()
      }
    }

    const loadUploadsAndQuota = async () => {
      loadingUploads = true
      void handle.update()
      try {
        const [batchRes, quotaRes] = await Promise.all([
          fetchJson<{ results: AnalysisBatchRow[]; quota: QuotaSummary }>(routes.workbenchApi.hhBatchesList.href()),
          fetchJson<QuotaSummary>(routes.workbenchApi.hhQuota.href()),
        ])
        batches = batchRes.results ?? []
        quota = quotaRes ?? batchRes.quota ?? null
      } catch {
        batches = []
      } finally {
        loadingUploads = false
        void handle.update()
      }
    }

    const loadReports = async () => {
      loadingReports = true
      void handle.update()
      try {
        const res = await fetchJson<{ metrics: GtoReportMetric[] }>(routes.workbenchApi.hhReports.href(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            variant: 'nlholdem',
            format: reportFormat || undefined,
            street: reportStreet,
            diff: reportDiff,
          }),
        })
        reportMetrics = res.metrics ?? []
        if (reportMetrics.length > 0 && !reportMetrics.some((m) => m.statKey === reportStatKey)) {
          reportStatKey = reportMetrics[0]!.statKey
        }
      } catch {
        reportMetrics = []
      } finally {
        loadingReports = false
        void handle.update()
      }
    }

    const refreshCurrentAndShared = async () => {
      const sec = currentSection()
      const tasks: Promise<unknown>[] = [loadUploadsAndQuota()]
      if (sec === 'hands') tasks.push(loadHands())
      else if (sec === 'results') tasks.push(loadResults())
      else if (sec === 'stats') tasks.push(loadStats())
      else if (sec === 'reports') tasks.push(loadReports())
      await Promise.all(tasks)
    }

    const applyFiltersEverywhere = async () => {
      openPopover = null
      page = 1
      const sec = currentSection()
      await Promise.all([
        sec === 'hands' ? loadHands() : Promise.resolve(),
        sec === 'results' ? loadResults() : Promise.resolve(),
        sec === 'stats' ? loadStats() : Promise.resolve(),
      ])
    }

    const navigateToSection = (sec: AnalyzeSection, href: string) => {
      sectionOverride = sec
      openPopover = null
      savedMenuOpen = false
      if (typeof window !== 'undefined' && window.location.pathname !== href) {
        window.history.pushState(null, '', href)
      }
      void handle.update()
      if (sec === 'hands') void loadHands()
      else if (sec === 'results') void loadResults()
      else if (sec === 'stats') void loadStats()
      else if (sec === 'reports') void loadReports()
      else if (sec === 'uploads') void loadUploadsAndQuota()
    }

    const handleImportDemo = async () => {
      if (importingDemo || uploading) return
      importingDemo = true
      uploading = true
      uploadError = ''
      uploadMessage = ''
      void handle.update()
      try {
        let totalAdded = 0
        for (const demo of DEMO_BATCHES) {
          const res = await fetchJson<{ hands: HandHistoryRow[] }>(routes.workbenchApi.hhUpload.href(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: demo.text, filename: demo.filename, source: demo.source }),
          })
          totalAdded += res.hands?.length ?? 0
        }
        uploadMessage = `成功导入 ${totalAdded} 手多平台示例手牌（PokerStars / GGPoker / RiverBench）并完成 GTO 评分。`
        statusBanner = uploadMessage
        window.dispatchEvent(new CustomEvent('workbench:hh-uploaded', { detail: { count: totalAdded } }))
        await refreshCurrentAndShared()
      } catch (err) {
        uploadError = err instanceof Error ? err.message : '示例手牌导入失败。'
      } finally {
        importingDemo = false
        uploading = false
        void handle.update()
      }
    }

    const handleUploadFiles = async (files: FileList | File[], source?: string) => {
      uploading = true
      uploadError = ''
      uploadMessage = ''
      void handle.update()
      try {
        const fd = new FormData()
        for (const f of Array.from(files)) fd.append('files', f)
        if (source) fd.set('source', source)
        const res = await fetchJson<{ batch: AnalysisBatchRow; hands: HandHistoryRow[]; warnings?: string[] }>(
          routes.workbenchApi.hhUpload.href(),
          { method: 'POST', body: fd },
        )
        uploadMessage = `已上传 ${res.batch.filename}（${res.hands.length} 手牌，来源 ${res.batch.source}）。`
        window.dispatchEvent(new CustomEvent('workbench:hh-uploaded', { detail: { batchId: res.batch.id } }))
        await refreshCurrentAndShared()
      } catch (err) {
        uploadError = err instanceof Error ? err.message : '上传文件失败。'
      } finally {
        uploading = false
        void handle.update()
      }
    }

    const handleUploadText = async (text: string, filename: string, source?: string): Promise<boolean> => {
      uploading = true
      uploadError = ''
      uploadMessage = ''
      void handle.update()
      try {
        const res = await fetchJson<{ batch: AnalysisBatchRow; hands: HandHistoryRow[] }>(routes.workbenchApi.hhUpload.href(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, filename, ...(source ? { source } : {}) }),
        })
        uploadMessage = `已导入 ${res.batch.filename}（${res.hands.length} 手牌，来源 ${res.batch.source}）。`
        window.dispatchEvent(new CustomEvent('workbench:hh-uploaded', { detail: { batchId: res.batch.id } }))
        await refreshCurrentAndShared()
        return true
      } catch (err) {
        uploadError = err instanceof Error ? err.message : '手牌解析失败。'
        return false
      } finally {
        uploading = false
        void handle.update()
      }
    }

    const handleDeleteBatch = async (batchId: string) => {
      uploadError = ''
      try {
        await fetchJson<{ ok: boolean }>(`${routes.workbenchApi.hhBatchesDelete.href()}?id=${encodeURIComponent(batchId)}`, {
          method: 'DELETE',
        })
        if (filters.batchId === batchId) filters = { ...filters, batchId: '' }
        uploadMessage = '已删除分析批次及关联手牌。'
        await refreshCurrentAndShared()
      } catch (err) {
        uploadError = err instanceof Error ? err.message : '删除批次失败。'
        void handle.update()
      }
    }

    const handleSaveNoteTag = async (
      handId: string,
      patch: { note?: string; tag?: string; tagColor?: string },
    ) => {
      savingNote = true
      void handle.update()
      try {
        const updated = await fetchJson<HandHistoryRow>(routes.workbenchApi.hhHandsNote.href(), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: handId, ...patch }),
        })
        handsRows = handsRows.map((h) => (h.id === handId ? updated : h))
        if (resultsData) {
          resultsData = {
            ...resultsData,
            recentHands: resultsData.recentHands.map((h) => (h.id === handId ? updated : h)),
          }
        }
        if (replayHand?.id === handId) replayHand = updated
      } catch (err) {
        statusBanner = err instanceof Error ? err.message : '保存笔记失败。'
      } finally {
        savingNote = false
        void handle.update()
      }
    }

    const handleSaveFilter = async (name: string) => {
      savingFilter = true
      void handle.update()
      try {
        const created = await fetchJson<SavedFilterRow>(routes.workbenchApi.savedFiltersCreate.href(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            scope: 'analyze',
            name,
            filterJson: JSON.stringify(filters),
          }),
        })
        savedFilters = [created, ...savedFilters]
        statusBanner = `已保存筛选方案「${created.name}」。`
      } catch (err) {
        statusBanner = err instanceof Error ? err.message : '保存筛选失败。'
      } finally {
        savingFilter = false
        void handle.update()
      }
    }

    const handleLoadSavedFilter = (item: SavedFilterRow) => {
      try {
        const parsed = JSON.parse(item.filterJson) as Partial<AnalyzeFilterState>
        filters = { ...createDefaultFilterState(), ...parsed }
        savedMenuOpen = false
        statusBanner = `已应用筛选「${item.name}」。`
        void applyFiltersEverywhere()
      } catch {
        statusBanner = '该筛选配置格式无效。'
        void handle.update()
      }
    }

    const handleDeleteSavedFilter = async (id: string) => {
      try {
        await fetchJson<{ ok: boolean }>(`${routes.workbenchApi.savedFiltersDelete.href()}?id=${encodeURIComponent(id)}`, {
          method: 'DELETE',
        })
        savedFilters = savedFilters.filter((s) => s.id !== id)
        void handle.update()
      } catch {}
    }

    handle.queueTask(() => {
      if (handle.signal.aborted) return
      const loc = window.location
      const fromPath = parseSectionFromLocation(loc.pathname)
      if (fromPath) sectionOverride = fromPath
      const repPath = parseReportParamsFromPath(loc.pathname)
      if (repPath.statKey) reportStatKey = repPath.statKey

      const sp = new URLSearchParams(loc.search)
      const qBatch = sp.get('batchId')
      if (qBatch) filters = { ...filters, batchId: qBatch }

      void loadColumns()
      void loadSavedFilters()
      void refreshCurrentAndShared()

      const onUploaded = () => {
        statusBanner = '检测到新导入手牌，已自动刷新 SQLite 分析视图。'
        void refreshCurrentAndShared()
      }
      const onPopState = () => {
        const parsed = parseSectionFromLocation(window.location.pathname)
        if (parsed) {
          sectionOverride = parsed
          void refreshCurrentAndShared()
        }
      }
      const onPointerDown = (e: PointerEvent) => {
        if (e.target instanceof Node && rootEl && !rootEl.contains(e.target)) {
          if (openPopover !== null || savedMenuOpen) {
            openPopover = null
            savedMenuOpen = false
            void handle.update()
          }
        }
      }
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && (openPopover !== null || savedMenuOpen)) {
          openPopover = null
          savedMenuOpen = false
          void handle.update()
        }
      }

      window.addEventListener('workbench:hh-uploaded', onUploaded, { signal: handle.signal })
      window.addEventListener('popstate', onPopState, { signal: handle.signal })
      document.addEventListener('pointerdown', onPointerDown, { signal: handle.signal })
      document.addEventListener('keydown', onKeyDown, { signal: handle.signal })
    })

    return () => {
      if (handle.props.subpage !== lastPropSubpage) {
        lastPropSubpage = handle.props.subpage
        sectionOverride = null
      }
      const sec = currentSection()

      return (
        <section
          id="analyze"
          data-view="analyze"
          class="rw-workspace-with-rail flex flex-1 bg-background-default"
          aria-label="牌谱分析"
          mix={ref((el) => {
            rootEl = el
          })}
        >
          {/* Persistent Left Icon Rail (72px) — keep exact class="rw-left-rail" */}
          <nav class="rw-left-rail" aria-label="分析功能导航">
            {RAIL_ITEMS.map((item) => {
              const href = item.href()
              const active = sec === item.id
              return (
                <a
                  key={item.id}
                  href={href}
                  class="rw-rail-item"
                  aria-current={active ? 'page' : undefined}
                  mix={on('click', (e) => {
                    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
                    e.preventDefault()
                    navigateToSection(item.id, href)
                  })}
                >
                  <WorkbenchIcon name={item.icon} />
                  <span>{item.label}</span>
                  {item.badge ? <span class="rw-badge-new">{item.badge}</span> : null}
                </a>
              )
            })}
          </nav>

          {/* Main Right Content */}
          <div class="rw-workspace-main flex min-w-0 flex-1 flex-col gap-3 p-4">
            {/* Top Toolbar: Format Tabs + Aggregated Reports + Upload Trigger */}
            <div class="flex flex-wrap items-center justify-between gap-2.5">
              <div class="flex flex-wrap items-center gap-2.5">
                <div class="rw-toggle-group" role="group" aria-label="赛制切换">
                  {(
                    [
                      ['all', '全部', 'ALL'],
                      ['CASH', 'Cash', 'CASH'],
                      ['TOURNAMENT', 'MTT', 'TOURNAMENT'],
                      ['RIVERBENCH', 'RiverBench', 'RIVERBENCH'],
                    ] as ReadonlyArray<readonly [FormatGroup, string, string]>
                  ).map(([id, label, tst]) => (
                    <button
                      key={id}
                      type="button"
                      class="rw-toggle-btn"
                      data-tst={tst}
                      aria-pressed={filters.formatGroup === id}
                      mix={on('click', () => {
                        filters = { ...filters, formatGroup: id }
                        void applyFiltersEverywhere()
                      })}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <a
                  href={routes.analyze.reportsStat.href({ group: 'general', street: 'preflop', stat: 'VPIP' })}
                  class="rw-btn rw-btn-md rw-btn-secondary"
                  mix={on('click', (e) => {
                    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
                    e.preventDefault()
                    navigateToSection(
                      'reports',
                      routes.analyze.reportsStat.href({ group: 'general', street: 'preflop', stat: 'VPIP' }),
                    )
                  })}
                >
                  <span class="inline-flex h-4 w-4">
                    <WorkbenchIcon name="gtoReports" />
                  </span>
                  <span>聚合报告</span>
                </a>
              </div>

              <div class="flex items-center gap-2">
                {statusBanner ? (
                  <span role="status" class="text-[12px] text-primary-main">
                    {statusBanner}
                  </span>
                ) : null}
                <button
                  type="button"
                  class="rw-btn rw-btn-md rw-btn-primary"
                  data-tst="analyze-upload-trigger"
                  mix={on('click', () => {
                    window.dispatchEvent(new CustomEvent('workbench:open-upload'))
                  })}
                >
                  <span class="inline-flex h-4 w-4">
                    <WorkbenchIcon name="upload" />
                  </span>
                  <span>上传手牌历史</span>
                </button>
              </div>
            </div>

            {/* 6 Filter Popovers + Saved Filters (shown on Hands / Results / Stats) */}
            {sec !== 'uploads' && sec !== 'reports' ? (
              <AnalyzeFilterBar
                filters={filters}
                openPopover={openPopover}
                totalMatched={
                  sec === 'results'
                    ? (resultsData?.handsCount ?? handsTotal)
                    : sec === 'stats'
                      ? (statsData?.handsCount ?? handsTotal)
                      : handsTotal
                }
                savedFilters={savedFilters}
                savedMenuOpen={savedMenuOpen}
                savingFilter={savingFilter}
                onTogglePopover={(id) => {
                  savedMenuOpen = false
                  openPopover = openPopover === id ? null : id
                  void handle.update()
                }}
                onClosePopovers={() => {
                  openPopover = null
                  void handle.update()
                }}
                onChangeFilters={(updater, applyNow = false) => {
                  filters = updater(filters)
                  if (applyNow) {
                    void applyFiltersEverywhere()
                  } else {
                    void handle.update()
                  }
                }}
                onApplyFilters={() => {
                  void applyFiltersEverywhere()
                }}
                onResetFilters={() => {
                  filters = createDefaultFilterState()
                  void applyFiltersEverywhere()
                }}
                onToggleSavedMenu={() => {
                  openPopover = null
                  savedMenuOpen = !savedMenuOpen
                  void handle.update()
                }}
                onSaveFilter={(name) => {
                  void handleSaveFilter(name)
                }}
                onLoadSavedFilter={(item) => handleLoadSavedFilter(item)}
                onDeleteSavedFilter={(id) => {
                  void handleDeleteSavedFilter(id)
                }}
              />
            ) : null}

            {/* Active Workspace View */}
            {sec === 'hands' ? (
              <HandsTableView
                rows={handsRows}
                total={handsTotal}
                loading={loadingHands}
                importingDemo={importingDemo}
                columns={columns}
                visibleColumnKeys={visibleColumnKeys}
                sortBy={sortBy}
                sortDir={sortDir}
                density={density}
                page={page}
                pageSize={PAGE_SIZE}
                savingNote={savingNote}
                onSort={(key) => {
                  if (sortBy === key) {
                    sortDir = sortDir === 'desc' ? 'asc' : 'desc'
                  } else {
                    sortBy = key
                    sortDir = 'desc'
                  }
                  page = 1
                  void loadHands()
                }}
                onToggleDensity={() => {
                  density = density === 'normal' ? 'compact' : 'normal'
                  try {
                    window.localStorage.setItem(DENSITY_STORAGE_KEY, density)
                  } catch {}
                  void handle.update()
                }}
                onToggleColumn={(key) => {
                  if (visibleColumnKeys.includes(key)) {
                    if (visibleColumnKeys.length > 1) {
                      visibleColumnKeys = visibleColumnKeys.filter((k) => k !== key)
                    }
                  } else {
                    visibleColumnKeys = columns
                      .map((c) => c.key)
                      .filter((k) => k === key || visibleColumnKeys.includes(k))
                  }
                  persistColumns()
                  void handle.update()
                }}
                onReorderColumn={(fromKey, toKey) => {
                  const fromIdx = columns.findIndex((c) => c.key === fromKey)
                  const toIdx = columns.findIndex((c) => c.key === toKey)
                  if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return
                  const next = [...columns]
                  const [moved] = next.splice(fromIdx, 1)
                  next.splice(toIdx, 0, moved!)
                  columns = next
                  visibleColumnKeys = next.map((c) => c.key).filter((k) => visibleColumnKeys.includes(k))
                  persistColumns()
                  void handle.update()
                }}
                onMoveColumnStep={(key, delta) => {
                  const idx = columns.findIndex((c) => c.key === key)
                  const target = idx + delta
                  if (idx < 0 || target < 0 || target >= columns.length) return
                  const next = [...columns]
                  ;[next[idx], next[target]] = [next[target]!, next[idx]!]
                  columns = next
                  visibleColumnKeys = next.map((c) => c.key).filter((k) => visibleColumnKeys.includes(k))
                  persistColumns()
                  void handle.update()
                }}
                onResetColumns={() => {
                  columns = [...DEFAULT_COLUMNS]
                  visibleColumnKeys = DEFAULT_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.key)
                  persistColumns()
                  void handle.update()
                }}
                onPageChange={(nextPage) => {
                  page = nextPage
                  void loadHands()
                }}
                onOpenReplay={(hand) => {
                  replayHand = hand
                  void handle.update()
                }}
                onSaveNoteTag={handleSaveNoteTag}
                onImportDemo={() => {
                  void handleImportDemo()
                }}
              />
            ) : sec === 'results' ? (
              <ResultsView
                data={resultsData}
                loading={loadingResults}
                importingDemo={importingDemo}
                onOpenReplay={(hand) => {
                  replayHand = hand
                  void handle.update()
                }}
                onImportDemo={() => {
                  void handleImportDemo()
                }}
              />
            ) : sec === 'stats' ? (
              <StatsView
                data={statsData}
                loading={loadingStats}
                importingDemo={importingDemo}
                onImportDemo={() => {
                  void handleImportDemo()
                }}
              />
            ) : sec === 'reports' ? (
              <ReportsView
                metrics={reportMetrics}
                loading={loadingReports}
                streetFilter={reportStreet}
                diffFilter={reportDiff}
                valuesMode={reportValues}
                formatFilter={reportFormat}
                selectedStatKey={reportStatKey}
                onChangeFilter={(next) => {
                  if (next.street !== undefined) reportStreet = next.street
                  if (next.diff !== undefined) reportDiff = next.diff
                  if (next.values !== undefined) reportValues = next.values
                  if (next.format !== undefined) reportFormat = next.format
                  if (next.statKey !== undefined) {
                    reportStatKey = next.statKey
                    if (typeof window !== 'undefined') {
                      const nextStreet =
                        reportStreet === 'all' ? 'preflop' : reportStreet
                      const nextHref = routes.analyze.reportsStat.href({
                        group: 'general',
                        street: nextStreet,
                        stat: reportStatKey,
                      })
                      window.history.replaceState(null, '', nextHref)
                    }
                  }
                  if (
                    next.street !== undefined ||
                    next.diff !== undefined ||
                    next.format !== undefined
                  ) {
                    void loadReports()
                  } else {
                    void handle.update()
                  }
                }}
              />
            ) : (
              <UploadsView
                batches={batches}
                quota={quota}
                loading={loadingUploads}
                uploading={uploading}
                uploadMessage={uploadMessage}
                uploadError={uploadError}
                onUploadFiles={handleUploadFiles}
                onUploadText={handleUploadText}
                onDeleteBatch={handleDeleteBatch}
                onViewBatchHands={(batchId) => {
                  filters = { ...filters, batchId }
                  page = 1
                  navigateToSection('hands', `${routes.analyze.v4Hands.href({ tab: 'table' })}?batchId=${encodeURIComponent(batchId)}`)
                }}
                onImportDemo={() => {
                  void handleImportDemo()
                }}
              />
            )}
          </div>

          {/* Step-by-Step Recorded Hand Replay Drawer */}
          <HandReplayDrawer
            hand={replayHand}
            savingNote={savingNote}
            onClose={() => {
              replayHand = null
              void handle.update()
            }}
            onSaveNoteTag={handleSaveNoteTag}
          />
        </section>
      )
    }
  },
)
