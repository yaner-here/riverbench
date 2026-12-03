import { on, type Handle } from 'remix/component'
import { practiceCopy } from './copy.ts'

type RecordsView = 'hands' | 'sessions'

export function PracticeRecordsNav(handle: Handle<{
  active: RecordsView
  onNavigate?: (view: RecordsView) => void
}>) {
  return () => {
    const { text } = practiceCopy(handle)
    const { active, onNavigate } = handle.props
    return (
      <nav class="rw-toggle-group" aria-label={text('对局集与对局视图切换', 'Toggle between sessions and hands')}
        data-tst="practice-records-switcher">
        {(['sessions', 'hands'] as const).map((view) => (
          <a key={view} href={`/practice/${view}`} class="rw-toggle-btn" data-tst={`switch-to-${view}`}
            aria-current={view === active ? 'page' : undefined}
            mix={on('click', (event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
              if (view === active || onNavigate) event.preventDefault()
              if (view !== active) onNavigate?.(view)
            })}>
            {view === 'sessions' ? text('对局集', 'Sessions') : text('全部对局', 'All hands')}
          </a>
        ))}
      </nav>
    )
  }
}
