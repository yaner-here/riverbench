import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export interface RectBox {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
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

export function findBrowserExecutable(): string | null {
  for (const candidate of BROWSER_CANDIDATES) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

export async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

export class CdpSession {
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

export async function launchBrowserAndConnect(executablePath: string): Promise<{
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
