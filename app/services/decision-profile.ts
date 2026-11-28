import type { DecisionProfile, ProfileIdentity } from '../data/public/decision-profile-types.ts'
import type { HandHistoryFilter } from '../data/public/hand-history-types.ts'

export type DecisionProfileTrainingResult =
  | { status: 'trained'; profile: DecisionProfile }
  | { status: 'busy' | 'not-found' | 'cancelled' | 'deadline' | 'failed'; error: string }

export interface DecisionProfileService {
  listIdentities(userId: string, scope: HandHistoryFilter): ProfileIdentity[]
  train(
    userId: string,
    input: { scope: HandHistoryFilter; site: string; nickname: string },
    signal: AbortSignal,
  ): Promise<DecisionProfileTrainingResult>
}
