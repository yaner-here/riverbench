import { expect, test } from 'bun:test'

import { buildActionSankey, sharesActionPath } from '../../../app/features/analyze/public/decision-profile/sankey.ts'
import type { DecisionProfile } from '../../../app/data/public/decision-profile-types.ts'
import { buildActionLineFilters, buildActionLines } from '../../../app/data/decision-profile-lines.ts'
import { buildProfileReview } from '../../../app/data/decision-profile-review.ts'
import { extractDecisionSamples, extractProfileHand } from '../../../app/data/decision-profile-samples.ts'
import { importMultiFormatHands } from '../../../app/data/hand-history-importer.ts'
import { createDrizzleStorageContext } from '../../../app/data/storage/index.ts'
import { createAppRouter } from '../../../app/router.ts'
import { routes } from '../../../app/routes.ts'
import { SAMPLE_POKERSTARS_HAND } from '../../fixtures/sample-hand-history.ts'
import { DECISION_LINE_HISTORIES } from '../../fixtures/decision-line-review.ts'

function profileHistory(index: number): string {
  const strong = index % 2 === 0
  return SAMPLE_POKERSTARS_HAND
    .replace('#876543210', '#' + (912460000 + index))
    .replace('19:01:00', '19:' + String(index).padStart(2, '0') + ':00')
    .replaceAll('[As Kd]', strong ? '[As Kd]' : '[Qs 8d]')
    .replaceAll('7c 4h 2s', 'Ad 4h 2s')
    .replace('Villain: checks\nHero: checks', strong ? 'Villain: checks\nHero: bets $2\nVillain: calls $2' : 'Villain: checks\nHero: checks')
    .replaceAll('$12', strong ? '$16' : '$12')
}

function detailedProfileHistories(): string[] {
  const create = (id: number, preflop: string, postflop = '', heroHasButton = false, straddle = '') => [
    `PokerStars Hand #${900310000 + id}: Hold'em No Limit ($0.50/$1.00 USD) - 2026/01/02 12:00:${String(id).padStart(2, '0')} ET`,
    "Table 'Action details' 3-max Seat #1 is the button",
    `Seat 1: ${heroHasButton ? 'Hero' : 'Villain'} ($100 in chips)`,
    'Seat 2: SB ($100 in chips)',
    `Seat 3: ${heroHasButton ? 'Villain' : 'Hero'} ($100 in chips)`,
    'SB: posts small blind $0.50',
    (heroHasButton ? 'Villain' : 'Hero') + ': posts big blind $1',
    straddle,
    '*** HOLE CARDS ***',
    'Dealt to Hero [5s 3d]',
    preflop,
    postflop,
    '*** SUMMARY ***',
    'Total pot $10.50 | Rake $0',
  ].filter(Boolean).join('\n')
  const preflopCall = 'Villain: raises $2 to $3\nSB: folds\nHero: calls $2'
  const donkRiver = (amount: number) => [
    '*** FLOP *** [Kh 9c 2s]', 'Hero: bets $2', 'Villain: calls $2',
    '*** TURN *** [Kh 9c 2s] [Jd]', 'Hero: checks', 'Villain: checks',
    '*** RIVER *** [Kh 9c 2s Jd] [7h]', 'Hero: bets $' + amount, 'Villain: folds',
  ].join('\n')
  return [
    create(0, 'Villain: raises $2 to $3\nSB: folds\nHero: raises $6 to $9\nVillain: folds'),
    create(1, 'Hero: calls $1\nSB: folds\nVillain: checks', '', true),
    create(2, 'SB: folds\nVillain: calls $1\nHero: checks', '', true, 'Hero: posts a straddle $2'),
    create(3, preflopCall, donkRiver(6)),
    create(4, 'Hero: calls $1\nSB: folds\nVillain: raises $2 to $3\nHero: calls $2',
      '*** FLOP *** [Kh 9c 2s]\nVillain: checks\nHero: bets $2\nVillain: folds', true),
    create(5, preflopCall, donkRiver(1)),
    create(6, 'Villain: raises $2 to $3\nSB: calls $2.50\nHero: raises $6 to $9\nVillain: folds\nSB: folds'),
    create(7, 'Villain: raises $2 to $3\nSB: raises $6 to $9\nHero: raises $14 to $23\nVillain: folds\nSB: folds'),
    create(8, 'SB: calls $1.50\nHero: calls $1\nVillain: checks', '', false, 'Villain: straddles $2'),
  ]
}

