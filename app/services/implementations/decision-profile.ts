import type { DecisionProfile } from '../../data/public/decision-profile-types.ts'
import type { IStorageContext, ProfileHand } from '../../data/storage/interfaces.ts'
import type { DecisionProfileService, DecisionProfileTrainingResult } from '../decision-profile.ts'

let training = false

async function runTrainingWorker(
  rows: ProfileHand[], matched: number, signal: AbortSignal,
): Promise<DecisionProfileTrainingResult> {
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
        resolve(data.profile
          ? { status: 'trained', profile: data.profile }
          : { status: 'failed', error: data.error ?? '训练失败。' })
      }
      worker.postMessage({ rows, matched })
    })
  } catch (error) {
    if (signal.aborted) return { status: 'cancelled', error: '训练已取消。' }
    if (deadline.aborted) return { status: 'deadline', error: '训练超过 90 秒。可选择较小的上传批次重试。' }
    console.error('Could not run decision profile worker', error)
    return { status: 'failed', error: '无法完成决策模型训练。' }
  } finally {
    worker?.terminate()
    training = false
  }
}

export function createDecisionProfileService(storage: Pick<IStorageContext, 'analysis'>): DecisionProfileService {
  return {
    listIdentities(userId, scope) {
      return storage.analysis.listProfileIdentities(userId, scope)
    },
    async train(userId, { scope, site, nickname }, signal) {
      if (training) return { status: 'busy', error: '已有训练正在运行，请稍后重试。' }
      const { rows, matched } = storage.analysis.listProfileHands(userId, scope, site, nickname, 5000)
      if (!matched) return { status: 'not-found', error: '当前范围找不到该身份的手牌。' }
      return runTrainingWorker(rows, matched, signal)
    },
  }
}
