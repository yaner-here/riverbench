import { createController } from 'remix/router'

import { routes } from '../../routes.ts'
import { notFound, renderPage } from '../../shell/render-page.tsx'

const analyzeSections = new Set(['hands', 'results', 'stats', 'reports', 'uploads', 'guide'])

export default createController(routes.analyze, {
  actions: {
    index(context) {
      return renderPage(context, 'analyze', 'hands')
    },
    v4Hands(context) {
      const tab = context.params.tab
      if (tab === 'table') return renderPage(context, 'analyze', 'hands')
      if (tab === 'results' || tab === 'stats') return renderPage(context, 'analyze', tab)
      return notFound()
    },
    v4Uploads(context) {
      return renderPage(context, 'analyze', 'uploads')
    },
    v4UploadsAll(context) {
      return renderPage(context, 'analyze', 'uploads')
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
