import { createController } from 'remix/router'

import { requireActorUser, StorageKey } from '../../middleware/storage.ts'
import type { AppContext } from '../../router.ts'
import { routes } from '../../routes.ts'
import type { DecisionProfile } from '../analyze/public/decision-profile-types.ts'
import type { HandHistoryFilter } from '../../data/public/hand-history-types.ts'
import type { ProfileHand } from '../../data/storage/interfaces.ts'

const FORMATS = ['all', 'CASH', 'TOURNAMENT', 'RIVERBENCH']
let training = false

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

function reply(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

async function trainDecisionProfile(rows: ProfileHand[], matched: number, signal: AbortSignal): Promise<Response> {
  training = true
  let worker: Worker | undefined
  const deadline = AbortSignal.timeout(90_000)
  const stop = AbortSignal.any([signal, deadline])

  try {
    return await new Promise((resolve, reject) => {
      if (stop.aborted) return reject(stop.reason)
      worker = new Worker(new URL('../../data/decision-profile-worker.ts', import.meta.url))
      stop.addEventListener('abort', () => reject(stop.reason), { once: true })
      worker.onerror = (event) => {
        event.preventDefault()
        reject(new Error(event.message))
      }
      worker.onmessage = ({ data }: MessageEvent<{ profile?: DecisionProfile; error?: string }>) => {
        resolve(data.profile ? reply(data.profile, 200) : reply({ error: data.error ?? '训练失败。' }, 500))
      }
      worker.postMessage({ rows, matched })
    })
  } catch (error) {
    if (signal.aborted) return reply({ error: '训练已取消。' }, 408)
    if (deadline.aborted) return reply({ error: '训练超过 90 秒。可选择较小的上传批次重试。' }, 504)
    console.error('Could not run decision profile worker', error)
    return reply({ error: '无法完成决策模型训练。' }, 500)
  } finally {
    worker?.terminate()
    training = false
  }
}

export default createController(routes.decisionProfileApi, {
  actions: {
    identities(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const scope = profileScope(Object.fromEntries(context.url.searchParams))
        return reply({ identities: context.get(StorageKey).analysis.listProfileIdentities(actor.user.id, scope) }, 200)
      } catch (error) {
        if (error instanceof TypeError) return reply({ error: error.message }, 400)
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
          return reply({ error: '请选择导入站点及昵称。' }, 400)
        }
        site = body.site
        nickname = body.nickname
      } catch (error) {
        return reply({ error: error instanceof Error ? error.message : '画像参数无效。' }, 400)
      }
      if (training) return reply({ error: '已有训练正在运行，请稍后重试。' }, 429)
      const { rows, matched } = context.get(StorageKey).analysis.listProfileHands(actor.user.id, scope, site, nickname, 5000)
      if (!matched) return reply({ error: '当前范围找不到该身份的手牌。' }, 404)
      return await trainDecisionProfile(rows, matched, context.request.signal)
    },
  },
})
