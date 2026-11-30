import { attrs, on, ref } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../ui/public/dialog-utils.ts'
import { WorkbenchIcon } from '../../../ui/public/icons.tsx'
import {
  GMF_CASH_DROPS,
  GMF_CASH_STACKS,
  GMF_CASH_TYPES,
  GMF_FORMATS,
  GMF_MTT_STACKS,
  GMF_MTT_TYPES,
  GMF_OPEN_SIZES,
  GMF_PLAYERS,
  GMF_PREFLOP_STYLES,
  GMF_STAKES,
} from './study-gmf.ts'
import type { GtoGameMode } from '../../../data/public/gto-library-types.ts'
import { NL25_LIMP_PROFILE, NL25_SB_COMPLETE_PROFILE } from '../../../data/public/nl25-game-modes.ts'
import type { GmfFilters } from './study-types.ts'
import { STUDY_STREET_LABELS } from './study-solver-settings.ts'
import type { getStudyGameModeDestination } from './study-url.ts'

export type GameModeOption = 'historyReset' | 'preview' | 'newWindow' | 'pinned'

type StudyGameModeDialogProps = {
  onFiltersChange: (patch: Partial<GmfFilters>) => void
  gmfPinned: boolean
  initializedBrowser: boolean
  gmfOpen: boolean
  gmfResetHistory: boolean
  gmfShowPreview: boolean
  gmfOpenWindow: boolean
  gmfFilters: GmfFilters
  matchingModes: GtoGameMode[]
  gmfOnlyStarred: boolean
  gmfSearch: string
  gmfViewMode: 'grid' | 'table'
  gametype: string
  previewGameMode: (mode: GtoGameMode) => ReturnType<typeof getStudyGameModeDestination>
  selectGameMode: (mode: GtoGameMode) => void
  gmfSortBy: 'name' | 'stackBb' | 'nodeCount'
  gmfSortDir: 'asc' | 'desc'
  gmfStarredIds: Set<string>
  setGameModeDialogRef: (el: HTMLDialogElement) => void
  onCloseGameModeDialog: () => void
  onToggleOption: (option: GameModeOption) => void
  onToggleStarredOnly: () => void
  onResetFilters: () => void
  onSearchChange: (value: string) => void
  onViewModeChange: (mode: 'grid' | 'table') => void
  onSortByStack: () => void
  onToggleModeStar: (m: GtoGameMode, e: Dispatched<PointerEvent, HTMLButtonElement>) => void
}

