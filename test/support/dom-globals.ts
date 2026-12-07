export function installDomGlobals() {
  const store = new Map<string, string>()
  const cssProps = new Map<string, string>()
  const attrs = new Map<string, string>()
  const dispatched: Array<{ type: string; detail: unknown }> = []
  const listeners = new Map<string, Set<EventListener>>()
  const fetchCalls: Array<{ url: string; method: string; body: string }> = []

  const prevWindow = (globalThis as Record<string, unknown>).window
  const prevDoc = (globalThis as Record<string, unknown>).document
  const prevFetch = globalThis.fetch

  const doc = {
    documentElement: {
      lang: 'zh-CN',
      style: {
        colorScheme: 'dark',
        setProperty: (k: string, v: string) => cssProps.set(k, v),
        removeProperty: (k: string) => cssProps.delete(k),
      },
      setAttribute: (k: string, v: string) => attrs.set(k, v),
    },
    body: {
      dataset: { initialPage: 'study', focusMode: 'false' } as Record<string, string>,
    },
    addEventListener: (type: string, cb: EventListener) => {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(cb)
    },
    removeEventListener: (type: string, cb: EventListener) => {
      listeners.get(type)?.delete(cb)
    },
    querySelectorAll: () => [],
  }

  const win = {
    location: { pathname: '/study/strategy' },
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    },
    dispatchEvent: (ev: Event) => {
      const ce = ev as CustomEvent
      dispatched.push({ type: ev.type, detail: ce.detail })
      return true
    },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }

  ;(globalThis as Record<string, unknown>).document = doc
  ;(globalThis as Record<string, unknown>).window = win
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    fetchCalls.push({
      url: String(input),
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? init.body : '',
    })
    return new Response(JSON.stringify({ ok: true }), { status: 200 })
  }) as unknown as typeof fetch

  return {
    store,
    cssProps,
    attrs,
    dispatched,
    listeners,
    fetchCalls,
    doc,
    restore() {
      ;(globalThis as Record<string, unknown>).window = prevWindow
      ;(globalThis as Record<string, unknown>).document = prevDoc
      globalThis.fetch = prevFetch
    },
  }
}
