import { isCompleteFrequencyMix } from '../../data/public/practice-records.ts'
import type {
  PracticeAction, PracticeDecisionInput, PracticeGrade, PracticeHandResult, PracticeHandStatus, PracticeHandWrite,
} from '../../data/public/practice-records.ts'
import { parseRangeStrategyGrid, type RangeStrategyInput } from '../../data/public/range-strategies.ts'
import { requireActorUser } from '../../middleware/auth.ts'
import type { AppContext } from '../../router.ts'
import type { PracticeService } from '../../services/practice.ts'
import { json, readJsonBody, parseClampedInt } from '../http.ts'

const VALID_PRACTICE_GRADES = new Set<PracticeGrade>(['best', 'correct', 'inaccuracy', 'mistake', 'blunder'])
const VALID_STREETS = new Set<PracticeAction['street']>(['preflop', 'flop', 'turn', 'river'])
const VALID_HAND_STATES = new Set<PracticeHandStatus>(['in_progress', 'completed', 'partial'])
const RANGE_STRATEGY_TEXT_FIELDS = ['name', 'gametype', 'depth', 'spotId'] as const

function readRangeStrategyFields(body: Record<string, unknown>): Partial<RangeStrategyInput> {
  const fields: Partial<RangeStrategyInput> = {}
  for (const key of RANGE_STRATEGY_TEXT_FIELDS) {
    const value = body[key]
    if (value === undefined) continue
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 120) {
      throw new Error(`${key} 必须为 1–120 个字符的字符串。`)
    }
    fields[key] = value.trim()
  }
  if (body.grid !== undefined) fields.grid = parseRangeStrategyGrid(body.grid)
  return fields
}

function practiceWriteKey(raw: Record<string, unknown>): string | undefined {
  const value = raw.writeKey === undefined ? raw.id : raw.writeKey
  if (value === undefined) return
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error('练习记录写入键必须为 UUID v4。')
  }
  return value.toLowerCase()
}

function presentWriteKey(raw: Record<string, unknown>, field: string): string {
  const key = practiceWriteKey(raw)
  if (!key) throw new Error(`必须提供 ${field}。`)
  return key
}

function object(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${field} 必须为对象。`)
  }
  return value as Record<string, unknown>
}

function textValue(value: unknown, field: string, empty = false): string {
  if (typeof value !== 'string' || (!empty && !value.trim())) {
    throw new Error(`${field} 必须为有效字符串。`)
  }
  return value.trim()
}

function boundedNumber(value: unknown, field: string, min = 0, max = Infinity): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${field} 数值无效。`)
  }
  return value
}

function sequenceNumber(value: unknown, field: string): number {
  const number = boundedNumber(value, field)
  if (!Number.isSafeInteger(number)) throw new Error(`${field} 必须为整数。`)
  return number
}

function cardSequence(value: unknown, field: string, allowedCounts: number[]): string {
  const codes = textValue(value, field, true).replace(/\s+/g, '')
  if (!/^(?:[2-9tjqka][shdc])*$/i.test(codes) || !allowedCounts.includes(codes.length / 2)) {
    throw new Error(`无效的 ${field}。`)
  }
  const cards = (codes.match(/../g) ?? []).map((card) => card[0]!.toUpperCase() + card[1]!.toLowerCase())
  if (new Set(cards).size !== cards.length) throw new Error(`${field} 包含重复的牌。`)
  return cards.join('')
}

function parsePracticeAction(value: unknown): PracticeAction {
  const action = object(value, 'action')
  const street = action.street as PracticeAction['street']
  if (!VALID_STREETS.has(street) || typeof action.isHero !== 'boolean') {
    throw new Error('无效的行动街道或玩家。')
  }
  const optionalAmounts: Pick<PracticeAction, 'addedBb' | 'potAfterBb' | 'raiseToBb'> = {}
  for (const key of ['addedBb', 'potAfterBb', 'raiseToBb'] as const) {
    if (action[key] !== undefined) optionalAmounts[key] = boundedNumber(action[key], key)
  }
  return {
    street, actor: textValue(action.actor, 'actor'), label: textValue(action.label, 'label', true),
    code: textValue(action.code, 'code'), potBb: boundedNumber(action.potBb, 'potBb'),
    isHero: action.isHero, ...optionalAmounts,
  }
}

