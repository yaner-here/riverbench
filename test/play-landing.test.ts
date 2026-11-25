import { expect, test } from 'bun:test'
import { router } from '../app/router.ts'

const visit = (route: string) => router.fetch(new Request('http://127.0.0.1' + route))

test('Play renders the local poker practice landing', async () => {
  const response = await visit('/play')
  expect(response.status).toBe(200)
  const html = await response.text()
  expect(html).toContain('<title>Play - River Workbench</title>')
  expect(html).toMatch(/href="\/play"[^>]*aria-current="page"/)
  expect(html).toContain('id="play"')
  expect(html).toContain('本地扑克练习')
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
