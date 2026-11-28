import type { GtoSpotQuery } from '../../data/public/gto-library-types.ts'
import { requireActorUser, StorageKey } from '../../middleware/storage.ts'
import type { AppContext } from '../../router.ts'
import { analyzePreflopActions, inferPlayersCountFromGametype } from '../../data/public/hand-progression.ts'
import { matchesSampledPreflopSpot } from '../../data/public/preflop-spot.ts'
import { json, readJsonBody, parseClampedInt } from '../workbench-api/request.ts'
import { prepareFullTreePlan } from './full-tree-plan.ts'
import { prepareLivePreflop } from './live-preflop.ts'

export const solutionActions = {
  gameModes(context: AppContext) {
    const storage = context.get(StorageKey)
    const q = context.url.searchParams
    const rawPlayers = q.get('players') ? Number(q.get('players')) : undefined
    const rawStackBb = q.get('stackBb') ? Number(q.get('stackBb')) : undefined
    const modes = storage.gto.listGameModes({
      variant: (q.get('variant') as any) || undefined,
      format: (q.get('format') as any) || undefined,
      gameType: q.get('gameType') || undefined,
      players: rawPlayers !== undefined && Number.isFinite(rawPlayers) ? rawPlayers : undefined,
      stackBb: rawStackBb !== undefined && Number.isFinite(rawStackBb) ? rawStackBb : undefined,
      treeStyle: q.get('treeStyle') || undefined,
    })
    return json({ results: modes })
  },

  spotSolution(context: AppContext) {
    const storage = context.get(StorageKey)
    const q = context.url.searchParams
    const gametype = q.get('gametype') ?? 'Cash6mGeneral_6mNL50R50'
    const depth = q.get('depth') ?? '100'
    const preflopActions = q.get('preflop_actions') ?? ''
    const flopActions = q.get('flop_actions') ?? ''
    const turnActions = q.get('turn_actions') ?? ''
    const riverActions = q.get('river_actions') ?? ''
    const board = q.get('board') ?? ''
    const historySpot = parseClampedInt(q.get('history_spot'), 0, 0)

    const query = { gametype, depth, preflopActions, flopActions, turnActions, riverActions, board, historySpot }
    const cachePolicy = q.get('cache_policy')
    const fullTreeAlgorithm = q.get('full_tree_algorithm')
    if (fullTreeAlgorithm !== null && cachePolicy === 'bypass') {
      if (fullTreeAlgorithm !== 'vanilla' && fullTreeAlgorithm !== 'cfr_plus' && fullTreeAlgorithm !== 'dcfr') {
        return json({ error: '无效的全树算法。' }, 400)
      }
      try {
        const deckMode = q.get('full_tree_deck') === 'complete' ? 'complete' : 'bounded'
        return json({ plan: prepareFullTreePlan(query, fullTreeAlgorithm, deckMode) })
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : '无法构造全树模型。' }, 422)
      }
    }
    const lookup = cachePolicy === 'bypass' ? () => null : (key: GtoSpotQuery) => storage.gto.getSpotSolution(key)
    let spot = lookup(query)
    const wantsLivePreflop = q.get('live_preflop') === '1'
    const preflop = !board && !flopActions && !turnActions && !riverActions &&
      (wantsLivePreflop || !/^PLO/i.test(gametype) || spot?.solverSource === 'sampled_mccfr')
      ? analyzePreflopActions(preflopActions, inferPlayersCountFromGametype(gametype), Number(depth), gametype)
      : undefined
    if (spot?.solverSource === 'sampled_mccfr' && (!preflop || !matchesSampledPreflopSpot(spot, query, preflop))) {
      spot = null
    }
    const sampledPreflopOnly = wantsLivePreflop && Boolean(preflop)
    const algorithm = q.get('preflop_algorithm') === 'mccfr' ? 'mccfr' : 'sample'
    if (sampledPreflopOnly && (algorithm !== 'sample' || spot?.solverSource !== 'sampled_mccfr')) spot = null
    const livePreflop = cachePolicy !== 'only' && sampledPreflopOnly && preflop && !spot
      ? prepareLivePreflop(query, preflop, lookup, algorithm)
      : undefined

    return json({
      found: !!spot,
      precomputed: !!spot,
      fallbackToClientSolver: cachePolicy !== 'only' && (sampledPreflopOnly ? Boolean(livePreflop)
        : !spot && (!preflop || (!preflop.closed && preflop.activePositions.length === 2))),
      livePreflop,
      query,
      spot,
    })
  },

  boardUsage(context: AppContext) {
    const storage = context.get(StorageKey)
    const q = context.url.searchParams
    const items = storage.gto.listBoardUsage(
      q.get('gametype') ?? 'Cash6mGeneral_6mNL50R50',
      q.get('depth') ?? '100',
      q.get('preflop_actions') ?? undefined,
    )
    return json({ results: items })
  },

  aggregatedReports(context: AppContext) {
    const storage = context.get(StorageKey)
    const q = context.url.searchParams
    const res = storage.gto.listAggregatedReports({
      gametype: q.get('gametype') ?? 'Cash6mGeneral_6mNL50R50',
      depth: q.get('depth') ?? '100',
      preflopActions: q.get('preflop_actions') ?? undefined,
      suitClass: (q.get('suitClass') as any) ?? 'all',
      pairClass: (q.get('pairClass') as any) ?? 'all',
      connClass: (q.get('connClass') as any) ?? 'all',
      subset: (q.get('subset') as any) ?? 'all',
      highCard: q.get('highCard') ?? 'all',
      sortBy: (q.get('sortBy') as any) ?? 'flop',
      sortDir: (q.get('sortDir') as any) ?? 'desc',
      limit: parseClampedInt(q.get('limit'), 85, 1, 500),
      offset: parseClampedInt(q.get('offset'), 0, 0),
    })
    return json(res)
  },

  savedSpotsList(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    const storage = context.get(StorageKey)
    return json({ results: storage.settings.listSavedSpots(actor.user.id) })
  },

  async savedSpotsCreate(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    try {
      const storage = context.get(StorageKey)
      const b = await readJsonBody(context.request)
      for (const strKey of ['name', 'gametype', 'depth', 'urlQuery', 'configJson'] as const) {
        if (b[strKey] !== undefined && typeof b[strKey] !== 'string') {
          return json({ error: `${strKey} 必须为字符串。` }, 400)
        }
      }
      if (b.config !== undefined && (!b.config || typeof b.config !== 'object' || Array.isArray(b.config))) {
        return json({ error: 'config 必须为对象。' }, 400)
      }
      if (b.starred !== undefined && typeof b.starred !== 'boolean') {
        return json({ error: 'starred 必须为布尔值。' }, 400)
      }
      const created = storage.settings.createSavedSpot(actor.user.id, {
        name: String(b.name || 'Saved Spot'),
        gametype: String(b.gametype || 'Cash6mGeneral_6mNL50R50'),
        depth: String(b.depth || '100'),
        urlQuery: String(b.urlQuery || ''),
        configJson: typeof b.configJson === 'string' ? b.configJson : JSON.stringify(b.config ?? {}),
        starred: Boolean(b.starred),
      })
      return json(created, 201)
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : '保存场景失败。' }, 400)
    }
  },

  savedSpotsDelete(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    const storage = context.get(StorageKey)
    return storage.settings.deleteSavedSpot(actor.user.id, (context.params as { id: string }).id)
      ? json({ ok: true })
      : json({ error: '未找到收藏场景。' }, 404)
  },
}
