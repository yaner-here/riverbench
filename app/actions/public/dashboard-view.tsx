/**
 * Remix 3 client entry for the River Workbench Dashboard (/) view.
 *
 * * - Persist Dashboard custom shortcut visibility & drag-and-drop ordering to user preferences storage.
 */
import { clientEntry, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { WorkbenchIcon, GradeBadgeIcon, type IconName } from '../../ui/public/icons.tsx'
import { routeHref, type WorkbenchPage } from '../../ui/public/navigation.tsx'

interface ShortcutTile {
  id: string
  title: string
  subTitle: string
  icon: IconName
  page: WorkbenchPage
  sub?: string
  badge?: string
  enabled: boolean
}

const DEFAULT_SHORTCUTS: ShortcutTile[] = [
  { id: 'StudySolutions', title: '学习', subTitle: '研究任意牌面的对抗', icon: 'study', page: 'study', sub: 'study', enabled: true },
  { id: 'PracticeTrainer', title: '练习模式', subTitle: '对抗GTO对手进行游戏', icon: 'trainer', page: 'practice', sub: 'trainer', enabled: true },
  { id: 'AnalyzeFiles', title: '上传', subTitle: '分析你的游戏', icon: 'uploads', page: 'analyze', sub: 'uploads', enabled: true },
  { id: 'StudyCustomSolutions', title: '自定义解算结果', subTitle: '使用AI解算任何场景', icon: 'custom', page: 'study', sub: 'custom', enabled: true },
  { id: 'PracticeRangeBuilder', title: '范围构建', subTitle: '练习Range construction', icon: 'range', page: 'practice', sub: 'range', enabled: true },
  { id: 'AnalyzeHands', title: '手牌', subTitle: '学习分析完的手牌', icon: 'hands', page: 'analyze', sub: 'hands', enabled: true },
  { id: 'StudyReports', title: '自定义报告', subTitle: '使用AI技术学习所有翻牌', icon: 'reports', page: 'study', sub: 'reports', enabled: true },
  { id: 'PracticeDrills', title: '练习预设', subTitle: '管理练习预设', icon: 'drills', page: 'practice', sub: 'drills', enabled: true },
  { id: 'HelpCenter', title: '帮助中心', subTitle: 'River Workbench的提示和技巧', icon: 'help', page: 'study', sub: 'guide', enabled: true },
  { id: 'Coaching', title: '教练课', subTitle: '线下职业选手教学', icon: 'coaching', page: 'study', sub: 'coaching', enabled: true },
  { id: 'Deals', title: 'Deals', subTitle: 'View Rakeback & Calculator tools', icon: 'deals', page: 'tools', badge: '新的', enabled: true },
]

interface FeedArticle {
  title: string
  excerpt: string
  kind: '视频' | '公告' | '文章'
  date: string
  img: string
  page: number
}

const FEED_ARTICLES: FeedArticle[] = []

export const DashboardView = clientEntry(
  import.meta.url,
  function DashboardView(handle: Handle) {
    let feedFilter: '所有' | '视频' | '公告' | '文章' = '所有'
    let feedPage = 1
    let shortcuts = DEFAULT_SHORTCUTS.map((s) => ({ ...s }))
    let editDialog: HTMLDialogElement | undefined
    let note = ''

    const filteredFeed = () => {
      const items = feedFilter === '所有' ? FEED_ARTICLES : FEED_ARTICLES.filter((a) => a.kind === feedFilter)
      const perPage = 6
      const totalPages = Math.max(1, Math.ceil(items.length / perPage))
      const page = Math.min(feedPage, totalPages)
      return { slice: items.slice((page - 1) * perPage, page * perPage), totalPages, page }
    }

    return () => {
      const { slice, totalPages, page } = filteredFeed()
      return (
        <section id="dashboard" data-view="dashboard" class="rw-dashboard" aria-label="仪表盘">

          {/* Quick Guide */}
          <div style="display:grid;grid-template-columns:1fr 1.6fr;gap:12px" class="rw-banner-row">

          </div>

          {/* Main 2-Column Dashboard Body */}
          <div class="rw-dash-grid">
            {/* Left/Center Main Content */}
            <div class="rw-dash-main">
              {/* Shortcuts Section */}
              <div class="rw-surface" style="padding:16px;display:flex;flex-direction:column;gap:12px">
                <div style="display:flex;align-items:center;justify-content:space-between">
                  <h1 style="font-size:18px;font-weight:600">Dashboard</h1>
                  <button
                    type="button"
                    class="rw-icon-btn"
                    aria-label="编辑仪表盘链接"
                    title="自定义仪表盘"
                    mix={on('click', () => editDialog?.showModal())}
                  >
                    <WorkbenchIcon name="edit" />
                  </button>
                </div>
                <div class="rw-shortcuts-grid">
                  {shortcuts
                    .filter((s) => s.enabled)
                    .map((tile) => (
                      <a key={tile.id} class="rw-shortcut-card" href={routeHref(tile.page, tile.sub)}>
                        <div class="rw-shortcut-icon">
                          <WorkbenchIcon name={tile.icon} />
                        </div>
                        <div style="min-width:0;flex:1">
                          <div style="display:flex;align-items:center;gap:6px">
                            <span style="font-weight:600;font-size:14px">{tile.title}</span>
                            {tile.badge ? <span class="rw-badge-new">{tile.badge}</span> : null}
                          </div>
                          <div style="font-size:12px;color:var(--palette-text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
                            {tile.subTitle}
                          </div>
                        </div>
                      </a>
                    ))}
                </div>
              </div>

              {/* Practice & Analyze Overview Telemetry Cards */}
              <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px">
                <a href={routeHref('practice', 'stats')} class="rw-surface rw-stat-card">
                  <div style="display:flex;justify-content:space-between;align-items:center">
                    <span style="font-weight:600;font-size:15px">练习模式数据</span>
                    <span style="font-size:12px;color:var(--palette-text-secondary)">查看全部 →</span>
                  </div>
                  <div class="rw-kpi-row tabular-nums" style="grid-template-columns:repeat(4,minmax(0,1fr))">
                    <div class="rw-kpi-box">
                      <div class="rw-kpi-label">手牌</div>
                      <div class="rw-kpi-value">159</div>
                    </div>
                    <div class="rw-kpi-box">
                      <div class="rw-kpi-label">行动</div>
                      <div class="rw-kpi-value">364</div>
                    </div>
                    <div class="rw-kpi-box">
                      <div class="rw-kpi-label">错误</div>
                      <div class="rw-kpi-value">86</div>
                    </div>
                    <div class="rw-kpi-box">
                      <div class="rw-kpi-label">Workbench分数</div>
                      <div class="rw-kpi-value" style="color:var(--palette-primary-main)">46%</div>
                    </div>
                  </div>
                  <div class="rw-grade-bar" aria-label="动作评分分布">
                    <span style="width:60%;background:var(--app-clr-best_move)" />
                    <span style="width:14%;background:var(--app-clr-correct_move)" />
                    <span style="width:3%;background:var(--app-clr-inaccuracy)" />
                    <span style="width:10%;background:var(--app-clr-mistake)" />
                    <span style="width:13%;background:var(--app-clr-blunder)" />
                  </div>
                  <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--palette-text-secondary)" class="tabular-nums">
                    <span style="display:inline-flex;align-items:center;gap:4px">
                      <GradeBadgeIcon grade="best" /> 最佳 220
                    </span>
                    <span>正确 50</span>
                    <span>存疑 8</span>
                    <span>错误 38</span>
                    <span style="color:var(--app-clr-blunder)">巨大错误 48</span>
                  </div>
                </a>

                <a href={routeHref('analyze', 'stats')} class="rw-surface rw-stat-card">
                  <div style="display:flex;justify-content:space-between;align-items:center">
                    <span style="font-weight:600;font-size:15px">分析数据</span>
                    <span style="font-size:12px;color:var(--palette-text-secondary)">查看全部 →</span>
                  </div>
                  <div class="rw-kpi-row tabular-nums" style="grid-template-columns:repeat(3,minmax(0,1fr))">
                    <div class="rw-kpi-box">
                      <div class="rw-kpi-label">手牌</div>
                      <div class="rw-kpi-value">297</div>
                    </div>
                    <div class="rw-kpi-box">
                      <div class="rw-kpi-label">GTO 评分</div>
                      <div class="rw-kpi-value" style="color:var(--palette-primary-main)">22.8%</div>
                    </div>
                    <div class="rw-kpi-box">
                      <div class="rw-kpi-label">EV 损失</div>
                      <div class="rw-kpi-value" style="color:var(--app-clr-mistake)">13.19 bb</div>
                    </div>
                  </div>
                  <div class="rw-grade-bar" aria-label="牌谱评分分布">
                    <span style="width:23%;background:var(--app-clr-best_move)" />
                    <span style="width:28%;background:var(--app-clr-correct_move)" />
                    <span style="width:15%;background:var(--app-clr-inaccuracy)" />
                    <span style="width:19%;background:var(--app-clr-mistake)" />
                    <span style="width:15%;background:var(--app-clr-blunder)" />
                  </div>
                  <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--palette-text-secondary)">
                    <span>总盲注数 -2.5 bb</span>
                    <span>频率差异 69.0%</span>
                  </div>
                </a>
              </div>

              {/* News & Video Strategy Feed */}
              <div class="rw-surface" style="padding:16px;display:flex;flex-direction:column;gap:14px">
                <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px">
                  <div style="display:flex;gap:4px">
                    {(['所有', '视频', '公告', '文章'] as const).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        class="rw-toggle-btn"
                        aria-pressed={feedFilter === tab}
                        mix={on('click', () => {
                          feedFilter = tab
                          feedPage = 1
                          void handle.update()
                        })}
                      >
                        {tab}
                      </button>
                    ))}
                  </div>
                  <div style="display:flex;align-items:center;gap:4px;font-size:12px">
                    {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                      <button
                        key={p}
                        type="button"
                        class="rw-toggle-btn"
                        style="height:26px;min-width:26px;padding:0 8px"
                        aria-pressed={page === p}
                        mix={on('click', () => {
                          feedPage = p
                          void handle.update()
                        })}
                      >
                        {p}
                      </button>
                    ))}
                    <span style="color:var(--palette-text-secondary);padding:0 4px">… 45</span>
                  </div>
                </div>

                <div style="display:flex;flex-direction:column;gap:10px">
                  {slice.map((item) => (
                    <a key={item.title} href={routeHref('study', 'coaching')} class="rw-feed-card">
                      <img src={item.img} alt={item.title} class="rw-feed-thumb" />
                      <div style="display:flex;flex-direction:column;justify-content:space-between;gap:6px;min-width:0">
                        <div>
                          <div style="font-weight:600;font-size:14px;line-height:1.35">{item.title}</div>
                          <p style="font-size:12px;color:var(--palette-text-secondary);margin-top:4px;line-height:1.45">
                            {item.excerpt}
                          </p>
                        </div>
                        <div style="display:flex;align-items:center;gap:10px;font-size:11px;color:var(--palette-text-secondary)">
                          <span style="padding:2px 8px;border-radius:4px;background:var(--palette-paper-elevation5);color:var(--palette-text-primary)">
                            {item.kind}
                          </span>
                          <span>{item.date}</span>
                        </div>
                      </div>
                    </a>
                  ))}
                </div>
              </div>
            </div>

            {/* Right Sidebar Cards */}
            <aside class="rw-dash-aside" aria-label="推荐活动与学习资源">

              <div class="rw-surface" style="padding:16px;display:flex;flex-direction:column;gap:8px">
                <div style="font-size:11px;color:var(--clr-blue);font-weight:600">词汇表 · Glossary</div>
                <div style="font-weight:600;font-size:14px">OVERBET</div>
                <p style="font-size:12px;color:var(--palette-text-secondary)">
                  Any bet made postflop that is larger than the size of the pot.
                </p>
              </div>

              <div class="rw-surface" style="padding:16px;display:flex;flex-direction:column;gap:12px">
                <div style="font-weight:600;font-size:14px">Resources</div>
                <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;font-size:12px">
                  <a href={routeHref('tools')} class="rw-surface-2" style="padding:8px 10px">Poker Math / Tools</a>
                  <a href={routeHref('study', 'coaching')} class="rw-surface-2" style="padding:8px 10px">加入 Discord</a>
                  <a href={routeHref('study', 'plans')} class="rw-surface-2" style="padding:8px 10px">帮助中心 / Plans</a>
                </div>
                <div style="font-size:11px;color:var(--palette-text-secondary)">Follow us · YouTube · X · Instagram · Twitch · Bilibili</div>
              </div>
            </aside>
          </div>

          <dialog
            class="rw-dialog"
            aria-label="自定义仪表盘"
            mix={[
              ref((el) => {
                editDialog = el
              }),
              on('click', (e) => {
                if (e.target === e.currentTarget) editDialog?.close()
              }),
            ]}
          >
            <div style="width:min(28rem,92vw);padding:16px;display:grid;gap:12px">
              <div style="display:flex;align-items:center;justify-content:space-between">
                <div>
                  <h2 style="font-size:18px;font-weight:600">自定义仪表盘</h2>
                  <p style="font-size:12px;color:var(--palette-text-secondary);margin-top:2px">
                    选择首页显示的快捷方式，点击确认后生效（持久化与拖拽排序待接入）。
                  </p>
                </div>
                <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => editDialog?.close())}>
                  <WorkbenchIcon name="close" />
                </button>
              </div>
              <div style="display:flex;flex-direction:column;gap:4px;max-height:44vh;overflow-y:auto">
                {shortcuts.map((tile) => (
                  <label
                    key={tile.id}
                    class="rw-surface-2"
                    style="padding:6px 8px;display:flex;flex-direction:row-reverse;align-items:center;justify-content:flex-end;gap:8px;cursor:pointer"
                  >
                    <span style="font-size:13px;font-weight:500">{tile.title}</span>
                    <input
                      type="checkbox"
                      checked={tile.enabled}
                      mix={on('change', (e) => {
                        tile.enabled = e.currentTarget.checked
                        note = '已更新首页显示快捷方式预览。'
                        void handle.update()
                      })}
                    />
                  </label>
                ))}
              </div>
              {note ? (
                <p role="status" style="font-size:12px;color:var(--palette-primary-main)">
                  {note}
                </p>
              ) : null}
              <div style="display:flex;justify-content:space-between;align-items:center">
                <button
                  type="button"
                  class="rw-btn rw-btn-md rw-btn-outline"
                  mix={on('click', () => {
                    shortcuts = DEFAULT_SHORTCUTS.map((s) => ({ ...s }))
                    note = '已恢复到默认快捷方式。'
                    void handle.update()
                  })}
                >
                  恢复到默认
                </button>
                <button type="button" class="rw-btn rw-btn-md rw-btn-primary" mix={on('click', () => editDialog?.close())}>
                  确认
                </button>
              </div>
            </div>
          </dialog>
        </section>
      )
    }
  },
)
