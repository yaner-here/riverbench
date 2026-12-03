import type { GradeKind } from '../../../../ui/public/icons.tsx'

export const GRADE_META: Record<GradeKind, { label: string; colorVar: string; textHex: string }> = {
  best: { label: '最佳移动', colorVar: 'var(--app-clr-best_move)', textHex: '#82ded1' },
  correct: { label: '正确', colorVar: 'var(--app-clr-correct_move)', textHex: '#77be7e' },
  inaccuracy: { label: '不准确', colorVar: 'var(--app-clr-inaccuracy)', textHex: '#fff176' },
  mistake: { label: '错误', colorVar: 'var(--app-clr-mistake)', textHex: '#ee5b5b' },
  blunder: { label: '巨大错误', colorVar: 'var(--app-clr-blunder)', textHex: '#e72341' },
}
