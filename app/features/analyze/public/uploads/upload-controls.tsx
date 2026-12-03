import { getUiLocale } from '../../../../ui/public/i18n/locale-scope.tsx'
import { analyzeCopy } from '../copy.ts'
import { attrs, on, ref } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../../ui/public/dialog-utils.ts'
import { WorkbenchIcon } from '../../../../ui/public/icons.tsx'
import { formatHandDate } from '../hands/format.ts'
import type { AnalysisBatchRecord } from '../../../../data/public/hand-history-types.ts'

type UploadsDropzoneProps = {
  dragActive: boolean
  uploading: boolean
  onChooseFiles: () => void
  onOpenPasteDialog: () => void
  onDragActiveDragover: (e: Dispatched<DragEvent, HTMLDivElement>) => void
  onDragActiveDragleave: () => void
  onDragActiveDrop: (e: Dispatched<DragEvent, HTMLDivElement>) => void
  setFileInputElRef: (el: HTMLInputElement) => void
  onLocalDropErrorChange: (e: Dispatched<Event, HTMLInputElement>) => void
}

export function UploadsDropzone(handle: Handle<UploadsDropzoneProps>) {
  return () => {
    const copy = analyzeCopy(getUiLocale(handle))
    const {
      dragActive,
      uploading,
      onChooseFiles,
      onOpenPasteDialog,
      onDragActiveDragover,
      onDragActiveDragleave,
      onDragActiveDrop,
      setFileInputElRef,
      onLocalDropErrorChange,
    } = handle.props

    return (
      <div
        data-tst="uploads-dropzone"
        class={`flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed p-7 text-center transition-colors ${
          dragActive
            ? 'border-primary-main bg-primary-main/10'
            : 'border-primary-main/35 bg-paper-elevation2 hover:border-primary-main/60'
        }`}
        mix={[
          on('dragover', onDragActiveDragover),
          on('dragleave', onDragActiveDragleave),
          on('drop', onDragActiveDrop),
        ]}
      >
        <div class="h-9 w-9 text-primary-main">
          <WorkbenchIcon name="upload" />
        </div>
        <div class="text-[14px] font-semibold">{copy.dropFiles}</div>
        <div class="text-[12px] text-text-secondary">
          {copy.dropDescription}
        </div>
        <input
          type="file"
          accept=".txt,.hh"
          multiple
          class="hidden"
          aria-label={copy.chooseFiles}
          mix={[
            ref(setFileInputElRef),
            on('change', onLocalDropErrorChange),
          ]}
        />
        <div class="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            class="rw-btn rw-btn-md rw-btn-primary"
            disabled={uploading}
            mix={on('click', onChooseFiles)}
          >
            {uploading ? copy.uploading : copy.chooseFiles}
          </button>
          <button
            type="button"
            class="rw-btn rw-btn-md rw-btn-outline"
            data-tst="uploads-paste-open-btn"
            mix={on('click', onOpenPasteDialog)}
          >
            {copy.paste}
          </button>
        </div>
      </div>
    )
  }
}

type UploadBatchFiltersProps = {
  statusFilter: '全部' | '已分析' | '正在处理' | '错误'
  sourceFilter: string
  onStatusFilterClick: (t: '全部' | '已分析' | '正在处理' | '错误') => void
  onSourceFilterChange: (e: Dispatched<Event, HTMLSelectElement>) => void
}

export function UploadBatchFilters(handle: Handle<UploadBatchFiltersProps>) {
  return () => {
    const copy = analyzeCopy(getUiLocale(handle))
    const { statusFilter, sourceFilter, onStatusFilterClick, onSourceFilterChange } = handle.props

    return (
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="rw-toggle-group" role="tablist" aria-label={copy.statusFilter}>
          {(['全部', '已分析', '正在处理', '错误'] as const).map((t) => (
            <button
              key={t}
              type="button"
              class="rw-toggle-btn"
              aria-pressed={statusFilter === t}
              mix={on('click', () => onStatusFilterClick(t))}
            >
              {copy.uploadStates[t]}
            </button>
          ))}
        </div>

        <label class="flex items-center gap-2 text-[12px] text-text-secondary">
          <span>{copy.platform}</span>
          <select
            aria-label={copy.platformFilter}
            value={sourceFilter}
            class="h-8 rounded-sm border border-white/15 bg-paper-elevation3 px-2.5 text-[12px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
            mix={on('change', onSourceFilterChange)}
          >
            {['所有', 'PokerStars', 'GGPoker', 'WPT', 'RiverBench'].map((s) => (
              <option key={s} value={s} selected={sourceFilter === s}>
                {s === '所有' ? copy.all : s}
              </option>
            ))}
          </select>
        </label>
      </div>
    )
  }
}

type UploadBatchListProps = {
  loading: boolean
  batches: AnalysisBatchRecord[]
  filteredBatches: AnalysisBatchRecord[]
  onViewBatchHands: (batchId: string) => void
  onDeleteBatch: (batchId: string) => Promise<void>
}

