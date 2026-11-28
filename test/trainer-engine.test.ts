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
