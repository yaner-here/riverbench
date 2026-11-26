import { attrs, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../ui/public/dialog-utils.ts'
import {
  apiCreateDrill,
  apiDeleteDrill,
  apiListDrills,
  apiListGameModes,
  apiListPracticeTags,
  apiUpdateDrill,
} from './practice-api.ts'
import type { DrillFormat, GtoGameModeItem, PracticeDrillItem, PracticeSub, SeatPos } from './practice-types.ts'
import { SEAT_POSITIONS } from './practice-types.ts'

const DRILL_FORMATS: Array<{ id: string; label: string }> = [
  { id: 'any', label: '全部赛制' },
  { id: 'Cash', label: 'Cash' },
  { id: 'Mtt', label: 'Mtt' },
  { id: 'Spins', label: 'Spin & Go' },
  { id: 'HuSng', label: 'Hu Sng' },
  { id: 'Straddle+Ante', label: 'Straddle+Ante' },
  { id: 'Custom', label: '自定义' },
]

export function PracticeDrillsSidebar(handle: Handle<{
  activeDrillId?: string | null
  gameModes?: GtoGameModeItem[]
  onNavigate?: (sub: PracticeSub, query?: string) => void
  onStartDrill?: (drill: PracticeDrillItem) => void
  onDrillUpdated?: (drill: PracticeDrillItem) => void
  onDrillDeleted?: (id: string) => void
  onOpenSettings?: () => void
}>) {
  let drills: PracticeDrillItem[] = []
  let loadedGameModes: GtoGameModeItem[] = []
  let availableTags: string[] = []
  let scopeTab: 'all' | 'my' | 'public' = 'all'
  let formatFilter = 'any'
  let selectedTags: string[] = []
  let tagsDropdownOpen = false
  let tagsDropdownWrap: HTMLDivElement | undefined
  let starredOnly = false
  let searchText = ''
  let loading = true
  let error = ''
  let statusMsg = ''

  let editDialog: HTMLDialogElement | undefined
  let importDialog: HTMLDialogElement | undefined
  let editingId: string | null = null

  // Form state for create/edit modal
  let formName = ''
  let formFormat: DrillFormat = 'Cash'
  let formTagsStr = ''
  let formGametype = 'Cash6mGeneral_6mNL50R50'
  let formDepth = '100'
  let formStartSpot: 'preflop' | 'flop' | 'custom' = 'flop'
  let formPotType = 'SRP'
  let formHeroPos: 'random' | SeatPos = 'BTN'
  let formVillainPos: 'random' | SeatPos = 'BB'
  let formStarred = false
  let importJsonText = ''
  let loadSeq = 0

  const getGameModes = () => {
    const propModes = handle.props.gameModes
    return propModes && propModes.length > 0 ? propModes : loadedGameModes
  }

  const loadAll = async (signal?: AbortSignal) => {
    const seq = ++loadSeq
    loading = true
    void handle.update()
    try {
      const existingModes = getGameModes()
      const [drillsRes, tagsRes, modesRes] = await Promise.all([
        apiListDrills({
          type: scopeTab,
          format: formatFilter,
          starred: starredOnly,
        }),
        apiListPracticeTags().catch(() => ({ tags: [] })),
        existingModes.length > 0
          ? Promise.resolve({ results: existingModes })
          : apiListGameModes().catch(() => ({ results: [] })),
      ])
      if (seq !== loadSeq || signal?.aborted || handle.signal.aborted) return
      drills = drillsRes.results
      availableTags = tagsRes.tags
      if (modesRes.results.length > 0) loadedGameModes = modesRes.results
      error = ''
    } catch (err) {
      if (seq !== loadSeq || signal?.aborted || handle.signal.aborted) return
      error = err instanceof Error ? err.message : '加载练习预设失败'
    } finally {
      if (seq === loadSeq && !signal?.aborted && !handle.signal.aborted) {
        loading = false
        void handle.update()
      }
    }
  }

  handle.queueTask(() => {
    void loadAll(handle.signal)
    if (typeof window !== 'undefined') {
      window.addEventListener(
        'rwb:practice-updated',
        () => {
          void loadAll(handle.signal)
        },
        { signal: handle.signal },
      )
      const onDocMouseDown = (e: MouseEvent) => {
        if (!tagsDropdownOpen) return
        if (tagsDropdownWrap && e.target instanceof Node && !tagsDropdownWrap.contains(e.target)) {
          tagsDropdownOpen = false
          void handle.update()
        }
      }
      const onDocKeyDown = (e: KeyboardEvent) => {
        if (tagsDropdownOpen && e.key === 'Escape') {
          tagsDropdownOpen = false
          void handle.update()
        }
      }
      document.addEventListener('mousedown', onDocMouseDown, { signal: handle.signal })
      document.addEventListener('keydown', onDocKeyDown, { signal: handle.signal })
    }
  })

  const toggleTagSelection = (tag: string) => {
    if (selectedTags.includes(tag)) {
      selectedTags = selectedTags.filter((t) => t !== tag)
    } else {
      selectedTags = [...selectedTags, tag]
    }
    void handle.update()
  }

  const openCreateModal = () => {
    const modes = getGameModes()
    editingId = null
    formName = ''
    formFormat = 'Cash'
    formTagsStr = 'Postflop, SRP'
    formGametype = modes[0]?.id ?? 'Cash6mGeneral_6mNL50R50'
    formDepth = '100'
    formStartSpot = 'flop'
    formPotType = 'SRP'
    formHeroPos = 'BTN'
    formVillainPos = 'BB'
    formStarred = false
    void handle.update().then(() => editDialog?.showModal())
  }

  const openEditModal = (d: PracticeDrillItem) => {
    editingId = d.isPublic ? null : d.id
    formName = d.isPublic ? `${d.name} (Copy)` : d.name
    formFormat = d.format
    formTagsStr = d.tags.join(', ')
    let cfg: Record<string, unknown> = {}
    try {
      cfg = JSON.parse(d.configJson || '{}') as Record<string, unknown>
    } catch {}
    formGametype = String(cfg.gametype ?? 'Cash6mGeneral_6mNL50R50')
    formDepth = String(cfg.depth ?? '100')
    formStartSpot = (cfg.startSpot as 'preflop' | 'flop' | 'custom') ?? 'flop'
    formPotType = String(cfg.potType ?? 'SRP')
    formHeroPos = (cfg.heroPos as 'random' | SeatPos) ?? 'BTN'
    formVillainPos = (cfg.villainPos as 'random' | SeatPos) ?? 'BB'
    formStarred = d.starred
    void handle.update().then(() => editDialog?.showModal())
  }

  const saveDrillForm = async () => {
    const tags = formTagsStr
      .split(/[,，;]/)
      .map((s) => s.trim())
      .filter(Boolean)
    const config = {
      gametype: formGametype,
      depth: formDepth,
      startSpot: formStartSpot,
      potType: formPotType,
      heroPos: formHeroPos,
      villainPos: formVillainPos,
    }
    const cleanName = formName.trim() || '未命名练习预设'
    try {
      if (editingId) {
        const updated = await apiUpdateDrill(editingId, {
          name: cleanName,
          format: formFormat,
          tags,
          starred: formStarred,
          config,
        })
        handle.props.onDrillUpdated?.(updated)
        statusMsg = `已更新预设「${cleanName}」`
      } else {
        await apiCreateDrill({
          name: cleanName,
          format: formFormat,
          tags,
          starred: formStarred,
          config,
        })
        statusMsg = `已创建预设「${cleanName}」`
      }
      error = ''
      closeTopLayerDialog(editDialog)
      await loadAll()
    } catch (err) {
      error = err instanceof Error ? err.message : '保存预设失败'
      void handle.update()
    }
  }

  const toggleStar = async (d: PracticeDrillItem) => {
    if (d.isPublic) {
      let cfg: Record<string, unknown> = {}
      try {
        cfg = JSON.parse(d.configJson || '{}') as Record<string, unknown>
      } catch {}
      try {
        await apiCreateDrill({
          name: d.name,
          format: d.format,
          tags: d.tags,
          starred: true,
          config: cfg,
        })
        error = ''
        statusMsg = `已收藏并添加到我的预设：「${d.name}」`
        await loadAll()
      } catch (err) {
        error = err instanceof Error ? err.message : '收藏预设失败'
        void handle.update()
      }
      return
    }
    const next = !d.starred
    d.starred = next
    void handle.update()
    try {
      const updated = await apiUpdateDrill(d.id, { starred: next })
      handle.props.onDrillUpdated?.(updated)
      if (starredOnly && !next) {
        await loadAll()
      }
    } catch {
      d.starred = !next
      void handle.update()
    }
  }

  const deleteDrill = async (d: PracticeDrillItem) => {
    if (d.isPublic) return
    try {
      await apiDeleteDrill(d.id)
      handle.props.onDrillDeleted?.(d.id)
      error = ''
      statusMsg = `已删除预设「${d.name}」`
      await loadAll()
    } catch (err) {
      error = err instanceof Error ? err.message : '删除失败'
      void handle.update()
    }
  }

  const exportDrillsJson = () => {
    const payload = JSON.stringify(
      {
        version: 'rwb-drills-v1',
        exportedAt: new Date().toISOString(),
        drills: drills.map((d) => ({
          name: d.name,
          format: d.format,
          tags: d.tags,
          starred: d.starred,
          config: (() => {
            try {
              return JSON.parse(d.configJson || '{}')
            } catch {
              return {}
            }
          })(),
        })),
      },
      null,
      2,
    )
    const blob = new Blob([payload], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'rwb-practice-drills.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 500)
    error = ''
    statusMsg = `已导出 ${drills.length} 条练习预设 JSON`
    void handle.update()
  }

  const importDrillsJson = async () => {
    try {
      const parsed = JSON.parse(importJsonText) as unknown
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { drills?: unknown[] }).drills)
          ? (parsed as { drills: unknown[] }).drills
          : parsed && typeof parsed === 'object' && Array.isArray((parsed as { presets?: unknown[] }).presets)
            ? (parsed as { presets: unknown[] }).presets
            : null
      if (!list) throw new Error('无效的 JSON 格式，需要包含 drills 数组')
      let count = 0
      for (const raw of list.slice(0, 20)) {
        if (!raw || typeof raw !== 'object') continue
        const obj = raw as Record<string, unknown>
        await apiCreateDrill({
          name: String(obj.name || '导入预设'),
          format: (obj.format as DrillFormat) || 'Cash',
          tags: Array.isArray(obj.tags) ? obj.tags.map(String) : [],
          starred: Boolean(obj.starred),
          config: (obj.config as Record<string, unknown>) ?? {},
        })
        count++
      }
      closeTopLayerDialog(importDialog)
      importJsonText = ''
      error = ''
      statusMsg = `成功导入 ${count} 条练习预设`
      await loadAll()
    } catch (err) {
      error = err instanceof Error ? err.message : '导入 JSON 失败'
      void handle.update()
    }
  }

  return () => {
    const gameModes = getGameModes()
    const activeDrillId = handle.props.activeDrillId ?? null
    const filtered = drills.filter((d) => {
      if (selectedTags.length > 0 && !selectedTags.some((t) => d.tags.includes(t))) {
        return false
      }
      if (!searchText.trim()) return true
      const q = searchText.trim().toLowerCase()
      return d.name.toLowerCase().includes(q) || d.tags.some((t) => t.toLowerCase().includes(q))
    })
    const tagsTriggerLabel =
      selectedTags.length === 0
        ? '标签筛选：全部'
        : selectedTags.length === 1
          ? `标签：${selectedTags[0]}`
          : `标签：已选 ${selectedTags.length} 项`

    return (
      <aside class="rw-trainer-rail" aria-label="练习预设侧栏" data-tst="trainer-drills-sidebar">
        {/* Top Nav Row */}
        <div class="flex items-center justify-between gap-2">
          <a
            href="/practice/play"
            class="text-[12px] text-text-secondary hover:text-text-primary"
            mix={on('click', (e) => {
              if (handle.props.onNavigate) {
                e.preventDefault()
                handle.props.onNavigate('play')
              }
            })}
          >
            ← 练习中心
          </a>
          <a
            href="/practice/guide"
            class="text-[11px] text-text-secondary hover:text-primary-main"
          >
            帮助指南 →
          </a>
        </div>

        {/* Title & Primary CRUD / JSON Actions */}
        <div class="flex flex-col gap-2">
          <div class="flex items-center justify-between gap-2">
            <h2 class="font-heading text-[14px] font-bold text-text-primary leading-tight">
              练习预设 · Drills
            </h2>
            <button
              type="button"
              data-tst="drills_table_new_drill"
              class="rw-btn rw-btn-sm rw-btn-primary shrink-0"
              mix={on('click', openCreateModal)}
            >
              + 新建预设
            </button>
          </div>
          <div class="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-tst="btn_import_drills"
              class="rw-btn rw-btn-sm rw-btn-outline w-full"
              mix={on('click', () => importDialog?.showModal())}
            >
              导入 JSON
            </button>
            <button
              type="button"
              data-tst="btn_export_drills"
              class="rw-btn rw-btn-sm rw-btn-outline w-full"
              mix={on('click', exportDrillsJson)}
            >
              导出 JSON
            </button>
          </div>
        </div>

        {/* Filter Toolbar */}
        <div class="flex flex-col gap-2 pb-2 border-b border-white/10">
          {/* Scope Tabs */}
          <div class="rw-toggle-group w-full" data-tst="drill_type_opener" role="group" aria-label="预设归属">
            {(
              [
                ['all', '全部预设'],
                ['my', '我的练习预设'],
                ['public', '系统练习预设'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                class="rw-toggle-btn flex-1 text-[11px] px-1 whitespace-nowrap"
                aria-pressed={scopeTab === id}
                mix={on('click', () => {
                  scopeTab = id
                  void loadAll()
                })}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Search Input */}
          <input
            type="search"
            aria-label="搜索练习预设"
            placeholder="搜索预设名称或标签…"
            value={searchText}
            class="w-full min-w-0 rounded-md border border-white/15 bg-paper-elevation3 px-2.5 py-1.5 text-[12px] text-text-primary"
            mix={on('input', (e) => {
              searchText = e.currentTarget.value
              void handle.update()
            })}
          />

          {/* Format Dropdown + Starred Toggle */}
          <div class="flex items-center gap-1.5">
            <select
              aria-label="赛制格式过滤"
              data-tst="l_gmf_format_opener"
              value={formatFilter}
              class="flex-1 min-w-0 rounded-md border border-white/15 bg-paper-elevation3 px-2 py-1 text-[11px] text-text-primary h-[28px]"
              mix={on('change', (e) => {
                formatFilter = e.currentTarget.value
                void loadAll()
              })}
            >
              {DRILL_FORMATS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.id === 'any' ? f.label : `仅看 ${f.label}`}
                </option>
              ))}
            </select>

            <button
              type="button"
              data-tst="btn_filter_starred"
              class="rw-filter-pill shrink-0 h-[28px] px-2 text-[11px]"
              aria-pressed={starredOnly}
              style={starredOnly ? { borderColor: 'var(--clr-yellow)', color: 'var(--clr-yellow)' } : undefined}
              mix={on('click', () => {
                starredOnly = !starredOnly
                void loadAll()
              })}
            >
              <span>{starredOnly ? '★' : '☆'}</span>
              <span>仅收藏</span>
            </button>
          </div>

          {/* Multi-Select Tag Filter Dropdown */}
          <div
            class="relative"
            mix={ref((el) => {
              tagsDropdownWrap = el
            })}
          >
            <button
              type="button"
              data-tst="tags_opener"
              aria-label="标签筛选"
              aria-haspopup="listbox"
              aria-expanded={tagsDropdownOpen}
              title={selectedTags.length > 0 ? `已选标签：${selectedTags.join('、')}` : '点击选择多个标签进行筛选'}
              class="w-full h-[28px] rounded-md border border-white/15 bg-paper-elevation3 px-2.5 text-[11px] flex items-center justify-between gap-2 transition-colors hover:border-primary-main/50"
              style={
                selectedTags.length > 0
                  ? { borderColor: 'var(--palette-primary-main)', color: 'var(--palette-primary-main)' }
                  : { color: 'var(--palette-text-primary)' }
              }
              mix={on('click', () => {
                tagsDropdownOpen = !tagsDropdownOpen
                void handle.update()
              })}
            >
              <span class="truncate">{tagsTriggerLabel}</span>
              <span class="flex items-center gap-1 shrink-0 text-[10px] text-text-secondary">
                {selectedTags.length > 0 ? (
                  <span class="rounded-full bg-primary-main/20 px-1.5 py-0.5 text-[10px] font-semibold text-primary-main tabular-nums">
                    {selectedTags.length}
                  </span>
                ) : null}
                <span aria-hidden="true">{tagsDropdownOpen ? '▴' : '▾'}</span>
              </span>
            </button>

            {tagsDropdownOpen ? (
              <div
                role="listbox"
                aria-multiselectable="true"
                aria-label="选择筛选标签"
                data-tst="tags_dropdown_panel"
                class="absolute left-0 right-0 top-full mt-1 z-30 rounded-lg border border-white/15 bg-paper-elevation2 shadow-xl p-2 flex flex-col gap-1.5"
              >
                <div class="flex items-center justify-between gap-2 pb-1 border-b border-white/10 text-[11px]">
                  <span class="text-text-secondary tabular-nums">
                    多选标签 ({selectedTags.length}/{availableTags.length})
                  </span>
                  <button
                    type="button"
                    data-tst="btn_clear_tags"
                    disabled={selectedTags.length === 0}
                    class="text-[11px] text-primary-main hover:underline disabled:opacity-40"
                    mix={on('click', () => {
                      selectedTags = []
                      void handle.update()
                    })}
                  >
                    清空
                  </button>
                </div>

                <div class="max-h-[180px] overflow-y-auto flex flex-col gap-0.5">
                  {availableTags.length === 0 ? (
                    <div class="py-3 text-center text-[11px] text-text-secondary">暂无可用标签</div>
                  ) : (
                    availableTags.map((t) => {
                      const checked = selectedTags.includes(t)
                      return (
                        <label
                          key={t}
                          class="flex items-center gap-2 rounded px-2 py-1 text-[12px] cursor-pointer hover:bg-paper-elevation3 select-none"
                          style={checked ? { background: 'rgba(130,222,209, 0.08)', color: 'var(--palette-primary-main)' } : undefined}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            class="shrink-0 accent-primary-main"
                            mix={on('change', () => {
                              toggleTagSelection(t)
                            })}
                          />
                          <span class="truncate">{t}</span>
                        </label>
                      )
                    })
                  )}
                </div>

                <div class="flex justify-end pt-1 border-t border-white/10">
                  <button
                    type="button"
                    data-tst="btn_close_tags_dropdown"
                    class="rw-btn rw-btn-sm rw-btn-outline h-6 px-2.5 text-[11px]"
                    mix={on('click', () => {
                      tagsDropdownOpen = false
                      void handle.update()
                    })}
                  >
                    完成
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {/* Inline Status / Error Feedback */}
        {statusMsg ? (
          <div role="status" class="rounded-md border border-primary-main/30 bg-paper-elevation2 px-2.5 py-1.5 text-[11px] text-primary-main flex items-center justify-between gap-1.5">
            <span class="min-w-0 break-words">{statusMsg}</span>
            <button
              type="button"
              aria-label="关闭提示"
              class="text-text-secondary hover:text-text-primary shrink-0 text-[11px]"
              mix={on('click', () => {
                statusMsg = ''
                void handle.update()
              })}
            >
              ✕
            </button>
          </div>
        ) : null}
        {error ? (
          <div role="alert" class="rounded-md border border-error-main/40 bg-paper-elevation2 px-2.5 py-1.5 text-[11px] text-error-main flex items-center justify-between gap-1.5">
            <span class="min-w-0 break-words">{error}</span>
            <button
              type="button"
              aria-label="关闭错误"
              class="text-text-secondary hover:text-text-primary shrink-0 text-[11px]"
              mix={on('click', () => {
                error = ''
                void handle.update()
              })}
            >
              ✕
            </button>
          </div>
        ) : null}

        {/* Scrollable Drills List */}
        <div class="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2 pr-0.5">
          {loading && filtered.length === 0 ? (
            <div class="rounded-lg border border-dashed border-white/10 p-4 text-center text-[11px] text-text-secondary">
              正在加载练习预设…
            </div>
          ) : filtered.length === 0 ? (
            <div class="rounded-lg border border-dashed border-white/10 p-4 text-center text-[11px] text-text-secondary leading-relaxed">
              暂无匹配的练习预设。点击上方「+ 新建预设」创建自定义练习。
            </div>
          ) : (
            filtered.map((d) => (
              <div
                key={d.id}
                data-tst="drill-card"
                class="rw-surface-2 p-2.5 flex flex-col gap-1.5 hover:border-primary-main/40 transition-colors"
                style={activeDrillId === d.id ? { borderColor: 'var(--palette-primary-main)' } : undefined}
              >
                {/* Row 1: Name + Star */}
                <div class="flex items-start justify-between gap-1.5">
                  <button
                    type="button"
                    class="text-left text-[12px] font-semibold text-text-primary hover:text-primary-main leading-snug flex-1 min-w-0 break-words"
                    mix={on('click', () => {
                      handle.props.onStartDrill?.(d)
                    })}
                  >
                    {d.name}
                  </button>
                  <button
                    type="button"
                    aria-label={d.starred ? `取消收藏 ${d.name}` : `收藏 ${d.name}`}
                    class="text-[14px] leading-none shrink-0"
                    style={{ color: d.starred ? 'var(--clr-yellow)' : 'var(--palette-text-secondary)' }}
                    mix={on('click', () => {
                      void toggleStar(d)
                    })}
                  >
                    {d.starred ? '★' : '☆'}
                  </button>
                </div>

                {/* Row 2: Source Badge, Format, Hands Played & Avg GTO Score */}
                <div class="flex items-center justify-between gap-1.5 text-[10px] text-text-secondary tabular-nums flex-wrap">
                  <div class="flex items-center gap-1.5 min-w-0">
                    <span class="rw-badge-new" style={d.isPublic ? undefined : { borderColor: '#23b5ef', color: '#23b5ef' }}>
                      {d.isPublic ? '预设' : '我的'}
                    </span>
                    <span class="truncate">{d.format}</span>
                  </div>
                  <div class="flex items-center gap-1.5 shrink-0">
                    <span title="已练手牌">{d.handsPlayed} 手</span>
                    <span>·</span>
                    <span class="font-semibold text-primary-main" title="平均 GTO 得分">
                      {d.avgGtoScore ? `${d.avgGtoScore.toFixed(1)}%` : '—'}
                    </span>
                  </div>
                </div>

                {/* Row 3: Tags (compact, capped at 3 visible pills) */}
                {d.tags.length > 0 ? (
                  <div class="flex flex-wrap gap-1" title={d.tags.join(', ')}>
                    {d.tags.slice(0, 3).map((t) => (
                      <span
                        key={t}
                        class="rounded bg-paper-elevation4 px-1.5 py-0.5 text-[10px] text-text-secondary border border-white/5"
                      >
                        {t}
                      </span>
                    ))}
                    {d.tags.length > 3 ? (
                      <span class="rounded bg-paper-elevation4 px-1.5 py-0.5 text-[10px] text-text-secondary border border-white/5">
                        +{d.tags.length - 3}
                      </span>
                    ) : null}
                  </div>
                ) : null}

                {/* Row 4: Action Buttons */}
                <div class="flex items-center gap-1 flex-wrap pt-0.5">
                  <button
                    type="button"
                    data-tst="btn_start_drill"
                    class="rw-btn rw-btn-sm rw-btn-primary px-2 h-6 text-[11px]"
                    mix={on('click', () => {
                      handle.props.onStartDrill?.(d)
                    })}
                  >
                    开始练习
                  </button>
                  <button
                    type="button"
                    data-tst="btn_edit_drill"
                    class="rw-btn rw-btn-sm rw-btn-outline px-2 h-6 text-[11px]"
                    mix={on('click', () => openEditModal(d))}
                  >
                    {d.isPublic ? '克隆' : '编辑'}
                  </button>
                  {!d.isPublic ? (
                    <button
                      type="button"
                      data-tst="btn_delete_drill"
                      class="rw-btn rw-btn-sm rw-btn-secondary px-2 h-6 text-[11px] text-error-main"
                      mix={on('click', () => {
                        void deleteDrill(d)
                      })}
                    >
                      删除
                    </button>
                  ) : null}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Bottom Pinned Action */}
        <div class="pt-2 border-t border-white/10 flex flex-col gap-2 mt-auto shrink-0">
          <button
            type="button"
            data-tst="btn_trainer_settings"
            class="rw-btn rw-btn-md rw-btn-outline w-full"
            mix={on('click', () => handle.props.onOpenSettings?.())}
          >
            所有设置 (All Settings)
          </button>
        </div>

        {/* Create / Edit Drill Modal */}
        <dialog
          class="rw-dialog"
          aria-label={editingId ? '编辑练习预设' : '新建练习预设'}
          mix={[
            attrs({ closedby: 'any' } as Record<string, string>),
            ref((el) => {
              editDialog = el
            }),
            on('close', () => {
              editingId = null
            }),
            on('click', (e) => {
              handleDialogBackdropClick(e, () => closeTopLayerDialog(editDialog))
            }),
          ]}
        >
          <div class="w-[min(560px,94vw)] p-5 flex flex-col gap-4">
            <div class="flex items-center justify-between">
              <h2 class="text-[18px] font-bold">{editingId ? '编辑练习预设' : '新建练习预设'}</h2>
              <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => closeTopLayerDialog(editDialog))}>
                ✕
              </button>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
              <label class="flex flex-col gap-1 sm:col-span-2">
                <span class="text-text-secondary">预设名称</span>
                <input
                  type="text"
                  value={formName}
                  placeholder="如：BB vs BTN SRP 翻牌 C-Bet 防守"
                  class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                  mix={on('input', (e) => {
                    formName = e.currentTarget.value
                    void handle.update()
                  })}
                />
              </label>

              <label class="flex flex-col gap-1">
                <span class="text-text-secondary">赛制格式</span>
                <select
                  value={formFormat}
                  class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                  mix={on('change', (e) => {
                    formFormat = e.currentTarget.value as DrillFormat
                    void handle.update()
                  })}
                >
                  <option value="Cash">Cash</option>
                  <option value="Mtt">Mtt</option>
                  <option value="Spins">Spins</option>
                  <option value="HuSng">HuSng</option>
                  <option value="Straddle+Ante">Straddle+Ante</option>
                  <option value="Custom">Custom</option>
                </select>
              </label>

              <label class="flex flex-col gap-1">
                <span class="text-text-secondary">标签（逗号分隔）</span>
                <input
                  type="text"
                  value={formTagsStr}
                  placeholder="SRP, Postflop, C-Bet"
                  class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                  mix={on('input', (e) => {
                    formTagsStr = e.currentTarget.value
                    void handle.update()
                  })}
                />
              </label>

              <label class="flex flex-col gap-1">
                <span class="text-text-secondary">解算结果库</span>
                <select
                  value={formGametype}
                  class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                  mix={on('change', (e) => {
                    formGametype = e.currentTarget.value
                    void handle.update()
                  })}
                >
                  {(gameModes.length ? gameModes : [{ id: 'Cash6mGeneral_6mNL50R50', name: 'Cash • 6Max • NL50' }]).map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
              </label>

              <label class="flex flex-col gap-1">
                <span class="text-text-secondary">筹码深度 (bb)</span>
                <select
                  value={formDepth}
                  class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                  mix={on('change', (e) => {
                    formDepth = e.currentTarget.value
                    void handle.update()
                  })}
                >
                  {['20', '30', '40', '50', '100', '200'].map((d) => (
                    <option key={d} value={d}>{d}bb</option>
                  ))}
                </select>
              </label>

              <label class="flex flex-col gap-1">
                <span class="text-text-secondary">起始场景</span>
                <select
                  value={formStartSpot}
                  class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                  mix={on('change', (e) => {
                    formStartSpot = e.currentTarget.value as 'preflop' | 'flop' | 'custom'
                    void handle.update()
                  })}
                >
                  <option value="preflop">翻前</option>
                  <option value="flop">翻牌</option>
                  <option value="custom">自定义</option>
                </select>
              </label>

              <label class="flex flex-col gap-1">
                <span class="text-text-secondary">底池类型</span>
                <select
                  value={formPotType}
                  class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                  mix={on('change', (e) => {
                    formPotType = e.currentTarget.value
                    void handle.update()
                  })}
                >
                  {['SRP', '3bet', '4bet', '5bet', 'iso', 'limp'].map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </label>

              <label class="flex flex-col gap-1">
                <span class="text-text-secondary">Hero 位置</span>
                <select
                  value={formHeroPos}
                  class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                  mix={on('change', (e) => {
                    formHeroPos = e.currentTarget.value as 'random' | SeatPos
                    void handle.update()
                  })}
                >
                  <option value="random">随机的</option>
                  {SEAT_POSITIONS.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </label>

              <label class="flex flex-col gap-1">
                <span class="text-text-secondary">GTO 对手位置</span>
                <select
                  value={formVillainPos}
                  class="rounded border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                  mix={on('change', (e) => {
                    formVillainPos = e.currentTarget.value as 'random' | SeatPos
                    void handle.update()
                  })}
                >
                  <option value="random">随机的</option>
                  {SEAT_POSITIONS.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </label>

              <label class="flex items-center gap-2 sm:col-span-2 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={formStarred}
                  mix={on('change', (e) => {
                    formStarred = e.currentTarget.checked
                    void handle.update()
                  })}
                />
                <span>默认收藏此练习预设（可在左侧栏筛选「仅收藏」快速定位）</span>
              </label>
            </div>

            <div class="flex justify-end gap-2 pt-2 border-t border-white/10">
              <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', () => closeTopLayerDialog(editDialog))}>
                取消
              </button>
              <button type="button" class="rw-btn rw-btn-md rw-btn-primary" mix={on('click', () => { void saveDrillForm() })}>
                保存预设
              </button>
            </div>
          </div>
        </dialog>

        {/* Import JSON Modal */}
        <dialog
          class="rw-dialog"
          aria-label="导入练习预设 JSON"
          mix={[
            attrs({ closedby: 'any' } as Record<string, string>),
            ref((el) => {
              importDialog = el
            }),
            on('click', (e) => {
              handleDialogBackdropClick(e, () => closeTopLayerDialog(importDialog))
            }),
          ]}
        >
          <div class="w-[min(520px,94vw)] p-5 flex flex-col gap-4">
            <div class="flex items-center justify-between">
              <h2 class="text-[17px] font-bold">导入练习预设 JSON</h2>
              <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => closeTopLayerDialog(importDialog))}>
                ✕
              </button>
            </div>
            <textarea
              rows={7}
              value={importJsonText}
              placeholder='粘贴导出的 JSON（如 {"drills":[...]}）'
              class="w-full rounded border border-white/15 bg-paper-elevation3 p-3 text-[12px] font-mono"
              mix={on('input', (e) => {
                importJsonText = e.currentTarget.value
                void handle.update()
              })}
            />
            <div class="flex justify-end gap-2">
              <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', () => closeTopLayerDialog(importDialog))}>
                取消
              </button>
              <button type="button" class="rw-btn rw-btn-md rw-btn-primary" mix={on('click', () => { void importDrillsJson() })}>
                导入到我的预设
              </button>
            </div>
          </div>
        </dialog>
      </aside>
    )
  }
}
