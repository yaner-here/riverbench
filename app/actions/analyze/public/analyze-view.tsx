/**
 * Remix 3 client entry for River Workbench Analyze workspace (/analyze/:section).
 *
 * * - Connect `hands` table sorting, column customization (`列`), row density toggle (`紧密度`), and server pagination.
 * - Wire filter popovers (`街道行动`, `手牌细节`, `统计与结果`, `底牌`, `游戏类型`, `其他`) to real uploaded hand DB queries.
 * - Replace mock `HAND_ROWS`, `stats`, `results` SVG series, `reports` position bars, and `uploads` batches with `/api/analyze` & SQLite persistence.
 */
import { clientEntry, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { CardMini, GradeBadgeIcon, WorkbenchIcon, type GradeKind, type IconName } from '../../../ui/public/icons.tsx'
import { routeHref } from '../../../ui/public/navigation.tsx'

type AnalyzeSection = 'hands' | 'results' | 'stats' | 'reports' | 'uploads'

const RAIL_ITEMS: Array<{ id: AnalyzeSection; label: string; icon: IconName }> = [
  { id: 'hands', label: '手牌', icon: 'hands' },
  { id: 'results', label: '结果', icon: 'results' },
  { id: 'stats', label: '统计数据', icon: 'stats' },
  { id: 'reports', label: 'GTO报告', icon: 'gtoReports' },
  { id: 'uploads', label: '上传', icon: 'uploads' },
]

const HAND_ROWS: Array<{
  id: string
  date: string
  format: string
  pos: string
  cards: readonly [string, 's' | 'h' | 'd' | 'c', string, 's' | 'h' | 'd' | 'c']
  board: ReadonlyArray<readonly [string, 's' | 'h' | 'd' | 'c']>
  potType: string
  preflop: string
  postflop: string
  pot: number
  pnl: string
  evLoss: string
  grade: GradeKind
  score: string
}> = [
  { id: '#10941', date: '2026/11/19', format: 'Hu SnG', pos: 'BB', cards: ['J', 's', '5', 'c'], board: [['Q', 'h'], ['T', 'd'], ['6', 's'], ['8', 'c'], ['7', 'h']], potType: 'Limp', preflop: 'Limp · X', postflop: 'C · X', pot: 1.13, pnl: '-0.56', evLoss: '0.00', grade: 'best', score: '100%' },
  { id: '#10940', date: '2026/11/19', format: 'Hu SnG', pos: 'SB', cards: ['Q', 'd', '4', 's'], board: [['J', 's'], ['6', 'h'], ['2', 'd'], ['4', 'c'], ['4', 's']], potType: 'Limp', preflop: 'Limp', postflop: 'CX · XX · BC BC', pot: 8.0, pnl: '-4.00', evLoss: '0.00', grade: 'correct', score: '94%' },
  { id: '#10939', date: '2026/11/19', format: 'Hu SnG', pos: 'BB', cards: ['J', 'h', '5', 'd'], board: [], potType: '翻前', preflop: 'RF', postflop: '—', pot: 2.0, pnl: '-1.00', evLoss: '0.00', grade: 'best', score: '100%' },
  { id: '#10938', date: '2026/11/19', format: 'Hu SnG', pos: 'SB', cards: ['K', 's', '2', 'h'], board: [], potType: '翻前', preflop: 'F', postflop: '—', pot: 1.0, pnl: '-0.50', evLoss: '0.29', grade: 'inaccuracy', score: '78%' },
]

export const AnalyzePage = clientEntry(
  import.meta.url,
  function AnalyzePage(handle: Handle<{ active?: boolean; subpage?: string }>) {
    let formatTab: 'CASH' | 'TOURNAMENT' | 'RIVERBENCH' = 'CASH'
    let filterPopoverOpen = false
    let replayHand: (typeof HAND_ROWS)[number] | null = null
    let replayDialog: HTMLDialogElement | undefined
    let filterStreet: '翻前' | '翻牌' | '转牌' | '河牌' = '翻前'
    let filterPos: '任何' | 'OOP' | 'IP' = '任何'
    let uploadFilter: '全部' | '已分析' | '正在处理' | '错误' = '全部'
    let reportMetric = 'VPIP'

    const currentSection = (): AnalyzeSection => {
      const s = handle.props.subpage as AnalyzeSection | undefined
      return RAIL_ITEMS.some((i) => i.id === s) ? s! : 'hands'
    }

    return () => {
      const sec = currentSection()

      return (
        <section id="analyze" data-view="analyze" class="rw-workspace-with-rail" aria-label="牌谱分析">
          {/* Persistent Left Icon Rail */}
          <nav class="rw-left-rail" aria-label="分析功能导航">
            {RAIL_ITEMS.map((item) => (
              <a
                key={item.id}
                href={routeHref('analyze', item.id)}
                class="rw-rail-item"
                aria-current={sec === item.id ? 'page' : undefined}
              >
                <WorkbenchIcon name={item.icon} />
                <span>{item.label}</span>
              </a>
            ))}
          </nav>

          {/* Main Right Content */}
          <div class="rw-workspace-main">
            {/* Format Switcher + Filter Toolbar */}
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px">
              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
                <div class="rw-toggle-group">
                  {(
                    [
                      ['CASH', 'Cash'],
                      ['TOURNAMENT', 'MTT'],
                      ['RIVERBENCH', 'RiverBench'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      class="rw-toggle-btn"
                      aria-pressed={formatTab === id}
                      mix={on('click', () => {
                        formatTab = id
                        void handle.update()
                      })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <a href={routeHref('analyze', 'reports')} class="rw-btn rw-btn-md rw-btn-secondary">
                  聚合报告
                </a>
              </div>

              <button
                type="button"
                class="rw-btn rw-btn-md rw-btn-primary"
                mix={on('click', () => {
                  window.dispatchEvent(new CustomEvent('workbench:open-upload'))
                })}
              >
                上传手牌历史
              </button>
            </div>

            {sec !== 'uploads' && sec !== 'reports' ? (
              <div style="position:relative">
                <div class="rw-filter-bar">
                  <button
                    type="button"
                    class="rw-filter-pill"
                    data-tst="hands-filter-streets-and-actions"
                    aria-expanded={filterPopoverOpen}
                    mix={on('click', () => {
                      filterPopoverOpen = !filterPopoverOpen
                      void handle.update()
                    })}
                  >
                    <span>街道行动</span>
                    <span style="width:14px;height:14px;display:inline-flex">
                      <WorkbenchIcon name="chevronDown" />
                    </span>
                  </button>
                  {['手牌细节', '统计与结果', '底牌', '游戏类型', '其他'].map((label) => (
                    <button key={label} type="button" class="rw-filter-pill">
                      {label}
                    </button>
                  ))}
                </div>

                {filterPopoverOpen ? (
                  <div
                    role="dialog"
                    aria-label="街道行动筛选"
                    class="rw-surface"
                    style="padding:12px;width:100%;display:flex;flex-direction:column;gap:12px"
                  >
                    <div style="display:grid;gap:12px">
                      <div>
                        <div style="font-size:12px;color:var(--palette-text-secondary);margin-bottom:4px">街</div>
                        <div class="rw-toggle-group" style="width:100%">
                          {(['翻前', '翻牌', '转牌', '河牌'] as const).map((s) => (
                            <button
                              key={s}
                              type="button"
                              class="rw-toggle-btn"
                              style="flex:1"
                              aria-pressed={filterStreet === s}
                              mix={on('click', () => {
                                filterStreet = s
                                void handle.update()
                              })}
                            >
                              {s}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div style="min-width:180px">
                        <div style="font-size:12px;color:var(--palette-text-secondary);margin-bottom:4px">Hero 的位置</div>
                        <div class="rw-toggle-group">
                          {(['任何', 'OOP', 'IP'] as const).map((p) => (
                            <button
                              key={p}
                              type="button"
                              class="rw-toggle-btn"
                              aria-pressed={filterPos === p}
                              mix={on('click', () => {
                                filterPos = p
                                void handle.update()
                              })}
                            >
                              {p}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px">
                      <button type="button" class="rw-btn rw-btn-sm rw-btn-primary" mix={on('click', () => {
                        filterPopoverOpen = false
                        void handle.update()
                      })}>
                        应用筛选
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Section View Body */}
            {sec === 'hands' ? (
              <>
                <div class="rw-surface" style="padding:10px 14px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;font-size:12px">
                  <div style="display:flex;gap:16px;flex-wrap:wrap" class="tabular-nums">
                    <span><strong>10</strong> 手牌</span>
                    <span>总 EV 损失 <strong>0.09 bb/hand</strong></span>
                    <span>总盲注数 <strong style="color:var(--app-clr-mistake)">-2.5 bb</strong></span>
                  </div>
                  <span style="color:var(--palette-text-secondary)">列 · 紧密度 · 1 / 1</span>
                </div>

                <div class="rw-data-table-wrap">
                  <table class="rw-data-table">
                    <thead>
                      <tr>
                        <th>日期</th>
                        <th>格式</th>
                        <th>位置</th>
                        <th>手牌</th>
                        <th>牌面</th>
                        <th>底池类型</th>
                        <th>行动</th>
                        <th>Workbench</th>
                        <th>EV损失</th>
                        <th>盈亏 (bb)</th>
                        <th>动作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {HAND_ROWS.map((r) => (
                        <tr key={r.id}>
                          <td>{r.date}</td>
                          <td>{r.format}</td>
                          <td><strong>{r.pos}</strong></td>
                          <td>
                            <span style="display:inline-flex;gap:3px">
                              <CardMini rank={r.cards[0]} suit={r.cards[1]} />
                              <CardMini rank={r.cards[2]} suit={r.cards[3]} />
                            </span>
                          </td>
                          <td>
                            {r.board.length ? (
                              <span style="display:inline-flex;gap:3px">
                                {r.board.map(([rk, st], k) => (
                                  <CardMini key={k} rank={rk} suit={st} />
                                ))}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td>{r.potType}</td>
                          <td style="color:var(--palette-text-secondary)">{r.preflop} {r.postflop !== '—' ? `· ${r.postflop}` : ''}</td>
                          <td>
                            <span style="display:inline-flex;align-items:center;gap:4px">
                              <GradeBadgeIcon grade={r.grade} />
                              <span>{r.score}</span>
                            </span>
                          </td>
                          <td>{r.evLoss}</td>
                          <td style={{ color: r.pnl.startsWith('-') ? 'var(--app-clr-mistake)' : 'var(--app-clr-best_move)' }}>{r.pnl}</td>
                          <td>
                            <div style="display:flex;gap:4px">
                              <button
                                type="button"
                                class="rw-btn rw-btn-sm rw-btn-outline"
                                mix={on('click', () => {
                                  replayHand = r
                                  replayDialog?.showModal()
                                })}
                              >
                                回放
                              </button>
                              <a href={routeHref('study', 'study')} class="rw-btn rw-btn-sm rw-btn-secondary">
                                Study
                              </a>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : sec === 'stats' ? (
              <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px">
                {[
                  { group: '基本统计', metric: 'GTO 评分', hero: '22.8%', gto: '100%' },
                  { group: '翻前统计', metric: 'VPIP', hero: '35.4%', gto: '70.1%' },
                  { group: '翻前统计', metric: 'PFR', hero: '18.2%', gto: '24.6%' },
                  { group: '翻牌圈 Cbet', metric: 'IP C-bet Flop', hero: '52.0%', gto: '48.8%' },
                  { group: '面对持续下注', metric: 'Fold vs Flop Cbet', hero: '44.5%', gto: '39.2%' },
                  { group: 'EV 统计', metric: '平均 EV 损失 / 100', hero: '13.19 bb', gto: '0.00 bb' },
                ].map((card) => (
                  <div key={card.metric} class="rw-surface" style="padding:16px;display:flex;flex-direction:column;gap:6px">
                    <div style="font-size:11px;color:var(--palette-text-secondary)">{card.group}</div>
                    <strong style="font-size:15px">{card.metric}</strong>
                    <div style="display:flex;align-items:baseline;justify-content:space-between;margin-top:4px" class="tabular-nums">
                      <span style="font-size:22px;font-weight:700;color:var(--palette-primary-main)">{card.hero}</span>
                      <span style="font-size:12px;color:var(--palette-text-secondary)">GTO: {card.gto}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : sec === 'results' ? (
              <div style="display:flex;flex-direction:column;gap:14px">
                <div class="rw-kpi-row">
                  <div class="rw-kpi-box"><div class="rw-kpi-label">WIN / LOSS (BB)</div><div class="rw-kpi-value" style="color:var(--app-clr-best_move)">120.00</div></div>
                  <div class="rw-kpi-box"><div class="rw-kpi-label">ALL-IN EV (BB)</div><div class="rw-kpi-value" style="color:var(--clr-yellow)">73.11</div></div>
                  <div class="rw-kpi-box"><div class="rw-kpi-label">WON WITH SD (bb)</div><div class="rw-kpi-value">119.13</div></div>
                  <div class="rw-kpi-box"><div class="rw-kpi-label">WON WITHOUT SD (bb)</div><div class="rw-kpi-value">0.87</div></div>
                </div>
                <div class="rw-surface" style="padding:18px">
                  <div style="font-size:14px;font-weight:600;margin-bottom:10px">盈亏与 All-in EV 曲线 (297 手)</div>
                  <svg viewBox="0 0 700 200" style="width:100%;height:200px;background:var(--palette-paper-elevation2);border-radius:8px">
                    <line x1="20" y1="130" x2="680" y2="130" stroke="rgba(255,255,255,0.1)" stroke-dasharray="4 4" />
                    <polyline fill="none" stroke="#5ab966" stroke-width="2.5" points="20,130 140,122 260,96 380,104 500,70 620,44 680,36" />
                    <polyline fill="none" stroke="#ffa726" stroke-width="2" points="20,130 140,126 260,115 380,108 500,90 620,80 680,76" />
                  </svg>
                </div>
              </div>
            ) : sec === 'reports' ? (
              <div style="display:grid;grid-template-columns:230px minmax(0,1fr);gap:14px">
                <div class="rw-surface" style="padding:12px;display:flex;flex-direction:column;gap:6px">
                  <strong style="font-size:13px;padding:4px 6px">统计目录</strong>
                  {['VPIP', 'PFR', 'RFI', 'LIMP', '3-BET', '4-BET', 'Flop C-Bet'].map((m) => (
                    <button
                      key={m}
                      type="button"
                      class="rw-settings-link"
                      aria-current={reportMetric === m ? 'page' : undefined}
                      mix={on('click', () => {
                        reportMetric = m
                        void handle.update()
                      })}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <div class="rw-surface" style="padding:18px;display:flex;flex-direction:column;gap:14px">
                  <div style="display:flex;justify-content:space-between;align-items:center">
                    <h2 style="font-size:18px;font-weight:700">{reportMetric} · 按位置对照 GTO</h2>
                    <span style="font-size:12px;color:var(--palette-text-secondary)">6人桌 · 100bb · NL500 · GTO开池尺度</span>
                  </div>
                  <div style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;align-items:end;height:150px;padding:12px;background:var(--palette-paper-elevation2);border-radius:8px">
                    {[
                      { pos: 'UTG', hero: 19, gto: 21 },
                      { pos: 'HJ', hero: 24, gto: 27 },
                      { pos: 'CO', hero: 32, gto: 34 },
                      { pos: 'BTN', hero: 48, gto: 51 },
                      { pos: 'SB', hero: 55, gto: 64 },
                      { pos: 'BB', hero: 70, gto: 78 },
                    ].map((b) => (
                      <div key={b.pos} style="display:flex;flex-direction:column;align-items:center;gap:6px;height:100%;justify-content:flex-end">
                        <div style="display:flex;gap:4px;align-items:flex-end;height:100px">
                          <span style={{ width: '14px', height: `${b.hero}%`, background: '#82ded1', borderRadius: '3px 3px 0 0' }} title={`Hero ${b.hero}%`} />
                          <span style={{ width: '14px', height: `${b.gto}%`, background: '#3d7cb8', borderRadius: '3px 3px 0 0' }} title={`GTO ${b.gto}%`} />
                        </div>
                        <span style="font-size:11px;font-weight:600">{b.pos}</span>
                      </div>
                    ))}
                  </div>
                  <div class="rw-surface-2" style="padding:12px;font-size:12px;color:var(--palette-text-secondary);line-height:1.5">
                    <strong>专业提示 · Pro Tip：</strong>对比每个位置的实际频率与 GTO 基准线，可快速定位翻前过松或过紧位置漏损。
                  </div>
                </div>
              </div>
            ) : (
              /* Uploads view */
              <div style="display:flex;flex-direction:column;gap:14px">
                <div class="rw-toggle-group">
                  {(['全部', '已分析', '正在处理', '错误'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      class="rw-toggle-btn"
                      aria-pressed={uploadFilter === t}
                      mix={on('click', () => {
                        uploadFilter = t
                        void handle.update()
                      })}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <div class="rw-surface" style="padding:16px;display:flex;justify-content:space-between;align-items:center">
                  <div>
                    <strong style="font-size:14px">2026年11月19日 星期四 · 1 个文件，共 10 手牌</strong>
                    <div style="font-size:12px;color:var(--palette-primary-main);margin-top:2px">状态：已分析 (100%)</div>
                  </div>
                  <a href={routeHref('analyze', 'hands')} class="rw-btn rw-btn-md rw-btn-outline">
                    查看手牌列表
                  </a>
                </div>
              </div>
            )}
          </div>

          {/* Hand Replay Slide-Over Dialog */}
          <dialog
            class="rw-drawer"
            aria-label="手牌实录回放"
            mix={[
              ref((el) => {
                replayDialog = el
              }),
              on('click', (e) => {
                if (e.target === e.currentTarget) replayDialog?.close()
              }),
            ]}
          >
            {replayHand ? (
              <div style="padding:20px;display:flex;flex-direction:column;gap:14px">
                <div style="display:flex;justify-content:space-between;align-items:center">
                  <h2 style="font-size:17px;font-weight:700">手牌回放 · {replayHand.id}</h2>
                  <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => replayDialog?.close())}>
                    <WorkbenchIcon name="close" />
                  </button>
                </div>
                <div class="rw-felt-box">
                  <div class="rw-felt-ring">
                    <div style="font-size:11px;color:var(--palette-text-secondary)">POT {replayHand.pot} BB</div>
                    <div style="display:flex;gap:4px">
                      {replayHand.board.map(([rk, st], k) => (
                        <CardMini key={k} rank={rk} suit={st} />
                      ))}
                    </div>
                  </div>
                  <div class="rw-felt-seat" data-hero="true" style="bottom:8px;left:50%;transform:translateX(-50%)">
                    Hero ({replayHand.pos})
                  </div>
                </div>
                <div class="rw-surface-2" style="padding:12px;font-size:13px">
                  <div><strong>底牌：</strong>{replayHand.cards[0]}{replayHand.cards[1]} {replayHand.cards[2]}{replayHand.cards[3]}</div>
                  <div style="margin-top:4px"><strong>行动序列：</strong>{replayHand.preflop} · {replayHand.postflop}</div>
                  <div style="margin-top:4px"><strong>GTO 评分：</strong>{replayHand.score} (EV loss: {replayHand.evLoss} bb)</div>
                </div>
              </div>
            ) : null}
          </dialog>
        </section>
      )
    }
  },
)
