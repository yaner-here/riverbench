/** @jsxImportSource remix/component */
import type { Handle } from "remix/component";

export function StudyPage(handle: Handle<{ active: boolean }>) {
  return () => (
    <section id="study" data-view="study" hidden={!handle.props.active}>
      <header class="work-head flex items-center justify-between gap-2">
        <div>
          <p class="eyebrow">WORKBENCH / STUDY</p>
          <h1>策略研究</h1>
        </div>
        <div class="toolbar flex flex-wrap items-center">
          <label class="visually-hidden" htmlFor="preset">
            方案
          </label>
          <select id="preset">
            <option value="cash">Cash · 6-max · 100 BB · BTN vs BB</option>
            <option value="custom">自定义解决方案</option>
            <option value="tree">自定义 · 多尺寸河牌</option>
            <option value="turnTree">自定义 · 转河联合求解</option>
            <option value="flopSample">内置示例 · 三街联合求解</option>
          </select>
          <button id="settingsBtn" type="button">
            局面设置 ▾
          </button>
          <button id="practiceFromStudy" type="button">
            练此节点
          </button>
        </div>
      </header>
      <div id="studyClassic">
        <section
          class="panel rail-shell overflow-hidden"
          aria-label="动作与街道"
        >
          <div class="street-rail" id="streetRail"></div>
          <div id="actionRail" class="action-rail" role="toolbar" aria-label="行动线（左右方向键浏览，Enter 选择）" aria-orientation="horizontal"></div>
          <div class="rail-footer flex items-center justify-between">
            <div id="board" class="cards"></div>
            <span id="railInfo"></span>
          </div>
          <form id="solver" class="settings" hidden>
            <div class="settings-title">
              <strong>局面与模型参数</strong>
              <button type="button" id="resetScenario">
                使用示例参数
              </button>
            </div>
            <div class="settings-grid grid min-w-0">
              <label>
                公共牌（填到要浏览的街道）
                <input name="board" defaultValue="As Kd 7c 4h 2s" />
              </label>
              <label>
                起始位置
                <select name="position">
                  <option>BTN</option>
                  <option>UTG</option>
                  <option>HJ</option>
                  <option>CO</option>
                  <option>SB</option>
                  <option>BB</option>
                </select>
              </label>
              <label>
                底池 BB
                <input
                  name="pot"
                  type="number"
                  min=".01"
                  step="any"
                  defaultValue="20"
                  required
                />
              </label>
              <label>
                有效筹码 BB
                <input
                  name="stack"
                  type="number"
                  min=".01"
                  step="any"
                  defaultValue="100"
                  required
                />
              </label>
              <label>
                下注 BB
                <input
                  name="bet"
                  type="number"
                  min=".01"
                  step="any"
                  defaultValue="15"
                  required
                />
              </label>
              <label>
                CFR 迭代
                <input
                  name="iterations"
                  type="number"
                  min="20"
                  max="10000"
                  defaultValue="1600"
                  required
                />
              </label>
            </div>
            <div class="range-fields grid min-w-0">
              <label>
                OOP · BB 范围
                <textarea
                  name="oop"
                  rows={2}
                  required
                  defaultValue="AKs, AKo, AQs, AJs, 77, 44, 22, QQ, JJ, QJs"
                />
              </label>
              <label>
                IP · BTN 范围
                <textarea
                  name="ip"
                  rows={2}
                  required
                  defaultValue="AKs, AKo, AQo, ATs, 77, 44, KK, KQs, QQ, JTs, QJs"
                />
              </label>
            </div>
            <div class="form-tail">
              <label>
                河牌统一节点锁
                <select name="lock">
                  <option value="">关闭</option>
                  <option value="oop">OOP 初始</option>
                  <option value="ipAfterCheck">IP 面对过牌</option>
                  <option value="ipFacingBet">IP 面对下注</option>
                  <option value="oopFacingBet">OOP 面对下注</option>
                </select>
              </label>
              <label>
                锁定频率 %
                <input
                  name="lockFreq"
                  type="number"
                  min="0"
                  max="100"
                  step=".1"
                  defaultValue="65"
                />
              </label>
              <button class="primary" id="solveBtn">
                应用并计算
              </button>
            </div>
            <p class="muted">
              手牌语法：AsKd、AKs、AKo、77+、QJs:0.5 或
              *（全部）。同一组合以后出现的规则为准。设定范围是模型输入，不从翻前线路反推。
            </p>
          </form>
        </section>
        <p id="studyDraftNotice" role="status" class="study-draft-notice" hidden></p>
        <p id="studyStatus" role="status" class="status min-h-4"></p>
        <div class="study-grid">
          <article class="panel stage min-w-0">
            <div class="panel-top">
              <div class="inline-tabs" id="studyTabs" role="group" aria-label="研究主视图">
                <button data-study="strategy">策略</button>
                <button data-study="ranges">范围</button>
                <button data-study="breakdown">分解</button>
                <button data-study="reports">报告</button>
              </div>
              <span class="badge" id="provBadge">
                本地模型
              </span>
            </div>
            <div id="studyBody"></div>
          </article>
          <aside class="panel detail min-w-0">
            <div class="panel-top">
              <div class="inline-tabs" id="detailTabs" role="group" aria-label="研究详情视图">
                <button data-detail="overview">概览</button>
                <button data-detail="felt">牌桌</button>
                <button data-detail="equity">权益</button>
                <button data-detail="table">组合表</button>
              </div>
            </div>
            <div id="studyDesktopContext" class="study-desktop-context" hidden></div>
            <section id="studyDesktopActions" class="study-desktop-actions" aria-label="当前节点动作" hidden></section>
            <div class="detail-pad" id="detailBody"></div>
          </aside>
        </div>
      </div>
      <section id="treeStudy" hidden></section>
      <section id="turnStudy" hidden></section>
      <section id="flopStudy" hidden></section>
      <section id="studyAux" hidden></section>
    </section>
  );
}
