import { on } from 'remix/component'
import type { Handle } from 'remix/component'

import { CardMini, GradeBadgeIcon, parseCards } from '../../../ui/public/icons.tsx'
import { apiListPracticeHands, apiListSessions, apiTogglePracticeHandStar } from './practice-api.ts'
import { formatShortId, parseHandTurns, PracticeHandDetailDialog } from './practice-hand-detail.tsx'
import { GRADE_META, SEAT_POSITIONS, type PracticeHandItem, type PracticeSessionItem, type PracticeSub } from './practice-types.ts'

export function PracticeHandsView(handle: Handle<{
  initialQuery?: string
  onNavigate?: (sub: PracticeSub, query?: string, sessionId?: string) => void
}>) {
  let hands: PracticeHandItem[] = []
  let sessionsById: Record<string, PracticeSessionItem> = {}
  let total = 0
  let potType = 'any'
  let format = 'any'
  let heroPos = 'any'
  let gradeFilter = 'any'
  let starredOnly = false
  let handSearch = ''
  let sessionIdFilter = ''
  let pendingDeepLinkHandId = ''
  let pendingDeepLinkTurn = 0
  let limit = 50
  let offset = 0
  let loading = true
  let error = ''
  let selectedHand: PracticeHandItem | null = null
  let selectedTurnIdx = 0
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
    pendingDeepLinkHandId = q.get('handId') ?? ''
    const t = Number(q.get('turn'))
    pendingDeepLinkTurn = Number.isInteger(t) && t >= 0 ? t : 0
  }

  const openSessionDetail = (sessionId: string, handId?: string, turnIdx?: number) => {
    const sp = new URLSearchParams()
    if (handId) sp.set('handId', handId)
    if (turnIdx !== undefined) sp.set('turn', String(turnIdx))
    const q = sp.toString()
    if (handle.props.onNavigate) {
      handle.props.onNavigate('sessions', q, sessionId)
    } else if (typeof window !== 'undefined') {
      window.location.assign(`/practice/sessions/${encodeURIComponent(sessionId)}${q ? `?${q}` : ''}`)
    }
  }

  const openHandModal = (hand: PracticeHandItem, turnIdx = 0) => {
    selectedHand = hand
    selectedTurnIdx = Math.max(0, turnIdx)
    void handle.update().then(() => {
      if (detailDialog && !detailDialog.open) detailDialog.showModal()
    })
  }

  const loadHands = async (signal?: AbortSignal) => {
    const seq = ++loadSeq
    loading = true
    void handle.update()
    try {
      const [res, sessionsRes] = await Promise.all([
        apiListPracticeHands({
          sessionId: sessionIdFilter || undefined,
          potType,
          format,
          heroPos,
          grade: gradeFilter,
          starred: starredOnly,
          hand: handSearch,
          limit,
          offset,
        }),
        apiListSessions({ limit: 500 }).catch(() => ({ results: [] as PracticeSessionItem[] })),
      ])
      if (seq !== loadSeq || signal?.aborted || handle.signal.aborted) return
      hands = res.rows
      total = res.total
      if (sessionsRes.results.length > 0) {
        const nextMap: Record<string, PracticeSessionItem> = {}
        for (const s of sessionsRes.results) nextMap[s.id] = s
        sessionsById = nextMap
      }
      error = ''
      if (pendingDeepLinkHandId) {
        const found = hands.find((h) => h.id === pendingDeepLinkHandId)
        const targetTurn = pendingDeepLinkTurn
        pendingDeepLinkHandId = ''
        pendingDeepLinkTurn = 0
        if (found) {
          selectedHand = found
          selectedTurnIdx = targetTurn
          loading = false
          await handle.update()
          if (detailDialog && !detailDialog.open) detailDialog.showModal()
          return
        }
      }
    } catch (err) {
      if (seq !== loadSeq || signal?.aborted || handle.signal.aborted) return
      error = err instanceof Error ? err.message : '加载对局记录失败'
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
    const activeFilterSession = sessionIdFilter ? sessionsById[sessionIdFilter] : undefined
    const selectedIdx = selectedHand ? hands.findIndex((h) => h.id === selectedHand!.id) : -1

    return (
      <section id="practice" data-view="practice" class="rw-study-container mx-auto max-w-[1280px] px-5 py-6 flex flex-col gap-4" aria-label="对局记录">
        {/* Header with Unified Switcher: 对局集 | 全部对局 */}
        <div class="flex items-center justify-between flex-wrap gap-3">
          <div class="flex items-center gap-3 flex-wrap">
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
              <h1 class="font-heading text-[22px] font-bold text-text-primary">对局 · Practiced Hands</h1>
              <p class="text-[12px] text-text-secondary">
                共 {total} 条已记录对局 · 可查看每局的 Turn 序列或直接跳转至所属对局集
              </p>
            </div>
          </div>

          <div class="flex items-center gap-2 flex-wrap">
            <div class="rw-toggle-group" role="tablist" aria-label="对局集与对局视图切换" data-tst="practice-records-switcher">
              <a
                href="/practice/sessions"
                role="tab"
                aria-selected="false"
                data-tst="switch-to-sessions"
                class="rw-toggle-btn"
                aria-pressed="false"
                mix={on('click', (e) => {
                  if (handle.props.onNavigate) {
                    e.preventDefault()
                    handle.props.onNavigate('sessions')
                  }
                })}
              >
                对局集 (Sessions)
              </a>
              <a
                href="/practice/hands"
                role="tab"
                aria-selected="true"
                data-tst="switch-to-hands"
                class="rw-toggle-btn"
                aria-pressed="true"
                mix={on('click', (e) => {
                  e.preventDefault()
                })}
              >
                全部对局 (Hands)
              </a>
            </div>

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
            <option value="HuSng">Hu Sng</option>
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
            aria-label="搜索对局底牌"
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
              class="inline-flex items-center gap-2 rounded-full border border-primary-main/40 bg-primary-main/15 px-3 py-1 text-[11px] font-medium text-primary-main"
            >
              <a
                href={`/practice/sessions/${encodeURIComponent(sessionIdFilter)}`}
                class="hover:underline"
                mix={on('click', (e) => {
                  if (handle.props.onNavigate) {
                    e.preventDefault()
                    openSessionDetail(sessionIdFilter)
                  }
                })}
              >
                所属对局集：{activeFilterSession?.name ?? formatShortId(sessionIdFilter)} ↗
              </a>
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

        {/* Practiced Hands Table (with Session & Turn cross-references) */}
        <div class="rw-data-table-wrap rounded-xl border border-white/10 bg-paper-elevation1 overflow-x-auto">
          <table class="rw-data-table w-full text-left text-[12px] tabular-nums">
            <thead>
              <tr>
                <th>收藏</th>
                <th>日期</th>
                <th>所属对局集</th>
                <th>结果</th>
                <th>格式</th>
                <th>底池类型</th>
                <th>位置</th>
                <th>底牌</th>
                <th>牌面</th>
                <th>Turns</th>
                <th>GTO 得分%</th>
                <th>EV 损失</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {loading && hands.length === 0 ? (
                <tr>
                  <td colSpan={13} class="py-10 text-center text-text-secondary">正在加载对局记录…</td>
                </tr>
              ) : hands.length === 0 ? (
                <tr>
                  <td colSpan={13} class="py-10 text-center text-text-secondary">
                    暂无符合条件的对局记录。
                  </td>
                </tr>
              ) : (
                hands.map((h, idx) => {
                  const hole = parseCards(h.holeCards)
                  const board = parseCards(h.board)
                  const turns = parseHandTurns(h)
                  const gMeta = GRADE_META[h.grade] ?? GRADE_META.correct
                  const parentSession = sessionsById[h.sessionId]
                  const sessionHref = `/practice/sessions/${encodeURIComponent(h.sessionId)}?handId=${encodeURIComponent(h.id)}`
                  return (
                    <tr
                      key={h.id}
                      data-tst={`practice_hands_table_row_${idx}`}
                      class="cursor-pointer transition-colors"
                      mix={on('click', () => openHandModal(h, 0))}
                    >
                      <td>
                        <button
                          type="button"
                          aria-label={h.starred ? '取消收藏' : '收藏对局'}
                          class="text-[15px]"
                          style={{ color: h.starred ? 'var(--clr-yellow)' : 'var(--palette-text-secondary)' }}
                          mix={on('click', (e) => {
                            e.stopPropagation()
                            void toggleStar(h)
                          })}
                        >
                          {h.starred ? '★' : '☆'}
                        </button>
                      </td>
                      <td class="text-text-secondary">{new Date(h.createdAt).toLocaleString('zh-CN')}</td>
                      <td>
                        {h.sessionId ? (
                          <a
                            href={sessionHref}
                            data-tst={`hand_row_session_link_${idx}`}
                            class="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] bg-paper-elevation4 border border-white/10 text-primary-main hover:border-primary-main/60 max-w-[160px] truncate"
                            title={parentSession?.name ?? h.sessionId}
                            mix={on('click', (e) => {
                              e.stopPropagation()
                              if (handle.props.onNavigate) {
                                e.preventDefault()
                                openSessionDetail(h.sessionId, h.id, 0)
                              }
                            })}
                          >
                            {parentSession?.name ?? formatShortId(h.sessionId)}
                          </a>
                        ) : (
                          <span class="text-text-secondary">—</span>
                        )}
                      </td>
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
                      <td>
                        {turns.length > 0 ? (
                          <div class="flex items-center gap-1 flex-wrap max-w-[180px]">
                            {turns.slice(0, 3).map((t) => (
                              <button
                                key={t.index}
                                type="button"
                                data-tst={`hand_row_turn_pill_${idx}_${t.index}`}
                                class="rounded bg-paper-elevation4 px-1.5 py-0.5 text-[10px] text-text-secondary hover:text-primary-main border border-white/10"
                                mix={on('click', (e) => {
                                  e.stopPropagation()
                                  openHandModal(h, t.index)
                                })}
                              >
                                T{t.index + 1} {t.code || t.label}
                              </button>
                            ))}
                            {turns.length > 3 ? (
                              <span class="text-[10px] text-text-secondary">+{turns.length - 3}</span>
                            ) : null}
                          </div>
                        ) : (
                          <span class="text-text-secondary">—</span>
                        )}
                      </td>
                      <td class="font-semibold text-primary-main">{h.gtoScore.toFixed(1)}%</td>
                      <td>
                        <span class={h.evLossBb > 0.1 ? 'text-error-main' : 'text-text-primary'}>
                          {h.evLossBb.toFixed(2)} bb
                        </span>
                        <span class="text-text-secondary ml-1">({h.evLossPotPct.toFixed(1)}%)</span>
                      </td>
                      <td>
                        <div class="flex items-center gap-1.5">
                          <button
                            type="button"
                            class="rw-btn rw-btn-sm rw-btn-outline"
                            mix={on('click', (e) => {
                              e.stopPropagation()
                              openHandModal(h, 0)
                            })}
                          >
                            对局详情
                          </button>
                          <a
                            href={h.spotUrl || '/solutions?strategy_view=strategy'}
                            class="rw-btn rw-btn-sm rw-btn-secondary"
                            mix={on('click', (e) => {
                              e.stopPropagation()
                            })}
                          >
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
          <span>第 {currentPage} / {totalPages} 页（共 {total} 局）</span>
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

        {/* Shared Hand & Turn Cross-Reference Modal */}
        <PracticeHandDetailDialog
          hand={selectedHand}
          sessionName={selectedHand ? sessionsById[selectedHand.sessionId]?.name : undefined}
          selectedTurnIdx={selectedTurnIdx}
          canPrevHand={selectedIdx > 0}
          canNextHand={selectedIdx >= 0 && selectedIdx < hands.length - 1}
          dialogRef={(el) => {
            detailDialog = el
          }}
          onSelectTurn={(idx) => {
            selectedTurnIdx = idx
            void handle.update()
          }}
          onPrevHand={() => {
            if (selectedIdx > 0) {
              selectedHand = hands[selectedIdx - 1]!
              selectedTurnIdx = 0
              void handle.update()
            }
          }}
          onNextHand={() => {
            if (selectedIdx >= 0 && selectedIdx < hands.length - 1) {
              selectedHand = hands[selectedIdx + 1]!
              selectedTurnIdx = 0
              void handle.update()
            }
          }}
          onClose={() => {
            if (selectedHand !== null) {
              selectedHand = null
              void handle.update()
            }
          }}
          onOpenSession={(sid, hid, turnIdx) => {
            openSessionDetail(sid, hid, turnIdx)
          }}
          onOpenHandInList={(hand, turnIdx) => {
            sessionIdFilter = hand.sessionId
            offset = 0
            selectedHand = hand
            selectedTurnIdx = turnIdx ?? 0
            void loadHands()
          }}
          onNavigate={handle.props.onNavigate}
        />
      </section>
    )
  }
}
