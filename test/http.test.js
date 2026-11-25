import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { normalize, solve, version } from '../app/data/solver.js'

const project = join(import.meta.dir, '..')

function resolvedImports(sourceText, scriptUrl) {
  return [...sourceText.matchAll(/\bfrom\s*["']([^"']+)["']/g)].map((m) => {
    try {
      return new URL(m[1], scriptUrl).pathname
    } catch {
      return m[1]
    }
  })
}

async function materializeStudyDependencies(app, tmp) {
  const study = join(tmp, 'actions', 'study', 'public')
  const ui = join(tmp, 'ui', 'public')
  await mkdir(study, { recursive: true })
  await mkdir(ui, { recursive: true })
  for (const [url, destination] of [
    ['/assets/app/actions/study/public/range-export.ts', join(study, 'range-export.ts')],
    ['/assets/app/ui/public/settings-hotkeys.ts', join(ui, 'settings-hotkeys.ts')],
  ]) {
    const response = await fetch(app.url + url)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('javascript')
    await Bun.write(destination, await response.text())
  }
  return study
}

async function start(db, envOverrides = {}) {
  const p = Bun.spawn([process.execPath, 'server.ts', '--port', '0'], {
    stdout: 'pipe',
    stderr: 'pipe',
    cwd: project,
    env: { ...process.env, GTO_DB: db, ...envOverrides },
  })
  const reader = p.stdout.getReader()
  let output = ''
  const maxWait = new Promise((_, rej) => {
    const timer = setTimeout(() => rej(Error('Local server startup timed out')), 5000)
    timer.unref()
  })
  try {
    while (!output.includes('\n')) {
      const r = await Promise.race([reader.read(), maxWait])
      if (r.done) throw Error('Local server exited: ' + (await new Response(p.stderr).text()))
      output += new TextDecoder().decode(r.value)
    }
    const url = output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
    if (!url) throw Error('Missing listening address')
    return {
      url,
      stop: async () => {
        p.kill()
        await p.exited
      },
    }
  } catch (e) {
    p.kill()
    throw e
  } finally {
    reader.releaseLock()
  }
}

test(
  'loopback web app, bad input, COP protection, node-lock cache isolation and persistence across restart',
  async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'rw-http-'))
    const path = join(tmp, 'research.sqlite')
    let app = null
    try {
      app = await start(path)
      const { url } = app
      for (const [assetPath, type] of [
        ['/', 'text/html'],
        ['/favicon.svg', 'image/svg+xml'],
        ['/assets/app/ui/public/styles/workbench.css', 'text/css'],
        ['/assets/app/ui/public/styles/base.css', 'text/css'],
        ['/assets/app/data/public/poker.js', 'javascript'],
        ['/assets/app/data/public/history.js', 'javascript'],
        ['/assets/app/actions/analyze/public/analysis-stats.js', 'javascript'],
        ['/assets/app/actions/analyze/public/analysis-uploads.ts', 'javascript'],
        ['/assets/app/actions/public/entry.ts', 'javascript'],
        ['/assets/app/actions/public/workbench.js', 'javascript'],
      ]) {
        const r = await fetch(url + assetPath)
        expect(r.status).toBe(200)
        expect(r.headers.get('content-type')).toContain(type)
        expect((await r.text()).length).toBeGreaterThan(50)
      }
      const health = await fetch(url + '/api/health')
      expect((await health.json()).local).toBe(true)
      const post = (route, data, headers = {}) =>
        fetch(app.url + '/api/' + route, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify(data),
        })
      const cfg = {
        board: 'As Kd 7c 4h 2s',
        pot: 20,
        stack: 35,
        bet: 15,
        oop: 'AKs AKo AQs AJs 77 44 22 QQ JJ QJs',
        ip: 'AKs AKo AQo ATs 77 44 KK KQs QQ JTs QJs',
        iterations: 1600,
      }
      let r = await post('solve', { ...cfg, board: 'As As Kd 7c 2s' })
      expect(r.status).toBe(400)
      r = await post('solve', cfg, { Origin: 'https://example.com' })
      expect(r.status).toBe(403)
      r = await post('solve', cfg, { 'Sec-Fetch-Site': 'cross-site' })
      expect(r.status).toBe(403)
      r = await post('solve', cfg)
      expect(r.status).toBe(200)
      const first = await r.json()
      expect(first.cacheHit).toBe(false)
      expect(first.matchups).toBe(1552)
      expect(first.nashConv).toBeLessThan(0.03)
      const lockCfg = { ...cfg, lock: { node: 'oop', freq: 0.72 } }
      const locked = await (await post('solve', lockCfg)).json()
      expect(locked.cacheHit).toBe(false)
      expect(locked.nodes[0].frequency).toBeCloseTo(0.72)
      await app.stop()
      app = null
      app = await start(path)
      expect(await (await post('solve', cfg)).json()).toEqual({ ...first, cacheHit: true })
      expect(await (await post('solve', lockCfg)).json()).toEqual({ ...locked, cacheHit: true })
      const eq = await (
        await post('equity', { hero: '2s 3s', villain: '4s 5s', board: 'Ks Kh Kd Kc As' })
      ).json()
      expect(eq.equity).toBe(0.5)
      expect(await (await post('icm', { stacks: [50, 50], payouts: [100, 0] })).json()).toEqual({
        awards: [50, 50],
      })
    } finally {
      if (app) await app.stop()
      await rm(tmp, { recursive: true, force: true })
    }
  },
  25000,
)

