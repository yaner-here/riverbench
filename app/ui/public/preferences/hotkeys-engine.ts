/**
 * RiverBench Global & Page-Scoped Hotkeys Engine.
 * Categories: Global, Study, Range Builder, Hand Replayer, Practice.
 * Dispatches `rwb:hotkey` events, syncs Focus Mode (`b`/`f`), and persists to `/accounts/settings/`.
 */
import { routes } from '../../../routes.ts'
import { isImeComposing } from '../dialog-utils.ts'
import { applyReplayArrowKeys } from './settings-hotkeys.ts'
import { type HotkeysPrefs, createDefaultHotkeysPrefs } from '../../../data/public/settings-defaults.ts'

export type HotkeyCategory = 'global' | 'study' | 'rangeBuilder' | 'replayer' | 'practice'

export interface HotkeyCatalogItem {
  category: HotkeyCategory
  action: string
  labelZh: string
  labelEn: string
  descriptionZh: string
  descriptionEn: string
  defaultKey: string
}

export const HOTKEYS_STORAGE_KEY = 'rwb:hotkeys-prefs'
export const HOTKEYS_CHANGE_EVENT = 'rwb:hotkeys-change'
export const HOTKEY_TRIGGER_EVENT = 'rwb:hotkey'
export const FOCUS_MODE_EVENT = 'rwb:focus-mode'

export const HOTKEY_CATEGORIES: ReadonlyArray<{
  id: HotkeyCategory
  labelZh: string
  labelEn: string
}> = [
  { id: 'global', labelZh: '全局', labelEn: 'Global' },
  { id: 'study', labelZh: '学习', labelEn: 'Study' },
  { id: 'rangeBuilder', labelZh: '范围构建', labelEn: 'Range Builder' },
  { id: 'replayer', labelZh: '手牌回放器', labelEn: 'Hand Replayer' },
  { id: 'practice', labelZh: '练习模式', labelEn: 'Trainer' },
]

