import type { AnalysisBatchRecord } from '../data/public/hand-history-types.ts'
import type { HandHistoryImport, IHandAnalysisRepository } from '../data/storage/interfaces.ts'

type Quota = ReturnType<IHandAnalysisRepository['getQuotaUsage']>
type BatchPage = Parameters<IHandAnalysisRepository['listBatches']>[1]

type ImportAnalysisResult =
  | { status: 'unparseable'; warnings: string[] }
  | Extract<HandHistoryImport, { status: 'over_quota' }>
  | (Exclude<HandHistoryImport, { status: 'over_quota' }> & { warnings: string[] })

export interface AnalysisService extends Pick<IHandAnalysisRepository,
  'listSavedFilters' | 'createSavedFilter' | 'deleteSavedFilter' | 'deleteBatch' |
  'listHands' | 'listHandExportIds' | 'listHandsById' | 'getHand' | 'updateHandNoteTag' |
  'updateHandGrade' | 'getHandsResults' | 'getHandsStats' | 'getGtoReports' | 'getQuotaUsage'> {
  importHands(userId: string, input: { text: string; filename: string; sourceOverride?: string }): ImportAnalysisResult
  listBatchesWithQuota(userId: string, page: BatchPage): { results: AnalysisBatchRecord[]; quota: Quota }
}
