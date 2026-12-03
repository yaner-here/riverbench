/** @jsxImportSource remix/component */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { DEMO_BATCHES } from '../app/features/analyze/public/uploads/demo-hands.ts'
import { DEFAULT_GAME_MODES } from '../app/features/study/public/game-modes/catalog.ts'
import { computePreflopFallbackSpot } from '../app/data/public/preflop-spot.ts'
import { DEFAULT_SOLVED_NLH_SPOT as DEFAULT_OFFLINE_SPOT } from '../app/features/study/public/spot/default-solved-spot.ts'
import { solveCustomSpotInBrowser } from '../app/data/public/browser-cfr.ts'
import { CASH_6MAX_100BB_OPENERS } from '../app/data/public/cash-6max-100bb-reference.ts'
import { cards, cardText, grid as handClasses, handClass, parseRange } from '../app/data/public/poker.js'
import type { BrowserSolveRequest } from '../app/data/public/solver-client.ts'
import { nativeCardToJs } from '../app/data/public/wasm-solver.ts'
import type { StudyWasmRun } from '../app/features/study/public/spot/spot-export.ts'
import { openGtoLibrarySqlite } from '../app/data/storage/drizzle/connection.ts'
import { gtoFlopReports, gtoGameModes, gtoNodes } from '../app/data/storage/drizzle/gto-schema.ts'
import { createDrizzleStorageContext } from '../app/data/storage/index.ts'
import { createAppRouter } from '../app/router.ts'
import type { HandResultsSummary } from '../app/data/public/hand-history-types.ts'
import { CASH_HAND, MULTIWAY_ALL_IN_HAND, SECOND_CASH_HAND } from './fixtures/analyze-reports-histories.ts'
import { livePreflopAncestors } from './fixtures/live-preflop.ts'
import { SAMPLE_POKERSTARS_HAND } from './fixtures/sample-hand-history.ts'
import { DECISION_LINE_HISTORIES } from './fixtures/decision-line-review.ts'
import { practiceHandWrite } from './fixtures/practice-hand.ts'

interface RectBox {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

interface NavGeometry {
  vw: number
  vh: number
  play: RectBox
  study: RectBox
  practice: RectBox
  analyze: RectBox
  navCenterX: number
  headerBottom: number
  megaVisible: boolean
  megaPane: string | null
  megaHostRect: RectBox | null
  megaPanelRect: RectBox | null
  ploExpanded: boolean
  plo4Rect: RectBox | null
  plo5Rect: RectBox | null
  popoversHidden: boolean
}

const BROWSER_CANDIDATES = [
  process.env.RW_ACCEPTANCE_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter((p): p is string => Boolean(p))

function findBrowserExecutable(): string | null {
  for (const candidate of BROWSER_CANDIDATES) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

async function openStudyRangeSettings(browser: CdpSession) {
  const dialog = '[data-tst="study-range-settings-dialog"][open]'
  if (await browser.eval(`Boolean(document.querySelector('${dialog}'))`)) return
  const opener = '[data-tst="study-range-settings-open"]:enabled'
  const deadline = Date.now() + 8_000
  while (Date.now() < deadline && !(await browser.eval(`Boolean(document.querySelector('${opener}'))`))) await sleep(50)
  await browser.clickSelector(opener)
  expect(await browser.eval(`Boolean(document.querySelector('${dialog}'))`)).toBe(true)
}

const studyRangeTile = (street: string, seat: string) =>
  `[data-tst="study-range-tile"][data-street="${street}"][data-seat="${seat}"]`
const studyRangeInput = '[data-tst="study-street-range-input"]'

async function selectStudyRangeStreet(browser: CdpSession, street: string) {
  const tab = `#study-range-tab-${street}`
  if (await browser.eval(`document.querySelector('${tab}').getAttribute('aria-selected')`) !== 'true') {
    await browser.clickSelector(tab)
  }
}

async function setStudyStreetRange(browser: CdpSession, street: string, seat: string, range: string, save = true) {
  await selectStudyRangeStreet(browser, street)
  await browser.clickSelector(studyRangeTile(street, seat))
  await browser.eval(`(() => {
    const input = document.querySelector('${studyRangeInput}');
    input.value = ${JSON.stringify(range)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`)
  const saveButton = '[data-tst="study-range-save"]:enabled'
  if (save && await browser.eval(`Boolean(document.querySelector('${saveButton}'))`)) await browser.clickSelector(saveButton)
}

async function configureStudySolver(browser: CdpSession, entries: Record<string, string>) {
  if (await browser.eval(`Boolean(document.querySelector('[data-tst="study-range-settings-dialog"][open]'))`)) {
    await browser.clickSelector('[data-tst="study-range-settings-close"]')
  }
  await browser.clickSelector('[data-tst="study-solver-settings-open"]')
  for (const [name, value] of Object.entries(entries)) {
    const numeric = name.includes('-wasm-')
    const option = numeric ? `input[name="${name}"]` : `[data-tst="study-${name}-${value}"]`
    const tabId = await browser.eval<string | null>(`document.querySelector(${JSON.stringify(option)})
      ?.closest('[role="tabpanel"][hidden]')?.getAttribute('aria-labelledby') ?? null`)
    if (tabId) await browser.clickSelector(`#${tabId}`)
    if (numeric) {
      await browser.eval(`document.querySelector(${JSON.stringify(option)}).value = ${JSON.stringify(value)}`)
    } else await browser.clickSelector(option)
  }
  await browser.clickSelector('[data-tst="study-solver-settings-apply"]')
}

class CdpSession {
  private ws: WebSocket
  private nextId = 1
  private pending = new Map<
    number,
    { resolve: (value: any) => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> }
  >()
  private loadResolvers: Array<() => void> = []
  private activeRequests = new Set<string>()
  public exceptions: string[] = []
  public failedRequests: Array<{ url: string; status: number; type: string }> = []

  constructor(wsUrl: string) {
    this.ws = new WebSocket(wsUrl)
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data)) as {
        id?: number
        result?: any
        error?: { message?: string }
        method?: string
        params?: any
      }
      if (typeof msg.id === 'number') {
        const entry = this.pending.get(msg.id)
        if (!entry) return
        this.pending.delete(msg.id)
        clearTimeout(entry.timer)
        if (msg.error) {
          entry.reject(new Error(msg.error.message || 'CDP command failed'))
        } else {
          entry.resolve(msg.result)
        }
        return
      }
      this.handleEvent(msg.method ?? '', msg.params)
    })
  }

  async ready(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP WebSocket connect timeout')), 8000)
      this.ws.addEventListener(
        'open',
        () => {
          clearTimeout(timer)
          resolve()
        },
        { once: true },
      )
      this.ws.addEventListener(
        'error',
        () => {
          clearTimeout(timer)
          reject(new Error('CDP WebSocket error'))
        },
        { once: true },
      )
    })
  }

  private handleEvent(method: string, params: any) {
    if (method === 'Page.loadEventFired') {
      const resolvers = this.loadResolvers.splice(0, this.loadResolvers.length)
      for (const r of resolvers) r()
    } else if (method === 'Runtime.exceptionThrown') {
      const details = params?.exceptionDetails
      const desc =
        details?.exception?.description ||
        details?.text ||
        JSON.stringify(details ?? 'Unknown Runtime.exceptionThrown')
      this.exceptions.push(String(desc))
    } else if (method === 'Page.javascriptDialogOpening') {
      void this.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => undefined)
    } else if (method === 'Network.requestWillBeSent') {
      const url = String(params?.request?.url ?? '')
      if (params?.requestId && !url.startsWith('data:') && !url.startsWith('blob:')) {
        this.activeRequests.add(String(params.requestId))
      }
    } else if (
      method === 'Network.loadingFinished' ||
      method === 'Network.loadingFailed' ||
      method === 'Network.requestServedFromCache'
    ) {
      if (params?.requestId) this.activeRequests.delete(String(params.requestId))
    } else if (method === 'Network.responseReceived') {
      const url = String(params?.response?.url ?? '')
      const status = Number(params?.response?.status ?? 0)
      const type = String(params?.type ?? '')
      if (status >= 500 || (url.includes('/assets/') && status >= 400)) {
        this.failedRequests.push({ url, status, type })
      } else if (url.startsWith('http://127.0.0.1:') && status === 404 && !url.includes('not-a-section')) {
        this.failedRequests.push({ url, status, type })
      }
    }
  }

  send<T = any>(method: string, params: Record<string, unknown> = {}, timeoutMs = 8000): Promise<T> {
    const id = this.nextId++
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`CDP timeout for ${method}`))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  async init(width = 1440, height = 900): Promise<void> {
    await this.send('Page.enable')
    await this.send('Runtime.enable')
    await this.send('DOM.enable')
    await this.send('Network.enable')
    await this.setViewport(width, height)
  }

  async setViewport(width: number, height: number): Promise<void> {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await sleep(16)
  }

  async eval<T = any>(expression: string): Promise<T> {
    const res = await this.send<{
      result?: { value?: T; type?: string; description?: string }
      exceptionDetails?: { text?: string; exception?: { description?: string } }
    }>('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
    if (res.exceptionDetails) {
      const msg = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval exception'
      throw new Error(`Runtime.evaluate failed: ${msg}`)
    }
    return res.result?.value as T
  }

  async waitForIdle(maxWaitMs = 700): Promise<void> {
    const deadline = Date.now() + maxWaitMs
    while (this.activeRequests.size > 0 && Date.now() < deadline) {
      await sleep(20)
    }
    await sleep(20)
  }

  async navigate(url: string, commandTimeoutMs = 8000): Promise<void> {
    this.activeRequests.clear()
    const loadPromise = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, Math.max(6000, commandTimeoutMs - 2000))
      this.loadResolvers.push(() => {
        clearTimeout(timer)
        resolve()
      })
    })
    await this.send('Page.navigate', { url }, commandTimeoutMs)
    await loadPromise
    const readyDeadline = Date.now() + 4000
    while (Date.now() < readyDeadline) {
      const ready = await this.eval<boolean>(
        `document.readyState === 'complete' && Boolean(document.body) && (!document.querySelector('header.rw-topbar') || Boolean(document.querySelector('header.rw-topbar[data-hydrated="true"]')))`,
      )
      if (ready) break
      await sleep(25)
    }
    await this.waitForIdle(700)
  }

  async moveMouse(x: number, y: number): Promise<void> {
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x,
      y,
      pointerType: 'mouse',
    })
  }

  async clickPoint(x: number, y: number): Promise<void> {
    await this.moveMouse(x, y)
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button: 'left',
      clickCount: 1,
      pointerType: 'mouse',
    })
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button: 'left',
      clickCount: 1,
      pointerType: 'mouse',
    })
  }

  async hoverSelector(selector: string, waitMs = 120): Promise<RectBox> {
    const rect = await this.eval<RectBox | null>(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    })()`)
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      throw new Error(`Cannot hover selector (missing or zero-size): ${selector}`)
    }
    await this.moveMouse(rect.left + rect.width / 2, rect.top + rect.height / 2)
    await sleep(waitMs)
    return rect
  }

  async clickSelector(selector: string, waitMs = 30): Promise<RectBox> {
    const rect = await this.eval<RectBox | null>(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    })()`)
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      throw new Error(`Cannot click selector (missing or zero-size): ${selector}`)
    }
    await this.clickPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
    await sleep(waitMs)
    await this.waitForIdle(400)
    return rect
  }

  async pressEscape(): Promise<void> {
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Escape',
      code: 'Escape',
      windowsVirtualKeyCode: 27,
      nativeVirtualKeyCode: 27,
    })
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Escape',
      code: 'Escape',
      windowsVirtualKeyCode: 27,
      nativeVirtualKeyCode: 27,
    })
    await sleep(40)
  }

  close() {
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer)
      entry.reject(new Error('CDP session closed'))
      this.pending.delete(id)
    }
    try {
      this.ws.close()
    } catch {}
  }
}

