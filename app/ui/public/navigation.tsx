/** Remix 3 client entries for RiverBench global navbar, mega-menus, variant switcher, drawers, and Auth Gate. */
import { attrs, clientEntry, on, ref } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'

import { routes } from '../../routes.ts'
import {
  applyAppearancePrefs,
  hydrateAppearanceFromServer,
  loadAppearancePrefs,
} from './appearance-engine.ts'
import {
  announceStatus,
  isImeComposing,
} from './dialog-utils.ts'
import {
  FOCUS_MODE_EVENT,
  hydrateHotkeysFromServer,
  installGlobalHotkeys,
  toggleFocusMode,
} from './hotkeys-engine.ts'
import {
  t,
  type LocaleCode,
  type TranslationKey,
} from './i18n.ts'
import { watchLocale } from './locale-scope.tsx'
import { WorkbenchIcon, RiverWordmarkSvg, type IconName } from './icons.tsx'
import { navigationLinkIndex } from './navigation-keys.ts'
import {
  NavigationVariantMenu,
  NavigationLinks,
  NavigationMegaMenu,
} from './navigation-menus.tsx'
import { NavigationQuickMenus } from './navigation-quick-menus.tsx'
import { NavigationUpgradeDialog } from './navigation-upgrade-dialog.tsx'
import { AuthModeTabs, AuthForm } from './navigation-auth-form.tsx'

export type WorkbenchPage = 'dashboard' | 'play' | 'study' | 'practice' | 'analyze' | 'user' | 'login'
type HeaderPopover = 'help' | 'account'
export type PokerVariant = 'nlholdem' | 'plo4' | 'plo5' | 'plo'

export interface MegaTile {
  page: WorkbenchPage
  sub?: string
  tst: string
  titleKey: TranslationKey
  subKey: TranslationKey
  icon: IconName
  isNew?: boolean
}

export interface MegaMenuGroup {
  labelKey: TranslationKey
  menuKey: TranslationKey
  defaultSub: string
  guideKey: TranslationKey
  guideHref: string
  rows: ReadonlyArray<MegaTile>
}

export const megaMenus: Record<'study' | 'practice' | 'analyze', MegaMenuGroup> = {
  study: {
    labelKey: 'nav.study',
    menuKey: 'nav.studyMenu',
    defaultSub: 'strategy',
    guideKey: 'help.studyGuide',
    guideHref: '/study/guide',
    rows: [
      {
        page: 'study',
        sub: 'strategy',
        tst: 'study-menu-link-StudySolutions',
        titleKey: 'mega.study.solutions',
        subKey: 'mega.study.solutionsSub',
        icon: 'study',
      },
    ],
  },
  practice: {
    labelKey: 'nav.practice',
    menuKey: 'nav.practiceMenu',
    defaultSub: 'play',
    guideKey: 'help.practiceGuide',
    guideHref: '/practice/guide',
    rows: [
      {
        page: 'practice',
        sub: 'trainer',
        tst: 'practice-menu-link-PracticeTrainer',
        titleKey: 'mega.practice.trainer',
        subKey: 'mega.practice.trainerSub',
        icon: 'trainer',
      },
      {
        page: 'practice',
        sub: 'range',
        tst: 'practice-menu-link-PracticeRangeBuilder',
        titleKey: 'mega.practice.range',
        subKey: 'mega.practice.rangeSub',
        icon: 'range',
      },
      {
        page: 'practice',
        sub: 'sessions',
        tst: 'practice-menu-link-PracticeSessions',
        titleKey: 'mega.practice.sessions',
        subKey: 'mega.practice.sessionsSub',
        icon: 'sessions',
      },
      {
        page: 'practice',
        sub: 'stats',
        tst: 'practice-menu-link-PracticeStats',
        titleKey: 'mega.practice.stats',
        subKey: 'mega.practice.statsSub',
        icon: 'stats',
      },
    ],
  },
  analyze: {
    labelKey: 'nav.analyze',
    menuKey: 'nav.analyzeMenu',
    defaultSub: 'hands',
    guideKey: 'help.analyzeGuide',
    guideHref: '/analyze/guide',
    rows: [
      {
        page: 'analyze',
        sub: 'hands',
        tst: 'analyze-menu-link-AnalyzeHandsV4',
        titleKey: 'mega.analyze.hands',
        subKey: 'mega.analyze.handsSub',
        icon: 'hands',
      },
      {
        page: 'analyze',
        sub: 'reports',
        tst: 'analyze-menu-link-GtoReports',
        titleKey: 'mega.analyze.reports',
        subKey: 'mega.analyze.reportsSub',
        icon: 'gtoReports',
        isNew: true,
      },
      {
        page: 'analyze',
        sub: 'uploads',
        tst: 'analyze-menu-link-AnalyzeFilesV4',
        titleKey: 'mega.analyze.uploads',
        subKey: 'mega.analyze.uploadsSub',
        icon: 'uploads',
      },
    ],
  },
}

