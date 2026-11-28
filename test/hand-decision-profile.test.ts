import { expect, test } from 'bun:test'

import type { DecisionProfile } from '../app/data/public/decision-profile-types.ts'
import { buildActionLines } from '../app/data/decision-profile-lines.ts'
import { extractDecisionSamples } from '../app/data/decision-profile-samples.ts'
import { importMultiFormatHands } from '../app/data/hand-history-importer.ts'
import { createDrizzleStorageContext } from '../app/data/storage/index.ts'
import { createAppRouter } from '../app/router.ts'
import { routes } from '../app/routes.ts'
import { SAMPLE_POKERSTARS_HAND } from './fixtures/sample-hand-history.ts'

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
  expect(raise).toMatchObject({ actions: ['raise'], hands: 9, exampleId: 'continue' })
  expect(raise.next).toMatchObject({ hands: 9, ended: 1, otherHands: 1 })
  expect(raise.next.branches).toHaveLength(6)
  const [checkCall] = raise.next.branches
  expect(checkCall).toMatchObject({ actions: ['check', 'call'], hands: 2, exampleId: 'continue' })
  expect(checkCall.next).toMatchObject({ hands: 2, ended: 1, branches: [{ street: 'turn', hands: 1 }] })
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
    expect(report.actionLines).toMatchObject({ hands: 48, ended: 0, otherHands: 0 })
    const [opening] = report.actionLines.branches
    expect(opening).toMatchObject({ street: 'preflop', actions: ['raise'], hands: 48, exampleId: hands[47].id })
    expect(opening.next.branches.map(({ street, actions, hands }) => ({ street, actions, hands }))).toEqual([
      { street: 'flop', actions: ['bet'], hands: 24 },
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
