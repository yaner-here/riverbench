import { on, type Handle } from 'remix/component'
import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { studyCopy } from './study-copy.ts'
import { STUDY_STREETS, type StudyStreet } from './study-solver-settings.ts'

export function StudyStreetTabs(handle: Handle<{
  idPrefix: string
  label: string
  selected: StudyStreet
  onSelect: (street: StudyStreet) => void
}>) {
  return () => {
    const copy = studyCopy(getUiLocale(handle))
    const { idPrefix, label, selected, onSelect } = handle.props
    return (
      <div class="rw-study-street-tabs" role="tablist" aria-label={label} mix={on('keydown', (event) => {
        const count = STUDY_STREETS.length
        const current = STUDY_STREETS.indexOf(selected)
        const index = event.key === 'Home' ? 0 : event.key === 'End' ? count - 1
          : event.key === 'ArrowLeft' ? (current + count - 1) % count
            : event.key === 'ArrowRight' ? (current + 1) % count : -1
        const street = STUDY_STREETS[index]
        if (!street) return
        event.preventDefault()
        onSelect(street)
        event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[index]?.focus()
      })}>
        {STUDY_STREETS.map((street) => (
          <button key={street} id={`${idPrefix}-tab-${street}`} type="button" role="tab" class="rw-study-street-tab"
            aria-selected={selected === street} tabIndex={selected === street ? 0 : -1}
            mix={on('click', () => onSelect(street))}>
            {copy.streets[street]}
          </button>
        ))}
      </div>
    )
  }
}
