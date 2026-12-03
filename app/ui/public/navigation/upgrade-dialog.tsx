import type { AuthMeSummary } from '../account/session.ts'
import type { WorkbenchPage } from './routes.ts'
import { attrs, on, ref } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../dialog-utils.ts'
import { type TranslationKey } from '../i18n/i18n.ts'
import { WorkbenchIcon, WipOverlay } from '../icons.tsx'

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
          <WipOverlay label={tr('nav.inDevelopment')} />
          <div class="rw-wip-above flex items-start justify-between gap-4">
            <div>
              <h2 class="font-heading text-[20px] font-semibold text-text-primary">{tr('upgrade.title')}</h2>
              <p class="mt-1 text-[13px] text-text-secondary">
                {tr('upgrade.currentAccount')} · {currentUser.email || tr('account.guest')} ·
                <strong class="text-primary-main"> {tierLabel}</strong> · {tr('upgrade.monthlyLimit').replace('{limit}', String(currentUser.monthlyHandLimit))}
              </p>
            </div>
            <button
              type="button"
              class="rw-icon-btn"
              aria-label={tr('ui.close')}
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
                desc: tr('upgrade.freeDescription'),
                badge: tr('upgrade.freeBadge'),
              },
              {
                id: 'starter',
                tier: 'Starter',
                desc: tr('upgrade.starterDescription'),
                badge: tr('upgrade.starterBadge'),
              },
              {
                id: 'elite',
                tier: 'Elite',
                desc: tr('upgrade.eliteDescription'),
                badge: tr('upgrade.eliteBadge'),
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
                    <span class="rw-badge-new">{active ? tr('upgrade.currentPlan') : plan.badge}</span>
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
                placeholder={tr('upgrade.codePlaceholder')}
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
                {promoBusy ? tr('upgrade.redeeming') : tr('upgrade.redeemBtn')}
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
              {tr('upgrade.viewPlans')}
            </a>
          </div>
        </div>
      </dialog>
    )
  }
}
