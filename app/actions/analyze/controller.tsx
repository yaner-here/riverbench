import { createController } from 'remix/router'

import { routes } from '../../routes.ts'
import { notFound, renderPage } from '../render-page.tsx'

const analyzeSections = new Set(['hands', 'results', 'stats', 'reports', 'uploads', 'guide'])

export default createController(routes.analyze, {
  actions: {
    index(context) {
      return renderPage(context, 'analyze', 'hands')
    },
    section(context) {
      if (!analyzeSections.has(context.params.section)) return notFound()
      return renderPage(context, 'analyze', context.params.section)
    },
  },
})
