/**
 * River Workbench Appearance & Theme Engine.
 * Manages 11 presets, 19 customizable color slots, 2/4-color deck, card themes,
 * text shadows, matrix number visibility, preferred seats (2..10), bet/EV units,
 * and actions grouping with live CSS variable mutation + remote persistence.
 */
import { routes } from '../../routes.ts'

export type AppearancePresetId =
  | 'custom'
  | 'default'
  | 'aqua'
  | 'toxic'
  | 'lego'
  | 'dark'
  | 'minimalist'
  | 'forest'
  | 'late-night'
  | 'vibes'
  | 'safari'

export type ColorSlotKey =
  | 'call'
  | 'check'
  | 'fold'
  | 'raise'
  | 'small'
  | 'medium'
  | 'large'
  | 'overbet'
  | 'range'
  | 'gradientStart'
  | 'gradientEnd'
  | 'oop'
  | 'ip'
  | 'oopPlus'
  | 'spades'
  | 'hearts'
  | 'diamonds'
  | 'clubs'
  | 'cardBack'

export type CardColorPalette = Record<ColorSlotKey, string>

export type TextShadowStyle = 'none' | 'drop' | 'raised' | 'outlined'
export type CardThemeMode = 'colored' | 'blank'
export type BetDisplayUnit = 'bb' | 'pot%' | 'bb+pot%' | 'pot%+bb'
export type EvDisplayUnit = 'bb' | 'pct'
export type MttEvDisplayUnit = 'cste' | 'bb' | 'icm'
export type RangeChartStyle = 'centered' | 'left' | 'bars'
export type ActionsGroupingMode = 'none' | '4' | 'all'

export interface AppearancePrefs {
  version: 1
  theme: 'dark' | 'light'
  preset: AppearancePresetId
  deckColors: 2 | 4
  cardTheme: CardThemeMode
  cardBack: string
  textShadow: TextShadowStyle
  showMatrixNumbers: boolean
  preferredSeat: Record<number, number>
  displayBetAs: BetDisplayUnit
  displayEvAs: EvDisplayUnit
  displayMttEvAs: MttEvDisplayUnit
  rangeChartStyle: RangeChartStyle
  actionsGrouping: ActionsGroupingMode
  colors: CardColorPalette
}

export interface AppearancePresetDefinition {
  id: AppearancePresetId
  name: string
  subtitle: string
  feltBg: string
  feltRing: string
  colors: Partial<CardColorPalette>
}

export const APPEARANCE_STORAGE_KEY = 'workbench:appearance-prefs'
export const APPEARANCE_CHANGE_EVENT = 'workbench:appearance-change'

export const DEFAULT_APPEARANCE_COLORS: CardColorPalette = {
  call: '#398861',
  check: '#469481',
  fold: '#3f7197',
  raise: '#ac5655',
  small: '#b77f55',
  medium: '#ab5f59',
  large: '#8d517b',
  overbet: '#644f9c',
  range: '#98dcb0',
  gradientStart: '#263e31',
  gradientEnd: '#74c9a0',
  oop: '#6d84c3',
  ip: '#e4a36c',
  oopPlus: '#a683cf',
  spades: '#504f4f',
  hearts: '#ad0e04',
  diamonds: '#2235c5',
  clubs: '#0ead2c',
  cardBack: '#1f2937',
}

