import { createController } from 'remix/router'

import { routes } from '../../routes.ts'
import { notFound, renderPage } from '../../shell/render-page.tsx'

const practiceSections = new Set([
  'play',
  'trainer',
  'range',
  'range-builder',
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
      return renderPage(context, 'practice', 'play')
    },
    sessionDetail(context) {
      if (!context.params.id) return renderPage(context, 'practice', 'sessions')
      return renderPage(context, 'practice', `sessions/${context.params.id}`)
    },
    section(context) {
      if (!practiceSections.has(context.params.section)) return notFound()
      return renderPage(context, 'practice', context.params.section)
    },
  },
})