function parsePracticeAnswer(value: unknown): NonNullable<PracticeDecisionInput['answer']> {
  const raw = object(value, 'answer')
  const answer: NonNullable<PracticeDecisionInput['answer']> = {}
  for (const key of ['frequencies', 'actionFrequencies', 'actionEvs'] as const) {
    if (raw[key] === undefined) continue
    const [min, max] = key === 'actionEvs' ? [-Infinity, Infinity] : [0, 100]
    answer[key] = Object.fromEntries(Object.entries(object(raw[key], key))
      .map(([code, amount]) => [code, boundedNumber(amount, key, min, max)]))
  }
  if (answer.frequencies && !isCompleteFrequencyMix(answer.frequencies,
    answer.actionFrequencies ? Object.keys(answer.actionFrequencies) : undefined)) {
    throw new Error('各合法动作的频率之和必须为 100%。')
  }
  if (raw.rngRoll !== undefined) answer.rngRoll = raw.rngRoll === null ? null : boundedNumber(raw.rngRoll, 'rngRoll', 0, 100)
  if (raw.rngTargetCode !== undefined) {
    answer.rngTargetCode = raw.rngTargetCode === null ? null : textValue(raw.rngTargetCode, 'rngTargetCode')
  }
  if (raw.source !== undefined) answer.source = textValue(raw.source, 'source')
  if (raw.strategyGranularity !== undefined) {
    answer.strategyGranularity = textValue(raw.strategyGranularity, 'strategyGranularity')
  }
  return answer
}

function parsePracticeDecision(value: unknown, actions: PracticeAction[], board: string): PracticeDecisionInput {
  const raw = object(value, 'decision')
  const actionIndex = sequenceNumber(raw.actionIndex, 'actionIndex')
  if (!actions[actionIndex]?.isHero) throw new Error('决策必须关联到自己的行动。')
  const grade = raw.grade as PracticeGrade
  if (!VALID_PRACTICE_GRADES.has(grade)) throw new Error('无效的评分 grade。')
  const decisionBoard = cardSequence(raw.board, 'decision.board', [0, 3, 4, 5])
  if (!board.startsWith(decisionBoard)) throw new Error('决策牌面与手牌不一致。')
  const spotUrl = textValue(raw.spotUrl, 'spotUrl')
  if (!/^\/study\/(?!\/)[^\\]*$/.test(spotUrl)) throw new Error('无效的学习页链接。')
  return {
    writeKey: presentWriteKey(raw, 'decision.writeKey'), actionIndex, board: decisionBoard, grade, spotUrl,
    gtoScore: boundedNumber(raw.gtoScore, 'gtoScore', 0, 100),
    evLossBb: boundedNumber(raw.evLossBb, 'evLossBb'),
    evLossPotPct: boundedNumber(raw.evLossPotPct, 'evLossPotPct'),
    freqDiffPct: boundedNumber(raw.freqDiffPct, 'freqDiffPct'),
    ...(raw.answer === undefined ? {} : { answer: parsePracticeAnswer(raw.answer) }),
  }
}

function parsePracticeResult(value: unknown): PracticeHandResult {
  const raw = object(value, 'result')
  if (raw.kind !== 'fold' && raw.kind !== 'showdown' && raw.kind !== 'exercise') throw new Error('无效的手牌结算类型。')
  const winner = raw.winner
  if (winner !== undefined && winner !== 'hero' && winner !== 'villain' && winner !== 'split') {
    throw new Error('无效的手牌结算赢家。')
  }
  return {
    kind: raw.kind,
    potBb: boundedNumber(raw.potBb, 'result.potBb'),
    ...(winner === undefined ? {} : { winner }),
  }
}

function parsePracticeHandWrite(raw: Record<string, unknown>): PracticeHandWrite {
  const status = raw.status as PracticeHandStatus
  if (!VALID_HAND_STATES.has(status) || !Array.isArray(raw.actions)) throw new Error('无效的手牌状态或行动记录。')
  const holeCards = cardSequence(raw.holeCards, 'holeCards', [2, 4, 5])
  const board = cardSequence(raw.board, 'board', [0, 3, 4, 5])
  const cards = (holeCards + board).match(/../g) ?? []
  if (new Set(cards).size !== cards.length) throw new Error('底牌与公共牌重复。')
  if (status !== 'completed' && raw.result !== undefined) throw new Error('手牌完成后才能保存结算。')
  const actions = raw.actions.map(parsePracticeAction)
  return {
    writeKey: presentWriteKey(raw, 'writeKey'), sessionId: textValue(raw.sessionId, 'sessionId'),
    format: textValue(raw.format, 'format'), potType: textValue(raw.potType, 'potType'),
    heroPos: textValue(raw.heroPos, 'heroPos'), holeCards, board, status, actions,
    revision: sequenceNumber(raw.revision, 'revision'),
    ...(raw.result === undefined ? {} : { result: parsePracticeResult(raw.result) }),
    ...(raw.decision === undefined ? {} : { decision: parsePracticeDecision(raw.decision, actions, board) }),
  }
}