export const APPEARANCE_PRESETS: ReadonlyArray<AppearancePresetDefinition> = [
  {
    id: 'custom',
    name: 'Custom',
    subtitle: '手动自定义配色方案',
    feltBg: '#132520',
    feltRing: '#26262a',
    colors: {},
  },
  {
    id: 'default',
    name: 'Default',
    subtitle: '经典 River Workbench 绿红蓝配色',
    feltBg: '#132520',
    feltRing: '#26262a',
    colors: { ...DEFAULT_APPEARANCE_COLORS },
  },
  {
    id: 'aqua',
    name: 'Aqua',
    subtitle: '深海青蓝高对比色调',
    feltBg: '#102930',
    feltRing: '#1b3d47',
    colors: {
      fold: '#1e88e5',
      call: '#26a69a',
      check: '#2bbbad',
      raise: '#ef5350',
      small: '#4dd0e1',
      medium: '#ef5350',
      large: '#ab47bc',
      overbet: '#7e57c2',
      range: '#80deea',
      gradientStart: '#0f2f38',
      gradientEnd: '#26c6da',
      oop: '#4fc3f7',
      ip: '#4db6ac',
      oopPlus: '#9575cd',
      cardBack: '#0f2b33',
    },
  },
  {
    id: 'toxic',
    name: 'Toxic',
    subtitle: '荧光柠檬绿与品红赛博风',
    feltBg: '#172312',
    feltRing: '#2b3b1e',
    colors: {
      fold: '#5c6bc0',
      call: '#9ccc65',
      check: '#7cb342',
      raise: '#ec407a',
      small: '#d4e157',
      medium: '#ff4081',
      large: '#ab47bc',
      overbet: '#8e24aa',
      range: '#c6ff00',
      gradientStart: '#1f3314',
      gradientEnd: '#9ccc65',
      oop: '#7986cb',
      ip: '#aed581',
      oopPlus: '#f06292',
      cardBack: '#1b2b14',
    },
  },
  {
    id: 'lego',
    name: 'Lego',
    subtitle: '鲜明积木原色高辨识度',
    feltBg: '#172133',
    feltRing: '#2b3b55',
    colors: {
      fold: '#1565c0',
      call: '#2e7d32',
      check: '#43a047',
      raise: '#d32f2f',
      small: '#f9a825',
      medium: '#ef6c00',
      large: '#c62828',
      overbet: '#6a1b9a',
      range: '#fdd835',
      gradientStart: '#1e3a5f',
      gradientEnd: '#f9a825',
      oop: '#42a5f5',
      ip: '#66bb6a',
      oopPlus: '#ffa726',
      cardBack: '#1e3a8a',
    },
  },
  {
    id: 'dark',
    name: 'Dark',
    subtitle: '极简冷灰低亮度夜间模式',
    feltBg: '#141416',
    feltRing: '#232327',
    colors: {
      fold: '#455a64',
      call: '#388e3c',
      check: '#2e7d32',
      raise: '#b71c1c',
      small: '#78909c',
      medium: '#c62828',
      large: '#880e4f',
      overbet: '#4a148c',
      range: '#80cbc4',
      gradientStart: '#1c1c20',
      gradientEnd: '#4f5b62',
      oop: '#78909c',
      ip: '#81c784',
      oopPlus: '#90a4ae',
      cardBack: '#121316',
    },
  },
  {
    id: 'minimalist',
    name: 'Minimalist',
    subtitle: '柔和低饱和专业长时研究',
    feltBg: '#18181b',
    feltRing: '#27272a',
    colors: {
      fold: '#546e7a',
      call: '#66bb6a',
      check: '#4db6ac',
      raise: '#e57373',
      small: '#a1887f',
      medium: '#e57373',
      large: '#ba68c8',
      overbet: '#7986cb',
      range: '#a5d6a7',
      gradientStart: '#23272a',
      gradientEnd: '#689f78',
      oop: '#90a4ae',
      ip: '#a5d6a7',
      oopPlus: '#b39ddb',
      cardBack: '#27272a',
    },
  },
  {
    id: 'forest',
    name: 'Forest',
    subtitle: '深林翡翠与大地色',
    feltBg: '#0f261c',
    feltRing: '#1b3b2c',
    colors: {
      fold: '#3b6978',
      call: '#2d8a5e',
      check: '#4e9f76',
      raise: '#b85042',
      small: '#c48f65',
      medium: '#b85042',
      large: '#845ec2',
      overbet: '#4b4453',
      range: '#8ee4af',
      gradientStart: '#133325',
      gradientEnd: '#52b788',
      oop: '#5eaaa8',
      ip: '#74c69d',
      oopPlus: '#b7b7a4',
      cardBack: '#0d3b2e',
    },
  },
  {
    id: 'late-night',
    name: 'Late Night',
    subtitle: '午夜靛蓝与霓虹紫红',
    feltBg: '#0d1024',
    feltRing: '#1b2042',
    colors: {
      fold: '#3949ab',
      call: '#43a047',
      check: '#00897b',
      raise: '#d81b60',
      small: '#fb8c00',
      medium: '#e91e63',
      large: '#8e24aa',
      overbet: '#5e35b1',
      range: '#7c4dff',
      gradientStart: '#121633',
      gradientEnd: '#5c6bc0',
      oop: '#5c6bc0',
      ip: '#26a69a',
      oopPlus: '#ab47bc',
      cardBack: '#172554',
    },
  },
  {
    id: 'vibes',
    name: 'Vibes',
    subtitle: '粉彩珊瑚与薰衣草色调',
    feltBg: '#1c1629',
    feltRing: '#2d2342',
    colors: {
      fold: '#5b8fb9',
      call: '#52b788',
      check: '#48cae4',
      raise: '#ff6b6b',
      small: '#f4a261',
      medium: '#e76f51',
      large: '#b56576',
      overbet: '#9d4edd',
      range: '#82ded1',
      gradientStart: '#291f3d',
      gradientEnd: '#9d4edd',
      oop: '#90e0ef',
      ip: '#ffcad4',
      oopPlus: '#cdb4db',
      cardBack: '#3b0764',
    },
  },
  {
    id: 'safari',
    name: 'Safari',
    subtitle: '琥珀沙丘与橄榄绿',
    feltBg: '#1f1912',
    feltRing: '#33291e',
    colors: {
      fold: '#8d6e63',
      call: '#7cb342',
      check: '#558b2f',
      raise: '#ff7043',
      small: '#ffb74d',
      medium: '#ff7043',
      large: '#d84315',
      overbet: '#6d4c41',
      range: '#dce775',
      gradientStart: '#2d2318',
      gradientEnd: '#afb42b',
      oop: '#bcaaa4',
      ip: '#aed581',
      oopPlus: '#ffcc80',
      cardBack: '#422006',
    },
  },
]

