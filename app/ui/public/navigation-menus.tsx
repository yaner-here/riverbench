import type { MegaGroup, MegaMenuGroup, PokerVariant, WorkbenchPage } from './navigation.tsx'
import { on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { type TranslationKey } from './i18n.ts'
import { WorkbenchIcon, RiverWordmarkSvg, RiverToolsLogoSvg } from './icons.tsx'

type NavigationLogoMenuProps = {
  routeHref: (page: WorkbenchPage, sub?: string) => string
  popover: 'account' | 'logo' | 'help' | null
  togglePopover: (next: 'logo' | 'help' | 'account') => void
  onMenuTriggerKeyDown: (event: KeyboardEvent, which: 'logo' | 'help' | 'account') => void
  stepMenu: (event: KeyboardEvent, which: 'logo' | 'help' | 'account') => void
  tr: (key: TranslationKey) => string
  setLogoBtnElRef: (el: HTMLButtonElement) => void
  setLogoMenuElRef: (el: HTMLDivElement) => void
  onPopoverClick: () => void
}

export function NavigationLogoMenu(handle: Handle<NavigationLogoMenuProps>) {
  return () => {
    const {
      routeHref,
      popover,
      togglePopover,
      onMenuTriggerKeyDown,
      stepMenu,
      tr,
      setLogoBtnElRef,
      setLogoMenuElRef,
      onPopoverClick,
    } = handle.props

    return (
      <div class="rw-nav-left">
        <div class="rw-logo-group">
          <a
            class="rw-logo-link"
            href={routeHref('dashboard')}
            aria-label="RiverBench 首页"
          >
            <RiverWordmarkSvg />
          </a>
          <button
            type="button"
            class="rw-logo-chevron"
            aria-label="RiverBench menu"
            aria-haspopup="menu"
            aria-expanded={popover === 'logo'}
            mix={[
              ref(setLogoBtnElRef),
              on('click', () => togglePopover('logo')),
              on('keydown', (e) => onMenuTriggerKeyDown(e, 'logo')),
            ]}
          >
            <WorkbenchIcon name="chevronDown" class="h-4 w-4" />
          </button>
          <div
            class={
              'rw-popover-menu min-w-[220px] ' +
              (popover === 'logo' ? 'flex flex-col gap-0.5' : '')
            }
            data-align="start"
            role="menu"
            hidden={popover !== 'logo'}
            mix={[
              ref(setLogoMenuElRef),
              on('keydown', (e) => stepMenu(e, 'logo')),
            ]}
          >
            <a
              role="menuitem"
              class="rw-menu-item flex-col items-start gap-1 py-2"
              href={routeHref('tools')}
              mix={on('click', onPopoverClick)}
            >
              <RiverToolsLogoSvg />
              <span class="inline-flex items-center gap-1.5 text-[12px] text-text-secondary">
                <WorkbenchIcon name="deals" class="h-3.5 w-3.5 text-primary-main" />
                <span>{tr('nav.toolsLink')}</span>
              </span>
            </a>
          </div>
        </div>
      </div>
    )
  }
}

type NavigationVariantMenuProps = {
  variant: PokerVariant
  selectVariant: (next: PokerVariant) => void
  ploExpanded: boolean
  tr: (key: TranslationKey) => string
  onPloExpandedPointerleave: () => void
  onPloExpandedPointerenter: () => void
  onPloExpandedClick: () => void
}

export function NavigationVariantMenu(handle: Handle<NavigationVariantMenuProps>) {
  return () => {
    const {
      variant,
      selectVariant,
      ploExpanded,
      tr,
      onPloExpandedPointerleave,
      onPloExpandedPointerenter,
      onPloExpandedClick,
    } = handle.props

    return (
      <div class="rw-variant-host">
        <div
          class="rw-variant-switcher inline-flex h-6 items-center gap-0.5 rounded-sm bg-white/[0.06] p-0.5"
          role="group"
          aria-label="Game variant"
          mix={on('pointerleave', onPloExpandedPointerleave)}
        >
          <button
            type="button"
            class="rw-variant-btn inline-flex h-5 items-center justify-center rounded-xs px-2 text-[12px] font-semibold whitespace-nowrap transition"
            data-tst="variant-switcher-nlholdem"
            aria-pressed={variant === 'nlholdem'}
            mix={on('click', () => selectVariant('nlholdem'))}
          >
            Hold'em
          </button>
          <div class="rw-variant-plo-group inline-flex items-center gap-0.5 overflow-hidden" data-collapsed={ploExpanded ? 'false' : 'true'}>
            <button
              type="button"
              class="rw-variant-btn inline-flex h-5 items-center justify-center rounded-xs px-2 text-[12px] font-semibold whitespace-nowrap transition"
              data-tst="variant-switcher-plo4"
              aria-pressed={variant === 'plo4'}
              mix={on('click', () => selectVariant('plo4'))}
            >
              PLO4
            </button>
            <button
              type="button"
              class="rw-variant-btn inline-flex h-5 items-center justify-center gap-1 rounded-xs px-2 text-[12px] font-semibold whitespace-nowrap transition"
              data-tst="variant-switcher-plo5"
              aria-pressed={variant === 'plo5'}
              mix={on('click', () => selectVariant('plo5'))}
            >
              <span>PLO5</span>
              <span class="rw-badge-new">{tr('nav.newBadge')}</span>
            </button>
          </div>
          <button
            type="button"
            class="rw-variant-btn inline-flex h-5 items-center justify-center rounded-xs px-2 text-[12px] font-semibold whitespace-nowrap transition"
            data-tst="variant-switcher-plo"
            aria-expanded={ploExpanded}
            aria-pressed={!ploExpanded && variant !== 'nlholdem'}
            mix={[
              on('pointerenter', onPloExpandedPointerenter),
              on('click', onPloExpandedClick),
            ]}
          >
            PLO
          </button>
        </div>
      </div>
    )
  }
}

type NavigationLinksProps = {
  delayCloseMega: () => void
  routeHref: (page: WorkbenchPage, sub?: string) => string
  page: WorkbenchPage
  closeMega: () => void
  tr: (key: TranslationKey) => string
  megaGroups: ('study' | 'practice' | 'analyze')[]
  megaMenus: Record<'study' | 'practice' | 'analyze', MegaMenuGroup>
  activeMega: 'study' | 'practice' | 'analyze' | null
  openMega: (group: MegaGroup) => void
  setNavElRef: (el: HTMLElement) => void
}

export function NavigationLinks(handle: Handle<NavigationLinksProps>) {
  return () => {
    const {
      delayCloseMega,
      routeHref,
      page,
      closeMega,
      tr,
      megaGroups,
      megaMenus,
      activeMega,
      openMega,
      setNavElRef,
    } = handle.props

    return (
      <nav
        class="rw-nav-links"
        aria-label="主导航"
        mix={[
          ref(setNavElRef),
          on('pointerleave', delayCloseMega),
        ]}
      >
        <a
          class="rw-nav-link opacity-65"
          data-tst="play_menu_link_main"
          href={routeHref('play')}
          title="正在开发中，敬请期待"
          aria-current={page === 'play' ? 'page' : undefined}
          mix={on('pointerenter', closeMega)}
        >
          {tr('nav.play')}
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
                {tr(cfg.labelKey)}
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
                <WorkbenchIcon name="chevronDown" class="h-3.5 w-3.5" />
              </button>
            </div>
          )
        })}
      </nav>
    )
  }
}

