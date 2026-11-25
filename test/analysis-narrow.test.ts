import { expect, test } from 'bun:test'

test('Analyze routes expose left rail, filter toolbar, and mobile responsive CSS rules', async () => {
  const { router } = await import('../app/router.ts')
  for (const view of ['hands', 'stats']) {
    const res = await router.fetch(new Request('http://127.0.0.1/analyze/' + view))
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('class="rw-left-rail"')
    expect(html).toContain('class="rw-filter-bar"')
    expect(html).toContain('data-tst="hands-filter-streets-and-actions"')
  }
  const pagesCss = await Bun.file(new URL('../app/ui/public/styles/pages.css', import.meta.url)).text()
  expect(pagesCss).toContain('.rw-workspace-with-rail')
  expect(pagesCss).toContain('.rw-left-rail')
})
