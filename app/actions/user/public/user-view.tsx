/**
 * Remix 3 client entry for River Workbench User Settings & Account workspace (/user/:section, /subscription, /code, /insider).
 */
import { clientEntry, on } from 'remix/component'
import type { Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import {
  APPEARANCE_CHANGE_EVENT,
  APPEARANCE_PRESETS,
  CARD_BACK_SWATCHES,
  COLOR_SLOT_GROUPS,
  applyAppearancePrefs,
  applyPresetToPrefs,
  createDefaultAppearancePrefs,
  formatBetValue,
  formatEvValue,
  hydrateAppearanceFromServer,
  loadAppearancePrefs,
  type ActionsGroupingMode,
  type AppearancePrefs,
  type AppearancePresetId,
  type BetDisplayUnit,
  type CardThemeMode,
  type ColorSlotKey,
  type EvDisplayUnit,
  type MttEvDisplayUnit,
  type RangeChartStyle,
  type TextShadowStyle,
} from '../../../ui/public/appearance-engine.ts'
import {
  HOTKEYS_CHANGE_EVENT,
  HOTKEY_CATALOG,
  HOTKEY_CATEGORIES,
  createDefaultHotkeysPrefs,
  formatKeyCombo,
  hydrateHotkeysFromServer,
  loadHotkeysPrefs,
  resetHotkeysToDefault,
  saveHotkeysPrefs,
  setHotkeyCapturePaused,
  updateHotkeyBinding,
  type HotkeyCategory,
  type HotkeysPrefs,
} from '../../../ui/public/hotkeys-engine.ts'
import {
  LANG_CHANGE_EVENT,
  SUPPORTED_LANGUAGES,
  getLocale,
  setLocale,
  t,
  type LocaleCode,
  type TranslationKey,
} from '../../../ui/public/i18n.ts'
import { CardMini, WorkbenchIcon, WipOverlay, type IconName } from '../../../ui/public/icons.tsx'
import { fetchAuthMeOnce, invalidateAuthMeCache, routeHref } from '../../../ui/public/navigation.tsx'
import {
  applyReplayArrowKeys,
  applyStudyActionRailKeys,
  currentReplayArrowKeys,
  currentStudyActionRailKeys,
} from '../../../ui/public/settings-hotkeys.ts'

export type UserSectionKey =
  | 'account'
  | 'subscription'
  | 'tier-overview'
  | 'code'
  | 'game-settings'
  | 'appearance'
  | 'hotkeys'
  | 'insider'
  | 'lang'

type UserNavKey = 'account' | 'subscription' | 'game-settings' | 'appearance' | 'hotkeys' | 'insider' | 'lang'

const USER_NAV: Array<{ id: UserNavKey; labelKey: TranslationKey; defaultLabel: string; icon: IconName }> = [
  { id: 'account', labelKey: 'user.nav.account', defaultLabel: '账户', icon: 'account' },
  { id: 'subscription', labelKey: 'user.nav.subscription', defaultLabel: '订阅', icon: 'subscription' },
  { id: 'game-settings', labelKey: 'user.nav.gameSettings', defaultLabel: '分析器', icon: 'settings' },
  { id: 'appearance', labelKey: 'user.nav.appearance', defaultLabel: '外观', icon: 'appearance' },
  { id: 'hotkeys', labelKey: 'user.nav.hotkeys', defaultLabel: '快捷键', icon: 'hotkeys' },
  { id: 'insider', labelKey: 'user.nav.insider', defaultLabel: 'Insider', icon: 'insider' },
  { id: 'lang', labelKey: 'user.nav.lang', defaultLabel: '语言', icon: 'lang' },
]

type AppearanceTabKey = 'colors' | 'trainer' | 'cards' | 'text' | 'seat' | 'other'

const APPEARANCE_TABS: ReadonlyArray<{ id: AppearanceTabKey; label: string }> = [
  { id: 'colors', label: 'Colors' },
  { id: 'trainer', label: 'Trainer' },
  { id: 'cards', label: 'Cards' },
  { id: 'text', label: 'Text & Backgrounds' },
  { id: 'seat', label: 'Preferred Seat' },
  { id: 'other', label: '其他' },
]

const INSIDER_FORMATS: ReadonlyArray<{ id: string; label: string; tst: string }> = [
  { id: 'nlhe_cash', label: 'NLH Cash', tst: 'pokerFormats-nlhe_cash' },
  { id: 'nlhe_mtt', label: 'NLH MTTs', tst: 'pokerFormats-nlhe_mtt' },
  { id: 'nlhe_sng', label: 'NLH SnG / Spins', tst: 'pokerFormats-nlhe_sng' },
  { id: 'plo_cash', label: 'PLO Cash', tst: 'pokerFormats-plo_cash' },
  { id: 'plo_mtt', label: 'PLO MTTs', tst: 'pokerFormats-plo_mtt' },
  { id: 'other', label: 'Other', tst: 'pokerFormats-other' },
]

const PREVIEW_CELLS = [
  { hand: 'AA', freqR: 85, freqC: 15, freqX: 0, ev: '+6.42' },
  { hand: 'AKs', freqR: 68, freqC: 24, freqX: 8, ev: '+3.18' },
  { hand: 'J8o', freqR: 35, freqC: 45, freqX: 0, ev: '+0.61' },
  { hand: '77', freqR: 15, freqC: 60, freqX: 25, ev: '+1.05' },
]

export const UserPage = clientEntry(
  import.meta.url,
  function UserPage(handle: Handle<{ section?: string }>) {
    let locale: LocaleCode = 'zh'

    // Account & Quota state
    let userEmail = ''
    let userDisplayName = ''
    let userTier = 'free'
    let monthlyHandLimit = 10
    let existingTrainerPrefs: Record<string, unknown> = {}
    let quota = {
      usedHands: 0,
      limitHands: 10,
      totalHands: 0,
      totalMoves: 0,
      correctMoves: 0,
      mistakeMoves: 0,
    }
    let subscriptionFeatures: string[] = [
      'blockers',
      'exact_combos',
      'aggregated_reports',
      'custom_ai_solving',
      'nodelocking',
      'unlimited_preflop_postflop',
      'unlimited_hh_uploads',
    ]
    let promoCode = ''
    let promoBusy = false
    let promoError = ''

    // Game Settings state
    let cashType: 'General' | 'Simple' = 'General'
    let cashRake = 'NL50'
    let spinsType: 'General' | 'Simple' = 'General'
    let spinsLimps: 'Yes' | 'No' = 'No'
    let mttMode: 'Auto' | 'ICM' | 'ChipEV' = 'Auto'

    // Appearance state
    let appearanceTab: AppearanceTabKey = 'colors'
    let appearance: AppearancePrefs = createDefaultAppearancePrefs()
    let activeTableSize = 6

    // Hotkeys state
    let hotkeys: HotkeysPrefs = createDefaultHotkeysPrefs()
    let replayKeys = true
    let railKeys = true
    let rebindingTarget: { category: HotkeyCategory; action: string; label: string; current: string } | null = null
    let pendingCombo = ''

    // Insider 5-step wizard state
    let insiderStep = 1
    let insiderFormats: string[] = ['nlhe_cash']
    let insiderStakes = 'Mid Stakes (NL50 - NL200)'
    let insiderTopFeature = 'Custom AI Solving & Nodelocking'
    let insiderNotes = ''
    let insiderOptIn = true
    let insiderCompleted = false

    let feedback = ''

    const sec = (): UserSectionKey => {
      const s = handle.props.section as UserSectionKey | undefined
      const valid: UserSectionKey[] = [
        'account',
        'subscription',
        'tier-overview',
        'code',
        'game-settings',
        'appearance',
        'hotkeys',
        'insider',
        'lang',
      ]
      return s && valid.includes(s) ? s : 'account'
    }

    const activeNavId = (s: UserSectionKey): UserNavKey => {
      if (s === 'tier-overview' || s === 'code') return 'subscription'
      return s
    }

    async function persistGameSettings() {
      const gameSettings = {
        cash: { type: cashType, rake: cashRake },
        spins: { type: spinsType, withLimp: spinsLimps },
        mtt: { mode: mttMode },
      }
      window.dispatchEvent(new CustomEvent('rwb:game-settings-change', { detail: gameSettings }))
      try {
        const res = await fetch(routes.workbenchApi.accountsSettingsPatch.href(), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ gameSettings }),
        })
        feedback = res.ok ? '已保存 Analyzer 默认游戏配置。' : '已更新当前会话配置。'
      } catch {
        feedback = '已更新当前会话配置。'
      }
      void handle.update()
    }

    function updateAppearance(patch: Partial<AppearancePrefs>, message?: string) {
      appearance = applyAppearancePrefs({ ...appearance, ...patch })
      if (message) feedback = message
      void handle.update()
    }

    function updateColorSlot(slot: ColorSlotKey, value: string) {
      const nextColors = { ...appearance.colors, [slot]: value }
      const nextCardBack = slot === 'cardBack' ? value : appearance.cardBack
      appearance = applyAppearancePrefs({
        ...appearance,
        preset: 'custom',
        cardBack: nextCardBack,
        colors: nextColors,
      })
      feedback = `已更新 ${slot} 配色并实时生效。`
      void handle.update()
    }

    function selectPreset(presetId: AppearancePresetId) {
      appearance = applyAppearancePrefs(applyPresetToPrefs(appearance, presetId))
      feedback = `已应用 ${APPEARANCE_PRESETS.find((p) => p.id === presetId)?.name ?? presetId} 配色主题。`
      void handle.update()
    }

    async function submitRedeemCode(e: SubmitEvent) {
      e.preventDefault()
      const trimmed = promoCode.trim()
      if (!trimmed) {
        promoError = '请输入有效兑换码（例如 RIVER2026）。'
        void handle.update()
        return
      }
      promoBusy = true
      promoError = ''
      feedback = ''
      void handle.update()
      try {
        const res = await fetch(routes.workbenchApi.redeemCode.href(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: trimmed }),
        })
        const data = (await res.json()) as {
          code?: string
          error?: string
          user?: { subscriptionTier?: string; monthlyHandLimit?: number }
        }
        if (!res.ok) throw new Error(data.error || '兑换码无效。')
        if (data.user?.subscriptionTier) userTier = data.user.subscriptionTier
        if (data.user?.monthlyHandLimit) {
          monthlyHandLimit = data.user.monthlyHandLimit
          quota = { ...quota, limitHands: data.user.monthlyHandLimit }
        }
        invalidateAuthMeCache()
        promoCode = ''
        feedback = `兑换成功 (${data.code ?? trimmed.toUpperCase()})：已激活 ${userTier.toUpperCase()} 权限！`
      } catch (err) {
        promoError = err instanceof Error ? err.message : '兑换失败。'
      } finally {
        promoBusy = false
        void handle.update()
      }
    }

    async function submitInsiderWizard() {
      insiderCompleted = true
      feedback = '感谢参与 River Workbench Insider Program！您的产品调研反馈已保存。'
      try {
        if (Object.keys(existingTrainerPrefs).length === 0 && typeof fetch === 'function') {
          const settingsRes = await fetch(routes.workbenchApi.accountsSettingsGet.href()).catch(() => null)
          if (settingsRes?.ok) {
            const s = (await settingsRes.json()) as { trainerPrefsJson?: string }
            if (s.trainerPrefsJson) {
              try {
                const parsed = JSON.parse(s.trainerPrefsJson) as unknown
                if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                  existingTrainerPrefs = parsed as Record<string, unknown>
                }
              } catch {
                // ignore malformed json
              }
            }
          }
        }
        const mergedTrainerPrefs = {
          ...existingTrainerPrefs,
          insider: {
            formats: insiderFormats,
            stakes: insiderStakes,
            topFeature: insiderTopFeature,
            notes: insiderNotes,
            optIn: insiderOptIn,
            submittedAt: Date.now(),
          },
        }
        existingTrainerPrefs = mergedTrainerPrefs
        await fetch(routes.workbenchApi.accountsSettingsPatch.href(), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            trainerPrefs: mergedTrainerPrefs,
          }),
        })
        invalidateAuthMeCache()
      } catch {
        // ignore offline fallback
      }
      void handle.update()
    }

    handle.queueTask(() => {
      if (handle.signal.aborted) return
      const savedLocale = getLocale()
      if (savedLocale !== locale) {
        locale = savedLocale
        document.documentElement.lang = savedLocale === 'zh' ? 'zh-CN' : savedLocale
        document.documentElement.setAttribute('data-locale', savedLocale)
        void handle.update()
      }
      if (typeof document !== 'undefined') {
        userEmail = document.body?.dataset?.userEmail || userEmail
        userTier = document.body?.dataset?.userTier || userTier
      }
      appearance = loadAppearancePrefs()
      hotkeys = loadHotkeysPrefs()
      replayKeys = currentReplayArrowKeys()
      railKeys = currentStudyActionRailKeys()

      window.addEventListener(
        APPEARANCE_CHANGE_EVENT,
        (e: Event) => {
          const next = (e as CustomEvent<AppearancePrefs>).detail
          if (next) {
            appearance = next
            void handle.update()
          }
        },
        { signal: handle.signal },
      )
      window.addEventListener(
        HOTKEYS_CHANGE_EVENT,
        (e: Event) => {
          const next = (e as CustomEvent<HotkeysPrefs>).detail
          if (next) {
            hotkeys = next
            replayKeys = next.replayer.arrowNav
            void handle.update()
          }
        },
        { signal: handle.signal },
      )
      window.addEventListener(
        LANG_CHANGE_EVENT,
        (e: Event) => {
          const next = (e as CustomEvent<{ locale?: LocaleCode }>).detail?.locale
          if (next) {
            locale = next
            void handle.update()
          }
        },
        { signal: handle.signal },
      )

      // Capture modal key listener
      window.addEventListener(
        'keydown',
        (e: KeyboardEvent) => {
          if (!rebindingTarget) return
          e.preventDefault()
          e.stopPropagation()
          if (e.key === 'Escape') {
            rebindingTarget = null
            setHotkeyCapturePaused(false)
            pendingCombo = ''
            void handle.update()
            return
          }
          const combo = formatKeyCombo(e)
          if (combo) {
            pendingCombo = combo
            void handle.update()
          }
        },
        { capture: true, signal: handle.signal },
      )

      // Hydrate user + quota + settings + subscription plan from API (reusing shared /auth/me/ request)
      void (async () => {
        try {
          const [me, quotaRes, planRes] = await Promise.all([
            fetchAuthMeOnce(),
            fetch(routes.workbenchApi.hhQuota.href(), { signal: handle.signal }).catch(() => null),
            fetch(routes.workbenchApi.subscriptionPlan.href(), { signal: handle.signal }).catch(() => null),
          ])
          if (handle.signal.aborted) return

          if (me) {
            if (me.user) {
              userEmail = me.user.email
              userDisplayName = me.user.displayName
              userTier = me.user.subscriptionTier
              monthlyHandLimit = me.user.monthlyHandLimit
            }
            if (me.quota) {
              quota = {
                ...quota,
                ...me.quota,
              }
            }
            if (me.settings) {
              appearance = hydrateAppearanceFromServer(me.settings)
              hotkeys = hydrateHotkeysFromServer(me.settings)
              replayKeys = hotkeys.replayer.arrowNav
              if (me.settings.gameSettingsJson) {
                try {
                  const gs = JSON.parse(me.settings.gameSettingsJson) as {
                    cash?: { type?: 'General' | 'Simple'; rake?: string }
                    spins?: { type?: 'General' | 'Simple'; withLimp?: 'Yes' | 'No' }
                    mtt?: { mode?: 'Auto' | 'ICM' | 'ChipEV' }
                  }
                  if (gs.cash?.type) cashType = gs.cash.type
                  if (gs.cash?.rake) cashRake = gs.cash.rake
                  if (gs.spins?.type) spinsType = gs.spins.type
                  if (gs.spins?.withLimp) spinsLimps = gs.spins.withLimp
                  if (gs.mtt?.mode) mttMode = gs.mtt.mode
                } catch {
                  // ignore
                }
              }
              if (me.settings.trainerPrefsJson) {
                try {
                  const parsedTp = JSON.parse(me.settings.trainerPrefsJson) as unknown
                  if (parsedTp && typeof parsedTp === 'object' && !Array.isArray(parsedTp)) {
                    existingTrainerPrefs = parsedTp as Record<string, unknown>
                  }
                } catch {
                  // ignore malformed json
                }
              }
            }
          }
          if (quotaRes?.ok) {
            quota = (await quotaRes.json()) as typeof quota
          }
          if (planRes?.ok) {
            const p = (await planRes.json()) as { features?: string[]; plan?: string }
            if (Array.isArray(p.features)) subscriptionFeatures = p.features
            if (p.plan) userTier = p.plan
          }
          void handle.update()
        } catch {
          // ignore
        }
      })()
    })

    const renderBody = (active: UserSectionKey) => {
      const tr = (key: TranslationKey) => t(key, locale)

      switch (active) {
        case 'account': {
          const pct = quota.limitHands > 0 ? Math.min(100, Math.round((quota.usedHands / quota.limitHands) * 100)) : 0
          return (
            <div class="flex flex-col gap-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h1 class="font-heading text-[22px] font-bold text-text-primary">{tr('user.account.title')}</h1>
                <div class="flex items-center gap-2">
                  <a href="/login" class="rw-btn rw-btn-md rw-btn-outline" data-tst="btn-switch-account">
                    切换账户
                  </a>
                  <button
                    type="button"
                    class="rw-btn rw-btn-md border border-error-main/40 bg-error-main/15 text-error-light hover:bg-error-main/25"
                    data-tst="account-logout-btn"
                    mix={on('click', async () => {
                      try {
                        await fetch(routes.workbenchApi.authLogout.href(), { method: 'POST' })
                      } finally {
                        window.location.assign('/login')
                      }
                    })}
                  >
                    注销登录
                  </button>
                </div>
              </div>

              <div class="rw-surface flex flex-col gap-3.5 p-5">
                <div class="flex items-center justify-between border-b border-white/[0.06] pb-3">
                  <span class="text-[13px] text-text-secondary">Email</span>
                  <div class="flex items-center gap-2">
                    <strong class="text-[14px] text-text-primary" data-tst="account-email">
                      {userEmail || '未登录访客'}
                    </strong>
                    <span class="rounded-full border border-primary-main/50 bg-primary-main/15 px-2 py-0.5 text-[10px] font-bold text-primary-main uppercase">
                      {userTier}
                    </span>
                  </div>
                </div>

                <div class="flex items-center justify-between border-b border-white/[0.06] pb-3">
                  <span class="text-[13px] text-text-secondary">Display Name</span>
                  <strong class="text-[14px] text-text-primary">{userDisplayName || '—'}</strong>
                </div>

                <div class="flex flex-col gap-2 border-b border-white/[0.06] pb-3">
                  <div class="flex items-center justify-between">
                    <span class="text-[13px] text-text-secondary">Analyze Hands Quota</span>
                    <div class="flex items-center gap-2">
                      <strong class="text-[13px] text-text-primary tabular-nums" data-tst="hands-usage-count">
                        {quota.usedHands.toLocaleString()} / {quota.limitHands.toLocaleString()} Hands
                      </strong>
                      <a
                        href={routeHref('user', 'subscription')}
                        data-tst="get-more-hands"
                        class="text-[12px] font-semibold text-primary-main hover:underline"
                      >
                        扩充额度 →
                      </a>
                    </div>
                  </div>
                  <div class="h-2 w-full overflow-hidden rounded-full bg-paper-elevation4" data-tst="hands-usage-bar">
                    <div class="h-full rounded-full bg-primary-main transition-all" style={{ width: `${pct}%` }} />
                  </div>
                  <div class="flex justify-between text-[11px] text-text-secondary tabular-nums" data-tst="hands-usage-sub">
                    <span>
                      已导入总手牌：{quota.totalHands} · 准确决策：{quota.correctMoves} · 失误：{quota.mistakeMoves}
                    </span>
                    <span>月度配额使用率 {pct}%</span>
                  </div>
                </div>

                <div class="flex items-center justify-between">
                  <span class="text-[13px] text-text-secondary">Support & Subscription Contact</span>
                  {userEmail ? (
                    <a
                      href={`mailto:${userEmail}?subject=Subscription`}
                      class="text-[12px] text-primary-main hover:underline"
                    >
                      联系客服 ({userEmail})
                    </a>
                  ) : (
                    <a href="/login" class="text-[12px] text-primary-main hover:underline">
                      前往登录
                    </a>
                  )}
                </div>
              </div>

              <div class="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div class="rw-surface p-4">
                  <strong class="text-[14px] text-text-primary">Install Mobile App</strong>
                  <p class="mt-1 text-[12px] text-text-secondary">
                    How to install River Workbench as a progressive web app on iOS & Android.
                  </p>
                </div>
                <div class="rw-surface p-4">
                  <strong class="text-[14px] text-text-primary">Install Desktop App</strong>
                  <p class="mt-1 text-[12px] text-text-secondary">
                    How to install River Workbench as a standalone app on Windows & macOS.
                  </p>
                </div>
              </div>
            </div>
          )
        }

        case 'subscription':
        case 'tier-overview':
        case 'code': {
          const isCodeFocus = active === 'code'
          return (
            <div class="rw-wip-host flex flex-col gap-4 rounded-xl">
              <WipOverlay />
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h1 class="font-heading text-[22px] font-bold text-text-primary">{tr('user.subscription.title')}</h1>
                <div class="flex items-center gap-3 text-[12px]">
                  <a
                    href="/code"
                    data-tst="subscription-header-redeem-code"
                    class="font-semibold text-primary-main hover:underline"
                  >
                    Have a code?
                  </a>
                  <a href="/subscription/tier-overview" class="text-text-secondary hover:text-text-primary hover:underline">
                    账户方案
                  </a>
                </div>
              </div>

              {/* Promo Code Redemption Card (always available, highlighted on /code) */}
              <form
                class={
                  'rw-surface flex flex-col gap-2.5 p-5 ' +
                  (isCodeFocus ? 'border-primary-main/60 bg-primary-main/5' : '')
                }
                data-tst="redeem-code-form"
                mix={on('submit', (e) => {
                  void submitRedeemCode(e)
                })}
              >
                <div class="flex items-center justify-between">
                  <strong class="text-[15px] text-text-primary">Redeem Promo / Gift Code</strong>
                  <span class="rw-badge-new">INSTANT ACTIVATION</span>
                </div>
                <p class="text-[12px] text-text-secondary">
                  输入邀请码或兑换码（例如 <code class="rounded bg-paper-elevation4 px-1.5 py-0.5 text-primary-main">RIVER2026</code>）以更新当前账户的分析额度。
                </p>
                <div class="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="user-promo-code"
                    name="promoCode"
                    type="text"
                    autocomplete="off"
                    aria-label="兑换码"
                    value={promoCode}
                    placeholder="输入兑换码（如 RIVER2026）"
                    data-tst="user-promo-code-input"
                    class="h-9 flex-1 rounded-sm border border-white/15 bg-paper-elevation3 px-3 text-[13px] text-text-primary uppercase focus:border-primary-main focus:outline-none"
                    mix={on('input', (e) => {
                      promoCode = e.currentTarget.value
                      void handle.update()
                    })}
                  />
                  <button
                    type="submit"
                    disabled={promoBusy}
                    data-tst="user-promo-code-submit"
                    class="rw-btn rw-btn-md rw-btn-primary"
                  >
                    {promoBusy ? '验证中…' : '兑换激活'}
                  </button>
                </div>
                {promoError ? (
                  <p role="alert" class="text-[12px] text-error-light">
                    {promoError}
                  </p>
                ) : null}
              </form>

              <div class="rw-surface flex flex-col gap-3 p-5">
                <div class="flex items-center justify-between">
                  <div>
                    <div class="text-[12px] text-text-secondary">NLH & PLO Formats · Cash / MTT / Hu SnG / Spins</div>
                    <strong class="text-[18px] text-text-primary">
                      当前账户方案：{userTier}
                    </strong>
                  </div>
                  <span class="rw-badge-new">ACTIVE</span>
                </div>
                <div class="flex flex-wrap gap-1.5">
                  {subscriptionFeatures.map((feat) => (
                    <span
                      key={feat}
                      class="rounded-sm border border-primary-main/30 bg-primary-main/10 px-2.5 py-1 text-[11px] font-medium text-primary-main"
                    >
                      ✓ {feat}
                    </span>
                  ))}
                </div>
                <div class="text-[12px] text-text-secondary">
                  月度手牌分析上限：<strong class="text-text-primary">{monthlyHandLimit.toLocaleString()} Hands</strong>
                </div>
              </div>

            </div>
          )
        }

        case 'game-settings':
          return (
            <div class="flex flex-col gap-4" data-tst="analyzer-settings">
              <h1 class="font-heading text-[22px] font-bold text-text-primary">{tr('user.gameSettings.title')}</h1>
              <div class="rw-surface flex flex-col gap-5 p-5" data-tst="solver-settings">
                <div data-tst="analyzer-settings-card-cash">
                  <strong class="text-[15px] text-text-primary">Cash Default Solution</strong>
                  <p class="mt-0.5 text-[12px] text-text-secondary">
                    导入 Cash 手牌时默认匹配的求解树类型与抽水结构：
                  </p>
                  <div class="mt-2.5 flex flex-wrap gap-3">
                    <div class="rw-toggle-group">
                      {(['General', 'Simple'] as const).map((tOpt) => (
                        <button
                          key={tOpt}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={cashType === tOpt}
                          mix={on('click', () => {
                            cashType = tOpt
                            void persistGameSettings()
                          })}
                        >
                          {tOpt}
                        </button>
                      ))}
                    </div>
                    <div class="rw-toggle-group">
                      {['NL50', 'NL500', 'GG NL50', 'GG NL500'].map((r) => (
                        <button
                          key={r}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={cashRake === r}
                          mix={on('click', () => {
                            cashRake = r
                            void persistGameSettings()
                          })}
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div class="border-t border-white/[0.06] pt-4" data-tst="analyzer-settings-card-spins">
                  <strong class="text-[15px] text-text-primary">Spins Default Solution</strong>
                  <p class="mt-0.5 text-[12px] text-text-secondary">
                    Spin & Go 赛制默认策略复杂度与前位 Limp 开关：
                  </p>
                  <div class="mt-2.5 flex flex-wrap gap-3">
                    <div class="rw-toggle-group">
                      {(['General', 'Simple'] as const).map((tOpt) => (
                        <button
                          key={tOpt}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={spinsType === tOpt}
                          mix={on('click', () => {
                            spinsType = tOpt
                            void persistGameSettings()
                          })}
                        >
                          {tOpt}
                        </button>
                      ))}
                    </div>
                    <div class="rw-toggle-group">
                      {(['Yes', 'No'] as const).map((l) => (
                        <button
                          key={l}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={spinsLimps === l}
                          mix={on('click', () => {
                            spinsLimps = l
                            void persistGameSettings()
                          })}
                        >
                          Limps: {l}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div class="border-t border-white/[0.06] pt-4" data-tst="analyzer-settings-card-mtt">
                  <strong class="text-[15px] text-text-primary">MTT Default Solution</strong>
                  <p class="mt-0.5 text-[12px] text-text-secondary">
                    锦标赛手牌分析时的默认 ICM / ChipEV 匹配规则：
                  </p>
                  <div class="mt-2.5 flex flex-wrap gap-3">
                    <div class="rw-toggle-group">
                      {(['Auto', 'ICM', 'ChipEV'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={mttMode === mode}
                          mix={on('click', () => {
                            mttMode = mode
                            void persistGameSettings()
                          })}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )

        case 'appearance': {
          const seatCount = activeTableSize
          const chosenSeat = appearance.preferredSeat[seatCount] ?? 0
          return (
            <div class="flex flex-col gap-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h1 class="font-heading text-[22px] font-bold text-text-primary">{tr('user.appearance.title')}</h1>
                <button
                  type="button"
                  class="rw-btn rw-btn-md rw-btn-outline"
                  data-tst="appearance-reset-all"
                  mix={on('click', () => {
                    appearance = applyAppearancePrefs(createDefaultAppearancePrefs())
                    feedback = '已重置所有外观设置为默认值。'
                    void handle.update()
                  })}
                >
                  恢复默认外观
                </button>
              </div>

              {/* 6-Tab Navigation */}
              <div class="rw-toggle-group flex flex-wrap" role="tablist" aria-label="外观设置标签页">
                {APPEARANCE_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    data-tst={`appearance-tab-${tab.id}`}
                    aria-selected={appearanceTab === tab.id}
                    aria-pressed={appearanceTab === tab.id}
                    class="rw-toggle-btn"
                    mix={on('click', () => {
                      appearanceTab = tab.id
                      void handle.update()
                    })}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Tab 1: Colors */}
              {appearanceTab === 'colors' ? (
                <div class="flex flex-col gap-4">
                  <div class="rw-surface flex flex-col gap-4 p-5">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 class="text-[15px] font-semibold text-text-primary">自定义配色插槽 · Colors</h2>
                        <p class="text-[12px] text-text-secondary">
                          修改任意颜色将自动切换为 Custom 方案并实时更新全局 CSS 变量。
                        </p>
                      </div>
                      <select
                        id="appearance-preset-select"
                        name="appearancePreset"
                        aria-label="选择预设配色方案"
                        value={appearance.preset}
                        class="h-8 rounded-sm border border-white/15 bg-paper-elevation3 px-2.5 text-[12px] text-text-primary"
                        mix={on('change', (e) => {
                          selectPreset(e.currentTarget.value as AppearancePresetId)
                        })}
                      >
                        {APPEARANCE_PRESETS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
                      {COLOR_SLOT_GROUPS.map((group) => (
                        <div key={group.title} class="rw-surface-2 flex flex-col gap-2.5 p-3.5">
                          <div class="text-[12px] font-semibold text-text-secondary">{group.title}</div>
                          <div class="grid grid-cols-2 gap-2.5">
                            {group.slots.map((slot) => (
                              <label
                                key={slot.key}
                                for={`appearance-color-${slot.key}`}
                                class="flex items-center justify-between gap-2 rounded-sm bg-paper-elevation3 px-2.5 py-1.5 text-[12px]"
                              >
                                <span class="truncate text-text-primary">{slot.label}</span>
                                <input
                                  id={`appearance-color-${slot.key}`}
                                  name={`color-${slot.key}`}
                                  type="color"
                                  aria-label={slot.label}
                                  data-tst={`color-picker-${slot.key}`}
                                  value={appearance.colors[slot.key]}
                                  class="h-6 w-8 cursor-pointer rounded border border-white/15 bg-transparent p-0"
                                  mix={on('input', (e) => {
                                    updateColorSlot(slot.key, e.currentTarget.value)
                                  })}
                                />
                              </label>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Live Range Matrix & Equity Buckets Preview */}
                  <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div class="rw-surface flex flex-col gap-2.5 p-4" data-tst="appearance-range-grid-preview">
                      <div class="flex items-center justify-between">
                        <strong class="text-[13px] text-text-primary">实时范围矩阵预览 · Range Matrix</strong>
                        <span class="text-[11px] text-text-secondary">方案：{appearance.preset}</span>
                      </div>
                      <div class="grid grid-cols-4 gap-1.5">
                        {PREVIEW_CELLS.map((c) => {
                          const bg = `linear-gradient(90deg, ${appearance.colors.raise} ${c.freqR}%, ${appearance.colors.call} ${c.freqR}% ${c.freqR + c.freqC}%, ${appearance.colors.check} ${c.freqR + c.freqC}% ${c.freqR + c.freqC + c.freqX}%, ${appearance.colors.fold} ${c.freqR + c.freqC + c.freqX}%)`
                          return (
                            <div
                              key={c.hand}
                              class="flex h-14 flex-col justify-between rounded-xs border border-white/10 p-1.5 text-[11px] font-bold text-white"
                              style={{
                                background: bg,
                                textShadow: 'var(--range-cell-text-shadow)',
                              }}
                            >
                              <span>{c.hand}</span>
                              {appearance.showMatrixNumbers ? (
                                <span class="text-right text-[10px] font-medium opacity-90">{c.ev}</span>
                              ) : null}
                            </div>
                          )
                        })}
                      </div>
                    </div>

                    <div class="rw-surface flex flex-col gap-2.5 p-4" data-tst="appearance-eq-buckets-chart">
                      <strong class="text-[13px] text-text-primary">位置与梯度预览 · Range & Players</strong>
                      <div
                        class="h-5 w-full rounded-sm border border-white/10"
                        style={{
                          background: `linear-gradient(90deg, ${appearance.colors.gradientStart}, ${appearance.colors.gradientEnd})`,
                        }}
                      />
                      <div class="flex flex-wrap gap-2 text-[11px]">
                        <span
                          class="rounded-sm px-2.5 py-1 font-semibold text-black"
                          style={{ background: appearance.colors.oop }}
                        >
                          OOP
                        </span>
                        <span
                          class="rounded-sm px-2.5 py-1 font-semibold text-black"
                          style={{ background: appearance.colors.ip }}
                        >
                          IP
                        </span>
                        <span
                          class="rounded-sm px-2.5 py-1 font-semibold text-black"
                          style={{ background: appearance.colors.oopPlus }}
                        >
                          OOP+1
                        </span>
                        <span
                          class="rounded-sm px-2.5 py-1 font-semibold text-black"
                          style={{ background: appearance.colors.range }}
                        >
                          Range
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Tab 2: Trainer Themes (All 11 Presets) */}
              {appearanceTab === 'trainer' ? (
                <div class="rw-surface flex flex-col gap-4 p-5">
                  <div>
                    <h2 class="text-[15px] font-semibold text-text-primary">训练器与矩阵预设主题 · 11 Trainer Themes</h2>
                    <p class="text-[12px] text-text-secondary">
                      覆盖全部 11 款 River Workbench 预设主题，选择即刻应用并保存至账户。
                    </p>
                  </div>
                  <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
                    {APPEARANCE_PRESETS.map((preset) => {
                      const activePreset = appearance.preset === preset.id
                      const fold = preset.colors.fold ?? appearance.colors.fold
                      const call = preset.colors.call ?? appearance.colors.call
                      const raise = preset.colors.raise ?? appearance.colors.raise
                      const overbet = preset.colors.overbet ?? appearance.colors.overbet
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          data-tst={`trainer-theme-${preset.id}`}
                          aria-pressed={activePreset}
                          class={
                            'rw-surface-2 flex flex-col gap-2 p-3 text-left transition ' +
                            (activePreset ? 'border-primary-main bg-primary-main/10' : 'hover:border-white/25')
                          }
                          mix={on('click', () => selectPreset(preset.id))}
                        >
                          <div class="flex h-10 items-center justify-center rounded-sm border border-white/10 px-2" style={{ background: preset.feltBg }}>
                            <div class="flex w-full gap-1">
                              <span class="h-3 flex-1 rounded-xs" style={{ background: fold }} />
                              <span class="h-3 flex-1 rounded-xs" style={{ background: call }} />
                              <span class="h-3 flex-1 rounded-xs" style={{ background: raise }} />
                              <span class="h-3 flex-1 rounded-xs" style={{ background: overbet }} />
                            </div>
                          </div>
                          <div class="flex items-center justify-between">
                            <strong class="text-[13px] text-text-primary">{preset.name}</strong>
                            {activePreset ? <span class="rw-badge-new">ACTIVE</span> : null}
                          </div>
                          <span class="text-[11px] text-text-secondary">{preset.subtitle}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : null}

              {/* Tab 3: Cards (2-vs-4 Color Deck, Colored/Blank Theme, Suit Pickers & Card Back) */}
              {appearanceTab === 'cards' ? (
                <div class="flex flex-col gap-4">
                  <div class="rw-surface flex flex-col gap-4 p-5" data-tst="appearance-card-themes">
                    <h2 class="text-[15px] font-semibold text-text-primary">牌面花色与样式 · Cards</h2>

                    <div class="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <strong class="text-[13px] text-text-primary">花色颜色模式 (Deck Colors)</strong>
                        <p class="text-[11px] text-text-secondary">
                          4 色牌面为方块(♦)使用蓝色、梅花(♣)使用绿色；2 色牌面采用经典红黑配色。
                        </p>
                      </div>
                      <div class="rw-toggle-group">
                        <button
                          type="button"
                          class="rw-toggle-btn"
                          data-tst="deck-colors-4"
                          aria-pressed={appearance.deckColors === 4}
                          mix={on('click', () => updateAppearance({ deckColors: 4 }, '已切换为 4 色牌面。'))}
                        >
                          Four-Color Deck (4色)
                        </button>
                        <button
                          type="button"
                          class="rw-toggle-btn"
                          data-tst="deck-colors-2"
                          aria-pressed={appearance.deckColors === 2}
                          mix={on('click', () => updateAppearance({ deckColors: 2 }, '已切换为 2 色经典牌面。'))}
                        >
                          Two-Color Classic (2色)
                        </button>
                      </div>
                    </div>

                    <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
                      <div>
                        <strong class="text-[13px] text-text-primary">扑克牌底色风格 (Card Theme)</strong>
                        <p class="text-[11px] text-text-secondary">
                          Colored 全彩底牌或 Blank 极简素净样式。
                        </p>
                      </div>
                      <div class="rw-toggle-group">
                        {(['colored', 'blank'] as CardThemeMode[]).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            class="rw-toggle-btn"
                            data-tst={`card-theme-${mode}`}
                            aria-pressed={appearance.cardTheme === mode}
                            mix={on('click', () => updateAppearance({ cardTheme: mode }, `已切换牌面样式为 ${mode}。`))}
                          >
                            {mode === 'colored' ? 'Colored (全彩)' : 'Blank (极简)'}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Suit Color Pickers */}
                    <div class="grid grid-cols-2 gap-2.5 border-t border-white/[0.06] pt-3 sm:grid-cols-4">
                      {(
                        [
                          ['spades', '黑桃 ♠'],
                          ['hearts', '红桃 ♥'],
                          ['diamonds', '方块 ♦'],
                          ['clubs', '梅花 ♣'],
                        ] as const
                      ).map(([key, label]) => (
                        <label
                          key={key}
                          for={`cards-color-${key}`}
                          class="flex items-center justify-between rounded-sm bg-paper-elevation3 px-2.5 py-2 text-[12px]"
                        >
                          <span>{label}</span>
                          <input
                            id={`cards-color-${key}`}
                            name={`cards-color-${key}`}
                            type="color"
                            aria-label={label}
                            value={appearance.colors[key]}
                            class="h-6 w-8 cursor-pointer rounded border border-white/15 bg-transparent p-0"
                            mix={on('input', (e) => updateColorSlot(key, e.currentTarget.value))}
                          />
                        </label>
                      ))}
                    </div>

                    {/* Card Back Swatches */}
                    <div class="flex flex-col gap-2 border-t border-white/[0.06] pt-3" data-tst="appearance-card-backs">
                      <div class="flex items-center justify-between">
                        <strong class="text-[13px] text-text-primary">牌背风格 · Card Back</strong>
                        <input
                          id="appearance-card-back-color"
                          name="cardBackColor"
                          type="color"
                          aria-label="自定义牌背颜色"
                          value={appearance.cardBack}
                          class="h-6 w-8 cursor-pointer rounded border border-white/15 bg-transparent p-0"
                          mix={on('input', (e) => updateColorSlot('cardBack', e.currentTarget.value))}
                        />
                      </div>
                      <div class="flex flex-wrap gap-2">
                        {CARD_BACK_SWATCHES.map((sw) => (
                          <button
                            key={sw.id}
                            type="button"
                            class={
                              'flex items-center gap-2 rounded-sm border px-2.5 py-1.5 text-[12px] transition ' +
                              (appearance.cardBack === sw.color
                                ? 'border-primary-main bg-primary-main/10 text-text-primary'
                                : 'border-white/10 bg-paper-elevation3 text-text-secondary hover:border-white/25')
                            }
                            mix={on('click', () => updateColorSlot('cardBack', sw.color))}
                          >
                            <span class="h-4 w-3 rounded-xs border border-white/20" style={{ background: sw.color }} />
                            <span>{sw.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Live Card Preview */}
                    <div class="rw-surface-2 flex flex-wrap items-center gap-3 p-4">
                      <CardMini rank="A" suit="s" tall />
                      <CardMini rank="K" suit="h" tall />
                      <CardMini rank="Q" suit="d" tall />
                      <CardMini rank="J" suit="c" tall />
                      <div
                        class="flex h-[48px] w-[34px] items-center justify-center rounded-[5px] border border-white/25 shadow-md"
                        style={{ background: appearance.cardBack }}
                        aria-label="Card back preview"
                      >
                        <div class="h-[36px] w-[22px] rounded-xs border border-white/25" />
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Tab 4: Text & Backgrounds */}
              {appearanceTab === 'text' ? (
                <div class="rw-surface flex flex-col gap-4 p-5">
                  <h2 class="text-[15px] font-semibold text-text-primary">文字与背景 · Text & Backgrounds</h2>

                  <div class="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <strong class="text-[13px] text-text-primary">矩阵文字阴影 (Text Shadows)</strong>
                      <p class="text-[11px] text-text-secondary">调整 169 格矩阵与标签文字的抗锯齿阴影效果。</p>
                    </div>
                    <div class="rw-toggle-group">
                      {(
                        [
                          ['none', 'None'],
                          ['drop', 'Drop'],
                          ['raised', 'Raised'],
                          ['outlined', 'Outlined'],
                        ] as Array<[TextShadowStyle, string]>
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          class="rw-toggle-btn"
                          data-tst={`text-shadow-${id}`}
                          aria-pressed={appearance.textShadow === id}
                          mix={on('click', () => updateAppearance({ textShadow: id }, `已设置文字阴影为 ${label}。`))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label class="flex cursor-pointer items-center justify-between border-t border-white/[0.06] pt-3" for="appearance-show-matrix-numbers">
                    <div>
                      <strong class="text-[13px] text-text-primary">在矩阵格子内显示数字 (Show Matrix Numbers)</strong>
                      <div class="text-[11px] text-text-secondary">切换是否在 13×13 矩阵单元格右下角显示频率/EV 数值</div>
                    </div>
                    <input
                      id="appearance-show-matrix-numbers"
                      name="showMatrixNumbers"
                      type="checkbox"
                      checked={appearance.showMatrixNumbers}
                      data-tst="toggle-show-numbers"
                      mix={on('change', (e) =>
                        updateAppearance({ showMatrixNumbers: e.currentTarget.checked }, '已更新矩阵数值显示。'),
                      )}
                    />
                  </label>

                  <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
                    <div>
                      <strong class="text-[13px] text-text-primary">界面明暗主题 (Surface Theme)</strong>
                      <div class="text-[11px] text-text-secondary">切换深色暗黑或亮色对比背景</div>
                    </div>
                    <div class="rw-toggle-group">
                      {(['dark', 'light'] as const).map((th) => (
                        <button
                          key={th}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={appearance.theme === th}
                          mix={on('click', () => updateAppearance({ theme: th }, `已切换为 ${th} 表面主题。`))}
                        >
                          {th === 'dark' ? 'Dark (深色)' : 'Light (浅色)'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Tab 5: Preferred Seat (Table Sizes 2..10) */}
              {appearanceTab === 'seat' ? (
                <div class="rw-surface flex flex-col gap-4 p-5">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 class="text-[15px] font-semibold text-text-primary">偏好座位 · Preferred Seat (2–10 Max)</h2>
                      <p class="text-[12px] text-text-secondary">
                        为不同人数牌桌设置 Hero 固定视角位置，训练器与牌谱回放会自动旋转牌桌。
                      </p>
                    </div>
                    <button
                      type="button"
                      class="rw-btn rw-btn-sm rw-btn-outline"
                      data-tst="appearance-hero-seats-reset"
                      mix={on('click', () =>
                        updateAppearance(
                          { preferredSeat: { 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0 } },
                          '已重置所有人数牌桌的默认座位。',
                        ),
                      )}
                    >
                      重置所有座位
                    </button>
                  </div>

                  {/* Table Size Pills 2..10 */}
                  <div class="flex flex-wrap gap-1.5">
                    {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((size) => (
                      <button
                        key={size}
                        type="button"
                        data-tst={`appearance-seat-table-${size}`}
                        class={
                          'h-8 rounded-sm border px-3 text-[12px] font-semibold transition ' +
                          (activeTableSize === size
                            ? 'border-primary-main bg-primary-main/15 text-primary-main'
                            : 'border-white/10 bg-paper-elevation3 text-text-secondary hover:text-text-primary')
                        }
                        mix={on('click', () => {
                          activeTableSize = size
                          void handle.update()
                        })}
                      >
                        {size}-Max
                      </button>
                    ))}
                  </div>

                  {/* Interactive Table Seat Ring */}
                  <div class="rw-surface-2 flex flex-col items-center gap-4 p-5">
                    <div class="flex h-36 w-full max-w-md flex-col items-center justify-center rounded-full border-4 border-paper-elevation6 bg-[#132520] shadow-inner">
                      <span class="text-[12px] font-semibold text-primary-main">{seatCount}-Max 牌桌</span>
                      <span class="text-[11px] text-text-secondary">当前 Hero 偏好座位：Seat {chosenSeat + 1}</span>
                    </div>
                    <div class="flex flex-wrap justify-center gap-2">
                      {Array.from({ length: seatCount }, (_, idx) => (
                        <button
                          key={idx}
                          type="button"
                          aria-pressed={chosenSeat === idx}
                          class={
                            'rounded-sm border px-3 py-1.5 text-[12px] font-semibold transition ' +
                            (chosenSeat === idx
                              ? 'border-primary-main bg-primary-main text-button-primary-contrastText'
                              : 'border-white/15 bg-paper-elevation4 text-text-primary hover:border-primary-main/50')
                          }
                          mix={on('click', () => {
                            const nextSeats = { ...appearance.preferredSeat, [seatCount]: idx }
                            updateAppearance({ preferredSeat: nextSeats }, `已设置 ${seatCount}-Max 偏好座位为 Seat ${idx + 1}。`)
                          })}
                        >
                          Seat {idx + 1} {chosenSeat === idx ? '(Hero)' : ''}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Tab 6: Other (Bet/EV Units & Actions Grouping) */}
              {appearanceTab === 'other' ? (
                <div class="rw-surface flex flex-col gap-4 p-5" data-tst="appearance-ev-icm-preview">
                  <h2 class="text-[15px] font-semibold text-text-primary">其他显示设置 · Bet / EV / Grouping</h2>

                  <div class="flex flex-wrap items-center justify-between gap-3">
                    <strong class="text-[13px] text-text-primary">下注单位显示 (Display Bet As)</strong>
                    <div class="rw-toggle-group">
                      {(
                        [
                          ['bb', 'bb'],
                          ['pot%', 'pot%'],
                          ['bb+pot%', 'bb + pot%'],
                          ['pot%+bb', 'pot% + bb'],
                        ] as Array<[BetDisplayUnit, string]>
                      ).map(([u, label]) => (
                        <button
                          key={u}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={appearance.displayBetAs === u}
                          mix={on('click', () => updateAppearance({ displayBetAs: u }, `下注单位已切换为 ${label}。`))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
                    <strong class="text-[13px] text-text-primary">EV 单位显示 (Display EV As)</strong>
                    <div class="rw-toggle-group">
                      {(
                        [
                          ['bb', 'EV(bb)'],
                          ['pct', 'EV%'],
                        ] as Array<[EvDisplayUnit, string]>
                      ).map(([u, label]) => (
                        <button
                          key={u}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={appearance.displayEvAs === u}
                          mix={on('click', () => updateAppearance({ displayEvAs: u }, `EV 单位已切换为 ${label}。`))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
                    <strong class="text-[13px] text-text-primary">MTT EV 显示模式</strong>
                    <div class="rw-toggle-group">
                      {(
                        [
                          ['cste', '% Prize Pool'],
                          ['bb', 'Chip EV (bb)'],
                          ['icm', 'ICM $'],
                        ] as Array<[MttEvDisplayUnit, string]>
                      ).map(([u, label]) => (
                        <button
                          key={u}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={appearance.displayMttEvAs === u}
                          mix={on('click', () => updateAppearance({ displayMttEvAs: u }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
                    <strong class="text-[13px] text-text-primary">Range 图表样式</strong>
                    <div class="rw-toggle-group">
                      {(
                        [
                          ['centered', '居中对齐'],
                          ['left', '左对齐'],
                          ['bars', '柱状图'],
                        ] as Array<[RangeChartStyle, string]>
                      ).map(([st, label]) => (
                        <button
                          key={st}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={appearance.rangeChartStyle === st}
                          mix={on('click', () => updateAppearance({ rangeChartStyle: st }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
                    <strong class="text-[13px] text-text-primary">行动分组 (Actions Grouping)</strong>
                    <div class="rw-toggle-group">
                      {(
                        [
                          ['none', '不分组 (None)'],
                          ['4', '4 组 (4 Groups)'],
                          ['all', '全部合并 (All)'],
                        ] as Array<[ActionsGroupingMode, string]>
                      ).map(([g, label]) => (
                        <button
                          key={g}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={appearance.actionsGrouping === g}
                          mix={on('click', () => updateAppearance({ actionsGrouping: g }, `行动分组已设为 ${label}。`))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="rw-surface-2 flex items-center justify-between px-3.5 py-2.5 text-[12px]">
                    <span class="text-text-secondary">实时格式化示例 (Pot 10bb · Bet 3.3bb · EV +1.45bb)：</span>
                    <strong class="text-primary-main tabular-nums">
                      Bet {formatBetValue(3.3, 10, appearance.displayBetAs)} · EV {formatEvValue(1.45, 10, appearance.displayEvAs)}
                    </strong>
                  </div>
                </div>
              ) : null}
            </div>
          )
        }

        case 'hotkeys':
          return (
            <div class="flex flex-col gap-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h1 class="font-heading text-[22px] font-bold text-text-primary">{tr('user.hotkeys.title')}</h1>
                <button
                  type="button"
                  class="rw-btn rw-btn-md rw-btn-outline"
                  data-tst="hotkeys-reset-default"
                  mix={on('click', () => {
                    hotkeys = resetHotkeysToDefault()
                    replayKeys = true
                    applyStudyActionRailKeys(true)
                    railKeys = true
                    feedback = '已将全部快捷键恢复为默认值 (Reset to default)。'
                    void handle.update()
                  })}
                >
                  Reset to default
                </button>
              </div>

              {/* Local Replay & Study Rail quick toggles preserved for existing settings-hotkeys integration */}
              <div class="rw-surface flex flex-col gap-3 p-4">
                <label class="flex cursor-pointer items-center justify-between gap-4" for="hotkeys-replay-arrows">
                  <div>
                    <strong class="text-[13px] text-text-primary">分析器实录回放方向键 (← / →)</strong>
                    <div class="text-[12px] text-text-secondary">控制 Replayer 是否响应方向键逐步推进</div>
                  </div>
                  <input
                    id="hotkeys-replay-arrows"
                    name="replayArrowKeys"
                    type="checkbox"
                    checked={replayKeys}
                    mix={on('change', (e) => {
                      replayKeys = e.currentTarget.checked
                      applyReplayArrowKeys(replayKeys)
                      hotkeys = saveHotkeysPrefs({
                        ...hotkeys,
                        replayer: { ...hotkeys.replayer, arrowNav: replayKeys },
                      })
                      feedback = '已保存回放快捷键偏好。'
                      void handle.update()
                    })}
                  />
                </label>
                <label class="flex cursor-pointer items-center justify-between gap-4 border-t border-white/[0.06] pt-3" for="hotkeys-study-rail">
                  <div>
                    <strong class="text-[13px] text-text-primary">Study 行动轨键盘导航 (← / → / Home / End)</strong>
                    <div class="text-[12px] text-text-secondary">允许使用方向键浏览 Study 行动线节点</div>
                  </div>
                  <input
                    id="hotkeys-study-rail"
                    name="studyActionRailKeys"
                    type="checkbox"
                    checked={railKeys}
                    mix={on('change', (e) => {
                      railKeys = e.currentTarget.checked
                      applyStudyActionRailKeys(railKeys)
                      feedback = '已保存行动轨快捷键偏好。'
                      void handle.update()
                    })}
                  />
                </label>
              </div>

              {/* All 5 Workbench Hotkey Categories */}
              <div class="flex flex-col gap-3.5">
                {HOTKEY_CATEGORIES.map((cat) => {
                  const items = HOTKEY_CATALOG.filter((item) => item.category === cat.id)
                  const groupBindings = hotkeys[cat.id] as Record<string, string | boolean>
                  return (
                    <div key={cat.id} class="rw-surface flex flex-col gap-2 p-4" data-tst={`hotkey-group-${cat.id}`}>
                      <div class="mb-1 flex items-center justify-between">
                        <h2 class="text-[14px] font-semibold text-primary-main">
                          {cat.labelZh} · {cat.labelEn}
                        </h2>
                        <span class="text-[11px] text-text-secondary">{items.length} 项绑定</span>
                      </div>
                      {items.map((item) => {
                        const currentKey = String(groupBindings[item.action] ?? item.defaultKey)
                        return (
                          <div
                            key={`${cat.id}.${item.action}`}
                            class="rw-surface-2 flex items-center justify-between gap-3 px-3 py-2 text-[13px]"
                          >
                            <div class="min-w-0">
                              <div class="font-medium text-text-primary">{item.labelZh}</div>
                              <div class="text-[11px] text-text-secondary">{item.descriptionZh}</div>
                            </div>
                            <button
                              type="button"
                              data-tst={`hotkey-bind-${cat.id}-${item.action}`}
                              class="inline-flex shrink-0 items-center gap-2 rounded-sm border border-white/15 bg-paper-elevation5 px-2.5 py-1 text-[12px] font-semibold text-text-primary transition hover:border-primary-main hover:text-primary-main"
                              mix={on('click', () => {
                                pendingCombo = ''
                                setHotkeyCapturePaused(true)
                                rebindingTarget = {
                                  category: cat.id,
                                  action: item.action,
                                  label: item.labelZh,
                                  current: currentKey,
                                }
                                void handle.update()
                              })}
                            >
                              <kbd class="font-mono">{currentKey}</kbd>
                              <span class="text-[10px] text-text-secondary">修改</span>
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  )
                })}
              </div>

              {/* Interactive "Press any key..." Modal */}
              {rebindingTarget ? (
                <div
                  class="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
                  role="dialog"
                  aria-modal="true"
                  data-tst="hotkey-capture-modal"
                >
                  <div class="flex w-full max-w-sm flex-col gap-4 rounded-lg border border-white/15 bg-paper-elevation2 p-5 shadow-elevation-9">
                    <div>
                      <h3 class="font-heading text-[16px] font-semibold text-text-primary">重新绑定快捷键</h3>
                      <p class="mt-1 text-[12px] text-text-secondary">{rebindingTarget.label}</p>
                    </div>
                    <div class="flex flex-col items-center gap-2 rounded-md border border-dashed border-primary-main/40 bg-paper-elevation3 py-6 text-center">
                      <span class="text-[13px] font-medium text-text-secondary">
                        {pendingCombo ? '已捕获按键组合：' : 'Press any key...（请按下新的快捷键组合）'}
                      </span>
                      <kbd class="rounded-sm border border-white/20 bg-paper-elevation5 px-3 py-1.5 font-mono text-[16px] font-bold text-primary-main">
                        {pendingCombo || rebindingTarget.current}
                      </kbd>
                    </div>
                    <div class="flex justify-end gap-2">
                      <button
                        type="button"
                        class="rw-btn rw-btn-md rw-btn-outline"
                        mix={on('click', () => {
                          rebindingTarget = null
                          pendingCombo = ''
                          setHotkeyCapturePaused(false)
                          void handle.update()
                        })}
                      >
                        取消 (Esc)
                      </button>
                      <button
                        type="button"
                        class="rw-btn rw-btn-md rw-btn-primary"
                        disabled={!pendingCombo}
                        data-tst="hotkey-capture-save"
                        mix={on('click', () => {
                          if (rebindingTarget && pendingCombo) {
                            hotkeys = updateHotkeyBinding(rebindingTarget.category, rebindingTarget.action, pendingCombo)
                            feedback = `已将「${rebindingTarget.label}」绑定为 ${pendingCombo}。`
                          }
                          rebindingTarget = null
                          pendingCombo = ''
                          setHotkeyCapturePaused(false)
                          void handle.update()
                        })}
                      >
                        确认保存
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          )

        case 'insider':
          return (
            <div class="flex flex-col gap-4">
              <h1 class="font-heading text-[22px] font-bold text-text-primary">{tr('user.insider.title')}</h1>
              <div class="rw-surface flex flex-col gap-4 p-5">
                <div>
                  <h2 class="text-[18px] font-bold text-text-primary">Help Us Build a Better River Workbench</h2>
                  <p class="mt-1 text-[13px] text-text-secondary">
                    Get early access to new features, influence product roadmap, and speak directly with the product team.
                  </p>
                </div>

                {/* Progress Indicator */}
                <div class="flex gap-1.5">
                  {[1, 2, 3, 4, 5].map((stepNum) => (
                    <button
                      key={stepNum}
                      type="button"
                      class={
                        'h-2 flex-1 rounded-full transition ' +
                        (stepNum <= insiderStep ? 'bg-primary-main' : 'bg-paper-elevation5')
                      }
                      aria-label={`Step ${stepNum}`}
                      mix={on('click', () => {
                        insiderStep = stepNum
                        void handle.update()
                      })}
                    />
                  ))}
                </div>

                <div class="rw-surface-2 flex flex-col gap-3 p-4">
                  <div class="text-[12px] font-semibold text-primary-main">Step {insiderStep} of 5</div>

                  {insiderStep === 1 ? (
                    <>
                      <div class="text-[14px] font-semibold text-text-primary">What poker formats do you play?</div>
                      <div class="flex flex-wrap gap-2">
                        {INSIDER_FORMATS.map((fmt) => {
                          const selected = insiderFormats.includes(fmt.id)
                          return (
                            <button
                              key={fmt.id}
                              type="button"
                              data-tst={fmt.tst}
                              aria-pressed={selected}
                              class={
                                'rw-toggle-btn border ' +
                                (selected ? 'border-primary-main bg-primary-main/15 text-primary-main' : 'border-white/10')
                              }
                              mix={on('click', () => {
                                insiderFormats = selected
                                  ? insiderFormats.filter((x) => x !== fmt.id)
                                  : [...insiderFormats, fmt.id]
                                void handle.update()
                              })}
                            >
                              {fmt.label}
                            </button>
                          )
                        })}
                      </div>
                    </>
                  ) : null}

                  {insiderStep === 2 ? (
                    <>
                      <div class="text-[14px] font-semibold text-text-primary">What stakes do you primarily play?</div>
                      <div class="flex flex-wrap gap-2">
                        {[
                          'Micro Stakes (NL2 - NL25)',
                          'Mid Stakes (NL50 - NL200)',
                          'High Stakes (NL500+)',
                          'MTT Low/Mid ($5 - $55)',
                          'MTT High ($109+)',
                        ].map((s) => (
                          <button
                            key={s}
                            type="button"
                            class="rw-toggle-btn"
                            aria-pressed={insiderStakes === s}
                            mix={on('click', () => {
                              insiderStakes = s
                              void handle.update()
                            })}
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : null}

                  {insiderStep === 3 ? (
                    <>
                      <div class="text-[14px] font-semibold text-text-primary">Which feature matters most to your study?</div>
                      <div class="flex flex-wrap gap-2">
                        {[
                          'Custom AI Solving & Nodelocking',
                          'Practice Trainer & Drills',
                          'Hand History Analyzer & Reports',
                          'PLO4 / PLO5 Library',
                          'Aggregated Flop Reports',
                        ].map((feat) => (
                          <button
                            key={feat}
                            type="button"
                            class="rw-toggle-btn"
                            aria-pressed={insiderTopFeature === feat}
                            mix={on('click', () => {
                              insiderTopFeature = feat
                              void handle.update()
                            })}
                          >
                            {feat}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : null}

                  {insiderStep === 4 ? (
                    <>
                      <label for="insider-notes" class="text-[14px] font-semibold text-text-primary">
                        Any specific workflow or feature requests?
                      </label>
                      <textarea
                        id="insider-notes"
                        name="insiderNotes"
                        rows={3}
                        value={insiderNotes}
                        placeholder="告诉我们您最希望优先改进或新增的求解/分析能力…"
                        class="w-full rounded-sm border border-white/15 bg-paper-elevation1 p-2.5 text-[12px] text-text-primary focus:border-primary-main focus:outline-none"
                        mix={on('input', (e) => {
                          insiderNotes = e.currentTarget.value
                          void handle.update()
                        })}
                      />
                    </>
                  ) : null}

                  {insiderStep === 5 ? (
                    <>
                      <div class="text-[14px] font-semibold text-text-primary">Confirm Insider Early Access</div>
                      <label for="insider-opt-in" class="flex cursor-pointer items-center gap-2.5 text-[13px] text-text-secondary">
                        <input
                          id="insider-opt-in"
                          name="insiderOptIn"
                          type="checkbox"
                          checked={insiderOptIn}
                          mix={on('change', (e) => {
                            insiderOptIn = e.currentTarget.checked
                            void handle.update()
                          })}
                        />
                        <span>愿意接收 River Workbench 测试版邀请与问卷回访 ({userEmail || '当前账户'})</span>
                      </label>
                      {insiderCompleted ? (
                        <div class="rounded-sm border border-primary-main/30 bg-primary-main/10 px-3 py-2 text-[12px] text-primary-main">
                          ✓ 已登记为 Insider Program 测试成员（关注赛制：{insiderFormats.join(', ') || '全部'}）。
                        </div>
                      ) : null}
                    </>
                  ) : null}

                  <div class="mt-1 flex items-center justify-between">
                    <button
                      type="button"
                      class="rw-btn rw-btn-md rw-btn-outline"
                      disabled={insiderStep === 1}
                      mix={on('click', () => {
                        insiderStep = Math.max(1, insiderStep - 1)
                        void handle.update()
                      })}
                    >
                      Previous
                    </button>
                    {insiderStep < 5 ? (
                      <button
                        type="button"
                        class="rw-btn rw-btn-md rw-btn-primary"
                        data-tst="insider-next-step"
                        mix={on('click', () => {
                          insiderStep = Math.min(5, insiderStep + 1)
                          void handle.update()
                        })}
                      >
                        Next Step
                      </button>
                    ) : (
                      <button
                        type="button"
                        class="rw-btn rw-btn-md rw-btn-primary"
                        data-tst="insider-submit"
                        mix={on('click', () => {
                          void submitInsiderWizard()
                        })}
                      >
                        Submit Application
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )

        case 'lang':
          return (
            <div class="flex flex-col gap-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h1 class="font-heading text-[22px] font-bold text-text-primary">{tr('user.lang.title')}</h1>
                <div class="flex items-center gap-3 text-[12px]">
                  <a href="/" class="text-primary-main hover:underline">
                    {tr('user.lang.backHome')}
                  </a>
                  <a href={routeHref('study', 'coaching')} class="text-text-secondary hover:text-text-primary hover:underline">
                    翻译反馈 Discord
                  </a>
                </div>
              </div>
              <div class="rw-surface grid grid-cols-1 gap-2.5 p-4 sm:grid-cols-2 md:grid-cols-3">
                {SUPPORTED_LANGUAGES.map((l) => {
                  const selected = locale === l.code
                  return (
                    <button
                      key={l.code}
                      type="button"
                      data-tst={`language-card-${l.code}`}
                      aria-pressed={selected}
                      class={
                        'rw-surface-2 flex flex-col gap-1 p-3.5 text-left transition ' +
                        (selected ? 'border-primary-main bg-primary-main/10' : 'hover:border-white/25')
                      }
                      mix={on('click', async () => {
                        locale = await setLocale(l.code)
                        feedback = `已切换语言为 ${l.native} (${l.name}) 并持久化到账户设置。`
                        void handle.update()
                      })}
                    >
                      <div class="flex items-center justify-between gap-2">
                        <strong class="text-[14px] text-text-primary">{l.name}</strong>
                        {l.experimental ? (
                          <span class="rounded-full border border-warning-main/50 bg-warning-main/10 px-1.5 py-0.5 text-[9px] font-semibold text-warning-main uppercase">
                            Experimental
                          </span>
                        ) : selected ? (
                          <span class="rw-badge-new">ACTIVE</span>
                        ) : null}
                      </div>
                      <div class="text-[12px] text-text-secondary">{l.native}</div>
                    </button>
                  )
                })}
              </div>
            </div>
          )
      }
    }

    return () => {
      const active = sec()
      const currentNav = activeNavId(active)
      const tr = (key: TranslationKey) => t(key, locale)

      return (
        <section
          id="user"
          data-view="user"
          class="rw-settings-shell"
          aria-label="账户与设置"
        >
          <nav class="rw-settings-nav" aria-label="设置分类">
            {USER_NAV.map((item) => (
              <a
                key={item.id}
                href={routeHref('user', item.id)}
                class="rw-settings-link"
                aria-current={currentNav === item.id ? 'page' : undefined}
              >
                <WorkbenchIcon name={item.icon} class="h-[17px] w-[17px]" />
                <span>{tr(item.labelKey)}</span>
              </a>
            ))}
          </nav>
          <div class="flex min-w-0 flex-col gap-3">
            {renderBody(active)}
            {feedback ? (
              <p role="status" class="rounded-sm border border-primary-main/30 bg-primary-main/10 px-3 py-2 text-[13px] text-primary-main">
                {feedback}
              </p>
            ) : null}
          </div>
        </section>
      )
    }
  },
)
