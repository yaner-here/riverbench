import { createController } from 'remix/router'

import { routes } from '../../routes.ts'
import { notFound, renderPage } from '../render-page.tsx'

const studySections = new Set(['study', 'reports', 'plans', 'coaching', 'spot', 'guide'])

export default createController(routes.study, {
  actions: {
    index(context) {
      return renderPage(context, 'study')
    },
    section(context) {
      if (!studySections.has(context.params.section)) return notFound()
      return renderPage(context, 'study', context.params.section)
    },
  },
})
