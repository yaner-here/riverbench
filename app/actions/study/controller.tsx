import { createController } from 'remix/router'

import { routes } from '../../routes.ts'
import { notFound, renderPage } from '../render-page.tsx'

export const studySections = new Set([
  'study',
  'strategy',
  'ranges',
  'breakdown',
  'reports',
  'custom',
  'plans',
  'coaching',
  'spot',
  'plo',
  'guide',
])

export default createController(routes.study, {
  actions: {
    index(context) {
      return renderPage(context, 'study', 'strategy')
    },
    section(context) {
      if (!studySections.has(context.params.section)) return notFound()
      return renderPage(context, 'study', context.params.section)
    },
  },
})