export function UploadBatchList(handle: Handle<UploadBatchListProps>) {
  return () => {
    const copy = analyzeCopy(getUiLocale(handle))
    const { loading, batches, filteredBatches, onViewBatchHands, onDeleteBatch } = handle.props

    return (
      <div class="flex flex-col gap-2.5">
        {loading && batches.length === 0 ? (
          <div class="rw-surface p-6 text-center text-[13px] text-text-secondary">{copy.loadingUploads}</div>
        ) : filteredBatches.length === 0 ? (
          <div class="rw-surface p-6 text-center text-[13px] text-text-secondary">
            {copy.noUploads}
          </div>
        ) : (
          filteredBatches.map((b) => (
            <div
              key={b.id}
              data-tst={`upload-batch-row-${b.id}`}
              class="rw-surface flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-paper-elevation1 p-4"
            >
              <div class="flex flex-col gap-1 min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <strong class="truncate text-[14px] font-semibold">{b.filename}</strong>
                  <span class="rounded-sm bg-paper-elevation4 px-2 py-0.5 text-[11px] font-medium">
                    {b.source}
                  </span>
                  <span
                    class={`rounded-sm px-2 py-0.5 text-[11px] font-medium ${
                      b.status === 'completed'
                        ? 'bg-primary-main/15 text-primary-main'
                        : b.status === 'processing'
                          ? 'bg-warning-main/15 text-warning-main'
                          : 'bg-error-main/15 text-error-light'
                    }`}
                  >
                    {b.status === 'completed' ? copy.uploadStates.已分析 : b.status === 'processing' ? copy.uploadStates.正在处理 : copy.uploadStates.错误}
                  </span>
                </div>
                <div class="flex flex-wrap gap-3 text-[12px] text-text-secondary tabular-nums">
                  <span>{formatHandDate(b.createdAt)}</span>
                  <span>{copy.uploadBatchCounts(b.handCount, b.gradedCount)}</span>
                  <span>{copy.averageGto} {b.avgGtoScore.toFixed(1)}%</span>
                  <span>{copy.netWon} {b.netWonBb > 0 ? `+${b.netWonBb.toFixed(2)}` : b.netWonBb.toFixed(2)} bb</span>
                </div>
              </div>

              <div class="flex items-center gap-2">
                <button
                  type="button"
                  class="rw-btn rw-btn-sm rw-btn-outline"
                  data-tst={`batch-view-hands-${b.id}`}
                  mix={on('click', () => onViewBatchHands(b.id))}
                >
                  {copy.viewHands}
                </button>
                <button
                  type="button"
                  class="rw-btn rw-btn-sm rw-btn-secondary hover:text-error-light"
                  data-tst={`batch-delete-${b.id}`}
                  mix={on('click', () => void onDeleteBatch(b.id))}
                >
                  {copy.delete}
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    )
  }
}

type UploadPasteDialogProps = {
  pasteFilename: string
  pasteSource: string
  pasteText: string
  uploading: boolean
  setPasteDialogRef: (el: HTMLDialogElement) => void
  onPasteFilenameInput: (e: Dispatched<Event, HTMLInputElement>) => void
  onPasteSourceChange: (e: Dispatched<Event, HTMLSelectElement>) => void
  onPasteTextInput: (e: Dispatched<Event, HTMLTextAreaElement>) => void
  onPasteTextClick: () => Promise<void>
}

export function UploadPasteDialog(handle: Handle<UploadPasteDialogProps>) {
  return () => {
    const copy = analyzeCopy(getUiLocale(handle))
    const {
      pasteFilename,
      pasteSource,
      pasteText,
      uploading,
      setPasteDialogRef,
      onPasteFilenameInput,
      onPasteSourceChange,
      onPasteTextInput,
      onPasteTextClick,
    } = handle.props

    return (
      <dialog
        class="rw-dialog"
        aria-label={copy.pasteImport}
        mix={[
          attrs({ closedby: 'any' } as Record<string, string>),
          ref(setPasteDialogRef),
          on('click', (e) => {
            handleDialogBackdropClick(e, () => closeTopLayerDialog(e.currentTarget))
          }),
        ]}
      >
        <div class="flex w-[min(640px,94vw)] flex-col gap-3.5 p-5">
          <div class="flex items-center justify-between">
            <h2 class="font-heading text-[17px] font-bold">{copy.paste}</h2>
            <button
              type="button"
              class="rw-icon-btn"
              aria-label={copy.closePaste}
              mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}
            >
              <WorkbenchIcon name="close" />
            </button>
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
            <label class="flex flex-col gap-1 text-[12px] text-text-secondary">
              <span>{copy.batchFilename}</span>
              <input
                type="text"
                value={pasteFilename}
                class="h-8 rounded-sm border border-white/15 bg-paper-elevation3 px-2.5 text-[12px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
                mix={on('input', onPasteFilenameInput)}
              />
            </label>
            <label class="flex flex-col gap-1 text-[12px] text-text-secondary">
              <span>{copy.platform}</span>
              <select
                value={pasteSource}
                class="h-8 rounded-sm border border-white/15 bg-paper-elevation3 px-2.5 text-[12px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
                mix={on('change', onPasteSourceChange)}
              >
                <option value="">{copy.detectAutomatically}</option>
                <option value="PokerStars">PokerStars</option>
                <option value="GGPoker">GGPoker</option>
                <option value="WPT">WPT</option>
                <option value="RiverBench">RiverBench</option>
              </select>
            </label>
          </div>
          <textarea
            rows={9}
            placeholder={copy.pastePlaceholder}
            aria-label={copy.historyText}
            value={pasteText}
            class="rounded-sm border border-white/15 bg-paper-elevation3 p-3 font-mono text-[12px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
            mix={on('input', onPasteTextInput)}
          />
          <div class="flex items-center justify-end gap-2">
            <button
              type="button"
              class="rw-btn rw-btn-md rw-btn-outline"
              mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}
            >
              {copy.cancel}
            </button>
            <button
              type="button"
              class="rw-btn rw-btn-md rw-btn-primary"
              disabled={uploading || !pasteText.trim()}
              mix={on('click', onPasteTextClick)}
            >
              {uploading ? copy.importing : copy.parseAndSave}
            </button>
          </div>
        </div>
      </dialog>
    )
  }
}
