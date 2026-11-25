import { createController } from 'remix/router'

import { routes } from '../../routes.ts'
import { notFound, renderPage } from '../render-page.tsx'

const practiceSections = new Set([
  'play',
  'trainer',
  'range',
  'sessions',
  'stats',
  'drills',
  'hands',
  'guide',
  'connected',
  'tree-history',
])

export default createController(routes.practice, {
  actions: {
    index(context) {
      return renderPage(context, 'practice')
    },
    section(context) {
      if (!practiceSections.has(context.params.section)) return notFound()
      return renderPage(context, 'practice', context.params.section)
    },
  },
})
