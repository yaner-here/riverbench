/** Remix 3 client entries for River Workbench global navbar, mega-menus, variant switcher, and drawers. */
import { clientEntry, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { routes } from '../../routes.ts'
import { WorkbenchIcon, RiverWordmarkSvg, RiverToolsLogoSvg, type IconName } from './icons.tsx'
import { navigationLinkIndex } from './navigation-keys.ts'

export type WorkbenchPage = 'dashboard' | 'play' | 'study' | 'practice' | 'analyze' | 'user' | 'tools' | 'login'

export interface MegaTile {
  page: WorkbenchPage
  sub?: string
  title: string
  subTitle: string
  icon: IconName
  isNew?: boolean
}

export interface MegaMenuGroup {
  label: string
  name: string
  defaultSub: string
  guideTitle: string
  guideHref: string
  rows: ReadonlyArray<MegaTile>
}

export const megaMenus: Record<'study' | 'practice' | 'analyze', MegaMenuGroup> = {
  study: {
    label: '学习',
    name: 'Study',
    defaultSub: 'study',
    guideTitle: 'Study guide',
    guideHref: '/study/guide',
    rows: [
      { page: 'study', sub: 'study', title: '学习', subTitle: 'Study any spot you want', icon: 'study' },
      { page: 'study', sub: 'reports', title: '聚合报告', subTitle: 'Study board frequencies', icon: 'reports' },
      { page: 'study', sub: 'plans', title: '订阅方案', subTitle: 'Structured GTO lessons', icon: 'plans' },
      { page: 'study', sub: 'coaching', title: '教练服务', subTitle: 'Live coaching with PROs', icon: 'coaching' },
      { page: 'study', sub: 'spot', title: 'Weekly Practice', subTitle: 'A famous hand every week', icon: 'spot', isNew: true },
    ],
  },
  practice: {
    label: '练习',
    name: 'Practice',
    defaultSub: 'play',
    guideTitle: 'Practice guide',
    guideHref: '/practice/guide',
    rows: [
      { page: 'practice', sub: 'trainer', title: '训练器', subTitle: 'Play vs. GTO opponent', icon: 'trainer' },
      { page: 'practice', sub: 'range', title: '范围构建', subTitle: 'Practice range construction', icon: 'range' },
      { page: 'practice', sub: 'sessions', title: 'Sessions', subTitle: 'Review practiced sessions', icon: 'sessions' },
      { page: 'practice', sub: 'stats', title: '统计数据', subTitle: 'Check your overall performance', icon: 'stats' },
      { page: 'practice', sub: 'drills', title: '练习预设', subTitle: 'Manage training drills', icon: 'drills' },
      { page: 'practice', sub: 'hands', title: '手牌', subTitle: 'Review practiced hands', icon: 'hands' },
    ],
  },
  analyze: {
    label: '分析',
    name: 'Analyze',
    defaultSub: 'hands',
    guideTitle: 'Analyze guide',
    guideHref: '/analyze/guide',
    rows: [
      { page: 'analyze', sub: 'hands', title: '手牌', subTitle: 'Study analyzed hands', icon: 'hands' },
      { page: 'analyze', sub: 'stats', title: '统计数据', subTitle: 'Check your overall performance', icon: 'stats' },
      { page: 'analyze', sub: 'uploads', title: '上传', subTitle: 'Analyze your game', icon: 'uploads' },
      { page: 'analyze', sub: 'results', title: '结果', subTitle: 'Analyze your hands with ease', icon: 'results', isNew: true },
      { page: 'analyze', sub: 'reports', title: 'GTO 报告', subTitle: 'Compare yourself to GTO', icon: 'gtoReports' },
    ],
  },
}

type MegaGroup = keyof typeof megaMenus
const megaGroups = Object.keys(megaMenus) as MegaGroup[]

export function routeHref(page: WorkbenchPage, sub?: string): string {
  switch (page) {
    case 'dashboard':
      return routes.home.href()
    case 'login':
      return '/login'
    case 'play':
      return routes.play.href()
    case 'tools':
      return routes.tools.index.href()
    case 'study':
      return sub ? routes.study.section.href({ section: sub }) : routes.study.index.href()
    case 'practice':
      return sub ? routes.practice.section.href({ section: sub }) : routes.practice.index.href()
    case 'analyze':
      return sub ? routes.analyze.section.href({ section: sub }) : routes.analyze.index.href()
    case 'user':
      return sub ? routes.user.section.href({ section: sub }) : routes.user.index.href()
  }
}

export const WorkbenchNavigation = clientEntry(
  import.meta.url,
  function WorkbenchNavigation(handle: Handle<{ page?: WorkbenchPage; subpage?: string }>) {
    let variant: 'nlholdem' | 'plo4' | 'plo5' = 'nlholdem'
    let ploExpanded = false
    let activeMega: MegaGroup | null = null
    let popover: 'logo' | 'help' | 'account' | null = null
    let focusMode = false
    let closeTimer: ReturnType<typeof setTimeout> | undefined
    let header: HTMLElement | undefined
    let navEl: HTMLElement | undefined
    let panelEl: HTMLElement | undefined
    let uploadDialog: HTMLDialogElement | undefined
    let upgradeDialog: HTMLDialogElement | undefined
    let toastNote = ''

    const stopPending = () => {
      clearTimeout(closeTimer)
      closeTimer = undefined
    }

    const closeMega = () => {
      stopPending()
      if (activeMega === null) return
      activeMega = null
      void handle.update()
    }

    const delayCloseMega = () => {
      stopPending()
      closeTimer = setTimeout(() => {
        if (!panelEl?.matches(':hover') && !navEl?.matches(':hover') && !panelEl?.matches(':focus-within')) {
          closeMega()
        }
      }, 150)
    }

    function openMega(group: MegaGroup) {
      stopPending()
      popover = null
      if (activeMega !== group) {
        activeMega = group
        void handle.update()
      }
    }

    function togglePopover(next: 'logo' | 'help' | 'account') {
      activeMega = null
      popover = popover === next ? null : next
      void handle.update()
    }

    function toggleFocusMode() {
      focusMode = !focusMode
      if (typeof document !== 'undefined') {
        document.body.dataset.focusMode = focusMode ? 'true' : 'false'
      }
      void handle.update()
    }

    function selectVariant(next: 'nlholdem' | 'plo4' | 'plo5') {
      variant = next
      ploExpanded = next !== 'nlholdem'
      window.dispatchEvent(new CustomEvent('workbench:variant', { detail: { variant: next } }))
      void handle.update()
    }

    handle.queueTask(() => {
      if (handle.signal.aborted) return
      const onPointerDown = (e: PointerEvent) => {
        if (e.target instanceof Node && !header?.contains(e.target)) {
          popover = null
          closeMega()
          void handle.update()
        }
      }
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          popover = null
          closeMega()
          void handle.update()
        } else if (
          (e.key === 'f' || e.key === 'F') &&
          !e.metaKey &&
          !e.ctrlKey &&
          !e.altKey &&
          !(e.target instanceof HTMLInputElement) &&
          !(e.target instanceof HTMLTextAreaElement) &&
          !(e.target instanceof HTMLSelectElement)
        ) {
          toggleFocusMode()
        }
      }
      const onOpenUpload = () => {
        popover = null
        closeMega()
        uploadDialog?.showModal()
      }
      const onOpenUpgrade = () => {
        popover = null
        closeMega()
        upgradeDialog?.showModal()
      }
      document.addEventListener('pointerdown', onPointerDown, { signal: handle.signal })
      document.addEventListener('keydown', onKeyDown, { signal: handle.signal })
      window.addEventListener('workbench:open-upload', onOpenUpload, { signal: handle.signal })
      window.addEventListener('workbench:open-upgrade', onOpenUpgrade, { signal: handle.signal })
      handle.signal.addEventListener('abort', stopPending, { once: true })
    })

    function stepPanel(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      const links = Array.from(panelEl?.querySelectorAll<HTMLAnchorElement>('a[href]') ?? [])
      const idx = links.findIndex((a) => a === event.target)
      if (idx < 0) return
      const next = navigationLinkIndex(event.key, idx, links.length)
      if (next === null) return
      event.preventDefault()
      links[next]?.focus()
    }

    return () => {
      const page = handle.props.page ?? 'dashboard'
      const sub = handle.props.subpage ?? ''

      return (
        <header
          class="rw-topbar"
          mix={ref((el) => {
            header = el
          })}
        >
          <div class="rw-topbar-inner">
            {/* Left: Logo & River Tools Selector */}
            <div class="rw-nav-left">
              <div class="rw-logo-group">
                <a class="rw-logo-link" href={routeHref('dashboard')} aria-label="River Workbench 首页">
                  <RiverWordmarkSvg />
                </a>
                <button
                  type="button"
                  class="rw-logo-chevron"
                  aria-label="River Workbench menu"
                  aria-haspopup="menu"
                  aria-expanded={popover === 'logo'}
                  mix={on('click', () => togglePopover('logo'))}
                >
                  <WorkbenchIcon name="chevronDown" />
                </button>
                <div class="rw-popover-menu" data-align="start" role="menu" hidden={popover !== 'logo'}>
                  <a
                    role="menuitem"
                    class="rw-menu-item"
                    href={routeHref('tools')}
                    mix={on('click', () => {
                      popover = null
                    })}
                  >
                    
                    <RiverToolsLogoSvg />
                  </a>
                  <a role="menuitem" class="rw-menu-item" href={routeHref('tools')}>
                    <WorkbenchIcon name="deals" />
                    <span>权益与 ICM 计算器（本地工具）</span>
                  </a>
                </div>
              </div>
            </div>

            {/* Center: Game Variant Switcher + 4 Primary Destinations */}
            <div class="rw-nav-center">
              <div class="rw-variant-host">
                <div
                  class="rw-variant-switcher"
                  role="group"
                  aria-label="Game variant"
                  mix={on('pointerleave', () => {
                    if (variant === 'nlholdem') {
                      ploExpanded = false
                      void handle.update()
                    }
                  })}
                >
                  <button
                    type="button"
                    class="rw-variant-btn"
                    data-tst="variant-switcher-nlholdem"
                    aria-pressed={variant === 'nlholdem'}
                    mix={on('click', () => selectVariant('nlholdem'))}
                  >
                    Hold'em
                  </button>
                  <div class="rw-variant-plo-group" data-collapsed={ploExpanded ? 'false' : 'true'}>
                    <button
                      type="button"
                      class="rw-variant-btn"
                      data-tst="variant-switcher-plo4"
                      aria-pressed={variant === 'plo4'}
                      mix={on('click', () => selectVariant('plo4'))}
                    >
                      PLO4
                    </button>
                    <button
                      type="button"
                      class="rw-variant-btn"
                      data-tst="variant-switcher-plo5"
                      aria-pressed={variant === 'plo5'}
                      mix={on('click', () => selectVariant('plo5'))}
                    >
                      <span>PLO5</span>
                      <span class="rw-badge-new">新的</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    class="rw-variant-btn"
                    data-tst="variant-switcher-plo"
                    aria-pressed={variant !== 'nlholdem'}
                    mix={[
                      on('pointerenter', () => {
                        ploExpanded = true
                        void handle.update()
                      }),
                      on('click', () => {
                        ploExpanded = true
                        if (variant === 'nlholdem') selectVariant('plo4')
                        else void handle.update()
                      }),
                    ]}
                  >
                    PLO
                  </button>
                </div>
              </div>

              <nav
                class="rw-nav-links"
                aria-label="主导航"
                mix={[
                  ref((el) => {
                    navEl = el
                  }),
                  on('pointerleave', delayCloseMega),
                ]}
              >
                <a
                  class="rw-nav-link"
                  data-tst="play_menu_link_main"
                  href={routeHref('play')}
                  aria-current={page === 'play' ? 'page' : undefined}
                  mix={on('pointerenter', closeMega)}
                >
                  游戏
                </a>

                {megaGroups.map((group) => {
                  const cfg = megaMenus[group]
                  return (
                    <div class="rw-nav-group" key={group}>
                      <a
                        class="rw-nav-link"
                        data-tst={`${group}-menu-opener`}
                        href={routeHref(group, cfg.defaultSub)}
                        aria-current={page === group ? 'page' : undefined}
                        aria-expanded={activeMega === group}
                        mix={[
                          on('pointerenter', () => openMega(group)),
                          on('keydown', (e) => {
                            if (e.key === 'ArrowDown') {
                              e.preventDefault()
                              openMega(group)
                            }
                          }),
                        ]}
                      >
                        {cfg.label}
                      </a>
                      <button
                        type="button"
                        class="rw-nav-disclosure"
                        aria-label={`${cfg.name} menu`}
                        aria-expanded={activeMega === group}
                        mix={on('click', () => {
                          if (activeMega === group) closeMega()
                          else openMega(group)
                        })}
                      >
                        <WorkbenchIcon name="chevronDown" />
                      </button>
                    </div>
                  )
                })}
              </nav>
            </div>

            {/* Right: Upgrade, Upload, Focus Mode, Help, Account */}
            <div class="rw-nav-right">
              <div class="rw-nav-cta-pair">
                <button
                  type="button"
                  class="rw-btn rw-btn-sm rw-btn-primary"
                  data-tst="btn_go_premium"
                  mix={on('click', () => upgradeDialog?.showModal())}
                >
                  升级
                </button>
                <button
                  type="button"
                  class="rw-btn rw-btn-sm rw-btn-secondary"
                  data-tst="upload-button"
                  mix={on('click', () => uploadDialog?.showModal())}
                >
                  <span style="width:15px;height:15px;display:inline-flex">
                    <WorkbenchIcon name="upload" />
                  </span>
                  <span>上传</span>
                </button>
              </div>

              <div class="rw-nav-icon-pair">
                <button
                  type="button"
                  class="rw-icon-btn"
                  data-tst="appbar-focus-mode"
                  aria-label="切换专注模式 (F)"
                  title="专注模式 (f)"
                  aria-pressed={focusMode}
                  mix={on('click', toggleFocusMode)}
                >
                  <WorkbenchIcon name={focusMode ? 'compress' : 'expand'} />
                </button>

                <div class="rw-menu-wrap">
                  <button
                    type="button"
                    class="rw-icon-btn"
                    data-tst="help-menu-opener"
                    aria-label="帮助菜单"
                    aria-haspopup="menu"
                    aria-expanded={popover === 'help'}
                    mix={on('click', () => togglePopover('help'))}
                  >
                    <WorkbenchIcon name="help" />
                  </button>
                  <div class="rw-popover-menu" role="menu" hidden={popover !== 'help'}>
                    <button
                      type="button"
                      class="rw-menu-item"
                      role="menuitem"
                      mix={on('click', () => {
                        popover = null
                        toastNote = '新手引导流程尚未接入。'
                        void handle.update()
                      })}
                    >
                      <WorkbenchIcon name="study" />
                      <span>Start tour</span>
                    </button>
                    <a role="menuitem" class="rw-menu-item" href={routeHref('study', 'guide')}>
                      <WorkbenchIcon name="help" />
                      <span>Help Center</span>
                    </a>
                    <a role="menuitem" class="rw-menu-item" href={routeHref('study', 'coaching')}>
                      <WorkbenchIcon name="discord" />
                      <span>Get help on Discord</span>
                    </a>
                    <button
                      type="button"
                      class="rw-menu-item"
                      role="menuitem"
                      mix={on('click', () => {
                        popover = null
                        toastNote = '在线客服组件尚未接入。'
                        void handle.update()
                      })}
                    >
                      <WorkbenchIcon name="chat" />
                      <span>在线客服</span>
                    </button>
                    <button
                      type="button"
                      class="rw-menu-item"
                      role="menuitem"
                      mix={on('click', () => {
                        popover = null
                        toastNote = 'Nolt 反馈看板尚未接入。'
                        void handle.update()
                      })}
                    >
                      <WorkbenchIcon name="suggest" />
                      <span>提出建议</span>
                    </button>
                  </div>
                </div>

                <div class="rw-menu-wrap">
                  <button
                    type="button"
                    class="rw-icon-btn"
                    data-tst="btn-account"
                    aria-label="账户菜单"
                    aria-haspopup="menu"
                    aria-expanded={popover === 'account'}
                    mix={on('click', () => togglePopover('account'))}
                  >
                    <WorkbenchIcon name="account" />
                  </button>
                  <div class="rw-popover-menu" role="menu" hidden={popover !== 'account'}>
                    <a
                      role="menuitem"
                      class="rw-menu-item"
                      data-active={page === 'user' && (sub === 'account' || sub === '')}
                      href={routeHref('user', 'account')}
                    >
                      <WorkbenchIcon name="account" />
                      <span>账户</span>
                    </a>
                    <a
                      role="menuitem"
                      class="rw-menu-item"
                      data-active={page === 'user' && sub === 'subscription'}
                      href={routeHref('user', 'subscription')}
                    >
                      <WorkbenchIcon name="subscription" />
                      <span>订阅</span>
                    </a>
                    <a
                      role="menuitem"
                      class="rw-menu-item"
                      data-active={page === 'user' && sub === 'game-settings'}
                      href={routeHref('user', 'game-settings')}
                    >
                      <WorkbenchIcon name="settings" />
                      <span>Analyzer Settings</span>
                    </a>
                    <a
                      role="menuitem"
                      class="rw-menu-item"
                      data-active={page === 'user' && sub === 'appearance'}
                      href={routeHref('user', 'appearance')}
                    >
                      <WorkbenchIcon name="appearance" />
                      <span>外观</span>
                    </a>
                    <a
                      role="menuitem"
                      class="rw-menu-item"
                      data-active={page === 'user' && sub === 'hotkeys'}
                      href={routeHref('user', 'hotkeys')}
                    >
                      <WorkbenchIcon name="hotkeys" />
                      <span>快捷键</span>
                    </a>
                    <a
                      role="menuitem"
                      class="rw-menu-item"
                      data-active={page === 'user' && sub === 'insider'}
                      href={routeHref('user', 'insider')}
                    >
                      <WorkbenchIcon name="insider" />
                      <span>Insider</span>
                    </a>
                    <a
                      role="menuitem"
                      class="rw-menu-item"
                      data-active={page === 'user' && sub === 'lang'}
                      href={routeHref('user', 'lang')}
                    >
                      <WorkbenchIcon name="lang" />
                      <span>语言</span>
                      <span style="margin-left:auto;width:14px;height:14px;display:inline-flex">
                        <WorkbenchIcon name="chevronRight" />
                      </span>
                    </a>
                    <button
                      type="button"
                      class="rw-menu-item"
                      role="menuitem"
                      data-tst="btn-logout"
                      disabled
                      title="登录态与注销流程尚未接入"
                    >
                      <WorkbenchIcon name="logout" />
                      <span>注销</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Floating Mega Menu Overlay */}
          <div
            class="rw-megamenu-host"
            hidden={activeMega === null}
            mix={[
              ref((el) => {
                panelEl = el
              }),
              on('pointerenter', stopPending),
              on('pointerleave', delayCloseMega),
              on('keydown', (e) => stepPanel(e)),
            ]}
          >
            {activeMega && (
              <div class="rw-megamenu-panel" data-pane={activeMega}>
                <div class="rw-megamenu-grid">
                  {megaMenus[activeMega].rows.map((item) => (
                    <a
                      key={item.title}
                      class="rw-megamenu-tile"
                      href={routeHref(item.page, item.sub)}
                    >
                      <div class="rw-nav-card-stack" aria-hidden="true">
                        <div class="rw-nav-card-back" data-nav-icon-card="back" />
                        <div class="rw-nav-card-front" data-nav-icon-card="front">
                          <WorkbenchIcon name={item.icon} />
                        </div>
                      </div>
                      <span class="rw-megamenu-meta">
                        <span class="rw-megamenu-title">
                          <span>{item.title}</span>
                          {item.isNew ? <span class="rw-badge-new">新的</span> : null}
                        </span>
                        <span class="rw-megamenu-sub">{item.subTitle}</span>
                      </span>
                    </a>
                  ))}
                </div>
                <div class="rw-megamenu-footer">
                  <span>Feeling lost? Try our</span>
                  <a href={megaMenus[activeMega].guideHref}>
                    <span style="width:16px;height:16px;display:inline-flex">
                      <WorkbenchIcon name="help" />
                    </span>
                    <span>{megaMenus[activeMega].guideTitle}</span>
                  </a>
                </div>
              </div>
            )}
          </div>

          <dialog
            class="rw-dialog"
            aria-label="上传手牌历史"
            mix={[
              ref((el) => {
                uploadDialog = el
              }),
              on('click', (e) => {
                if (e.target === e.currentTarget) uploadDialog?.close()
              }),
            ]}
          >
            <div style="width:min(40rem,92vw);display:grid;gap:12px;padding:16px">
              <div style="display:flex;align-items:center;justify-content:space-between">
                <h2 style="font-size:18px;font-weight:600">上传手牌历史</h2>
                <button
                  type="button"
                  class="rw-icon-btn"
                  aria-label="关闭"
                  mix={on('click', () => uploadDialog?.close())}
                >
                  <WorkbenchIcon name="close" />
                </button>
              </div>
              <a class="rw-toggle-btn" style="flex:1" href={routeHref('analyze', 'uploads')}>
                  全部上传记录
                </a>
              
              <div style="border-top:1px solid var(--palette-divider);padding-top:12px;display:grid;gap:8px">
                <div style="width:36px;height:36px;color:var(--palette-primary-main)">
                  <WorkbenchIcon name="upload" />
                </div>
                <div style="font-weight:600;font-size:15px">拖放或粘贴您的手牌历史</div>
                <div style="color:var(--palette-text-secondary);font-size:12px">
                  支持 PokerStars / GGPoker / WPT / RiverBench 手牌历史文件
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:4px">
                  
                  <a href={routeHref('analyze', 'uploads')} class="rw-btn rw-btn-md rw-btn-primary">
                    选择文件
                  </a>
                  <button
                    type="button"
                    class="rw-btn rw-btn-md rw-btn-outline"
                    mix={on('click', () => {
                      toastNote = '文件夹批量导入与自动同步尚待接入。'
                      void handle.update()
                    })}
                  >
                    选择文件夹
                  </button>
                </div>
              </div>
              <div class="rw-surface-2" style="padding:14px;display:flex;flex-direction:column;gap:8px">
                <div style="display:flex;align-items:center;justify-content:space-between">
                  <span style="font-weight:600;font-size:13px">尝试自动上传</span>
                  <span class="rw-badge-new">新的</span>
                </div>
                <p style="font-size:12px;color:var(--palette-text-secondary)">
                  桌面同步客户端设置与 Analyzer 预设匹配规则
                </p>
              </div>
              <div class="rw-surface-2" style="padding:14px;display:flex;flex-direction:column;gap:6px">
                <div style="display:flex;align-items:center;justify-content:space-between">
                  <span style="font-weight:600;font-size:13px">游戏设置</span>
                  <a href={routeHref('user', 'game-settings')} style="font-size:12px;color:var(--palette-primary-main)">
                    更改
                  </a>
                </div>
                <div style="font-size:12px;color:var(--palette-text-secondary)">Cash: General / NL50</div>
                <div style="font-size:12px;color:var(--palette-text-secondary)">Spins: General / 无limp</div>
                <div style="font-size:12px;color:var(--palette-text-secondary)">MTT: 自动</div>
              </div>
              {toastNote ? (
                <div role="status" style="font-size:12px;color:var(--palette-primary-main)">
                  {toastNote}
                </div>
              ) : null}
            </div>
          </dialog>

          {/* Non-billing Upgrade Plan Preview Modal (strictly informational / no payment actions) */}
          <dialog
            class="rw-dialog"
            aria-label="River Workbench 订阅方案预览"
            mix={[
              ref((el) => {
                upgradeDialog = el
              }),
              on('click', (e) => {
                if (e.target === e.currentTarget) upgradeDialog?.close()
              }),
            ]}
          >
            <div style="width:min(680px,92vw);padding:24px;display:flex;flex-direction:column;gap:16px">
              <div style="display:flex;align-items:center;justify-content:space-between">
                <div>
                  <h2 style="font-size:20px;font-weight:600">River Workbench 订阅版本对比</h2>
                  <p style="font-size:13px;color:var(--palette-text-secondary);margin-top:4px">
                    当前账号等级：Free（前端静态复刻预览，未接入真实计费系统）
                  </p>
                </div>
                <button
                  type="button"
                  class="rw-icon-btn"
                  aria-label="关闭"
                  mix={on('click', () => upgradeDialog?.close())}
                >
                  <WorkbenchIcon name="close" />
                </button>
              </div>
              <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px">
                {[
                  { tier: 'Free', desc: '100 翻前 Spot/天 · 1 翻后解法/天 · 10 练习手/天', badge: '当前方案' },
                  { tier: 'Starter', desc: '全部翻前 Spot · 每日更多翻后查看与练习次数', badge: '热门' },
                  { tier: 'Elite', desc: '无限解算图书馆 · 自定义 AI 解算 · Aggregate Reports', badge: '完整权限' },
                ].map((plan) => (
                  <div class="rw-surface-2" style="padding:16px;display:flex;flex-direction:column;gap:10px" key={plan.tier}>
                    <div style="display:flex;align-items:center;justify-content:space-between">
                      <strong style="font-size:16px">{plan.tier}</strong>
                      <span class="rw-badge-new">{plan.badge}</span>
                    </div>
                    <p style="font-size:12px;color:var(--palette-text-secondary);line-height:1.5">{plan.desc}</p>
                  </div>
                ))}
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;padding-top:4px">
                <a href={routeHref('user', 'subscription')} style="font-size:13px;color:var(--palette-primary-main)">
                  前往订阅详情页 →
                </a>
                <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', () => upgradeDialog?.close())}>
                  关闭
                </button>
              </div>
            </div>
          </dialog>
        </header>
      )
    }
  },
)
