import { requireActorUser } from '../../middleware/auth.ts'
import type { AppContext } from '../../router.ts'
import type { SolutionsService } from '../../services/solutions.ts'
import { json, readJsonBody, parseClampedInt } from '../http.ts'
import { MAX_WASM_SOLVE_ITERATIONS, parseWasmIterationBudget } from '../../data/public/wasm-solver.ts'
import { parseFullTreeNashConvTarget } from '../../data/public/full-tree.ts'

export function createSolutionActions(service: SolutionsService) {
  return {
    gameModes(context: AppContext) {
      const q = context.url.searchParams
      const rawPlayers = q.get('players') ? Number(q.get('players')) : undefined
      const rawStackBb = q.get('stackBb') ? Number(q.get('stackBb')) : undefined
      const modes = service.listGameModes({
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
      const rawPolicy = q.get('cache_policy')
      const cachePolicy = rawPolicy === 'only' || rawPolicy === 'bypass' ? rawPolicy : 'prefer'
      const fullTreeAlgorithm = q.get('full_tree_algorithm')
      if (fullTreeAlgorithm !== null && cachePolicy === 'bypass') {
        if (fullTreeAlgorithm !== 'vanilla' && fullTreeAlgorithm !== 'cfr_plus' && fullTreeAlgorithm !== 'dcfr') {
          return json({ error: '无效的全树算法。' }, 400)
        }
        const rawIterations = q.get('full_tree_iterations')
        const iterations = parseWasmIterationBudget(rawIterations)
        if (rawIterations !== null && iterations === undefined) {
          return json({ error: `全树迭代上限须为 1–${MAX_WASM_SOLVE_ITERATIONS} 的整数。` }, 400)
        }
        const rawTarget = q.get('full_tree_nash_conv_target')
        const nashConvTarget = rawTarget === 'off' ? null : parseFullTreeNashConvTarget(rawTarget)
        if (rawTarget !== null && nashConvTarget === undefined) {
          return json({ error: '全树 NashConv 目标须为非负的有限数值。' }, 400)
        }
        try {
          return json({ plan: service.planFullTree(query, fullTreeAlgorithm, iterations, nashConvTarget) })
        } catch (error) {
          return json({ error: error instanceof Error ? error.message : '无法构造全树模型。' }, 422)
        }
      }
      return json(service.resolveSpot(query, {
        cachePolicy,
        wantsLivePreflop: q.get('live_preflop') === '1',
        algorithm: q.get('preflop_algorithm') === 'mccfr' ? 'mccfr' : 'sample',
      }))
    },

    boardUsage(context: AppContext) {
      const q = context.url.searchParams
      const items = service.listBoardUsage(
        q.get('gametype') ?? 'Cash6mGeneral_6mNL50R50',
        q.get('depth') ?? '100',
        q.get('preflop_actions') ?? undefined,
      )
      return json({ results: items })
    },

    aggregatedReports(context: AppContext) {
      const q = context.url.searchParams
      const res = service.listAggregatedReports({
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
      return json({ results: service.listSavedSpots(actor.user.id) })
    },

    async savedSpotsCreate(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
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
        const created = service.createSavedSpot(actor.user.id, {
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
      return service.deleteSavedSpot(actor.user.id, (context.params as { id: string }).id)
        ? json({ ok: true })
        : json({ error: '未找到收藏场景。' }, 404)
    },
  }
}
