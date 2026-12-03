import { createController } from 'remix/router'
import { createRedirectResponse } from 'remix/response/redirect'

import { AuthKey } from '../../middleware/auth.ts'
import { routes } from '../../routes.ts'
import type { AppContext } from '../../router.ts'
import { notFound, renderPage } from '../../shell/render-page.tsx'
import { isStudySection } from './sections.ts'

function redirectToStrategy(context: AppContext) {
  if (context.get(AuthKey).loggedOut) return createRedirectResponse(routes.login.href())
  return createRedirectResponse(routes.study.strategy.href() + context.url.search, {
    status: 308,
    headers: { 'Cache-Control': 'private, no-cache' },
  })
}

export default createController(routes.study, {
  actions: {
    index(context) {
      return redirectToStrategy(context)
    },
    strategy(context) {
      return renderPage(context, 'study', 'strategy')
    },
    section(context) {
      if (context.params.section === 'study') return redirectToStrategy(context)
      if (!isStudySection(context.params.section)) return notFound()
      return renderPage(context, 'study', context.params.section)
    },
  },
})