export const HOTKEY_CATALOG: ReadonlyArray<HotkeyCatalogItem> = [
  // Global
  {
    category: 'global',
    action: 'toggleUnits',
    labelZh: '切换 BB 与底池百分比',
    labelEn: 'Toggle BB / %pot units',
    descriptionZh: '切换下注尺寸与底池比例单位显示',
    descriptionEn: 'Switch bet sizes between BB and a percentage of the pot.',
    defaultKey: 'Space',
  },
  {
    category: 'global',
    action: 'switchEvUnits',
    labelZh: '切换 EV 显示单位',
    labelEn: 'Switch EV conversion units',
    descriptionZh: '在 EV(bb) 与 EV% 之间快速切换',
    descriptionEn: 'Switch EV between BB and a percentage of the pot.',
    defaultKey: 'Shift+Space',
  },
  {
    category: 'global',
    action: 'focusMode',
    labelZh: '专注模式',
    labelEn: 'Toggle Focus Mode',
    descriptionZh: '隐藏页脚及非核心装饰区，专注牌桌与矩阵',
    descriptionEn: 'Hide secondary interface elements to focus on the table and range matrix.',
    defaultKey: 'f',
  },
  {
    category: 'global',
    action: 'resetHistory',
    labelZh: '重置行动历史',
    labelEn: 'Reset action history',
    descriptionZh: '回到当前街或牌局的初始决策节点',
    descriptionEn: 'Return to the first decision of the current street or hand.',
    defaultKey: 'j',
  },
  {
    category: 'global',
    action: 'openQuickSelect',
    labelZh: '打开快捷选择',
    labelEn: 'Open Quick Select',
    descriptionZh: '打开快速手牌/局面切换器',
    descriptionEn: 'Open the hand and spot picker.',
    defaultKey: 'g',
  },
  {
    category: 'global',
    action: 'paintMode',
    labelZh: '绘图模式 / 专注快捷切换',
    labelEn: 'Paint mode / Focus toggle',
    descriptionZh: '在范围画笔模式或专注工作区之间切换',
    descriptionEn: 'Switch between range painting and the focused workspace.',
    defaultKey: 'b',
  },
  {
    category: 'global',
    action: 'toggleGrouping',
    labelZh: '切换行动分组',
    labelEn: 'Toggle actions grouping',
    descriptionZh: '在未分组 / 4组 / 合并下注尺寸间切换',
    descriptionEn: 'Switch between ungrouped, four-group, and merged bet sizes.',
    defaultKey: 's',
  },
  // Study
  {
    category: 'study',
    action: 'studySpot',
    labelZh: '研究当前局面',
    labelEn: 'Study current spot',
    descriptionZh: '打开策略研究以深入分析当前局面',
    descriptionEn: 'Open the current spot in Study for a closer look.',
    defaultKey: 'Shift+S',
  },
  {
    category: 'study',
    action: 'practiceSpot',
    labelZh: '练习当前局面或切换视图',
    labelEn: 'Practice spot / Switch view',
    descriptionZh: '从研究节点直接发起训练或切换矩阵视图',
    descriptionEn: 'Launch a practice spot from Study or change the matrix view.',
    defaultKey: 'm',
  },
  {
    category: 'study',
    action: 'expandPanel',
    labelZh: '展开 / 折叠右侧面板',
    labelEn: 'Expand / Collapse panel',
    descriptionZh: '扩展或收起右侧详情与范围栏',
    descriptionEn: 'Show or hide the details and range panel.',
    defaultKey: 'l',
  },
  {
    category: 'study',
    action: 'prevNode',
    labelZh: '上一行动节点',
    labelEn: 'Previous action node',
    descriptionZh: '沿行动轨回退至上一个决策点',
    descriptionEn: 'Go to the previous decision on the action rail.',
    defaultKey: 'ArrowLeft',
  },
  {
    category: 'study',
    action: 'nextNode',
    labelZh: '下一行动节点',
    labelEn: 'Next action node',
    descriptionZh: '沿行动轨前进至下一个决策点',
    descriptionEn: 'Go to the next decision on the action rail.',
    defaultKey: 'ArrowRight',
  },
  // Range Builder
  {
    category: 'rangeBuilder',
    action: 'undo',
    labelZh: '撤销绘制',
    labelEn: 'Undo range edit',
    descriptionZh: '撤销上一次 169 格矩阵涂色操作',
    descriptionEn: 'Undo the last edit in the 169-cell matrix.',
    defaultKey: 'Control+z',
  },
  {
    category: 'rangeBuilder',
    action: 'redo',
    labelZh: '重做绘制',
    labelEn: 'Redo range edit',
    descriptionZh: '重做被撤销的范围涂色操作',
    descriptionEn: 'Restore the last range edit you undid.',
    defaultKey: 'Control+y',
  },
  {
    category: 'rangeBuilder',
    action: 'nextBrush',
    labelZh: '切换下一画笔动作',
    labelEn: 'Cycle brush action',
    descriptionZh: '依次切换加注、跟注和弃牌画笔',
    descriptionEn: 'Cycle through the raise, call, and fold brushes.',
    defaultKey: 'Tab',
  },
  // Replayer
  {
    category: 'replayer',
    action: 'prevStep',
    labelZh: '回放上一步 (←)',
    labelEn: 'Previous replay step',
    descriptionZh: '手牌回放器向后回退一步',
    descriptionEn: 'Step backward in the hand replayer.',
    defaultKey: 'ArrowLeft',
  },
  {
    category: 'replayer',
    action: 'nextStep',
    labelZh: '回放下一步 (→)',
    labelEn: 'Next replay step',
    descriptionZh: '手牌回放器向前推进一步',
    descriptionEn: 'Step forward in the hand replayer.',
    defaultKey: 'ArrowRight',
  },
  {
    category: 'replayer',
    action: 'toggleReplay',
    labelZh: '暂停 / 继续回放',
    labelEn: 'Play / Pause replay',
    descriptionZh: '切换手牌自动逐街回放状态',
    descriptionEn: 'Start or pause automatic hand replay.',
    defaultKey: 'Space',
  },
  // Practice
  {
    category: 'practice',
    action: 'fold',
    labelZh: '行动 1 · 弃牌',
    labelEn: 'Action 1 · Fold',
    descriptionZh: '在训练器中快速选择第 1 个动作 / 弃牌',
    descriptionEn: 'Choose action 1 or fold in the trainer.',
    defaultKey: '1',
  },
  {
    category: 'practice',
    action: 'checkCall',
    labelZh: '行动 2 · 过牌或跟注',
    labelEn: 'Action 2 · Check / Call',
    descriptionZh: '在训练器中快速选择第 2 个动作 / 过牌或跟注',
    descriptionEn: 'Choose action 2 or check or call in the trainer.',
    defaultKey: '2',
  },
  {
    category: 'practice',
    action: 'betRaise',
    labelZh: '行动 3 · 下注或加注',
    labelEn: 'Action 3 · Bet / Raise',
    descriptionZh: '在训练器中快速选择第 3 个动作 / 加注',
    descriptionEn: 'Choose action 3 or bet or raise in the trainer.',
    defaultKey: '3',
  },
  {
    category: 'practice',
    action: 'allIn',
    labelZh: '行动 4 · 全下',
    labelEn: 'Action 4 · All-In',
    descriptionZh: '在训练器中快速选择第 4 个动作或全下',
    descriptionEn: 'Choose action 4 or go all-in in the trainer.',
    defaultKey: '4',
  },
  {
    category: 'practice',
    action: 'nextHand',
    labelZh: '下一手牌',
    labelEn: 'Deal next hand',
    descriptionZh: '发下一手训练手牌',
    descriptionEn: 'Deal the next practice hand.',
    defaultKey: 'e',
  },
  {
    category: 'practice',
    action: 'repeatHand',
    labelZh: '重玩当前手牌',
    labelEn: 'Repeat current hand',
    descriptionZh: '从头重新训练当前牌局',
    descriptionEn: 'Restart practice for the current hand.',
    defaultKey: 'r',
  },
]

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta'])

