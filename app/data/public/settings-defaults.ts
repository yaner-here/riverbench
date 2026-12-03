export const DEFAULT_DASHBOARD_TILES: readonly string[] = [
  'StudySolutions_lib',
  'PracticeTrainer',
  'AnalyzeFilesV4',
  'StudyCustomSolutions',
  'PracticeRangeBuilder',
  'AnalyzeHandsV4',
  'StudyReports',
  'external_HelpCenter',
]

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
  boardDealMotion: 'system' | 'full' | 'off'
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

export const DEFAULT_APPEARANCE_COLORS: CardColorPalette = {
  call: '#398861',
  check: '#469481',
  fold: '#303036',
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

export function createDefaultAppearancePrefs(): AppearancePrefs {
  return {
    version: 1,
    theme: 'dark',
    preset: 'default',
    deckColors: 4,
    cardTheme: 'colored',
    boardDealMotion: 'system',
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

export interface HotkeysPrefs {
  global: {
    toggleUnits: string
    switchEvUnits: string
    focusMode: string
    resetHistory: string
    openQuickSelect: string
    paintMode: string
    toggleGrouping: string
  }
  study: {
    studySpot: string
    practiceSpot: string
    expandPanel: string
    prevNode: string
    nextNode: string
  }
  rangeBuilder: {
    undo: string
    redo: string
    nextBrush: string
  }
  replayer: {
    arrowNav: boolean
    prevStep: string
    nextStep: string
    toggleReplay: string
  }
  practice: {
    fold: string
    checkCall: string
    betRaise: string
    allIn: string
    nextHand: string
    repeatHand: string
  }
}

export function createDefaultHotkeysPrefs(): HotkeysPrefs {
  return {
    global: {
      toggleUnits: 'Space',
      switchEvUnits: 'Shift+Space',
      focusMode: 'f',
      resetHistory: 'j',
      openQuickSelect: 'g',
      paintMode: 'b',
      toggleGrouping: 's',
    },
    study: {
      studySpot: 'Shift+S',
      practiceSpot: 'm',
      expandPanel: 'l',
      prevNode: 'ArrowLeft',
      nextNode: 'ArrowRight',
    },
    rangeBuilder: {
      undo: 'Control+z',
      redo: 'Control+y',
      nextBrush: 'Tab',
    },
    replayer: {
      arrowNav: true,
      prevStep: 'ArrowLeft',
      nextStep: 'ArrowRight',
      toggleReplay: 'Space',
    },
    practice: {
      fold: '1',
      checkCall: '2',
      betRaise: '3',
      allIn: '4',
      nextHand: 'e',
      repeatHand: 'r',
    },
  }
}
