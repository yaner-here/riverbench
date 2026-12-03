import { expect, test } from 'bun:test'
import { router } from '../../../app/router.ts'

const visit = (route: string) => router.fetch(new Request('http://127.0.0.1' + route))

test.each([
  ['zh', '扑克练习', '本地扑克练习'],
  ['en', 'Poker Practice', 'Local Poker Practice'],
])('Play renders the %s practice landing', async (locale, title, heading) => {
  const response = await router.fetch(new Request('http://127.0.0.1/play', {
    headers: { Cookie: 'rw_locale=' + locale },
  }))
  expect(response.status).toBe(200)
  const html = await response.text()
  expect(html).toContain(`<title>${title} - RiverBench</title>`)
  expect(html).toMatch(/href="\/play"[^>]*aria-current="page"/)
  expect(html).toContain('id="play"')
  expect(html).toContain(heading)
})

test('Play links reach Trainer & Analyze Hands without JavaScript; Practice Hub remains separate', async () => {
  const html = await (await visit('/play')).text()
  expect(html).toContain('href="/practice/trainer"')
  expect(html).toContain('href="/analyze/hands"')
  for (const subpage of ['trainer', 'sessions', 'play']) {
    const response = await visit('/practice/' + subpage)
    const body = await response.text()
    expect(response.status).toBe(200)
    expect(body).toContain('data-initial-page="practice"')
    expect(body).toContain(`data-initial-subpage="${subpage}"`)
  }
})
