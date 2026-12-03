import * as path from 'node:path'
import { cop } from 'remix/middleware/cop'
import { csp } from 'remix/middleware/csp'
import { render } from 'remix/middleware/render'
import { staticFiles } from 'remix/middleware/static'
import { createRouter, type Middleware, type RouterContext } from 'remix/router'

import analyzeController from './actions/analyze/controller.tsx'
import { createSolverController } from './actions/api/controller.ts'
import rootController from './actions/controller.tsx'
import { createDecisionProfileController } from './actions/decision-profile-api/controller.ts'
import practiceController from './actions/practice/controller.tsx'
import solutionsController from './actions/solutions/controller.tsx'
import studyController from './actions/study/controller.tsx'
import userController from './actions/user/controller.tsx'
import { createWorkbenchApiController } from './actions/workbench-api/controller.ts'
import { pageSettingsProvider } from './shell/render-page.tsx'
import { assets, rootDir } from './assets.ts'
import { createLazySolveCache, type SolveCache } from './data/solve-cache.ts'
import { createDrizzleStorageContext, type IStorageContext } from './data/storage/index.ts'
import { authSessionProvider } from './middleware/auth.ts'
import { securityHeaders } from './middleware/security-headers.ts'
import { routes } from './routes.ts'
import type { AccountService } from './services/account.ts'
import type { AnalysisService } from './services/analysis.ts'
import type { DecisionProfileService } from './services/decision-profile.ts'
import { createAccountService } from './services/implementations/account.ts'
import { createAnalysisService } from './services/implementations/analysis.ts'
import { createDecisionProfileService } from './services/implementations/decision-profile.ts'
import { createPracticeService } from './services/implementations/practice.ts'
import { createSolutionsService } from './services/implementations/solutions.ts'
import { createSolverService } from './services/implementations/solver.ts'
import type { PracticeService } from './services/practice.ts'
import type { SolutionsService } from './services/solutions.ts'
import type { SolverService } from './services/solver.ts'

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
  storage?: IStorageContext
  services?: {
    account?: AccountService
    analysis?: AnalysisService
    decisionProfile?: DecisionProfileService
    practice?: PracticeService
    solutions?: SolutionsService
    solver?: SolverService
  }
}

export const defaultSolveCache = createLazySolveCache()

let lazyDefaultStorage: IStorageContext | undefined
export const defaultStorage: IStorageContext = new Proxy({} as IStorageContext, {
  get(_target, prop, receiver) {
    if (prop === 'close') {
      return () => {
        lazyDefaultStorage?.close()
        lazyDefaultStorage = undefined
      }
    }
    if (!lazyDefaultStorage) {
      lazyDefaultStorage = createDrizzleStorageContext({
        workbenchDbPath: process.env.RW_WORKBENCH_DB ?? path.join(rootDir, 'data', 'workbench.sqlite'),
        gtoDbPath: process.env.RW_GTO_DB ?? path.join(rootDir, 'data', 'gto-library.sqlite'),
        readonlyGto: true,
        migrateLegacyGto: true,
        seedDefaults: true,
      })
    }
    return Reflect.get(lazyDefaultStorage, prop, receiver)
  },
})

export function createAppRouter(options: AppRouterOptions = {}) {
  const appStorage = options.storage ?? defaultStorage
  const overrides = options.services
  const services = {
    account: overrides?.account ?? createAccountService(appStorage),
    analysis: overrides?.analysis ?? createAnalysisService(appStorage),
    decisionProfile: overrides?.decisionProfile ?? createDecisionProfileService(appStorage),
    practice: overrides?.practice ?? createPracticeService(appStorage),
    solutions: overrides?.solutions ?? createSolutionsService(appStorage),
    solver: overrides?.solver ?? createSolverService(options.solveCache ?? defaultSolveCache),
  }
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
          scriptSrc: ["'self'", `'nonce-${nonce}'`, "'wasm-unsafe-eval'", "'report-sample'"],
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
      authSessionProvider(services.account),
      pageSettingsProvider(services.account),
      render({ assets }),
    ],
  })

  instance.map(routes, rootController)
  instance.map(routes.study, studyController)
  instance.map(routes.solutions, solutionsController)
  instance.map(routes.practice, practiceController)
  instance.map(routes.analyze, analyzeController)
  instance.map(routes.user, userController)
  instance.map(routes.workbenchApi, createWorkbenchApiController(services))
  instance.map(routes.decisionProfileApi, createDecisionProfileController(services.decisionProfile))
  instance.map(routes.api, createSolverController(services.solver))

  return instance
}

export const router = createAppRouter()

export type AppContext = RouterContext<typeof router>

declare module 'remix' {
  interface RouterTypes {
    context: AppContext
  }
}
