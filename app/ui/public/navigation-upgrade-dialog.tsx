import type { AuthMeSummary, WorkbenchPage } from './navigation.tsx'
import { attrs, on, ref } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { closeTopLayerDialog, handleDialogBackdropClick } from './dialog-utils.ts'
import { type TranslationKey } from './i18n.ts'
import { WorkbenchIcon, WipOverlay } from './icons.tsx'

type NavigationUpgradeDialogProps = {
  tr: (key: TranslationKey) => string
  currentUser: AuthMeSummary
  tierLabel: string
  submitPromoCode: (e: SubmitEvent) => Promise<void>
  promoCode: string
  promoBusy: boolean
  promoFeedback: string
  promoError: string
  routeHref: (page: WorkbenchPage, sub?: string) => string
  setUpgradeDialogRef: (el: HTMLDialogElement) => void
  onPromoCodeInput: (e: Dispatched<Event, HTMLInputElement>) => void
}

export function NavigationUpgradeDialog(handle: Handle<NavigationUpgradeDialogProps>) {
  return () => {
    const {
      tr,
      currentUser,
      tierLabel,
      submitPromoCode,
      promoCode,
      promoBusy,
      promoFeedback,
      promoError,
      routeHref,
      setUpgradeDialogRef,
      onPromoCodeInput,
    } = handle.props

    return (
      <dialog
        class="rw-dialog"
        data-tst="upgrade-modal"
        aria-label={tr('upgrade.title')}
        mix={[
          attrs({ closedby: 'any' } as Record<string, string>),
          ref(setUpgradeDialogRef),
          on('click', (e) => {
            handleDialogBackdropClick(e, () => closeTopLayerDialog(e.currentTarget))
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
              mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}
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
            <label for="upgrade-promo-code" class="text-[13px] font-semibold text-text-primary">
              {tr('upgrade.redeemCode')}
            </label>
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
                mix={on('input', onPromoCodeInput)}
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

          <div class="rw-wip-above flex items-center justify-end pt-1">
            <a href={routeHref('user', 'subscription')} class="text-[13px] text-primary-main hover:underline">
              前往订阅与完整权限对比 →
            </a>
          </div>
        </div>
      </dialog>
    )
  }
}