export const CARD_BACK_SWATCHES: ReadonlyArray<{ id: string; label: string; color: string }> = [
  { id: 'carbon', label: 'Carbon Slate', color: '#1f2937' },
  { id: 'emerald', label: 'Emerald Felt', color: '#0d3b2e' },
  { id: 'royal', label: 'Royal Navy', color: '#172554' },
  { id: 'crimson', label: 'Crimson Velvet', color: '#450a0a' },
  { id: 'obsidian', label: 'Obsidian', color: '#111827' },
  { id: 'amber', label: 'Royal Gold', color: '#422006' },
]

export const COLOR_SLOT_GROUPS: ReadonlyArray<{
  title: string
  slots: ReadonlyArray<{ key: ColorSlotKey; label: string }>
}> = [
  {
    title: '动作颜色 · Actions',
    slots: [
      { key: 'fold', label: 'Fold (弃牌)' },
      { key: 'check', label: 'Check (过牌)' },
      { key: 'call', label: 'Call (跟注)' },
      { key: 'raise', label: 'Raise / Bet (加注)' },
    ],
  },
  {
    title: '下注尺度 · Bet Sizes',
    slots: [
      { key: 'small', label: 'Small' },
      { key: 'medium', label: 'Medium' },
      { key: 'large', label: 'Large' },
      { key: 'overbet', label: 'Overbet' },
    ],
  },
  {
    title: '范围与渐变 · Range & Gradient',
    slots: [
      { key: 'range', label: 'Range (范围主色)' },
      { key: 'gradientStart', label: 'Gradient Start' },
      { key: 'gradientEnd', label: 'Gradient End' },
    ],
  },
  {
    title: '玩家位置 · Players',
    slots: [
      { key: 'oop', label: 'OOP' },
      { key: 'ip', label: 'IP' },
      { key: 'oopPlus', label: 'OOP+1' },
    ],
  },
  {
    title: '花色与牌背 · Suits & Back',
    slots: [
      { key: 'spades', label: 'Spades (♠)' },
      { key: 'hearts', label: 'Hearts (♥)' },
      { key: 'diamonds', label: 'Diamonds (♦)' },
      { key: 'clubs', label: 'Clubs (♣)' },
      { key: 'cardBack', label: 'Card Back (牌背)' },
    ],
  },
]

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i

export function createDefaultAppearancePrefs(): AppearancePrefs {
  return {
    version: 1,
    theme: 'dark',
    preset: 'default',
    deckColors: 4,
    cardTheme: 'colored',
    cardBack: DEFAULT_APPEARANCE_COLORS.cardBack,
    textShadow: 'drop',
    showMatrixNumbers: true,
    preferredSeat: { 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0 },
    displayBetAs: 'bb',
    displayEvAs: 'bb',
    displayMttEvAs: 'cste',
    rangeChartStyle: 'centered',
    actionsGrouping: 'none',
    colors: { ...DEFAULT_APPEARANCE_COLORS },
  }
}

