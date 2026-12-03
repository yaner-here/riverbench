import { expect, test } from 'bun:test'
import { grid } from '../../../app/data/public/poker.js'
import { openGtoLibrarySqlite } from '../../../app/data/storage/drizzle/connection.ts'
import { DrizzleGtoLibraryRepository } from '../../../app/data/storage/drizzle/gto-library-repo.ts'
import { assessPilotRuns, createPilotPayload, pilot, pilotActions, pilotSpotKey, readPilotRun } from '../../../scripts/gto/multiway-preflop-strategy.ts'
import { stagePilotPayload } from '../../../scripts/gto/multiway-preflop.ts'

const ranks = '23456789TJQKA'
const evidence = { modelSha256: 'a'.repeat(64), continuation: 'half-pot flop, check turn and river', rangeSource: 'fixture priors' }
const query = { gametype: pilot.gametype, depth: pilot.depth, preflopActions: pilot.preflopActions, historySpot: pilot.historySpot }

function sample(seed: number, iterations: number) {
  return {
    schema: 'river-gto-sampled/v1', profile: pilot.gametype, depth_bb: 100, chips_per_bb: 100,
    seed: String(seed), iterations, eval_iterations: 200_000, work: 1000, sampled_nash_conv: 10,
    expected_utilities: [-2, 0, 0, 2, 1, -1], sampled_best_response_utilities: [3, 0, 0, 4, 2, 1],
    strategy: grid.map((hand) => {
      const high = ranks.indexOf(hand[0]!) * 4
      const low = ranks.indexOf(hand[1]!) * 4
      const suited = hand.endsWith('s')
      return {
        player: pilot.actorSeat, information_set: `C:${low},${high + (suited ? 0 : 1)},|`,
        actions: pilotActions.map((action) => action.native),
        probabilities: hand === 'AA' ? [0, 0, 0, 1] : [0.25, 0.5, 0.25, 0],
        reach: (high === low ? 6 : suited ? 4 : 12) / 1326,
        action_evs: [-100, -25, 50, -1000], equity: 0.2,
      }
    }),
  }
}

const stableRuns = () => [readPilotRun(sample(41, 1000)), readPilotRun(sample(97, 1000)), readPilotRun(sample(173, 2000))]

test('extracts canonical root reach and fold-relative EV and stages at the precise lookup key', () => {
  const runs = stableRuns()
  expect(assessPilotRuns(runs).passed).toBe(true)
  expect(runs[0]!.perSeatDeviationBb100).toEqual({ UTG: 5, HJ: 0, CO: 0, BTN: 2, SB: 1, BB: 2 })
  const payload = createPilotPayload(runs, evidence, 250)
  expect(payload.spotKey).toBe(pilotSpotKey)
  expect(payload.matrix.T9s?.actionEvs).toEqual({ F: 0, C: 0.75, R14: 1.5, RAI: -9 })
  expect(payload.actions.find((action) => action.code === 'RAI')?.totalFreq).toBeCloseTo(6 / 1326, 12)
  expect(payload.sampleEvidence).toMatchObject({ livePositions: ['UTG', 'BTN', 'SB', 'BB'], seeds: [41, 97, 173], trainingIterations: 2000 })

  const { sqlite, db } = openGtoLibrarySqlite(':memory:', { readonly: false })
  try {
    stagePilotPayload(db, payload)
    const repo = new DrizzleGtoLibraryRepository(db)
    expect(repo.getSpotSolution(query)).toEqual(payload)
    expect(repo.getSpotSolution({ ...query, historySpot: 4 })).toBeNull()
    expect(repo.getSpotSolution({ ...query, board: 'AsKd7h' })).toBeNull()
  } finally {
    sqlite.close()
  }
})

test('rejects incomplete measurements, unstable action EVs, and failed convergence', () => {
  const [first, second] = stableRuns()
  const raw = sample(173, 2000)
  const t9s = raw.strategy.find((row) => row.information_set === 'C:28,32,|')!
  t9s.action_evs[2] = 100
  raw.eval_iterations = 2000
  raw.sampled_nash_conv = 70
  const third = readPilotRun(raw)
  const runs = [first!, second!, third]
  const quality = assessPilotRuns(runs)
  expect(quality.passed).toBe(false)
  expect(quality.t9sEvDriftBb).toBeCloseTo(0.5)
  expect(quality.reasons.join('\n')).toContain('fewer than 100 evaluation deals')
  expect(quality.reasons.join('\n')).toContain('sampled NashConv')
  expect(() => createPilotPayload(runs, evidence, 250)).toThrow('Cannot stage unvalidated strategy')
  expect(assessPilotRuns([first!, first!, third]).passed).toBe(false)
})

test('rejects duplicate root hands, illegal root actions and missing root mass', () => {
  const raw = sample(41, 1000)
  const first = raw.strategy[0]!
  raw.strategy.push(first)
  expect(() => readPilotRun(raw)).toThrow('Duplicate root strategy')
  raw.strategy.pop()
  const last = raw.strategy.pop()!
  expect(() => readPilotRun(raw)).toThrow('does not account for all dealt hands')
  raw.strategy.push({ ...last, actions: ['fold', 'call'] })
  expect(() => readPilotRun(raw)).toThrow('replayed action set')
})
