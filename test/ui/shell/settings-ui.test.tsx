/** @jsxImportSource remix/component */
import { expect, test } from 'bun:test'
import { createAssetServer } from 'remix/assets'
import { renderToStream } from 'remix/component/server'
import { rootDir } from '../../../app/assets.ts'
import { router } from '../../../app/router.ts'
import { WorkbenchNavigation } from '../../../app/ui/public/navigation/navigation.tsx'
import { defaultAppearance, parseAppearance } from '../../../app/ui/public/preferences/settings-model.ts'

test('Account popover menu exposes all 6 /user settings routes plus Logout', async () => {
  const resolveClientEntry = async (_id: string, component: { name: string }) => ({
    href: '/test/navigation.js',
    exportName: component.name,
    importMap: { imports: {} },
    preloads: [],
  })
  const html = await new Response(renderToStream(<WorkbenchNavigation page="study" />, { resolveClientEntry })).text()
  for (const slug of ['account', 'subscription', 'game-settings', 'appearance', 'hotkeys', 'lang']) {
    expect(html).toContain(`href="/user/${slug}"`)
  }
  expect(html).not.toContain('href="/user/insider"')
  expect(html).toContain('data-tst="btn-logout"')
})

test('User Settings SSR routes (/user/:section) render left rail and section views cleanly', async () => {
  for (const [slug, heading] of [
    ['account', '账户'],
    ['subscription', '订阅'],
    ['game-settings', '分析设置'],
    ['appearance', '外观'],
    ['hotkeys', '快捷键'],
    ['lang', '语言'],
  ] as const) {
    const res = await router.fetch(new Request(`http://127.0.0.1/user/${slug}`))
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('data-initial-page="user"')
    expect(html).toContain(heading)
    expect(html).toMatch(new RegExp(`href="/user/${slug}"[^>]*aria-current="page"`))
  }
})

test('appearance profile accepts exactly the supported model and rejects injected or partial data', () => {
  const fixture = defaultAppearance()
  fixture.theme = 'light'
  fixture.colors.call = '#ABCDEF'
  expect(parseAppearance(JSON.stringify(fixture))).toEqual({
    ...fixture,
    colors: { ...fixture.colors, call: '#abcdef' },
  })
  expect(parseAppearance(JSON.stringify({ ...fixture, theme: 'sepia' }))).toBeNull()
  expect(parseAppearance(JSON.stringify({ ...fixture, version: 2 }))).toBeNull()
  expect(parseAppearance(JSON.stringify({ ...fixture, sendTo: 'https://example.com' }))).toBeNull()
  expect(parseAppearance(JSON.stringify({ ...fixture, colors: { ...fixture.colors, call: 'url(example)' } }))).toBeNull()
  expect(parseAppearance(JSON.stringify({ ...fixture, colors: { call: '#abcdef' } }))).toBeNull()
  expect(parseAppearance(JSON.stringify({ ...fixture, colors: { ...fixture.colors, pog: '#abcdef' } }))).toBeNull()
  expect(parseAppearance(' '.repeat(8193) + JSON.stringify(fixture))).toBeNull()
  expect(defaultAppearance().colors.call).not.toBe(fixture.colors.call)
})

test('replay arrow preference alone persists in local storage, defaults on, and handles stale values', async () => {
  const { loadReplayArrowKeys, saveReplayArrowKeys, replayArrowKeysKey } = await import(
    '../../../app/ui/public/preferences/settings-hotkeys.ts'
  )
  const values = new Map<string, string>()
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  }
  expect(loadReplayArrowKeys(storage)).toBe(true)
  saveReplayArrowKeys(storage, false)
  expect(loadReplayArrowKeys(storage)).toBe(false)
  expect([...values.keys()]).toEqual([replayArrowKeysKey])
  saveReplayArrowKeys(storage, true)
  expect(loadReplayArrowKeys(storage)).toBe(true)
  values.set(replayArrowKeysKey, 'invalid')
  expect(loadReplayArrowKeys(storage)).toBe(true)
})

test('production browser asset preserves the named hotkey exports', async () => {
  const source = 'app/ui/public/preferences/settings-hotkeys.ts'
  const assets = createAssetServer({ rootDir, basePath: '/assets', allowFiles: [source], minify: true, fingerprint: true, watch: false })
  try {
    const href = await assets.getHref(source)
    const res = await assets.fetch(new Request(new URL(href, 'http://127.0.0.1')))
    if (!res) throw new Error(`Missing browser asset ${href}`)
    expect(res.status).toBe(200)
    const compiled = await res.text()
    const output = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
    const original = await import('../../../app/ui/public/preferences/settings-hotkeys.ts')
    expect(Object.keys(output).sort()).toEqual(Object.keys(original).sort())
  } finally {
    await assets.close()
  }
})

test('Classic action-line setting persists independently of Analyze and defaults enabled', async () => {
  const {
    loadReplayArrowKeys,
    saveReplayArrowKeys,
    loadStudyActionRailKeys,
    saveStudyActionRailKeys,
    studyActionRailKeysKey,
  } = await import('../../../app/ui/public/preferences/settings-hotkeys.ts')
  const values = new Map<string, string>()
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  }
  expect(loadStudyActionRailKeys(storage)).toBe(true)
  saveStudyActionRailKeys(storage, false)
  expect(loadStudyActionRailKeys(storage)).toBe(false)
  expect(loadReplayArrowKeys(storage)).toBe(true)
  saveReplayArrowKeys(storage, false)
  saveStudyActionRailKeys(storage, true)
  expect(loadStudyActionRailKeys(storage)).toBe(true)
  expect(loadReplayArrowKeys(storage)).toBe(false)
  values.set(studyActionRailKeysKey, 'obsolete')
  expect(loadStudyActionRailKeys(storage)).toBe(true)
})
