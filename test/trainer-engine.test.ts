import { expect, spyOn, test } from 'bun:test'
import { DEFAULT_TRAINER_SETTINGS } from '../app/actions/practice/public/practice-types.ts'
import { pickSpotBlueprint, resolveTrainerSpotSolution } from '../app/actions/practice/public/trainer-engine.ts'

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