export function normalizeAppearancePrefs(raw: unknown): AppearancePrefs {
  const base = createDefaultAppearancePrefs()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base
  const obj = raw as Record<string, unknown>

  const validPreset = APPEARANCE_PRESETS.some((p) => p.id === obj.preset)
    ? (obj.preset as AppearancePresetId)
    : base.preset
  const theme = obj.theme === 'light' || obj.theme === 'dark' ? obj.theme : base.theme
  const deckColors = obj.deckColors === 2 || obj.deckColors === 4 ? obj.deckColors : base.deckColors
  const cardTheme = obj.cardTheme === 'blank' || obj.cardTheme === 'colored' ? obj.cardTheme : base.cardTheme
  const textShadow =
    obj.textShadow === 'none' || obj.textShadow === 'drop' || obj.textShadow === 'raised' || obj.textShadow === 'outlined'
      ? obj.textShadow
      : base.textShadow
  const showMatrixNumbers = typeof obj.showMatrixNumbers === 'boolean' ? obj.showMatrixNumbers : base.showMatrixNumbers
  const displayBetAs =
    obj.displayBetAs === 'bb' ||
    obj.displayBetAs === 'pot%' ||
    obj.displayBetAs === 'bb+pot%' ||
    obj.displayBetAs === 'pot%+bb'
      ? obj.displayBetAs
      : base.displayBetAs
  const displayEvAs = obj.displayEvAs === 'bb' || obj.displayEvAs === 'pct' ? obj.displayEvAs : base.displayEvAs
  const displayMttEvAs =
    obj.displayMttEvAs === 'cste' || obj.displayMttEvAs === 'bb' || obj.displayMttEvAs === 'icm'
      ? obj.displayMttEvAs
      : base.displayMttEvAs
  const rangeChartStyle =
    obj.rangeChartStyle === 'centered' || obj.rangeChartStyle === 'left' || obj.rangeChartStyle === 'bars'
      ? obj.rangeChartStyle
      : base.rangeChartStyle
  const actionsGrouping =
    obj.actionsGrouping === 'none' || obj.actionsGrouping === '4' || obj.actionsGrouping === 'all'
      ? obj.actionsGrouping
      : base.actionsGrouping

  const colors: CardColorPalette = { ...base.colors }
  if (obj.colors && typeof obj.colors === 'object' && !Array.isArray(obj.colors)) {
    const rawColors = obj.colors as Record<string, unknown>
    for (const key of Object.keys(base.colors) as ColorSlotKey[]) {
      const val = rawColors[key]
      if (typeof val === 'string' && HEX_COLOR_RE.test(val)) {
        colors[key] = val.toLowerCase()
      }
    }
  }

  let cardBack = base.cardBack
  if (typeof obj.cardBack === 'string' && HEX_COLOR_RE.test(obj.cardBack)) {
    cardBack = obj.cardBack.toLowerCase()
    colors.cardBack = cardBack
  } else {
    cardBack = colors.cardBack
  }

  const preferredSeat: Record<number, number> = { ...base.preferredSeat }
  if (obj.preferredSeat && typeof obj.preferredSeat === 'object' && !Array.isArray(obj.preferredSeat)) {
    const seatMap = obj.preferredSeat as Record<string, unknown>
    for (let size = 2; size <= 10; size++) {
      const candidate = Number(seatMap[String(size)])
      if (Number.isInteger(candidate) && candidate >= 0 && candidate < size) {
        preferredSeat[size] = candidate
      }
    }
  }

  return {
    version: 1,
    theme,
    preset: validPreset,
    deckColors,
    cardTheme,
    cardBack,
    textShadow,
    showMatrixNumbers,
    preferredSeat,
    displayBetAs,
    displayEvAs,
    displayMttEvAs,
    rangeChartStyle,
    actionsGrouping,
    colors,
  }
}

export function applyPresetToPrefs(current: AppearancePrefs, presetId: AppearancePresetId): AppearancePrefs {
  const def = APPEARANCE_PRESETS.find((p) => p.id === presetId)
  if (!def) return current
  if (presetId === 'custom') {
    return { ...current, preset: 'custom' }
  }
  const mergedColors: CardColorPalette = {
    ...DEFAULT_APPEARANCE_COLORS,
    ...def.colors,
  }
  return {
    ...current,
    preset: presetId,
    cardBack: mergedColors.cardBack,
    colors: mergedColors,
  }
}

