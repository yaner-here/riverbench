/** @jsxImportSource remix/component */
import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { RemixNode } from 'remix/component'
import { renderToStream } from 'remix/component/server'
import { ALL_SHORTCUT_TILES, DashboardView } from '../../../app/features/dashboard/public/page.tsx'
import { UserPage } from '../../../app/features/user/public/page.tsx'
import { DEFAULT_DASHBOARD_TILES } from '../../../app/data/public/settings-defaults.ts'
import { openGtoLibrarySqlite } from '../../../app/data/storage/drizzle/connection.ts'
import { createDrizzleStorageContext } from '../../../app/data/storage/index.ts'
import { createAppRouter } from '../../../app/router.ts'
import { megaMenus } from '../../../app/ui/public/navigation/menu-model.ts'
import { WorkbenchNavigation } from '../../../app/ui/public/navigation/navigation.tsx'

const resolveClientEntry = async (id: string, component: { name: string }) => ({
  href: id.includes('navigation') ? '/assets/app/ui/public/navigation/navigation.tsx' : '/test/client.js',
  exportName: component.name,
  importMap: { imports: {} },
  preloads: [],
})

async function renderHtml(node: RemixNode): Promise<string> {
  return await new Response(renderToStream(node, { resolveClientEntry })).text()
}