export function StudyGameModeDialog(handle: Handle<StudyGameModeDialogProps>) {
  let previewModeId: string | undefined

  const showModePreview = (mode: GtoGameMode) => {
    if (!handle.props.gmfShowPreview || previewModeId === mode.id) return
    previewModeId = mode.id
    void handle.update()
  }

  return () => {
    const {
      onFiltersChange,
      gmfPinned,
      initializedBrowser,
      gmfOpen,
      gmfResetHistory,
      gmfShowPreview,
      gmfOpenWindow,
      gmfFilters,
      matchingModes,
      gmfOnlyStarred,
      gmfSearch,
      gmfViewMode,
      gametype,
      previewGameMode,
      selectGameMode,
      gmfSortBy,
      gmfSortDir,
      gmfStarredIds,
      setGameModeDialogRef,
      onCloseGameModeDialog,
      onToggleOption,
      onToggleStarredOnly,
      onResetFilters,
      onSearchChange,
      onViewModeChange,
      onSortByStack,
      onToggleModeStar,
    } = handle.props
    const previewMode = gmfShowPreview
      ? matchingModes.find(({ id }) => id === previewModeId) ??
        matchingModes.find(({ id }) => id === gametype) ?? matchingModes[0]
      : undefined
    const preview = previewMode ? previewGameMode(previewMode) : undefined
    const previewActions = preview && [
      preview.location.preflopActions, preview.location.flopActions, preview.location.turnActions, preview.location.riverActions,
    ].filter(Boolean).join(' / ')

    return (
      <dialog
        class="rw-dialog"
        data-tst="floating_gmf_selector"
        aria-label="选择解算结果库"
        mix={[
          attrs({ closedby: gmfPinned ? 'closerequest' : 'any' } as Record<string, string>),
          ref(setGameModeDialogRef),
          on('click', (e) => {
            if (!gmfPinned) handleDialogBackdropClick(e, () => closeTopLayerDialog(e.currentTarget))
          }),
          on('close', () => {
            previewModeId = undefined
            onCloseGameModeDialog()
          }),
        ]}
      >
        {!initializedBrowser || gmfOpen ? (
        <div class="w-[min(980px,96vw)] max-h-[88vh] overflow-y-auto p-5 flex flex-col gap-3.5">
          {/* Modal Header: Title + 4 Toggles */}
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div class="flex items-center gap-2">
              <strong class="text-[14px] font-bold text-text-primary">浏览本地解算库</strong>
            </div>

            <div class="flex flex-wrap items-center gap-2 text-[11px]">
              {(
                [
                  ['启用历史重置', gmfResetHistory, 'historyReset'],
                  ['显示预览', gmfShowPreview, 'preview'],
                  ['在单独的窗口打开', gmfOpenWindow, 'newWindow'],
                  ['固定', gmfPinned, 'pinned'],
                ] as const
              ).map(([lbl, active, option]) => (
                <button
                  key={lbl}
                  type="button"
                  class="rw-filter-pill"
                  aria-pressed={active}
                  style={active ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                  mix={on('click', () => onToggleOption(option))}
                >
                  {lbl}
                </button>
              ))}
              <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}>
                <WorkbenchIcon name="close" />
              </button>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div class="flex items-center gap-2">
              <span class="text-[12px] font-semibold text-primary-main tabular-nums">
                共匹配 {matchingModes.length} 个解算方案
              </span>
              <button
                type="button"
                class="rw-filter-pill"
                aria-pressed={gmfOnlyStarred}
                style={gmfOnlyStarred ? 'border-color:var(--clr-yellow);color:var(--clr-yellow)' : undefined}
                mix={on('click', onToggleStarredOnly)}
              >
                ★ 只显示已标星(收藏)
              </button>
              <button
                type="button"
                class="rw-filter-pill"
                mix={on('click', onResetFilters)}
              >
                重置筛选
              </button>
            </div>
            <div class="flex items-center gap-2">
              <input
                type="search"
                value={gmfSearch}
                placeholder="搜索解算库配置…"
                aria-label="搜索解算结果库"
                class="h-8 rounded-sm border border-white/10 bg-paper-elevation4 px-2.5 text-[12px] text-text-primary outline-none focus:border-primary-main"
                mix={on('input', (e) => onSearchChange(e.currentTarget.value))}
              />
              <div class="rw-toggle-group">
                <button
                  type="button"
                  class="rw-toggle-btn h-[26px] px-2 text-[11px]"
                  aria-pressed={gmfViewMode === 'table'}
                  mix={on('click', () => onViewModeChange('table'))}
                >
                  列表
                </button>
                <button
                  type="button"
                  class="rw-toggle-btn h-[26px] px-2 text-[11px]"
                  aria-pressed={gmfViewMode === 'grid'}
                  mix={on('click', () => onViewModeChange('grid'))}
                >
                  网格
                </button>
              </div>
            </div>
          </div>

          <details open class="rw-surface-2 p-3" data-tst="gmf-library-filters">
            <summary class="cursor-pointer font-semibold text-text-primary">筛选解算库</summary>
            <div class="flex flex-col gap-3 pt-3">
              <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12px]">
                {/* Format */}
                <div class="flex flex-col gap-1.5">
                  <span class="text-[11px] text-text-secondary">赛制 · Format</span>
                  <div class="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      class="rw-filter-pill"
                      style={gmfFilters.format === 'all' ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                      mix={on('click', () => onFiltersChange({ format: 'all' }))}
                    >
                      全部
                    </button>
                    {GMF_FORMATS.map((f) => (
                      <button
                        key={f.value}
                        type="button"
                        class="rw-filter-pill"
                        style={gmfFilters.format === f.value ? `border-color:${f.color};color:${f.color}` : undefined}
                        mix={on('click', () => onFiltersChange({ format: f.value, gameType: 'all', stackBb: 'all' }))}
                      >
                        <span class="h-2 w-2 rounded-full" style={{ background: f.color }} />
                        <span>{f.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Type */}
                <div class="flex flex-col gap-1.5">
                  <span class="text-[11px] text-text-secondary">类型 · Game Type</span>
                  <div class="flex flex-wrap gap-1">
                    {(gmfFilters.format === 'Mtt' ? GMF_MTT_TYPES : GMF_CASH_TYPES).map((t) => (
                      <button
                        key={t.value}
                        type="button"
                        class="rw-filter-pill"
                        style={gmfFilters.gameType === t.value ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                        mix={on('click', () => onFiltersChange({ gameType: t.value }))}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Players + Postflop */}
                <div class="flex flex-col gap-1.5">
                  <span class="text-[11px] text-text-secondary">玩家人数 · Players</span>
                  <div class="flex flex-wrap gap-1">
                    {GMF_PLAYERS.map((p) => (
                      <button
                        key={String(p.value)}
                        type="button"
                        class="rw-filter-pill"
                        style={gmfFilters.players === p.value ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                        mix={on('click', () => onFiltersChange({ players: p.value }))}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div class="flex flex-col gap-1.5">
                  <span class="text-[11px] text-text-secondary">翻后策略树 · Postflop Sizes</span>
                  <div class="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['all', '全部', false],
                        ['SingleSize', 'Single Size', true],
                        ['MultiSize', 'Multi Size', false],
                      ] as const
                    ).map(([val, lbl, isNew]) => (
                      <button
                        key={val}
                        type="button"
                        class="rw-filter-pill"
                        style={gmfFilters.postflop === val ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                        mix={on('click', () => onFiltersChange({ postflop: val }))}
                      >
                        <span>{lbl}</span>
                        {isNew ? <span class="rw-badge-new">新的</span> : null}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Effective Stacks */}
              <div class="flex flex-col gap-1.5">
                <span class="text-[11px] text-text-secondary">有效筹码 (bb)</span>
                <div class="flex flex-wrap gap-1">
                  <button
                    type="button"
                    class="rw-filter-pill"
                    style={gmfFilters.stackBb === 'all' ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                    mix={on('click', () => onFiltersChange({ stackBb: 'all' }))}
                  >
                    随机的
                  </button>
                  {(gmfFilters.format === 'Mtt' ? GMF_MTT_STACKS : GMF_CASH_STACKS).map((bb) => (
                    <button
                      key={bb}
                      type="button"
                      class="rw-filter-pill tabular-nums"
                      style={gmfFilters.stackBb === bb ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                      mix={on('click', () => onFiltersChange({ stackBb: bb }))}
                    >
                      {bb === 72 && gmfFilters.format === 'Mtt' ? '72+' : bb}
                    </button>
                  ))}
                </div>
              </div>

              {/* Preflop + Stakes + Open Size + Cash Drop */}
              <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12px]">
                <div class="flex flex-col gap-1.5">
                  <span class="text-[11px] text-text-secondary">翻前复杂度 · Preflop</span>
                  <div class="flex flex-wrap gap-1">
                    {GMF_PREFLOP_STYLES.map((s) => (
                      <button
                        key={s.value}
                        type="button"
                        class="rw-filter-pill"
                        style={gmfFilters.preflopStyle === s.value ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                        mix={on('click', () => onFiltersChange({ preflopStyle: s.value }))}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div class="flex flex-col gap-1.5">
                  <span class="text-[11px] text-text-secondary">游戏级别 · Stakes / Rake</span>
                  <div class="flex flex-wrap gap-1">
                    {GMF_STAKES.map((st) => (
                      <button
                        key={st}
                        type="button"
                        class="rw-filter-pill"
                        style={gmfFilters.stakes === st ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                        mix={on('click', () => onFiltersChange({ stakes: st }))}
                      >
                        {st === 'all' ? '随机的' : st}
                      </button>
                    ))}
                  </div>
                </div>

                <div class="flex flex-col gap-1.5">
                  <span class="text-[11px] text-text-secondary">开池尺度 · Open Size</span>
                  <div class="flex flex-wrap gap-1">
                    {GMF_OPEN_SIZES.map((op) => (
                      <button
                        key={op}
                        type="button"
                        class="rw-filter-pill"
                        style={gmfFilters.openSize === op ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                        mix={on('click', () => onFiltersChange({ openSize: op }))}
                      >
                        {op === 'all' ? '随机的' : op}
                      </button>
                    ))}
                  </div>
                </div>

                <div class="flex flex-col gap-1.5">
                  <span class="text-[11px] text-text-secondary">Cash Drop</span>
                  <div class="flex flex-wrap gap-1">
                    {GMF_CASH_DROPS.map((cd) => (
                      <button
                        key={cd.value}
                        type="button"
                        class="rw-filter-pill"
                        style={gmfFilters.cashDrop === cd.value ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                        mix={on('click', () => onFiltersChange({ cashDrop: cd.value }))}
                      >
                        {cd.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </details>

              {previewMode && preview ? (
                <div class="rw-surface-2 flex flex-col gap-1 p-3 text-[11px]" data-tst="gmf-mode-preview" aria-live="polite">
                  <div class="flex flex-wrap gap-x-2">
                    <strong class="text-text-primary">{previewMode.name}</strong>
                    <span class="text-text-secondary">{preview.location.depth}bb · {STUDY_STREET_LABELS[preview.progression.street]}
                      {preview.progression.actorPos ? ` · ${preview.progression.actorPos} 行动` : ''}
                      {preview.location.board ? ` · ${preview.location.board}` : ''}
                    </span>
                  </div>
                  <div class="break-all text-text-secondary">
                    {preview.history === 'retained' ? '将保留当前行动记录' : preview.history === 'incompatible'
                      ? '目标模式无法沿用当前行动记录，将重置' : '将重置行动记录'}
                    {previewActions ? ` · ${previewActions}` : ''}
                  </div>
                </div>
              ) : null}

              {gmfViewMode === 'grid' ? (
                <div class="grid grid-cols-1 md:grid-cols-3 gap-2 max-h-[260px] overflow-y-auto">
                  {matchingModes.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      data-mode-id={m.id}
                      class="rw-surface-2 p-3 text-left flex flex-col gap-1 hover:border-primary-main/50"
                      style={m.id === gametype ? 'border-color:var(--palette-primary-main)' : undefined}
                      mix={[
                        on('pointerenter', () => showModePreview(m)),
                        on('focus', () => showModePreview(m)),
                        on('click', () => selectGameMode(m)),
                      ]}
                    >
                      <div class="flex items-center justify-between text-[11px]">
                        <span class="rw-badge-new">{m.format}</span>
                        <span class="text-primary-main font-semibold tabular-nums">{m.stackBb}bb</span>
                      </div>
                      <strong class="text-[12px] text-text-primary">{m.name}</strong>
                      <span class="text-[11px] text-text-secondary">
                        {m.players}Max · {m.treeStyle} · {m.stakes} · {m.openSize}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div class="rw-data-table-wrap max-h-[260px] overflow-y-auto">
                  <table class="rw-data-table">
                    <thead>
                      <tr>
                        <th>收藏</th>
                        <th>赛制</th>
                        <th>名称</th>
                        <th>
                          <button
                            type="button"
                            mix={on('click', onSortByStack)}
                          >
                            筹码深度 {gmfSortBy === 'stackBb' ? (gmfSortDir === 'desc' ? '↓' : '↑') : ''}
                          </button>
                        </th>
                        <th>策略树</th>
                        <th>级别</th>
                        <th>开池</th>
                        <th>节点数</th>
                      </tr>
                    </thead>
                    <tbody>
                      {matchingModes.map((m) => {
                        const starred = gmfStarredIds.has(m.id)
                        return (
                          <tr
                            key={m.id}
                            class="cursor-pointer"
                            style={m.id === gametype ? 'background:rgba(130,222,209,0.08)' : undefined}
                            mix={on('pointerenter', () => showModePreview(m))}
                          >
                            <td>
                              <button
                                type="button"
                                aria-label={`收藏 ${m.name}`}
                                style={{ color: starred ? 'var(--clr-yellow)' : undefined }}
                                mix={on('click', (e) => onToggleModeStar(m, e))}
                              >
                                {starred ? '★' : '☆'}
                              </button>
                            </td>
                            <td><span class="rw-badge-new">{m.format}</span></td>
                            <td>
                              <button
                                type="button"
                                data-mode-id={m.id}
                                class="font-semibold text-text-primary hover:text-primary-main text-left"
                                mix={[
                                  on('focus', () => showModePreview(m)),
                                  on('click', () => selectGameMode(m)),
                                ]}
                              >
                                {m.name}
                              </button>
                            </td>
                            <td class="text-primary-main font-semibold">{m.stackBb}bb</td>
                            <td>{m.id === NL25_SB_COMPLETE_PROFILE ? '仅 SB 可首入跟注'
                              : m.id === NL25_LIMP_PROFILE ? '可首入跟注' : m.treeStyle}</td>
                            <td>{m.stakes}</td>
                            <td>{m.openSize}</td>
                            <td>{m.nodeCount}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
        </div>
        ) : null}
      </dialog>
    )
  }
}