test('reviews the same turn cohort through its river branches and leaves omitted actions unknown', () => {
  const storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:' })
  try {
    const parsed = importMultiFormatHands(DECISION_LINE_HISTORIES, storage.gto)
    expect(parsed.hands).toHaveLength(5)
    const report = buildProfileReview(parsed.hands.map((hand, index) => {
      const row = { ...hand, id: String(index) }
      return { row, ...extractProfileHand(row) }
    }))
    const flop = report.nodes.find((node) => node.street === 'flop' && !node.pattern)!
    expect(flop.comparison.map(({ role }) => role)).toEqual(['representative', 'exception'])
    expect(flop.branches.map(({ action, byStrength }) => [action, byStrength])).toEqual([
      ['check', [0, 1, 0]], ['bet', [0, 2, 1]],
    ])
    expect(report.handsWithoutVerifiedNodes).toBe(1)
    const turn = report.nodes.find(({ pattern }) => pattern === 'ip-turn-bet-call-check')!
    expect(turn.continuation).toEqual({
      total: 3, bet: 1, check: 2, unknown: 0,
      responses: {
        bet: { counts: [0, 0, 0, 0, 1], allowed: [1, 0, 1, 0, 1] },
        check: { counts: [0, 1, 0, 0, 0], allowed: [0, 1, 0, 1, 0] },
      },
    })
    const river = report.nodes.filter(({ pattern }) => pattern === 'ip-river-after-check-back')
    expect(river).toHaveLength(2)
    const facedBet = river.find(({ pressure }) => pressure !== '无需跟注')!
    expect(facedBet.branches.map(({ action, improved }) => [action, improved])).toEqual([['fold', 0], ['call', 0], ['raise', 1]])
    const [example] = facedBet.branches[2].examples
    expect(example).toMatchObject({ strength: 'strong', previousStrength: 'showdown', callBb: 3, effectiveBb: 92 })
    expect(report.hands[example.handId].moves[example.moveIndex]).toMatchObject({ action: 'raise', potBb: 13, raiseToBb: 9, paidBb: 9 })
  } finally {
    storage.close()
  }
})

test('keeps separate flop nodes for the 3-bettor and caller, and omits a raise against a lone all-in', () => {
  const storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:' })
  try {
    const opening = 'Hero: raises $2 to $3\nVillain: calls $2'
    const caller = SAMPLE_POKERSTARS_HAND.replace(opening, 'Hero: raises $2 to $3\nVillain: raises $6 to $9\nHero: calls $6')
    const raiser = SAMPLE_POKERSTARS_HAND.replace('#876543210', '#876543211')
      .replace(opening, 'Hero: calls $0.50\nVillain: raises $2 to $3\nHero: raises $6 to $9\nVillain: calls $6')
    const allIn = SAMPLE_POKERSTARS_HAND.replace('#876543210', '#876543212').replace('Seat 2: Villain ($100', 'Seat 2: Villain ($6')
      .replace('Villain: bets $3', 'Villain: bets $3 and is all-in')
    const parsed = importMultiFormatHands([caller, raiser, allIn].join('\n\n'), storage.gto)
    const report = buildProfileReview(parsed.hands.map((hand, index) => {
      const row = { ...hand, id: String(index) }
      return { row, ...extractProfileHand(row) }
    }))
    for (const pattern of ['ip-3bet-called-check', 'ip-calls-3bet-check']) {
      expect(report.nodes.find((node) => node.pattern === pattern)?.branches.map(({ action, byStrength }) => [action, byStrength]))
        .toEqual([['check', [0, 1, 0]], ['bet', [0, 0, 0]]])
    }
    expect(report.nodes.find((node) => node.street === 'river' && node.branches.some(({ examples }) =>
      examples.some(({ handId }) => handId === '2')))?.branches.map(({ action }) => action)).toEqual(['fold', 'call'])
  } finally {
    storage.close()
  }
})

