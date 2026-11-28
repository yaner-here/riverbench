import { attrs, on, ref } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../ui/public/dialog-utils.ts'
import { CardMini, WorkbenchIcon } from '../../../ui/public/icons.tsx'
import { RANKS_DESC, SUITS, type SavedSpotItem, type SpotSolutionModel, type SpotAction } from './study-types.ts'
import { StudyLockSliders } from './study-strategy-matrix.tsx'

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
        aria-label="公共牌选择器"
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
                <h2 class="font-heading text-[17px] font-bold text-text-primary">选择公共牌 (Flop / Turn / River)</h2>
                <p class="text-[12px] text-primary-main font-medium" data-tst="board-picker-active-slot-label">
                  当前正在选择：第 {boardSlot + 1} 张公共牌（{['翻牌 1', '翻牌 2', '翻牌 3', '转牌', '河牌'][boardSlot] ?? '河牌'}）
                </p>
              </div>
              <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}>
                <WorkbenchIcon name="close" />
              </button>
            </div>
            <div class="grid grid-cols-5 gap-2">
              {['翻牌 1', '翻牌 2', '翻牌 3', '转牌', '河牌'].map((lbl, idx) => {
                const code = boardDraft[idx]
                const isActiveSlot = boardSlot === idx
                return (
                  <button
                    key={lbl}
                    type="button"
                    data-tst={`board-picker-slot-${idx}`}
                    aria-pressed={isActiveSlot}
                    class="rounded-lg border p-2 flex flex-col items-center gap-1 bg-paper-elevation3 transition-colors"
                    style={{
                      borderColor: isActiveSlot ? 'var(--palette-primary-main)' : 'rgba(255,255,255,0.1)',
                      background: isActiveSlot ? 'rgba(130,222,209,0.12)' : undefined,
                      boxShadow: isActiveSlot ? '0 0 0 1px rgba(130,222,209,0.35)' : undefined,
                    }}
                    disabled={idx > boardDraft.length}
                    mix={on('click', () => onSelectBoardSlot(idx))}
                  >
                    <span class="text-[10px]" style={{ color: isActiveSlot ? 'var(--palette-primary-main)' : 'var(--palette-text-secondary)' }}>
                      第 {idx + 1} 张 · {lbl}
                    </span>
                    {code ? (
                      <CardMini rank={code[0]!} suit={code[1]! as 's' | 'h' | 'd' | 'c'} />
                    ) : (
                      <span class="text-[14px]" style={{ color: isActiveSlot ? 'var(--palette-primary-main)' : 'var(--palette-text-secondary)' }}>+</span>
                    )}
                  </button>
                )
              })}
            </div>

            <div class="overflow-x-auto">
              <div class="flex flex-col gap-1.5 min-w-[540px]" data-tst="board-picker-deck-grid">
                {SUITS.map((suit) => {
                  const suitBg =
                    suit === 's'
                      ? 'var(--clr-spades)'
                      : suit === 'h'
                        ? 'var(--clr-hearts)'
                        : suit === 'd'
                          ? 'var(--clr-diamonds)'
                          : 'var(--clr-clubs)'
                  const suitSym = suit === 's' ? '♠' : suit === 'h' ? '♥' : suit === 'd' ? '♦' : '♣'
                  return (
                    <div key={suit} class="grid gap-1" style={{ gridTemplateColumns: 'repeat(13, minmax(0, 1fr))' }}>
                      {RANKS_DESC.map((rank) => {
                        const code = `${rank}${suit}`
                        const usedElsewhere = boardDraft.some((c, i) => c === code && i !== boardSlot)
                        const isSelectedInSlot = boardDraft[boardSlot] === code
                        return (
                          <button
                            key={code}
                            type="button"
                            data-tst={`board-picker-card-${code}`}
                            disabled={usedElsewhere}
                            aria-label={`${rank}${suitSym}`}
                            aria-pressed={isSelectedInSlot}
                            class="h-9 rounded border font-bold text-[12px] text-white transition hover:brightness-110 disabled:opacity-25 disabled:cursor-not-allowed"
                            style={{
                              background: suitBg,
                              borderColor: isSelectedInSlot ? 'var(--palette-primary-main)' : 'rgba(255,255,255,0.14)',
                              boxShadow: isSelectedInSlot ? '0 0 0 1px var(--palette-primary-main)' : undefined,
                            }}
                            mix={on('click', () => onPickBoardCard(code))}
                          >
                            {rank}
                            {suitSym}
                          </button>
                        )
                      })}
                    </div>
                  )
                })}
              </div>
            </div>

            <div class="flex items-center justify-between pt-2">
              <div class="flex gap-2">
                <button
                  type="button"
                  class="rw-btn rw-btn-sm rw-btn-outline"
                  mix={on('click', onClearBoardSlot)}
                >
                  移除最后一张
                </button>
                <button
                  type="button"
                  class="rw-btn rw-btn-sm rw-btn-outline"
                  mix={on('click', onClearBoard)}
                >
                  {riverOnly ? '清空' : '清空 (查看翻前)'}
                </button>
              </div>
              <button
                type="button"
                class="rw-btn rw-btn-md rw-btn-primary"
                data-tst="board-picker-apply"
                disabled={riverOnly ? boardDraft.length !== 5 : boardDraft.length > 0 && boardDraft.length < 3}
                mix={on('click', applyBoardDraft)}
              >
                {riverOnly ? '求解河牌' : '应用公共牌'}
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
        aria-label="节点锁定编辑器"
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
                Nodelocking · 锁定 {lockEditHand}
              </h2>
              <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}>
                <WorkbenchIcon name="close" />
              </button>
            </div>
            <p class="text-[12px] text-text-secondary">
              自定义 {lockEditHand} 的动作频率，提交后将在浏览器 Web Worker CFR 中实时重新求解其余手牌平衡！
            </p>
            <StudyLockSliders actions={actions} percentages={lockEditProbs} onPercentageChange={onLockPercentageChange} />
            <div class="flex justify-end gap-2 pt-2">
              <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}>
                取消
              </button>
              <button type="button" class="rw-btn rw-btn-md rw-btn-primary" data-tst="study-apply-nodelock" mix={on('click', () => void applyNodelock(lockEditHand, lockEditProbs))}>
                锁定并 CFR 重算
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
        aria-label="收藏的场景"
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
            <h2 class="font-heading text-[17px] font-bold text-text-primary">保存与载入场景 · Saved Spots</h2>
            <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}>
              <WorkbenchIcon name="close" />
            </button>
          </div>
          <div class="flex gap-2">
            <input
              type="text"
              value={saveSpotName}
              placeholder="输入场景名称（如 CO vs BB 3bet Ts7h3s）…"
              class="h-9 flex-1 rounded-sm border border-white/10 bg-paper-elevation4 px-3 text-[12px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
              mix={on('input', onSaveSpotNameInput)}
            />
            <button type="button" class="rw-btn rw-btn-md rw-btn-primary" mix={on('click', () => void saveCurrentSpot())}>
              保存当前场景
            </button>
          </div>
          {saveSpotStatus ? <p role="status" class="text-[12px] text-primary-main">{saveSpotStatus}</p> : null}
          <div class="flex flex-col gap-1.5 max-h-[260px] overflow-y-auto">
            {savedSpots.length === 0 ? (
              <p class="text-[12px] text-text-secondary py-4 text-center">暂无已保存的场景。</p>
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
                    删除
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
  spot: SpotSolutionModel
  exportCount: number
  exportText: string
  copyToast: string
  setExportDialogRef: (el: HTMLDialogElement) => void
  onCloseRangeExport: () => void
  onCopyRange: () => Promise<void>
}

export function StudyRangeExportDialog(handle: Handle<StudyRangeExportDialogProps>) {
  return () => {
    const {
      exportOpen,
      spot,
      exportCount,
      exportText,
      copyToast,
      setExportDialogRef,
      onCloseRangeExport,
      onCopyRange,
    } = handle.props

    return (
      <dialog
        class="rw-dialog"
        aria-label="导出手牌范围"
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
              {spot.combos.length ? `导出已列出的组合 (${exportCount} Combos)` : `导出起手牌范围 (${exportCount} 类)`}
            </h2>
            <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}>
              <WorkbenchIcon name="close" />
            </button>
          </div>
          <textarea
            readOnly
            rows={6}
            value={exportText}
            aria-label="导出的范围文本"
            class="w-full rounded-sm border border-white/10 bg-paper-elevation4 p-2.5 text-[11px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
          />
          <div class="flex items-center justify-between">
            <span class="text-[12px] text-primary-main">{copyToast}</span>
            <button
              type="button"
              class="rw-btn rw-btn-md rw-btn-primary"
              mix={on('click', onCopyRange)}
            >
              复制到剪贴板
            </button>
          </div>
        </div>
        ) : null}
      </dialog>
    )
  }
}
