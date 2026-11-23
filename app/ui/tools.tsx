/** @jsxImportSource remix/component */
import type { Handle } from "remix/component";

export function ToolsPage(handle: Handle<{ active: boolean }>) {
  return () => (
    <section id="tools" data-view="tools" hidden={!handle.props.active}>
      <header class="work-head flex items-center justify-between gap-2">
        <div>
          <p class="eyebrow">WORKBENCH / TOOLS</p>
          <h1>权益与 ICM</h1>
        </div>
      </header>
      <div class="tools-grid grid items-start">
        <article class="panel padded">
          <h2>摊牌权益</h2>
          <form id="equity">
            <label>
              英雄底牌
              <input name="hero" defaultValue="As Kc" required />
            </label>
            <label>
              对手底牌
              <input name="villain" defaultValue="Qh Qd" required />
            </label>
            <label>
              已知公共牌
              <input name="board" defaultValue="Ts 7s 2h" />
            </label>
            <button class="primary">计算权益</button>
          </form>
          <div id="equityResult"></div>
          <p class="muted">
            至少三张公共牌时精确枚举，更早时使用可重复的 Monte Carlo
            抽样。平局按半个底池计。
          </p>
        </article>
        <article class="panel padded">
          <h2>ICM 奖金权益</h2>
          <form id="icm">
            <label>
              各玩家筹码
              <input name="stacks" defaultValue="50,30,20" required />
            </label>
            <label>
              奖金（从高到低）
              <input name="payouts" defaultValue="500,300,200" required />
            </label>
            <button class="primary">计算 ICM</button>
          </form>
          <div id="icmResult"></div>
          <p class="muted">计算给定筹码和奖金的期望，不求解锦标赛下注策略。</p>
        </article>
      </div>
    </section>
  );
}
