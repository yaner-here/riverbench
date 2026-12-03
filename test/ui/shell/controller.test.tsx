import { expect, test } from 'bun:test'
import { renderToStream } from 'remix/component/server'

import { router } from '../../../app/router.ts'
import { routes } from '../../../app/routes.ts'
import { Document, type WorkbenchPage } from '../../../app/shell/document.tsx'

const pages: WorkbenchPage[] = ['dashboard', 'play', 'study', 'practice', 'analyze', 'user']
const scripts = {
  href: '/assets/app/shell/public/entry.ts',
  preloads: ['/assets/npm/remix/component.js'],
  importMap: {
    imports: { 'remix/component': '/assets/npm/remix/component.js' },
  },
}
const resolveClientEntry = async (_id: string, component: { name: string }) => ({
  href: '/assets/app/ui/public/navigation/navigation.tsx',
  exportName: component.name,
  preloads: [],
  importMap: { imports: {} },
})

test('GET / returns the server-rendered RiverBench Dashboard home page', async () => {
  const response = await router.fetch(new Request(new URL(routes.home.href(), 'http://127.0.0.1')))
  expect(response.status).toBe(200)
  expect(response.headers.get('Content-Type')).toMatch(/text\/html/)
  expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
  const html = await response.text()
  expect(html).toMatch(/<html[\s>]/)
  expect(html).toContain('data-initial-page="dashboard"')
})

test('all server routes render their respective workspace SSR sections cleanly', async () => {
  for (const page of pages) {
    const stream = renderToStream(<Document page={page} subpage={page === 'user' ? 'account' : ''} />, {
      resolveClientEntry,
    })
    const html = await new Response(stream).text()
    expect(html).toContain(`data-initial-page="${page}"`)
    expect(html).toContain(`id="${page}"`)
    expect(html).toContain('data-tst="variant-switcher-nlholdem"')
  }
})

test('server document bootstraps the Remix client runtime entry with CSP nonce', async () => {
  const stream = renderToStream(<Document page="study" scriptEntry={scripts} nonce="fixture" />, {
    resolveClientEntry,
  })
  const html = await new Response(stream).text()
  expect(html).toContain('href="/assets/app/ui/public/styles/workbench.css"')
  expect(html).toContain('type="importmap" nonce="fixture"')
  expect(html).toContain('rel="modulepreload" href="/assets/npm/remix/component.js"')
  expect(html).toContain('src="/assets/app/shell/public/entry.ts" nonce="fixture"')
})

test('each Guide deep link renders standalone help and same-origin next steps', async () => {
  const groups = {
    study: ['研究指南', '/study/reports', '选择局面、读取范围'],
    practice: ['训练指南', '/practice/play', '给范围里的牌型填写频率'],
    analyze: ['牌谱分析指南', '/analyze/uploads', '导入牌谱并选择分析模型'],
  } as const
  for (const page of Object.keys(groups) as Array<keyof typeof groups>) {
    const [title, backlink, step] = groups[page]
    const response = await router.fetch(new Request(`http://127.0.0.1/${page}/guide`))
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).toContain('data-initial-subpage="guide"')
    expect(html).toContain(`<title>${title} - RiverBench</title>`)
    expect(html).toContain('id="workbenchGuides"')
    expect(html).toContain(`id="guide-title-${page}" tabindex="-1">${title}</h1>`)
    const article = html.match(
      new RegExp(`<article[^>]*data-guide-group="${page}"[\\s\\S]+?</article>`),
    )?.[0]
    const guideLinks = article?.match(/<a\b[^>]*>/g) ?? []
    expect(guideLinks.some(link => /\sdata-guide-route(?:[=\s>])/.test(link) && link.includes(` href="${backlink}"`))).toBe(true)
    expect(article).toContain(step)
    if (page === 'practice') {
      expect(article).toContain('data-tst="guide-concepts"')
      expect(article).toContain('data-tst="guide-grading-section"')
      expect(article).toContain('data-tst="guide-hotkeys-section"')
      expect(article).toContain('5 级决策评分体系说明')
      expect(article).toContain('训练器键盘快捷键')
    }
    expect((await router.fetch(new Request(`http://127.0.0.1${backlink}`))).status).toBe(200)
  }
})

test('every RiverBench workspace sub-route returns HTTP 200', async () => {
  const subroutes = [
    '/',
    '/play',
    '/study/strategy',
    '/study/ranges',
    '/study/breakdown',
    '/study/reports',
    '/study/custom',
    '/practice',
    '/practice/play',
    '/practice/trainer',
    '/practice/range',
    '/practice/sessions',
    '/practice/stats',
    '/practice/drills',
    '/practice/hands',
    '/analyze',
    '/analyze/hands',
    '/analyze/results',
    '/analyze/stats',
    '/analyze/reports',
    '/analyze/uploads',
    '/user',
    '/user/account',
    '/user/subscription',
    '/user/game-settings',
    '/user/appearance',
    '/user/hotkeys',
    '/user/lang',
  ]
  for (const r of subroutes) {
    const res = await router.fetch(new Request(`http://127.0.0.1${r}`))
    expect({ route: r, status: res.status }).toEqual({ route: r, status: 200 })
  }
})

test('retired Tools page and form routes return 404', async () => {
  for (const [path, method] of [['/tools', 'GET'], ['/tools/equity', 'POST'], ['/tools/icm', 'POST']]) {
    const response = await router.fetch(new Request(`http://127.0.0.1${path}`, { method }))
    expect(response.status).toBe(404)
  }
})
