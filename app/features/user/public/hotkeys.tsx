import { on } from 'remix/component'
import { getUiLocale } from '../../../ui/public/i18n/locale-scope.tsx'
import { getUserCopy } from './copy.ts'
import type { Handle, Dispatched } from 'remix/component'
import type { HotkeysPrefs } from '../../../data/public/settings-defaults.ts'
import { HOTKEY_CATALOG, HOTKEY_CATEGORIES, type HotkeyCategory, type HotkeyCatalogItem } from '../../../ui/public/preferences/hotkeys-engine.ts'

type HotkeyGroupsProps = {
  hotkeys: HotkeysPrefs
  railKeys: boolean
  replayKeys: boolean
  onRailKeysChange: (e: Dispatched<Event, HTMLInputElement>) => void
  onReplayKeysChange: (e: Dispatched<Event, HTMLInputElement>) => void
  onPendingComboClick: (cat: { id: HotkeyCategory; labelZh: string; labelEn: string; }, item: HotkeyCatalogItem, currentKey: string) => void
}

export function HotkeyGroups(handle: Handle<HotkeyGroupsProps>) {
  return () => {
    const locale = getUiLocale(handle)
    const copy = getUserCopy(locale)
    const {
      hotkeys,
      railKeys,
      replayKeys,
      onRailKeysChange,
      onReplayKeysChange,
      onPendingComboClick,
    } = handle.props

    return (
      <div class="flex flex-col gap-3.5">
        {HOTKEY_CATEGORIES.map((cat) => {
          const items = HOTKEY_CATALOG.filter((item) => item.category === cat.id)
          const groupBindings = hotkeys[cat.id] as Record<string, string | boolean>
          return (
            <div key={cat.id} class="rw-surface flex flex-col gap-2 p-4" data-tst={`hotkey-group-${cat.id}`}>
              <div class="mb-1 flex flex-wrap items-center justify-between gap-2">
                <h2 class="text-[14px] font-semibold text-primary-main">
                  {locale === 'zh' ? cat.labelZh : cat.labelEn}
                </h2>
                <div class="flex items-center gap-3">
                  {cat.id === 'study' ? (
                    <label class="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-text-secondary" for="hotkeys-study-rail">
                      <input
                        id="hotkeys-study-rail"
                        name="studyActionRailKeys"
                        type="checkbox"
                        checked={railKeys}
                        mix={on('change', onRailKeysChange)}
                      />
                      <span>{copy.nodeKeys}</span>
                    </label>
                  ) : cat.id === 'replayer' ? (
                    <label class="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-text-secondary" for="hotkeys-replay-arrows">
                      <input
                        id="hotkeys-replay-arrows"
                        name="replayArrowKeys"
                        type="checkbox"
                        checked={replayKeys}
                        mix={on('change', onReplayKeysChange)}
                      />
                      <span>{copy.replayKeys}</span>
                    </label>
                  ) : null}
                  <span class="text-[11px] text-text-secondary">{copy.bindings(items.length)}</span>
                </div>
              </div>
              {items.map((item) => {
                const currentKey = String(groupBindings[item.action] ?? item.defaultKey)
                return (
                  <div
                    key={`${cat.id}.${item.action}`}
                    class="rw-surface-2 flex items-center justify-between gap-3 px-3 py-2 text-[13px]"
                  >
                    <div class="min-w-0">
                      <div class="font-medium text-text-primary">{locale === 'zh' ? item.labelZh : item.labelEn}</div>
                      <div class="text-[11px] text-text-secondary">{locale === 'zh' ? item.descriptionZh : item.descriptionEn}</div>
                    </div>
                    <button
                      type="button"
                      data-tst={`hotkey-bind-${cat.id}-${item.action}`}
                      class="inline-flex shrink-0 items-center gap-2 rounded-sm border border-white/15 bg-paper-elevation5 px-2.5 py-1 text-[12px] font-semibold text-text-primary transition hover:border-primary-main hover:text-primary-main"
                      mix={on('click', () => onPendingComboClick(cat, item, currentKey))}
                    >
                      <kbd class="font-mono">{currentKey}</kbd>
                      <span class="text-[10px] text-text-secondary">{copy.changeBinding}</span>
                    </button>
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
    )
  }
}

type HotkeyCaptureDialogProps = {
  rebindingTarget: { category: HotkeyCategory; action: string; label: string; current: string; }
  pendingCombo: string
  onRebindingTargetClick: () => void
  onHotkeysClick: () => void
}

export function HotkeyCaptureDialog(handle: Handle<HotkeyCaptureDialogProps>) {
  return () => {
    const locale = getUiLocale(handle)
    const copy = getUserCopy(locale)
    const { rebindingTarget, pendingCombo, onRebindingTargetClick, onHotkeysClick } = handle.props

    return (
      <div
        class="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
        role="dialog"
        aria-modal="true"
        aria-label={copy.rebind}
        data-tst="hotkey-capture-modal"
      >
        <div class="flex w-full max-w-sm flex-col gap-4 rounded-lg border border-white/15 bg-paper-elevation2 p-5 shadow-elevation-9">
          <div>
            <h3 class="font-heading text-[16px] font-semibold text-text-primary">{copy.rebind}</h3>
            <p class="mt-1 text-[12px] text-text-secondary">{rebindingTarget.label}</p>
          </div>
          <div class="flex flex-col items-center gap-2 rounded-md border border-dashed border-primary-main/40 bg-paper-elevation3 py-6 text-center">
            <span class="text-[13px] font-medium text-text-secondary">
              {pendingCombo ? copy.captured : copy.pressKeys}
            </span>
            <kbd class="rounded-sm border border-white/20 bg-paper-elevation5 px-3 py-1.5 font-mono text-[16px] font-bold text-primary-main">
              {pendingCombo || rebindingTarget.current}
            </kbd>
          </div>
          <div class="flex justify-end gap-2">
            <button
              type="button"
              class="rw-btn rw-btn-md rw-btn-outline"
              mix={on('click', onRebindingTargetClick)}
            >
              {copy.cancel}
            </button>
            <button
              type="button"
              class="rw-btn rw-btn-md rw-btn-primary"
              disabled={!pendingCombo}
              data-tst="hotkey-capture-save"
              mix={on('click', onHotkeysClick)}
            >
              {copy.saveBinding}
            </button>
          </div>
        </div>
      </div>
    )
  }
}
