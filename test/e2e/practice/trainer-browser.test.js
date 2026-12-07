import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { projectRoot } from '../../support/project-root.ts'

import { DEFAULT_SOLVED_NLH_SPOT } from '../../../app/features/study/public/spot/default-solved-spot.ts'

const chromePath = process.env.RWB_TEST_CHROME
const table = (index) => '[data-tst="trainer-table-' + index + '"]'
const action = '[data-tst="trainer-action-X"]'

async function waitFor(read, description, timeoutMs = 8_000) {
  const deadline = Date.now() + timeoutMs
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
  window.trainerWrites = []
  window.trainerWriteMode = 'normal'
  window.fetch = async (input, options) => {
    if (location.pathname !== '/practice/trainer') return fetchReal(input, options)
    const url = new URL(typeof input === 'string' ? input : input.url ?? input, location.href)
    if (url.pathname.includes('/practice-hands/totals')) window.trainerReady = true
    if (/\/practice-hands\/?$/.test(url.pathname) && options?.method === 'POST') {
      window.trainerWrites.push(JSON.parse(options.body))
      if (window.trainerWriteMode === 'fail') return Response.json({ error: 'test write unavailable' }, { status: 503 })
      if (window.trainerWriteMode === 'lose-ack') {
        await fetchReal(input, options)
        return Response.json({ error: 'test response unavailable' }, { status: 503 })
      }
    }
    if (!url.pathname.includes('/solutions/spot-solution')) return fetchReal(input, options)
    const query = Object.fromEntries(url.searchParams)
    window.trainerRequests.push(query)
    if (new URLSearchParams(location.search).has('test_pending_solve')) {
      return new Promise((_, reject) => {
        options.signal.addEventListener('abort', () => {
          window.trainerRequestAborted = true
          reject(new DOMException('Aborted', 'AbortError'))
        }, { once: true })
      })
    }
    if (query.full_tree_algorithm) return fetchReal(input, options)
    if (new URLSearchParams(location.search).has('test_cfr')) return Response.json({ found: false })
    const board = query.board ?? ''
    const facingChipsTestBet = new URLSearchParams(location.search).has('test_chips') && board.length === 6
    const actions = facingChipsTestBet ? [
      { code: 'C', kind: 'call', label: 'Call', sizeBb: 2.9, totalFreq: 1, combosCount: 1 },
      { code: 'F', kind: 'fold', label: 'Fold', totalFreq: 0, combosCount: 1 },
    ] : [
      { code: 'X', kind: 'check', label: 'Check', totalFreq: 1, combosCount: 1 },
      { code: 'B33', kind: 'bet', label: 'Bet 3', sizeBb: 3, totalFreq: 0, combosCount: 1 },
    ]
    const aces = ['Ah', 'Ad', 'As', 'Ac'].filter((card) => !board.includes(card))
    const hole = aces.length >= 2 ? aces : ['Kh', 'Kd', 'Ks', 'Kc'].filter((card) => !board.includes(card))
    const probs = Object.fromEntries(actions.map(({ code, totalFreq }) => [code, totalFreq]))
    const combo = {
      combo: hole.slice(0, 2).join(''), hand: hole[0][0].repeat(2), probs, actionEvs: probs,
      ev: 1, eq: 0.5, eqr: 1, weight: 1,
    }
    return Response.json({ found: true, spot: {
      modelId: query.model_id, actorPos: query.actor_pos, villainPos: query.villain_pos,
      gametype: query.gametype, preflopActions: query.preflop_actions, flopActions: query.flop_actions,
      turnActions: query.turn_actions, riverActions: query.river_actions,
      spotKey: url.search, depth: query.depth, board, potBb: 10, stackBb: 40, exactPrecomputed: true,
      street: ({ 0: 'preflop', 6: 'flop', 8: 'turn', 10: 'river' })[board.length],
      actions, matrix: {}, combos: [combo],
      avgEv: 1, avgEq: 0.5, avgEqr: 1, heroRangeCount: 1, villainRangeCount: 1, breakdown: [], blockers: [],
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
      chromePath, '--headless', '--disable-gpu', '--disable-background-networking',
      '--disable-component-update', '--disable-default-apps', '--no-first-run',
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
      cwd: projectRoot, stdout: 'pipe', stderr: 'inherit',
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
    if (chromium && await Promise.race([chromium.exited, Bun.sleep(2500).then(() => null)]) === null) {
      chromium.kill()
      await chromium.exited
    }
    if (profile && dirname(profile) === await realpath(tmpdir()) && basename(profile).startsWith('rwb-trainer-test-')) {
      try {
        await rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 })
      } catch (error) {
        if (!['EBUSY', 'EPERM', 'ENOTEMPTY'].includes(error.code)) throw error
        console.warn('Chromium still holds the temporary test profile:', profile)
      }
    }
  }, 10_000)

  async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true,
    })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }

  async function evaluateUntil(expression, description, timeoutMs) {
    return waitFor(() => evaluate(expression).catch(() => false), description, timeoutMs)
  }

  async function open(query = {}, locale = 'zh') {
    const marker = String(++sequence)
    const search = new URLSearchParams({ ...query, test: marker })
    const url = origin + '/practice/trainer?' + search
    await send('Network.setCookie', { name: 'rw_locale', value: locale, url: origin })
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
  const button = (selector, label) => evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find((e) => e.textContent.trim() === ${JSON.stringify(label)}).click()`)
  const decisionWrites = 'window.trainerWrites.filter((write) => write.decision)'
  const readHand = (id) => evaluate(`fetch('/poker/practice/practice-hands/' + ${JSON.stringify(id)} + '/').then((r) => r.ok ? r.json() : null)`)
  const persistedHand = (id, status) => waitFor(async () => {
    const hand = await readHand(id)
    return hand?.status === status && hand
  }, 'persisted hand ' + status)

  async function applyModes(...modes) {
    await click('[data-tst="btn_trainer_settings"]')
    await evaluateUntil(exists('dialog[open] [data-tst="tab_modes"]'), 'settings dialog')
    await click('[data-tst="tab_modes"]')
    for (const mode of modes) await button('dialog[open] button', mode)
    await button('dialog[open] button', '应用并开始训练')
  }

  const trainerPokerTable = '[data-tst="trainer-poker-table-0"]'
  const tableSettings = '[data-tst="trainer-table-settings"]'
  const drillsDock = '[data-tst="trainer-drills-dock"]'
  const drillsToggle = '[data-tst="trainer-drills-toggle"]'
  const simulationHistory = '[data-tst="trainer-simulation-history"]'
  const simulationResult = '[data-tst="trainer-simulation-result"]'
  const setField = (selector, value, event = 'change') => evaluate(`(() => {
    const field = document.querySelector(${JSON.stringify(selector)})
    field.value = ${JSON.stringify(value)}
    field.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true }))
  })()`)

  const readTableCards = (tableSelector = trainerPokerTable) => evaluate(`(async () => {
    const table = document.querySelector(${JSON.stringify(tableSelector)});
    const board = table.querySelector('[data-tst="table-board"]');
    await Promise.allSettled(board.getAnimations({ subtree: true }).map(animation => animation.finished));
    const tableBox = table.getBoundingClientRect();
    const cards = [...table.querySelectorAll('.rw-card-tall, .rw-felt-hidden-card')];
    return {
      board: board.querySelectorAll('.rw-card-tall').length,
      holeCards: table.querySelectorAll('.rw-felt-seat-cards .rw-card-tall').length,
      hidden: table.querySelectorAll('.rw-felt-hidden-card').length,
      flat: table.querySelectorAll('.rw-card-mini').length,
      upright: cards.every(card => {
        const { width, height } = card.getBoundingClientRect();
        return width > 0 && Math.abs(height - width * 24 / 17) < 0.5;
      }),
      inside: cards.every(card => {
        const box = card.getBoundingClientRect();
        return box.left >= tableBox.left && box.right <= tableBox.right && box.top >= tableBox.top && box.bottom <= tableBox.bottom;
      }),
    };
  })()`)

  const readTableChips = (tableSelector = trainerPokerTable) => evaluate(`(() => {
    const table = document.querySelector(${JSON.stringify(tableSelector)})
    const pot = table.querySelector('[data-tst="table-pot"]')
    const collected = table.querySelector('[data-tst="table-collected-pot"]')
    const board = table.querySelector('[data-tst="table-board"]')
    const chips = [...table.querySelectorAll('[data-tst="table-seat-chips"]')]
    const seats = Object.fromEntries([...table.querySelectorAll('[data-seat-pos]')].map((seat) => [
      seat.dataset.seatPos, seat.getBoundingClientRect(),
    ]))
    const dealers = [...table.querySelectorAll('[data-tst="dealer-button"]')]
    const obstacles = {
      ...Object.fromEntries(Object.entries(seats).map(([seat, box]) => ['seat ' + seat, box])),
      ...Object.fromEntries(dealers.map((dealer, index) => ['dealer ' + index, dealer.getBoundingClientRect()])),
      board: board.getBoundingClientRect(),
      pot: pot.getBoundingClientRect(),
      collected: collected?.getBoundingClientRect(),
    }
    const felt = table.getBoundingClientRect()
    const { board: boardBox, pot: potBox, collected: collectedBox } = obstacles
    const overlaps = (a, b) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom
    const center = (box) => [(box.left + box.right) / 2, (box.top + box.bottom) / 2]
    const bounds = (box) => [box.left, box.top, box.right, box.bottom].map(Math.round)
    const chipPositions = {}
    const chipConflicts = chips.flatMap((group) => {
      const box = group.getBoundingClientRect()
      const owner = group.dataset.chipSeat
      const seatBox = seats[owner]
      const [tableX, tableY] = center(felt)
      const [seatX, seatY] = center(seatBox)
      const [chipsX, chipsY] = center(box)
      chipPositions[owner] = {
        centerOffsetX: chipsX - seatX,
        centerOffsetY: chipsY - seatY,
        gapX: Math.max(box.left - seatBox.right, seatBox.left - box.right),
      }
      const ownerDistance = Math.hypot(chipsX - seatX, chipsY - seatY)
      const closerSeats = Object.entries(seats).flatMap(([name, neighbor]) => {
        if (name === owner) return []
        const [x, y] = center(neighbor)
        return Math.hypot(chipsX - x, chipsY - y) <= ownerDistance ? [name] : []
      })
      const inward = (tableX - seatX) * (chipsX - seatX) + (tableY - seatY) * (chipsY - seatY) > 0
      const inside = box.width > 0 && box.height > 0 &&
        box.left >= felt.left && box.right <= felt.right && box.top >= felt.top && box.bottom <= felt.bottom
      const otherChips = Object.fromEntries(chips.filter((chip) => chip !== group)
        .map((chip) => ['chips ' + chip.dataset.chipSeat, chip.getBoundingClientRect()]))
      const intersections = Object.fromEntries(Object.entries({ ...obstacles, ...otherChips })
        .filter(([, critical]) => critical && overlaps(box, critical))
        .map(([name, critical]) => [name, bounds(critical)]))
      return inward && inside && !closerSeats.length && !Object.keys(intersections).length ? [] :
        [{ seat: owner, bounds: bounds(box), inside, inward, closerSeats, intersections }]
    })
    return {
      pot: Number(pot.dataset.amountBb),
      potLabel: pot.innerText.trim(),
      collected: Number(collected?.dataset.amountBb ?? 0),
      collectedLabel: collected?.getAttribute('aria-label'),
      chips: Object.fromEntries(chips.map((group) => [group.dataset.chipSeat, Number(group.dataset.amountBb)])),
      amountLabels: chips.map((group) => group.innerText.trim()),
      layout: {
        centered: Math.abs((potBox.left + potBox.right) - (felt.left + felt.right)) <= 2,
        potAboveBoard: potBox.bottom <= boardBox.top,
        collectedBelowBoard: !collectedBox || collectedBox.top >= boardBox.bottom,
      },
      chipPositions,
      chipConflicts,
    }
  })()`)

  test('the drills dock releases table space and preserves the preset search when reopened', async () => {
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    try {
      await open()
      const search = `${drillsDock} input[type="search"]`
      const state = () => evaluate(`({
        open: document.querySelector('${drillsDock}').open,
        visible: document.querySelector('${search}').checkVisibility(),
        stageWidth: document.querySelector('.rw-trainer-stage').getBoundingClientRect().width,
      })`)
      const collapsed = await state()
      expect(collapsed).toMatchObject({ open: false, visible: false })
      await click(drillsToggle)
      const expanded = await state()
      expect(expanded).toMatchObject({ open: true, visible: true })
      expect(expanded.stageWidth).toBeLessThan(collapsed.stageWidth)

      await setField(search, 'BB', 'input')
      await click(drillsToggle)
      expect(await state()).toEqual(collapsed)
      await click(drillsToggle)
      expect(await evaluate(`document.querySelector('${search}').value`)).toBe('BB')
      expect(await state()).toEqual(expanded)
    } finally {
      await send('Emulation.clearDeviceMetricsOverride')
    }
  }, 20_000)

  test('the original trainer plays a three-way re-raise and can deal six seats on mobile', async () => {
    await open()
    const originalUrl = await evaluate('location.href')
    await click(tableSettings)
    await evaluateUntil(exists('dialog[open] #trainer-setup-seats-3'), 'same-page table settings')
    await click('#trainer-setup-seats-3')
    await setField('#trainer-setup-opponents', 'aggressive')
    await evaluate('Math.random = () => 0.99999')
    await button('dialog[open] button', '应用并开始训练')
    await evaluateUntil(exists(simulationHistory), 'simulated hand in the trainer')
    expect(await evaluate(`document.querySelector('${trainerPokerTable}').dataset.players`)).toBe('3')
    expect(await evaluate(exists('[data-tst="simulation-revealed-cards"]'))).toBe(false)
    expect(await evaluate(exists('[data-tst="trainer-drills-sidebar"]'))).toBe(true)
    expect(await readTableChips()).toMatchObject({ pot: 1.5, collected: 0, chips: { SB: 0.5, BB: 1 } })
    const wager = '[data-tst="trainer-wager-submit"]'
    await setField('#trainer-wager-0', '1')
    await click(wager)
    expect(await evaluate(exists(simulationHistory + ' [data-seat="0"][data-action="raise"]'))).toBe(false)
    await setField('#trainer-wager-0', '3')
    await click(wager)
    await evaluateUntil(`document.querySelector('${simulationHistory} [data-action="raise"]:not([data-seat="0"])') &&
      document.querySelector('[data-tst="trainer-action-C"]')`, 'hero response to simulated re-raise')
    expect(await evaluate(`Array.from(document.querySelectorAll('${simulationHistory} [data-action="raise"]'), e => e.dataset.street)`)).toEqual(['preflop', 'preflop', 'preflop'])
    const raised = await readTableChips()
    expect(raised).toMatchObject({ pot: 27.5, collected: 0 })
    expect(raised.chips).toEqual({ BTN: 3, SB: 7.2, BB: 17.3 })
    await evaluate('Math.random = () => 0')
    await click('[data-tst="trainer-action-F"]')
    await evaluateUntil(exists(simulationResult), 'hand settlement')
    expect(await evaluate('document.querySelector(\'[data-tst="trainer-simulation-totals"]\').textContent')).toContain('完成 1 手')
    expect(await evaluate('window.trainerWrites.length')).toBe(0)
    await click('[data-tst="btn-next-hand-0"]')
    expect(await evaluate(`document.querySelector('${trainerPokerTable} [data-hero="true"]').dataset.seatPos`)).toBe('BB')

    await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true })
    try {
      await click(tableSettings)
      await evaluateUntil(exists('dialog[open] #trainer-setup-seats-6'), 'six-seat trainer settings')
      await click('#trainer-setup-seats-6')
      await setField('#trainer-setup-stacks', 'mixed')
      await button('dialog[open] button', '应用并开始训练')
      const layout = await evaluate(`(() => {
        const table = document.querySelector('${trainerPokerTable}')
        return { seats: table.querySelectorAll('[data-seat-pos]').length,
          width: document.documentElement.clientWidth, content: document.documentElement.scrollWidth }
      })()`)
      expect(layout.seats).toBe(6)
      expect(layout.content).toBeLessThanOrEqual(layout.width)
      const mobile = await readTableChips()
      expect(mobile.chipConflicts).toEqual([])
      expect(Object.keys(mobile.chips).length).toBeGreaterThan(0)
      const shove = '[data-tst="trainer-action-all-in"]'
      await evaluateUntil(exists(shove), 'hero action on the six-seat table')
      await evaluate('Math.random = () => 0.99999')
      await click(shove)
      await evaluateUntil(exists('[data-tst="simulation-revealed-cards"]'), 'six-seat river and showdown cards')
      const showdown = await readTableCards()
      expect(showdown).toMatchObject({ board: 5, flat: 0, upright: true, inside: true })
      expect(showdown.holeCards).toBeGreaterThanOrEqual(4)
    } finally {
      await send('Emulation.clearDeviceMetricsOverride')
    }
    expect(await evaluate('location.href')).toBe(originalUrl)
  }, 30_000)

  test('a preset saves, restores and edits seats and depth on the trainer page', async () => {
    await open()
    const name = 'Mixed trainer preset'
    const findPreset = `Array.from(document.querySelectorAll('[data-tst="drill-card"]')).find(card => card.textContent.includes(${JSON.stringify(name)}))`
    await click(drillsToggle)
    await click('[data-tst="drills_table_new_drill"]')
    await evaluateUntil(exists('dialog[open] #drill-setup-seats-3'), 'preset editor')
    await setField('dialog[open] input[type="text"]', name, 'input')
    await click('#drill-setup-seats-3')
    await setField('#drill-setup-opponents', 'tight')
    await setField('#drill-setup-stacks', 'mixed')
    await setField('#drill-setup-depth', '55')
    await button('dialog[open] button', '保存预设')
    await evaluateUntil(findPreset, 'saved preset')

    await open()
    await click(drillsToggle)
    await evaluateUntil(findPreset, 'preset after reload')
    expect(await evaluate(`(${findPreset}).querySelector('[data-tst="drill-table-setup"]').textContent.trim()`)).toBe('3 人桌 · 55 BB · 混合筹码')
    await evaluate(`(${findPreset}).querySelector('[data-tst="btn_start_drill"]').click()`)
    await evaluateUntil(exists(simulationHistory), 'loading the saved preset')
    expect(await evaluate(`Array.from(document.querySelectorAll('${trainerPokerTable} .rw-felt-seat-stack > span:first-child'), e => e.textContent.trim())`))
      .toEqual(['55bb', '9.4bb', '21bb'])

    await evaluate(`(${findPreset}).querySelector('[data-tst="btn_edit_drill"]').click()`)
    await evaluateUntil(exists('dialog[open] #drill-setup-depth'), 'saved preset editor')
    expect(await evaluate('document.querySelector("#drill-setup-seats-3").checked')).toBe(true)
    expect(await evaluate('document.querySelector("#drill-setup-depth").value')).toBe('55')
    expect(await evaluate('document.querySelector("#drill-setup-opponents").value')).toBe('tight')
    expect(await evaluate('document.querySelector("#drill-setup-stacks").value')).toBe('mixed')
    await click('#drill-setup-seats-2')
    await setField('#drill-setup-stacks', 'uniform')
    await setField('#drill-setup-depth', '40')
    await button('dialog[open] button', '保存预设')
    await evaluateUntil(`!document.querySelector('dialog[open]') && document.querySelector('[data-tst="trainer-drills-sidebar"]').textContent.includes('已更新预设') && (${findPreset})`, 'updated preset')
    await evaluateUntil(`(${findPreset}).querySelector('[data-tst="drill-table-setup"]').textContent.includes('2 人桌 · 40 BB')`, 'updated preset summary')

    await evaluate('Math.random = () => 0.99999')
    await evaluate(`(${findPreset}).querySelector('[data-tst="btn_start_drill"]').click()`)
    await evaluateUntil(`document.querySelector('${trainerPokerTable}').dataset.players === '2'`, 'heads-up preset')
    expect(await evaluate(exists('[data-tst="simulation-revealed-cards"]'))).toBe(false)
    await click('[data-tst="trainer-action-all-in"]')
    await evaluateUntil(exists('[data-tst="simulation-revealed-cards"]'), 'showdown and bot cards')
    expect(await readTableCards()).toMatchObject({ board: 5, holeCards: 4, flat: 0, upright: true, inside: true })
    expect(await evaluate(`document.querySelector('${simulationResult}').textContent`)).toContain('80 BB')
    expect(await evaluate(exists('[data-tst="trainer-action-C"]'))).toBe(false)
    expect(await evaluate('location.pathname')).toBe('/practice/trainer')
  }, 30_000)

  test('cancel restores the live settings on the table and on reopening the modal', async () => {
    await open()
    await click('[data-tst="btn-start-training"]')
    await ready()
    await click('[data-tst="btn_trainer_settings"]')
    await click('[data-tst="tab_modes"]')
    await button('dialog[open] button', '频率')
    await button('dialog[open] button', '2')
    expect(await evaluate("document.querySelector('dialog[open]').innerText")).not.toMatch(/时间银行|时间库|倒计时|超时/)
    await button('dialog[open] button', '取消')
    await ready()
    expect(await evaluate(exists(table(1)))).toBe(false)
    expect(await evaluate(exists(table(0) + ' input[type="range"]'))).toBe(false)
    await click('[data-tst="btn_trainer_settings"]')
    await click('[data-tst="tab_modes"]')
    expect(await evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).find(e => e.textContent.trim() === '频率').getAttribute('aria-pressed')`)).not.toBe('true')
    await button('dialog[open] button', '取消')
    await ready()
    expect(await evaluate('window.trainerWrites.length')).toBe(0)
    expect(await evaluate(exists('[data-tst="trainer-hand-strategy"]'))).toBe(false)
  }, 25_000)

  test('position and board filters stay in the dialog on conflict and deal the corrected line', async () => {
    await open()
    await click('[data-tst="btn_trainer_settings"]')
    const seat = (group, pos) => evaluate(`Array.from(Array.from(document.querySelectorAll('dialog[open] span'))
      .find(el => el.textContent === ${JSON.stringify(group)}).nextElementSibling.querySelectorAll('button'))
      .find(el => el.textContent === ${JSON.stringify(pos)}).click()`)
    await seat('玩家位置', 'UTG')
    await seat('GTO 对手', 'HJ')
    await click('[data-tst="tab_board"]')
    await button('dialog[open] button', '单色面')
    const pin = async (slot, code) => {
      await click(`[data-tst="trainer-board-picker-slot-${slot}"]`)
      await click(`[data-tst="trainer-board-picker-card-${code}"]`)
    }
    await pin(0, 'As')
    await pin(1, 'Kh')
    await button('dialog[open] button', '应用并开始训练')
    await evaluateUntil(exists('dialog[open] [role="alert"]'), 'incompatible board pins')
    expect(await evaluate('window.trainerWrites.length')).toBe(0)
    await pin(1, 'Ks')
    await button('dialog[open] button', '应用并开始训练')
    await ready()
    const q = await evaluate('window.trainerRequests[0]')
    expect(q).toMatchObject({ actor_pos: 'UTG', villain_pos: 'HJ', preflop_actions: 'R2.5-C-F-F-F-F' })
    expect(q.board).toMatch(/^AsKs[2-9TJQ]s$/)
  }, 20_000)

  test('single-street turn completion shows equity and persists an exercise without a winner', async () => {
    await open({ fh_start_spot: 'custom_spot', fh_trainer_mode: 'stop_end_of_street', board: 'As7d2c9h',
      preflop_actions: 'F-F-F-R2.5-F-C', flop_actions: 'X-X', turn_actions: 'X', history_spot: '3', hand_tmp: 'AhAd' })
    await ready()
    await click(table(0) + ' ' + action)
    const write = await evaluateUntil(`${decisionWrites}[0]`, 'turn decision')
    await evaluateUntil(`document.querySelector('${table(0)}').innerText.includes('摊牌权益')`, 'street equity')
    const hand = await persistedHand(write.writeKey, 'completed')
    expect(hand.board).toBe('As7d2c9h')
    expect(hand.result.kind).toBe('exercise')
    expect(hand.result.winner).toBeUndefined()
    expect(await evaluate(`document.querySelector('${table(0)}').innerText`)).not.toContain('赢得')
  }, 20_000)

  test('a turn practice link and repeating it retain the study node', async () => {
    const spot = {
      board: 'AsKd7c4h', depth: '40', preflop_actions: 'F-F-R2.5-R7.5-F-F-C',
      flop_actions: 'X-B33-C', turn_actions: 'X', history_spot: '4',
    }
    await open({ fh_start_spot: 'custom_spot', fh_trainer_mode: 'single_spot', heroPos: 'BTN', hand_tmp: 'AhAd', ...spot })
    await ready()
    expect(await evaluate('window.trainerRequests[0]')).toMatchObject(spot)
    await click(table(0) + ' ' + action)
    const first = await evaluateUntil(`${decisionWrites}[0]`, 'saved linked decision')
    const persistedFirst = await persistedHand(first.writeKey, 'completed')
    expect(Number.isSafeInteger(persistedFirst.id)).toBe(true)
    expect(persistedFirst).toMatchObject({ board: spot.board, result: { kind: 'exercise' } })
    await evaluateUntil(exists('[data-tst="btn-repeat-hand-0"]'), 'repeat button')
    await click('[data-tst="btn-repeat-hand-0"]')
    await ready()
    expect(await evaluate('window.trainerRequests.filter((request) => request.board !== "AsKd7c4h")')).toEqual([])
    const href = await evaluate('document.querySelector("[data-tst=btn-study-this-spot]").href')
    expect(Object.fromEntries(new URL(href).searchParams)).toMatchObject(spot)
    await click(table(0) + ' ' + action)
    const second = await evaluateUntil(`${decisionWrites}[1]`, 'saved retry attempt')
    const repeated = await persistedHand(second.writeKey, 'completed')
    expect(repeated).toMatchObject({ board: spot.board, holeCards: first.holeCards, result: { kind: 'exercise' }, sessionId: first.sessionId })
    expect(repeated.id).toBeGreaterThan(persistedFirst.id)
    expect(second.writeKey).not.toBe(first.writeKey)
    expect(second.decision.writeKey).not.toBe(first.decision.writeKey)

    const differentPot = first.potType === '4bet' ? 'SRP' : '4bet'
    const query = new URLSearchParams({ ffph_shortcut_type: differentPot, handId: String(persistedFirst.id), turn: String(first.decision.actionIndex) })
    await send('Page.navigate', { url: origin + '/practice/hands?' + query })
    const detail = '[data-tst="hand-detail-dialog"][open]'
    await evaluateUntil(exists(detail), 'hand outside the current list opens directly')
    expect(await evaluate(exists(`${detail} [data-tst="hand-turn-item-${first.decision.actionIndex}"]`))).toBe(true)
    expect(await evaluate(exists(`${detail} [data-tst="practice-decision-study"]`))).toBe(true)
    expect(await evaluate(exists(`[data-tst^="practice_hands_table_row_"][data-hand-id="${persistedFirst.id}"]`))).toBe(false)
    await click(`${detail} [data-tst="practice-decision-study"]`)
    await evaluateUntil(`document.querySelector('[data-tst="trainer-decision-review"] tbody tr')`, 'original graded strategy in Study')
    expect(await evaluate("document.querySelector('[data-tst=trainer-decision-review]').innerText")).toContain('本题评分策略')
    const snapshot = await evaluate("JSON.parse(new URLSearchParams(location.hash.slice(1)).get('decision'))")
    expect(snapshot).toMatchObject({ hero: 'BTN', villain: 'CO', hole: ['Ah', 'Ad'], source: 'precomputed' })
    expect(snapshot.pot).toBe(persistedFirst.actions[first.decision.actionIndex].potBb)
    expect(snapshot.actions[0]).toMatchObject({ label: 'Check', probability: 1 })
    expect(Object.keys(snapshot.ranges)).toEqual(expect.arrayContaining(['BTN', 'CO']))
  }, 25_000)

  test('SB facing a BTN open gets legal actions and the linked combo on a preflop library miss', async () => {
    await open({
      test_cfr: '1', fh_start_spot: 'preflop', preflop_actions: 'F-F-F-R2.5',
      history_spot: '4', heroPos: 'SB', villainPos: 'BTN', hand_tmp: 'AsAd',
    })
    await evaluateUntil(exists('[data-tst="trainer-action-C"]'), 'preflop call action', 40_000)
    expect(await readTableChips()).toMatchObject({ pot: 4, collected: 0, chips: { SB: 0.5, BB: 1, BTN: 2.5 } })
    const actions = await evaluate('Array.from(document.querySelectorAll("[data-tst^=trainer-action-]"), e => e.querySelector("span").textContent)')
    expect(actions).toContain('弃牌')
    expect(actions.some((label) => label.startsWith('跟注'))).toBe(true)
    expect(actions.some((label) => label.startsWith('加注至'))).toBe(true)
    expect(actions).not.toContain('过牌')
    await click('[data-tst="trainer-action-F"]')
    await evaluateUntil(exists('[data-tst="trainer-hand-strategy"][data-source="hand-class"]'), 'sampled hand-class feedback')
    expect(await evaluate(exists('[data-tst="trainer-matrix-cell-AA"][data-coverage="solved"][data-hero-hand="true"]'))).toBe(true)
  }, 50_000)

  test('a three-way PLO5 cache miss runs the browser worker and records five hole cards', async () => {
    await open({ gametype: 'PLO5Cash6m500zSimpleAI', depth: '100', board: 'Th4dAh',
      preflop_actions: 'F-F-F-R2.5-C-C', history_spot: '0', test_cfr: '1', fh_trainer_mode: 'single_spot' })
    // An uncached three-way flop does a full WASM solve and can take several minutes.
    await evaluateUntil(exists(table(0) + ' ' + action), 'PLO5 worker decision', 12 * 60_000)
    expect(await evaluate(`document.querySelector('${trainerPokerTable}').dataset.players`)).toBe('3')
    await click(action)
    const write = await evaluateUntil('window.trainerWrites.find(w => w.decision)', 'PLO5 decision persisted')
    expect(write.holeCards).toHaveLength(10)
    expect(await evaluate(exists('[data-tst="trainer-omaha-strategy"]'))).toBe(true)
    expect(await evaluate('window.trainerRequests.some(q => q.full_tree_algorithm)')).toBe(true)
  }, 13 * 60_000)

  test('an out-of-range linked turn hand displays missing strategy without recording a grade', async () => {
    await open({
      test_cfr: '1', board: 'JsTh4h6c', depth: '100', heroPos: 'BB', villainPos: 'BTN',
      preflop_actions: 'F-F-F-R2.5-F-C', flop_actions: 'X-B33-C', history_spot: '3', hand_tmp: '7d2c',
    })
    await evaluateUntil(exists('[data-tst="trainer-hand-strategy"][data-source="unavailable"]'), 'unavailable combo feedback')
    expect(await evaluate(exists('[data-tst="trainer-matrix-cell-72o"][data-coverage="out-of-range"][data-hero-hand="true"]'))).toBe(true)
    expect(await evaluate(exists('[data-tst^="trainer-action-"]'))).toBe(false)
    expect(await evaluate('window.trainerWrites.length')).toBe(0)
  }, 20_000)

  test('trainer shows total, collected pot and seat chips, then collects the flop wagers on the turn', async () => {
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    try {
      const flopLink = {
        test_chips: '1', fh_start_spot: 'custom_spot', fh_trainer_mode: 'stop_end_of_hand',
        gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', heroPos: 'BTN', villainPos: 'BB',
        board: 'AsKd7c', preflop_actions: 'F-F-F-R2.5-F-R7-C', flop_actions: 'B20', history_spot: '1', hand_tmp: 'AhAd',
      }
      await open(flopLink)
      const call = '[data-tst="trainer-action-C"]'
      await evaluateUntil(exists(call), 'call facing the flop lead')
      const flop = await readTableChips()
      expect(flop).toMatchObject({
        pot: 17.4, collected: 14.5, chips: { BB: 2.9 },
        layout: { centered: true, potAboveBoard: true, collectedBelowBoard: true },
      })
      expect(Object.keys(flop.chips)).toEqual(['BB'])
      expect(flop.potLabel).toMatch(/^POT\s+17\.4\s+BB/)
      expect(flop.amountLabels).toEqual([expect.stringMatching(/^2\.9(?:\s*BB)?$/i)])

      await click(call)
      await ready()
      const turn = await readTableChips()
      expect(turn.potLabel).toContain('转牌')
      expect(turn).toMatchObject({ pot: 20.3, collected: 20.3 })
      expect(turn.chips).toEqual({})

      await open({ ...flopLink, fh_trainer_mode: 'single_spot' })
      await evaluateUntil(exists(call), 'single-spot flop call')
      expect(await evaluate(`document.querySelector('[data-tst="trainer-call-price"]').innerText`)).toMatch(/跟注 2\.9 BB.*14\.3%/)
      expect(await evaluate(`document.querySelector('${call}').innerText`)).toContain('跟注 2.9 BB')
      await click(call)
      await evaluateUntil(exists('[data-tst="table-pot"][data-amount-bb="20.3"]'), 'single-spot call chips applied')
      const fixedStreet = await readTableChips()
      expect(fixedStreet).toMatchObject({ pot: 20.3, collected: 14.5 })
      expect(fixedStreet.chips).toEqual({ BB: 2.9, BTN: 2.9 })

      await open({ ...flopLink, fh_trainer_tables: '2' })
      await evaluateUntil(exists(table(1) + ' ' + call), 'live wager on the second compact table')
      const secondTable = '[data-tst="trainer-poker-table-1"]'
      const compact = await readTableChips(secondTable)
      expect(compact.chips).toEqual({ BB: 2.9 })
      expect(await readTableCards(secondTable)).toEqual({ board: 3, holeCards: 2, hidden: 2, flat: 0, upright: true, inside: true })
      expect({ flop: flop.chipConflicts, called: fixedStreet.chipConflicts, compact: compact.chipConflicts })
        .toEqual({ flop: [], called: [], compact: [] })
    } finally {
      await send('Emulation.clearDeviceMetricsOverride')
    }
  }, 20_000)

  test('a single trainer table centers both flop wagers between the seats and board', async () => {
    try {
      await open({
        test_chips: '1', fh_start_spot: 'custom_spot', fh_trainer_mode: 'single_spot',
        gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', heroPos: 'BB', villainPos: 'BTN',
        board: '9h6s4c', preflop_actions: 'F-F-F-R2.5-F-C', flop_actions: 'B65-R11.3', history_spot: '2', hand_tmp: 'AhAd',
      })
      await evaluateUntil(exists(`${trainerPokerTable} [data-tst="table-pot"][data-amount-bb="20.4"]`), 'the flop raise')
      for (const width of [1440, 390, 320]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 })
        await evaluate('document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))')
        const flop = await readTableChips()
        expect(flop).toMatchObject({ pot: 20.4, collected: 5.5, chips: { BB: 3.6, BTN: 11.3 }, chipConflicts: [] })
        expect(Object.fromEntries(Object.entries(flop.chipPositions).map(([seat, position]) => [
          seat, Math.round(position.centerOffsetX * 2) / 2 || 0,
        ]))).toEqual({ BB: 0, BTN: 0 })
      }
    } finally {
      await send('Emulation.clearDeviceMetricsOverride')
    }
  }, 20_000)

  test('Study shows the best-response upper bound from WASM only in solve details', async () => {
    const settingsKey = 'riverbench.study-solver-settings.v1'
    const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('${settingsKey}', JSON.stringify({
      preflop: { algorithm: 'full-cfr-plus', cache: 'bypass', wasmBudget: { iterations: 4 } },
    }))` })
    const path = '/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F&history_spot=5'
    try {
      for (const [locale, label, details] of [
        ['zh', '最佳应对收益上界', '95% 置信度 · 每个种子 4,096 次独立发牌'],
        ['en', 'Best response gain upper bound', '95% confidence · 4,096 independent deals per seed'],
      ]) {
        const badge = '[data-tst="study-nash-conv"]'
        const source = '[data-tst="study-full-tree-source"]'
        await send('Network.setCookie', { name: 'rw_locale', value: locale, url: origin })
        await send('Page.navigate', { url: origin + path + '&test_response_bound=' + locale })
        await evaluateUntil(`location.search.endsWith('test_response_bound=${locale}') && ${exists(source)}`, 'Study full-tree result')
        expect(await evaluate(exists(badge))).toBe(false)
        await click(source)
        const row = '[data-tst="study-full-tree-evidence"]:not([hidden]) [data-tst="study-response-upper-bound"]'
        await evaluateUntil(exists(row), 'Study response upper-bound details')
        expect(await evaluate(`document.querySelector('${row}').previousElementSibling.textContent`)).toBe(label)
        expect(await evaluate(`document.querySelector('${row}').firstChild.textContent.trim()`)).toMatch(/^[0-9](\.\d{1,3})? BB$/)
        expect(await evaluate(`document.querySelector('${row} span').textContent`)).toBe(details)
        expect(await evaluate(`Boolean(document.querySelector('[data-tst="study-response-gain"]'))`)).toBe(true)
      }
    } finally {
      await send('Page.removeScriptToEvaluateOnNewDocument', { identifier })
      await evaluate(`localStorage.removeItem('${settingsKey}')`)
      await send('Network.setCookie', { name: 'rw_locale', value: 'zh', url: origin })
    }
  }, 25_000)

  test('Study hides the unavailable sampled NashConv badge and preserves saved targets', async () => {
    const settingsKey = 'riverbench.study-solver-settings.v1'
    const path = '/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=C-C-C-R2.5&history_spot=4'
    const planRequest = `performance.getEntriesByType('resource').map(entry => new URL(entry.name))
      .find(url => url.pathname === '/solutions/spot-solution/' && url.searchParams.has('full_tree_algorithm'))`
    const dialog = '[data-tst="study-solver-settings-dialog"][open]'
    const panel = '#study-solver-panel-preflop:not([hidden])'
    for (const [locale, previousTarget, algorithm] of [
      ['zh', 0.002, '采样 MCCFR'],
      ['en', null, 'Sampled MCCFR'],
    ]) {
      const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
        localStorage.setItem('${settingsKey}', JSON.stringify({
          preflop: { algorithm: 'full-cfr-plus', cache: 'bypass', wasmBudget: { iterations: 1, nashConvTarget: ${previousTarget} } },
          river: { algorithm: 'cfr_plus', wasmBudget: { nashConvTarget: 0.05 } },
        }))
      })()` })
      try {
        await send('Network.setCookie', { name: 'rw_locale', value: locale, url: origin })
        await send('Page.navigate', { url: origin + path + '&test_nashconv=' + locale })
        await evaluateUntil(
          `new URLSearchParams(location.search).get('test_nashconv') === '${locale}' && Boolean(${planRequest})`,
          'sampled Study request in ' + locale,
        )
        const evidence = '[data-tst="study-full-tree-evidence"][data-algorithm="mccfr"]'
        await evaluateUntil(exists(evidence), 'sampled solve details in ' + locale)
        expect(await evaluate(exists('[data-tst="study-nash-conv"]'))).toBe(false)
        const status = await evaluate(`document.querySelector('[data-tst="study-solve-status"]').innerText.trim()`)
        expect(status).toMatch(/^RiverBench GTO \(WASM\) · (采样|Sampled) MCCFR · \d+\.\d{3}s$/)
        expect(status).toContain(algorithm)
        expect(await evaluate(`document.querySelector('[data-tst="study-full-tree-evidence"]').hidden`)).toBe(true)
        await click('[data-tst="study-solver-settings-open"]')
        await evaluateUntil(exists(dialog + ' ' + panel), 'Study preflop solver settings')
        const algorithmText = await evaluate(`document.querySelector('${panel} [data-tst="study-preflop-algorithm-cfr_plus"]').textContent.trim()`)
        expect(algorithmText).toBe('CFR+')
        expect(await evaluate(`document.querySelector('${panel} input[name=preflop-sampling]').checked`)).toBe(true)
        const controls = await evaluate(`(() => {
          const target = document.querySelector('#study-preflop-wasm-nash-conv-target')
          const off = document.querySelector('#study-preflop-wasm-nash-conv-off')
          return { disabled: target.disabled && off.disabled, value: target.value, off: off.checked }
        })()`)
        expect(controls).toEqual({ disabled: true, value: String(previousTarget ?? ''), off: previousTarget === null })
        const help = await evaluate(`document.querySelector('${panel} [data-tst="study-preflop-wasm-nash-conv-unavailable"]')?.textContent`)
        expect(help).toMatch(locale === 'zh' ? /采样/ : /sampl/i)
        expect(await evaluate(`(${planRequest}).searchParams.has('full_tree_nash_conv_target')`)).toBe(false)
        await setField('#study-preflop-wasm-iterations', '2')
        await click('#study-solver-tab-river')
        const riverTarget = '#study-solver-panel-river:not([hidden]) #study-river-wasm-nash-conv-target'
        await evaluateUntil(exists(riverTarget), 'Compact river target setting')
        expect(await evaluate(`document.querySelector('${riverTarget}').value`)).toBe('0.05')
        await setField(riverTarget, '0.025')
        await click('[data-tst="study-solver-settings-apply"]')
        const saved = await evaluate(`JSON.parse(localStorage.getItem('${settingsKey}'))`)
        expect(saved.preflop.wasmBudget).toEqual({ iterations: 2, nashConvTarget: previousTarget })
        expect(saved.river.wasmBudget.nashConvTarget).toBe(0.025)
      } finally {
        await send('Page.removeScriptToEvaluateOnNewDocument', { identifier })
        await evaluate(`localStorage.removeItem('${settingsKey}')`)
        await send('Network.setCookie', { name: 'rw_locale', value: 'zh', url: origin })
      }
    }
  }, 25_000)

  test('Study keeps NashConv visible on mobile and clears the previous node value during lookup', async () => {
    const key = 'riverbench.study-solver-settings.v1'
    const badge = '[data-tst="study-nash-conv"]'
    const state = `document.querySelector('${badge}')?.dataset.state`
    const label = `document.querySelector('${badge}')?.innerText ?? ''`
    const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      localStorage.setItem('${key}', JSON.stringify({
        preflop: { cache: 'only' },
        river: { algorithm: 'cfr_plus', cache: 'bypass', wasmBudget: {
          iterations: 31, nashConvTarget: 100,
        } },
      }))
    })()` })
    let initialSettingsInstalled = true
    try {
      await send('Network.setCookie', { name: 'rw_locale', value: 'zh', url: origin })
      await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
      const path = '/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C'
      await send('Page.navigate', { url: origin + path + '&board=AsKd7c4h2s&flop_actions=X-X&turn_actions=X-X&history_spot=4' })
      await evaluateUntil(`${state} === 'measured'`, 'Compact river NashConv')
      expect(await evaluate(label)).toMatch(/NashConv\s+[\d.e+-]+ BB/)
      expect(await evaluate(`document.querySelector('[data-tst="study-browser-solve-evidence"]').hidden`)).toBe(true)
      expect(await evaluate(`(() => {
        const box = document.querySelector('${badge}').getBoundingClientRect()
        return box.width > 0 && box.height > 0 && box.left >= 0 && box.right <= document.documentElement.clientWidth
      })()`)).toBe(true)
      await evaluate(`(() => {
        const fetchReal = window.fetch.bind(window)
        window.fetch = (input, options) => {
          const url = new URL(typeof input === 'string' ? input : input.url ?? input, location.href)
          if (url.pathname === '/solutions/spot-solution/' && !url.searchParams.get('board')) {
            return new Promise(resolve => { window.releaseStudyLookup = () => resolve(Response.json({ found: false })) })
          }
          return fetchReal(input, options)
        }
      })()`)
      await click('.rw-action-rail [data-action-code="F"][data-picked="true"]')
      await evaluateUntil(`!${exists(badge)} && typeof window.releaseStudyLookup === 'function'`, 'badge hidden during node lookup')
      await evaluate('window.releaseStudyLookup()')
      await evaluateUntil(`${state} === 'uncomputed'`, 'uncached preflop decision')
      expect(await evaluate(label)).toContain('未计算')

      await send('Page.removeScriptToEvaluateOnNewDocument', { identifier })
      initialSettingsInstalled = false
      await evaluate(`localStorage.setItem('${key}', JSON.stringify({
        preflop: { cache: 'only' },
        river: { algorithm: 'full-cfr-plus', cache: 'bypass', wasmBudget: { iterations: 1 } },
      }))`)
      await send('Network.setCookie', { name: 'rw_locale', value: 'en', url: origin })
      await send('Page.navigate', { url: origin + '/solutions/plo?variant=plo4' })
      const riverPreset = '[data-tst="plo-preset-river-ak742-ip"]'
      await evaluateUntil(`location.pathname === '/solutions/plo' && ${exists(riverPreset)} &&
        performance.getEntriesByType('resource').some(entry => new URL(entry.name).pathname === '/solutions/spot-solution/')`,
        'PLO presets after hydration')
      await click(riverPreset)
      const details = '[data-tst="study-full-tree-evidence"]'
      await evaluateUntil(exists(details), 'PLO river sampled solve')
      expect(await evaluate(`document.querySelector('${details}').textContent`)).toContain('Sampled response gain')
      expect(await evaluate(`document.querySelectorAll('${badge}').length`)).toBe(0)
    } finally {
      if (initialSettingsInstalled) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier })
      await evaluate(`localStorage.removeItem('${key}')`)
      await send('Emulation.clearDeviceMetricsOverride')
      await send('Network.setCookie', { name: 'rw_locale', value: 'zh', url: origin })
    }
  }, 35_000)

  test('Study reports the sampled river certificate, threshold and actual stopping round', async () => {
    const key = 'riverbench.study-solver-settings.v1'
    const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      localStorage.setItem('${key}', JSON.stringify({ river: { algorithm: 'full-vanilla',
        cache: 'bypass', wasmBudget: { iterations: 9, nashConvTarget: 10000 } } }))
    ` })
    try {
      await send('Network.setCookie', { name: 'rw_locale', value: 'en', url: origin })
      const query = new URLSearchParams({ gametype: 'Cash6mGeneral_6mNL50R50', depth: '100',
        preflop_actions: 'F-F-F-R2.5-F-C', flop_actions: 'X-X', turn_actions: 'X-X',
        board: 'AsKd7c4h2s', river_actions: 'X-RAI', history_spot: '2' })
      await send('Page.navigate', { url: origin + '/study/strategy?' + query })
      const source = '[data-tst="study-full-tree-source"]'
      const card = '[data-tst="study-full-tree-evidence"]'
      await evaluateUntil(exists('[data-tst="study-model-nash-upper"]'), 'live sampled river certificate')
      await click(source)
      const details = await evaluate(`document.querySelector('${card}').innerText`)
      expect(details).toContain('4 / 9')
      expect(details).toMatch(/10,?000 BB/)
      expect(details).toContain('Validation-deal NashConv')
      expect(details).toContain('95% upper bound')
      expect(details).toContain('Sampled response gain')
      expect(await evaluate(`document.querySelector('[data-tst="study-full-tree-stop-reason"]').innerText`)).toMatch(/target/i)
    } finally {
      await send('Page.removeScriptToEvaluateOnNewDocument', { identifier })
      await evaluate(`localStorage.removeItem('${key}')`)
      await send('Network.setCookie', { name: 'rw_locale', value: 'zh', url: origin })
    }
  }, 30_000)

  test('Study applies made-hand, draw and suit filters on mouse hover', async () => {
    const spot = DEFAULT_SOLVED_NLH_SPOT
    const panel = '[data-tst="study-section-filters"]'
    const list = '[data-tst="study-hand-list"]'
    const allMade = '[data-tst="study-all-made-categories"]'
    const allDraws = '[data-tst="study-all-draw-categories"]'
    const filterButton = async (group, label) => {
      const buttons = `${panel} fieldset > div:nth-of-type(${group}) button`
      const index = await evaluate(`[...document.querySelectorAll(${JSON.stringify(buttons)})]
        .findIndex(button => button.textContent.trim() === ${JSON.stringify(label)})`)
      expect(index).toBeGreaterThanOrEqual(0)
      return `${buttons}:nth-of-type(${index + 1})`
    }
    const pointFor = (selector) => evaluate(`(() => {
      const button = document.querySelector(${JSON.stringify(selector)})
      button.scrollIntoView({ block: 'center' })
      const rect = button.getBoundingClientRect()
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    })()`)
    const afterFrame = () => evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
    const comboCount = `Number(document.querySelector('${list}')?.dataset.comboCount)`
    const count = () => evaluate(comboCount)
    const pressed = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)}).getAttribute('aria-pressed') === 'true'`)
    const move = (point) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
    const hover = async (selector) => {
      await move(await pointFor(selector))
      await afterFrame()
    }
    const opacity = (hand) => evaluate(`document.querySelector('.rw-study-matrix-body [data-hand="${hand}"]').style.opacity`)
    const highCombos = spot.combos.filter((combo) => combo.handCategory === '高牌')
    const spadeCombos = spot.combos.filter((combo) => combo.combo.includes('s'))
    const highSpades = highCombos.filter((combo) => combo.combo.includes('s'))
    const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        if (location.pathname !== '/study/strategy') return
        const spot = ${JSON.stringify(spot)}
        const fetchReal = window.fetch.bind(window)
        window.fetch = (input, options) => {
          const url = new URL(typeof input === 'string' ? input : input.url ?? input, location.href)
          if (url.pathname === '/solutions/spot-solution/' && url.searchParams.get('board') === spot.board) {
            return Promise.resolve(Response.json({ found: true, precomputed: true, spot: { ...spot, modelId: url.searchParams.get('model_id') } }))
          }
          return fetchReal(input, options)
        }
      })()`,
    })
    const query = new URLSearchParams({
      gametype: spot.gametype, depth: spot.depth, board: spot.board,
      preflop_actions: spot.preflopActions, history_spot: String(spot.historySpot),
    })

    try {
      await send('Network.setCookie', { name: 'rw_locale', value: 'zh', url: origin })
      await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
      await send('Page.navigate', { url: `${origin}/study/strategy?${query}` })
      await evaluateUntil(`${comboCount} === ${spot.combos.length}`, 'Study strategy and hand combos')
      const readBackground = () => evaluate(`(() => {
        const style = getComputedStyle(document.querySelector('.rw-study-matrix-body [data-hand="A2o"]'))
        return { image: style.backgroundImage, repeat: style.backgroundRepeat }
      })()`)
      const strategyBackground = await readBackground()
      expect(strategyBackground.image).toMatch(/^linear-gradient\(/)
      expect(strategyBackground.repeat).toBe('no-repeat')
      const checkChangedGradient = async () => {
        await afterFrame()
        const background = await readBackground()
        expect(background).toMatchObject({ image: expect.stringMatching(/^linear-gradient\(/), repeat: 'no-repeat' })
        expect(background.image).not.toBe(strategyBackground.image)
      }
      const highlightBet = () => evaluate(`document.querySelector('[data-tst="matrix-action-frequency-B33"]').closest('button').click()`)
      await highlightBet()
      await checkChangedGradient()
      await highlightBet()
      await click('[data-tst="matrix-display-ranges"]')
      await checkChangedGradient()
      await click('[data-tst="matrix-display-strategy"]')
      await afterFrame()
      expect(await readBackground()).toEqual(strategyBackground)

      const [high, trips, overpair, start, flushDraw, spades, allSuits] = await Promise.all([
        filterButton(1, '高牌'), filterButton(1, '三条'), filterButton(1, '超对'), filterButton(1, '起手牌'),
        filterButton(2, '同花'), filterButton(3, '♠ 黑桃'), filterButton(3, '全部'),
      ])
      expect(await evaluate(`document.querySelector('${list}').scrollTop = 80; document.querySelector('${list}').scrollTop`))
        .toBeGreaterThan(0)
      await hover(high)
      expect(await pressed(high)).toBe(true)
      expect(await count()).toBe(highCombos.length)
      expect(await opacity('TT')).toBe('0.22')
      expect(await opacity('AJs')).toBe('1')
      expect(await evaluate(`document.querySelector('${list}').scrollTop`)).toBe(0)

      await move({ x: 1, y: 600 })
      await afterFrame()
      expect(await count()).toBe(highCombos.length)
      const highPoint = await pointFor(high)
      const mouse = { ...highPoint, button: 'left', clickCount: 1 }
      await move(highPoint)
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...mouse })
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...mouse })
      await afterFrame()
      expect(await pressed(high)).toBe(true)
      expect(await count()).toBe(highCombos.length)

      for (const selector of [trips, overpair, high]) await move(await pointFor(selector))
      await afterFrame()
      expect(await pressed(high)).toBe(true)
      expect(await count()).toBe(highCombos.length)
      expect(await evaluate(`document.querySelector(${JSON.stringify(start)}).matches(':disabled')`)).toBe(true)
      await hover(start)
      expect(await pressed(start)).toBe(false)
      expect(await count()).toBe(highCombos.length)

      await hover(spades)
      expect(await pressed(spades)).toBe(true)
      expect(await count()).toBe(highSpades.length)
      await hover(flushDraw)
      expect(await pressed(flushDraw)).toBe(true)
      expect(await pressed(allDraws)).toBe(false)
      expect(await count()).toBe(1)
      expect(await evaluate(`document.querySelector('${list} [data-tst="study-combo-row"]').dataset.combo`)).toBe('AsJs')
      await hover(allDraws)
      expect(await pressed(allDraws)).toBe(true)
      expect(await count()).toBe(highSpades.length)

      await move({ x: 1, y: 600 })
      await evaluate(`document.querySelector(${JSON.stringify(allMade)}).focus()`)
      const space = { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 }
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...space })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...space })
      await afterFrame()
      expect(await pressed(allMade)).toBe(true)
      expect(await count()).toBe(spadeCombos.length)

      await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [await pointFor(allSuits)] })
      expect(await count()).toBe(spadeCombos.length)
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await afterFrame()
      expect(await pressed(allSuits)).toBe(true)
      expect(await count()).toBe(spot.combos.length)
    } finally {
      await send('Emulation.setTouchEmulationEnabled', { enabled: false })
      await send('Emulation.clearDeviceMetricsOverride')
      await send('Page.removeScriptToEvaluateOnNewDocument', { identifier })
    }
  }, 20_000)

  test('six-seat Study keeps the flop chips closer to their owner on desktop and mobile', async () => {
    const studyTable = '[data-tst="study-poker-table"][data-players="6"]'
    const marker = studyTable + ' [data-tst="table-seat-chips"][data-chip-seat="BB"]'
    const query = 'gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-R7-C&board=AsKd7c&flop_actions=B20'
    const measurements = []
    try {
      for (const width of [1348, 390]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 })
        await send('Page.navigate', { url: origin + '/study/strategy?' + query + '&test_width=' + width })
        await evaluateUntil(
          `new URLSearchParams(location.search).get('test_width') === '${width}' &&
          ${exists(marker)} && getComputedStyle(document.querySelector(${JSON.stringify(marker)})).position === 'absolute' &&
          performance.getEntriesByType('resource').some(entry => new URL(entry.name).pathname === '/solutions/spot-solution/')`,
          'Study flop chips at ' + width + 'px',
        )
        const chips = await readTableChips(studyTable)
        expect(chips.chips).toEqual({ BB: 2.9 })
        measurements.push({ width, conflicts: chips.chipConflicts })
      }
      expect(measurements).toEqual([{ width: 1348, conflicts: [] }, { width: 390, conflicts: [] }])
    } finally {
      await send('Emulation.clearDeviceMetricsOverride')
    }
  }, 20_000)

  test.each([
    ['zh', 1348, '弃牌'],
    ['en', 390, 'Fold'],
  ])('Study shows positions and stacks without seat role badges in %s', async (locale, width, fold) => {
    const studyTable = '[data-tst="study-poker-table"][data-players="6"][data-active-seat="CO"]'
    const query = new URLSearchParams({
      gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', board: '9dAc7s',
      preflop_actions: 'C-F-R2.5-C-F-C-F', flop_actions: 'B33', history_spot: '1',
      test_seat_labels: locale,
    })
    try {
      await send('Network.setCookie', { name: 'rw_locale', value: locale, url: origin })
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 })
      await send('Page.navigate', { url: origin + '/study/strategy?' + query })
      await evaluateUntil(
        `new URLSearchParams(location.search).get('test_seat_labels') === '${locale}' &&
          ${exists(studyTable + ' [data-tst="table-seat-chips"][data-chip-seat="BB"]')} &&
          performance.getEntriesByType('resource').some(entry => new URL(entry.name).pathname === '/solutions/spot-solution/')`,
        'Study flop seat labels in ' + locale,
      )
      await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
      expect(await evaluate('document.documentElement.dataset.locale')).toBe(locale)
      const seats = await evaluate(`Object.fromEntries([...document.querySelectorAll(${JSON.stringify(studyTable + ' [data-seat-pos]')})].map(seat => [
        seat.dataset.seatPos,
        { text: seat.innerText.trim().split(/\\s+/).join(' '), hero: seat.dataset.hero, villain: seat.dataset.villain, active: seat.dataset.turnActive },
      ]))`)
      expect(seats).toMatchObject({
        CO: { text: 'CO 27.5bb', hero: 'true', active: 'true' },
        BB: { text: 'BB 24.5bb', villain: 'true', active: 'false' },
        UTG: { text: `UTG ${fold}` },
      })
      expect(await readTableChips(studyTable)).toMatchObject({ pot: 12, collected: 9, chips: { BB: 3 }, chipConflicts: [] })
    } finally {
      await send('Emulation.clearDeviceMetricsOverride')
      await send('Network.setCookie', { name: 'rw_locale', value: 'zh', url: origin })
    }
  }, 20_000)

  test('six-seat Study aligns the side seats to the rail and keeps preflop chips clear', async () => {
    const studyTable = '[data-tst="study-poker-table"][data-players="6"][data-active-seat="SB"]'
    const chips = studyTable + ' [data-tst="table-seat-chips"]'
    const query = 'gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5&history_spot=4'
    const measurements = []
    try {
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
      for (const width of [1920, 1348, 390, 320]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 })
        await send('Page.navigate', { url: origin + '/study/strategy?' + query + '&test_width=' + width })
        await evaluateUntil(
          `new URLSearchParams(location.search).get('test_width') === '${width}' &&
          document.querySelectorAll(${JSON.stringify(chips)}).length === 3 &&
          getComputedStyle(document.querySelector(${JSON.stringify(chips)})).position === 'absolute' &&
          performance.getEntriesByType('resource').some(entry => new URL(entry.name).pathname === '/solutions/spot-solution/')`,
          'Study preflop chips at ' + width + 'px',
        )
        await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
        const state = await readTableChips(studyTable)
        const sideSeats = await evaluate(`(() => {
          const table = document.querySelector(${JSON.stringify(studyTable)})
          const surface = table.getBoundingClientRect()
          const ring = table.querySelector('.rw-felt-ring')
          const rail = ring.getBoundingClientRect()
          const style = getComputedStyle(ring)
          const left = rail.left + parseFloat(style.borderLeftWidth) / 2
          const right = rail.right - parseFloat(style.borderRightWidth) / 2
          return [['BB', left], ['CO', right]].map(([position, railX]) => {
            const seat = table.querySelector('[data-seat-pos="' + position + '"]').getBoundingClientRect()
            return {
              position, offsetX: (seat.left + seat.right) / 2 - railX,
              offsetY: (seat.top + seat.bottom - rail.top - rail.bottom) / 2,
              inside: seat.left >= surface.left && seat.right <= surface.right &&
                seat.top >= surface.top && seat.bottom <= surface.bottom,
            }
          })
        })()`)
        expect(state).toMatchObject({ pot: 4, collected: 0, chips: { BTN: 2.5, SB: 0.5, BB: 1 } })
        expect(state.amountLabels.sort()).toEqual(['0.5', '1', '2.5'])
        const { SB, BTN, BB } = state.chipPositions
        const rounded = (value) => Math.round(value * 2) / 2 || 0
        measurements.push({ width, conflicts: state.chipConflicts,
          sideSeats: sideSeats.map(({ position, offsetX, offsetY, inside }) => ({
            position, railOffsetX: rounded(offsetX), railOffsetY: rounded(offsetY), inside,
          })),
          SB: rounded(SB.centerOffsetX), BTN: rounded(BTN.centerOffsetX),
          BBGap: rounded(BB.gapX),
        })
        // At the narrowest viewport the pot pill occupies the top edge of the chip's row.
        expect(Math.abs(BB.centerOffsetY)).toBeLessThanOrEqual(width === 320 ? 5 : 0.5)
      }
      expect(measurements).toEqual([1920, 1348, 390, 320].map((width) => ({
        width, conflicts: [], SB: 0, BTN: 0, BBGap: 8,
        sideSeats: ['BB', 'CO'].map((position) => ({ position, railOffsetX: 0, railOffsetY: 0, inside: true })),
      })))
    } finally {
      await send('Emulation.setEmulatedMedia', { features: [] })
      await send('Emulation.clearDeviceMetricsOverride')
    }
  }, 20_000)

  test.each([
    ['zh', '转牌', '已归集底池 9.1 BB', '节点 13×13 GTO 策略矩阵', '78/169 类有策略', '矩阵行动图例', /过牌 .*%.*下注 .*%.*下注 .*%.*下注 .*%.*已求解 1\/6 个组合/],
    ['en', 'Turn', 'Collected pot 9.1 BB', '13 × 13 GTO strategy matrix', '78/169 classes with strategy', 'Matrix action legend', /Check .*%.*Bet .*%.*Bet .*%.*Bet .*%.*Solved 1\/6 combos/],
  ])('the 77 drill grades the linked turn and displays the matrix and pot in %s', async (locale, turn, collectedLabel, heading, coverage, legend, cellTitle) => {
    await open({
      test_cfr: '1', board: 'JsTh4h6c', depth: '100', heroPos: 'BB', villainPos: 'BTN',
      preflop_actions: 'F-F-F-R2.5-F-C', flop_actions: 'X-B33-C', history_spot: '3',
      hand_tmp: '7h7d', fh_groups_selection: 'manual', fh_groups: '77', fh_trainer_mode: 'single_spot',
    }, locale)
    await ready()
    expect(await evaluate('document.documentElement.dataset.locale')).toBe(locale)
    const roleSeats = await evaluate(`[...document.querySelectorAll('${trainerPokerTable} :is([data-hero="true"], [data-villain="true"])')]
      .map(seat => ({ roleText: seat.innerText, position: seat.querySelector('strong').textContent, stack: seat.querySelector('.rw-felt-seat-stack').innerText }))`)
    expect(roleSeats.map(({ position }) => position)).toEqual(['BB', 'BTN'])
    for (const { roleText, stack } of roleSeats) {
      expect(roleText).not.toMatch(/玩家|对手|Hero|Villain/)
      expect(stack).toMatch(/^\d+(\.\d+)?bb$/)
    }
    const tableAtTurn = await readTableChips()
    expect(tableAtTurn).toMatchObject({ pot: 9.1, collected: 9.1, potLabel: `POT 9.1 BB · ${turn}`, collectedLabel })
    expect(tableAtTurn.chips).toEqual({})
    await click(table(0) + ' ' + action)
    const matrix = '[data-tst="trainer-strategy-matrix"]'
    await evaluateUntil(exists(matrix), 'linked turn matrix')
    const strategy = await evaluate(`(() => {
      const matrix = document.querySelector('${matrix}')
      const cell = (hand) => matrix.querySelector('[data-tst="trainer-matrix-cell-' + hand + '"]')
      return {
        cells: matrix.querySelectorAll('[data-coverage]').length,
        solved: matrix.querySelectorAll('[data-coverage="solved"]').length,
        hero: cell('77').dataset.heroHand,
        handClass: cell('77').title,
        excluded: cell('72o').dataset.coverage,
        source: document.querySelector('[data-tst="trainer-hand-strategy"]').dataset.source,
        text: matrix.innerText,
        actionColors: [...cell('77').querySelectorAll('.rw-trainer-matrix-segments > span')]
          .map((segment) => getComputedStyle(segment).backgroundColor),
        legendColors: [...matrix.querySelectorAll(${JSON.stringify(`[aria-label="${legend}"] span[aria-hidden="true"]`)})]
          .filter((swatch) => swatch.offsetWidth > 0 && swatch.offsetHeight > 0)
          .map((swatch) => getComputedStyle(swatch).backgroundColor),
      }
    })()`)
    expect(strategy).toMatchObject({ cells: 169, solved: 78, hero: 'true', excluded: 'out-of-range', source: 'hand-class' })
    expect(strategy.text).toContain(heading)
    expect(strategy.text).toContain(coverage)
    expect(strategy.handClass).toMatch(cellTitle)
    if (locale === 'en') expect(strategy.text).not.toMatch(/\p{Script=Han}/u)
    expect(new Set(strategy.actionColors).size).toBe(4)
    expect(strategy.legendColors).toEqual(strategy.actionColors)
  }, 20_000)

  test.each([
    ['zh', '翻前'],
    ['en', 'Preflop'],
  ])('a single-spot raise after posting the small blind adds only the missing chips to the pot in %s', async (locale, preflop) => {
    await open({
      test_cfr: '1', fh_start_spot: 'preflop', fh_trainer_mode: 'single_spot',
      preflop_actions: 'F-F-F-R2.5', history_spot: '4', heroPos: 'SB', villainPos: 'BTN', depth: '100',
    }, locale)
    const raise = '[data-tst^="trainer-action-R"]:not([data-tst="trainer-action-RAI"])'
    await evaluateUntil(exists(raise), 'preflop raise option', 40_000)
    const before = await readTableChips()
    expect(before).toMatchObject({ pot: 4, collected: 0, potLabel: `POT 4 BB · ${preflop}`, chips: { SB: 0.5, BTN: 2.5, BB: 1 } })
    const raiseTo = await evaluate(`parseFloat(document.querySelector('${raise}').dataset.tst.slice('trainer-action-R'.length))`)
    expect(raiseTo).toBeGreaterThan(2.5)
    await click(raise)
    await waitFor(async () => (await readTableChips()).chips.SB === raiseTo, 'single-spot wager applied')
    const after = await readTableChips()
    expect(after.pot).toBeCloseTo(before.pot + raiseTo - before.chips.SB, 2)
    expect(after).toMatchObject({ collected: 0, potLabel: `POT ${after.pot} BB · ${preflop}` })
    expect(after.chips).toEqual({ SB: raiseTo, BTN: 2.5, BB: 1 })
  }, 50_000)

  test('stopping while a strategy is loading cancels the pending request and leaves no decision', async () => {
    await open({ board: 'AsKd7c', test_pending_solve: '1', hand_tmp: 'AhAd' })
    await evaluateUntil('window.trainerRequests.length > 0', 'pending strategy request')
    await click('[data-tst=btn-stop-session]')
    await click('[data-tst=btn-confirm-stop-session]')
    await evaluateUntil('window.trainerRequestAborted', 'cancelled strategy request')
    await evaluateUntil(exists('[data-tst="btn-start-training"]'), 'training mode chooser')
    expect(await evaluate('window.trainerWrites.length')).toBe(0)
  })

  test('stopping reports a failed write and retries the same result exactly once', async () => {
    await open({ board: 'AsKd7c', fh_trainer_mode: 'single_spot', hand_tmp: 'AhAd' })
    await ready()
    await evaluate('window.trainerWriteMode = "fail"')
    await click(table(0) + ' ' + action)
    await evaluateUntil('document.body.innerText.includes("手牌保存失败")', 'initial failed write')
    await click('[data-tst=btn-stop-session]')
    await click('[data-tst=btn-confirm-stop-session]')
    const rejected = () => evaluateUntil(
      'document.body.innerText.includes("无法保存本次训练") || document.body.innerText.includes("已保存训练对局集")',
      'save result',
    )
    const dialog = 'dialog[aria-label="结束本次训练"][open]'
    const saved = () => evaluate('document.body.innerText.includes("已保存训练对局集")')
    const count = () => evaluate(`(async () => {
      const id = window.trainerWrites[0].sessionId
      const response = await fetch('/poker/practice/practice-hands/?sessionId=' + id)
      return (await response.json()).total
    })()`)
    await rejected()
    expect(await saved()).toBe(false)
    expect(await evaluate(exists(dialog))).toBe(true)
    expect(await count()).toBe(0)

    await evaluate('window.trainerWriteMode = "lose-ack"')
    await click('[data-tst=btn-confirm-stop-session]')
    await evaluateUntil('document.body.innerText.includes("test response unavailable")', 'response failure')
    expect(await saved()).toBe(false)
    expect(await count()).toBe(1)

    await evaluate('window.trainerWriteMode = "normal"')
    await click('[data-tst=btn-confirm-stop-session]')
    await evaluateUntil('document.body.innerText.includes("已保存训练对局集")', 'successful retry')
    expect(await evaluate(exists(dialog))).toBe(false)
    expect(await count()).toBe(1)
    const attempts = await evaluate(decisionWrites)
    expect(new Set(attempts.map((write) => write.writeKey)).size).toBe(1)
    expect(new Set(attempts.map((write) => write.decision.writeKey)).size).toBe(1)
    const savedHand = await persistedHand(attempts[0].writeKey, 'completed')
    expect(savedHand.decisions).toHaveLength(1)
  }, 25_000)

  test('stopping before the river keeps the dealt hand and its decisions as partial', async () => {
    await open({
      fh_start_spot: 'custom_spot', fh_trainer_mode: 'stop_end_of_hand', heroPos: 'BB', villainPos: 'BTN',
      board: 'AsKd7c', hand_tmp: 'AhAd', preflop_actions: 'F-F-F-R2.5-F-C', history_spot: '0',
    })
    await ready()
    await click(table(0) + ' ' + action)
    const first = await evaluateUntil(`${decisionWrites}[0]`, 'saved decision before stop')
    await evaluateUntil(`document.querySelector('${trainerPokerTable} [data-tst="table-pot"]').textContent.includes('转牌')`, 'turn before stop')
    await ready()
    expect(await evaluate(exists('[data-tst="trainer-hand-strategy"]'))).toBe(false)
    await click('[data-tst="btn-stop-session"]')
    await click('[data-tst="btn-confirm-stop-session"]')
    await evaluateUntil('document.body.innerText.includes("已保存训练对局集")', 'saved partial session')
    const hand = await persistedHand(first.writeKey, 'partial')
    expect(hand.board.startsWith('AsKd7c')).toBe(true)
    expect(hand.board).toHaveLength(8)
    expect(hand.decisions).toHaveLength(1)
    expect(hand.result).toBeUndefined()
  }, 20_000)

  test('the session counts one hand across streets and applies its limit to hands', async () => {
    await open()
    await applyModes('即时', '20')
    const getStats = () => evaluate(`(async () => {
      const response = await fetch('/poker/practice/sessions/')
      return (await response.json()).results.find((row) => row.id === window.trainerWrites[0]?.sessionId)
    })()`)
    const goalDialog = 'dialog[aria-label="结束本次训练"][open]'
    for (let hand = 1; hand <= 20; hand++) {
      for (let street = 1; street <= 3; street++) {
        await ready()
        await click(table(0) + ' ' + action)
        await evaluateUntil(decisionWrites + '.length >= ' + ((hand - 1) * 3 + street), 'submitted decision')
        if (hand === 1 && street === 2) {
          const stats = await waitFor(async () => {
            const row = await getStats()
            return row?.movesCount === 2 && row
          }, 'session metrics after two decisions')
          expect(stats).toMatchObject({ handsCount: 1, movesCount: 2 })
        }
        if (hand === 20 && street < 3) {
          expect(await evaluate(exists(goalDialog))).toBe(false)
        }
      }
      if (hand === 1) {
        const writes = await evaluate(decisionWrites)
        expect(new Set(writes.map((write) => write.writeKey)).size).toBe(1)
        const outcome = await persistedHand(writes[0].writeKey, 'completed')
        expect(outcome.board).toHaveLength(10)
        expect(outcome.result).toMatchObject({ kind: 'showdown' })
        expect(outcome.decisions.map(({ actionIndex }) => actionIndex)).toEqual(writes.map((write) => write.decision.actionIndex))
        expect(outcome.decisions.every(({ id }) => Number.isSafeInteger(id) && id > 0)).toBe(true)
        expect(new Set(outcome.decisions.map(({ id }) => id)).size).toBe(3)
        for (const decision of outcome.decisions) expect(outcome.actions[decision.actionIndex].isHero).toBe(true)
        expect(outcome.actions.some((step) => !step.isHero && step.street === 'river')).toBe(true)
      }
      if (hand < 20) {
        await evaluateUntil('document.querySelector(' + JSON.stringify(table(0)) + ').innerText.includes("摊牌")', 'completed hand')
        await click('[data-tst="btn-next-hand-0"]')
      }
    }
    await evaluateUntil(exists(goalDialog), '20-hand goal')
    const stats = await waitFor(async () => {
      const row = await getStats()
      return row?.movesCount === 60 && row
    }, 'final session metrics')
    expect(stats).toMatchObject({ handsCount: 20, movesCount: 60 })
  }, 60_000)

  test('frequency answers stay on their table and action shortcuts do not submit them', async () => {
    await open()
    await applyModes('2', '频率', '单点决策')
    const slider = (index) => table(index) + ' input[type="range"]'
    await evaluateUntil(exists(slider(0)) + ' && ' + exists(slider(1)), 'sliders on both tables')
    const values = () => evaluate(`[${JSON.stringify(slider(0))}, ${JSON.stringify(slider(1))}].map(sel => document.querySelector(sel).value)`)
    expect(await values()).toEqual(['100', '100'])
    await evaluate(`(() => {
      const field = document.querySelector(${JSON.stringify(slider(0))})
      field.value = '45'
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    await evaluateUntil('document.querySelector(' + JSON.stringify(table(0)) + ').innerText.includes("45%")', 'table 1 slider input')
    expect(await values()).toEqual(['45', '100'])
    await evaluate('window.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true }))')
    await Bun.sleep(150)
    expect(await evaluate('window.trainerWrites.length')).toBe(0)
    expect(await values()).toEqual(['45', '100'])

    await button(table(1) + ' button', '提交频率')
    const tableTwo = await evaluateUntil(`${decisionWrites}[0]`, 'table 2 frequency submission')
    expect(tableTwo.decision.answer.frequencies.X).toBe(100)
    expect(await evaluate(`Array.from(document.querySelectorAll('${table(0)} button')).find(el => el.textContent.trim() === '提交频率').disabled`)).toBe(true)
    await evaluate(`(() => {
      const field = document.querySelectorAll(${JSON.stringify(slider(0))})[1]
      field.value = '55'
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    await evaluateUntil(`document.querySelector('${table(0)}').innerText.includes('合计 100%')`, 'complete frequency mix')
    await button(table(0) + ' button', '提交频率')
    const tableOne = await evaluateUntil(`${decisionWrites}[1]`, 'table 1 frequency submission')
    expect(tableOne.decision.answer.frequencies.X).toBe(45)
    expect(tableOne.writeKey).not.toBe(tableTwo.writeKey)
    for (const { writeKey } of [tableOne, tableTwo]) {
      const hand = await persistedHand(writeKey, 'completed')
      const entry = hand.actions[hand.decisions[0].actionIndex]
      expect(hand.result).toMatchObject({ kind: 'exercise', potBb: entry.potBb })
      expect(entry.potAfterBb).toBe(entry.potBb)
      expect(entry.addedBb ?? 0).toBe(0)
    }
  }, 20_000)

  test('a two-table practice link deals both tables at the linked node', async () => {
    await open({
      fh_start_spot: 'custom_spot', fh_trainer_tables: '2', fh_trainer_mode: 'single_spot',
      depth: '40', board: 'AsKd7c4h', hand_tmp: 'AhAd', history_spot: '3', preflop_actions: 'F-F-F-R2.5-F-C', flop_actions: 'X-X', turn_actions: 'X',
    })
    await ready()
    await ready(1)
    const contents = await evaluate(`[0, 1].map(index => document.querySelector('[data-tst="trainer-table-' + index + '"]').innerText)`)
    for (const content of contents) expect(content).toContain('转牌')
    expect(await evaluate('window.trainerRequests.every((query) => query.board === "AsKd7c4h" && query.depth === "40" && query.history_spot === "3")')).toBe(true)

    await click(table(1) + ' ' + action)
    const right = await evaluateUntil(`${decisionWrites}[0]`, 'right table decision')
    await persistedHand(right.writeKey, 'completed')
    await click(table(0) + ' ' + action)
    const left = await evaluateUntil(`${decisionWrites}[1]`, 'left table decision')
    await persistedHand(left.writeKey, 'completed')
    await click('[data-tst="btn-repeat-hand-1"]')
    await ready(1)
    await click(table(1) + ' ' + action)
    const replay = await evaluateUntil(`${decisionWrites}[2]`, 'right table repeated decision')
    expect(new Set([right.writeKey, left.writeKey, replay.writeKey]).size).toBe(3)
    expect(await persistedHand(replay.writeKey, 'completed')).toMatchObject({ board: right.board, holeCards: right.holeCards })
    const list = await evaluate(`fetch('/poker/practice/practice-hands/?sessionId=' + ${JSON.stringify(right.sessionId)}).then(r => r.json())`)
    expect(list.total).toBe(3)
    expect(list.rows.every((row) => row.decisions.length === 1)).toBe(true)
  }, 20_000)

  test('submitting on table two leaves table one waiting for a player action', async () => {
    await open()
    await applyModes('2', '单点决策')
    await ready()
    await ready(1)
    await click(table(1) + ' ' + action)
    await evaluateUntil(decisionWrites + '.length === 1', 'table 2 answer')
    await click(table(0))
    await Bun.sleep(7500)
    await ready(0)
    expect(await evaluate(decisionWrites + '.length')).toBe(1)
    expect(await evaluate('document.querySelector(".rw-trainer-stage").innerText.includes("⏱")')).toBe(false)
    await click(table(0) + ' ' + action)
    await evaluateUntil(decisionWrites + '.length === 2', 'explicit table 1 answer')
  }, 25_000)
})
