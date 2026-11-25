/* Exact SVG icons, brand marks, suit sprites & grade badges mirrored from River Workbench */
import type { Handle } from 'remix/component'

export function SuitSpriteDefs() {
  return () => (
    <svg aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden">
      <defs>
        <symbol id="rw-suit-s" viewBox="0 0 12 16">
          <path
            d="M.968 8.362c0-2.723 2.806-3.592 5.21-6.379 2.404 2.787 5.21 3.656 5.21 6.38 0 1.686-1.353 2.67-2.635 2.67-1.055 0-1.998-.779-2.397-1.496.029.737.149 1.493.5 2.054.333.533.928.98 1.55 1.131v.295H3.95v-.295c.621-.152 1.217-.598 1.55-1.13.351-.562.471-1.318.5-2.055-.399.717-1.342 1.497-2.397 1.497-1.282 0-2.635-.985-2.635-2.672Z"
            fill="currentColor"
          />
        </symbol>
        <symbol id="rw-suit-h" viewBox="0 0 12 16">
          <path
            d="M.355 5.491c0 2.951 2.971 3.893 5.517 6.913 2.545-3.02 5.517-3.962 5.517-6.913 0-1.828-1.434-2.895-2.79-2.895-1.357 0-2.538 1.246-2.727 2.102-.19-.856-1.37-2.102-2.727-2.102-1.357 0-2.79 1.067-2.79 2.895Z"
            fill="currentColor"
          />
        </symbol>
        <symbol id="rw-suit-d" viewBox="0 0 12 16">
          <path
            d="M10.992 7.375C8.954 9.08 6.886 11.982 6.09 14.118c-.796-2.136-2.864-5.039-4.904-6.743C3.225 5.671 5.293 2.77 6.089.632c.797 2.137 2.865 5.04 4.903 6.743Z"
            fill="currentColor"
          />
        </symbol>
        <symbol id="rw-suit-c" viewBox="0 0 12 16">
          <path
            d="M11.389 8.297a2.668 2.668 0 0 1-5.026 1.257c.037.719.162 1.447.495 1.994.334.549.931 1.01 1.554 1.166v.303H3.945v-.303c.623-.157 1.22-.617 1.554-1.166.333-.547.459-1.275.496-1.994A2.668 2.668 0 0 1 .968 8.297a2.671 2.671 0 0 1 2.67-2.673h.052a2.672 2.672 0 1 1 4.979 0h.05a2.67 2.67 0 0 1 2.67 2.673Z"
            fill="currentColor"
          />
        </symbol>
      </defs>
    </svg>
  )
}

export function RiverWordmarkSvg() {
  return () => <span class="rw-brand-label">RiverBench</span>
}

