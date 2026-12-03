import { expect, test } from 'bun:test'
import { createDrizzleStorageContext } from '../../../app/data/storage/index.ts'
import { createAppRouter } from '../../../app/router.ts'
import type { HandResultsSummary } from '../../../app/data/public/hand-history-types.ts'
import { CASH_HAND, MULTIWAY_ALL_IN_HAND, SECOND_CASH_HAND } from '../../fixtures/analyze-reports-histories.ts'
import { findBrowserExecutable, sleep, launchBrowserAndConnect } from '../support/chromium.ts'

test.skipIf(!findBrowserExecutable())('Analyze Reports regression in Chromium', async () => {
  const storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:', seedDefaults: true })
  const app = createAppRouter({ storage })
  const queryPaths = ['/hand-history/hands/results/', '/hand-history/hand-statistics/', '/hand-history/reports/']
  let failQueries = true
  let failDemo = true
  let largeSeries = false
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const pathname = new URL(request.url).pathname
      if (request.method === 'POST' && (failQueries && queryPaths.includes(pathname) ||
        failDemo && pathname === '/hand-history/upload/')) {
        return Response.json({ error: '隔离测试服务暂不可用' }, { status: 503 })
      }
      const response = await app.fetch(request)
      if (!largeSeries || pathname !== queryPaths[0] || !response.ok) return response
      const summary = await response.json() as HandResultsSummary
      const series = Array.from({ length: 40_000 }, (_, index) => ({
        index: index + 1,
        handId: `report-fixture-${index}`,
        cumWonBb: index === 39220 ? 1000 : index / 100,
        cumEvBb: index / 200,
        cumSdBb: index / 300,
        cumNoSdBb: index / 400,
      }))
      return Response.json({ ...summary, handsCount: series.length, series })
    },
  })
  let browser: Awaited<ReturnType<typeof launchBrowserAndConnect>> | undefined

  try {
    browser = await launchBrowserAndConnect(findBrowserExecutable()!)
    const { cdp } = browser
    const waitFor = async (expression: string) => {
      const deadline = Date.now() + 10_000
      while (Date.now() < deadline) {
        try {
          if (await cdp.eval<boolean>(expression)) return
        } catch (error) {
          if (!/Execution context was destroyed|Cannot find context|Inspected target navigated/i.test(String(error))) throw error
        }
        await sleep(50)
      }
      throw new Error(`Report condition timed out: ${expression}`)
    }
    const upload = async (text: string) => {
      const response = await fetch(new URL('/hand-history/upload/', server.url), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, filename: 'browser-report-fixture.txt' }),
      })
      expect(response.status).toBe(201)
      return (await response.json() as { hands: { batchId: string }[] }).hands[0]!.batchId
    }
    const reportsUrl = (suffix = '') => new URL('/analyze/reports' + suffix, server.url).href
    const navigateReport = (suffix = '') => cdp.navigate(reportsUrl(suffix), 20_000)
    const sample = 'document.querySelector("[data-tst=reports-sample-count]")?.textContent'
    const demoButton = '[data-tst=reports-import-demo-btn]'
    const score = '[data-tst=statistics-gto-score] .rw-kpi-value'

    await navigateReport()
    await waitFor('document.querySelectorAll("[data-tst=analyze-unified-reports] [role=alert]").length === 3')
    expect(await cdp.eval(`!!document.querySelector('${demoButton}')`)).toBe(false)
    expect(await cdp.eval(`typeof (${sample})`)).toBe('undefined')
    expect(await cdp.eval('document.body.textContent.includes("当前筛选下没有匹配的指标")')).toBe(false)

    failQueries = false
    for (const section of ['results', 'stats', 'gto-reports']) {
      await cdp.clickSelector(`#analyze-section-${section} [role=alert] + button`)
    }
    await waitFor(`Boolean(document.querySelector('${demoButton}'))`)
    await cdp.clickSelector(demoButton)
    await waitFor('document.querySelector("[data-tst=reports-demo-error]")?.textContent.includes("隔离测试服务暂不可用")')
    expect(await cdp.eval(`document.querySelector('${demoButton}').disabled`)).toBe(false)

    failDemo = false
    const batchId = await upload(CASH_HAND)
    await upload(SECOND_CASH_HAND)
    const queryAndHash = `?batchId=${batchId}&note=keep#keep-anchor`
    await navigateReport(queryAndHash)
    await waitFor(`(${sample})?.includes("1 手样本") && document.querySelector('[data-tst=open-stat-VPIP][aria-current=page]')`)
    expect(await cdp.eval(`document.querySelector('${score}').textContent.trim()`)).toBe('—')

    await cdp.clickSelector('[data-tst=report-street-flop]')
    await waitFor(`location.pathname.endsWith("/flop/FLOP_CBET") && document.querySelector('[data-tst=open-stat-FLOP_CBET][aria-current=page]')`)
    const canonical = reportsUrl('/general/flop/FLOP_CBET' + queryAndHash)
    expect(await cdp.eval('location.href')).toBe(canonical)
    const previousDocument = await cdp.eval<number>('performance.timeOrigin')
    await cdp.send('Page.reload', {}, 20_000)
    await waitFor(`performance.timeOrigin !== ${previousDocument} && (${sample})?.includes("1 手样本") && document.querySelector('[data-tst=open-stat-FLOP_CBET][aria-current=page]')`)
    expect(await cdp.eval('location.href')).toBe(canonical)

    const allInBatch = await upload(MULTIWAY_ALL_IN_HAND)
    await navigateReport(`?batchId=${allInBatch}`)
    await waitFor('document.querySelector("[data-tst=winnings-chart] button:disabled")?.textContent.includes("全下 EV")')
    expect(await cdp.eval('document.querySelector("[data-tst=winnings-chart]").textContent.includes("无完整全下 EV")')).toBe(true)

    cdp.failedRequests = []
    largeSeries = true
    await navigateReport(`?batchId=${batchId}`)
    const chart = '[data-tst=winnings-chart]'
    await waitFor(`(${sample})?.includes("40000 手样本") && document.querySelectorAll('${chart} polyline').length === 4`)
    expect(await cdp.eval(`document.querySelector('${chart} svg text').textContent`)).toBe('1000.0')
    expect(await cdp.eval<number>(`document.querySelectorAll('${chart} circle').length`)).toBeLessThanOrEqual(722)
    await cdp.eval(`(() => {
      const slider = document.querySelector('${chart} input[type=range]')
      slider.value = '39221'
      slider.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    await waitFor(`document.querySelector('${chart}').textContent.includes("第 39221 手")`)
    expect(cdp.exceptions).toEqual([])
    expect(cdp.failedRequests).toEqual([])
  } finally {
    await browser?.closeBrowser()
    await server.stop(true)
    storage.close()
  }
}, 90_000)
