/** Remix 3 client entries for River Workbench global navbar, mega-menus, variant switcher, drawers, and Auth Gate. */
import { attrs, clientEntry, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { routes } from '../../routes.ts'
import {
  applyAppearancePrefs,
  hydrateAppearanceFromServer,
  loadAppearancePrefs,
} from './appearance-engine.ts'
import {
  announceStatus,
  closeTopLayerDialog,
  handleDialogBackdropClick,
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
import { WorkbenchIcon, RiverWordmarkSvg, RiverToolsLogoSvg, WipOverlay, type IconName } from './icons.tsx'
import { navigationLinkIndex } from './navigation-keys.ts'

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
      {
        page: 'study',
        sub: 'plans',
        tst: 'study-menu-link-StudyPlansDashboard',
        titleKey: 'mega.study.plans',
        subKey: 'mega.study.plansSub',
        title: '订阅方案',
        subTitle: 'Structured GTO lessons',
        icon: 'plans',
      },
      {
        page: 'study',
        sub: 'coaching',
        tst: 'study-menu-link-Coaching',
        titleKey: 'mega.study.coaching',
        subKey: 'mega.study.coachingSub',
        title: '教练服务',
        subTitle: 'Live coaching with PROs',
        icon: 'coaching',
      },
      {
        page: 'study',
        sub: 'spot',
        tst: 'study-menu-link-SpotOfTheWeek',
        titleKey: 'mega.study.spot',
        subKey: 'mega.study.spotSub',
        title: 'Weekly Practice',
        subTitle: 'A famous hand every week',
        icon: 'spot',
        isNew: true,
      },
    ],
  },
  practice: {
    label: '练习',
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
        title: 'Sessions',
        subTitle: 'Review practiced sessions',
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
      {
        page: 'practice',
        sub: 'drills',
        tst: 'practice-menu-link-PracticeDrills',
        titleKey: 'mega.practice.drills',
        subKey: 'mega.practice.drillsSub',
        title: '练习预设',
        subTitle: 'Manage training drills',
        icon: 'drills',
      },
      {
        page: 'practice',
        sub: 'hands',
        tst: 'practice-menu-link-PracticeHands',
        titleKey: 'mega.practice.hands',
        subKey: 'mega.practice.handsSub',
        title: '手牌',
        subTitle: 'Review practiced hands',
        icon: 'hands',
      },
    ],
  },
  analyze: {
    label: '分析',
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
        sub: 'stats',
        tst: 'analyze-menu-link-AnalyzeHandsV4Stats',
        titleKey: 'mega.analyze.stats',
        subKey: 'mega.analyze.statsSub',
        title: '统计数据',
        subTitle: 'Check your overall performance',
        icon: 'stats',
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
      {
        page: 'analyze',
        sub: 'results',
        tst: 'analyze-menu-link-AnalyzeHandsV4Results',
        titleKey: 'mega.analyze.results',
        subKey: 'mega.analyze.resultsSub',
        title: '结果',
        subTitle: 'Analyze your hands with ease',
        icon: 'results',
        isNew: true,
      },
      {
        page: 'analyze',
        sub: 'reports',
        tst: 'analyze-menu-link-GtoReports',
        titleKey: 'mega.analyze.reports',
        subKey: 'mega.analyze.reportsSub',
        title: 'GTO 报告',
        subTitle: 'Compare yourself to GTO',
        icon: 'gtoReports',
      },
    ],
  },
}

type MegaGroup = keyof typeof megaMenus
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

interface AuthMeSummary {
  email: string
  displayName: string
  tier: string
  monthlyHandLimit: number
}

interface QuotaSummary {
  usedHands: number
  limitHands: number
  totalHands: number
}

interface GameSettingsSummary {
  cash: { type: string; rake: string }
  spins: { type: string; withLimp: string }
  mtt: { mode: string }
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
    let uploadDialog: HTMLDialogElement | undefined
    let upgradeDialog: HTMLDialogElement | undefined
    let fileInput: HTMLInputElement | undefined
    let folderInput: HTMLInputElement | undefined

    let currentUser: AuthMeSummary = {
      email: '',
      displayName: '',
      tier: 'free',
      monthlyHandLimit: 10,
    }
    let quota: QuotaSummary = { usedHands: 0, limitHands: 10, totalHands: 0 }
    let gameSettings: GameSettingsSummary = {
      cash: { type: 'General', rake: 'NL50' },
      spins: { type: 'General', withLimp: 'No' },
      mtt: { mode: 'Auto' },
    }

    // Upload drawer state
    let uploadTab: 'upload' | 'analyses' = 'upload'
    let uploadText = ''
    let uploadSource = 'auto'
    let uploadDragOver = false
    let uploadBusy = false
    let uploadFeedback = ''
    let uploadError = ''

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

    async function uploadHandFiles(files: FileList | File[]) {
      const list = Array.from(files).filter((f) => {
        const lower = f.name.toLowerCase()
        return lower.endsWith('.txt') || lower.endsWith('.xml') || lower.endsWith('.hh') || !lower.includes('.')
      })
      if (list.length === 0) {
        uploadError = '请选择有效的 .txt 或 .xml 手牌历史文件。'
        uploadFeedback = ''
        void handle.update()
        return
      }
      uploadBusy = true
      uploadError = ''
      uploadFeedback = `正在上传并解析 ${list.length} 个文件…`
      void handle.update()
      try {
        const fd = new FormData()
        for (const f of list) fd.append('files', f)
        if (uploadSource !== 'auto') fd.set('source', uploadSource)
        const res = await fetch(routes.workbenchApi.hhUpload.href(), {
          method: 'POST',
          body: fd,
        })
        const data = (await res.json()) as {
          batch?: { handCount: number; gradedCount: number; source: string; filename: string }
          hands?: unknown[]
          warnings?: string[]
          error?: string
        }
        if (!res.ok) {
          throw new Error(data.error || '手牌解析失败。')
        }
        const count = data.hands?.length ?? data.batch?.handCount ?? 0
        uploadFeedback = `导入成功：${count} 手牌（${data.batch?.source ?? '自动识别'}）已加入分析库。`
        uploadError = ''
        uploadText = ''
        window.dispatchEvent(new CustomEvent('rwb:hh-uploaded', { detail: data }))
        void refreshQuota()
      } catch (err) {
        uploadError = err instanceof Error ? err.message : '导入手牌失败。'
        uploadFeedback = ''
      } finally {
        uploadBusy = false
        void handle.update()
      }
    }

