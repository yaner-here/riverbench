import { afterAll, afterEach, beforeAll } from 'bun:test'
import { STUDY_SEAT_RANGE_KEY_PREFIX } from '../../../app/features/study/public/ranges/saved-ranges.ts'
import { findBrowserExecutable, type CdpSession, launchBrowserAndConnect } from './chromium.ts'
import { seedAndStartTestServer } from './test-server.ts'

export function setupWorkbenchBrowser() {
  let ctx: Awaited<ReturnType<typeof seedAndStartTestServer>>
  let cdp: CdpSession | null = null
  let closeBrowser: (() => Promise<void>) | undefined
  let browserExe: string | null = null

  beforeAll(async () => {
    ctx = await seedAndStartTestServer()
    browserExe = findBrowserExecutable()
    if (browserExe) {
      const launched = await launchBrowserAndConnect(browserExe)
      cdp = launched.cdp
      closeBrowser = launched.closeBrowser
    }
  })

  afterEach(async () => {
    await cdp?.eval(`(() => {
      if (location.origin !== ${JSON.stringify(ctx.baseUrl)}) return;
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith(${JSON.stringify(STUDY_SEAT_RANGE_KEY_PREFIX)})) localStorage.removeItem(key);
      }
    })()`)
  })

  afterAll(async () => {
    try {
      await closeBrowser?.()
    } finally {
      await ctx?.cleanup()
    }
  })

  return () => ({ ctx, cdp, browserExe })
}
