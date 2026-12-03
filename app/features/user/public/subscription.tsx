import { on } from 'remix/component'
import { getUiLocale } from '../../../ui/public/i18n/locale-scope.tsx'
import { getUserCopy, userPlanFeatureLabel, userPlanLabel } from './copy.ts'
import type { Handle, Dispatched } from 'remix/component'
import { routeHref } from '../../../ui/public/navigation/routes.ts'

type UserPlanSummaryProps = {
  userEmail: string
  userTier: string
  userDisplayName: string
  quota: {
    usedHands: number
    limitHands: number
    totalHands: number
    correctMoves: number
    mistakeMoves: number
  }
  pct: number
}

export function UserPlanSummary(handle: Handle<UserPlanSummaryProps>) {
  return () => {
    const locale = getUiLocale(handle)
    const copy = getUserCopy(locale)
    const { userEmail, userTier, userDisplayName, quota, pct } = handle.props

    return (
      <div class="rw-surface flex flex-col gap-3.5 p-5">
        <div class="flex items-center justify-between border-b border-white/[0.06] pb-3">
          <span class="text-[13px] text-text-secondary">{copy.email}</span>
          <div class="flex items-center gap-2">
            <strong class="text-[14px] text-text-primary" data-tst="account-email">
              {userEmail || copy.guest}
            </strong>
            <span class="rounded-full border border-primary-main/50 bg-primary-main/15 px-2 py-0.5 text-[10px] font-bold text-primary-main uppercase">
              {userPlanLabel(userTier, locale)}
            </span>
          </div>
        </div>

        <div class="flex items-center justify-between border-b border-white/[0.06] pb-3">
          <span class="text-[13px] text-text-secondary">{copy.displayName}</span>
          <strong class="text-[14px] text-text-primary">{userDisplayName || '—'}</strong>
        </div>

        <div class="flex flex-col gap-2 border-b border-white/[0.06] pb-3">
          <div class="flex items-center justify-between">
            <span class="text-[13px] text-text-secondary">{copy.analyzeQuota}</span>
            <div class="flex items-center gap-2">
              <strong class="text-[13px] text-text-primary tabular-nums" data-tst="hands-usage-count">
                {copy.hands(quota.usedHands.toLocaleString(locale) + ' / ' + quota.limitHands.toLocaleString(locale))}
              </strong>
              <a
                href={routeHref('user', 'subscription')}
                data-tst="get-more-hands"
                class="text-[12px] font-semibold text-primary-main hover:underline"
              >
                {copy.getMoreHands}
              </a>
            </div>
          </div>
          <div class="h-2 w-full overflow-hidden rounded-full bg-paper-elevation4" data-tst="hands-usage-bar">
            <div class="h-full rounded-full bg-primary-main transition-all" style={{ width: `${pct}%` }} />
          </div>
          <div class="flex justify-between text-[11px] text-text-secondary tabular-nums" data-tst="hands-usage-sub">
            <span>
              {copy.handSummary(quota.totalHands, quota.correctMoves, quota.mistakeMoves)}
            </span>
            <span>{copy.quotaUsage(pct)}</span>
          </div>
        </div>

        <div class="flex items-center justify-between">
          <span class="text-[13px] text-text-secondary">{copy.accountStorage}</span>
          {userEmail ? (
            <span class="text-[12px] text-text-secondary">
              {copy.signedIn(userEmail)}
            </span>
          ) : (
            <a href="/login" class="text-[12px] text-primary-main hover:underline">
              {copy.logIn}
            </a>
          )}
        </div>
      </div>
    )
  }
}

type UserRedeemCodeFormProps = {
  isCodeFocus: boolean
  submitRedeemCode: (e: SubmitEvent) => Promise<void>
  promoCode: string
  promoBusy: boolean
  promoError: string
  onPromoCodeInput: (e: Dispatched<Event, HTMLInputElement>) => void
}

export function UserRedeemCodeForm(handle: Handle<UserRedeemCodeFormProps>) {
  return () => {
    const locale = getUiLocale(handle)
    const copy = getUserCopy(locale)
    const { isCodeFocus, submitRedeemCode, promoCode, promoBusy, promoError, onPromoCodeInput } = handle.props

    return (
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
          <strong class="text-[15px] text-text-primary">{copy.redeemCode}</strong>
          <span class="rw-badge-new">{copy.instantActivation}</span>
        </div>
        <p class="text-[12px] text-text-secondary">
          {copy.redeemBeforeExample}<code class="rounded bg-paper-elevation4 px-1.5 py-0.5 text-primary-main">RIVER2026</code>{copy.redeemAfterExample}
        </p>
        <div class="flex flex-col gap-2 sm:flex-row">
          <input
            id="user-promo-code"
            name="promoCode"
            type="text"
            autocomplete="off"
            aria-label={copy.code}
            value={promoCode}
            placeholder={copy.codePlaceholder}
            data-tst="user-promo-code-input"
            class="h-9 flex-1 rounded-sm border border-white/15 bg-paper-elevation3 px-3 text-[13px] text-text-primary uppercase focus:border-primary-main focus:outline-none"
            mix={on('input', onPromoCodeInput)}
          />
          <button
            type="submit"
            disabled={promoBusy}
            data-tst="user-promo-code-submit"
            class="rw-btn rw-btn-md rw-btn-primary"
          >
            {promoBusy ? copy.verifyingCode : copy.activateCode}
          </button>
        </div>
        {promoError ? (
          <p role="alert" class="text-[12px] text-error-light">
            {promoError}
          </p>
        ) : null}
      </form>
    )
  }
}

type UserPlanFeaturesProps = {
  userTier: string
  subscriptionFeatures: string[]
  monthlyHandLimit: number
}

export function UserPlanFeatures(handle: Handle<UserPlanFeaturesProps>) {
  return () => {
    const locale = getUiLocale(handle)
    const copy = getUserCopy(locale)
    const { userTier, subscriptionFeatures, monthlyHandLimit } = handle.props

    return (
      <div class="rw-surface flex flex-col gap-3 p-5">
        <div class="flex items-center justify-between">
          <div>
            <div class="text-[12px] text-text-secondary">{copy.planFormats}</div>
            <strong class="text-[18px] text-text-primary">
              {copy.plan(userPlanLabel(userTier, locale))}
            </strong>
          </div>
          <span class="rw-badge-new">{copy.active}</span>
        </div>
        <div class="flex flex-wrap gap-1.5">
          {subscriptionFeatures.map((feat) => (
            <span
              key={feat}
              class="rounded-sm border border-primary-main/30 bg-primary-main/10 px-2.5 py-1 text-[11px] font-medium text-primary-main"
            >
              ✓ {userPlanFeatureLabel(feat, locale)}
            </span>
          ))}
        </div>
        <div class="text-[12px] text-text-secondary">
          {copy.monthlyLimit} <strong class="text-text-primary">{copy.hands(monthlyHandLimit.toLocaleString(locale))}</strong>
        </div>
      </div>
    )
  }
}
