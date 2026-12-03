import { createController } from 'remix/router'

import { routes } from '../../routes.ts'
import { notFound, renderPage } from '../../shell/render-page.tsx'

const userSections = new Set([
  'account',
  'subscription',
  'tier-overview',
  'code',
  'game-settings',
  'appearance',
  'hotkeys',
  'lang',
])

export default createController(routes.user, {
  actions: {
    index(context) {
      return renderPage(context, 'user', 'account')
    },
    section(context) {
      if (!userSections.has(context.params.section)) return notFound()
      return renderPage(context, 'user', context.params.section)
    },
  },
})
