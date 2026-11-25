import * as path from 'node:path'
import { cop } from 'remix/middleware/cop'
import { csp } from 'remix/middleware/csp'
import { render } from 'remix/middleware/render'
import { staticFiles } from 'remix/middleware/static'
import { createRouter, type Middleware, type RouterContext } from 'remix/router'

import analyzeController from './actions/analyze/controller.tsx'
import apiController from './actions/api/controller.ts'
import rootController from './actions/controller.tsx'
import practiceController from './actions/practice/controller.tsx'
import studyController from './actions/study/controller.tsx'
import toolsController from './actions/tools/controller.tsx'
import userController from './actions/user/controller.tsx'
import { assets, rootDir } from './assets.ts'
import type { SolveCache } from './data/solve-cache.ts'
import { securityHeaders } from './middleware/security-headers.ts'
import { createLazySolveCache, solveCache } from './middleware/solve-cache.ts'
import { routes } from './routes.ts'

const denyCrossOrigin = () =>
  Response.json({ error: '拒绝跨站请求。' }, { status: 403, headers: { 'Cache-Control': 'no-store' } })

function strictSameOrigin(): Middleware {
  return (context, next) => {
    const method = context.request.method.toUpperCase()
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      const origin = context.headers.get('origin')
      if (origin && origin !== context.url.origin) return denyCrossOrigin()
    }
    return next()
  }
}

export interface AppRouterOptions {
  solveCache?: SolveCache
}

export const defaultSolveCache = createLazySolveCache()

export function createAppRouter(options: AppRouterOptions = {}) {
  const store = options.solveCache ?? defaultSolveCache
  const instance = createRouter({
    middleware: [
      securityHeaders(),
      staticFiles(path.join(rootDir, 'public'), {
        index: false,
        filter: (filePath) => !filePath.split('/').some((segment) => segment.startsWith('.')),
      }),
      cop({ onDeny: denyCrossOrigin }),
      strictSameOrigin(),
      csp({
        policy: ({ nonce }) => ({
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", `'nonce-${nonce}'`],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          fontSrc: ["'self'"],
          connectSrc: ["'self'"],
          workerSrc: ["'self'"],
          frameAncestors: ["'none'"],
          objectSrc: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'self'"],
        }),
      }),
      solveCache(store),
      render({ assets }),
    ],
  })

  instance.map(routes, rootController)
  instance.map(routes.study, studyController)
  instance.map(routes.practice, practiceController)
  instance.map(routes.analyze, analyzeController)
  instance.map(routes.user, userController)
  instance.map(routes.tools, toolsController)
  instance.map(routes.api, apiController)

  return instance
}

export const router = createAppRouter()

export type AppContext = RouterContext<typeof router>

declare module 'remix' {
  interface RouterTypes {
    context: AppContext
  }
}
