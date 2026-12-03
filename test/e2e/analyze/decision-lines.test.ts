import { expect, test } from 'bun:test'
import { createDrizzleStorageContext } from '../../../app/data/storage/index.ts'
import { createAppRouter } from '../../../app/router.ts'
import { DECISION_LINE_HISTORIES } from '../../fixtures/decision-line-review.ts'
import { findBrowserExecutable, sleep, launchBrowserAndConnect } from '../support/chromium.ts'
import { assertNoOverflow } from '../support/layout.ts'

test.skipIf(!findBrowserExecutable())('Action-line review counts, reveals and opens imported hands in Chinese and English Chromium', async () => {
  const storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:', seedDefaults: true })
  const app = createAppRouter({ storage })
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: (request) => app.fetch(request) })
  let browser: Awaited<ReturnType<typeof launchBrowserAndConnect>> | undefined
  try {
    const upload = await fetch(new URL('/hand-history/upload/', server.url), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: DECISION_LINE_HISTORIES, filename: 'line-review.txt' }),
    })
    expect(upload.status).toBe(201)
    browser = await launchBrowserAndConnect(findBrowserExecutable()!)
    const { cdp } = browser
    const panel = '[data-tst=hand-decision-profile]'
    const review = '[data-tst=action-line-review]'
    const waitFor = async (expression: string) => {
      const deadline = Date.now() + 12_000
      while (Date.now() < deadline) {
        if (await cdp.eval<boolean>(expression)) return
        await sleep(50)
      }
      throw new Error(`Action-line review condition timed out: ${expression}`)
    }
    const select = async (selector: string, value: string) => {
      await cdp.eval(`(() => {
        const select = document.querySelector(${JSON.stringify(selector)});
        select.value = ${JSON.stringify(value)};
        select.dispatchEvent(new Event('change', { bubbles: true }));
      })()`)
    }
    for (const { locale, profile, generate, sankey, reviewTitle, alternate, strength, unknownRiver, unknownHero, replay } of [
      {
        locale: 'zh', profile: '决策画像', generate: '生成画像', sankey: '行动线桑基图', reviewTitle: '行动线马脚复盘', alternate: '同节点反例',
        strength: '行动与牌力交叉统计', unknownRiver: '河牌首个动作未知', unknownHero: 'Hero 行动未知 1 手', replay: '手牌实录回放',
      },
      {
        locale: 'en', profile: 'Decision profile', generate: 'Generate profile', sankey: 'Action-line Sankey diagram', reviewTitle: 'Action-line review', alternate: 'Counterexample at the same node',
        strength: 'Actions by hand strength', unknownRiver: 'First river action unknown', unknownHero: 'Hero’s action is unknown in 1 hand', replay: 'Hand replay',
      },
    ]) {
      await cdp.setViewport(1440, 900)
      await cdp.navigate(new URL('/user/lang', server.url).href)
      await cdp.clickSelector(`[data-tst="language-card-${locale}"]`)
      await cdp.navigate(new URL('/analyze/hands', server.url).href, 20_000)
      await waitFor(`Boolean(document.querySelector('${panel}'))`)
      expect(await cdp.eval(`document.querySelector('${panel} > summary').innerText`)).toContain(profile)
      await cdp.clickSelector(`${panel} > summary`)
      await waitFor(`document.querySelector('${panel} .rw-btn-primary')?.disabled === false`)
      expect(await cdp.eval(`document.querySelector('${panel} .rw-btn-primary').textContent.trim()`)).toBe(generate)
      await cdp.clickSelector(`${panel} .rw-btn-primary`)
      await waitFor(`document.querySelector('${review}')?.innerText.includes(${JSON.stringify(alternate)})`)
      const reviewText = await cdp.eval<string>(`document.querySelector('${review}').innerText`)
      expect(reviewText).toContain(reviewTitle)
      expect(reviewText).toContain('3/4 · 75.0%')
      if (locale === 'en') expect(reviewText).not.toMatch(/\p{Script=Han}/u)
      expect(await cdp.eval(`!!document.querySelector('[aria-label="${sankey}"]')`)).toBe(true)

      const range = `[aria-label="${strength}"]`
      const getBetShowdown = `document.querySelector(${JSON.stringify(range)}).querySelector('table').rows[2].cells[2].innerText`
      const getCheckShowdown = `document.querySelector(${JSON.stringify(range)}).querySelector('table').rows[1].cells[2].innerText`
      expect(await cdp.eval(getBetShowdown)).toBe('2/3 · 66.7%')
      expect(await cdp.eval(getCheckShowdown)).toBe('1/3 · 33.3%')
      await select('.profile-review-direction select', 'from-action')
      await waitFor(`${getCheckShowdown} === '1/1 · 100.0%'`)

      await select('.profile-review-controls select', 'turn')
      await waitFor(`document.querySelector('${review} .profile-review-node').innerText.includes(${JSON.stringify(unknownRiver)})`)
      expect(await cdp.eval(`document.querySelector('${review}').innerText`)).toContain(unknownHero)
      const example = `${review} .profile-review-example`
      expect(await cdp.eval(`document.querySelector('${example}').innerText.includes('A♣')`)).toBe(false)
      await cdp.clickSelector(`${example} details:last-child > summary`)
      await waitFor(`document.querySelector('${example}').innerText.includes('A♣')`)
      await cdp.clickSelector(`${example} details:last-child button`)
      await waitFor(`Boolean(document.querySelector('dialog[open][aria-label="${replay}"]'))`)
      await cdp.eval(`document.querySelector('dialog[open]').close()`)
      await cdp.setViewport(360, 800)
      await assertNoOverflow(cdp, `action-line review in ${locale} on mobile`)
      expect(cdp.exceptions).toEqual([])
    }
  } finally {
    await browser?.closeBrowser()
    await server.stop(true)
    storage.close()
  }
}, 45_000)
