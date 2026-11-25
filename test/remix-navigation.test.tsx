import { expect, test } from 'bun:test'
import type { RemixNode } from 'remix/component'
import { renderToStream } from 'remix/component/server'
import { WorkbenchHome, WorkbenchNavigation, routeHref } from '../app/ui/public/navigation.tsx'

const resolveClientEntry = async (_id: string, component: { name: string }) => ({
  href: '/test/navigation.js',
  exportName: component.name,
  importMap: { imports: {} },
  preloads: [],
})

async function renderHtml(node: RemixNode) {
  return await new Response(renderToStream(node, { resolveClientEntry })).text()
}

test('Remix SSR owns the top nav, selected link and no-script fallback routes', async () => {
  const html = await renderHtml(<WorkbenchNavigation page="practice" subpage="sessions" />)
  expect(html).toContain('<header')
  expect(html).toContain('href="/study/study"')
  expect(html).toContain('href="/play"')
  expect(html).toContain('href="/tools"')
  expect(html).toMatch(/href="\/practice\/play"[^>]*aria-current="page"/)
  expect(html).not.toMatch(/href="\/analyze\/hands"[^>]*aria-current="page"/)
  expect(html).toContain('aria-expanded="false"')
})

test('Remix SSR renders every Play shortcut as an actual URL', async () => {
  const html = await renderHtml(<WorkbenchHome />)
  expect(html).toContain('Practice Poker')
  for (const [page, sub] of [
    ['practice', 'trainer'],
    ['practice', 'range'],
    ['practice', 'drills'],
    ['study', 'study'],
    ['analyze', 'hands'],
    ['practice', 'sessions'],
  ] as const) {
    expect(html).toContain('href="' + routeHref(page, sub) + '"')
  }
  expect(html).toContain('Your training stats')
})

test('Practice Play handles direct visits and refresh independently from Trainer and global Play', async () => {
  const { router } = await import('../app/router.ts')
  for (const [route, page, section] of [
    ['/practice/play', 'practice', 'play'],
    ['/practice/trainer', 'practice', 'trainer'],
    ['/play', 'home', ''],
    ['/practice/play', 'practice', 'play'],
  ] as const) {
    const response = await router.fetch(new Request('http://127.0.0.1' + route))
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).toContain('data-initial-page="' + page + '"')
    if (section) expect(html).toContain('data-initial-subpage="' + section + '"')
    expect(html).toContain('href="/practice/play"')
  }
})

test('Analyze top-level target and direct refresh both resolve to Hands', async () => {
  const { router } = await import('../app/router.ts')
  const response = await router.fetch(new Request('http://127.0.0.1/analyze/hands'))
  expect(response.status).toBe(200)
  const html = await response.text()
  expect(html).toContain('data-initial-page="analyze"')
  expect(html).toContain('data-initial-subpage="hands"')
  expect(html).toMatch(/href="\/analyze\/hands"[^>]*aria-current="page"[^>]*aria-expanded="false"/)
})

test('Study top-level target and direct refresh both resolve to the strategy page', async () => {
  const { router } = await import('../app/router.ts')
  const response = await router.fetch(new Request('http://127.0.0.1/study/study'))
  expect(response.status).toBe(200)
  const html = await response.text()
  expect(html).toContain('data-initial-page="study"')
  expect(html).toContain('data-initial-subpage="study"')
  expect(html).toMatch(/href="\/study\/study"[^>]*aria-current="page"[^>]*aria-expanded="false"/)
  const source = await Bun.file(new URL('../app/ui/public/navigation.tsx', import.meta.url)).text()
  expect(source).toContain("on('click', (e) => go(e, group, menus[group].default))")
  expect(source).toContain("open(group, e.key === 'ArrowDown' ? 'first' : 'last', e.currentTarget)")
})

test('each Remix mobile group has its own toggle and keeps the primary destination as a real link', async () => {
  const html = await renderHtml(<WorkbenchNavigation page="practice" />)
  expect(html).toMatch(/id="rwn-menu"/)
  for (const [name, href] of [
    ['Study', '/study/study'],
    ['Practice', '/practice/play'],
    ['Analyze', '/analyze/hands'],
  ]) {
    const group = html
      .split('<div class="rwn-group">')
      .slice(1)
      .find((g) => g.includes('aria-label="' + name + ' menu"'))
    expect(group).toBeDefined()
    expect(group?.indexOf('href="' + href + '"')).toBeGreaterThanOrEqual(0)
    expect(group?.split('</a>')[0]).toContain('href="' + href + '"')
    expect(group).toMatch(
      /<button type="button" aria-label="[^"]+ menu" aria-expanded="false" aria-controls="rwn-menu" class="rwn-disclosure"/,
    )
  }
})
