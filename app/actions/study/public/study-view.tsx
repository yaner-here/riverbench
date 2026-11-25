/**
 * Remix 3 client entry for River Workbench Study workspace (/study, /study/:section).
 *
 * * - Wire GMF Game Format & Stack Library selector to real pre-solved Cash/MTT/Spin&Go/HuSnG solution trees.
 * - Connect 13x13 Matrix & Street Action Rail node transitions to live solver frequencies (/api/solve, /api/solve-tree, /api/solve-turn) + Range Copy/Export.
 * - Wire Study Reports flop texture filters (`高牌`/`配对`/`彩虹面`) across all 1,755 flops and interactive Sortable table columns.
 * - Implement Custom Solutions AI tree builder, range editor modal, and live Coaching video / Weekly Practice leaderboard submission APIs.
 */
import { clientEntry, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { CardMini, WorkbenchIcon } from '../../../ui/public/icons.tsx'
import { routeHref } from '../../../ui/public/navigation.tsx'
import { grid } from '../../../data/public/poker.js'

type StudyTab = 'strategy' | 'ranges' | 'breakdown' | 'reports' | 'custom' | 'plans' | 'coaching' | 'spot'

interface MatrixSample {
  check: number
  betSmall: number
  betBig: number
  ev: string
}

function matrixStats(hand: string): MatrixSample {
  let hash = 0
  for (let i = 0; i < hand.length; i++) hash = (hash * 31 + hand.charCodeAt(i)) % 997
  const high = hand.includes('A') || hand.includes('K') || (hand.length === 2 && 'AKQJT9'.includes(hand[0]!))
  if (high) {
    const betSmall = 35 + (hash % 40)
    const betBig = 10 + (hash % 20)
    const check = Math.max(0, 100 - betSmall - betBig)
    return { check, betSmall, betBig, ev: `+${(1.4 + (hash % 35) / 10).toFixed(2)}` }
  }
  const betSmall = 10 + (hash % 25)
  const betBig = hash % 15
  const check = Math.max(0, 100 - betSmall - betBig)
  return { check, betSmall, betBig, ev: `${((hash % 20) / 10 - 0.4).toFixed(2)}` }
}

const STUDY_PLANS = [
  {
    id: 'cash-range-practice',
    format: 'CASH',
    title: '现金桌范围练习',
    sub: '通过本地策略矩阵与训练器练习现金桌范围。',
    steps: 2,
    completed: 0,
    tier: '本地',
    img: '/svg/icon-study.svg',
  },
  {
    id: 'mtt-fundamentals',
    format: 'MTT',
    title: 'MTT Fundamentals',
    sub: 'Low to Mid stakes MTT roadmap with ICP pressure thresholds, bubble play, and final table ICM drills.',
    steps: 10,
    completed: 0,
    tier: 'Premium',
    img: '',
  },
  {
    id: 'pko-plan',
    format: 'PKO',
    title: 'PKO Study Plan',
    sub: 'Master bounty value calculations, stack management, and postflop adjustments in progressive knockouts.',
    steps: 23,
    completed: 0,
    tier: 'Premium',
    img: '',
  },
  {
    id: 'spins-plan',
    format: 'SPIN & GO',
    title: 'Spin & Go Study Plan',
    sub: 'High-variance 3-way & heads-up preflop tactics, simplified c-betting, and short-stack efficiency.',
    steps: 18,
    completed: 0,
    tier: 'Premium',
    img: '',
  },
]

const COACHING_SESSIONS = [
  { id: 'local-range-review', num: 1, title: '复盘一个本地范围', date: '', coach: 'RiverBench', format: 'Cash', duration: '', img: '/svg/icon-study.svg', summary: '在策略页选择一个已解算节点，再用训练器练习该节点。', keyTakeaways: ['从一个已解算节点开始，核对合法动作及各自频率。'] },
]

const FLOP_REPORTS_ROWS = [
  { board: ['T', '7', '3'] as const, suits: ['s', 'h', 's'] as const, check: 64.2, betSmall: 24.5, betBig: 11.3, equity: '48.6%', ev: '7.12', eqr: '96%' },
  { board: ['A', 'K', '7'] as const, suits: ['s', 'd', 'c'] as const, check: 22.4, betSmall: 54.1, betBig: 23.5, equity: '59.1%', ev: '9.45', eqr: '108%' },
  { board: ['J', '7', '2'] as const, suits: ['s', 'h', 's'] as const, check: 51.8, betSmall: 33.0, betBig: 15.2, equity: '51.4%', ev: '7.68', eqr: '99%' },
  { board: ['A', 'Q', '4'] as const, suits: ['d', 's', 'h'] as const, check: 28.0, betSmall: 58.6, betBig: 13.4, equity: '57.3%', ev: '9.04', eqr: '105%' },
  { board: ['8', '6', '5'] as const, suits: ['c', 'h', 'd'] as const, check: 71.5, betSmall: 19.2, betBig: 9.3, equity: '45.2%', ev: '6.35', eqr: '91%' },
]

export const StudyPage = clientEntry(
  import.meta.url,
  function StudyPage(handle: Handle<{ active?: boolean; subpage?: string }>) {
    let gmfDialog: HTMLDialogElement | undefined
    let chosenHand = 'AKs'
    let activeTab: StudyTab = 'strategy'
    let rightTopTab: 'overview' | 'table' = 'table'
    let rightBottomTab: 'hands' | 'summary' | 'filters' | 'blockers' = 'hands'
    let solutionMode: 'library' | 'custom' = 'library'
    let pickedAction = 'Check'
    let activeStreet: 'preflop' | 'flop' = 'flop'
    let coachFormat: '任意' | 'Cash' | 'MTT' | '理论' = '任意'
    let coachSearch = ''
    let gmfFormat: 'Cash' | 'MTT' | 'Spin & Go' | 'Hu SnG' = 'Cash'
    let gmfStack = 30
    let weeklyPracticeExpanded = false
    let note = ''

    const currentSection = (): StudyTab => {
      const sub = handle.props.subpage ?? ''
      if (sub === 'plans' || sub === 'coaching' || sub === 'spot' || sub === 'reports' || sub === 'ranges' || sub === 'breakdown' || sub === 'custom') {
        return sub
      }
      return activeTab
    }

    const selectTab = (tab: StudyTab) => {
      activeTab = tab
      solutionMode = tab === 'custom' ? 'custom' : 'library'
      const href = routeHref('study', tab === 'strategy' ? 'study' : tab)
      window.history.replaceState(null, '', href)
      void handle.update()
    }

    return () => {
      const view = currentSection()

      if (view === 'plans') {
        return (
          <section id="study" data-view="study" class="rw-study-container" aria-label="学习计划">
            <div style="display:flex;justify-content:space-between;align-items:flex-end;flex-wrap:wrap;gap:12px">
              <div>
                <h1 style="font-size:24px;font-weight:700">学习计划</h1>
                <p style="font-size:13px;color:var(--palette-text-secondary);margin-top:4px">
                  学习计划提供了一套结构化的课程、精选内容和训练练习，帮助你成为真正的 River Workbench！
                </p>
              </div>
              <a href={routeHref('study', 'study')} class="rw-btn rw-btn-md rw-btn-outline">
                返回策略浏览器
              </a>
            </div>
            {STUDY_PLANS.map((plan) => (
              <div key={plan.id} class="rw-plan-card">
                <div style="display:flex;flex-direction:column;gap:10px">
                  <div style="display:flex;align-items:center;gap:8px">
                    <span class="rw-badge-new">{plan.format}</span>
                    <span style="font-size:11px;color:var(--palette-text-secondary)">
                      {plan.tier} · Steps completed {plan.completed} / {plan.steps}
                    </span>
                  </div>
                  <h2 style="font-size:20px;font-weight:700">{plan.title}</h2>
                  <p style="font-size:13px;color:var(--palette-text-secondary);line-height:1.5">{plan.sub}</p>
                  <div style="display:flex;gap:10px;margin-top:6px">
                    
                    <a href={routeHref('practice', 'trainer')} class="rw-btn rw-btn-md rw-btn-primary">
                      开始计划
                    </a>
                    <button
                      type="button"
                      class="rw-btn rw-btn-md rw-btn-outline"
                      mix={on('click', () => {
                        note = `已展开 ${plan.title}（${plan.steps} 步）课程大纲预览。`
                        void handle.update()
                      })}
                    >
                      See {plan.steps} steps
                    </button>
                  </div>
                </div>
                <img src={plan.img} alt={plan.title} style="width:100%;max-height:150px;object-fit:contain" />
              </div>
            ))}
            <div class="rw-surface" style="padding:18px;text-align:center">
              <strong style="font-size:14px">即将上线 · Coming Soon</strong>
              <p style="font-size:12px;color:var(--palette-text-secondary);margin-top:4px">
                我们目前正在制定更多专题学习路径（PLO / Straddle+Ante）。敬请期待！
              </p>
            </div>
            {note ? (
              <p role="status" style="font-size:13px;color:var(--palette-primary-main)">
                {note}
              </p>
            ) : null}
          </section>
        )
      }

      if (view === 'coaching') {
        const list = COACHING_SESSIONS.filter((s) => {
          if (coachFormat !== '任意' && s.format !== coachFormat) return false
          if (coachSearch && !s.title.toLowerCase().includes(coachSearch.toLowerCase()) && !s.coach.toLowerCase().includes(coachSearch.toLowerCase())) {
            return false
          }
          return true
        })
        return (
          <section id="study" data-view="study" class="rw-study-container" aria-label="教练课">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px">
              <div>
                <h1 style="font-size:24px;font-weight:700">教练课</h1>
                <p style="font-size:13px;color:var(--palette-text-secondary)">每周由顶级玩家们带领进行教导 · Live &amp; Archive</p>
              </div>
              <div style="display:flex;gap:8px;align-items:center">
                <button
                  type="button"
                  class="rw-btn rw-btn-md rw-btn-primary"
                  mix={on('click', () => {
                    window.dispatchEvent(new CustomEvent('workbench:open-upgrade'))
                  })}
                >
                  升级以查看完整视频
                </button>
              </div>
            </div>

            <div class="rw-surface" style="padding:14px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px">
              <div class="rw-toggle-group">
                {(['任意', 'Cash', 'MTT', '理论'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    class="rw-toggle-btn"
                    aria-pressed={coachFormat === fmt}
                    mix={on('click', () => {
                      coachFormat = fmt
                      void handle.update()
                    })}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
              <input
                type="search"
                value={coachSearch}
                placeholder="搜索教练或课程标题…"
                aria-label="搜索教练课程"
                style="height:32px;padding:0 12px;border-radius:6px;background:var(--palette-paper-elevation4);border:1px solid rgba(255,255,255,0.1);min-width:240px;font-size:13px"
                mix={on('input', (e) => {
                  coachSearch = e.currentTarget.value
                  void handle.update()
                })}
              />
            </div>

            <div class="rw-coaching-grid">
              {list.map((c) => (
                <article key={c.num} class="rw-coach-card">
                  <div style="position:relative">
                    <img src={c.img} alt={c.title} />
                    <span
                      style="position:absolute;top:8px;left:8px;padding:2px 6px;border-radius:4px;background:rgba(9,9,12,0.85);font-size:11px;font-weight:700"
                      class="tabular-nums"
                    >
                      #{c.num}
                    </span>
                    <span
                      class="rw-badge-new"
                      style="position:absolute;top:8px;right:8px;background:rgba(9,9,12,0.85)"
                    >
                      {c.format}
                    </span>
                  </div>
                  <div style="padding:12px;display:flex;flex-direction:column;gap:6px;flex:1;justify-content:space-between">
                    <h2 style="font-size:14px;font-weight:600;line-height:1.35">{c.title}</h2>
                    <div style="font-size:12px;color:var(--palette-text-secondary)">
                      {c.date} · {c.coach}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )
      }

      if (view === 'spot') {
        return (
          <section id="study" data-view="study" class="rw-study-container" aria-label="Weekly Practice">
            <div
              class="rw-surface"
              style="padding:24px;display:grid;grid-template-columns:1.2fr 1fr;gap:20px;align-items:center;border-color:rgba(130,222,209,0.28)"
            >
              <div style="display:flex;flex-direction:column;gap:12px">
                <div style="display:flex;align-items:center;gap:8px">
                  <span class="rw-badge-new">本地练习</span>
                </div>
                <h1 style="font-size:26px;font-weight:700">Weekly Practice: 从按钮位练习首次行动</h1>
                <p style="font-size:13px;color:var(--palette-text-secondary);line-height:1.55">
                  在按钮位打开一个未有人入池的本地翻前局面，查看当前手牌的合法动作。
                </p>
                {weeklyPracticeExpanded ? (
                  <p style="font-size:12px;color:var(--palette-text-secondary)">
                    对照不同手牌的动作频率，记录需要复习的组合。
                  </p>
                ) : null}
                <div style="display:flex;gap:8px;flex-wrap:wrap">
                  <button
                    type="button"
                    class="rw-btn rw-btn-md rw-btn-primary"
                    mix={on('click', () => {
                      activeTab = 'strategy'
                      window.history.replaceState(null, '', routeHref('study', 'study'))
                      void handle.update()
                    })}
                  >
                    Go to Study
                  </button>
                  <button
                    type="button"
                    class="rw-btn rw-btn-md rw-btn-outline"
                    mix={on('click', () => {
                      weeklyPracticeExpanded = !weeklyPracticeExpanded
                      void handle.update()
                    })}
                  >
                    {weeklyPracticeExpanded ? 'Read Less' : 'Read More'}
                  </button>
                </div>
              </div>
              <img
                src=""
                alt="Weekly Practice Preview"
                style="width:100%;max-height:240px;object-fit:cover;border-radius:10px"
              />
            </div>

            <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px">
              {[
                { label: 'Coaching Clip', status: 'Not Started', desc: 'Compare legal betting options in the local strategy view.', cta: 'Watch the Clip', href: routeHref('study', 'coaching') },
                { label: 'Solution in Study', status: 'Free', desc: 'Explore the full solution for this spot, free only this week.', cta: 'Go to Study', href: routeHref('study', 'study') },
                { label: 'Ranked Drill', status: '0 / 25 hands', desc: 'Play hands from SB and BB against a limp. New hands every day.', cta: 'Start the Run', href: routeHref('practice', 'trainer') },
                { label: 'Theory Content', status: 'Article', desc: 'Andrew Brokos digs into solver logic behind attacking limpers.', cta: 'Read Article', href: routeHref('dashboard') },
                { label: 'Discussion', status: 'Community', desc: 'Share your line and compare it with the community.', cta: 'Open Discord', href: routeHref('dashboard') },
                { label: 'Weekly Draw', status: '0 / 5', desc: 'Finish all 5 activities this week for a chance to win 1 Month Premium.', cta: 'Enter Giveaway', href: routeHref('user', 'subscription') },
              ].map((card) => (
                <div key={card.label} class="rw-surface" style="padding:16px;display:flex;flex-direction:column;justify-content:space-between;gap:10px">
                  <div>
                    <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:6px">
                      <span style="color:var(--palette-primary-main);font-weight:600">{card.status}</span>
                    </div>
                    <h2 style="font-size:16px;font-weight:600">{card.label}</h2>
                    <p style="font-size:12px;color:var(--palette-text-secondary);margin-top:6px;line-height:1.45">{card.desc}</p>
                  </div>
                  <a href={card.href} class="rw-btn rw-btn-md rw-btn-outline" style="width:100%">
                    {card.cta}
                  </a>
                </div>
              ))}
            </div>
          </section>
        )
      }

      // Main Study Strategy / Ranges / Breakdown / Reports / Custom AI Workspace
      const stats = matrixStats(chosenHand)
      return (
        <section id="study" data-view="study" class="rw-study-shell" aria-label="策略研究">
          {/* Top Spot Header Bar */}
          <div class="rw-spot-bar">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
              <div class="rw-surface-2" style="padding:4px 10px;display:flex;align-items:center;gap:8px;font-size:12px">
                <span class="rw-badge-new" style="border-color:var(--clr-cash);color:var(--clr-cash)">{gmfFormat}</span>
                <strong>6Max NL25 · {gmfStack}bb · 允许冷跟 2.5x</strong>
                <button
                  type="button"
                  class="rw-btn rw-btn-sm rw-btn-outline"
                  mix={on('click', () => gmfDialog?.showModal())}
                >
                  改变
                </button>
              </div>
              <div style="display:flex;align-items:center;gap:4px">
                <CardMini rank="T" suit="s" />
                <CardMini rank="7" suit="h" />
                <CardMini rank="3" suit="s" />
              </div>
              <span style="font-size:12px;color:var(--palette-text-secondary)">
                1/100 Free preflop spots today · <a href={routeHref('user', 'subscription')} style="color:var(--palette-primary-main)">Upgrade</a>
              </span>
            </div>

            <div style="display:flex;align-items:center;gap:8px">
              <div class="rw-toggle-group">
                <button
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={solutionMode === 'library'}
                  mix={on('click', () => {
                    solutionMode = 'library'
                    if (view === 'custom') selectTab('strategy')
                    else void handle.update()
                  })}
                >
                  Workbench 解法
                </button>
                <button
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={solutionMode === 'custom'}
                  mix={on('click', () => selectTab('custom'))}
                >
                  自定义解算结果
                </button>
              </div>
              <a href={routeHref('practice', 'trainer')} class="rw-btn rw-btn-md rw-btn-primary">
                练习这个场景
              </a>
            </div>
          </div>

          {/* Horizontal Street & Action Decision Rail */}
          <div class="rw-action-rail" role="toolbar" aria-label="行动线历史">
            <div class="rw-rail-street">
              <div style="font-size:11px;color:var(--palette-text-secondary);font-weight:600;writing-mode:horizontal-tb">
                翻前
              </div>
              {[
                { pos: 'UTG', pick: 'Fold 100%', cls: 'fold' },
                { pos: 'HJ', pick: 'Fold 100%', cls: 'fold' },
                { pos: 'CO', pick: 'Raise 2.5', cls: 'raise' },
                { pos: 'BTN', pick: 'Fold 100%', cls: 'fold' },
                { pos: 'SB', pick: 'Fold 100%', cls: 'fold' },
                { pos: 'BB', pick: 'Raise 7', cls: 'raise' },
                { pos: 'CO', pick: 'Call 4.5', cls: 'call' },
              ].map((step, i) => (
                <button
                  key={i}
                  type="button"
                  class="rw-rail-node"
                  data-active={activeStreet === 'preflop' && i === 5}
                  mix={on('click', () => {
                    activeStreet = 'preflop'
                    void handle.update()
                  })}
                >
                  <div style="display:flex;justify-content:space-between;font-size:11px">
                    <strong>{step.pos}</strong>
                    <span style="color:var(--palette-text-secondary)">30</span>
                  </div>
                  <div
                    class="rw-rail-action-pill"
                    data-picked="true"
                    style={{
                      background:
                        step.cls === 'raise'
                          ? 'var(--clr-R1)'
                          : step.cls === 'call'
                            ? 'var(--clr-C)'
                            : 'var(--clr-F)',
                    }}
                  >
                    <span>{step.pick}</span>
                  </div>
                </button>
              ))}
            </div>

            <div class="rw-rail-street" style="border-color:rgba(130,222,209,0.28)">
              <div style="display:flex;flex-direction:column;gap:4px">
                <span style="font-size:11px;color:var(--palette-primary-main);font-weight:600">翻牌 · 14.5bb</span>
                <div style="display:flex;gap:3px">
                  <CardMini rank="T" suit="s" />
                  <CardMini rank="7" suit="h" />
                  <CardMini rank="3" suit="s" />
                </div>
              </div>
              <div class="rw-rail-node" data-active={activeStreet === 'flop'}>
                <div style="display:flex;justify-content:space-between;font-size:11px">
                  <strong>BB OOP</strong>
                  <span style="color:var(--clr-player_oop)">23bb</span>
                </div>
                {(['Check', 'Bet 2.9', 'Bet 7.2', 'Allin 23'] as const).map((act) => (
                  <button
                    key={act}
                    type="button"
                    class="rw-rail-action-pill"
                    data-picked={pickedAction === act}
                    style={{
                      background: act === 'Check' ? 'var(--clr-X)' : act.includes('Allin') ? 'var(--clr-R4)' : 'var(--clr-R2)',
                    }}
                    mix={on('click', () => {
                      activeStreet = 'flop'
                      pickedAction = act
                      void handle.update()
                    })}
                  >
                    <span>{act}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Center Matrix + Right Inspector */}
          {view === 'custom' ? (
            <div style="display:grid;grid-template-columns:320px minmax(0,1fr);gap:14px;padding:14px;flex:1">
              <div class="rw-surface" style="padding:16px;display:flex;flex-direction:column;gap:12px">
                <div style="display:flex;align-items:center;justify-content:space-between">
                  <h2 style="font-size:16px;font-weight:700">自定义场景 · AI 解算</h2>
                  <span class="rw-badge-new">AI Solver</span>
                </div>
                {[
                  ['预设', 'Cash 6Max · 100bb · BTN vs BB'],
                  ['底池大小', '14.5 bb'],
                  ['有效筹码', '23.0 bb'],
                  ['设置范围', 'OOP BB 42% · IP CO 29%'],
                  ['自定义尺寸', 'Flop Bet 33%, 75% · Turn 75%'],
                  ['树形编辑器', '允许过牌-加注 3x / 全下'],
                ].map(([label, val]) => (
                  <div key={label} class="rw-surface-2" style="padding:10px 12px">
                    <div style="font-size:11px;color:var(--palette-text-secondary)">{label}</div>
                    <div style="font-size:13px;font-weight:600;margin-top:2px">{val}</div>
                  </div>
                ))}
                
                <button
                  type="button"
                  class="rw-btn rw-btn-lg rw-btn-primary"
                  mix={on('click', () => {
                    note = '自定义 AI 求解器暂未连接云端算力，可点击 /study 返回示例策略或前往 /tools。'
                    void handle.update()
                  })}
                >
                  解算翻牌场景
                </button>
              </div>
              <div class="rw-surface" style="padding:36px;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;gap:16px">
                <div style="width:52px;height:52px;color:var(--palette-primary-main)">
                  <WorkbenchIcon name="custom" />
                </div>
                <h2 style="font-size:22px;font-weight:700">Solve Any Scenario with River Workbench AI</h2>
                <p style="max-width:520px;font-size:13px;color:var(--palette-text-secondary);line-height:1.55">
                  配置自定义底池、双方范围与任意翻后下注树，一键求解任意公共牌节点锁与多尺度平衡策略。
                </p>
                {note ? (
                  <p role="status" style="font-size:13px;color:var(--palette-primary-main)">
                    {note}
                  </p>
                ) : null}
              </div>
            </div>
          ) : (
            <div class="rw-study-workspace">
              {/* Left Center Stage */}
              <div class="rw-surface" style="display:flex;flex-direction:column">
                <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;border-bottom:1px solid rgba(255,255,255,0.06);flex-wrap:wrap;gap:8px">
                  <div class="rw-toggle-group" role="tablist" aria-label="Study Views">
                    {(
                      [
                        ['strategy', '策略'],
                        ['ranges', '范围'],
                        ['breakdown', '明细'],
                        ['reports', '聚合报告'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        class="rw-toggle-btn"
                        aria-selected={view === id || ((view as string) === 'study' && id === 'strategy')}
                        data-active={view === id || ((view as string) === 'study' && id === 'strategy')}
                        mix={on('click', () => selectTab(id))}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div style="display:flex;gap:8px;align-items:center;font-size:12px;color:var(--palette-text-secondary)">
                    <span>选中手牌: <strong style="color:var(--palette-primary-main)">{chosenHand}</strong></span>
                  </div>
                </div>

                {view === 'breakdown' ? (
                  <div style="padding:16px;display:flex;flex-direction:column;gap:14px">
                    <h2 style="font-size:16px;font-weight:600">手牌类别与行动频率分布</h2>
                    <div class="rw-data-table-wrap">
                      <table class="rw-data-table">
                        <thead>
                          <tr>
                            <th>成牌 / 听牌类别</th>
                            <th>总组合数</th>
                            <th>过牌 (Check)</th>
                            <th>下注 20%</th>
                            <th>下注 50%+</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[
                            ['顶对 Top Pair', '42.4', '38.2%', '44.0%', '17.8%'],
                            ['超对 Overpair', '18.0', '21.5%', '41.0%', '37.5%'],
                            ['同花听牌 Flush Draw', '31.2', '48.0%', '32.0%', '20.0%'],
                            ['两头顺顺听 OESD', '19.5', '41.2%', '36.8%', '22.0%'],
                            ['高牌与空气 Air', '68.8', '79.4%', '16.1%', '4.5%'],
                          ].map((r) => (
                            <tr key={r[0]}>
                              <td style="font-weight:600">{r[0]}</td>
                              <td>{r[1]}</td>
                              <td style="color:var(--clr-X)">{r[2]}</td>
                              <td style="color:var(--clr-R1)">{r[3]}</td>
                              <td style="color:var(--clr-R3)">{r[4]}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : view === 'reports' ? (
                  <div style="padding:14px;display:flex;flex-direction:column;gap:12px">
                    <div style="display:flex;gap:6px;flex-wrap:wrap">
                      {['全部翻牌 (1755)', '高牌', '配对', '双张高牌', '单张同花', '两张同花', '彩虹面'].map((chip, i) => (
                        <button key={chip} type="button" class="rw-filter-pill" style={i === 0 ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}>
                          {chip}
                        </button>
                      ))}
                    </div>
                    <div class="rw-data-table-wrap">
                      <table class="rw-data-table">
                        <thead>
                          <tr>
                            <th>翻牌面</th>
                            <th>过牌</th>
                            <th>下注 20%</th>
                            <th>下注 50%+</th>
                            <th>Equity</th>
                            <th>EV</th>
                            <th>EQR</th>
                          </tr>
                        </thead>
                        <tbody>
                          {FLOP_REPORTS_ROWS.map((row, idx) => (
                            <tr key={idx}>
                              <td>
                                <span style="display:inline-flex;gap:3px">
                                  <CardMini rank={row.board[0]} suit={row.suits[0]} />
                                  <CardMini rank={row.board[1]} suit={row.suits[1]} />
                                  <CardMini rank={row.board[2]} suit={row.suits[2]} />
                                </span>
                              </td>
                              <td style="color:var(--clr-X)">{row.check}%</td>
                              <td style="color:var(--clr-R1)">{row.betSmall}%</td>
                              <td style="color:var(--clr-R3)">{row.betBig}%</td>
                              <td>{row.equity}</td>
                              <td style="color:var(--palette-primary-main)">{row.ev}</td>
                              <td>{row.eqr}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div class="rw-matrix-wrap">
                    <div class="rw-matrix-13x13" role="group" aria-label="169 手牌策略矩阵">
                      {grid.map((hand) => {
                        const s = matrixStats(hand)
                        const g1 = s.betBig
                        const g2 = g1 + s.betSmall
                        const bg =
                          view === 'ranges'
                            ? `linear-gradient(90deg, #00ac8d ${s.betSmall + s.betBig}%, #232328 ${s.betSmall + s.betBig}%)`
                            : `linear-gradient(90deg, var(--clr-R3) 0% ${g1}%, var(--clr-R1) ${g1}% ${g2}%, var(--clr-X) ${g2}% 100%)`
                        return (
                          <button
                            key={hand}
                            type="button"
                            class="rw-matrix-cell"
                            aria-pressed={chosenHand === hand}
                            style={{ background: bg }}
                            mix={on('click', () => {
                              chosenHand = hand
                              void handle.update()
                            })}
                          >
                            <span>{hand}</span>
                            <small>{view === 'ranges' ? `${s.betSmall + s.betBig}%` : s.ev}</small>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Right Panel: Actions + Table Felt + Hand Combos */}
              <aside style="display:flex;flex-direction:column;gap:10px;min-width:0">
                <div class="rw-surface" style="padding:12px;display:flex;flex-direction:column;gap:10px">
                  <div style="display:flex;justify-content:space-between;align-items:center">
                    <div class="rw-toggle-group">
                      <button
                        type="button"
                        class="rw-toggle-btn"
                        aria-pressed={rightTopTab === 'table'}
                        mix={on('click', () => {
                          rightTopTab = 'table'
                          void handle.update()
                        })}
                      >
                        牌桌
                      </button>
                      <button
                        type="button"
                        class="rw-toggle-btn"
                        aria-pressed={rightTopTab === 'overview'}
                        mix={on('click', () => {
                          rightTopTab = 'overview'
                          void handle.update()
                        })}
                      >
                        总览
                      </button>
                    </div>
                    <span style="font-size:12px;color:var(--palette-text-secondary)">BB vs CO</span>
                  </div>

                  {rightTopTab === 'table' ? (
                    <div class="rw-felt-box">
                      <div class="rw-felt-ring">
                        <div style="font-size:11px;color:var(--palette-text-secondary)">POT 14.5 BB</div>
                        <div style="display:flex;gap:4px">
                          <CardMini rank="T" suit="s" />
                          <CardMini rank="7" suit="h" />
                          <CardMini rank="3" suit="s" />
                        </div>
                      </div>
                      <div class="rw-felt-seat" data-hero="true" style="bottom:8px;left:50%;transform:translateX(-50%)">
                        BB (Hero) · 23bb
                      </div>
                      <div class="rw-felt-seat" style="top:8px;left:50%;transform:translateX(-50%)">CO (Villain) · 23bb</div>
                      <div class="rw-felt-seat" style="left:8px;top:42%">SB</div>
                      <div class="rw-felt-seat" style="right:8px;top:42%">BTN</div>
                    </div>
                  ) : (
                    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">
                      <div class="rw-surface-2" style="padding:10px;text-align:center">
                        <div style="font-size:11px;color:var(--palette-text-secondary)">过牌 Check</div>
                        <strong style="font-size:16px;color:var(--clr-X)">{stats.check}%</strong>
                      </div>
                      <div class="rw-surface-2" style="padding:10px;text-align:center">
                        <div style="font-size:11px;color:var(--palette-text-secondary)">下注 2.9</div>
                        <strong style="font-size:16px;color:var(--clr-R1)">{stats.betSmall}%</strong>
                      </div>
                      <div class="rw-surface-2" style="padding:10px;text-align:center">
                        <div style="font-size:11px;color:var(--palette-text-secondary)">大注 7.2</div>
                        <strong style="font-size:16px;color:var(--clr-R3)">{stats.betBig}%</strong>
                      </div>
                    </div>
                  )}
                </div>

                <div class="rw-surface" style="padding:12px;display:flex;flex-direction:column;gap:10px;flex:1">
                  <div class="rw-toggle-group">
                    {(
                      [
                        ['hands', '手牌'],
                        ['summary', '总结'],
                        ['filters', '筛选器'],
                        ['blockers', '阻断牌'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        class="rw-toggle-btn"
                        aria-pressed={rightBottomTab === id}
                        mix={on('click', () => {
                          rightBottomTab = id
                          void handle.update()
                        })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div style="display:flex;flex-direction:column;gap:6px;font-size:12px" class="tabular-nums">
                    {[
                      { combo: `${chosenHand.slice(0, 2)} (♠♥)`, check: stats.check, bet: stats.betSmall + stats.betBig, eq: '56.4%', ev: stats.ev },
                      { combo: `${chosenHand.slice(0, 2)} (♦♣)`, check: Math.max(5, stats.check - 8), bet: Math.min(95, stats.betSmall + stats.betBig + 8), eq: '54.2%', ev: stats.ev },
                      { combo: `${chosenHand.slice(0, 2)} (♠♦)`, check: Math.min(95, stats.check + 6), bet: Math.max(5, stats.betSmall + stats.betBig - 6), eq: '52.8%', ev: stats.ev },
                    ].map((row, idx) => (
                      <div key={idx} class="rw-surface-2" style="padding:8px 10px;display:grid;grid-template-columns:1.2fr 1fr 0.7fr 0.7fr;gap:8px;align-items:center">
                        <strong>{row.combo}</strong>
                        <div style="height:8px;border-radius:4px;overflow:hidden;display:flex">
                          <span style={{ width: `${row.bet}%`, background: 'var(--clr-R1)' }} />
                          <span style={{ width: `${row.check}%`, background: 'var(--clr-X)' }} />
                        </div>
                        <span>EQ {row.eq}</span>
                        <span style="color:var(--palette-primary-main);text-align:right">EV {row.ev}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </aside>
            </div>
          )}

          <dialog
            class="rw-dialog"
            aria-label="选择解算结果库"
            mix={[
              ref((el) => {
                gmfDialog = el
              }),
              on('click', (e) => {
                if (e.target === e.currentTarget) gmfDialog?.close()
              }),
            ]}
          >
            <div style="width:min(32rem,92vw);padding:16px;display:grid;gap:12px">
              <div style="display:flex;justify-content:space-between;align-items:center">
                <h2 style="font-size:18px;font-weight:700">选择本地牌局格式</h2>
                <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => gmfDialog?.close())}>
                  <WorkbenchIcon name="close" />
                </button>
              </div>
              <div class="rw-toggle-group">
                {(['Cash', 'MTT', 'Spin & Go', 'Hu SnG'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    class="rw-toggle-btn"
                    aria-pressed={gmfFormat === fmt}
                    mix={on('click', () => {
                      gmfFormat = fmt
                      void handle.update()
                    })}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
              <div>
                <div style="font-size:12px;color:var(--palette-text-secondary);margin-bottom:8px">有效筹码 (bb)</div>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(5rem,1fr));gap:6px">
                  {[200, 150, 100, 75, 50, 40, 30, 25, 20, 15, 12, 10, 8, 6, 4, 2].map((bb) => (
                    <button
                      key={bb}
                      type="button"
                      class="rw-toggle-btn"
                      aria-pressed={gmfStack === bb}
                      mix={on('click', () => {
                        gmfStack = bb
                        void handle.update()
                      })}
                    >
                      {bb}bb
                    </button>
                  ))}
                </div>
              </div>
              <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:6px">
                
                <button type="button" class="rw-btn rw-btn-md rw-btn-primary" mix={on('click', () => gmfDialog?.close())}>
                  应用格式
                </button>
              </div>
            </div>
          </dialog>
        </section>
      )
    }
  },
)
