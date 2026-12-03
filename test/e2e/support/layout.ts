import { sleep, type CdpSession, type RectBox } from './chromium.ts'

interface NavGeometry {
  vw: number
  vh: number
  play: RectBox
  study: RectBox
  practice: RectBox
  analyze: RectBox
  navCenterX: number
  headerBottom: number
  megaVisible: boolean
  megaPane: string | null
  megaHostRect: RectBox | null
  megaPanelRect: RectBox | null
  ploExpanded: boolean
  plo4Rect: RectBox | null
  plo5Rect: RectBox | null
  popoversHidden: boolean
}

export async function readNavGeometry(cdp: CdpSession): Promise<NavGeometry> {
  return await cdp.eval<NavGeometry>(`(() => {
    const box = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const play = box('[data-tst="play_menu_link_main"]');
    const study = box('[data-tst="study-menu-opener"]');
    const practice = box('[data-tst="practice-menu-opener"]');
    const analyze = box('[data-tst="analyze-menu-opener"]');
    const host = document.querySelector('.rw-megamenu-host');
    const panel = document.querySelector('.rw-megamenu-panel');
    const hostStyle = host ? getComputedStyle(host) : null;
    const megaVisible = Boolean(host && !host.hidden && hostStyle && hostStyle.display !== 'none' && host.getBoundingClientRect().width > 0);
    const ploGroup = document.querySelector('.rw-variant-plo-group');
    const popoversHidden = Array.from(document.querySelectorAll('.rw-popover-menu')).every((el) => {
      const st = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return el.hidden && st.display === 'none' && r.width === 0 && r.height === 0;
    });
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      play,
      study,
      practice,
      analyze,
      headerBottom: box('.rw-topbar')?.bottom ?? -1,
      navCenterX: play && analyze ? (play.left + analyze.right) / 2 : -1,
      megaVisible,
      megaPane: panel ? panel.getAttribute('data-pane') : null,
      megaHostRect: megaVisible ? box('.rw-megamenu-host') : null,
      megaPanelRect: megaVisible && panel ? box('.rw-megamenu-panel') : null,
      ploExpanded: ploGroup?.getAttribute('data-collapsed') === 'false',
      plo4Rect: box('[data-tst="variant-switcher-plo4"]'),
      plo5Rect: box('[data-tst="variant-switcher-plo5"]'),
      popoversHidden,
    };
  })()`)
}

export async function assertNoOverflow(cdp: CdpSession, label: string) {
  const metrics = await cdp.eval<{ scrollWidth: number; clientWidth: number }>(
    `({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth })`,
  )
  if (metrics.scrollWidth > metrics.clientWidth + 2) {
    throw new Error(
      `Horizontal overflow on ${label}: scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth}`,
    )
  }
}

export async function sweepVisibleButtons(
  cdp: CdpSession,
  opts: {
    skipTsts?: string[]
    skipTexts?: string[]
    maxButtons?: number
  } = {},
): Promise<number> {
  const skipTsts = new Set([
    'btn-logout',
    'account-logout-btn',
    'account-delete-btn',
    ...(opts.skipTsts ?? []),
  ])
  const skipTexts = new Set(['注销登录', '退出登录', '删除', ...(opts.skipTexts ?? [])])
  const maxButtons = opts.maxButtons ?? 30

  const clickedKeys = new Set<string>()
  let count = 0
  let matrixSampleCount = 0
  let railSampleCount = 0

  for (let pass = 0; pass < maxButtons; pass++) {
    const nextBtn = await cdp.eval<{
      key: string
      isMatrix: boolean
      isRail: boolean
      x: number
      y: number
    } | null>(`(() => {
      const openDialog = document.querySelector('dialog[open]');
      const root = openDialog || document.querySelector('main.rw-main') || document.body;
      const skipTsts = new Set(${JSON.stringify([...skipTsts])});
      const skipTexts = new Set(${JSON.stringify([...skipTexts])});
      const clicked = new Set(${JSON.stringify([...clickedKeys])});
      const matrixSampled = ${matrixSampleCount};
      const railSampled = ${railSampleCount};
      const buttons = Array.from(root.querySelectorAll('button:not([disabled])'));
      for (let i = 0; i < buttons.length; i++) {
        const b = buttons[i];
        if (b.closest('header.rw-topbar') && !openDialog) continue;
        if (b.closest('[hidden]')) continue;
        const isMatrix = b.classList.contains('rw-matrix-cell') || (b.getAttribute('data-tst') || '').startsWith('filter-hole-card-');
        if (isMatrix && matrixSampled >= 2) continue;
        const isRail = b.getAttribute('data-rail-btn') === 'true';
        if (isRail && railSampled >= 1) continue;
        const tst = b.getAttribute('data-tst') || '';
        const txt = (b.textContent || '').trim().replace(/\\s+/g, ' ');
        const aria = b.getAttribute('aria-label') || '';
        if (skipTsts.has(tst)) continue;
        if (skipTexts.has(txt)) continue;
        if (b.type === 'submit' && !openDialog) continue;
        if (openDialog && (aria === '关闭' || txt === '关闭' || txt === '✕' || txt === '取消')) continue;
        const st = getComputedStyle(b);
        if (st.display === 'none' || st.visibility === 'hidden' || st.pointerEvents === 'none') continue;
        const r = b.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        const key = tst || aria || txt || ('btn-' + i);
        if (clicked.has(key)) continue;
        b.scrollIntoView({ block: 'center', inline: 'nearest' });
        const r2 = b.getBoundingClientRect();
        if (r2.width < 4 || r2.height < 4) continue;
        return { key, isMatrix, isRail, x: r2.left + r2.width / 2, y: r2.top + r2.height / 2 };
      }
      if (openDialog) {
        return { key: '__CLOSE_OPEN_DIALOG__', isMatrix: false, isRail: false, x: -1, y: -1 };
      }
      return null;
    })()`)

    if (!nextBtn) break

    if (nextBtn.key === '__CLOSE_OPEN_DIALOG__') {
      await cdp.eval(`(() => {
        const d = document.querySelector('dialog[open]');
        if (d) d.close();
      })()`)
      await sleep(15)
      continue
    }

    clickedKeys.add(nextBtn.key)
    if (nextBtn.isMatrix) matrixSampleCount++
    if (nextBtn.isRail) railSampleCount++
    await cdp.clickPoint(nextBtn.x, nextBtn.y)
    await sleep(15)
    count++
  }

  await cdp.eval(`(() => {
    for (const d of document.querySelectorAll('dialog[open]')) d.close();
  })()`)
  await cdp.waitForIdle(300)
  return count
}
