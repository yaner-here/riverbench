import type { ShortcutTile } from './dashboard-view.tsx'
import { attrs, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../../ui/public/dialog-utils.ts'
import { type TranslationKey } from '../../ui/public/i18n.ts'
import { WorkbenchIcon } from '../../ui/public/icons.tsx'

type DashboardShortcutDialogProps = {
  tr: (key: TranslationKey) => string
  draftSelectedTiles: ShortcutTile[]
  reorderDraftDrop: (targetId: string) => void
  moveDraftTile: (id: string, delta: -1 | 1) => void
  removeDraftTile: (id: string) => void
  availableTiles: ShortcutTile[]
  addDraftTile: (id: string) => void
  ALL_SHORTCUT_TILES: readonly ShortcutTile[]
  note: string
  savingTiles: boolean
  confirmShortcuts: () => Promise<void>
  setEditDialogRef: (el: HTMLDialogElement) => void
  onDraggingIdClose: () => void
  onDraggingIdDragstart: (tile: ShortcutTile) => void
  onDraftSelectedIdsClick: () => void
}

export function DashboardShortcutDialog(handle: Handle<DashboardShortcutDialogProps>) {
  return () => {
    const {
      tr,
      draftSelectedTiles,
      reorderDraftDrop,
      moveDraftTile,
      removeDraftTile,
      availableTiles,
      addDraftTile,
      ALL_SHORTCUT_TILES,
      note,
      savingTiles,
      confirmShortcuts,
      setEditDialogRef,
      onDraggingIdClose,
      onDraggingIdDragstart,
      onDraftSelectedIdsClick,
    } = handle.props

    return (
      <dialog
        class="rw-dialog"
        data-tst="dashboard-settings-dialog"
        aria-label={tr('dash.editModalTitle')}
        mix={[
          attrs({ closedby: 'any' } as Record<string, string>),
          ref(setEditDialogRef),
          on('close', onDraggingIdClose),
          on('click', (e) => {
            handleDialogBackdropClick(e, () => closeTopLayerDialog(e.currentTarget))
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
              mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}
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
                    on('dragstart', () => onDraggingIdDragstart(tile)),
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
                全部 {ALL_SHORTCUT_TILES.length} 个快捷方式均已添加到首页。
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
              mix={on('click', onDraftSelectedIdsClick)}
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
    )
  }
}