test(
  'Practice loads its colocated Remix asset and resolves shared poker module without public copies',
  async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'rw-practice-assets-'))
    let app = null
    const modulePath = '/assets/app/actions/practice/public/practice.js'
    try {
      app = await start(join(tmp, 'research.sqlite'))
      const response = await fetch(app.url + modulePath)
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toContain('javascript')
      const emitted = await response.text()
      const specifier = emitted.match(/from\s*["']([^"']*poker\.js)["']/)?.[1]
      expect(specifier).toBeDefined()
      const pokerURL = new URL(specifier, response.url)
      expect(pokerURL.pathname).toBe('/assets/app/data/public/poker.js')
      const poker = await fetch(pokerURL)
      expect(poker.status).toBe(200)
      expect(poker.headers.get('content-type')).toContain('javascript')
      const pokerFile = join(tmp, 'practice-poker.mjs')
      const moduleFile = join(tmp, 'practice.mjs')
      await Bun.write(pokerFile, await poker.text())
      await Bun.write(moduleFile, emitted.replace(specifier, './practice-poker.mjs'))
      const { mountPractice, makePracticeBoard, readRiverStudyOrigin, resolveRiverStudyNode } =
        await import(moduleFile)
      expect(typeof mountPractice).toBe('function')
      expect(
        makePracticeBoard('As Kd 7c', 'flop', 'Qh Js', () => {
          throw Error('Fixed board drew again')
        }),
      ).toBe('As Kd 7c')
      const post = async (cfg) =>
        await (
          await fetch(app.url + '/api/solve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(cfg),
          })
        ).json()
      const config = {
        street: 'river',
        board: '9c 8s 7h 3d 2c',
        position: 'CO',
        pot: 12.5,
        stack: 33,
        bet: 6.25,
        iterations: 37,
        oop: 'AsAc QhQc:0.4',
        ip: 'JsJc KhKc:0.8',
        lock: null,
      }
      const result = await post(config)
      const saved = JSON.stringify({
        kind: 'classic-custom-river-v1',
        version: result.version,
        nodeId: 'ipFacingBet',
        config,
      })
      const origin = readRiverStudyOrigin(JSON.parse(saved))
      const second = await post(origin.config)
      expect(second.cacheHit).toBe(true)
      expect(resolveRiverStudyNode(origin, second)).toEqual(
        result.nodes.find((n) => n.id === 'ipFacingBet'),
      )
      expect(resolveRiverStudyNode(origin, await post({ ...config, bet: 7.25 }))).toBeNull()
      const workbenchUrl = app.url + '/assets/app/actions/public/workbench.js'
      const workbenchSource = await (await fetch(workbenchUrl)).text()
      const workbenchImports = resolvedImports(workbenchSource, workbenchUrl)
      expect(workbenchImports).toContain(modulePath)
      expect(workbenchSource).toMatch(/onRestoreStudy:\s*restoreStudyOrigin/)
      const tablePath = '/assets/app/actions/study/public/study-table.js'
      expect(workbenchImports).toContain(tablePath)
      const tableAsset = await fetch(app.url + tablePath)
      expect(tableAsset.status).toBe(200)
      expect(tableAsset.headers.get('content-type')).toContain('javascript')
      expect(await tableAsset.text()).toContain('classicTableState')
      for (const denied of [
        '/practice.js',
        '/poker.js',
        '/app.js',
        '/assets/app/actions/practice/controller.tsx',
        '/assets/app/actions/practice/public/not-allowed.js',
      ]) {
        expect((await fetch(app.url + denied)).status).toBe(404)
      }
    } finally {
      if (app) await app.stop()
      await rm(tmp, { recursive: true, force: true })
    }
  },
  10000,
)

