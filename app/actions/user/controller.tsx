import { createController } from 'remix/router'

import { routes } from '../../routes.ts'
import { notFound, renderPage } from '../render-page.tsx'

const userSections = new Set([
  'account',
  'subscription',
  'tier-overview',
  'code',
  'game-settings',
  'appearance',
  'hotkeys',
  'insider',
  'insider-program',
  'lang',
])

export default createController(routes.user, {
  actions: {
    index(context) {
      return renderPage(context, 'user', 'account')
    },
    section(context) {
      if (!userSections.has(context.params.section)) return notFound()
      const normalized = context.params.section === 'insider-program' ? 'insider' : context.params.section
      return renderPage(context, 'user', normalized)
    },
  },
})
