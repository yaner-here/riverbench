import { attrs, on, ref } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../../ui/public/dialog-utils.ts'
import { BoardCardPicker, boardSlotLabel } from '../../../../ui/public/poker/board-card-picker.tsx'
import { getUiLocale } from '../../../../ui/public/i18n/locale-scope.tsx'
import { studyCopy } from '../copy.ts'
import { WorkbenchIcon } from '../../../../ui/public/icons.tsx'
import type { SavedSpotItem } from './saved-spot.ts'
import type { SpotAction } from '../../../../data/public/gto-library-types.ts'
import { StudyLockSliders } from '../strategy/strategy-matrix.tsx'

type StudyBoardPickerProps = {
  boardOpen: boolean
  boardSlot: number
  boardDraft: string[]
  riverOnly: boolean
  applyBoardDraft: () => void
  setBoardDialogRef: (el: HTMLDialogElement) => void
  onCloseBoardPicker: () => void
  onSelectBoardSlot: (idx: number) => void
  onPickBoardCard: (code: string) => void
  onClearBoardSlot: () => void
  onClearBoard: () => void
}

export function StudyBoardPicker(handle: Handle<StudyBoardPickerProps>) {
  return () => {
    const locale = getUiLocale(handle)
    const copy = studyCopy(locale)
    const {
      boardOpen,
      boardSlot,
      boardDraft,
      riverOnly,
      applyBoardDraft,
      setBoardDialogRef,
      onCloseBoardPicker,
      onSelectBoardSlot,
      onPickBoardCard,
      onClearBoardSlot,
      onClearBoard,
    } = handle.props

    return (
      <dialog
        class="rw-dialog"
        aria-label={copy.boardPicker}
        mix={[
          attrs({ closedby: 'any' } as Record<string, string>),
          ref(setBoardDialogRef),
          on('click', (e) => {
            handleDialogBackdropClick(e, () => closeTopLayerDialog(e.currentTarget))
          }),
          on('close', onCloseBoardPicker),
        ]}
      >
        {boardOpen ? (
          <div class="w-[min(700px,96vw)] p-5 flex flex-col gap-3.5">
            <div class="flex items-center justify-between gap-2">
              <div class="flex flex-col gap-0.5">
                <h2 class="font-heading text-[17px] font-bold text-text-primary">{copy.boardPickerTitle}</h2>
                <p class="text-[12px] text-primary-main font-medium" data-tst="board-picker-active-slot-label">
                  {copy.boardSlot(boardSlot + 1, boardSlotLabel(boardSlot, locale))}
                </p>
              </div>
              <button type="button" class="rw-icon-btn" aria-label={copy.close} mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}>
                <WorkbenchIcon name="close" />
              </button>
            </div>
            <BoardCardPicker
              cards={boardDraft}
              activeSlot={boardSlot}
              lastAvailableSlot={boardDraft.length}
              testIdPrefix="board-picker"
              onSelectSlot={onSelectBoardSlot}
              onPickCard={onPickBoardCard}
            />

            <div class="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div class="flex flex-wrap gap-2">
                <button
                  type="button"
                  class="rw-btn rw-btn-sm rw-btn-outline"
                  mix={on('click', onClearBoardSlot)}
                >
                  {copy.removeLastCard}
                </button>
                <button
                  type="button"
                  class="rw-btn rw-btn-sm rw-btn-outline"
                  mix={on('click', onClearBoard)}
                >
                  {riverOnly ? copy.clear : copy.clearForPreflop}
                </button>
              </div>
              <button
                type="button"
                class="rw-btn rw-btn-md rw-btn-primary"
                data-tst="board-picker-apply"
                disabled={riverOnly ? boardDraft.length !== 5 : boardDraft.length > 0 && boardDraft.length < 3}
                mix={on('click', applyBoardDraft)}
              >
                {riverOnly ? copy.solveRiver : copy.applyBoard}
              </button>
            </div>
          </div>
        ) : null}
      </dialog>
    )
  }
}

