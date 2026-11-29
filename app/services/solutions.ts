import type { FullTreeAlgorithm, FullTreeDeck, FullTreePlan } from '../data/public/full-tree.ts'
import type { GtoSpotPayload, GtoSpotQuery } from '../data/public/gto-library-types.ts'
import type { LivePreflopAlgorithm, LivePreflopPlan } from '../data/public/live-preflop.ts'
import type { IGtoLibraryRepository, IUserSettingsRepository } from '../data/storage/interfaces.ts'

export interface SpotLookupOptions {
  cachePolicy: 'prefer' | 'bypass' | 'only'
  wantsLivePreflop: boolean
  algorithm: LivePreflopAlgorithm
}

interface SpotLookupResult {
  found: boolean
  precomputed: boolean
  fallbackToClientSolver: boolean
  livePreflop?: LivePreflopPlan
  query: GtoSpotQuery
  spot: GtoSpotPayload | null
}

export interface SolutionsService extends
  Pick<IGtoLibraryRepository, 'listGameModes' | 'listBoardUsage' | 'listAggregatedReports'>,
  Pick<IUserSettingsRepository, 'listSavedSpots' | 'createSavedSpot' | 'deleteSavedSpot'> {
  resolveSpot(query: GtoSpotQuery, options: SpotLookupOptions): SpotLookupResult
  planFullTree(query: GtoSpotQuery, algorithm: FullTreeAlgorithm, deck: FullTreeDeck, iterations?: number): FullTreePlan
}