test('Analyze Stats uses its colocated Remix asset and retains named cohorts', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'rw-analysis-stats-assets-'))
  let app = null
  const modulePath = '/assets/app/actions/analyze/public/analysis-stats.js'
  const persisted = new Map()
  const storage = () => ({
    getItem: (key) => persisted.get(key),
    setItem: (key, value) => persisted.set(key, value),
  })
  const hands = [
    {
      id: 'selected',
      analysis: {
        position: 'IP',
        status: 'graded',
        resultBB: 3,
        loss: 2,
        streetActions: { river: ['call'] },
        decisions: [{ street: 'river', action: 'call', loss: 2 }],
      },
    },
    {
      id: 'other-position',
      analysis: {
        position: 'OOP',
        status: 'graded',
        resultBB: -10,
        loss: 4,
        streetActions: { river: ['call'] },
      },
    },
  ]
  try {
    app = await start(join(tmp, 'research.sqlite'))
    const response = await fetch(app.url + modulePath)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('javascript')
    const emitted = await response.text()
    const moduleFile = join(tmp, 'analysis-stats.mjs')
    await Bun.write(moduleFile, emitted)
    const { analysisHandsCsv, createAnalysisStats, matchAnalysisHands, summarizeAnalysisStats } =
      await import(moduleFile)
    createAnalysisStats(storage).save('IP calls', {
      analysisPosition: 'IP',
      analysisAction: 'call',
    })
    const active = createAnalysisStats(storage).active()
    expect(active).toMatchObject({ analysisPosition: 'IP', analysisAction: 'call' })
    const cohort = matchAnalysisHands(hands, active, () => [])
    expect(cohort.map((hand) => hand.id)).toEqual(['selected'])
    expect(summarizeAnalysisStats(cohort, active.analysisAction)).toMatchObject({
      matched: 1,
      netCount: 1,
      netBB: 3,
      scoredCount: 1,
      wholeLossBB: 2,
      riverDecision: { count: 1, lossBB: 2 },
    })
    expect(analysisHandsCsv(cohort)).toContain('1,graded,IP,,,3,2,river-cfr')
    const workbenchUrl = app.url + '/assets/app/actions/public/workbench.js'
    const client = await (await fetch(workbenchUrl)).text()
    expect(resolvedImports(client, workbenchUrl)).toContain(modulePath)
    expect(client).toContain('renderAnalysisCsvExport(filtered)')
    for (const denied of [
      '/analysis-stats.js',
      '/assets/app/actions/analyze/controller.tsx',
      '/assets/app/actions/analyze/public/not-allowed.js',
    ]) {
      expect((await fetch(app.url + denied)).status).toBe(404)
    }
  } finally {
    if (app) await app.stop()
    await rm(tmp, { recursive: true, force: true })
  }
}, 10000)

test(
  'street pipeline and matchable imported hand produce truthful policy and EV over app HTTP',
  async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'rw-streets-'))
    let app = null
    try {
      app = await start(join(tmp, 'research.sqlite'))
      const post = async (route, payload) => {
        const r = await fetch(app.url + '/api/' + route, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        expect(r.status).toBe(200)
        return r.json()
      }
      const ranges = {
        oop: 'AsKd QsJs',
        ip: 'AhQc 7s7d',
        position: 'BTN',
        pot: 6,
        stack: 97,
        bet: 3,
        samples: 32,
        iterations: 600,
      }
      for (const [street, board] of [
        ['preflop', ''],
        ['flop', '7c 4h 2s'],
        ['turn', '7c 4h 2s Jd'],
        ['river', '7c 4h 2s Jd Ac'],
      ]) {
        const model = await post(street === 'river' ? 'solve' : 'study', { ...ranges, street, board })
        expect(model.street).toBe(street)
        expect(model.cfg.board).toBe(board)
        expect(model.nodes[0].hands.some((h) => h.combo === 'AsKd')).toBe(true)
        expect(model.nodes[0].hands.every((h) => h.equity >= 0 && h.equity <= 1)).toBe(true)
        if (street === 'river') expect(model.nashConv).toBeLessThan(0.1)
        else {
          expect(model.nashConv).toBeNull()
          expect(model.provenance).toContain('非 GTO')
        }
      }
      const sample = await (await fetch(app.url + '/api/analyze-sample')).json()
      const good = await post('analyze', { ...sample, text: sample.text + '\n' + sample.text })
      expect(good.summary).toMatchObject({ handCount: 1, duplicateCount: 1, graded: 1 })
      const row = good.hands[0].analysis
      expect(row.status).toBe('graded')
      expect(row.position).toBe('IP')
      expect(row.pot).toBe(6)
      expect(row.finalPotBB).toBe(12)
      expect(row.resultBB).toBe(6)
      expect(row.bet).toBe(3)
      expect(row.decisions[0].node).toBe('ipFacingBet')
      const bad = await post('analyze', {
        ...sample,
        ip: 'QsJs',
        text: sample.text
          .replaceAll('As Kd', 'Qs Js')
          .replaceAll('Hero collected $12', 'Villain collected $12')
          .replace('showed [Qs Js] and won ($12)', 'showed [Qs Js] and lost')
          .replace('showed [Ah Qc] and lost', 'showed [Ah Qc] and won ($12)'),
        oop: 'AhQc',
      })
      const rejected = await post('analyze', { ...sample, ip: '2h3h' })
      expect(rejected.hands[0].analysis.status).toBe('unsupported')
      expect(rejected.hands[0].analysis.loss).toBeUndefined()
      expect(bad.hands[0].analysis.status).toBe('graded')
      expect(bad.hands[0].analysis.decisions[0].ev).toBe(-6)
      expect(bad.hands[0].analysis.decisions[0].bestEv).toBe(-3)
      expect(bad.hands[0].analysis.loss).toBe(3)
      const jointConfig = { ...sample, model: 'turn-river', oop: 'AhQc', ip: 'AsKd', iterations: 80 }
      const joint = await post('analyze', jointConfig)
      expect(joint.hands[0].analysis).toMatchObject({
        status: 'graded',
        model: 'turn-river',
        turnPot: 6,
        turnStack: 97,
      })
      expect(joint.hands[0].analysis.decisions.map((d) => d.street)).toEqual(['turn', 'river'])
      const mismatch = await post('analyze', { ...jointConfig, bet: 4 })
      expect(mismatch.hands[0].analysis).toMatchObject({
        status: 'unsupported',
        reason: expect.stringContaining('河牌实录动作或尺寸'),
      })
      expect(mismatch.hands[0].analysis.decisions).toBeUndefined()
    } finally {
      if (app) await app.stop()
      await rm(tmp, { recursive: true, force: true })
    }
  },
  10000,
)

