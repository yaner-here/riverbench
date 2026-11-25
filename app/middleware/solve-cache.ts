import { createContextKey, type Middleware } from 'remix/router'

import { createSolveCache, type SolveCache } from '../data/solve-cache.ts'

export const SolveCacheKey = createContextKey<SolveCache>()

export function createLazySolveCache(dbPath?: string): SolveCache {
  let inner: SolveCache | undefined
  function ensure() {
    if (!inner) {
      const explicitDb = dbPath ?? process.env.GTO_DB
      // Requirement A2: Do NOT cache dynamic solves to disk unless GTO_DB is explicitly provided for legacy tests.
      inner = explicitDb
        ? createSolveCache(explicitDb)
        : createSolveCache(':memory:', { maxBytes: 0 })
    }
    return inner
  }
  const wrapper = <C, R>(id: string, cfg: C, run: (cfg: C) => R) => ensure()(id, cfg, run)
  return Object.assign(wrapper, {
    close() {
      inner?.close()
      inner = undefined
    },
  })
}

export function solveCache(store: SolveCache): Middleware<{
  key: typeof SolveCacheKey
  value: SolveCache
}> {
  return (context, next) => {
    context.set(SolveCacheKey, store)
    return next()
  }
}
