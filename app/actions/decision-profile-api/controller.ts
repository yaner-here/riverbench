import { createController } from 'remix/router'

import { requireActorUser } from '../../middleware/storage.ts'
import type { AppContext } from '../../router.ts'
import { routes } from '../../routes.ts'
import type { HandHistoryFilter } from '../../data/public/hand-history-types.ts'
import type { DecisionProfileService, DecisionProfileTrainingResult } from '../../services/decision-profile.ts'
import { json } from '../workbench-api/request.ts'

const FORMATS = ['all', 'CASH', 'TOURNAMENT', 'RIVERBENCH']
const trainErrorStatus: Record<Exclude<DecisionProfileTrainingResult['status'], 'trained'>, number> = {
  busy: 429,
  'not-found': 404,
  cancelled: 408,
  deadline: 504,
  failed: 500,
}

function profileScope(input: Record<string, unknown>): HandHistoryFilter {
  const { formatGroup, batchId } = input
  if (formatGroup !== undefined && (typeof formatGroup !== 'string' || !FORMATS.includes(formatGroup))) {
    throw new TypeError('游戏类别无效。')
  }
  if (batchId !== undefined && typeof batchId !== 'string') {
    throw new TypeError('批次无效。')
  }
  return { formatGroup: formatGroup as HandHistoryFilter['formatGroup'], batchId }
}

export function createDecisionProfileController(service: DecisionProfileService) {
  return createController(routes.decisionProfileApi, {
    actions: {
      identities(context: AppContext) {
        const actor = requireActorUser(context)
        if (!actor.ok) return actor.response
        try {
          const scope = profileScope(Object.fromEntries(context.url.searchParams))
          return json({ identities: service.listIdentities(actor.user.id, scope) }, 200)
        } catch (error) {
          if (error instanceof TypeError) return json({ error: error.message }, 400)
          throw error
        }
      },

      async train(context: AppContext) {
        const actor = requireActorUser(context)
        if (!actor.ok) return actor.response
        let scope: HandHistoryFilter
        let site: string
        let nickname: string
        try {
          const body = await context.request.json()
          if (!body || typeof body !== 'object' || Array.isArray(body)) throw new TypeError('需要有效 JSON 对象。')
          scope = profileScope(body)
          if (typeof body.site !== 'string' || !body.site.trim() ||
              typeof body.nickname !== 'string' || !body.nickname.trim()) {
            return json({ error: '请选择导入站点及昵称。' }, 400)
          }
          site = body.site
          nickname = body.nickname
        } catch (error) {
          return json({ error: error instanceof Error ? error.message : '画像参数无效。' }, 400)
        }
        const result = await service.train(actor.user.id, { scope, site, nickname }, context.request.signal)
        return result.status === 'trained' ? json(result.profile) : json({ error: result.error }, trainErrorStatus[result.status])
      },
    },
  })
}