type NavigationMegaMenuProps = {
  activeMega: MegaGroup | null
  stopPending: () => void
  delayCloseMega: () => void
  stepPanel: (event: KeyboardEvent) => void
  megaMenus: Record<'study' | 'practice' | 'analyze', MegaMenuGroup>
  routeHref: (page: WorkbenchPage, sub?: string) => string
  tr: (key: TranslationKey) => string
  setPanelElRef: (el: HTMLDivElement) => void
}

export function NavigationMegaMenu(handle: Handle<NavigationMegaMenuProps>) {
  return () => {
    const {
      activeMega,
      stopPending,
      delayCloseMega,
      stepPanel,
      megaMenus,
      routeHref,
      tr,
      setPanelElRef,
    } = handle.props

    return (
      <div
        class="rw-megamenu-host"
        hidden={activeMega === null}
        mix={[
          ref(setPanelElRef),
          on('pointerenter', stopPending),
          on('pointerleave', delayCloseMega),
          on('keydown', (e) => stepPanel(e)),
        ]}
      >
        {activeMega && (
          <div
            class="rw-megamenu-panel"
            data-pane={activeMega}
          >
            <div class="rw-megamenu-grid">
              {megaMenus[activeMega].rows.map((item) => (
                <a
                  key={item.tst}
                  data-tst={item.tst}
                  class="rw-megamenu-tile flex h-[84px] items-center gap-3 overflow-hidden rounded-sm bg-paper-elevation4 px-2 transition hover:bg-paper-elevation5"
                  href={routeHref(item.page, item.sub)}
                >
                  <div class="rw-nav-card-stack relative h-12 w-14 shrink-0" aria-hidden="true">
                    <div class="rw-nav-card-back" data-nav-icon-card="back" />
                    <div class="rw-nav-card-front" data-nav-icon-card="front">
                      <WorkbenchIcon name={item.icon} />
                    </div>
                  </div>
                  <span class="rw-megamenu-meta flex min-w-0 flex-col gap-1">
                    <span class="rw-megamenu-title flex items-center gap-2 font-heading text-[16px] font-semibold text-text-primary">
                      <span>{tr(item.titleKey)}</span>
                      {item.isNew ? <span class="rw-badge-new">{tr('nav.newBadge')}</span> : null}
                    </span>
                    <span class="rw-megamenu-sub text-[13px] font-medium text-text-secondary">
                      {tr(item.subKey)}
                    </span>
                  </span>
                </a>
              ))}
            </div>
            <div class="rw-megamenu-footer flex items-center justify-end gap-1.5 px-3 pb-1 text-[13px] font-medium text-text-secondary">
              <span>{tr('mega.footerPrompt')}</span>
              <a href={megaMenus[activeMega].guideHref} class="inline-flex items-center gap-1 text-text-primary hover:underline">
                <span class="inline-flex h-4 w-4">
                  <WorkbenchIcon name="help" class="h-4 w-4" />
                </span>
                <span>{megaMenus[activeMega].guideTitle}</span>
              </a>
            </div>
          </div>
        )}
      </div>
    )
  }
}
