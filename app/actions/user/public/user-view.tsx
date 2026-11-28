/**
 * Remix 3 client entry for RiverBench User Settings & Account workspace (/user/:section, /subscription, /code).
 */
import { clientEntry, on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'

import {
  createDefaultAppearancePrefs,
  createDefaultHotkeysPrefs,
  type AppearancePrefs,
  type AppearancePresetId,
  type ColorSlotKey,
  type HotkeysPrefs,
} from '../../../data/public/settings-defaults.ts'
import { routes } from '../../../routes.ts'
import {
  APPEARANCE_CHANGE_EVENT,
  APPEARANCE_PRESETS,
  applyAppearancePrefs,
  applyPresetToPrefs,
  hydrateAppearanceFromServer,
  loadAppearancePrefs,
} from '../../../ui/public/appearance-engine.ts'
import {
  HOTKEYS_CHANGE_EVENT,
  formatKeyCombo,
  hydrateHotkeysFromServer,
  loadHotkeysPrefs,
  resetHotkeysToDefault,
  saveHotkeysPrefs,
  setHotkeyCapturePaused,
  updateHotkeyBinding,
  type HotkeyCategory,
} from '../../../ui/public/hotkeys-engine.ts'
import {
  LANG_CHANGE_EVENT,
  getLocale,
  setLocale,
  t,
  type LocaleCode,
  type TranslationKey,
} from '../../../ui/public/i18n.ts'
import { WorkbenchIcon, WipOverlay, type IconName } from '../../../ui/public/icons.tsx'
import { fetchAuthMeOnce, invalidateAuthMeCache, routeHref } from '../../../ui/public/navigation.tsx'
import {
  applyReplayArrowKeys,
  applyStudyActionRailKeys,
  currentReplayArrowKeys,
  currentStudyActionRailKeys,
} from '../../../ui/public/settings-hotkeys.ts'
import { UserPlanSummary, UserRedeemCodeForm, UserPlanFeatures } from './user-subscription-ui.tsx'
import { UserGameSettings } from './user-game-settings.tsx'
import { AppearanceColors } from './user-appearance-colors.tsx'
import { AppearanceCards } from './user-appearance-cards.tsx'
import { AppearanceTableTheme, AppearancePreferredSeat } from './user-appearance-table.tsx'
import { AppearanceEvIcm } from './user-appearance-ev.tsx'
import { HotkeyGroups, HotkeyCaptureDialog } from './user-hotkeys-ui.tsx'
import { UserLanguageGrid } from './user-language-grid.tsx'

export type UserSectionKey =
  | 'account'
  | 'subscription'
  | 'tier-overview'
  | 'code'
  | 'game-settings'
  | 'appearance'
  | 'hotkeys'
  | 'lang'

type UserNavKey = 'account' | 'subscription' | 'game-settings' | 'appearance' | 'hotkeys' | 'lang'

const USER_NAV: Array<{ id: UserNavKey; labelKey: TranslationKey; defaultLabel: string; icon: IconName }> = [
  { id: 'account', labelKey: 'user.nav.account', defaultLabel: '账户', icon: 'account' },
  { id: 'subscription', labelKey: 'user.nav.subscription', defaultLabel: '订阅', icon: 'subscription' },
  { id: 'game-settings', labelKey: 'user.nav.gameSettings', defaultLabel: '分析设置', icon: 'settings' },
  { id: 'appearance', labelKey: 'user.nav.appearance', defaultLabel: '外观', icon: 'appearance' },
  { id: 'hotkeys', labelKey: 'user.nav.hotkeys', defaultLabel: '快捷键', icon: 'hotkeys' },
  { id: 'lang', labelKey: 'user.nav.lang', defaultLabel: '语言', icon: 'lang' },
]

type AppearanceTabKey = 'colors' | 'cards' | 'text' | 'seat' | 'other'

const APPEARANCE_TABS: ReadonlyArray<{ id: AppearanceTabKey; label: string }> = [
  { id: 'colors', label: 'Colors' },
  { id: 'cards', label: 'Cards' },
  { id: 'text', label: 'Text & Backgrounds' },
  { id: 'seat', label: 'Preferred Seat' },
  { id: 'other', label: '其他' },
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
    let quota = {
      usedHands: 0,
      limitHands: 10,
      totalHands: 0,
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
        const bodyEmail = document.body?.dataset?.userEmail || ''
        if (bodyEmail) {
          userEmail = bodyEmail
          userTier = document.body?.dataset?.userTier || userTier
        }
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
          const [me, planRes] = await Promise.all([
            fetchAuthMeOnce(),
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
            }
          }
          if (!me?.quota) {
            const quotaRes = await fetch(routes.workbenchApi.hhQuota.href(), { signal: handle.signal }).catch(() => null)
            if (quotaRes?.ok) quota = (await quotaRes.json()) as typeof quota
          }
          if (planRes?.ok) {
            const p = (await planRes.json()) as { features?: string[]; plan?: string }
            if (Array.isArray(p.features)) subscriptionFeatures = p.features
            if (p.plan) userTier = p.plan
          }
          if (!handle.signal.aborted) void handle.update()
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

              <UserPlanSummary
                userEmail={userEmail}
                userTier={userTier}
                userDisplayName={userDisplayName}
                quota={quota}
                pct={pct}
              />

              <div class="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div class="rw-surface p-4">
                  <strong class="text-[14px] text-text-primary">Install Mobile App</strong>
                  <p class="mt-1 text-[12px] text-text-secondary">
                    How to install RiverBench as a progressive web app on iOS & Android.
                  </p>
                </div>
                <div class="rw-surface p-4">
                  <strong class="text-[14px] text-text-primary">Install Desktop App</strong>
                  <p class="mt-1 text-[12px] text-text-secondary">
                    How to install RiverBench as a standalone app on Windows & macOS.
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
          const onPromoCodeInput = (e: Dispatched<Event, HTMLInputElement>) => {
            promoCode = e.currentTarget.value
            void handle.update()
          }

          return (
            <div class="rw-wip-host flex flex-col gap-4 rounded-xl">
              <WipOverlay />
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h1 class="font-heading text-[22px] font-bold text-text-primary">{tr('user.subscription.title')}</h1>
              </div>

              {/* Promo Code Redemption Card (always available, highlighted on /code) */}
              <UserRedeemCodeForm
                isCodeFocus={isCodeFocus}
                submitRedeemCode={submitRedeemCode}
                promoCode={promoCode}
                promoBusy={promoBusy}
                promoError={promoError}
                onPromoCodeInput={onPromoCodeInput}
              />

              <UserPlanFeatures
                userTier={userTier}
                subscriptionFeatures={subscriptionFeatures}
                monthlyHandLimit={monthlyHandLimit}
              />

            </div>
          )
        }

        case 'game-settings':
          return (
            <div class="flex flex-col gap-4" data-tst="analyzer-settings">
              <h1 class="font-heading text-[22px] font-bold text-text-primary">{tr('user.gameSettings.title')}</h1>
              <UserGameSettings
                cashType={cashType}
                cashRake={cashRake}
                spinsType={spinsType}
                spinsLimps={spinsLimps}
                mttMode={mttMode}
                onCashTypeClick={(tOpt) => {
  cashType = tOpt
  void persistGameSettings()
}}
                onCashRakeClick={(r) => {
  cashRake = r
  void persistGameSettings()
}}
                onSpinsTypeClick={(tOpt) => {
  spinsType = tOpt
  void persistGameSettings()
}}
                onSpinsLimpsClick={(l) => {
  spinsLimps = l
  void persistGameSettings()
}}
                onMttModeClick={(mode) => {
  mttMode = mode
  void persistGameSettings()
}}
              />
            </div>
          )

        case 'appearance': {
          const seatCount = activeTableSize
          const chosenSeat = appearance.preferredSeat[seatCount] ?? 0
          const onActiveTableSizeClick = (size: number) => {
            activeTableSize = size
            void handle.update()
          }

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
                <AppearanceColors
                  appearance={appearance}
                  selectPreset={selectPreset}
                  updateColorSlot={updateColorSlot}
                />
              ) : null}

              {/* Tab 2: Cards (2-vs-4 Color Deck, Colored/Blank Theme, Suit Pickers & Card Back) */}
              {appearanceTab === 'cards' ? (
                <AppearanceCards
                  appearance={appearance}
                  updateAppearance={updateAppearance}
                  updateColorSlot={updateColorSlot}
                />
              ) : null}

              {/* Tab 4: Text & Backgrounds */}
              {appearanceTab === 'text' ? (
                <AppearanceTableTheme appearance={appearance} updateAppearance={updateAppearance} />
              ) : null}

              {/* Tab 5: Preferred Seat (Table Sizes 2..10) */}
              {appearanceTab === 'seat' ? (
                <AppearancePreferredSeat
                  updateAppearance={updateAppearance}
                  activeTableSize={activeTableSize}
                  seatCount={seatCount}
                  chosenSeat={chosenSeat}
                  appearance={appearance}
                  onActiveTableSizeClick={onActiveTableSizeClick}
                />
              ) : null}

              {/* Tab 6: Other (Bet/EV Units & Actions Grouping) */}
              {appearanceTab === 'other' ? (
                <AppearanceEvIcm appearance={appearance} updateAppearance={updateAppearance} />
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

              {/* All 5 Workbench Hotkey Categories (with contextual Arrow-Key toggles integrated in-place) */}
              <HotkeyGroups
                hotkeys={hotkeys}
                railKeys={railKeys}
                replayKeys={replayKeys}
                onRailKeysChange={(e) => {
  railKeys = e.currentTarget.checked
  applyStudyActionRailKeys(railKeys)
  feedback = '已保存行动轨快捷键偏好。'
  void handle.update()
}}
                onReplayKeysChange={(e) => {
  replayKeys = e.currentTarget.checked
  applyReplayArrowKeys(replayKeys)
  hotkeys = saveHotkeysPrefs({
    ...hotkeys,
    replayer: { ...hotkeys.replayer, arrowNav: replayKeys },
  })
  feedback = '已保存回放快捷键偏好。'
  void handle.update()
}}
                onPendingComboClick={(cat, item, currentKey) => {
  pendingCombo = ''
  setHotkeyCapturePaused(true)
  rebindingTarget = {
    category: cat.id,
    action: item.action,
    label: item.labelZh,
    current: currentKey,
  }
  void handle.update()
}}
              />

              {/* Interactive "Press any key..." Modal */}
              {rebindingTarget ? (
                <HotkeyCaptureDialog
                  rebindingTarget={rebindingTarget}
                  pendingCombo={pendingCombo}
                  onRebindingTargetClick={() => {
  rebindingTarget = null
  pendingCombo = ''
  setHotkeyCapturePaused(false)
  void handle.update()
}}
                  onHotkeysClick={() => {
  if (rebindingTarget && pendingCombo) {
    hotkeys = updateHotkeyBinding(rebindingTarget.category, rebindingTarget.action, pendingCombo)
    feedback = `已将「${rebindingTarget.label}」绑定为 ${pendingCombo}。`
  }
  rebindingTarget = null
  pendingCombo = ''
  setHotkeyCapturePaused(false)
  void handle.update()
}}
                />
              ) : null}
            </div>
          )

        case 'lang':
          return (
            <div class="flex flex-col gap-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h1 class="font-heading text-[22px] font-bold text-text-primary">{tr('user.lang.title')}</h1>
              </div>
              <UserLanguageGrid
                locale={locale}
                onLocaleClick={async (l) => {
  locale = await setLocale(l.code)
  feedback = `已切换语言为 ${l.native} (${l.name}) 并持久化到账户设置。`
  void handle.update()
}}
              />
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
