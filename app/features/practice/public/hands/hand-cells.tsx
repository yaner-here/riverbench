import { on, type Handle } from 'remix/component'
import { GradeBadgeIcon } from '../../../../ui/public/icons.tsx'
import { practiceCopy } from '../copy.ts'
import type { PracticeHandItem } from '../types.ts'
import { GRADE_META } from './grades.ts'

export function HandStarButton(handle: Handle<{ starred: boolean; onToggle: () => void }>) {
  return () => {
    const { starred, onToggle } = handle.props
    const { text } = practiceCopy(handle)
    return (
      <button type="button" aria-pressed={starred}
        aria-label={starred ? text('取消收藏', 'Unstar hand') : text('收藏对局', 'Star hand')}
        class={`text-[15px] ${starred ? 'text-[var(--clr-yellow)]' : 'text-text-secondary'}`}
        mix={on('click', (event) => {
          event.stopPropagation()
          onToggle()
        })}>
        {starred ? '★' : '☆'}
      </button>
    )
  }
}

export function HandGradeCell(handle: Handle<Pick<PracticeHandItem, 'status' | 'grade'>>) {
  return () => {
    const { status, grade } = handle.props
    const copy = practiceCopy(handle)
    return (
      <td>
        <div class="flex flex-col gap-1">
          <span class="text-text-secondary">{copy.handStatus(status)}</span>
          {grade ? (
            <span class="inline-flex items-center gap-1.5">
              <GradeBadgeIcon grade={grade} />
              <span style={{ color: GRADE_META[grade].colorVar }}>{copy.grade(grade)}</span>
            </span>
          ) : null}
        </div>
      </td>
    )
  }
}
