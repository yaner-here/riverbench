import { getCspNonce } from 'remix/middleware/csp'

import { getCfrWorkerHref, getGtoWasmHref, getMainScriptEntry, getStylesheetHref } from '../assets.ts'
import { AuthKey } from '../middleware/storage.ts'
import type { AppContext } from '../router.ts'
import { Document, type WorkbenchPage } from './document.tsx'
import type { ToolsState } from './tools/page.tsx'

type RenderableContext = Pick<AppContext, 'render'> &
  Parameters<typeof getCspNonce>[0] & { get?: (key: any) => any }

export async function renderPage(
  context: RenderableContext,
  page: WorkbenchPage,
  subpage?: string,
  options?: { status?: number; toolsState?: ToolsState },
) {
  let auth: { user: any; loggedOut: boolean } | undefined
  try {
    auth = typeof context.get === 'function' ? context.get(AuthKey) : undefined
  } catch {}
  if (auth?.loggedOut && page !== 'login' && page !== 'tools') {
    return new Response(null, { status: 302, headers: { Location: '/login' } })
  }

  const [scriptEntry, styles, cfrWorkerHref, gtoWasmHref] = await Promise.all([
    getMainScriptEntry(),
    getStylesheetHref(),
    getCfrWorkerHref(),
    getGtoWasmHref(),
  ])
  return context.render(
    <Document
      page={page}
      subpage={subpage}
      styles={styles}
      cfrWorkerHref={cfrWorkerHref}
      gtoWasmHref={gtoWasmHref}
      nonce={getCspNonce(context)}
      scriptEntry={scriptEntry}
      toolsState={options?.toolsState}
      currentUser={auth?.user ?? null}
    />,
    {
      status: options?.status ?? 200,
      headers: { 'Cache-Control': 'private, no-cache' },
    },
  )
}

export function notFound() {
  return new Response('Not Found', { status: 404 })
}
