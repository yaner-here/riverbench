import { createController } from 'remix/router'

import { assets } from '../assets.ts'
import { routes } from '../routes.ts'
import { renderPage } from './render-page.tsx'

export default createController(routes, {
  actions: {
    async assets(context) {
      return (await assets.fetch(context.request)) ?? new Response('Not Found', { status: 404 })
    },
    home(context) {
      return renderPage(context, 'dashboard')
    },
    play(context) {
      return renderPage(context, 'play')
    },
  },
})
