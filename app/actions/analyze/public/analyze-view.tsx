import { clientEntry, on } from 'remix/component'
import type { Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import { WorkbenchIcon, type IconName } from '../../../ui/public/icons.tsx'
import { gradeHandWithBrowserCfr, isCfrAbortError } from './analyze-browser-cfr.ts'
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
  buildApiFilterPayload,
  buildHandsCsv,
  createDefaultFilterState,
  parseHandGrading,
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
    id: 'reports',
    label: '分析报告',
    icon: 'gtoReports',
    href: () => routes.analyze.section.href({ section: 'reports' }),
    badge: '新的',
  },
  { id: 'uploads', label: '上传', icon: 'uploads', href: () => routes.analyze.v4UploadsAll.href() },
]

function normalizeAnalyzeSection(raw: string | undefined): AnalyzeSection {
  if (raw === 'uploads') return 'uploads'
  if (raw === 'results' || raw === 'stats' || raw === 'reports') return 'reports'
  return 'hands'
}

function parseSectionFromLocation(pathname: string): AnalyzeSection | null {
  if (
    pathname.startsWith('/analyze/v4/hands/results') ||
    pathname === '/analyze/results' ||
    pathname.startsWith('/analyze/v4/hands/stats') ||
    pathname === '/analyze/stats' ||
    pathname.startsWith('/analyze/reports')
  ) {
    return 'reports'
  }
  if (pathname.startsWith('/analyze/v4/uploads') || pathname === '/analyze/uploads') return 'uploads'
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
    const rawStreet = parts[3]
    const street =
      rawStreet === 'all' || rawStreet === 'preflop' || rawStreet === 'flop' || rawStreet === 'turn' || rawStreet === 'river'
        ? rawStreet
        : undefined
    const stat = parts[4]
    return { street, statKey: stat || 'VPIP' }
  }
  return {}
}

