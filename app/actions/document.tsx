import type { ScriptEntry } from 'remix/assets'
import type { Handle } from 'remix/component'
import { ImportMap } from 'remix/component/server'

import { WorkbenchGuide } from '../ui/guide.tsx'
import { guides, isGuideGroup } from '../ui/public/guide-content.ts'
import { SuitSpriteDefs } from '../ui/public/icons.tsx'
import { WorkbenchNavigation, type WorkbenchPage } from '../ui/public/navigation.tsx'
import { AnalyzePage } from './analyze/page.tsx'
import { DashboardView } from './dashboard-page.tsx'
import { WorkbenchPlay } from './play-page.tsx'
import { PracticePage } from './practice/page.tsx'
import { StudyPage } from './study/page.tsx'
import { ToolsPage, type ToolsState } from './tools/page.tsx'
import { UserPage } from './user/page.tsx'

export type { WorkbenchPage }

export interface DocumentProps {
  page?: WorkbenchPage
  subpage?: string
  styles?: string
  cfrWorkerHref?: string
  scriptEntry?: ScriptEntry
  nonce?: string
  toolsState?: ToolsState
}

const titles: Record<WorkbenchPage, string> = {
  dashboard: 'Dashboard',
  play: 'Play',
  study: 'Solutions',
  practice: 'Practice',
  analyze: 'Analyze',
  user: 'Settings',
  tools: 'Tools',
}

export function Document(handle: Handle<DocumentProps>) {
  return () => {
    const {
      page = 'dashboard',
      subpage = '',
      styles = '/assets/app/ui/public/styles/workbench.css',
      cfrWorkerHref = '/assets/app/data/public/cfr-worker.ts',
      nonce,
      scriptEntry,
      toolsState,
    } = handle.props
    const guide = subpage === 'guide' && isGuideGroup(page) ? page : null

    return (
      <html lang="zh-CN">
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width,initial-scale=1" />
          <meta name="description" content="RiverBench 本地扑克工作台 · 基于 Remix 3 + Bun 构建。" />
          <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
          <title>{(guide ? guides[guide].title : titles[page]) + ' - River Workbench'}</title>
          <meta name="rw-cfr-worker" content={cfrWorkerHref} />
          <link rel="stylesheet" href={styles} />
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
        <body class="rw-app-shell min-h-screen" data-initial-page={page} data-initial-subpage={subpage}>
          <SuitSpriteDefs />
          <WorkbenchNavigation page={page} subpage={subpage} />
          <main class="rw-main min-w-0">
            {guide ? (
              <WorkbenchGuide active={guide} />
            ) : page === 'dashboard' ? (
              <DashboardView />
            ) : page === 'play' ? (
              <WorkbenchPlay />
            ) : page === 'study' ? (
              <StudyPage active subpage={subpage} />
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
          <footer class="rw-status-footer rw-focus-hide">
            <span>River Workbench UI Parity · River Workbench Remix 3 + Bun</span>
            <span>仅复刻前端视觉与界面交互，未接入账号/计费/云端 solver API。</span>
          </footer>
        </body>
      </html>
    )
  }
}

export { Document as WorkbenchDocument }
