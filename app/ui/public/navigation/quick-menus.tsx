import { on, ref, type Handle } from 'remix/component'

import type { TranslationKey } from '../i18n/i18n.ts'
import { WorkbenchIcon } from '../icons.tsx'
import type { AuthMeSummary } from '../account/session.ts'
import type { WorkbenchPage } from './routes.ts'

type NavigationQuickMenusProps = {
  tr: (key: TranslationKey) => string
  focusMode: boolean
  handleToggleFocusMode: () => void
  popover: 'account' | 'help' | null
  togglePopover: (next: 'help' | 'account') => void
  onMenuTriggerKeyDown: (event: KeyboardEvent, which: 'help' | 'account') => void
  stepMenu: (event: KeyboardEvent, which: 'help' | 'account') => void
  routeHref: (page: WorkbenchPage, sub?: string) => string
  currentUser: AuthMeSummary
  tierLabel: string
  page: WorkbenchPage
  sub: string
  handleLogout: () => Promise<void>
  setHelpBtnElRef: (el: HTMLButtonElement) => void
  setHelpMenuElRef: (el: HTMLDivElement) => void
  onPopoverClick: () => void
  setAccountBtnElRef: (el: HTMLButtonElement) => void
  setAccountMenuElRef: (el: HTMLDivElement) => void
}

