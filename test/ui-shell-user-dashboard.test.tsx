/** @jsxImportSource remix/component */
import { describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { RemixNode } from 'remix/component'
import { renderToStream } from 'remix/component/server'

import { ALL_SHORTCUT_TILES, DEFAULT_SELECTED_TILE_IDS, DashboardView } from '../app/actions/public/dashboard-view.tsx'
import { UserPage } from '../app/actions/user/public/user-view.tsx'
import { createDefaultAppearancePrefs, createDefaultHotkeysPrefs } from '../app/data/public/settings-defaults.ts'
import { openGtoLibrarySqlite } from '../app/data/storage/drizzle/connection.ts'
import { createDrizzleStorageContext } from '../app/data/storage/index.ts'
import { createAppRouter } from '../app/router.ts'
import {
  APPEARANCE_CHANGE_EVENT,
  APPEARANCE_PRESETS,
  APPEARANCE_STORAGE_KEY,
  applyAppearancePrefs,
  applyPresetToPrefs,
  formatBetValue,
  formatEvValue,
  getPreferredSeat,
  hydrateAppearanceFromServer,
  normalizeAppearancePrefs,
} from '../app/ui/public/appearance-engine.ts'
import {
  HOTKEY_TRIGGER_EVENT,
  HOTKEYS_STORAGE_KEY,
  hydrateHotkeysFromServer,
  installGlobalHotkeys,
  matchHotkeyEvent,
  resetHotkeysToDefault,
  saveHotkeysPrefs,
  updateHotkeyBinding,
} from '../app/ui/public/hotkeys-engine.ts'
import {
  DICTIONARIES,
  LANG_CHANGE_EVENT,
  LOCALE_STORAGE_KEY,
  SUPPORTED_LANGUAGES,
  setLocale,
  t,
} from '../app/ui/public/i18n.ts'
import { WorkbenchNavigation, megaMenus } from '../app/ui/public/navigation.tsx'

const resolveClientEntry = async (id: string, component: { name: string }) => ({
  href: id.includes('navigation') ? '/assets/app/ui/public/navigation.tsx' : '/test/client.js',
  exportName: component.name,
  importMap: { imports: {} },
  preloads: [],
})

async function renderHtml(node: RemixNode): Promise<string> {
  return await new Response(renderToStream(node, { resolveClientEntry })).text()
}

function withIsolatedApp(run: (app: ReturnType<typeof createAppRouter>) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), 'rw-ui-shell-'))
  const gtoPath = join(dir, 'gto.sqlite')
  const wbPath = join(dir, 'wb.sqlite')
  const gto = openGtoLibrarySqlite(gtoPath, { readonly: false })
  gto.sqlite.close()

  const storage = createDrizzleStorageContext({
    workbenchDbPath: wbPath,
    gtoDbPath: gtoPath,
    readonlyGto: true,
    seedDefaults: true,
  })
  const app = createAppRouter({ storage })
  return run(app).finally(() => {
    storage.close()
    Bun.gc(true)
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  })
}

function installDomGlobals() {
  const store = new Map<string, string>()
  const cssProps = new Map<string, string>()
  const attrs = new Map<string, string>()
  const dispatched: Array<{ type: string; detail: unknown }> = []
  const listeners = new Map<string, Set<EventListener>>()
  const fetchCalls: Array<{ url: string; method: string; body: string }> = []

  const prevWindow = (globalThis as Record<string, unknown>).window
  const prevDoc = (globalThis as Record<string, unknown>).document
  const prevFetch = globalThis.fetch

  const doc = {
    documentElement: {
      lang: 'zh-CN',
      style: {
        colorScheme: 'dark',
        setProperty: (k: string, v: string) => cssProps.set(k, v),
        removeProperty: (k: string) => cssProps.delete(k),
      },
      setAttribute: (k: string, v: string) => attrs.set(k, v),
    },
    body: {
      dataset: { initialPage: 'study', focusMode: 'false' } as Record<string, string>,
    },
    addEventListener: (type: string, cb: EventListener) => {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(cb)
    },
    removeEventListener: (type: string, cb: EventListener) => {
      listeners.get(type)?.delete(cb)
    },
    querySelectorAll: () => [],
  }

  const win = {
    location: { pathname: '/study/study' },
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    },
    dispatchEvent: (ev: Event) => {
      const ce = ev as CustomEvent
      dispatched.push({ type: ev.type, detail: ce.detail })
      return true
    },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }

  ;(globalThis as Record<string, unknown>).document = doc
  ;(globalThis as Record<string, unknown>).window = win
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    fetchCalls.push({
      url: String(input),
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? init.body : '',
    })
    return new Response(JSON.stringify({ ok: true }), { status: 200 })
  }) as unknown as typeof fetch

  return {
    store,
    cssProps,
    attrs,
    dispatched,
    listeners,
    fetchCalls,
    doc,
    restore() {
      ;(globalThis as Record<string, unknown>).window = prevWindow
      ;(globalThis as Record<string, unknown>).document = prevDoc
      globalThis.fetch = prevFetch
    },
  }
}