type StudyNodelockDialogProps = {
  nodelockOpen: boolean
  lockEditHand: string

  actions: SpotAction[]
  lockEditProbs: Record<string, number>
  onLockPercentageChange: (code: string, value: number) => void
  applyNodelock: (hand: string, percentages: Record<string, number>) => Promise<void>
  setNodelockDialogRef: (el: HTMLDialogElement) => void
  onCloseNodelock: () => void
}

export function StudyNodelockDialog(handle: Handle<StudyNodelockDialogProps>) {
  return () => {
    const copy = studyCopy(getUiLocale(handle))
    const {
      nodelockOpen,
      lockEditHand,

      actions,
      lockEditProbs,
      onLockPercentageChange,
      applyNodelock,
      setNodelockDialogRef,
      onCloseNodelock,
    } = handle.props

    return (
      <dialog
        class="rw-dialog"
        aria-label={copy.nodelock.editor}
        mix={[
          attrs({ closedby: 'any' } as Record<string, string>),
          ref(setNodelockDialogRef),
          on('click', (e) => {
            handleDialogBackdropClick(e, () => closeTopLayerDialog(e.currentTarget))
          }),
          on('close', onCloseNodelock),
        ]}
      >
        {nodelockOpen ? (
          <div class="w-[min(460px,94vw)] p-5 flex flex-col gap-3.5">
            <div class="flex items-center justify-between">
              <h2 class="font-heading text-[17px] font-bold text-text-primary">
                {copy.nodelock.lockHand(lockEditHand)}
              </h2>
              <button type="button" class="rw-icon-btn" aria-label={copy.close} mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}>
                <WorkbenchIcon name="close" />
              </button>
            </div>
            <p class="text-[12px] text-text-secondary">
              {copy.nodelock.lockDescription(lockEditHand)}
            </p>
            <StudyLockSliders actions={actions} percentages={lockEditProbs} onPercentageChange={onLockPercentageChange} />
            <div class="flex justify-end gap-2 pt-2">
              <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}>
                {copy.cancel}
              </button>
              <button type="button" class="rw-btn rw-btn-md rw-btn-primary" data-tst="study-apply-nodelock" mix={on('click', () => void applyNodelock(lockEditHand, lockEditProbs))}>
                {copy.nodelock.applyCfr}
              </button>
            </div>
          </div>
        ) : null}
      </dialog>
    )
  }
}

type StudySavedSpotsDialogProps = {
  savedOpen: boolean
  saveSpotName: string
  saveCurrentSpot: () => Promise<void>
  saveSpotStatus: string
  savedSpots: SavedSpotItem[]
  deleteSavedSpot: (id: string) => Promise<void>
  setSavedDialogRef: (el: HTMLDialogElement) => void
  onCloseSavedSpots: () => void
  onSaveSpotNameInput: (e: Dispatched<Event, HTMLInputElement>) => void
  onOpenSavedSpot: (sp: SavedSpotItem) => void
}

