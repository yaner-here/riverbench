import { expect, test } from 'bun:test'

import type { DecisionProfile } from '../app/actions/analyze/public/decision-profile-types.ts'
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
    expect(await smallResult.json()).toMatchObject({ fit: null, hands: 1, decisions: 4 })
  } finally {
    storage.close()
  }
}, 30_000)
