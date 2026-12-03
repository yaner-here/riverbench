export function isCfrAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError'
}

function makeAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('CFR solve aborted', 'AbortError')
  }
  const err = new Error('CFR solve aborted')
  err.name = 'AbortError'
  return err
}

export function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

export function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw makeAbortError()
}

export const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())
