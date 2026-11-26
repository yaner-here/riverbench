/* SVG sprite-backed icons, brand marks, suit sprites & grade badges sourced from /svg/icons.svg */
import type { Handle } from 'remix/component'

export const ICON_SPRITE_HREF = '/svg/icons.svg'

export function SuitSpriteDefs() {
  return () => null
}

export function RiverWordmarkSvg() {
  return () => (
    <svg
      width="115"
      height="24"
      viewBox="0 0 115 24"
      class="text-[var(--clr-primary,#82ded1)]"
      aria-hidden="true"
    >
      <use href={`${ICON_SPRITE_HREF}#logo-workbench-wordmark`} />
    </svg>
  )
}

export function RiverToolsLogoSvg() {
  return () => (
    <svg
      width="148"
      height="24"
      viewBox="0 0 148 24"
      class="text-[var(--clr-primary,#82ded1)]"
      aria-hidden="true"
    >
      <use href={`${ICON_SPRITE_HREF}#logo-river-tools`} />
    </svg>
  )
}

export type IconName =
  | 'study'
  | 'reports'
  | 'plans'
  | 'coaching'
  | 'spot'
  | 'trainer'
  | 'range'
  | 'sessions'
  | 'stats'
  | 'drills'
  | 'hands'
  | 'uploads'
  | 'results'
  | 'gtoReports'
  | 'custom'
  | 'deals'
  | 'upload'
  | 'expand'
  | 'compress'
  | 'help'
  | 'account'
  | 'subscription'
  | 'settings'
  | 'appearance'
  | 'hotkeys'
  | 'insider'
  | 'lang'
  | 'logout'
  | 'chevronDown'
  | 'chevronRight'
  | 'discord'
  | 'chat'
  | 'suggest'
  | 'mail'
  | 'close'
  | 'edit'
  | 'search'
  | 'filter'
  | 'play'
  | 'star'
  | 'check'

const CUSTOM_ICON_VIEWBOX: Partial<Record<IconName, string>> = {
  spot: '0 0 30 27',
  trainer: '0 0.364 24 23.273',
  drills: '0 0.364 24 23.273',
  hands: '-0.84 -0.437 25.661 24.884',
}

export function WorkbenchIcon(handle: Handle<{ name: IconName; class?: string }>) {
  return () => {
    const { name, class: className } = handle.props
    const viewBox = CUSTOM_ICON_VIEWBOX[name] ?? '0 0 24 24'
    return (
      <svg aria-hidden="true" class={className} viewBox={viewBox}>
        <use href={`${ICON_SPRITE_HREF}#icon-${name}`} />
      </svg>
    )
  }
}

export function CardMini(handle: Handle<{ rank: string; suit: 's' | 'h' | 'd' | 'c'; tall?: boolean }>) {
  return () => {
    const { rank, suit, tall = false } = handle.props
    return (
      <span class={tall ? 'rw-card-tall' : 'rw-card-mini'} data-suit={suit}>
        <span>{rank}</span>
        <svg width={tall ? '11' : '9'} height={tall ? '14' : '11'} viewBox="0 0 12 16" aria-hidden="true">
          <use href={`${ICON_SPRITE_HREF}#rw-suit-${suit}`} />
        </svg>
      </span>
    )
  }
}

export type GradeKind = 'best' | 'correct' | 'inaccuracy' | 'mistake' | 'blunder'

const GRADE_COLOR_CLASSES: Record<GradeKind, string> = {
  best: 'text-[var(--app-clr-best_move)]',
  correct: 'text-[var(--app-clr-correct_move)]',
  inaccuracy: 'text-[#fff176]',
  mistake: 'text-[#f44336]',
  blunder: 'text-[#e72341]',
}

export function GradeBadgeIcon(handle: Handle<{ grade: GradeKind }>) {
  return () => {
    const { grade } = handle.props
    const symbolId =
      grade === 'best' || grade === 'correct' || grade === 'blunder' ? `grade-${grade}` : 'grade-alert'
    return (
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        class={GRADE_COLOR_CLASSES[grade]}
      >
        <use href={`${ICON_SPRITE_HREF}#${symbolId}`} />
      </svg>
    )
  }
}
