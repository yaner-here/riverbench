import { on } from 'remix/component'
import type { Handle } from 'remix/component'

import { GradeBadgeIcon } from '../../../ui/public/icons.tsx'
import { apiListPracticeHands, apiListSessions, apiToggleSessionStar } from './practice-api.ts'
import { GRADE_META, type PracticeHandItem, type PracticeSessionItem, type PracticeSub } from './practice-types.ts'

const SESSION_FORMATS = [
  { id: 'any', label: '任意' },
  { id: 'Cash', label: 'Cash' },
  { id: 'HuSng', label: 'Hu SnG' },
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

  const openSessionDetail = (sessionId: string) => {
    if (handle.props.onNavigate) {
      handle.props.onNavigate('sessions', '', sessionId)
    } else if (typeof window !== 'undefined') {
      window.location.assign(`/practice/sessions/${encodeURIComponent(sessionId)}`)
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
      error = err instanceof Error ? err.message : '加载 Sessions 失败'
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
        'workbench:practice-updated',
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
      <section id="practice" data-view="practice" class="rw-study-container mx-auto max-w-[1220px] px-5 py-6 flex flex-col gap-4" aria-label="练习过的 Session">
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
              <h1 class="font-heading text-[22px] font-bold text-text-primary">Sessions · 训练场次</h1>
              <p class="text-[12px] text-text-secondary">
                回顾每次停止保存的训练场次、得分与 5 级决策分布
              </p>
            </div>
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
                <th>游戏日期</th>
                <th>名字</th>
                <th>格式</th>
                <th>手牌</th>
                <th>Workbench得分%</th>
                <th>EV损失</th>
                <th>平均EV损失</th>
                <th>频率差异%</th>
                <th>明细</th>
              </tr>
            </thead>
            <tbody>
              {loading && sessions.length === 0 ? (
                <tr>
                  <td colSpan={10} class="py-10 text-center text-text-secondary">正在加载 Sessions…</td>
                </tr>
              ) : sessions.length === 0 ? (
                <tr>
                  <td colSpan={10} class="py-10 text-center text-text-secondary">
                    暂无符合条件的训练 Session。前往 <a href="/practice/trainer" class="text-primary-main underline">GTO 训练器</a> 完成并停止一次训练即可在此记录。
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
                              打开完整场次 →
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
                              {isOpen ? '收起 ▴' : '详情 ▾'}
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
                                    本场已保存手牌明细 ({(sessionHandsMap[s.id]?.length ?? s.handsCount)})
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
                                      打开完整场次 →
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
                                      在 Hands 中查看本场手牌 →
                                    </a>
                                  </div>
                                </div>
                                {loadingHandsId === s.id && !sessionHandsMap[s.id] ? (
                                  <div class="text-[11px] text-text-secondary py-2">正在加载本场手牌明细…</div>
                                ) : (sessionHandsMap[s.id]?.length ?? 0) === 0 ? (
                                  <div class="text-[11px] text-text-secondary py-1">本 Session 暂无关联逐手记录。</div>
                                ) : (
                                  <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                                    {(sessionHandsMap[s.id] ?? []).slice(0, 12).map((h) => {
                                      const gMeta = GRADE_META[h.grade] ?? GRADE_META.correct
                                      return (
                                        <div
                                          key={h.id}
                                          class="rounded-md border border-white/10 bg-paper-elevation3 px-2.5 py-2 flex items-center justify-between gap-2 text-[11px]"
                                        >
                                          <span class="inline-flex items-center gap-1.5 min-w-0">
                                            <GradeBadgeIcon grade={h.grade} />
                                            <strong class="text-text-primary">{h.holeCards}</strong>
                                            <span class="text-text-secondary truncate">
                                              {h.heroPos} · {h.potType} {h.board ? `· ${h.board}` : ''}
                                            </span>
                                          </span>
                                          <span class="shrink-0 tabular-nums font-medium" style={{ color: gMeta.textHex }}>
                                            {h.gtoScore.toFixed(0)}% ({h.evLossBb.toFixed(2)} bb)
                                          </span>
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
