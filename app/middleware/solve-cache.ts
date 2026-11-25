import * as path from 'node:path'
import { createContextKey, type Middleware } from 'remix/router'

import { rootDir } from '../assets.ts'
import { createSolveCache, type SolveCache } from '../data/solve-cache.ts'

export const SolveCacheKey = createContextKey<SolveCache>()

export function createLazySolveCache(dbPath?: string): SolveCache {
  let inner: SolveCache | undefined
  function ensure() {
    if (!inner) {
      inner = createSolveCache(dbPath ?? process.env.GTO_DB ?? path.join(rootDir, 'research.sqlite'))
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
