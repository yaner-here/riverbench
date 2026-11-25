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
      <section id="tools" data-view="tools" hidden={!active}>
        <header class="work-head flex items-center justify-between gap-2">
          <div>
            <p class="eyebrow">WORKBENCH / TOOLS</p>
            <h1>权益与 ICM</h1>
          </div>
        </header>
        <div class="tools-grid grid items-start">
          <article class="panel padded">
            <h2>摊牌权益</h2>
            <form id="equity" method="post" action={routes.tools.equity.href()}>
              <label>
                英雄底牌
                <input name="hero" defaultValue={equityInput?.hero ?? 'As Kc'} required />
              </label>
              <label>
                对手底牌
                <input name="villain" defaultValue={equityInput?.villain ?? 'Qh Qd'} required />
              </label>
              <label>
                已知公共牌
                <input name="board" defaultValue={equityInput?.board ?? 'Ts 7s 2h'} />
              </label>
              <button type="submit" class="primary">
                计算权益
              </button>
            </form>
            <div id="equityResult">
              {equityResult ? (
                equityResult.ok ? (
                  <>
                    <h3>权益 {(equityResult.equity * 100).toFixed(1)}%</h3>
                    <p class="muted">
                      {`${equityResult.exact ? '精确枚举' : '抽样近似'} · ${equityResult.total} 局 · 胜 ${equityResult.wins} · 平 ${equityResult.ties} · 负 ${equityResult.losses}`}
                    </p>
                  </>
                ) : (
                  <p class="note">{equityResult.error}</p>
                )
              ) : null}
            </div>
            <p class="muted">
              至少三张公共牌时精确枚举，更早时使用可重复的 Monte Carlo 抽样。平局按半个底池计。
            </p>
          </article>
          <article class="panel padded">
            <h2>ICM 奖金权益</h2>
            <form id="icm" method="post" action={routes.tools.icm.href()}>
              <label>
                各玩家筹码
                <input name="stacks" defaultValue={icmInput?.stacks ?? '50,30,20'} required />
              </label>
              <label>
                奖金（从高到低）
                <input name="payouts" defaultValue={icmInput?.payouts ?? '500,300,200'} required />
              </label>
              <button type="submit" class="primary">
                计算 ICM
              </button>
            </form>
            <div id="icmResult">
              {icmResult ? (
                icmResult.ok ? (
                  <div class="scroll">
                    <table class="data-table">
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
                  <p class="note">{icmResult.error}</p>
                )
              ) : null}
            </div>
            <p class="muted">计算给定筹码和奖金的期望，不求解锦标赛下注策略。</p>
          </article>
        </div>
      </section>
    )
  }
}