export function RiverToolsLogoSvg() {
  return () => <span class="rw-brand-label">RiverBench Tools</span>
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

export function WorkbenchIcon(handle: Handle<{ name: IconName; class?: string }>) {
  return () => {
    const { name, class: className } = handle.props
    switch (name) {
      case 'study':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M4.26 10.147a60.438 60.438 0 0 0-.491 6.347A48.62 48.62 0 0 1 12 20.904a48.62 48.62 0 0 1 8.232-4.41 60.46 60.46 0 0 0-.491-6.347m-15.482 0a50.636 50.636 0 0 0-2.658-.813A59.906 59.906 0 0 1 12 3.493a59.903 59.903 0 0 1 10.399 5.84c-.896.248-1.783.52-2.658.814m-15.482 0A50.717 50.717 0 0 1 12 13.489a50.702 50.702 0 0 1 7.74-3.342M6.75 15a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Zm0 0v-3.675A55.378 55.378 0 0 1 12 8.443m-7.007 11.55A5.981 5.981 0 0 0 6.75 15.75v-1.5" />
          </svg>
        )
      case 'reports':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M6 9.602v4.72m3-8.05v4.72M12 3v8.716M3 21l3.163-2.96c.982-.92 2.51-.92 3.493 0s2.51.92 3.493 0L21 10.692m0 0h-3.438m3.438 0v3.218" />
          </svg>
        )
      case 'plans':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25" />
          </svg>
        )
      case 'coaching':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M3.75 3v11.25A2.25 2.25 0 0 0 6 16.5h2.25M3.75 3h-1.5m1.5 0h16.5m0 0h1.5m-1.5 0v11.25A2.25 2.25 0 0 1 18 16.5h-2.25m-7.5 0h7.5m-7.5 0-1 3m8.5-3 1 3m0 0 .5 1.5m-.5-1.5h-9.5m0 0-.5 1.5m.75-9 3-3 2.148 2.148A12.061 12.061 0 0 1 16.5 7.605" />
          </svg>
        )
      case 'spot':
        return (
          <svg aria-hidden="true" class={className} fill="currentColor" viewBox="0 0 30 27">
            <path d="M18 12.15c6.847.694 12 3.722 12 7.35 0 4.142-6.716 7.5-15 7.5S0 23.642 0 19.5c0-3.628 5.153-6.656 12-7.35V17H9.353c-.988 0-1.378 1.28-.559 1.83l5.647 3.795c.338.227.78.227 1.117 0l5.647-3.795c.82-.55.429-1.83-.558-1.83H18zM15 0a3 3 0 0 1 3 3v9.15a30 30 0 0 0-3-.15c-1.027 0-2.03.051-3 .15V3a3 3 0 0 1 3-3" />
          </svg>
        )
      case 'trainer':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.35" viewBox="0 0.364 24 23.273">
            <path d="m7.706 17.685.01-.012.008-.011L9.55 15.12l5.88-.931 2.522 1.852.012.008.012.008c.394.258.9.404 1.428.32a1.937 1.937 0 0 0 1.61-2.216l-.031-.197-.006-.036-.01-.035-1.7-5.66a4.14 4.14 0 0 0-4.658-3.069l-7.067 1.12a4.14 4.14 0 0 0-3.481 4.357l.132 5.909v.036l.007.037.03.196a1.937 1.937 0 0 0 2.217 1.61 2.03 2.03 0 0 0 1.26-.745Z" />
            <path d="M7.925 9.195a.364.364 0 0 0-.718.114l.23 1.45-1.452.23a.364.364 0 1 0 .114.719l1.451-.23.23 1.451a.364.364 0 0 0 .718-.113l-.23-1.452 1.452-.23a.364.364 0 1 0-.114-.718l-1.451.23z" fill="currentColor" stroke="none" />
          </svg>
        )
      case 'range':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M2.25 7.125C2.25 6.504 2.754 6 3.375 6h6c.621 0 1.125.504 1.125 1.125v3.75c0 .621-.504 1.125-1.125 1.125h-6a1.125 1.125 0 0 1-1.125-1.125v-3.75ZM14.25 8.625c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125v8.25c0 .621-.504 1.125-1.125 1.125h-5.25a1.125 1.125 0 0 1-1.125-1.125v-8.25ZM3.75 16.125c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125v2.25c0 .621-.504 1.125-1.125 1.125h-5.25a1.125 1.125 0 0 1-1.125-1.125v-2.25Z" />
          </svg>
        )
      case 'sessions':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M5.625 4.5h12.75a1.875 1.875 0 0 1 0 3.75H5.625a1.875 1.875 0 0 1 0-3.75Z" />
          </svg>
        )
      case 'stats':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M10.5 6a7.5 7.5 0 1 0 7.5 7.5h-7.5V6Z" />
            <path d="M13.5 10.5H21A7.5 7.5 0 0 0 13.5 3v7.5Z" />
          </svg>
        )
      case 'gtoReports':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M7.5 14.25v2.25m3-4.5v4.5m3-6.75v6.75m3-9v9M6 20.25h12A2.25 2.25 0 0 0 20.25 18V6A2.25 2.25 0 0 0 18 3.75H6A2.25 2.25 0 0 0 3.75 6v12A2.25 2.25 0 0 0 6 20.25Z" />
          </svg>
        )
      case 'drills':
        return (
          <svg aria-hidden="true" class={className} fill="currentColor" viewBox="0 0.364 24 23.273">
            <path fill-rule="evenodd" d="M2.727 12a9.273 9.273 0 1 1 18.546 0 9.273 9.273 0 0 1-18.546 0m9.818 8.164V18.4a.545.545 0 0 0-1.09 0v1.764a8.18 8.18 0 0 1-7.619-7.618H5.6a.545.545 0 0 0 0-1.091H3.836a8.18 8.18 0 0 1 7.619-7.619V5.6a.545.545 0 0 0 1.09 0V3.836a8.18 8.18 0 0 1 7.619 7.619H18.4a.545.545 0 0 0 0 1.09h1.764a8.18 8.18 0 0 1-7.619 7.62m-2.484-8.71a.545.545 0 0 0 0 1.092h1.394v1.394a.545.545 0 0 0 1.09 0v-1.394h1.395a.545.545 0 0 0 0-1.091h-1.395V10.06a.545.545 0 0 0-1.09 0v1.394z" />
          </svg>
        )
      case 'hands':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" viewBox="-0.84 -0.437 25.661 24.884">
            <path d="M3.902 8.41c-.383-.917-.069-1.922.702-2.245l6.515-2.723c.771-.323 1.707.16 2.09 1.077l4.629 11.071c.383.917.07 1.922-.702 2.245l-6.515 2.723c-.77.323-1.707-.16-2.09-1.077z" />
            <path d="M15.811 3.475c.664-.077 1.277.5 1.368 1.29l.554 4.769" />
            <path d="M19.583 6.504c.668.145 1.07.905.898 1.7l-1.037 4.79" />
            <path d="m11.752 11.35-.199 1.932-1.564-1.155.198-1.927z" />
          </svg>
        )
      case 'uploads':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M9 3.75H6.912a2.25 2.25 0 0 0-2.15 1.588L2.35 13.177a2.25 2.25 0 0 0-.1.661V18a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18v-4.162c0-.224-.034-.447-.1-.661L19.24 5.338a2.25 2.25 0 0 0-2.15-1.588H15M2.25 13.5h3.86a2.25 2.25 0 0 1 2.012 1.244l.256.512a2.25 2.25 0 0 0 2.013 1.244h3.218a2.25 2.25 0 0 0 2.013-1.244l.256-.512a2.25 2.25 0 0 1 2.013-1.244h3.859M12 3v8.25m0 0-3-3m3 3 3-3" />
          </svg>
        )
      case 'results':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M3 18.923V3.692a.692.692 0 0 1 1.385 0v15.231c0 .383.31.692.692.692h15.23l.072.004a.692.692 0 0 1 0 1.377l-.071.004H5.077A2.08 2.08 0 0 1 3 18.922" fill="currentColor" stroke="none" />
            <path d="M7.615 14.351S9.645 10.456 11 10c1.356-.457 3.783 1 5 .5S19 6 19 6" stroke-width="1.5" />
          </svg>
        )
      case 'custom':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M9.813 15.904 9 18.75l-.813-2.846a4.5 4.5 0 0 0-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 0 0 3.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 0 0 3.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 0 0-3.09 3.09ZM18.259 8.715 18 9.75l-.259-1.035a3.375 3.375 0 0 0-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 0 0 2.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 0 0 2.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 0 0-2.456 2.456Z" />
          </svg>
        )
      case 'deals':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M9 14.25 15 8.25m-4.875.375h.008v.008h-.008v-.008Zm3.75 5.25h.008v.008h-.008v-.008ZM21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
          </svg>
        )
      case 'upload':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5m-13.5-9L12 3m0 0 4.5 4.5M12 3v13.5" />
          </svg>
        )
      case 'expand':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M3.75 3.75v4.5m0-4.5h4.5m-4.5 0L9 9M3.75 20.25v-4.5m0 4.5h4.5m-4.5 0L9 15M20.25 3.75h-4.5m4.5 0v4.5m0-4.5L15 9m5.25 11.25h-4.5m4.5 0v-4.5m0 4.5L15 15" />
          </svg>
        )
      case 'compress':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M9 9V4.5M9 9H4.5M9 9 3.75 3.75M9 15v4.5M9 15H4.5M9 15l-5.25 5.25M15 9h4.5M15 9V4.5M15 9l5.25-5.25M15 15h4.5M15 15v4.5m0-4.5 5.25 5.25" />
          </svg>
        )
      case 'help':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M9.879 7.519c1.171-1.025 3.071-1.025 4.242 0 1.172 1.025 1.172 2.687 0 3.712-.203.179-.43.326-.67.442-.745.361-1.45.999-1.45 1.827v.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 5.25h.008v.008H12v-.008Z" />
          </svg>
        )
      case 'account':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M17.982 18.725A7.488 7.488 0 0 0 12 15.75a7.488 7.488 0 0 0-5.982 2.975m11.963 0a9 9 0 1 0-11.963 0m11.963 0A8.966 8.966 0 0 1 12 21a8.966 8.966 0 0 1-5.982-2.275M15 9.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
          </svg>
        )
      case 'subscription':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M15.59 14.37a6 6 0 0 1-5.84 7.38v-4.8m5.84-2.58a14.98 14.98 0 0 0 6.16-12.12A14.98 14.98 0 0 0 9.631 8.41m5.96 5.96a14.926 14.926 0 0 1-5.841 2.58m-.119-8.54a6 6 0 0 0-7.381 5.84h4.8m2.581-5.84a14.927 14.927 0 0 0-2.58 5.84m2.699 2.7c-.103.021-.207.041-.311.06a15.09 15.09 0 0 1-2.448-2.448 14.9 14.9 0 0 1 .06-.312m-2.24 2.39a4.493 4.493 0 0 0-1.757 4.306 4.493 4.493 0 0 0 4.306-1.758M16.5 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z" />
          </svg>
        )
      case 'settings':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M10.343 3.94c.09-.542.56-.94 1.11-.94h1.093c.55 0 1.02.398 1.11.94l.149.894c.07.424.384.764.78.93.398.164.855.142 1.205-.108l.737-.527a1.125 1.125 0 0 1 1.45.12l.773.774c.39.389.44 1.002.12 1.45l-.527.737c-.25.35-.272.806-.107 1.204.165.397.505.71.93.78l.893.15c.543.09.94.559.94 1.109v1.094c0 .55-.397 1.02-.94 1.11l-.894.149c-.424.07-.764.383-.929.78-.165.398-.143.854.107 1.204l.527.738c.32.447.269 1.06-.12 1.45l-.774.773a1.125 1.125 0 0 1-1.449.12l-.738-.527c-.35-.25-.806-.272-1.203-.107-.398.165-.71.505-.781.929l-.149.894c-.09.542-.56.94-1.11.94h-1.094c-.55 0-1.019-.398-1.11-.94l-.148-.894c-.071-.424-.384-.764-.781-.93-.398-.164-.854-.142-1.204.108l-.738.527c-.447.32-1.06.269-1.45-.12l-.773-.774a1.125 1.125 0 0 1-.12-1.45l.527-.737c.25-.35.272-.806.108-1.204-.165-.397-.506-.71-.93-.78l-.894-.15c-.542-.09-.94-.56-.94-1.109v-1.094c0-.55.398-1.02.94-1.11l.894-.149c.424-.07.765-.383.93-.78.165-.398.143-.854-.108-1.204l-.526-.738a1.125 1.125 0 0 1 .12-1.45l.773-.773a1.125 1.125 0 0 1 1.45-.12l.737.527c.35.25.807.272 1.204.107.397-.165.71-.505.78-.929l.15-.894Z" />
            <path d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
          </svg>
        )
      case 'appearance':
        return (
          <svg aria-hidden="true" class={className} fill="currentColor" viewBox="0 0 24 24">
            <path d="M12 22C6.49 22 2 17.51 2 12S6.49 2 12 2s10 4.04 10 9c0 3.31-2.69 6-6 6h-1.77c-.28 0-.5.22-.5.5 0 .12.05.23.13.33.41.47.64 1.06.64 1.67A2.5 2.5 0 0 1 12 22m0-18c-4.41 0-8 3.59-8 8s3.59 8 8 8c.28 0 .5-.22.5-.5a.54.54 0 0 0-.14-.35c-.41-.46-.63-1.05-.63-1.65a2.5 2.5 0 0 1 2.5-2.5H16c2.21 0 4-1.79 4-4 0-3.86-3.59-7-8-7" />
            <circle cx="6.5" cy="11.5" r="1.5" />
            <circle cx="9.5" cy="7.5" r="1.5" />
            <circle cx="14.5" cy="7.5" r="1.5" />
            <circle cx="17.5" cy="11.5" r="1.5" />
          </svg>
        )
      case 'hotkeys':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4z" />
            <path d="M13.5 9v6a1.5 1.5 0 1 0 1.5-1.5H9a1.5 1.5 0 1 0 1.5 1.5V9a1.5 1.5 0 1 0-1.5 1.5h6a1.5 1.5 0 1 0-1.5-1.5" />
          </svg>
        )
      case 'insider':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M9.75 3.104v5.714a2.25 2.25 0 0 1-.659 1.591L5 14.5M9.75 3.104c-.251.023-.501.05-.75.082m.75-.082a24.301 24.301 0 0 1 4.5 0m0 0v5.714c0 .597.237 1.17.659 1.591L19.8 15.3M14.25 3.104c.251.023.501.05.75.082M19.8 15.3l-1.57.393A9.065 9.065 0 0 1 12 15a9.065 9.065 0 0 0-6.23-.693L5 14.5m14.8.8 1.402 1.402c1.232 1.232.65 3.318-1.067 3.611A48.309 48.309 0 0 1 12 21c-2.773 0-5.491-.235-8.135-.687-1.718-.293-2.3-2.379-1.067-3.61L5 14.5" />
          </svg>
        )
      case 'lang':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="m10.5 21 5.25-11.25L21 21m-9-3h7.5M3 5.621a48.474 48.474 0 0 1 6-.371m0 0c1.12 0 2.233.038 3.334.114M9 5.25V3m3.334 2.364C11.176 10.658 7.69 15.08 3 17.502m9.334-12.138c.896.061 1.785.147 2.666.257m-4.589 8.495a18.023 18.023 0 0 1-3.827-5.802" />
          </svg>
        )
      case 'logout':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M8.25 9V5.25A2.25 2.25 0 0 1 10.5 3h6a2.25 2.25 0 0 1 2.25 2.25v13.5A2.25 2.25 0 0 1 16.5 21h-6a2.25 2.25 0 0 1-2.25-2.25V15m-3 0-3-3m0 0 3-3m-3 3H15" />
          </svg>
        )
      case 'chevronDown':
        return (
          <svg aria-hidden="true" class={className} fill="currentColor" viewBox="0 0 24 24">
            <path fill-rule="evenodd" d="M6.264 9.864a.9.9 0 0 1 1.272 0L12 14.328l4.464-4.464a.9.9 0 1 1 1.272 1.272l-5.1 5.1a.9.9 0 0 1-1.272 0l-5.1-5.1a.9.9 0 0 1 0-1.272" />
          </svg>
        )
      case 'chevronRight':
        return (
          <svg aria-hidden="true" class={className} fill="currentColor" viewBox="0 0 24 24">
            <path fill-rule="evenodd" d="M9.864 6.264a.9.9 0 0 1 1.272 0l5.1 5.1a.9.9 0 0 1 0 1.272l-5.1 5.1a.9.9 0 0 1-1.272-1.272L14.328 12 9.864 7.536a.9.9 0 0 1 0-1.272" />
          </svg>
        )
      case 'discord':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M18 18.72a9.094 9.094 0 0 0 3.741-.479 3 3 0 0 0-4.682-2.72m.94 3.198.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0 1 12 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 0 1 6 18.719m12 0a5.971 5.971 0 0 0-.941-3.197m0 0A5.995 5.995 0 0 0 12 12.75a5.995 5.995 0 0 0-5.058 2.772m0 0a3 3 0 0 0-4.681 2.72 8.986 8.986 0 0 0 3.74.477m.94-3.197a5.971 5.971 0 0 0-.94 3.197M15 6.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm6 3a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Zm-13.5 0a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Z" />
          </svg>
        )
      case 'chat':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M20.25 8.511c.884.284 1.5 1.128 1.5 2.097v4.286c0 1.136-.847 2.1-1.98 2.193-.34.027-.68.052-1.02.072v3.091l-3-3c-1.354 0-2.694-.055-4.02-.163a2.115 2.115 0 0 1-.825-.242m9.345-8.334a2.126 2.126 0 0 0-.476-.095 48.64 48.64 0 0 0-8.048 0c-1.131.094-1.976 1.057-1.976 2.192v4.286c0 .837.46 1.58 1.155 1.951m9.345-8.334V6.637c0-1.621-1.152-3.026-2.76-3.235A48.455 48.455 0 0 0 11.25 3c-2.115 0-4.198.137-6.24.402-1.608.209-2.76 1.614-2.76 3.235v6.226c0 1.621 1.152 3.026 2.76 3.235.577.075 1.157.14 1.74.194V21l4.155-4.155" />
          </svg>
        )
      case 'suggest':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0 1 15.75 21H5.25A2.25 2.25 0 0 1 3 18.75V8.25A2.25 2.25 0 0 1 5.25 6H10" />
          </svg>
        )
      case 'mail':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M21.75 6.75v10.5a2.25 2.25 0 0 1-2.25 2.25h-15a2.25 2.25 0 0 1-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0 0 19.5 4.5h-15a2.25 2.25 0 0 0-2.25 2.25m19.5 0v.243a2.25 2.25 0 0 1-1.07 1.916l-7.5 4.615a2.25 2.25 0 0 1-2.36 0L3.32 8.91a2.25 2.25 0 0 1-1.07-1.916V6.75" />
          </svg>
        )
      case 'close':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M6 18 18 6M6 6l12 12" />
          </svg>
        )
      case 'edit':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L6.832 19.82a4.5 4.5 0 0 1-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 0 1 1.13-1.897L16.863 4.487Zm0 0L19.5 7.125" />
          </svg>
        )
      case 'search':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
          </svg>
        )
      case 'filter':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" viewBox="0 0 24 24">
            <path d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 0 1-.659 1.591l-5.432 5.432a2.25 2.25 0 0 0-.659 1.591v2.927a2.25 2.25 0 0 1-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 0 0-.659-1.591L3.659 7.409A2.25 2.25 0 0 1 3 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0 1 12 3Z" />
          </svg>
        )
      case 'play':
        return (
          <svg aria-hidden="true" class={className} fill="currentColor" viewBox="0 0 24 24">
            <path d="M8 5.14v14l11-7-11-7Z" />
          </svg>
        )
      case 'star':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" d="M11.48 3.499a.562.562 0 0 1 1.04 0l2.125 5.111a.563.563 0 0 0 .475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 0 0-.182.557l1.285 5.385a.562.562 0 0 1-.84.61l-4.725-2.885a.562.562 0 0 0-.586 0L6.982 20.54a.562.562 0 0 1-.84-.61l1.285-5.386a.562.562 0 0 0-.182-.557l-4.204-3.602a.562.562 0 0 1 .321-.988l5.518-.442a.563.563 0 0 0 .475-.345L11.48 3.5Z" />
          </svg>
        )
      case 'check':
        return (
          <svg aria-hidden="true" class={className} fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" d="m4.5 12.75 6 6 9-13.5" />
          </svg>
        )
    }
  }
}

