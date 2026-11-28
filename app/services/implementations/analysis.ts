import { prepareHandHistoryImport } from '../../data/hand-history-importer.ts'
import type { IStorageContext } from '../../data/storage/interfaces.ts'
import type { AnalysisService } from '../analysis.ts'

export function createAnalysisService(storage: Pick<IStorageContext, 'analysis' | 'gto'>): AnalysisService {
  return {
    listSavedFilters: (...args) => storage.analysis.listSavedFilters(...args),
    createSavedFilter: (...args) => storage.analysis.createSavedFilter(...args),
    deleteSavedFilter: (...args) => storage.analysis.deleteSavedFilter(...args),
    deleteBatch: (...args) => storage.analysis.deleteBatch(...args),
    listHands: (...args) => storage.analysis.listHands(...args),
    listHandExportIds: (...args) => storage.analysis.listHandExportIds(...args),
    listHandsById: (...args) => storage.analysis.listHandsById(...args),
    getHand: (...args) => storage.analysis.getHand(...args),
    updateHandNoteTag: (...args) => storage.analysis.updateHandNoteTag(...args),
    updateHandGrade(userId, handId, grade) {
      return storage.analysis.updateHandGrade(userId, handId, {
        ...grade,
        gtoScore: Math.max(0, Math.min(100, Number(grade.gtoScore.toFixed(1)))),
        evLossBb: Math.max(0, Number(grade.evLossBb.toFixed(2))),
        evLossPct: Math.max(0, Math.min(100, Number(grade.evLossPct.toFixed(1)))),
        freqDiffPct: Math.max(0, Math.min(100, Number(grade.freqDiffPct.toFixed(1)))),
      })
    },
    getHandsResults: (...args) => storage.analysis.getHandsResults(...args),
    getHandsStats: (...args) => storage.analysis.getHandsStats(...args),
    getGtoReports: (...args) => storage.analysis.getGtoReports(...args),
    getQuotaUsage: (userId) => storage.analysis.getQuotaUsage(userId),
    listBatchesWithQuota(userId, page) {
      return {
        results: storage.analysis.listBatches(userId, page),
        quota: storage.analysis.getQuotaUsage(userId),
      }
    },
    importHands(userId, { text, filename, sourceOverride }) {
      const { candidates, warnings, source } = prepareHandHistoryImport(text, storage.gto, { sourceOverride })
      if (candidates.length === 0) return { status: 'unparseable', warnings }

      const plan = storage.analysis.planHandImport(userId, candidates)
      const result = plan.status === 'ready'
        ? storage.analysis.importHands(userId, source, filename, plan.hands.map((hand) => hand.build()))
        : plan
      if (result.status === 'over_quota') return result

      const duplicateCount = result.duplicateCount + (plan.status === 'ready' ? plan.duplicateCount : 0)
      if (duplicateCount > 0) warnings.push(`已跳过 ${duplicateCount} 手已导入的重复手牌。`)
      return { ...result, duplicateCount, warnings }
    },
  }
}