test(
  'multi-size river endpoint reports valid raise actions and reuses the same local cache',
  async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'rw-tree-'))
    let app = null
    try {
      app = await start(join(tmp, 'research.sqlite'))
      const assetPath = '/assets/app/actions/study/public/tree-study.ts'
      const asset = await fetch(app.url + assetPath)
      expect(asset.status).toBe(200)
      expect(asset.headers.get('content-type')).toContain('javascript')
      const source = await asset.text()
      const study = await materializeStudyDependencies(app, tmp)
      const moduleFile = join(study, 'served-tree-study.mjs')
      await Bun.write(
        moduleFile,
        source
          .replace(
            '/assets/app/actions/study/public/range-export.ts',
            './range-export.ts',
          )
          .replace(
            '/assets/app/ui/public/settings-hotkeys.ts',
            '../../../ui/public/settings-hotkeys.ts',
          ),
      )
      const module = await import(moduleFile)
      expect(typeof module.mountTreeStudy).toBe('function')
      expect(typeof module.showMatrixActionEV).toBe('function')
      const workbenchUrl = app.url + '/assets/app/actions/public/workbench.js'
      expect(resolvedImports(await (await fetch(workbenchUrl)).text(), workbenchUrl)).toContain(
        assetPath,
      )
      for (const denied of [
        '/tree-study.js',
        '/assets/app/data/solver-tree.js',
        '/assets/app/data/river-tree.js',
      ]) {
        expect((await fetch(app.url + denied)).status).toBe(404)
      }
      const cfg = {
        board: 'As Kd 7c 4h 2s',
        pot: 20,
        stack: 40,
        betSizes: [8, 14],
        raiseSizes: [18, 27, 40],
        maxRaises: 2,
        oop: 'AhKh 7s7d QsJs',
        ip: 'AdKc 4s4d QsTs',
        iterations: 600,
      }
      async function request(data) {
        const r = await fetch(app.url + '/api/solve-tree', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        })
        return [r.status, await r.json()]
      }
      const [status, first] = await request(cfg)
      expect(status).toBe(200)
      expect(first.nodes[0].actions.map((a) => a.key)).toEqual(['check', 'bet:8', 'bet:14'])
      expect(first.nodes.some((n) => n.actions.some((a) => a.key === 'raise:27'))).toBe(true)
      expect(first.cacheHit).toBe(false)
      expect((await request(cfg))[1].cacheHit).toBe(true)
      const [lockStatus, fixed] = await request({
        ...cfg,
        locks: [{ node: 'r', combo: 'AhKh', frequencies: [0.3, 0.6, 0.1] }],
      })
      expect(lockStatus).toBe(200)
      expect(fixed.cacheHit).toBe(false)
      expect(fixed.nodes[0].hands.find((h) => h.combo === 'AhKh').frequencies[1]).toBeCloseTo(
        0.6,
        12,
      )
      expect(
        (
          await request({
            ...cfg,
            locks: [{ node: 'r', combo: 'AhKh', frequencies: [0.4, 0.6] }],
          })
        )[0],
      ).toBe(400)
    } finally {
      if (app) await app.stop()
      await rm(tmp, { recursive: true, force: true })
    }
  },
  10000,
)