export function CardMini(handle: Handle<{ rank: string; suit: 's' | 'h' | 'd' | 'c'; tall?: boolean }>) {
  return () => {
    const { rank, suit, tall = false } = handle.props
    return (
      <span class={tall ? 'rw-card-tall' : 'rw-card-mini'} data-suit={suit}>
        <span>{rank}</span>
        <svg width={tall ? '11' : '9'} height={tall ? '14' : '11'} aria-hidden="true">
          <use href={'#rw-suit-' + suit} />
        </svg>
      </span>
    )
  }
}

export type GradeKind = 'best' | 'correct' | 'inaccuracy' | 'mistake' | 'blunder'

export function GradeBadgeIcon(handle: Handle<{ grade: GradeKind }>) {
  return () => {
    const { grade } = handle.props
    const colorMap: Record<GradeKind, string> = {
      best: 'var(--app-clr-best_move)',
      correct: 'var(--app-clr-correct_move)',
      inaccuracy: '#fff176',
      mistake: '#f44336',
      blunder: '#e72341',
    }
    const color = colorMap[grade]
    if (grade === 'best') {
      return (
        <svg aria-hidden="true" width="18" height="18" fill="none" stroke={color} stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6" viewBox="0 0 24 24">
          <path d="m2 12.75 6 6 .56-.84M17 5.25 12.5 12l-1.13 1.69" />
          <path d="m7 12.75 6 6 9-13.5" />
        </svg>
      )
    }
    if (grade === 'correct') {
      return (
        <svg aria-hidden="true" width="18" height="18" fill="none" stroke={color} stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6" viewBox="0 0 24 24">
          <path d="m4.5 12.75 6 6 9-13.5" />
        </svg>
      )
    }
    if (grade === 'blunder') {
      return (
        <svg aria-hidden="true" width="18" height="18" fill="none" stroke={color} stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6" viewBox="0 0 24 24">
          <path d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z" />
        </svg>
      )
    }
    return (
      <svg aria-hidden="true" width="18" height="18" fill={color} viewBox="0 0 24 24">
        <path d="M12.924 2.999v1.8c3.979.486 6.798 4.078 6.308 8.03a7.24 7.24 0 0 1-6.308 6.264v1.8c4.985-.54 8.565-4.987 8.021-9.928a9.03 9.03 0 0 0-8.02-7.966m-1.813 0a8.9 8.9 0 0 0-4.83 1.98l1.296 1.386a7.27 7.27 0 0 1 3.534-1.512v-1.8m-6.108 3.25A8.8 8.8 0 0 0 3 11.1h1.812A7.2 7.2 0 0 1 6.3 7.59zM3.009 12.9a9 9 0 0 0 2.003 4.798l1.287-1.288A7.2 7.2 0 0 1 4.82 12.9zm4.531 4.834-1.26 1.233A9.1 9.1 0 0 0 11.112 21v-1.8a7.3 7.3 0 0 1-3.534-1.467zm5.384-4.834V7.5h-1.813v5.4zm0 3.6v-1.8h-1.813v1.8z" />
      </svg>
    )
  }
}