test('classifies voluntary bet levels, limp, explicit straddle, donk and the river bluff proxy', () => {
  const storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:' })
  try {
    const parsed = importMultiFormatHands(detailedProfileHistories().join('\n\n'), storage.gto)
    expect(parsed.hands).toHaveLength(9)
    const hands = parsed.hands.map((hand, index) => ({ ...hand, id: String(index) }))
    const samples = hands.map(extractDecisionSamples)
    expect(samples.map((items) => items.flatMap(({ lineActions }) => lineActions))).toEqual([
      ['3-bet'],
      ['limp'],
      ['straddle', 'check'],
      ['call-open', 'donk', 'check', 'bet:bluff'],
      ['limp', 'call-open', 'bet-after-check'],
      ['call-open', 'donk', 'check', 'bet'],
      ['squeeze'],
      ['4-bet'],
      ['straddled-pot', 'overlimp'],
    ])
    expect(hands[2].winLossBb).toBe(-2)
    expect(hands[2].status).toBe('no_gto')

    const oldReplay = JSON.parse(hands[2].replayJson)
    oldReplay.steps = oldReplay.steps.filter(({ type }: { type: string }) => type !== 'straddle')
    expect(extractDecisionSamples({ ...hands[2], replayJson: JSON.stringify(oldReplay) })).toEqual(samples[2])
    const chartFilters = buildActionLineFilters(samples)
    expect(chartFilters['3-bet']?.hands).toBe(2)
    expect(chartFilters['4-bet-plus']?.hands).toBe(1)
    expect(chartFilters.limp?.hands).toBe(3)
    expect(chartFilters.straddle?.hands).toBe(2)
    expect(chartFilters.donk?.hands).toBe(2)
    expect(chartFilters.bluff?.hands).toBe(1)
    expect(chartFilters.bluff?.branches[0].exampleIds).toEqual(['3'])
  } finally {
    storage.close()
  }
})

test('keeps repeated actions in order and reconciles the counts at each path branch', () => {
  const hands = [
    [{ handId: 'fold', street: 'preflop', action: 0 }],
    [{ handId: 'end', street: 'preflop', action: 4 }],
    ...[[0], [1], [1, 0], [1, 2], [1, 4], [3], [3, 2]].map((actions, index) => [
      { handId: 'flop-' + index, street: 'preflop' as const, action: 4 },
      ...actions.map((action) => ({ handId: 'flop-' + index, street: 'flop' as const, action })),
    ]),
    [
      { handId: 'continue', street: 'preflop', action: 4 },
      { handId: 'continue', street: 'flop', action: 1 },
      { handId: 'continue', street: 'flop', action: 2 },
      { handId: 'continue', street: 'turn', action: 1 },
    ],
  ] satisfies Parameters<typeof buildActionLines>[0]
  const root = buildActionLines(hands)
  expect(root.hands).toBe(10)
  const [raise] = root.branches
  expect(raise).toMatchObject({ actions: ['raise'], hands: 9, exampleIds: ['continue', 'flop-6', 'flop-5'] })
  expect(raise.next).toMatchObject({ hands: 9, ended: 1, otherHands: 1, endedExampleIds: ['end'], otherExampleIds: ['flop-6'] })
  expect(raise.next.branches).toHaveLength(6)
  const [checkCall] = raise.next.branches
  expect(checkCall).toMatchObject({ actions: ['check', 'call'], hands: 2, exampleIds: ['continue', 'flop-3'] })
  expect(checkCall.next).toMatchObject({ hands: 2, ended: 1, branches: [{ street: 'turn', hands: 1 }] })

  const sankey = buildActionSankey(root)
  const opening = sankey.links.find(({ source, target }) => source.kind === 'root' && target.branch === raise)!
  const continuation = sankey.links.find(({ target }) => target.branch === checkCall)!
  const ending = sankey.links.find(({ source, target }) => source === opening.target && target.kind === 'ended')!
  expect(opening.target.thickness / continuation.target.thickness).toBeCloseTo(9 / 2)
  expect(ending.target.exampleIds).toEqual(['end'])
  expect(sharesActionPath(continuation.target.id, opening.target.id)).toBe(true)
  expect(sharesActionPath(continuation.target.id, ending.target.id)).toBe(false)
  expect(sankey.links.filter(({ source }) => source === opening.target)
    .reduce((sum, { target }) => sum + target.thickness, 0)).toBeCloseTo(opening.target.thickness)
})

