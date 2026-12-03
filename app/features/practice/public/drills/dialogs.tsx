import { attrs, on, ref } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../../ui/public/dialog-utils.ts'
import type { TrainerTableSetup } from '../trainer/settings/model.ts'
import type { DrillFormat, GtoGameModeItem, SeatPos } from '../types.ts'
import { trainerSimulationStyle } from '../trainer/settings/model.ts'
import { SEAT_POSITIONS } from '../trainer/settings/options.ts'
import { TrainerTableSetupFields } from '../trainer/settings/table-setup.tsx'
import { practiceCopy } from '../copy.ts'

type DrillEditorDialogProps = {
  editingId: string | null
  formName: string
  formFormat: DrillFormat
  formTagsStr: string
  formGametype: string
  gameModes: GtoGameModeItem[]
  formDepth: string
  formTableSetup: TrainerTableSetup
  onFormTableSetupChange: (patch: Partial<TrainerTableSetup>) => void
  formStartSpot: 'flop' | 'preflop' | 'custom'
  formPotType: string
  formHeroPos: 'random' | SeatPos
  formVillainPos: 'random' | SeatPos
  formStarred: boolean
  saveDrillForm: () => Promise<void>
  setEditDialogRef: (el: HTMLDialogElement) => void
  onEditingIdClose: () => void
  onFormNameInput: (e: Dispatched<Event, HTMLInputElement>) => void
  onFormFormatChange: (e: Dispatched<Event, HTMLSelectElement>) => void
  onFormTagsStrInput: (e: Dispatched<Event, HTMLInputElement>) => void
  onFormGametypeChange: (e: Dispatched<Event, HTMLSelectElement>) => void
  onFormDepthChange: (depth: string) => void
  onFormStartSpotChange: (e: Dispatched<Event, HTMLSelectElement>) => void
  onFormPotTypeChange: (e: Dispatched<Event, HTMLSelectElement>) => void
  onFormHeroPosChange: (e: Dispatched<Event, HTMLSelectElement>) => void
  onFormVillainPosChange: (e: Dispatched<Event, HTMLSelectElement>) => void
  onFormStarredChange: (e: Dispatched<Event, HTMLInputElement>) => void
}