function withIsolatedApp(run: (app: ReturnType<typeof createAppRouter>, workbenchDbPath: string) => Promise<void>) {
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
  return run(app, wbPath).finally(() => {
    storage.close()
    Bun.gc(true)
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  })
}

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
    expect(megaMenus.study.rows.map(({ tst, page, sub }) => [tst, page, sub]))
      .toEqual([['study-menu-link-StudySolutions', 'study', 'strategy']])
    expect(megaMenus.practice.rows.map((r) => r.tst)).toContain('practice-menu-link-PracticeTrainer')
    expect(megaMenus.analyze.rows.map((r) => r.tst)).toContain('analyze-menu-link-AnalyzeHandsV4')
  })

  test('Dashboard renders 8 unique default tiles + 5 extra tiles without duplicate destinations or fake telemetry', async () => {
    expect(ALL_SHORTCUT_TILES.length).toBe(13)
    expect(DEFAULT_DASHBOARD_TILES.length).toBe(8)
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

    for (const id of DEFAULT_DASHBOARD_TILES) {
      expect(html).toContain(`data-tst="dashboard-settings-selected:${id}"`)
    }
    const extraIds = ALL_SHORTCUT_TILES.map((t) => t.id).filter((id) => !DEFAULT_DASHBOARD_TILES.includes(id))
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

  test('UserPage renders 5 non-overlapping Appearance tabs, 5 Hotkey groups, two language cards, and /code', async () => {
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
    expect(hotkeysHtml).toContain('data-tst="hotkeys-reset-default"')
    expect(hotkeysHtml).toContain('恢复默认快捷键')

    const langHtml = await renderHtml(<UserPage section="lang" />)
    expect(Array.from(langHtml.matchAll(/data-tst="language-card-([^"]+)"/g), (match) => match[1]).sort())
      .toEqual(['en', 'zh'])
    expect(langHtml).toMatch(/data-tst="language-card-zh"[^>]*aria-pressed="true"/)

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
      expect(loginHtml).toContain('/assets/app/features/auth/public/page.tsx')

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
        '/assets/app/ui/public/preferences/appearance-engine.ts',
        '/assets/app/ui/public/preferences/hotkeys-engine.ts',
        '/assets/app/ui/public/i18n/i18n.ts',
        '/assets/app/ui/public/navigation/navigation.tsx',
        '/assets/app/features/dashboard/public/page.tsx',
        '/assets/app/features/user/public/page.tsx',
      ]) {
        const assetRes = await app.fetch(new Request('http://127.0.0.1' + assetPath))
        expect({ assetPath, status: assetRes.status }).toEqual({ assetPath, status: 200 })
      }
    })
  })

  test('anonymous navigation has no demo email', async () => {
    const navHtml = await renderHtml(<WorkbenchNavigation page="dashboard" />)
    expect(navHtml).not.toContain('player@example.com')
  })

  test('the request locale controls first-paint Practice and guide copy without leaking between requests', async () => {
    await withIsolatedApp(async (app) => {
      const load = async (path: string, cookie: string) => {
        const response = await app.fetch(new Request(`http://127.0.0.1${path}`, { headers: { Cookie: cookie } }))
        expect(response.status).toBe(200)
        const html = await response.text()
        const heading = path.endsWith('/guide')
          ? /<h1\b[^>]*\bid="guide-title-practice"[^>]*>([^<]+)<\/h1>/
          : /<h1\b[^>]*>([^<]+)<\/h1>/
        return {
          lang: html.match(/<html\b[^>]*\blang="([^"]+)"/)?.[1],
          title: html.match(/<title>([^<]+)<\/title>/)?.[1],
          heading: html.match(heading)?.[1],
          legacyCopy: /Play vs\. GTO opponent|Practice range construction/.test(html),
        }
      }
      const [chinese, english, invalid, removed, chineseGuide, englishGuide] = await Promise.all([
        load('/practice/play', 'rw_locale=zh'),
        load('/practice/play', 'rw_locale=en'),
        load('/practice/play', 'rw_locale=invalid'),
        load('/practice/play', 'rw_locale=ja'),
        load('/practice/guide', 'rw_locale=zh'),
        load('/practice/guide', 'rw_locale=en'),
      ])

      expect(chinese).toMatchObject({ lang: 'zh-CN', title: '站内练习 - RiverBench', heading: '站内练习', legacyCopy: false })
      expect(english).toMatchObject({ lang: 'en', title: 'Practice - RiverBench', heading: 'Practice' })
      expect(invalid).toEqual(chinese)
      expect(removed).toEqual(chinese)
      expect(chineseGuide).toMatchObject({ lang: 'zh-CN', title: '训练指南 - RiverBench', heading: '训练指南' })
      expect(englishGuide).toMatchObject({ lang: 'en', title: 'Practice Guide - RiverBench', heading: 'Practice Guide' })
    })
  })

  test('account settings and server rendering resolve supported and retired locales', async () => {
    await withIsolatedApp(async (app, workbenchDbPath) => {
      const register = await app.fetch(new Request('http://127.0.0.1/auth/register/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'locale@rwb.local', displayName: 'Locale Test', password: 'password123' }),
      }))
      expect(register.status).toBe(201)
      const session = register.headers.getSetCookie().find((cookie) => cookie.startsWith('rw_session='))?.split(';')[0]
      expect(session).toBeDefined()
      const { user } = await register.json()

      const saved = await app.fetch(new Request('http://127.0.0.1/accounts/settings/', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: session! },
        body: JSON.stringify({ locale: 'en' }),
      }))
      expect(saved.status).toBe(200)
      expect(await saved.json()).toMatchObject({ locale: 'en' })

      const loadPractice = async (locale?: string) => {
        const cookie = locale ? `${session}; rw_locale=${locale}` : session!
        const page = await app.fetch(new Request('http://127.0.0.1/practice/play', { headers: { Cookie: cookie } }))
        expect(page.status).toBe(200)
        const html = await page.text()
        return {
          lang: html.match(/<html\b[^>]*\blang="([^"]+)"/)?.[1],
          heading: html.match(/<h1\b[^>]*>([^<]+)<\/h1>/)?.[1],
        }
      }

      expect(await loadPractice()).toEqual({ lang: 'en', heading: 'Practice' })
      expect(await loadPractice('ja')).toEqual({ lang: 'en', heading: 'Practice' })
      expect(await loadPractice('zh')).toEqual({ lang: 'zh-CN', heading: '站内练习' })

      for (const [path, method, locale] of [
        ['/accounts/settings/', 'PATCH', 'ja'],
        ['/account/settings/', 'PUT', null],
      ] as const) {
        const rejected = await app.fetch(new Request(`http://127.0.0.1${path}`, {
          method,
          headers: { 'Content-Type': 'application/json', Cookie: session! },
          body: JSON.stringify({ locale }),
        }))
        expect(rejected.status).toBe(400)
      }

      const getSettings = async () => {
        const response = await app.fetch(new Request('http://127.0.0.1/accounts/settings/', { headers: { Cookie: session! } }))
        expect(response.status).toBe(200)
        return response.json()
      }
      expect(await getSettings()).toMatchObject({ locale: 'en' })

      const sqlite = new Database(workbenchDbPath)
      try {
        sqlite.query('UPDATE user_settings SET locale = ? WHERE user_id = ?').run('fr', user.id)
      } finally {
        sqlite.close()
      }
      expect(await getSettings()).toMatchObject({ locale: 'zh' })
      expect(await loadPractice()).toEqual({ lang: 'zh-CN', heading: '站内练习' })
    })
  })
})
