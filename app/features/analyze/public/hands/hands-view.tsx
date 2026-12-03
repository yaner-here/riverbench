import type { Handle, Dispatched } from 'remix/component'
import type { SortKey } from '../filters/filter-state.ts'
import { buildHandsCsv } from './export-csv.ts'
import { DEFAULT_COLUMNS, type HandColumnDef } from './hand-columns.ts'
import { HandsTableContent } from './table-content.tsx'
import { HandsTableToolbar } from './toolbar.tsx'
import type { HandHistoryRecord } from '../../../../data/public/hand-history-types.ts'

export interface HandsTableViewProps {
  rows: HandHistoryRecord[]
  total: number
  loading: boolean
  importingDemo: boolean
  columns: HandColumnDef[]
  visibleColumnKeys: string[]
  sortBy: SortKey
  sortDir: 'asc' | 'desc'
  density: 'compact' | 'normal'
  page: number
  pageSize: number
  savingNote: boolean
  summaryTotals?: { avgEvLossBb: number; netWonBb: number } | null
  onSort: (key: SortKey) => void
  onToggleDensity: () => void
  onToggleColumn: (key: string) => void
  onReorderColumn: (fromKey: string, toKey: string) => void
  onMoveColumnStep: (key: string, delta: -1 | 1) => void
  onResetColumns: () => void
  onPageChange: (nextPage: number) => void
  onOpenReplay: (hand: HandHistoryRecord) => void
  onSaveNoteTag: (handId: string, patch: { note?: string; tag?: string; tagColor?: string }) => Promise<boolean | void>
  onExportCsv?: () => void
  cfrBatchStatus?: string
  onBatchBrowserCfr?: () => void
  onImportDemo: () => void
}

