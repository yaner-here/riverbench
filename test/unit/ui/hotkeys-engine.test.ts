import { expect, test } from 'bun:test'
import { createDefaultHotkeysPrefs } from '../../../app/data/public/settings-defaults.ts'
import {
  HOTKEY_TRIGGER_EVENT,
  HOTKEYS_STORAGE_KEY,
  hydrateHotkeysFromServer,
  installGlobalHotkeys,
  matchHotkeyEvent,
  resetHotkeysToDefault,
  saveHotkeysPrefs,
  updateHotkeyBinding,
} from '../../../app/ui/public/preferences/hotkeys-engine.ts'
import { installDomGlobals } from '../../support/dom-globals.ts'

test('Hotkeys Engine matches defaults, skips editable inputs, toggles focus mode, rebinds & resets', () => {
  const defaults = createDefaultHotkeysPrefs()
  expect(defaults.global.toggleUnits).toBe('Space')
  expect(defaults.global.switchEvUnits).toBe('Shift+Space')
  expect(defaults.global.focusMode).toBe('f')
  expect(defaults.global.paintMode).toBe('b')
  expect(defaults.global.resetHistory).toBe('j')
  expect(defaults.global.openQuickSelect).toBe('g')
  expect(defaults.global.toggleGrouping).toBe('s')
  expect(defaults.rangeBuilder.undo).toBe('Control+z')
  expect(defaults.rangeBuilder.redo).toBe('Control+y')
  expect(defaults.practice.fold).toBe('1')
  expect(defaults.practice.repeatHand).toBe('r')

  // Skips editable input elements
  expect(
    matchHotkeyEvent(
      {
        key: 'f',
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        metaKey: false,
        defaultPrevented: false,
        target: { tagName: 'INPUT' } as unknown as EventTarget,
      },
      defaults,
      'study',
    ),
  ).toBeNull()

  // Matches Space on body in global scope
  expect(
    matchHotkeyEvent(
      {
        key: ' ',
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        metaKey: false,
        defaultPrevented: false,
        target: null,
      },
      defaults,
      'study',
    ),
  ).toEqual({ category: 'global', action: 'toggleUnits', key: 'Space' })

  const env = installDomGlobals()
  try {
    const controller = new AbortController()
    installGlobalHotkeys(controller.signal)
    const kdListeners = [...(env.listeners.get('keydown') ?? [])]
    expect(kdListeners.length).toBe(1)

    let prevented = false
    kdListeners[0]!({
      key: 'f',
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      metaKey: false,
      defaultPrevented: false,
      target: null,
      preventDefault: () => {
        prevented = true
      },
    } as unknown as KeyboardEvent)
    expect(prevented).toBe(false)
    expect(env.doc.body.dataset.focusMode).toBe('true')
    expect(env.dispatched.some((d) => d.type === HOTKEY_TRIGGER_EVENT)).toBe(true)

    const updated = updateHotkeyBinding('global', 'focusMode', 'Shift+F')
    expect(updated.global.focusMode).toBe('Shift+F')
    expect(env.store.has(HOTKEYS_STORAGE_KEY)).toBe(true)

    const reset = resetHotkeysToDefault()
    expect(reset.global.focusMode).toBe('f')
    controller.abort()
  } finally {
    env.restore()
  }
})

test('turning off replay arrows keeps Space bound to playback', () => {
  const hk = createDefaultHotkeysPrefs()
  hk.replayer.arrowNav = false
  const spaceMatch = matchHotkeyEvent(
    {
      key: ' ',
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      metaKey: false,
      defaultPrevented: false,
      target: null,
    },
    hk,
    'replayer',
  )
  expect(spaceMatch).toEqual({ category: 'replayer', action: 'toggleReplay', key: 'Space' })
  const leftMatch = matchHotkeyEvent(
    {
      key: 'ArrowLeft',
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      metaKey: false,
      defaultPrevented: false,
      target: null,
    },
    hk,
    'replayer',
  )
  expect(leftMatch).toBeNull()
})

test('malformed account hotkeys preserve the local binding', () => {
  const env = installDomGlobals()
  try {
    const customHotkeys = createDefaultHotkeysPrefs()
    customHotkeys.global.focusMode = 'Shift+F'
    saveHotkeysPrefs(customHotkeys, { persistRemote: false })
    const preservedHotkeys = hydrateHotkeysFromServer({ hotkeysJson: '{bad json' })
    expect(preservedHotkeys.global.focusMode).toBe('Shift+F')
  } finally {
    env.restore()
  }
})
