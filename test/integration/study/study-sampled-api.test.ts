import { afterAll, expect, test } from 'bun:test'

import type { FullTreePlan } from '../../../app/data/public/full-tree.ts'
import { createDrizzleStorageContext } from '../../../app/data/storage/index.ts'
import { createAppRouter } from '../../../app/router.ts'
import { routes } from '../../../app/routes.ts'

const storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:' })
const router = createAppRouter({ storage })
afterAll(() => storage.close())

test.each([
  { gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', preflop_actions: 'F-F-F-R2.5-F-C', board: 'AsKd7c' },
  { gametype: 'Spins3mGeneral_NoLimp', depth: '20', preflop_actions: '', board: '' },
])('sampled Study applies validated NashConv targets to postflop plans ($gametype)', async (spot) => {
  const query = new URLSearchParams({ ...spot, cache_policy: 'bypass', full_tree_algorithm: 'cfr_plus' })
  const request = () => router.fetch(new Request('http://127.0.0.1' + routes.workbenchApi.spotSolution.href() + '?' + query))
  const response = await request()
  expect(response.status).toBe(200)
  const { plan } = await response.json() as { plan: FullTreePlan }
  expect(plan.sampledStudy).toBe(true)
  expect(plan.trace).toMatch(/ 0 sampled_study$/)
  expect(plan.nashConvTarget).toBeUndefined()
  for (const target of ['0.002', '0', 'off']) {
    query.set('full_tree_nash_conv_target', target)
    const legacy = await request()
    expect(legacy.status).toBe(200)
    const expected = spot.board && target !== 'off' ? { ...plan, nashConvTarget: Number(target),
      trace: plan.trace.replace('sampled_study', `target_nash_conv ${target} sampled_study`) } : plan
    expect(await legacy.json()).toEqual({ plan: expected })
  }
  for (const target of ['-0.2', 'Infinity', '']) {
    query.set('full_tree_nash_conv_target', target)
    expect((await request()).status).toBe(400)
  }
})
