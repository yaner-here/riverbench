import { createController } from 'remix/router'

import { routes } from '../../routes.ts'
import { renderPage } from '../render-page.tsx'

export default createController(routes.coaching, {
  actions: {
    previous(context) {
      return renderPage(context, 'study', 'coaching')
    },
  },
})
