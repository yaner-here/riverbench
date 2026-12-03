import type { GtoSpotQuery } from '../../data/public/gto-library-types.ts'
import { analyzePreflopActions, inferPlayersCountFromGametype } from '../../data/public/hand-progression.ts'
import { NL25_LIMP_LABEL, NL25_LIMP_PROFILE, NL25_SB_COMPLETE_MODE } from '../../data/public/nl25-game-modes.ts'
import { matchesSampledPreflopSpot } from '../../data/public/preflop-spot.ts'
import type { IStorageContext } from '../../data/storage/interfaces.ts'
import type { SolutionsService } from '../solutions.ts'
import { prepareFullTreePlan } from './full-tree-plan.ts'
import { prepareLivePreflop } from './live-preflop.ts'

export function createSolutionsService(storage: Pick<IStorageContext, 'gto' | 'settings'>): SolutionsService {
  return {
    listGameModes(filter) {
      const modes = storage.gto.listGameModes(filter).map((mode) =>
        mode.id === NL25_LIMP_PROFILE ? { ...mode, name: NL25_LIMP_LABEL } : mode)
      const sbComplete = NL25_SB_COMPLETE_MODE
      if (!modes.some((mode) => mode.id === sbComplete.id) &&
        Object.entries(filter ?? {}).every(([key, value]) => value === undefined || sbComplete[key as keyof typeof sbComplete] === value)) {
        modes.push(sbComplete)
      }
      return modes
    },
    listBoardUsage: (...args) => storage.gto.listBoardUsage(...args),
    listAggregatedReports: (query) => storage.gto.listAggregatedReports(query),
    listSavedSpots: (userId) => storage.settings.listSavedSpots(userId),
    createSavedSpot: (userId, input) => storage.settings.createSavedSpot(userId, input),
    deleteSavedSpot: (userId, id) => storage.settings.deleteSavedSpot(userId, id),
    planFullTree: prepareFullTreePlan,
    resolveSpot(query, { cachePolicy, wantsLivePreflop, algorithm, actorPos, villainPos }) {
      const { gametype, depth, preflopActions, flopActions, turnActions, riverActions, board } = query
      const lookup = cachePolicy === 'bypass' ? () => null : (key: GtoSpotQuery) => storage.gto.getSpotSolution(key)
      let spot = lookup(query)
      if ((actorPos && actorPos !== spot?.actorPos) || (villainPos && villainPos !== spot?.villainPos)) spot = null
      const preflop = !board && !flopActions && !turnActions && !riverActions &&
        (wantsLivePreflop || !/^PLO/i.test(gametype) || spot?.solverSource === 'sampled_mccfr')
        ? analyzePreflopActions(preflopActions, inferPlayersCountFromGametype(gametype), Number(depth), gametype)
        : undefined
      if (spot?.solverSource === 'sampled_mccfr' && (!preflop || !matchesSampledPreflopSpot(spot, query, preflop))) {
        spot = null
      }
      const sampledPreflopOnly = wantsLivePreflop && Boolean(preflop)
      if (sampledPreflopOnly && (algorithm !== 'sample' || spot?.solverSource !== 'sampled_mccfr')) spot = null
      const livePreflop = cachePolicy !== 'only' && sampledPreflopOnly && preflop && !spot
        ? prepareLivePreflop(query, preflop, lookup, algorithm)
        : undefined

      return {
        found: !!spot,
        precomputed: !!spot,
        fallbackToClientSolver: cachePolicy !== 'only' && (sampledPreflopOnly ? Boolean(livePreflop)
          : !spot && (!preflop || (!preflop.closed && preflop.activePositions.length === 2))),
        livePreflop,
        query,
        spot,
      }
    },
  }
}
