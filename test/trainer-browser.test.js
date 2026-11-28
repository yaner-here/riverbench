import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

const chromePath = process.env.RWB_TEST_CHROME
const table = (index) => '[data-tst="trainer-table-' + index + '"]'
const action = '[data-tst="trainer-action-X"]'

async function waitFor(read, description) {
  const deadline = Date.now() + 8_000
  while (Date.now() < deadline) {
    const value = await read()
    if (value) return value
    await Bun.sleep(30)
  }
  throw new Error('Timed out waiting for ' + description)
}

// Install before hydration so requests from a deep link are captured too.
function setupBrowser() {
  const fetchReal = window.fetch.bind(window)
  window.trainerRequests = []
  window.trainerReady = false
  window.fetch = async (input, options) => {
    const url = new URL(typeof input === 'string' ? input : input.url ?? input, location.href)
    if (url.pathname.includes('/practice-hands/totals')) window.trainerReady = true
    if (!url.pathname.includes('/solutions/spot-solution')) return fetchReal(input, options)
    const query = Object.fromEntries(url.searchParams)
    window.trainerRequests.push(query)
    if (new URLSearchParams(location.search).has('test_cfr')) return Response.json({ found: false })
    const board = query.board ?? ''
    const actions = [
      { code: 'X', kind: 'check', label: 'Check', totalFreq: 1, combosCount: 1 },
      { code: 'B33', kind: 'bet', label: 'Bet 3', sizeBb: 3, totalFreq: 0, combosCount: 1 },
    ]
    const combo = {
      combo: 'AhAd', hand: 'AA', probs: { X: 1, B33: 0 }, actionEvs: { X: 1, B33: 0 },
      ev: 1, eq: 0.5, eqr: 1, weight: 1,
    }
    return Response.json({ found: true, spot: {
      spotKey: url.search, depth: query.depth, board, potBb: 10, stackBb: 40, exactPrecomputed: true,
      street: ({ 0: 'preflop', 6: 'flop', 8: 'turn', 10: 'river' })[board.length],
      actions, matrix: {}, combos: board.includes('Ah') || board.includes('Ad') ? [] : [combo],
      avgEv: 1, avgEq: 0.5, avgEqr: 1, heroRangeCount: 1, villainRangeCount: 1, breakdown: {}, blockers: [],
    } })
  }
}