export type MegaGroup = keyof typeof megaMenus
const megaGroups = Object.keys(megaMenus) as MegaGroup[]

export function routeHref(page: WorkbenchPage, sub?: string): string {
  switch (page) {
    case 'dashboard':
      return routes.home.href()
    case 'login':
      return routes.login.href()
    case 'play':
      return routes.play.href()
    case 'study':
      return !sub || sub === 'study' || sub === 'strategy'
        ? routes.study.strategy.href()
        : routes.study.section.href({ section: sub })
    case 'practice':
      return sub ? routes.practice.section.href({ section: sub }) : routes.practice.index.href()
    case 'analyze':
      return sub ? routes.analyze.section.href({ section: sub }) : routes.analyze.index.href()
    case 'user':
      return sub ? routes.user.section.href({ section: sub }) : routes.user.index.href()
  }
}

export interface AuthMeSummary {
  email: string
  displayName: string
  tier: string
  monthlyHandLimit: number
}

function tierDisplayLabel(tier: string): string {
  switch (tier.toLowerCase()) {
    case 'elite':
      return 'Elite'
    case 'premium':
      return 'Premium'
    case 'starter':
      return 'Starter'
    default:
      return 'Free'
  }
}

export interface AuthMePayload {
  user?: { email: string; displayName: string; subscriptionTier: string; monthlyHandLimit: number }
  settings?: {
    locale?: string
    variant?: PokerVariant
    appearanceJson?: string
    hotkeysJson?: string
    gameSettingsJson?: string
    trainerPrefsJson?: string
  }
  quota?: {
    usedHands: number
    limitHands: number
    totalHands: number
    correctMoves?: number
    mistakeMoves?: number
  }
}

type AuthMeCacheWindow = Window & {
  __rwbAuthMePromise?: Promise<AuthMePayload | null>
  __rwbAuthMeTimestamp?: number
}

export function invalidateAuthMeCache(): void {
  if (typeof window === 'undefined') return
  const win = window as AuthMeCacheWindow
  win.__rwbAuthMePromise = undefined
  win.__rwbAuthMeTimestamp = undefined
}

export function fetchAuthMeOnce(force = false): Promise<AuthMePayload | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return Promise.resolve(null)
  const win = window as AuthMeCacheWindow
  const now = Date.now()
  if (!force && win.__rwbAuthMePromise && win.__rwbAuthMeTimestamp && now - win.__rwbAuthMeTimestamp < 5000) {
    return win.__rwbAuthMePromise
  }
  win.__rwbAuthMeTimestamp = now
  const promise = fetch(routes.workbenchApi.authMe.href())
    .then(async (res) => {
      if (!res.ok) return null
      const data = (await res.json()) as AuthMePayload
      window.dispatchEvent(new CustomEvent('rwb:auth-me', { detail: data }))
      return data
    })
    .catch(() => null)
  win.__rwbAuthMePromise = promise
  return promise
}

