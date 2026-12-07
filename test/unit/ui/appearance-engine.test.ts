import { expect, test } from 'bun:test'
import { createDefaultAppearancePrefs } from '../../../app/data/public/settings-defaults.ts'
import {
  APPEARANCE_CHANGE_EVENT,
  APPEARANCE_PRESETS,
  APPEARANCE_STORAGE_KEY,
  applyAppearancePrefs,
  applyPresetToPrefs,
  formatBetValue,
  formatEvValue,
  getPreferredSeat,
  loadAppearancePrefs,
  parseSavedAppearance,
  normalizeAppearancePrefs,
} from '../../../app/ui/public/preferences/appearance-engine.ts'
import { installDomGlobals } from '../../support/dom-globals.ts'

test('community card motion defaults to following the system for older settings', () => {
  expect(parseSavedAppearance('{"theme":"light"}')?.boardDealMotion).toBe('system')
  expect(normalizeAppearancePrefs({ boardDealMotion: 'full' }).boardDealMotion).toBe('full')
  expect(normalizeAppearancePrefs({ boardDealMotion: 'off' }).boardDealMotion).toBe('off')
  expect(normalizeAppearancePrefs({ boardDealMotion: false }).boardDealMotion).toBe('system')
})

test('resetting to the default palette restores gray Fold while loading preserves saved colors', () => {
  const defaults = createDefaultAppearancePrefs()
  expect(defaults.colors.fold).toBe('#303036')

  const oldColors = { ...defaults.colors, fold: '#3f7197', range: '#123456' }
  const oldDefault = { ...defaults, colors: oldColors }
  expect(parseSavedAppearance(JSON.stringify(oldDefault))?.colors).toEqual(oldColors)
  expect(normalizeAppearancePrefs({ ...oldDefault, preset: 'custom' }).colors).toEqual(oldColors)
  const aqua = applyPresetToPrefs(defaults, 'aqua')
  expect(normalizeAppearancePrefs(aqua).colors).toEqual(aqua.colors)
  expect(applyPresetToPrefs(aqua, 'default').colors.fold).toBe('#303036')
})

test('Appearance Engine defines all 11 presets, 19 color slots, 2/4 deck toggle, shadows, seats & units', () => {
  expect(APPEARANCE_PRESETS.map((p) => p.name)).toEqual([
    'Custom',
    'Default',
    'Aqua',
    'Toxic',
    'Lego',
    'Dark',
    'Minimalist',
    'Forest',
    'Late Night',
    'Vibes',
    'Safari',
  ])

  const env = installDomGlobals()
  try {
    let prefs = applyPresetToPrefs(createDefaultAppearancePrefs(), 'aqua')
    prefs = {
      ...prefs,
      deckColors: 2,
      cardTheme: 'blank',
      textShadow: 'outlined',
      showMatrixNumbers: false,
      displayBetAs: 'bb+pot%',
      displayEvAs: 'pct',
      actionsGrouping: '4',
      preferredSeat: { ...prefs.preferredSeat, 6: 3 },
    }

    const applied = applyAppearancePrefs(prefs)
    expect(applied.preset).toBe('aqua')
    expect(applied.deckColors).toBe(2)
    expect(env.attrs.get('data-deck-colors')).toBe('2')
    expect(env.attrs.get('data-card-theme')).toBe('blank')
    expect(env.attrs.get('data-actions-grouping')).toBe('4')
    // In 2-color deck, diamonds match hearts and clubs match spades
    expect(env.cssProps.get('--clr-diamonds')).toBe(applied.colors.hearts)
    expect(env.cssProps.get('--clr-clubs')).toBe(applied.colors.spades)
    expect(env.cssProps.get('--clr-F')).toBe(applied.colors.fold)
    expect(env.cssProps.get('--range-cell-text-shadow')).toContain('#000')
    expect(env.store.has(APPEARANCE_STORAGE_KEY)).toBe(true)
    expect(env.dispatched.some((d) => d.type === APPEARANCE_CHANGE_EVENT)).toBe(true)
    expect(env.fetchCalls.some((c) => c.url === '/accounts/settings/' && c.method === 'PATCH')).toBe(true)

    expect(getPreferredSeat(applied, 6)).toBe(3)
    expect(formatBetValue(5, 10, 'bb+pot%')).toBe('5bb (50%)')
    expect(formatEvValue(2.5, 10, 'pct')).toBe('+25.0%')
  } finally {
    env.restore()
  }
})

test('applying a light blank-card theme preserves local settings if account settings are empty', () => {
  const env = installDomGlobals()
  try {
    const localAppearance = applyAppearancePrefs({ theme: 'light', cardTheme: 'blank', preset: 'aqua' }, { persistRemote: false })
    expect(env.attrs.get('data-theme')).toBe('light')
    expect(env.attrs.get('data-card-theme')).toBe('blank')
    expect(env.attrs.get('data-deck-theme')).toBe('blank')
    expect(env.cssProps.has('--palette-paper-elevation5')).toBe(false)
    expect(env.cssProps.has('--palette-paper-elevation9')).toBe(false)
    expect(env.cssProps.has('--palette-primary-main')).toBe(false)

    const preservedAppearance = parseSavedAppearance('{}') ?? loadAppearancePrefs()
    expect(preservedAppearance.theme).toBe('light')
    expect(preservedAppearance.cardTheme).toBe('blank')
    expect(preservedAppearance.preset).toBe(localAppearance.preset)

  } finally {
    env.restore()
  }
})