describe.skipIf(!chromePath)('trainer browser regressions (RWB_TEST_CHROME)', () => {
  let chromium, profile, server, socket, send, origin
  let sequence = 0
  const calls = new Map()
  const browserErrors = []

  beforeAll(async () => {
    const temp = await realpath(tmpdir())
    profile = await mkdtemp(join(temp, 'rwb-trainer-test-'))
    chromium = Bun.spawn([
      chromePath, '--headless', '--disable-background-networking', '--no-first-run',
      '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
    ], { stdout: 'ignore', stderr: 'ignore' })
    const address = await waitFor(
      () => readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => ''),
      'Chromium debugger',
    )
    const port = address.trim().split(/\s+/)[0]
    const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
    socket = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      socket.onopen = resolve
      socket.onerror = reject
    })
    socket.onmessage = ({ data }) => {
      const { id, result, error, method, params } = JSON.parse(data)
      if (method === 'Runtime.exceptionThrown') {
        browserErrors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text)
      }
      const call = calls.get(id)
      if (!call) return
      calls.delete(id)
      if (error) call.reject(new Error(error.message))
      else call.resolve(result)
    }
    send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++sequence
      calls.set(id, { resolve, reject })
      socket.send(JSON.stringify({ id, method, params }))
    })
    await send('Page.enable')
    await send('Runtime.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + setupBrowser + ')()' })

    server = Bun.spawn([process.execPath, 'server.ts', '--port', '0'], {
      cwd: join(import.meta.dir, '..'), stdout: 'pipe', stderr: 'inherit',
      env: { ...process.env, RW_WORKBENCH_DB: ':memory:', NODE_ENV: 'test' },
    })
    for await (const chunk of server.stdout) {
      origin = new TextDecoder().decode(chunk).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
      if (origin) break
    }
    if (!origin) throw new Error('Trainer test server did not start')
  }, 15_000)

  afterAll(async () => {
    if (socket?.readyState === WebSocket.OPEN) {
      await Promise.race([send('Browser.close'), Bun.sleep(1000)]).catch(() => {})
      socket.close()
    }
    server?.kill()
    if (await Promise.race([chromium?.exited, Bun.sleep(1500).then(() => null)]) === null) chromium?.kill()
    if (profile && dirname(profile) === await realpath(tmpdir()) && basename(profile).startsWith('rwb-trainer-test-')) {
      await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
    }
  }, 6_000)

  async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true,
    })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }

  async function evaluateUntil(expression, description) {
    return waitFor(() => evaluate(expression).catch(() => false), description)
  }

  async function open(query = {}) {
    const marker = String(++sequence)
    const search = new URLSearchParams({ ...query, test: marker })
    const url = origin + '/practice/trainer?' + search
    await send('Page.navigate', { url })
    try {
      await evaluateUntil('new URLSearchParams(location.search).get("test") === ' + JSON.stringify(marker) + ' && window.trainerReady', 'trainer hydration')
    } catch (error) {
      const page = await evaluate('({ url: location.href, ready: window.trainerReady, text: document.body.innerText.slice(0, 160), failed: performance.getEntriesByType("resource").filter(e => e.responseStatus >= 400).map(e => e.name).slice(0, 4) })')
      throw new Error(JSON.stringify({ ...page, browserErrors }), { cause: error })
    }
  }

  const exists = (selector) => 'document.querySelector(' + JSON.stringify(selector) + ') !== null'
  const click = (selector) => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()')
  const ready = (index = 0) => evaluateUntil(exists(table(index) + ' ' + action), 'actions on table ' + index)

  test('a turn practice link and repeating it retain the study node', async () => {
    const spot = {
      board: 'AsKd7c4h', depth: '40', preflop_actions: 'F-F-R2.5-R7.5-F-F-C',
      flop_actions: 'X-B33-C', turn_actions: 'X', history_spot: '4',
    }
    await open({ fh_start_spot: 'custom_spot', fh_trainer_mode: 'single_spot', heroPos: 'BTN', hand_tmp: 'AhAd', ...spot })
    await ready()
    expect(await evaluate('window.trainerRequests[0]')).toMatchObject(spot)
    await click(table(0) + ' ' + action)
    await evaluateUntil(exists('[data-tst="btn-repeat-hand-0"]'), 'repeat button')
    await click('[data-tst="btn-repeat-hand-0"]')
    await ready()
    expect(await evaluate('window.trainerRequests.filter((request) => request.board !== "AsKd7c4h")')).toEqual([])
    const href = await evaluate('document.querySelector("[data-tst=btn-study-this-spot]").href')
    expect(Object.fromEntries(new URL(href).searchParams)).toMatchObject(spot)
  }, 15_000)

  test('SB facing a BTN open sees fold, call and raise on a preflop library miss', async () => {
    await open({
      test_cfr: '1', fh_start_spot: 'preflop', preflop_actions: 'F-F-F-R2.5',
      history_spot: '4', heroPos: 'SB', villainPos: 'BTN',
    })
    await evaluateUntil(exists('[data-tst="trainer-action-C"]'), 'preflop call action')
    const actions = await evaluate('Array.from(document.querySelectorAll("[data-tst^=trainer-action-]"), e => e.querySelector("span").textContent)')
    expect(actions).toContain('Fold')
    expect(actions).toContain('Call')
    expect(actions.some((label) => label.startsWith('Raise'))).toBe(true)
    expect(actions).not.toContain('Check')
  }, 20_000)
})

