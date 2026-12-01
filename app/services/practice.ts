import type { PracticeDrillRecord, PracticeStatsOverview } from '../data/public/practice-records.ts'
import type { IPracticeRepository } from '../data/storage/interfaces.ts'

type DrillFilter = NonNullable<Parameters<IPracticeRepository['listDrills']>[1]>

export interface PracticeService extends Pick<IPracticeRepository,
  'createDrill' | 'updateDrill' | 'deleteDrill' | 'listSessions' | 'getPracticeSession' | 'createSessionRecord' | 'updateSession' |
  'listPracticeHands' | 'getPracticeHand' | 'recordPracticeHand' | 'togglePracticeHandStar' | 'getPracticeTotals' |
  'listRangeBuilderAttempts' | 'saveRangeBuilderAttempt' | 'listRangeStrategies' | 'createRangeStrategy' | 'updateRangeStrategy'> {
  listDrills(userId: string, filter: DrillFilter, includeTotals: boolean): {
    results: PracticeDrillRecord[]
    totals?: PracticeStatsOverview
  }
  listTags(userId: string): string[]
}
