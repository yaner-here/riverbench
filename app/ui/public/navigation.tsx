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
  LANG_CHANGE_EVENT,
  getLocale,
  isSupportedLocale,
  setLocale,
  t,
  type LocaleCode,
  type TranslationKey,
} from './i18n.ts'
import { WorkbenchIcon, RiverWordmarkSvg, type IconName } from './icons.tsx'
import { navigationLinkIndex } from './navigation-keys.ts'
import {
  NavigationLogoMenu,
  NavigationVariantMenu,
  NavigationLinks,
  NavigationMegaMenu,
} from './navigation-menus.tsx'
import { NavigationQuickMenus } from './navigation-quick-menus.tsx'
import { NavigationUpgradeDialog } from './navigation-upgrade-dialog.tsx'
import { AuthModeTabs, AuthForm } from './navigation-auth-form.tsx'

export type WorkbenchPage = 'dashboard' | 'play' | 'study' | 'practice' | 'analyze' | 'user' | 'tools' | 'login'
export type PokerVariant = 'nlholdem' | 'plo4' | 'plo5' | 'plo'

export interface MegaTile {
  page: WorkbenchPage
  sub?: string
  tst: string
  titleKey: TranslationKey
  subKey: TranslationKey
  title: string
  subTitle: string
  icon: IconName
  isNew?: boolean
}

export interface MegaMenuGroup {
  label: string
  labelKey: TranslationKey
  name: string
  defaultSub: string
  guideTitle: string
  guideHref: string
  rows: ReadonlyArray<MegaTile>
}

