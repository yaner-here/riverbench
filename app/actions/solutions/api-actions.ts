import { AuthKey, requireActorUser } from '../../middleware/auth.ts'
import type { AppContext } from '../../router.ts'
import { StudySeatRangeError, type SolutionsService } from '../../services/solutions.ts'
import { json, readJsonBody, parseClampedInt } from '../http.ts'
import type { StudySeatRanges } from '../../data/public/full-tree.ts'
import type { GtoSpotQuery } from '../../data/public/gto-library-types.ts'
import { MAX_WASM_SOLVE_ITERATIONS, parseNashConvTarget, parseWasmIterationBudget } from '../../data/public/wasm-solver.ts'

// Fits an explicitly weighted list of every Hold'em combination at every seat.
const MAX_RANGE_REQUEST_BYTES = 512 * 1024

function readSpotQuery(q: URLSearchParams): GtoSpotQuery {
  return {
    ...(q.has('model_id') ? { modelId: q.get('model_id')! } : {}),
    gametype: q.get('gametype') ?? 'Cash6mGeneral_6mNL50R50',
    depth: q.get('depth') ?? '100',
    preflopActions: q.get('preflop_actions') ?? '',
    flopActions: q.get('flop_actions') ?? '',
    turnActions: q.get('turn_actions') ?? '',
    riverActions: q.get('river_actions') ?? '',
    board: q.get('board') ?? '',
    historySpot: parseClampedInt(q.get('history_spot'), 0, 0),
  }
}

function fullTreePlanResponse(service: SolutionsService, q: URLSearchParams, seatRanges?: StudySeatRanges, english = false) {
  const requested = q.get('full_tree_algorithm')
  const algorithm = requested === 'cfr' ? 'vanilla' : requested
  if (algorithm !== 'vanilla' && algorithm !== 'cfr_plus' && algorithm !== 'dcfr') {
    return json({ error: english ? 'Invalid full-tree algorithm.' : '无效的全树算法。' }, 400)
  }
  const sampling = q.get('full_tree_sampling')
  if (sampling !== null && sampling !== 'off' && sampling !== 'on')
    return json({ error: english ? 'Invalid sampling option.' : '无效的采样选项。' }, 400)
  const rawIterations = q.get('full_tree_iterations')
  const iterations = parseWasmIterationBudget(rawIterations)
  if (rawIterations !== null && iterations === undefined) {
    return json({ error: english ? `The iteration limit must be an integer from 1 to ${MAX_WASM_SOLVE_ITERATIONS}.`
      : `全树迭代上限须为 1–${MAX_WASM_SOLVE_ITERATIONS} 的整数。` }, 400)
  }
  const rawTarget = q.get('full_tree_nash_conv_target')
  const nashConvTarget = rawTarget === 'off' ? null : parseNashConvTarget(rawTarget)
  if (rawTarget !== null && nashConvTarget === undefined) {
    return json({ error: english ? 'The NashConv target must be finite and nonnegative.' : '全树 NashConv 目标须为非负的有限数值。' }, 400)
  }
  const rawSeatTarget = q.get('full_tree_max_seat_gain_target')
  const seatTarget = parseNashConvTarget(rawSeatTarget)
  if (rawSeatTarget !== null && seatTarget === undefined)
    return json({ error: english ? 'Invalid single-seat gain target.' : '单座收益阈值须为非负的有限数值。' }, 400)
  try {
    const rangeSource = q.get('range_source') === 'parent-action' ? 'parent-action' : 'independent'
    return json({ plan: service.planFullTree(readSpotQuery(q), algorithm, iterations, nashConvTarget, seatRanges, seatTarget, rangeSource, sampling !== 'off') })
  } catch (error) {
    const message = english && error instanceof StudySeatRangeError ? error.en : error instanceof Error ? error.message
      : english ? 'Unable to prepare the full-tree model.' : '无法构造全树模型。'
    return json({ error: message }, 422)
  }
}

async function readSeatRanges(request: Request, english: boolean): Promise<StudySeatRanges | Response> {
  const invalid = () => json({ error: english ? 'seatRanges must be a JSON object mapping seats to range strings.'
    : 'seatRanges 必须是座位到范围文本的 JSON 对象。' }, 400)
  const reader = request.body?.getReader()
  if (!reader) return invalid()
  let size = 0
  let body = ''
  const decoder = new TextDecoder('utf-8', { fatal: true })
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_RANGE_REQUEST_BYTES) {
        void reader.cancel().catch(() => {})
        return json({ error: english ? 'Range requests cannot exceed 512 KiB.' : '范围请求不能超过 512 KiB。' }, 413)
      }
      body += decoder.decode(value, { stream: true })
    }
    const ranges: unknown = JSON.parse(body + decoder.decode())?.seatRanges
    if (!ranges || typeof ranges !== 'object' || Array.isArray(ranges) ||
        Object.values(ranges).some((range) => typeof range !== 'string')) return invalid()
    return ranges as StudySeatRanges
  } catch {
    return invalid()
  } finally {
    reader.releaseLock()
  }
}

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
      const rawPolicy = q.get('cache_policy')
      const cachePolicy = rawPolicy === 'only' || rawPolicy === 'bypass' ? rawPolicy : 'prefer'
      if (q.has('full_tree_algorithm') && cachePolicy === 'bypass') {
        return fullTreePlanResponse(service, q)
      }
      return json(service.resolveSpot(readSpotQuery(q), {
        cachePolicy,
        ...(q.has('actor_pos') ? { actorPos: q.get('actor_pos')! } : {}),
        ...(q.has('villain_pos') ? { villainPos: q.get('villain_pos')! } : {}),
        wantsLivePreflop: q.get('live_preflop') === '1',
        algorithm: q.get('preflop_algorithm') === 'mccfr' ? 'mccfr' : 'sample',
      }))
    },

    async fullTreePlan(context: AppContext) {
      const english = context.get(AuthKey).locale === 'en'
      const seatRanges = await readSeatRanges(context.request, english)
      if (seatRanges instanceof Response) return seatRanges
      return fullTreePlanResponse(service, context.url.searchParams, seatRanges, english)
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