export const AnalyzePage = clientEntry(
  import.meta.url,
  function AnalyzePage(handle: Handle<{ active?: boolean; subpage?: string }>) {
    let sectionOverride: AnalyzeSection | null = null
    let lastPropSubpage: string | undefined

    let filters: AnalyzeFilterState = createDefaultFilterState()
    let draftFilters: AnalyzeFilterState = createDefaultFilterState()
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
    let handsSummaryTotals: { avgEvLossBb: number; netWonBb: number } | null = null
    let loadingHands = false
    let handsSeq = 0
    let resultsSeq = 0
    let statsSeq = 0
    let uploadsSeq = 0
    let reportsSeq = 0
    let skipNextUploadEvent = false

    let resultsData: HandResultsData | null = null
    let loadingResults = false
    let resultsDrillClass = ''
    let resultsDrillHands: HandHistoryRow[] | null = null
    let loadingResultsDrill = false
    let resultsDrillSeq = 0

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
    let solvingHandId: string | null = null
    let cfrProgressPct = 0
    let cfrBatchStatus = ''
    let cfrAbortController: AbortController | null = null

    const currentSection = (): AnalyzeSection => {
      if (sectionOverride) return sectionOverride
      return normalizeAnalyzeSection(handle.props.subpage)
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

    const cloneFilterState = (src: AnalyzeFilterState): AnalyzeFilterState => ({
      ...src,
      streets: [...src.streets],
      potTypes: [...src.potTypes],
      heroPreflopActions: [...src.heroPreflopActions],
      heroPositions: [...src.heroPositions],
      villainPositions: [...src.villainPositions],
      aggression: [...src.aggression],
      effStackBuckets: [...src.effStackBuckets],
      gtoResults: [...src.gtoResults],
      statuses: [...src.statuses],
      handClasses: [...src.handClasses],
      sites: [...src.sites],
      playersCounts: [...src.playersCounts],
      formats: [...src.formats],
      tagColors: [...src.tagColors],
    })

    const syncBatchIdInUrl = (batchId: string) => {
      if (typeof window === 'undefined') return
      const url = new URL(window.location.href)
      if (batchId) url.searchParams.set('batchId', batchId)
      else url.searchParams.delete('batchId')
      const next = `${url.pathname}${url.search}${url.hash}`
      if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
        window.history.replaceState(null, '', next)
      }
    }

    const loadHands = async () => {
      const seq = ++handsSeq
      loadingHands = true
      void handle.update()
      try {
        const body = buildApiFilterPayload(filters, {
          sortBy,
          sortDir,
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        })
        const res = await fetchJson<{
          rows: HandHistoryRow[]
          total: number
          summary?: { avgEvLossBb: number; netWonBb: number }
        }>(routes.workbenchApi.hhHandsQuery.href(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        if (seq !== handsSeq || handle.signal.aborted) return
        handsRows = res.rows ?? []
        handsTotal = res.total ?? handsRows.length
        const totalPages = Math.max(1, Math.ceil(handsTotal / PAGE_SIZE))
        if (page > totalPages) {
          page = totalPages
          void loadHands()
          return
        }
        if (res.summary) {
          handsSummaryTotals = res.summary
        } else {
          handsSummaryTotals = handsRows.length
            ? {
                avgEvLossBb: handsRows.reduce((s, r) => s + r.evLossBb, 0) / handsRows.length,
                netWonBb: handsRows.reduce((s, r) => s + r.winLossBb, 0),
              }
            : { avgEvLossBb: 0, netWonBb: 0 }
        }
      } catch {
        if (seq !== handsSeq || handle.signal.aborted) return
        handsRows = []
        handsTotal = 0
        handsSummaryTotals = null
      } finally {
        if (seq === handsSeq && !handle.signal.aborted) {
          loadingHands = false
          void handle.update()
        }
      }
    }

    const handleExportAllFilteredCsv = async () => {
      if (typeof URL === 'undefined' || typeof document === 'undefined') return
      try {
        const body = buildApiFilterPayload(filters, {
          sortBy,
          sortDir,
          limit: 5000,
          offset: 0,
        })
        const res = await fetchJson<{ rows: HandHistoryRow[] }>(routes.workbenchApi.hhHandsQuery.href(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        const rowsToExport = res.rows?.length ? res.rows : handsRows
        if (!rowsToExport.length) return
        const csv = buildHandsCsv(rowsToExport)
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = 'analyze-hands.csv'
        document.body.append(link)
        try {
          link.click()
        } finally {
          link.remove()
          setTimeout(() => URL.revokeObjectURL(url), 1000)
        }
      } catch {
        statusBanner = '导出 CSV 失败，请稍后重试。'
        void handle.update()
      }
    }

    const loadResults = async () => {
      const seq = ++resultsSeq
      loadingResults = true
      resultsDrillClass = ''
      resultsDrillHands = null
      void handle.update()
      try {
        const body = buildApiFilterPayload(filters)
        const res = await fetchJson<HandResultsData>(routes.workbenchApi.hhHandsResults.href(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        if (seq !== resultsSeq || handle.signal.aborted) return
        resultsData = res
      } catch {
        if (seq !== resultsSeq || handle.signal.aborted) return
        resultsData = null
      } finally {
        if (seq === resultsSeq && !handle.signal.aborted) {
          loadingResults = false
          void handle.update()
        }
      }
    }

    const loadResultsDrillHands = async (handClass: string) => {
      resultsDrillClass = handClass
      const seq = ++resultsDrillSeq
      if (!handClass) {
        resultsDrillHands = null
        loadingResultsDrill = false
        void handle.update()
        return
      }
      loadingResultsDrill = true
      void handle.update()
      try {
        const scoped = cloneFilterState(filters)
        scoped.handClasses = [handClass]
        const res = await fetchJson<{ rows: HandHistoryRow[] }>(routes.workbenchApi.hhHandsQuery.href(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(buildApiFilterPayload(scoped, { sortBy: 'playedAt', sortDir: 'desc', limit: 500, offset: 0 })),
        })
        if (seq !== resultsDrillSeq || handle.signal.aborted) return
        resultsDrillHands = res.rows ?? []
      } catch {
        if (seq !== resultsDrillSeq || handle.signal.aborted) return
        resultsDrillHands = []
      } finally {
        if (seq === resultsDrillSeq && !handle.signal.aborted) {
          loadingResultsDrill = false
          void handle.update()
        }
      }
    }

    const openReplayById = async (handId: string) => {
      const existing =
        handsRows.find((h) => h.id === handId) ??
        resultsData?.recentHands.find((h) => h.id === handId) ??
        resultsDrillHands?.find((h) => h.id === handId)
      if (existing) {
        replayHand = existing
        void handle.update()
        return
      }
      try {
        const hand = await fetchJson<HandHistoryRow>(routes.workbenchApi.hhHandGet.href({ id: handId }))
        if (handle.signal.aborted) return
        replayHand = hand
        void handle.update()
      } catch {
        statusBanner = '加载该手牌详情失败。'
        void handle.update()
      }
    }

    const loadStats = async () => {
      const seq = ++statsSeq
      loadingStats = true
      void handle.update()
      try {
        const body = buildApiFilterPayload(filters)
        const res = await fetchJson<HandStatsData>(routes.workbenchApi.hhHandStatistics.href(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        if (seq !== statsSeq || handle.signal.aborted) return
        statsData = res
      } catch {
        if (seq !== statsSeq || handle.signal.aborted) return
        statsData = null
      } finally {
        if (seq === statsSeq && !handle.signal.aborted) {
          loadingStats = false
          void handle.update()
        }
      }
    }

    const loadUploadsAndQuota = async () => {
      const seq = ++uploadsSeq
      loadingUploads = true
      void handle.update()
      try {
        const [batchRes, quotaRes] = await Promise.all([
          fetchJson<{ results: AnalysisBatchRow[]; quota: QuotaSummary }>(routes.workbenchApi.hhBatchesList.href()),
          fetchJson<QuotaSummary>(routes.workbenchApi.hhQuota.href()),
        ])
        if (seq !== uploadsSeq || handle.signal.aborted) return
        batches = batchRes.results ?? []
        quota = quotaRes ?? batchRes.quota ?? null
      } catch {
        if (seq !== uploadsSeq || handle.signal.aborted) return
        batches = []
      } finally {
        if (seq === uploadsSeq && !handle.signal.aborted) {
          loadingUploads = false
          void handle.update()
        }
      }
    }

    const loadReports = async () => {
      const seq = ++reportsSeq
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
            filter: buildApiFilterPayload(filters),
          }),
        })
        if (seq !== reportsSeq || handle.signal.aborted) return
        reportMetrics = res.metrics ?? []
        if (reportMetrics.length > 0 && !reportMetrics.some((m) => m.statKey === reportStatKey)) {
          reportStatKey = reportMetrics[0]!.statKey
        }
      } catch {
        if (seq !== reportsSeq || handle.signal.aborted) return
        reportMetrics = []
      } finally {
        if (seq === reportsSeq && !handle.signal.aborted) {
          loadingReports = false
          void handle.update()
        }
      }
    }

    const loadUnifiedReports = () => Promise.all([loadResults(), loadStats(), loadReports()])

    const refreshCurrentAndShared = async () => {
      const sec = currentSection()
      const tasks: Promise<unknown>[] = [loadUploadsAndQuota()]
      if (sec === 'hands') tasks.push(loadHands())
      else if (sec === 'reports') tasks.push(loadUnifiedReports())
      await Promise.all(tasks)
    }

    const applyFiltersEverywhere = async () => {
      openPopover = null
      page = 1
      void handle.update()
      const sec = currentSection()
      if (sec === 'hands') {
        await loadHands()
      } else if (sec === 'reports') {
        await loadUnifiedReports()
      }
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
      else if (sec === 'reports') void loadUnifiedReports()
      else if (sec === 'uploads') void loadUploadsAndQuota()
    }

    const handleImportDemo = async () => {
      if (importingDemo || uploading) return
      importingDemo = true
      uploading = true
      uploadError = ''
      uploadMessage = ''
      void handle.update()
      let totalAdded = 0
      let skippedDuplicates = 0
      try {
        for (const demo of DEMO_BATCHES) {
          const res = await fetch(routes.workbenchApi.hhUpload.href(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: demo.text, filename: demo.filename, source: demo.source }),
          })
          const data = (await res.json().catch(() => ({}))) as {
            hands?: HandHistoryRow[]
            duplicateCount?: number
            error?: string
          }
          if (res.status === 409) {
            skippedDuplicates += data.duplicateCount ?? 0
            continue
          }
          if (!res.ok) {
            throw new Error(data.error || `HTTP ${res.status}`)
          }
          totalAdded += data.hands?.length ?? 0
          skippedDuplicates += data.duplicateCount ?? 0
        }
        if (totalAdded > 0) {
          uploadMessage = `成功导入 ${totalAdded} 手多平台示例手牌（PokerStars / GGPoker / RiverBench）${skippedDuplicates > 0 ? `，已跳过 ${skippedDuplicates} 手重复` : ''}。`
          statusBanner = uploadMessage
        } else if (skippedDuplicates > 0) {
          uploadMessage = `示例手牌已全部在分析库中（已跳过 ${skippedDuplicates} 手重复）。`
          statusBanner = uploadMessage
        }
      } catch (err) {
        uploadError = err instanceof Error ? err.message : '示例手牌导入失败。'
      } finally {
        if (totalAdded > 0) {
          skipNextUploadEvent = true
          window.dispatchEvent(new CustomEvent('rwb:hh-uploaded', { detail: { count: totalAdded } }))
          window.dispatchEvent(new CustomEvent('rwb:hh-quota-refresh'))
          await refreshCurrentAndShared()
        }
        importingDemo = false
        uploading = false
        void handle.update()
      }
    }

    const handleUploadFiles = async (files: FileList | File[], source?: string) => {
      if (uploading) return
      uploading = true
      uploadError = ''
      uploadMessage = ''
      void handle.update()
      try {
        const fd = new FormData()
        for (const f of Array.from(files)) fd.append('files', f)
        if (source) fd.set('source', source)
        const res = await fetchJson<{
          batch: AnalysisBatchRow
          hands: HandHistoryRow[]
          warnings?: string[]
          duplicateCount?: number
        }>(routes.workbenchApi.hhUpload.href(), { method: 'POST', body: fd })
        const dupNote = res.duplicateCount ? `，跳过 ${res.duplicateCount} 手重复` : ''
        uploadMessage = `已上传 ${res.batch.filename}（${res.hands.length} 手牌，来源 ${res.batch.source}${dupNote}）。`
        skipNextUploadEvent = true
        window.dispatchEvent(new CustomEvent('rwb:hh-uploaded', { detail: { batchId: res.batch.id } }))
        window.dispatchEvent(new CustomEvent('rwb:hh-quota-refresh'))
        await refreshCurrentAndShared()
      } catch (err) {
        uploadError = err instanceof Error ? err.message : '上传文件失败。'
      } finally {
        uploading = false
        void handle.update()
      }
    }

    const handleUploadText = async (text: string, filename: string, source?: string): Promise<boolean> => {
      if (uploading) return false
      uploading = true
      uploadError = ''
      uploadMessage = ''
      void handle.update()
      try {
        const res = await fetchJson<{
          batch: AnalysisBatchRow
          hands: HandHistoryRow[]
          duplicateCount?: number
        }>(routes.workbenchApi.hhUpload.href(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, filename, ...(source ? { source } : {}) }),
        })
        const dupNote = res.duplicateCount ? `，跳过 ${res.duplicateCount} 手重复` : ''
        uploadMessage = `已导入 ${res.batch.filename}（${res.hands.length} 手牌，来源 ${res.batch.source}${dupNote}）。`
        skipNextUploadEvent = true
        window.dispatchEvent(new CustomEvent('rwb:hh-uploaded', { detail: { batchId: res.batch.id } }))
        window.dispatchEvent(new CustomEvent('rwb:hh-quota-refresh'))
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
        if (filters.batchId === batchId) {
          filters = { ...filters, batchId: '' }
          draftFilters = { ...draftFilters, batchId: '' }
          syncBatchIdInUrl('')
        }
        if (replayHand?.batchId === batchId) {
          replayHand = null
        }
        uploadMessage = '已删除分析批次及关联手牌。'
        window.dispatchEvent(new CustomEvent('rwb:hh-quota-refresh'))
        await refreshCurrentAndShared()
      } catch (err) {
        uploadError = err instanceof Error ? err.message : '删除批次失败。'
        void handle.update()
      }
    }

    const cancelBrowserCfr = () => {
      cfrAbortController?.abort()
      cfrAbortController = null
      solvingHandId = null
      cfrProgressPct = 0
      cfrBatchStatus = ''
      void handle.update()
    }

    const applyUpdatedHand = (updated: HandHistoryRow) => {
      handsRows = handsRows.map((h) => (h.id === updated.id ? updated : h))
      if (resultsData) {
        resultsData = {
          ...resultsData,
          recentHands: resultsData.recentHands.map((h) => (h.id === updated.id ? updated : h)),
        }
      }
      if (resultsDrillHands) {
        resultsDrillHands = resultsDrillHands.map((h) => (h.id === updated.id ? updated : h))
      }
      if (replayHand?.id === updated.id) replayHand = updated
    }

    const handleRunBrowserCfrForHand = async (hand: HandHistoryRow) => {
      cfrAbortController?.abort()
      const ac = new AbortController()
      cfrAbortController = ac
      solvingHandId = hand.id
      cfrProgressPct = 1
      statusBanner = ''
      void handle.update()
      try {
        const graded = await gradeHandWithBrowserCfr(hand, {
          iterations: 240,
          signal: ac.signal,
          onProgress: (pct) => {
            if (solvingHandId === hand.id && !ac.signal.aborted) {
              cfrProgressPct = Math.max(1, Math.min(99, Math.round(pct)))
              void handle.update()
            }
          },
        })
        if (ac.signal.aborted || handle.signal.aborted) return
        if (!graded) {
          statusBanner = '该手牌未进入翻后决策节点，无法运行浏览器翻后 CFR。'
          return
        }
        const saved = await fetchJson<HandHistoryRow>(routes.workbenchApi.hhHandsGrade.href(), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: hand.id, ...graded }),
        })
        if (ac.signal.aborted || handle.signal.aborted) return
        applyUpdatedHand(saved)
        statusBanner = `浏览器 CFR 实算完成：${saved.gtoScore.toFixed(1)}%（EV 损失 ${saved.evLossBb.toFixed(2)} bb）。`
      } catch (err) {
        if (!isCfrAbortError(err)) {
          statusBanner = err instanceof Error ? err.message : '浏览器 CFR 计算失败。'
        }
      } finally {
        if (cfrAbortController === ac) {
          cfrAbortController = null
          solvingHandId = null
          cfrProgressPct = 0
          void handle.update()
        }
      }
    }

    const handleBatchBrowserCfr = async () => {
      if (solvingHandId || cfrBatchStatus) {
        cancelBrowserCfr()
        return
      }
      const targets = handsRows.filter((h) => {
        if (!h.board || h.board.length < 6) return false
        const g = parseHandGrading(h.replayJson)
        return g?.source !== 'browser-cfr'
      })
      if (targets.length === 0) {
        statusBanner = '当前页没有待浏览器 CFR 精算的翻后手牌。'
        void handle.update()
        return
      }
      const ac = new AbortController()
      cfrAbortController = ac
      let done = 0
      try {
        for (const h of targets) {
          if (ac.signal.aborted || handle.signal.aborted) break
          solvingHandId = h.id
          cfrProgressPct = 1
          cfrBatchStatus = `浏览器 CFR (${done + 1}/${targets.length})`
          void handle.update()
          const graded = await gradeHandWithBrowserCfr(h, {
            iterations: 200,
            signal: ac.signal,
            onProgress: (pct) => {
              if (!ac.signal.aborted) {
                cfrProgressPct = Math.round(pct)
                cfrBatchStatus = `浏览器 CFR (${done + 1}/${targets.length} · ${cfrProgressPct}%)`
                void handle.update()
              }
            },
          })
          if (ac.signal.aborted || handle.signal.aborted) break
          if (graded) {
            const saved = await fetchJson<HandHistoryRow>(routes.workbenchApi.hhHandsGrade.href(), {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id: h.id, ...graded }),
            })
            applyUpdatedHand(saved)
            done++
          }
        }
        if (!ac.signal.aborted && done > 0) {
          statusBanner = `已完成 ${done} 手牌的浏览器 Web Worker CFR 实算并保存。`
        }
      } catch (err) {
        if (!isCfrAbortError(err)) {
          statusBanner = err instanceof Error ? err.message : '浏览器 CFR 批量计算中断。'
        }
      } finally {
        if (cfrAbortController === ac) {
          cfrAbortController = null
          solvingHandId = null
          cfrProgressPct = 0
          cfrBatchStatus = ''
          void handle.update()
        }
      }
    }

    const handleSaveNoteTag = async (
      handId: string,
      patch: { note?: string; tag?: string; tagColor?: string },
    ): Promise<boolean> => {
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
        if (resultsDrillHands) {
          resultsDrillHands = resultsDrillHands.map((h) => (h.id === handId ? updated : h))
        }
        if (replayHand?.id === handId) replayHand = updated
        if (filters.tagColors.length > 0 || filters.search.trim() !== '') {
          void applyFiltersEverywhere()
        }
        return true
      } catch (err) {
        statusBanner = err instanceof Error ? err.message : '保存笔记失败。'
        return false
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
        draftFilters = cloneFilterState(filters)
        syncBatchIdInUrl(filters.batchId)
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
      if (repPath.street) reportStreet = repPath.street
      if (repPath.statKey) reportStatKey = repPath.statKey

      const sp = new URLSearchParams(loc.search)
      const qBatch = sp.get('batchId')
      if (qBatch) {
        filters = { ...filters, batchId: qBatch }
        draftFilters = cloneFilterState(filters)
      }

      void loadColumns()
      void loadSavedFilters()
      void refreshCurrentAndShared()

      const onUploaded = () => {
        if (skipNextUploadEvent) {
          skipNextUploadEvent = false
          return
        }
        statusBanner = '检测到新导入手牌，已自动刷新 SQLite 分析视图。'
        void refreshCurrentAndShared()
      }
      const onPopState = () => {
        const parsed = parseSectionFromLocation(window.location.pathname)
        if (parsed) {
          sectionOverride = parsed
        }
        const rep = parseReportParamsFromPath(window.location.pathname)
        if (rep.street) reportStreet = rep.street
        if (rep.statKey) reportStatKey = rep.statKey
        const nextSp = new URLSearchParams(window.location.search)
        const nextBatch = nextSp.get('batchId') ?? ''
        if (nextBatch !== filters.batchId) {
          filters = { ...filters, batchId: nextBatch }
          draftFilters = cloneFilterState(filters)
        }
        void handle.update()
        void refreshCurrentAndShared()
      }
      const onPointerDown = (e: PointerEvent) => {
        if (openPopover === null && !savedMenuOpen) return
        const insidePopoverZone =
          e.target instanceof Element && Boolean(e.target.closest('[data-analyze-popover-zone="true"]'))
        if (!insidePopoverZone) {
          openPopover = null
          draftFilters = cloneFilterState(filters)
          savedMenuOpen = false
          void handle.update()
        }
      }
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && (openPopover !== null || savedMenuOpen)) {
          openPopover = null
          draftFilters = cloneFilterState(filters)
          savedMenuOpen = false
          void handle.update()
        }
      }

      window.addEventListener('rwb:hh-uploaded', onUploaded, { signal: handle.signal })
      window.addEventListener('popstate', onPopState, { signal: handle.signal })
      document.addEventListener('pointerdown', onPointerDown, { signal: handle.signal })
      document.addEventListener('keydown', onKeyDown, { signal: handle.signal })
      handle.signal.addEventListener('abort', () => cfrAbortController?.abort(), { once: true })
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
                        draftFilters = { ...draftFilters, formatGroup: id }
                        reportFormat = ''
                        void applyFiltersEverywhere()
                      })}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <a
                  href={routes.analyze.section.href({ section: 'reports' })}
                  class="rw-btn rw-btn-md rw-btn-secondary"
                  mix={on('click', (e) => {
                    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
                    e.preventDefault()
                    if (sec === 'reports') {
                      document
                        .getElementById('analyze-section-gto-reports')
                        ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    } else {
                      navigateToSection('reports', routes.analyze.section.href({ section: 'reports' }))
                    }
                  })}
                >
                  <span class="inline-flex h-4 w-4">
                    <WorkbenchIcon name="gtoReports" />
                  </span>
                  <span>{sec === 'reports' ? '跳转 GTO 报告' : '分析报告'}</span>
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
                    window.dispatchEvent(new CustomEvent('rwb:open-upload'))
                  })}
                >
                  <span class="inline-flex h-4 w-4">
                    <WorkbenchIcon name="upload" />
                  </span>
                  <span>上传手牌历史</span>
                </button>
              </div>
            </div>

            {/* 6 Filter Popovers + Saved Filters (shown on Hands & Unified Reports) */}
            {sec !== 'uploads' ? (
              <AnalyzeFilterBar
                filters={openPopover ? draftFilters : filters}
                appliedFilters={filters}
                openPopover={openPopover}
                totalMatched={
                  sec === 'reports'
                    ? (resultsData?.handsCount ?? statsData?.handsCount ?? handsTotal)
                    : handsTotal
                }
                savedFilters={savedFilters}
                savedMenuOpen={savedMenuOpen}
                savingFilter={savingFilter}
                onTogglePopover={(id) => {
                  savedMenuOpen = false
                  if (openPopover === id) {
                    openPopover = null
                    draftFilters = cloneFilterState(filters)
                  } else {
                    if (openPopover === null) draftFilters = cloneFilterState(filters)
                    openPopover = id
                  }
                  void handle.update()
                }}
                onClosePopovers={() => {
                  openPopover = null
                  draftFilters = cloneFilterState(filters)
                  void handle.update()
                }}
                onChangeFilters={(updater, applyNow = false) => {
                  draftFilters = updater(draftFilters)
                  if (applyNow) {
                    filters = cloneFilterState(draftFilters)
                    syncBatchIdInUrl(filters.batchId)
                    void applyFiltersEverywhere()
                  } else {
                    void handle.update()
                  }
                }}
                onApplyFilters={() => {
                  filters = cloneFilterState(draftFilters)
                  syncBatchIdInUrl(filters.batchId)
                  void applyFiltersEverywhere()
                }}
                onResetFilters={() => {
                  const keptFormatGroup = filters.formatGroup
                  filters = { ...createDefaultFilterState(), formatGroup: keptFormatGroup }
                  draftFilters = cloneFilterState(filters)
                  syncBatchIdInUrl('')
                  void applyFiltersEverywhere()
                }}
                onToggleSavedMenu={() => {
                  openPopover = null
                  draftFilters = cloneFilterState(filters)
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
                summaryTotals={handsSummaryTotals}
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
                onExportCsv={() => {
                  void handleExportAllFilteredCsv()
                }}
                cfrBatchStatus={cfrBatchStatus}
                onBatchBrowserCfr={() => {
                  void handleBatchBrowserCfr()
                }}
                onImportDemo={() => {
                  void handleImportDemo()
                }}
              />
            ) : sec === 'reports' ? (
              <div data-tst="analyze-unified-reports" class="flex flex-col gap-6">
                {/* Unified Header + Quick Section Anchors */}
                <div class="rw-surface flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-paper-elevation1 px-4 py-3">
                  <div class="flex flex-wrap items-baseline gap-2.5">
                    <h1 class="font-heading text-[18px] font-bold">分析报告 · 结果 / 统计 / GTO 报告</h1>
                    <span class="text-[12px] text-text-secondary tabular-nums">
                      共 {resultsData?.handsCount ?? statsData?.handsCount ?? 0} 手样本
                    </span>
                  </div>
                  <div class="flex flex-wrap items-center gap-1.5" role="navigation" aria-label="分析报告分区跳转">
                    {(
                      [
                        ['analyze-section-results', '结果总览'],
                        ['analyze-section-stats', '统计数据'],
                        ['analyze-section-gto-reports', 'GTO 报告'],
                      ] as const
                    ).map(([anchorId, label]) => (
                      <button
                        key={anchorId}
                        type="button"
                        data-tst={`jump-${anchorId}`}
                        class="rw-btn rw-btn-sm rw-btn-outline"
                        mix={on('click', () => {
                          document.getElementById(anchorId)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                        })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Single unified empty-state CTA when no hands are imported */}
                {(resultsData?.handsCount ?? 0) === 0 &&
                (statsData?.handsCount ?? 0) === 0 &&
                !loadingResults &&
                !loadingStats ? (
                  <div class="rw-surface flex flex-col items-center gap-3 rounded-lg border border-white/10 bg-paper-elevation1 p-7 text-center">
                    <div class="text-[15px] font-semibold">尚无站外手牌分析数据</div>
                    <p class="text-[12px] text-text-secondary">
                      导入手牌历史或一键加载示例手牌，即可在同一页面查看盈亏走势图、13×13 热力图、维度统计与 GTO 偏差报告。
                    </p>
                    <button
                      type="button"
                      class="rw-btn rw-btn-md rw-btn-primary"
                      data-tst="reports-import-demo-btn"
                      disabled={importingDemo}
                      mix={on('click', () => {
                        void handleImportDemo()
                      })}
                    >
                      {importingDemo ? '正在导入…' : '一键导入示例手牌 (Demo Batch)'}
                    </button>
                  </div>
                ) : null}

                {/* Section 1: Results */}
                <section id="analyze-section-results" data-tst="analyze-section-results" class="scroll-mt-4">
                  <ResultsView
                    data={resultsData}
                    loading={loadingResults}
                    importingDemo={importingDemo}
                    embedded
                    selectedHandClass={resultsDrillClass}
                    drillHands={resultsDrillHands}
                    drillLoading={loadingResultsDrill}
                    onSelectHandClass={(hc) => {
                      void loadResultsDrillHands(hc)
                    }}
                    onOpenReplay={(hand) => {
                      replayHand = hand
                      void handle.update()
                    }}
                    onOpenReplayById={(handId) => {
                      void openReplayById(handId)
                    }}
                    onImportDemo={() => {
                      void handleImportDemo()
                    }}
                  />
                </section>

                {/* Section 2: Stats */}
                <section
                  id="analyze-section-stats"
                  data-tst="analyze-section-stats"
                  class="scroll-mt-4 border-t border-white/10 pt-5"
                >
                  <StatsView
                    data={statsData}
                    loading={loadingStats}
                    importingDemo={importingDemo}
                    embedded
                    onImportDemo={() => {
                      void handleImportDemo()
                    }}
                  />
                </section>

                {/* Section 3: GTO Reports */}
                <section
                  id="analyze-section-gto-reports"
                  data-tst="analyze-section-gto-reports"
                  class="scroll-mt-4 border-t border-white/10 pt-5"
                >
                  <ReportsView
                    metrics={reportMetrics}
                    loading={loadingReports}
                    embedded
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
                      if (next.statKey !== undefined) reportStatKey = next.statKey
                      if ((next.street !== undefined || next.statKey !== undefined) && typeof window !== 'undefined') {
                        const nextStreet = reportStreet === 'all' ? 'all' : reportStreet
                        const nextHref = routes.analyze.reportsStat.href({
                          group: 'general',
                          street: nextStreet,
                          stat: reportStatKey,
                        })
                        window.history.replaceState(null, '', nextHref)
                      }
                      if (next.street !== undefined || next.diff !== undefined || next.format !== undefined) {
                        void loadReports()
                      } else {
                        void handle.update()
                      }
                    }}
                  />
                </section>
              </div>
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
                  draftFilters = cloneFilterState(filters)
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
            solvingCfr={Boolean(replayHand && solvingHandId === replayHand.id)}
            cfrProgressPct={cfrProgressPct}
            onRunBrowserCfr={(hand) => {
              void handleRunBrowserCfrForHand(hand)
            }}
            onCancelBrowserCfr={cancelBrowserCfr}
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
