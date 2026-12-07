import { createController } from 'remix/router'

import { routes } from '../../routes.ts'
import { notFound, renderPage } from '../../shell/render-page.tsx'

const analyzeSections = new Set(['hands', 'uploads', 'guide'])

export default createController(routes.analyze, {
  actions: {
    index(context) {
      return renderPage(context, 'analyze', 'hands')
    },
    reportsIndex(context) {
      return renderPage(context, 'analyze', 'reports')
    },
    reportsGroup(context) {
      return renderPage(context, 'analyze', 'reports')
    },
    reportsStreet(context) {
      return renderPage(context, 'analyze', 'reports')
    },
    reportsStat(context) {
      return renderPage(context, 'analyze', 'reports')
    },
    section(context) {
      if (!analyzeSections.has(context.params.section)) return notFound()
      return renderPage(context, 'analyze', context.params.section)
    },
  },
})