export function DrillEditorDialog(handle: Handle<DrillEditorDialogProps>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const {
      editingId,
      formName,
      formFormat,
      formTagsStr,
      formGametype,
      gameModes,
      formDepth,
      formTableSetup,
      onFormTableSetupChange,
      formStartSpot,
      formPotType,
      formHeroPos,
      formVillainPos,
      formStarred,
      saveDrillForm,
      setEditDialogRef,
      onEditingIdClose,
      onFormNameInput,
      onFormFormatChange,
      onFormTagsStrInput,
      onFormGametypeChange,
      onFormDepthChange,
      onFormStartSpotChange,
      onFormPotTypeChange,
      onFormHeroPosChange,
      onFormVillainPosChange,
      onFormStarredChange,
    } = handle.props
    const simulated = Boolean(trainerSimulationStyle(formTableSetup))
    const title = editingId ? text('编辑练习预设', 'Edit drill') : text('新建练习预设', 'New drill')

    return (
      <dialog
        class="rw-dialog"
        aria-label={title}
        mix={[
          attrs({ closedby: 'any' } as Record<string, string>),
          ref(setEditDialogRef),
          on('close', onEditingIdClose),
          on('click', (e) => {
            handleDialogBackdropClick(e, () => closeTopLayerDialog(e.currentTarget))
          }),
        ]}
      >
        <div class="w-[min(560px,94vw)] p-5 flex flex-col gap-4">
          <div class="flex items-center justify-between">
            <h2 class="text-[18px] font-bold">{title}</h2>
            <button type="button" class="rw-icon-btn" aria-label={text('关闭', 'Close')} mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}>
              ✕
            </button>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
            <label class="flex flex-col gap-1 sm:col-span-2">
              <span class="text-text-secondary">{text('预设名称', 'Drill name')}</span>
              <input
                type="text"
                value={formName}
                placeholder={text('如：BB 对 BTN 单次加注底池翻牌防守', 'Example: BB vs BTN flop c-bet defense')}
                class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                mix={on('input', onFormNameInput)}
              />
            </label>

            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">{text('赛制格式', 'Game format')}</span>
              <select
                value={simulated ? 'Cash' : formFormat}
                disabled={simulated}
                class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                mix={on('change', onFormFormatChange)}
              >
                <option value="Cash">{text('现金桌', 'Cash')}</option>
                <option value="Mtt">{text('多桌锦标赛（MTT）', 'MTT')}</option>
                <option value="Spins">{text('Spin & Go', 'Spin & Go')}</option>
                <option value="HuSng">{text('单挑 Sit & Go', 'Heads-up Sit & Go')}</option>
                <option value="Straddle+Ante">{text('跨位盲注与前注', 'Straddle + Ante')}</option>
                <option value="Custom">{text('自定义', 'Custom')}</option>
              </select>
            </label>

            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">{text('标签（逗号分隔）', 'Tags (comma-separated)')}</span>
              <input
                type="text"
                value={formTagsStr}
                placeholder={text('SRP，翻后，持续下注', 'SRP, Postflop, C-bet')}
                class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                mix={on('input', onFormTagsStrInput)}
              />
            </label>

            <TrainerTableSetupFields id="drill-setup" setup={formTableSetup} onUpdate={onFormTableSetupChange} />

            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">{text('解算结果库', 'Solution library')}</span>
              <select
                disabled={simulated}
                value={formGametype}
                class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                mix={on('change', onFormGametypeChange)}
              >
                {(gameModes.length ? gameModes : [{ id: 'Cash6mGeneral_6mNL50R50', name: 'Cash • 6Max • NL50' }]).map((m) => (
                  <option key={m.id} value={m.id}>{copy.modeName(m.name)}</option>
                ))}
              </select>
            </label>

            {simulated ? (
              <div class="flex flex-col gap-1">
                <label for="drill-setup-depth" class="text-text-secondary">{text('你的起始筹码（BB）', 'Your starting stack (BB)')}</label>
                <input id="drill-setup-depth" type="number" min="1" max="1000" step="0.01" value={formDepth}
                  class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                  mix={on('change', (event) => {
                    if (!event.currentTarget.value || !event.currentTarget.checkValidity()) {
                      event.currentTarget.value = formDepth
                      return
                    }
                    onFormDepthChange(event.currentTarget.value)
                  })} />
              </div>
            ) : (
              <label class="flex flex-col gap-1">
                <span class="text-text-secondary">{text('筹码深度（BB）', 'Stack size (BB)')}</span>
                <select
                  value={formDepth}
                  class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                  mix={on('change', (event) => onFormDepthChange(event.currentTarget.value))}
                >
                  {[...new Set(['20', '30', '40', '50', '100', '200', formDepth])].map((d) => (
                    <option key={d} value={d}>{d}bb</option>
                  ))}
                </select>
              </label>
            )}

            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">{text('起始场景', 'Starting spot')}</span>
              <select
                value={simulated ? 'preflop' : formStartSpot}
                disabled={simulated}
                class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                mix={on('change', onFormStartSpotChange)}
              >
                <option value="preflop">{text('翻前', 'Preflop')}</option>
                <option value="flop">{text('翻牌', 'Flop')}</option>
                <option value="custom">{text('自定义', 'Custom')}</option>
              </select>
            </label>

            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">{text('底池类型', 'Pot type')}</span>
              <select
                value={formPotType}
                disabled={simulated}
                class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                mix={on('change', onFormPotTypeChange)}
              >
                {['SRP', '3bet', '4bet', '5bet', 'iso', 'limp'].map((p) => (
                  <option key={p} value={p}>{copy.pot(p)}</option>
                ))}
              </select>
            </label>

            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">{text('玩家位置', 'Hero position')}</span>
              <select
                value={simulated ? 'random' : formHeroPos}
                disabled={simulated}
                class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                mix={on('change', onFormHeroPosChange)}
              >
                <option value="random">{text('随机', 'Random')}</option>
                {SEAT_POSITIONS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </label>

            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">{text('GTO 对手位置', 'GTO opponent position')}</span>
              <select
                value={simulated ? 'random' : formVillainPos}
                disabled={simulated}
                class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                mix={on('change', onFormVillainPosChange)}
              >
                <option value="random">{text('随机', 'Random')}</option>
                {SEAT_POSITIONS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </label>

            <label class="flex items-center gap-2 sm:col-span-2 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={formStarred}
                mix={on('change', onFormStarredChange)}
              />
              <span>{text('收藏此预设以便使用「仅收藏」筛选。', 'Star this drill so it appears in the starred-only filter.')}</span>
            </label>
          </div>

          <div class="flex justify-end gap-2 pt-2 border-t border-white/10">
            <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}>
              {text('取消', 'Cancel')}
            </button>
            <button type="button" class="rw-btn rw-btn-md rw-btn-primary" mix={on('click', () => { void saveDrillForm() })}>
              {text('保存预设', 'Save drill')}
            </button>
          </div>
        </div>
      </dialog>
    )
  }
}

type DrillImportDialogProps = {
  importJsonText: string
  importDrillsJson: () => Promise<void>
  setImportDialogRef: (el: HTMLDialogElement) => void
  onImportJsonTextInput: (e: Dispatched<Event, HTMLTextAreaElement>) => void
}

export function DrillImportDialog(handle: Handle<DrillImportDialogProps>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const {
      importJsonText,
      importDrillsJson,
      setImportDialogRef,
      onImportJsonTextInput,
    } = handle.props

    return (
      <dialog
        class="rw-dialog"
        aria-label={text('导入练习预设 JSON', 'Import drill JSON')}
        mix={[
          attrs({ closedby: 'any' } as Record<string, string>),
          ref(setImportDialogRef),
          on('click', (e) => {
            handleDialogBackdropClick(e, () => closeTopLayerDialog(e.currentTarget))
          }),
        ]}
      >
        <div class="w-[min(520px,94vw)] p-5 flex flex-col gap-4">
          <div class="flex items-center justify-between">
            <h2 class="text-[17px] font-bold">{text('导入练习预设 JSON', 'Import drill JSON')}</h2>
            <button type="button" class="rw-icon-btn" aria-label={text('关闭', 'Close')} mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}>
              ✕
            </button>
          </div>
          <textarea
            rows={7}
            value={importJsonText}
            placeholder={text('粘贴导出的 JSON（如 {"drills":[...]}）', 'Paste exported JSON, e.g. {"drills":[...]}')}
            class="w-full rounded border border-white/15 bg-paper-elevation3 p-3 text-[12px] font-mono"
            mix={on('input', onImportJsonTextInput)}
          />
          <div class="flex justify-end gap-2">
            <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}>
              {text('取消', 'Cancel')}
            </button>
            <button type="button" class="rw-btn rw-btn-md rw-btn-primary" mix={on('click', () => { void importDrillsJson() })}>
              {text('导入到我的预设', 'Import to my drills')}
            </button>
          </div>
        </div>
      </dialog>
    )
  }
}
