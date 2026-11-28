import type { IGtoLibraryRepository } from '../../app/data/storage/interfaces.ts'

export const emptyGto: IGtoLibraryRepository = {
  listGameModes: () => [],
  getSpotSolution: () => null,
  listBoardUsage: () => [],
  listAggregatedReports: () => ({ rows: [], total: 0 }),
  hasData: () => false,
}