export const WorkbenchNavigation = clientEntry(
  import.meta.url,
  function WorkbenchNavigation(handle: Handle<{ page?: WorkbenchPage; subpage?: string; initialLocale?: LocaleCode }>) {
    let variant: PokerVariant = 'nlholdem'
    let ploExpanded = false
    let activeMega: MegaGroup | null = null
    let popover: HeaderPopover | null = null
    let focusMode = false
    const locale = watchLocale(handle, handle.props.initialLocale)
    let closeTimer: ReturnType<typeof setTimeout> | undefined
    let header: HTMLElement | undefined
    let navEl: HTMLElement | undefined
    let panelEl: HTMLElement | undefined
    let helpBtnEl: HTMLButtonElement | undefined
    let accountBtnEl: HTMLButtonElement | undefined
    let helpMenuEl: HTMLDivElement | undefined
    let accountMenuEl: HTMLDivElement | undefined
    let toastEl: HTMLDivElement | undefined
    let upgradeDialog: HTMLDialogElement | undefined

    let currentUser: AuthMeSummary = {
      email: '',
      displayName: '',
      tier: 'free',
      monthlyHandLimit: 10,
    }

    // Upgrade / Promo modal state
    let promoCode = ''
    let promoBusy = false
    let promoFeedback = ''
    let promoError = ''

    // Help / general status toast
    let toastNote = ''

    const stopPending = () => {
      clearTimeout(closeTimer)
      closeTimer = undefined
    }

    const closeMega = () => {
      stopPending()
      if (activeMega === null) return
      activeMega = null
      void handle.update()
    }

    const delayCloseMega = () => {
      stopPending()
      closeTimer = setTimeout(() => {
        if (!panelEl?.matches(':hover') && !navEl?.matches(':hover') && !panelEl?.matches(':focus-within')) {
          closeMega()
        }
      }, 150)
    }

    function openMega(group: MegaGroup) {
      stopPending()
      popover = null
      if (activeMega !== group) {
        activeMega = group
        void handle.update()
      }
    }

    function togglePopover(next: HeaderPopover) {
      activeMega = null
      popover = popover === next ? null : next
      void handle.update()
    }

    function getMenuEl(which: HeaderPopover): HTMLDivElement | undefined {
      return which === 'help' ? helpMenuEl : accountMenuEl
    }

    function getTriggerEl(which: HeaderPopover): HTMLButtonElement | undefined {
      return which === 'help' ? helpBtnEl : accountBtnEl
    }

    function getMenuItems(menuEl: HTMLElement | undefined): HTMLElement[] {
      if (!menuEl) return []
      return Array.from(menuEl.querySelectorAll<HTMLElement>('[role="menuitem"]')).filter(
        (el) => !(el as HTMLButtonElement).disabled && el.getAttribute('aria-disabled') !== 'true',
      )
    }

    function focusMenuEdge(which: HeaderPopover, edge: 'first' | 'last') {
      const items = getMenuItems(getMenuEl(which))
      if (items.length === 0) return
      ;(edge === 'first' ? items[0] : items[items.length - 1])?.focus()
    }

    function onMenuTriggerKeyDown(event: KeyboardEvent, which: HeaderPopover) {
      if (isImeComposing(event)) return
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      event.preventDefault()
      activeMega = null
      popover = which
      const edge = event.key === 'ArrowUp' ? 'last' : 'first'
      void handle.update().then(() => focusMenuEdge(which, edge))
    }

    function stepMenu(event: KeyboardEvent, which: HeaderPopover) {
      if (isImeComposing(event)) return
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        popover = null
        void handle.update()
        getTriggerEl(which)?.focus()
        return
      }
      if (event.key === 'Tab') {
        popover = null
        void handle.update()
        return
      }
      const items = getMenuItems(getMenuEl(which))
      if (items.length === 0) return
      const target =
        event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[role="menuitem"]') : null
      const idx = target ? items.indexOf(target) : -1
      const next = navigationLinkIndex(event.key, idx, items.length)
      if (next === null) return
      event.preventDefault()
      items[next]?.focus()
    }

    function showToast(message: string) {
      toastNote = message
      announceStatus(message)
      void handle.update().then(() => {
        if (!toastEl || !toastNote) return
        if (typeof toastEl.showPopover === 'function') {
          try {
            if (!toastEl.matches(':popover-open')) {
              toastEl.showPopover()
            }
          } catch {
            // ignore if disconnected or unsupported
          }
        }
      })
    }

    function dismissToast() {
      toastNote = ''
      if (toastEl && typeof toastEl.hidePopover === 'function') {
        try {
          if (toastEl.matches(':popover-open')) {
            toastEl.hidePopover()
          }
        } catch {
          // ignore
        }
      }
      void handle.update()
    }

    function handleToggleFocusMode() {
      focusMode = toggleFocusMode()
      void handle.update()
    }

    function selectVariant(next: PokerVariant) {
      variant = next
      ploExpanded = next !== 'nlholdem'
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('rwb:variant-change', { detail: { variant: next } }))
        window.dispatchEvent(new CustomEvent('rwb:variant', { detail: { variant: next } }))
        if (typeof fetch === 'function') {
          void fetch(routes.workbenchApi.accountsSettingsPatch.href(), {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ variant: next }),
          }).catch(() => undefined)
        }
      }
      void handle.update()
    }

    async function handleLogout() {
      try {
        await fetch(routes.workbenchApi.authLogout.href(), { method: 'POST' })
      } finally {
        window.location.assign('/login')
      }
    }

    async function submitPromoCode(e: SubmitEvent) {
      e.preventDefault()
      const trimmed = promoCode.trim()
      if (!trimmed) {
        promoError = t('upgrade.missingCode', locale())
        promoFeedback = ''
        void handle.update()
        return
      }
      promoBusy = true
      promoError = ''
      promoFeedback = ''
      void handle.update()
      try {
        const res = await fetch(routes.workbenchApi.redeemCode.href(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: trimmed }),
        })
        const data = (await res.json()) as {
          ok?: boolean
          code?: string
          user?: { subscriptionTier?: string; monthlyHandLimit?: number }
          error?: string
        }
        if (!res.ok) throw new Error(t('upgrade.redeemFailed', locale()))
        if (data.user?.subscriptionTier) {
          currentUser = {
            ...currentUser,
            tier: data.user.subscriptionTier,
            monthlyHandLimit: data.user.monthlyHandLimit ?? currentUser.monthlyHandLimit,
          }
        }
        invalidateAuthMeCache()
        promoFeedback = t('upgrade.redeemed', locale()).replace('{code}', data.code ?? trimmed.toUpperCase())
          .replace('{plan}', tierDisplayLabel(currentUser.tier))
        promoCode = ''
        window.dispatchEvent(new CustomEvent('rwb:subscription-updated', { detail: data }))
      } catch {
        promoError = t('upgrade.redeemFailed', locale())
      } finally {
        promoBusy = false
        void handle.update()
      }
    }

    handle.queueTask(() => {
      if (handle.signal.aborted) return
      if (header) header.dataset.hydrated = 'true'

      // 1. Apply local appearance & hotkeys immediately on boot
      applyAppearancePrefs(loadAppearancePrefs(), { persistRemote: false })
      installGlobalHotkeys(handle.signal)

      if (document.body.dataset.userEmail) {
        currentUser = {
          ...currentUser,
          email: document.body.dataset.userEmail,
          tier: document.body.dataset.userTier || currentUser.tier,
        }
      }
      focusMode = document.body.dataset.focusMode === 'true'

      const onPointerDown = (e: PointerEvent) => {
        if (e.target instanceof Node && !header?.contains(e.target)) {
          popover = null
          closeMega()
          void handle.update()
        }
      }
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          popover = null
          closeMega()
          void handle.update()
        }
      }
      const onFocusModeSync = (e: Event) => {
        const detail = (e as CustomEvent<{ focusMode?: boolean }>).detail
        focusMode = typeof detail?.focusMode === 'boolean' ? detail.focusMode : document.body.dataset.focusMode === 'true'
        void handle.update()
      }
      const onOpenUpload = () => {
        popover = null
        closeMega()
        window.location.assign(routeHref('analyze', 'uploads'))
      }
      const onOpenUpgrade = () => {
        popover = null
        closeMega()
        upgradeDialog?.showModal()
      }

      document.addEventListener('pointerdown', onPointerDown, { signal: handle.signal })
      document.addEventListener('keydown', onKeyDown, { signal: handle.signal })
      window.addEventListener(FOCUS_MODE_EVENT, onFocusModeSync, { signal: handle.signal })
      window.addEventListener('rwb:open-upload', onOpenUpload, { signal: handle.signal })
      window.addEventListener('rwb:open-upgrade', onOpenUpgrade, { signal: handle.signal })
      handle.signal.addEventListener('abort', stopPending, { once: true })

      // 2. Hydrate user profile, active tier, appearance, hotkeys, locale & variant
      void (async () => {
        try {
          const payload = await fetchAuthMeOnce()
          if (!payload || handle.signal.aborted) return
          if (payload.user) {
            currentUser = {
              email: payload.user.email,
              displayName: payload.user.displayName,
              tier: payload.user.subscriptionTier,
              monthlyHandLimit: payload.user.monthlyHandLimit,
            }
          }
          if (payload.settings) {
            if (payload.settings.variant && payload.settings.variant !== 'nlholdem') {
              variant = payload.settings.variant
              ploExpanded = true
            }
            hydrateAppearanceFromServer(payload.settings)
            hydrateHotkeysFromServer(payload.settings)
          }
          void handle.update()
        } catch {
          // ignore unauthenticated or aborted hydration
        }
      })()
    })

    function stepPanel(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      const links = Array.from(panelEl?.querySelectorAll<HTMLAnchorElement>('a[href]') ?? [])
      const idx = links.findIndex((a) => a === event.target)
      if (idx < 0) return
      const next = navigationLinkIndex(event.key, idx, links.length)
      if (next === null) return
      event.preventDefault()
      links[next]?.focus()
    }

    return () => {
      const page = handle.props.page ?? 'dashboard'
      const sub = handle.props.subpage ?? ''
      const tr = (key: TranslationKey) => t(key, locale())
      const tierLabel = tierDisplayLabel(currentUser.tier)

      const onPloExpandedPointerleave = () => {
        if (variant === 'nlholdem') {
          ploExpanded = false
          void handle.update()
        }
      }
      const onPloExpandedPointerenter = () => {
        ploExpanded = true
        void handle.update()
      }
      const onPloExpandedClick = () => {
        if (variant === 'nlholdem') {
          ploExpanded = !ploExpanded
          void handle.update()
        }
      }
      const onPopoverClick = () => {
        popover = null
        showToast(tr('nav.tourMessage'))
      }
      const onPromoCodeInput = (e: Dispatched<Event, HTMLInputElement>) => {
        promoCode = e.currentTarget.value
        void handle.update()
      }

      return (
        <header
          class="rw-topbar"
          mix={ref((el) => {
            header = el
          })}
        >
          <div class="rw-topbar-inner">
            <div class="rw-nav-left">
              <a class="rw-logo-link" href={routeHref('dashboard')} aria-label={tr('nav.home')}>
                <RiverWordmarkSvg />
              </a>
            </div>

            {/* Center: Game Variant Switcher + 4 Primary Destinations */}
            <div class="rw-nav-center">
              <NavigationVariantMenu
                variant={variant}
                selectVariant={selectVariant}
                ploExpanded={ploExpanded}
                tr={tr}
                onPloExpandedPointerleave={onPloExpandedPointerleave}
                onPloExpandedPointerenter={onPloExpandedPointerenter}
                onPloExpandedClick={onPloExpandedClick}
              />

              <NavigationLinks
                delayCloseMega={delayCloseMega}
                routeHref={routeHref}
                page={page}
                closeMega={closeMega}
                tr={tr}
                megaGroups={megaGroups}
                megaMenus={megaMenus}
                activeMega={activeMega}
                openMega={openMega}
                setNavElRef={(el) => {
                  navEl = el
                }}
              />
            </div>

            {/* Right: Upgrade, Upload, Focus Mode, Help, Account */}
            <div class="rw-nav-right">
              <div class="rw-nav-cta-pair">
                <button
                  type="button"
                  class="rw-btn rw-btn-sm rw-btn-primary"
                  data-tst="btn_go_premium"
                  mix={on('click', () => upgradeDialog?.showModal())}
                >
                  {tr('nav.upgrade')}
                </button>
                <a
                  href={routeHref('analyze', 'uploads')}
                  class="rw-btn rw-btn-sm rw-btn-secondary"
                  data-tst="upload-button"
                  aria-current={page === 'analyze' && sub === 'uploads' ? 'page' : undefined}
                >
                  <span class="inline-flex h-[15px] w-[15px]">
                    <WorkbenchIcon name="upload" class="h-[15px] w-[15px]" />
                  </span>
                  <span>{tr('nav.upload')}</span>
                </a>
              </div>

              <NavigationQuickMenus
                tr={tr}
                focusMode={focusMode}
                handleToggleFocusMode={handleToggleFocusMode}
                popover={popover}
                togglePopover={togglePopover}
                onMenuTriggerKeyDown={onMenuTriggerKeyDown}
                stepMenu={stepMenu}
                routeHref={routeHref}
                currentUser={currentUser}
                tierLabel={tierLabel}
                page={page}
                sub={sub}
                handleLogout={handleLogout}
                setHelpBtnElRef={(el) => {
                  helpBtnEl = el
                }}
                setHelpMenuElRef={(el) => {
                  helpMenuEl = el
                }}
                onPopoverClick={onPopoverClick}
                setAccountBtnElRef={(el) => {
                  accountBtnEl = el
                }}
                setAccountMenuElRef={(el) => {
                  accountMenuEl = el
                }}
              />
            </div>
          </div>

          {/* Persistent Notification Region & Top-Layer Manual Popover Toast */}
          <div role="region" aria-label={tr('nav.notifications')}>
            <div id="rw-live-announcer" class="visually-hidden" aria-live="polite" aria-atomic="true" />
            <div
              role="status"
              hidden={!toastNote}
              class={
                'fixed z-[80] max-w-sm items-center gap-3 rounded-md border border-primary-main/30 bg-paper-elevation4 px-3.5 py-2.5 text-[12px] text-text-primary shadow-elevation-9 ' +
                (toastNote ? 'flex' : 'hidden')
              }
              style={{ inset: 'auto', top: '3rem', right: '1rem', margin: 0 }}
              mix={[
                attrs({ popover: 'manual' } as Record<string, string>),
                ref((el) => {
                  toastEl = el
                }),
              ]}
            >
              <span class="flex-1">{toastNote}</span>
              <button
                type="button"
                class="text-text-secondary hover:text-text-primary"
                aria-label={tr('nav.dismiss')}
                mix={on('click', () => dismissToast())}
              >
                <WorkbenchIcon name="close" class="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Floating Mega Menu Overlay (716px exact) */}
          <NavigationMegaMenu
            activeMega={activeMega}
            stopPending={stopPending}
            delayCloseMega={delayCloseMega}
            stepPanel={stepPanel}
            megaMenus={megaMenus}
            routeHref={routeHref}
            tr={tr}
            setPanelElRef={(el) => {
              panelEl = el
            }}
          />

          {/* Upgrade / Subscription Plan & Promo Code Modal */}
          <NavigationUpgradeDialog
            tr={tr}
            currentUser={currentUser}
            tierLabel={tierLabel}
            submitPromoCode={submitPromoCode}
            promoCode={promoCode}
            promoBusy={promoBusy}
            promoFeedback={promoFeedback}
            promoError={promoError}
            routeHref={routeHref}
            setUpgradeDialogRef={(el) => {
              upgradeDialog = el
            }}
            onPromoCodeInput={onPromoCodeInput}
          />
        </header>
      )
    }
  },
)