test(
  'real turn-river API ignores synthetic-deck overrides, preserves called chips, and caches across identical configs',
  async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'rw-turn-'))
    let app = null
    try {
      app = await start(join(tmp, 'research.sqlite'))
      const cfg = {
        board: 'As Kd 7c 4h',
        pot: 12,
        stack: 30,
        oop: 'AhKh 7s7d QsJs',
        ip: 'AdKc 4s4d QhJh',
        turnBets: [6],
        riverBets: [8],
        iterations: 120,
      }
      async function post(data) {
        const r = await fetch(app.url + '/api/solve-turn', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        })
        return [r.status, await r.json()]
      }
      const [status, r] = await post({ ...cfg, riverDeck: [2] })
      expect(status).toBe(200)
      expect(r.riverCandidates).toBe(48)
      expect(r.legalRiversPerMatchup).toEqual({ min: 44, max: 44 })
      const by = new Map(r.nodes.map((n) => [n.id, n]))
      const root = by.get(r.root)
      const bet = by.get(root.actions.find((a) => a.key === 'bet:6').child)
      const chance = by.get(bet.actions.find((a) => a.key === 'call').child)
      expect(chance.kind).toBe('chance')
      expect(chance.pot).toBe(24)
      expect(chance.stack).toBe(24)
      const next = by.get(chance.actions.find((x) => x.frequency > 0).child)
      expect(next.street).toBe('river')
      expect(next.kind).toBe('decision')
      expect(next.invested).toEqual([6, 6])
      expect(next.actions.some((a) => a.key === 'bet:8')).toBe(true)
      expect(r.cacheHit).toBe(false)
      expect((await post(cfg))[1].cacheHit).toBe(true)
      expect((await post({ ...cfg, board: 'As As 7c 4h' }))[0]).toBe(400)
      const modulePath = '/assets/app/actions/study/public/turn-study.js'
      const moduleResponse = await fetch(app.url + modulePath)
      expect(moduleResponse.status).toBe(200)
      expect(moduleResponse.headers.get('content-type')).toContain('javascript')
      const emitted = await moduleResponse.text()
      const specifier = emitted.match(/from\s*["']([^"']*\/tree-study\.ts)["']/)?.[1]
      expect(specifier).toBeDefined()
      const sourceURL = new URL(specifier, moduleResponse.url)
      expect(sourceURL.pathname).toBe('/assets/app/actions/study/public/tree-study.ts')
      const shared = await fetch(sourceURL)
      expect(shared.status).toBe(200)
      const study = await materializeStudyDependencies(app, tmp)
      const treeFile = join(study, 'tree-study.mjs')
      const turnFile = join(study, 'turn-study.mjs')
      await Bun.write(
        treeFile,
        (await shared.text())
          .replace('/assets/app/actions/study/public/range-export.ts', './range-export.ts')
          .replace(
            '/assets/app/ui/public/settings-hotkeys.ts',
            '../../../ui/public/settings-hotkeys.ts',
          ),
      )
      await Bun.write(turnFile, emitted.replace(specifier, './tree-study.mjs'))
      const exported = await import(turnFile)
      expect(typeof exported.mountTurnStudy).toBe('function')
      const workbenchUrl = app.url + '/assets/app/actions/public/workbench.js'
      expect(resolvedImports(await (await fetch(workbenchUrl)).text(), workbenchUrl)).toContain(
        modulePath,
      )
      for (const denied of [
        '/turn-study.js',
        '/assets/app/data/solver-turn.js',
        '/assets/app/data/turn-posterior.js',
      ]) {
        expect((await fetch(app.url + denied)).status).toBe(404)
      }
    } finally {
      if (app) await app.stop()
      await rm(tmp, { recursive: true, force: true })
    }
  },
  10000,
)

test(
  'path-conditioned posterior API keeps compatible pairs, supports a filtered trace and full sampling',
  async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'rw-posterior-'))
    let app = null
    try {
      app = await start(join(tmp, 'research.sqlite'))
      async function post(route, data) {
        const r = await fetch(app.url + '/api/' + route, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        })
        expect(r.status).toBe(200)
        return r.json()
      }
      const config = {
        board: 'As Kd 7c 4h',
        pot: 12,
        stack: 30,
        oop: 'AhKh QsJs',
        ip: 'AdKc QhJh',
        turnBets: [6],
        riverBets: [8],
        iterations: 100,
      }
      const solution = await post('solve-turn', config)
      const nodes = new Map(solution.nodes.map((n) => [n.id, n]))
      const bet = nodes.get(nodes.get(solution.root).actions.find((a) => a.key === 'bet:6').child)
      const call = nodes.get(bet.actions.find((a) => a.key === 'call').child)
      const arc = call.actions.find((a) => a.card === 'Ah')
      const result = await post('turn-posterior', {
        config,
        nodeId: arc.child,
        pair: { oop: 'AhKh', ip: 'QhJh' },
        oop: 'QsJs',
        sample: 0.99,
        limit: 1,
      })
      expect(result.reach).toBeCloseTo(nodes.get(arc.child).reach, 12)
      expect(result.path.map((a) => a.key)).toEqual(['bet:6', 'call', 'deal:Ah'])
      expect(result.traced.steps.at(-1).factor).toBe(0)
      expect(result.traced.steps.at(-1).reason).toBe('blocked-card')
      expect(result.sampled.oop).toBe('QsJs')
      expect(result.rows[0].oop).toBe('QsJs')
      expect(result.marginals.oop.find((x) => x.combo === 'QsJs').probability).toBeCloseTo(1, 12)
      expect(result.marginals.ip.reduce((x, m) => x + m.probability, 0)).toBeCloseTo(1, 12)
      expect(
        (await fetch(app.url + '/assets/app/actions/practice/public/turn-session-engine.js'))
          .status,
      ).toBe(200)
      expect(
        (await fetch(app.url + '/assets/app/actions/practice/public/turn-session-ui.js')).status,
      ).toBe(200)
    } finally {
      if (app) await app.stop()
      await rm(tmp, { recursive: true, force: true })
    }
  },
  10000,
)

