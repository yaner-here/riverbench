import { createController } from 'remix/router'

import { routes } from '../../routes.ts'
import { analysisActions } from '../analyze/api-actions.ts'
import { practiceActions } from '../practice/api-actions.ts'
import { solutionActions } from '../solutions/api-actions.ts'
import { accountActions } from '../user/account-actions.ts'
import { json } from './request.ts'

export default createController(routes.workbenchApi, {
  actions: {
    ...accountActions,
    ...practiceActions,
    ...solutionActions,
    ...analysisActions,
    serverTime() {
      const now = Date.now()
      return json({ serverTime: now, iso: new Date(now).toISOString(), localReplica: true })
    },
  },
})
