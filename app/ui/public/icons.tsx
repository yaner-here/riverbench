/* Individual standalone @tabler/icons SVGs, brand marks, poker suits & grade badges under /svg/ */
import type { Handle } from 'remix/component'

/** @deprecated Legacy reference kept for settings compatibility; icons now load standalone /svg/icon-*.svg files */
export const ICON_SPRITE_HREF = '/svg'

export function SuitSpriteDefs() {
  return () => null
}

export function RiverWordmarkSvg() {
  return () => (
    <img
      src="/svg/logo-river-wordmark.svg"
      width="115"
      height="24"
      alt=""
      aria-hidden="true"
      class="h-6 w-[115px] shrink-0"
    />
  )
}

export function RiverToolsLogoSvg() {
  return () => (
    <img
      src="/svg/logo-river-tools.svg"
      width="148"
      height="24"
      alt=""
      aria-hidden="true"
      class="h-6 w-[148px] shrink-0"
    />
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

export const ICON_NAMES: ReadonlyArray<IconName> = [
  'study',
  'reports',
  'plans',
  'coaching',
  'spot',
  'trainer',
  'range',
  'sessions',
  'stats',
  'drills',
  'hands',
  'uploads',
  'results',
  'gtoReports',
  'custom',
  'deals',
  'upload',
  'expand',
  'compress',
  'help',
  'account',
  'subscription',
  'settings',
  'appearance',
  'hotkeys',
  'insider',
  'lang',
  'logout',
  'chevronDown',
  'chevronRight',
  'discord',
  'chat',
  'suggest',
  'mail',
  'close',
  'edit',
  'search',
  'filter',
  'play',
  'star',
  'check',
]

export function WorkbenchIcon(handle: Handle<{ name: IconName; class?: string }>) {
  return () => {
    const { name, class: className } = handle.props
    const maskUrl = `url(/svg/icon-${name}.svg)`
    const cls = className ? `rw-svg-icon ${className}` : 'rw-svg-icon'
    return (
      <span
        aria-hidden="true"
        class={cls}
        style={{
          WebkitMaskImage: maskUrl,
          maskImage: maskUrl,
        }}
      />
    )
  }
}

export function CardMini(handle: Handle<{ rank: string; suit: 's' | 'h' | 'd' | 'c'; tall?: boolean }>) {
  return () => {
    const { rank, suit, tall = false } = handle.props
    const maskUrl = `url(/svg/suit-${suit}.svg)`
    const size = tall ? '12px' : '10px'
    return (
      <span class={tall ? 'rw-card-tall' : 'rw-card-mini'} data-suit={suit}>
        <span>{rank}</span>
        <span
          aria-hidden="true"
          class="rw-svg-icon"
          style={{
            width: size,
            height: size,
            WebkitMaskImage: maskUrl,
            maskImage: maskUrl,
          }}
        />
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
    const badgeKey =
      grade === 'best' || grade === 'correct' || grade === 'blunder' ? grade : 'alert'
    const maskUrl = `url(/svg/grade-${badgeKey}.svg)`
    return (
      <span
        aria-hidden="true"
        class={`rw-svg-icon ${GRADE_COLOR_CLASSES[grade]}`}
        style={{
          width: '18px',
          height: '18px',
          WebkitMaskImage: maskUrl,
          maskImage: maskUrl,
        }}
      />
    )
  }
}
