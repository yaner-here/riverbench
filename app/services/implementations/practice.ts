import type { IStorageContext } from '../../data/storage/interfaces.ts'
import type { PracticeService } from '../practice.ts'

export function createPracticeService(storage: Pick<IStorageContext, 'practice'>): PracticeService {
  return {
    createDrill: (...args) => storage.practice.createDrill(...args),
    updateDrill: (...args) => storage.practice.updateDrill(...args),
    deleteDrill: (...args) => storage.practice.deleteDrill(...args),
    listSessions: (...args) => storage.practice.listSessions(...args),
    getPracticeSession: (...args) => storage.practice.getPracticeSession(...args),
    createSessionRecord: (...args) => storage.practice.createSessionRecord(...args),
    updateSession: (...args) => storage.practice.updateSession(...args),
    listPracticeHands: (...args) => storage.practice.listPracticeHands(...args),
    getPracticeHand: (...args) => storage.practice.getPracticeHand(...args),
    recordPracticeHand: (...args) => storage.practice.recordPracticeHand(...args),
    togglePracticeHandStar: (...args) => storage.practice.togglePracticeHandStar(...args),
    getPracticeTotals: (...args) => storage.practice.getPracticeTotals(...args),
    listRangeBuilderAttempts: (userId) => storage.practice.listRangeBuilderAttempts(userId),
    saveRangeBuilderAttempt: (...args) => storage.practice.saveRangeBuilderAttempt(...args),
    listRangeStrategies: (userId) => storage.practice.listRangeStrategies(userId),
    createRangeStrategy: (...args) => storage.practice.createRangeStrategy(...args),
    updateRangeStrategy: (...args) => storage.practice.updateRangeStrategy(...args),
    listDrills(userId, filter, includeTotals) {
      const results = storage.practice.listDrills(userId, filter)
      const totals = includeTotals ? storage.practice.getPracticeTotals(userId) : undefined
      return { results, totals }
    },
    listTags(userId) {
      const drills = storage.practice.listDrills(userId, { type: 'all' })
      return [...new Set(drills.flatMap((drill) => drill.tags))]
    },
  }
}
