import { routes } from '../../../routes.ts'

export type WorkbenchPage = 'dashboard' | 'play' | 'study' | 'practice' | 'analyze' | 'user' | 'login'

export function routeHref(page: WorkbenchPage, sub?: string): string {
  switch (page) {
    case 'dashboard':
      return routes.home.href()
    case 'login':
      return routes.login.href()
    case 'play':
      return routes.play.href()
    case 'study':
      return !sub || sub === 'study' || sub === 'strategy'
        ? routes.study.strategy.href()
        : routes.study.section.href({ section: sub })
    case 'practice':
      return sub ? routes.practice.section.href({ section: sub }) : routes.practice.index.href()
    case 'analyze':
      return sub ? routes.analyze.section.href({ section: sub }) : routes.analyze.index.href()
    case 'user':
      return sub ? routes.user.section.href({ section: sub }) : routes.user.index.href()
  }
}
