import { buildDecisionProfile } from './decision-profile.ts'
import type { ProfileHand } from './storage/interfaces.ts'

self.onmessage = async ({ data }: MessageEvent<{ rows: ProfileHand[]; matched: number }>) => {
  try {
    self.postMessage({ profile: await buildDecisionProfile(data.rows, data.matched) })
  } catch (error) {
    console.error('Decision profile training failed', error)
    self.postMessage({ error: '决策模型训练失败，请重试。' })
  }
}
