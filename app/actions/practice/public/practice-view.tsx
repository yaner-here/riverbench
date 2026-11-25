/**
 * Remix 3 client entry for River Workbench Practice workspace (/practice/:section).
 * Orchestrates Practice Hub, GTO Trainer, Range Builder, Drills, Sessions, Stats, and Practiced Hands.
 */
import { clientEntry } from 'remix/component'
import type { Handle } from 'remix/component'

import { PracticeDrillsView } from './practice-drills.tsx'
import { PracticeHandsView } from './practice-hands.tsx'
import { PracticeHubView } from './practice-hub.tsx'
import { PracticeRangeBuilderView } from './practice-range-builder.tsx'
import { PracticeSessionsView } from './practice-sessions.tsx'
import { PracticeStatsView } from './practice-stats.tsx'
import { PracticeTrainerView } from './practice-trainer.tsx'
import type { PracticeSub } from './practice-types.ts'

export function normalizePracticeSub(subpage?: string): PracticeSub {
  const s = subpage ?? 'play'
  if (s === 'trainer' || s === 'connected') return 'trainer'
  if (s === 'range' || s === 'range-builder') return 'range-builder'
  if (s === 'sessions' || s === 'tree-history') return 'sessions'
  if (s === 'stats' || s === 'drills' || s === 'hands') return s
  return 'play'
}

export const PracticePage = clientEntry(
  import.meta.url,
  function PracticePage(handle: Handle<{ active?: boolean; subpage?: string }>) {
    let clientSub: PracticeSub | null = null
    let clientQuery = ''
    let lastPropSub: string | undefined = handle.props.subpage

    const navigate = (sub: PracticeSub, query = '') => {
      clientSub = sub
      clientQuery = query
      if (typeof window !== 'undefined') {
        const nextUrl = `/practice/${sub}${query ? `?${query}` : ''}`
        window.history.pushState(null, '', nextUrl)
      }
      void handle.update()
    }

    handle.queueTask(() => {
      if (handle.signal.aborted) return
      clientQuery = typeof window !== 'undefined' ? window.location.search.replace(/^\?/, '') : ''
      const onPopState = () => {
        if (typeof window === 'undefined') return
        const parts = window.location.pathname.split('/').filter(Boolean)
        if (parts[0] === 'practice') {
          clientSub = normalizePracticeSub(parts[1])
          clientQuery = window.location.search.replace(/^\?/, '')
          void handle.update()
        }
      }
      window.addEventListener('popstate', onPopState, { signal: handle.signal })
    })

    return () => {
      if (handle.props.subpage !== lastPropSub) {
        lastPropSub = handle.props.subpage
        clientSub = null
      }
      const sub = clientSub ?? normalizePracticeSub(handle.props.subpage)

      switch (sub) {
        case 'play':
          return <PracticeHubView onNavigate={navigate} />
        case 'trainer':
          return <PracticeTrainerView initialQuery={clientQuery} onNavigate={navigate} />
        case 'range-builder':
          return <PracticeRangeBuilderView onNavigate={navigate} />
        case 'drills':
          return (
            <PracticeDrillsView
              onNavigate={navigate}
              onStartDrill={(drill) => navigate('trainer', `drillId=${encodeURIComponent(drill.id)}`)}
            />
          )
        case 'sessions':
          return <PracticeSessionsView onNavigate={navigate} />
        case 'stats':
          return <PracticeStatsView onNavigate={navigate} />
        case 'hands':
          return <PracticeHandsView initialQuery={clientQuery} onNavigate={navigate} />
      }
    }
  },
)
