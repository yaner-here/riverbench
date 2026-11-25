import { expect, test } from 'bun:test'

test('Analysis routes put the filter immediately after its toolbar in reading order', async () => {
  const { router } = await import('../app/router.ts')
  for (const view of ['hands', 'stats']) {
    const res = await router.fetch(new Request('http://127.0.0.1/analyze/' + view))
    expect(res.status).toBe(200)
    const html = await res.text()
    const ids = [
      'toggleAnalysisFilters',
      'analysisFilters',
      'analysisStatus',
      'clearFilters',
      'analysisFilterClose',
      'analysisRows',
    ]
    const positions = ids.map((id) => html.indexOf('id="' + id + '"'))
    expect(positions.every((pos) => pos >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((a, b) => a - b))
    expect(html).toContain('aria-controls="analysisFilters"')
  }
})
