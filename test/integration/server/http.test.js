import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { projectRoot } from '../../support/project-root.ts'

const project = projectRoot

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
        ['/assets/app/ui/public/styles/tokens.css', 'text/css'],
        ['/assets/app/ui/public/styles/shell.css', 'text/css'],
        ['/assets/app/ui/public/styles/pages.css', 'text/css'],
        ['/assets/app/data/public/poker.js', 'javascript'],
        ['/assets/app/data/public/history.js', 'javascript'],
        ['/assets/app/data/public/browser-cfr.ts', 'javascript'],
        ['/assets/app/shell/public/entry.ts', 'javascript'],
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
        betSizes: [15],
        raiseSizes: [],
        maxRaises: 0,
        oop: 'AKs AKo AQs AJs 77 44 22 QQ JJ QJs',
        ip: 'AKs AKo AQo ATs 77 44 KK KQs QQ JTs QJs',
        iterations: 1600,
      }
      let r = await post('solve-tree', { ...cfg, board: 'As As Kd 7c 2s' })
      expect(r.status).toBe(400)
      r = await post('solve-tree', cfg, { Origin: 'https://example.com' })
      expect(r.status).toBe(403)
      r = await post('solve-tree', cfg, { 'Sec-Fetch-Site': 'cross-site' })
      expect(r.status).toBe(403)
      r = await post('solve-tree', cfg)
      expect(r.status).toBe(200)
      const first = await r.json()
      expect(first.cacheHit).toBe(false)
      expect(first.matchups).toBe(1552)
      expect(first.nashConv).toBeLessThan(0.03)
      const lockCfg = {
        ...cfg,
        locks: [{ node: 'r', combo: '*', frequencies: [0.28, 0.72] }],
      }
      const locked = await (await post('solve-tree', lockCfg)).json()
      expect(locked.cacheHit).toBe(false)
      expect(locked.nodes[0].actions[1].frequency).toBeCloseTo(0.72)
      await app.stop()
      app = null
      app = await start(path)
      expect(await (await post('solve-tree', cfg)).json()).toEqual({ ...first, cacheHit: true })
      expect(await (await post('solve-tree', lockCfg)).json()).toEqual({ ...locked, cacheHit: true })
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
  'Practice & Analyze colocated Remix assets resolve shared modules and enforce public boundaries',
  async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'rw-practice-assets-'))
    let app = null
    try {
      app = await start(join(tmp, 'research.sqlite'))
      for (const modulePath of [
        '/assets/app/features/practice/public/page.tsx',
        '/assets/app/features/practice/public/trainer/engine.ts',
        '/assets/app/features/analyze/public/page.tsx',
        '/assets/app/features/study/public/page.tsx',
      ]) {
        const response = await fetch(app.url + modulePath)
        expect(response.status).toBe(200)
        expect(response.headers.get('content-type')).toContain('javascript')
      }
      for (const denied of [
        '/poker.js',
        '/app.js',
        '/assets/app/actions/practice/controller.tsx',
        '/assets/app/actions/analyze/controller.tsx',
        '/assets/app/features/practice/public/not-allowed.js',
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
  'multi-size river endpoint reports valid raise actions and reuses the same local cache',
  async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'rw-tree-'))
    let app = null
    try {
      app = await start(join(tmp, 'research.sqlite'))
      for (const denied of [
        '/assets/app/data/reference/river.js',
        '/assets/app/data/reference/river-model.js',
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
      for (const denied of [
        '/assets/app/data/reference/turn.js',
        '/assets/app/data/reference/turn-posterior.js',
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
        ['/', 'dashboard', ''],
        ['/play', 'play', ''],
        ['/study/strategy', 'study', 'strategy'],
        ['/study/reports', 'study', 'reports'],
        ['/practice/sessions', 'practice', 'sessions'],
        ['/analyze/uploads', 'analyze', 'uploads'],
        ['/user/appearance', 'user', 'appearance'],
      ]) {
        const r = await fetch(app.url + routePath)
        const html = await r.text()
        expect(r.status).toBe(200)
        expect(html).toContain('data-initial-page="' + page + '"')
        expect(html).toContain('data-initial-subpage="' + sub + '"')
        expect(html).toContain('rel="stylesheet" href="/assets/app/ui/public/styles/workbench.css"')
        expect(html).toContain('id="rmx-data"')
        expect(html).toContain('/assets/app/ui/public/navigation/navigation.tsx')
        expect(html).toContain('/assets/app/shell/public/entry.ts')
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
      const tokensCss = await (await fetch(app.url + '/assets/app/ui/public/styles/tokens.css')).text()
      expect(tokensCss).toContain('--palette-background-default')
      const shellCss = await (await fetch(app.url + '/assets/app/ui/public/styles/shell.css')).text()
      expect(shellCss).toContain('.rw-megamenu-panel')
      const client = await fetch(app.url + '/assets/app/ui/public/navigation/navigation.tsx')
      expect(client.status).toBe(200)
      expect(client.headers.get('Content-Type')).toContain('javascript')
      const menusModule = './menus.tsx'
      expect(await client.text()).toContain(menusModule)
      const menus = await fetch(new URL(menusModule, client.url))
      expect(menus.status).toBe(200)
      expect(menus.headers.get('Content-Type')).toContain('javascript')
      expect(await menus.text()).toContain('variant-switcher-nlholdem')
      for (const denied of [
        '/assets/app/actions/api/controller.ts',
        '/assets/app/actions/controller.tsx',
        '/assets/app/router.ts',
        '/assets/app/data/reference/river.js',
        '/assets/app/data/reference/flop.js',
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

    const wasmHref = html.match(/name="rw-gto-wasm" content="([^"]+)"/)?.[1]
    expect(wasmHref).toMatch(/^\/assets\/app\/data\/public\/river-gto\.@[A-Za-z0-9_-]+\.wasm$/)
    const wasmRes = await fetch(app.url + wasmHref)
    expect(wasmRes.status).toBe(200)
    expect(wasmRes.headers.get('Content-Type')).toBe('application/wasm')
    expect(wasmRes.headers.get('Cache-Control')).toContain('immutable')
    expect(WebAssembly.validate(await wasmRes.arrayBuffer())).toBe(true)

    const workerHref = html.match(/name="rw-cfr-worker" content="([^"]+)"/)?.[1]
    expect(workerHref).toMatch(/^\/assets\/app\/data\/public\/cfr-worker\.@[A-Za-z0-9_-]+\.ts$/)
    const workerRes = await fetch(app.url + workerHref + '?wasm=' + encodeURIComponent(wasmHref))
    expect(workerRes.status).toBe(200)
    expect(workerRes.headers.get('Cache-Control')).toContain('immutable')
  } finally {
    if (app) await app.stop()
    await rm(tmp, { recursive: true, force: true })
  }
}, 10000)

test(
  'compressed BLOB solver cache entries survive server restarts',
  async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'rw-remix-cache-'))
    let app = null
    try {
      const db = join(tmp, 'research.sqlite')
      const setup = {
        board: 'As Kd 7c 4h 2s',
        pot: 20,
        stack: 30,
        betSizes: [7],
        raiseSizes: [],
        maxRaises: 0,
        oop: 'AhKh',
        ip: 'AdKc',
        iterations: 20,
      }
      const next = { ...setup, betSizes: [8] }
      const post = async (body) =>
        (
          await fetch(app.url + '/api/solve-tree', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          })
        ).json()
      app = await start(db)
      const first = await post(setup)
      expect(first.cacheHit).toBe(false)
      const second = await post(next)
      expect(second.cacheHit).toBe(false)
      await app.stop()
      app = null

      const cacheDb = new Database(db, { readonly: true })
      try {
        const rows = cacheDb.query("SELECT typeof(result) AS storage, result FROM solves").all()
        expect(rows).toHaveLength(2)
        for (const r of rows) {
          expect(r.storage).toBe('blob')
          expect(JSON.parse(new TextDecoder().decode(Bun.zstdDecompressSync(r.result)))).toBeTruthy()
        }
      } finally {
        cacheDb.close()
      }

      app = await start(db)
      expect(await post(setup)).toEqual({ ...first, cacheHit: true })
      expect(await post(next)).toEqual({ ...second, cacheHit: true })
    } finally {
      if (app) await app.stop()
      await rm(tmp, { recursive: true, force: true })
    }
  },
  15000,
)
