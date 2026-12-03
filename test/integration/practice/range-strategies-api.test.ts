import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { handClass, parseRange } from '../../../app/data/public/poker.js'
import { strategyRangeActions, strategyRangeText } from '../../../app/data/public/range-strategies.ts'
import { createDrizzleStorageContext } from '../../../app/data/storage/index.ts'
import { createAppRouter } from '../../../app/router.ts'

const origin = 'http://127.0.0.1'
const strategiesPath = '/poker/practice/range-strategies/'
const input = {
  name: 'Weighted BTN opener',
  gametype: 'Cash6mGeneral_6mNL50R50',
  depth: '100',
  spotId: 'btn-rfi',
  grid: { AKs: { 'R2.5': 0.4, C: 0.6 }, AA: { RAI: 1 } },
}

async function register(app: ReturnType<typeof createAppRouter>, email: string) {
  const response = await app.fetch(new Request(origin + '/auth/register/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, displayName: email.split('@')[0], password: 'test-password' }),
  }))
  expect(response.status).toBe(201)
  const session = response.headers.getSetCookie().find((cookie) => cookie.startsWith('rw_session='))?.split(';')[0]
  expect(session).toBeDefined()
  return session!
}

function send(app: ReturnType<typeof createAppRouter>, cookie: string, path: string, method = 'GET', body?: object) {
  return app.fetch(new Request(origin + path, {
    method,
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }))
}

test('range strategies persist across SQLite reopen, update by ID, and stay private to their owner', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rw-range-strategies-'))
  const options = { workbenchDbPath: join(dir, 'workbench.sqlite'), gtoDbPath: ':memory:', seedDefaults: true }
  let storage = createDrizzleStorageContext(options)
  try {
    const app = createAppRouter({ storage })
    const owner = await register(app, 'strategy-owner@example.test')
    const other = await register(app, 'strategy-other@example.test')

    const response = await send(app, owner, strategiesPath, 'POST', input)
    expect(response.status).toBe(201)
    const created = await response.json()
    expect(created).toMatchObject(input)
    expect(created.id).toEqual(expect.any(String))
    expect(created.createdAt).toEqual(expect.any(Number))

    const path = `${strategiesPath}${encodeURIComponent(created.id)}/`
    expect(await (await send(app, other, strategiesPath)).json()).toEqual({ results: [] })
    expect((await send(app, other, path, 'PATCH', { name: 'Not the owner' })).status).toBe(404)

    const edit = { name: 'Weighted BTN opener revised', grid: { AKs: { 'R2.5': 0.35, C: 0.65 }, AA: { RAI: 1 } } }
    const updated = await send(app, owner, path, 'PATCH', edit)
    expect(updated.status).toBe(200)
    const revised = await updated.json()
    expect(revised.updatedAt).toBeGreaterThanOrEqual(created.updatedAt)
    expect({ ...revised, updatedAt: created.updatedAt }).toEqual({ ...created, ...edit })

    storage.close()
    storage = createDrizzleStorageContext(options)
    const reopenedApp = createAppRouter({ storage })
    expect(await (await send(reopenedApp, owner, strategiesPath)).json()).toEqual({ results: [revised] })
    expect(await (await send(reopenedApp, other, strategiesPath)).json()).toEqual({ results: [] })
  } finally {
    storage.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('weighted strategy import uses the selected action probabilities in matrix order', () => {
  const grid = {
    QJs: { Check: 0.5 },
    AKs: { F: 0.1, 'R2.5': 0.4, B75: 0.1, RAI: 0.1, C: 0.1, X: 0.2 },
    AA: { F: 1 },
  }
  expect(strategyRangeActions(grid)).toEqual(['continue', 'raise', 'call', 'check'])
  const continued = strategyRangeText(grid, 'continue')
  expect(continued.split(',').map((token) => token.split(':')[0])).toEqual(['AKs', 'QJs'])

  const weights = (range: string) => Object.fromEntries(parseRange(range).map(({ a, b, w }) => [handClass(a, b), w]))
  expect(weights(continued)).toEqual({ AKs: 0.9, QJs: 0.5 })
  expect(weights(strategyRangeText(grid, 'raise'))).toEqual({ AKs: 0.6 })
  expect(weights(strategyRangeText(grid, 'call'))).toEqual({ AKs: 0.1 })
  expect(weights(strategyRangeText(grid, 'check'))).toEqual({ AKs: 0.2, QJs: 0.5 })
  expect(strategyRangeActions({ AA: { F: 1 } })).toEqual([])
})

test('range strategy writes reject illegal grid keys and frequencies while preserving the saved strategy', async () => {
  const storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:' })
  try {
    const app = createAppRouter({ storage })
    const owner = await register(app, 'strategy-validation@example.test')
    const accepted = await send(app, owner, strategiesPath, 'POST', {
      ...input, grid: { AKo: { 'R2.5': 0.3, C: 0.6, F: 0.1 }, AA: { X: 1 }, '22': { F: 1 } },
    })
    expect(accepted.status).toBe(201)
    const saved = await accepted.json()

    for (const grid of [
      { AAo: { C: 1 } },
      { AKs: { Garbage: 1 } },
      { AKs: { C: -0.1 } },
      { AKs: { C: 1.1 } },
      { AKs: { C: '0.4' } },
      { AKs: { 'R2.5': 0.7, C: 0.4 } },
    ]) {
      expect((await send(app, owner, strategiesPath, 'POST', { ...input, grid })).status).toBe(400)
      expect((await send(app, owner, `${strategiesPath}${saved.id}/`, 'PATCH', { grid })).status).toBe(400)
    }
    expect(await (await send(app, owner, strategiesPath)).json()).toEqual({ results: [saved] })
  } finally {
    storage.close()
  }
})
