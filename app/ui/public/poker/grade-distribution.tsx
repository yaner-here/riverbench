import type { Handle, RemixNode } from 'remix/component'
import { GradeBadgeIcon, type GradeKind } from '../icons.tsx'

export const gradeOrder = ['best', 'correct', 'inaccuracy', 'mistake', 'blunder'] as const

const colors: Record<GradeKind, string> = {
  best: 'var(--app-clr-best_move)',
  correct: 'var(--app-clr-correct_move)',
  inaccuracy: 'var(--app-clr-inaccuracy)',
  mistake: 'var(--app-clr-mistake)',
  blunder: 'var(--app-clr-blunder)',
}

type GradeBarProps = {
  label: string
  percent: (grade: GradeKind) => number | string | null
  title?: (grade: GradeKind) => string
  empty?: boolean
  class?: string
}

export function GradeDistributionBar(handle: Handle<GradeBarProps>) {
  return () => {
    const { label, percent, title, empty, class: className } = handle.props
    return (
      <div class={['rw-grade-bar', className].filter(Boolean).join(' ')} aria-label={label}>
        {empty ? <span class="w-full bg-white/[0.06]" /> : gradeOrder.map((grade) => (
          <span key={grade} title={title?.(grade)}
            style={{ width: `${percent(grade) ?? 0}%`, background: colors[grade] }} />
        ))}
      </div>
    )
  }
}

type GradeLegendProps = {
  label: (grade: GradeKind) => string
  renderValue: (grade: GradeKind) => RemixNode
}

export function GradeDistributionLegend(handle: Handle<GradeLegendProps>) {
  return () => (
    <div class="grid grid-cols-2 sm:grid-cols-5 gap-2 tabular-nums">
      {gradeOrder.map((grade) => (
        <div key={grade} class="rw-surface-2 rounded-lg p-2.5 flex items-center justify-between gap-2 text-[12px]">
          <span class="inline-flex items-center gap-1.5">
            <GradeBadgeIcon grade={grade} />
            <span>{handle.props.label(grade)}</span>
          </span>
          <strong style={{ color: colors[grade] }}>{handle.props.renderValue(grade)}</strong>
        </div>
      ))}
    </div>
  )
}
