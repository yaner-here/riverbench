import { expect, test } from 'bun:test'
import { renderToStream } from 'remix/component/server'

import { router } from '../router.ts'
import { routes } from '../routes.ts'
import { Document, type WorkbenchPage } from './document.tsx'

const pages: WorkbenchPage[] = ['dashboard', 'play', 'study', 'practice', 'analyze', 'user', 'tools']
const scripts = {
  href: '/assets/app/actions/public/entry.ts',
  preloads: ['/assets/npm/remix/component.js'],
  importMap: {
    imports: { 'remix/component': '/assets/npm/remix/component.js' },
  },
}
const resolveClientEntry = async (_id: string, component: { name: string }) => ({
  href: '/assets/app/ui/public/navigation.tsx',
  exportName: component.name,
  preloads: [],
  importMap: { imports: {} },
})

test('GET / returns the server-rendered River Workbench Dashboard home page', async () => {
  const response = await router.fetch(new Request(new URL(routes.home.href(), 'http://127.0.0.1')))
  expect(response.status).toBe(200)
  expect(response.headers.get('Content-Type')).toMatch(/text\/html/)
  expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
  const html = await response.text()
  expect(html).toMatch(/<html[\s>]/)
  expect(html).toContain('data-initial-page="dashboard"')
})

test('all server routes render their respective workspace SSR sections cleanly', async () => {
  const removedSpriteRes = await router.fetch(new Request('http://127.0.0.1/svg/icons.svg'))
  expect(removedSpriteRes.status).toBe(404)

  const suitRes = await router.fetch(new Request('http://127.0.0.1/svg/suit-s.svg'))
  expect(suitRes.status).toBe(200)
  expect(suitRes.headers.get('Content-Type')).toMatch(/image\/svg\+xml/)
  const suitSvg = await suitRes.text()
  expect(suitSvg).toContain('<svg')
  expect(suitSvg).not.toContain('<symbol')

  const logoRes = await router.fetch(new Request('http://127.0.0.1/svg/logo-river-wordmark.svg'))
  expect(logoRes.status).toBe(200)
  expect(logoRes.headers.get('Content-Type')).toMatch(/image\/svg\+xml/)
  const logoSvg = await logoRes.text()
  expect(logoSvg).toContain('#82ded1')
  expect(logoSvg).not.toContain('<symbol')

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
  expect(html).toContain('src="/assets/app/actions/public/entry.ts" nonce="fixture"')
})

test('each Guide deep link renders standalone help and same-origin next steps', async () => {
  const groups = {
    study: ['研究指南', '/study/study', '选择局面、读取范围'],
    practice: ['训练指南', '/practice/trainer', '给范围里的牌型填写频率'],
    analyze: ['牌谱分析指南', '/analyze/hands', '导入牌谱并选择分析模型'],
  } as const
  for (const page of Object.keys(groups) as Array<keyof typeof groups>) {
    const [title, backlink, step] = groups[page]
    const response = await router.fetch(new Request(`http://127.0.0.1/${page}/guide`))
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).toContain('data-initial-subpage="guide"')
    expect(html).toContain(`<title>${title} - River Workbench</title>`)
    expect(html).toContain('id="workbenchGuides"')
    expect(html).toContain(`id="guide-title-${page}" tabindex="-1">${title}</h1>`)
    const article = html.match(
      new RegExp(`<article[^>]*data-guide-group="${page}"[\\s\\S]+?</article>`),
    )?.[0]
    expect(article).toContain(`data-guide-route="true" href="${backlink}"`)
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

test('every River Workbench workspace sub-route returns HTTP 200', async () => {
  const subroutes = [
    '/',
    '/play',
    '/study',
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
    '/user/insider',
    '/user/lang',
    '/tools',
  ]
  for (const r of subroutes) {
    const res = await router.fetch(new Request(`http://127.0.0.1${r}`))
    expect({ route: r, status: res.status }).toEqual({ route: r, status: 200 })
  }
})

test('Tools forms progressively enhance: native POST computes Equity and ICM without JavaScript', async () => {
  const origin = 'http://127.0.0.1'
  const equityForm = new FormData()
  equityForm.set('hero', '2s 3s')
  equityForm.set('villain', '4s 5s')
  equityForm.set('board', 'Ks Kh Kd Kc As')
  const equityRes = await router.fetch(
    new Request(new URL(routes.tools.equity.href(), origin), {
      method: 'POST',
      body: equityForm,
    }),
  )
  expect(equityRes.status).toBe(200)
  const equityHtml = await equityRes.text()
  expect(equityHtml).toContain('权益 50.0%')
  expect(equityHtml).toContain('精确枚举')

  const icmForm = new FormData()
  icmForm.set('stacks', '50, 50')
  icmForm.set('payouts', '100, 0')
  const icmRes = await router.fetch(
    new Request(new URL(routes.tools.icm.href(), origin), {
      method: 'POST',
      body: icmForm,
    }),
  )
  expect(icmRes.status).toBe(200)
  const icmHtml = await icmRes.text()
  expect(icmHtml).toContain('<td>玩家 1</td><td>50.00</td>')
  expect(icmHtml).toContain('<td>玩家 2</td><td>50.00</td>')

  const badForm = new FormData()
  badForm.set('hero', 'As As')
  badForm.set('villain', 'Kh Kd')
  badForm.set('board', '2c 3c 4c')
  const badRes = await router.fetch(
    new Request(new URL(routes.tools.equity.href(), origin), {
      method: 'POST',
      body: badForm,
    }),
  )
  expect(badRes.status).toBe(400)
  expect(await badRes.text()).toMatch(/class="note\b/)
})
