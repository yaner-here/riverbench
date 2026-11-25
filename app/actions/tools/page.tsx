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
        <div style="display:flex;justify-content:space-between;align-items:flex-end;flex-wrap:wrap;gap:12px">
          <div>
            <span class="rw-badge-new">LOCAL TOOLS</span>
            <h1 style="font-size:24px;font-weight:700;margin-top:6px">权益与 ICM 计算器</h1>
            <p style="font-size:13px;color:var(--palette-text-secondary);margin-top:4px">
              复用本地精确摊牌枚举与 ICM 奖金模型，支持无 JavaScript 原生表单提交。
            </p>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;align-items:start">
          <article class="rw-surface" style="padding:20px;display:flex;flex-direction:column;gap:14px">
            <h2 style="font-size:18px;font-weight:600">摊牌权益计算 · Equity Calculator</h2>
            <form id="equity" method="post" action={routes.tools.equity.href()} style="display:flex;flex-direction:column;gap:10px">
              <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--palette-text-secondary)">
                英雄底牌
                <input
                  name="hero"
                  defaultValue={equityInput?.hero ?? 'As Kc'}
                  required
                  style="height:36px;padding:0 12px;border-radius:6px;background:var(--palette-paper-elevation4);border:1px solid rgba(255,255,255,0.1);color:var(--palette-text-primary)"
                />
              </label>
              <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--palette-text-secondary)">
                对手底牌
                <input
                  name="villain"
                  defaultValue={equityInput?.villain ?? 'Qh Qd'}
                  required
                  style="height:36px;padding:0 12px;border-radius:6px;background:var(--palette-paper-elevation4);border:1px solid rgba(255,255,255,0.1);color:var(--palette-text-primary)"
                />
              </label>
              <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--palette-text-secondary)">
                已知公共牌
                <input
                  name="board"
                  defaultValue={equityInput?.board ?? 'Ts 7s 2h'}
                  style="height:36px;padding:0 12px;border-radius:6px;background:var(--palette-paper-elevation4);border:1px solid rgba(255,255,255,0.1);color:var(--palette-text-primary)"
                />
              </label>
              <button type="submit" class="rw-btn rw-btn-lg rw-btn-primary">
                计算权益
              </button>
            </form>
            <div id="equityResult">
              {equityResult ? (
                equityResult.ok ? (
                  <div class="rw-surface-2" style="padding:12px">
                    <h3 style="font-size:18px;color:var(--palette-primary-main)">权益 {(equityResult.equity * 100).toFixed(1)}%</h3>
                    <p style="font-size:12px;color:var(--palette-text-secondary);margin-top:4px">
                      {`${equityResult.exact ? '精确枚举' : '抽样近似'} · ${equityResult.total} 局 · 胜 ${equityResult.wins} · 平 ${equityResult.ties} · 负 ${equityResult.losses}`}
                    </p>
                  </div>
                ) : (
                  <p class="note" style="color:var(--app-clr-mistake);font-size:13px">{equityResult.error}</p>
                )
              ) : null}
            </div>
          </article>

          <article class="rw-surface" style="padding:20px;display:flex;flex-direction:column;gap:14px">
            <h2 style="font-size:18px;font-weight:600">ICM 奖金权益计算 · ICM Calculator</h2>
            <form id="icm" method="post" action={routes.tools.icm.href()} style="display:flex;flex-direction:column;gap:10px">
              <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--palette-text-secondary)">
                各玩家筹码
                <input
                  name="stacks"
                  defaultValue={icmInput?.stacks ?? '50,30,20'}
                  required
                  style="height:36px;padding:0 12px;border-radius:6px;background:var(--palette-paper-elevation4);border:1px solid rgba(255,255,255,0.1);color:var(--palette-text-primary)"
                />
              </label>
              <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--palette-text-secondary)">
                奖金（从高到低）
                <input
                  name="payouts"
                  defaultValue={icmInput?.payouts ?? '500,300,200'}
                  required
                  style="height:36px;padding:0 12px;border-radius:6px;background:var(--palette-paper-elevation4);border:1px solid rgba(255,255,255,0.1);color:var(--palette-text-primary)"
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
                  <p class="note" style="color:var(--app-clr-mistake);font-size:13px">{icmResult.error}</p>
                )
              ) : null}
            </div>
          </article>
        </div>
      </section>
    )
  }
}
