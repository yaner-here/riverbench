import { prepareHandHistoryImport } from '../../data/hand-history-importer.ts'
import type { HandHistoryFilter } from '../../data/public/hand-history-types.ts'
import { requireActorUser, StorageKey } from '../../middleware/storage.ts'
import type { AppContext } from '../../router.ts'
import { HAND_EXPORT_CHUNK_SIZE } from '../../routes.ts'
import { json, readJsonBody, parseClampedInt } from '../workbench-api/request.ts'
import { DEFAULT_COLUMNS } from './public/hand-columns.ts'

const HAND_FILTER_STRING_ARRAYS = [
  'streets',
  'potTypes',
  'heroPreflopActions',
  'heroPositions',
  'villainPositions',
  'aggression',
  'gtoResults',
  'statuses',
  'handClasses',
  'sites',
  'formats',
  'tagColors',
] as const

const HAND_FILTER_NUMBER_FIELDS = [
  'effStackMin',
  'effStackMax',
  'evLossMin',
  'evLossMax',
  'evLossPctMin',
  'evLossPctMax',
  'gtoScoreMin',
  'gtoScoreMax',
  'freqDiffMin',
  'freqDiffMax',
  'winLossMin',
  'winLossMax',
  'potMin',
  'potMax',
] as const

const HAND_FILTER_STRING_FIELDS = ['batchId', 'formatGroup', 'relPos', 'nickname', 'search', 'sortBy', 'sortDir'] as const

