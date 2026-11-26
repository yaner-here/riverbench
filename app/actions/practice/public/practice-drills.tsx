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
  { id: 'any', label: '任意' },
  { id: 'Cash', label: 'Cash' },
  { id: 'Mtt', label: 'Mtt' },
  { id: 'Spins', label: 'Spin & Go' },
  { id: 'HuSng', label: 'Hu SnG' },
  { id: 'Straddle+Ante', label: 'Straddle+Ante' },
  { id: 'Custom', label: '自定义' },
]

export function PracticeDrillsView(handle: Handle<{
  onNavigate?: (sub: PracticeSub, query?: string) => void
  onStartDrill?: (drill: PracticeDrillItem) => void
}>) {
  let drills: PracticeDrillItem[] = []
  let gameModes: GtoGameModeItem[] = []
  let availableTags: string[] = []
  let scopeTab: 'all' | 'my' | 'public' = 'all'
  let formatFilter = 'any'
  let tagFilter = ''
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

  const loadAll = async (signal?: AbortSignal) => {
    const seq = ++loadSeq
    loading = true
    void handle.update()
    try {
      const [drillsRes, tagsRes, modesRes] = await Promise.all([
        apiListDrills({
          type: scopeTab,
          format: formatFilter,
          starred: starredOnly,
          tag: tagFilter || undefined,
        }),
        apiListPracticeTags().catch(() => ({ tags: [] })),
        gameModes.length ? Promise.resolve({ results: gameModes }) : apiListGameModes().catch(() => ({ results: [] })),
      ])
      if (seq !== loadSeq || signal?.aborted || handle.signal.aborted) return
      drills = drillsRes.results
      availableTags = tagsRes.tags
      gameModes = modesRes.results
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
    }
  })

  const openCreateModal = () => {
    editingId = null
    formName = ''
    formFormat = 'Cash'
    formTagsStr = 'Postflop, SRP'
    formGametype = gameModes[0]?.id ?? 'Cash6mGeneral_6mNL50R50'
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
    formStartSpot = (cfg.startSpot as any) ?? 'flop'
    formPotType = String(cfg.potType ?? 'SRP')
    formHeroPos = (cfg.heroPos as any) ?? 'BTN'
    formVillainPos = (cfg.villainPos as any) ?? 'BB'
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
    try {
      if (editingId) {
        await apiUpdateDrill(editingId, {
          name: formName.trim() || '未命名练习预设',
          format: formFormat,
          tags,
          starred: formStarred,
          config,
        })
        statusMsg = `已更新预设「${formName.trim()}」`
      } else {
        await apiCreateDrill({
          name: formName.trim() || '未命名练习预设',
          format: formFormat,
          tags,
          starred: formStarred,
          config,
        })
        statusMsg = `已创建预设「${formName.trim()}」`
      }
      closeTopLayerDialog(editDialog)
      await loadAll()
    } catch (err) {
      error = err instanceof Error ? err.message : '保存预设失败'
      void handle.update()
    }
  }

  const cloneDrill = async (d: PracticeDrillItem) => {
    let cfg: Record<string, unknown> = {}
    try {
      cfg = JSON.parse(d.configJson || '{}') as Record<string, unknown>
    } catch {}
    try {
      await apiCreateDrill({
        name: `${d.name} (副本)`,
        format: d.format,
        tags: d.tags,
        starred: false,
        config: cfg,
      })
      statusMsg = `已克隆「${d.name}」到我的练习预设`
      await loadAll()
    } catch (err) {
      error = err instanceof Error ? err.message : '克隆失败'
      void handle.update()
    }
  }

  const toggleStar = async (d: PracticeDrillItem) => {
    if (d.isPublic) {
      // Public River Workbench drill -> clone to user's starred drills
      let cfg: Record<string, unknown> = {}
      try {
        cfg = JSON.parse(d.configJson || '{}') as Record<string, unknown>
      } catch {}
      await apiCreateDrill({
        name: d.name,
        format: d.format,
        tags: d.tags,
        starred: true,
        config: cfg,
      })
      statusMsg = `已收藏并添加到我的预设：「${d.name}」`
      await loadAll()
      return
    }
    const next = !d.starred
    d.starred = next
    void handle.update()
    try {
      await apiUpdateDrill(d.id, { starred: next })
    } catch {
      d.starred = !next
      void handle.update()
    }
  }

  const deleteDrill = async (d: PracticeDrillItem) => {
    if (d.isPublic) return
    try {
      await apiDeleteDrill(d.id)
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
    statusMsg = `已导出 ${drills.length} 条练习预设 JSON`
    void handle.update()
  }

  const importDrillsJson = async () => {
    try {
      const parsed = JSON.parse(importJsonText) as unknown
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as any).drills)
          ? (parsed as any).drills
          : parsed && typeof parsed === 'object' && Array.isArray((parsed as any).presets)
            ? (parsed as any).presets
            : null
      if (!list) throw new Error('无效的 JSON 格式，需要包含 drills 数组')
      let count = 0
      for (const raw of list.slice(0, 20)) {
        if (!raw || typeof raw !== 'object') continue
        await apiCreateDrill({
          name: String((raw as any).name || '导入预设'),
          format: ((raw as any).format as DrillFormat) || 'Cash',
          tags: Array.isArray((raw as any).tags) ? (raw as any).tags.map(String) : [],
          starred: Boolean((raw as any).starred),
          config: ((raw as any).config as Record<string, unknown>) ?? {},
        })
        count++
      }
      closeTopLayerDialog(importDialog)
      importJsonText = ''
      statusMsg = `成功导入 ${count} 条练习预设`
      await loadAll()
    } catch (err) {
      error = err instanceof Error ? err.message : '导入 JSON 失败'
      void handle.update()
    }
  }

  return () => {
    const filtered = drills.filter((d) => {
      if (!searchText.trim()) return true
      const q = searchText.trim().toLowerCase()
      return d.name.toLowerCase().includes(q) || d.tags.some((t) => t.toLowerCase().includes(q))
    })

    return (
      <section id="practice" data-view="practice" class="rw-study-container mx-auto max-w-[1220px] px-5 py-6 flex flex-col gap-4" aria-label="练习预设管理">
        {/* Top Bar */}
        <div class="flex items-center justify-between flex-wrap gap-3">
          <div class="flex items-center gap-3">
            <a
              href="/practice/play"
              class="inline-flex items-center gap-1 rounded-md border border-white/10 bg-paper-elevation2 px-2.5 py-1.5 text-[12px] text-text-secondary hover:text-text-primary"
              mix={on('click', (e) => {
                if (handle.props.onNavigate) {
                  e.preventDefault()
                  handle.props.onNavigate('play')
                }
              })}
            >
              ← 练习中心
            </a>
            <div>
              <h1 class="font-heading text-[22px] font-bold text-text-primary">练习预设 · Drills</h1>
              <p class="text-[12px] text-text-secondary">
                创建、编辑、收藏、导入导出并一键启动自定义 GTO 训练场景
              </p>
            </div>
          </div>

          <div class="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              data-tst="drills_table_new_drill"
              class="rw-btn rw-btn-md rw-btn-primary"
              mix={on('click', openCreateModal)}
            >
              + 新建预设
            </button>
            <button
              type="button"
              class="rw-btn rw-btn-md rw-btn-outline"
              mix={on('click', () => importDialog?.showModal())}
            >
              导入 JSON
            </button>
            <button
              type="button"
              class="rw-btn rw-btn-md rw-btn-outline"
              mix={on('click', exportDrillsJson)}
            >
              导出 JSON
            </button>
            <a
              href="/practice/guide"
              class="rw-btn rw-btn-md rw-btn-secondary"
            >
              帮助指南 →
            </a>
          </div>
        </div>

        {/* Filter Toolbar */}
        <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-3 flex flex-col gap-3">
          <div class="flex items-center justify-between flex-wrap gap-3">
            <div class="flex items-center gap-2 flex-wrap">
              <div class="rw-toggle-group" data-tst="drill_type_opener" role="group" aria-label="预设归属">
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
                    class="rw-toggle-btn"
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

              <select
                aria-label="赛制格式过滤"
                data-tst="l_gmf_format_opener"
                value={formatFilter}
                class="rounded-md border border-white/15 bg-paper-elevation3 px-2.5 py-1.5 text-[12px] text-text-primary"
                mix={on('change', (e) => {
                  formatFilter = e.currentTarget.value
                  void loadAll()
                })}
              >
                {DRILL_FORMATS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label === '全部' ? '全部赛制' : `仅看 ${f.label}`}
                  </option>
                ))}
              </select>

              <button
                type="button"
                class="rw-filter-pill"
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

            <input
              type="search"
              aria-label="搜索练习预设"
              placeholder="搜索预设名称或标签…"
              value={searchText}
              class="rounded-md border border-white/15 bg-paper-elevation3 px-3 py-1.5 text-[12px] text-text-primary min-w-[200px]"
              mix={on('input', (e) => {
                searchText = e.currentTarget.value
                void handle.update()
              })}
            />
          </div>

          {availableTags.length > 0 ? (
            <div class="flex items-center gap-1.5 flex-wrap" data-tst="tags_opener">
              <span class="text-[11px] text-text-secondary mr-1">标签筛选</span>
              <button
                type="button"
                class="rw-filter-pill text-[11px] h-6"
                aria-pressed={tagFilter === ''}
                mix={on('click', () => {
                  tagFilter = ''
                  void loadAll()
                })}
              >
                全部
              </button>
              {availableTags.map((t) => (
                <button
                  key={t}
                  type="button"
                  class="rw-filter-pill text-[11px] h-6"
                  aria-pressed={tagFilter === t}
                  style={tagFilter === t ? { borderColor: 'var(--palette-primary-main)', color: 'var(--palette-primary-main)' } : undefined}
                  mix={on('click', () => {
                    tagFilter = tagFilter === t ? '' : t
                    void loadAll()
                  })}
                >
                  {t}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {statusMsg ? (
          <div role="status" class="rounded-lg border border-primary-main/30 bg-paper-elevation2 px-4 py-2 text-[12px] text-primary-main">
            {statusMsg}
          </div>
        ) : null}
        {error ? (
          <div role="alert" class="rounded-lg border border-error-main/40 bg-paper-elevation2 px-4 py-2 text-[12px] text-error-main">
            {error}
          </div>
        ) : null}

        {/* Drills Table */}
        <div class="rw-data-table-wrap rounded-xl border border-white/10 bg-paper-elevation1 overflow-x-auto">
          <table class="rw-data-table w-full text-left text-[12px] tabular-nums">
            <thead>
              <tr>
                <th>收藏</th>
                <th>名字 / 标签</th>
                <th>来源</th>
                <th>格式</th>
                <th>已练手牌</th>
                <th>GTO 得分%</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {loading && filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} class="py-10 text-center text-text-secondary">正在加载练习预设…</td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} class="py-10 text-center text-text-secondary">暂无匹配的练习预设。点击右上角「+ 新建预设」创建自定义练习。</td>
                </tr>
              ) : (
                filtered.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <button
                        type="button"
                        aria-label={d.starred ? `取消收藏 ${d.name}` : `收藏 ${d.name}`}
                        class="text-[15px]"
                        style={{ color: d.starred ? 'var(--clr-yellow)' : 'var(--palette-text-secondary)' }}
                        mix={on('click', () => {
                          void toggleStar(d)
                        })}
                      >
                        {d.starred ? '★' : '☆'}
                      </button>
                    </td>
                    <td>
                      <div class="font-semibold text-text-primary">{d.name}</div>
                      {d.tags.length > 0 ? (
                        <div class="flex flex-wrap gap-1 mt-1">
                          {d.tags.map((t) => (
                            <span key={t} class="rounded bg-paper-elevation4 px-1.5 py-0.5 text-[10px] text-text-secondary border border-white/5">
                              {t}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <span class="rw-badge-new" style={d.isPublic ? undefined : { borderColor: '#23b5ef', color: '#23b5ef' }}>
                        {d.isPublic ? '预设' : '我的'}
                      </span>
                    </td>
                    <td>{d.format}</td>
                    <td>{d.handsPlayed}</td>
                    <td class="font-semibold text-primary-main">{d.avgGtoScore ? `${d.avgGtoScore.toFixed(1)}%` : '—'}</td>
                    <td>
                      <div class="flex items-center gap-1.5 flex-wrap">
                        <a
                          href={`/practice/trainer?drillId=${encodeURIComponent(d.id)}`}
                          data-tst="btn_start_drill"
                          class="rw-btn rw-btn-sm rw-btn-primary"
                          mix={on('click', (e) => {
                            if (handle.props.onStartDrill) {
                              e.preventDefault()
                              handle.props.onStartDrill(d)
                            } else if (handle.props.onNavigate) {
                              e.preventDefault()
                              handle.props.onNavigate('trainer', `drillId=${encodeURIComponent(d.id)}`)
                            }
                          })}
                        >
                          开始练习
                        </a>
                        <button
                          type="button"
                          data-tst="btn_clone_drill"
                          class="rw-btn rw-btn-sm rw-btn-outline"
                          mix={on('click', () => {
                            void cloneDrill(d)
                          })}
                        >
                          克隆
                        </button>
                        <button
                          type="button"
                          data-tst="btn_edit_drill"
                          class="rw-btn rw-btn-sm rw-btn-outline"
                          mix={on('click', () => openEditModal(d))}
                        >
                          {d.isPublic ? '复制编辑' : '编辑'}
                        </button>
                        {!d.isPublic ? (
                          <button
                            type="button"
                            class="rw-btn rw-btn-sm rw-btn-secondary text-error-main"
                            mix={on('click', () => {
                              void deleteDrill(d)
                            })}
                          >
                            删除
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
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
                    formStartSpot = e.currentTarget.value as any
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
                    formHeroPos = e.currentTarget.value as any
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
                    formVillainPos = e.currentTarget.value as any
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
                <span>默认收藏此练习预设（显示在训练器左侧快速栏）</span>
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
      </section>
    )
  }
}
