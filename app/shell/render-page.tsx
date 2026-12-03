import { createContextKey, type Middleware } from 'remix/router'
import { getCspNonce } from 'remix/middleware/csp'

import { getCfrWorkerHref, getGtoWasmHref, getMainScriptEntry, getStylesheetHref } from '../assets.ts'
import { parseSavedAppearance } from '../ui/public/preferences/appearance-engine.ts'
import { AuthKey } from '../middleware/auth.ts'
import type { AppContext } from '../router.ts'
import type { AccountService } from '../services/account.ts'
import { Document, type WorkbenchPage } from './document.tsx'
import { parseStudySearchParams } from '../features/study/public/url.ts'

type SettingsReader = Pick<AccountService, 'getSettings'>
const PageSettings = createContextKey<SettingsReader>()

export function pageSettingsProvider(account: SettingsReader): Middleware<{ key: typeof PageSettings; value: SettingsReader }> {
  return (context, next) => {
    context.set(PageSettings, account)
    return next()
  }
}

export async function renderPage(
  context: AppContext,
  page: WorkbenchPage,
  subpage?: string,
) {
  const auth = context.get(AuthKey)
  if (auth.loggedOut && page !== 'login') {
    return new Response(null, { status: 302, headers: { Location: '/login' } })
  }

  const [scriptEntry, styles, cfrWorkerHref, gtoWasmHref] = await Promise.all([
    getMainScriptEntry(),
    getStylesheetHref(),
    getCfrWorkerHref(),
    getGtoWasmHref(),
  ])
  const study = page === 'study' && subpage !== 'guide' ? parseStudySearchParams(context.url.search, subpage) : undefined
  const settings = page !== 'login' && auth.user ? context.get(PageSettings).getSettings(auth.user.id) : undefined
  return context.render(
    <Document
      page={page}
      subpage={subpage}
      styles={styles}
      cfrWorkerHref={cfrWorkerHref}
      gtoWasmHref={gtoWasmHref}
      nonce={getCspNonce(context)}
      scriptEntry={scriptEntry}
      studyLocation={study}
      initialAppearance={parseSavedAppearance(settings?.appearanceJson)}
      currentUser={auth.user}
      locale={auth.locale}
    />,
    {
      headers: { 'Cache-Control': 'private, no-cache' },
    },
  )
}

export function notFound() {
  return new Response('Not Found', { status: 404 })
}
