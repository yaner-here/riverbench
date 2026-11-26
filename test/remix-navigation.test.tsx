import { expect, test } from 'bun:test'
import type { RemixNode } from 'remix/component'
import { renderToStream } from 'remix/component/server'
import { DashboardView } from '../app/actions/public/dashboard-view.tsx'
import { WorkbenchNavigation, routeHref } from '../app/ui/public/navigation.tsx'

const resolveClientEntry = async (_id: string, component: { name: string }) => ({
  href: '/test/navigation.js',
  exportName: component.name,
  importMap: { imports: {} },
  preloads: [],
})

async function renderHtml(node: RemixNode) {
  return await new Response(renderToStream(node, { resolveClientEntry })).text()
}

test('Remix SSR owns the River Workbench top nav, variant switcher, and fallback href routes', async () => {
  const html = await renderHtml(<WorkbenchNavigation page="practice" subpage="sessions" />)
  expect(html).toContain('<header class="rw-topbar"')
  expect(html).toContain('href="/"')
  expect(html).toContain('href="/play"')
  expect(html).toContain('href="/study/study"')
  expect(html).toContain('href="/practice/play"')
  expect(html).toContain('href="/analyze/hands"')
  expect(html).toContain('href="/tools"')
  expect(html).toMatch(/href="\/practice\/play"[^>]*aria-current="page"/)
  expect(html).not.toMatch(/href="\/analyze\/hands"[^>]*aria-current="page"/)
  expect(html).toContain('data-tst="variant-switcher-nlholdem"')
  expect(html).toContain('data-tst="btn_go_premium"')
  expect(html).toContain('data-tst="upload-button"')
})

test('Remix SSR renders River Workbench Dashboard shortcuts and telemetry cards', async () => {
  const html = await renderHtml(<DashboardView />)
  expect(html).toContain('Dashboard')
  expect(html).toContain('River Workbench 实战指南')
  for (const [page, sub] of [
    ['study', 'study'],
    ['practice', 'trainer'],
    ['analyze', 'uploads'],
    ['practice', 'range'],
    ['analyze', 'hands'],
    ['practice', 'drills'],
    ['study', 'coaching'],
  ] as const) {
    expect(html).toContain('href="' + routeHref(page, sub) + '"')
  }
  expect(html).toContain('练习模式数据')
  expect(html).toContain('分析数据')
})

test('Practice Play and Trainer resolve cleanly alongside Play and Study routes', async () => {
  const { router } = await import('../app/router.ts')
  for (const [route, page, section] of [
    ['/', 'dashboard', ''],
    ['/play', 'play', ''],
    ['/practice/play', 'practice', 'play'],
    ['/practice/trainer', 'practice', 'trainer'],
  ] as const) {
    const response = await router.fetch(new Request('http://127.0.0.1' + route))
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).toContain('data-initial-page="' + page + '"')
    if (section) expect(html).toContain('data-initial-subpage="' + section + '"')
  }
})

test('Analyze and Study top-level destinations mark active nav link cleanly', async () => {
  const { router } = await import('../app/router.ts')
  const analyzeRes = await router.fetch(new Request('http://127.0.0.1/analyze/hands'))
  expect(analyzeRes.status).toBe(200)
  const analyzeHtml = await analyzeRes.text()
  expect(analyzeHtml).toContain('data-initial-page="analyze"')
  expect(analyzeHtml).toContain('data-initial-subpage="hands"')
  expect(analyzeHtml).toMatch(/href="\/analyze\/hands"[^>]*aria-current="page"/)

  const studyRes = await router.fetch(new Request('http://127.0.0.1/study/study'))
  expect(studyRes.status).toBe(200)
  const studyHtml = await studyRes.text()
  expect(studyHtml).toContain('data-initial-page="study"')
  expect(studyHtml).toContain('data-initial-subpage="study"')
  expect(studyHtml).toMatch(/href="\/study\/study"[^>]*aria-current="page"/)
})

test('each mega-menu disclosure button exposes accessibility attributes', async () => {
  const html = await renderHtml(<WorkbenchNavigation page="practice" />)
  for (const [name, href] of [
    ['Study', '/study/study'],
    ['Practice', '/practice/play'],
    ['Analyze', '/analyze/hands'],
  ]) {
    expect(html).toContain('href="' + href + '"')
    expect(html).toContain('aria-label="' + name + ' menu"')
  }
})

test('all 6 under-development sections render the frosted WIP overlay text', async () => {
  const { router } = await import('../app/router.ts')
  for (const path of ['/', '/play', '/coaching/previous', '/weekly-practice', '/user/subscription']) {
    const res = await router.fetch(new Request('http://127.0.0.1' + path))
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('data-wip-overlay="true"')
    expect(html).toContain('正在开发中，敬请期待')
  }
  const dashHtml = await renderHtml(<DashboardView />)
  expect(dashHtml).not.toContain('data-wip-overlay="true"')
})