async function launchBrowserAndConnect(executablePath: string): Promise<{
  cdp: CdpSession
  closeBrowser: () => Promise<void>
}> {
  const profileDir = mkdtempSync(join(tmpdir(), 'rw-cdp-profile-'))
  const proc = Bun.spawn(
    [
      executablePath,
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      `--user-data-dir=${profileDir}`,
      '--window-size=1440,900',
      'about:blank',
    ],
    {
      stdout: 'ignore',
      stderr: 'pipe',
    },
  )

  let cdp: CdpSession | null = null
  const closeBrowser = async () => {
    try {
      cdp?.close()
    } catch {}
    try {
      proc.kill()
    } catch {}
    if (process.platform === 'win32' && proc.pid) {
      try {
        const killer = Bun.spawn(['taskkill', '/PID', String(proc.pid), '/T', '/F'], {
          stdout: 'ignore',
          stderr: 'ignore',
        })
        await killer.exited.catch(() => undefined)
      } catch {}
    }
    await Promise.race([proc.exited.catch(() => undefined), sleep(1000)])
    try {
      rmSync(profileDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 50 })
    } catch {}
  }

  try {
    let debugPort: number | null = null
    let stderrText = ''
    const reader = proc.stderr.getReader()
    const decoder = new TextDecoder()

    const stderrPump = (async () => {
      try {
        while (true) {
          const { value, done } = await reader.read()
          if (done) break
          stderrText += decoder.decode(value, { stream: true })
          const m = stderrText.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//)
          if (m?.[1]) debugPort = Number(m[1])
        }
      } catch {}
    })()

    const portFile = join(profileDir, 'DevToolsActivePort')
    const deadline = Date.now() + 10000
    while (debugPort === null && Date.now() < deadline) {
      if (existsSync(portFile)) {
        try {
          const raw = readFileSync(portFile, 'utf8').trim().split(/\r?\n/)
          const parsedPort = Number(raw[0])
          if (Number.isInteger(parsedPort) && parsedPort > 0) {
            debugPort = parsedPort
            break
          }
        } catch {}
      }
      await sleep(25)
    }

    if (!debugPort) {
      void stderrPump
      throw new Error(`Timed out waiting for headless browser DevTools port. stderr=${stderrText.slice(0, 400)}`)
    }

    let targetWsUrl = ''
    const listDeadline = Date.now() + 5000
    while (!targetWsUrl && Date.now() < listDeadline) {
      try {
        const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`)
        if (res.ok) {
          const targets = (await res.json()) as Array<{ type?: string; webSocketDebuggerUrl?: string }>
          const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
          if (pageTarget?.webSocketDebuggerUrl) {
            targetWsUrl = pageTarget.webSocketDebuggerUrl
            break
          }
        }
      } catch {}
      await sleep(25)
    }

    if (!targetWsUrl) {
      throw new Error(`No inspectable page target on DevTools port ${debugPort}`)
    }

    cdp = new CdpSession(targetWsUrl)
    await cdp.ready()
    await cdp.init(1440, 900)
    return { cdp, closeBrowser }
  } catch (err) {
    await closeBrowser()
    throw err
  }
}

async function seedAndStartTestServer() {
  const dir = mkdtempSync(join(tmpdir(), 'rw-acceptance-'))
  const gtoPath = join(dir, 'gto.sqlite')
  const wbPath = join(dir, 'wb.sqlite')
  const denseBoard = 'Th7h3s'
  const denseCombos = parseRange('*', cards(denseBoard)).map(({ a, b }, index) => ({
    ...DEFAULT_OFFLINE_SPOT.combos[0]!,
    combo: cardText(a) + cardText(b),
    hand: handClass(a, b),
    ev: index / 100 - 5,
  }))
  const denseStudySpot = {
    ...DEFAULT_OFFLINE_SPOT,
    board: denseBoard,
    spotKey: DEFAULT_OFFLINE_SPOT.spotKey.replace(DEFAULT_OFFLINE_SPOT.board, denseBoard),
    combos: denseCombos,
    heroRangeCount: denseCombos.length,
    solverSource: 'baseline_fallback',
  }

  const gtoSeed = openGtoLibrarySqlite(gtoPath, { readonly: false })
  try {
    for (const mode of DEFAULT_GAME_MODES.slice(0, 12)) {
      gtoSeed.db
        .insert(gtoGameModes)
        .values({
          modeKey: mode.id,
          variant: mode.variant,
          format: mode.format,
          gameType: mode.gameType,
          players: mode.players,
          stackBb: mode.stackBb,
          treeStyle: mode.treeStyle,
          stakes: mode.stakes,
          openSize: mode.openSize,
          cashDrop: mode.cashDrop,
          name: mode.name,
          isDefault: mode.isDefault ? 1 : 0,
          nodeCount: mode.nodeCount,
          spotCount: mode.spotCount,
        })
        .onConflictDoNothing()
        .run()
    }

    const nl50Solved = solveCustomSpotInBrowser({
      board: 'AsKd7c',
      pot: 5.5,
      stack: 97,
      oopRange: 'AA,KK,QQ,AKs,AQs,JTs,77',
      ipRange: 'AA,KK,QQ,JJ,AKs,AQs,AQo,KQs,T9s',
      betSizes: [33, 75],
      iterations: 60,
      actor: 'OOP',
    })

    const spotsToSeed = [
      {
        spotKey: DEFAULT_OFFLINE_SPOT.spotKey,
        gametype: DEFAULT_OFFLINE_SPOT.gametype,
        depth: DEFAULT_OFFLINE_SPOT.depth,
        preflopActions: DEFAULT_OFFLINE_SPOT.preflopActions,
        board: DEFAULT_OFFLINE_SPOT.board,
        actorPos: DEFAULT_OFFLINE_SPOT.actorPos,
        villainPos: DEFAULT_OFFLINE_SPOT.villainPos,
        potType: DEFAULT_OFFLINE_SPOT.potType,
        potBb: DEFAULT_OFFLINE_SPOT.potBb,
        stackBb: DEFAULT_OFFLINE_SPOT.stackBb,
        payload: {
          ...DEFAULT_OFFLINE_SPOT,
          solverSource: 'baseline_fallback',
          breakdown: DEFAULT_OFFLINE_SPOT.breakdown.map((row, index) =>
            index === 0 ? { ...row, category: '同花听牌', group: 'draw' as const } : row,
          ),
        },
      },
      {
        ...denseStudySpot,
        payload: denseStudySpot,
      },
      {
        spotKey: 'Cash6mGeneral_6mNL50R50|100|F-F-F-R2.5-F-C|0|AsKd7c|||',
        gametype: 'Cash6mGeneral_6mNL50R50',
        depth: '100',
        preflopActions: 'F-F-F-R2.5-F-C',
        board: 'AsKd7c',
        actorPos: 'BB',
        villainPos: 'BTN',
        potType: 'SRP',
        potBb: 5.5,
        stackBb: 97,
        payload: {
          spotKey: 'Cash6mGeneral_6mNL50R50|100|F-F-F-R2.5-F-C|0|AsKd7c|||',
          gametype: 'Cash6mGeneral_6mNL50R50',
          depth: '100',
          street: 'flop',
          board: 'AsKd7c',
          preflopActions: 'F-F-F-R2.5-F-C',
          flopActions: '',
          turnActions: '',
          riverActions: '',
          historySpot: 0,
          actorPos: 'BB',
          villainPos: 'BTN',
          potType: 'SRP',
          potBb: 5.5,
          stackBb: 97,
          exactPrecomputed: true,
          solverSource: 'native_cfr',
          actions: nl50Solved.actions,
          heroRangeCount: 120,
          villainRangeCount: 100,
          avgEv: nl50Solved.avgEv,
          avgEq: nl50Solved.avgEq,
          avgEqr: nl50Solved.avgEqr,
          matrix: nl50Solved.matrix,
          combos: nl50Solved.combos,
          breakdown: nl50Solved.breakdown,
          blockers: nl50Solved.blockers,
        },
      },
    ]

    for (const [solverSource, preflopActions, historySpot] of [
      ['sampled_mccfr', 'R2.5-F-F-C-C', 5],
      ['baseline_fallback', 'R2.5-F-F-C', 4],
      ['baseline_fallback', 'R2.5-F-F-F-F', 5],
    ] as const) {
      const preview = computePreflopFallbackSpot({
        gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', preflopActions, historySpot, solve: false,
      })
      const { preflopActionPreview: _, ...spot } = preview
      const payload = {
        ...spot,
        solverSource,
        sampleEvidence: solverSource === 'sampled_mccfr' ? {
          modelSha256: 'a'.repeat(64), continuation: 'sampled-showdown', rangeSource: 'test-priors',
          livePositions: ['UTG', 'BTN', 'SB', 'BB'], seeds: [42, 43],
          trainingIterations: 600000, evaluationIterations: 400000, sampledNashConvBb100: -0.125,
          conditionalStatsAvailable: false, sampledBrEvaluation: 'holdout' as const,
        } : undefined,
        actions: spot.actions.map((action) => ({ ...action, totalFreq: action.code === 'C' ? 0.25 : 0.75 / (spot.actions.length - 1) })),
        heroRangeCount: 6,
        matrix: { AA: { ...spot.matrix.AA, combos: 6, reach: 1, ev: 0.5, eq: 0.65, probs: { C: 0.25, F: 0.75 } } },
      }
      gtoSeed.db.insert(gtoNodes).values({
        ...spot,
        payloadZstd: Buffer.from(Bun.zstdCompressSync(new TextEncoder().encode(JSON.stringify(payload)))),
      }).run()
    }

    for (const payload of livePreflopAncestors()) {
      gtoSeed.db.insert(gtoNodes).values({
        ...payload,
        payloadZstd: Buffer.from(Bun.zstdCompressSync(new TextEncoder().encode(JSON.stringify(payload)))),
      }).run()
    }

    for (const s of spotsToSeed) {
      gtoSeed.db
        .insert(gtoNodes)
        .values({
          spotKey: s.spotKey,
          gametype: s.gametype,
          depth: s.depth,
          preflopActions: s.preflopActions,
          flopActions: '',
          turnActions: '',
          riverActions: '',
          board: s.board,
          historySpot: 0,
          street: 'flop',
          actorPos: s.actorPos,
          villainPos: s.villainPos,
          potType: s.potType,
          potBb: s.potBb,
          stackBb: s.stackBb,
          payloadZstd: Buffer.from(Bun.zstdCompressSync(new TextEncoder().encode(JSON.stringify(s.payload)))),
        })
        .onConflictDoNothing()
        .run()
    }

    const sparseRiverNode = {
      spotKey: 'six-way-sparse-river', gametype: 'Cash6mGeneral_6mNL25R25', depth: '30',
      preflopActions: 'C-C-R4.5-C-C-C-C-C', flopActions: 'B33-F-C-F-F-F', turnActions: 'X-X', riverActions: '',
      board: 'Ac3hKhAdAh', historySpot: 8, street: 'river', actorPos: 'SB', villainPos: 'UTG',
      potType: 'SRP', potBb: 44.8, stackBb: 16.6,
    }
    gtoSeed.db.insert(gtoNodes).values({
      ...sparseRiverNode,
      payloadZstd: Buffer.from(Bun.zstdCompressSync(new TextEncoder().encode(JSON.stringify({
        ...DEFAULT_OFFLINE_SPOT, ...sparseRiverNode, solverSource: 'baseline_fallback',
        matrix: { JJ: DEFAULT_OFFLINE_SPOT.matrix.JJ },
      })))),
    }).run()

    for (const rep of [
      {
        flop: 'AsKd7c',
        suitClass: 'rainbow',
        pairClass: 'unpaired',
        connClass: 'disconnected',
        highCard: 'A',
        midCard: 'K',
        lowCard: '7',
      },
      {
        flop: 'Ts7h3s',
        suitClass: 'flush_draw',
        pairClass: 'unpaired',
        connClass: 'disconnected',
        highCard: 'T',
        midCard: '7',
        lowCard: '3',
      },
      {
        flop: 'QhJd9s',
        suitClass: 'rainbow',
        pairClass: 'unpaired',
        connClass: 'connected',
        highCard: 'Q',
        midCard: 'J',
        lowCard: '9',
      },
    ]) {
      gtoSeed.db
        .insert(gtoFlopReports)
        .values({
          gametype: 'Cash6mGeneral_6mNL50R50',
          depth: '100',
          preflopActions: 'F-F-F-R2.5-F-C',
          ...rep,
          subset25: 1,
          subset49: 1,
          subset85: 1,
          oopEq: 44.5,
          ipEq: 55.5,
          oopEv: 2.1,
          ipEv: 3.4,
          potBb: 5.5,
          actionFreqsJson: JSON.stringify({ X: 0.45, B33: 0.35, B75: 0.15, B125: 0.05 }),
        })
        .run()
    }
  } finally {
    gtoSeed.sqlite.close()
  }

  const storage = createDrizzleStorageContext({
    workbenchDbPath: wbPath,
    gtoDbPath: gtoPath,
    readonlyGto: true,
    seedDefaults: true,
  })
  const app = createAppRouter({ storage })
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    maxRequestBodySize: 16 * 1024 * 1024,
    fetch(request) {
      return app.fetch(request)
    },
  })

  const baseUrl = `http://127.0.0.1:${server.port}`

  for (const demo of DEMO_BATCHES.slice(0, 2)) {
    await fetch(`${baseUrl}/hand-history/upload/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(demo),
    })
  }
  const sessRes = await fetch(`${baseUrl}/poker/practice/sessions/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Acceptance Seed Session',
      format: 'Cash',
      handsCount: 0,
      movesCount: 0,
      mistakesCount: 0,
      gtoScoreAvg: 0,
      evLossTotal: 0,
      evLossAvg: 0,
      freqDiffAvg: 0,
      gradingCounts: { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
    }),
  })
  const sess = (await sessRes.json()) as { id: string }
  const practiceWrite = practiceHandWrite({ sessionId: sess.id, holeCards: 'AhAd', board: 'AsKd7c', gtoScore: 98, freqDiffPct: 2 })
  const seededHand = await fetch(`${baseUrl}/poker/practice/practice-hands/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(practiceWrite),
  })
  if (!seededHand.ok) throw new Error(`Practice hand fixture failed (${seededHand.status})`)
  const practiceHand = { ...await seededHand.json() as { id: number }, sessionId: sess.id }
  await fetch(`${baseUrl}/solutions/saved-spots/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'CO vs BB Seed Spot',
      gametype: 'Cash6mGeneral_6mNL25R25',
      depth: '30',
      urlQuery: 'board=Ts7h3s',
      configJson: JSON.stringify({ gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', board: 'Ts7h3s' }),
      starred: true,
    }),
  })
  await fetch(`${baseUrl}/poker/saved-filters/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      scope: 'analyze',
      name: 'Seeded SRP Filter',
      filterJson: JSON.stringify({ potTypes: ['SRP'] }),
    }),
  })

  return {
    baseUrl,
    app,
    practiceHand,
    denseStudySpot,
    cleanup: async () => {
      try {
        await server.stop(true)
      } catch {}
      try {
        storage.close()
      } catch {}
      Bun.gc(true)
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
      } catch {}
    },
  }
}

async function readNavGeometry(cdp: CdpSession): Promise<NavGeometry> {
  return await cdp.eval<NavGeometry>(`(() => {
    const box = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const play = box('[data-tst="play_menu_link_main"]');
    const study = box('[data-tst="study-menu-opener"]');
    const practice = box('[data-tst="practice-menu-opener"]');
    const analyze = box('[data-tst="analyze-menu-opener"]');
    const host = document.querySelector('.rw-megamenu-host');
    const panel = document.querySelector('.rw-megamenu-panel');
    const hostStyle = host ? getComputedStyle(host) : null;
    const megaVisible = Boolean(host && !host.hidden && hostStyle && hostStyle.display !== 'none' && host.getBoundingClientRect().width > 0);
    const ploGroup = document.querySelector('.rw-variant-plo-group');
    const popoversHidden = Array.from(document.querySelectorAll('.rw-popover-menu')).every((el) => {
      const st = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return el.hidden && st.display === 'none' && r.width === 0 && r.height === 0;
    });
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      play,
      study,
      practice,
      analyze,
      headerBottom: box('.rw-topbar')?.bottom ?? -1,
      navCenterX: play && analyze ? (play.left + analyze.right) / 2 : -1,
      megaVisible,
      megaPane: panel ? panel.getAttribute('data-pane') : null,
      megaHostRect: megaVisible ? box('.rw-megamenu-host') : null,
      megaPanelRect: megaVisible && panel ? box('.rw-megamenu-panel') : null,
      ploExpanded: ploGroup?.getAttribute('data-collapsed') === 'false',
      plo4Rect: box('[data-tst="variant-switcher-plo4"]'),
      plo5Rect: box('[data-tst="variant-switcher-plo5"]'),
      popoversHidden,
    };
  })()`)
}

async function assertNoOverflow(cdp: CdpSession, label: string) {
  const metrics = await cdp.eval<{ scrollWidth: number; clientWidth: number }>(
    `({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth })`,
  )
  if (metrics.scrollWidth > metrics.clientWidth + 2) {
    throw new Error(
      `Horizontal overflow on ${label}: scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth}`,
    )
  }
}

async function sweepVisibleButtons(
  cdp: CdpSession,
  opts: {
    skipTsts?: string[]
    skipTexts?: string[]
    maxButtons?: number
  } = {},
): Promise<number> {
  const skipTsts = new Set([
    'btn-logout',
    'account-logout-btn',
    'account-delete-btn',
    ...(opts.skipTsts ?? []),
  ])
  const skipTexts = new Set(['注销登录', '退出登录', '删除', ...(opts.skipTexts ?? [])])
  const maxButtons = opts.maxButtons ?? 30

  const clickedKeys = new Set<string>()
  let count = 0
  let matrixSampleCount = 0
  let railSampleCount = 0

  for (let pass = 0; pass < maxButtons; pass++) {
    const nextBtn = await cdp.eval<{
      key: string
      isMatrix: boolean
      isRail: boolean
      x: number
      y: number
    } | null>(`(() => {
      const openDialog = document.querySelector('dialog[open]');
      const root = openDialog || document.querySelector('main.rw-main') || document.body;
      const skipTsts = new Set(${JSON.stringify([...skipTsts])});
      const skipTexts = new Set(${JSON.stringify([...skipTexts])});
      const clicked = new Set(${JSON.stringify([...clickedKeys])});
      const matrixSampled = ${matrixSampleCount};
      const railSampled = ${railSampleCount};
      const buttons = Array.from(root.querySelectorAll('button:not([disabled])'));
      for (let i = 0; i < buttons.length; i++) {
        const b = buttons[i];
        if (b.closest('header.rw-topbar') && !openDialog) continue;
        if (b.closest('[hidden]')) continue;
        const isMatrix = b.classList.contains('rw-matrix-cell') || (b.getAttribute('data-tst') || '').startsWith('filter-hole-card-');
        if (isMatrix && matrixSampled >= 2) continue;
        const isRail = b.getAttribute('data-rail-btn') === 'true';
        if (isRail && railSampled >= 1) continue;
        const tst = b.getAttribute('data-tst') || '';
        const txt = (b.textContent || '').trim().replace(/\\s+/g, ' ');
        const aria = b.getAttribute('aria-label') || '';
        if (skipTsts.has(tst)) continue;
        if (skipTexts.has(txt)) continue;
        if (b.type === 'submit' && !openDialog) continue;
        if (openDialog && (aria === '关闭' || txt === '关闭' || txt === '✕' || txt === '取消')) continue;
        const st = getComputedStyle(b);
        if (st.display === 'none' || st.visibility === 'hidden' || st.pointerEvents === 'none') continue;
        const r = b.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        const key = tst || aria || txt || ('btn-' + i);
        if (clicked.has(key)) continue;
        b.scrollIntoView({ block: 'center', inline: 'nearest' });
        const r2 = b.getBoundingClientRect();
        if (r2.width < 4 || r2.height < 4) continue;
        return { key, isMatrix, isRail, x: r2.left + r2.width / 2, y: r2.top + r2.height / 2 };
      }
      if (openDialog) {
        return { key: '__CLOSE_OPEN_DIALOG__', isMatrix: false, isRail: false, x: -1, y: -1 };
      }
      return null;
    })()`)

    if (!nextBtn) break

    if (nextBtn.key === '__CLOSE_OPEN_DIALOG__') {
      await cdp.eval(`(() => {
        const d = document.querySelector('dialog[open]');
        if (d) d.close();
      })()`)
      await sleep(15)
      continue
    }

    clickedKeys.add(nextBtn.key)
    if (nextBtn.isMatrix) matrixSampleCount++
    if (nextBtn.isRail) railSampleCount++
    await cdp.clickPoint(nextBtn.x, nextBtn.y)
    await sleep(15)
    count++
  }

  await cdp.eval(`(() => {
    for (const d of document.querySelectorAll('dialog[open]')) d.close();
  })()`)
  await cdp.waitForIdle(300)
  return count
}


test.skipIf(!findBrowserExecutable())('Action-line review counts, reveals and opens imported hands in Chinese and English Chromium', async () => {
  const storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:', seedDefaults: true })
  const app = createAppRouter({ storage })
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: (request) => app.fetch(request) })
  let browser: Awaited<ReturnType<typeof launchBrowserAndConnect>> | undefined
  try {
    const upload = await fetch(new URL('/hand-history/upload/', server.url), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: DECISION_LINE_HISTORIES, filename: 'line-review.txt' }),
    })
    expect(upload.status).toBe(201)
    browser = await launchBrowserAndConnect(findBrowserExecutable()!)
    const { cdp } = browser
    const panel = '[data-tst=hand-decision-profile]'
    const review = '[data-tst=action-line-review]'
    const waitFor = async (expression: string) => {
      const deadline = Date.now() + 12_000
      while (Date.now() < deadline) {
        if (await cdp.eval<boolean>(expression)) return
        await sleep(50)
      }
      throw new Error(`Action-line review condition timed out: ${expression}`)
    }
    const select = async (selector: string, value: string) => {
      await cdp.eval(`(() => {
        const select = document.querySelector(${JSON.stringify(selector)});
        select.value = ${JSON.stringify(value)};
        select.dispatchEvent(new Event('change', { bubbles: true }));
      })()`)
    }
    for (const { locale, profile, generate, sankey, reviewTitle, alternate, strength, unknownRiver, unknownHero, replay } of [
      {
        locale: 'zh', profile: '决策画像', generate: '生成画像', sankey: '行动线桑基图', reviewTitle: '行动线马脚复盘', alternate: '同节点反例',
        strength: '行动与牌力交叉统计', unknownRiver: '河牌首个动作未知', unknownHero: 'Hero 行动未知 1 手', replay: '手牌实录回放',
      },
      {
        locale: 'en', profile: 'Decision profile', generate: 'Generate profile', sankey: 'Action-line Sankey diagram', reviewTitle: 'Action-line review', alternate: 'Counterexample at the same node',
        strength: 'Actions by hand strength', unknownRiver: 'First river action unknown', unknownHero: 'Hero’s action is unknown in 1 hand', replay: 'Hand replay',
      },
    ]) {
      await cdp.setViewport(1440, 900)
      await cdp.navigate(new URL('/user/lang', server.url).href)
      await cdp.clickSelector(`[data-tst="language-card-${locale}"]`)
      await cdp.navigate(new URL('/analyze/hands', server.url).href, 20_000)
      await waitFor(`Boolean(document.querySelector('${panel}'))`)
      expect(await cdp.eval(`document.querySelector('${panel} > summary').innerText`)).toContain(profile)
      await cdp.clickSelector(`${panel} > summary`)
      await waitFor(`document.querySelector('${panel} .rw-btn-primary')?.disabled === false`)
      expect(await cdp.eval(`document.querySelector('${panel} .rw-btn-primary').textContent.trim()`)).toBe(generate)
      await cdp.clickSelector(`${panel} .rw-btn-primary`)
      await waitFor(`document.querySelector('${review}')?.innerText.includes(${JSON.stringify(alternate)})`)
      const reviewText = await cdp.eval<string>(`document.querySelector('${review}').innerText`)
      expect(reviewText).toContain(reviewTitle)
      expect(reviewText).toContain('3/4 · 75.0%')
      if (locale === 'en') expect(reviewText).not.toMatch(/\p{Script=Han}/u)
      expect(await cdp.eval(`!!document.querySelector('[aria-label="${sankey}"]')`)).toBe(true)

      const range = `[aria-label="${strength}"]`
      const getBetShowdown = `document.querySelector(${JSON.stringify(range)}).querySelector('table').rows[2].cells[2].innerText`
      const getCheckShowdown = `document.querySelector(${JSON.stringify(range)}).querySelector('table').rows[1].cells[2].innerText`
      expect(await cdp.eval(getBetShowdown)).toBe('2/3 · 66.7%')
      expect(await cdp.eval(getCheckShowdown)).toBe('1/3 · 33.3%')
      await select('.profile-review-direction select', 'from-action')
      await waitFor(`${getCheckShowdown} === '1/1 · 100.0%'`)

      await select('.profile-review-controls select', 'turn')
      await waitFor(`document.querySelector('${review} .profile-review-node').innerText.includes(${JSON.stringify(unknownRiver)})`)
      expect(await cdp.eval(`document.querySelector('${review}').innerText`)).toContain(unknownHero)
      const example = `${review} .profile-review-example`
      expect(await cdp.eval(`document.querySelector('${example}').innerText.includes('A♣')`)).toBe(false)
      await cdp.clickSelector(`${example} details:last-child > summary`)
      await waitFor(`document.querySelector('${example}').innerText.includes('A♣')`)
      await cdp.clickSelector(`${example} details:last-child button`)
      await waitFor(`Boolean(document.querySelector('dialog[open][aria-label="${replay}"]'))`)
      await cdp.eval(`document.querySelector('dialog[open]').close()`)
      await cdp.setViewport(360, 800)
      await assertNoOverflow(cdp, `action-line review in ${locale} on mobile`)
      expect(cdp.exceptions).toEqual([])
    }
  } finally {
    await browser?.closeBrowser()
    await server.stop(true)
    storage.close()
  }
}, 45_000)

test.skipIf(!findBrowserExecutable())('Practice omits unverified UTG 100 BB references and summarizes the verified matrix', async () => {
  const storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:', seedDefaults: true })
  const app = createAppRouter({ storage })
  const preview = computePreflopFallbackSpot({
    gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', preflopActions: '', historySpot: 0, solve: false,
  })
  const sampled = {
    ...preview,
    exactPrecomputed: true,
    solverSource: 'sampled_mccfr',
    sampleEvidence: {
      sampledBrEvaluation: 'holdout', modelSha256: 'a'.repeat(64), continuation: 'Flop checkdown',
      livePositions: ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'], rangeSource: 'Uniform private deals',
      seeds: [1], trainingIterations: 1000, evaluationIterations: 1000, sampledNashConvBb100: 10,
    },
    matrix: Object.fromEntries(handClasses.map((hand) => [hand, {
      ...preview.matrix[hand], combos: hand === 'AKs' ? 4 : 12,
      probs: hand === 'AKs' ? { F: 0, 'R2.5': 1 } : { F: 1, 'R2.5': 0 },
    }])),
  }
  let reference: object | null = null
  const server = Bun.serve({
    hostname: '127.0.0.1', port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url)
      if (/^\/solutions\/spot-solution\/?$/.test(pathname) && reference) {
        return Response.json({ found: true, precomputed: true, spot: reference })
      }
      return app.fetch(request)
    },
  })
  let browser: Awaited<ReturnType<typeof launchBrowserAndConnect>> | undefined
  try {
    browser = await launchBrowserAndConnect(findBrowserExecutable()!)
    const { cdp } = browser
    const tst = (name: string) => `[data-tst="${name}"]`
    const select = (name: string) => cdp.clickSelector(tst(name))
    const openReference = async () => {
      await cdp.navigate(new URL('/practice/range', server.url).href)
      await select('range-editor-view-gto')
      const deadline = Date.now() + 8_000
      while (Date.now() < deadline) {
        const text = await cdp.eval<string>(`document.querySelector('.rw-matrix-wrap')?.innerText ?? ''`)
        if (text.includes('UTG') && !text.includes('正在加载')) return text
        await sleep(45)
      }
      throw new Error('Timed out waiting for the UTG 100 BB reference')
    }

    expect(await openReference()).toContain('没有可用的 GTO 参考范围')
    expect(await cdp.eval(`document.querySelector('${tst('range_table_cell_0_1')}')`)).toBeNull()
    await select('range-editor-view-diff')
    expect(await cdp.eval(`Boolean(document.querySelector('${tst('range-editor-assessment')}'))`)).toBe(false)

    reference = { ...sampled, sampleEvidence: { ...sampled.sampleEvidence, sampledBrEvaluation: undefined } }
    expect(await openReference()).toContain('没有可用的 GTO 参考范围')

    reference = sampled
    expect(await openReference()).toContain('预计算采样策略')
    expect(await cdp.eval(`document.querySelector('${tst('range_table_cell_0_1')}').textContent`)).toContain('100%')
    await select('tab_summary')
    expect(await cdp.eval(`document.querySelector('${tst('tab_summary')}').closest('.rw-surface').innerText`)).toContain('0.6%')
    await select('range-editor-view-user')
    expect(await cdp.eval(`document.querySelector('${tst('tab_summary')}').closest('.rw-surface').innerText`)).not.toContain('0.6%')
    expect(cdp.exceptions).toEqual([])
  } finally {
    await browser?.closeBrowser()
    await server.stop(true)
    storage.close()
  }
}, 35_000)

test.skipIf(!findBrowserExecutable())('Practice compares the live draft and previews saved ranges, and Study solves with their weights in Chromium', async () => {
  const storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:', seedDefaults: true })
  const app = createAppRouter({ storage })
  const referencePreview = computePreflopFallbackSpot({
    gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', preflopActions: 'F-F-F-R2.5-F', historySpot: 5, solve: false,
  })
  const raiseCode = referencePreview.actions.find(({ kind }) => kind === 'raise')!.code
  const reference = {
    ...referencePreview,
    exactPrecomputed: true,
    solverSource: 'sampled_mccfr',
    sampleEvidence: { sampledBrEvaluation: 'holdout' },
    matrix: { AKs: { ...referencePreview.matrix.AKs, combos: 4, reach: 1, probs: { [raiseCode]: 0.75, C: 0.25 } } },
  }
  const referenceRequests: URLSearchParams[] = []
  const attemptRequests: string[] = []
  const server = Bun.serve({
    hostname: '127.0.0.1', port: 0,
    fetch(request) {
      const { pathname, searchParams } = new URL(request.url)
      if (/^\/poker\/practice\/range-builder\/?$/.test(pathname)) attemptRequests.push(request.method)
      if (/^\/solutions\/spot-solution\/?$/.test(pathname) && !searchParams.has('board')) {
        referenceRequests.push(searchParams)
        if (searchParams.get('gametype') === reference.gametype && searchParams.get('depth') === reference.depth &&
          searchParams.get('preflop_actions') === reference.preflopActions && searchParams.get('history_spot') === '5') {
          return Response.json({ found: true, precomputed: true, fallbackToClientSolver: false, spot: reference })
        }
      }
      return app.fetch(request)
    },
  })
  let browser: Awaited<ReturnType<typeof launchBrowserAndConnect>> | undefined
  try {
    browser = await launchBrowserAndConnect(findBrowserExecutable()!)
    const { cdp } = browser
    const tst = (name: string) => '[data-tst="' + name + '"]'
    const control = (name: string) => `document.querySelector(${JSON.stringify(tst(name))})`
    const waitFor = async (condition: string) => {
      const deadline = Date.now() + 12_000
      while (Date.now() < deadline) {
        if (await cdp.eval<boolean>(condition)) return
        await sleep(45)
      }
      throw new Error('Range strategy condition timed out: ' + condition)
    }
    const setControl = async (name: string, value: string, event: 'input' | 'change') => {
      await cdp.eval(`(() => {
        const field = ${control(name)};
        field.value = ${JSON.stringify(value)};
        field.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true }));
      })()`)
    }
    const waitForOption = async (name: string, value: string) => {
      await waitFor(`Array.from(${control(name)}?.options ?? []).some(option => option.value === ${JSON.stringify(value)})`)
    }
    const readStrategies = async () => {
      const response = await fetch(new URL('/poker/practice/range-strategies/', server.url))
      expect(response.status).toBe(200)
      return (await response.json() as {
        results: Array<{ id: string; name: string; spotId: string; grid: Record<string, Record<string, number>> }>
      }).results
    }
    const paint = async (handIndex: number, brush: 1 | 2 | 3 | 4, weight: 25 | 50 | 75 | 100) => {
      await cdp.clickSelector(tst('gwbtn_painter') + ' button:nth-child(' + brush + ')')
      await cdp.clickSelector('[role="group"][aria-label="画笔频率权重"] button:nth-child(' + (weight / 25 + 1) + ')')
      await cdp.clickSelector(tst('range_table_cell_0_' + handIndex))
    }
    const save = async (title: string) => {
      await setControl('range-strategy-name', title, 'input')
      await waitFor(control('range-strategy-save') + '?.disabled === false')
      await cdp.clickSelector(tst('range-strategy-save'))
      await waitFor(`Array.from(document.querySelectorAll('${tst('range-strategy-load')}')).some(card => card.innerText.includes(${JSON.stringify(title)}))`)
    }
    const thumbnail = (card: string) => `${card} canvas${tst('range-strategy-thumbnail')}`
    const checkThumbnail = async (
      card: string, hand: string, samples: Array<[fraction: number, color: string]>,
    ) => {
      const selector = JSON.stringify(thumbnail(card))
      const index = handClasses.indexOf(hand)
      await waitFor(`(() => {
        const canvas = document.querySelector(${selector});
        if (!canvas) return false;
        const context = canvas.getContext('2d');
        const style = getComputedStyle(canvas);
        const gap = 4;
        const cell = (canvas.width - 12 * gap) / 13;
        const left = (${index} % 13) * (cell + gap);
        const middle = Math.floor(Math.floor(${index} / 13) * (cell + gap) + cell / 2);
        const swatch = document.createElement('canvas');
        swatch.width = swatch.height = 1;
        const color = swatch.getContext('2d');
        return ${JSON.stringify(samples)}.every(([fraction, property]) => {
          color.clearRect(0, 0, 1, 1);
          color.fillStyle = style.getPropertyValue(property).trim();
          color.fillRect(0, 0, 1, 1);
          const expected = color.getImageData(0, 0, 1, 1).data;
          const pixel = context.getImageData(Math.floor(left + fraction * cell), middle, 1, 1).data;
          return expected[3] > 0 && pixel.every((part, index) => part === expected[index]);
        });
      })()`)
      expect(await cdp.eval(`document.querySelectorAll(${selector}).length`)).toBe(1)
      expect(await cdp.eval(`document.querySelector(${selector}).childElementCount`)).toBe(0)
    }
    const mixedPreview: Array<[number, string]> = [
      [0.35, '--clr-R1'], [0.63, '--clr-R1'], [0.9, '--clr-C'],
    ]
    const editedPreview: Array<[number, string]> = [
      [0.35, '--clr-R1'], [0.63, '--clr-C'], [0.9, '--palette-paper-elevation4'],
    ]
    const readScore = () => cdp.eval<string | undefined>(control('range-editor-assessment-score') + '?.textContent.trim()')

    const practiceUrl = new URL('/practice/range', server.url).href
    // The first route render compiles the shared client entry before CDP navigation.
    const warmup = await app.fetch(new Request(practiceUrl))
    await warmup.text()
    expect(warmup.ok).toBe(true)
    await cdp.navigate(practiceUrl)
    await cdp.clickSelector(tst('range-strategy-new'))
    expect(await cdp.eval(control('range-strategy-library') + '.innerText')).toMatch(/\p{Script=Han}/u)
    const defensePreset = tst('range-strategy-preset-bb-vs-btn-srp')
    await checkThumbnail(defensePreset, 'AQs', [[0.35, '--clr-R1'], [0.9, '--clr-R1']])
    await checkThumbnail(defensePreset, 'A8o', [[0.1, '--clr-C'], [0.9, '--clr-C']])
    await cdp.clickSelector(defensePreset)
    await cdp.clickSelector(tst('btn-rb-reset'))
    await paint(1, 1, 75)
    await paint(1, 2, 25)
    expect(referenceRequests).toHaveLength(0)
    await cdp.clickSelector(tst('range-editor-view-diff'))
    await waitFor(control('range-editor-assessment-score') + '?.textContent.trim() === "100%"')
    expect(referenceRequests).toHaveLength(1)
    expect(await cdp.eval(control('range-editor-reference-context') + '.textContent')).toMatch(/BB.*BTN.*100/)
    await paint(1, 1, 25)
    expect(await readScore()).toBe('50%')
    expect(await cdp.eval(control('range_table_cell_0_1') + '.textContent')).toContain('Δ50%')
    await cdp.clickSelector(tst('btn-rb-undo'))
    expect(await readScore()).toBe('100%')
    await cdp.clickSelector(tst('range-editor-view-gto'))
    await cdp.clickSelector(tst('range_table_cell_0_1'))
    await cdp.clickSelector(tst('range-editor-view-diff'))
    expect(await readScore()).toBe('100%')
    expect(referenceRequests).toHaveLength(1)
    expect(attemptRequests).toEqual([])
    expect(await readStrategies()).toEqual([])
    await cdp.clickSelector(tst('range-editor-view-user'))
    await save('Weighted BB defense')
    const strategies = await readStrategies()
    expect(strategies).toHaveLength(1)
    const strategy = strategies[0]!
    expect(strategy).toMatchObject({ name: 'Weighted BB defense', spotId: 'bb-vs-btn-srp' })
    expect(Object.values(strategy.grid.AKs!).sort()).toEqual([0.25, 0.75])

    await cdp.navigate(practiceUrl)
    const savedCard = `${tst('range-strategy-load')}[data-strategy-id="${strategy.id}"]`
    await waitFor(`Boolean(document.querySelector('${savedCard}'))`)
    await checkThumbnail(savedCard, 'AKs', mixedPreview)
    await cdp.clickSelector(savedCard)
    expect(await cdp.eval(`document.querySelector('${savedCard}').getAttribute('aria-pressed')`)).toBe('true')
    expect(await cdp.eval(control('range-strategy-name') + '.value')).toBe(strategy.name)
    expect(await cdp.eval(control('range_table_cell_0_1') + '.textContent')).toContain('100%')

    const canvases = 'canvas[data-tst="range-strategy-thumbnail"]'
    await cdp.eval(`(() => {
      const previews = Array.from(document.querySelectorAll('${canvases}'));
      const prototype = CanvasRenderingContext2D.prototype;
      const original = new Map();
      window.rangePreviewProbe = { previews, paints: 0 };
      for (const name of ['clearRect', 'fillRect', 'drawImage', 'putImageData']) {
        original.set(name, prototype[name]);
        prototype[name] = function (...args) {
          if (previews.includes(this.canvas)) window.rangePreviewProbe.paints++;
          return original.get(name).apply(this, args);
        };
      }
      window.rangePreviewProbe.restore = () => {
        for (const [name, method] of original) prototype[name] = method;
      };
    })()`)
    await paint(1, 1, 50)
    await cdp.clickSelector(tst('btn-rb-undo'))
    await paint(1, 1, 50)
    expect(await cdp.eval(`(() => {
      const { previews, paints, restore } = window.rangePreviewProbe;
      restore();
      const mounted = Array.from(document.querySelectorAll('${canvases}'));
      return { sameOrder: mounted.length === previews.length && mounted.every((canvas, index) =>
        canvas === previews[index]), paints };
    })()`)).toEqual({ sameOrder: true, paints: 0 })
    await checkThumbnail(savedCard, 'AKs', mixedPreview)
    await save('Weighted BB defense revised')
    const edited = await readStrategies()
    expect(edited).toHaveLength(1)
    expect(edited[0]).toMatchObject({ id: strategy.id, name: 'Weighted BB defense revised' })
    expect(Object.values(edited[0]!.grid.AKs!).sort()).toEqual([0.25, 0.5])
    await checkThumbnail(savedCard, 'AKs', editedPreview)

    await cdp.eval(`(() => {
      const root = document.documentElement;
      window.previousRaiseColor = root.style.getPropertyValue('--clr-R1');
      root.style.setProperty('--clr-R1', '#2471a3');
      window.dispatchEvent(new CustomEvent('rwb:appearance-change'));
    })()`)
    await checkThumbnail(savedCard, 'AKs', editedPreview)
    await cdp.eval(`(() => {
      document.documentElement.style.setProperty('--clr-R1', window.previousRaiseColor);
      window.dispatchEvent(new CustomEvent('rwb:appearance-change'));
    })()`)

    await cdp.clickSelector('button[data-tst^="range-strategy-preset-"]')
    expect(await cdp.eval(control('range_table_cell_0_0') + '.textContent')).toContain('100%')
    await paint(0, 4, 100)
    await save('Edited common preset')
    const saved = await readStrategies()
    expect(saved).toHaveLength(2)
    expect(saved.find((item) => item.id === strategy.id)).toEqual(edited[0])
    expect(saved.find((item) => item.name === 'Edited common preset')?.grid.AA).toBeUndefined()

    await cdp.setViewport(390, 844)
    await assertNoOverflow(cdp, 'Practice saved strategies @390x844')
    await checkThumbnail(savedCard, 'AKs', editedPreview)
    const clippedHands = await cdp.eval<string[]>(`Array.from(
      document.querySelectorAll('[data-tst^="range_table_cell_0_"] > span'),
    ).filter(label => label.scrollWidth > label.clientWidth + 1).map(label => label.textContent)`)
    expect(clippedHands).toEqual([])
    await cdp.setViewport(1440, 900)
    await cdp.eval("document.cookie = 'rw_locale=en; Path=/'")
    await cdp.navigate(practiceUrl)
    await waitFor(`Boolean(document.querySelector('${savedCard}'))`)
    expect(await cdp.eval(control('range-strategy-library') + '.innerText')).not.toMatch(/\p{Script=Han}/u)
    expect(attemptRequests).toEqual([])

    const studyUrl = new URL('/study/strategy', server.url)
    const solverSettingsKey = 'riverbench.study-solver-settings.v1'
    await cdp.eval(`localStorage.setItem('${solverSettingsKey}', JSON.stringify({preflop: {cache: 'only'}}))`)
    studyUrl.search = 'gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=&board=&history_spot=0'
    await cdp.navigate(studyUrl.href, 15_000)
    await openStudyRangeSettings(cdp)
    for (const seat of [...CASH_6MAX_100BB_OPENERS, 'BB'] as const) {
      await cdp.clickSelector(studyRangeTile('preflop', seat))
      expect(await cdp.eval(`${control('study-street-range-input')}.value`)).toBe('*')
    }
    await cdp.eval(`localStorage.removeItem('${solverSettingsKey}')`)
    studyUrl.search = 'gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c'
    await cdp.navigate(studyUrl.href, 15_000)
    await configureStudySolver(cdp, { 'flop-algorithm': 'fast', 'flop-cache': 'bypass', 'flop-wasm-iterations': '2' })
    await openStudyRangeSettings(cdp)
    const previewSizes = []
    for (const width of [1440, 760, 390]) {
      await cdp.setViewport(width, 900)
      const sizes = await cdp.eval<{ matrix: number; height: number; available: number; font: number; bar: number; gap: number }>(`(() => {
        const matrix = ${control('study-range-preview')};
        const body = matrix.closest('.rw-study-range-dialog-body');
        const cell = matrix.firstElementChild;
        const rect = matrix.getBoundingClientRect();
        return {
          matrix: rect.width,
          height: rect.height,
          available: body.getBoundingClientRect().right - parseFloat(getComputedStyle(body).paddingRight) - rect.left,
          font: parseFloat(getComputedStyle(cell.firstElementChild).fontSize),
          bar: parseFloat(getComputedStyle(cell, '::after').height),
          gap: parseFloat(getComputedStyle(matrix).columnGap),
        };
      })()`)
      expect(sizes.matrix).toBeCloseTo(sizes.height, 0)
      expect(sizes.matrix).toBeCloseTo(sizes.available, 0)
      expect(sizes.font / sizes.matrix).toBeCloseTo(0.027, 4)
      expect(sizes.bar / sizes.matrix).toBeCloseTo(0.005, 4)
      expect(sizes.gap / sizes.matrix).toBeCloseTo(0.005, 4)
      previewSizes.push(sizes.matrix)
    }
    expect(previewSizes[0]!).toBeGreaterThan(previewSizes[1]!)
    expect(previewSizes[1]!).toBeGreaterThan(previewSizes[2]!)
    await cdp.setViewport(1440, 900)
    expect(await cdp.eval(`${control('study-saved-range-import')}.querySelector('summary') === null`)).toBe(true)
    await cdp.clickSelector(`${tst('study-range-preset')}[data-strategy-id="preset:utg-rfi"]`)
    await waitFor(`document.querySelector('[data-preview-hand="A5s"]').dataset.rangeWeight === '1'`)
    expect(await cdp.eval(`${control('study-street-range-input')}.value`)).toContain('A5s:1')
    const confirmOpen = `${control('study-range-confirm')}.open`
    await cdp.clickSelector(studyRangeTile('flop', 'BTN'))
    expect(await cdp.eval(confirmOpen)).toBe(true)
    expect(await cdp.eval(`${control('study-street-range-input')}.dataset.seat`)).toBe('BB')
    await cdp.clickSelector(tst('study-range-keep-editing'))
    expect(await cdp.eval(confirmOpen)).toBe(false)
    const importCard = `${tst('study-range-strategy')}[data-strategy-id="${strategy.id}"]`
    await checkThumbnail(importCard, 'AKs', editedPreview)
    expect(await cdp.eval(`document.querySelectorAll('${tst('study-range-strategy')} canvas').length`)).toBe(2)
    expect(await cdp.eval(control('study-saved-range-import') + '.innerText')).not.toMatch(/\p{Script=Han}/u)
    expect(await cdp.eval(`(() => {
      const card = document.querySelector('${importCard}');
      const thumbnail = card.querySelector('canvas').getBoundingClientRect();
      const name = card.querySelector('strong').getBoundingClientRect();
      card.focus();
      return thumbnail.bottom <= name.top;
    })()`)).toBe(true)
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13,
    })
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13,
    })
    await waitFor(`document.querySelector('${importCard}').getAttribute('aria-pressed') === 'true'`)
    expect(await cdp.eval(`document.querySelectorAll('[data-tst="study-range-preview"] [data-preview-hand]').length`)).toBe(169)
    expect(await cdp.eval(`Boolean(${control('study-range-side')} || ${control('study-range-apply')})`)).toBe(false)
    await cdp.clickSelector(tst('study-range-action-call'))
    const aksWeight = `Number(document.querySelector('[data-tst="study-range-preview"] [data-preview-hand="AKs"]').dataset.rangeWeight)`
    expect(await cdp.eval<number>(aksWeight)).toBe(0.25)
    await cdp.clickSelector(tst('study-range-save'))
    await waitFor('Boolean(' + control('study-street-range-input') + '?.value?.startsWith("AKs"))')
    const oopRange = await cdp.eval<string>(control('study-street-range-input') + '.value')
    expect(parseRange(oopRange).map(({ w }) => w)).toEqual([0.25, 0.25, 0.25, 0.25])

    await cdp.clickSelector(studyRangeTile('flop', 'BTN'))
    await cdp.clickSelector(importCard)
    await cdp.clickSelector(tst('study-range-action-raise'))
    expect(await cdp.eval<number>(aksWeight)).toBe(0.5)
    const ipRange = await cdp.eval<string>(control('study-street-range-input') + '.value')
    expect(parseRange(ipRange).map(({ w }) => w)).toEqual([0.5, 0.5, 0.5, 0.5])
    await selectStudyRangeStreet(cdp, 'turn')
    expect(await cdp.eval(confirmOpen)).toBe(true)
    expect(await cdp.eval(`${control('study-street-range-input')}.dataset.street`)).toBe('flop')
    await cdp.clickSelector(tst('study-range-confirm-save'))
    expect(await cdp.eval(`${control('study-street-range-input')}.dataset.street`)).toBe('turn')
    await selectStudyRangeStreet(cdp, 'flop')
    expect(await cdp.eval(control('study-street-range-input') + '.value')).toBe(ipRange)
    await setStudyStreetRange(cdp, 'flop', 'BTN', 'KK', false)
    await cdp.clickSelector(tst('study-range-settings-close'))
    expect(await cdp.eval(confirmOpen)).toBe(true)
    await cdp.pressEscape()
    expect(await cdp.eval(confirmOpen)).toBe(false)
    expect(await cdp.eval(control('study-street-range-input') + '.value')).toBe('KK')
    await cdp.pressEscape()
    expect(await cdp.eval(confirmOpen)).toBe(true)
    await cdp.clickSelector(tst('study-range-keep-editing'))
    await cdp.clickPoint(2, 2)
    expect(await cdp.eval(confirmOpen)).toBe(true)
    await cdp.clickSelector(tst('study-range-discard'))
    expect(await cdp.eval(`${control('study-range-settings-dialog')}.open`)).toBe(false)

    await openStudyRangeSettings(cdp)
    await cdp.clickSelector(studyRangeTile('flop', 'BTN'))
    expect(await cdp.eval(control('study-street-range-input') + '.value')).toBe(ipRange)
    await cdp.clickSelector(studyRangeTile('flop', 'BB'))
    expect(await cdp.eval(control('study-street-range-input') + '.value')).toBe(oopRange)

    await cdp.eval(`(() => {
      const postMessage = Worker.prototype.postMessage;
      window.rangeStrategySolveRequests = [];
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.kind === 'solve') {
          const { oopRange, ipRange } = message.payload;
          window.rangeStrategySolveRequests.push({ oopRange, ipRange });
        }
        return postMessage.call(this, message, ...args);
      };
    })()`)
    await setStudyStreetRange(cdp, 'flop', 'BB', 'QQ', false)
    await waitFor(control('cfr_solve_btn') + '?.disabled === false')
    await cdp.clickSelector(tst('cfr_solve_btn'))
    expect(await cdp.eval(confirmOpen)).toBe(true)
    expect(await cdp.eval<number>('window.rangeStrategySolveRequests.length')).toBe(0)
    await cdp.clickSelector(tst('study-range-discard'))
    await waitFor('window.rangeStrategySolveRequests.length > 0')
    const requests = await cdp.eval<Array<{ oopRange: string; ipRange: string }>>('window.rangeStrategySolveRequests')
    expect(requests).toContainEqual({ oopRange, ipRange })

    await cdp.setViewport(390, 844)
    await openStudyRangeSettings(cdp)
    expect(await cdp.eval(`document.querySelector('[data-tst="study-range-settings-dialog"]').scrollWidth
      === document.querySelector('[data-tst="study-range-settings-dialog"]').clientWidth`)).toBe(true)
    await assertNoOverflow(cdp, 'Study saved-range import @390x844')

    await cdp.setViewport(1440, 900)
    await cdp.navigate(new URL('/practice/trainer', server.url).href, 15_000)
    await cdp.clickSelector(tst('btn_trainer_settings'))
    await cdp.clickSelector(tst('trainer-start-spot-preflop'))
    await cdp.clickSelector(tst('trainer-saved-range-import') + ' > summary')
    await cdp.clickSelector(`${tst('trainer-range-preset')}[data-strategy-id="preset:utg-rfi"]`)
    await cdp.clickSelector(tst('trainer-range-apply'))
    expect(await cdp.eval(control('trainer-hero-range-input') + '.value')).toContain('A5s:1')
    await cdp.clickSelector(`${tst('trainer-range-strategy')}[data-strategy-id="${strategy.id}"]`)
    await setControl('trainer-range-action', 'raise', 'change')
    await setControl('trainer-range-side', 'opponent', 'change')
    await cdp.clickSelector(tst('trainer-range-apply'))
    expect(await cdp.eval(control('trainer-opponent-range-input') + '.value')).toBe(ipRange)
    expect(await cdp.eval(control('trainer-hero-range-input') + '.value')).toContain('A5s:1')
    expect(cdp.exceptions).toEqual([])
  } finally {
    await browser?.closeBrowser()
    await server.stop(true)
    storage.close()
  }
}, 90_000)

test.skipIf(!findBrowserExecutable())('Analyze Reports regression in Chromium', async () => {
  const storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:', seedDefaults: true })
  const app = createAppRouter({ storage })
  const queryPaths = ['/hand-history/hands/results/', '/hand-history/hand-statistics/', '/hand-history/reports/']
  let failQueries = true
  let failDemo = true
  let largeSeries = false
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const pathname = new URL(request.url).pathname
      if (request.method === 'POST' && (failQueries && queryPaths.includes(pathname) ||
        failDemo && pathname === '/hand-history/upload/')) {
        return Response.json({ error: '隔离测试服务暂不可用' }, { status: 503 })
      }
      const response = await app.fetch(request)
      if (!largeSeries || pathname !== queryPaths[0] || !response.ok) return response
      const summary = await response.json() as HandResultsSummary
      const series = Array.from({ length: 40_000 }, (_, index) => ({
        index: index + 1,
        handId: `report-fixture-${index}`,
        cumWonBb: index === 39220 ? 1000 : index / 100,
        cumEvBb: index / 200,
        cumSdBb: index / 300,
        cumNoSdBb: index / 400,
      }))
      return Response.json({ ...summary, handsCount: series.length, series })
    },
  })
  let browser: Awaited<ReturnType<typeof launchBrowserAndConnect>> | undefined

  try {
    browser = await launchBrowserAndConnect(findBrowserExecutable()!)
    const { cdp } = browser
    const waitFor = async (expression: string) => {
      const deadline = Date.now() + 10_000
      while (Date.now() < deadline) {
        try {
          if (await cdp.eval<boolean>(expression)) return
        } catch (error) {
          if (!/Execution context was destroyed|Cannot find context|Inspected target navigated/i.test(String(error))) throw error
        }
        await sleep(50)
      }
      throw new Error(`Report condition timed out: ${expression}`)
    }
    const upload = async (text: string) => {
      const response = await fetch(new URL('/hand-history/upload/', server.url), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, filename: 'browser-report-fixture.txt' }),
      })
      expect(response.status).toBe(201)
      return (await response.json() as { hands: { batchId: string }[] }).hands[0]!.batchId
    }
    const reportsUrl = (suffix = '') => new URL('/analyze/reports' + suffix, server.url).href
    const navigateReport = (suffix = '') => cdp.navigate(reportsUrl(suffix), 20_000)
    const sample = 'document.querySelector("[data-tst=reports-sample-count]")?.textContent'
    const demoButton = '[data-tst=reports-import-demo-btn]'
    const score = '[data-tst=statistics-gto-score] .rw-kpi-value'

    await navigateReport()
    await waitFor('document.querySelectorAll("[data-tst=analyze-unified-reports] [role=alert]").length === 3')
    expect(await cdp.eval(`!!document.querySelector('${demoButton}')`)).toBe(false)
    expect(await cdp.eval(`typeof (${sample})`)).toBe('undefined')
    expect(await cdp.eval('document.body.textContent.includes("当前筛选下没有匹配的指标")')).toBe(false)

    failQueries = false
    for (const section of ['results', 'stats', 'gto-reports']) {
      await cdp.clickSelector(`#analyze-section-${section} [role=alert] + button`)
    }
    await waitFor(`Boolean(document.querySelector('${demoButton}'))`)
    await cdp.clickSelector(demoButton)
    await waitFor('document.querySelector("[data-tst=reports-demo-error]")?.textContent.includes("隔离测试服务暂不可用")')
    expect(await cdp.eval(`document.querySelector('${demoButton}').disabled`)).toBe(false)

    failDemo = false
    const batchId = await upload(CASH_HAND)
    await upload(SECOND_CASH_HAND)
    const queryAndHash = `?batchId=${batchId}&note=keep#keep-anchor`
    await navigateReport(queryAndHash)
    await waitFor(`(${sample})?.includes("1 手样本") && document.querySelector('[data-tst=open-stat-VPIP][aria-current=page]')`)
    expect(await cdp.eval(`document.querySelector('${score}').textContent.trim()`)).toBe('—')

    await cdp.clickSelector('[data-tst=report-street-flop]')
    await waitFor(`location.pathname.endsWith("/flop/FLOP_CBET") && document.querySelector('[data-tst=open-stat-FLOP_CBET][aria-current=page]')`)
    const canonical = reportsUrl('/general/flop/FLOP_CBET' + queryAndHash)
    expect(await cdp.eval('location.href')).toBe(canonical)
    const previousDocument = await cdp.eval<number>('performance.timeOrigin')
    await cdp.send('Page.reload', {}, 20_000)
    await waitFor(`performance.timeOrigin !== ${previousDocument} && (${sample})?.includes("1 手样本") && document.querySelector('[data-tst=open-stat-FLOP_CBET][aria-current=page]')`)
    expect(await cdp.eval('location.href')).toBe(canonical)

    const allInBatch = await upload(MULTIWAY_ALL_IN_HAND)
    await navigateReport(`?batchId=${allInBatch}`)
    await waitFor('document.querySelector("[data-tst=winnings-chart] button:disabled")?.textContent.includes("全下 EV")')
    expect(await cdp.eval('document.querySelector("[data-tst=winnings-chart]").textContent.includes("无完整全下 EV")')).toBe(true)

    cdp.failedRequests = []
    largeSeries = true
    await navigateReport(`?batchId=${batchId}`)
    const chart = '[data-tst=winnings-chart]'
    await waitFor(`(${sample})?.includes("40000 手样本") && document.querySelectorAll('${chart} polyline').length === 4`)
    expect(await cdp.eval(`document.querySelector('${chart} svg text').textContent`)).toBe('1000.0')
    expect(await cdp.eval<number>(`document.querySelectorAll('${chart} circle').length`)).toBeLessThanOrEqual(722)
    await cdp.eval(`(() => {
      const slider = document.querySelector('${chart} input[type=range]')
      slider.value = '39221'
      slider.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    await waitFor(`document.querySelector('${chart}').textContent.includes("第 39221 手")`)
    expect(cdp.exceptions).toEqual([])
    expect(cdp.failedRequests).toEqual([])
  } finally {
    await browser?.closeBrowser()
    await server.stop(true)
    storage.close()
  }
}, 90_000)

test.skipIf(!findBrowserExecutable())('Study selects and solves a built-in game mode without an offline library', async () => {
  const storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:' })
  const app = createAppRouter({ storage })
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: (request) => app.fetch(request) })
  let browser: Awaited<ReturnType<typeof launchBrowserAndConnect>> | undefined
  try {
    const modes = await (await fetch(new URL('/game-modes/', server.url))).json()
    expect(modes.results).toHaveLength(1)
    browser = await launchBrowserAndConnect(findBrowserExecutable()!)
    const { cdp } = browser
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `localStorage.setItem('riverbench.study-solver-settings.v1', JSON.stringify({
        preflop: { wasmBudget: { iterations: 1 } }, flop: { wasmBudget: { iterations: 1 } },
      }))`,
    })
    await cdp.navigate(new URL('/study/strategy', server.url).href)
    await cdp.clickSelector('[data-tst="gmf_selector_opener"]')
    const dialog = '[data-tst="floating_gmf_selector"]'
    const filters = `${dialog} [data-tst="gmf-library-filters"]`
    const modeId = 'Cash4mGeneral_4mNL50R50'
    const row = `${dialog} [data-mode-id="${modeId}"]`
    expect(await cdp.eval(`document.querySelector('${dialog}').getAttribute('aria-label')`)).toBe('选择解算方案')
    expect(await cdp.eval(`document.querySelectorAll('${dialog} [data-mode-id]').length`)).toBe(DEFAULT_GAME_MODES.length)
    expect(await cdp.eval(`[...document.querySelectorAll('${filters} button')].filter((button) => button.textContent.trim() === '全部').length`)).toBe(9)
    expect(await cdp.eval(`document.querySelector('${filters}').textContent`)).not.toContain('随机的')
    expect(await cdp.eval(`document.querySelector('${row}').closest('tr').lastElementChild.textContent`)).toBe('0')
    await cdp.clickSelector(row)
    expect(await cdp.eval(`new URLSearchParams(location.search).get('gametype')`)).toBe(modeId)
    const deadline = Date.now() + 25_000
    let source = ''
    do {
      source = await cdp.eval<string>(`document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`)
      if (source.includes('RiverBench GTO (WASM)')) break
      await sleep(50)
    } while (Date.now() < deadline)
    expect(source).toContain('RiverBench GTO (WASM)')

    await cdp.clickSelector('[data-tst="gmf_selector_opener"]')
    await cdp.clickSelector(`${dialog} [data-mode-id="PLO5Cash6m500zSimpleAI"]`)
    await cdp.waitForIdle(2_000)
    expect(await cdp.eval(`new URLSearchParams(location.search).get('gametype')`)).toBe('PLO5Cash6m500zSimpleAI')
    expect(await cdp.eval('location.pathname')).toMatch(/\/plo\/?$/)
    expect(await cdp.eval(`!!document.querySelector('[data-tst="plo-preset-pre-utg"]')`)).toBe(true)
    const ploDeadline = Date.now() + 20_000
    while (!(await cdp.eval(`!!document.querySelector('[data-tst="plo-study-result"]')`)) && Date.now() < ploDeadline) {
      await sleep(50)
    }
    expect(await cdp.eval(`document.querySelector('[data-tst="plo-study-result"]')?.textContent`)).toContain('RiverBench GTO (WASM)')
  } finally {
    await browser?.closeBrowser()
    await server.stop(true)
    storage.close()
  }
}, 70_000)

describe('Full-Site Topbar Hover Alignment & Real Browser Button Acceptance Suite', () => {
  let ctx: Awaited<ReturnType<typeof seedAndStartTestServer>>
  let cdp: CdpSession | null = null
  let closeBrowser: (() => Promise<void>) | undefined
  let browserExe: string | null = null

  beforeAll(async () => {
    ctx = await seedAndStartTestServer()
    browserExe = findBrowserExecutable()
    if (browserExe) {
      const launched = await launchBrowserAndConnect(browserExe)
      cdp = launched.cdp
      closeBrowser = launched.closeBrowser
    }
  })

  afterAll(async () => {
    if (closeBrowser) await closeBrowser()
    await ctx?.cleanup()
  })

  async function verifyRouteBothViewports(session: CdpSession, route: string) {
    await session.setViewport(1440, 900)
    await session.navigate(`${ctx.baseUrl}${route}`)
    await assertNoOverflow(session, `${route} @1440x900`)
    await session.setViewport(768, 900)
    await assertNoOverflow(session, `${route} @768x900`)
    if (route !== '/login') {
      const variantHidden = await session.eval<boolean>(
        `(() => {
          const el = document.querySelector('.rw-variant-host');
          return !el || getComputedStyle(el).display === 'none';
        })()`,
      )
      expect(variantHidden).toBe(true)
    }
    await session.setViewport(1440, 900)
  }

  test('Study hover links to strategy and the Reports route opens flop aggregates', async () => {
    const browser = cdp
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping Study navigation check.')
      return
    }
    await browser.setViewport(1440, 900)
    await browser.navigate(ctx.baseUrl)
    await browser.hoverSelector('[data-tst="study-menu-opener"]')
    const menu = '.rw-megamenu-panel[data-pane="study"]'
    expect((await readNavGeometry(browser)).megaVisible).toBe(true)
    expect(await browser.eval(`Array.from(document.querySelectorAll('${menu} .rw-megamenu-tile'), tile => tile.getAttribute('href'))`))
      .toEqual(['/study/strategy'])

    await browser.clickSelector(`${menu} [data-tst="study-menu-link-StudySolutions"]`)
    expect(await browser.eval('location.pathname')).toBe('/study/strategy')
    expect(await browser.eval('Boolean(document.querySelector(".rw-matrix-13x13"))')).toBe(true)
    expect(await browser.eval('Boolean(document.querySelector("#study-data-overview"))')).toBe(true)
    expect(await browser.eval('Boolean(document.querySelector("#study-data-reports"))')).toBe(false)

    await browser.clickSelector('[data-tst="tab_reports"]')
    expect(await browser.eval('new URLSearchParams(location.search).get("data_tab")')).toBe('reports')
    expect(await browser.eval('Boolean(document.querySelector("#study-data-reports [data-tst=study-report-filters]"))')).toBe(true)

    const reportQuery = 'gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c'
    await browser.navigate(`${ctx.baseUrl}/study/reports?${reportQuery}`)
    const boards = '#study-data-reports button[aria-label^="打开翻牌 "]'
    const deadline = Date.now() + 5000
    while (Date.now() < deadline && await browser.eval(`document.querySelectorAll('${boards}').length`) !== 3) {
      await sleep(30)
    }
    expect(await browser.eval('location.pathname')).toBe('/study/reports')
    expect(await browser.eval('document.querySelector("[data-tst=tab_reports]").getAttribute("aria-selected")')).toBe('true')
    expect(await browser.eval(`Array.from(document.querySelectorAll('${boards}'), button => button.getAttribute('aria-label')).sort()`))
      .toEqual(['打开翻牌 AsKd7c', '打开翻牌 QhJd9s', '打开翻牌 Ts7h3s'])
  }, 15_000)

  test('Practice navigation, landing page and guide follow the selected language after navigation and reload', async () => {
    const browser = cdp
    if (!browser) return

    const panel = '.rw-megamenu-panel[data-pane="practice"]'
    const guideLink = `${panel} a[href="/practice/guide"]`
    const guideArticle = '[data-guide-group="practice"]:not([hidden])'
    const guideHeading = `${guideArticle} h1`
    const hasChinese = /\p{Script=Han}/u
    const waitFor = async (expression: string) => {
      const deadline = Date.now() + 5_000
      while (Date.now() < deadline) {
        if (await browser.eval(expression)) return
        await sleep(25)
      }
      throw new Error(`Localized Practice page did not finish updating: ${expression}`)
    }
    await browser.setViewport(1440, 900)
    try {
      for (const { locale, lang, hubTitle, guideTitle } of [
        { locale: 'en', lang: 'en', hubTitle: 'Practice', guideTitle: 'Practice Guide' },
        { locale: 'zh', lang: 'zh-CN', hubTitle: '站内练习', guideTitle: '训练指南' },
      ]) {
        await browser.navigate(`${ctx.baseUrl}/user/lang`)
        await browser.clickSelector(`[data-tst="language-card-${locale}"]`)
        expect(await browser.eval('document.documentElement.lang')).toBe(lang)
        expect(await browser.eval('document.documentElement.dataset.locale')).toBe(locale)
        expect(await browser.eval('localStorage.getItem("rwb:locale")')).toBe(locale)

        await browser.hoverSelector('[data-tst="practice-menu-opener"]')
        const subtitles = await browser.eval<string[]>(`Array.from(document.querySelectorAll('${panel} .rw-megamenu-sub'), node => node.textContent.trim())`)
        expect(subtitles).toHaveLength(4)
        expect(subtitles.every((text) => text.length > 2 && hasChinese.test(text) === (locale === 'zh'))).toBe(true)
        if (locale === 'zh') {
          expect(subtitles).toEqual(['与 GTO 对手练习', '编辑、保存并评价范围', '回顾对局集、手牌和逐步决策', '查看整体练习表现'])
        }
        expect(await browser.eval(`document.querySelector('${guideLink}').textContent.trim()`)).toBe(guideTitle)

        await browser.clickSelector(guideLink)
        await waitFor(`location.pathname === '/practice/guide' && !!document.querySelector('${guideHeading}')`)
        expect(await browser.eval(`document.querySelector('${guideHeading}').textContent.trim()`)).toBe(guideTitle)
        expect(await browser.eval('document.title')).toBe(`${guideTitle} - RiverBench`)
        const guideCopy = await browser.eval<string>(`document.querySelector('${guideArticle}').innerText`)
        expect(guideCopy.length).toBeGreaterThan(300)
        if (locale === 'en') expect(guideCopy).not.toMatch(hasChinese)
        expect(await browser.eval(`Boolean(document.querySelector('${guideArticle} .rw-guide-back'))`)).toBe(false)

        await browser.navigate(`${ctx.baseUrl}/practice/play`)
        for (let visit = 0; visit < 2; visit++) {
          expect(await browser.eval('document.documentElement.lang')).toBe(lang)
          expect(await browser.eval('document.querySelector("#practice h1").textContent.trim()')).toBe(hubTitle)
          const cards = await browser.eval<string[]>(`Array.from(document.querySelectorAll('[data-tst^="practice_dashboard_link_"]'), node => node.innerText.trim())`)
          expect(cards).toHaveLength(4)
          expect(cards.every((text) => text.length > 2 && hasChinese.test(text) === (locale === 'zh'))).toBe(true)
          expect(cards.join(' ')).toContain('GTO')
          if (visit === 0) {
            const openedAt = await browser.eval<number>('performance.timeOrigin')
            const staleLocale = locale === 'en' ? 'zh' : 'en'
            await browser.eval(`localStorage.setItem('rwb:locale', ${JSON.stringify(staleLocale)})`)
            await browser.send('Page.reload')
            await waitFor(`performance.timeOrigin !== ${openedAt} && localStorage.getItem('rwb:locale') === ${JSON.stringify(locale)} && !!document.querySelector('#practice h1')`)
          }
        }

        for (const [route, selector, chinese, english] of [
          ['/practice/range-builder', '#practice h1', '范围构建', 'Range Builder'],
          ['/practice/sessions', '#practice h1', '对局集', 'Sessions'],
          ['/practice/stats', '#practice h1', '练习统计', 'Practice stats'],
          ['/study/custom', '[data-tst="study-solver-settings-open"]', '求解算法设置', 'Solver algorithm settings'],
          ['/analyze/uploads', '#analyze h1', '上传与分析记录', 'Hand history uploads'],
          ['/analyze/reports', '#analyze h1', '分析报告 · 结果 / 统计 / GTO 报告', 'Analysis reports · Results / Statistics / GTO reports'],
        ]) {
          await browser.navigate(`${ctx.baseUrl}${route}`)
          expect(await browser.eval('document.documentElement.lang')).toBe(lang)
          const label = await browser.eval(`document.querySelector(${JSON.stringify(selector)})?.textContent.trim()`)
          expect(label).toBe(locale === 'zh' ? chinese : english)
        }

        await browser.navigate(`${ctx.baseUrl}/practice/hands`)
        const { id, sessionId } = ctx.practiceHand
        const row = `tr[data-hand-id="${id}"]`
        const idCell = `${row} [data-tst="practice-hand-id"]`
        await waitFor(`Boolean(document.querySelector('${idCell}'))`)
        expect(await browser.eval(`document.querySelector('[data-tst="practice-hand-id-header"]').textContent.trim()`))
          .toBe(locale === 'zh' ? '对局 ID' : 'Hand ID')
        expect(Number.isSafeInteger(id)).toBe(true)
        expect(await browser.eval(`document.querySelector('${idCell}').textContent.trim()`)).toBe(String(id))
        expect(await browser.eval(`document.querySelector('${row} [data-tst^="hand_row_session_link_"]').getAttribute('href')`))
          .toBe(`/practice/sessions/${sessionId}?handId=${id}`)

        await browser.navigate(`${ctx.baseUrl}/study/custom`)
        await browser.clickSelector('[data-tst="study-solver-settings-open"]')
        const solverDialog = '[data-tst="study-solver-settings-dialog"][open]'
        expect(await browser.eval(`document.querySelector('${solverDialog} h2')?.textContent.trim()`))
          .toBe(locale === 'zh' ? '求解算法设置' : 'Solver algorithm settings')
        await browser.clickSelector('[data-tst="study-solver-settings-cancel"]')
        expect(await browser.eval(`!!document.querySelector('${solverDialog}')`)).toBe(false)
      }
    } finally {
      await browser.navigate(`${ctx.baseUrl}/user/lang`)
      await browser.clickSelector('[data-tst="language-card-zh"]')
    }
  }, 30_000)

  test('Study matrix filters, node locking, range export, and solver views follow the interface language', async () => {
    const browser = cdp
    if (!browser) return

    const display = '[data-tst="study-matrix-display"]'
    const filters = '[data-tst="study-section-filters"]'
    const nodelock = '[data-tst="study-inline-nodelock"]'
    const hand = '.rw-study-matrix-body .rw-matrix-cell[data-hand="33"]'
    let exportedRange: string | undefined
    await browser.setViewport(1440, 900)
    try {
      for (const { locale, displayLabel, filterLabel, searchLabel, lockLabel, frequencies, apply, exportLabel, evidenceLabel, customRiver, preflop } of [
        {
          locale: 'zh', displayLabel: '显示内容', filterLabel: '手牌筛选', searchLabel: '搜索矩阵手牌',
          lockLabel: '节点锁定', frequencies: '33 动作频率', apply: '锁定并重算', exportLabel: '导出手牌范围',
          evidenceLabel: '采样依据', customRiver: '自定义河牌', preflop: '翻前',
        },
        {
          locale: 'en', displayLabel: 'Matrix display', filterLabel: 'Hand filters', searchLabel: 'Search matrix hands',
          lockLabel: 'Node locking', frequencies: '33 action frequencies', apply: 'Lock and solve again', exportLabel: 'Export hand range',
          evidenceLabel: 'Sampling evidence', customRiver: 'Custom river', preflop: 'Preflop',
        },
      ]) {
        await browser.navigate(`${ctx.baseUrl}/user/lang`)
        await browser.clickSelector(`[data-tst="language-card-${locale}"]`)
        await browser.navigate(`${ctx.baseUrl}/study/strategy`)

        expect(await browser.eval(`document.querySelector('${display}').getAttribute('aria-label')`)).toBe(displayLabel)
        expect(await browser.eval(`document.querySelector('${filters} > summary').textContent.trim()`)).toBe(filterLabel)
        expect(await browser.eval(`document.querySelector('${nodelock} > summary').textContent.trim()`)).toBe(lockLabel)
        const search = `${filters} input[aria-label="${searchLabel}"]`
        const opacity = `document.querySelector('${hand}').style.opacity`
        const initialOpacity = await browser.eval(opacity)
        const setSearch = (query: string) => browser.eval(`(() => {
          const field = document.querySelector(${JSON.stringify(search)})
          field.value = ${JSON.stringify(query)}
          field.dispatchEvent(new Event('input', { bubbles: true }))
        })()`)
        await setSearch('AK')
        expect(await browser.eval(opacity)).toBe('0.22')
        await setSearch('')
        expect(await browser.eval(opacity)).toBe(initialOpacity)

        await browser.clickSelector(hand)
        expect(await browser.eval(`document.querySelector('${hand}').getAttribute('aria-pressed')`)).toBe('true')
        expect(await browser.eval(`document.querySelector('${nodelock} fieldset').getAttribute('aria-label')`)).toBe(frequencies)
        expect(await browser.eval(`document.querySelector('${nodelock} [data-tst="study-apply-nodelock"]').textContent.trim()`)).toBe(apply)
        await browser.clickSelector('[data-tst="study-export-range"]')
        const dialog = 'dialog[open]'
        expect(await browser.eval(`document.querySelector('${dialog}').getAttribute('aria-label')`)).toBe(exportLabel)
        const range = await browser.eval<string>(`document.querySelector('${dialog} textarea').value`)
        expect(range.length).toBeGreaterThan(0)
        if (exportedRange === undefined) exportedRange = range
        else expect(range).toBe(exportedRange)
        await browser.pressEscape()

        const sampledQuery = 'gametype=Cash6mGeneral_6mNL50R50&depth=100&board=&preflop_actions=R2.5-F-F-C-C&history_spot=5'
        await browser.navigate(`${ctx.baseUrl}/study/strategy?${sampledQuery}`)
        const sampledSummary = '[data-tst="study-sampled-evidence"] > summary'
        const summaryLabel = `document.querySelector('${sampledSummary}')?.textContent.trim()`
        const deadline = Date.now() + 5_000
        while (Date.now() < deadline && !(await browser.eval(summaryLabel))) await sleep(40)
        expect(await browser.eval(summaryLabel)).toBe(`${evidenceLabel} · UTG / BTN / SB / BB`)
        expect(await browser.eval(`document.querySelector('[data-tst="matrix-action-frequency-C"]')?.textContent`)).toBe('25.0%')

        await browser.navigate(`${ctx.baseUrl}/solutions/plo?variant=plo4`)
        expect(await browser.eval(`document.querySelector('[data-tst="plo-custom-board"]')?.textContent.trim()`)).toBe(customRiver)
        expect(await browser.eval(`document.querySelector('[data-tst="plo-preset-pre-utg"]')?.textContent.trim()`)).toBe(`${preflop} · UTG RFI`)
      }
    } finally {
      await browser.navigate(`${ctx.baseUrl}/user/lang`)
      await browser.clickSelector('[data-tst="language-card-zh"]')
    }
  }, 30_000)

  test('browser startup keeps the saved account language with absent or retired locale preferences', async () => {
    if (!browserExe) return

    const credentials = { email: 'fresh-locale@rwb.local', password: 'password123' }
    const register = await fetch(`${ctx.baseUrl}/auth/register/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...credentials, displayName: 'English account' }),
    })
    expect(register.status).toBe(201)
    const session = register.headers.getSetCookie().find((cookie) => cookie.startsWith('rw_session='))?.split(';')[0]
    expect(session).toBeDefined()

    const saved = await fetch(`${ctx.baseUrl}/accounts/settings/`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: session! },
      body: JSON.stringify({ locale: 'en' }),
    })
    expect(saved.status).toBe(200)
    expect(await saved.json()).toMatchObject({ locale: 'en' })

    const { cdp: fresh, closeBrowser: closeFresh } = await launchBrowserAndConnect(browserExe)
    try {
      await fresh.navigate(`${ctx.baseUrl}/login`)
      expect(await fresh.eval('document.documentElement.lang')).toBe('zh-CN')
      expect(await fresh.eval('document.cookie')).not.toMatch(/(?:^|;\s*)rw_locale=/)
      expect(await fresh.eval('localStorage.getItem("rwb:locale")')).toBeNull()

      const login = await fresh.eval(`(async () => {
        const response = await fetch('/auth/login/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(${JSON.stringify(credentials)}),
        })
        const body = await response.json()
        return { status: response.status, locale: body.settings?.locale }
      })()`)
      expect(login).toEqual({ status: 200, locale: 'en' })

      const nextDocument = await fresh.eval<string>(`fetch('/practice/play').then(response => response.text())`)
      expect(nextDocument).toMatch(/<html\b[^>]*\blang="en"/)
      expect(nextDocument).toContain('<title>Practice - RiverBench</title>')
      await fresh.navigate(`${ctx.baseUrl}/practice/play`)
      expect(await fresh.eval('document.documentElement.lang')).toBe('en')
      expect(await fresh.eval('document.querySelector("#practice h1").textContent.trim()')).toBe('Practice')

      await fresh.eval(`(() => {
        document.cookie = 'rw_locale=ja; Path=/'
        localStorage.setItem('rwb:locale', 'fr')
      })()`)
      await fresh.navigate(`${ctx.baseUrl}/user/lang`)
      expect(await fresh.eval('document.documentElement.lang')).toBe('en')
      expect(await fresh.eval(`Array.from(document.querySelectorAll('[data-tst^="language-card-"]'), card => card.dataset.tst).sort()`))
        .toEqual(['language-card-en', 'language-card-zh'])
      expect(await fresh.eval(`document.querySelector('[data-tst="language-card-en"]').getAttribute('aria-pressed')`)).toBe('true')
      expect(await fresh.eval(`fetch('/accounts/settings/').then(response => response.json()).then(settings => settings.locale)`)).toBe('en')
    } finally {
      await closeFresh()
    }
  }, 20_000)

  test('Hand replay localizes pot odds and equity while the recorded action advances', async () => {
    const browser = cdp
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping replay odds check.')
      return
    }

    const upload = await fetch(`${ctx.baseUrl}/hand-history/upload/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: SAMPLE_POKERSTARS_HAND, filename: 'replay-odds.txt' }),
    })
    expect(upload.status).toBe(201)
    const { hands } = (await upload.json()) as { hands: Array<{ id: string }> }
    try {
      for (const [locale, title, jumpStreet, unknownCards, callAndPot, method] of [
        ['zh', '手牌实录回放', '街道快捷跳转', '1 名对手按随机底牌', '跟注 3 BB · 底池 9 BB', '精确枚举'],
        ['en', 'Hand replay', 'Jump to a street', 'assigned random hole cards', 'Call 3 BB · Pot 9 BB', 'Exact enumeration'],
      ] as const) {
        await browser.setViewport(1440, 900)
        await browser.navigate(`${ctx.baseUrl}/user/lang`)
        await browser.clickSelector(`[data-tst="language-card-${locale}"]`)
        await browser.navigate(`${ctx.baseUrl}/analyze/hands`)
        await browser.clickSelector(`[data-tst="hands-table-row-replay-button-${hands[0]!.id}"]`)
        expect(await browser.eval(`document.querySelector('dialog.rw-drawer[open] h2').textContent`)).toBe(title)
        await browser.eval(`Promise.all([...document.querySelector('dialog.rw-drawer[open]').getAnimations()]
          .filter(animation => animation instanceof CSSTransition).map(animation => animation.finished.catch(() => {})))`)

        const oddsText = () => browser.eval<string>(`document.querySelector('[data-tst="replay-odds"]').textContent`)
        const preflop = await oddsText()
        expect(preflop).toContain(unknownCards)

        await browser.clickSelector(`[aria-label="${jumpStreet}"] button:nth-child(4)`)
        await browser.clickSelector('[data-tst="replay-next-step"]')
        const facingBet = await oddsText()
        expect(facingBet).toContain('25.0%')
        expect(facingBet).toContain(callAndPot)
        expect(facingBet).toContain(unknownCards)

        await browser.clickSelector('[data-tst="replay-next-step"]')
        const settled = await oddsText()
        expect(settled).toContain('100.0%')
        expect(settled).toContain(method)

        await browser.setViewport(390, 844)
        await browser.clickSelector(`[aria-label="${jumpStreet}"] button:first-child`)
        expect(await oddsText()).toBe(preflop)
        expect(await browser.eval<string[]>(`(() => {
          const drawer = document.querySelector('dialog.rw-drawer[open] > div')
          return [drawer, ...drawer.querySelectorAll('div, dl')].filter((el) => el.scrollWidth > el.clientWidth + 1)
            .map((el) => el.className + ' ' + el.scrollWidth + '/' + el.clientWidth)
        })()`)).toEqual([])
        await browser.pressEscape()
      }
    } finally {
      await browser.setViewport(1440, 900)
      await browser.navigate(`${ctx.baseUrl}/user/lang`)
      await browser.clickSelector('[data-tst="language-card-zh"]')
    }
  }, 30_000)

  test('Study and Practice share board selection with duplicate-card protection', async () => {
    const browser = cdp
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping shared board picker check.')
      return
    }

    await browser.setViewport(1440, 900)
    await browser.navigate(`${ctx.baseUrl}/study/study?board=AsKd7c`)
    await browser.clickSelector('[data-tst="board_picker_opener"]')
    await browser.clickSelector('[data-tst="board-picker-slot-0"]')
    expect(await browser.eval(`document.querySelectorAll('[data-tst="board-picker-deck-grid"] button').length`)).toBe(52)
    expect(await browser.eval(`document.querySelector('[data-tst="board-picker-card-As"]').getAttribute('aria-pressed')`)).toBe('true')
    expect(await browser.eval(`document.querySelector('[data-tst="board-picker-card-Kd"]').disabled`)).toBe(true)
    await browser.clickSelector('[data-tst="board-picker-card-Ah"]')
    expect(await browser.eval(`new URLSearchParams(location.search).get('board')`)).toBe('AsKd7c')
    await browser.clickSelector('[data-tst="board-picker-apply"]')
    expect(await browser.eval(`new URLSearchParams(location.search).get('board')`)).toBe('AhKd7c')

    await browser.navigate(`${ctx.baseUrl}/practice/trainer`)
    await browser.clickSelector('[data-tst="btn_trainer_settings"]')
    await browser.clickSelector('[data-tst="tab_board"]')
    await browser.clickSelector('[data-tst="trainer-board-picker-slot-0"]')
    expect(await browser.eval(`document.querySelectorAll('[data-tst="trainer-board-picker-deck-grid"] button').length`)).toBe(52)
    await browser.clickSelector('[data-tst="trainer-board-picker-card-As"]')
    expect(await browser.eval(`document.querySelector('[data-tst="trainer-board-picker-slot-0"]').textContent`)).toBe('As')
    expect(await browser.eval(`document.querySelector('[data-tst="trainer-board-picker-deck-grid"]')`)).toBeNull()
    await browser.clickSelector('[data-tst="trainer-board-picker-slot-1"]')
    expect(await browser.eval(`document.querySelector('[data-tst="trainer-board-picker-card-As"]').disabled`)).toBe(true)
    await browser.clickSelector('[data-tst="trainer-board-picker-slot-0"]')
    expect(await browser.eval(`document.querySelector('[data-tst="trainer-board-picker-card-As"]').disabled`)).toBe(false)
    expect(await browser.eval(`document.querySelector('[data-tst="trainer-board-picker-card-As"]').getAttribute('aria-pressed')`)).toBe('true')
    await browser.clickSelector('[data-tst="trainer-board-picker-card-Kd"]')
    expect(await browser.eval(`document.querySelector('[data-tst="trainer-board-picker-slot-0"]').textContent`)).toBe('Kd')
  }, 30_000)

  test('Practice inspector keeps its compact strategy matrix read-only', async () => {
    const browser = cdp
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping shared matrix inspector check.')
      return
    }

    await browser.setViewport(1440, 900)
    await browser.navigate(`${ctx.baseUrl}/practice/trainer`)
    await browser.clickSelector('[data-tst="btn-start-training"]')

    const actions = '[data-tst^="trainer-action-"]'
    const actionDeadline = Date.now() + 10_000
    while (!await browser.eval(`Boolean(document.querySelector('${actions}'))`) && Date.now() < actionDeadline) {
      await sleep(50)
    }
    await browser.clickSelector(actions)

    const matrix = '[aria-label="检查器策略矩阵"]'
    const displayDeadline = Date.now() + 5_000
    while (!await browser.eval(`Boolean(document.querySelector('${matrix}'))`) && Date.now() < displayDeadline) {
      await sleep(50)
    }
    const displayed = await browser.eval(`(() => {
      const cells = [...document.querySelectorAll('${matrix} > *')]
      return {
        count: cells.length,
        labels: [0, 1, 13, 168].map((index) => cells[index]?.textContent.trim()),
        highlighted: cells.filter((cell) => cell.dataset.heroHand === 'true').length,
        buttons: document.querySelectorAll('${matrix} button').length,
      }
    })()`)
    expect(displayed).toEqual({ count: 169, labels: ['AA', 'AKs', 'AKo', '22'], highlighted: 1, buttons: 0 })
  }, 30_000)

  test('Study replaces the GTO lookup status after loading a decision', async () => {
    const browser = cdp
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping Study lookup status check.')
      return
    }
    const spot = 'gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C'
    const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
    for (const [query, expected] of [
      ['', /^策略来源：离线 GTO 数据库 · 基线近似$/],
      ['board=AsKd7c', /^策略来源：离线 GTO 数据库 · 原生 CFR · 范围未核实$/],
      ['board=AsKd7c&flop_actions=X', /^RiverBench GTO \(WASM\) · 单街 CFR\+ · \d+\.\d{3}s$/],
      ['board=&preflop_actions=R2.5-F-F-C-C&history_spot=5', /^策略来源：离线 GTO 数据库 · 多人翻前 · sample（MCCFR \+ CFR\+）/],
      ['board=AsKd7c&flop_actions=X-X', /^翻牌圈双方过牌结束/],
    ] as const) {
      const params = new URLSearchParams(spot)
      for (const [key, value] of new URLSearchParams(query)) params.set(key, value)
      await browser.navigate(`${ctx.baseUrl}/study/study${query ? `?${params}` : ''}`)
      const deadline = Date.now() + 20_000
      let displayed = await browser.eval<string>(status)
      while (!expected.test(displayed) && Date.now() < deadline) {
        await sleep(40)
        displayed = await browser.eval<string>(status)
      }
      expect(displayed).toMatch(expected)
      expect(displayed).not.toMatch(/ vs |底池 [\d.]+ bb/)
    }
  }, 60_000)

  test('Study hides strategy during lookup and solving', async () => {
    const browser = cdp
    if (!browser) return
    const hook = await browser.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: `
      const fetchSpot = window.fetch.bind(window);
      const pending = [];
      window.studyPendingLookups = pending;
      window.fetch = async (input, options) => {
        const url = new URL(typeof input === 'string' ? input : input.url ?? input, location.href);
        if (url.pathname === '/solutions/spot-solution/' && url.searchParams.get('board') === 'AsKd7c') {
          await new Promise((resolve) => pending.push(resolve));
        }
        return fetchSpot(input, options);
      };
      const post = Worker.prototype.postMessage;
      window.studyPendingSolves = [];
      Worker.prototype.postMessage = function(request, ...args) {
        if (request.kind === 'solve' && request.payload.board === 'AsKd7c' && !request.payload.includeActionLikelihoods) {
          window.studyPendingSolves.push(() => post.call(this, request, ...args));
        } else post.call(this, request, ...args);
      };
    ` })
    const waitFor = async (expression: string) => {
      const deadline = Date.now() + 12_000
      while (!(await browser.eval(expression)) && Date.now() < deadline) await sleep(40)
      expect(await browser.eval(expression)).toBe(true)
    }
    const frequencies = `Boolean(document.querySelector('[data-tst^="matrix-action-frequency-"]'))`
    const assertNoStrategy = async () => {
      expect(await browser.eval(frequencies)).toBe(false)
      expect(await browser.eval(`Boolean(document.querySelector('[data-tst="study-section-summary"], [data-tst="shrtbtn_practice_spot"]'))`)).toBe(false)
    }
    try {
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c`)
      await waitFor('window.studyPendingLookups.length > 0')
      await assertNoStrategy()
      await browser.eval('window.studyPendingLookups.splice(0).forEach((release) => release())')
      await waitFor(frequencies)

      await browser.clickSelector('.rw-rail-node[data-active="true"] [data-action-code="X"]')
      await waitFor('window.studyPendingLookups.length > 0')
      await assertNoStrategy()
      await browser.eval('window.studyPendingLookups.splice(0).forEach((release) => release())')
      await waitFor('window.studyPendingSolves.length > 0')
      await assertNoStrategy()
      await browser.eval('window.studyPendingSolves.splice(0).forEach((release) => release())')
      await waitFor(frequencies)
    } finally {
      await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: hook.identifier })
    }
  }, 35_000)

  test('Study starts live sampling with five players and gives priority to a matching offline sample', async () => {
    const browser = cdp
    if (!browser) return
    const query = 'gametype=Cash6mGeneral_6mNL50R50&depth=100&board='
    const status = '[data-tst="study-solve-status"]'
    const waitFor = async (selector: string) => {
      const expression = `!!document.querySelector(${JSON.stringify(selector)})`
      const deadline = Date.now() + 5000
      while (!(await browser.eval(expression)) && Date.now() < deadline) await sleep(40)
      expect(await browser.eval(expression)).toBe(true)
    }
    {
      const line = 'preflop_actions=R2.5-F-F-F-F&history_spot=5'
      const response = await fetch(`${ctx.baseUrl}/solutions/spot-solution/?${query}&${line}`)
      expect(await response.json()).toMatchObject({ found: true, spot: { solverSource: 'baseline_fallback' } })
      const sampled = await fetch(`${ctx.baseUrl}/solutions/spot-solution/?${query}&${line}&live_preflop=1`)
      expect(await sampled.json()).toMatchObject({ found: false, fallbackToClientSolver: true, spot: null,
        livePreflop: { livePositions: ['UTG', 'BB'] } })
      await browser.navigate(`${ctx.baseUrl}/study/study?${query}&${line}`)
      await waitFor('[data-tst="study-stop-solve"]')
      expect(await browser.eval<string>(`document.querySelector(${JSON.stringify(status)})?.textContent ?? ''`))
        .toContain('sample（MCCFR + CFR+）')
      await browser.clickSelector('[data-tst="study-stop-solve"]')
    }
    {
      const line = 'preflop_actions=F-RAI&history_spot=2'
      const api = await (await fetch(ctx.baseUrl + '/solutions/spot-solution/?' + query + '&' + line + '&live_preflop=1')).json()
      expect(api).toMatchObject({ found: false, fallbackToClientSolver: true,
        livePreflop: { livePositions: ['HJ', 'CO', 'BTN', 'SB', 'BB'] } })
      await browser.navigate(ctx.baseUrl + '/study/strategy?' + query + '&' + line)
      await waitFor('[data-tst="study-action-preview"]')
      await waitFor('[data-tst="study-stop-solve"]')
      expect(await browser.eval<string>("document.querySelector('" + status + "')?.textContent ?? ''")).toContain('sample（MCCFR + CFR+）')
      expect(await browser.eval(
        `(() => ({
          actions: [...document.querySelectorAll('.rw-rail-node[data-active="true"] button')].map((button) => button.textContent),
          hands: document.querySelectorAll('.rw-matrix-13x13 [data-hand]').length,
          neutralMatrix: [...document.querySelectorAll('.rw-matrix-13x13 [data-hand]')].every(
            (cell) => getComputedStyle(cell).backgroundImage === 'none' && !cell.matches('button') && !cell.querySelector('small'),
          ),
          frequencies: !!document.querySelector('[data-tst^="matrix-action-frequency-"]'),
          train: !!document.querySelector('[data-tst="shrtbtn_practice_spot"]'),
          exportRange: [...document.querySelectorAll('.rw-spot-bar button')].some((button) => button.textContent.includes('复制/导出范围')),
          lockEditor: !!document.querySelector('[data-tst="study-inline-nodelock"] input[type="range"]'),
          workerProgress: !!document.querySelector('[data-tst="study-solve-progress-value"]'),
        }))()`,
      )).toMatchObject({ actions: expect.arrayContaining(['Fold', 'Call']), hands: 169, neutralMatrix: true, frequencies: false,
        train: false, exportRange: false, lockEditor: false, workerProgress: false })
      await openStudyRangeSettings(browser)
      expect(await browser.eval(`Boolean(document.querySelector('dialog[data-tst="study-range-settings-dialog"][open] ${studyRangeInput}:enabled'))`)).toBe(true)
      await browser.clickSelector('[data-tst="study-range-settings-close"]')
      await browser.clickSelector('[data-tst="study-stop-solve"]')
      expect(await browser.eval<string>("document.querySelector('" + status + "')?.textContent ?? ''")).toBe('已停止实时采样')
    }

    const sampledLine = 'preflop_actions=R2.5-F-F-C-C&history_spot=5'
    const api = await (await fetch(ctx.baseUrl + '/solutions/spot-solution/?' + query + '&' + sampledLine + '&live_preflop=1')).json()
    expect(api).toMatchObject({ found: true, precomputed: true, fallbackToClientSolver: false, spot: {
      solverSource: 'sampled_mccfr', exactPrecomputed: false,
      sampleEvidence: { livePositions: ['UTG', 'BTN', 'SB', 'BB'], conditionalStatsAvailable: false },
    } })
    expect(api.livePreflop).toBeUndefined()
    await browser.navigate(ctx.baseUrl + '/study/strategy?' + query + '&' + sampledLine)
    await waitFor('[data-tst="study-sampled-evidence"]')
    try {
      // Zooming out increases the effective viewport in CSS pixels.
      for (const [width, height] of [[1440, 900], [1920, 1600], [768, 900]]) {
        await browser.setViewport(width, height)
        const { gap, rowGap } = await browser.eval<{ gap: number; rowGap: number }>(`(() => {
          const railPanel = document.querySelector('[data-tst="study-action-panel"]')
          const controls = document.querySelector('[data-tst="study-controls"]')
          return {
            gap: Math.round(controls.getBoundingClientRect().top - railPanel.getBoundingClientRect().bottom),
            rowGap: parseFloat(getComputedStyle(railPanel.parentElement).rowGap),
          }
        })()`)
        expect({ width, height, gap }).toEqual({ width, height, gap: rowGap })
      }
    } finally {
      await browser.setViewport(1440, 900)
    }
    expect(await browser.eval(`document.querySelector('[data-tst="study-solve-status"]').textContent`)).toContain('多人翻前 · sample（MCCFR + CFR+）')
    expect(await browser.eval(`document.querySelector('[data-tst="matrix-action-frequency-C"]').textContent`)).toBe('25.0%')
    expect(await browser.eval(`document.querySelector('[data-tst="study-sampled-evidence"]').textContent`)).toContain('未获得条件 EV 和权益')
    expect(await browser.eval(`document.querySelector('[data-tst="study-sampled-evidence"]').textContent`)).toContain('留出样本 NashConv')
    expect(await browser.eval(`document.querySelector('[data-tst="study-sampled-evidence"]').textContent`)).toContain('负值表示拟合响应')
    expect(await browser.eval(`!!document.querySelector('[data-tst="matrix-display-ev"], [data-tst="matrix-display-eq"]')`)).toBe(false)
    expect(await browser.eval(`getComputedStyle(document.querySelector('.rw-matrix-13x13 button[data-hand="AA"]')).backgroundImage`)).toContain('linear-gradient')
    await browser.clickSelector('[data-hand="AA"]')
    expect(await browser.eval(`!!document.querySelector('[data-tst="study-apply-nodelock"]')`)).toBe(false)
    await browser.clickSelector('.rw-rail-node[data-active="true"] [data-action-code="C"]')
    await waitFor('[data-tst="matrix-closed-status"]')
    expect(await browser.eval(`document.querySelector('[data-tst="matrix-closed-status"]').textContent`)).toContain('等待发出翻牌')
  }, 40_000)

  test('Study automatically starts a WASM Worker on a multiway miss, terminates it on a branch change, and renders a qualified live matrix', async () => {
    const browser = cdp
    if (!browser) return
    const query = 'gametype=Cash4mGeneral_4mNL50R50&depth=50&preflop_actions=R2.5-RAI-C&history_spot=3'
    const api = await (await fetch(ctx.baseUrl + '/solutions/spot-solution/?' + query + '&live_preflop=1')).json()
    expect(api).toMatchObject({ found: false, fallbackToClientSolver: true, spot: null,
      livePreflop: { livePositions: ['CO', 'BTN', 'SB', 'BB'] } })

    const hook = await browser.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: `
      const postWorkerMessage = Worker.prototype.postMessage;
      const terminateWorker = Worker.prototype.terminate;
      const sampleWorkers = new WeakMap();
      window.sampleTrace = { started: 0, terminated: [], finished: [] };
      Worker.prototype.postMessage = function(message, ...options) {
        if (message.kind === 'sample-preflop') {
          const sequence = ++window.sampleTrace.started;
          sampleWorkers.set(this, sequence);
          this.addEventListener('message', ({data}) => {
            if (data.type === 'done') window.sampleTrace.finished.push(sequence);
            if (sequence === 1 && data.type === 'progress' && data.progress === 15)
              document.querySelector('.rw-rail-node[data-active="true"] [data-action-code="C"]')?.click();
          });
        }
        return postWorkerMessage.call(this, message, ...options);
      };
      Worker.prototype.terminate = function() {
        if (sampleWorkers.has(this)) window.sampleTrace.terminated.push(sampleWorkers.get(this));
        return terminateWorker.call(this);
      };
    ` })
    try {
      await browser.navigate(ctx.baseUrl + '/study/strategy?' + query)
      const deadline = Date.now() + 20_000
      while (Date.now() < deadline && !(await browser.eval('!!document.querySelector("[data-tst=study-live-preflop-evidence]")'))) {
        await sleep(50)
      }
      expect(await browser.eval('window.sampleTrace')).toEqual({ started: 2, terminated: [1, 2], finished: [2] })
      expect(await browser.eval('location.search')).toContain('preflop_actions=R2.5-RAI-C-C')
      expect(await browser.eval('document.querySelector("[data-tst=study-solve-status]").textContent')).toContain('实时采样近似 · sample（MCCFR + CFR+）')
      expect(await browser.eval('document.querySelector("[data-tst=matrix-action-frequency-C]").textContent')).toBe('100.0%')
      expect(await browser.eval('!!document.querySelector("[data-tst=study-action-preview]")')).toBe(false)
    } finally {
      await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: hook.identifier })
    }
  }, 40_000)

  test('Study switches algorithms on a multiway preflop decision', async () => {
    const browser = cdp
    if (!browser) return
    const query = 'gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=R2.5-F-F-C-C&history_spot=5'
    const url = `${ctx.baseUrl}/solutions/spot-solution/?${query}&live_preflop=1&preflop_algorithm=mccfr`
    expect(await (await fetch(url)).json()).toMatchObject({ found: false, spot: null, livePreflop: { algorithm: 'mccfr' } })
    await browser.navigate(`${ctx.baseUrl}/study/study?${query}`)
    const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
    const waitForStatus = async (fragment: string) => {
      const deadline = Date.now() + 12000
      let label = await browser.eval<string>(status)
      while (!label.includes(fragment) && Date.now() < deadline) {
        await sleep(40)
        label = await browser.eval<string>(status)
      }
      expect(label).toContain(fragment)
    }
    await waitForStatus('离线 GTO 数据库')
    try {
      await configureStudySolver(browser, { 'preflop-algorithm': 'mccfr' })
      await waitForStatus('MCCFR（Vanilla） · 种子')
      await configureStudySolver(browser, { 'preflop-algorithm': 'fast' })
      await waitForStatus('次迭代')
      expect(await browser.eval<string>(status)).toContain('快速 CFR+（摊牌近似）')
      expect(await browser.eval('!!document.querySelector("[data-tst^=matrix-action-frequency-]")')).toBe(true)
      await configureStudySolver(browser, { 'preflop-algorithm': 'sample', 'preflop-cache': 'bypass' })
      await waitForStatus('sample（MCCFR + CFR+） · 种子')
      await configureStudySolver(browser, { 'preflop-cache': 'only' })
      await waitForStatus('离线 GTO 数据库')
    } finally {
      await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
    }
  }, 35_000)

  test('Study applies per-street solver and cache settings from one dialog', async () => {
    const browser = cdp
    if (!browser) return
    const base = `${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C`
    const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
    const waitForStatus = async (fragment: string) => {
      const deadline = Date.now() + 15000
      let label = await browser.eval<string>(status)
      while (!label.includes(fragment) && Date.now() < deadline) {
        await sleep(40)
        label = await browser.eval<string>(status)
      }
      expect(label).toContain(fragment)
    }
    const spotRequests = `performance.getEntriesByType('resource').filter(entry => new URL(entry.name).pathname === '/solutions/spot-solution/').length`
    const dialog = '[data-tst="study-solver-settings-dialog"][open]'
    const cancel = `${dialog} [data-tst="study-solver-settings-cancel"]`
    const selectedTab = `document.querySelector('${dialog} [role="tab"][aria-selected="true"]')?.id`
    const expectPostflopOptions = async () => {
      for (const street of ['flop', 'turn', 'river']) {
        expect(await browser.eval(`(() => {
          const inputs = [...document.querySelectorAll('${dialog} [name="${street}-algorithm"]')];
          return { values: inputs.map(input => input.value), groups: new Set(inputs.map(input => input.closest('fieldset'))).size };
        })()`)).toEqual({ values: ['full-vanilla', 'fast', 'cfr_plus', 'dcfr', 'full-cfr-plus', 'full-dcfr'], groups: 1 })
      }
    }
    try {
      await browser.navigate(`${base}&board=AsKd7c`)
      await waitForStatus('离线 GTO 数据库')
      await browser.clickSelector('[data-tst="study-solver-settings-open"]')
      expect(await browser.eval(`[...document.querySelectorAll('${dialog} [role="tab"]')].map(tab => tab.textContent.trim())`))
        .toEqual(['翻前', '翻牌', '转牌', '河牌'])
      expect(await browser.eval(selectedTab)).toBe('study-solver-tab-flop')
      expect(await browser.eval(`[...document.querySelectorAll('${dialog} [role="tabpanel"]:not([hidden])')].map(panel => panel.id)`))
        .toEqual(['study-solver-panel-flop'])
      await browser.eval(`document.getElementById('study-solver-tab-flop').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`)
      expect(await browser.eval(selectedTab)).toBe('study-solver-tab-turn')
      expect(await browser.eval('document.activeElement.id')).toBe('study-solver-tab-turn')
      await browser.clickSelector('#study-solver-tab-flop')
      expect(await browser.eval(`(() => {
        const controls = document.querySelector('${dialog}');
        return [controls.querySelectorAll('select').length, controls.querySelectorAll('input[type=radio]:checked').length];
      })()`)).toEqual([0, 8])
      expect(await browser.eval<string>(`document.querySelector('${dialog}').textContent`)).not.toMatch(/高级算法|全树发牌|工作量倍率/)
      await browser.clickSelector('#study-solver-tab-preflop')
      expect(await browser.eval(`document.querySelector('${dialog} [name="preflop-algorithm"]:checked').value`)).toBe('full-cfr-plus')
      expect(await browser.eval(`[...document.querySelectorAll('#study-solver-panel-preflop [name="preflop-algorithm"]')]
        .filter(input => input.closest('label').getClientRects().length).map(input => input.value)`))
        .toEqual(['full-cfr-plus', 'full-vanilla', 'full-dcfr'])
      await browser.clickSelector('#study-solver-tab-flop')
      await expectPostflopOptions()
      expect(await browser.eval(`document.querySelectorAll('${dialog} [name$="-allow-auto-mccfr"]').length`)).toBe(0)
      for (const street of ['flop', 'turn', 'river']) {
        expect(await browser.eval(`document.querySelector('${dialog} [name="${street}-algorithm"]:checked').value`)).toBe('full-vanilla')
      }
      const layout = await browser.eval<{ singleColumn: boolean; gapAbove: number; gapBelow: number }>(`(() => {
        const panel = document.querySelector('#study-solver-panel-flop');
        const budget = panel.querySelector('.rw-solver-budget');
        const algorithm = panel.querySelector('[name=flop-algorithm]').closest('fieldset').getBoundingClientRect();
        const cache = panel.querySelector('[name=flop-cache]').closest('fieldset').getBoundingClientRect();
        const fields = Array.from(budget.querySelectorAll('input[type=number]'), (input) => input.getBoundingClientRect());
        const apply = document.querySelector('[data-tst="study-solver-settings-apply"]').getBoundingClientRect();
        const area = budget.getBoundingClientRect();
        return {
          singleColumn: algorithm.left === cache.left && cache.top >= algorithm.bottom &&
            fields.every((rect, index) => rect.left === fields[0].left && (!index || rect.top > fields[index-1].bottom)),
          gapAbove: area.top - cache.bottom, gapBelow: apply.top - area.bottom,
        };
      })()`)
      expect(layout.singleColumn).toBe(true)
      expect(layout.gapAbove).toBeGreaterThanOrEqual(16)
      expect(layout.gapBelow).toBeGreaterThanOrEqual(16)
      await browser.clickSelector('[data-tst="study-flop-cache-only"]')
      expect(await browser.eval(`document.querySelector('${dialog} [name="flop-cache"]:checked').value`)).toBe('only')
      await browser.clickSelector('#study-solver-tab-river')
      await browser.clickSelector('#study-solver-tab-flop')
      expect(await browser.eval(`document.querySelector('${dialog} [name="flop-cache"]:checked').value`)).toBe('only')
      await browser.eval(`document.getElementById('study-flop-wasm-iterations').value = '0'`)
      await browser.clickSelector('#study-solver-tab-river')
      await browser.clickSelector('[data-tst="study-solver-settings-apply"]')
      expect(await browser.eval(selectedTab)).toBe('study-solver-tab-flop')
      expect(await browser.eval('document.activeElement.id')).toBe('study-flop-wasm-iterations')
      await browser.clickSelector(cancel)
      await browser.clickSelector('[data-tst="study-solver-settings-open"]')
      expect(await browser.eval(`document.querySelector('${dialog} [name="flop-cache"]:checked').value`)).toBe('prefer')
      expect(await browser.eval(`document.getElementById('study-flop-wasm-iterations').value`)).toBe('')
      await browser.clickSelector(cancel)
      const count = await browser.eval<number>(spotRequests)
      await configureStudySolver(browser, {
        'flop-cache': 'bypass', 'flop-algorithm': 'fast', 'turn-cache': 'only',
        'river-cache': 'bypass', 'river-algorithm': 'cfr_plus',
        'flop-wasm-iterations': '1', 'river-wasm-iterations': '3',
      })
      await waitForStatus('RiverBench GTO (WASM) · 单街 CFR+')
      expect(await browser.eval<string>(status)).toMatch(/^RiverBench GTO \(WASM\) · 单街 CFR\+ · \d+\.\d{3}s$/)
      const evidence = '[data-tst="study-browser-solve-evidence"]'
      expect(await browser.eval(`document.querySelector('${evidence}').hidden`)).toBe(true)
      await browser.hoverSelector('[data-tst="study-browser-solve-source"]')
      expect(await browser.eval(`document.querySelector('${evidence}').hidden`)).toBe(false)
      const details = await browser.eval<string>(`document.querySelector('${evidence}').textContent`)
      expect(details).toContain('组合覆盖')
      expect(details).toMatch(/训练轮数\/训练轮数上限\s*1 \/ 1 轮/)
      expect(details).toMatch(/求解耗时\s*\d+\.\d{3} s/)
      expect(details).toMatch(/NashConv\/NashConv早停阈值\s*[\d.e+-]+ BB \/ 0\.05 BB/)
      expect(await browser.eval(spotRequests)).toBe(count)
      await configureStudySolver(browser, { 'flop-wasm-iterations': '5' })
      await waitForStatus('RiverBench GTO (WASM) · 单街 CFR+')
      expect(await browser.eval<string>(`document.querySelector('${evidence}').textContent`)).toMatch(/训练轮数\/训练轮数上限\s*5 \/ 5 轮/)
      expect(await browser.eval(spotRequests)).toBe(count)
      await browser.navigate(`${base}&board=AsKd7c4h&flop_actions=X-X`)
      await waitForStatus('离线缓存未命中')
      expect(await browser.eval(`!!document.querySelector('[data-tst="study-stop-solve"], [data-tst^="matrix-action-frequency-"]')`)).toBe(false)
      await browser.navigate(`${base}&board=AsKd7c4h2s&flop_actions=X-X&turn_actions=X-X`)
      await waitForStatus('RiverBench GTO (WASM) · Compact CFR+')
      expect(await browser.eval<string>(`document.querySelector('${evidence}').textContent`)).toMatch(/训练轮数\/训练轮数上限\s*3 \/ 3 轮/)
      await configureStudySolver(browser, { 'river-wasm-nash-conv-target': '100' })
      await waitForStatus('RiverBench GTO (WASM) · Compact CFR+')
      expect(await browser.eval<string>(`document.querySelector('${evidence}').textContent`)).toMatch(/NashConv\/NashConv早停阈值\s*[\d.e+-]+ BB \/ 100 BB/)
      await configureStudySolver(browser, { 'river-wasm-iterations': '31' })
      await waitForStatus('RiverBench GTO (WASM) · Compact CFR+')
      expect(await browser.eval(`document.querySelector('[data-tst="study-browser-solve-stop-reason"]')?.textContent`)).toBe('达到 NashConv 目标')
      expect(await browser.eval<string>(`document.querySelector('${evidence}').textContent`)).toMatch(/训练轮数\/训练轮数上限\s*20 \/ 31 轮/)
      expect(await browser.eval(spotRequests)).toBe(0)
      await browser.navigate(`${ctx.baseUrl}/solutions/plo?variant=plo4`)
      await browser.clickSelector('[data-tst="study-solver-settings-open"]')
      await expectPostflopOptions()
      expect(await browser.eval(`document.getElementById('study-flop-wasm-iterations').value`)).toBe('5')
    } finally {
      await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
    }
  }, 90_000)

  test('Study uses a four-seat model for 72o and reports a budget error without inventing a heads-up strategy', async () => {
    const browser = cdp
    if (!browser) return
    const hook = await browser.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      const fetchSpot = window.fetch.bind(window);
      window.multiwayPlanRequests = 0;
      window.fetch = (input, options) => {
        const url = new URL(typeof input === 'string' ? input : input.url ?? input, location.href);
        if ((url.pathname === '/solutions/spot-solution/' && url.searchParams.has('full_tree_algorithm')) ||
            (url.pathname === '/solutions/full-tree-plan/' && options?.method === 'POST')) {
          window.multiwayPlanRequests++;
          if (sessionStorage.getItem('force-study-budget-error') === 'yes') {
            return Promise.resolve(Response.json({ error: '全树求解超出模型预算' }, { status: 422 }));
          }
        }
        return fetchSpot(input, options);
      };
    })()` })
    const path = ctx.baseUrl + '/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&board=5sKs6c&preflop_actions=F-C-C-R2.5-C-F-C-C&history_spot=0'
    const key = 'riverbench.study-solver-settings.v1'
    const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
    const waitFor = async (fragment: string) => {
      const deadline = Date.now() + 45_000
      while (Date.now() < deadline && !(await browser.eval<string>(status)).includes(fragment)) await sleep(40)
      expect(await browser.eval<string>(status)).toContain(fragment)
    }
    try {
      await browser.navigate(path, 20_000)
      await waitFor('RiverBench GTO (WASM)')
      expect(await browser.eval('window.multiwayPlanRequests')).toBe(1)
      await openStudyRangeSettings(browser)
      await setStudyStreetRange(browser, 'flop', 'SB', 'AA,72o')
      await browser.clickSelector('[data-tst="study-range-settings-close"]')
      await waitFor('RiverBench GTO (WASM)')
      const evidence = await browser.eval<string>(`document.querySelector('[data-tst="study-full-tree-evidence"]').textContent`)
      expect(evidence).toContain('SB 18')
      for (const seat of ['HJ', 'CO', 'BTN']) expect(evidence).toMatch(new RegExp(seat + ' [0-9]{2,3}(?: |·|$)'))
      expect(await browser.eval('window.multiwayPlanRequests')).toBe(2)
      await browser.clickSelector('button[data-hand="72o"]')
      expect(await browser.eval(`document.querySelector('[data-tst="matrix-frequency-scope"]').textContent`)).toBe('72o')

      await browser.eval(`sessionStorage.setItem('force-study-budget-error', 'yes');
        localStorage.setItem('${key}', JSON.stringify({flop:{algorithm:'auto',cache:'bypass',wasmBudget:{iterations:5}}}))`)
      await browser.navigate(path + '&strategy_view=strategy', 20_000)
      await waitFor('全树求解超出模型预算')
      expect(await browser.eval('window.multiwayPlanRequests')).toBe(1)
      expect(await browser.eval(`document.querySelector('[data-tst="study-browser-solve-evidence"]') === null`)).toBe(true)
    } finally {
      await browser.eval(`sessionStorage.removeItem('force-study-budget-error'); localStorage.removeItem('${key}')`)
      await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: hook.identifier })
    }
  }, 120_000)

  test('Study shows explicitly included weak hands on the reported postflop paths', async () => {
    const browser = cdp
    if (!browser) return
    const settingsKey = 'riverbench.study-solver-settings.v1'
    await browser.navigate(`${ctx.baseUrl}/study/strategy`)
    await browser.eval(`localStorage.setItem(${JSON.stringify(settingsKey)}, JSON.stringify({
      flop: { algorithm: 'fast', cache: 'bypass', wasmBudget: { iterations: 1 } },
      turn: { algorithm: 'fast', cache: 'bypass', wasmBudget: { iterations: 1 } },
    }))`)
    try {
      const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
      const base = `${ctx.baseUrl}/study/strategy?strategy_view=strategy&gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-C`
      for (const [path, street, hand] of [
        ['board=Ts7h3s8h&flop_actions=B75-R8.2-C&turn_actions=X&history_spot=4', 'turn', 'A9o'],
        ['board=Jc8d3h&flop_actions=X&history_spot=1', 'flop', 'Q3s'],
        ['board=Jc5d4d&flop_actions=X&history_spot=1', 'flop', '32o'],
      ] as const) {
        await browser.navigate(`${base}&${path}`)
        await openStudyRangeSettings(browser)
        await setStudyStreetRange(browser, street, 'BB', 'QQ')
        await setStudyStreetRange(browser, street, 'BTN', `AA,${hand}:0.01`)
        await browser.clickSelector('[data-tst="study-range-settings-close"]')
        const deadline = Date.now() + 30_000
        let result = await browser.eval<string>(status)
        while (!result.includes('RiverBench GTO (WASM)') && Date.now() < deadline) {
          await sleep(50)
          result = await browser.eval<string>(status)
        }
        expect(result).toContain('单街 CFR+')
        expect(await browser.eval<string[]>(`Array.from(document.querySelectorAll('.rw-matrix-13x13 button[data-hand]'))
          .filter(cell => cell.style.opacity === '1').map(cell => cell.dataset.hand).sort()`)).toEqual(['AA', hand].sort())
        const scope = `document.querySelector('[data-tst="matrix-frequency-scope"]')?.textContent`
        expect(await browser.eval(scope)).toBe('整体范围')
        const cell = `.rw-matrix-cell[data-hand="${hand}"]`
        await browser.clickSelector(cell)
        expect(await browser.eval(scope)).toBe(hand)
      }
    } finally {
      await browser.eval(`localStorage.removeItem(${JSON.stringify(settingsKey)})`)
    }
  }, 105_000)

  test('Study keeps the same sampling model when changing training rules', async () => {
    const browser = cdp
    if (!browser) return
    const base = `${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30`
    const preflop = `${base}&preflop_actions=F-F-C&history_spot=3`
    const postflop = `${base}&preflop_actions=F-F-F-R2.5-F-C`
    const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
    const evidence = '[data-tst="study-full-tree-evidence"]'
    const fullTreeSource = '[data-tst="study-full-tree-source"]'
    const stop = `document.querySelector('[data-tst="study-stop-solve"]')`
    const waitForStatus = async (fragment: string) => {
      const deadline = Date.now() + 12_000
      let label = await browser.eval<string>(status)
      while (!label.includes(fragment) && Date.now() < deadline) {
        await sleep(40)
        label = await browser.eval<string>(status)
      }
      expect(label).toContain(fragment)
    }
    const assertAlgorithm = async () => {
      const prefix = `RiverBench GTO (WASM) · 采样 MCCFR · `
      await waitForStatus(prefix)
      const summary = (await browser.eval<string>(status)).trim()
      expect(summary.slice(prefix.length)).toMatch(/^\d+\.\d{3}s$/)
      expect(await browser.eval(`Boolean(${stop})`)).toBe(false)
      expect(await browser.eval(`!!document.querySelector('[data-tst^="matrix-action-frequency-"]')`)).toBe(true)
    }
    const fullRequests = `performance.getEntriesByType('resource').filter(entry => new URL(entry.name).searchParams.has('full_tree_algorithm')).length`
    try {
      await browser.navigate(preflop)
      await browser.eval(`(() => {
        const values = window.fullTreeProgress = [];
        window.railProgressMismatches = [];
        const header = document.querySelector('[data-tst="study-solve-header"]');
        const railProgress = document.querySelector('[data-tst="study-rail-progress"]');
        const observer = new MutationObserver(() => {
          if (!(${status}).includes('正在实时求解 · 全树 Vanilla CFR')) {
            if (values.length) observer.disconnect();
            return;
          }
          const bar = header.querySelector('[role="progressbar"]');
          const label = header.querySelector('[data-tst="study-solve-progress-value"]');
          const percent = bar?.getAttribute('aria-valuenow');
          if (percent === null || percent === undefined || !${stop}
              || label?.textContent !== percent + '%' || bar.getBoundingClientRect().height <= 0) return;
          if (railProgress.hidden || railProgress.dataset.progress !== percent) {
            window.railProgressMismatches.push([percent, railProgress.dataset.progress]);
          }
          if (values.at(-1) !== Number(percent)) values.push(Number(percent));
        });
        observer.observe(header, { subtree: true, childList: true, characterData: true, attributes: true,
          attributeFilter: ['aria-valuenow'] });
      })()`)
      await configureStudySolver(browser, {
        'preflop-algorithm': 'full-vanilla', 'preflop-cache': 'bypass', 'preflop-wasm-iterations': '2',
        'flop-algorithm': 'full-cfr-plus', 'flop-cache': 'prefer', 'flop-wasm-iterations': '2',
        'turn-algorithm': 'full-dcfr', 'turn-cache': 'only', 'turn-wasm-iterations': '2',
        'river-algorithm': 'full-vanilla', 'river-cache': 'bypass',
        'river-wasm-iterations': '3',
      })
      await assertAlgorithm()
      expect(await browser.eval(`document.querySelector('${evidence}').hidden`)).toBe(true)
      await browser.hoverSelector(fullTreeSource)
      expect(await browser.eval(`document.querySelector('${evidence}').hidden`)).toBe(false)
      const details = await browser.eval<string>(`document.querySelector('${evidence}').textContent`)
      expect(details).toContain('C++17 WASM')
      expect(details).toContain('求解算法采样 MCCFR（Vanilla CFR）')
      expect(details).toContain('NashConv/NashConv早停阈值未计算 / 未启用')
      expect(details).not.toContain('独立评估样本')
      await browser.hoverSelector(evidence)
      expect(await browser.eval(`document.querySelector('${evidence}').hidden`)).toBe(false)
      await browser.moveMouse(1, 1)
      await browser.eval(`document.querySelector('${fullTreeSource}').focus()`)
      expect(await browser.eval(`document.querySelector('${fullTreeSource}').getAttribute('aria-expanded')`)).toBe('true')
      await browser.eval(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
      expect(await browser.eval(`document.querySelector('${evidence}').hidden`)).toBe(true)
      const values = await browser.eval<number[]>('window.fullTreeProgress')
      expect(values[0]).toBe(0)
      expect(values.some((value) => value > 0 && value < 30)).toBe(true)
      expect(values.some((value) => value > 35 && value < 100)).toBe(true)
      expect(values).toEqual([...values].sort((a, b) => a - b))
      expect(await browser.eval('window.railProgressMismatches')).toEqual([])
      await browser.navigate(`${postflop}&board=AsKd7c`)
      await assertAlgorithm()
      const flopDetails = await browser.eval<string>(`document.querySelector('${evidence}').textContent`)
      expect(flopDetails).toContain('各座输入底牌')
      expect(flopDetails).not.toContain('下注模型')
      expect(flopDetails).not.toContain('发牌范围')
      await browser.navigate(`${postflop}&board=AsKd7c4h&flop_actions=X-X`)
      await waitForStatus('离线缓存未命中')
      expect(await browser.eval(fullRequests)).toBe(0)
      await configureStudySolver(browser, { 'turn-cache': 'bypass' })
      await assertAlgorithm()
      await browser.navigate(`${postflop}&board=AsKd7c4h2s&flop_actions=X-X&turn_actions=X-X`)
      await assertAlgorithm()
      expect(await browser.eval<string>(`document.querySelector('${evidence}').textContent`)).toMatch(/训练轮数\/训练轮数上限\s*3 \/ 3 轮/)
      const stopReason = '[data-tst="study-full-tree-stop-reason"]'
      expect(await browser.eval(`document.querySelector('${stopReason}')?.textContent`)).toBe('达到训练样本预算')
      await configureStudySolver(browser, { 'river-wasm-iterations': '31' })
      await assertAlgorithm()
      await browser.hoverSelector(fullTreeSource)
      expect(await browser.eval(`document.querySelector('${stopReason}')?.textContent`)).toBe('达到训练样本预算')
      const sampledDetails = await browser.eval<string>(`document.querySelector('${evidence}').textContent`)
      expect(sampledDetails).toMatch(/训练轮数\/训练轮数上限\s*31 \/ 31 轮/)
      expect(sampledDetails).toContain('NashConv/NashConv早停阈值未计算 / 未启用')
      const openSettings = '[data-tst="study-solver-settings-open"]'
      const target = 'document.querySelector("#study-river-wasm-nash-conv-target")'
      const off = '#study-river-wasm-nash-conv-off'
      await browser.clickSelector(openSettings)
      expect(await browser.eval(`${target}.disabled`)).toBe(true)
      expect(await browser.eval(`document.querySelector('${off}').disabled`)).toBe(true)
      await browser.clickSelector('[data-tst="study-river-algorithm-dcfr"]')
      expect(await browser.eval(`${target}.disabled`)).toBe(false)
      await browser.clickSelector('[data-tst="study-solver-settings-cancel"]')
      await browser.clickSelector(openSettings)
      expect(await browser.eval(`${target}.disabled`)).toBe(true)
      await browser.clickSelector('[data-tst="study-solver-settings-cancel"]')
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c`)
      await waitForStatus('离线 GTO 数据库')
      expect(await browser.eval(fullRequests)).toBe(0)
    } finally {
      await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
    }
  }, 120_000)

  test('Study sampled Vanilla CFR carries the four-seat turn through the sampled river', async () => {
    const browser = cdp
    if (!browser) return
    try {
      const path = ctx.baseUrl + '/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30' +
        '&preflop_actions=F-C-C-R2.5-C-F-C-C&flop_actions=B33-C-C-C'
      await browser.navigate(path + '&board=5sKs6c7d')
      await configureStudySolver(browser, {
        'turn-algorithm': 'full-vanilla', 'turn-cache': 'bypass', 'turn-wasm-iterations': '1',
        'river-algorithm': 'full-vanilla', 'river-cache': 'bypass', 'river-wasm-iterations': '1',
      })
      const readSolve = async () => {
        const selector = '[data-tst="study-full-tree-evidence"]'
        const deadline = Date.now() + 20_000
        while (Date.now() < deadline) {
          const details = await browser.eval<string>(`document.querySelector('${selector}')?.textContent ?? ''`)
          if (details.includes('采样 MCCFR（Vanilla CFR）')) return details
          await sleep(50)
        }
        throw new Error('Timed out waiting for the sampled Vanilla CFR result')
      }
      const turn = await readSolve()
      expect(turn).toContain('后续街策略分组')
      await browser.navigate(path + '&board=5sKs6c7d2h&turn_actions=X-X-X-X')
      const river = await readSolve()
      expect(river).not.toContain('后续街策略分组')
      for (const seat of ['HJ', 'CO', 'BTN', 'SB']) {
        const pattern = new RegExp(`\\b${seat} ([0-9,]+)`)
        const count = (details: string) => Number(details.match(pattern)?.[1]?.replaceAll(',', ''))
        expect(count(turn)).toBeLessThan(1128) // C(48, 2) before conditioning on the betting line.
        expect(count(river)).toBeGreaterThan(0)
        expect(count(river)).toBeLessThan(count(turn))
      }
    } finally {
      await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
    }
  }, 60_000)

  test('Study migrates saved solver settings and switches explicit algorithms on the same heads-up node', async () => {
    const browser = cdp
    if (!browser) return
    const key = 'riverbench.study-solver-settings.v1'
    const open = '[data-tst="study-solver-settings-open"]'
    const cancel = '[data-tst="study-solver-settings-cancel"]'
    const apply = '[data-tst="study-solver-settings-apply"]'
    const openFlop = async () => {
      await browser.clickSelector(open)
      await browser.clickSelector('#study-solver-tab-flop')
    }
    const choose = (street: string, algorithm: string) => browser.clickSelector(`[data-tst="study-${street}-algorithm-${algorithm}"]`)
    const checked = (street: string) => browser.eval<string>(`document.querySelector('[name="${street}-algorithm"]:checked').value`)
    const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
    const fullTree = `Boolean(document.querySelector('[data-tst="study-full-tree-source"]'))`
    const singleStreet = `Boolean(document.querySelector('[data-tst="study-browser-solve-source"]'))`
    const plans = () => browser.eval<number>(`performance.getEntriesByType('resource')
      .filter(({ name }) => new URL(name).searchParams.has('full_tree_algorithm')).length`)
    const node = `(() => {
      const query = new URLSearchParams(location.search);
      const actor = document.querySelector('.rw-rail-node[data-active="true"] strong')?.textContent;
      return [...['board', 'preflop_actions', 'flop_actions', 'history_spot'].map(key => query.get(key)), actor];
    })()`
    const waitFor = async (expression: string) => {
      const deadline = Date.now() + 20_000
      while (!(await browser.eval<boolean>(expression))) {
        if (Date.now() >= deadline) throw new Error(`Unexpected Study status: ${await browser.eval(status)}`)
        await sleep(50)
      }
    }
    const line = '&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c&history_spot=0'
    const path = `${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30${line}`
    try {
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.eval(`localStorage.setItem('${key}', JSON.stringify({
        flop: { algorithm: 'auto', cache: 'prefer', wasmBudget: { iterations: 1 } }
      }))`)
      await browser.navigate(path)
      await waitFor(`${fullTree} && (${status}).includes('采样 MCCFR')`)
      const original = await browser.eval<string[]>(node)
      const sampledPlans = await plans()
      expect(sampledPlans).toBeGreaterThan(0)

      await openFlop()
      expect(await checked('flop')).toBe('full-vanilla')
      expect(await browser.eval(`document.getElementById('study-flop-wasm-nash-conv-target').disabled`)).toBe(true)
      await browser.clickSelector('#study-solver-tab-turn')
      await choose('turn', 'fast')
      await browser.clickSelector(apply)
      expect(await plans()).toBe(sampledPlans)
      expect(await browser.eval(fullTree)).toBe(true)

      await openFlop()
      expect(await checked('flop')).toBe('full-vanilla')
      expect(await checked('turn')).toBe('fast')
      await choose('flop', 'fast')
      expect(await browser.eval(`document.getElementById('study-flop-wasm-nash-conv-target').disabled`)).toBe(false)
      await browser.clickSelector(cancel)
      await openFlop()
      expect(await checked('flop')).toBe('full-vanilla')

      await choose('flop', 'fast')
      await browser.clickSelector(apply)
      await waitFor(`${singleStreet} && !${fullTree}`)
      expect(await plans()).toBe(sampledPlans)
      expect(await browser.eval(node)).toEqual(original)

      await openFlop()
      await choose('flop', 'full-vanilla')
      await browser.clickSelector(apply)
      await waitFor(fullTree)
      expect(await plans()).toBe(sampledPlans)

      await openFlop()
      await choose('flop', 'fast')
      await browser.clickSelector(apply)
      await waitFor(singleStreet)
      await browser.navigate(path)
      await waitFor(`${singleStreet} && !${fullTree}`)
      expect(await plans()).toBe(0)
      const saved = await browser.eval(`JSON.parse(localStorage.getItem('${key}'))`)
      expect(saved).toMatchObject({
        flop: { algorithm: 'fast' }, turn: { algorithm: 'fast' }, river: { algorithm: 'full-vanilla' },
      })

      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100${line}`)
      await waitFor(`(${status}).includes('离线 GTO 数据库')`)
      expect(await plans()).toBe(0)
      await configureStudySolver(browser, { 'flop-cache': 'only' })
      await browser.navigate(path)
      await waitFor(`(${status}).includes('离线缓存未命中')`)
      expect(await browser.eval(singleStreet)).toBe(false)
      expect(await plans()).toBe(0)
    } finally {
      await browser.eval(`localStorage.removeItem('${key}')`)
    }
  }, 65_000)

  test('Study leaves unsupported multiway Hold’em and Omaha nodes without silently switching solvers', async () => {
    const browser = cdp
    if (!browser) return
    const key = 'riverbench.study-solver-settings.v1'
    const headsUpOnly = '所选算法仅支持双人德州翻后'
    const hook = await browser.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      window.studyWorkerSolves = [];
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...options) {
        if (['solve', 'full-tree'].includes(message?.kind)) window.studyWorkerSolves.push(message.kind);
        return post.call(this, message, ...options);
      }
    })()` })
    const waitForDisabled = async (scope: string, message = headsUpOnly) => {
      const status = `[...document.querySelectorAll('${scope}')].map(node => node.textContent).join(' ')`
      const deadline = Date.now() + 5000
      while (!(await browser.eval<string>(status)).includes(message) && Date.now() < deadline) await sleep(50)
      expect(await browser.eval<string>(status)).toContain(message)
      expect(await browser.eval(`window.studyWorkerSolves`)).toEqual([])
      expect(await browser.eval(`performance.getEntriesByType('resource')
        .some(({ name }) => new URL(name).searchParams.has('full_tree_algorithm'))`)).toBe(false)
    }
    try {
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.eval(`localStorage.setItem('${key}', JSON.stringify({
        preflop: { cache: 'only' },
        turn: { algorithm: 'fast', cache: 'bypass' }
      }))`)
      const line = 'gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-C-C-R2.5-C-F-C-C' +
        '&board=5sKs6c7d&flop_actions=B33-C-C-C&history_spot=0'
      await browser.navigate(`${ctx.baseUrl}/study/strategy?${line}`)
      await waitForDisabled('[data-tst="study-solve-status"]')
      expect(await browser.eval(`new URLSearchParams(location.search).get('board')`)).toBe('5sKs6c7d')
      expect(await browser.eval(`Boolean(document.querySelector('[data-tst^="matrix-action-frequency-"]'))`)).toBe(false)
      await configureStudySolver(browser, { 'turn-algorithm': 'dcfr' })
      await waitForDisabled('[data-tst="study-solve-status"]', headsUpOnly)

      await browser.navigate(`${ctx.baseUrl}/solutions/plo?variant=plo4`)
      await browser.clickSelector('[data-tst="plo-preset-turn-ak74-ip"]')
      await waitForDisabled('[role="status"]', headsUpOnly)
      expect(await browser.eval(`document.querySelector('[data-tst="plo-preset-turn-ak74-ip"]').getAttribute('aria-pressed')`)).toBe('true')
      expect(await browser.eval(`Boolean(document.querySelector('[data-tst="plo-study-result"]'))`)).toBe(false)
    } finally {
      await browser.eval(`localStorage.removeItem('${key}')`)
      await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: hook.identifier })
    }
  }, 35_000)

  test('Study solves the 30 BB UTG opener with the configured preflop range', async () => {
    const browser = cdp
    if (!browser) return
    const query = 'strategy_view=strategy&gametype=Cash6mGeneral_6mNL25R25&depth=30&history_spot=0'
    const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
    try {
      await browser.navigate(`${ctx.baseUrl}/study/strategy?${query}`)
      await configureStudySolver(browser, {
        'preflop-algorithm': 'full-cfr-plus', 'preflop-cache': 'bypass', 'preflop-wasm-iterations': '1',
        'preflop-wasm-nash-conv-target': '0.01',
      })
      const deadline = Date.now() + 180_000
      let text = await browser.eval<string>(status)
      while (!text.includes('WASM) · 采样') && Date.now() < deadline) {
        await sleep(100)
        text = await browser.eval<string>(status)
      }
      expect(text).toContain('WASM) · 采样 MCCFR')
      await openStudyRangeSettings(browser)
      const range = await browser.eval<string>(`document.querySelector('${studyRangeInput}').value`)
      await browser.clickSelector('[data-tst="study-range-settings-close"]')
      const details = await browser.eval<string>(`document.querySelector('[data-tst="study-full-tree-evidence"]').textContent`)
      expect(range).toBe('*')
      expect(details).toContain('1,326 种组合等权发牌')
      expect(details).toContain('NashConv/NashConv早停阈值未计算 / 未启用')
      expect(await browser.eval(`document.querySelectorAll('button.rw-matrix-cell[data-hand]').length`)).toBe(169)

      const hands = [...new Set(parseRange(range).map(({ a, b }) => handClass(a, b)))].sort()
      expect(await browser.eval(`[...document.querySelectorAll('button.rw-matrix-cell[data-hand]')]
        .filter(cell => cell.style.opacity === '1').map(cell => cell.dataset.hand).sort()`)).toEqual(hands)
    } finally {
      await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
    }
  }, 195_000)

  test('Study solves the configured BTN hand classes after two limps and a CO raise', async () => {
    const browser = cdp
    if (!browser) return
    try {
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=C-C-R2.5&history_spot=3`)
      await configureStudySolver(browser, { 'preflop-algorithm': 'full-cfr-plus', 'preflop-cache': 'bypass' })
      const read = () => browser.eval<{ status: string; cells: number; scope: string }>(`({
        status: document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? '',
        cells: [...document.querySelectorAll('button.rw-matrix-cell[data-hand] small')].filter(cell => cell.textContent.trim() !== '—').length,
        scope: document.querySelector('[data-tst="matrix-frequency-scope"]')?.textContent ?? '',
      })`)
      let result = await read()
      const deadline = Date.now() + 40_000
      while (!result.status.includes('RiverBench GTO (WASM) · 采样 MCCFR') && Date.now() < deadline) {
        await sleep(40)
        result = await read()
      }
      expect(result.status).toContain('RiverBench GTO (WASM) · 采样 MCCFR')
      await openStudyRangeSettings(browser)
      const range = await browser.eval<string>(`document.querySelector('${studyRangeInput}').value`)
      await browser.clickSelector('[data-tst="study-range-settings-close"]')
      const classCount = new Set(parseRange(range).map(({ a, b }) => handClass(a, b))).size
      expect(await browser.eval(`document.querySelector('[data-tst="study-full-tree-evidence"]').textContent`)).toContain(`${classCount}/${classCount}`)
      expect(result.cells).toBe(classCount)
      expect(result.scope).toBe('模型范围')
      for (const hand of ['AA', 'AKs']) {
        await browser.clickSelector(`button.rw-matrix-cell[data-hand="${hand}"]`)
        const actions = await browser.eval<{ hand: string; fold: number; raise: number; foldEv: number; raiseEv: number }>(`({
          hand: document.querySelector('[data-tst="matrix-frequency-scope"]')?.textContent?.trim(),
          fold: parseFloat(document.querySelector('[data-tst="matrix-action-frequency-F"]')?.textContent ?? ''),
          raise: parseFloat(document.querySelector('[data-tst="matrix-action-frequency-R8"]')?.textContent ?? ''),
          foldEv: parseFloat(document.querySelector('[data-tst="matrix-action-ev-F"]')?.textContent?.trim().slice(3) ?? ''),
          raiseEv: parseFloat(document.querySelector('[data-tst="matrix-action-ev-R8"]')?.textContent?.trim().slice(3) ?? ''),
        })`)
        expect(actions.hand).toBe(hand)
        expect(actions.fold).toBeLessThan(90)
        expect(Number.isFinite(actions.raise)).toBe(true)
        expect(Number.isFinite(actions.raiseEv)).toBe(true)
      }
    } finally {
      await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
    }
  }, 65_000)

  test('Study keeps a sampled Hold’em node lock when changing its WASM budget', async () => {
    const browser = cdp
    if (!browser) return
    const evidence = '[data-tst="study-full-tree-evidence"]'
    const frequency = '[data-tst="matrix-action-frequency-RAI"]'
    const lock = '[data-tst="study-inline-nodelock"]'
    const wait = async (condition: string) => {
      const deadline = Date.now() + 15_000
      while (!(await browser.eval(condition)) && Date.now() < deadline) await sleep(75)
      expect(await browser.eval(condition)).toBe(true)
    }
    try {
      const q = 'gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-C' +
        '&board=AsKd7c4h2s&flop_actions=X-X&turn_actions=X-X'
      await browser.navigate(`${ctx.baseUrl}/study/strategy?${q}`)
      await configureStudySolver(browser, { 'river-algorithm': 'full-vanilla', 'river-cache': 'bypass', 'river-wasm-iterations': '1' })
      await wait(`/训练轮数\\/训练轮数上限\\s*1 \\/ 1 轮/.test(document.querySelector('${evidence}')?.textContent ?? '')`)
      await browser.clickSelector('.rw-matrix-13x13 button[data-hand="QQ"]')
      expect(await browser.eval(`parseFloat(document.querySelector('${frequency}')?.textContent)`)).toBeLessThan(100)
      await browser.eval(`for (const input of document.querySelectorAll('${lock} input[type="range"]')) {
        input.value = input.dataset.tst.endsWith('-RAI') ? '100' : '0';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }`)
      await browser.clickSelector('[data-tst="study-apply-nodelock"]')
      const locked = `parseFloat(document.querySelector('${frequency}')?.textContent) === 100 &&
        !!document.querySelector('${lock}')?.textContent.includes('已锁定')`
      await wait(locked)
      await configureStudySolver(browser, { 'river-wasm-iterations': '2' })
      await wait(`/训练轮数\\/训练轮数上限\\s*2 \\/ 2 轮/.test(document.querySelector('${evidence}')?.textContent ?? '') && (${locked})`)
      await browser.clickSelector('[data-tst="study-remove-nodelock"]')
      await wait(`parseFloat(document.querySelector('${frequency}')?.textContent) < 100`)
      await configureStudySolver(browser, { 'river-algorithm': 'dcfr' })
      await wait(`!!document.querySelector('[data-tst="study-solve-status"]')?.textContent.includes('Compact DCFR')`)
    } finally {
      await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
    }
  }, 60_000)

  test('Study labels sampled Omaha bucket counts as evaluation deals', async () => {
    const browser = cdp
    if (!browser) return
    try {
      await browser.navigate(`${ctx.baseUrl}/solutions/plo?variant=plo4`)
      await configureStudySolver(browser, { 'preflop-cache': 'bypass', 'preflop-wasm-iterations': '1' })
      const table = '[data-tst="plo-study-result"][data-solver-backend="wasm_full_tree"] table'
      const loaded = `document.querySelector('${table}')?.querySelectorAll('tbody tr').length > 1 &&
        /训练轮数\\/训练轮数上限\\s*1 \\/ 1 轮/.test(document.querySelector('[data-tst="study-full-tree-evidence"]')?.textContent ?? '')`
      const deadline = Date.now() + 15_000
      while (!(await browser.eval(loaded)) && Date.now() < deadline) await sleep(75)
      expect(await browser.eval(loaded)).toBe(true)
      const report = await browser.eval<{ label: string; count: number; pair: number }>(`(() => {
        const table = document.querySelector('${table}');
        const rows = [...table.querySelector('tbody').rows];
        const amount = (row) => Number(row.cells[2].textContent.replaceAll(',', ''));
        return {
          label: table.tHead.rows[0].cells[2].textContent,
          count: rows.reduce((sum, row) => sum + amount(row), 0),
          pair: amount(rows.find(row => row.cells[0].textContent.trim() === 'AAxx (SS)')),
        };
      })()`)
      expect(report.label).toBe('评估样本')
      expect(report.count).toBe(4096)
      expect(report.pair).toBeGreaterThan(1)
    } finally {
      await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
    }
  }, 40_000)

  test('Study starts and stops live sampling on PLO4 and PLO5 preflop misses', async () => {
    const browser = cdp
    if (!browser) return
    const hook = await browser.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: `
      const post = Worker.prototype.postMessage;
      const terminate = Worker.prototype.terminate;
      window.sampleTrace = { variant: null, stopped: false };
      let liveWorker;
      Worker.prototype.postMessage = function(request, ...args) {
        if (request.kind === 'sample-preflop' && request.plan.livePositions.join(',') === 'BTN,SB,BB') {
          liveWorker = this;
          window.sampleTrace.variant = request.plan.variant;
          window.sampleTrace.stopped = false;
        }
        return post.call(this, request, ...args);
      };
      Worker.prototype.terminate = function() {
        if (this === liveWorker) window.sampleTrace.stopped = true;
        return terminate.call(this);
      };
    ` })
    try {
      for (const variant of ['plo4', 'plo5']) {
        const query = `gametype=${variant.toUpperCase()}Cash6m500zSimpleAI&depth=100&preflop_actions=F-F-F&history_spot=3&live_preflop=1`
        expect(await (await fetch(ctx.baseUrl + '/solutions/spot-solution/?' + query)).json())
          .toMatchObject({ found: false, livePreflop: { variant, livePositions: ['BTN', 'SB', 'BB'] } })
        await browser.navigate(`${ctx.baseUrl}/solutions/plo?variant=${variant}`)
        await browser.clickSelector('[data-tst="plo-preset-pre-btn"]')
        const deadline = Date.now() + 5000
        while (!(await browser.eval('!!document.querySelector("[data-tst=plo-stop-solve]")')) && Date.now() < deadline) {
          await sleep(40)
        }
        expect(await browser.eval('window.sampleTrace')).toEqual({ variant, stopped: false })
        expect(await browser.eval('!!document.querySelector("[data-tst=plo-study-result]")')).toBe(false)
        await browser.clickSelector('[data-tst="plo-stop-solve"]')
        expect(await browser.eval('window.sampleTrace')).toEqual({ variant, stopped: true })
        expect(await browser.eval('document.querySelector("#study [role=status]").textContent')).toBe('已停止实时采样')
      }
    } finally {
      await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: hook.identifier })
    }
  }, 30_000)

  test('Study opens the library filters by default and allows collapsing them', async () => {
    const browser = cdp
    if (!browser) return
    await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c`)
    await browser.clickSelector('[data-tst="gmf_selector_opener"]')
    const filters = '[data-tst="gmf-library-filters"]'
    expect(await browser.eval(`document.querySelector('${filters}')?.open`)).toBe(true)
    await browser.clickSelector(`${filters} summary`)
    expect(await browser.eval(`document.querySelector('${filters}')?.open`)).toBe(false)
  }, 15_000)

  test('Study colors AA on a two-ace flop after CO limp-calls BTN', async () => {
    const browser = cdp
    if (!browser) return
    const query = 'gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-C-R3.5-F-F-C&board=9cAsAc&history_spot=7'
    const api = await (await fetch(ctx.baseUrl + '/solutions/spot-solution/?' + query)).json()
    expect(api.found).toBe(false)
    await browser.navigate(ctx.baseUrl + '/study/strategy?' + query)
    const deadline = Date.now() + 15_000
    let source = ''
    do {
      source = await browser.eval<string>(`document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`)
      if (source.includes('RiverBench GTO (WASM)')) break
      await sleep(50)
    } while (Date.now() < deadline)
    expect(source).toContain('RiverBench GTO (WASM)')
    expect(await browser.eval(`getComputedStyle(document.querySelector('.rw-matrix-13x13 button[data-hand="AA"]')).backgroundImage`)).toContain('linear-gradient')
    await browser.clickSelector('.rw-matrix-13x13 button[data-hand="AA"]')
    const frequencies = await browser.eval<number[]>(`[...document.querySelectorAll('[data-tst^="matrix-action-frequency-"]')].map((el) => parseFloat(el.textContent))`)
    expect(frequencies.reduce((sum, frequency) => sum + frequency, 0)).toBeCloseTo(100, 0)
    await browser.clickSelector('.rw-matrix-13x13 button[data-hand="72o"]')
    expect(await browser.eval(`document.querySelector('[data-tst="study-inline-nodelock"]').textContent`)).toContain('暂无已求解策略')
    expect(await browser.eval(`document.querySelectorAll('[data-tst^="matrix-action-frequency-"]').length`)).toBe(0)

    await browser.navigate(ctx.baseUrl + '/study/strategy?' + query + '&flop_actions=X-X')
    while (!(await browser.eval(`!!document.querySelector('[data-tst="matrix-closed-status"]')`)) && Date.now() < deadline) await sleep(50)
    expect(await browser.eval(`!!document.querySelector('[data-tst="matrix-closed-status"]')`)).toBe(true)
    expect(await browser.eval(`!!document.querySelector('[data-tst="study-right-inspector"], [data-tst="study-export-range"]')`)).toBe(false)
  }, 30_000)

  test('Study covers legal hands through six-way actions, folds and the final runout', async () => {
    const browser = cdp
    if (!browser) return
    const { identifier } = await browser.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const postMessage = Worker.prototype.postMessage;
        window.studyTestRequests = [];
        Worker.prototype.postMessage = function (message, ...args) {
          if (message.kind === 'solve') window.studyTestRequests.push(message.payload);
          return postMessage.call(this, message, ...args);
        };
      })()`,
    })
    const query = 'strategy_view=strategy&solution_type=custom&gametype=Cash6mGeneral_6mNL25R25&depth=30&board=Ac3hKh&preflop_actions=C-C-R4.5-C-C-C-C-C&history_spot=0'
    const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
    const waitForSolve = async (requestCount: number) => {
      const deadline = Date.now() + 10_000
      while (Date.now() < deadline) {
        if (await browser.eval(`window.studyTestRequests.length >= ${requestCount} && (${status}).includes('RiverBench GTO (WASM)')`)) return
        await sleep(50)
      }
      throw new Error(`Study solve did not finish: ${await browser.eval(status)}`)
    }
    const solvedHands = () => browser.eval<string[]>(`[...document.querySelectorAll('.rw-matrix-13x13 button[data-hand]')]
      .filter(cell => getComputedStyle(cell).backgroundImage.includes('linear-gradient')).map(cell => cell.dataset.hand)`)
    try {
      await browser.navigate(`${ctx.baseUrl}/study/custom?${query}`)
      await waitForSolve(1)
      const latestRequest = () => browser.eval(`window.studyTestRequests.at(-1)`)
      expect(await latestRequest()).toMatchObject({
        board: 'Ac3hKh', actor: 'OOP', actorPos: 'SB', villainPos: 'CO',
        pot: 27, stack: 25.5, facingBetBb: 0, numOpponents: 5,
      })
      expect(await browser.eval(status)).toContain('6 人的双人模型')
      const sbHands = await solvedHands()
      expect(sbHands).toHaveLength(169)
      expect(sbHands).toContain('72o')
      await browser.clickSelector('[data-tst="matrix-display-ranges"]')
      expect(await browser.eval(`document.querySelector('.rw-matrix-13x13 button[data-hand="72o"] small').textContent`)).toBe('0.1%')
      await browser.clickSelector('[data-tst="matrix-display-strategy"]')

      await openStudyRangeSettings(browser)
      await browser.clickSelector('[data-tst="cfr_solve_btn"]')
      await waitForSolve(2)
      expect(await latestRequest()).toMatchObject({ board: 'Ac3hKh', pot: 27, stack: 25.5, numOpponents: 5 })

      await browser.clickSelector('[data-tst="board_picker_opener"]')
      await browser.clickSelector('[data-tst="board-picker-card-2d"]')
      await browser.clickSelector('[data-tst="board-picker-apply"]')
      await waitForSolve(3)
      expect(await latestRequest()).toMatchObject({ board: 'Ac3hKh2d', actorPos: 'SB', numOpponents: 5 })

      const strategyQuery = new URLSearchParams(query)
      strategyQuery.delete('solution_type')
      await browser.navigate(`${ctx.baseUrl}/study/strategy?${strategyQuery}`)
      await waitForSolve(1)
      await browser.clickSelector('.rw-rail-node[data-active="true"] [data-action-code="B33"]')
      await waitForSolve(2)
      expect(await latestRequest()).toMatchObject({
        board: 'Ac3hKh', actor: 'IP', actorPos: 'BB', villainPos: 'SB',
        pot: 27, stack: 25.5, facingBetBb: 8.9, numOpponents: 5,
      })
      expect(await browser.eval<string>(`window.studyTestRequests.at(-1).ipRange`)).toContain('AA:0.05')
      expect(await browser.eval(status)).toContain('未核实组合低权重')
      const bbHands = await solvedHands()
      expect(bbHands).toHaveLength(169)
      expect(bbHands).toContain('AA')
      expect(bbHands).toContain('Q4s')
      await browser.clickSelector('.rw-matrix-13x13 button[data-hand="AA"]')
      const frequencies = await browser.eval<number[]>(`[...document.querySelectorAll('[data-tst^="matrix-action-frequency-"]')].map(el => parseFloat(el.textContent))`)
      expect(frequencies.reduce((sum, frequency) => sum + frequency, 0)).toBeCloseTo(100, 0)

      const activeAction = (code: string) => browser.clickSelector(`.rw-rail-node[data-active="true"] [data-action-code="${code}"]`)
      for (const [i, [action, nextSeat, opponents]] of ([
        ['F', 'UTG', 4], ['C', 'HJ', 4], ['F', 'CO', 3], ['F', 'BTN', 2],
      ] as const).entries()) {
        await activeAction(action)
        await waitForSolve(i + 3)
        expect(await latestRequest()).toMatchObject({ actorPos: nextSeat, numOpponents: opponents })
        expect(await solvedHands()).toHaveLength(169)
      }
      await activeAction('F')
      expect(await browser.eval(`document.querySelector('[data-tst="study-previous-strategy"]')?.textContent`)).toContain('上一决策点')
      expect(await solvedHands()).toHaveLength(169)
      expect(await browser.eval(`document.querySelector('.rw-matrix-13x13 button[data-hand="AA"]')?.disabled`)).toBe(true)
      await browser.clickSelector('[data-tst="btn-pick-turn-card"]')
      await browser.clickSelector('[data-tst="board-picker-card-Ad"]')
      await browser.clickSelector('[data-tst="board-picker-apply"]')
      await waitForSolve(7)
      expect(await latestRequest()).toMatchObject({ board: 'Ac3hKhAd', actorPos: 'SB', numOpponents: 1 })
      expect(await solvedHands()).toHaveLength(169)
      expect(await browser.eval(`document.querySelector('[data-tst="study-previous-strategy"]') === null`)).toBe(true)
      const turnUrl = await browser.eval<string>('location.search')

      await activeAction('X')
      await waitForSolve(8)
      expect(await latestRequest()).toMatchObject({ actorPos: 'UTG', numOpponents: 1 })
      expect(await solvedHands()).toHaveLength(169)
      await activeAction('X')
      expect(await browser.eval(`document.querySelector('[data-tst="study-previous-strategy"]')?.textContent`)).toContain('UTG')
      expect(await solvedHands()).toHaveLength(169)
      await browser.clickSelector('[data-tst="btn-pick-river-card"]')
      await browser.clickSelector('[data-tst="board-picker-card-Ah"]')
      await browser.clickSelector('[data-tst="board-picker-apply"]')
      await waitForSolve(9)
      expect(await latestRequest()).toMatchObject({ board: 'Ac3hKhAdAh', actorPos: 'SB', numOpponents: 1 })
      expect(await solvedHands()).toHaveLength(168)
      expect(await browser.eval(`document.querySelector('.rw-matrix-13x13 button[data-hand="AA"] small').textContent`)).toBe('—')
      await activeAction('X')
      await waitForSolve(10)
      expect(await latestRequest()).toMatchObject({ actorPos: 'UTG', numOpponents: 1 })
      expect(await solvedHands()).toHaveLength(168)
      await activeAction('X')
      expect(await browser.eval(`!!document.querySelector('[data-tst="matrix-closed-status"]')`)).toBe(true)

      await browser.navigate(`${ctx.baseUrl}/study/custom${turnUrl}`)
      await waitForSolve(1)
      await openStudyRangeSettings(browser)
      expect(await browser.eval(`!!document.querySelector('${studyRangeInput}')`)).toBe(true)
    } finally {
      await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier })
    }
  }, 85_000)

  test('Study uses the current seat range through a turn raise and river all-ins', async () => {
    const browser = cdp
    if (!browser) return
    const query = 'gametype=Cash6mGeneral_6mNL25R25&preflop_actions=C-C-R4.5-C-C-C-C-C'
    const activeNode = '.rw-rail-node[data-active="true"]'
    const act = (code: string) => browser.clickSelector(`${activeNode} [data-action-code="${code}"]`)
    const raise = () => browser.clickSelector(`${activeNode} [data-action-code^="R"]:not([data-action-code="RAI"])`)
    const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
    const checkCoverage = async (board: string, seat: string, timeoutMs = 15_000) => {
      const deadline = Date.now() + timeoutMs
      let state: { seat: string; status: string; hands: string[] } | undefined
      while (Date.now() < deadline) {
        state = await browser.eval(`({
          seat: document.querySelector('${activeNode} strong')?.textContent ?? '',
          status: ${status},
          hands: [...document.querySelectorAll('.rw-matrix-13x13 button[data-hand]')]
            .filter(cell => getComputedStyle(cell).backgroundImage.includes('linear-gradient')).map(cell => cell.dataset.hand),
        })`)
        if (state?.seat === seat && state.status.includes('RiverBench GTO (WASM)')) break
        await sleep(50)
      }
      expect(state?.seat).toBe(seat)
      expect(state?.status).toContain('RiverBench GTO (WASM)')
      await openStudyRangeSettings(browser)
      const range = await browser.eval<string>(`document.querySelector('${studyRangeInput}').value`)
      await browser.clickSelector('[data-tst="study-range-settings-close"]')
      const support = new Map<string, number>()
      for (const { a, b } of parseRange(range, cards(board))) {
        const hand = handClass(a, b)
        support.set(hand, (support.get(hand) ?? 0) + 1)
      }
      const painted = new Set(state!.hands)
      expect(painted.size).toBeGreaterThan(0)
      for (const hand of painted) expect(support.has(hand)).toBe(true)
      const titles = await browser.eval<Record<string, string>>(`Object.fromEntries(
        [...document.querySelectorAll('.rw-matrix-13x13 button[data-hand]')].map(cell => [cell.dataset.hand, cell.title]))`)
      for (const [hand, count] of support) {
        if (!painted.has(hand)) expect(titles[hand]).toBe(`已求解 0 / ${count} 组合 · 求解抽样未覆盖`)
      }
    }

    const turnBoard = 'Qs7d2cJh'
    const riverBoard = `${turnBoard}9s`
    const deepQuery = query.replace('Cash6mGeneral_6mNL25R25', 'Cash6mGeneral_6mNL50R50')
    await browser.navigate(`${ctx.baseUrl}/study/strategy?${deepQuery}&depth=200&board=${turnBoard}&flop_actions=B33-C-F-F-F-F&history_spot=6`)
    await checkCoverage(turnBoard, 'SB')
    await act('B33')
    await checkCoverage(turnBoard, 'BB')
    await raise()
    await checkCoverage(turnBoard, 'SB')
    await act('C')
    await browser.clickSelector('[data-tst="btn-pick-river-card"]')
    await browser.clickSelector('[data-tst="board-picker-card-9s"]')
    await browser.clickSelector('[data-tst="board-picker-apply"]')
    await checkCoverage(riverBoard, 'SB')
    await act('B33')
    await checkCoverage(riverBoard, 'BB')
    await act('RAI')
    await checkCoverage(riverBoard, 'SB')
    expect(await browser.eval(`Array.from(document.querySelectorAll('${activeNode} [data-action-code]'), button => button.dataset.actionCode)`)).toEqual(['F', 'C'])
    await act('C')
    expect(await browser.eval(`!!document.querySelector('[data-tst="matrix-closed-status"]')`)).toBe(true)

    const quadsBoard = 'KcKd7sKhKs'
    await browser.navigate(`${ctx.baseUrl}/study/strategy?${query}&depth=30&board=${quadsBoard}&flop_actions=X-X-X-X-X-X&turn_actions=X-X-X-X-X-X&history_spot=12`)
    await checkCoverage(quadsBoard, 'SB', 40_000)
    await act('RAI')
    await checkCoverage(quadsBoard, 'BB', 40_000)
  }, 120_000)

  test('Study shows range thumbnails below historical action nodes', async () => {
    const browser = cdp
    if (!browser) return
    const settingsKey = 'riverbench.study-solver-settings.v1'
    const historyThumbnail = '[data-tst="study-rail-range-thumbnail"]'
    const flopBb = `${historyThumbnail}[data-street="flop"][data-seat="BB"] canvas`
    const flopPixels = `(() => {
      const ctx = document.querySelector('${flopBb}')?.getContext('2d');
      return ctx && [ctx.getImageData(1, 1, 1, 1).data[1], ctx.getImageData(5, 1, 1, 1).data[1]];
    })()`
    const layout = `(() => {
      const rail = document.querySelector('.rw-action-rail');
      return [...rail.querySelectorAll('${historyThumbnail}')].map(tile => {
        const node = tile.previousElementSibling, picture = tile.getBoundingClientRect(), controls = node.getBoundingClientRect();
        return picture.top >= controls.bottom && picture.bottom <= rail.getBoundingClientRect().bottom
          && Math.abs(picture.left + picture.width/2 - controls.left - controls.width/2) < 1;
      });
    })()`

    try {
      await browser.setViewport(1440, 900)
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.eval(`localStorage.setItem('${settingsKey}', JSON.stringify({turn: {cache:'only'}}))`)
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-C&board=Ts7h3sAd&flop_actions=X-B33-C&history_spot=3`)
      await openStudyRangeSettings(browser)
      expect(await browser.eval(`[...document.querySelectorAll('${historyThumbnail}')].map(tile => tile.dataset.street)`))
        .toEqual(['preflop', 'preflop', 'preflop', 'preflop', 'preflop', 'preflop', 'flop', 'flop', 'flop'])
      expect(await browser.eval(`document.querySelectorAll('.rw-action-rail .rw-rail-node[data-active="true"]').length`)).toBe(1)
      expect(await browser.eval(`document.querySelectorAll('.rw-rail-step .rw-rail-node[data-active="true"]').length`)).toBe(0)
      expect(await browser.eval(layout)).toEqual(Array(9).fill(true))

      await setStudyStreetRange(browser, 'flop', 'BB', 'AdAc')
      const deadline = Date.now() + 6_000
      const savedPixels = `(() => { const pixels = ${flopPixels}; return pixels?.[0] > 180 && pixels?.[1] < 160; })()`
      while (Date.now() < deadline && !(await browser.eval(savedPixels))) await sleep(40)
      expect(await browser.eval(savedPixels)).toBe(true)
      await browser.clickSelector('[data-tst="study-range-settings-close"]')

      await browser.setViewport(390, 844)
      expect(await browser.eval(layout)).toEqual(Array(9).fill(true))
      expect(await browser.eval(`(() => {
        const rail = document.querySelector('.rw-action-rail'); return rail.scrollWidth > rail.clientWidth;
      })()`)).toBe(true)
    } finally {
      await browser.eval(`localStorage.removeItem('${settingsKey}')`)
      await browser.setViewport(1440, 900)
    }
  }, 45_000)

  test('Study repaints the historical UTG thumbnail when saving its preflop range', async () => {
    const browser = cdp
    if (!browser) return
    const settingsKey = 'riverbench.study-solver-settings.v1'
    const rail = '[data-tst="study-rail-range-thumbnail"][data-street="preflop"][data-seat="UTG"]'
    const tile = studyRangeTile('preflop', 'UTG')
    const readPixels = (selector: string) => browser.eval<number[]>(`(() => {
      const ctx = document.querySelector(${JSON.stringify(selector + ' canvas')}).getContext('2d');
      return [1, 5].map(x => ctx.getImageData(x, 1, 1, 1).data[1]);
    })()`)
    const { identifier } = await browser.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      const fetchReal = window.fetch.bind(window);
      window.heldRangePlans = 0;
      window.fetch = (input, options) => {
        const url = new URL(typeof input === 'string' ? input : input.url ?? input, location.href);
        if (url.pathname === '/solutions/full-tree-plan/' && options?.method === 'POST') {
          window.heldRangePlans++;
          return new Promise((resolve, reject) => {
            options.signal?.addEventListener('abort', () => reject(options.signal.reason), { once: true });
          });
        }
        return fetchReal(input, options);
      };
    })()` })

    try {
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.eval(`localStorage.setItem('${settingsKey}', JSON.stringify({
        preflop: {algorithm:'full-cfr-plus', cache:'bypass', wasmBudget:{iterations:1}},
      }))`)
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL500R500&depth=100&preflop_actions=C&history_spot=1`)
      await openStudyRangeSettings(browser)
      const original = await readPixels(rail)
      expect(original).toEqual([204, 204])

      await setStudyStreetRange(browser, 'preflop', 'UTG', 'AA', false)
      expect(await readPixels(rail)).toEqual(original)
      await browser.clickSelector(studyRangeTile('preflop', 'HJ'))
      await browser.clickSelector('[data-tst="study-range-confirm-save"]')

      const deadline = Date.now() + 3_000
      while (Date.now() < deadline && (await readPixels(rail))[1]! > 160) await sleep(40)
      const saved = await readPixels(tile)
      expect(saved[0]).toBeGreaterThan(180)
      expect(saved[1]).toBeLessThan(160)
      expect(await readPixels(rail)).toEqual(saved)
      expect(await browser.eval<number>('window.heldRangePlans')).toBeGreaterThan(0)

      await setStudyStreetRange(browser, 'preflop', 'UTG', '')
      const resetDeadline = Date.now() + 3_000
      while (Date.now() < resetDeadline && (await readPixels(rail))[1] !== original[1]) await sleep(40)
      expect(await readPixels(rail)).toEqual(original)
    } finally {
      await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier })
      await browser.eval(`localStorage.removeItem('${settingsKey}')`)
    }
  }, 30_000)

  test('Study shows the current seat range below the action node while solving', async () => {
    const browser = cdp
    if (!browser) return
    const settingsKey = 'riverbench.study-solver-settings.v1'
    const thumbnail = '.rw-rail-node[data-active="true"] + [data-tst="study-rail-range-thumbnail"]'
    const stop = '[data-tst="study-stop-solve"]'
    try {
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.eval(`localStorage.setItem('${settingsKey}', JSON.stringify({
        preflop: { algorithm: 'full-cfr-plus', cache: 'only', wasmBudget: { iterations: 1 } },
      }))`)
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=&board=&history_spot=0`)
      await openStudyRangeSettings(browser)
      await setStudyStreetRange(browser, 'preflop', 'UTG', 'AA')
      expect(await browser.eval(`Boolean(document.querySelector('${thumbnail}'))`)).toBe(false)
      await browser.eval(`(() => {
        const postMessage = Worker.prototype.postMessage;
        window.restoreRailWorker = () => { Worker.prototype.postMessage = postMessage; };
        Worker.prototype.postMessage = function(message, ...args) {
          if (message.kind === 'full-tree') return;
          return postMessage.call(this, message, ...args);
        };
      })()`)
      await configureStudySolver(browser, { 'preflop-cache': 'bypass' })
      const current = `document.querySelector('${thumbnail}[data-seat="UTG"][data-street="preflop"]')`
      const deadline = Date.now() + 8_000
      while (Date.now() < deadline && !await browser.eval(`Boolean(${current}?.querySelector('canvas'))`)) await sleep(40)
      expect(await browser.eval(`(() => {
        const tile = ${current};
        const ctx = tile?.querySelector('canvas')?.getContext('2d');
        if (!ctx) return false;
        const aa = ctx.getImageData(1, 1, 1, 1).data[1];
        const aks = ctx.getImageData(5, 1, 1, 1).data[1];
        return document.querySelector('${stop}') && tile.getAttribute('aria-label').includes('UTG')
          && aa > 180 && aks < 160
          && tile.getBoundingClientRect().top >= tile.previousElementSibling.getBoundingClientRect().bottom;
      })()`)).toBe(true)
      await browser.clickSelector(stop)
      expect(await browser.eval(`Boolean(document.querySelector('${thumbnail}'))`)).toBe(false)
    } finally {
      await browser.eval(`window.restoreRailWorker?.(); localStorage.removeItem('${settingsKey}')`)
    }
  }, 30_000)

  test('Study keeps solve progress beside range export and across the action rail', async () => {
    const browser = cdp
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping Study progress check.')
      return
    }
    await browser.setViewport(1440, 900)
    await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-C&board=Ts7h3s`)
    const statusRow = `document.querySelector('[data-tst="study-solve-header"]')`
    const value = `Number(${statusRow}.querySelector('[role="progressbar"]').getAttribute('aria-valuenow'))`
    const label = `${statusRow}.querySelector('[data-tst="study-solve-progress-value"]').textContent`
    const stop = `${statusRow}.querySelector('[data-tst="study-stop-solve"]')`
    const railProgress = `document.querySelector('[data-tst="study-rail-progress"]')`
    const railSpansWidth = `(() => {
      const progress = ${railProgress}.getBoundingClientRect();
      const rail = document.querySelector('.rw-action-rail').getBoundingClientRect();
      return progress.top === rail.bottom && progress.left === rail.left
        && progress.width === rail.width && progress.height > 0;
    })()`
    const exportReady = `Boolean(document.querySelector('[data-tst="study-export-range"]'))`
    const lookupDeadline = Date.now() + 5_000
    while (Date.now() < lookupDeadline && !await browser.eval(exportReady)) await sleep(40)
    expect(await browser.eval(exportReady)).toBe(true)
    expect(await browser.eval(`(() => {
      const status = ${statusRow};
      const toolbar = status.closest('.rw-spot-bar');
      if (!toolbar) return false;
      const rangeExport = toolbar.querySelector('[data-tst="study-export-range"]').getBoundingClientRect();
      const practice = toolbar.querySelector('[data-tst="shrtbtn_practice_spot"]').getBoundingClientRect();
      const text = status.querySelector('[role="status"]').getBoundingClientRect();
      const progress = status.querySelector('[role="progressbar"]').getBoundingClientRect();
      const right = status.querySelector('[data-tst="study-solve-progress-value"]').getBoundingClientRect().right;
      return rangeExport.right <= text.left && progress.left >= text.right && progress.height > 0
        && right <= practice.left && progress.top < rangeExport.bottom && progress.bottom > rangeExport.top
        && !document.querySelector('[data-tst="study-controls"] [role="status"]');
    })()`)).toBe(true)
    expect(await browser.eval(value)).toBe(100)
    expect(await browser.eval(label)).toBe('100%')
    expect(await browser.eval(`Boolean(${stop})`)).toBe(false)
    expect(await browser.eval(railSpansWidth)).toBe(true)
    const railValue = `Number(${railProgress}.dataset.progress)`
    const railFill = `getComputedStyle(${railProgress}, '::before')`
    const railBackground = `getComputedStyle(${railProgress}).backgroundColor`
    const idleBackground = await browser.eval(railBackground)
    expect(await browser.eval(railValue)).toBe(100)
    expect(await browser.eval(`${railFill}.opacity`)).toBe('0')

    await openStudyRangeSettings(browser)
    const [starting, railStarting] = await browser.eval<[number, number]>(`(() => {
      window.studyRailFadeFinished = false;
      window.studyRailAdvanced = false;
      ${railProgress}.addEventListener('transitionrun', (event) => {
        if (event.propertyName === 'transform' && event.pseudoElement === '::before'
            && ${railProgress}.hasAttribute('data-solving')) window.studyRailAdvanced = true;
      });
      ${railProgress}.addEventListener('transitionend', (event) => {
        if (event.propertyName === 'opacity' && event.pseudoElement === '::before' && ${railValue} === 100) {
          window.studyRailFadeFinished = true;
        }
      });
      document.querySelector('[data-tst="cfr_solve_btn"]').click();
      return [${value}, ${railValue}];
    })()`)
    expect(starting).toBeGreaterThanOrEqual(0)
    expect(starting).toBeLessThan(100)
    expect(railStarting).toBe(starting)
    const deadline = Date.now() + 8_000
    while (Date.now() < deadline && !(await browser.eval(`${value} === 100 && !${stop}`))) await sleep(40)
    expect(await browser.eval(value)).toBe(100)
    expect(await browser.eval(label)).toBe('100%')
    expect(await browser.eval(`Boolean(${stop})`)).toBe(false)
    expect(await browser.eval(railValue)).toBe(100)
    if (await browser.eval(`matchMedia('(prefers-reduced-motion: no-preference)').matches`)) {
      const fadeDeadline = Date.now() + 1_500
      while (Date.now() < fadeDeadline && !await browser.eval('window.studyRailFadeFinished')) await sleep(40)
      expect(await browser.eval('window.studyRailAdvanced')).toBe(true)
      expect(await browser.eval('window.studyRailFadeFinished')).toBe(true)
    }
    expect(await browser.eval(`${railFill}.opacity`)).toBe('0')
    expect(await browser.eval(railBackground)).toBe(idleBackground)

    await browser.setViewport(390, 844)
    await assertNoOverflow(browser, 'Study spot toolbar @390x844')
    expect(await browser.eval(label)).toBe('100%')
    expect(await browser.eval(railSpansWidth)).toBe(true)
    await browser.setViewport(1440, 900)
    await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-C&board=Ts7h3s&flop_actions=X-X`)
    expect(await browser.eval(`Boolean(${statusRow}.querySelector('[role="progressbar"]'))`)).toBe(false)
    expect(await browser.eval(railSpansWidth)).toBe(true)
    expect(await browser.eval(`${railFill}.opacity`)).toBe('0')
    expect(await browser.eval(railBackground)).toBe(idleBackground)
  }, 20_000)

  test('Study shows made hands and draws for a live full-tree flop', async () => {
    const browser = cdp
    if (!browser) return
    try {
      await browser.setViewport(1440, 900)
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c`)
      await configureStudySolver(browser, { 'flop-algorithm': 'full-cfr-plus', 'flop-cache': 'bypass', 'flop-wasm-iterations': '1' })
      const solved = `Boolean(document.querySelector('[data-tst="study-full-tree-evidence"]'))`
      const deadline = Date.now() + 12_000
      while (Date.now() < deadline && !await browser.eval(solved)) await sleep(40)
      expect(await browser.eval(solved)).toBe(true)
      await browser.clickSelector('[data-tst="tab_breakdown"]')
      const breakdown = await browser.eval(`(() => {
        const table = document.querySelector('#study-data-breakdown table');
        const labels = Array.from(table.querySelectorAll('thead th'), cell => cell.textContent.trim());
        const made = Array.from(table.querySelectorAll('tbody tr:has([data-kind="made"])'));
        const draws = table.querySelectorAll('tbody tr:has([data-kind="draw"])');
        return { labels, made: made.length, draws: draws.length,
          madeShare: made.reduce((sum, row) => sum + parseFloat(row.cells[3].textContent), 0) };
      })()`)
      expect(breakdown.labels).toEqual(expect.arrayContaining(['Check', 'Bet 1.8', 'Bet 4.1', 'Bet 6.9']))
      expect(breakdown.made).toBeGreaterThan(0)
      expect(breakdown.draws).toBeGreaterThan(0)
      expect(Math.abs(breakdown.madeShare - 100)).toBeLessThan(0.5)
    } finally {
      await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
    }
  }, 20_000)

  test('Study renders larger raises in a darker shade', async () => {
    const browser = cdp
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping Study raise color check.')
      return
    }
    await browser.navigate(`${ctx.baseUrl}/study/study?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c&flop_actions=B33`)
    const selector = '[data-tst="matrix-action-frequency-RAI"]'
    const raises = `[...document.querySelectorAll('[data-tst^="matrix-action-frequency-R"]')].filter(el => !el.matches('${selector}'))`
    const deadline = Date.now() + 5_000
    while (Date.now() < deadline && await browser.eval(`${raises}.length`) < 2) await sleep(40)
    const shades = await browser.eval<Array<{ size: number; lightness: number; matchesDot: boolean }>>(`(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d');
      const lightness = (color) => {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      };
      return ${raises}.map(el => {
        const size = Number(el.dataset.tst.slice('matrix-action-frequency-R'.length));
        const textShade = lightness(getComputedStyle(el).color);
        const dotShade = lightness(getComputedStyle(el.parentElement.firstElementChild).backgroundColor);
        return { size, lightness: textShade, matchesDot: textShade === dotShade };
      }).sort((a, b) => a.size - b.size);
    })()`)
    expect(shades.length).toBeGreaterThanOrEqual(2)
    expect(shades.every((shade) => shade.matchesDot)).toBe(true)
    expect(shades[0]!.lightness).toBeGreaterThan(shades.at(-1)!.lightness + 20)
  }, 20_000)

  test('Study keeps every hand combo reachable in a bounded scrollable inspector', async () => {
    const browser = cdp
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping Study hand list check.')
      return
    }
    await browser.setViewport(1440, 900)
    const selector = '[data-tst="study-hand-list"]'
    const rowSelector = '[data-tst="study-combo-row"]'
    const countSelector = '[data-tst="study-hand-list-count"]'
    const inspectList = () => browser.eval<{
      count: number
      mounted: number
      height: number
      scrollTop: number
      maxScroll: number
      fillsPanel: boolean
    }>(`(() => {
      const list = document.querySelector('${selector}');
      const section = list.closest('[data-tst="study-section-hands"]');
      return {
        count: Number(list.dataset.comboCount),
        mounted: list.querySelectorAll('${rowSelector}').length,
        height: list.clientHeight,
        scrollTop: list.scrollTop,
        maxScroll: list.scrollHeight - list.clientHeight,
        fillsPanel: Math.abs(list.getBoundingClientRect().bottom - section.getBoundingClientRect().bottom) < 2,
      };
    })()`)
    const waitForList = async (condition: string) => {
      const deadline = Date.now() + 5000
      while (Date.now() < deadline) {
        if (await browser.eval(`(() => {
          const list = document.querySelector('${selector}');
          return Boolean(list && (${condition}));
        })()`)) return
        await sleep(25)
      }
      throw new Error('Study hand list condition timed out: ' + condition)
    }
    const assertRow = async (index: number, total: number, combo: string) => {
      const row = `${selector} ${rowSelector}[data-combo-index="${index}"]`
      await waitForList(`Boolean(list.querySelector('${rowSelector}[data-combo-index="${index}"]'))`)
      expect(await browser.eval(`(() => {
        const row = document.querySelector('${row}');
        const bounds = row.getBoundingClientRect();
        const viewport = row.closest('${selector}').getBoundingClientRect();
        const cards = [...row.querySelectorAll('.rw-card-mini')].map(el =>
          el.firstElementChild.textContent + el.dataset.suit);
        return {
          combo: cards.join(''),
          position: row.getAttribute('aria-posinset'),
          size: row.getAttribute('aria-setsize'),
          visible: bounds.bottom > viewport.top && bounds.top < viewport.bottom,
        };
      })()`)).toEqual({ combo, position: String(index + 1), size: String(total), visible: true })
    }
    const assertBoundedList = async (total: number) => {
      const viewport = await inspectList()
      expect(viewport).toMatchObject({ count: total, fillsPanel: true })
      expect(viewport.mounted).toBeGreaterThan(0)
      expect(viewport.mounted).toBeLessThanOrEqual(Math.ceil(viewport.height / 44) + 10)
      expect(viewport.mounted).toBeLessThan(total / 4)
      expect(viewport.maxScroll).toBeGreaterThan(0)
      return viewport
    }
    const { board, gametype, depth, preflopActions, combos } = ctx.denseStudySpot
    const url = new URL('/study/strategy', ctx.baseUrl)
    url.search = new URLSearchParams({ gametype, depth, board, preflop_actions: preflopActions }).toString()
    const denseList = `Number(list.dataset.comboCount) === ${combos.length}`
    await browser.navigate(url.href)
    await waitForList(denseList)
    expect(combos).toHaveLength(1176)
    expect(await browser.eval(`document.querySelector('${countSelector}').textContent.trim()`)).toBe('显示 1176 个组合')
    expect((await assertBoundedList(combos.length)).scrollTop).toBe(0)
    await assertRow(0, combos.length, combos[0]!.combo)
    await browser.eval(`(() => {
      const list = document.querySelector('${selector}');
      list.scrollTop = (list.scrollHeight - list.clientHeight) / 2;
    })()`)
    const middle = Math.floor(combos.length / 2)
    await assertRow(middle, combos.length, combos[middle]!.combo)
    const middleTop = (await assertBoundedList(combos.length)).scrollTop
    await browser.clickSelector('[data-tst="matrix-display-ranges"]')
    expect((await inspectList()).scrollTop).toBe(middleTop)
    await browser.clickSelector('[data-tst="matrix-display-strategy"]')
    expect((await inspectList()).scrollTop).toBe(middleTop)

    const scrollListToEnd = async () => {
      await browser.eval(`document.querySelector('${selector}').focus()`)
      for (const type of ['keyDown', 'keyUp']) {
        await browser.send('Input.dispatchKeyEvent', { type, key: 'End', code: 'End', windowsVirtualKeyCode: 35 })
      }
      await waitForList('Math.abs(list.scrollHeight - list.clientHeight - list.scrollTop) < 2')
      await assertRow(combos.length - 1, combos.length, combos.at(-1)!.combo)
      const viewport = await assertBoundedList(combos.length)
      expect(Math.abs(viewport.scrollTop - viewport.maxScroll)).toBeLessThan(2)
    }
    await scrollListToEnd()
    await browser.setViewport(390, 844)
    await assertNoOverflow(browser, 'Study virtual hand list @390x844')
    await scrollListToEnd()
    await browser.setViewport(1440, 900)

    await browser.clickSelector('[data-tst="board_picker_opener"]')
    await browser.clickSelector('[data-tst="board-picker-slot-0"]')
    await browser.clickSelector('[data-tst="board-picker-card-Ts"]')
    await browser.clickSelector('[data-tst="board-picker-apply"]')
    const originalCount = DEFAULT_OFFLINE_SPOT.combos.length
    await waitForList(`Number(list.dataset.comboCount) === ${originalCount} && list.scrollTop === 0`)
    await assertRow(0, originalCount, DEFAULT_OFFLINE_SPOT.combos[0]!.combo)

    const hand = '.rw-matrix-cell[data-hand="AKo"]'
    const scope = '[data-tst="study-section-hands"] [data-tst="study-hand-list-scope"]'
    const allCategories = '[data-tst="study-all-made-categories"]'
    const selectedCombos = DEFAULT_OFFLINE_SPOT.combos.filter((combo) => combo.hand === 'AKo')
    const pickTrips = () => browser.eval(`[...document.querySelector('${allCategories}').parentElement.querySelectorAll('button')]
      .find(button => button.textContent.trim() === '三条').click()`)
    const listContent = () => browser.eval<string>(`document.querySelector('${selector}').textContent`)
    await browser.clickSelector(hand)
    expect(await browser.eval(`document.querySelector('${scope}').textContent.trim()`)).toBe('查看范围组合')
    await assertRow(0, selectedCombos.length, selectedCombos[0]!.combo)
    await pickTrips()
    await waitForList('Number(list.dataset.comboCount) === 0')
    expect(await listContent()).toContain('没有符合筛选条件的组合')
    expect(await browser.eval(`document.querySelector('${hand}').getAttribute('aria-pressed')`)).toBe('true')

    await browser.clickSelector(scope)
    expect(await browser.eval(`document.querySelector('${scope}').textContent.trim()`)).toBe('仅看 AKo')
    expect((await inspectList()).count).toBe(DEFAULT_OFFLINE_SPOT.combos.filter((combo) => combo.handCategory === '三条').length)
    await browser.clickSelector(allCategories)
    expect((await inspectList()).count).toBe(originalCount)
    await browser.clickSelector(scope)
    await assertRow(0, selectedCombos.length, selectedCombos[0]!.combo)

    try {
      await browser.eval(`document.cookie = 'rw_locale=en; Path=/'`)
      await browser.navigate(url.href)
      await waitForList(denseList)
      expect(await browser.eval(`document.querySelector('${countSelector}').textContent.trim()`)).toBe('Showing 1176 combinations')
      expect(await browser.eval(`document.querySelector('${selector}').getAttribute('aria-label')`)).toBe('Hand combinations')
      await scrollListToEnd()
    } finally {
      await browser.eval(`document.cookie = 'rw_locale=zh; Path=/'`)
    }
  }, 30_000)

  test('Study orders matrix cards and keeps display controls open', async () => {
    const browser = cdp
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping Study matrix display check.')
      return
    }
    const display = '[data-tst="study-matrix-display"]'
    const filters = '[data-tst="study-section-filters"]'
    const nodelock = '[data-tst="study-inline-nodelock"]'
    const custom = '[data-tst="study-range-settings-dialog"]'
    const placement = `(() => {
      const matrix = document.querySelector('.rw-study-matrix-body .rw-matrix-13x13').getBoundingClientRect();
      const display = document.querySelector('${display}').getBoundingClientRect();
      const filters = document.querySelector('${filters}').getBoundingClientRect();
      if (display.bottom > filters.top || Math.abs(display.left - filters.left) > 1) return 'separate';
      if (display.left >= matrix.right && Math.abs(display.top - matrix.top) <= 1) return 'right';
      if (display.top >= matrix.bottom) return 'below';
      return 'overlap';
    })()`
    const labelCount = `document.querySelectorAll('.rw-study-matrix-body [data-hand] > :is(span, small)').length`
    await browser.setViewport(390, 844)
    await browser.navigate(`${ctx.baseUrl}/study/strategy`)
    const solver = '[data-tst="study-solver-settings-dialog"]'
    expect(await browser.eval(`document.querySelector('${custom}, ${solver}')`)).toBeNull()
    expect(await browser.eval(`document.querySelector('[data-tst="study-matrix-compact"]')`)).toBeNull()
    expect(await browser.eval(labelCount)).toBe(0)
    expect(await browser.eval(placement)).toBe('below')
    await browser.setViewport(1440, 900)
    await sleep(80)
    expect(await browser.eval(labelCount)).toBe(338)
    expect(await browser.eval(placement)).toBe('right')
    expect(await browser.eval(`document.querySelector('${display}').getAttribute('aria-label')`)).toBe('显示内容')
    expect(await browser.eval(`[...document.querySelectorAll('${display} button')].map(button => button.textContent.trim())`)).toEqual(['策略', '范围', 'EV', 'EQ', 'EQR'])
    const search = 'input[aria-label="搜索矩阵手牌"]'
    const searchPlacement = `(() => {
      const card = document.querySelector('${filters}');
      const summary = card.querySelector(':scope > summary');
      const input = card.querySelector('${search}');
      if (!input || summary?.textContent.trim() !== '手牌筛选') return false;
      const bounds = input.getBoundingClientRect();
      return bounds.top >= summary.getBoundingClientRect().bottom
        && bounds.bottom <= input.nextElementSibling.getBoundingClientRect().top;
    })()`
    expect(await browser.eval(searchPlacement)).toBe(true)
    const cardOrder = `(() => {
      const controls = document.querySelector('.rw-study-matrix-controls');
      return [...controls.children].map(card => card.dataset.tst);
    })()`
    const expectedOrder = ['study-matrix-display', 'study-section-filters', 'study-inline-nodelock']
    expect(await browser.eval(cardOrder)).toEqual(expectedOrder)
    expect(await browser.eval(`document.querySelector('${display} > summary')`)).toBeNull()
    const expanded = `[document.querySelector('${filters}').open, document.querySelector('${nodelock}').open]`
    expect(await browser.eval(expanded)).toEqual([true, true])
    const filterHeight = `document.querySelector('${filters}').getBoundingClientRect().height`
    const expandedFilterHeight = await browser.eval<number>(filterHeight)
    await browser.clickSelector(`${filters} > summary`)
    expect(await browser.eval(expanded)).toEqual([false, true])
    expect(await browser.eval<number>(filterHeight)).toBeLessThan(expandedFilterHeight)
    await browser.clickSelector(`${display} [data-tst="matrix-display-ranges"]`)
    expect(await browser.eval(expanded)).toEqual([false, true])
    await browser.clickSelector(`${display} [data-tst="matrix-display-strategy"]`)
    await browser.clickSelector(`${nodelock} > summary`)
    expect(await browser.eval(expanded)).toEqual([false, false])
    await browser.clickSelector(`${filters} > summary`)
    expect(await browser.eval(expanded)).toEqual([true, false])
    await browser.clickSelector(`${nodelock} > summary`)
    expect(await browser.eval(expanded)).toEqual([true, true])
    const customOpen = `Boolean(document.querySelector('dialog${custom}[open]'))`
    expect(await browser.eval(customOpen)).toBe(false)
    await openStudyRangeSettings(browser)
    expect(await browser.eval(customOpen)).toBe(true)
    expect(await browser.eval(`document.querySelector('${solver}')`)).toBeNull()
    expect(await browser.eval(`(() => {
      const dialog = document.querySelector('${custom}');
      return [getComputedStyle(dialog).transitionProperty, getComputedStyle(dialog, '::backdrop').backdropFilter];
    })()`)).toEqual(['none', 'none'])
    expect(await browser.eval(`document.activeElement.dataset.tst`)).toBe('study-street-range-input')
    await browser.clickSelector('[data-tst="study-range-settings-close"]')
    expect(await browser.eval(customOpen)).toBe(false)
    expect(await browser.eval(`document.activeElement.dataset.tst`)).toBe('study-range-settings-open')
    expect(await browser.eval(`document.querySelector('[aria-label="Study Views"]')`)).toBeNull()

    const setSearch = (query: string) => browser.eval(`(() => {
      const input = document.querySelector('${search}');
      input.value = ${JSON.stringify(query)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    const opacity = `document.querySelector('.rw-matrix-cell[data-hand="33"]').style.opacity`
    const initialOpacity = await browser.eval(opacity)
    await setSearch('AK')
    expect(await browser.eval(opacity)).toBe('0.22')
    await setSearch('')
    expect(await browser.eval(opacity)).toBe(initialOpacity)

    const cell = DEFAULT_OFFLINE_SPOT.matrix['33']!
    const value = `document.querySelector('.rw-matrix-cell[data-hand="33"] small').textContent`
    const activeLabels = `[...document.querySelectorAll('${display} button[aria-pressed="true"]')].map(button => button.textContent)`
    const strategy_view = `new URLSearchParams(location.search).get('strategy_view')`
    expect(await browser.eval(activeLabels)).toEqual(['策略'])
    expect(await browser.eval(value)).toBe(`+${cell.ev.toFixed(1)}`)
    const displays = [
      ['ranges', '范围', `${(cell.reach * 100).toFixed(0)}%`],
      ['ev', 'EV', cell.ev.toFixed(2)],
      ['eq', 'EQ', `${(cell.eq * 100).toFixed(0)}%`],
      ['eqr', 'EQR', `${(cell.eqr * 100).toFixed(0)}%`],
    ]
    for (const [id, label, expected] of displays) {
      await browser.clickSelector(`${display} [data-tst="matrix-display-${id}"]`)
      expect(await browser.eval(activeLabels)).toEqual([label])
      expect(await browser.eval(value)).toBe(expected)
      expect(await browser.eval(strategy_view)).toBe(id === 'ranges' ? 'ranges' : 'strategy')
    }
    await browser.clickSelector(`${display} [data-tst="matrix-display-strategy"]`)
    expect(await browser.eval(value)).toBe(`+${cell.ev.toFixed(1)}`)
    const handCell = '.rw-matrix-cell[data-hand="33"]'
    const background = `document.querySelector('${handCell}').style.background`
    const originalBackground = await browser.eval(background)
    expect(await browser.eval(labelCount)).toBe(338)
    const gridSelector = '.rw-study-matrix-body .rw-matrix-13x13'
    await browser.eval(`document.querySelector('${gridSelector}').style.width = '310px'`)
    await sleep(80)
    expect(await browser.eval(labelCount)).toBe(0)
    expect(await browser.eval(background)).toBe(originalBackground)
    expect(await browser.eval(`document.querySelector('${handCell}').getAttribute('aria-label')`)).toContain('33')
    await browser.clickSelector(handCell)
    expect(await browser.eval(`document.querySelector('${handCell}').getAttribute('aria-pressed')`)).toBe('true')
    await browser.clickSelector(handCell)
    await browser.eval(`document.querySelector('${gridSelector}').style.width = ''`)
    await sleep(80)
    expect(await browser.eval(labelCount)).toBe(338)
    await browser.setViewport(390, 844)
    expect(await browser.eval(labelCount)).toBe(0)
    expect(await browser.eval(placement)).toBe('below')
    expect(await browser.eval(searchPlacement)).toBe(true)
    expect(await browser.eval(cardOrder)).toEqual(expectedOrder)
    await assertNoOverflow(browser, 'Study display controls @390x844')
    await browser.setViewport(1440, 900)
    expect(await browser.eval(labelCount)).toBe(338)
    await browser.navigate(`${ctx.baseUrl}/study/ranges`)
    const rangesDeadline = Date.now() + 2_000
    while (Date.now() < rangesDeadline && await browser.eval(labelCount) !== 338) await sleep(40)
    expect(await browser.eval(activeLabels)).toEqual(['范围'])
    expect(await browser.eval(value)).toBe(`${(cell.reach * 100).toFixed(0)}%`)
    try {
      await configureStudySolver(browser, { 'flop-algorithm': 'full-cfr-plus', 'flop-cache': 'only' })
      expect(await browser.eval(cardOrder)).toEqual(expectedOrder)
      await openStudyRangeSettings(browser)
      expect(await browser.eval(`document.querySelector('${custom} [data-tst="cfr_solve_btn"]').disabled`)).toBe(true)
      expect(await browser.eval(`document.getElementById('study-range-settings-reason').textContent`)).toContain('缓存')
      expect(await browser.eval(`Boolean(document.querySelector('${studyRangeInput}:enabled'))`)).toBe(true)
      await configureStudySolver(browser, { 'flop-algorithm': 'full-vanilla', 'flop-cache': 'prefer' })
      expect(await browser.eval(customOpen)).toBe(false)
    } finally {
      await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
    }
    await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=C-C-R2.5&history_spot=3`)
    expect(await browser.eval(cardOrder)).toEqual(expectedOrder)
    await openStudyRangeSettings(browser)
    await browser.clickSelector(studyRangeTile('preflop', 'BTN'))
    expect(await browser.eval(`Boolean(document.querySelector('${studyRangeInput}[data-seat="BTN"]:enabled'))`)).toBe(true)
    await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F`)
    await openStudyRangeSettings(browser)
    await browser.clickSelector(studyRangeTile('preflop', 'BB'))
    expect(await browser.eval(`document.querySelector('[data-tst="study-range-preview-source"]').textContent`)).toContain('默认范围')
    const premiumClasses = ['AA', 'AKs', 'AKo', 'KK', 'QQ']
    const premiumWeights = () => browser.eval<number[]>(`${JSON.stringify(premiumClasses)}.map(hand =>
      Number(document.querySelector('[data-preview-hand="' + hand + '"]').dataset.rangeWeight))`)
    expect(await premiumWeights()).toEqual([1, 1, 1, 1, 1])
    expect(await browser.eval<number>(`Number(document.querySelector('[data-preview-hand="72o"]').dataset.rangeWeight)`)).toBe(0)
    expect(await browser.eval(`[...document.querySelectorAll('[data-tst="study-range-street"]')]
      .map(row => [row.dataset.street, row.querySelectorAll('button canvas').length])`))
      .toEqual([['preflop', 6]])
    const rangeTabs = '[data-tst="study-range-overview"] [role="tab"]'
    expect(await browser.eval(`[...document.querySelectorAll('${rangeTabs}')].map(tab => tab.textContent.trim())`))
      .toEqual(['翻前', '翻牌', '转牌', '河牌'])
    await setStudyStreetRange(browser, 'preflop', 'BTN', 'AA')
    await setStudyStreetRange(browser, 'flop', 'BTN', 'AKs:0.5', false)
    expect(await browser.eval(`document.activeElement.matches('${studyRangeInput}')`)).toBe(true)
    await browser.clickSelector('[data-tst="study-range-save"]')
    expect(await browser.eval(`document.querySelectorAll('[data-tst="study-range-tile"][aria-current="true"]').length`)).toBe(0)
    expect(await browser.eval(`document.querySelector('[data-tst="study-range-tile"][aria-pressed="true"]').dataset.street`)).toBe('flop')
    await selectStudyRangeStreet(browser, 'preflop')
    expect(await browser.eval(`document.querySelector('[data-tst="study-range-tile"][aria-current="true"]').dataset.seat`)).toBe('BB')
    expect(await browser.eval(`document.querySelector('${studyRangeInput}').value`)).toBe('AA')
    await browser.eval(`document.querySelector('#study-range-tab-preflop').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`)
    expect(await browser.eval(`document.activeElement.id`)).toBe('study-range-tab-flop')
    expect(await browser.eval(`document.querySelector('${studyRangeInput}').value`)).toBe('AKs:0.5')
    await browser.setViewport(390, 844)
    expect(await browser.eval(`new Set([...document.querySelectorAll('[data-tst="study-range-tile"]')]
      .map(tile => tile.getBoundingClientRect().top)).size`)).toBe(1)
    expect(await browser.eval(`document.querySelector('${custom}').scrollWidth === document.querySelector('${custom}').clientWidth`)).toBe(true)
    await browser.setViewport(1440, 900)

    const solverKey = 'riverbench.study-solver-settings.v1'
    await browser.eval(`localStorage.setItem('${solverKey}', JSON.stringify({flop: {cache: 'only'}}))`)
    try {
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-C&board=Ts7h3s`)
      await openStudyRangeSettings(browser)
      await browser.clickSelector(studyRangeTile('flop', 'BB'))
      expect(await browser.eval(`document.querySelector('[data-tst="study-range-preview-source"]').textContent`)).toContain('默认范围')
      for (const weight of await premiumWeights()) expect(weight).toBeCloseTo(0.05)
    } finally {
      await browser.eval(`localStorage.removeItem('${solverKey}')`)
    }
  }, 45_000)

  test('Study keeps unavailable hand filters visible and disabled across streets', async () => {
    const browser = cdp
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping Study hand filter check.')
      return
    }
    await browser.navigate(`${ctx.baseUrl}/study/study`)
    const readFilters = () => browser.eval<Record<string, { disabled: boolean; pressed: boolean; opacity: number }>>(`(() => {
      const buttons = document.querySelectorAll('[data-tst="study-section-filters"] .rw-filter-pill');
      return Object.fromEntries([...buttons].map((button) => {
        const group = button.parentElement.previousElementSibling.textContent.trim();
        return [group + '/' + button.textContent.trim(), {
          disabled: button.matches(':disabled'),
          pressed: button.getAttribute('aria-pressed') === 'true',
          opacity: Number(getComputedStyle(button).opacity),
        }];
      }));
    })()`)
    const made = '成牌类别筛选/'
    const draw = '听牌类别筛选/'
    const suit = '花色阻断筛选/'
    const flop = await readFilters()
    expect(flop[made + '起手牌'].disabled).toBe(true)
    expect(flop[made + '起手牌'].opacity).toBeLessThanOrEqual(0.3)
    expect(flop[made + '三条'].disabled).toBe(false)
    expect(flop[made + '三条'].opacity).toBe(1)
    expect(flop[draw + '同花'].disabled).toBe(false)
    const clickFilter = (label: string) => browser.eval(`[...document.querySelectorAll('[data-tst="study-section-filters"] button')].find((button) => button.textContent.trim() === ${JSON.stringify(label)}).click()`)
    await clickFilter('起手牌')
    expect((await readFilters())[made + '起手牌'].pressed).toBe(false)
    await clickFilter('三条')
    expect((await readFilters())[made + '三条'].pressed).toBe(true)

    await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100&board=&preflop_actions=R2.5-F-F-F-F&history_spot=5`)
    const deadline = Date.now() + 5_000
    let preflop = await readFilters()
    while ((!preflop[made + '起手牌'] || preflop[made + '起手牌'].disabled) && Date.now() < deadline) {
      await sleep(40)
      preflop = await readFilters()
    }
    expect(Object.keys(preflop)).toEqual(Object.keys(flop))
    expect(preflop[made + '起手牌'].disabled).toBe(false)
    expect(preflop[made + '三条']).toMatchObject({ disabled: true, pressed: false })
    expect(preflop[draw + '同花'].disabled).toBe(true)
    expect(preflop[suit + '♠ 黑桃'].disabled).toBe(false)
  }, 20_000)

  test('Study edits and applies nodelock frequencies beside the Hold’em matrix', async () => {
    const browser = cdp
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping Study inline lock check.')
      return
    }
    await browser.setViewport(1440, 900)
    await browser.navigate(`${ctx.baseUrl}/study/study`)
    const panel = '[data-tst="study-inline-nodelock"]'
    const sliders = `${panel} input[type="range"]`
    const rangeValues = () => browser.eval<string[]>(`[...document.querySelectorAll('${sliders}')].map(input => input.value)`)
    expect(await browser.eval(`Boolean(document.querySelector('.rw-study-matrix-controls ${panel}'))`)).toBe(true)
    expect(await rangeValues()).toEqual([])
    await browser.clickSelector('.rw-matrix-cell[data-hand="33"]')
    const initialValues = await rangeValues()
    expect(initialValues).toHaveLength(DEFAULT_OFFLINE_SPOT.actions.length)
    expect(await browser.eval(`Boolean(document.querySelector('dialog[open]'))`)).toBe(false)
    const edit = () => browser.eval(`(() => {
      for (const input of document.querySelectorAll('${sliders}')) {
        input.value = input.dataset.tst.endsWith('-B75') ? '100' : '0';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    })()`)
    await edit()
    expect(await rangeValues()).toEqual(['0', '0', '100'])
    await browser.clickSelector(`${panel} > summary`)
    expect(await browser.eval(`document.querySelector('${panel}').open`)).toBe(false)
    await browser.clickSelector(`${panel} > summary`)
    expect(await rangeValues()).toEqual(['0', '0', '100'])
    await browser.clickSelector('.rw-matrix-cell[data-hand="AKs"]')
    await browser.clickSelector('.rw-matrix-cell[data-hand="33"]')
    expect(await rangeValues()).toEqual(initialValues)
    await edit()
    await browser.clickSelector(`${panel} [data-tst="study-apply-nodelock"]`)
    const frequency = `document.querySelector('[data-tst="matrix-action-frequency-B75"]')?.textContent`
    const deadline = Date.now() + 8_000
    while (Date.now() < deadline && await browser.eval(frequency) !== '100.0%') await sleep(40)
    expect(await browser.eval(frequency)).toBe('100.0%')
    expect(await browser.eval(`(() => {
      const cell = document.querySelector('.rw-matrix-cell[data-hand="33"]');
      return cell.getAttribute('aria-label') ?? cell.textContent;
    })()`)).toContain('🔒')
    await browser.clickSelector(`${panel} [data-tst="study-remove-nodelock"]`)
    await browser.waitForIdle()
    expect(await rangeValues()).toEqual(initialValues)
  }, 20_000)

  test('Study copies raw WASM calls and results for the current spot', async () => {
    const browser = cdp
    if (!browser) return
    const settingsKey = 'riverbench.study-solver-settings.v1'
    const copyButton = '[data-tst="study-copy-spot"]'
    const copyStatus = `document.querySelector('[data-tst="study-copy-spot-status"]')?.textContent ?? ''`
    const ready = `Boolean(document.querySelector('${copyButton}:enabled'))`
    const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
    const waitFor = async (condition: string) => {
      const deadline = Date.now() + 30_000
      while (Date.now() < deadline) {
        if (await browser.eval<boolean>(condition)) return
        await sleep(50)
      }
      throw new Error(`Study never reached ${condition}: ${await browser.eval(status)}`)
    }
    const copySpot = async () => {
      await waitFor(ready)
      await browser.eval('window.studyClipboard.text = null')
      await browser.clickSelector(copyButton)
      await waitFor(`window.studyClipboard.text !== null && (${copyStatus}).includes('已复制到剪贴板')`)
      return JSON.parse(await browser.eval<string>('window.studyClipboard.text')) as {
        schemaVersion: number
        spot: { board: string; flopActions: string; actorPos: string }
        solver: { status: string; runs: StudyWasmRun[] }
      }
    }
    try {
      await browser.navigate(`${ctx.baseUrl}/practice/play`, 20_000)
      await browser.eval(`localStorage.setItem('${settingsKey}', JSON.stringify({
        flop: { algorithm: 'fast', cache: 'only', wasmBudget: { iterations: 1 } },
      }))`)
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c&flop_actions=X&history_spot=1`, 20_000)
      await browser.eval(`(() => {
        const listener = new AbortController();
        const clipboard = window.studyClipboard = { text: null, denied: true, downloads: 0, restore() {
          listener.abort();
          delete navigator.clipboard;
          delete window.studyClipboard;
        } };
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { async writeText(text) {
            if (clipboard.denied) throw new DOMException('Clipboard access denied', 'NotAllowedError');
            clipboard.text = text;
          } },
        });
        document.addEventListener('click', (event) => {
          if (!(event.target instanceof HTMLAnchorElement) || !event.target.hasAttribute('download')) return;
          clipboard.downloads++;
          event.preventDefault();
        }, { capture: true, signal: listener.signal });
      })()`)
      await waitFor(ready)
      await browser.clickSelector(copyButton)
      await waitFor(`(${copyStatus}).includes('复制失败')`)
      expect(await browser.eval(ready)).toBe(true)
      await browser.eval('window.studyClipboard.denied = false')
      expect(await copySpot()).toMatchObject({
        schemaVersion: 1, spot: { board: 'AsKd7c', flopActions: 'X', actorPos: 'BTN' },
        solver: { status: 'no-wasm-run', runs: [] },
      })

      await configureStudySolver(browser, { 'flop-cache': 'bypass' })
      await waitFor(`(${status}).includes('单街 CFR+') && ${ready}`)
      const compact = await copySpot()
      expect(compact.solver.status).toBe('completed')
      expect(compact.solver.runs.map((run) => run.phase)).toEqual(['solve'])
      expect(Object.keys(compact.solver.runs[0]!.seatRanges!).sort()).toEqual(['BB', 'BTN'])
      const compactWasm = compact.solver.runs.at(-1)!.wasm
      const create = compactWasm.calls.find((call) => call.function === 'gto_compact_create')
      expect(create?.arguments[1]).toBe(Buffer.byteLength(compactWasm.input.model))
      expect(create?.arguments[2]).toBe(compactWasm.input.flags)
      expect(compactWasm.calls.some((call) => call.function === 'gto_compact_finalize' && call.result === 0)).toBe(true)
      expect(JSON.parse(compactWasm.outputJson!).engine).toBe('cpp17')

      await configureStudySolver(browser, { 'flop-algorithm': 'full-cfr-plus' })
      await waitFor(`Boolean(document.querySelector('[data-tst="study-full-tree-evidence"]')) && ${ready}`)
      const fullTree = await copySpot()
      expect(fullTree.solver.status).toBe('completed')
      expect(fullTree.solver.runs.map((run) => run.phase)).toEqual(['solve'])
      expect(fullTree.solver.runs[0]!.seatRanges).toEqual(compact.solver.runs[0]!.seatRanges)
      const fullTreeWasm = fullTree.solver.runs[0]!.wasm
      const call = fullTreeWasm.calls.find((event) => event.function === 'gto_solve_full_tree')
      expect(call?.result).toBe(0)
      expect(call?.arguments[1]).toBe(Buffer.byteLength(fullTreeWasm.input.model))
      expect(call?.arguments[3]).toBe(Buffer.byteLength(fullTreeWasm.input.trace!))
      expect(JSON.parse(fullTreeWasm.outputJson!).rows.length).toBeGreaterThan(0)

      await configureStudySolver(browser, { 'flop-cache': 'only' })
      expect((await copySpot()).solver).toMatchObject({ status: 'no-wasm-run', runs: [] })
      expect(await browser.eval('window.studyClipboard.downloads')).toBe(0)
    } finally {
      await browser.eval(`localStorage.removeItem('${settingsKey}')`)
      await browser.eval('window.studyClipboard?.restore()')
    }
  }, 100_000)

  test('Study flop BB uses the range editor as the source for WASM input and matrix hands', async () => {
    const browser = cdp
    if (!browser) return
    const settingsKey = 'riverbench.study-solver-settings.v1'
    const board = '7s4c5h'
    const copyButton = '[data-tst="study-copy-spot"]'
    const closeRanges = '[data-tst="study-range-settings-close"]'
    const readRange = () => browser.eval<string>(`document.querySelector('${studyRangeInput}').value`)
    const paintedHands = () => browser.eval<string[]>(
      `[...document.querySelectorAll('button.rw-matrix-cell')].filter(cell => cell.style.opacity === '1').map(cell => cell.dataset.hand).sort()`,
    )
    const readSolve = async () => {
      const deadline = Date.now() + 25_000
      while (Date.now() < deadline) {
        if (await browser.eval(`Boolean(document.querySelector('${copyButton}:enabled')) && document.querySelector('[data-tst="study-solve-status"]')?.textContent.includes('RiverBench GTO (WASM)')`)) {
          await browser.eval('window.studyRangeExport = null')
          await browser.clickSelector(copyButton)
          const text = await browser.eval<string>('window.studyRangeExport')
          if (text) {
            const run = (JSON.parse(text).solver.runs as StudyWasmRun[]).at(-1)
            if (run?.wasm.outputJson) return run
          }
        }
        await sleep(50)
      }
      throw new Error('Study did not complete the BB flop solve')
    }
    const inputClassNames = (run: StudyWasmRun) => {
      const lines = run.wasm.input.model.split('\n')
      const seats = lines.flatMap((line, index) => line.startsWith('seat ') ? [index] : [])
      const bb = seats[5]!
      const count = Number(lines[bb]!.split(' ').at(-1))
      return { count, hands: [...new Set(lines.slice(bb + 1, bb + 1 + count).map((line) => {
        const [, , a, b] = line.split(' ')
        const [first, second] = cards(a! + b!)
        return handClass(first!, second!)
      }))].sort() }
    }
    try {
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.eval(`localStorage.setItem('${settingsKey}', JSON.stringify({ flop: { algorithm: 'full-vanilla', cache: 'bypass', wasmBudget: { iterations: 16 } } }))`)
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-C&board=${board}&history_spot=0`)
      await browser.eval(`Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { async writeText(text) { window.studyRangeExport = text } } })`)
      await openStudyRangeSettings(browser)
      const bb = await readRange()
      await browser.clickSelector(studyRangeTile('flop', 'BTN'))
      const btn = await readRange()
      await setStudyStreetRange(browser, 'preflop', 'BB', '72o')
      await browser.clickSelector(closeRanges)
      const initial = await readSolve()
      expect(initial.seatRanges).toEqual({ BB: bb, BTN: btn })
      expect(bb.includes('*')).toBe(false)
      expect(inputClassNames(initial)).toMatchObject({ count: 273 })
      expect(await paintedHands()).toEqual(inputClassNames(initial).hands)
      expect(await paintedHands()).not.toContain('72o')
      expect(await browser.eval(`document.querySelector('button.rw-matrix-cell[data-hand="72o"]').title`)).toBe('不在当前输入范围内')

      await openStudyRangeSettings(browser)
      const strict = 'AhAc:0.5,AdAc,7s7h,72o:0'
      await setStudyStreetRange(browser, 'flop', 'BB', strict)
      await browser.clickSelector(closeRanges)
      const edited = await readSolve()
      expect(edited.seatRanges).toEqual({ BB: strict, BTN: btn })
      expect(inputClassNames(edited)).toEqual({ count: 2, hands: ['AA'] })
      const output = JSON.parse(edited.wasm.outputJson!) as { rows: { information_set: string }[] }
      expect(output.rows.map(({ information_set }) => information_set.split('|')[0]!.split(',').filter(Boolean)
        .map((card) => cardText(nativeCardToJs(Number(card)))).sort().join('')).sort()).toEqual(['AcAd', 'AcAh'])
      expect(await paintedHands()).toEqual(['AA'])
    } finally {
      await browser.eval(`localStorage.removeItem('${settingsKey}'); delete navigator.clipboard`)
    }
  }, 75_000)

  test('Study uses prefilled and edited seat ranges in the browser solver', async () => {
    const browser = cdp
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping Study range mode check.')
      return
    }
    await browser.setViewport(1440, 900)
    const spotUrl = `${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-R7-C&board=AsKd7c`
    await browser.navigate(`${spotUrl}&flop_actions=B20&history_spot=1`)
    await configureStudySolver(browser, { 'flop-algorithm': 'fast' })
    await openStudyRangeSettings(browser)
    const settings = '[data-tst="study-range-settings-dialog"]'
    const sizing = `${settings} input`
    const fieldValue = () => browser.eval<string>(`document.querySelector('${studyRangeInput}').value`)
    const currentNode = () => browser.eval(`(() => {
      const params = new URLSearchParams(location.search);
      return {
        board: params.get('board'),
        preflop: params.get('preflop_actions'),
        flop: params.get('flop_actions'),
        history: params.get('history_spot'),
        seat: document.querySelector('[data-tst="study-poker-table"]').dataset.activeSeat,
        pot: document.querySelector('[data-tst="table-pot"]').dataset.amountBb,
      };
    })()`)
    const initialNode = await currentNode()
    expect(initialNode).toEqual({ board: 'AsKd7c', preflop: 'F-F-F-R2.5-F-R7-C', flop: 'B20', history: '1', seat: 'BTN', pot: '17.4' })
    expect(await browser.eval(`[...document.querySelectorAll('${settings} input:not(${studyRangeInput})')].map(el => el.labels[0].firstElementChild.textContent)`))
      .toEqual(['下注尺度（底池百分比）'])
    expect(await browser.eval(`document.querySelector('${settings} [role="switch"]')`)).toBeNull()
    const defaultIpRange = await fieldValue()
    await browser.clickSelector(studyRangeTile('flop', 'BB'))
    const defaultOopRange = await fieldValue()
    expect(parseRange(defaultOopRange).map(({ a, b }) => handClass(a, b))).toContain('AKs')
    expect(defaultIpRange).toContain('AKs')
    await browser.eval(`(() => {
      const input = document.querySelector('${sizing}');
      input.value = '50';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)

    await browser.eval(`(() => {
      const postMessage = Worker.prototype.postMessage;
      window.studyTestRangeRequests = [];
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.kind === 'solve') {
          window.studyTestRangeRequests.push(message.payload);
        }
        return postMessage.call(this, message, ...args);
      };
    })()`)
    await setStudyStreetRange(browser, 'flop', 'BTN', 'AA:0.5,KK')
    const savedIpRequest = `window.studyTestRangeRequests.find(request =>
      request.board === 'AsKd7c' && request.actorPos === 'BTN' && request.ipRange === 'AA:0.5,KK')`
    const savedDeadline = Date.now() + 10_000
    while (Date.now() < savedDeadline && !(await browser.eval(savedIpRequest))) await sleep(40)
    expect(await browser.eval(savedIpRequest)).toMatchObject({ actor: 'IP', ipRange: 'AA:0.5,KK' })
    expect(await browser.eval('location.pathname')).toBe('/study/strategy')
    await setStudyStreetRange(browser, 'flop', 'BTN', '')

    const solve = async (expectedOopRange: string, expectedIpRange: string) => {
      const before = await browser.eval<number>('window.studyTestRangeRequests.length')
      await openStudyRangeSettings(browser)
      await browser.clickSelector('[data-tst="cfr_solve_btn"]')
      const deadline = Date.now() + 10_000
      while (Date.now() < deadline) {
        const request = await browser.eval<BrowserSolveRequest | undefined>(
          `window.studyTestRangeRequests.slice(${before}).find(request =>
            request.board === 'AsKd7c' && request.actorPos === 'BTN'
            && request.oopRange === ${JSON.stringify(expectedOopRange)} && request.ipRange === ${JSON.stringify(expectedIpRange)})`,
        )
        if (request) return request
        await sleep(50)
      }
      throw new Error('Study did not send the expected ranges to the worker')
    }
    const nodeRequest = {
      board: 'AsKd7c', actor: 'IP', actorPos: 'BTN', villainPos: 'BB',
      pot: 14.5, facingBetBb: 2.9, displayPotBb: 17.4, stack: 93, displayStackBb: 93,
      betSizes: [50], canRaise: true, numOpponents: 1,
    }
    expect(await solve(defaultOopRange, defaultIpRange)).toMatchObject(nodeRequest)
    await openStudyRangeSettings(browser)
    await setStudyStreetRange(browser, 'flop', 'BB', 'AA')
    await setStudyStreetRange(browser, 'flop', 'BTN', 'KK')
    await setStudyStreetRange(browser, 'turn', 'BTN', 'JJ')
    expect(await solve('AA', 'KK')).toMatchObject(nodeRequest)
    expect(await currentNode()).toEqual(initialNode)

    await openStudyRangeSettings(browser)
    expect(await fieldValue()).toBe('KK')
    await setStudyStreetRange(browser, 'flop', 'BB', '')
    await browser.eval(`document.querySelector('${studyRangeInput}').blur()`)
    expect(await fieldValue()).toBe(defaultOopRange)
    expect(await solve(defaultOopRange, 'KK')).toMatchObject(nodeRequest)
    expect(await currentNode()).toEqual(initialNode)
    await openStudyRangeSettings(browser)
    expect(await fieldValue()).toBe('KK')
    const previewAA = `document.querySelector('[data-preview-hand="AA"]').dataset.rangeWeight`
    await setStudyStreetRange(browser, 'flop', 'BB', 'AsAd,AhAc:0.6')
    expect(await browser.eval(`Number(${previewAA})`)).toBeCloseTo(0.2)
    await browser.setViewport(390, 844)
    await assertNoOverflow(browser, 'Study custom ranges @390x844')
    await browser.setViewport(1440, 900)

    await browser.navigate(`${spotUrl}&flop_actions=B20-C&history_spot=2&solution_type=custom`)
    await openStudyRangeSettings(browser)
    expect(await browser.eval(`document.querySelector('${settings} [data-tst="cfr_solve_btn"]').disabled`)).toBe(true)
    expect(await browser.eval(`Boolean(document.querySelector('${studyRangeInput}:enabled'))`)).toBe(true)
    expect(await browser.eval(`new URLSearchParams(location.search).get('flop_actions')`)).toBe('B20-C')
    expect(await browser.eval(`Boolean(document.querySelector('[data-tst="btn-pick-turn-card"]'))`)).toBe(true)
    await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
  }, 25_000)

  test('Study sends a saved BTN range from the Strategy page to the full-tree model', async () => {
    const browser = cdp
    if (!browser) return
    const settingsKey = 'riverbench.study-solver-settings.v1'
    const hook = await browser.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      const fetch = window.fetch.bind(window);
      window.studyAutomaticLookups = 0;
      window.studySavedPlans = [];
      window.studySavedModels = [];
      window.fetch = (input, options) => {
        const url = new URL(typeof input === 'string' ? input : input.url ?? input, location.href);
        if (url.pathname === '/solutions/spot-solution/') window.studyAutomaticLookups++;
        if (url.pathname === '/solutions/full-tree-plan/' && options?.method === 'POST') {
          window.studySavedPlans.push(JSON.parse(options.body).seatRanges);
        }
        return fetch(input, options);
      };
      const postMessage = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.kind === 'full-tree') window.studySavedModels.push(message.plan.model);
        return postMessage.call(this, message, ...args);
      };
    })()` })
    const waitFor = async (condition: string) => {
      const deadline = Date.now() + 15_000
      while (!(await browser.eval<boolean>(condition))) {
        if (Date.now() >= deadline) throw new Error(`Waiting for ${condition}`)
        await sleep(40)
      }
    }
    try {
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.eval(`localStorage.setItem('${settingsKey}', JSON.stringify({
        preflop: { algorithm: 'full-cfr-plus', cache: 'prefer', wasmBudget: { iterations: 1 } }
      }))`)
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F&history_spot=5`)
      await waitFor('window.studyAutomaticLookups > 0')
      await waitFor('window.studySavedModels.length > 0')
      await openStudyRangeSettings(browser)
      const range = 'AA,AKs,72o:0'
      await setStudyStreetRange(browser, 'preflop', 'BTN', range, false)
      const defaultPlans = await browser.eval<Record<string, string>[]>('window.studySavedPlans')
      expect(defaultPlans).toEqual([])
      await browser.clickSelector('[data-tst="study-range-save"]')
      await waitFor('window.studySavedModels.length > 1')
      expect(await browser.eval('window.studySavedPlans')).toEqual([{ BTN: range }])
      expect(await browser.eval('location.pathname')).toBe('/study/strategy')
      const model = await browser.eval<string>('window.studySavedModels.at(-1)')
      const lines = model.split('\n')
      const seats = lines.flatMap((line, index) => line.startsWith('seat ') ? [index] : [])
      const btn = seats[3]!
      expect(Number(lines[btn]!.split(' ').at(-1))).toBe(10)
      const hands = lines.slice(btn + 1, btn + 11).map((line) => {
        const [, , a, b] = line.split(' ')
        const [first, second] = cards(a! + b!)
        return handClass(first, second)
      })
      expect(hands.toSorted()).toEqual([...Array(6).fill('AA'), ...Array(4).fill('AKs')])
      expect(Number(lines[seats[5]!]!.split(' ').at(-1))).toBe(0) // implicit uniform BB

      const modelEvidence = `document.querySelector('[data-tst="study-full-tree-evidence"]')?.textContent`
      await waitFor(`${modelEvidence}?.includes('BTN 10')`)
      await setStudyStreetRange(browser, 'preflop', 'BTN', '')
      const original = await browser.eval<string>('window.studySavedModels[0]')
      const defaultCount = original.split('\n').filter(row => row.startsWith('seat '))[3]!.split(' ').at(-1)
      await waitFor(`${modelEvidence}?.includes('BTN ${defaultCount}')`)
    } finally {
      await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: hook.identifier })
      await browser.eval(`localStorage.removeItem('${settingsKey}')`)
    }
  }, 50_000)

  test('Study edits and solves custom ranges per seat on six-seat openings and multiway flops', async () => {
    const browser = cdp
    if (!browser) return
    const gametype = 'Cash6mGeneral_6mNL25R25'
    const settingsKey = 'riverbench.study-solver-settings.v1'
    const tst = (name: string) => `[data-tst="${name}"]`
    const seatField = (seat: string) => `${studyRangeInput}[data-seat="${seat}"]`
    const control = (name: string) => `document.querySelector(${JSON.stringify(tst(name))})`
    const run = control('cfr_solve_btn')
    const reason = `document.getElementById('study-range-settings-reason')?.textContent ?? ''`
    const source = `Boolean(${control('study-full-tree-source')})`
    const status = `${control('study-solve-status')}?.textContent ?? ''`
    const waitFor = async (condition: string) => {
      const deadline = Date.now() + 20_000
      while (!(await browser.eval<boolean>(condition))) {
        if (Date.now() >= deadline) throw new Error(`Waiting for ${condition}. Study status: ${await browser.eval(status)}`)
        await sleep(40)
      }
    }
    const edit = () => openStudyRangeSettings(browser)
    const holes = `(() => {
      const cards = [...document.querySelectorAll('${tst('study-hand-list')} .rw-card-mini')];
      return cards.flatMap((card, index) => index % 2 ? [] :
        [[card, cards[index + 1]].map(value => value.firstElementChild.textContent + value.dataset.suit).sort().join('')]).sort();
    })()`
    const customPlans = () => browser.eval<Array<{ board: string | null; seatRanges: Record<string, string> }>>('window.studyCustomSeatPlans')
    const hook = await browser.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      const fetch = window.fetch.bind(window);
      window.studyCustomSeatPlans = [];
      window.fetch = (input, options) => {
        const url = new URL(typeof input === 'string' ? input : input.url ?? input, location.href);
        if (url.pathname === '/solutions/full-tree-plan/' && options?.method === 'POST') {
          window.studyCustomSeatPlans.push({ board: url.searchParams.get('board'), ...JSON.parse(options.body) });
        }
        return fetch(input, options);
      };
    })()` })
    try {
      const saved = await fetch(`${ctx.baseUrl}/poker/practice/range-strategies/`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Study seat range fixture', gametype, depth: '30', spotId: 'utg-rfi', grid: { KK: { R2: 0.5 } } }),
      })
      expect(saved.status).toBe(201)
      const strategy = await saved.json() as { id: number }
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.eval(`localStorage.setItem('${settingsKey}', JSON.stringify({
        preflop: { algorithm: 'full-cfr-plus', cache: 'prefer', wasmBudget: { iterations: 1 } },
        flop: { algorithm: 'fast', cache: 'prefer', wasmBudget: { iterations: 1 } }
      }))`)
      const root = `${ctx.baseUrl}/study/strategy?gametype=${gametype}&depth=30`
      await browser.navigate(`${root}&preflop_actions=&board=&history_spot=0`)
      await edit()
      expect(await browser.eval<string[]>(`[...document.querySelectorAll('[data-tst="study-range-tile"][data-street="preflop"]')].map(tile => tile.dataset.seat).sort()`))
        .toEqual(['BB', 'BTN', 'CO', 'HJ', 'SB', 'UTG'])
      const importCard = `${tst('study-range-strategy')}[data-strategy-id="${strategy.id}"]`
      await waitFor(`Boolean(document.querySelector('${importCard} canvas'))`)
      await browser.clickSelector(studyRangeTile('preflop', 'HJ'))
      await browser.clickSelector(importCard)
      await browser.clickSelector(tst('study-range-save'))
      const imported = await browser.eval<string>(`document.querySelector('${seatField('HJ')}').value`)
      expect(parseRange(imported).map(({ a, b, w }) => [handClass(a, b), w])).toEqual(Array(6).fill(['KK', 0.5]))
      const preflopRange = 'AsAd:0.75,AhAc:0.25'
      await setStudyStreetRange(browser, 'preflop', 'UTG', preflopRange)
      await setStudyStreetRange(browser, 'flop', 'UTG', 'QQ')
      await waitFor(`${run}?.disabled === false`)
      await browser.clickSelector(tst('cfr_solve_btn'))
      await waitFor(`${source} && ${holes}.length === 2`)
      expect(await browser.eval(holes)).toEqual(['AcAh', 'AdAs'])
      const plans = await customPlans()
      expect(plans.at(-1)?.seatRanges).toMatchObject({ UTG: preflopRange, HJ: imported })
      expect(Object.keys(plans.at(-1)!.seatRanges).sort()).toEqual(['HJ', 'UTG'])

      await openStudyRangeSettings(browser)
      await browser.clickSelector(tst('study-return-to-library'))
      await waitFor(`window.studyCustomSeatPlans.length > ${plans.length} && ${source} && ${holes}.length === 2`)
      expect((await customPlans()).at(-1)?.seatRanges).toEqual(plans.at(-1)?.seatRanges)

      await browser.navigate(`${root}&preflop_actions=F-F-F-R2.5-C-C&board=5hKs6d&history_spot=0`)
      await edit()
      expect(await browser.eval<string[]>(`[...document.querySelectorAll('[data-tst="study-range-tile"][data-street="flop"]:not([data-folded])')].map(tile => tile.dataset.seat).sort()`))
        .toEqual(['BB', 'BTN', 'SB'])
      expect(await browser.eval<boolean>(`${run}.disabled`)).toBe(true)
      expect(await browser.eval<string>(reason)).toContain('MCCFR')
      const flopRanges = { SB: 'AsAd:0.75,AhAc:0.25,KhKs:0.5', BB: 'QhQc:0.5', BTN: 'JcJd:0.5' }
      for (const [seat, value] of Object.entries(flopRanges)) await setStudyStreetRange(browser, 'flop', seat, value)
      expect(await customPlans()).toEqual([])
      await configureStudySolver(browser, { 'flop-algorithm': 'full-cfr-plus', 'flop-wasm-iterations': '1' })
      await openStudyRangeSettings(browser)
      expect(await browser.eval<string>(`document.querySelector('${seatField('SB')}').value`)).toBe(flopRanges.SB)
      await waitFor(`${run}?.disabled === false`)
      await browser.clickSelector(tst('cfr_solve_btn'))
      await waitFor(`${source} && ${holes}.length === 2`)
      expect(await browser.eval(holes)).toEqual(['AcAh', 'AdAs'])
      expect((await customPlans()).at(-1)).toEqual({ board: '5hKs6d', seatRanges: flopRanges })

      await openStudyRangeSettings(browser)
      await setStudyStreetRange(browser, 'flop', 'SB', 'KhKs', false)
      expect(await browser.eval(`${control('study-range-save')}.disabled`)).toBe(true)
      await browser.clickSelector(tst('cfr_solve_btn'))
      expect(await browser.eval(`${control('study-range-confirm-save')}.disabled`)).toBe(true)
      await browser.clickSelector(tst('study-range-keep-editing'))
      expect(await browser.eval<string>(`document.querySelector('${seatField('SB')}').value`)).toBe('KhKs')

      await browser.navigate(`${root}&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c&history_spot=0`)
      await edit()
      const headsUpRanges = { BB: 'AhAc,AdAc', BTN: 'QhQc' }
      for (const [seat, value] of Object.entries(headsUpRanges)) await setStudyStreetRange(browser, 'flop', seat, value)
      await browser.clickSelector(tst('cfr_solve_btn'))
      await waitFor(`${source} && ${holes}.length === 2`)
      expect((await customPlans()).at(-1)?.seatRanges).toEqual(headsUpRanges)
    } finally {
      await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: hook.identifier })
      await browser.eval(`localStorage.removeItem('${settingsKey}')`)
    }
  }, 70_000)

  test('Study keeps PLO4 and PLO5 custom ranges editable under solver restrictions and applies the exact holdings', async () => {
    const browser = cdp
    if (!browser) return
    const settingsKey = 'riverbench.study-solver-settings.v1'
    const run = "document.querySelector('[data-tst=cfr_solve_btn]')"
    const reason = `document.getElementById(${run}?.getAttribute('aria-describedby'))?.textContent ?? ''`
    const field = (seat: string) => `[data-tst="study-custom-seat-range"][data-seat="${seat}"]`
    const exactResult = `[...document.querySelectorAll('[data-tst="plo-study-result"][data-solver-backend="wasm_full_tree"] tbody td:first-child')].map(el => el.textContent.trim())`
    try {
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.eval(`localStorage.setItem('${settingsKey}', JSON.stringify({
        preflop: { algorithm: 'full-cfr-plus', cache: 'only', wasmBudget: { iterations: 1 } },
        flop: { algorithm: 'fast', cache: 'prefer', wasmBudget: { iterations: 1 } },
      }))`)
      for (const { variant, street, actor, other, holdings, restriction } of [
        { variant: 'plo4', street: 'preflop', actor: 'UTG', other: 'HJ', holdings: ['AcAdJhTh:0.75', 'QsQd9h8c:0.5'], restriction: '缓存' },
        { variant: 'plo5', street: 'flop', actor: 'BB', other: 'BTN', holdings: ['AcAdJhTh8s:0.75', 'QsQd9h8c6s:0.5'], restriction: 'MCCFR' },
      ]) {
        await browser.navigate(`${ctx.baseUrl}/solutions/plo?variant=${variant}`)
        if (street === 'flop') await browser.clickSelector('[data-tst="plo-preset-flop-ak7-oop"]')
        await openStudyRangeSettings(browser)
        const count = street === 'preflop' ? 6 : 2
        expect(await browser.eval<string[]>(`[...document.querySelectorAll('[data-tst="study-custom-seat-range"]:enabled')].map(input => input.value)`))
          .toEqual(Array(count).fill('*'))
        expect(await browser.eval<boolean>(`${run}.disabled`)).toBe(true)
        expect(await browser.eval<string>(reason)).toContain(restriction)
        for (const [index, seat] of [actor, other].entries()) {
          const selector = JSON.stringify(field(seat))
          await browser.eval(`(() => {
            const input = document.querySelector(${selector});
            input.value = ${JSON.stringify(holdings[index])};
            input.dispatchEvent(new Event('input', { bubbles: true }));
          })()`)
        }
        await configureStudySolver(browser, {
          [`${street}-algorithm`]: 'full-cfr-plus', [`${street}-cache`]: 'prefer', [`${street}-wasm-iterations`]: '1',
        })
        await openStudyRangeSettings(browser)
        expect(await browser.eval(`document.querySelector(${JSON.stringify(field(actor))})?.value`)).toBe(holdings[0])
        const deadline = Date.now() + 20_000
        while (Date.now() < deadline && !(await browser.eval<boolean>(`${run}?.disabled === false`))) await sleep(50)
        await browser.clickSelector('[data-tst="cfr_solve_btn"]')
        const solveDeadline = Date.now() + 20_000
        const exactlyOneBucket = `JSON.stringify(${exactResult}) === '["AAxx (SS)"]'`
        while (Date.now() < solveDeadline && !(await browser.eval<boolean>(exactlyOneBucket))) await sleep(50)
        const solved = await browser.eval<string[]>(exactResult)
        if (solved.length === 0) {
          const status = await browser.eval(`document.querySelector('#study [role="status"]')?.textContent`)
          throw new Error(`${variant} ${street} has no full-tree result. Study status: ${status}`)
        }
        expect(solved).toEqual(['AAxx (SS)'])
        if (street === 'preflop') {
          await openStudyRangeSettings(browser)
          await browser.clickSelector('[data-tst="study-return-to-library"]')
          const defaultDeadline = Date.now() + 20_000
          while (Date.now() < defaultDeadline && !(await browser.eval<boolean>(`${exactResult}.length > 1`))) await sleep(50)
          expect(await browser.eval<number>(`${exactResult}.length`)).toBeGreaterThan(1)
        }
      }
    } finally {
      await browser.eval(`localStorage.removeItem('${settingsKey}')`)
    }
  }, 100_000)

  test('Study runs exact Hold’em turns and custom Omaha rivers in the browser', async () => {
    const browser = cdp
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping Study solver interactions.')
      return
    }
    const waitFor = async (condition: string) => {
      const deadline = Date.now() + 25_000
      while (Date.now() < deadline) {
        if (await browser.eval<boolean>(condition)) return
        await sleep(40)
      }
      const state = await browser.eval(`({
        status: document.querySelector('[data-tst="study-solve-status"]')?.textContent,
        progress: document.querySelector('[data-tst="study-solve-progress-value"]')?.textContent,
        board: new URLSearchParams(location.search).get('board'),
      })`)
      throw new Error(`Timed out waiting for ${condition}. Study state: ${JSON.stringify(state)}`)
    }
    await browser.setViewport(1440, 900)
    const solveStatus = `document.querySelector('[data-tst="study-solve-status"]')?.textContent`
    await browser.navigate(`${ctx.baseUrl}/study/custom`)
    await openStudyRangeSettings(browser)
    await browser.clickSelector('[data-tst="cfr_solve_btn"]')
    await waitFor(`${solveStatus}.includes('RiverBench GTO (WASM) · 单街 CFR+')`)

    await browser.navigate(`${ctx.baseUrl}/study/strategy?board=AsKd7c4h&flop_actions=X-X&history_spot=2`)
    await waitFor(`performance.getEntriesByType('resource').some(entry => new URL(entry.name).pathname === '/solutions/spot-solution/')`)
    await openStudyRangeSettings(browser)
    await configureStudySolver(browser, { 'turn-algorithm': 'dcfr' })
    await openStudyRangeSettings(browser)
    await setStudyStreetRange(browser, 'turn', 'BB', 'AhKh,7s7d,QsJs,AcQc')
    await setStudyStreetRange(browser, 'turn', 'BTN', 'AdKc,4s4d,QhJh,TT')
    await browser.eval(`(() => {
      const labels = [...document.querySelectorAll('[data-tst="study-range-settings-dialog"] label')];
      const input = labels.find((el) => el.textContent.includes('下注尺度（底池百分比）')).querySelector('input');
      input.value = '50';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await browser.clickSelector('[data-tst="cfr_solve_btn"]')
    const exactTurnComplete = `${solveStatus}.includes('RiverBench GTO (WASM) · Compact DCFR')`
    await waitFor(exactTurnComplete)
    await browser.clickSelector('[data-tst="matrix-display-ranges"]')
    expect(await browser.eval(`new URLSearchParams(location.search).get('strategy_view')`)).toBe('ranges')
    expect(await browser.eval(`new URLSearchParams(location.search).get('solution_type')`)).toBe('custom')
    await browser.clickSelector('[data-tst="matrix-display-strategy"]')
    await browser.clickSelector('.rw-matrix-cell[data-hand="77"]')
    expect(await browser.eval(`document.querySelector('[data-tst="study-inline-nodelock"] input[type="range"]').matches(':enabled')`)).toBe(true)
    await browser.clickSelector('[data-tst="study-apply-nodelock"]')
    await waitFor(`(${exactTurnComplete}) && Boolean(document.querySelector('[data-tst="study-remove-nodelock"]'))`)

    await browser.clickSelector('[data-tst="board_picker_opener"]')
    await browser.eval(`[...document.querySelectorAll('dialog[open] button')]
      .find(button => button.textContent.trim() === '移除最后一张').click()`)
    await browser.clickSelector('[data-tst="board-picker-apply"]')
    expect(await browser.eval(`new URLSearchParams(location.search).get('board')`)).toBe('AsKd7c')
    await openStudyRangeSettings(browser)
    await browser.clickSelector('[data-tst="cfr_solve_btn"]')
    await waitFor(`${solveStatus}.includes('单街 CFR')`)

    await openStudyRangeSettings(browser)
    await browser.clickSelector('[data-tst="study-return-to-library"]')
    expect(await browser.eval(`new URLSearchParams(location.search).get('solution_type')`)).toBeNull()
    await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)

    for (const variant of ['plo4', 'plo5']) {
      await browser.navigate(`${ctx.baseUrl}/solutions/plo?variant=${variant}`)
      await browser.clickSelector('[data-tst="plo-preset-river-ak742-ip"]')
      await waitFor(`Boolean(document.querySelector('[data-tst="plo-study-result"][data-solver-backend="wasm_compact_dcfr"]'))`)
      expect(await browser.eval(`document.querySelector('#study h1')?.textContent`)).toContain(variant.toUpperCase())

      await browser.clickSelector('[data-tst="plo-custom-board"]')
      await browser.clickSelector('[data-tst="board-picker-card-3s"]')
      await browser.clickSelector('[data-tst="board-picker-apply"]')
      await waitFor(`document.querySelector('[data-tst="shrtbtn_practice_spot"]')?.href.includes('board=AsKd7c4h3s')`)
      await browser.clickSelector('[data-tst="plo-edit-lock"]')
      await browser.eval(`(() => {
        for (const input of document.querySelectorAll('dialog[open] input[type="range"]')) {
          input.value = input.dataset.tst.endsWith('-X') ? '100' : '0';
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
      })()`)
      await browser.clickSelector('[data-tst="study-apply-nodelock"]')
      await waitFor(`Boolean(document.querySelector('tr[data-locked="true"]'))`)
      expect(await browser.eval(`document.querySelector('tr[data-locked="true"]')?.textContent`)).toContain('100.0%')
      await browser.clickSelector('[data-tst="plo-remove-lock"]')
      await waitFor(`!document.querySelector('tr[data-locked="true"]')`)
    }
  }, 100_000)

  test(
    '1. HTTP baseline + Topbar header hover tabs stay mathematically centered with zero PLO jump and aligned mega-menus/popovers',
    async () => {
      const allRoutes = [
        '/',
        '/play',
        '/study/strategy',
        '/study/reports',
        '/solutions/plo',
        '/practice/play',
        '/practice/trainer',
        '/practice/range-builder',
        '/practice/drills',
        '/practice/sessions',
        '/practice/stats',
        '/practice/hands',
        '/analyze/hands',
        '/analyze/results',
        '/analyze/stats',
        '/analyze/uploads',
        '/analyze/reports',
        '/user/account',
        '/user/subscription',
        '/user/appearance',
        '/user/hotkeys',
        '/user/lang',
        '/login',
      ]

      for (const route of allRoutes) {
        const res = await fetch(`${ctx.baseUrl}${route}`)
        expect({ route, status: res.status }).toEqual({ route, status: 200 })
      }

      if (!cdp) {
        console.warn('No headless Chrome/Edge executable found; skipping CDP phase 1.')
        return
      }

      for (const route of ['/', '/play', '/study/strategy', '/practice/play']) {
        await cdp.setViewport(1440, 900)
        await cdp.navigate(`${ctx.baseUrl}${route}`)

        const base = await readNavGeometry(cdp)
        expect(base.popoversHidden).toBe(true)
        expect(base.megaVisible).toBe(false)
        expect(Math.abs(base.navCenterX - base.vw / 2)).toBeLessThanOrEqual(12)

        const tabs = [base.play, base.study, base.practice, base.analyze]
        for (const t of tabs) {
          expect(Math.abs(t.top - base.play.top)).toBeLessThanOrEqual(1)
          expect(Math.abs(t.height - base.play.height)).toBeLessThanOrEqual(1)
        }

        // Hover PLO -> PLO4/PLO5 expand LEFTWARD, 4 nav tabs have ZERO horizontal shift
        await cdp.hoverSelector('[data-tst="variant-switcher-plo"]', 140)
        const afterPloHover = await readNavGeometry(cdp)
        expect(afterPloHover.ploExpanded).toBe(true)
        expect(afterPloHover.plo4Rect!.width).toBeGreaterThan(20)
        expect(afterPloHover.plo5Rect!.width).toBeGreaterThan(20)
        expect(Math.abs(afterPloHover.play.left - base.play.left)).toBeLessThanOrEqual(0.5)
        expect(Math.abs(afterPloHover.study.left - base.study.left)).toBeLessThanOrEqual(0.5)
        expect(Math.abs(afterPloHover.practice.left - base.practice.left)).toBeLessThanOrEqual(0.5)
        expect(Math.abs(afterPloHover.analyze.right - base.analyze.right)).toBeLessThanOrEqual(0.5)

        await cdp.moveMouse(8, 8)
        await sleep(100)

        // Hover 学习 / 练习 / 分析 -> mega-menu centered under nav tabs, directly below header, zero tab shift
        for (const [group, openerSel] of [
          ['study', '[data-tst="study-menu-opener"]'],
          ['practice', '[data-tst="practice-menu-opener"]'],
          ['analyze', '[data-tst="analyze-menu-opener"]'],
        ] as const) {
          await cdp.hoverSelector(openerSel, 120)
          const hovered = await readNavGeometry(cdp)
          expect(hovered.megaVisible).toBe(true)
          expect(hovered.megaPane).toBe(group)
          expect(hovered.megaHostRect).not.toBeNull()
          expect(hovered.megaPanelRect).not.toBeNull()

          const hostRect = hovered.megaHostRect!
          const panelRect = hovered.megaPanelRect!
          const megaCenterX = (panelRect.left + panelRect.right) / 2

          expect(Math.abs(megaCenterX - hovered.navCenterX)).toBeLessThan(12)
          expect(panelRect.left).toBeGreaterThanOrEqual(0)
          expect(panelRect.right).toBeLessThanOrEqual(hovered.vw)
          expect(Math.abs(hostRect.top - hovered.headerBottom)).toBeLessThan(2)
          expect(Math.abs(panelRect.top - hovered.headerBottom)).toBeLessThan(12)

          expect(Math.abs(hovered.play.left - base.play.left)).toBeLessThanOrEqual(0.5)
          expect(Math.abs(hovered.analyze.right - base.analyze.right)).toBeLessThanOrEqual(0.5)
        }

        // Hover 游戏 -> closes mega-menu with zero shift
        await cdp.hoverSelector('[data-tst="play_menu_link_main"]', 120)
        const onPlay = await readNavGeometry(cdp)
        expect(onPlay.megaVisible).toBe(false)
        expect(Math.abs(onPlay.play.left - base.play.left)).toBeLessThanOrEqual(0.5)
        expect(Math.abs(onPlay.analyze.right - base.analyze.right)).toBeLessThanOrEqual(0.5)
      }

      // Header popovers, drawers, modals, and focus mode on /
      await cdp.navigate(`${ctx.baseUrl}/`)
      await cdp.clickSelector('[data-tst="help-menu-opener"]')
      expect(
        await cdp.eval<boolean>(`(() => {
          const m = document.querySelector('[data-tst="help-menu-opener"] + .rw-popover-menu');
          if (!m || m.hidden) return false;
          const r = m.getBoundingClientRect();
          return r.width > 100 && r.left >= 0 && r.right <= window.innerWidth;
        })()`),
      ).toBe(true)
      await cdp.pressEscape()

      await cdp.clickSelector('[data-tst="btn-account"]')
      const acctMenuCheck = await cdp.eval<{ visible: boolean; inBounds: boolean; logoutEnabled: boolean }>(
        `(() => {
          const m = document.querySelector('[data-tst="btn-account"] + .rw-popover-menu');
          const logout = document.querySelector('[data-tst="btn-logout"]');
          if (!m || m.hidden) return { visible: false, inBounds: false, logoutEnabled: false };
          const r = m.getBoundingClientRect();
          return {
            visible: r.width > 100,
            inBounds: r.left >= 0 && r.right <= window.innerWidth,
            logoutEnabled: Boolean(logout && !logout.disabled),
          };
        })()`,
      )
      expect(acctMenuCheck).toEqual({ visible: true, inBounds: true, logoutEnabled: true })
      await cdp.pressEscape()

      await cdp.clickSelector('[data-tst="btn_go_premium"]')
      expect(
        await cdp.eval<boolean>(`Boolean(document.querySelector('[data-tst="upgrade-modal"]')?.hasAttribute('open'))`),
      ).toBe(true)
      await cdp.clickSelector('[data-tst="upgrade-modal"] [aria-label="关闭"]')

      await cdp.clickSelector('[data-tst="upload-button"]')
      await cdp.waitForIdle(400)
      expect(await cdp.eval<string>(`window.location.pathname`)).toBe('/analyze/uploads')
      await cdp.navigate(`${ctx.baseUrl}/`)

      await cdp.clickSelector('[data-tst="appbar-focus-mode"]')
      expect(await cdp.eval<string>(`document.body.dataset.focusMode ?? ''`)).toBe('true')
      await cdp.clickSelector('[data-tst="appbar-focus-mode"]')
      expect(await cdp.eval<string>(`document.body.dataset.focusMode ?? ''`)).toBe('false')

      expect(cdp.exceptions).toEqual([])
      expect(cdp.failedRequests).toEqual([])
    },
    60000,
  )

  test(
    '2. Dashboard, Play, Study, and Practice pages render with zero overflow (1440 & 768) and all buttons work interactively',
    async () => {
      if (!cdp) {
        console.warn('No headless Chrome/Edge executable found; skipping CDP phase 2.')
        return
      }
      cdp.exceptions = []
      cdp.failedRequests = []

      // 1. Dashboard (/)
      await verifyRouteBothViewports(cdp, '/')
      await cdp.clickSelector('[data-tst="edit-dashboard-btn"]')
      expect(
        await cdp.eval<boolean>(
          `Boolean(document.querySelector('[data-tst="dashboard-settings-dialog"]')?.hasAttribute('open'))`,
        ),
      ).toBe(true)
      await cdp.eval(`document.querySelector('[data-tst="dashboard-settings-dialog"]')?.close()`)
      await sweepVisibleButtons(cdp, { skipTsts: ['edit-dashboard-btn'] })

      // 2. Play (/play)
      await verifyRouteBothViewports(cdp, '/play')
      await sweepVisibleButtons(cdp)

      // 3. Study Solutions (/study/study)
      await verifyRouteBothViewports(cdp, '/study/study')
      const controls = '[data-tst="study-controls"]'
      const inspector = '[data-tst="study-right-inspector"]'
      const reportPanel = '#study-data-reports'
      const reportFilters = `${reportPanel} [data-tst="study-report-filters"]`
      const dataTabLayout = `(() => {
        const tabs = document.querySelector('${inspector} [role="tablist"]');
        const panel = document.querySelector('${inspector} [role="tabpanel"]');
        return {
          title: tabs.querySelector('[aria-selected="true"]').textContent.trim(),
          spaced: panel.getBoundingClientRect().top - tabs.getBoundingClientRect().bottom >= 12,
          hasIntro: Boolean(panel.querySelector(':scope > div > h2, :scope > div > p')),
        };
      })()`
      const actionRailSpansWorkspace = `(() => {
        const panel = document.querySelector('[data-tst="study-action-panel"]');
        const grid = panel.parentElement;
        const rail = panel.querySelector('.rw-action-rail');
        const left = grid.querySelector('${controls}');
        const right = grid.querySelector('[data-tst="study-poker-table-panel"]');
        const { paddingLeft, paddingRight } = getComputedStyle(grid);
        const available = grid.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
        const panelBox = panel.getBoundingClientRect();
        return Math.abs(panelBox.width - available) <= 1
          && Math.abs(rail.getBoundingClientRect().width - panel.clientWidth) <= 1
          && panelBox.bottom <= Math.min(left.getBoundingClientRect().top, right.getBoundingClientRect().top);
      })()`
      const handFilters = `${controls} [data-tst="study-section-filters"]`
      const filterPlacement = `(() => {
        const matrix = document.querySelector('${controls} .rw-matrix-13x13').getBoundingClientRect();
        const filters = document.querySelector('${handFilters}').parentElement.getBoundingClientRect();
        if (filters.left >= matrix.right && Math.abs(matrix.top - filters.top) <= 1) return 'right';
        if (filters.top >= matrix.bottom) return 'below';
        return 'overlap';
      })()`
      await cdp.setViewport(1440, 900)
      expect(await cdp.eval<boolean>(actionRailSpansWorkspace)).toBe(true)
      expect(await cdp.eval<string>(filterPlacement)).toBe('right')
      const dimmedHands = `Array.from(document.querySelectorAll('${controls} .rw-matrix-cell'))
        .filter((cell) => Number(cell.style.opacity) === 0.22).length`
      const unfiltered = await cdp.eval<number>(dimmedHands)
      const suitButtons = `${handFilters} .rw-study-hand-filters > div:last-child button`
      await cdp.clickSelector(`${suitButtons}:nth-of-type(2)`)
      expect(await cdp.eval<number>(dimmedHands)).toBeGreaterThan(unfiltered)
      await cdp.clickSelector(`${suitButtons}:first-of-type`)
      expect(await cdp.eval<number>(dimmedHands)).toBe(unfiltered)
      await cdp.eval(`document.querySelector('[data-tst="study-poker-table"]').dataset.testIdentity = 'original'`)
      await cdp.clickSelector(`${controls} [data-tst="matrix-display-ranges"]`)
      await cdp.clickSelector(`${inspector} [data-tst="tab_breakdown"]`)
      expect(await cdp.eval(dataTabLayout)).toEqual({ title: '成牌/听牌', spaced: true, hasIntro: false })
      const breakdownKinds = await cdp.eval<{ filter: boolean; made: string | null; draw: string | null }>(`(() => {
        const typeColor = (kind) => {
          const cell = document.querySelector('#study-data-breakdown .rw-breakdown-kind[data-kind="' + kind + '"]');
          return cell ? getComputedStyle(cell).color : null;
        };
        return {
          filter: Boolean(document.querySelector('[data-tst="study-breakdown-filters"]')),
          made: typeColor('made'),
          draw: typeColor('draw'),
        };
      })()`)
      expect(breakdownKinds.filter).toBe(false)
      expect(breakdownKinds.made).toBeTruthy()
      expect(breakdownKinds.draw).toBeTruthy()
      expect(breakdownKinds.made).not.toBe(breakdownKinds.draw)

      await cdp.clickSelector(`${inspector} [data-tst="tab_reports"]`)
      expect(await cdp.eval(dataTabLayout)).toEqual({ title: '翻牌聚合', spaced: true, hasIntro: false })
      expect(await cdp.eval(`Boolean(document.querySelector('${controls} [data-tst="matrix-display-ranges"][aria-pressed="true"]'))`)).toBe(true)
      await openStudyRangeSettings(cdp)
      await cdp.clickSelector('[data-tst="cfr_solve_btn"]')
      expect(await cdp.eval(`({
        railAndMatrix: Boolean(document.querySelector('[data-tst="study-action-panel"] .rw-action-rail') && document.querySelector('${controls} .rw-matrix-13x13')),
        report: Boolean(document.querySelector('${inspector} ${reportPanel}')),
        searchInReport: Boolean(document.querySelector('${reportFilters} input[aria-label="筛选翻牌面"]')),
        filtersOnLeft: Boolean(document.querySelector('${controls} [data-tst="study-report-filters"]')),
        tableIdentity: document.querySelector('[data-tst="study-poker-table"]')?.dataset.testIdentity,
        dataTab: new URLSearchParams(location.search).get('data_tab'),
      })`)).toEqual({ railAndMatrix: true, report: true, searchInReport: true, filtersOnLeft: false, tableIdentity: 'original', dataTab: 'reports' })
      await assertNoOverflow(cdp, 'Study Custom + Reports @1440x900')
      await cdp.setViewport(390, 844)
      await assertNoOverflow(cdp, 'Study Custom + Reports @390x844')
      expect(await cdp.eval<boolean>(actionRailSpansWorkspace)).toBe(true)
      expect(await cdp.eval<string>(filterPlacement)).toBe('below')
      await cdp.setViewport(768, 900)

      await cdp.clickSelector(`${inspector} [data-tst="tab_overview"]`)
      expect(await cdp.eval(dataTabLayout)).toMatchObject({ title: '总览', spaced: true })
      expect(await cdp.eval(`Boolean(document.querySelector('[data-tst="study-report-filters"]'))`)).toBe(false)
      expect(await cdp.eval(`({
        custom: new URLSearchParams(location.search).get('solution_type') === 'custom',
        rangeSelected: Boolean(document.querySelector('${controls} [data-tst="matrix-display-ranges"][aria-pressed="true"]')),
        filters: Boolean(document.querySelector('${controls} [data-tst="study-section-filters"]')),
        data: document.querySelectorAll('${inspector} [data-tst="study-section-hands"], ${inspector} [data-tst="study-section-summary"], ${inspector} [data-tst="study-section-blockers"]').length,
      })`)).toEqual({ custom: true, rangeSelected: true, filters: true, data: 3 })
      await openStudyRangeSettings(cdp)
      await cdp.clickSelector('[data-tst="study-return-to-library"]')
      await cdp.clickSelector(`${controls} [data-tst="matrix-display-strategy"]`)
      await cdp.clickSelector('[data-tst="gmf_selector_opener"]')
      expect(
        await cdp.eval<boolean>(
          `Boolean(document.querySelector('[data-tst="floating_gmf_selector"]')?.hasAttribute('open'))`,
        ),
      ).toBe(true)
      await cdp.eval(`document.querySelector('[data-tst="floating_gmf_selector"]')?.close()`)
      await sweepVisibleButtons(cdp, { skipTsts: ['gmf_selector_opener', 'study-range-settings-open', 'cfr_solve_btn', 'study-return-to-library'] })

      // The legacy report route keeps filters and results in the same panel.
      await cdp.setViewport(1440, 900)
      await cdp.navigate(`${ctx.baseUrl}/study/reports?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c`)
      const reportInput = `${reportFilters} input[aria-label="筛选翻牌面"]`
      const boardLinks = `${reportPanel} button[aria-label^="打开翻牌 "]`
      const reportsDeadline = Date.now() + 3000
      while (Date.now() < reportsDeadline && !await cdp.eval(`Boolean(document.querySelector('${boardLinks}'))`)) {
        await sleep(30)
      }
      const reportLabels = await cdp.eval<string[]>(`Array.from(performance.getEntriesByType('resource')).filter(entry => entry.name.includes('aggregated-reports')).map(entry => entry.name)`)
      expect({
        rows: await cdp.eval(`document.querySelectorAll('${boardLinks}').length`),
        requestedReports: reportLabels.length > 0,
      }).toEqual({ rows: 3, requestedReports: true })
      await cdp.eval(`(() => {
        const search = document.querySelector('${reportInput}');
        search.value = 'QhJd9s';
        search.dispatchEvent(new Event('input', { bubbles: true }));
      })()`)
      await cdp.clickSelector(`${reportFilters} button[aria-label="降序，切换为升序"]`)
      await cdp.waitForIdle(400)
      expect(await cdp.eval(`Array.from(document.querySelectorAll('${boardLinks}'), button => button.getAttribute('aria-label'))`))
        .toEqual(['打开翻牌 QhJd9s'])
      expect(await cdp.eval(`Boolean(document.querySelector('${reportPanel} th[aria-sort="ascending"]'))`)).toBe(true)
      await cdp.clickSelector(boardLinks)
      expect(await cdp.eval(`const q = new URLSearchParams(location.search); [q.get('board'), q.get('data_tab')]`))
        .toEqual(['QhJd9s', 'reports'])

      // 3b. Individual standalone SVG files + no shared image sprite
      for (const svgPath of [
        '/svg/icon-study.svg',
        '/svg/suit-s.svg',
        '/svg/grade-best.svg',
        '/svg/logo-river-wordmark.svg',
      ]) {
        const res = await fetch(`${ctx.baseUrl}${svgPath}`)
        expect(res.status).toBe(200)
        expect(res.headers.get('content-type') || '').toContain('svg')
        const body = await res.text()
        expect(body).toContain('<svg')
        expect(body).not.toContain('<symbol')
      }

      // 3c. Study 6-max table (all 6 seats) & Preflop action progression (no premature jump to Flop)
      await cdp.navigate(`${ctx.baseUrl}/study/strategy?strategy_view=strategy&gametype=Cash6mGeneral_6mNL50R50&depth=100&history_spot=0`)
      const deadline6m = Date.now() + 3000
      while (Date.now() < deadline6m) {
        const ready = await cdp.eval<boolean>(
          `document.querySelectorAll('[data-tst^="table-seat-"]').length === 6 && Boolean(document.querySelector('.rw-rail-node[data-active="true"] button[data-rail-btn="true"]'))`,
        )
        if (ready) break
        await sleep(30)
      }
      const sixMaxSeats = await cdp.eval<string[]>(
        `Array.from(document.querySelectorAll('[data-tst^="table-seat-"]')).map((el) => el.getAttribute('data-tst'))`,
      )
      expect(sixMaxSeats).toEqual([
        'table-seat-UTG',
        'table-seat-HJ',
        'table-seat-CO',
        'table-seat-BTN',
        'table-seat-SB',
        'table-seat-BB',
      ])
      const activeFold = '.rw-rail-node[data-active="true"] button[data-action-code="F"]'
      await cdp.clickSelector(activeFold)
      await sleep(140)
      const afterUtgFold = await cdp.eval<{ activePos: string; search: string }>(
        `({ search: window.location.search, activePos: document.querySelector('.rw-rail-node[data-active="true"] strong')?.textContent?.trim() ?? '' })`,
      )
      expect(afterUtgFold.search).toContain('preflop_actions=F')
      expect(afterUtgFold.search).not.toContain('board=')
      expect(afterUtgFold.activePos).toBe('HJ')
      const foldedBorder = await cdp.eval<string | null>(`(async () => {
        const seat = document.querySelector('[data-tst="table-seat-UTG"][data-folded="true"]');
        if (!seat) return null;
        await Promise.all(seat.getAnimations().filter((animation) => animation instanceof CSSTransition)
          .map((transition) => transition.finished));
        return getComputedStyle(seat).borderTopColor;
      })()`)
      expect(foldedBorder).toBe('rgba(0, 0, 0, 0)')

      const actionLabelsFit = await cdp.eval<boolean>(`(() => {
        const pills = [...document.querySelectorAll('.rw-rail-action-pill')];
        return pills.length > 0 && pills.every((pill) =>
          getComputedStyle(pill).whiteSpace === 'nowrap' && pill.scrollWidth <= pill.clientWidth);
      })()`)
      expect(actionLabelsFit).toBe(true)

      await cdp.clickSelector('.rw-rail-node[data-active="true"] button[data-action-code^="R"]')
      await sleep(140)
      const afterHjRaise = await cdp.eval<{ search: string; activePos: string; tableActive: string; turnTick: number }>(
        `({
          search: window.location.search,
          activePos: document.querySelector('.rw-rail-node[data-active="true"] strong')?.textContent?.trim() ?? '',
          tableActive: document.querySelector('[data-tst="study-poker-table"]')?.getAttribute('data-active-seat') ?? '',
          turnTick: Number(document.querySelector('[data-tst="study-poker-table"]')?.getAttribute('data-turn-tick') ?? 0),
        })`,
      )
      expect(afterHjRaise.search).toContain('preflop_actions=F-R')
      expect(afterHjRaise.search).not.toContain('board=')
      expect(afterHjRaise.activePos).toBe('CO')
      expect(afterHjRaise.tableActive).toBe('CO')
      expect(afterHjRaise.turnTick).toBeGreaterThanOrEqual(2)

      // 3d. Study Flop X-X-...-X loop normalization & Deal Turn runout
      await cdp.navigate(
        `${ctx.baseUrl}/study/strategy?strategy_view=strategy&gametype=Cash6mGeneral_6mNL25R25&depth=30&board=Ts7h3s&preflop_actions=F-F-R2.5-F-F-R7-C&flop_actions=X-X-X-X-X-X-X-X-X-X-X-X-X&history_spot=13`,
      )
      const deadlineTurn = Date.now() + 3000
      while (Date.now() < deadlineTurn) {
        const ready = await cdp.eval<boolean>(
          `Boolean(document.querySelector('[data-tst="btn-deal-random-turn"]'))`,
        )
        if (ready) break
        await sleep(30)
      }
      const turnPromptBtn = await cdp.eval<boolean>(
        `Boolean(document.querySelector('[data-tst="btn-deal-random-turn"]'))`,
      )
      expect(turnPromptBtn).toBe(true)
      await cdp.clickSelector('[data-tst="btn-deal-random-turn"]')
      await sleep(160)
      const dealtSearch = await cdp.eval<string>(`window.location.search`)
      expect(dealtSearch).toMatch(/board=[2-9TJQKA][shdc][2-9TJQKA][shdc][2-9TJQKA][shdc][2-9TJQKA][shdc]/)

      // 3e. Study Visual Board Picker renders all 13x4 = 52 cards simultaneously without suit tabs
      await cdp.clickSelector('[data-tst="board_picker_opener"]')
      await sleep(80)
      const deckCardCount = await cdp.eval<number>(
        `document.querySelectorAll('[data-tst="board-picker-deck-grid"] button[data-tst^="board-picker-card-"]').length`,
      )
      expect(deckCardCount).toBe(52)
      await cdp.eval(`document.querySelector('dialog[open]')?.close()`)

      // 3f. All 169 matrix cells are square at desktop and narrow widths.
      for (const viewportWidth of [1440, 768, 390]) {
        await cdp.setViewport(viewportWidth, 900)
        const squareCount = await cdp.eval<number>(`Array.from(document.querySelectorAll('.rw-matrix-wrap .rw-matrix-cell'))
          .filter((cell) => {
            const { width, height } = cell.getBoundingClientRect();
            return width > 0 && width === height;
          }).length`)
        expect({ viewportWidth, squareCount }).toEqual({ viewportWidth, squareCount: 169 })
        const fontSizes = await cdp.eval<string[]>(`Array.from(
          document.querySelectorAll('.rw-matrix-cell[data-hand="A4s"] > span, .rw-matrix-cell[data-hand="A4s"] > small'),
          (label) => getComputedStyle(label).fontSize,
        )`)
        if (viewportWidth === 390) {
          expect(fontSizes).toEqual([])
        } else if (viewportWidth === 1440) {
          expect(fontSizes).toEqual(['14px', '9px'])
        }
      }
      await cdp.setViewport(1440, 900)

      // The action buttons above the matrix switch between range and hand frequencies.
      const defaultSpot = DEFAULT_OFFLINE_SPOT
      const spotQuery = new URLSearchParams({
        gametype: defaultSpot.gametype,
        depth: defaultSpot.depth,
        board: defaultSpot.board,
        preflop_actions: defaultSpot.preflopActions,
      })
      await cdp.navigate(`${ctx.baseUrl}/study/strategy?${spotQuery}`)
      const actionSummaryAboveMatrix = await cdp.eval<boolean>(`(() => {
        const summary = document.querySelector('[data-tst="matrix-action-summary"]');
        const matrix = document.querySelector('.rw-matrix-13x13');
        return Boolean(summary && matrix && summary.getBoundingClientRect().bottom <= matrix.getBoundingClientRect().top);
      })()`)
      expect(actionSummaryAboveMatrix).toBe(true)
      expect(await cdp.eval<boolean>(`Boolean(document.querySelector('.rw-matrix-tooltip'))`)).toBe(false)

      const matrixSession = cdp
      const readMatrixStats = () => matrixSession.eval<{ check: string; pressed: string | null }>(`({
        check: document.querySelector('[data-tst="matrix-action-frequency-X"]')?.textContent?.trim(),
        pressed: document.querySelector('.rw-matrix-cell[aria-pressed="true"]')?.getAttribute('data-hand') ?? null,
      })`)
      const rangeCheck = defaultSpot.actions.find((action) => action.code === 'X')!
      const rangeStats = { check: `${(rangeCheck.totalFreq * 100).toFixed(1)}%`, pressed: null }
      expect(await readMatrixStats()).toEqual(rangeStats)

      const a8sCell = '.rw-matrix-cell[data-hand="A8s"]'
      await cdp.hoverSelector(a8sCell)
      expect(await readMatrixStats()).toEqual(rangeStats)
      await cdp.clickSelector(a8sCell)
      const a8sStats = { check: '0.0%', pressed: 'A8s' }
      expect(await readMatrixStats()).toEqual(a8sStats)

      const ajsCell = '.rw-matrix-cell[data-hand="AJs"]'
      await cdp.hoverSelector(ajsCell)
      expect(await readMatrixStats()).toEqual(a8sStats)
      await cdp.clickSelector(ajsCell)
      const ajsCheck = defaultSpot.matrix.AJs!.probs.X!
      const ajsStats = {
        check: `${(ajsCheck * 100).toFixed(1)}%`,
        pressed: 'AJs',
      }
      expect(await readMatrixStats()).toEqual(ajsStats)

      const checkButton = '[data-tst="matrix-action-summary"] button:has([data-tst="matrix-action-frequency-X"])'
      const readAjsBackground = `document.querySelector('${ajsCell}')?.style.background`
      const ajsBackground = await cdp.eval<string>(readAjsBackground)
      await cdp.clickSelector(checkButton)
      expect(await cdp.eval<string>(readAjsBackground)).not.toBe(ajsBackground)
      expect(await readMatrixStats()).toEqual(ajsStats)
      await cdp.clickSelector(checkButton)
      expect(await cdp.eval<string>(readAjsBackground)).toBe(ajsBackground)

      await cdp.clickSelector(ajsCell)
      expect(await readMatrixStats()).toEqual(rangeStats)

      // 4. Study Reports & PLO
      for (const route of ['/study/reports', '/solutions/plo']) {
        await verifyRouteBothViewports(cdp, route)
        await sweepVisibleButtons(cdp, { skipTsts: ['cfr_solve_btn', 'hsboard_btn_prefill_ai'] })
      }

      // 5. Practice Hub (/practice/play)
      await verifyRouteBothViewports(cdp, '/practice/play')
      await sweepVisibleButtons(cdp)

      // 6. Practice Trainer (/practice/trainer) + Drills Dock
      await verifyRouteBothViewports(cdp, '/practice/trainer')
      await cdp.waitForIdle(1200)
      await cdp.clickSelector('[data-tst="trainer-drills-dock"]:not([open]) > summary')
      const sidebarReady = await cdp.eval<{ hasSidebar: boolean; hasNewBtn: boolean; hasImportBtn: boolean; hasExportBtn: boolean; drillCards: number }>(
        `({
          hasSidebar: Boolean(document.querySelector('[data-tst="trainer-drills-sidebar"]')),
          hasNewBtn: Boolean(document.querySelector('[data-tst="drills_table_new_drill"]')),
          hasImportBtn: Boolean(document.querySelector('[data-tst="btn_import_drills"]')),
          hasExportBtn: Boolean(document.querySelector('[data-tst="btn_export_drills"]')),
          drillCards: document.querySelectorAll('[data-tst="drill-card"]').length,
        })`,
      )
      expect(sidebarReady.hasSidebar).toBe(true)
      expect(sidebarReady.hasNewBtn).toBe(true)
      expect(sidebarReady.hasImportBtn).toBe(true)
      expect(sidebarReady.hasExportBtn).toBe(true)
      expect(sidebarReady.drillCards).toBeGreaterThan(0)

      // Open Create Drill modal from Trainer sidebar, create a custom drill, verify it renders & can be filtered
      await cdp.clickSelector('[data-tst="drills_table_new_drill"]')
      await sleep(60)
      expect(await cdp.eval<boolean>(`Boolean(document.querySelector('dialog[open]'))`)).toBe(true)
      await cdp.eval(`(() => {
        const input = document.querySelector('dialog[open] input[type="text"]');
        if (input) {
          input.value = 'Sidebar Custom Drill';
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        const btns = Array.from(document.querySelectorAll('dialog[open] button'));
        btns.find((b) => (b.textContent || '').trim() === '保存预设')?.click();
      })()`)
      await sleep(180)
      await cdp.waitForIdle(1200)
      const createdVisible = await cdp.eval<boolean>(
        `(document.querySelector('[data-tst="trainer-drills-sidebar"]')?.textContent || '').includes('Sidebar Custom Drill')`,
      )
      expect(createdVisible).toBe(true)

      // Multi-select tag filter dropdown opens, selects 2 tags, filters cards, and closes cleanly
      expect(await cdp.eval<boolean>(`Boolean(document.querySelector('[data-tst="tags_dropdown_panel"]'))`)).toBe(false)
      await cdp.clickSelector('[data-tst="tags_opener"]')
      await sleep(50)
      const tagsDropInfo = await cdp.eval<{ open: boolean; checkboxes: number }>(
        `({
          open: Boolean(document.querySelector('[data-tst="tags_dropdown_panel"]')),
          checkboxes: document.querySelectorAll('[data-tst="tags_dropdown_panel"] input[type="checkbox"]').length,
        })`,
      )
      expect(tagsDropInfo.open).toBe(true)
      expect(tagsDropInfo.checkboxes).toBeGreaterThanOrEqual(2)
      await cdp.eval(`(() => {
        const boxes = Array.from(document.querySelectorAll('[data-tst="tags_dropdown_panel"] input[type="checkbox"]'));
        boxes[0]?.click();
        boxes[1]?.click();
      })()`)
      await sleep(50)
      const multiLabel = await cdp.eval<string>(`(document.querySelector('[data-tst="tags_opener"]')?.textContent || '').trim()`)
      expect(multiLabel).toContain('已选 2 项')
      await cdp.clickSelector('[data-tst="btn_clear_tags"]')
      await sleep(40)
      await cdp.clickSelector('[data-tst="btn_close_tags_dropdown"]')
      await sleep(40)
      expect(await cdp.eval<boolean>(`Boolean(document.querySelector('[data-tst="tags_dropdown_panel"]'))`)).toBe(false)

      await cdp.clickSelector('[data-tst="btn_trainer_settings"]')
      expect(await cdp.eval<boolean>(`Boolean(document.querySelector('dialog[open]'))`)).toBe(true)
      for (const tabLabel of ['牌面', '手牌', '模式', '显示', '游戏']) {
        await cdp.eval(`(() => {
          const btns = Array.from(document.querySelectorAll('dialog[open] button'));
          const target = btns.find((b) => (b.textContent || '').trim() === ${JSON.stringify(tabLabel)});
          target?.click();
        })()`)
        await sleep(20)
      }
      await cdp.eval(`document.querySelector('dialog[open]')?.close()`)
      await cdp.clickSelector('[data-tst="trainer-rng-dice"]')
      await cdp.clickSelector('[data-tst="btn-start-training"]')
      await sleep(200)
      await cdp.waitForIdle(1200)
      const actionBtnExists = await cdp.eval<boolean>(`Boolean(document.querySelector('[data-tst^="trainer-action-"]'))`)
      expect(actionBtnExists).toBe(true)
      await cdp.clickSelector('[data-tst^="trainer-action-"]')
      await sleep(100)
      await cdp.clickSelector('[data-tst="btn-stop-session"]')
      await cdp.clickSelector('[data-tst="btn-confirm-stop-session"]')
      await sleep(100)
      await sweepVisibleButtons(cdp, { skipTsts: ['btn-start-training', 'btn-stop-session', 'btn_trainer_settings'] })

      // 7. Practice Range Builder (/practice/range-builder)
      await verifyRouteBothViewports(cdp, '/practice/range-builder')
      await cdp.clickSelector('[data-tst="range_table_cell_0_0"]')
      await cdp.clickSelector('[data-tst="btn-rb-undo"]')
      await cdp.clickSelector('[data-tst="btn-rb-redo"]')
      await cdp.clickSelector('[data-tst="range_table_cell_0_1"]')
      await sweepVisibleButtons(cdp, { skipTsts: ['range-editor-view-gto', 'range-editor-view-diff'] })

      // 8. Practice Drills, Sessions (including clickable Session Detail), Stats, Hands
      for (const route of ['/practice/drills', '/practice/sessions', '/practice/stats', '/practice/hands']) {
        await verifyRouteBothViewports(cdp, route)
        await sweepVisibleButtons(cdp)
      }
      await cdp.navigate(`${ctx.baseUrl}/practice/sessions`)
      const firstRowTst = await cdp.eval<string | null>(
        `document.querySelector('[data-tst^="session-row-"]')?.getAttribute('data-tst') ?? null`,
      )
      expect(firstRowTst).toBeTruthy()
      await cdp.clickSelector(`[data-tst="${firstRowTst}"]`)
      await sleep(150)
      const detailOk = await cdp.eval<{ path: string; hasDetail: boolean; hasKpis: boolean }>(
        `({ path: window.location.pathname, hasDetail: Boolean(document.querySelector('[data-tst="session-detail-view"]')), hasKpis: Boolean(document.querySelector('[data-tst="session-detail-kpis"]')) })`,
      )
      expect(detailOk.path).toMatch(/^\/practice\/sessions\/.+/)
      expect(detailOk.hasDetail).toBe(true)
      expect(detailOk.hasKpis).toBe(true)
      // Verify Turn <-> 对局 <-> 对局集 cross-references inside Hand Detail dialog
      const hasFirstHandRow = await cdp.eval<boolean>(
        `Boolean(document.querySelector('[data-tst="session_detail_hand_row_0"]'))`,
      )
      if (hasFirstHandRow) {
        await cdp.clickSelector('[data-tst="session_detail_hand_row_0"]')
        await sleep(80)
        const refCheck = await cdp.eval<{ open: boolean; hasBreadcrumb: boolean; hasSessionRef: boolean; hasHandRef: boolean }>(
          `({
            open: Boolean(document.querySelector('[data-tst="hand-detail-dialog"][open]')),
            hasBreadcrumb: Boolean(document.querySelector('[data-tst="entity-ref-breadcrumb"]')),
            hasSessionRef: Boolean(document.querySelector('[data-tst="ref-link-session"]')),
            hasHandRef: Boolean(document.querySelector('[data-tst="ref-link-hand"]')),
          })`,
        )
        expect(refCheck).toEqual({ open: true, hasBreadcrumb: true, hasSessionRef: true, hasHandRef: true })
        await cdp.clickSelector('[data-tst="ref-link-hand"]')
        await sleep(120)
        expect(await cdp.eval<string>(`window.location.pathname`)).toBe('/practice/hands')
        await cdp.eval(`document.querySelector('dialog[open]')?.close()`)
      }
      await cdp.navigate(`${ctx.baseUrl}/practice/sessions`)
      await sweepVisibleButtons(cdp)

      expect(cdp.exceptions).toEqual([])
      expect(cdp.failedRequests).toEqual([])
    },
    60000,
  )

  test(
    '3. Analyze, User Settings, and Login pages render with zero overflow (1440 & 768) and all buttons work interactively',
    async () => {
      if (!cdp) {
        console.warn('No headless Chrome/Edge executable found; skipping CDP phase 3.')
        return
      }
      cdp.exceptions = []
      cdp.failedRequests = []

      // 9. Analyze Hands (/analyze/hands) — filter popovers at 1440x900 AND 768x900 + replay drawer
      await verifyRouteBothViewports(cdp, '/analyze/hands')
      for (const tst of [
        'hands-filter-streets-and-actions',
        'hands-filter-hands-details',
        'hands-filter-stats-and-results',
        'hands-filter-hole-cards',
        'hands-filter-game-type',
        'hands-filter-other',
      ]) {
        await cdp.clickSelector(`[data-tst="${tst}"]`)
        await assertNoOverflow(cdp, `/analyze/hands (${tst} open) @1440x900`)
        await cdp.setViewport(768, 900)
        await assertNoOverflow(cdp, `/analyze/hands (${tst} open) @768x900`)
        await cdp.setViewport(1440, 900)
      }
      await cdp.pressEscape()
      await cdp.clickSelector('[data-tst="analyze-saved-filters-btn"]')
      await cdp.pressEscape()
      await cdp.clickSelector('[data-tst="hands-columns-btn"]')
      await cdp.clickSelector('[data-tst="hands-density-btn"]')
      const hasReplay = await cdp.eval<boolean>(
        `Boolean(document.querySelector('[data-tst^="hands-table-row-replay-button-"]'))`,
      )
      if (hasReplay) {
        await cdp.clickSelector('[data-tst^="hands-table-row-replay-button-"]')
        const feltHeight = await cdp.eval<number>(
          `document.querySelector('dialog.rw-drawer[open] .rw-felt-box')?.getBoundingClientRect().height ?? 0`,
        )
        expect(feltHeight).toBeGreaterThanOrEqual(260)
        await sweepVisibleButtons(cdp, { skipTsts: ['hands-csv-export-btn'] })
      } else {
        await sweepVisibleButtons(cdp, { skipTsts: ['hands-csv-export-btn'] })
      }

      // 10. Analyze Unified Reports (Results + Stats + GTO Reports) & Uploads
      await verifyRouteBothViewports(cdp, '/analyze/reports')
      const unifiedSections = await cdp.eval<{ results: boolean; stats: boolean; gto: boolean }>(
        `({
          results: Boolean(document.querySelector('[data-tst="analyze-section-results"]')),
          stats: Boolean(document.querySelector('[data-tst="analyze-section-stats"]')),
          gto: Boolean(document.querySelector('[data-tst="analyze-section-gto-reports"]')),
        })`,
      )
      expect(unifiedSections).toEqual({ results: true, stats: true, gto: true })
      await sweepVisibleButtons(cdp, { skipTexts: ['删除', '清空'] })

      // Legacy aliases (/analyze/results, /analyze/stats) resolve to the same unified reports page
      for (const alias of ['/analyze/results', '/analyze/stats']) {
        await verifyRouteBothViewports(cdp, alias)
        expect(await cdp.eval<boolean>(`Boolean(document.querySelector('[data-tst="analyze-unified-reports"]'))`)).toBe(
          true,
        )
      }

      await verifyRouteBothViewports(cdp, '/analyze/uploads')
      await sweepVisibleButtons(cdp, { skipTexts: ['删除', '清空'] })

      // 11. User Settings pages
      await verifyRouteBothViewports(cdp, '/user/account')
      expect(await cdp.eval<string>(`document.querySelector('[data-tst="account-email"]')?.textContent ?? ''`)).toContain(
        'player@example.com',
      )
      await sweepVisibleButtons(cdp, { skipTsts: ['account-logout-btn', 'btn-logout'] })

      await verifyRouteBothViewports(cdp, '/user/subscription')
      await sweepVisibleButtons(cdp)

      await verifyRouteBothViewports(cdp, '/user/appearance')
      for (const tab of ['cards', 'text', 'seat', 'other', 'colors']) {
        await cdp.clickSelector(`[data-tst="appearance-tab-${tab}"]`)
        await sweepVisibleButtons(cdp, { skipTsts: ['appearance-reset-all'] })
      }
      await cdp.clickSelector('[data-tst="appearance-reset-all"]')

      await verifyRouteBothViewports(cdp, '/user/hotkeys')
      await cdp.clickSelector('[data-tst^="hotkey-bind-"]')
      expect(await cdp.eval<boolean>(`Boolean(document.querySelector('[data-tst="hotkey-capture-save"]'))`)).toBe(true)
      await cdp.pressEscape()
      await sweepVisibleButtons(cdp)

      await verifyRouteBothViewports(cdp, '/user/lang')
      await cdp.clickSelector('[data-tst="language-card-en"]')
      expect(await cdp.eval<string>(`document.documentElement.lang`)).toBe('en')
      await cdp.clickSelector('[data-tst="language-card-zh"]')
      expect(await cdp.eval<string>(`document.documentElement.lang`)).toBe('zh-CN')

      // 12. Login (/login)
      await verifyRouteBothViewports(cdp, '/login')
      await cdp.clickSelector('[data-tst="auth-tab-register"]')
      expect(await cdp.eval<boolean>(`Boolean(document.querySelector('[data-tst="register-form"]'))`)).toBe(true)
      await cdp.clickSelector('[data-tst="auth-tab-login"]')
      expect(await cdp.eval<boolean>(`Boolean(document.querySelector('[data-tst="login-form"]'))`)).toBe(true)

      expect(cdp.exceptions).toEqual([])
      expect(cdp.failedRequests).toEqual([])
    },
    60000,
  )
})
