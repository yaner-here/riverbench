import { createController } from 'remix/router'

import { routes } from '../../routes.ts'
import { renderPage } from '../render-page.tsx'

export default createController(routes.studyPlans, {
  actions: {
    index(context) {
      return renderPage(context, 'study', 'plans')
    },
    dashboard(context) {
      return renderPage(context, 'study', 'plans')
    },
    plan(context) {
      return renderPage(context, 'study', `plan:${context.params.slug}`)
    },
  },
})
