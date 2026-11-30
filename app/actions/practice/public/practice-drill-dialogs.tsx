import { attrs, on, ref } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../ui/public/dialog-utils.ts'
import type { DrillFormat, GtoGameModeItem, SeatPos, TrainerTableSetup } from './practice-types.ts'
import { SEAT_POSITIONS, trainerSimulationStyle } from './practice-types.ts'
import { TrainerTableSetupFields } from './trainer-table-setup.tsx'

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

    return (
      <dialog
        class="rw-dialog"
        aria-label={editingId ? '编辑练习预设' : '新建练习预设'}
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
            <h2 class="text-[18px] font-bold">{editingId ? '编辑练习预设' : '新建练习预设'}</h2>
            <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}>
              ✕
            </button>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
            <label class="flex flex-col gap-1 sm:col-span-2">
              <span class="text-text-secondary">预设名称</span>
              <input
                type="text"
                value={formName}
                placeholder="如：BB vs BTN SRP 翻牌 C-Bet 防守"
                class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                mix={on('input', onFormNameInput)}
              />
            </label>

            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">赛制格式</span>
              <select
                value={simulated ? 'Cash' : formFormat}
                disabled={simulated}
                class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                mix={on('change', onFormFormatChange)}
              >
                <option value="Cash">Cash</option>
                <option value="Mtt">Mtt</option>
                <option value="Spins">Spins</option>
                <option value="HuSng">HuSng</option>
                <option value="Straddle+Ante">Straddle+Ante</option>
                <option value="Custom">Custom</option>
              </select>
            </label>

            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">标签（逗号分隔）</span>
              <input
                type="text"
                value={formTagsStr}
                placeholder="SRP, Postflop, C-Bet"
                class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                mix={on('input', onFormTagsStrInput)}
              />
            </label>

            <TrainerTableSetupFields id="drill-setup" setup={formTableSetup} onUpdate={onFormTableSetupChange} />

            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">解算结果库</span>
              <select
                disabled={simulated}
                value={formGametype}
                class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                mix={on('change', onFormGametypeChange)}
              >
                {(gameModes.length ? gameModes : [{ id: 'Cash6mGeneral_6mNL50R50', name: 'Cash • 6Max • NL50' }]).map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </label>

            {simulated ? (
              <div class="flex flex-col gap-1">
                <label for="drill-setup-depth" class="text-text-secondary">你的起始筹码（BB）</label>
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
                <span class="text-text-secondary">筹码深度 (bb)</span>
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
              <span class="text-text-secondary">起始场景</span>
              <select
                value={simulated ? 'preflop' : formStartSpot}
                disabled={simulated}
                class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                mix={on('change', onFormStartSpotChange)}
              >
                <option value="preflop">翻前</option>
                <option value="flop">翻牌</option>
                <option value="custom">自定义</option>
              </select>
            </label>

            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">底池类型</span>
              <select
                value={formPotType}
                disabled={simulated}
                class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                mix={on('change', onFormPotTypeChange)}
              >
                {['SRP', '3bet', '4bet', '5bet', 'iso', 'limp'].map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </label>

            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">Hero 位置</span>
              <select
                value={simulated ? 'random' : formHeroPos}
                disabled={simulated}
                class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                mix={on('change', onFormHeroPosChange)}
              >
                <option value="random">随机的</option>
                {SEAT_POSITIONS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </label>

            <label class="flex flex-col gap-1">
              <span class="text-text-secondary">GTO 对手位置</span>
              <select
                value={simulated ? 'random' : formVillainPos}
                disabled={simulated}
                class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                mix={on('change', onFormVillainPosChange)}
              >
                <option value="random">随机的</option>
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
              <span>默认收藏此练习预设（可在左侧栏筛选「仅收藏」快速定位）</span>
            </label>
          </div>

          <div class="flex justify-end gap-2 pt-2 border-t border-white/10">
            <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}>
              取消
            </button>
            <button type="button" class="rw-btn rw-btn-md rw-btn-primary" mix={on('click', () => { void saveDrillForm() })}>
              保存预设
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
    const {
      importJsonText,
      importDrillsJson,
      setImportDialogRef,
      onImportJsonTextInput,
    } = handle.props

    return (
      <dialog
        class="rw-dialog"
        aria-label="导入练习预设 JSON"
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
            <h2 class="text-[17px] font-bold">导入练习预设 JSON</h2>
            <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}>
              ✕
            </button>
          </div>
          <textarea
            rows={7}
            value={importJsonText}
            placeholder='粘贴导出的 JSON（如 {"drills":[...]}）'
            class="w-full rounded border border-white/15 bg-paper-elevation3 p-3 text-[12px] font-mono"
            mix={on('input', onImportJsonTextInput)}
          />
          <div class="flex justify-end gap-2">
            <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}>
              取消
            </button>
            <button type="button" class="rw-btn rw-btn-md rw-btn-primary" mix={on('click', () => { void importDrillsJson() })}>
              导入到我的预设
            </button>
          </div>
        </div>
      </dialog>
    )
  }
}
