/**
 * Remix 3 client entry for RiverBench Practice workspace (/practice/:section).
 * Orchestrates Practice Hub, GTO Trainer (with integrated Drills sidebar), Range Builder, Sessions, Stats, and Practiced Hands.
 */
import { clientEntry } from 'remix/component'
import type { Handle } from 'remix/component'
import type { LocaleCode } from '../../../ui/public/i18n.ts'
import { LocaleScope, watchLocale } from '../../../ui/public/locale-scope.tsx'

import { PracticeHandsView } from './practice-hands.tsx'
import { PracticeHubView } from './practice-hub.tsx'
import { PracticeRangeBuilderView } from './practice-range-builder.tsx'
import { PracticeSessionDetailView } from './practice-session-detail.tsx'
import { PracticeSessionsView } from './practice-sessions.tsx'
import { PracticeStatsView } from './practice-stats.tsx'
import { PracticeTrainerView } from './practice-trainer.tsx'
import type { PracticeSub } from './practice-types.ts'

export type PracticeViewSub = PracticeSub | 'session-detail'

function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

export function extractPracticeSessionId(subpage?: string): string | null {
  if (!subpage) return null
  const clean = subpage.replace(/^\/+|\/+$/g, '')
  if (clean.startsWith('practice/sessions/')) {
    const rest = clean.slice('practice/sessions/'.length)
    return rest ? safeDecode(rest) : null
  }
  if (clean.startsWith('sessions/')) {
    const rest = clean.slice('sessions/'.length)
    return rest ? safeDecode(rest) : null
  }
  return null
}

export function normalizePracticeSub(subpage?: string): PracticeViewSub {
  if (extractPracticeSessionId(subpage)) return 'session-detail'
  const s = subpage ?? 'play'
  if (s === 'trainer' || s === 'connected' || s === 'drills') return 'trainer'
  if (s === 'range' || s === 'range-builder') return 'range-builder'
  if (s === 'sessions' || s === 'tree-history') return 'sessions'
  if (s === 'stats' || s === 'hands') return s
  return 'play'
}

export const PracticePage = clientEntry(
  import.meta.url,
  function PracticePage(handle: Handle<{ active?: boolean; subpage?: string; initialLocale?: LocaleCode }>) {
    const locale = watchLocale(handle, handle.props.initialLocale)
    let clientSub: PracticeViewSub | null = null
    let clientQuery = ''
    let clientSessionId: string | null = null
    let lastPropSub: string | undefined = handle.props.subpage

    const navigate = (sub: PracticeSub, query = '', sessionId = '') => {
      clientSub = sessionId ? 'session-detail' : sub
      clientQuery = query
      clientSessionId = sessionId || null
      if (typeof window !== 'undefined') {
        const nextUrl = sessionId
          ? `/practice/sessions/${encodeURIComponent(sessionId)}${query ? `?${query}` : ''}`
          : `/practice/${sub}${query ? `?${query}` : ''}`
        window.history.pushState(null, '', nextUrl)
      }
      void handle.update()
    }

    handle.queueTask(() => {
      if (handle.signal.aborted) return
      if (typeof window !== 'undefined') {
        const nextQuery = window.location.search.replace(/^\?/, '')
        const pathSessionId = extractPracticeSessionId(window.location.pathname)
        let changed = false
        if (nextQuery !== clientQuery) {
          clientQuery = nextQuery
          changed = true
        }
        if (pathSessionId && pathSessionId !== extractPracticeSessionId(handle.props.subpage)) {
          clientSub = 'session-detail'
          clientSessionId = pathSessionId
          changed = true
        }
        if (changed) void handle.update()
      }
      const onPopState = () => {
        if (typeof window === 'undefined') return
        const pathSessionId = extractPracticeSessionId(window.location.pathname)
        const parts = window.location.pathname.split('/').filter(Boolean)
        if (parts[0] === 'practice') {
          if (pathSessionId) {
            clientSub = 'session-detail'
            clientSessionId = pathSessionId
          } else {
            clientSub = normalizePracticeSub(parts[1])
            clientSessionId = null
          }
          clientQuery = window.location.search.replace(/^\?/, '')
          void handle.update()
        }
      }
      window.addEventListener('popstate', onPopState, { signal: handle.signal })
    })

    function renderWorkspace() {
      if (handle.props.subpage !== lastPropSub) {
        lastPropSub = handle.props.subpage
        clientSub = null
        clientSessionId = null
      }
      const propSessionId = extractPracticeSessionId(handle.props.subpage)
      const sub = clientSub ?? normalizePracticeSub(handle.props.subpage)
      const activeSessionId =
        clientSub === 'session-detail'
          ? (clientSessionId ?? propSessionId ?? '')
          : clientSub === null
            ? (propSessionId ?? '')
            : ''

      switch (sub) {
        case 'play':
          return <PracticeHubView onNavigate={navigate} />
        case 'trainer':
          return <PracticeTrainerView initialQuery={clientQuery} onNavigate={navigate} />
        case 'range-builder':
          return <PracticeRangeBuilderView onNavigate={navigate} />
        case 'sessions':
          return <PracticeSessionsView onNavigate={navigate} />
        case 'session-detail':
          return (
            <PracticeSessionDetailView
              key={activeSessionId}
              sessionId={activeSessionId}
              initialQuery={clientQuery}
              onNavigate={navigate}
            />
          )
        case 'stats':
          return <PracticeStatsView onNavigate={navigate} />
        case 'hands':
          return <PracticeHandsView initialQuery={clientQuery} onNavigate={navigate} />
      }
    }
    return () => <LocaleScope locale={locale()}>{renderWorkspace()}</LocaleScope>
  },
)
