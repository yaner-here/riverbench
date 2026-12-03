import { expect, test, spyOn } from 'bun:test'
import { createIdleTable } from '../../../app/features/practice/public/trainer/engine.ts'
import { advanceTablePlay } from '../../../app/features/practice/public/trainer/engine/table-play.ts'
import { dealTableHoldings } from '../../../app/features/practice/public/trainer/engine/table-deal.ts'
import { DEFAULT_TRAINER_SETTINGS } from '../../../app/features/practice/public/trainer/settings/model.ts'

test('three-way PLO5 queries both opponents before the river showdown and uses the fifth hole card', async () => {
  const settings = { ...DEFAULT_TRAINER_SETTINGS, gametype: 'PLO5Cash6m500zSimpleAI', cachePolicy: 'only' as const }
  const table = createIdleTable(0, settings)
  const holdings = { SB: ['2d', '3d', '4c', 'Js', 'Ts'], BB: ['Ah', 'Ad', '6c', '5h', '4h'], BTN: ['Kh', 'Kd', '8c', '7h', '6h'] }
  Object.assign(table, { heroPos: 'SB', heroHole: holdings.SB, holdings, street: 'river', boardCards: ['As', 'Ks', 'Qs', '2h', '9d'],
    preflopActions: 'F-F-F-R2.5-C-C', flopActions: 'X-X-X', turnActions: 'X-X-X', depth: '100', potBb: 7.5 })
  const actors: string[] = []
  const lookup = spyOn(globalThis, 'fetch').mockImplementation(Object.assign(async (input: RequestInfo | URL) => {
    const q = new URL(String(input), 'http://localhost').searchParams
    const actor = q.get('actor_pos')!
    actors.push(actor)
    expect(q.get('cache_policy')).toBe('only')
    expect(q.get('river_actions')).toBe(actors.length === 1 ? 'X' : 'X-X')
    return Response.json({ found: true, spot: { gametype: table.gametype, board: table.boardCards.join(''), actorPos: actor,
      villainPos: q.get('villain_pos'), modelId: q.get('model_id'), actions: [{ code: 'X', label: 'Check', kind: 'check', totalFreq: 1 }],
      combos: [{ combo: holdings[actor as keyof typeof holdings].join(''), probs: { X: 1 }, actionEvs: { X: 0 } }], matrix: {} } })
  }, { preconnect: fetch.preconnect }))
  try {
    expect(await advanceTablePlay(table, 'X', settings, () => true)).toEqual({ kind: 'showdown', winner: 'hero', potBb: 7.5 })
    expect(actors).toEqual(['BB', 'BTN'])
    expect(table.riverActions).toBe('X-X-X')
    expect(table.trail.map(step => step.actor)).toEqual(actors)
  } finally { lookup.mockRestore() }
})

test('Omaha deals respect weights, blockers and all private cards at other seats', () => {
  const fixed = { BTN: ['Jh', 'Jd', 'Th', 'Td'] }
  const ranges = { BTN: '*', BB: 'JsJcTcTs:0,AsKsQs9s', SB: '*' }
  const holdings = dealTableHoldings(['2s', '3s', '4s'], ranges, 4, fixed)
  expect(holdings.BB!.sort()).toEqual(['As', 'Ks', 'Qs', '9s'].sort())
  expect(new Set(Object.values(holdings).flat()).size).toBe(12)
  expect(() => dealTableHoldings([], { ...ranges, BB: 'JhJdAsKs' }, 4, fixed)).toThrow('互不冲突')
})
