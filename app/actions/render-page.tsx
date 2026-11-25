import { getCspNonce } from 'remix/middleware/csp'

import { getCfrWorkerHref, getMainScriptEntry, getStylesheetHref } from '../assets.ts'
import type { AppContext } from '../router.ts'
import { Document, type WorkbenchPage } from './document.tsx'
import type { ToolsState } from './tools/page.tsx'

type RenderableContext = Pick<AppContext, 'render'> & Parameters<typeof getCspNonce>[0]

export async function renderPage(
  context: RenderableContext,
  page: WorkbenchPage,
  subpage?: string,
  options?: { status?: number; toolsState?: ToolsState },
) {
  const [scriptEntry, styles, cfrWorkerHref] = await Promise.all([
    getMainScriptEntry(),
    getStylesheetHref(),
    getCfrWorkerHref(),
  ])
  return context.render(
    <Document
      page={page}
      subpage={subpage}
      styles={styles}
      cfrWorkerHref={cfrWorkerHref}
      nonce={getCspNonce(context)}
      scriptEntry={scriptEntry}
      toolsState={options?.toolsState}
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