function parseHandHistoryFilter(raw: Record<string, any>): HandHistoryFilter {
  const out: Record<string, any> = {}
  for (const key of HAND_FILTER_STRING_ARRAYS) {
    if (raw[key] !== undefined) {
      if (!Array.isArray(raw[key]) || !raw[key].every((x: unknown) => typeof x === 'string')) {
        throw new Error(`筛选字段 ${key} 必须为字符串数组。`)
      }
      out[key] = raw[key]
    }
  }
  if (raw.playersCounts !== undefined) {
    if (!Array.isArray(raw.playersCounts) || !raw.playersCounts.every((x: unknown) => typeof x === 'number' && Number.isFinite(x))) {
      throw new Error('筛选字段 playersCounts 必须为数字数组。')
    }
    out.playersCounts = raw.playersCounts
  }
  if (raw.effStackBuckets !== undefined) {
    if (!Array.isArray(raw.effStackBuckets) || !raw.effStackBuckets.every((x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= 1)) {
      throw new Error('筛选字段 effStackBuckets 必须为正整数数组。')
    }
    out.effStackBuckets = raw.effStackBuckets
  }
  for (const key of HAND_FILTER_NUMBER_FIELDS) {
    if (raw[key] !== undefined && raw[key] !== null) {
      if (typeof raw[key] !== 'number' || !Number.isFinite(raw[key])) {
        throw new Error(`筛选字段 ${key} 必须为有效数字。`)
      }
      out[key] = raw[key]
    }
  }
  for (const key of HAND_FILTER_STRING_FIELDS) {
    if (raw[key] !== undefined && raw[key] !== null) {
      if (typeof raw[key] !== 'string') {
        throw new Error(`筛选字段 ${key} 必须为字符串。`)
      }
      out[key] = raw[key]
    }
  }
  for (const key of ['vpipOnly', 'onlySolved'] as const) {
    if (raw[key] !== undefined) {
      if (typeof raw[key] !== 'boolean') {
        throw new Error(`筛选字段 ${key} 必须为布尔值。`)
      }
      out[key] = raw[key]
    }
  }
  if (raw.limit !== undefined) {
    if (typeof raw.limit !== 'number' || !Number.isFinite(raw.limit)) {
      throw new Error('limit 必须为数字。')
    }
    out.limit = parseClampedInt(raw.limit, 100, 1, 5000)
  }
  if (raw.offset !== undefined) {
    if (typeof raw.offset !== 'number' || !Number.isFinite(raw.offset)) {
      throw new Error('offset 必须为数字。')
    }
    out.offset = parseClampedInt(raw.offset, 0, 0)
  }
  return out as HandHistoryFilter
}

export const analysisActions = {
  savedFiltersList(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    const storage = context.get(StorageKey)
    const scope = context.url.searchParams.get('scope') === 'practice' ? 'practice' : 'analyze'
    return json({ results: storage.analysis.listSavedFilters(actor.user.id, scope) })
  },

  async savedFiltersCreate(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    try {
      const storage = context.get(StorageKey)
      const b = await readJsonBody(context.request)
      if (b.scope !== undefined && b.scope !== 'analyze' && b.scope !== 'practice') {
        return json({ error: 'scope 必须为 analyze 或 practice。' }, 400)
      }
      if (b.name !== undefined && typeof b.name !== 'string') {
        return json({ error: 'name 必须为字符串。' }, 400)
      }
      if (b.filterJson !== undefined && typeof b.filterJson !== 'string') {
        return json({ error: 'filterJson 必须为字符串。' }, 400)
      }
      if (b.filter !== undefined && (!b.filter || typeof b.filter !== 'object' || Array.isArray(b.filter))) {
        return json({ error: 'filter 必须为对象。' }, 400)
      }
      const created = storage.analysis.createSavedFilter(
        actor.user.id,
        b.scope === 'practice' ? 'practice' : 'analyze',
        String(b.name || 'Saved Filter'),
        typeof b.filterJson === 'string' ? b.filterJson : JSON.stringify(b.filter ?? {}),
      )
      return json(created, 201)
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : '保存筛选配置失败。' }, 400)
    }
  },

  savedFiltersDelete(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    const storage = context.get(StorageKey)
    const id = context.url.searchParams.get('id') ?? ''
    return storage.analysis.deleteSavedFilter(actor.user.id, id)
      ? json({ ok: true })
      : json({ error: '未找到筛选配置。' }, 404)
  },

  async hhUpload(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    try {
      const storage = context.get(StorageKey)
      const ct = context.headers.get('content-type') ?? ''
      let text = ''
      let filename = 'uploaded-hands.txt'
      let sourceOverride: string | undefined

      if (ct.includes('multipart/form-data')) {
        const fd = await context.request.formData()
        const files = fd.getAll('files').concat(fd.getAll('file')).filter((x): x is File => x instanceof File)
        const rawField = fd.get('text')
        sourceOverride = fd.get('source') ? String(fd.get('source')) : undefined
        if (files.length > 0) {
          if (files.some((f) => f.name.toLowerCase().endsWith('.xml'))) {
            return json({ error: '暂不支持 .xml 格式牌谱文件，请导出为 .txt 文本牌谱后上传。' }, 400)
          }
          filename = files.map((f) => f.name).join(', ').slice(0, 120)
          const parts = await Promise.all(files.map((f) => f.text()))
          text = parts.join('\n\n')
        } else if (typeof rawField === 'string') {
          text = rawField
          if (fd.get('filename')) filename = String(fd.get('filename'))
        }
      } else {
        const b = await readJsonBody(context.request)
        text = String(b.text ?? '')
        if (b.filename) filename = String(b.filename)
        if (b.source) sourceOverride = String(b.source)
      }

      if (!text.trim()) {
        return json({ error: '请提供或拖入有效的手牌历史文本。' }, 400)
      }
      if (/^\s*<\?xml\b|^\s*<session\b/i.test(text)) {
        return json({ error: '暂不支持 XML 格式牌谱，请使用 PokerStars / GGPoker / WPT / RiverBench 文本格式。' }, 400)
      }

      const { candidates, warnings, source } = prepareHandHistoryImport(text, storage.gto, { sourceOverride })
      if (candidates.length === 0) {
        return json({ error: '未能解析出可回放手牌。', warnings }, 400)
      }

      const plan = storage.analysis.planHandImport(actor.user.id, candidates)
      const result = plan.status === 'ready'
        ? storage.analysis.importHands(actor.user.id, source, filename, plan.hands.map((hand) => hand.build()))
        : plan
      if (result.status === 'over_quota') {
        const { quota, handCount } = result
        const remaining = Math.max(0, quota.limitHands - quota.usedHands)
        return json(
          {
            error: `本月分析配额不足：剩余 ${remaining} 手，本次需导入 ${handCount} 手（月度上限 ${quota.limitHands} 手）。`,
            quota,
          },
          403,
        )
      }

      const duplicateCount = result.duplicateCount + (plan.status === 'ready' ? plan.duplicateCount : 0)
      if (duplicateCount > 0) {
        warnings.push(`已跳过 ${duplicateCount} 手已导入的重复手牌。`)
      }
      if (result.status === 'duplicate') {
        return json({ error: `所选 ${duplicateCount} 手牌均已导入分析库，无需重复上传。`, warnings, duplicateCount }, 409)
      }
      const { batch, hands } = result
      return json({ batch, hands, warnings, duplicateCount }, 201)
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : '导入手牌失败。' }, 400)
    }
  },

  hhBatchesList(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    const storage = context.get(StorageKey)
    const q = context.url.searchParams
    return json({
      results: storage.analysis.listBatches(actor.user.id, {
        limit: parseClampedInt(q.get('limit'), 100, 1, 500),
        offset: parseClampedInt(q.get('offset'), 0, 0),
      }),
      quota: storage.analysis.getQuotaUsage(actor.user.id),
    })
  },

  hhBatchesDelete(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    const storage = context.get(StorageKey)
    const id = context.url.searchParams.get('id') ?? ''
    return storage.analysis.deleteBatch(actor.user.id, id)
      ? json({ ok: true })
      : json({ error: '未找到批次。' }, 404)
  },

  hhReportsColumns() {
    return json({ columns: DEFAULT_COLUMNS })
  },

  async hhHandsQuery(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    try {
      const storage = context.get(StorageKey)
      const raw = await readJsonBody(context.request)
      const filter = parseHandHistoryFilter(raw)
      return json(storage.analysis.listHands(actor.user.id, filter))
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : '查询手牌参数无效。' }, 400)
    }
  },

  async hhHandsExport(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    try {
      const body = await readJsonBody(context.request)
      const { analysis } = context.get(StorageKey)
      if (body.ids === undefined) {
        return json({ ids: analysis.listHandExportIds(actor.user.id, parseHandHistoryFilter(body)) })
      }
      if (!Array.isArray(body.ids) || body.ids.length === 0 || body.ids.length > HAND_EXPORT_CHUNK_SIZE ||
          body.ids.some((id: unknown) => typeof id !== 'string' || !id || id.length > 128)) {
        return json({ error: '导出批次的手牌 ID 无效。' }, 400)
      }
      return json({ rows: analysis.listHandsById(actor.user.id, body.ids) })
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : '导出手牌失败。' }, 400)
    }
  },

  hhHandGet(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    const storage = context.get(StorageKey)
    const id = (context.params as { id: string }).id
    const hand = storage.analysis.getHand(actor.user.id, id)
    return hand ? json(hand) : json({ error: '未找到手牌。' }, 404)
  },

  async hhHandsNote(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    try {
      const storage = context.get(StorageKey)
      const b = await readJsonBody(context.request)
      if (typeof b.id !== 'string' || !b.id.trim()) {
        return json({ error: '缺少有效的手牌 id。' }, 400)
      }
      for (const strKey of ['note', 'tag', 'tagColor'] as const) {
        if (b[strKey] !== undefined && typeof b[strKey] !== 'string') {
          return json({ error: `${strKey} 必须为字符串。` }, 400)
        }
      }
      const updated = storage.analysis.updateHandNoteTag(actor.user.id, b.id, {
        note: b.note,
        tag: b.tag,
        tagColor: b.tagColor,
      })
      return updated ? json(updated) : json({ error: '未找到手牌。' }, 404)
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : '更新手牌笔记失败。' }, 400)
    }
  },

  async hhHandsGrade(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    try {
      const storage = context.get(StorageKey)
      const b = await readJsonBody(context.request)
      if (typeof b.id !== 'string' || !b.id.trim()) {
        return json({ error: '缺少有效的手牌 id。' }, 400)
      }
      for (const numKey of ['gtoScore', 'evLossBb', 'evLossPct', 'freqDiffPct'] as const) {
        if (typeof b[numKey] !== 'number' || !Number.isFinite(b[numKey])) {
          return json({ error: `${numKey} 必须为有效数字。` }, 400)
        }
      }
      const validResults = new Set(['best', 'correct', 'inaccuracy', 'mistake', 'blunder', 'unsolved'])
      const validStatuses = new Set(['solved', 'unsupported_depth', 'unsolved', 'no_gto'])
      if (typeof b.gtoResult !== 'string' || !validResults.has(b.gtoResult)) {
        return json({ error: '无效的 gtoResult。' }, 400)
      }
      if (typeof b.status !== 'string' || !validStatuses.has(b.status)) {
        return json({ error: '无效的 status。' }, 400)
      }
      if (b.grading !== undefined && (!b.grading || typeof b.grading !== 'object' || Array.isArray(b.grading))) {
        return json({ error: 'grading 必须为对象。' }, 400)
      }
      const updated = storage.analysis.updateHandGrade(actor.user.id, b.id, {
        gtoScore: Math.max(0, Math.min(100, Number(b.gtoScore.toFixed(1)))),
        evLossBb: Math.max(0, Number(b.evLossBb.toFixed(2))),
        evLossPct: Math.max(0, Math.min(100, Number(b.evLossPct.toFixed(1)))),
        freqDiffPct: Math.max(0, Math.min(100, Number(b.freqDiffPct.toFixed(1)))),
        gtoResult: b.gtoResult as any,
        status: b.status as any,
        grading: b.grading as Record<string, unknown> | undefined,
      })
      return updated ? json(updated) : json({ error: '未找到手牌。' }, 404)
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : '保存浏览器 CFR 评分失败。' }, 400)
    }
  },

  async hhHandsResults(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    try {
      const storage = context.get(StorageKey)
      const raw = await readJsonBody(context.request)
      const filter = parseHandHistoryFilter(raw)
      return json(storage.analysis.getHandsResults(actor.user.id, filter))
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : '查询结果参数无效。' }, 400)
    }
  },

  async hhHandStatistics(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    try {
      const storage = context.get(StorageKey)
      const raw = await readJsonBody(context.request)
      const filter = parseHandHistoryFilter(raw)
      return json(storage.analysis.getHandsStats(actor.user.id, filter))
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : '查询统计参数无效。' }, 400)
    }
  },

  async hhReports(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    try {
      const storage = context.get(StorageKey)
      const body = await readJsonBody(context.request)
      for (const strKey of ['variant', 'format', 'street', 'diff'] as const) {
        if (body[strKey] !== undefined && typeof body[strKey] !== 'string') {
          return json({ error: `${strKey} 必须为字符串。` }, 400)
        }
      }
      if (body.players !== undefined && (typeof body.players !== 'number' || !Number.isFinite(body.players))) {
        return json({ error: 'players 必须为有效数字。' }, 400)
      }
      let filter: HandHistoryFilter | undefined
      if (body.filter !== undefined) {
        if (!body.filter || typeof body.filter !== 'object' || Array.isArray(body.filter)) {
          return json({ error: 'filter 必须为对象。' }, 400)
        }
        filter = parseHandHistoryFilter(body.filter as Record<string, any>)
      }
      return json({
        metrics: storage.analysis.getGtoReports(actor.user.id, {
          variant: body.variant,
          format: body.format,
          players: body.players,
          street: body.street,
          diff: body.diff,
          filter,
        }),
      })
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : '查询 GTO 报告参数无效。' }, 400)
    }
  },

  hhQuota(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    const storage = context.get(StorageKey)
    return json(storage.analysis.getQuotaUsage(actor.user.id))
  },
}