export interface LoginGateProps {
  mode?: 'login' | 'register'
  redirectTo?: string
  initialError?: string
  initialLocale?: LocaleCode
}

export const LoginGateClient = clientEntry(
  import.meta.url,
  function LoginGateClient(handle: Handle<LoginGateProps>) {
    const locale = watchLocale(handle, handle.props.initialLocale)
    let activeTab: 'login' | 'register' = handle.props.mode === 'register' ? 'register' : 'login'
    let email = ''
    let displayName = ''
    let password = ''
    let showPassword = false
    let busy = false
    let errorMsg = handle.props.initialError ?? ''
    let statusMsg = ''
    let loginTabEl: HTMLButtonElement | undefined
    let registerTabEl: HTMLButtonElement | undefined

    function switchAuthTab(next: 'login' | 'register', focusTab = false) {
      if (activeTab !== next) {
        activeTab = next
        errorMsg = ''
        showPassword = false
        void handle.update().then(() => {
          if (focusTab) (next === 'login' ? loginTabEl : registerTabEl)?.focus()
        })
      } else if (focusTab) {
        ;(next === 'login' ? loginTabEl : registerTabEl)?.focus()
      }
    }

    function onAuthTabKeyDown(event: KeyboardEvent) {
      if (isImeComposing(event)) return
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      let next: 'login' | 'register' | null = null
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        next = activeTab === 'login' ? 'register' : 'login'
      } else if (event.key === 'Home') {
        next = 'login'
      } else if (event.key === 'End') {
        next = 'register'
      }
      if (!next) return
      event.preventDefault()
      switchAuthTab(next, true)
    }

    handle.queueTask(() => {
      if (handle.signal.aborted) return
      applyAppearancePrefs(loadAppearancePrefs(), { persistRemote: false })
      const params = new URLSearchParams(window.location.search)
      const qMode = params.get('mode')
      const qErr = params.get('error')
      if (qMode === 'register') activeTab = 'register'
      if (qErr === 'invalid_credentials') errorMsg = t('auth.invalidCredentials', locale())
      void handle.update()
    })

    async function performAuth(
      endpoint: string,
      payload: { email: string; password: string; displayName?: string },
      redirectTo: string,
    ) {
      busy = true
      errorMsg = ''
      statusMsg = t(activeTab === 'register' ? 'auth.creatingAccount' : 'auth.verifying', locale())
      void handle.update()
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        const data = (await res.json()) as { error?: string; user?: { email: string } }
        if (!res.ok) {
          throw new Error(res.status === 401 ? t('auth.invalidCredentials', locale())
            : t(activeTab === 'register' ? 'auth.registerFailed' : 'auth.loginFailed', locale()))
        }
        statusMsg = t('auth.welcomeBack', locale()).replace('{email}', data.user?.email ?? payload.email)
        void handle.update()
        window.location.assign(redirectTo || '/')
      } catch (err) {
        errorMsg = err instanceof Error && !(err instanceof TypeError) ? err.message : t('auth.requestFailed', locale())
        statusMsg = ''
      } finally {
        busy = false
        void handle.update()
      }
    }

    return () => {
      const { redirectTo = '/' } = handle.props
      const tr = (key: TranslationKey) => t(key, locale())
      const isRegister = activeTab === 'register'
      const actionUrl = isRegister ? routes.workbenchApi.authRegister.href() : routes.workbenchApi.authLogin.href()

      const onDisplayNameInput = (e: Dispatched<Event, HTMLInputElement>) => {
        displayName = e.currentTarget.value
        void handle.update()
      }
      const onEmailInput = (e: Dispatched<Event, HTMLInputElement>) => {
        email = e.currentTarget.value
        void handle.update()
      }
      const onPasswordInput = (e: Dispatched<Event, HTMLInputElement>) => {
        password = e.currentTarget.value
        void handle.update()
      }
      const onShowPasswordClick = () => {
        showPassword = !showPassword
        void handle.update()
      }

      return (
        <section
          id="login"
          class="relative mx-auto flex min-h-[calc(100vh-80px)] w-full max-w-[460px] flex-col justify-center px-4 py-10"
          data-tst="auth-login-page"
          data-redirect-to={redirectTo}
        >
          <div class="mb-7 flex flex-col items-center gap-3.5 text-center">
            <a href="/" aria-label="RiverBench" class="inline-flex items-center justify-center">
              <RiverWordmarkSvg class="h-11 w-auto shrink-0" />
            </a>
            <span class="rounded-full border border-primary-main/30 bg-primary-main/10 px-4 py-1 text-[14px] font-semibold text-primary-main">
              {tr('auth.subtitle')}
            </span>
          </div>

          <div class="rounded-lg border border-white/10 bg-paper-elevation1 p-6 shadow-elevation-9">
            {/* Segmented Mode Switcher */}
            <AuthModeTabs
              tr={tr}
              onAuthTabKeyDown={onAuthTabKeyDown}
              isRegister={isRegister}
              switchAuthTab={switchAuthTab}
              setLoginTabElRef={(el) => {
                loginTabEl = el
              }}
              setRegisterTabElRef={(el) => {
                registerTabEl = el
              }}
            />

            <div class="mb-4 flex flex-col gap-1 text-center">
              <h1 class="font-heading text-[22px] font-semibold text-text-primary">
                {tr(isRegister ? 'auth.registerTitle' : 'auth.loginTitle')}
              </h1>
              <p class="text-[12px] text-text-secondary">
                {tr(isRegister ? 'auth.registerDescription' : 'auth.loginDescription')}
              </p>
            </div>

            <AuthForm
              tr={tr}
              isRegister={isRegister}
              actionUrl={actionUrl}
              email={email}
              password={password}
              displayName={displayName}
              performAuth={performAuth}
              redirectTo={redirectTo}
              showPassword={showPassword}
              errorMsg={errorMsg}
              statusMsg={statusMsg}
              busy={busy}
              onDisplayNameInput={onDisplayNameInput}
              onEmailInput={onEmailInput}
              onPasswordInput={onPasswordInput}
              onShowPasswordClick={onShowPasswordClick}
            />
          </div>
        </section>
      )
    }
  },
)
