import type { ScriptEntry } from 'remix/assets'
import type { Handle } from 'remix/component'
import { ImportMap } from 'remix/component/server'

import type { PublicUser } from '../data/storage/interfaces.ts'
import { WorkbenchGuide } from '../ui/guide.tsx'
import { guides, isGuideGroup } from '../ui/public/guide-content.ts'
import { WorkbenchNavigation, type WorkbenchPage } from '../ui/public/navigation.tsx'
import { AnalyzePage } from './analyze/page.tsx'
import { DashboardView } from './dashboard-page.tsx'
import { LoginPage } from './login-page.tsx'
import { WorkbenchPlay } from './play-page.tsx'
import { PracticePage } from './practice/page.tsx'
import { StudyPage } from './study/page.tsx'
import type { StudyTabs, StudyUrlParams } from './study/public/study-types.ts'
import { ToolsPage, type ToolsState } from './tools/page.tsx'
import { UserPage } from './user/page.tsx'

export type { WorkbenchPage }

export interface DocumentProps {
  page?: WorkbenchPage
  subpage?: string
  styles?: string
  cfrWorkerHref?: string
  gtoWasmHref?: string
  scriptEntry?: ScriptEntry
  nonce?: string
  toolsState?: ToolsState
  studyTabs?: StudyTabs
  studyInitialPreflop?: StudyUrlParams
  currentUser?: PublicUser | null
}

const titles: Record<WorkbenchPage, string> = {
  dashboard: 'Dashboard',
  play: 'Play',
  study: 'Solutions',
  practice: 'Practice',
  analyze: 'Analyze',
  user: 'Settings',
  tools: 'Tools',
  login: 'Sign In',
}

const SPECULATION_RULES_JSON = JSON.stringify({
  tag: 'riverbench-nav-prefetch',
  prefetch: [
    {
      where: {
        and: [
          { href_matches: '/*' },
          { not: { href_matches: '/login*' } },
          { not: { href_matches: '/api/*' } },
          { not: { href_matches: '/auth/*' } },
          { not: { href_matches: '/accounts/*' } },
          { not: { href_matches: '/hand-history/*' } },
          { not: { href_matches: '/poker/*' } },
          { not: { selector_matches: '[rel~=nofollow], .do-not-prefetch' } },
        ],
      },
      eagerness: 'moderate',
    },
  ],
})

export function Document(handle: Handle<DocumentProps>) {
  return () => {
    const {
      page = 'dashboard',
      subpage = '',
      styles = '/assets/app/ui/public/styles/workbench.css',
      cfrWorkerHref = '/assets/app/data/public/cfr-worker.ts',
      gtoWasmHref = '/assets/app/data/public/river-gto.wasm',
      nonce,
      scriptEntry,
      toolsState,
      currentUser = null,
    } = handle.props
    const guide = subpage === 'guide' && isGuideGroup(page) ? page : null

    return (
      <html lang="zh-CN">
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width,initial-scale=1" />
          <meta name="color-scheme" content="dark light" />
          <meta name="text-scale" content="scale" />
          <meta name="description" content="RiverBench · 基于 Remix 3 + Bun 构建的德州扑克 GTO 求解与复盘工作台。" />
          <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
          <title>{(guide ? guides[guide].title : titles[page]) + ' - RiverBench'}</title>
          <meta name="rw-cfr-worker" content={cfrWorkerHref} />
          <meta name="rw-gto-wasm" content={gtoWasmHref} />
          <link rel="stylesheet" href={styles} />
          <script type="speculationrules" nonce={nonce}>
            {SPECULATION_RULES_JSON}
          </script>
          {scriptEntry && (
            <>
              <ImportMap value={scriptEntry.importMap} nonce={nonce} />
              {scriptEntry.preloads.map((href) => (
                <link key={href} rel="modulepreload" href={href} nonce={nonce} />
              ))}
              <script type="module" src={scriptEntry.href} nonce={nonce}></script>
            </>
          )}
        </head>
        <body
          class="rw-app-shell min-h-screen"
          data-initial-page={page}
          data-initial-subpage={subpage}
          data-user-email={currentUser?.email ?? ''}
          data-user-tier={currentUser?.subscriptionTier ?? ''}
        >
          {page !== 'login' && <WorkbenchNavigation page={page} subpage={subpage} />}
          <main class="rw-main min-w-0">
            {guide ? (
              <WorkbenchGuide active={guide} />
            ) : page === 'login' ? (
              <LoginPage mode={subpage === 'register' ? 'register' : 'login'} />
            ) : page === 'dashboard' ? (
              <DashboardView />
            ) : page === 'play' ? (
              <WorkbenchPlay />
            ) : page === 'study' ? (
              <StudyPage active subpage={subpage} initialTabs={handle.props.studyTabs} initialPreflop={handle.props.studyInitialPreflop} />
            ) : page === 'practice' ? (
              <PracticePage active subpage={subpage} />
            ) : page === 'analyze' ? (
              <AnalyzePage active subpage={subpage} />
            ) : page === 'user' ? (
              <UserPage section={subpage} />
            ) : (
              <ToolsPage active state={toolsState} />
            )}
          </main>
        </body>
      </html>
    )
  }
}

export { Document as WorkbenchDocument }
