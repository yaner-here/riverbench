import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'

import { closeTopLayerDialog } from '../../../ui/public/dialog-utils.ts'
import {
  apiCreateDrill,
  apiDeleteDrill,
  apiListDrills,
  apiListGameModes,
  apiListPracticeTags,
  apiUpdateDrill,
} from './practice-api.ts'
import {
  DEFAULT_TRAINER_TABLE_SETUP,
  parseTrainerDrillConfig,
  readTrainerTableSetup,
  trainerSimulationStyle,
  type DrillFormat, type GtoGameModeItem, type PracticeDrillItem, type PracticeSub, type SeatPos, type TrainerSettings,
  type TrainerTableSetup,
} from './practice-types.ts'
import { DrillFilters, DrillList } from './practice-drill-list.tsx'
import { DrillEditorDialog, DrillImportDialog } from './practice-drill-dialogs.tsx'
import { practiceCopy } from './practice-copy.ts'

export function PracticeDrillsSidebar(handle: Handle<{
  activeDrillId?: string | null
  gameModes?: GtoGameModeItem[]
  trainerSettings?: TrainerSettings
  onNavigate?: (sub: PracticeSub, query?: string) => void
  onStartDrill?: (drill: PracticeDrillItem) => void
  onDrillUpdated?: (drill: PracticeDrillItem) => void
  onDrillDeleted?: (id: string) => void
}>) {
  const text = (zh: string, en: string) => practiceCopy(handle).text(zh, en)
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
  let formTableSetup = DEFAULT_TRAINER_TABLE_SETUP
  let formConfig: Record<string, unknown> = {}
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
      error = err instanceof Error ? err.message : text('加载练习预设失败', 'Could not load drills')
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
    formGametype = modes[0]?.id ?? 'Cash6mGeneral_6mNL50R50'
    formConfig = {}
    const current = handle.props.trainerSettings
    formTableSetup = current
      ? { seatCount: current.seatCount, opponentStyle: current.opponentStyle, stackDistribution: current.stackDistribution }
      : DEFAULT_TRAINER_TABLE_SETUP
    formDepth = current?.depth ?? '100'
    formTagsStr = trainerSimulationStyle(formTableSetup) ? '' : 'Postflop, SRP'
    formStartSpot = 'flop'
    formPotType = 'SRP'
    formHeroPos = 'BTN'
    formVillainPos = 'BB'
    formStarred = false
    void handle.update().then(() => editDialog?.showModal())
  }

  const openEditModal = (d: PracticeDrillItem) => {
    editingId = d.isPublic ? null : d.id
    formName = d.isPublic ? text(`${practiceCopy(handle).drillName(d)}（副本）`, `${d.name} (Copy)`) : d.name
    formFormat = d.format
    formTagsStr = d.tags.join(', ')
    const cfg = parseTrainerDrillConfig(d.configJson)
    formConfig = cfg
    formTableSetup = readTrainerTableSetup(cfg)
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
      ...formConfig,
      ...formTableSetup,
      gametype: formGametype,
      depth: formDepth,
      startSpot: formStartSpot,
      potType: formPotType,
      heroPos: formHeroPos,
      villainPos: formVillainPos,
    }
    const format = trainerSimulationStyle(formTableSetup) ? 'Cash' : formFormat
    const cleanName = formName.trim() || text('未命名练习预设', 'Untitled drill')
    try {
      if (editingId) {
        const updated = await apiUpdateDrill(editingId, {
          name: cleanName,
          format,
          tags,
          starred: formStarred,
          config,
        })
        handle.props.onDrillUpdated?.(updated)
        statusMsg = text(`已更新预设「${cleanName}」`, `Updated drill: ${cleanName}`)
      } else {
        await apiCreateDrill({
          name: cleanName,
          format,
          tags,
          starred: formStarred,
          config,
        })
        statusMsg = text(`已创建预设「${cleanName}」`, `Created drill: ${cleanName}`)
      }
      error = ''
      closeTopLayerDialog(editDialog)
      await loadAll()
    } catch (err) {
      error = err instanceof Error ? err.message : text('保存预设失败', 'Could not save the drill')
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
        statusMsg = text(`已收藏并添加到我的预设「${practiceCopy(handle).drillName(d)}」`, `Starred and added to My drills: ${d.name}`)
        await loadAll()
      } catch (err) {
        error = err instanceof Error ? err.message : text('收藏预设失败', 'Could not star the drill')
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
      statusMsg = text(`已删除预设「${d.name}」`, `Deleted drill: ${d.name}`)
      await loadAll()
    } catch (err) {
      error = err instanceof Error ? err.message : text('删除失败', 'Could not delete the drill')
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
    statusMsg = text(`已导出 ${drills.length} 条练习预设`, `Exported ${drills.length} ${drills.length === 1 ? 'drill' : 'drills'}`)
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
      if (!list) throw new Error(text('JSON 需要包含 drills 数组。', 'The JSON must contain a drills array.'))
      let count = 0
      for (const raw of list.slice(0, 20)) {
        if (!raw || typeof raw !== 'object') continue
        const obj = raw as Record<string, unknown>
        await apiCreateDrill({
          name: String(obj.name || text('导入预设', 'Imported drill')),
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
      statusMsg = text(`已导入 ${count} 条练习预设`, `Imported ${count} ${count === 1 ? 'drill' : 'drills'}`)
      await loadAll()
    } catch (err) {
      error = err instanceof Error ? err.message : text('导入 JSON 失败', 'Could not import the JSON')
      void handle.update()
    }
  }

  return () => {
    const copy = practiceCopy(handle)
    const gameModes = getGameModes()
    const activeDrillId = handle.props.activeDrillId ?? null
    const filtered = drills.filter((d) => {
      if (selectedTags.length > 0 && !selectedTags.some((t) => d.tags.includes(t))) {
        return false
      }
      if (!searchText.trim()) return true
      const q = searchText.trim().toLowerCase()
      return copy.drillName(d).toLowerCase().includes(q) || d.name.toLowerCase().includes(q) || d.tags.some((t) => t.toLowerCase().includes(q))
    })
    const tagsTriggerLabel =
      selectedTags.length === 0
        ? text('标签筛选：全部', 'All tags')
        : selectedTags.length === 1
          ? text(`标签：${selectedTags[0]}`, `Tag: ${selectedTags[0]}`)
          : text(`已选 ${selectedTags.length} 个标签`, `${selectedTags.length} tags selected`)

    const onScopeTabClick = (id: 'all' | 'my' | 'public') => {
      scopeTab = id
      void loadAll()
    }
    const onSearchTextInput = (e: Dispatched<Event, HTMLInputElement>) => {
      searchText = e.currentTarget.value
      void handle.update()
    }
    const onFormatFilterChange = (e: Dispatched<Event, HTMLSelectElement>) => {
      formatFilter = e.currentTarget.value
      void loadAll()
    }
    const onStarredOnlyClick = () => {
      starredOnly = !starredOnly
      void loadAll()
    }
    const onToggleTags = () => {
      tagsDropdownOpen = !tagsDropdownOpen
      void handle.update()
    }
    const onClearTags = () => {
      selectedTags = []
      void handle.update()
    }
    const onCloseTags = () => {
      tagsDropdownOpen = false
      void handle.update()
    }
    const onFormNameInput = (e: Dispatched<Event, HTMLInputElement>) => {
      formName = e.currentTarget.value
      void handle.update()
    }
    const onFormFormatChange = (e: Dispatched<Event, HTMLSelectElement>) => {
      formFormat = e.currentTarget.value as DrillFormat
      void handle.update()
    }
    const onFormTagsStrInput = (e: Dispatched<Event, HTMLInputElement>) => {
      formTagsStr = e.currentTarget.value
      void handle.update()
    }
    const onFormGametypeChange = (e: Dispatched<Event, HTMLSelectElement>) => {
      formGametype = e.currentTarget.value
      void handle.update()
    }
    const onFormDepthChange = (depth: string) => {
      formDepth = depth
      void handle.update()
    }
    const onFormStartSpotChange = (e: Dispatched<Event, HTMLSelectElement>) => {
      formStartSpot = e.currentTarget.value as 'preflop' | 'flop' | 'custom'
      void handle.update()
    }
    const onFormPotTypeChange = (e: Dispatched<Event, HTMLSelectElement>) => {
      formPotType = e.currentTarget.value
      void handle.update()
    }
    const onFormHeroPosChange = (e: Dispatched<Event, HTMLSelectElement>) => {
      formHeroPos = e.currentTarget.value as 'random' | SeatPos
      void handle.update()
    }
    const onFormVillainPosChange = (e: Dispatched<Event, HTMLSelectElement>) => {
      formVillainPos = e.currentTarget.value as 'random' | SeatPos
      void handle.update()
    }
    const onFormStarredChange = (e: Dispatched<Event, HTMLInputElement>) => {
      formStarred = e.currentTarget.checked
      void handle.update()
    }
    const onImportJsonTextInput = (e: Dispatched<Event, HTMLTextAreaElement>) => {
      importJsonText = e.currentTarget.value
      void handle.update()
    }

    return (
      <aside class="rw-trainer-rail" aria-label={text('练习预设侧栏', 'Drills sidebar')} data-tst="trainer-drills-sidebar">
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
            {text('← 练习中心', '← Practice')}
          </a>
          <a
            href="/practice/guide"
            class="text-[11px] text-text-secondary hover:text-primary-main"
          >
            {text('帮助指南 →', 'Guide →')}
          </a>
        </div>

        {/* Title & Primary CRUD / JSON Actions */}
        <div class="flex flex-col gap-2">
          <div class="flex items-center justify-between gap-2">
            <h2 class="font-heading text-[14px] font-bold text-text-primary leading-tight">
              {text('练习预设', 'Drills')}
            </h2>
            <button
              type="button"
              data-tst="drills_table_new_drill"
              class="rw-btn rw-btn-sm rw-btn-primary shrink-0"
              mix={on('click', openCreateModal)}
            >
              {text('+ 新建预设', '+ New drill')}
            </button>
          </div>
          <div class="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-tst="btn_import_drills"
              class="rw-btn rw-btn-sm rw-btn-outline w-full"
              mix={on('click', () => importDialog?.showModal())}
            >
              {text('导入 JSON', 'Import JSON')}
            </button>
            <button
              type="button"
              data-tst="btn_export_drills"
              class="rw-btn rw-btn-sm rw-btn-outline w-full"
              mix={on('click', exportDrillsJson)}
            >
              {text('导出 JSON', 'Export JSON')}
            </button>
          </div>
        </div>

        {/* Filter Toolbar */}
        <DrillFilters
          scopeTab={scopeTab}
          searchText={searchText}
          formatFilter={formatFilter}
          starredOnly={starredOnly}
          tagsDropdownOpen={tagsDropdownOpen}
          selectedTags={selectedTags}
          tagsTriggerLabel={tagsTriggerLabel}
          availableTags={availableTags}
          toggleTagSelection={toggleTagSelection}
          onScopeTabClick={onScopeTabClick}
          onSearchTextInput={onSearchTextInput}
          onFormatFilterChange={onFormatFilterChange}
          onStarredOnlyClick={onStarredOnlyClick}
          setTagsDropdownWrapRef={(el) => {
            tagsDropdownWrap = el
          }}
          onToggleTags={onToggleTags}
          onClearTags={onClearTags}
          onCloseTags={onCloseTags}
        />

        {/* Inline Status / Error Feedback */}
        {statusMsg ? (
          <div role="status" class="rounded-md border border-primary-main/30 bg-paper-elevation2 px-2.5 py-1.5 text-[11px] text-primary-main flex items-center justify-between gap-1.5">
            <span class="min-w-0 break-words">{statusMsg}</span>
            <button
              type="button"
              aria-label={text('关闭提示', 'Dismiss message')}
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
              aria-label={text('关闭错误', 'Dismiss error')}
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
        <DrillList
          loading={loading}
          filtered={filtered}
          activeDrillId={activeDrillId}
          toggleStar={toggleStar}
          openEditModal={openEditModal}
          deleteDrill={deleteDrill}
          onStartDrill={(d) => {
            handle.props.onStartDrill?.(d)
          }}
        />

        {/* Create / Edit Drill Modal */}
        <DrillEditorDialog
          editingId={editingId}
          formName={formName}
          formFormat={formFormat}
          formTagsStr={formTagsStr}
          formGametype={formGametype}
          gameModes={gameModes}
          formDepth={formDepth}
          formTableSetup={formTableSetup}
          onFormTableSetupChange={(patch) => {
            formTableSetup = { ...formTableSetup, ...patch }
            if (!editingId && formTagsStr === 'Postflop, SRP' && trainerSimulationStyle(formTableSetup)) formTagsStr = ''
            void handle.update()
          }}
          formStartSpot={formStartSpot}
          formPotType={formPotType}
          formHeroPos={formHeroPos}
          formVillainPos={formVillainPos}
          formStarred={formStarred}
          saveDrillForm={saveDrillForm}
          setEditDialogRef={(el) => {
            editDialog = el
          }}
          onEditingIdClose={() => {
            editingId = null
          }}
          onFormNameInput={onFormNameInput}
          onFormFormatChange={onFormFormatChange}
          onFormTagsStrInput={onFormTagsStrInput}
          onFormGametypeChange={onFormGametypeChange}
          onFormDepthChange={onFormDepthChange}
          onFormStartSpotChange={onFormStartSpotChange}
          onFormPotTypeChange={onFormPotTypeChange}
          onFormHeroPosChange={onFormHeroPosChange}
          onFormVillainPosChange={onFormVillainPosChange}
          onFormStarredChange={onFormStarredChange}
        />

        {/* Import JSON Modal */}
        <DrillImportDialog
          importJsonText={importJsonText}
          importDrillsJson={importDrillsJson}
          setImportDialogRef={(el) => {
            importDialog = el
          }}
          onImportJsonTextInput={onImportJsonTextInput}
        />
      </aside>
    )
  }
}
