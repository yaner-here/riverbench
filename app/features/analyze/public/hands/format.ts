import type { HandHistoryRecord } from '../../../../data/public/hand-history-types.ts'
import type { GradeKind } from '../../../../ui/public/icons.tsx'

export function gradeLabel(grade: HandHistoryRecord['gtoResult']): string {
  switch (grade) {
    case 'best':
      return '最佳行动'
    case 'correct':
      return '正确行动'
    case 'inaccuracy':
      return '存疑超低频行动'
    case 'mistake':
      return '错误行动'
    case 'blunder':
      return '巨大错误'
    default:
      return '未解算'
  }
}

export function toGradeBadgeKind(grade: HandHistoryRecord['gtoResult']): GradeKind {
  return grade === 'unsolved' ? 'inaccuracy' : grade
}

export function formatHandDate(ts: number): string {
  const d = new Date(ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}/${m}/${day}`
}