test(
  'Remix native SSR routes, hydration, native CSS layers and asset boundary work on direct GET',
  async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'rw-remix-http-'))
    let app = null
    try {
      app = await start(join(tmp, 'research.sqlite'))
      for (const [routePath, page, sub] of [
        ['/', 'study', ''],
        ['/play', 'home', ''],
        ['/study/reports', 'study', 'reports'],
        ['/practice/sessions', 'practice', 'sessions'],
        ['/analyze/uploads', 'analyze', 'uploads'],
        ['/tools', 'tools', ''],
      ]) {
        const r = await fetch(app.url + routePath)
        const html = await r.text()
        expect(r.status).toBe(200)
        expect(html).toContain('data-initial-page="' + page + '"')
        expect(html).toContain('data-initial-subpage="' + sub + '"')
        expect(html).toContain('rel="stylesheet" href="/assets/app/ui/public/styles/workbench.css"')
        expect(html).toContain('id="rmx-data"')
        expect(html).toContain('/assets/app/ui/public/navigation.tsx')
        expect(html).toContain('/assets/app/actions/public/entry.ts')
        if (page === 'analyze') {
          expect(html).toContain('id="analysisModel"')
          expect(html).toContain('<option value="turn-river">')
          expect(html).toContain('id="analysisTurnBet"')
        }
        const nonce = r.headers.get('Content-Security-Policy')?.match(/'nonce-([^']+)'/)?.[1]
        expect(nonce?.length ?? 0).toBeGreaterThan(15)
        expect(html).toMatch(
          new RegExp('type="importmap" nonce="' + nonce.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"'),
        )
        expect(r.headers.get('X-Content-Type-Options')).toBe('nosniff')
      }
      const rootCss = await (
        await fetch(app.url + '/assets/app/ui/public/styles/workbench.css')
      ).text()
      expect(rootCss).toContain('.min-h-screen')
      const baseCss = await (await fetch(app.url + '/assets/app/ui/public/styles/base.css')).text()
      expect(baseCss).toMatch(
        /@media\s*\(min-width:\s*1100px\)\s*\{\s*(?:[^{}]+\{[^{}]*\}\s*)*?#studyClassic\[data-compact-matrix\]:not\(\[hidden\]\)\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*59fr\)\s*minmax\(0,\s*41fr\)/,
      )
      expect(baseCss).toMatch(
        /#studyClassic\[data-compact-matrix\]\s*#studyBody\s*>\s*\.matrix\s*\{[^}]*width:\s*100%/,
      )
      const navCss = await (
        await fetch(app.url + '/assets/app/ui/public/styles/navigation.css')
      ).text()
      expect(navCss).toContain('.rwn-overlay')
      const client = await fetch(app.url + '/assets/app/ui/public/navigation.tsx')
      expect(client.status).toBe(200)
      expect(client.headers.get('Content-Type')).toContain('javascript')
      expect((await client.text()).includes('workbench:navigate')).toBe(true)
      for (const denied of [
        '/assets/app/actions/api/controller.ts',
        '/assets/app/actions/controller.tsx',
        '/assets/app/router.ts',
        '/assets/app/data/solver.js',
        '/assets/app/data/solve-cache.ts',
        '/index.html',
        '/study/not-a-section',
        '/api/missing',
      ]) {
        expect((await fetch(app.url + denied)).status).toBe(404)
      }
    } finally {
      if (app) await app.stop()
      await rm(tmp, { recursive: true, force: true })
    }
  },
  15000,
)

test('production mode serves fingerprinted immutable assets without a build step', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'rw-prod-assets-'))
  let app = null
  try {
    app = await start(join(tmp, 'research.sqlite'), { NODE_ENV: 'production' })
    const home = await fetch(app.url + '/')
    expect(home.status).toBe(200)
    const html = await home.text()
    const cssHref = html.match(/rel="stylesheet" href="([^"]+)"/)?.[1]
    expect(cssHref).toMatch(
      /^\/assets\/app\/ui\/public\/styles\/workbench\.@[A-Za-z0-9_-]+\.css$/,
    )
    const cssRes = await fetch(app.url + cssHref)
    expect(cssRes.status).toBe(200)
    expect(cssRes.headers.get('Cache-Control')).toContain('immutable')
  } finally {
    if (app) await app.stop()
    await rm(tmp, { recursive: true, force: true })
  }
}, 10000)