export function HandsTableView(handle: Handle<HandsTableViewProps>) {
  let colMenuOpen = false
  let colBtnEl: HTMLButtonElement | undefined
  let colMenuEl: HTMLDivElement | undefined
  let draggingColKey: string | null = null
  let editingHandId: string | null = null
  let editTag = ''
  let editTagColor = ''
  let editNote = ''

  handle.queueTask(() => {
    if (handle.signal.aborted || typeof document === 'undefined') return
    const onDocKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && colMenuOpen) {
        const shouldRestoreFocus =
          e.target instanceof Node && Boolean(colMenuEl?.contains(e.target) || colBtnEl?.contains(e.target))
        colMenuOpen = false
        void handle.update()
        if (shouldRestoreFocus) colBtnEl?.focus()
      }
    }
    document.addEventListener('keydown', onDocKeyDown, { signal: handle.signal })
  })

  const triggerCsvExport = (rows: HandHistoryRecord[]) => {
    if (!rows.length || typeof URL === 'undefined' || typeof document === 'undefined') return
    const csv = buildHandsCsv(rows)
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
  }

  return () => {
    const {
      rows,
      total,
      loading,
      importingDemo,
      columns,
      visibleColumnKeys,
      sortBy,
      sortDir,
      density,
      page,
      pageSize,
      savingNote,
      summaryTotals,
      onSort,
      onToggleDensity,
      onToggleColumn,
      onReorderColumn,
      onMoveColumnStep,
      onResetColumns,
      onPageChange,
      onOpenReplay,
      onSaveNoteTag,
      onExportCsv,
      cfrBatchStatus,
      onBatchBrowserCfr,
      onImportDemo,
    } = handle.props

    const activeCols = visibleColumnKeys
      .map((k) => columns.find((c) => c.key === k) ?? DEFAULT_COLUMNS.find((c) => c.key === k))
      .filter((c): c is HandColumnDef => Boolean(c))

    const avgEvLoss = summaryTotals
      ? summaryTotals.avgEvLossBb.toFixed(2)
      : rows.length
        ? (rows.reduce((s, r) => s + r.evLossBb, 0) / rows.length).toFixed(2)
        : '0.00'
    const netBb = summaryTotals
      ? summaryTotals.netWonBb.toFixed(2)
      : rows.reduce((s, r) => s + r.winLossBb, 0).toFixed(2)
    const totalPages = Math.max(1, Math.ceil(total / pageSize))
    const cellPad = density === 'compact' ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2.5 text-[12px]'

    const onToggleColumnMenu = () => {
      colMenuOpen = !colMenuOpen
      void handle.update()
    }
    const onDraggingColKeyDrop = (col: HandColumnDef, e: Dispatched<DragEvent, HTMLDivElement>) => {
      e.preventDefault()
      if (draggingColKey && draggingColKey !== col.key) {
        onReorderColumn(draggingColKey, col.key)
      }
      draggingColKey = null
    }
    const onCloseColumnMenu = () => {
      colMenuOpen = false
      void handle.update()
    }
    const onToggleNoteEditor = (isEditing: boolean, r: HandHistoryRecord) => {
      if (isEditing) {
        editingHandId = null
      } else {
        editingHandId = r.id
        editTag = r.tag
        editTagColor = r.tagColor
        editNote = r.note
      }
      void handle.update()
    }
    const onEditTagColorClick = (tc: { id: string; label: string; hex: string; }) => {
      editTagColor = editTagColor === tc.id ? '' : tc.id
      void handle.update()
    }
    const onEditTagInput = (e: Dispatched<Event, HTMLInputElement>) => {
      editTag = e.currentTarget.value
      void handle.update()
    }
    const onEditNoteInput = (e: Dispatched<Event, HTMLInputElement>) => {
      editNote = e.currentTarget.value
      void handle.update()
    }
    const onSaveNote = async (r: HandHistoryRecord) => {
      const saved = await onSaveNoteTag(r.id, {
        note: editNote,
        tag: editTag,
        tagColor: editTagColor,
      })
      if (saved !== false) {
        editingHandId = null
      }
      void handle.update()
    }
    const onCancelNote = () => {
      editingHandId = null
      void handle.update()
    }

    return (
      <div class="flex flex-col gap-3">
        {/* Summary Bar */}
        <HandsTableToolbar
          total={total}
          avgEvLoss={avgEvLoss}
          netBb={netBb}
          colMenuOpen={colMenuOpen}
          activeCols={activeCols}
          columns={columns}
          visibleColumnKeys={visibleColumnKeys}
          onToggleColumn={onToggleColumn}
          onMoveColumnStep={onMoveColumnStep}
          onResetColumns={onResetColumns}
          density={density}
          onToggleDensity={onToggleDensity}
          onBatchBrowserCfr={onBatchBrowserCfr}
          cfrBatchStatus={cfrBatchStatus}
          rows={rows}
          onExportCsv={onExportCsv}
          triggerCsvExport={triggerCsvExport}
          page={page}
          onPageChange={onPageChange}
          totalPages={totalPages}
          setColumnButtonRef={(el) => {
            colBtnEl = el
          }}
          onToggleColumnMenu={onToggleColumnMenu}
          setColumnMenuRef={(el) => {
            colMenuEl = el
          }}
          onDraggingColKeyDragstart={(col) => {
            draggingColKey = col.key
          }}
          onDraggingColKeyDrop={onDraggingColKeyDrop}
          onCloseColumnMenu={onCloseColumnMenu}
        />

        {/* Hands Table */}
        <HandsTableContent
          activeCols={activeCols}
          sortBy={sortBy}
          cellPad={cellPad}
          onSort={onSort}
          sortDir={sortDir}
          loading={loading}
          rows={rows}
          importingDemo={importingDemo}
          onImportDemo={onImportDemo}
          editingHandId={editingHandId}
          onOpenReplay={onOpenReplay}
          editTagColor={editTagColor}
          editTag={editTag}
          editNote={editNote}
          savingNote={savingNote}
          onToggleNoteEditor={onToggleNoteEditor}
          onEditTagColorClick={onEditTagColorClick}
          onEditTagInput={onEditTagInput}
          onEditNoteInput={onEditNoteInput}
          onSaveNote={onSaveNote}
          onCancelNote={onCancelNote}
        />
      </div>
    )
  }
}