    async function uploadRawText() {
      if (!uploadText.trim()) {
        uploadError = '请先粘贴或拖入手牌历史文本。'
        uploadFeedback = ''
        void handle.update()
        return
      }
      uploadBusy = true
      uploadError = ''
      uploadFeedback = '正在解析并评分手牌历史…'
      void handle.update()
      try {
        const res = await fetch(routes.workbenchApi.hhUpload.href(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: uploadText,
            filename: 'pasted-hands.txt',
            ...(uploadSource !== 'auto' ? { source: uploadSource } : {}),
          }),
        })
        const data = (await res.json()) as {
          batch?: { handCount: number; gradedCount: number; source: string }
          hands?: unknown[]
          error?: string
        }
        if (!res.ok) {
          throw new Error(data.error || '手牌解析失败。')
        }
        const count = data.hands?.length ?? data.batch?.handCount ?? 0
        uploadFeedback = `导入成功：已解析 ${count} 手牌（${data.batch?.source ?? '自动识别'}）。`
        uploadError = ''
        uploadText = ''
        window.dispatchEvent(new CustomEvent('rwb:hh-uploaded', { detail: data }))
        void refreshQuota()
      } catch (err) {
        uploadError = err instanceof Error ? err.message : '导入手牌失败。'
        uploadFeedback = ''
      } finally {
        uploadBusy = false
        void handle.update()
      }
    }

    async function refreshQuota() {
      try {
        const res = await fetch(routes.workbenchApi.hhQuota.href())
        if (res.ok) {
          const data = (await res.json()) as QuotaSummary
          quota = data
          void handle.update()
        }
      } catch {
        // ignore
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
          quota = { ...quota, limitHands: currentUser.monthlyHandLimit }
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
      const onGameSettingsChange = (e: Event) => {
        const next = (e as CustomEvent<GameSettingsSummary>).detail
        if (next) {
          gameSettings = next
          void handle.update()
        }
      }
      const onOpenUpload = () => {
        popover = null
        closeMega()
        uploadDialog?.showModal()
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
      window.addEventListener('rwb:game-settings-change', onGameSettingsChange, { signal: handle.signal })
      window.addEventListener('rwb:open-upload', onOpenUpload, { signal: handle.signal })
      window.addEventListener('rwb:open-upgrade', onOpenUpgrade, { signal: handle.signal })
      handle.signal.addEventListener('abort', stopPending, { once: true })

      // 2. Hydrate user profile, active tier, quota, appearance, hotkeys, locale, variant & game settings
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
          if (payload.quota) {
            quota = payload.quota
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
            if (payload.settings.gameSettingsJson) {
              try {
                const parsedGs = JSON.parse(payload.settings.gameSettingsJson) as Partial<GameSettingsSummary>
                gameSettings = {
                  cash: parsedGs.cash ?? gameSettings.cash,
                  spins: parsedGs.spins ?? gameSettings.spins,
                  mtt: parsedGs.mtt ?? gameSettings.mtt,
                }
              } catch {
                // ignore
              }
            }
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
      const quotaPct = quota.limitHands > 0 ? Math.min(100, Math.round((quota.usedHands / quota.limitHands) * 100)) : 0

      return (
        <header
          class="rw-topbar"
          mix={ref((el) => {
            header = el
          })}
        >
          <div class="rw-topbar-inner">
            {/* Left: Logo & Tools Quick Menu */}
            <div class="rw-nav-left">
              <div class="rw-logo-group">
                <a
                  class="rw-logo-link"
                  href={routeHref('dashboard')}
                  aria-label="River Workbench 首页"
                >
                  <RiverWordmarkSvg />
                </a>
                <button
                  type="button"
                  class="rw-logo-chevron"
                  aria-label="River Workbench menu"
                  aria-haspopup="menu"
                  aria-expanded={popover === 'logo'}
                  mix={[
                    ref((el) => {
                      logoBtnEl = el
                    }),
                    on('click', () => togglePopover('logo')),
                    on('keydown', (e) => onMenuTriggerKeyDown(e, 'logo')),
                  ]}
                >
                  <WorkbenchIcon name="chevronDown" class="h-4 w-4" />
                </button>
                <div
                  class={
                    'rw-popover-menu min-w-[220px] ' +
                    (popover === 'logo' ? 'flex flex-col gap-0.5' : '')
                  }
                  data-align="start"
                  role="menu"
                  hidden={popover !== 'logo'}
                  mix={[
                    ref((el) => {
                      logoMenuEl = el
                    }),
                    on('keydown', (e) => stepMenu(e, 'logo')),
                  ]}
                >
                  <a
                    role="menuitem"
                    class="rw-menu-item"
                    href={routeHref('tools')}
                    mix={on('click', () => {
                      popover = null
                    })}
                  >
                    <RiverToolsLogoSvg />
                  </a>
                  <a
                    role="menuitem"
                    class="rw-menu-item"
                    href={routeHref('tools')}
                  >
                    <WorkbenchIcon name="deals" class="h-4 w-4" />
                    <span>{tr('nav.toolsLink')}</span>
                  </a>
                </div>
              </div>
            </div>

            {/* Center: Game Variant Switcher + 4 Primary Destinations */}
            <div class="rw-nav-center">
              <div class="rw-variant-host">
                <div
                  class="rw-variant-switcher inline-flex h-6 items-center gap-0.5 rounded-sm bg-white/[0.06] p-0.5"
                  role="group"
                  aria-label="Game variant"
                  mix={on('pointerleave', () => {
                    if (variant === 'nlholdem') {
                      ploExpanded = false
                      void handle.update()
                    }
                  })}
                >
                  <button
                    type="button"
                    class="rw-variant-btn inline-flex h-5 items-center justify-center rounded-xs px-2 text-[12px] font-semibold whitespace-nowrap transition"
                    data-tst="variant-switcher-nlholdem"
                    aria-pressed={variant === 'nlholdem'}
                    mix={on('click', () => selectVariant('nlholdem'))}
                  >
                    Hold'em
                  </button>
                  <div class="rw-variant-plo-group inline-flex items-center gap-0.5 overflow-hidden" data-collapsed={ploExpanded ? 'false' : 'true'}>
                    <button
                      type="button"
                      class="rw-variant-btn inline-flex h-5 items-center justify-center rounded-xs px-2 text-[12px] font-semibold whitespace-nowrap transition"
                      data-tst="variant-switcher-plo4"
                      aria-pressed={variant === 'plo4'}
                      mix={on('click', () => selectVariant('plo4'))}
                    >
                      PLO4
                    </button>
                    <button
                      type="button"
                      class="rw-variant-btn inline-flex h-5 items-center justify-center gap-1 rounded-xs px-2 text-[12px] font-semibold whitespace-nowrap transition"
                      data-tst="variant-switcher-plo5"
                      aria-pressed={variant === 'plo5'}
                      mix={on('click', () => selectVariant('plo5'))}
                    >
                      <span>PLO5</span>
                      <span class="rw-badge-new">{tr('nav.newBadge')}</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    class="rw-variant-btn inline-flex h-5 items-center justify-center rounded-xs px-2 text-[12px] font-semibold whitespace-nowrap transition"
                    data-tst="variant-switcher-plo"
                    aria-pressed={variant !== 'nlholdem'}
                    mix={[
                      on('pointerenter', () => {
                        ploExpanded = true
                        void handle.update()
                      }),
                      on('click', () => {
                        ploExpanded = true
                        if (variant === 'nlholdem') selectVariant('plo4')
                        else void handle.update()
                      }),
                    ]}
                  >
                    PLO
                  </button>
                </div>
              </div>

              <nav
                class="rw-nav-links"
                aria-label="主导航"
                mix={[
                  ref((el) => {
                    navEl = el
                  }),
                  on('pointerleave', delayCloseMega),
                ]}
              >
                <a
                  class="rw-nav-link opacity-65"
                  data-tst="play_menu_link_main"
                  href={routeHref('play')}
                  title="正在开发中，敬请期待"
                  aria-current={page === 'play' ? 'page' : undefined}
                  mix={on('pointerenter', closeMega)}
                >
                  {tr('nav.play')}
                </a>

                {megaGroups.map((group) => {
                  const cfg = megaMenus[group]
                  return (
                    <div class="rw-nav-group" key={group}>
                      <a
                        class="rw-nav-link"
                        data-tst={`${group}-menu-opener`}
                        href={routeHref(group, cfg.defaultSub)}
                        aria-current={page === group ? 'page' : undefined}
                        aria-expanded={activeMega === group}
                        mix={[
                          on('pointerenter', () => openMega(group)),
                          on('keydown', (e) => {
                            if (e.key === 'ArrowDown') {
                              e.preventDefault()
                              openMega(group)
                            }
                          }),
                        ]}
                      >
                        {tr(cfg.labelKey)}
                      </a>
                      <button
                        type="button"
                        class="rw-nav-disclosure"
                        aria-label={`${cfg.name} menu`}
                        aria-expanded={activeMega === group}
                        mix={on('click', () => {
                          if (activeMega === group) closeMega()
                          else openMega(group)
                        })}
                      >
                        <WorkbenchIcon name="chevronDown" class="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )
                })}
              </nav>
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
                <button
                  type="button"
                  class="rw-btn rw-btn-sm rw-btn-secondary"
                  data-tst="upload-button"
                  mix={on('click', () => uploadDialog?.showModal())}
                >
                  <span class="inline-flex h-[15px] w-[15px]">
                    <WorkbenchIcon name="upload" class="h-[15px] w-[15px]" />
                  </span>
                  <span>{tr('nav.upload')}</span>
                </button>
              </div>

              <div class="rw-nav-icon-pair">
                <button
                  type="button"
                  class="rw-icon-btn"
                  data-tst="appbar-focus-mode"
                  aria-label="切换专注模式 (F)"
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
                    aria-label="帮助菜单"
                    aria-haspopup="menu"
                    aria-expanded={popover === 'help'}
                    mix={[
                      ref((el) => {
                        helpBtnEl = el
                      }),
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
                      ref((el) => {
                        helpMenuEl = el
                      }),
                      on('keydown', (e) => stepMenu(e, 'help')),
                    ]}
                  >
                    <button
                      type="button"
                      class="rw-menu-item"
                      role="menuitem"
                      mix={on('click', () => {
                        popover = null
                        showToast('新手引导：顶部可切换 Hold’em / PLO 变体，点击“研究/练习/分析”进入对应工作台。')
                      })}
                    >
                      <WorkbenchIcon name="study" class="h-4 w-4" />
                      <span>{tr('help.tour')}</span>
                    </button>
                    <a role="menuitem" class="rw-menu-item" href={routeHref('study', 'guide')}>
                      <WorkbenchIcon name="help" class="h-4 w-4" />
                      <span>{tr('help.center')}</span>
                    </a>
                    <a
                      role="menuitem"
                      data-tst="menu_item_discord"
                      class="rw-menu-item"
                      href={routeHref('study', 'coaching')}
                    >
                      <WorkbenchIcon name="discord" class="h-4 w-4" />
                      <span>{tr('help.discord')}</span>
                    </a>
                    <button
                      type="button"
                      class="rw-menu-item"
                      role="menuitem"
                      mix={on('click', () => {
                        popover = null
                        showToast('本地支持服务已就绪：可前往 /study/guide 或 /user/insider 提交问题与建议。')
                      })}
                    >
                      <WorkbenchIcon name="chat" class="h-4 w-4" />
                      <span>{tr('help.chat')}</span>
                    </button>
                    <a role="menuitem" class="rw-menu-item" href={routeHref('user', 'insider')}>
                      <WorkbenchIcon name="suggest" class="h-4 w-4" />
                      <span>{tr('help.suggest')}</span>
                    </a>
                    <a role="menuitem" class="rw-menu-item" href={routeHref('study', 'guide')}>
                      <WorkbenchIcon name="mail" class="h-4 w-4" />
                      <span>{tr('help.email')}</span>
                    </a>
                  </div>
                </div>

                <div class="rw-menu-wrap">
                  <button
                    type="button"
                    class="rw-icon-btn"
                    data-tst="btn-account"
                    aria-label="账户菜单"
                    aria-haspopup="menu"
                    aria-expanded={popover === 'account'}
                    mix={[
                      ref((el) => {
                        accountBtnEl = el
                      }),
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
                      ref((el) => {
                        accountMenuEl = el
                      }),
                      on('keydown', (e) => stepMenu(e, 'account')),
                    ]}
                  >
                    {/* Active User Header inside Account Menu */}
                    <div class="mb-1 flex items-center justify-between gap-2 rounded-sm border border-white/10 bg-paper-elevation2 px-2.5 py-2">
                      <div class="min-w-0">
                        <div class="truncate text-[12px] font-semibold text-text-primary" data-tst="account-menu-email">
                          {currentUser.email || '未登录访客'}
                        </div>
                        <div class="truncate text-[11px] text-text-secondary">
                          {currentUser.displayName || (currentUser.email ? '' : '请登录以同步数据')}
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
                      data-tst="menu_item_UserExperimentalFeatures"
                      class="rw-menu-item"
                      data-active={page === 'user' && sub === 'insider'}
                      href={routeHref('user', 'insider')}
                    >
                      <WorkbenchIcon name="insider" class="h-4 w-4" />
                      <span>{tr('account.insider')}</span>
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
          <div
            class="rw-megamenu-host"
            hidden={activeMega === null}
            mix={[
              ref((el) => {
                panelEl = el
              }),
              on('pointerenter', stopPending),
              on('pointerleave', delayCloseMega),
              on('keydown', (e) => stepPanel(e)),
            ]}
          >
            {activeMega && (
              <div
                class="rw-megamenu-panel"
                data-pane={activeMega}
              >
                <div class="rw-megamenu-grid">
                  {megaMenus[activeMega].rows.map((item) => (
                    <a
                      key={item.tst}
                      data-tst={item.tst}
                      class="rw-megamenu-tile flex h-[84px] items-center gap-3 overflow-hidden rounded-sm bg-paper-elevation4 px-2 transition hover:bg-paper-elevation5"
                      href={routeHref(item.page, item.sub)}
                    >
                      <div class="rw-nav-card-stack relative h-12 w-14 shrink-0" aria-hidden="true">
                        <div class="rw-nav-card-back" data-nav-icon-card="back" />
                        <div class="rw-nav-card-front" data-nav-icon-card="front">
                          <WorkbenchIcon name={item.icon} />
                        </div>
                      </div>
                      <span class="rw-megamenu-meta flex min-w-0 flex-col gap-1">
                        <span class="rw-megamenu-title flex items-center gap-2 font-heading text-[16px] font-semibold text-text-primary">
                          <span>{tr(item.titleKey)}</span>
                          {item.isNew ? <span class="rw-badge-new">{tr('nav.newBadge')}</span> : null}
                        </span>
                        <span class="rw-megamenu-sub text-[13px] font-medium text-text-secondary">
                          {tr(item.subKey)}
                        </span>
                      </span>
                    </a>
                  ))}
                </div>
                <div class="rw-megamenu-footer flex items-center justify-end gap-1.5 px-3 pb-1 text-[13px] font-medium text-text-secondary">
                  <span>{tr('mega.footerPrompt')}</span>
                  <a href={megaMenus[activeMega].guideHref} class="inline-flex items-center gap-1 text-text-primary hover:underline">
                    <span class="inline-flex h-4 w-4">
                      <WorkbenchIcon name="help" class="h-4 w-4" />
                    </span>
                    <span>{megaMenus[activeMega].guideTitle}</span>
                  </a>
                </div>
              </div>
            )}
          </div>

          {/* Global Upload Hand History Slide-Over Drawer */}
          <dialog
            id="uploads-onboarding-anchor"
            class="rw-drawer"
            aria-label={tr('upload.title')}
            mix={[
              attrs({ closedby: 'any' } as Record<string, string>),
              ref((el) => {
                uploadDialog = el
              }),
              on('click', (e) => {
                handleDialogBackdropClick(e, () => closeTopLayerDialog(uploadDialog))
              }),
            ]}
          >
            <div class="flex h-full flex-col gap-4 overflow-y-auto p-5">
              <div class="flex items-center justify-between">
                <h2 class="font-heading text-[18px] font-semibold text-text-primary">{tr('upload.title')}</h2>
                <button
                  type="button"
                  class="rw-icon-btn"
                  aria-label="关闭"
                  mix={on('click', () => closeTopLayerDialog(uploadDialog))}
                >
                  <WorkbenchIcon name="close" class="h-5 w-5" />
                </button>
              </div>

              <div class="rw-toggle-group flex w-full">
                <button
                  type="button"
                  data-tst="uploads-view-switch-uploads"
                  class="rw-toggle-btn flex-1"
                  aria-pressed={uploadTab === 'upload'}
                  mix={on('click', () => {
                    uploadTab = 'upload'
                    void handle.update()
                  })}
                >
                  {tr('upload.tabUpload')}
                </button>
                <a
                  data-tst="uploads-view-switch-analyses"
                  class="rw-toggle-btn flex-1"
                  href={routeHref('analyze', 'uploads')}
                >
                  {tr('upload.tabAll')}
                </a>
              </div>

              {/* Hidden file & folder inputs */}
              <input
                id="nav-upload-file-input"
                name="uploadFiles"
                type="file"
                accept=".txt,.xml,.hh"
                multiple
                class="visually-hidden"
                data-tst="upload-file-input"
                aria-label="选择手牌历史文件"
                mix={[
                  ref((el) => {
                    fileInput = el
                  }),
                  on('change', (e) => {
                    const files = e.currentTarget.files
                    if (files && files.length > 0) void uploadHandFiles(files)
                    e.currentTarget.value = ''
                  }),
                ]}
              />
              <input
                id="nav-upload-folder-input"
                name="uploadFolder"
                type="file"
                multiple
                class="visually-hidden"
                data-tst="upload-folder-input"
                aria-label="选择手牌历史文件夹"
                mix={[
                  attrs({ webkitdirectory: '' } as Record<string, string>),
                  ref((el) => {
                    folderInput = el
                  }),
                  on('change', (e) => {
                    const files = e.currentTarget.files
                    if (files && files.length > 0) void uploadHandFiles(files)
                    e.currentTarget.value = ''
                  }),
                ]}
              />

              {/* Drag-and-drop & file selection zone */}
              <div
                class={
                  'flex flex-col items-center gap-3 rounded-lg border-2 border-dashed p-5 text-center transition ' +
                  (uploadDragOver
                    ? 'border-primary-main bg-primary-main/10'
                    : 'border-primary-main/35 bg-paper-elevation3')
                }
                mix={[
                  on('dragover', (e) => {
                    e.preventDefault()
                    if (!uploadDragOver) {
                      uploadDragOver = true
                      void handle.update()
                    }
                  }),
                  on('dragleave', () => {
                    if (uploadDragOver) {
                      uploadDragOver = false
                      void handle.update()
                    }
                  }),
                  on('drop', (e) => {
                    e.preventDefault()
                    uploadDragOver = false
                    const dt = e.dataTransfer
                    if (dt?.files && dt.files.length > 0) {
                      void uploadHandFiles(dt.files)
                      return
                    }
                    const pasted = dt?.getData('text/plain')
                    if (pasted) {
                      uploadText = pasted
                      void handle.update()
                    }
                  }),
                ]}
              >
                <div class="h-8 w-8 text-primary-main">
                  <WorkbenchIcon name="upload" class="h-8 w-8" />
                </div>
                <div class="text-[14px] font-semibold text-text-primary">{tr('upload.dropTitle')}</div>
                <div class="text-[12px] text-text-secondary">{tr('upload.dropHint')}</div>
                <div class="mt-1 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    class="rw-btn rw-btn-md rw-btn-primary"
                    disabled={uploadBusy}
                    mix={on('click', () => fileInput?.click())}
                  >
                    {tr('upload.selectFile')}
                  </button>
                  <button
                    type="button"
                    class="rw-btn rw-btn-md rw-btn-outline"
                    disabled={uploadBusy}
                    mix={on('click', () => folderInput?.click())}
                  >
                    {tr('upload.selectFolder')}
                  </button>
                </div>
              </div>

              {/* Source selector + Paste textarea */}
              <div class="flex flex-col gap-2">
                <div class="flex items-center justify-between gap-2">
                  <label class="text-[12px] font-medium text-text-secondary" for="nav-upload-source">
                    牌谱来源平台
                  </label>
                  <select
                    id="nav-upload-source"
                    name="uploadSource"
                    value={uploadSource}
                    class="h-8 rounded-sm border border-white/15 bg-paper-elevation3 px-2.5 text-[12px] text-text-primary"
                    mix={on('change', (e) => {
                      uploadSource = e.currentTarget.value
                      void handle.update()
                    })}
                  >
                    <option value="auto">自动识别 (Auto)</option>
                    <option value="PokerStars">PokerStars</option>
                    <option value="GGPoker">GGPoker</option>
                    <option value="WPT">WPT Global</option>
                    <option value="RiverBench">RiverBench</option>
                    <option value="Winamax">Winamax</option>
                  </select>
                </div>

                <textarea
                  id="nav-upload-text"
                  name="uploadText"
                  rows={4}
                  value={uploadText}
                  placeholder="也可直接粘贴 PokerStars / GGPoker 原始手牌文本，然后点击下方解析按钮…"
                  aria-label="粘贴手牌历史文本"
                  class="w-full rounded-sm border border-white/15 bg-paper-elevation3 p-2.5 font-mono text-[11px] text-text-primary placeholder:text-text-disabled focus:border-primary-main focus-visible:outline-2 focus-visible:outline-primary-main"
                  mix={on('input', (e) => {
                    uploadText = e.currentTarget.value
                    void handle.update()
                  })}
                />

                <button
                  type="button"
                  class="rw-btn rw-btn-md rw-btn-primary w-full"
                  data-tst="upload-submit-text"
                  disabled={uploadBusy}
                  mix={on('click', () => {
                    void uploadRawText()
                  })}
                >
                  {uploadBusy ? '正在解析导入…' : tr('upload.submit')}
                </button>
              </div>

              {uploadFeedback ? (
                <div role="status" class="rounded-sm border border-primary-main/30 bg-primary-main/10 px-3 py-2 text-[12px] text-primary-main">
                  {uploadFeedback}
                </div>
              ) : null}
              {uploadError ? (
                <div role="alert" class="rounded-sm border border-error-main/40 bg-error-main/10 px-3 py-2 text-[12px] text-error-light">
                  {uploadError}
                </div>
              ) : null}

              {/* Quota Usage Card */}
              <div class="rw-surface-2 flex flex-col gap-2 p-3.5">
                <div class="flex items-center justify-between text-[12px]">
                  <span class="font-semibold text-text-primary">本月手牌配额 ({tierLabel})</span>
                  <a href={routeHref('user', 'account')} class="text-primary-main hover:underline">
                    {quota.usedHands.toLocaleString()} / {quota.limitHands.toLocaleString()}
                  </a>
                </div>
                <div class="h-1.5 w-full overflow-hidden rounded-full bg-paper-elevation5">
                  <div class="h-full rounded-full bg-primary-main transition-all" style={{ width: `${quotaPct}%` }} />
                </div>
              </div>

              {/* Game Settings Card */}
              <div class="rw-surface-2 flex flex-col gap-1.5 p-3.5">
                <div class="flex items-center justify-between">
                  <span class="text-[13px] font-semibold text-text-primary">{tr('upload.gameSettings')}</span>
                  <a href={routeHref('user', 'game-settings')} class="text-[12px] text-primary-main hover:underline">
                    {tr('upload.change')}
                  </a>
                </div>
                <div class="text-[12px] text-text-secondary">
                  Cash: {gameSettings.cash.type} / {gameSettings.cash.rake}
                </div>
                <div class="text-[12px] text-text-secondary">
                  Spins: {gameSettings.spins.type} / {gameSettings.spins.withLimp === 'Yes' ? '含limp' : '无limp'}
                </div>
                <div class="text-[12px] text-text-secondary">
                  MTT: {gameSettings.mtt.mode === 'Auto' ? '自动' : gameSettings.mtt.mode}
                </div>
              </div>
            </div>
          </dialog>

          {/* Upgrade / Subscription Plan & Promo Code Modal */}
          <dialog
            class="rw-dialog"
            data-tst="upgrade-modal"
            aria-label={tr('upgrade.title')}
            mix={[
              attrs({ closedby: 'any' } as Record<string, string>),
              ref((el) => {
                upgradeDialog = el
              }),
              on('click', (e) => {
                handleDialogBackdropClick(e, () => closeTopLayerDialog(upgradeDialog))
              }),
            ]}
          >
            <div class="rw-wip-host flex w-[min(720px,92vw)] flex-col gap-4 p-6">
              <WipOverlay />
              <div class="rw-wip-above flex items-start justify-between gap-4">
                <div>
                  <h2 class="font-heading text-[20px] font-semibold text-text-primary">{tr('upgrade.title')}</h2>
                  <p class="mt-1 text-[13px] text-text-secondary">
                    当前账号：{currentUser.email || '未登录访客'} · 方案等级：
                    <strong class="text-primary-main"> {tierLabel}</strong>（月度分析上限 {currentUser.monthlyHandLimit.toLocaleString()} 手）
                  </p>
                </div>
                <button
                  type="button"
                  class="rw-icon-btn"
                  aria-label="关闭"
                  mix={on('click', () => closeTopLayerDialog(upgradeDialog))}
                >
                  <WorkbenchIcon name="close" class="h-5 w-5" />
                </button>
              </div>

              <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {[
                  {
                    id: 'free',
                    tier: 'Free',
                    desc: '100 翻前 Spot/天 · 1 翻后解法/天 · 10 练习手/天',
                    badge: '基础体验',
                  },
                  {
                    id: 'starter',
                    tier: 'Starter',
                    desc: '全部翻前 Spot · 每日更多翻后查看与练习次数 · 150 手牌分析',
                    badge: '热门',
                  },
                  {
                    id: 'elite',
                    tier: 'Elite',
                    desc: '无限解算图书馆 · 自定义 AI 解算 · 节点锁 · 聚合报告 · 全额手牌分析',
                    badge: '完整权限',
                  },
                ].map((plan) => {
                  const active = currentUser.tier.toLowerCase() === plan.id
                  return (
                    <div
                      key={plan.tier}
                      class={
                        'rw-surface-2 flex flex-col gap-2.5 p-4 ' +
                        (active ? 'border-primary-main/70 bg-primary-main/5' : '')
                      }
                    >
                      <div class="flex items-center justify-between gap-2">
                        <strong class="text-[16px] text-text-primary">{plan.tier}</strong>
                        <span class="rw-badge-new">{active ? '当前方案' : plan.badge}</span>
                      </div>
                      <p class="text-[12px] leading-relaxed text-text-secondary">{plan.desc}</p>
                    </div>
                  )
                })}
              </div>

              {/* Promo / Gift Code Redemption */}
              <form
                class="flex flex-col gap-2 rounded-md border border-white/10 bg-paper-elevation3 p-3.5"
                mix={on('submit', (e) => {
                  void submitPromoCode(e)
                })}
              >
                <div class="flex items-center justify-between">
                  <label for="upgrade-promo-code" class="text-[13px] font-semibold text-text-primary">
                    {tr('upgrade.redeemCode')}
                  </label>
                  <a href="/code" class="text-[12px] text-primary-main hover:underline">
                    前往独立兑换页 →
                  </a>
                </div>
                <div class="flex gap-2">
                  <input
                    id="upgrade-promo-code"
                    name="promoCode"
                    type="text"
                    autocomplete="off"
                    value={promoCode}
                    placeholder="输入兑换码（如 RIVER2026）"
                    data-tst="promo-code-input"
                    class="h-9 flex-1 rounded-sm border border-white/15 bg-paper-elevation1 px-3 text-[13px] text-text-primary uppercase focus:border-primary-main focus-visible:outline-2 focus-visible:outline-primary-main"
                    mix={on('input', (e) => {
                      promoCode = e.currentTarget.value
                      void handle.update()
                    })}
                  />
                  <button
                    type="submit"
                    class="rw-btn rw-btn-md rw-btn-primary"
                    data-tst="promo-code-submit"
                    disabled={promoBusy}
                  >
                    {promoBusy ? '兑换中…' : tr('upgrade.redeemBtn')}
                  </button>
                </div>
                {promoFeedback ? (
                  <p role="status" class="text-[12px] text-primary-main">
                    {promoFeedback}
                  </p>
                ) : null}
                {promoError ? (
                  <p role="alert" class="text-[12px] text-error-light">
                    {promoError}
                  </p>
                ) : null}
              </form>

              <div class="rw-wip-above flex items-center justify-between pt-1">
                <div class="flex items-center gap-4 text-[13px]">
                  <a href={routeHref('user', 'subscription')} class="text-primary-main hover:underline">
                    前往订阅详情页 →
                  </a>
                  <a href="/subscription/tier-overview" class="text-text-secondary hover:text-text-primary hover:underline">
                    完整权限对比表
                  </a>
                </div>
                <button
                  type="button"
                  class="rw-btn rw-btn-md rw-btn-outline"
                  mix={on('click', () => closeTopLayerDialog(upgradeDialog))}
                >
                  关闭
                </button>
              </div>
            </div>
          </dialog>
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
      statusMsg = activeTab === 'register' ? '正在创建隔离账户…' : '正在验证登录凭证…'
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

      return (
        <section
          id="login"
          class="relative mx-auto flex min-h-[calc(100vh-80px)] w-full max-w-[460px] flex-col justify-center px-4 py-10"
          data-tst="auth-login-page"
          data-redirect-to={redirectTo}
        >
          <div class="mb-6 flex flex-col items-center gap-2 text-center">
            <a href="/" aria-label="River Workbench" class="inline-flex items-center justify-center">
              <RiverWordmarkSvg />
            </a>
            <span class="rounded-full border border-primary-main/30 bg-primary-main/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary-main">
              River Workbench · 多用户隔离 SQLite 工作台
            </span>
          </div>

          <div class="rounded-lg border border-white/10 bg-paper-elevation1 p-6 shadow-elevation-9">
            {/* Segmented Mode Switcher */}
            <div
              class="mb-5 grid grid-cols-2 gap-1 rounded-md bg-white/[0.06] p-1"
              role="tablist"
              aria-label="认证模式"
              mix={on('keydown', (e) => onAuthTabKeyDown(e))}
            >
              <button
                id="auth-tab-login"
                type="button"
                role="tab"
                tabIndex={!isRegister ? 0 : -1}
                aria-selected={!isRegister}
                data-tst="auth-tab-login"
                class={
                  'h-8 rounded-sm text-[13px] font-semibold transition ' +
                  (!isRegister ? 'bg-white/15 text-text-primary' : 'text-text-secondary hover:text-text-primary')
                }
                mix={[
                  ref((el) => {
                    loginTabEl = el
                  }),
                  on('click', () => switchAuthTab('login')),
                ]}
              >
                登录
              </button>
              <button
                id="auth-tab-register"
                type="button"
                role="tab"
                tabIndex={isRegister ? 0 : -1}
                aria-selected={isRegister}
                data-tst="auth-tab-register"
                class={
                  'h-8 rounded-sm text-[13px] font-semibold transition ' +
                  (isRegister ? 'bg-white/15 text-text-primary' : 'text-text-secondary hover:text-text-primary')
                }
                mix={[
                  ref((el) => {
                    registerTabEl = el
                  }),
                  on('click', () => switchAuthTab('register')),
                ]}
              >
                创建隔离账户
              </button>
            </div>

            <div class="mb-4 flex flex-col gap-1 text-center">
              <h1 class="font-heading text-[22px] font-semibold text-text-primary">
                {isRegister ? '创建隔离账户' : '登录 River Workbench'}
              </h1>
              <p class="text-[12px] text-text-secondary">
                {isRegister
                  ? '新账户自动获得独立手牌分析库、训练统计、外观与快捷键存储。'
                  : '使用本地邮箱账户登录，或使用下方一键演示/专业账号进入。'}
              </p>
            </div>

            <div
              id="rw-auth-root"
              role="tabpanel"
              aria-labelledby={isRegister ? 'auth-tab-register' : 'auth-tab-login'}
              class="flex flex-col gap-4"
            >
              <form
                action={actionUrl}
                method="post"
                class="flex flex-col gap-3"
                data-tst={isRegister ? 'register-form' : 'login-form'}
                mix={on('submit', (e) => {
                  e.preventDefault()
                  const fd = new FormData(e.currentTarget)
                  const formEmail = String(fd.get('email') ?? email).trim()
                  const formPassword = String(fd.get('password') ?? password)
                  const formDisplay = String(fd.get('displayName') ?? displayName).trim()
                  void performAuth(
                    actionUrl,
                    isRegister
                      ? { email: formEmail, password: formPassword, displayName: formDisplay || undefined }
                      : { email: formEmail, password: formPassword },
                    redirectTo,
                  )
                })}
              >
                {isRegister ? (
                  <label class="flex flex-col gap-1 text-[12px] text-text-secondary" for="auth-display-name">
                    <span>昵称 (Display Name)</span>
                    <input
                      id="auth-display-name"
                      type="text"
                      name="displayName"
                      autocomplete="nickname"
                      value={displayName}
                      placeholder="SharkPlayer"
                      class="h-9 rounded-sm border border-white/15 bg-paper-elevation3 px-3 text-[13px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
                      mix={[
                        attrs({ enterkeyhint: 'next' } as Record<string, string>),
                        on('input', (e) => {
                          displayName = e.currentTarget.value
                          void handle.update()
                        }),
                      ]}
                    />
                  </label>
                ) : null}

                <label class="flex flex-col gap-1 text-[12px] text-text-secondary" for="auth-email">
                  <span>邮箱</span>
                  <input
                    id="auth-email"
                    type="email"
                    name="email"
                    autocomplete={isRegister ? 'email' : 'username'}
                    required
                    value={email}
                    placeholder="player@example.com"
                    class="h-9 rounded-sm border border-white/15 bg-paper-elevation3 px-3 text-[13px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
                    mix={[
                      attrs({ spellcheck: 'false', enterkeyhint: 'next' } as Record<string, string>),
                      on('input', (e) => {
                        email = e.currentTarget.value
                        void handle.update()
                      }),
                    ]}
                  />
                </label>

                <div class="flex flex-col gap-1 text-[12px] text-text-secondary">
                  <label for="auth-password">密码</label>
                  <div class="relative flex items-center">
                    <input
                      id="auth-password"
                      name="password"
                      autocomplete={isRegister ? 'new-password' : 'current-password'}
                      required
                      minLength={isRegister ? 6 : undefined}
                      value={password}
                      placeholder={isRegister ? '至少 6 位字符' : '••••••'}
                      class="h-9 w-full rounded-sm border border-white/15 bg-paper-elevation3 pr-14 pl-3 text-[13px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
                      mix={[
                        attrs({ type: showPassword ? 'text' : 'password', enterkeyhint: 'done' } as Record<string, string>),
                        on('input', (e) => {
                          password = e.currentTarget.value
                          void handle.update()
                        }),
                      ]}
                    />
                    <button
                      type="button"
                      data-tst="btn-toggle-password"
                      aria-pressed={showPassword}
                      aria-label={showPassword ? '隐藏密码' : '显示密码'}
                      class="absolute right-1.5 rounded-xs px-2 py-1 text-[11px] font-medium text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main"
                      mix={on('click', () => {
                        showPassword = !showPassword
                        void handle.update()
                      })}
                    >
                      {showPassword ? '隐藏' : '显示'}
                    </button>
                  </div>
                </div>

                {errorMsg ? (
                  <p role="alert" class="rounded-sm border border-error-main/40 bg-error-main/10 px-3 py-2 text-[12px] text-error-light">
                    {errorMsg}
                  </p>
                ) : null}
                {statusMsg ? (
                  <p role="status" class="rounded-sm border border-primary-main/30 bg-primary-main/10 px-3 py-2 text-[12px] text-primary-main">
                    {statusMsg}
                  </p>
                ) : null}

                <button
                  type="submit"
                  disabled={busy}
                  class="mt-1 rw-btn rw-btn-md rw-btn-primary"
                  data-tst="btn-login-submit"
                >
                  {busy ? '处理中…' : isRegister ? '创建隔离账户并登录' : '登录'}
                </button>
              </form>

              {/* 1-Click Seeded Test Accounts */}
              <div class="border-t border-white/10 pt-4">
                <div class="mb-2.5 flex items-center justify-between text-[11px] text-text-secondary">
                  <span>快速体验预设账户（1-Click Test Sign-In）</span>
                  <span class="text-primary-main">Elite 已解锁</span>
                </div>
                <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={busy}
                    data-tst="btn-demo-login"
                    class="flex flex-col items-start gap-0.5 rounded-sm border border-white/10 bg-paper-elevation2 px-3 py-2 text-left transition hover:border-primary-main/50 hover:bg-paper-elevation3"
                    mix={on('click', () => {
                      void performAuth(
                        routes.workbenchApi.authLogin.href(),
                        { email: 'player@example.com', password: 'player123' },
                        redirectTo,
                      )
                    })}
                  >
                    <span class="text-[12px] font-semibold text-text-primary">Demo 玩家登录</span>
                    <span class="text-[11px] text-text-secondary">player@example.com</span>
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    data-tst="btn-pro-login"
                    class="flex flex-col items-start gap-0.5 rounded-sm border border-white/10 bg-paper-elevation2 px-3 py-2 text-left transition hover:border-primary-main/50 hover:bg-paper-elevation3"
                    mix={on('click', () => {
                      void performAuth(
                        routes.workbenchApi.authLogin.href(),
                        { email: 'pro@riverworkbench.local', password: 'pro123' },
                        redirectTo,
                      )
                    })}
                  >
                    <span class="text-[12px] font-semibold text-text-primary">Pro 职业账户登录</span>
                    <span class="text-[11px] text-text-secondary">pro@riverworkbench.local</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      )
    }
  },
)