test(
  'legacy TEXT and compressed BLOB solver cache entries survive server restarts',
  async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'rw-remix-migrate-'))
    let app = null
    try {
      const db = join(tmp, 'research.sqlite')
      const setup = {
        board: 'As Kd 7c 4h 2s',
        pot: 20,
        stack: 30,
        bet: 7,
        oop: 'AhKh',
        ip: 'AdKc',
        iterations: 20,
      }
      const next = { ...setup, bet: 8 }
      const cfg = normalize(setup)
      const legacy = solve(cfg)
      const legacyPayload = JSON.stringify(legacy)
      const oldKey = new Bun.CryptoHasher('sha256')
        .update(JSON.stringify([version, cfg]))
        .digest('hex')
      const oldDb = new Database(db)
      try {
        oldDb.exec('CREATE TABLE solves (k TEXT PRIMARY KEY, result TEXT NOT NULL, at INTEGER NOT NULL);')
        oldDb.query('INSERT INTO solves VALUES (?1,?2,?3)').run(oldKey, legacyPayload, 123)
      } finally {
        oldDb.close()
      }

      const post = async (body) =>
        (
          await fetch(app.url + '/api/solve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          })
        ).json()
      app = await start(db)
      expect(await post(setup)).toEqual({ ...legacy, cacheHit: true })
      const fresh = await post(next)
      expect(fresh.cacheHit).toBe(false)
      await app.stop()
      app = null

      const mixed = new Database(db, { readonly: true })
      try {
        const text = mixed
          .query('SELECT typeof(result) AS storage,result,at FROM solves WHERE k=?1')
          .get(oldKey)
        expect(text).toEqual({ storage: 'text', result: legacyPayload, at: 123 })
        const blob = mixed
          .query("SELECT result,length(result) AS size FROM solves WHERE typeof(result)='blob'")
          .get()
        const raw = JSON.stringify(solve(normalize(next)))
        expect(blob.size).toBeLessThan(Buffer.byteLength(raw))
        expect(new TextDecoder().decode(Bun.zstdDecompressSync(blob.result))).toBe(raw)
      } finally {
        mixed.close()
      }

      app = await start(db)
      expect(await post(setup)).toEqual({ ...legacy, cacheHit: true })
      expect(await post(next)).toEqual({ ...fresh, cacheHit: true })
    } finally {
      if (app) await app.stop()
      await rm(tmp, { recursive: true, force: true })
    }
  },
  15000,
)

