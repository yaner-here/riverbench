import { on } from 'remix/component'
import type { Handle } from 'remix/component'

import { GradeBadgeIcon } from '../../../ui/public/icons.tsx'
import { apiListPracticeHands, apiListSessions, apiToggleSessionStar } from './practice-api.ts'
import { parseHandTurns } from './practice-hand-detail.tsx'
import { GRADE_META, type PracticeHandItem, type PracticeSessionItem, type PracticeSub } from './practice-types.ts'

const SESSION_FORMATS = [
  { id: 'any', label: '任意' },
  { id: 'Cash', label: 'Cash' },
  { id: 'HuSng', label: 'Hu Sng' },
  { id: 'Mtt', label: 'MTT' },
  { id: 'Spins', label: 'Spin & Go' },
  { id: 'Straddle+Ante', label: 'Straddle+Ante' },
  { id: 'Custom', label: '自定义' },
] as const

export function PracticeSessionsView(handle: Handle<{ onNavigate?: (sub: PracticeSub, query?: string, sessionId?: string) => void }>) {
  let sessions: PracticeSessionItem[] = []
  let format = 'any'
  let starredOnly = false
  let pageSize = 50
  let expandedId: string | null = null
  let sessionHandsMap: Record<string, PracticeHandItem[]> = {}
  let loadingHandsId: string | null = null
  let loading = true
  let error = ''
  let loadSeq = 0

  const openSessionDetail = (sessionId: string, query = '') => {
    if (handle.props.onNavigate) {
      handle.props.onNavigate('sessions', query, sessionId)
    } else if (typeof window !== 'undefined') {
      window.location.assign(`/practice/sessions/${encodeURIComponent(sessionId)}${query ? `?${query}` : ''}`)
    }
  }

  const loadHandsForSession = async (sessionId: string) => {
    loadingHandsId = sessionId
    void handle.update()
    try {
      const res = await apiListPracticeHands({ sessionId, limit: 100 })
      if (handle.signal.aborted) return
      sessionHandsMap = { ...sessionHandsMap, [sessionId]: res.rows }
    } catch {
      // ignore transient error
    } finally {
      if (loadingHandsId === sessionId) loadingHandsId = null
      void handle.update()
    }
  }

  const loadSessions = async (signal?: AbortSignal) => {
    const seq = ++loadSeq
    loading = true
    void handle.update()
    try {
      const res = await apiListSessions({ format, starred: starredOnly, limit: pageSize })
      if (seq !== loadSeq || signal?.aborted || handle.signal.aborted) return
      sessions = res.results
      error = ''
    } catch (err) {
      if (seq !== loadSeq || signal?.aborted || handle.signal.aborted) return
      error = err instanceof Error ? err.message : '加载对局集失败'
    } finally {
      if (seq === loadSeq && !signal?.aborted && !handle.signal.aborted) {
        loading = false
        void handle.update()
      }
    }
  }

  handle.queueTask(() => {
    void loadSessions(handle.signal)
    if (typeof window !== 'undefined') {
      window.addEventListener(
        'rwb:practice-updated',
        () => {
          sessionHandsMap = {}
          void loadSessions(handle.signal)
          if (expandedId) void loadHandsForSession(expandedId)
        },
        { signal: handle.signal },
      )
    }
  })

  const toggleStar = async (item: PracticeSessionItem) => {
    const nextStar = !item.starred
    item.starred = nextStar
    void handle.update()
    try {
      await apiToggleSessionStar(item.id, nextStar)
    } catch {
      item.starred = !nextStar
      void handle.update()
    }
  }

  return () => {
    return (
      <section id="practice" data-view="practice" class="rw-study-container mx-auto max-w-[1280px] px-5 py-6 flex flex-col gap-4" aria-label="对局集与对局管理">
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
              <h1 class="font-heading text-[22px] font-bold text-text-primary">对局集 · Sessions</h1>
              <p class="text-[12px] text-text-secondary">
                多个 Turn 构成一局（对局），多个对局构成一个对局集（Session），支持三者互相跳转引用
              </p>
            </div>
          </div>

          <div class="flex items-center gap-2 flex-wrap">
            <div class="rw-toggle-group" role="tablist" aria-label="对局集与对局视图切换" data-tst="practice-records-switcher">
              <a
                href="/practice/sessions"
                role="tab"
                aria-selected="true"
                data-tst="switch-to-sessions"
                class="rw-toggle-btn"
                aria-pressed="true"
                mix={on('click', (e) => {
                  e.preventDefault()
                })}
              >
                对局集 (Sessions)
              </a>
              <a
                href="/practice/hands"
                role="tab"
                aria-selected="false"
                data-tst="switch-to-hands"
                class="rw-toggle-btn"
                aria-pressed="false"
                mix={on('click', (e) => {
                  if (handle.props.onNavigate) {
                    e.preventDefault()
                    handle.props.onNavigate('hands')
                  }
                })}
              >
                全部对局 (Hands)
              </a>
            </div>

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

        {/* Filter Bar */}
        <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-3 flex items-center justify-between flex-wrap gap-3">
          <div class="flex items-center gap-2 flex-wrap">
            <div class="rw-toggle-group" role="group" aria-label="格式筛选">
              {SESSION_FORMATS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={format === f.id}
                  mix={on('click', () => {
                    format = f.id
                    void loadSessions()
                  })}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              class="rw-filter-pill"
              aria-pressed={starredOnly}
              style={starredOnly ? { borderColor: 'var(--clr-yellow)', color: 'var(--clr-yellow)' } : undefined}
              mix={on('click', () => {
                starredOnly = !starredOnly
                void loadSessions()
              })}
            >
              <span>{starredOnly ? '★' : '☆'}</span>
              <span>仅显示已收藏</span>
            </button>
          </div>

          <div class="flex items-center gap-2 text-[12px] text-text-secondary">
            <span>每页</span>
            <select
              aria-label="每页显示条数"
              value={String(pageSize)}
              class="rounded border border-white/15 bg-paper-elevation3 px-2 py-1 text-[12px] text-text-primary"
              mix={on('change', (e) => {
                pageSize = Number(e.currentTarget.value) || 50
                void loadSessions()
              })}
            >
              <option value="50">50</option>
              <option value="100">100</option>
              <option value="200">200</option>
              <option value="500">500</option>
            </select>
          </div>
        </div>

        {error ? (
          <div role="alert" class="rounded-lg border border-error-main/40 bg-paper-elevation2 px-4 py-2 text-[13px] text-error-main">
            {error}
          </div>
        ) : null}

        {/* Sessions Table */}
        <div class="rw-data-table-wrap rounded-xl border border-white/10 bg-paper-elevation1 overflow-x-auto">
          <table class="rw-data-table w-full text-left text-[12px] tabular-nums">
            <thead>
              <tr>
                <th>收藏</th>
                <th>日期</th>
                <th>对局集名称</th>
                <th>格式</th>
                <th>对局数</th>
                <th>GTO得分%</th>
                <th>EV损失</th>
                <th>平均EV损失</th>
                <th>频率差异%</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {loading && sessions.length === 0 ? (
                <tr>
                  <td colSpan={10} class="py-10 text-center text-text-secondary">正在加载对局集…</td>
                </tr>
              ) : sessions.length === 0 ? (
                <tr>
                  <td colSpan={10} class="py-10 text-center text-text-secondary">
                    暂无符合条件的对局集。前往 <a href="/practice/trainer" class="text-primary-main underline">GTO 训练器</a> 完成并停止一次训练即可在此记录。
                  </td>
                </tr>
              ) : (
                sessions.map((s) => {
                  const isOpen = expandedId === s.id
                  const counts = s.gradingCounts ?? { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 }
                  const totalMoves = Math.max(1, s.movesCount || s.handsCount || 1)
                  const detailHref = `/practice/sessions/${encodeURIComponent(s.id)}`
                  return (
                    <>
                      <tr
                        key={s.id}
                        data-tst={`session-row-${s.id}`}
                        class="cursor-pointer transition-colors"
                        mix={on('click', () => openSessionDetail(s.id))}
                      >
                        <td>
                          <button
                            type="button"
                            aria-label={s.starred ? `取消收藏 ${s.name}` : `收藏 ${s.name}`}
                            class="text-[15px]"
                            style={{ color: s.starred ? 'var(--clr-yellow)' : 'var(--palette-text-secondary)' }}
                            mix={on('click', (e) => {
                              e.stopPropagation()
                              void toggleStar(s)
                            })}
                          >
                            {s.starred ? '★' : '☆'}
                          </button>
                        </td>
                        <td class="text-text-secondary">{new Date(s.createdAt).toLocaleString('zh-CN')}</td>
                        <td class="font-semibold text-text-primary">
                          <a
                            href={detailHref}
                            class="hover:text-primary-main hover:underline"
                            mix={on('click', (e) => {
                              e.stopPropagation()
                              if (handle.props.onNavigate) {
                                e.preventDefault()
                                openSessionDetail(s.id)
                              }
                            })}
                          >
                            {s.name}
                          </a>
                        </td>
                        <td>
                          <span class="inline-flex items-center rounded px-2 py-0.5 text-[11px] bg-paper-elevation4 border border-white/10">
                            {s.format}
                          </span>
                        </td>
                        <td>{s.handsCount}</td>
                        <td class="font-semibold text-primary-main">{s.gtoScoreAvg.toFixed(1)}%</td>
                        <td class="text-error-main">{s.evLossTotal.toFixed(2)} bb</td>
                        <td>{s.evLossAvg.toFixed(2)} bb</td>
                        <td>{s.freqDiffAvg.toFixed(1)}%</td>
                        <td>
                          <div class="flex items-center gap-1.5">
                            <a
                              href={detailHref}
                              data-tst={`session-open-link-${s.id}`}
                              class="rw-btn rw-btn-sm rw-btn-primary"
                              mix={on('click', (e) => {
                                e.stopPropagation()
                                if (handle.props.onNavigate) {
                                  e.preventDefault()
                                  openSessionDetail(s.id)
                                }
                              })}
                            >
                              打开对局集 →
                            </a>
                            <button
                              type="button"
                              class="rw-btn rw-btn-sm rw-btn-outline"
                              aria-expanded={isOpen}
                              mix={on('click', (e) => {
                                e.stopPropagation()
                                const nextOpen = isOpen ? null : s.id
                                expandedId = nextOpen
                                if (nextOpen && !sessionHandsMap[nextOpen]) {
                                  void loadHandsForSession(nextOpen)
                                } else {
                                  void handle.update()
                                }
                              })}
                            >
                              {isOpen ? '收起 ▴' : '预览对局 ▾'}
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isOpen ? (
                        <tr key={`${s.id}-detail`}>
                          <td colSpan={10} class="bg-paper-elevation2 p-4">
                            <div class="flex flex-col gap-3">
                              <div class="rw-grade-bar h-2.5 rounded-full overflow-hidden flex gap-0.5 bg-paper-elevation4">
                                <span style={{ width: `${(counts.best / totalMoves) * 100}%`, background: 'var(--app-clr-best_move)' }} />
                                <span style={{ width: `${(counts.correct / totalMoves) * 100}%`, background: 'var(--app-clr-correct_move)' }} />
                                <span style={{ width: `${(counts.inaccuracy / totalMoves) * 100}%`, background: 'var(--app-clr-inaccuracy)' }} />
                                <span style={{ width: `${(counts.mistake / totalMoves) * 100}%`, background: 'var(--app-clr-mistake)' }} />
                                <span style={{ width: `${(counts.blunder / totalMoves) * 100}%`, background: 'var(--app-clr-blunder)' }} />
                              </div>
                              <div class="flex flex-wrap gap-4 text-[12px]">
                                {(['best', 'correct', 'inaccuracy', 'mistake', 'blunder'] as const).map((g) => (
                                  <span key={g} class="inline-flex items-center gap-1.5">
                                    <GradeBadgeIcon grade={g} />
                                    <span>{GRADE_META[g].label}</span>
                                    <strong style={{ color: GRADE_META[g].textHex }}>{counts[g] ?? 0}</strong>
                                  </span>
                                ))}
                                <span class="ml-auto text-text-secondary">
                                  共 {s.movesCount} 次决策 · 失误/严重失误 {s.mistakesCount} 次
                                </span>
                              </div>
                              <div class="border-t border-white/10 pt-2.5 flex flex-col gap-2">
                                <div class="flex items-center justify-between flex-wrap gap-2 text-[12px]">
                                  <span class="font-medium text-text-secondary">
                                    包含的对局与 Turn 明细 ({sessionHandsMap[s.id]?.length ?? s.handsCount} 局)
                                  </span>
                                  <div class="flex items-center gap-3">
                                    <a
                                      href={detailHref}
                                      data-tst={`session-drawer-open-link-${s.id}`}
                                      class="text-primary-main hover:underline font-medium"
                                      mix={on('click', (e) => {
                                        if (handle.props.onNavigate) {
                                          e.preventDefault()
                                          openSessionDetail(s.id)
                                        }
                                      })}
                                    >
                                      打开完整对局集 →
                                    </a>
                                    <a
                                      href={`/practice/hands?sessionId=${encodeURIComponent(s.id)}`}
                                      data-tst={`session-hands-link-${s.id}`}
                                      class="text-text-secondary hover:text-primary-main hover:underline font-medium"
                                      mix={on('click', (e) => {
                                        if (handle.props.onNavigate) {
                                          e.preventDefault()
                                          handle.props.onNavigate('hands', `sessionId=${encodeURIComponent(s.id)}`)
                                        }
                                      })}
                                    >
                                      在全部对局视图筛选本集 →
                                    </a>
                                  </div>
                                </div>
                                {loadingHandsId === s.id && !sessionHandsMap[s.id] ? (
                                  <div class="text-[11px] text-text-secondary py-2">正在加载本对局集的对局明细…</div>
                                ) : (sessionHandsMap[s.id]?.length ?? 0) === 0 ? (
                                  <div class="text-[11px] text-text-secondary py-1">本对局集暂无关联对局记录。</div>
                                ) : (
                                  <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                                    {(sessionHandsMap[s.id] ?? []).slice(0, 12).map((h) => {
                                      const gMeta = GRADE_META[h.grade] ?? GRADE_META.correct
                                      const turns = parseHandTurns(h)
                                      return (
                                        <div
                                          key={h.id}
                                          class="rounded-md border border-white/10 bg-paper-elevation3 px-2.5 py-2 flex flex-col gap-1.5 text-[11px]"
                                        >
                                          <div class="flex items-center justify-between gap-2">
                                            <a
                                              href={`${detailHref}?handId=${encodeURIComponent(h.id)}`}
                                              class="inline-flex items-center gap-1.5 min-w-0 hover:text-primary-main"
                                              mix={on('click', (e) => {
                                                if (handle.props.onNavigate) {
                                                  e.preventDefault()
                                                  openSessionDetail(s.id, `handId=${encodeURIComponent(h.id)}`)
                                                }
                                              })}
                                            >
                                              <GradeBadgeIcon grade={h.grade} />
                                              <strong class="text-text-primary">{h.holeCards}</strong>
                                              <span class="text-text-secondary truncate">
                                                {h.heroPos} · {h.potType} {h.board ? `· ${h.board}` : ''}
                                              </span>
                                            </a>
                                            <span class="shrink-0 tabular-nums font-medium" style={{ color: gMeta.textHex }}>
                                              {h.gtoScore.toFixed(0)}% ({h.evLossBb.toFixed(2)} bb)
                                            </span>
                                          </div>
                                          {turns.length > 0 ? (
                                            <div class="flex items-center gap-1 flex-wrap">
                                              {turns.slice(0, 4).map((t) => (
                                                <a
                                                  key={t.index}
                                                  href={`${detailHref}?handId=${encodeURIComponent(h.id)}&turn=${t.index}`}
                                                  class="rounded bg-paper-elevation4 px-1.5 py-0.5 text-[10px] text-text-secondary hover:text-primary-main border border-white/5"
                                                  mix={on('click', (e) => {
                                                    if (handle.props.onNavigate) {
                                                      e.preventDefault()
                                                      openSessionDetail(s.id, `handId=${encodeURIComponent(h.id)}&turn=${t.index}`)
                                                    }
                                                  })}
                                                >
                                                  T{t.index + 1} {t.code || t.label}
                                                </a>
                                              ))}
                                              {turns.length > 4 ? (
                                                <span class="text-[10px] text-text-secondary">+{turns.length - 4}</span>
                                              ) : null}
                                            </div>
                                          ) : null}
                                        </div>
                                      )
                                    })}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    )
  }
}
