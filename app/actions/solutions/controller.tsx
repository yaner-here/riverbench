import { createController } from 'remix/router'

import { routes } from '../../routes.ts'
import { notFound, renderPage } from '../../shell/render-page.tsx'
import { isStudySection } from '../study/sections.ts'

export default createController(routes.solutions, {
  actions: {
    index(context) {
      const tab = context.url.searchParams.get('strategy_view') ?? 'strategy'
      return renderPage(context, 'study', tab)
    },
    section(context) {
      if (!isStudySection(context.params.section)) return notFound()
      return renderPage(context, 'study', context.params.section)
    },
    nested(context) {
      if (context.params.section === 'plo') return renderPage(context, 'study', 'plo')
      return notFound()
    },
  },
})