test(
  'fixed three-street study endpoint solves a standard deck, caches the projection and rejects overrides',
  async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'rw-flop-sample-'))
    const db = join(tmp, 'sample.sqlite')
    let app
    try {
      app = await start(db)
      const post = (data, headers = {}) =>
        fetch(app.url + '/api/solve-flop-sample', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify(data),
        })
      for (const bad of [
        { runoutDeck: [1, 2] },
        { board: 'As Kd 7c' },
        { iterations: 2000 },
        { flopBets: [100] },
        { variant: 'turn' },
        { variant: 'turn-bet', turnBets: [20] },
        { variant: 'turn-river-bet', expandedTree: true },
        { variant: 'turn-river-bet', iterations: 36 },
        [],
      ]) {
        const response = await post(bad)
        expect(response.status).toBe(400)
      }
      expect((await post({}, { Origin: 'https://example.com' })).status).toBe(403)
      const response = await post({})
      expect(response.status).toBe(200)
      const r = await response.json()
      expect(r.cacheHit).toBe(false)
      expect(r.matchups).toBe(4)
      expect(r.fullNodeCount).toBe(21318)
      expect(r.legalRunoutsPerMatchup).toEqual({ min: 1980, max: 1980 })
      expect(r.nodes).toHaveLength(15)
      expect(r.displayedRunout).toEqual(['3c', 'Qd'])
      const by = new Map(r.nodes.map((n) => [n.id, n]))
      function move(node, key) {
        return by.get(node.actions.find((a) => a.key === key).child)
      }
      const flop = by.get(r.root)
      const t = move(move(flop, 'check'), 'check')
      expect(t.actions[0].frequency).toBeCloseTo(1 / 45, 10)
      const turn = move(t, 'deal:3c')
      const x = move(move(turn, 'check'), 'check')
      expect(x.actions[0].frequency).toBeCloseTo(1 / 44, 10)
      const river = move(x, 'deal:Qd')
      expect([flop.board.length, turn.board.length, river.board.length]).toEqual([3, 4, 5])
      const facing = move(river, 'bet:5')
      expect(facing.actions.map((a) => a.key)).toEqual(['fold', 'call'])
      expect(facing.hands.find((h) => h.combo === 'QsQh').ev).toEqual([-5, 10])
      expect(facing.hands.find((h) => h.combo === 'KsKh').ev).toEqual([-5, -10])
      const turnBetResponse = await post({ variant: 'turn-bet' })
      expect(turnBetResponse.status).toBe(200)
      const u = await turnBetResponse.json()
      expect(u.cacheHit).toBe(false)
      expect(u.fullNodeCount).toBe(21612)
      expect(u.legalRunoutsPerMatchup).toEqual({ min: 1980, max: 1980 })
      expect(u.nodes).toHaveLength(21)
      for (const n of u.nodes) by.set(n.id, n)
      const turnStart = move(move(move(by.get(u.root), 'check'), 'check'), 'deal:3c')
      const against = move(turnStart, 'bet:4')
      expect(against.actions.map((a) => a.key)).toEqual(['fold', 'call'])
      expect(against.invested).toEqual([4, 0])
      expect(move(against, 'fold')).toMatchObject({
        street: 'turn',
        terminal: 'fold',
        winner: 0,
        actions: [],
      })
      const call = move(against, 'call')
      const check = move(move(turnStart, 'check'), 'check')
      expect(call).toMatchObject({
        kind: 'chance',
        pot: 18,
        stack: 21,
        invested: [4, 4],
        cardsInTree: 48,
      })
      expect(check).toMatchObject({ kind: 'chance', pot: 10, stack: 25, invested: [0, 0] })
      expect(call.actions[0].frequency).toBeCloseTo(1 / 44, 10)
      const checkedRiver = move(move(call, 'deal:Qd'), 'check')
      expect(checkedRiver).toMatchObject({ street: 'river', pot: 18, stack: 21, invested: [4, 4] })
      expect(checkedRiver.actions.map((a) => a.key)).toEqual(['check'])
      expect(checkedRiver.hands.find((h) => h.combo === 'QsQh').ev[0]).toBeCloseTo(9, 10)
      expect(checkedRiver.hands.find((h) => h.combo === 'KsKh').ev[0]).toBeCloseTo(-9, 10)
      const actions = against.hands.find((h) => h.combo === 'QsQh').ev
      expect(actions[0]).toBeCloseTo(-5, 10)
      expect(actions[1]).toBeCloseTo((9 * (2 - 42)) / 44, 10)
      const bothResponse = await post({ variant: 'turn-river-bet' })
      expect(bothResponse.status).toBe(200)
      const both = await bothResponse.json()
      expect(both).toMatchObject({
        cacheHit: false,
        fullNodeCount: 63948,
        iterations: 35,
        matchups: 4,
        legalRunoutsPerMatchup: { min: 1980, max: 1980 },
        displayedRunout: ['3c', 'Qd'],
        cfg: { flopBets: [], turnBets: [4], riverBets: [5] },
      })
      expect(both.nodes).toHaveLength(39)
      expect(both.nashConv).toBeCloseTo(0.7154637, 6)
      by.clear()
      for (const n of both.nodes) by.set(n.id, n)
      const follow = (...keys) => keys.reduce(move, by.get(both.root))
      const bothCall = follow('check', 'check', 'deal:3c', 'bet:4', 'call')
      expect(bothCall).toMatchObject({
        kind: 'chance',
        pot: 18,
        stack: 21,
        invested: [4, 4],
        cardsInTree: 48,
      })
      expect(bothCall.actions[0].frequency).toBeCloseTo(1 / 44, 10)
      const bothRiver = move(move(bothCall, 'deal:Qd'), 'bet:5')
      expect(bothRiver).toMatchObject({ street: 'river', actor: 1, pot: 18, stack: 21, invested: [9, 4] })
      for (const [combo, callEV] of [
        ['KsKh', -14],
        ['QsQh', 14],
      ]) {
        const hand = bothRiver.hands.find((h) => h.combo === combo)
        expect(hand.ev[0]).toBeCloseTo(-9, 10)
        expect(hand.ev[1]).toBeCloseTo(callEV, 10)
      }
      expect(move(bothRiver, 'call')).toMatchObject({ terminal: 'showdown', invested: [9, 9] })
      const checked = follow('check', 'check', 'deal:3c', 'check', 'check', 'deal:Qd')
      expect(checked).toMatchObject({ street: 'river', pot: 10, stack: 25, invested: [0, 0] })
      const html = await (await fetch(app.url + '/study/study')).text()
      expect(html).toContain('内置示例 · 三街联合求解')
      const sampleAsset = '/assets/app/actions/study/public/flop-study.ts'
      const workbenchUrl = app.url + '/assets/app/actions/public/workbench.js'
      const workbench = await (await fetch(workbenchUrl)).text()
      expect(resolvedImports(workbench, workbenchUrl)).toContain(sampleAsset)
      const asset = await fetch(app.url + sampleAsset)
      expect(asset.status).toBe(200)
      expect(asset.headers.get('content-type')).toContain('javascript')
      const browserSource = await asset.text()
      const moduleFile = join(tmp, 'served-flop-study.mjs')
      await Bun.write(moduleFile, browserSource)
      const loaded = await import(moduleFile)
      expect(typeof loaded.mountFlopStudy).toBe('function')
      for (const denied of [
        '/flop-study.js',
        '/assets/app/data/solver-flop.js',
        '/assets/app/data/flop-study-sample.js',
      ]) {
        expect((await fetch(app.url + denied)).status).toBe(404)
      }
      expect(await (await post({})).json()).toEqual({ ...r, cacheHit: true })
      expect(await (await post({ variant: 'turn-bet' })).json()).toEqual({ ...u, cacheHit: true })
      expect(await (await post({ variant: 'turn-river-bet' })).json()).toEqual({
        ...both,
        cacheHit: true,
      })
      expect((await post({ variant: 'turn-river-bet', expandedTree: true })).status).toBe(400)
    } finally {
      if (app) await app.stop()
      await rm(tmp, { recursive: true, force: true })
    }
  },
  25000,
)