test('rejects concurrent decision profile training before listing hands', async () => {
  const storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:', seedDefaults: true })
  const originalWorker = globalThis.Worker
  const started = Promise.withResolvers<PausedWorker>()
  let reads = 0
  class PausedWorker {
    onmessage?: (event: { data: { profile: object } }) => void
    postMessage() { started.resolve(this) }
    terminate() {}
  }

  try {
    globalThis.Worker = PausedWorker as unknown as typeof Worker
    storage.analysis.listProfileHands = () => {
      reads++
      return { rows: [], matched: 1 }
    }
    const app = createAppRouter({ storage })
    const train = () => app.fetch(new Request('http://127.0.0.1' + routes.decisionProfileApi.train.href(), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ formatGroup: 'CASH', site: 'PokerStars', nickname: 'Hero' }),
    }))
    const first = train()
    const worker = await Promise.race([
      started.promise,
      first.then((response) => { throw new Error(`First training returned ${response.status} before starting`) }),
    ])
    try {
      expect((await train()).status).toBe(429)
      expect(reads).toBe(1)
    } finally {
      worker.onmessage?.({ data: { profile: { hands: 1 } } })
      expect((await first).status).toBe(200)
    }
  } finally {
    globalThis.Worker = originalWorker
    storage.close()
  }
})

test('maps a decision profile service result to the existing HTTP response', async () => {
  const storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:', seedDefaults: true })
  try {
    const userId = storage.users.findByEmail('player@example.com')!.id
    const app = createAppRouter({
      storage,
      services: {
        decisionProfile: {
          listIdentities() { return [] },
          async train(actorId, query, signal) {
            expect(actorId).toBe(userId)
            expect(query).toEqual({ scope: { formatGroup: 'CASH', batchId: 'batch' }, site: 'PokerStars', nickname: 'Hero' })
            expect(signal.aborted).toBe(false)
            return { status: 'deadline', error: '训练超过 90 秒。' }
          },
        },
      },
    })
    const response = await app.fetch(new Request('http://127.0.0.1' + routes.decisionProfileApi.train.href(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ formatGroup: 'CASH', batchId: 'batch', site: 'PokerStars', nickname: 'Hero' }),
    }))
    expect(response.status).toBe(504)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toEqual({ error: '训练超过 90 秒。' })
  } finally {
    storage.close()
  }
})

test('uses only the board and betting state visible at each decision', () => {
  const storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:' })
  try {
    const { hands } = importMultiFormatHands(profileHistory(0), storage.gto)
    const hand = { ...hands[0], id: 'sample' }
    const samples = extractDecisionSamples(hand)
    expect(samples.map(({ action, facing, size }) => [action, facing, size])).toEqual([
      [4, true, 3], [3, false, 1], [1, false, null], [2, true, null],
    ])
    expect(samples[0].allowed).toEqual([1, 0, 1, 0, 1])
    expect(samples[1].allowed).toEqual([0, 1, 0, 1, 0])
    const replay = JSON.parse(hand.replayJson)
    replay.board[4] = 'Tc'
    const changed = extractDecisionSamples({ ...hand, replayJson: JSON.stringify(replay) })
    expect(changed.slice(0, 3)).toEqual(samples.slice(0, 3))
    expect(changed[3].publicFeatures).not.toEqual(samples[3].publicFeatures)
  } finally {
    storage.close()
  }
})

