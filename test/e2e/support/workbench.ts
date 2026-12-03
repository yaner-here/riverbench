import { afterAll, beforeAll } from 'bun:test'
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

  afterAll(async () => {
    try {
      await closeBrowser?.()
    } finally {
      await ctx?.cleanup()
    }
  })

  return () => ({ ctx, cdp, browserExe })
}
