import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { analyzeCopy } from './analyze-copy.ts'
import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { closeTopLayerDialog } from '../../../ui/public/dialog-utils.ts'
import { type QuotaSummary } from './analyze-types.ts'
import { UploadsDropzone, UploadBatchFilters, UploadBatchList, UploadPasteDialog } from './analyze-upload-ui.tsx'
import type { AnalysisBatchRecord } from '../../../data/public/hand-history-types.ts'

export interface UploadsViewProps {
  batches: AnalysisBatchRecord[]
  quota: QuotaSummary | null
  loading: boolean
  uploading: boolean
  uploadMessage: string
  uploadError: string
  onUploadFiles: (files: FileList | File[], source?: string) => Promise<void>
  onUploadText: (text: string, filename: string, source?: string) => Promise<boolean>
  onDeleteBatch: (batchId: string) => Promise<void>
  onViewBatchHands: (batchId: string) => void
  onImportDemo: () => void
}

export function UploadsView(handle: Handle<UploadsViewProps>) {
  let statusFilter: '全部' | '已分析' | '正在处理' | '错误' = '全部'
  let sourceFilter = '所有'
  let dragActive = false
  let localDropError = false
  let pasteDialog: HTMLDialogElement | undefined
  let fileInputEl: HTMLInputElement | undefined
  let pasteText = ''
  let pasteFilename = 'pasted-hands.txt'
  let pasteSource = ''

  return () => {
    const copy = analyzeCopy(getUiLocale(handle))
    const {
      batches,
      quota,
      loading,
      uploading,
      uploadMessage,
      uploadError,
      onUploadFiles,
      onUploadText,
      onDeleteBatch,
      onViewBatchHands,
      onImportDemo,
    } = handle.props

    const filteredBatches = batches.filter((b) => {
      if (statusFilter === '已分析' && b.status !== 'completed') return false
      if (statusFilter === '正在处理' && b.status !== 'processing') return false
      if (statusFilter === '错误' && b.status !== 'failed') return false
      if (sourceFilter !== '所有' && b.source !== sourceFilter) return false
      return true
    })

    const used = quota?.usedHands ?? 0
    const limit = quota?.limitHands ?? 100000
    const quotaPct = Math.min(100, (used / Math.max(1, limit)) * 100)

    const onDragActiveDragover = (e: Dispatched<DragEvent, HTMLDivElement>) => {
      e.preventDefault()
      dragActive = true
      void handle.update()
    }
    const onDragActiveDragleave = () => {
      dragActive = false
      void handle.update()
    }
    const onDragActiveDrop = (e: Dispatched<DragEvent, HTMLDivElement>) => {
      e.preventDefault()
      dragActive = false
      if (uploading) {
        void handle.update()
        return
      }
      const files = e.dataTransfer?.files
      if (files && files.length > 0) {
        const validFiles = Array.from(files).filter((f) => {
          const lower = f.name.toLowerCase()
          return lower.endsWith('.txt') || lower.endsWith('.hh') || !lower.includes('.')
        })
        if (validFiles.length === 0) {
          localDropError = true
          void handle.update()
          return
        }
        localDropError = false
        void handle.update()
        void onUploadFiles(validFiles)
      } else {
        void handle.update()
      }
    }
    const onLocalDropErrorChange = (e: Dispatched<Event, HTMLInputElement>) => {
      const input = e.currentTarget
      if (input.files && input.files.length > 0) {
        localDropError = false
        void onUploadFiles(input.files)
        input.value = ''
      }
    }
    const onStatusFilterClick = (t: '全部' | '已分析' | '正在处理' | '错误') => {
      statusFilter = t
      void handle.update()
    }
    const onSourceFilterChange = (e: Dispatched<Event, HTMLSelectElement>) => {
      sourceFilter = e.currentTarget.value
      void handle.update()
    }
    const onPasteFilenameInput = (e: Dispatched<Event, HTMLInputElement>) => {
      pasteFilename = e.currentTarget.value
      void handle.update()
    }
    const onPasteSourceChange = (e: Dispatched<Event, HTMLSelectElement>) => {
      pasteSource = e.currentTarget.value
      void handle.update()
    }
    const onPasteTextInput = (e: Dispatched<Event, HTMLTextAreaElement>) => {
      pasteText = e.currentTarget.value
      void handle.update()
    }
    const onPasteTextClick = async () => {
      const ok = await onUploadText(pasteText, pasteFilename || 'pasted-hands.txt', pasteSource || undefined)
      if (ok) {
        pasteText = ''
        closeTopLayerDialog(pasteDialog)
        void handle.update()
      }
    }

    return (
      <div class="flex flex-col gap-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 class="font-heading text-[18px] font-bold">{copy.uploadsTitle}</h1>
            <p class="mt-0.5 text-[12px] text-text-secondary">
              {copy.uploadsDescription}
            </p>
          </div>
          <div class="flex items-center gap-2">
            <button
              type="button"
              class="rw-btn rw-btn-sm rw-btn-outline"
              disabled={uploading}
              mix={on('click', () => onImportDemo())}
            >
              {copy.importDemo}
            </button>
          </div>
        </div>

        {/* Monthly Quota Meter */}
        <div class="rw-surface flex flex-col gap-2.5 rounded-lg border border-white/10 bg-paper-elevation1 p-4">
          <div class="flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <strong class="font-semibold">{copy.monthlyQuota}</strong>
            <span class="text-primary-main font-semibold tabular-nums">
              {copy.quotaUsed(used.toLocaleString(), limit.toLocaleString())}
            </span>
          </div>
          <div class="h-2 w-full overflow-hidden rounded-full bg-paper-elevation4">
            <div class="h-full bg-primary-main transition-all" style={{ width: `${quotaPct.toFixed(1)}%` }} />
          </div>
          <div class="flex flex-wrap gap-4 text-[11px] text-text-secondary tabular-nums">
            <span>{copy.loadedHands(quota?.totalHands ?? 0)}</span>
            <span>{copy.totalDecisions(quota?.totalMoves ?? 0)}</span>
            <span>{copy.correctDecisions(quota?.correctMoves ?? 0)}</span>
            <span>{copy.mistakes(quota?.mistakeMoves ?? 0)}</span>
          </div>
        </div>

        {/* Drag-and-Drop Upload Dropzone */}
        <UploadsDropzone
          dragActive={dragActive}
          uploading={uploading}
          onChooseFiles={() => fileInputEl?.click()}
          onOpenPasteDialog={() => pasteDialog?.showModal()}
          onDragActiveDragover={onDragActiveDragover}
          onDragActiveDragleave={onDragActiveDragleave}
          onDragActiveDrop={onDragActiveDrop}
          setFileInputElRef={(el) => {
            fileInputEl = el
          }}
          onLocalDropErrorChange={onLocalDropErrorChange}
        />

        {uploadMessage ? (
          <div role="status" class="rounded-sm border border-primary-main/40 bg-primary-main/10 px-3.5 py-2 text-[12px] text-primary-main">
            {uploadMessage}
          </div>
        ) : null}
        {uploadError || localDropError ? (
          <div role="alert" class="rounded-sm border border-error-main/50 bg-error-main/10 px-3.5 py-2 text-[12px] text-error-light">
            {uploadError || copy.unsupportedFile}
          </div>
        ) : null}

        {/* Sub-tabs & Source Filter */}
        <UploadBatchFilters
          statusFilter={statusFilter}
          sourceFilter={sourceFilter}
          onStatusFilterClick={onStatusFilterClick}
          onSourceFilterChange={onSourceFilterChange}
        />

        {/* Real SQLite Batch List */}
        <UploadBatchList
          loading={loading}
          batches={batches}
          filteredBatches={filteredBatches}
          onViewBatchHands={onViewBatchHands}
          onDeleteBatch={onDeleteBatch}
        />

        {/* Paste Hand History Modal */}
        <UploadPasteDialog
          pasteFilename={pasteFilename}
          pasteSource={pasteSource}
          pasteText={pasteText}
          uploading={uploading}
          setPasteDialogRef={(el) => {
            pasteDialog = el
          }}
          onPasteFilenameInput={onPasteFilenameInput}
          onPasteSourceChange={onPasteSourceChange}
          onPasteTextInput={onPasteTextInput}
          onPasteTextClick={onPasteTextClick}
        />
      </div>
    )
  }
}