export const megaMenus: Record<'study' | 'practice' | 'analyze', MegaMenuGroup> = {
  study: {
    label: '学习',
    labelKey: 'nav.study',
    name: 'Study',
    defaultSub: 'study',
    guideTitle: 'Study guide',
    guideHref: '/study/guide',
    rows: [
      {
        page: 'study',
        sub: 'study',
        tst: 'study-menu-link-StudySolutions',
        titleKey: 'mega.study.solutions',
        subKey: 'mega.study.solutionsSub',
        title: '学习',
        subTitle: 'Study any spot you want',
        icon: 'study',
      },
      {
        page: 'study',
        sub: 'reports',
        tst: 'study-menu-link-StudyReports',
        titleKey: 'mega.study.reports',
        subKey: 'mega.study.reportsSub',
        title: '聚合报告',
        subTitle: 'Study board frequencies',
        icon: 'reports',
      },
    ],
  },
  practice: {
    label: '站内练习',
    labelKey: 'nav.practice',
    name: 'Practice',
    defaultSub: 'play',
    guideTitle: 'Practice guide',
    guideHref: '/practice/guide',
    rows: [
      {
        page: 'practice',
        sub: 'trainer',
        tst: 'practice-menu-link-PracticeTrainer',
        titleKey: 'mega.practice.trainer',
        subKey: 'mega.practice.trainerSub',
        title: '训练器',
        subTitle: 'Play vs. GTO opponent',
        icon: 'trainer',
      },
      {
        page: 'practice',
        sub: 'range',
        tst: 'practice-menu-link-PracticeRangeBuilder',
        titleKey: 'mega.practice.range',
        subKey: 'mega.practice.rangeSub',
        title: '范围构建',
        subTitle: 'Practice range construction',
        icon: 'range',
      },
      {
        page: 'practice',
        sub: 'sessions',
        tst: 'practice-menu-link-PracticeSessions',
        titleKey: 'mega.practice.sessions',
        subKey: 'mega.practice.sessionsSub',
        title: '对局集',
        subTitle: '回顾对局集、对局与 Turn',
        icon: 'sessions',
      },
      {
        page: 'practice',
        sub: 'stats',
        tst: 'practice-menu-link-PracticeStats',
        titleKey: 'mega.practice.stats',
        subKey: 'mega.practice.statsSub',
        title: '统计数据',
        subTitle: 'Check your overall performance',
        icon: 'stats',
      },
    ],
  },
  analyze: {
    label: '站外分析',
    labelKey: 'nav.analyze',
    name: 'Analyze',
    defaultSub: 'hands',
    guideTitle: 'Analyze guide',
    guideHref: '/analyze/guide',
    rows: [
      {
        page: 'analyze',
        sub: 'hands',
        tst: 'analyze-menu-link-AnalyzeHandsV4',
        titleKey: 'mega.analyze.hands',
        subKey: 'mega.analyze.handsSub',
        title: '手牌',
        subTitle: 'Study analyzed hands',
        icon: 'hands',
      },
      {
        page: 'analyze',
        sub: 'reports',
        tst: 'analyze-menu-link-GtoReports',
        titleKey: 'mega.analyze.reports',
        subKey: 'mega.analyze.reportsSub',
        title: '分析报告',
        subTitle: '结果曲线、统计数据与 GTO 偏差报告',
        icon: 'gtoReports',
        isNew: true,
      },
      {
        page: 'analyze',
        sub: 'uploads',
        tst: 'analyze-menu-link-AnalyzeFilesV4',
        titleKey: 'mega.analyze.uploads',
        subKey: 'mega.analyze.uploadsSub',
        title: '上传',
        subTitle: 'Analyze your game',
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
    case 'tools':
      return routes.tools.index.href()
    case 'study':
      return sub ? routes.study.section.href({ section: sub }) : routes.study.index.href()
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
    totalMoves?: number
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
  function WorkbenchNavigation(handle: Handle<{ page?: WorkbenchPage; subpage?: string }>) {
    let variant: PokerVariant = 'nlholdem'
    let ploExpanded = false
    let activeMega: MegaGroup | null = null
    let popover: 'logo' | 'help' | 'account' | null = null
    let focusMode = false
    let locale: LocaleCode = 'zh'
    let closeTimer: ReturnType<typeof setTimeout> | undefined
    let header: HTMLElement | undefined
    let navEl: HTMLElement | undefined
    let panelEl: HTMLElement | undefined
    let logoBtnEl: HTMLButtonElement | undefined
    let helpBtnEl: HTMLButtonElement | undefined
    let accountBtnEl: HTMLButtonElement | undefined
    let logoMenuEl: HTMLDivElement | undefined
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

    function togglePopover(next: 'logo' | 'help' | 'account') {
      activeMega = null
      popover = popover === next ? null : next
      void handle.update()
    }

    function getMenuEl(which: 'logo' | 'help' | 'account'): HTMLDivElement | undefined {
      return which === 'logo' ? logoMenuEl : which === 'help' ? helpMenuEl : accountMenuEl
    }

    function getTriggerEl(which: 'logo' | 'help' | 'account'): HTMLButtonElement | undefined {
      return which === 'logo' ? logoBtnEl : which === 'help' ? helpBtnEl : accountBtnEl
    }

    function getMenuItems(menuEl: HTMLElement | undefined): HTMLElement[] {
      if (!menuEl) return []
      return Array.from(menuEl.querySelectorAll<HTMLElement>('[role="menuitem"]')).filter(
        (el) => !(el as HTMLButtonElement).disabled && el.getAttribute('aria-disabled') !== 'true',
      )
    }

    function focusMenuEdge(which: 'logo' | 'help' | 'account', edge: 'first' | 'last') {
      const items = getMenuItems(getMenuEl(which))
      if (items.length === 0) return
      ;(edge === 'first' ? items[0] : items[items.length - 1])?.focus()
    }

    function onMenuTriggerKeyDown(event: KeyboardEvent, which: 'logo' | 'help' | 'account') {
      if (isImeComposing(event)) return
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      event.preventDefault()
      activeMega = null
      popover = which
      const edge = event.key === 'ArrowUp' ? 'last' : 'first'
      void handle.update().then(() => focusMenuEdge(which, edge))
    }

    function stepMenu(event: KeyboardEvent, which: 'logo' | 'help' | 'account') {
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
        promoError = '请输入优惠码或兑换码（例如 RIVER2026）。'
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
        if (!res.ok) throw new Error(data.error || '兑换失败。')
        if (data.user?.subscriptionTier) {
          currentUser = {
            ...currentUser,
            tier: data.user.subscriptionTier,
            monthlyHandLimit: data.user.monthlyHandLimit ?? currentUser.monthlyHandLimit,
          }
        }
        invalidateAuthMeCache()
        promoFeedback = `兑换码 ${data.code ?? trimmed.toUpperCase()} 已生效，当前方案：${tierDisplayLabel(currentUser.tier)}。`
        promoCode = ''
        window.dispatchEvent(new CustomEvent('rwb:subscription-updated', { detail: data }))
      } catch (err) {
        promoError = err instanceof Error ? err.message : '兑换码无效。'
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
      const savedLocale = getLocale()
      if (savedLocale !== locale) {
        locale = savedLocale
        document.documentElement.lang = savedLocale === 'zh' ? 'zh-CN' : savedLocale
        document.documentElement.setAttribute('data-locale', savedLocale)
        void handle.update()
      }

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
      const onLangChange = (e: Event) => {
        const next = (e as CustomEvent<{ locale?: LocaleCode }>).detail?.locale
        if (next && isSupportedLocale(next)) {
          locale = next
          void handle.update()
        }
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
      window.addEventListener(LANG_CHANGE_EVENT, onLangChange, { signal: handle.signal })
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
            if (payload.settings.locale && isSupportedLocale(payload.settings.locale)) {
              locale = await setLocale(payload.settings.locale, { persistRemote: false })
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
      const tr = (key: TranslationKey) => t(key, locale)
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
        showToast('新手引导：顶部可切换 Hold’em / PLO 变体，点击“研究/练习/分析”进入对应工作台。')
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
            {/* Left: Logo & Tools Quick Menu */}
            <NavigationLogoMenu
              routeHref={routeHref}
              popover={popover}
              togglePopover={togglePopover}
              onMenuTriggerKeyDown={onMenuTriggerKeyDown}
              stepMenu={stepMenu}
              tr={tr}
              setLogoBtnElRef={(el) => {
                logoBtnEl = el
              }}
              setLogoMenuElRef={(el) => {
                logoMenuEl = el
              }}
              onPopoverClick={() => {
                popover = null
              }}
            />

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
          <div role="region" aria-label="通知">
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
                aria-label="关闭提示"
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
}

export const LoginGateClient = clientEntry(
  import.meta.url,
  function LoginGateClient(handle: Handle<LoginGateProps>) {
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
      if (qErr === 'invalid_credentials') errorMsg = '邮箱或密码错误，请重试或使用下方演示账户。'
      void handle.update()
    })

    async function performAuth(
      endpoint: string,
      payload: { email: string; password: string; displayName?: string },
      redirectTo: string,
    ) {
      busy = true
      errorMsg = ''
      statusMsg = activeTab === 'register' ? '正在注册账户…' : '正在验证登录凭证…'
      void handle.update()
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        const data = (await res.json()) as { error?: string; user?: { email: string } }
        if (!res.ok) {
          throw new Error(data.error || '认证失败，请检查输入信息。')
        }
        statusMsg = `欢迎回来 ${data.user?.email ?? payload.email}，正在进入工作台…`
        void handle.update()
        window.location.assign(redirectTo || '/')
      } catch (err) {
        errorMsg = err instanceof Error ? err.message : '认证请求失败。'
        statusMsg = ''
      } finally {
        busy = false
        void handle.update()
      }
    }

    return () => {
      const { redirectTo = '/' } = handle.props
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
              RiverBench · 多用户隔离 SQLite 工作台
            </span>
          </div>

          <div class="rounded-lg border border-white/10 bg-paper-elevation1 p-6 shadow-elevation-9">
            {/* Segmented Mode Switcher */}
            <AuthModeTabs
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
                {isRegister ? '注册 RiverBench' : '登录 RiverBench'}
              </h1>
              <p class="text-[12px] text-text-secondary">
                {isRegister
                  ? '新账户自动获得独立手牌分析库、训练统计、外观与快捷键存储。'
                  : '使用本地邮箱账户登录，或使用下方一键演示账号进入。'}
              </p>
            </div>

            <AuthForm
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