export function textShadowCssValue(style: TextShadowStyle): string {
  switch (style) {
    case 'none':
      return 'none'
    case 'drop':
      return '#0009 0px 0px 0.5px, 1px 0px 2px #0009'
    case 'raised':
      return '0 -1px 0 rgba(0, 0, 0, 0.8), 0 1px 2px rgba(0, 0, 0, 0.65)'
    case 'outlined':
      return '-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000'
  }
}

export function loadAppearancePrefs(): AppearancePrefs {
  if (typeof window === 'undefined') return createDefaultAppearancePrefs()
  try {
    const raw = window.localStorage.getItem(APPEARANCE_STORAGE_KEY)
    if (!raw) return createDefaultAppearancePrefs()
    return normalizeAppearancePrefs(JSON.parse(raw))
  } catch {
    return createDefaultAppearancePrefs()
  }
}

export interface ApplyAppearanceOptions {
  persistRemote?: boolean
  persistLocal?: boolean
}

let inMemoryPrefs: AppearancePrefs = createDefaultAppearancePrefs()

export function applyAppearancePrefs(
  input: AppearancePrefs | Partial<AppearancePrefs>,
  options: ApplyAppearanceOptions = {},
): AppearancePrefs {
  const prefs = normalizeAppearancePrefs({ ...inMemoryPrefs, ...input })
  inMemoryPrefs = prefs
  const { persistRemote = true, persistLocal = true } = options

  if (typeof document !== 'undefined') {
    const root = document.documentElement
    const s = root.style
    const { colors } = prefs

    s.setProperty('--clr-F', colors.fold)
    s.setProperty('--clr-C', colors.call)
    s.setProperty('--clr-X', colors.check)
    s.setProperty('--clr-R1', colors.raise)
    s.setProperty('--clr-R_default', colors.raise)
    s.setProperty('--clr-R1_2', colors.small)
    s.setProperty('--clr-R2', colors.medium)
    s.setProperty('--clr-R3', colors.large)
    s.setProperty('--clr-R4', colors.overbet)
    s.setProperty('--clr-small', colors.small)
    s.setProperty('--clr-medium', colors.medium)
    s.setProperty('--clr-large', colors.large)
    s.setProperty('--clr-overbet', colors.overbet)
    s.setProperty('--clr-range', colors.range)
    s.setProperty('--clr-gradient-start', colors.gradientStart)
    s.setProperty('--clr-gradient-end', colors.gradientEnd)
    s.setProperty('--clr-player_oop', colors.oop)
    s.setProperty('--clr-player_ip', colors.ip)
    s.setProperty('--clr-player_oop_plus', colors.oopPlus)
    s.setProperty('--clr-card-back', prefs.cardBack)

    // 2-color vs 4-color deck suit overrides
    s.setProperty('--clr-spades', colors.spades)
    s.setProperty('--clr-hearts', colors.hearts)
    s.setProperty('--clr-diamonds', prefs.deckColors === 2 ? colors.hearts : colors.diamonds)
    s.setProperty('--clr-clubs', prefs.deckColors === 2 ? colors.spades : colors.clubs)

    s.setProperty('--range-cell-text-shadow', textShadowCssValue(prefs.textShadow))

    if (prefs.theme === 'light') {
      root.style.colorScheme = 'light'
      s.setProperty('--palette-background-default', '#f3f4f6')
      s.setProperty('--palette-paper-elevation0', '#f3f4f6')
      s.setProperty('--palette-paper-elevation1', '#ffffff')
      s.setProperty('--palette-paper-elevation2', '#f9fafb')
      s.setProperty('--palette-paper-elevation3', '#f1f5f9')
      s.setProperty('--palette-paper-elevation4', '#e2e8f0')
      s.setProperty('--palette-paper-elevation5', '#cbd5e1')
      s.setProperty('--palette-paper-elevation6', '#bcc7d6')
      s.setProperty('--palette-paper-elevation7', '#adb9ca')
      s.setProperty('--palette-paper-elevation8', '#94a3b8')
      s.setProperty('--palette-paper-elevation9', '#64748b')
      s.setProperty('--palette-text-primary', '#111827')
      s.setProperty('--palette-text-secondary', '#4b5563')
      s.setProperty('--palette-text-disabled', '#9ca3af')
      s.setProperty('--palette-primary-main', '#047857')
      s.setProperty('--clr-white-in-primary', '#ffffff')
      s.setProperty('--palette-action-active', 'rgba(17, 24, 39, 0.56)')
      s.setProperty('--palette-action-hover', 'rgba(17, 24, 39, 0.06)')
      s.setProperty('--palette-action-selected', 'rgba(17, 24, 39, 0.12)')
      s.setProperty('--palette-secondary-main', 'rgba(17, 24, 39, 0.08)')
      s.setProperty('--palette-components-toggle-group-fill', 'rgba(15, 23, 42, 0.06)')
    } else {
      root.style.colorScheme = 'dark'
      s.removeProperty('--palette-background-default')
      s.removeProperty('--palette-paper-elevation0')
      s.removeProperty('--palette-paper-elevation1')
      s.removeProperty('--palette-paper-elevation2')
      s.removeProperty('--palette-paper-elevation3')
      s.removeProperty('--palette-paper-elevation4')
      s.removeProperty('--palette-paper-elevation5')
      s.removeProperty('--palette-paper-elevation6')
      s.removeProperty('--palette-paper-elevation7')
      s.removeProperty('--palette-paper-elevation8')
      s.removeProperty('--palette-paper-elevation9')
      s.removeProperty('--palette-text-primary')
      s.removeProperty('--palette-text-secondary')
      s.removeProperty('--palette-text-disabled')
      s.removeProperty('--palette-primary-main')
      s.removeProperty('--clr-white-in-primary')
      s.removeProperty('--palette-action-active')
      s.removeProperty('--palette-action-hover')
      s.removeProperty('--palette-action-selected')
      s.removeProperty('--palette-secondary-main')
      s.removeProperty('--palette-components-toggle-group-fill')
    }

    root.setAttribute('data-deck-colors', String(prefs.deckColors))
    root.setAttribute('data-card-theme', prefs.cardTheme)
    root.setAttribute('data-deck-theme', prefs.cardTheme)
    root.setAttribute('data-theme', prefs.theme)
    root.setAttribute('data-preset', prefs.preset)
    root.setAttribute('data-text-shadow', prefs.textShadow)
    root.setAttribute('data-show-numbers', prefs.showMatrixNumbers ? 'true' : 'false')
    root.setAttribute('data-bet-unit', prefs.displayBetAs)
    root.setAttribute('data-ev-unit', prefs.displayEvAs)
    root.setAttribute('data-actions-grouping', prefs.actionsGrouping)
  }

  if (persistLocal && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(prefs))
    } catch {
      // ignore storage quota errors
    }
  }

  if (persistRemote && typeof fetch === 'function' && typeof window !== 'undefined') {
    void fetch(routes.workbenchApi.accountsSettingsPatch.href(), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appearance: prefs }),
    }).catch(() => undefined)
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(APPEARANCE_CHANGE_EVENT, { detail: prefs }))
  }

  return prefs
}

