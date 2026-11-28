import { createController } from 'remix/router'

import { routes } from '../../routes.ts'
import type { AnalysisService } from '../../services/analysis.ts'
import { createAnalysisActions } from '../analyze/api-actions.ts'
import { practiceActions } from '../practice/api-actions.ts'
import { createSolutionActions } from '../solutions/api-actions.ts'
import { accountActions } from '../user/account-actions.ts'
import type { SolutionsService } from '../../services/solutions.ts'
import { json } from './request.ts'

export function createWorkbenchApiController({ analysis, solutions }: { analysis: AnalysisService; solutions: SolutionsService }) {
  return createController(routes.workbenchApi, {
    actions: {
      ...accountActions,
      ...practiceActions,
      ...createSolutionActions(solutions),
      ...createAnalysisActions(analysis),
      serverTime() {
        const now = Date.now()
        return json({ serverTime: now, iso: new Date(now).toISOString(), localReplica: true })
      },
    },
  })
}