export function StudySavedSpotsDialog(handle: Handle<StudySavedSpotsDialogProps>) {
  return () => {
    const copy = studyCopy(getUiLocale(handle))
    const {
      savedOpen,
      saveSpotName,
      saveCurrentSpot,
      saveSpotStatus,
      savedSpots,
      deleteSavedSpot,
      setSavedDialogRef,
      onCloseSavedSpots,
      onSaveSpotNameInput,
      onOpenSavedSpot,
    } = handle.props

    return (
      <dialog
        class="rw-dialog"
        aria-label={copy.saved.title}
        mix={[
          attrs({ closedby: 'any' } as Record<string, string>),
          ref(setSavedDialogRef),
          on('click', (e) => {
            handleDialogBackdropClick(e, () => closeTopLayerDialog(e.currentTarget))
          }),
          on('close', onCloseSavedSpots),
        ]}
      >
        {savedOpen ? (
        <div class="w-[min(540px,94vw)] p-5 flex flex-col gap-3">
          <div class="flex items-center justify-between">
            <h2 class="font-heading text-[17px] font-bold text-text-primary">{copy.savedSpotsTitle}</h2>
            <button type="button" class="rw-icon-btn" aria-label={copy.close} mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}>
              <WorkbenchIcon name="close" />
            </button>
          </div>
          <div class="flex gap-2">
            <input
              type="text"
              value={saveSpotName}
              placeholder={copy.saved.name}
              class="h-9 flex-1 rounded-sm border border-white/10 bg-paper-elevation4 px-3 text-[12px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
              mix={on('input', onSaveSpotNameInput)}
            />
            <button type="button" class="rw-btn rw-btn-md rw-btn-primary" mix={on('click', () => void saveCurrentSpot())}>
              {copy.saved.save}
            </button>
          </div>
          {saveSpotStatus ? <p role="status" class="text-[12px] text-primary-main">{saveSpotStatus}</p> : null}
          <div class="flex flex-col gap-1.5 max-h-[260px] overflow-y-auto">
            {savedSpots.length === 0 ? (
              <p class="text-[12px] text-text-secondary py-4 text-center">{copy.saved.none}</p>
            ) : (
              savedSpots.map((sp) => (
                <div key={sp.id} class="rw-surface-2 p-2.5 flex items-center justify-between gap-2 text-[12px]">
                  <button
                    type="button"
                    class="text-left flex-1 hover:text-primary-main"
                    mix={on('click', () => onOpenSavedSpot(sp))}
                  >
                    <strong class="block text-text-primary">{sp.name}</strong>
                    <span class="text-[11px] text-text-secondary">{sp.gametype} · {sp.depth}bb</span>
                  </button>
                  <button
                    type="button"
                    class="rw-btn rw-btn-sm rw-btn-outline"
                    mix={on('click', () => void deleteSavedSpot(sp.id))}
                  >
                    {copy.saved.remove}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
        ) : null}
      </dialog>
    )
  }
}

type StudyRangeExportDialogProps = {
  exportOpen: boolean
  exportTitle: string
  exportText: string
  copyToast: string
  setExportDialogRef: (el: HTMLDialogElement) => void
  onCloseRangeExport: () => void
  onCopyRange: () => Promise<void>
}

export function StudyRangeExportDialog(handle: Handle<StudyRangeExportDialogProps>) {
  return () => {
    const copy = studyCopy(getUiLocale(handle))
    const {
      exportOpen,
      exportTitle,
      exportText,
      copyToast,
      setExportDialogRef,
      onCloseRangeExport,
      onCopyRange,
    } = handle.props

    return (
      <dialog
        class="rw-dialog"
        aria-label={copy.rangeExport.title}
        mix={[
          attrs({ closedby: 'any' } as Record<string, string>),
          ref(setExportDialogRef),
          on('click', (e) => {
            handleDialogBackdropClick(e, () => closeTopLayerDialog(e.currentTarget))
          }),
          on('close', onCloseRangeExport),
        ]}
      >
        {exportOpen ? (
        <div class="w-[min(520px,94vw)] p-5 flex flex-col gap-3">
          <div class="flex items-center justify-between">
            <h2 class="font-heading text-[17px] font-bold text-text-primary">
              {exportTitle}
            </h2>
            <button type="button" class="rw-icon-btn" aria-label={copy.close} mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}>
              <WorkbenchIcon name="close" />
            </button>
          </div>
          <textarea
            readOnly
            rows={6}
            value={exportText}
            aria-label={copy.rangeExport.text}
            class="w-full rounded-sm border border-white/10 bg-paper-elevation4 p-2.5 text-[11px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
          />
          <div class="flex items-center justify-between">
            <span class="text-[12px] text-primary-main">{exportText ? copyToast : copy.rangeExport.empty}</span>
            <button
              type="button"
              class="rw-btn rw-btn-md rw-btn-primary"
              disabled={!exportText}
              mix={on('click', onCopyRange)}
            >
              {copy.rangeExport.copy}
            </button>
          </div>
        </div>
        ) : null}
      </dialog>
    )
  }
}