export function hydrateAppearanceFromServer(settings?: { appearanceJson?: string } | null): AppearancePrefs {
  const local = loadAppearancePrefs()
  if (!settings?.appearanceJson) {
    return applyAppearancePrefs(local, { persistRemote: false })
  }
  try {
    const parsed = JSON.parse(settings.appearanceJson) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.keys(parsed).length === 0) {
      return applyAppearancePrefs(local, { persistRemote: false })
    }
    return applyAppearancePrefs(normalizeAppearancePrefs(parsed), { persistRemote: false })
  } catch {
    return applyAppearancePrefs(local, { persistRemote: false })
  }
}

export function getPreferredSeat(prefs: AppearancePrefs, tableSize: number): number {
  const clamped = Math.min(10, Math.max(2, Math.round(tableSize)))
  const seat = prefs.preferredSeat[clamped] ?? 0
  return seat >= 0 && seat < clamped ? seat : 0
}

export function formatBetValue(betBb: number, potBb: number, unit: BetDisplayUnit): string {
  const pct = potBb > 0 ? Math.round((betBb / potBb) * 100) : 0
  const bbStr = Number.isInteger(betBb) ? `${betBb}bb` : `${betBb.toFixed(1)}bb`
  switch (unit) {
    case 'bb':
      return bbStr
    case 'pot%':
      return `${pct}%`
    case 'bb+pot%':
      return `${bbStr} (${pct}%)`
    case 'pot%+bb':
      return `${pct}% (${bbStr})`
  }
}

export function formatEvValue(evBb: number, potBb: number, unit: EvDisplayUnit): string {
  if (unit === 'pct') {
    const pct = potBb > 0 ? (evBb / potBb) * 100 : 0
    return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`
  }
  return `${evBb >= 0 ? '+' : ''}${evBb.toFixed(2)} bb`
}
