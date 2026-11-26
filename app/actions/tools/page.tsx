import type { Handle } from 'remix/component'
import { routes } from '../../routes.ts'

export interface EquityOutcome {
  ok: true
  equity: number
  exact: boolean
  total: number
  wins: number
  ties: number
  losses: number
}

export interface ToolsState {
  equityInput?: { hero: string; villain: string; board: string }
  equityResult?: EquityOutcome | { ok: false; error: string }
  icmInput?: { stacks: string; payouts: string }
  icmResult?: { ok: true; awards: number[] } | { ok: false; error: string }
}

export function ToolsPage(handle: Handle<{ active: boolean; state?: ToolsState }>) {
  return () => {
    const { active, state } = handle.props
    const equityInput = state?.equityInput
    const equityResult = state?.equityResult
    const icmInput = state?.icmInput
    const icmResult = state?.icmResult

    return (
      <section id="tools" data-view="tools" hidden={!active} class="rw-study-container" aria-label="权益与 ICM 计算器">
        <div class="flex flex-wrap items-end justify-between gap-3">
          <div>
            <span class="rw-badge-new">LOCAL TOOLS</span>
            <h1 class="mt-1.5 text-2xl font-bold">权益与 ICM 计算器</h1>
            <p class="mt-1 text-[13px] text-text-secondary">
              复用本地精确摊牌枚举与 ICM 奖金模型，支持无 JavaScript 原生表单提交。
            </p>
          </div>
        </div>

        <div class="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
          <article class="rw-surface flex flex-col gap-3.5 p-5">
            <h2 class="text-[18px] font-semibold">摊牌权益计算 · Equity Calculator</h2>
            <form id="equity" method="post" action={routes.tools.equity.href()} class="flex flex-col gap-2.5">
              <label class="flex flex-col gap-1 text-[12px] text-text-secondary">
                英雄底牌
                <input
                  name="hero"
                  defaultValue={equityInput?.hero ?? 'As Kc'}
                  required
                  class="h-9 rounded-sm border border-white/10 bg-paper-elevation4 px-3 text-text-primary outline-none focus:border-primary-main"
                />
              </label>
              <label class="flex flex-col gap-1 text-[12px] text-text-secondary">
                对手底牌
                <input
                  name="villain"
                  defaultValue={equityInput?.villain ?? 'Qh Qd'}
                  required
                  class="h-9 rounded-sm border border-white/10 bg-paper-elevation4 px-3 text-text-primary outline-none focus:border-primary-main"
                />
              </label>
              <label class="flex flex-col gap-1 text-[12px] text-text-secondary">
                已知公共牌
                <input
                  name="board"
                  defaultValue={equityInput?.board ?? 'Ts 7s 2h'}
                  class="h-9 rounded-sm border border-white/10 bg-paper-elevation4 px-3 text-text-primary outline-none focus:border-primary-main"
                />
              </label>
              <button type="submit" class="rw-btn rw-btn-lg rw-btn-primary">
                计算权益
              </button>
            </form>
            <div id="equityResult">
              {equityResult ? (
                equityResult.ok ? (
                  <div class="rw-surface-2 p-3">
                    <h3 class="text-[18px] text-primary-main">权益 {(equityResult.equity * 100).toFixed(1)}%</h3>
                    <p class="mt-1 text-[12px] text-text-secondary">
                      {`${equityResult.exact ? '精确枚举' : '抽样近似'} · ${equityResult.total} 局 · 胜 ${equityResult.wins} · 平 ${equityResult.ties} · 负 ${equityResult.losses}`}
                    </p>
                  </div>
                ) : (
                  <p class="note text-[13px] text-[var(--app-clr-mistake)]">{equityResult.error}</p>
                )
              ) : null}
            </div>
          </article>

          <article class="rw-surface flex flex-col gap-3.5 p-5">
            <h2 class="text-[18px] font-semibold">ICM 奖金权益计算 · ICM Calculator</h2>
            <form id="icm" method="post" action={routes.tools.icm.href()} class="flex flex-col gap-2.5">
              <label class="flex flex-col gap-1 text-[12px] text-text-secondary">
                各玩家筹码
                <input
                  name="stacks"
                  defaultValue={icmInput?.stacks ?? '50,30,20'}
                  required
                  class="h-9 rounded-sm border border-white/10 bg-paper-elevation4 px-3 text-text-primary outline-none focus:border-primary-main"
                />
              </label>
              <label class="flex flex-col gap-1 text-[12px] text-text-secondary">
                奖金（从高到低）
                <input
                  name="payouts"
                  defaultValue={icmInput?.payouts ?? '500,300,200'}
                  required
                  class="h-9 rounded-sm border border-white/10 bg-paper-elevation4 px-3 text-text-primary outline-none focus:border-primary-main"
                />
              </label>
              <button type="submit" class="rw-btn rw-btn-lg rw-btn-primary">
                计算 ICM
              </button>
            </form>
            <div id="icmResult">
              {icmResult ? (
                icmResult.ok ? (
                  <div class="rw-data-table-wrap">
                    <table class="rw-data-table">
                      <thead>
                        <tr>
                          <th>玩家</th>
                          <th>奖金权益</th>
                        </tr>
                      </thead>
                      <tbody>
                        {icmResult.awards.map((award, index) => (
                          <tr key={index}>
                            <td>{'玩家 ' + (index + 1)}</td>
                            <td>{award.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p class="note text-[13px] text-[var(--app-clr-mistake)]">{icmResult.error}</p>
                )
              ) : null}
            </div>
          </article>
        </div>
      </section>
    )
  }
}
