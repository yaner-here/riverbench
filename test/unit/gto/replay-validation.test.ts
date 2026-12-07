import { expect, test } from 'bun:test'
import { inspectModel, type Job, type Profile, type Spot } from '../../../scripts/gto/batch-validation.ts'
import { emitCatalogGtoModel, emitProfileReplayTrace, type EmitModelOptions } from '../../../app/data/gto/profile-specs.ts'
import { checkReplay } from '../../../scripts/gto/replay-validation.ts'

const profile = 'CashHuGeneral_HuNL100R100'
const reference = { path: 'fixture', sha256: '0'.repeat(64), reference: 'test fixture' }
const spot: Spot = { spotKey: `${profile}|100|R2.5-C|0|AsKd7c|||`, profile, depth: 100,
  actorPos: 'BB', seatPositions: ['BTN', 'BB'], livePositions: ['BB', 'BTN'], startingStacksBb: [100, 100] }
const job: Job = { ...spot, actorSeat: 1, model: reference, source: reference,
  threshold: { nashConv: .05, units: 'chips' } }
const nativeProfile: Profile = { variant: 'nlhe', seats: 2, depths: new Set([50, 100, 200]) }

const start = `river-gto-v2
mode ${profile} 100 2
variant nlhe
utility chip_ev
limits 100 2 100000 2000000000 32 100
algorithm cfr
state 0 1 1 2 2 2 0 1 1 0
straddle -1 0
rake 1 0 0 0
board 0
deck 0
seats 2
seat 199 1 1 0 0 -1 1
hand 1 Qs Qd
seat 198 2 2 0 0 -1 1
hand 1 Ks Kh
street_tree 0 max_raises -1 bets 1 2 to 4 to 5 oop_bets 0 ip_bets 0 raises 1 2 to 4 to 5 oop_raises 0 ip_raises 0
street_tree 1 max_raises -1 bets 1 1 to 4 oop_bets 0 ip_bets 0 raises 1 1 to 4 oop_raises 0 ip_raises 0
street_tree 2 max_raises -1 bets 1 0 oop_bets 0 ip_bets 0 raises 1 0 oop_raises 0 ip_raises 0
street_tree 3 max_raises -1 bets 1 0 oop_bets 0 ip_bets 0 raises 1 0 oop_raises 0 ip_raises 0
locks 0
`
const final = start.replace('state 0 1 1 2 2 2', 'state 1 1 1 2 0 2')
  .replace('board 0', 'board 3 As Kd 7c').replace('seat 199 1 1', 'seat 195 5 0').replace('seat 198 2 2', 'seat 195 5 0')
const trace = `river-gto-trace-v2
seats 2 BTN BB
forced BTN BTN BB 1 2
steps 3
act BTN raise:5
act BB call
flop As Kd 7c
stop flop BB
`

function report(button = 'BTN') {
  return { schema: 'river-gto-replay/v2', profile, variant: 'nlhe', depth_bb: 100, chips_per_bb: 2,
    street: 1, initial_street_raises: 0, actor_seat: 1, actor_pos: 'BB', postflop_first: 1, odd_chip_first: 1, minimum_bet: 2,
    external_dead_pot: 0, current_bet: 0, last_full_raise: 2, pot: 10, action_history: '/0=raise:5/1=call/board,20,45,51',
    board: ['As', 'Kd', '7c'], actions: ['check', 'raise:4'],
    seats: [button, 'BB'].map(position => ({ position, stack: 195, committed: 5, street_committed: 0,
      dead_committed: 0, folded: false, last_acted_bet: null })),
  }
}

test('flop attestation matches the exact catalog key, physical positions, ordered board, and public state', () => {
  const value = checkReplay(start, trace, final, report(), job, spot, nativeProfile)
  expect(value).toMatchObject({ actions: ['check', 'raise:4'], pot: 10, actionHistory: '/0=raise:5/1=call/board,20,45,51' })
  expect(() => checkReplay(start, trace.replace('As Kd 7c', 'Kd As 7c'), final, report(), job, spot, nativeProfile)).toThrow()
  const changed = final.replace('seat 195 5 0', 'seat 196 4 0')
  expect(() => checkReplay(start, trace, changed, report(), job, spot, nativeProfile)).toThrow()
  const wrongClockwise = { ...spot, seatPositions: ['BB', 'BTN'] }
  expect(() => checkReplay(start, trace, final, report(), job, wrongClockwise, nativeProfile)).toThrow()
})

test('the quoted depth cannot substitute for actual catalog starting stacks', () => {
  const shortStart = start.replace('seat 199 ', 'seat 19 ').replace('seat 198 ', 'seat 18 ')
  const shortFinal = final.replaceAll('seat 195 ', 'seat 15 ')
  const shortReport = { ...report(), seats: report().seats.map(seat => ({ ...seat, stack: 15 })) }
  expect(() => checkReplay(shortStart, trace, shortFinal, shortReport, job, spot, nativeProfile))
    .toThrow('starting stack in big blinds differs')
  const declaredShortStacks = { ...spot, startingStacksBb: [10, 10] }
  expect(checkReplay(shortStart, trace, shortFinal, shortReport, job, declaredShortStacks, nativeProfile).pot).toBe(10)
})

test('heads-up button and small blind aliases refer to one physical seat only', () => {
  // Also verify the physical role checks when no optional order metadata is supplied.
  const minimalSpot = { spotKey: spot.spotKey, profile, depth: 100, actorPos: 'BB' }
  const counterfeit = trace.replaceAll('BTN', 'UTG')
  expect(() => checkReplay(start, counterfeit, final, report('UTG'), job, minimalSpot, nativeProfile)).toThrow()
  const smallBlindAlias = trace.replaceAll('BTN', 'SB')
  expect(checkReplay(start, smallBlindAlias, final, report('SB'), job, minimalSpot, nativeProfile).pot).toBe(10)
  const bothRoles = trace.replace('forced BTN BTN BB', 'forced BTN BB BB')
  expect(() => checkReplay(start, bothRoles, final, report(), job, minimalSpot, nativeProfile)).toThrow()
})