describe('Appearance, Hotkeys & i18n Engines', () => {
  test('saved temporary action palettes return to the original preset colors', () => {
    const defaults = createDefaultAppearancePrefs()
    const bright = {
      fold: '#ababab', check: '#69c27e', call: '#4dc0b5', raise: '#ffa39b',
      small: '#f69b94', medium: '#ec928b', large: '#de857e', overbet: '#d07973',
    }
    const restored = normalizeAppearancePrefs({
      ...defaults,
      colors: { ...defaults.colors, ...bright, range: '#123456' },
    })
    expect(restored.colors).toEqual({ ...defaults.colors, range: '#123456' })

    const aqua = applyPresetToPrefs(defaults, 'aqua')
    const savedAqua = normalizeAppearancePrefs({
      ...aqua,
      colors: {
        ...aqua.colors, fold: '#696969', check: '#397949', raise: '#a85853',
        small: '#a0524d', medium: '#964944', large: '#833734', overbet: '#702624',
      },
    })
    expect(savedAqua.colors).toEqual(aqua.colors)
    expect(normalizeAppearancePrefs({
      ...defaults, preset: 'custom', colors: { ...defaults.colors, fold: '#ababab' },
    }).colors.fold).toBe('#ababab')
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

  test('i18n supports all 18 workbench languages with Experimental badges and live setLocale()', async () => {
    expect(SUPPORTED_LANGUAGES.length).toBe(18)
    expect(SUPPORTED_LANGUAGES.filter((l) => l.experimental).length).toBeGreaterThan(0)
    expect(DICTIONARIES.zh['dash.practiceStats']).toBe('站内练习数据')
    expect(DICTIONARIES.en['dash.practiceStats']).toBe('Practice Stats')

    const env = installDomGlobals()
    try {
      await setLocale('en')
      expect(t('nav.play')).toBe('Play')
      expect(env.store.get(LOCALE_STORAGE_KEY)).toBe('en')
      expect(env.doc.documentElement.lang).toBe('en')
      expect(env.dispatched.some((d) => d.type === LANG_CHANGE_EVENT)).toBe(true)
      expect(env.fetchCalls.some((c) => c.url === '/accounts/settings/' && c.body.includes('"en"'))).toBe(true)

      // Restore zh for subsequent SSR checks
      await setLocale('zh', { persistRemote: false })
      expect(t('nav.play')).toBe('游戏')
    } finally {
      env.restore()
    }
  })
})

describe('Global Shell, Auth Gate, Dashboard & User Settings SSR + APIs', () => {
  test('Navigation shell renders enabled btn-logout, standalone upload link, distinct help guides, and promo code modal', async () => {
    const html = await renderHtml(<WorkbenchNavigation page="dashboard" />)
    expect(html).toContain('<header class="rw-topbar')
    expect(html).toContain('data-tst="btn-logout"')
    expect(html).not.toMatch(/data-tst="btn-logout"[^>]*disabled/)
    expect(html).toContain('data-tst="upload-button"')
    expect(html).toContain('href="/analyze/uploads"')
    expect(html).not.toContain('id="uploads-onboarding-anchor"')
    expect(html).toContain('href="/study/guide"')
    expect(html).toContain('href="/practice/guide"')
    expect(html).toContain('href="/analyze/guide"')
    expect(html).not.toContain('data-tst="menu_item_discord"')
    expect(html).toContain('data-tst="promo-code-input"')
    expect(megaMenus.study.rows.map((r) => r.tst)).toContain('study-menu-link-StudySolutions')
    expect(megaMenus.practice.rows.map((r) => r.tst)).toContain('practice-menu-link-PracticeTrainer')
    expect(megaMenus.analyze.rows.map((r) => r.tst)).toContain('analyze-menu-link-AnalyzeHandsV4')
  })

  test('Dashboard renders 8 unique default tiles + 5 extra tiles without duplicate destinations or fake telemetry', async () => {
    expect(ALL_SHORTCUT_TILES.length).toBe(13)
    expect(DEFAULT_SELECTED_TILE_IDS.length).toBe(8)
    // Every shortcut tile must point to a strictly unique route href
    const tileHrefs = ALL_SHORTCUT_TILES.map((tile) => `${tile.page}:${tile.sub ?? ''}`)
    expect(new Set(tileHrefs).size).toBe(ALL_SHORTCUT_TILES.length)

    const html = await renderHtml(<DashboardView />)
    expect(html).toContain('id="dashboard"')
    expect(html).not.toContain('href="/tools"')
    expect(html).toContain('使用指南')
    expect(html).toContain('站内练习数据')
    expect(html).toContain('站外分析数据')
    expect(html).toContain('data-tst="dashboard-settings-dialog"')
    expect(html).toMatch(/data-tst="dash-practice-hands"[^>]*>0<\/div>/)
    expect(html).toMatch(/data-tst="dash-analyze-hands"[^>]*>0<\/div>/)
    expect(html).not.toMatch(/data-tst="dash-practice-hands"[^>]*>159<\/div>/)
    expect(html).not.toMatch(/data-tst="dash-analyze-hands"[^>]*>297<\/div>/)
    expect(html).not.toContain('… 45')
    expect(html).not.toContain('Jungleman')
    expect(html).not.toContain('4d 5h left')

    for (const id of DEFAULT_SELECTED_TILE_IDS) {
      expect(html).toContain(`data-tst="dashboard-settings-selected:${id}"`)
    }
    const extraIds = ALL_SHORTCUT_TILES.map((t) => t.id).filter((id) => !DEFAULT_SELECTED_TILE_IDS.includes(id))
    expect(extraIds.length).toBe(5)
    for (const id of extraIds) {
      expect(html).toContain(`data-tst="dashboard-settings-available:${id}"`)
    }
  })

  test('User account SSR does not leak hardcoded player@example.com fallback', async () => {
    const accountHtml = await renderHtml(<UserPage section="account" />)
    expect(accountHtml).toContain('data-tst="account-email"')
    expect(accountHtml).not.toContain('player@example.com')
    expect(accountHtml).not.toContain('data-tst="btn-switch-account"')
  })

  test('UserPage renders 5 non-overlapping Appearance tabs, 5 Hotkey groups, 18 Language cards, and /code', async () => {
    const appearanceHtml = await renderHtml(<UserPage section="appearance" />)
    for (const tabId of ['colors', 'cards', 'text', 'seat', 'other']) {
      expect(appearanceHtml).toContain(`data-tst="appearance-tab-${tabId}"`)
    }
    expect(appearanceHtml).not.toContain('data-tst="appearance-tab-trainer"')
    expect(appearanceHtml).toContain('data-tst="color-picker-call"')
    expect(appearanceHtml).not.toContain('data-tst="color-picker-cardBack"')

    const subHtml = await renderHtml(<UserPage section="subscription" />)
    expect(subHtml).not.toContain('data-tst="subscription-header-redeem-code"')

    const hotkeysHtml = await renderHtml(<UserPage section="hotkeys" />)
    for (const group of ['global', 'study', 'rangeBuilder', 'replayer', 'practice']) {
      expect(hotkeysHtml).toContain(`data-tst="hotkey-group-${group}"`)
    }
    expect(hotkeysHtml).toContain('Reset to default')

    const langHtml = await renderHtml(<UserPage section="lang" />)
    for (const lang of SUPPORTED_LANGUAGES) {
      expect(langHtml).toContain(`data-tst="language-card-${lang.code}"`)
    }
    expect(langHtml).toContain('Experimental')

    const codeHtml = await renderHtml(<UserPage section="code" />)
    expect(codeHtml).toContain('data-tst="user-promo-code-input"')
    expect(codeHtml).toContain('data-tst="user-promo-code-submit"')
  })

  test('Login route SSR & end-to-end multi-user session, dashboard shortcuts, and promo code APIs work', async () => {
    await withIsolatedApp(async (app) => {
      const loggedOutLoginRes = await app.fetch(
        new Request('http://127.0.0.1/login', { headers: { Cookie: 'rw_session=expired' } }),
      )
      expect(loggedOutLoginRes.status).toBe(200)
      const loggedOutLoginHtml = await loggedOutLoginRes.text()
      expect(loggedOutLoginHtml).not.toContain('data-user-tier="elite"')
      expect(loggedOutLoginHtml).toContain('data-user-tier=""')

      const loginRes = await app.fetch(new Request('http://127.0.0.1/login'))
      expect(loginRes.status).toBe(200)
      const loginHtml = await loginRes.text()
      expect(loginHtml).toContain('data-tst="auth-login-page"')
      expect(loginHtml).toContain('action="/auth/login/"')
      expect(loginHtml).toContain('data-tst="btn-demo-login"')
      expect(loginHtml).not.toContain('data-tst="btn-pro-login"')
      expect(loginHtml).not.toContain('pro@riverworkbench.local')
      expect(loginHtml).toContain('注册')
      expect(loginHtml).not.toContain('创建隔离账户')
      expect(loginHtml).toContain('/assets/app/ui/public/navigation.tsx')

      // Register & verify isolated session cookie
      const regRes = await app.fetch(
        new Request('http://127.0.0.1/auth/register/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'shelltest@rwb.local', displayName: 'ShellTester', password: 'password123' }),
        }),
      )
      expect(regRes.status).toBe(201)
      const setCookie = regRes.headers.get('set-cookie')?.split(';')[0] ?? ''
      expect(setCookie).toContain('rw_session=')

      const legacyOrder = JSON.stringify(['UserAppearance'])
      const putRes = await app.fetch(
        new Request('http://127.0.0.1/account/settings/', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Cookie: setCookie },
          body: JSON.stringify({ dashboardTilesJson: legacyOrder }),
        }),
      )
      expect(putRes.status).toBe(200)
      expect(await putRes.json()).toMatchObject({ dashboardTilesJson: legacyOrder })

      const customOrder = ['PracticeTrainer', 'StudySolutions_lib', 'UserAppearance']
      const patchRes = await app.fetch(
        new Request('http://127.0.0.1/accounts/settings/', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Cookie: setCookie },
          body: JSON.stringify({ dashboardTiles: customOrder }),
        }),
      )
      expect(patchRes.status).toBe(200)
      const legacyRead = await app.fetch(new Request('http://127.0.0.1/account/settings/', {
        headers: { Cookie: setCookie },
      }))
      expect(await legacyRead.json()).toMatchObject({ dashboardTilesJson: JSON.stringify(customOrder) })

      const shortcutsRes = await app.fetch(
        new Request('http://127.0.0.1/poker/shortcuts/available-shortcuts/', {
          headers: { Cookie: setCookie },
        }),
      )
      expect((await shortcutsRes.json()).selected).toEqual(customOrder)

      // Reject arbitrary fake promo codes
      const badCodeRes = await app.fetch(
        new Request('http://127.0.0.1/payments/redeem-code/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: setCookie },
          body: JSON.stringify({ code: 'FAKECODE999' }),
        }),
      )
      expect(badCodeRes.status).toBe(400)

      // Redeem valid promo code
      const codeRes = await app.fetch(
        new Request('http://127.0.0.1/payments/redeem-code/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: setCookie },
          body: JSON.stringify({ code: 'RIVER2026' }),
        }),
      )
      expect(codeRes.status).toBe(200)
      const codeJson = (await codeRes.json()) as { user: { subscriptionTier: string; monthlyHandLimit: number } }
      expect(codeJson.user.subscriptionTier).toBe('elite')
      expect(codeJson.user.monthlyHandLimit).toBe(500000)

      // Verify new browser assets are reachable under Remix asset boundary
      for (const assetPath of [
        '/assets/app/ui/public/appearance-engine.ts',
        '/assets/app/ui/public/hotkeys-engine.ts',
        '/assets/app/ui/public/i18n.ts',
        '/assets/app/ui/public/navigation.tsx',
        '/assets/app/actions/public/dashboard-view.tsx',
        '/assets/app/actions/user/public/user-view.tsx',
      ]) {
        const assetRes = await app.fetch(new Request('http://127.0.0.1' + assetPath))
        expect({ assetPath, status: assetRes.status }).toEqual({ assetPath, status: 200 })
      }
    })
  })

  test('Audit regressions: M14 replayer Space vs arrowNav, M15 Blank card & light theme tokens, H14 base layer, M13 local fallback', async () => {
    // M14: Disabling replay arrow keys skips prevStep/nextStep but keeps Space bound to toggleReplay (not global toggleUnits)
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

    // M15 + M13: Light theme sets elevation5..9 & readable primary/text, Blank card sets data-deck-theme & data-card-theme,
    // and empty/malformed server settings preserve local prefs
    const env = installDomGlobals()
    try {
      const localAppearance = applyAppearancePrefs({ theme: 'light', cardTheme: 'blank', preset: 'aqua' }, { persistRemote: false })
      expect(env.attrs.get('data-theme')).toBe('light')
      expect(env.attrs.get('data-card-theme')).toBe('blank')
      expect(env.attrs.get('data-deck-theme')).toBe('blank')
      expect(env.cssProps.get('--palette-paper-elevation5')).toBe('#cbd5e1')
      expect(env.cssProps.get('--palette-paper-elevation9')).toBe('#64748b')
      expect(env.cssProps.get('--palette-primary-main')).toBe('#047857')

      const preservedAppearance = hydrateAppearanceFromServer({ appearanceJson: '{}' })
      expect(preservedAppearance.theme).toBe('light')
      expect(preservedAppearance.cardTheme).toBe('blank')
      expect(preservedAppearance.preset).toBe(localAppearance.preset)

      const customHotkeys = createDefaultHotkeysPrefs()
      customHotkeys.global.focusMode = 'Shift+F'
      saveHotkeysPrefs(customHotkeys, { persistRemote: false })
      const preservedHotkeys = hydrateHotkeysFromServer({ hotkeysJson: '{bad json' })
      expect(preservedHotkeys.global.focusMode).toBe('Shift+F')
    } finally {
      env.restore()
    }

    // H14 + H13 + M15 CSS verification
    const workbenchCss = readFileSync(join(import.meta.dir, '..', 'app/ui/public/styles/workbench.css'), 'utf8')
    expect(workbenchCss).not.toContain('layer(theme)')
    expect(workbenchCss.indexOf('./tailwind.css')).toBeLessThan(workbenchCss.indexOf('./tokens.css'))

    const tokensCss = readFileSync(join(import.meta.dir, '..', 'app/ui/public/styles/tokens.css'), 'utf8')
    expect(tokensCss).toContain(":root[data-theme='light']")
    expect(tokensCss).toContain('--palette-paper-elevation5:')
    expect(tokensCss).toContain('--palette-paper-elevation9:')
    expect(tokensCss).toContain('@layer base')
    expect(tokensCss).toContain('button:disabled')

    const shellCss = readFileSync(join(import.meta.dir, '..', 'app/ui/public/styles/shell.css'), 'utf8')
    expect(shellCss).toContain("[data-card-theme='blank']")
    expect(shellCss).toContain("[data-deck-theme='blank']")

    // M13 SSR check: WorkbenchNavigation does not render hardcoded player@example.com fallback
    const navHtml = await renderHtml(<WorkbenchNavigation page="dashboard" />)
    expect(navHtml).not.toContain('player@example.com')
  })
})
