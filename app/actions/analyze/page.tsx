import type { Handle } from 'remix/component'

export function AnalyzePage(handle: Handle<{ active: boolean }>) {
  return () => (
    <section id="analyze" data-view="analyze" hidden={!handle.props.active}>
      <header class="work-head flex items-center justify-between gap-2">
        <div>
          <p class="eyebrow">WORKBENCH / ANALYZE</p>
          <h1 id="analyzeTitle" tabIndex={-1}>
            牌谱分析
          </h1>
        </div>
        <div class="toolbar flex flex-wrap items-center">
          <button
            type="button"
            id="showImport"
            aria-haspopup="dialog"
            aria-controls="analysisImportDrawer"
          >
            导入牌谱
          </button>
          <button id="sampleHistory" class="primary">
            载入可评分示例
          </button>
        </div>
      </header>
      <div class="analyze-grid relative grid items-start">
        <aside class="panel analysis-rail" aria-label="分析导航">
          <button type="button" data-analysis="hands">
            <span>▤</span>手牌
          </button>
          <button type="button" data-analysis="results">
            <span>◈</span>结果
          </button>
          <button type="button" data-analysis="stats">
            <span>▥</span>统计
          </button>
          <button type="button" data-analysis="reports">
            <span>▧</span>报告
          </button>
          <button type="button" data-analysis="uploads">
            <span>↥</span>导入
          </button>
        </aside>
        <article class="panel analysis-main min-w-0">
          <div class="panel-top compact">
            <div class="inline-tabs">
              <button data-analysis="hands">手牌</button>
              <button data-analysis="reports">全部报告</button>
            </div>
            <strong class="analysis-hands-filter-label">筛选手牌</strong>
            <label class="analysis-hands-search">
              <span class="visually-hidden">快速搜索牌号</span>
              <input id="analysisHandsSearch" type="search" placeholder="搜索牌号" />
            </label>
            <button
              id="toggleAnalysisFilters"
              type="button"
              aria-expanded="false"
              aria-controls="analysisFilters"
            >
              ▧ 筛选
            </button>
          </div>
          <aside class="panel filters" id="analysisFilters" hidden>
            <p class="eyebrow">FILTERS</p>
            <h2>筛选</h2>
            <label>
              评估状态
              <select id="analysisStatus">
                <option value="all">全部手牌</option>
                <option value="graded">已评分</option>
                <option value="unsupported">不支持评分</option>
                <option value="ungraded">未求解</option>
              </select>
            </label>
            <label>
              位置
              <select id="analysisPosition">
                <option value="all">全部位置</option>
                <option value="IP">IP</option>
                <option value="OOP">OOP</option>
              </select>
            </label>
            <label>
              最低整手模型 EV 损失（BB）
              <input type="number" min="0" id="analysisMin" step=".01" placeholder="不限制" />
            </label>
            <details open>
              <summary>逐街行动</summary>
              <label>
                英雄河牌动作
                <select id="analysisAction">
                  <option value="all">全部动作</option>
                  <option value="check">过牌</option>
                  <option value="bet">下注</option>
                  <option value="call">跟注</option>
                  <option value="fold">弃牌</option>
                  <option value="raise">加注</option>
                </select>
              </label>
            </details>
            <details>
              <summary>英雄行动线（精确）</summary>
              <p id="analysisActionLineHelp" class="muted">
                精确匹配每个已选街道的完整英雄动作顺序，只看牌谱记载的过牌、下注、跟注、弃牌和加注。不包括对手、盲注和结算；括号内为本批手数。
              </p>
              <label>
                翻前英雄行动线
                <select id="analysisPreflopLine" aria-describedby="analysisActionLineHelp">
                  <option value="">不限制</option>
                </select>
              </label>
              <label>
                翻牌英雄行动线
                <select id="analysisFlopLine" aria-describedby="analysisActionLineHelp">
                  <option value="">不限制</option>
                </select>
              </label>
              <label>
                转牌英雄行动线
                <select id="analysisTurnLine" aria-describedby="analysisActionLineHelp">
                  <option value="">不限制</option>
                </select>
              </label>
              <label>
                河牌英雄行动线
                <select id="analysisRiverLine" aria-describedby="analysisActionLineHelp">
                  <option value="">不限制</option>
                </select>
              </label>
            </details>
            <details>
              <summary>手牌详情</summary>
              <label>
                搜索手牌号
                <input id="analysisSearch" placeholder="#123…" />
              </label>
              <label>
                底池类型
                <select id="analysisPotType">
                  <option value="all">全部</option>
                  <option>SRP</option>
                  <option>3-bet pot</option>
                  <option>4-bet pot</option>
                  <option>Limped pot</option>
                </select>
              </label>
            </details>
            <details>
              <summary>底牌</summary>
              <label>
                包含底牌
                <input id="analysisCards" placeholder="如 As 或 AhKd" />
              </label>
            </details>
            <details>
              <summary>统计与结果</summary>
              <label>
                实际盈亏
                <select id="analysisResult">
                  <option value="all">全部</option>
                  <option value="win">盈利</option>
                  <option value="loss">亏损</option>
                  <option value="zero">持平</option>
                  <option value="unknown">结算未知</option>
                </select>
              </label>
            </details>
            <details>
              <summary>游戏类型与其他</summary>
              <p class="muted">
                支持评分：德州扑克双人河牌。其他可解析牌局在状态中单独标明。
              </p>
            </details>
            <div class="toolbar analysis-filter-actions">
              <button id="clearFilters">清除筛选</button>
              <button type="button" id="analysisFilterClose">
                关闭筛选
              </button>
            </div>
            <p class="muted">
              只在运行本机应用的浏览器和 Bun 进程中处理，不发送给第三方。上传框仅用于读取本地文件。
            </p>
          </aside>
          <dialog
            id="analysisImportDrawer"
            aria-labelledby="analysisImportTitle"
            class="analysis-import-drawer"
          >
            <header class="analysis-import-header">
              <h2 id="analysisImportTitle">导入牌谱</h2>
              <button type="button" id="analysisImportClose" aria-label="关闭导入面板">
                ×
              </button>
            </header>
            <form id="importForm" class="import-box">
              <div id="analysisDrop" class="analysis-import-drop">
                <p>可拖入或选择多个牌谱文件（合计不超过 1 MB），也可粘贴文本</p>
                <label>
                  选择牌谱文件
                  <input type="file" id="file" accept=".txt,text/plain" multiple />
                </label>
              </div>
              <label>
                或粘贴 PokerStars 牌谱
                <textarea
                  id="historyInput"
                  rows={7}
                  placeholder="PokerStars Hand #123..."
                ></textarea>
              </label>
              <label>
                评分模型
                <select id="analysisModel">
                  <option value="river">仅河牌</option>
                  <option value="turn-river">转牌 → 河牌（联合 CFR）</option>
                </select>
              </label>
              <div class="range-fields grid min-w-0">
                <label>
                  <span id="analysisOopLabel">入河牌 OOP 范围</span>
                  <textarea rows={2} id="analysisOop"></textarea>
                </label>
                <label>
                  <span id="analysisIpLabel">入河牌 IP 范围</span>
                  <textarea rows={2} id="analysisIp"></textarea>
                </label>
              </div>
              <div class="form-tail">
                <label>
                  <span id="analysisBetLabel">无下注记录时的模型尺寸 BB</span>
                  <input id="analysisBet" type="number" min="0.01" step="any" placeholder="可选" />
                </label>
                <label id="analysisTurnBetField" hidden>
                  转牌模型下注尺寸 BB
                  <input
                    id="analysisTurnBet"
                    type="number"
                    min="0.01"
                    step="any"
                    placeholder="默认半个转牌底池"
                  />
                </label>
                <button type="button" id="parseOnly">
                  仅解析
                </button>
                <button class="primary" id="analyzeRun">
                  解析并评估
                </button>
              </div>
              <p id="analysisModelHelp" class="muted">
                只有能可靠重建的双人河牌，且实际尺寸匹配简化树、英雄底牌在输入范围内时才评分。
              </p>
              <p id="analysisImportNote" class="status min-h-4" role="status"></p>
            </form>
          </dialog>
          <p id="analysisNote" class="status min-h-4" role="status">
            可载入示例查看逐街动作与河牌 EV，或导入自己的牌谱。
          </p>
          <section id="analysisSavedPanel" aria-label="已保存的统计筛选" hidden>
            <h3>已保存的统计筛选</h3>
            <div class="toolbar flex flex-wrap items-end">
              <label>
                筛选名称
                <input id="analysisFilterName" maxLength={64} />
              </label>
              <button type="button" id="analysisSaveFilter">
                保存 / 更新同名筛选
              </button>
              <label>
                已保存的筛选
                <select id="analysisSavedFilter">
                  <option value="">选择已保存的筛选</option>
                </select>
              </label>
              <button type="button" id="analysisApplyFilter" disabled>
                重新统计
              </button>
              <button type="button" id="analysisRenameFilter" disabled aria-controls="analysisManageFilter">
                重命名
              </button>
              <button type="button" id="analysisDeleteFilter" disabled aria-controls="analysisManageFilter">
                删除筛选
              </button>
              <button type="button" id="analysisCopyFilter">
                复制通用筛选链接
              </button>
            </div>
            <div
              id="analysisManageFilter"
              role="group"
              aria-labelledby="analysisManageFilterPrompt"
              hidden
            >
              <p id="analysisManageFilterPrompt"></p>
              <div class="toolbar">
                <label id="analysisRenameFilterField" hidden>
                  新筛选名称
                  <input id="analysisRenameFilterName" maxLength={64} />
                </label>
                <button type="button" id="analysisConfirmFilter">
                  确认
                </button>
                <button type="button" id="analysisCancelFilter">
                  取消
                </button>
              </div>
            </div>
            <label id="analysisShareFallback" hidden>
              链接不含牌号、底牌或牌谱，打开后请自行导入。
              <input id="analysisShareLink" readOnly />
            </label>
            <p id="analysisSavedNote" class="muted" role="status"></p>
          </section>
          <div id="analysisRows"></div>
          <div id="analysisDetail"></div>
        </article>
      </div>
    </section>
  )
}