const sizingSpot: Spot = { ...spot, spotKey: `${profile}|100|R2.5|1|`, publicPotBb: 3.5 }
const sizingJob: Job = { ...job, ...sizingSpot }
const options = { profileId: profile, depthBb: 100, chipsPerBb: 2,
  streetOverrides: { 0: { maxRaises: 3, raises: [{ kind: 'to', chips: 5 }] } } } satisfies EmitModelOptions
const sizingStart = emitCatalogGtoModel({ ...options, preflopSizes: [
  { publicHistory: '/0=raise:5/1=raise:12', sizes: [] },
  { publicHistory: '/0=raise:50/1=call', sizes: [{ kind: 'allin' }] },
  { publicHistory: '', sizes: [{ kind: 'to', chips: 5 }] },
  { publicHistory: '/0=raise:5', sizes: [{ kind: 'allin' }, { kind: 'to', chips: 12 }] },
] })
const sizingSnapshot: EmitModelOptions = {
  ...options, firstToAct: 1, currentBet: 5, lastFullRaise: 3, initialStreetRaises: 1,
  seats: [
    { stack: 195, committed: 5, streetCommitted: 5, deadCommitted: 0, folded: false, lastActedBet: 5, hands: [] },
    { stack: 198, committed: 2, streetCommitted: 2, deadCommitted: 0, folded: false, lastActedBet: null, hands: [] },
  ],
  preflopSizes: [
    { publicHistory: '/1=raise:12', sizes: [] },
    { publicHistory: '', sizes: [{ kind: 'to', chips: 12 }, { kind: 'allin' }] },
  ],
}
const openingAction = { seatPos: 'BTN', action: 'raise:5' }
const sizingTraces = [
  emitProfileReplayTrace({ ...options, steps: [{ kind: 'act', ...openingAction }], stop: { street: 'preflop', expectedActorPos: 'BB' } }),
]
const sizingReport = { ...report(), current_bet: 5, last_full_raise: 3, pot: 7, street: 0, initial_street_raises: 1,
  action_history: '/0=raise:5', board: [], actions: ['fold', 'call', 'raise:12', 'raise:200'],
  seats: [
    { position: 'BTN', stack: 195, committed: 5, street_committed: 5, dead_committed: 0, folded: false, last_acted_bet: 5 },
    { position: 'BB', stack: 198, committed: 2, street_committed: 2, dead_committed: 0, folded: false, last_acted_bet: null },
  ],
}

test('replay proofs require the exact preflop sizing continuation at the snapshot', () => {
  const snapshot = emitCatalogGtoModel(sizingSnapshot)
  const missing = emitCatalogGtoModel({ ...sizingSnapshot, preflopSizes: [] })
  const changed = snapshot.replace('to 12 allin', 'to 13 allin')
  const wrongPrefix = snapshot.replace('preflop_size /1=raise:12 0', 'preflop_size /0=raise:50/1=call 0')
  for (const sizingTrace of sizingTraces) {
    const replay = sizingReport
    expect(checkReplay(sizingStart, sizingTrace, snapshot, replay, sizingJob, sizingSpot, nativeProfile).actions)
      .toEqual(sizingReport.actions)
    for (const mismatch of [missing, changed, wrongPrefix]) {
      expect(() => checkReplay(sizingStart, sizingTrace, mismatch, replay, sizingJob, sizingSpot, nativeProfile))
        .toThrow('rebased preflop sizing overrides')
    }
  }
})

test('batch inspection and the model emitter validate preflop-only sizing rules', () => {
  const snapshot = emitCatalogGtoModel(sizingSnapshot)
  expect(inspectModel(snapshot, sizingJob, nativeProfile).preflopSizes).toEqual([
    { publicHistory: '', sizes: ['allin', 'to:12'] },
    { publicHistory: '/1=raise:12', sizes: [] },
  ])
  expect(() => inspectModel(snapshot.replace('/1=raise:12', '-'), sizingJob, nativeProfile)).toThrow('Duplicate')
  expect(() => inspectModel(snapshot.replace('/1=raise:12', '/2=raise:12'), sizingJob, nativeProfile)).toThrow('public history')
  expect(() => inspectModel(snapshot.replace('to 12 allin', 'pot 0 allin'), sizingJob, nativeProfile)).toThrow('size amount')
  expect(() => emitCatalogGtoModel({ ...sizingSnapshot, board: ['As', 'Kd', '7c'] })).toThrow('require a v2 preflop model')

  const postflop = emitCatalogGtoModel({ ...options, board: ['As', 'Kd', '7c'] })
  const corrupted = `${postflop}preflop_sizes 1\npreflop_size - 0\n`
  expect(() => inspectModel(corrupted, job, nativeProfile)).toThrow('overrides require a preflop model')
})

test('preflop sizing overrides expire when replay crosses into the flop', () => {
  const flop = emitCatalogGtoModel({
    ...options, board: ['As', 'Kd', '7c'],
    seats: report().seats.map(() => ({ stack: 195, committed: 5, streetCommitted: 0, deadCommitted: 0,
      folded: false, lastActedBet: null, hands: [] })),
  })
  expect(checkReplay(sizingStart, trace, flop, report(), job, spot, nativeProfile).pot).toBe(10)
  expect(() => checkReplay(sizingStart, trace, `${flop}preflop_sizes 1\npreflop_size - 0\n`, report(), job, spot, nativeProfile))
    .toThrow('overrides require a preflop model')
})
