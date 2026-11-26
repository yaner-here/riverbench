import { attrs, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../ui/public/dialog-utils.ts'
import { CardMini, GradeBadgeIcon, parseCards } from '../../../ui/public/icons.tsx'
import { apiListPracticeHands, apiTogglePracticeHandStar } from './practice-api.ts'
import { GRADE_META, SEAT_POSITIONS, type PracticeHandItem, type PracticeSub } from './practice-types.ts'

export function PracticeHandsView(handle: Handle<{
  initialQuery?: string
  onNavigate?: (sub: PracticeSub, query?: string) => void
}>) {
  let hands: PracticeHandItem[] = []
  let total = 0
  let potType = 'any'
  let format = 'any'
  let heroPos = 'any'
  let gradeFilter = 'any'
  let starredOnly = false
  let handSearch = ''
  let sessionIdFilter = ''
  let limit = 50
  let offset = 0
  let loading = true
  let error = ''
  let selectedHand: PracticeHandItem | null = null
  let detailDialog: HTMLDialogElement | undefined
  let lastQueryApplied = ''
  let initialized = false
  let loadSeq = 0

  const syncFromSearch = (searchStr: string) => {
    const q = new URLSearchParams(searchStr.startsWith('?') ? searchStr.slice(1) : searchStr)
    const shortcut = q.get('ffph_shortcut_type') ?? q.get('potType')
    potType = shortcut || 'any'
    const fmt = q.get('format')
    format = fmt || 'any'
    const pos = q.get('heroPos')
    heroPos = pos || 'any'
    const gr = q.get('grade')
    gradeFilter = gr || 'any'
    starredOnly = q.get('starred') === 'true'
    const hs = q.get('hand')
    handSearch = hs || ''
    const sid = q.get('sessionId')
    sessionIdFilter = sid || ''
  }

  const loadHands = async (signal?: AbortSignal) => {
    const seq = ++loadSeq
    loading = true
    void handle.update()
    try {
      const res = await apiListPracticeHands({
        sessionId: sessionIdFilter || undefined,
        potType,
        format,
        heroPos,
        grade: gradeFilter,
        starred: starredOnly,
        hand: handSearch,
        limit,
        offset,
      })
      if (seq !== loadSeq || signal?.aborted || handle.signal.aborted) return
      hands = res.rows
      total = res.total
      error = ''
    } catch (err) {
      if (seq !== loadSeq || signal?.aborted || handle.signal.aborted) return
      error = err instanceof Error ? err.message : '加载已练习手牌失败'
    } finally {
      if (seq === loadSeq && !signal?.aborted && !handle.signal.aborted) {
        loading = false
        void handle.update()
      }
    }
  }

  handle.queueTask(() => {
    const search = handle.props.initialQuery || (typeof window !== 'undefined' ? window.location.search : '')
    lastQueryApplied = search.replace(/^\?/, '')
    initialized = true
    if (lastQueryApplied) syncFromSearch(lastQueryApplied)
    void loadHands(handle.signal)
    if (typeof window !== 'undefined') {
      window.addEventListener(
        'rwb:practice-updated',
        () => {
          void loadHands(handle.signal)
        },
        { signal: handle.signal },
      )
    }
  })

  const toggleStar = async (item: PracticeHandItem) => {
    const next = !item.starred
    item.starred = next
    void handle.update()
    try {
      await apiTogglePracticeHandStar(item.id, next)
    } catch {
      item.starred = !next
      void handle.update()
    }
  }

  return () => {
    const liveSearch = typeof window !== 'undefined' ? window.location.search.replace(/^\?/, '') : ''
    const propQ = (handle.props.initialQuery ?? '').replace(/^\?/, '') || liveSearch
    if (initialized && propQ !== lastQueryApplied) {
      lastQueryApplied = propQ
      handle.queueTask(() => {
        syncFromSearch(propQ)
        offset = 0
        void loadHands(handle.signal)
      })
    }

    const totalPages = Math.max(1, Math.ceil(total / limit))
    const currentPage = Math.floor(offset / limit) + 1

    return (
      <section id="practice" data-view="practice" class="rw-study-container mx-auto max-w-[1280px] px-5 py-6 flex flex-col gap-4" aria-label="已练习的手牌">
        {/* Header */}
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
              <h1 class="font-heading text-[22px] font-bold text-text-primary">手牌 · Practiced Hands</h1>
              <p class="text-[12px] text-text-secondary">
                共 {total} 条已记录练习手牌 · 支持底池类型、格式、Hero 位置、评分与手牌筛选
              </p>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <a
              href="/practice/stats"
              class="rw-btn rw-btn-md rw-btn-outline"
              mix={on('click', (e) => {
                if (handle.props.onNavigate) {
                  e.preventDefault()
                  handle.props.onNavigate('stats')
                }
              })}
            >
              统计总览
            </a>
            <a
              href="/practice/trainer"
              class="rw-btn rw-btn-md rw-btn-primary"
              mix={on('click', (e) => {
                if (handle.props.onNavigate) {
                  e.preventDefault()
                  handle.props.onNavigate('trainer')
                }
              })}
            >
              进入训练器
            </a>
          </div>
        </div>

        {/* Multi-Filter Toolbar */}
        <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-3 flex flex-wrap items-center gap-2.5">
          <select
            aria-label="底池类型筛选"
            data-tst="spot_type_opener"
            value={potType}
            class="rounded-md border border-white/15 bg-paper-elevation3 px-2.5 py-1.5 text-[12px]"
            mix={on('change', (e) => {
              potType = e.currentTarget.value
              offset = 0
              void loadHands()
            })}
          >
            <option value="any">底池类型: 全部</option>
            <option value="SRP">单次加注底池 (SRP)</option>
            <option value="3bet">3bet</option>
            <option value="4bet">4bet</option>
            <option value="5bet">5bet</option>
            <option value="iso">隔离 (iso)</option>
            <option value="limp">溜入 (limp)</option>
          </select>

          <select
            aria-label="赛制格式筛选"
            data-tst="gameformat_opener"
            value={format}
            class="rounded-md border border-white/15 bg-paper-elevation3 px-2.5 py-1.5 text-[12px]"
            mix={on('change', (e) => {
              format = e.currentTarget.value
              offset = 0
              void loadHands()
            })}
          >
            <option value="any">格式: 全部</option>
            <option value="Cash">Cash</option>
            <option value="Mtt">MTT</option>
            <option value="Spins">Spin & Go</option>
            <option value="HuSng">Hu SnG</option>
          </select>

          <select
            aria-label="Hero 位置筛选"
            data-tst="hero_opener"
            value={heroPos}
            class="rounded-md border border-white/15 bg-paper-elevation3 px-2.5 py-1.5 text-[12px]"
            mix={on('change', (e) => {
              heroPos = e.currentTarget.value
              offset = 0
              void loadHands()
            })}
          >
            <option value="any">位置: 全部</option>
            {SEAT_POSITIONS.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>

          <select
            aria-label="评分等级筛选"
            value={gradeFilter}
            class="rounded-md border border-white/15 bg-paper-elevation3 px-2.5 py-1.5 text-[12px]"
            mix={on('change', (e) => {
              gradeFilter = e.currentTarget.value
              offset = 0
              void loadHands()
            })}
          >
            <option value="any">评分: 全部</option>
            <option value="best">最佳移动</option>
            <option value="correct">正确</option>
            <option value="inaccuracy">不准确</option>
            <option value="mistake">错误</option>
            <option value="blunder">巨大错误</option>
          </select>

          <input
            type="search"
            aria-label="搜索手牌"
            data-tst="hand_opener"
            placeholder="搜索底牌如 AsKd / AK…"
            value={handSearch}
            class="rounded-md border border-white/15 bg-paper-elevation3 px-3 py-1.5 text-[12px] min-w-[165px]"
            mix={on('input', (e) => {
              handSearch = e.currentTarget.value
              offset = 0
              void loadHands()
            })}
          />

          <button
            type="button"
            class="rw-filter-pill"
            aria-pressed={starredOnly}
            style={starredOnly ? { borderColor: 'var(--clr-yellow)', color: 'var(--clr-yellow)' } : undefined}
            mix={on('click', () => {
              starredOnly = !starredOnly
              offset = 0
              void loadHands()
            })}
          >
            <span>{starredOnly ? '★' : '☆'}</span>
            <span>仅收藏</span>
          </button>

          <button
            type="button"
            class="rw-btn rw-btn-sm rw-btn-outline"
            mix={on('click', () => {
              potType = 'any'
              format = 'any'
              heroPos = 'any'
              gradeFilter = 'any'
              starredOnly = false
              handSearch = ''
              sessionIdFilter = ''
              offset = 0
              void loadHands()
            })}
          >
            清除筛选
          </button>

          {sessionIdFilter ? (
            <span
              data-tst="hands-session-filter-pill"
              class="inline-flex items-center gap-1.5 rounded-full border border-primary-main/40 bg-primary-main/15 px-3 py-1 text-[11px] font-medium text-primary-main"
            >
              <span>Session: {sessionIdFilter.slice(0, 8)}…</span>
              <button
                type="button"
                class="underline hover:text-text-primary"
                mix={on('click', () => {
                  sessionIdFilter = ''
                  offset = 0
                  if (typeof window !== 'undefined') {
                    const u = new URL(window.location.href)
                    u.searchParams.delete('sessionId')
                    window.history.replaceState(null, '', u.pathname + u.search)
                  }
                  void loadHands()
                })}
              >
                显示全部
              </button>
            </span>
          ) : null}
        </div>

        {error ? (
          <div role="alert" class="rounded-lg border border-error-main/40 bg-paper-elevation2 px-4 py-2 text-[12px] text-error-main">
            {error}
          </div>
        ) : null}

        {/* Practiced Hands Table */}
        <div class="rw-data-table-wrap rounded-xl border border-white/10 bg-paper-elevation1 overflow-x-auto">
          <table class="rw-data-table w-full text-left text-[12px] tabular-nums">
            <thead>
              <tr>
                <th>收藏</th>
                <th>游戏日期</th>
                <th>结果</th>
                <th>格式</th>
                <th>底池类型</th>
                <th>位置</th>
                <th>手牌</th>
                <th>牌面</th>
                <th>GTO 得分%</th>
                <th>EV 损失</th>
                <th>频率差异%</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {loading && hands.length === 0 ? (
                <tr>
                  <td colSpan={12} class="py-10 text-center text-text-secondary">正在加载已练习手牌…</td>
                </tr>
              ) : hands.length === 0 ? (
                <tr>
                  <td colSpan={12} class="py-10 text-center text-text-secondary">
                    暂无符合条件的已练习手牌。
                  </td>
                </tr>
              ) : (
                hands.map((h, idx) => {
                  const hole = parseCards(h.holeCards)
                  const board = parseCards(h.board)
                  const gMeta = GRADE_META[h.grade] ?? GRADE_META.correct
                  return (
                    <tr key={h.id} data-tst={`practice_hands_table_row_${idx}`}>
                      <td>
                        <button
                          type="button"
                          aria-label={h.starred ? '取消收藏' : '收藏手牌'}
                          class="text-[15px]"
                          style={{ color: h.starred ? 'var(--clr-yellow)' : 'var(--palette-text-secondary)' }}
                          mix={on('click', () => {
                            void toggleStar(h)
                          })}
                        >
                          {h.starred ? '★' : '☆'}
                        </button>
                      </td>
                      <td class="text-text-secondary">{new Date(h.createdAt).toLocaleString('zh-CN')}</td>
                      <td>
                        <span class="inline-flex items-center gap-1.5">
                          <GradeBadgeIcon grade={h.grade} />
                          <span style={{ color: gMeta.textHex }}>{gMeta.label}</span>
                        </span>
                      </td>
                      <td>{h.format}</td>
                      <td>{h.potType}</td>
                      <td class="font-semibold">{h.heroPos}</td>
                      <td>
                        <span class="inline-flex gap-1">
                          {hole.map((c, i) => (
                            <CardMini key={i} rank={c.rank} suit={c.suit} />
                          ))}
                        </span>
                      </td>
                      <td>
                        {board.length ? (
                          <span class="inline-flex gap-1">
                            {board.map((c, i) => (
                              <CardMini key={i} rank={c.rank} suit={c.suit} />
                            ))}
                          </span>
                        ) : (
                          <span class="text-text-secondary">翻前</span>
                        )}
                      </td>
                      <td class="font-semibold text-primary-main">{h.gtoScore.toFixed(1)}%</td>
                      <td>
                        <span class={h.evLossBb > 0.1 ? 'text-error-main' : 'text-text-primary'}>
                          {h.evLossBb.toFixed(2)} bb
                        </span>
                        <span class="text-text-secondary ml-1">({h.evLossPotPct.toFixed(1)}%)</span>
                      </td>
                      <td>{h.freqDiffPct.toFixed(1)}%</td>
                      <td>
                        <div class="flex items-center gap-1.5">
                          <button
                            type="button"
                            class="rw-btn rw-btn-sm rw-btn-outline"
                            mix={on('click', () => {
                              selectedHand = h
                              void handle.update().then(() => detailDialog?.showModal())
                            })}
                          >
                            详情
                          </button>
                          <a href={h.spotUrl || '/solutions?strategy_view=strategy'} class="rw-btn rw-btn-sm rw-btn-secondary">
                            在 Study 查看
                          </a>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div class="flex items-center justify-between text-[12px] text-text-secondary">
          <span>第 {currentPage} / {totalPages} 页（共 {total} 手）</span>
          <div class="flex items-center gap-2">
            <select
              aria-label="每页数量"
              value={String(limit)}
              class="rounded border border-white/15 bg-paper-elevation3 px-2 py-1 text-[12px] text-text-primary"
              mix={on('change', (e) => {
                limit = Number(e.currentTarget.value) || 50
                offset = 0
                void loadHands()
              })}
            >
              <option value="50">50 / 页</option>
              <option value="100">100 / 页</option>
              <option value="200">200 / 页</option>
              <option value="500">500 / 页</option>
            </select>
            <button
              type="button"
              class="rw-btn rw-btn-sm rw-btn-outline"
              disabled={offset <= 0}
              mix={on('click', () => {
                offset = Math.max(0, offset - limit)
                void loadHands()
              })}
            >
              上一页
            </button>
            <button
              type="button"
              class="rw-btn rw-btn-sm rw-btn-outline"
              disabled={offset + limit >= total}
              mix={on('click', () => {
                offset = offset + limit
                void loadHands()
              })}
            >
              下一页
            </button>
          </div>
        </div>

        {/* Hand Detail Modal */}
        <dialog
          class="rw-dialog"
          aria-label="练习手牌详情"
          mix={[
            attrs({ closedby: 'any' } as Record<string, string>),
            ref((el) => {
              detailDialog = el
            }),
            on('close', () => {
              if (selectedHand !== null) {
                selectedHand = null
                void handle.update()
              }
            }),
            on('click', (e) => {
              handleDialogBackdropClick(e, () => closeTopLayerDialog(detailDialog))
            }),
          ]}
        >
          {selectedHand ? (
            <div class="w-[min(580px,94vw)] p-5 flex flex-col gap-4">
              <div class="flex items-center justify-between">
                <div class="flex items-center gap-2">
                  <GradeBadgeIcon grade={selectedHand.grade} />
                  <h2 class="text-[18px] font-bold">
                    {GRADE_META[selectedHand.grade]?.label ?? selectedHand.grade} · {selectedHand.potType} · {selectedHand.heroPos}
                  </h2>
                </div>
                <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => closeTopLayerDialog(detailDialog))}>
                  ✕
                </button>
              </div>

              <div class="flex items-center justify-between flex-wrap gap-3 rounded-lg bg-paper-elevation3 p-3">
                <div class="flex items-center gap-2">
                  <span class="text-[12px] text-text-secondary">起手牌</span>
                  {parseCards(selectedHand.holeCards).map((c, i) => (
                    <CardMini key={i} rank={c.rank} suit={c.suit} tall />
                  ))}
                </div>
                <div class="flex items-center gap-2">
                  <span class="text-[12px] text-text-secondary">公共牌</span>
                  {parseCards(selectedHand.board).length > 0 ? (
                    parseCards(selectedHand.board).map((c, i) => <CardMini key={i} rank={c.rank} suit={c.suit} tall />)
                  ) : (
                    <span class="text-[12px] text-text-secondary">翻前场景</span>
                  )}
                </div>
              </div>

              <div class="grid grid-cols-3 gap-2 text-[12px] tabular-nums">
                <div class="rw-surface-2 p-3">
                  <div class="text-text-secondary text-[11px]">GTO 得分</div>
                  <strong class="text-[16px] text-primary-main">{selectedHand.gtoScore.toFixed(1)}%</strong>
                </div>
                <div class="rw-surface-2 p-3">
                  <div class="text-text-secondary text-[11px]">EV 损失</div>
                  <strong class="text-[16px] text-error-main">{selectedHand.evLossBb.toFixed(2)} bb ({selectedHand.evLossPotPct.toFixed(1)}%)</strong>
                </div>
                <div class="rw-surface-2 p-3">
                  <div class="text-text-secondary text-[11px]">频率差异</div>
                  <strong class="text-[16px]">{selectedHand.freqDiffPct.toFixed(1)}%</strong>
                </div>
              </div>

              <div class="flex flex-col gap-1.5">
                <div class="text-[12px] font-semibold text-text-secondary">行动轨迹</div>
                <div class="max-h-[180px] overflow-y-auto flex flex-col gap-1 text-[12px]">
                  {(() => {
                    let parsed: Array<{ street?: string; actor?: string; label?: string; code?: string; potBb?: number; isHero?: boolean }> = []
                    try {
                      parsed = JSON.parse(selectedHand.actionsJson || '[]')
                    } catch {}
                    if (!Array.isArray(parsed) || parsed.length === 0) {
                      return <div class="text-text-secondary">未记录逐手行动明细</div>
                    }
                    return parsed.map((step, i) => (
                      <div
                        key={i}
                        class="grid grid-cols-[120px_minmax(0,1fr)_auto] items-center gap-3 rounded bg-paper-elevation2 px-3 py-1.5"
                      >
                        <span class="truncate">
                          <strong class={step.isHero ? 'text-primary-main' : 'text-text-primary'}>
                            {step.actor ?? (step.isHero ? selectedHand!.heroPos : 'Villain')}
                          </strong>{' '}
                          <span class="text-text-secondary">({step.street ?? 'spot'})</span>
                        </span>
                        <span class="font-medium text-left">{step.label ?? step.code}</span>
                        {step.potBb ? (
                          <span class="text-text-secondary text-right tabular-nums">底池 {step.potBb} bb</span>
                        ) : (
                          <span />
                        )}
                      </div>
                    ))
                  })()}
                </div>
              </div>

              <div class="flex justify-end gap-2 pt-2 border-t border-white/10">
                <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', () => closeTopLayerDialog(detailDialog))}>
                  关闭
                </button>
                <a href={selectedHand.spotUrl || '/solutions?strategy_view=strategy'} class="rw-btn rw-btn-md rw-btn-primary">
                  在 Study 查看
                </a>
              </div>
            </div>
          ) : null}
        </dialog>
      </section>
    )
  }
}
