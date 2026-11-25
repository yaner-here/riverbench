/**
 * Remix 3 client entry for River Workbench Practice workspace (/practice/:section).
 *
 * * - Connect Trainer live table hand dealing, RNG dice roll, EV loss grading, and multi-table (1..4) switching to CFR/backend state.
 * - Implement Range Builder drag-painting across 169 cells, undo/redo history stack, weight slider (0..100%), and GTO accuracy diff check.
 * - Persist custom Drills, Sessions history, star favorites, and Practiced Hands filters to server/SQLite or IndexedDB.
 */
import { clientEntry, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { CardMini, GradeBadgeIcon, WorkbenchIcon, type GradeKind, type IconName } from '../../../ui/public/icons.tsx'
import { routeHref } from '../../../ui/public/navigation.tsx'
import { grid } from '../../../data/public/poker.js'

type PracticeSub = 'play' | 'trainer' | 'range' | 'sessions' | 'stats' | 'drills' | 'hands'

const HUB_CARDS: Array<{ sub: PracticeSub; title: string; subTitle: string; desc: string; icon: IconName }> = [
  { sub: 'trainer', title: '训练器 · Trainer', subTitle: 'Play vs. GTO opponent', desc: '对抗 GTO 对手进行翻前至河牌交互实战训练并实时评估 EV 损失。', icon: 'trainer' },
  { sub: 'range', title: '范围构建 · Range Builder', subTitle: 'Practice range construction', desc: '针对任意行动节点绘制你的 169 格行动范围频率并与 GTO 求解范围对照。', icon: 'range' },
  { sub: 'sessions', title: 'Sessions', subTitle: 'Review practiced sessions', desc: '回顾最近练习的训练场次、得分百分比与整体 EV 误差汇总。', icon: 'sessions' },
  { sub: 'stats', title: '统计数据 · Stats', subTitle: 'Check your overall performance', desc: '按底池类型（SRP / 3-Bet / 4-Bet）与街道跟踪 GTO 得分曲线。', icon: 'stats' },
  { sub: 'drills', title: '练习预设 · Drills', subTitle: 'Manage training drills', desc: '创建、收藏、筛选并一键重启自定义训练场景与 Workbench 推荐练习。', icon: 'drills' },
  { sub: 'hands', title: '手牌 · Practiced Hands', subTitle: 'Review practiced hands', desc: '按日期、Hero 位置、底池类型与 EV 损失过滤复盘已练手牌。', icon: 'hands' },
]

const SAMPLE_DRILLS = [
  { name: 'BB vs BTN SRP C-bet Defense', format: 'Cash', hands: 42, score: '58.4%', starred: true },
  { name: 'CO vs BB 3-Bet 30bb Flop', format: 'Cash', hands: 28, score: '46.2%', starred: false },
  { name: 'SB vs BB Limp Pots 40bb', format: 'Hu SnG', hands: 19, score: '61.5%', starred: true },
  { name: 'BTN vs BB 4-Bet Pot Turn Barrel', format: 'Mtt', hands: 14, score: '49.1%', starred: false },
]

const SAMPLE_SESSIONS = [
  { date: '2026/11/26', name: 'BB vs CO 3bet 30bb drill', format: 'Cash', hands: 12, score: '54.2%', loss: '2.41', avg: '0.20' },
  { date: '2026/11/24', name: 'Cash6mGeneral_6mNL25R25 session', format: 'Cash', hands: 9, score: '48.4%', loss: '9.68', avg: '1.08' },
  { date: '2026/11/19', name: 'Cash 100bb SRP Defense', format: 'Cash', hands: 59, score: '35.5%', loss: '68.27', avg: '1.16' },
  { date: '2026/11/18', name: 'Cash6mGeneral_6mNL25R2 session', format: 'Cash', hands: 47, score: '53.8%', loss: '39.73', avg: '0.85' },
]

const SAMPLE_PRACTICED_HANDS = [
  { date: '2026/11/19', grade: 'blunder' as GradeKind, gradeLabel: '巨大错误', pot: '单次加注底池', pos: 'BB', cards: ['A', 'Q'] as const, suits: ['s', 'h'] as const, board: [['K', 's'], ['5', 'd'], ['2', 'c']] as const, score: '12.4%', potPct: '16.06%', diff: '99.97%', line: 'F F R F F C · B F' },
  { date: '2026/11/18', grade: 'correct' as GradeKind, gradeLabel: '正确', pot: '3bet', pos: 'UTG', cards: ['T', 'J'] as const, suits: ['s', 's'] as const, board: [['6', 'h'], ['7', 's'], ['4', 'd']] as const, score: '88.1%', potPct: '1.15%', diff: '10.04%', line: 'R F F R F C · X X · X B C' },
  { date: '2026/11/18', grade: 'mistake' as GradeKind, gradeLabel: '错误', pot: '单次加注底池', pos: 'SB', cards: ['A', 'K'] as const, suits: ['d', 'c'] as const, board: [['Q', 'h'], ['9', 's'], ['2', 'd']] as const, score: '41.0%', potPct: '9.31%', diff: '54.20%', line: 'F F R C · X B C' },
]

export const PracticePage = clientEntry(
  import.meta.url,
  function PracticePage(handle: Handle<{ active?: boolean; subpage?: string }>) {
    let settingsDialog: HTMLDialogElement | undefined
    let stopDialog: HTMLDialogElement | undefined
    let settingsTab: 'game' | 'board' | 'hands' | 'modes' | 'display' = 'game'
    let trainerLive = false
    let trainerActionTaken = ''
    let trainerStreet: '翻前' | '翻牌' | '转牌' | '河牌' = '翻牌'
    let heroPos = 'BB'
    let rightTab: 'strategy' | 'range' | 'history' | 'stats' = 'strategy'
    let rangeDifficulty: '简易模式' | '中级' | '困难' = '简易模式'
    let rangeBrush: 'Raise' | 'Call' | 'Fold' = 'Raise'
    let paintedHands: Record<string, string> = { AA: '#f03c3c', KK: '#f03c3c', AKs: '#f03c3c', AQs: '#5ab966', KQs: '#5ab966', JJ: '#f03c3c', TT: '#5ab966' }
    let formatFilter = '任意'
    let trainerNote = ''

    const currentSub = (): PracticeSub => {
      const s = handle.props.subpage ?? 'play'
      if (s === 'trainer' || s === 'connected') return 'trainer'
      if (s === 'range' || s === 'range-builder') return 'range'
      if (s === 'sessions' || s === 'tree-history') return 'sessions'
      if (s === 'stats' || s === 'drills' || s === 'hands') return s
      return 'play'
    }

    return () => {
      const sub = currentSub()

      if (sub === 'play') {
        return (
          <section id="practice" data-view="practice" class="rw-study-container" aria-label="练习中心">
            <div style="display:flex;justify-content:space-between;align-items:flex-end;flex-wrap:wrap;gap:12px">
              <div>
                <h1 style="font-size:24px;font-weight:700">练习中心 · Practice</h1>
                <p style="font-size:13px;color:var(--palette-text-secondary);margin-top:4px">
                  选择训练模式对抗 GTO 对手、构建 169 格范围或查看历史错题复盘
                </p>
              </div>
              <a href={routeHref('practice', 'trainer')} class="rw-btn rw-btn-md rw-btn-primary">
                立即开始训练
              </a>
            </div>

            <div class="rw-practice-hub-grid">
              {HUB_CARDS.map((card) => (
                <a
                  key={card.sub}
                  href={routeHref('practice', card.sub)}
                  class="rw-surface"
                  style="padding:18px;display:flex;flex-direction:column;gap:10px;transition:border-color 140ms ease"
                >
                  <div style="display:flex;align-items:center;gap:12px">
                    <div class="rw-shortcut-icon">
                      <WorkbenchIcon name={card.icon} />
                    </div>
                    <div>
                      <h2 style="font-size:16px;font-weight:600">{card.title}</h2>
                      <div style="font-size:11px;color:var(--palette-primary-main)">{card.subTitle}</div>
                    </div>
                  </div>
                  <p style="font-size:12px;color:var(--palette-text-secondary);line-height:1.5">{card.desc}</p>
                </a>
              ))}
            </div>

            <div class="rw-surface rw-stat-card">
              <div style="display:flex;justify-content:space-between;align-items:center">
                <h2 style="font-size:16px;font-weight:600">整体练习表现</h2>
                <a href={routeHref('practice', 'stats')} style="font-size:12px;color:var(--palette-primary-main)">
                  查看详细统计 →
                </a>
              </div>
              <div class="rw-kpi-row">
                <div class="rw-kpi-box"><div class="rw-kpi-label">手牌</div><div class="rw-kpi-value">159</div></div>
                <div class="rw-kpi-box"><div class="rw-kpi-label">行动</div><div class="rw-kpi-value">364</div></div>
                <div class="rw-kpi-box"><div class="rw-kpi-label">错误</div><div class="rw-kpi-value">86</div></div>
                <div class="rw-kpi-box"><div class="rw-kpi-label">Workbench 分数</div><div class="rw-kpi-value" style="color:var(--palette-primary-main)">46%</div></div>
              </div>
              <div class="rw-grade-bar">
                <span style="width:60%;background:var(--app-clr-best_move)" />
                <span style="width:14%;background:var(--app-clr-correct_move)" />
                <span style="width:3%;background:var(--app-clr-inaccuracy)" />
                <span style="width:10%;background:var(--app-clr-mistake)" />
                <span style="width:13%;background:var(--app-clr-blunder)" />
              </div>
            </div>
          </section>
        )
      }

      if (sub === 'trainer') {
        return (
          <section id="practice" data-view="practice" class="rw-trainer-shell" aria-label="GTO 训练器">
            {/* Left Presets Sidebar */}
            <aside class="rw-trainer-rail">
              <div style="display:flex;align-items:center;justify-content:space-between">
                <strong style="font-size:13px">练习预设</strong>
                <a href={routeHref('practice', 'drills')} style="font-size:11px;color:var(--palette-primary-main)">
                  管理
                </a>
              </div>
              <div style="display:flex;flex-direction:column;gap:6px">
                {SAMPLE_DRILLS.map((d) => (
                  <button
                    key={d.name}
                    type="button"
                    class="rw-surface-2"
                    style="padding:8px 10px;text-align:left;display:flex;flex-direction:column;gap:3px"
                    mix={on('click', () => {
                      trainerNote = `已加载预设：${d.name}`
                      trainerLive = true
                      void handle.update()
                    })}
                  >
                    <span style="font-size:12px;font-weight:600">{d.name}</span>
                    <span style="font-size:11px;color:var(--palette-text-secondary)">
                      {d.format} · {d.hands} 手 · {d.score}
                    </span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                class="rw-btn rw-btn-md rw-btn-outline"
                style="margin-top:auto"
                mix={on('click', () => settingsDialog?.showModal())}
              >
                所有设置 (All Settings)
              </button>
            </aside>

            {/* Center Felt & Action Controls */}
            <div class="rw-trainer-stage">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
                <div style="display:flex;align-items:center;gap:8px">
                  <span class="rw-badge-new">Cash • 6Max • NL25</span>
                  <strong style="font-size:14px">BB vs. CO · 3bet · 30bb</strong>
                </div>
                <div style="display:flex;gap:8px">
                  <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" mix={on('click', () => settingsDialog?.showModal())}>
                    配置 Session
                  </button>
                  {trainerLive ? (
                    <button type="button" class="rw-btn rw-btn-sm rw-btn-secondary" mix={on('click', () => stopDialog?.showModal())}>
                      停止 Session
                    </button>
                  ) : null}
                  <a href={routeHref('study', 'study')} class="rw-btn rw-btn-sm rw-btn-outline">
                    学习这个场景
                  </a>
                </div>
              </div>

              {/* Poker Table Felt */}
              <div
                style="position:relative;min-height:360px;border-radius:16px;background:radial-gradient(ellipse at 50% 48%, #15342b 0%, #0d1614 68%, #09090c 100%);border:1px solid rgba(255,255,255,0.08);display:flex;align-items:center;justify-content:center;padding:24px"
              >
                <div
                  style="width:min(540px,90%);height:240px;border-radius:999px;border:12px solid #26262a;background:radial-gradient(circle,#17372d,#0e1b17);box-shadow:inset 0 0 40px rgba(0,0,0,0.75);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;position:relative"
                >
                  <div style="font-size:12px;color:var(--palette-text-secondary);font-weight:600">
                    POT 14.5 BB · {trainerStreet}
                  </div>
                  <div style="display:flex;gap:6px">
                    <CardMini rank="T" suit="s" tall />
                    <CardMini rank="7" suit="h" tall />
                    <CardMini rank="3" suit="s" tall />
                  </div>
                  {trainerLive ? (
                    <div style="display:flex;align-items:center;gap:6px;margin-top:8px">
                      <span style="font-size:12px;color:var(--palette-primary-main);font-weight:600">Hero ({heroPos}) 底牌:</span>
                      <CardMini rank="A" suit="s" />
                      <CardMini rank="K" suit="s" />
                    </div>
                  ) : (
                    <div style="font-size:13px;color:var(--palette-text-secondary)">点击「开始训练」在牌桌上实时作答</div>
                  )}
                </div>
              </div>

              {/* Bottom Action Strip or Start Setup */}
              {trainerLive ? (
                <div style="display:flex;flex-direction:column;gap:10px">
                  <div style="display:flex;justify-content:center;gap:10px;flex-wrap:wrap">
                    {[
                      { label: '弃牌 Fold', color: 'var(--clr-F)', grade: '失误 (-1.8 bb)' },
                      { label: '过牌 Check', color: 'var(--clr-X)', grade: '最佳行动 (64.2%)' },
                      { label: '下注 2.9 (20%)', color: 'var(--clr-R1)', grade: '正确混合 (24.5%)' },
                      { label: '下注 7.2 (50%)', color: 'var(--clr-R2)', grade: '正确混合 (11.3%)' },
                    ].map((act) => (
                      <button
                        key={act.label}
                        type="button"
                        class="rw-btn rw-btn-lg"
                        style={{
                          minWidth: '130px',
                          background: act.color,
                          color: '#fff',
                          outline: trainerActionTaken === act.label ? '2px solid #fff' : undefined,
                        }}
                        mix={on('click', () => {
                          trainerActionTaken = act.label
                          trainerNote = `已选择「${act.label}」 → ${act.grade}（实时手牌发放引擎待接入）。`
                          void handle.update()
                        })}
                      >
                        {act.label}
                      </button>
                    ))}
                  </div>
                  {trainerNote ? (
                    <div class="rw-surface-2" role="status" style="padding:10px 14px;text-align:center;color:var(--palette-primary-main);font-size:13px">
                      {trainerNote}
                    </div>
                  ) : null}
                </div>
              ) : (
                <div class="rw-surface" style="padding:14px 18px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
                  <div style="display:flex;gap:8px;flex-wrap:wrap">
                    {(['翻前', '翻牌', '转牌', '河牌'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        class="rw-toggle-btn"
                        aria-pressed={trainerStreet === st}
                        mix={on('click', () => {
                          trainerStreet = st
                          void handle.update()
                        })}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    class="rw-btn rw-btn-lg rw-btn-primary"
                    mix={on('click', () => {
                      trainerLive = true
                      trainerNote = '训练桌面已激活：请选择 Hero 行动。'
                      void handle.update()
                    })}
                  >
                    开始训练
                  </button>
                </div>
              )}
            </div>

            {/* Right Inspector */}
            <aside class="rw-trainer-inspector">
              <div class="rw-toggle-group">
                {(
                  [
                    ['strategy', '策略'],
                    ['range', '范围'],
                    ['history', '历史'],
                    ['stats', '统计'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    class="rw-toggle-btn"
                    style="flex:1;padding:0 6px;font-size:12px"
                    aria-pressed={rightTab === id}
                    mix={on('click', () => {
                      rightTab = id
                      void handle.update()
                    })}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div class="rw-surface-2" style="padding:12px;display:flex;flex-direction:column;gap:8px;font-size:12px">
                <div style="display:flex;justify-content:space-between">
                  <span style="color:var(--palette-text-secondary)">Workbench 分数</span>
                  <strong style="color:var(--palette-primary-main)">{trainerActionTaken ? '92%' : '—'}</strong>
                </div>
                <div style="display:flex;justify-content:space-between">
                  <span style="color:var(--palette-text-secondary)">总体 EV 损失</span>
                  <strong>0.00 bb</strong>
                </div>
                <div style="display:flex;justify-content:space-between">
                  <span style="color:var(--palette-text-secondary)">底池赔率</span>
                  <strong>25.4%</strong>
                </div>
              </div>
              <div style="font-size:12px;color:var(--palette-text-secondary);line-height:1.5">
                手牌强度：显示 Hero 范围内成牌分布与听牌权益。点击左侧「所有设置」可配置牌面纹理、底池类型与难度模式。
              </div>
            </aside>

            <dialog
              class="rw-dialog"
              aria-label="训练器所有设置"
              mix={[
                ref((el) => {
                  settingsDialog = el
                }),
                on('click', (e) => {
                  if (e.target === e.currentTarget) settingsDialog?.close()
                }),
              ]}
            >
              <div style="width:min(34rem,92vw);padding:16px;display:grid;gap:12px">
                <div style="display:flex;justify-content:space-between;align-items:center">
                  <h2 style="font-size:18px;font-weight:700">训练设置</h2>
                  <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => settingsDialog?.close())}>
                    <WorkbenchIcon name="close" />
                  </button>
                </div>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(7rem,1fr));gap:6px" aria-label="设置分类">
                  {(
                    [
                      ['game', '游戏'],
                      ['board', '牌面'],
                      ['hands', '手牌'],
                      ['modes', '模式'],
                      ['display', '显示'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      class="rw-toggle-btn"
                      aria-pressed={settingsTab === id}
                      mix={on('click', () => {
                        settingsTab = id
                        void handle.update()
                      })}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {settingsTab === 'game' ? (
                  <div style="display:flex;flex-direction:column;gap:10px">
                    <div style="font-size:12px;color:var(--palette-text-secondary)">选择 Hero 位置</div>
                    <div class="rw-toggle-group">
                      {['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'].map((p) => (
                        <button
                          key={p}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={heroPos === p}
                          mix={on('click', () => {
                            heroPos = p
                            void handle.update()
                          })}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div class="rw-surface-2" style="padding:14px;font-size:13px;color:var(--palette-text-secondary)">
                    当前配置页签：<strong>{settingsTab}</strong>（支持花色纹理 / 手牌区间 / RNG 难度 / 显示单位设定；完整服务端筛题配置待接入）。
                  </div>
                )}

                <div style="display:flex;justify-content:flex-end;gap:8px">
                  <button
                    type="button"
                    class="rw-btn rw-btn-md rw-btn-primary"
                    mix={on('click', () => {
                      trainerLive = true
                      settingsDialog?.close()
                      void handle.update()
                    })}
                  >
                    应用并开始训练
                  </button>
                </div>
              </div>
            </dialog>

            {/* Stop Session Modal */}
            <dialog
              class="rw-dialog"
              aria-label="结束本次训练"
              mix={[
                ref((el) => {
                  stopDialog = el
                }),
                on('click', (e) => {
                  if (e.target === e.currentTarget) stopDialog?.close()
                }),
              ]}
            >
              <div style="width:min(420px,92vw);padding:20px;display:flex;flex-direction:column;gap:14px">
                <h2 style="font-size:17px;font-weight:700">确认结束当前 Session？</h2>
                <p style="font-size:13px;color:var(--palette-text-secondary)">
                  本次训练手牌与评分将保存在本地 Session 记录中。
                </p>
                <div style="display:flex;justify-content:flex-end;gap:8px">
                  <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', () => stopDialog?.close())}>
                    继续训练
                  </button>
                  <button
                    type="button"
                    class="rw-btn rw-btn-md rw-btn-primary"
                    mix={on('click', () => {
                      trainerLive = false
                      stopDialog?.close()
                      void handle.update()
                    })}
                  >
                    停止并保存
                  </button>
                </div>
              </div>
            </dialog>
          </section>
        )
      }

      if (sub === 'range') {
        return (
          <section id="practice" data-view="practice" class="rw-study-container" aria-label="范围构建 Range Builder">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px">
              <div>
                <h1 style="font-size:22px;font-weight:700">范围构建 · Range Builder</h1>
                <p style="font-size:12px;color:var(--palette-text-secondary)">Cash · 100bb · 6Max NL25 · UTG RFI 2.5x vs CO</p>
              </div>
              <div class="rw-toggle-group">
                {(['简易模式', '中级', '困难'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    class="rw-toggle-btn"
                    aria-pressed={rangeDifficulty === d}
                    mix={on('click', () => {
                      rangeDifficulty = d
                      void handle.update()
                    })}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            <div style="display:grid;grid-template-columns:250px minmax(0,1fr);gap:14px">
              <div class="rw-surface" style="padding:14px;display:flex;flex-direction:column;gap:10px">
                <strong style="font-size:14px">绘制画笔</strong>
                {(
                  [
                    ['Raise', '加注 Raise 2.5', 'var(--clr-R1)'],
                    ['Call', '跟注 Call', 'var(--clr-C)'],
                    ['Fold', '清除 / 弃牌', 'var(--clr-F)'],
                  ] as const
                ).map(([b, label, clr]) => (
                  <button
                    key={b}
                    type="button"
                    class="rw-btn rw-btn-md"
                    style={{
                      background: rangeBrush === b ? clr : 'var(--palette-paper-elevation4)',
                      color: '#fff',
                      justifyContent: 'flex-start',
                    }}
                    mix={on('click', () => {
                      rangeBrush = b
                      void handle.update()
                    })}
                  >
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  class="rw-btn rw-btn-md rw-btn-primary"
                  style="margin-top:8px"
                  mix={on('click', () => {
                    trainerNote = `已提交 ${rangeDifficulty} 范围对照（当前涂抹 ${Object.keys(paintedHands).length} 组）；接入准确度差异逐格评分。`
                    void handle.update()
                  })}
                >
                  提交并检查范围
                </button>
                {trainerNote ? (
                  <p role="status" style="font-size:12px;color:var(--palette-primary-main)">
                    {trainerNote}
                  </p>
                ) : null}
              </div>
              <div class="rw-surface rw-matrix-wrap">
                <div class="rw-matrix-13x13" role="group" aria-label="169格范围绘制矩阵">
                  {grid.map((h) => (
                    <button
                      key={h}
                      type="button"
                      class="rw-matrix-cell"
                      style={{ background: paintedHands[h] ?? 'var(--palette-paper-elevation4)' }}
                      mix={on('click', () => {
                        if (rangeBrush === 'Fold') delete paintedHands[h]
                        else paintedHands[h] = rangeBrush === 'Raise' ? 'var(--clr-R1)' : 'var(--clr-C)'
                        void handle.update()
                      })}
                    >
                      <span>{h}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )
      }

      if (sub === 'sessions' || sub === 'drills' || sub === 'hands') {
        const heading = sub === 'sessions' ? '练习过的 Session' : sub === 'drills' ? '练习预设 · Drills' : '已练习的手牌'
        return (
          <section id="practice" data-view="practice" class="rw-study-container" aria-label={heading}>
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
              <h1 style="font-size:22px;font-weight:700">{heading}</h1>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <div class="rw-toggle-group">
                  {['任意', 'Cash', 'Mtt', 'Hu SnG'].map((f) => (
                    <button
                      key={f}
                      type="button"
                      class="rw-toggle-btn"
                      aria-pressed={formatFilter === f}
                      mix={on('click', () => {
                        formatFilter = f
                        void handle.update()
                      })}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                <a href={routeHref('practice', 'trainer')} class="rw-btn rw-btn-md rw-btn-primary">
                  进入训练器
                </a>
              </div>
            </div>

            {sub === 'sessions' ? (
              <div class="rw-data-table-wrap">
                <table class="rw-data-table">
                  <thead>
                    <tr>
                      <th>游戏日期</th>
                      <th>名字</th>
                      <th>格式</th>
                      <th>手牌</th>
                      <th>Workbench得分%</th>
                      <th>EV损失</th>
                      <th>平均EV损失</th>
                    </tr>
                  </thead>
                  <tbody>
                    {SAMPLE_SESSIONS.filter((r) => formatFilter === '任意' || r.format === formatFilter).map((s, idx) => (
                      <tr key={idx}>
                        <td>{s.date}</td>
                        <td style="font-weight:600">{s.name}</td>
                        <td>{s.format}</td>
                        <td>{s.hands}</td>
                        <td style="color:var(--palette-primary-main);font-weight:600">{s.score}</td>
                        <td>{s.loss} bb</td>
                        <td>{s.avg} bb</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : sub === 'drills' ? (
              <div class="rw-data-table-wrap">
                <table class="rw-data-table">
                  <thead>
                    <tr>
                      <th>收藏</th>
                      <th>名字</th>
                      <th>格式</th>
                      <th>手牌</th>
                      <th>Workbench得分%</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {SAMPLE_DRILLS.filter((d) => formatFilter === '任意' || d.format === formatFilter).map((d) => (
                      <tr key={d.name}>
                        <td>{d.starred ? '★' : '☆'}</td>
                        <td style="font-weight:600">{d.name}</td>
                        <td>{d.format}</td>
                        <td>{d.hands}</td>
                        <td style="color:var(--palette-primary-main)">{d.score}</td>
                        <td>
                          <a href={routeHref('practice', 'trainer')} class="rw-btn rw-btn-sm rw-btn-primary">
                            开始练习
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div class="rw-data-table-wrap">
                <table class="rw-data-table">
                  <thead>
                    <tr>
                      <th>游戏日期</th>
                      <th>结果</th>
                      <th>底池类型</th>
                      <th>位置</th>
                      <th>手牌</th>
                      <th>牌面</th>
                      <th>Workbench得分%</th>
                      <th>行动</th>
                    </tr>
                  </thead>
                  <tbody>
                    {SAMPLE_PRACTICED_HANDS.map((h, i) => (
                      <tr key={i}>
                        <td>{h.date}</td>
                        <td>
                          <span style="display:inline-flex;align-items:center;gap:6px">
                            <GradeBadgeIcon grade={h.grade} />
                            <span>{h.gradeLabel}</span>
                          </span>
                        </td>
                        <td>{h.pot}</td>
                        <td>{h.pos}</td>
                        <td>
                          <span style="display:inline-flex;gap:3px">
                            <CardMini rank={h.cards[0]} suit={h.suits[0]} />
                            <CardMini rank={h.cards[1]} suit={h.suits[1]} />
                          </span>
                        </td>
                        <td>
                          <span style="display:inline-flex;gap:3px">
                            {h.board.map(([r, s], j) => (
                              <CardMini key={j} rank={r} suit={s} />
                            ))}
                          </span>
                        </td>
                        <td style="color:var(--palette-primary-main)">{h.score}</td>
                        <td style="color:var(--palette-text-secondary)">{h.line}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )
      }

      // sub === 'stats'
      return (
        <section id="practice" data-view="practice" class="rw-study-container" aria-label="练习统计">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px">
            <h1 style="font-size:22px;font-weight:700">统计 · Practice Stats</h1>
            <a href={routeHref('practice', 'hands')} class="rw-btn rw-btn-md rw-btn-outline">
              显示手牌
            </a>
          </div>
          <div class="rw-kpi-row">
            <div class="rw-kpi-box"><div class="rw-kpi-label">手牌</div><div class="rw-kpi-value">160</div></div>
            <div class="rw-kpi-box"><div class="rw-kpi-label">行动</div><div class="rw-kpi-value">365</div></div>
            <div class="rw-kpi-box"><div class="rw-kpi-label">Workbench 分数</div><div class="rw-kpi-value" style="color:var(--palette-primary-main)">45%</div></div>
            <div class="rw-kpi-box"><div class="rw-kpi-label">总体 EV 损失</div><div class="rw-kpi-value" style="color:var(--app-clr-mistake)">135.9 bb</div></div>
          </div>
          <div class="rw-surface" style="padding:18px;display:flex;flex-direction:column;gap:10px">
            <h2 style="font-size:15px;font-weight:600">GTO 得分进度（最近 100 - 1000 手）</h2>
            <svg viewBox="0 0 640 160" style="width:100%;height:160px;background:var(--palette-paper-elevation2);border-radius:8px">
              <polyline
                fill="none"
                stroke="#82ded1"
                stroke-width="2.5"
                points="20,120 110,98 200,110 290,74 380,82 470,56 560,48 620,42"
              />
            </svg>
          </div>
          <div class="rw-data-table-wrap">
            <table class="rw-data-table">
              <thead>
                <tr>
                  <th>底池类型</th>
                  <th>手牌</th>
                  <th>行动</th>
                  <th>错误</th>
                  <th>Workbench分数</th>
                  <th>EV 损失</th>
                </tr>
              </thead>
              <tbody>
                <tr><td>单次加注底池 (SRP)</td><td>94</td><td>239</td><td>60</td><td style="color:var(--palette-primary-main)">37%</td><td>103.5 bb</td></tr>
                <tr><td>3bet 底池</td><td>32</td><td>85</td><td>20</td><td style="color:var(--palette-primary-main)">46%</td><td>22.1 bb</td></tr>
                <tr><td>4bet 底池</td><td>12</td><td>24</td><td>4</td><td style="color:var(--palette-primary-main)">68%</td><td>6.8 bb</td></tr>
              </tbody>
            </table>
          </div>
        </section>
      )
    }
  },
)
