import { expect, spyOn, test } from 'bun:test'
import { DEFAULT_TRAINER_SETTINGS } from '../app/actions/practice/public/practice-types.ts'
import { fetchMatchingFlopReports, pickSpotBlueprint, replayTrainerPostflopAction, replayTrainerPreflopAction, resolveTrainerSpotSolution } from '../app/actions/practice/public/trainer-engine.ts'

test('trainer adds only chips not already committed on blinds, reraises and calls', () => {
  const table = { street: 'preflop', gametype: 'Cash6mGeneral_6mNL50R50', depth: '100' } as const
  const line = 'F-F-F-R2.5-F'
  const raise = replayTrainerPreflopAction({ ...table, preflopActions: line }, 'BB', 'R7.5')
  expect(raise).toMatchObject({ addedBb: 6.5, closed: false, highestBet: 7.5, committed: { BB: 7.5, BTN: 2.5 } })
  const reraise = replayTrainerPreflopAction({ ...table, preflopActions: line + '-R7.5' }, 'BTN', 'R20')
  expect(reraise).toMatchObject({ addedBb: 17.5, committed: { BB: 7.5, BTN: 20 } })
  expect(replayTrainerPreflopAction({ ...table, preflopActions: line + '-R7.5-R20' }, 'BB', 'C'))
    .toMatchObject({ addedBb: 12.5, closed: true, committed: { BB: 20, BTN: 20 } })
})

test('trainer postflop reraises and calls add only chips still owed', () => {
  const raise = replayTrainerPostflopAction({ potBb: 30, streetCommitted: { BB: 5, BTN: 15 } }, 'BB', 95,
    { code: 'R35', kind: 'raise', sizeBb: 35 })
  expect(raise).toEqual({ addedBb: 30, highestBet: 35, committed: { BB: 35, BTN: 15 }, code: 'R35' })
  expect(replayTrainerPostflopAction({ potBb: 60, streetCommitted: raise.committed }, 'BTN', 85,
    { code: 'C', kind: 'call', sizeBb: null })).toMatchObject({ addedBb: 20, committed: { BB: 35, BTN: 35 } })
  expect(replayTrainerPostflopAction({ potBb: 60, streetCommitted: raise.committed }, 'BTN', 12,
    { code: 'C', kind: 'call', sizeBb: null }).addedBb).toBe(12)
})

test('a preflop library miss offers actions legal for the replayed betting state', async () => {
  const miss = Object.assign(async () => Response.json({ found: false }), { preconnect: fetch.preconnect })
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(miss)
  try {
    const settings = { ...DEFAULT_TRAINER_SETTINGS, startSpot: 'preflop', difficulty: 'simple' } as const
    const facing = pickSpotBlueprint({ ...settings, preflopAction: '3bet', heroPos: 'SB' }, [], () => 0)
    expect(facing.preflopActions).toBe('F-F-F-R2.5')
    const facingResult = await resolveTrainerSpotSolution({ ...facing, stackBb: 100, difficulty: 'simple' })
    expect(facingResult.sourceMode).toBe('browser-cfr')
    expect(facingResult.spot.actions).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'fold' }),
      expect.objectContaining({ kind: 'call', sizeBb: 2 }),
      expect.objectContaining({ kind: 'raise' }),
    ]))
    expect(facingResult.spot.actions.some((action) => action.kind === 'check' || action.kind === 'bet')).toBe(false)

    const option = pickSpotBlueprint({ ...settings, preflopAction: 'limp' }, [], () => 0)
    const optionResult = await resolveTrainerSpotSolution({ ...option, stackBb: 100, difficulty: 'simple' })
    expect(optionResult.spot.actions.map((action) => action.kind)).toContain('check')
    expect(optionResult.spot.actions.map((action) => action.kind)).toContain('raise')
    expect(optionResult.spot.actions.map((action) => action.kind)).not.toContain('call')
  } finally {
    fetchSpy.mockRestore()
  }
}, 15_000)

test('a precomputed policy that lacks conditional EV cannot enter EV scoring', async () => {
  const hit = Object.assign(async () => Response.json({
    found: true, spot: { sampleEvidence: { conditionalStatsAvailable: false } },
  }), { preconnect: fetch.preconnect })
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(hit)
  try {
    const settings = { ...DEFAULT_TRAINER_SETTINGS, startSpot: 'preflop', preflopAction: '3bet', heroPos: 'SB' } as const
    const blueprint = pickSpotBlueprint(settings, [], () => 0)
    await expect(resolveTrainerSpotSolution({ ...blueprint, stackBb: 65, difficulty: 'simple' }))
      .rejects.toThrow('EV 评分暂不可用')
  } finally {
    fetchSpy.mockRestore()
  }
})

test('trainer rejects an Omaha deep link before fetching a two-card strategy', async () => {
  const blueprint = pickSpotBlueprint({ ...DEFAULT_TRAINER_SETTINGS, gametype: 'PLO5Cash6m500zSimpleAI' }, [], () => 0)
  const fetchSpy = spyOn(globalThis, 'fetch')
  try {
    await expect(resolveTrainerSpotSolution({ ...blueprint, board: 'AsKdQc', stackBb: 100 })).rejects.toThrow('德州扑克')
    expect(fetchSpy).not.toHaveBeenCalled()
  } finally {
    fetchSpy.mockRestore()
  }
})

test('cached sampled policies keep their precomputed source', async () => {
  const hit = Object.assign(async () => Response.json({
    found: true, spot: { exactPrecomputed: false, sampleEvidence: { conditionalStatsAvailable: true } },
  }), { preconnect: fetch.preconnect })
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(hit)
  try {
    const settings = { ...DEFAULT_TRAINER_SETTINGS, startSpot: 'preflop', preflopAction: '3bet', heroPos: 'SB' } as const
    const blueprint = pickSpotBlueprint(settings, [], () => 0)
    const request = { ...blueprint, stackBb: 66, difficulty: 'simple' as const }
    expect((await resolveTrainerSpotSolution(request)).sourceMode).toBe('precomputed')
    expect((await resolveTrainerSpotSolution(request)).sourceMode).toBe('precomputed')
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  } finally {
    fetchSpy.mockRestore()
  }
})

test('trainer solution and report caches evict the oldest results after 64 entries', async () => {
  const hit = Object.assign(async () => Response.json({ found: true, spot: {}, rows: [], total: 0 }), { preconnect: fetch.preconnect })
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(hit)
  try {
    const settings = { ...DEFAULT_TRAINER_SETTINGS, gametype: 'Cash6mGeneral_CacheTest' }
    const blueprint = pickSpotBlueprint(settings, [], () => 0)
    const load = async (index: number) => {
      const spot = { ...blueprint, depth: String(index + 1000) }
      await resolveTrainerSpotSolution({ ...spot, board: 'AsKd7c', stackBb: 100 })
      await fetchMatchingFlopReports(spot, settings)
    }
    for (let index = 0; index <= 64; index++) await load(index)
    expect(fetchSpy).toHaveBeenCalledTimes(130)
    fetchSpy.mockClear()
    await load(64)
    expect(fetchSpy).not.toHaveBeenCalled()
    await load(0)
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  } finally {
    fetchSpy.mockRestore()
  }
})
