import { getCspNonce } from 'remix/middleware/csp'

import { getCfrWorkerHref, getGtoWasmHref, getMainScriptEntry, getStylesheetHref } from '../assets.ts'
import { AuthKey } from '../middleware/storage.ts'
import type { AppContext } from '../router.ts'
import { Document, type WorkbenchPage } from './document.tsx'
import { parseBoardCards } from '../data/public/hand-progression.ts'
import { parseStudySearchParams } from './study/public/study-types.ts'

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
  const initialPreflop = study?.variant === 'nlholdem' && !parseBoardCards(study.board).length ? study : undefined
  return context.render(
    <Document
      page={page}
      subpage={subpage}
      styles={styles}
      cfrWorkerHref={cfrWorkerHref}
      gtoWasmHref={gtoWasmHref}
      nonce={getCspNonce(context)}
      scriptEntry={scriptEntry}
      studyTabs={study && { tab: study.tab, dataTab: study.dataTab, matrixView: study.matrixView }}
      studyInitialPreflop={initialPreflop}
      currentUser={auth.user}
    />,
    {
      headers: { 'Cache-Control': 'private, no-cache' },
    },
  )
}

export function notFound() {
  return new Response('Not Found', { status: 404 })
}
