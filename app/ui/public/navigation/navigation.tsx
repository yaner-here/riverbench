import { clientEntry, type Handle, type Dispatched, ref, on, attrs } from 'remix/component'
import { routes } from '../../../routes.ts'
import { fetchAuthMeOnce, invalidateAuthMeCache, type AuthMeSummary } from '../account/session.ts'
import { isImeComposing, announceStatus } from '../dialog-utils.ts'
import { type LocaleCode, t, type TranslationKey } from '../i18n/i18n.ts'
import { watchLocale } from '../i18n/locale-scope.tsx'
import { RiverWordmarkSvg, WorkbenchIcon } from '../icons.tsx'
import { navigationLinkIndex } from './keyboard.ts'
import type { AppearancePrefs } from '../../../data/public/settings-defaults.ts'
import type { PokerVariant } from '../../../data/public/gto-library-types.ts'
import { type MegaGroup, megaGroups, megaMenus } from './menu-model.ts'
import { NavigationVariantMenu, NavigationLinks, NavigationMegaMenu } from './menus.tsx'
import { NavigationQuickMenus } from './quick-menus.tsx'
import { type WorkbenchPage, routeHref } from './routes.ts'
import { NavigationUpgradeDialog } from './upgrade-dialog.tsx'
import {
  applyAppearancePrefs,
  loadAppearancePrefs,
  APPEARANCE_STORAGE_KEY,
} from '../preferences/appearance-engine.ts'
import {
  toggleFocusMode,
  installGlobalHotkeys,
  FOCUS_MODE_EVENT,
  hydrateHotkeysFromServer,
} from '../preferences/hotkeys-engine.ts'

type HeaderPopover = 'help' | 'account'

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

export const WorkbenchNavigation = clientEntry(
  import.meta.url,
  function WorkbenchNavigation(handle: Handle<{ page?: WorkbenchPage; subpage?: string; initialLocale?: LocaleCode; initialAppearance?: AppearancePrefs }>) {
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

      applyAppearancePrefs(handle.props.initialAppearance ?? loadAppearancePrefs(), { persistRemote: false })
      window.addEventListener('storage', (event) => {
        if (event.storageArea === window.localStorage && event.key === APPEARANCE_STORAGE_KEY && event.newValue) {
          applyAppearancePrefs(loadAppearancePrefs(), { persistRemote: false, persistLocal: false })
        }
      }, { signal: handle.signal })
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

      // Hydrate user profile, active tier, hotkeys, locale & variant.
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