export function normalizeKeyCombo(combo: string): string {
  const parts = combo
    .split('+')
    .map((s) => s.trim())
    .filter(Boolean)
  if (parts.length === 0) return ''
  const mods: string[] = []
  let main = ''
  for (const part of parts) {
    const lower = part.toLowerCase()
    if (lower === 'ctrl' || lower === 'control') {
      if (!mods.includes('Control')) mods.push('Control')
    } else if (lower === 'shift') {
      if (!mods.includes('Shift')) mods.push('Shift')
    } else if (lower === 'alt' || lower === 'option') {
      if (!mods.includes('Alt')) mods.push('Alt')
    } else if (lower === 'meta' || lower === 'cmd' || lower === 'command') {
      if (!mods.includes('Meta')) mods.push('Meta')
    } else if (lower === 'space' || part === ' ') {
      main = 'Space'
    } else if (part.length === 1) {
      main = mods.includes('Shift') ? part.toUpperCase() : part.toLowerCase()
    } else {
      main = part
    }
  }
  const ordered = ['Control', 'Shift', 'Alt', 'Meta'].filter((m) => mods.includes(m))
  return main ? [...ordered, main].join('+') : ''
}

export function formatKeyCombo(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey'>): string {
  if (!event.key || MODIFIER_KEYS.has(event.key)) return ''
  const mods: string[] = []
  if (event.ctrlKey) mods.push('Control')
  if (event.shiftKey) mods.push('Shift')
  if (event.altKey) mods.push('Alt')
  if (event.metaKey) mods.push('Meta')
  let keyName = event.key === ' ' || event.key === 'Spacebar' ? 'Space' : event.key
  if (keyName.length === 1) {
    keyName = event.shiftKey ? keyName.toUpperCase() : keyName.toLowerCase()
  }
  return [...mods, keyName].join('+')
}

