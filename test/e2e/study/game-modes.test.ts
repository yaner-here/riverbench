import { expect, test } from 'bun:test'
import { DEFAULT_GAME_MODES } from '../../../app/features/study/public/game-modes/catalog.ts'
import { createDrizzleStorageContext } from '../../../app/data/storage/index.ts'
import { createAppRouter } from '../../../app/router.ts'
import { findBrowserExecutable, sleep, launchBrowserAndConnect } from '../support/chromium.ts'

test.skipIf(!findBrowserExecutable())('Study selects and solves a built-in game mode without an offline library', async () => {
  const storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:' })
  const app = createAppRouter({ storage })
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: (request) => app.fetch(request) })
  let browser: Awaited<ReturnType<typeof launchBrowserAndConnect>> | undefined
  try {
    const modes = await (await fetch(new URL('/game-modes/', server.url))).json()
    expect(modes.results).toHaveLength(1)
    browser = await launchBrowserAndConnect(findBrowserExecutable()!)
    const { cdp } = browser
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `localStorage.setItem('riverbench.study-solver-settings.v1', JSON.stringify({
        preflop: { wasmBudget: { iterations: 1 } }, flop: { wasmBudget: { iterations: 1 } },
      }))`,
    })
    await cdp.navigate(new URL('/study/strategy', server.url).href)
    await cdp.clickSelector('[data-tst="gmf_selector_opener"]')
    const dialog = '[data-tst="floating_gmf_selector"]'
    const filters = `${dialog} [data-tst="gmf-library-filters"]`
    const modeId = 'Cash4mGeneral_4mNL50R50'
    const row = `${dialog} [data-mode-id="${modeId}"]`
    expect(await cdp.eval(`document.querySelector('${dialog}').getAttribute('aria-label')`)).toBe('选择解算方案')
    expect(await cdp.eval(`document.querySelectorAll('${dialog} [data-mode-id]').length`)).toBe(DEFAULT_GAME_MODES.length)
    expect(await cdp.eval(`[...document.querySelectorAll('${filters} button')].filter((button) => button.textContent.trim() === '全部').length`)).toBe(9)
    expect(await cdp.eval(`document.querySelector('${filters}').textContent`)).not.toContain('随机的')
    expect(await cdp.eval(`document.querySelector('${row}').closest('tr').lastElementChild.textContent`)).toBe('0')
    await cdp.clickSelector(row)
    expect(await cdp.eval(`new URLSearchParams(location.search).get('gametype')`)).toBe(modeId)
    const deadline = Date.now() + 25_000
    let source = ''
    do {
      source = await cdp.eval<string>(`document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`)
      if (source.includes('RiverBench GTO (WASM)')) break
      await sleep(50)
    } while (Date.now() < deadline)
    expect(source).toContain('RiverBench GTO (WASM)')

    await cdp.clickSelector('[data-tst="gmf_selector_opener"]')
    await cdp.clickSelector(`${dialog} [data-mode-id="PLO5Cash6m500zSimpleAI"]`)
    await cdp.waitForIdle(2_000)
    expect(await cdp.eval(`new URLSearchParams(location.search).get('gametype')`)).toBe('PLO5Cash6m500zSimpleAI')
    expect(await cdp.eval('location.pathname')).toMatch(/\/plo\/?$/)
    expect(await cdp.eval(`!!document.querySelector('[data-tst="plo-preset-pre-utg"]')`)).toBe(true)
    const ploDeadline = Date.now() + 20_000
    while (!(await cdp.eval(`!!document.querySelector('[data-tst="plo-study-result"]')`)) && Date.now() < ploDeadline) {
      await sleep(50)
    }
    expect(await cdp.eval(`document.querySelector('[data-tst="plo-study-result"]')?.textContent`)).toContain('RiverBench GTO (WASM)')
  } finally {
    await browser?.closeBrowser()
    await server.stop(true)
    storage.close()
  }
}, 70_000)
