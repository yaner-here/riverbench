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
    dashboard(context) {
      return renderPage(context, 'dashboard')
    },
    login(context) {
      return renderPage(context, 'login', context.url.searchParams.get('mode') ?? 'login')
    },
    play(context) {
      return renderPage(context, 'play')
    },
    spotOfTheWeek(context) {
      return renderPage(context, 'study', 'spot')
    },
    insider(context) {
      return renderPage(context, 'user', 'insider')
    },
    subscription(context) {
      return renderPage(context, 'user', 'subscription')
    },
    subscriptionTier(context) {
      return renderPage(context, 'user', 'tier-overview')
    },
    code(context) {
      return renderPage(context, 'user', 'code')
    },
  },
})
