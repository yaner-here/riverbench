import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { routeHref } from '../../../ui/public/navigation.tsx'

type UserPlanSummaryProps = {
  userEmail: string
  userTier: string
  userDisplayName: string
  quota: {
    usedHands: number
    limitHands: number
    totalHands: number
    totalMoves: number
    correctMoves: number
    mistakeMoves: number
  }
  pct: number
}

export function UserPlanSummary(handle: Handle<UserPlanSummaryProps>) {
  return () => {
    const { userEmail, userTier, userDisplayName, quota, pct } = handle.props

    return (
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
          <span class="text-[13px] text-text-secondary">Account Storage & Mode</span>
          {userEmail ? (
            <span class="text-[12px] text-text-secondary">
              本地单机存储 · 当前登录：{userEmail}
            </span>
          ) : (
            <a href="/login" class="text-[12px] text-primary-main hover:underline">
              前往登录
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
            mix={on('input', onPromoCodeInput)}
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
    const { userTier, subscriptionFeatures, monthlyHandLimit } = handle.props

    return (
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
    )
  }
}