export function normalizeHotkeysPrefs(raw: unknown): HotkeysPrefs {
  const base = createDefaultHotkeysPrefs()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base
  const obj = raw as Record<string, unknown>

  const copyGroup = <T extends Record<string, string | boolean>>(target: T, source: unknown): T => {
    if (!source || typeof source !== 'object' || Array.isArray(source)) return target
    const src = source as Record<string, unknown>
    const out = { ...target }
    for (const key of Object.keys(target)) {
      if (typeof target[key] === 'boolean' && typeof src[key] === 'boolean') {
        ;(out as Record<string, unknown>)[key] = src[key]
      } else if (typeof target[key] === 'string' && typeof src[key] === 'string') {
        const normalized = normalizeKeyCombo(src[key] as string)
        if (normalized) (out as Record<string, unknown>)[key] = normalized
      }
    }
    return out
  }

  return {
    global: copyGroup(base.global, obj.global),
    study: copyGroup(base.study, obj.study),
    rangeBuilder: copyGroup(base.rangeBuilder, obj.rangeBuilder),
    replayer: copyGroup(base.replayer, obj.replayer),
    practice: copyGroup(base.practice, obj.practice),
  }
}

let inMemoryHotkeys: HotkeysPrefs = createDefaultHotkeysPrefs()
let capturePaused = false

export function setHotkeyCapturePaused(paused: boolean): void {
  capturePaused = paused
}

export function loadHotkeysPrefs(): HotkeysPrefs {
  if (typeof window === 'undefined') return createDefaultHotkeysPrefs()
  try {
    const raw = window.localStorage.getItem(HOTKEYS_STORAGE_KEY)
    if (!raw) return createDefaultHotkeysPrefs()
    inMemoryHotkeys = normalizeHotkeysPrefs(JSON.parse(raw))
    return inMemoryHotkeys
  } catch {
    return createDefaultHotkeysPrefs()
  }
}

export function saveHotkeysPrefs(
  next: HotkeysPrefs,
  options: { persistRemote?: boolean; persistLocal?: boolean } = {},
): HotkeysPrefs {
  const normalized = normalizeHotkeysPrefs(next)
  inMemoryHotkeys = normalized
  const { persistRemote = true, persistLocal = true } = options

  applyReplayArrowKeys(normalized.replayer.arrowNav, { persist: persistLocal })

  if (persistLocal && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(HOTKEYS_STORAGE_KEY, JSON.stringify(normalized))
    } catch {
      // ignore
    }
  }

  if (persistRemote && typeof fetch === 'function' && typeof window !== 'undefined') {
    void fetch(routes.workbenchApi.accountsSettingsPatch.href(), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hotkeys: normalized }),
    }).catch(() => undefined)
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(HOTKEYS_CHANGE_EVENT, { detail: normalized }))
  }

  return normalized
}

export function hydrateHotkeysFromServer(settings?: { hotkeysJson?: string } | null): HotkeysPrefs {
  const local = loadHotkeysPrefs()
  if (!settings?.hotkeysJson) {
    return saveHotkeysPrefs(local, { persistRemote: false })
  }
  try {
    const parsed = JSON.parse(settings.hotkeysJson) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.keys(parsed).length === 0) {
      return saveHotkeysPrefs(local, { persistRemote: false })
    }
    return saveHotkeysPrefs(normalizeHotkeysPrefs(parsed), { persistRemote: false })
  } catch {
    return saveHotkeysPrefs(local, { persistRemote: false })
  }
}

export function resetHotkeysToDefault(options?: { persistRemote?: boolean }): HotkeysPrefs {
  return saveHotkeysPrefs(createDefaultHotkeysPrefs(), options)
}

export function updateHotkeyBinding(
  category: HotkeyCategory,
  action: string,
  combo: string,
  options?: { persistRemote?: boolean },
): HotkeysPrefs {
  const normalizedCombo = normalizeKeyCombo(combo)
  if (!normalizedCombo) return inMemoryHotkeys
  const current = inMemoryHotkeys
  const group = { ...(current[category] as Record<string, string | boolean>) }
  if (!(action in group) || typeof group[action] !== 'string') return current
  group[action] = normalizedCombo
  const next = {
    ...current,
    [category]: group,
  } as HotkeysPrefs
  return saveHotkeysPrefs(next, options)
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false
  const el = target as { tagName?: unknown; isContentEditable?: unknown }
  if (typeof el.tagName === 'string') {
    const tag = el.tagName.toUpperCase()
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  }
  return el.isContentEditable === true
}

