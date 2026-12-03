import { getCspNonce } from 'remix/middleware/csp'

import { getCfrWorkerHref, getGtoWasmHref, getMainScriptEntry, getStylesheetHref } from '../assets.ts'
import { AuthKey } from '../middleware/auth.ts'
import type { AppContext } from '../router.ts'
import { Document, type WorkbenchPage } from './document.tsx'
import { parseStudySearchParams } from '../features/study/public/url.ts'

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