export function NavigationQuickMenus(handle: Handle<NavigationQuickMenusProps>) {
  return () => {
    const {
      tr,
      focusMode,
      handleToggleFocusMode,
      popover,
      togglePopover,
      onMenuTriggerKeyDown,
      stepMenu,
      routeHref,
      currentUser,
      tierLabel,
      page,
      sub,
      handleLogout,
      setHelpBtnElRef,
      setHelpMenuElRef,
      onPopoverClick,
      setAccountBtnElRef,
      setAccountMenuElRef,
    } = handle.props

    return (
      <div class="rw-nav-icon-pair">
        <button
          type="button"
          class="rw-icon-btn"
          data-tst="appbar-focus-mode"
          aria-label={tr('nav.focusMode') + ' (F)'}
          title={`${tr('nav.focusMode')} (f)`}
          aria-pressed={focusMode}
          mix={on('click', handleToggleFocusMode)}
        >
          <WorkbenchIcon name={focusMode ? 'compress' : 'expand'} class="h-5 w-5" />
        </button>

        <div class="rw-menu-wrap">
          <button
            type="button"
            class="rw-icon-btn"
            data-tst="help-menu-opener"
            aria-label={tr('nav.help')}
            aria-haspopup="menu"
            aria-expanded={popover === 'help'}
            mix={[
              ref(setHelpBtnElRef),
              on('click', () => togglePopover('help')),
              on('keydown', (e) => onMenuTriggerKeyDown(e, 'help')),
            ]}
          >
            <WorkbenchIcon name="help" class="h-5 w-5" />
          </button>
          <div
            class={
              'rw-popover-menu min-w-[208px] ' +
              (popover === 'help' ? 'flex flex-col gap-0.5' : '')
            }
            role="menu"
            hidden={popover !== 'help'}
            mix={[
              ref(setHelpMenuElRef),
              on('keydown', (e) => stepMenu(e, 'help')),
            ]}
          >
            <button
              type="button"
              class="rw-menu-item"
              role="menuitem"
              mix={on('click', onPopoverClick)}
            >
              <WorkbenchIcon name="study" class="h-4 w-4" />
              <span>{tr('help.tour')}</span>
            </button>
            <a role="menuitem" class="rw-menu-item" href={routeHref('study', 'guide')}>
              <WorkbenchIcon name="help" class="h-4 w-4" />
              <span>{tr('help.studyGuide')}</span>
            </a>
            <a role="menuitem" class="rw-menu-item" href={routeHref('practice', 'guide')}>
              <WorkbenchIcon name="trainer" class="h-4 w-4" />
              <span>{tr('help.practiceGuide')}</span>
            </a>
            <a role="menuitem" class="rw-menu-item" href={routeHref('analyze', 'guide')}>
              <WorkbenchIcon name="hands" class="h-4 w-4" />
              <span>{tr('help.analyzeGuide')}</span>
            </a>
            <a role="menuitem" class="rw-menu-item" href={routeHref('user', 'hotkeys')}>
              <WorkbenchIcon name="hotkeys" class="h-4 w-4" />
              <span>{tr('help.hotkeys')}</span>
            </a>
          </div>
        </div>

        <div class="rw-menu-wrap">
          <button
            type="button"
            class="rw-icon-btn"
            data-tst="btn-account"
            aria-label={tr('nav.accountMenu')}
            aria-haspopup="menu"
            aria-expanded={popover === 'account'}
            mix={[
              ref(setAccountBtnElRef),
              on('click', () => togglePopover('account')),
              on('keydown', (e) => onMenuTriggerKeyDown(e, 'account')),
            ]}
          >
            <WorkbenchIcon name="account" class="h-5 w-5" />
          </button>
          <div
            class={
              'rw-popover-menu min-w-[236px] p-1.5 ' +
              (popover === 'account' ? 'flex flex-col gap-0.5' : '')
            }
            role="menu"
            hidden={popover !== 'account'}
            mix={[
              ref(setAccountMenuElRef),
              on('keydown', (e) => stepMenu(e, 'account')),
            ]}
          >
            {/* Active User Header inside Account Menu */}
            <div class="mb-1 flex items-center justify-between gap-2 rounded-sm border border-white/10 bg-paper-elevation2 px-2.5 py-2">
              <div class="min-w-0">
                <div class="truncate text-[12px] font-semibold text-text-primary" data-tst="account-menu-email">
                  {currentUser.email || tr('account.guest')}
                </div>
                <div class="truncate text-[11px] text-text-secondary">
                  {currentUser.displayName || (currentUser.email ? '' : tr('account.signInToSync'))}
                </div>
              </div>
              <span
                class="shrink-0 rounded-full border border-primary-main/50 bg-primary-main/15 px-2 py-0.5 text-[10px] font-bold tracking-wide text-primary-main uppercase"
                data-tst="account-menu-tier"
              >
                {tierLabel}
              </span>
            </div>

            <a
              role="menuitem"
              data-tst="menu_item_UserAccount"
              class="rw-menu-item"
              data-active={page === 'user' && (sub === 'account' || sub === '')}
              href={routeHref('user', 'account')}
            >
              <WorkbenchIcon name="account" class="h-4 w-4" />
              <span>{tr('account.account')}</span>
            </a>
            <a
              role="menuitem"
              data-tst="menu_item_UserSubscription"
              class="rw-menu-item"
              data-active={page === 'user' && (sub === 'subscription' || sub === 'tier-overview' || sub === 'code')}
              href={routeHref('user', 'subscription')}
            >
              <WorkbenchIcon name="subscription" class="h-4 w-4" />
              <span>{tr('account.subscription')}</span>
            </a>
            <a
              role="menuitem"
              data-tst="menu_item_UserSettings"
              class="rw-menu-item"
              data-active={page === 'user' && sub === 'game-settings'}
              href={routeHref('user', 'game-settings')}
            >
              <WorkbenchIcon name="settings" class="h-4 w-4" />
              <span>{tr('account.analyzer')}</span>
            </a>
            <a
              role="menuitem"
              data-tst="menu_item_UserAppearance"
              class="rw-menu-item"
              data-active={page === 'user' && sub === 'appearance'}
              href={routeHref('user', 'appearance')}
            >
              <WorkbenchIcon name="appearance" class="h-4 w-4" />
              <span>{tr('account.appearance')}</span>
            </a>
            <a
              role="menuitem"
              data-tst="menu_item_UserHotkeys"
              class="rw-menu-item"
              data-active={page === 'user' && sub === 'hotkeys'}
              href={routeHref('user', 'hotkeys')}
            >
              <WorkbenchIcon name="hotkeys" class="h-4 w-4" />
              <span>{tr('account.hotkeys')}</span>
            </a>
            <a
              role="menuitem"
              class="rw-menu-item"
              data-active={page === 'user' && sub === 'lang'}
              href={routeHref('user', 'lang')}
            >
              <WorkbenchIcon name="lang" class="h-4 w-4" />
              <span>{tr('account.lang')}</span>
              <span class="ml-auto inline-flex h-3.5 w-3.5">
                <WorkbenchIcon name="chevronRight" class="h-3.5 w-3.5" />
              </span>
            </a>
            <div class="my-1 h-px bg-white/10" />
            <button
              type="button"
              class="rw-menu-item text-error-light hover:bg-error-main/15"
              role="menuitem"
              data-tst="btn-logout"
              mix={on('click', () => {
                void handleLogout()
              })}
            >
              <WorkbenchIcon name="logout" class="h-4 w-4" />
              <span>{tr('account.logout')}</span>
            </button>
          </div>
        </div>
      </div>
    )
  }
}