test('fits a chronological decision model through actual hand imports and finds the supplied tell', async () => {
  const storage = createDrizzleStorageContext({
    workbenchDbPath: ':memory:', gtoDbPath: ':memory:', seedDefaults: true,
  })
  try {
    const app = createAppRouter({ storage })
    const call = (path: string, body?: object) => app.fetch(new Request('http://127.0.0.1' + path, body ? {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    } : undefined))
    const train = (body: object) => call(routes.decisionProfileApi.train.href(), body)
    const scope = { formatGroup: 'CASH', site: 'PokerStars', nickname: 'Hero' }
    const upload = await call(routes.workbenchApi.hhUpload.href(), {
      filename: 'profile-synthetic.txt',
      text: Array.from({ length: 48 }, (_, index) => profileHistory(index)).join('\n\n'),
    })
    expect(upload.status).toBe(201)
    const { batch, hands } = await upload.json()
    const identities = await call(routes.decisionProfileApi.identities.href() + '?batchId=' + batch.id)
    expect(await identities.json()).toEqual({ identities: [{ site: 'PokerStars', nickname: 'Hero', count: 48 }] })
    expect((await train({ ...scope, nickname: 'Other' })).status).toBe(404)
    expect((await train({ ...scope, formatGroup: 'invalid' })).status).toBe(400)

    const result = await train({ ...scope, batchId: batch.id })
    expect(result.status).toBe(200)
    const report: DecisionProfile = await result.json()
    expect(report.hands).toBe(48)
    expect(report.decisions).toBe(192)
    expect(report.review.nodes.find((node) => node.street === 'flop' && !node.pattern)?.focus).toMatchObject({
      action: 'bet', strength: 'strong', hits: 24, total: 24, otherHits: 0, otherTotal: 24,
    })
    expect(report.actionLines).toMatchObject({ hands: 48, ended: 0, otherHands: 0 })
    const [opening] = report.actionLines.branches
    expect(opening).toMatchObject({ street: 'preflop', actions: ['open-raise'], hands: 48, exampleIds: hands.slice(45, 48).reverse().map((hand: { id: string }) => hand.id) })
    expect(opening.next.branches.map(({ street, actions, hands }) => ({ street, actions, hands }))).toEqual([
      { street: 'flop', actions: ['c-bet'], hands: 24 },
      { street: 'flop', actions: ['check'], hands: 24 },
    ])
    const fit = report.fit!
    expect(fit.trainingHands).toBe(38)
    expect(fit.validationHands).toBe(10)
    expect(fit.validationDecisions).toBe(40)
    expect(fit.model.parameterCount).toBeLessThan(2_000)
    expect(fit.model.weights.hiddenKernel).toHaveLength(fit.model.features.length * fit.model.hiddenUnits)
    expect(fit.fullModel.logLoss).toBeLessThan(fit.publicModel.logLoss)
    expect(fit.fullModel.logLoss).toBeLessThan(fit.baseline.logLoss)
    const latest = new Set(hands.slice(38).map((hand: { id: string }) => hand.id))
    for (const example of fit.examples) {
      expect(latest.has(example.handId)).toBe(true)
      expect(example.probabilities.reduce((a, b) => a + b)).toBeCloseTo(1, 5)
    }
    expect(report.tells).toContainEqual(expect.objectContaining({
      street: 'flop', action: 'aggression',
      strong: expect.objectContaining({ hits: 24, opportunities: 24 }),
      other: expect.objectContaining({ hits: 0, opportunities: 24 }),
    }))

    const low = await call(routes.workbenchApi.hhUpload.href(), { text: profileHistory(48), filename: 'small.txt' })
    const { batch: small } = await low.json()
    const smallResult = await train({ ...scope, batchId: small.id })
    expect(smallResult.status).toBe(200)
    expect(await smallResult.json()).toMatchObject({ fit: null, hands: 1, decisions: 4, actionLines: { hands: 1 } })
  } finally {
    storage.close()
  }
}, 30_000)
