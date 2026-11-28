import { createController } from 'remix/router'

import { routes } from '../../routes.ts'
import { notFound, renderPage } from '../render-page.tsx'
import { isStudySection } from './sections.ts'

export default createController(routes.study, {
  actions: {
    index(context) {
      return renderPage(context, 'study', 'strategy')
    },
    section(context) {
      if (!isStudySection(context.params.section)) return notFound()
      return renderPage(context, 'study', context.params.section)
    },
  },
})
