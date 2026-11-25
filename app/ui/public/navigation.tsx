/** Remix 3 client entries for the shared navigation and Play dashboard. */
import { clientEntry, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { routes } from '../../routes.ts'
import { navigationLinkIndex } from './navigation-keys.ts'
import { WorkbenchSettings } from './settings.tsx'

const menus = {
  study: {
    name: 'Study',
    zh: '研究',
    default: 'study',
    rows: [
      ['study', 'Study', '策略网格、决策线路和自定义求解', 'grid'],
      ['reports', 'Reports', '按牌面和动作比较本地策略', 'chart'],
      ['plans', 'Plans', '组织自己的学习计划', 'calendar'],
      ['coaching', 'Coaching', '按主题复习，跟踪学习进度', 'book'],
      ['spot', 'Weekly Practice', '研究本周精选的独立局面', 'spark'],
    ],
  },
  practice: {
    name: 'Practice',
    zh: '练习',
    default: 'play',
    rows: [
      ['trainer', 'Trainer', '在训练桌上模拟决策', 'cards'],
      ['range', 'Range Builder', '构建自己的范围并比较动作频率', 'grid'],
      ['sessions', 'Sessions', '回顾最近的训练会话', 'history'],
      ['stats', 'Stats', '查看决策表现与误差分布', 'chart'],
      ['drills', 'Drills', '保存和重用训练设置', 'target'],
      ['hands', 'Hands', '查看与筛选已练手牌', 'clipboard'],
    ],
  },
  analyze: {
    name: 'Analyze',
    zh: '分析',
    default: 'hands',
    rows: [
      ['hands', 'Hands', '打开牌谱，逐街查看决策', 'cards'],
      ['stats', 'Stats', '筛选并统计导入的手牌', 'chart'],
      ['uploads', 'Uploads', '管理本机导入记录', 'upload'],
      ['results', 'Results', '回顾真实盈亏与模型差异', 'history'],
      ['reports', 'GTO Reports', '比较模型覆盖与动作偏差', 'clipboard'],
    ],
  },
} as const

const icons = {
  grid: 'M5 3.5h14a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5ZM9 3.5v17m6-17v17M3.5 9h17m-17 6h17',
  chart: 'M4 19.5h16M6 16v-4m4 4V7m4 9v-6m4 6V4',
  calendar: 'M5 5h14a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5v-12A1.5 1.5 0 0 1 5 5Zm2.5-2v4m9-4v4M4 9.5h16m-13 4.5h3m3 0h3m-9 3h3',
  book: 'M3.5 5.5c3.2-.8 6.1-.7 8.5 1.3v13c-2.4-2-5.3-2.2-8.5-1.4V5.5Zm17 0c-3.2-.8-6.1-.7-8.5 1.3v13c2.4-2 5.3-2.2 8.5-1.4V5.5Z',
  spark: 'M12 2.5 13.9 9l6.6 3-6.6 2.6-1.9 6.9-2.4-6.9L3 12l6.6-3L12 2.5Z',
  cards: 'm5 7.5 8-3a1.2 1.2 0 0 1 1.5.7l1.1 2.6M5.3 7.9a1.4 1.4 0 0 0-.8 1.7l3.2 9m-.6-9.2 9.8-1.6a1.4 1.4 0 0 1 1.6 1.1l1.4 8.6a1.4 1.4 0 0 1-1.2 1.6l-9.8 1.6a1.4 1.4 0 0 1-1.6-1.2l-1.4-8.5a1.4 1.4 0 0 1 1.2-1.6Zm6.4 2.2 2.4 2.3-1.6 3-2.4-2.4 1.6-2.9Z',
  history: 'M4 11a8.1 8.1 0 1 1 2 6.2M4 7v4.5h4.5m3.5-4v5l3 2',
  target: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Zm0 4a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Zm0 3.9a.6.6 0 1 0 0 1.2.6.6 0 0 0 0-1.2Z',
  clipboard: 'M8 5H6A1.5 1.5 0 0 0 4.5 6.5v13A1.5 1.5 0 0 0 6 21h12a1.5 1.5 0 0 0 1.5-1.5v-13A1.5 1.5 0 0 0 18 5h-2m-8-1a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V4Zm0 7h8m-8 4h8',
  upload: 'M12 15V3m-4 4 4-4 4 4M4 14v5.5c0 .6.4 1 1 1h14c.6 0 1-.4 1-1V14',
  gear: 'M10 4h4l.6 2.4 2.2 1.3L19 7l2 3.4-1.8 1.6v2L21 15.6 19 19l-2.2-.7-2.2 1.3-.6 2.4h-4l-.6-2.4-2.2-1.3L5 19l-2-3.4L4.8 14v-2L3 10.4 5 7l2.2.7 2.2-1.3L10 4Zm2 5.7a3.3 3.3 0 1 0 0 6.6 3.3 3.3 0 0 0 0-6.6Z',
  user: 'M12 4.3a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2Zm-6 15c.2-3.6 2.6-5.2 6-5.2s5.8 1.6 6 5.2',
  arrow: 'M5 12h13m-5-5 5 5-5 5',
  down: 'm7 10 5 5 5-5',
} as const

const playRows = [
  ['practice', 'trainer', 'Trainer', '在训练桌上练习任意街道的决策。', 'cards', 'lilac'],
  ['practice', 'range', 'Range Builder', '构建一组手牌的动作频率。', 'grid', 'lime'],
  ['practice', 'drills', 'Drills', '保存和重用专练场景。', 'target', 'blue'],
  ['study', 'study', 'Study', '浏览自算策略、权益与决策线路。', 'book', 'violet'],
  ['analyze', 'hands', 'Analyze', '导入本机牌谱，按决策筛选复盘。', 'clipboard', 'teal'],
  ['practice', 'sessions', 'Sessions', '查看已保存的训练会话与手牌。', 'history', 'amber'],
] as const

type Group = keyof typeof menus
export type WorkbenchPage = 'home' | 'study' | 'practice' | 'analyze' | 'tools'
type RouteDetail = { page: WorkbenchPage; sub?: string }
type Mode = 'holdem' | 'plo'
const groups = Object.keys(menus) as Group[]

function Icon(handle: Handle<{ name: keyof typeof icons }>) {
  return () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.55"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={icons[handle.props.name]} />
    </svg>
  )
}

