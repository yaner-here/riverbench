import { getCspNonce } from 'remix/middleware/csp'

import { getCfrWorkerHref, getGtoWasmHref, getMainScriptEntry, getStylesheetHref } from '../assets.ts'
import { AuthKey } from '../middleware/storage.ts'
import type { AppContext } from '../router.ts'
import { Document, type WorkbenchPage } from './document.tsx'
import { parseBoardCards, parseStudySearchParams } from './study/public/study-types.ts'

type RenderableContext = Pick<AppContext, 'render' | 'url'> &
  Parameters<typeof getCspNonce>[0] & { get?: (key: any) => any }

export async function renderPage(
  context: RenderableContext,
  page: WorkbenchPage,
  subpage?: string,
) {
  let auth: { user: any; loggedOut: boolean } | undefined
  try {
    auth = typeof context.get === 'function' ? context.get(AuthKey) : undefined
  } catch {}
  if (auth?.loggedOut && page !== 'login') {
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
      practiceInitialQuery={page === 'practice' && subpage === 'trainer' ? context.url.search : undefined}
      currentUser={auth?.user ?? null}
    />,
    {
      headers: { 'Cache-Control': 'private, no-cache' },
    },
  )
}

export function notFound() {
  return new Response('Not Found', { status: 404 })
}