function isInteractiveControl(target: EventTarget | null): boolean {
  if (!target || typeof Element === 'undefined' || !(target instanceof Element)) return false
  return Boolean(target.closest('button, a[href], summary, [role="button"], [role="menuitem"], [role="tab"]'))
}

function detectActiveRouteCategory(): HotkeyCategory | null {
  if (typeof document === 'undefined') return null
  const page = document.body?.dataset?.initialPage || ''
  if (page === 'study') return 'study'
  if (page === 'practice') return 'practice'
  if (page === 'analyze') return 'replayer'
  const path = typeof window !== 'undefined' ? window.location.pathname : ''
  if (path.startsWith('/study') || path.startsWith('/solutions')) return 'study'
  if (path.startsWith('/practice')) return 'practice'
  if (path.startsWith('/analyze')) return 'replayer'
  return null
}

export interface HotkeyMatch {
  category: HotkeyCategory
  action: string
  key: string
}

export function matchHotkeyEvent(
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey' | 'target' | 'defaultPrevented'> & {
    isComposing?: boolean
    keyCode?: number
  },
  prefs: HotkeysPrefs = inMemoryHotkeys,
  activeRouteCategory: HotkeyCategory | null = detectActiveRouteCategory(),
): HotkeyMatch | null {
  if (event.defaultPrevented || capturePaused || isImeComposing(event)) return null
  if (isEditableTarget(event.target)) return null

  const combo = formatKeyCombo(event)
  if (!combo) return null

  // Do not hijack Space when user is activating a focused button/link/tab
  if (combo === 'Space' && isInteractiveControl(event.target)) return null

  // 1. Check route-scoped bindings first if applicable
  const searchOrder: HotkeyCategory[] = []
  if (activeRouteCategory === 'practice') {
    searchOrder.push('practice', 'rangeBuilder')
  } else if (activeRouteCategory === 'study') {
    searchOrder.push('study')
  } else if (activeRouteCategory === 'replayer') {
    searchOrder.push('replayer')
  }
  searchOrder.push('global')

  for (const cat of searchOrder) {
    const group = prefs[cat] as Record<string, string | boolean>
    for (const [action, binding] of Object.entries(group)) {
      if (cat === 'replayer' && !prefs.replayer.arrowNav && (action === 'prevStep' || action === 'nextStep')) {
        continue
      }
      if (typeof binding !== 'string') continue
      if (normalizeKeyCombo(binding).toLowerCase() === combo.toLowerCase()) {
        return { category: cat, action, key: combo }
      }
    }
  }

  return null
}

export function toggleFocusMode(next?: boolean): boolean {
  if (typeof document === 'undefined') return Boolean(next)
  const current = document.body.dataset.focusMode === 'true'
  const resolved = typeof next === 'boolean' ? next : !current
  document.body.dataset.focusMode = resolved ? 'true' : 'false'
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(FOCUS_MODE_EVENT, { detail: { focusMode: resolved } }))
  }
  return resolved
}

export function installGlobalHotkeys(signal?: AbortSignal): () => void {
  if (typeof document === 'undefined') return () => undefined
  inMemoryHotkeys = loadHotkeysPrefs()

  const handler = (event: KeyboardEvent) => {
    if (isImeComposing(event)) return
    const match = matchHotkeyEvent(event, inMemoryHotkeys)
    if (!match) return

    if (match.category === 'global' && (match.action === 'focusMode' || match.action === 'paintMode')) {
      if (match.action === 'focusMode' || detectActiveRouteCategory() !== 'practice') {
        toggleFocusMode()
      }
    }

    if (match.key === 'Space' || match.key === 'Shift+Space') {
      event.preventDefault()
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(HOTKEY_TRIGGER_EVENT, {
          detail: {
            category: match.category,
            action: match.action,
            key: match.key,
          },
        }),
      )
    }
  }

  document.addEventListener('keydown', handler, signal ? { signal } : undefined)
  return () => document.removeEventListener('keydown', handler)
}
