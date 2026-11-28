import { createController } from 'remix/router'

import { routes } from '../../routes.ts'
import type { AccountService } from '../../services/account.ts'
import type { AnalysisService } from '../../services/analysis.ts'
import type { PracticeService } from '../../services/practice.ts'
import type { SolutionsService } from '../../services/solutions.ts'
import { createAnalysisActions } from '../analyze/api-actions.ts'
import { createPracticeActions } from '../practice/api-actions.ts'
import { createSolutionActions } from '../solutions/api-actions.ts'
import { createAccountActions } from '../user/account-actions.ts'
import { json } from './request.ts'

export function createWorkbenchApiController(services: {
  account: AccountService
  analysis: AnalysisService
  practice: PracticeService
  solutions: SolutionsService
}) {
  return createController(routes.workbenchApi, {
    actions: {
      ...createAccountActions(services.account),
      ...createPracticeActions(services.practice),
      ...createSolutionActions(services.solutions),
      ...createAnalysisActions(services.analysis),
      serverTime() {
        const now = Date.now()
        return json({ serverTime: now, iso: new Date(now).toISOString(), localReplica: true })
      },
    },
  })
}