export function routeHref(page: WorkbenchPage, sub?: string): string {
  switch (page) {
    case 'home':
      return routes.play.href()
    case 'tools':
      return routes.tools.index.href()
    case 'study':
      return sub ? routes.study.section.href({ section: sub }) : routes.study.index.href()
    case 'practice':
      return sub ? routes.practice.section.href({ section: sub }) : routes.practice.index.href()
    case 'analyze':
      return sub ? routes.analyze.section.href({ section: sub }) : routes.analyze.index.href()
  }
}

// A cancelable same-page bridge preserves live solver/session state across workspaces.
// If the bridge is unavailable (including without JS), the native anchor navigates normally.
function openRoute(ev: MouseEvent, page: WorkbenchPage, sub?: string) {
  if (ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return false
  const bridged = !window.dispatchEvent(
    new CustomEvent<RouteDetail>('workbench:navigate', { cancelable: true, detail: { page, sub } }),
  )
  if (bridged) ev.preventDefault()
  return bridged
}

export const WorkbenchNavigation = clientEntry(
  import.meta.url,
  function WorkbenchNavigation(handle: Handle<{ page?: WorkbenchPage; subpage?: string }>) {
    let active: WorkbenchPage | undefined
    let menu: Group | null = null
    let closeTimer: ReturnType<typeof setTimeout> | undefined
    let header: HTMLElement | undefined
    let nav: HTMLElement | undefined
    let panel: HTMLElement | undefined
    const triggers = new Map<Group, HTMLAnchorElement>()
    let returnTo: HTMLElement | undefined

    function restoreFocus(group: Group) {
      const origin = returnTo
      ;(origin?.getClientRects().length ? origin : triggers.get(group))?.focus({
        preventScroll: true,
      })
    }

    const menuId = 'rwn-menu' // one shared app header per document
    const stopPending = () => {
      clearTimeout(closeTimer)
      closeTimer = undefined
    }
    const close = () => {
      stopPending()
      if (menu === null) return
      menu = null
      returnTo = undefined
      void handle.update()
    }

    function delayClose() {
      stopPending()
      closeTimer = setTimeout(() => {
        if (!panel?.matches(':focus-within') && !nav?.matches(':hover')) close()
      }, 155)
    }

    function panelLinks() {
      return Array.from(panel?.querySelectorAll<HTMLAnchorElement>('a[href]') ?? [])
    }

    async function open(group: Group, focus?: 'first' | 'last', origin?: HTMLElement) {
      stopPending()
      if (menu !== group || origin) returnTo = origin ?? triggers.get(group)
      if (menu !== group) {
        menu = group
        const signal = await handle.update()
        if (signal.aborted) return
      }
      if (menu !== group || !focus) return
      const links = panelLinks()
      links.at(focus === 'last' ? -1 : 0)?.focus()
    }

    function stepPanel(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      const links = panelLinks()
      const current = links.findIndex((link) => link === event.target)
      if (current < 0) return
      const index = navigationLinkIndex(event.key, current, links.length)
      if (index === null) return
      event.preventDefault()
      links[index]?.focus()
    }

    function go(ev: MouseEvent, page: WorkbenchPage, sub?: string) {
      if (openRoute(ev, page, sub)) {
        active = page
        close()
        void handle.update()
      }
    }

    function mode(next: Mode) {
      close()
      window.dispatchEvent(new CustomEvent<{ mode: Mode }>('workbench:mode', { detail: { mode: next } }))
    }

    handle.queueTask(() => {
      if (handle.signal.aborted) return
      const routeChanged = (event: Event) => {
        active = (event as CustomEvent<RouteDetail>).detail.page
        if (menu !== null) close()
        else void handle.update()
      }
      window.addEventListener('workbench:route', routeChanged, { signal: handle.signal })
      handle.signal.addEventListener('abort', stopPending, { once: true })
    })

    return () => {
      const page = active ?? handle.props.page ?? 'study'
      return (
        <header
          class="rwn top sticky top-0 isolate"
          mix={[
            ref((el) => {
              header = el
            }),
            on('focusout', () => {
              setTimeout(() => {
                if (!header?.contains(document.activeElement)) close()
              }, 0)
            }),
            on('keydown', (e) => {
              if (e.key !== 'Escape' || !menu) return
              restoreFocus(menu)
              close()
              e.preventDefault()
            }),
          ]}
        >
          <div class="rwn-inner">
            <a
              class="rwn-brand no-underline"
              href={routeHref('home')}
              aria-label="River Workbench 首页"
              mix={on('click', (e) => go(e, 'home'))}
            >
              <span class="rwn-emblem">♠</span>
              <span class="rwn-word">RIVER WORKBENCH</span>
            </a>
            <div class="rwn-center">
              <div class="rwn-variants flex items-center" aria-label="牌局类型">
                <button
                  class="rwn-variant"
                  data-game="holdem"
                  type="button"
                  aria-pressed="true"
                  mix={on('click', () => mode('holdem'))}
                >
                  Hold’em
                </button>
                <button
                  class="rwn-variant"
                  data-game="plo"
                  type="button"
                  aria-pressed="false"
                  mix={on('click', () => mode('plo'))}
                >
                  PLO
                </button>
              </div>
              <nav
                class="rwn-links"
                aria-label="主导航"
                mix={[
                  ref((el) => {
                    nav = el
                  }),
                  on('pointerleave', delayClose),
                ]}
              >
                <a
                  class="rwn-trigger no-underline text-center"
                  href={routeHref('home')}
                  aria-current={page === 'home' ? 'page' : undefined}
                  mix={[on('click', (e) => go(e, 'home')), on('pointerenter', close)]}
                >
                  Play
                </a>
                {groups.map((group) => (
                  <div class="rwn-group" key={group}>
                    <a
                      class="rwn-trigger no-underline text-center"
                      href={routeHref(group, menus[group].default)}
                      title={menus[group].zh}
                      aria-current={page === group ? 'page' : undefined}
                      aria-expanded={menu === group}
                      aria-controls={menuId}
                      mix={[
                        ref((el) => {
                          triggers.set(group, el)
                        }),
                        on('click', (e) => go(e, group, menus[group].default)),
                        on('pointerenter', (e) => {
                          if (e.pointerType === 'mouse' && !panel?.matches(':focus-within')) {
                            void open(group)
                          }
                        }),
                        on('keydown', (e) => {
                          if (
                            (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') ||
                            e.altKey ||
                            e.ctrlKey ||
                            e.metaKey ||
                            e.shiftKey
                          ) {
                            return
                          }
                          e.preventDefault()
                          void open(group, e.key === 'ArrowDown' ? 'first' : 'last', e.currentTarget)
                        }),
                      ]}
                    >
                      {menus[group].name}
                    </a>
                    <button
                      class="rwn-disclosure"
                      type="button"
                      aria-label={menus[group].name + ' menu'}
                      aria-expanded={menu === group}
                      aria-controls={menuId}
                      mix={on('click', (e) => {
                        if (menu === group && returnTo === e.currentTarget) {
                          restoreFocus(group)
                          close()
                        } else void open(group, 'first', e.currentTarget)
                      })}
                    >
                      <Icon name="down" />
                    </button>
                  </div>
                ))}
              </nav>
            </div>
            <div class="rwn-right">
              <a
                href={routeHref('tools')}
                class="rwn-utility no-underline"
                title="本地工具 / Local tools"
                aria-label="本地工具"
                mix={on('click', (e) => go(e, 'tools'))}
              >
                <Icon name="gear" />
              </a>
              <WorkbenchSettings />
            </div>
          </div>
          <div
            class="rwn-overlay"
            hidden={menu === null}
            mix={on('pointerdown', (e) => {
              if (e.target !== e.currentTarget || !menu) return
              if (panel?.contains(document.activeElement)) {
                e.preventDefault()
                restoreFocus(menu)
              }
              close()
            })}
          >
            <div
              id={menuId}
              class="rwn-panel"
              mix={[
                ref((el) => {
                  panel = el
                }),
                on('pointerenter', stopPending),
                on('pointerleave', delayClose),
                on('keydown', (e) => stepPanel(e)),
              ]}
            >
              {menu && (
                <div>
                  <div class="rwn-pop-grid grid items-stretch">
                    {menus[menu].rows.map(([sub, title, description, glyph]) => (
                      <a
                        key={sub}
                        class="rwn-tile no-underline"
                        href={routeHref(menu!, sub)}
                        mix={on('click', (e) => {
                          if (menu) go(e, menu, sub)
                        })}
                      >
                        <div class="rwn-icon">
                          <Icon name={glyph} />
                        </div>
                        <div class="rwn-tile-label">
                          <strong>{title}</strong>
                          <span>{description}</span>
                        </div>
                      </a>
                    ))}
                  </div>
                  <div class="rwn-guide flex justify-end">
                    <a
                      class="rwn-guide-button no-underline"
                      href={routeHref(menu, 'guide')}
                      mix={on('click', (e) => {
                        if (menu) go(e, menu, 'guide')
                      })}
                    >
                      <Icon name="book" />
                      <span>{menus[menu].name + ' guide'}</span>
                      <Icon name="arrow" />
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>
      )
    }
  },
)

function readRows<T>(key: string): T[] {
  try {
    const x: unknown = JSON.parse(window.localStorage.getItem(key) ?? 'null')
    return Array.isArray(x) ? x : []
  } catch {
    return []
  }
}

function CardArt() {
  return () => (
    <div class="rwn-art" aria-hidden="true">
      <div class="rwn-felt">
        {['24', '18', '100', '32', '76', '40'].map((amount, i) => (
          <div class={'rwn-seat rwn-seat-' + i} key={i}>
            <span>●</span>
            <small>{amount + ' BB'}</small>
          </div>
        ))}
        <div class="rwn-deal">
          {['A♠', 'K♦', '7♣'].map((rank, i) => (
            <b key={rank} class={i === 1 ? 'red' : undefined}>
              {rank}
            </b>
          ))}
        </div>
        <span class="rwn-chip">♣</span>
      </div>
    </div>
  )
}

export const WorkbenchHome = clientEntry(
  import.meta.url,
  function WorkbenchHome(handle: Handle) {
    let counts = [0, 0, 0]

    function refresh() {
      const sessions = readRows<{ run?: string }>('rw-v02-drill-history')
      const presets = readRows<unknown>('rw-v02-drill-presets')
      counts = [
        sessions.length,
        new Set(sessions.map((x) => x?.run).filter(Boolean)).size,
        presets.length,
      ]
      void handle.update()
    }

    handle.queueTask(() => {
      if (handle.signal.aborted) return
      refresh()
      window.addEventListener(
        'workbench:route',
        (e: Event) => {
          if ((e as CustomEvent<RouteDetail>).detail.page === 'home') refresh()
        },
        { signal: handle.signal },
      )
      window.addEventListener('storage', refresh, { signal: handle.signal })
    })

    return () => (
      <>
        <div class="rwn-hero">
          <div class="rwn-copy">
            <h1>Practice Poker</h1>
            <p>在本地扑克工作台研究策略、训练决策并复盘手牌。</p>
            <a
              class="rwn-start no-underline"
              href={routeHref('practice', 'trainer')}
              mix={on('click', (e) => {
                openRoute(e, 'practice', 'trainer')
              })}
            >
              <span>Start practicing</span>
              <Icon name="arrow" />
            </a>
          </div>
          <CardArt />
        </div>
        <div class="rwn-shortcuts grid">
          {playRows.map(([p, s, title, desc, glyph, color]) => (
            <a
              key={title}
              class={'no-underline rwn-shortcut rwn-color-' + color}
              href={routeHref(p, s)}
              mix={on('click', (e) => {
                openRoute(e, p, s)
              })}
            >
              <div class="rwn-icon">
                <Icon name={glyph} />
              </div>
              <div class="rwn-tile-label">
                <strong>{title}</strong>
                <span>{desc}</span>
              </div>
              <Icon name="arrow" />
            </a>
          ))}
        </div>
        <div class="rwn-stats">
          <h2>Your training stats</h2>
          <div class="rwn-stat-grid grid">
            {['训练手牌', '训练会话', '保存的练习'].map((label, i) => (
              <div class="rwn-stat" key={label}>
                <span>{label}</span>
                <strong>{counts[i]}</strong>
              </div>
            ))}
          </div>
          <p class="rwn-caption">
            翻前至转牌的常规浏览为启发式；自定义转河及河牌策略由本机计算。未使用外部策略数据。
          </p>
        </div>
      </>
    )
  },
)