export function createPracticeActions(service: PracticeService) {
  return {
    practiceDrillsList(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const q = context.url.searchParams
      return json(service.listDrills(actor.user.id, {
        id: q.get('id') ?? undefined,
        type: (q.get('type') as any) ?? 'all',
        format: q.get('format') ?? 'any',
        starredOnly: q.get('starred') === 'true',
        tag: q.get('tag') ?? undefined,
      }, q.get('with_totals') === 'true'))
    },

    async practiceDrillsCreate(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const body = await readJsonBody(context.request)
        if (
          body.tags !== undefined &&
          (!Array.isArray(body.tags) || !body.tags.every((t: unknown) => typeof t === 'string'))
        ) {
          return json({ error: 'tags 必须为字符串数组。' }, 400)
        }
        const created = service.createDrill(actor.user.id, {
          name: String(body.name || '未命名练习预设'),
          format: (body.format as any) ?? 'Cash',
          tags: Array.isArray(body.tags) ? body.tags : [],
          starred: Boolean(body.starred),
          sortOrder: Number(body.sortOrder ?? 0),
          configJson: typeof body.configJson === 'string' ? body.configJson : JSON.stringify(body.config ?? {}),
        })
        return json(created, 201)
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '创建预设失败。' }, 400)
      }
    },

    async practiceDrillsUpdate(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const body = await readJsonBody(context.request)
        if (body.name !== undefined && typeof body.name !== 'string') {
          return json({ error: 'name 必须为字符串。' }, 400)
        }
        if (body.format !== undefined && typeof body.format !== 'string') {
          return json({ error: 'format 必须为字符串。' }, 400)
        }
        if (
          body.tags !== undefined &&
          (!Array.isArray(body.tags) || !body.tags.every((t: unknown) => typeof t === 'string'))
        ) {
          return json({ error: 'tags 必须为字符串数组。' }, 400)
        }
        if (body.starred !== undefined && typeof body.starred !== 'boolean') {
          return json({ error: 'starred 必须为布尔值。' }, 400)
        }
        if (body.sortOrder !== undefined && (typeof body.sortOrder !== 'number' || !Number.isFinite(body.sortOrder))) {
          return json({ error: 'sortOrder 必须为数字。' }, 400)
        }
        if (
          body.config !== undefined &&
          (!body.config || typeof body.config !== 'object' || Array.isArray(body.config))
        ) {
          return json({ error: 'config 必须为对象。' }, 400)
        }
        const id = (context.params as { id: string }).id
        const updated = service.updateDrill(actor.user.id, id, {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.format !== undefined ? { format: body.format as any } : {}),
          ...(body.tags !== undefined ? { tags: body.tags } : {}),
          ...(body.starred !== undefined ? { starred: body.starred } : {}),
          ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
          ...(body.config !== undefined ? { configJson: JSON.stringify(body.config) } : {}),
        })
        return updated ? json(updated) : json({ error: '未找到预设。' }, 404)
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '更新预设失败。' }, 400)
      }
    },

    practiceDrillsDelete(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const ok = service.deleteDrill(actor.user.id, (context.params as { id: string }).id)
      return ok ? json({ ok: true }) : json({ error: '未找到或无权删除。' }, 404)
    },

    practiceSessionsList(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const q = context.url.searchParams
      const rows = service.listSessions(actor.user.id, {
        format: q.get('format') ?? 'any',
        starredOnly: q.get('starred') === 'true',
        limit: parseClampedInt(q.get('limit'), 100, 1, 500),
      })
      return json({ results: rows })
    },

    practiceSessionsGet(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const session = service.getPracticeSession(actor.user.id, (context.params as { id: string }).id)
      return session ? json(session) : json({ error: '未找到对局集。' }, 404)
    },

    async practiceSessionsCreate(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const b = await readJsonBody(context.request)
        const created = service.createSessionRecord(actor.user.id, {
          drillId: b.drillId == null ? null : textValue(b.drillId, 'drillId', true) || null,
          name: String(b.name || 'Practice Session'),
          format: String(b.format || 'Cash'),
          handsCount: Number(b.handsCount ?? 0),
          movesCount: Number(b.movesCount ?? 0),
          mistakesCount: Number(b.mistakesCount ?? 0),
          gtoScoreAvg: Number(b.gtoScoreAvg ?? 0),
          evLossTotal: Number(b.evLossTotal ?? 0),
          evLossAvg: Number(b.evLossAvg ?? 0),
          freqDiffAvg: Number(b.freqDiffAvg ?? 0),
          starred: Boolean(b.starred),
          gradingCounts: b.gradingCounts ?? { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
        }, practiceWriteKey(b))
        return json(created, 201)
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '创建 Session 失败。' }, 400)
      }
    },

    async practiceSessionsPatch(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const b = await readJsonBody(context.request)
        if (typeof b.id !== 'string' || !b.id.trim()) {
          return json({ error: '缺少有效的 session id。' }, 400)
        }
        if (b.starred !== undefined && typeof b.starred !== 'boolean') {
          return json({ error: 'starred 必须为布尔值。' }, 400)
        }
        if (b.name !== undefined && typeof b.name !== 'string') {
          return json({ error: 'name 必须为字符串。' }, 400)
        }
        const updated = service.updateSession(actor.user.id, b.id, {
          ...(b.starred !== undefined ? { starred: b.starred } : {}),
          ...(b.name !== undefined ? { name: b.name } : {}),
        })
        return updated ? json({ ok: true, session: updated }) : json({ error: '未找到 Session。' }, 404)
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '更新 Session 失败。' }, 400)
      }
    },

    practiceTags(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      return json({ tags: service.listTags(actor.user.id) })
    },

    practiceHandsList(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const q = context.url.searchParams
      const res = service.listPracticeHands(actor.user.id, {
        sessionId: q.get('sessionId') ?? undefined,
        format: q.get('format') ?? 'any',
        potType: q.get('ffph_shortcut_type') ?? q.get('potType') ?? 'any',
        heroPos: q.get('heroPos') ?? 'any',
        grade: q.get('grade') ?? 'any',
        starredOnly: q.get('starred') === 'true',
        handClass: q.get('hand') ?? undefined,
        limit: parseClampedInt(q.get('limit'), 100, 1, 500),
        offset: parseClampedInt(q.get('offset'), 0, 0),
      })
      return json(res)
    },

    practiceHandsGet(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const hand = service.getPracticeHand(actor.user.id, (context.params as { id: string }).id)
      return hand ? json(hand) : json({ error: '未找到手牌。' }, 404)
    },

    async practiceHandsCreate(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const raw = await readJsonBody(context.request)
        const write = parsePracticeHandWrite(raw)
        const created = service.recordPracticeHand(actor.user.id, write)
        // Trainer tabs opened before the upgrade still acknowledge the write by its UUID.
        const legacyWrite = raw.writeKey === undefined &&
          (raw.decision as Record<string, unknown> | undefined)?.writeKey === undefined
        if (legacyWrite) return json({
          id: created.writeKey,
          ...(created.decisionWriteKey === undefined ? {} : { decisionId: created.decisionWriteKey }),
        }, 201)
        return json(created, 201)
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '保存练习手牌失败。' }, 400)
      }
    },

    async practiceHandsPatch(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const b = await readJsonBody(context.request)
        const id = b.id
        if (!((typeof id === 'string' && id.trim()) ||
              (typeof id === 'number' && Number.isSafeInteger(id) && id > 0))) {
          return json({ error: '缺少有效的手牌 id。' }, 400)
        }
        if (typeof b.starred !== 'boolean') {
          return json({ error: 'starred 必须为布尔值。' }, 400)
        }
        const ok = service.togglePracticeHandStar(actor.user.id, id, b.starred)
        return ok ? json({ ok: true }) : json({ error: '未找到手牌。' }, 404)
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '更新手牌状态失败。' }, 400)
      }
    },

    practiceHandsTotals(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const fmt = context.url.searchParams.get('format') ?? 'any'
      return json(service.getPracticeTotals(actor.user.id, { format: fmt }))
    },

    rangeBuilderGet(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      return json({ attempts: service.listRangeBuilderAttempts(actor.user.id) })
    },

    async rangeBuilderPost(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const b = await readJsonBody(context.request)
        const saved = service.saveRangeBuilderAttempt(actor.user.id, {
          gametype: String(b.gametype || 'Cash6mGeneral_6mNL25R25'),
          depth: String(b.depth || '100'),
          spotKey: String(b.spotKey || ''),
          difficulty: (b.difficulty as any) ?? 'medium',
          accuracyPct: Number(b.accuracyPct ?? 0),
          userGridJson: typeof b.userGridJson === 'string' ? b.userGridJson : JSON.stringify(b.userGrid ?? {}),
        })
        return json(saved, 201)
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '保存范围训练结果失败。' }, 400)
      }
    },

    rangeStrategiesList(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      return json({ results: service.listRangeStrategies(actor.user.id) })
    },

    async rangeStrategiesCreate(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const { name, gametype, depth, spotId, grid } = readRangeStrategyFields(await readJsonBody(context.request))
        if (!name || !gametype || !depth || !spotId || !grid) {
          return json({ error: '必须提供 name、gametype、depth、spotId 和 grid。' }, 400)
        }
        const saved = service.createRangeStrategy(actor.user.id, { name, gametype, depth, spotId, grid })
        return json(saved, 201)
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '保存范围策略失败。' }, 400)
      }
    },

    async rangeStrategiesUpdate(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const input = readRangeStrategyFields(await readJsonBody(context.request))
        const id = (context.params as { id: string }).id
        const saved = service.updateRangeStrategy(actor.user.id, id, input)
        return saved ? json(saved) : json({ error: '未找到范围策略。' }, 404)
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '更新范围策略失败。' }, 400)
      }
    },
  }
}
