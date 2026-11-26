import { attrs, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../ui/public/dialog-utils.ts'
import { CardMini, GradeBadgeIcon, parseCards, type GradeKind } from '../../../ui/public/icons.tsx'
import {
  apiListPracticeHands,
  apiListSessions,
  apiPatchSession,
  apiTogglePracticeHandStar,
  apiToggleSessionStar,
} from './practice-api.ts'
import {
  GRADE_META,
  SEAT_POSITIONS,
  type PracticeHandItem,
  type PracticeSessionItem,
  type PracticeSub,
} from './practice-types.ts'

const GRADE_ORDER = ['best', 'correct', 'inaccuracy', 'mistake', 'blunder'] as const

const GRADE_TEXT_CLASSES: Record<GradeKind, string> = {
  best: 'text-[var(--app-clr-best_move)]',
  correct: 'text-[var(--app-clr-correct_move)]',
  inaccuracy: 'text-[var(--app-clr-inaccuracy)]',
  mistake: 'text-[var(--app-clr-mistake)]',
  blunder: 'text-[var(--app-clr-blunder)]',
}

export const splitSessionCards = parseCards

export function matchesSessionHandSearch(h: PracticeHandItem, query: string): boolean {
  const q = query.trim().toLowerCase().replace(/\s+/g, '')
  if (!q) return true
  const hole = (h.holeCards || '').replace(/\s+/g, '').toLowerCase()
  const board = (h.board || '').replace(/\s+/g, '').toLowerCase()
  if (hole.includes(q) || board.includes(q)) return true
  if (hole.length >= 4) {
    const r1 = hole[0]!
    const s1 = hole[1]!
    const r2 = hole[2]!
    const s2 = hole[3]!
    const suited = s1 === s2
    const patterns = [`${r1}${r2}`, `${r2}${r1}`, `${r1}${r2}${suited ? 's' : 'o'}`, `${r2}${r1}${suited ? 's' : 'o'}`]
    if (patterns.some((p) => p.includes(q))) return true
  }
  return false
}

export function filterSessionHands(
  hands: PracticeHandItem[],
  filters: { grade?: string; heroPos?: string; handSearch?: string; starredOnly?: boolean },
): PracticeHandItem[] {
  return hands.filter((h) => {
    if (filters.grade && filters.grade !== 'any' && h.grade !== filters.grade) return false
    if (filters.heroPos && filters.heroPos !== 'any' && h.heroPos !== filters.heroPos) return false
    if (filters.starredOnly && !h.starred) return false
    if (filters.handSearch && !matchesSessionHandSearch(h, filters.handSearch)) return false
    return true
  })
}

export function PracticeSessionDetailView(handle: Handle<{
  sessionId: string
  onNavigate?: (sub: PracticeSub, query?: string, sessionId?: string) => void
}>) {
  let session: PracticeSessionItem | null = null
  let hands: PracticeHandItem[] = []
  let loading = true
  let notFound = false
  let error = ''
  let statusMsg = ''

  let titleDraft = ''
  let savingRename = false
  let lastLoadedSessionId = handle.props.sessionId

  let gradeFilter = 'any'
  let heroPosFilter = 'any'
  let handSearch = ''
  let starredOnly = false

  let selectedHand: PracticeHandItem | null = null
  let detailDialog: HTMLDialogElement | undefined
  let loadSeq = 0

  const loadDetail = async (targetId: string, signal?: AbortSignal) => {
    const seq = ++loadSeq
    if (!targetId) {
      session = null
      hands = []
      notFound = true
      loading = false
      void handle.update()
      return
    }
    loading = true
    error = ''
    void handle.update()
    try {
      const [sessionsRes, handsRes] = await Promise.all([
        apiListSessions({ limit: 500 }),
        apiListPracticeHands({ sessionId: targetId, limit: 500 }),
      ])
      if (seq !== loadSeq || signal?.aborted || handle.signal.aborted) return
      const found = sessionsRes.results.find((item) => item.id === targetId) ?? null
      const prevId = session?.id ?? ''
      const prevName = session?.name ?? ''
      session = found
      hands = handsRes.rows ?? []
      notFound = !found
      if (found && (prevId !== found.id || !titleDraft || titleDraft === prevName)) {
        titleDraft = found.name
      }
    } catch (err) {
      if (seq !== loadSeq || signal?.aborted || handle.signal.aborted) return
      error = err instanceof Error ? err.message : '加载 Session 详情失败'
    } finally {
      if (seq === loadSeq && !signal?.aborted && !handle.signal.aborted) {
        loading = false
        void handle.update()
      }
    }
  }

  handle.queueTask(() => {
    void loadDetail(handle.props.sessionId, handle.signal)
    if (typeof window !== 'undefined') {
      window.addEventListener(
        'rwb:practice-updated',
        () => {
          void loadDetail(handle.props.sessionId, handle.signal)
        },
        { signal: handle.signal },
      )
    }
  })

  const saveRename = async () => {
    if (!session) return
    const nextName = titleDraft.trim()
    if (!nextName || nextName === session.name) return
    savingRename = true
    error = ''
    statusMsg = ''
    void handle.update()
    try {
      const res = await apiPatchSession(session.id, { name: nextName })
      if (handle.signal.aborted) return
      session = res.session ?? { ...session, name: nextName }
      titleDraft = session.name
      statusMsg = `已重命名为「${session.name}」`
    } catch (err) {
      if (handle.signal.aborted) return
      error = err instanceof Error ? err.message : '保存名称失败'
    } finally {
      savingRename = false
      void handle.update()
    }
  }

  const toggleSessionStar = async () => {
    if (!session) return
    const nextStar = !session.starred
    session.starred = nextStar
    void handle.update()
    try {
      const res = await apiToggleSessionStar(session.id, nextStar)
      if (res.session) session = res.session
    } catch {
      session.starred = !nextStar
      void handle.update()
    }
  }

  const toggleHandStar = async (item: PracticeHandItem) => {
    const nextStar = !item.starred
    item.starred = nextStar
    void handle.update()
    try {
      await apiTogglePracticeHandStar(item.id, nextStar)
    } catch {
      item.starred = !nextStar
      void handle.update()
    }
  }

  const openHandModal = (hand: PracticeHandItem) => {
    selectedHand = hand
    void handle.update().then(() => detailDialog?.showModal())
  }

  const navigateBackToSessions = (e: MouseEvent) => {
    if (handle.props.onNavigate) {
      e.preventDefault()
      handle.props.onNavigate('sessions')
    }
  }

  return () => {
    const currentId = handle.props.sessionId
    if (currentId !== lastLoadedSessionId) {
      lastLoadedSessionId = currentId
      session = null
      hands = []
      notFound = false
      error = ''
      statusMsg = ''
      titleDraft = ''
      selectedHand = null
      gradeFilter = 'any'
      heroPosFilter = 'any'
      handSearch = ''
      starredOnly = false
      handle.queueTask(() => {
        void loadDetail(currentId, handle.signal)
      })
    }

    const filteredHands = filterSessionHands(hands, {
      grade: gradeFilter,
      heroPos: heroPosFilter,
      handSearch,
      starredOnly,
    })

    const counts = session?.gradingCounts ?? { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 }
    const countSum =
      (counts.best ?? 0) +
      (counts.correct ?? 0) +
      (counts.inaccuracy ?? 0) +
      (counts.mistake ?? 0) +
      (counts.blunder ?? 0)
    const totalMoves = Math.max(1, session?.movesCount || countSum || 0)
    const hasMoves = (session?.movesCount ?? 0) > 0 || countSum > 0
    const pct = (n: number) => ((n / totalMoves) * 100).toFixed(1)

    const hasActiveFilter =
      gradeFilter !== 'any' || heroPosFilter !== 'any' || handSearch.trim() !== '' || starredOnly

    const selectedIdx = selectedHand ? filteredHands.findIndex((h) => h.id === selectedHand!.id) : -1

    return (
      <section
        id="practice"
        data-view="practice"
        data-tst="session-detail-view"
        data-session-id={currentId}
        class="rw-study-container mx-auto max-w-[1220px] px-5 py-6 flex flex-col gap-4"
        aria-label="训练场次详情"
      >
        {/* Top Breadcrumb & Actions Bar */}
        <div class="flex items-center justify-between flex-wrap gap-3">
          <div class="flex items-center gap-2.5 flex-wrap">
            <a
              href="/practice/sessions"
              data-tst="session-detail-back-link"
              class="inline-flex items-center gap-1 rounded-md border border-white/10 bg-paper-elevation2 px-2.5 py-1.5 text-[12px] text-text-secondary hover:text-text-primary transition-colors"
              mix={on('click', (e) => navigateBackToSessions(e))}
            >
              ← Sessions
            </a>
            {session ? (
              <>
                <span class="inline-flex items-center rounded px-2 py-0.5 text-[11px] bg-paper-elevation4 border border-white/10 text-text-primary">
                  {session.format}
                </span>
                <span class="text-[12px] text-text-secondary tabular-nums">
                  {new Date(session.createdAt).toLocaleString('zh-CN')}
                </span>
                <button
                  type="button"
                  data-tst="session-detail-star-btn"
                  aria-label={session.starred ? `取消收藏 ${session.name}` : `收藏 ${session.name}`}
                  aria-pressed={session.starred}
                  class={`text-[16px] px-1.5 py-0.5 rounded border border-white/10 bg-paper-elevation2 ${
                    session.starred ? 'text-[var(--clr-yellow)] border-[var(--clr-yellow)]' : 'text-text-secondary hover:text-text-primary'
                  }`}
                  mix={on('click', () => {
                    void toggleSessionStar()
                  })}
                >
                  {session.starred ? '★' : '☆'}
                </button>
              </>
            ) : null}
          </div>

          <div class="flex items-center gap-2 flex-wrap">
            <a
              href={`/practice/hands?sessionId=${encodeURIComponent(currentId)}`}
              data-tst="session-detail-hands-link"
              class="rw-btn rw-btn-md rw-btn-outline"
              mix={on('click', (e) => {
                if (handle.props.onNavigate) {
                  e.preventDefault()
                  handle.props.onNavigate('hands', `sessionId=${encodeURIComponent(currentId)}`)
                }
              })}
            >
              在 Hands 查看全部
            </a>
            <a
              href="/practice/trainer"
              data-tst="session-detail-trainer-link"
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

        {/* Editable Session Header */}
        <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-4 flex flex-col gap-3">
          {session ? (
            <div class="flex items-center justify-between flex-wrap gap-3">
              <div class="flex flex-col gap-1 min-w-0">
                <span class="text-[11px] font-medium text-primary-main">Session · 训练场次详情</span>
                <h1 class="font-heading text-[22px] font-bold text-text-primary truncate" data-tst="session-detail-title">
                  {session.name}
                </h1>
              </div>

              <form
                class="flex items-center gap-2 flex-wrap"
                mix={on('submit', (e) => {
                  e.preventDefault()
                  void saveRename()
                })}
              >
                <input
                  type="text"
                  aria-label="编辑 Session 名称"
                  data-tst="session-rename-input"
                  value={titleDraft}
                  placeholder="输入新的场次名称…"
                  class="rounded-md border border-white/15 bg-paper-elevation3 px-3 py-1.5 text-[13px] text-text-primary min-w-[220px]"
                  mix={on('input', (e) => {
                    titleDraft = e.currentTarget.value
                    void handle.update()
                  })}
                />
                <button
                  type="submit"
                  data-tst="session-rename-save"
                  class="rw-btn rw-btn-md rw-btn-outline"
                  disabled={savingRename || !titleDraft.trim() || titleDraft.trim() === session.name}
                >
                  {savingRename ? '保存中…' : '保存名称'}
                </button>
              </form>
            </div>
          ) : (
            <div class="flex items-center justify-between flex-wrap gap-3">
              <div>
                <span class="text-[11px] font-medium text-primary-main">Session · 训练场次详情</span>
                <h1 class="font-heading text-[22px] font-bold text-text-primary" data-tst="session-detail-title">
                  {loading ? `正在加载场次 ${currentId}…` : `场次未找到 (${currentId})`}
                </h1>
              </div>
            </div>
          )}

          {statusMsg ? (
            <div role="status" class="rounded-lg border border-primary-main/30 bg-paper-elevation2 px-3 py-2 text-[12px] text-primary-main">
              {statusMsg}
            </div>
          ) : null}

          {error ? (
            <div role="alert" class="rounded-lg border border-error-main/40 bg-paper-elevation2 px-3 py-2 text-[12px] text-error-main">
              {error}
            </div>
          ) : null}
        </div>

        {/* Loading or Not Found States */}
        {loading && !session ? (
          <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-8 text-center text-[13px] text-text-secondary">
            正在加载本场训练数据与逐手明细…
          </div>
        ) : notFound || !session ? (
          <div
            data-tst="session-detail-not-found"
            class="rw-surface rounded-xl border border-dashed border-white/15 bg-paper-elevation1 p-8 flex flex-col items-center gap-3 text-center"
          >
            <h2 class="font-heading text-[18px] font-semibold text-text-primary">未找到该训练场次</h2>
            <p class="text-[13px] text-text-secondary max-w-[460px]">
              场次 ID「{currentId}」不存在或尚未同步到当前账户记录。你可以返回 Sessions 列表选择其他已保存场次，或开启一轮新训练。
            </p>
            <div class="flex items-center gap-2.5 pt-2">
              <a
                href="/practice/sessions"
                class="rw-btn rw-btn-md rw-btn-primary"
                mix={on('click', (e) => navigateBackToSessions(e))}
              >
                ← 返回 Sessions 列表
              </a>
              <a
                href="/practice/trainer"
                class="rw-btn rw-btn-md rw-btn-outline"
                mix={on('click', (e) => {
                  if (handle.props.onNavigate) {
                    e.preventDefault()
                    handle.props.onNavigate('trainer')
                  }
                })}
              >
                前往训练器
              </a>
            </div>
          </div>
        ) : (
          <>
            {/* 7 KPI Summary Cards + 5-Level Grading Bar */}
            <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-4 flex flex-col gap-4">
              <div class="flex flex-wrap gap-3 tabular-nums" data-tst="session-detail-kpis">
                <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
                  <div class="text-[11px] text-text-secondary">手牌数</div>
                  <div class="font-heading text-[20px] font-bold text-text-primary mt-0.5">{session.handsCount}</div>
                </div>
                <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
                  <div class="text-[11px] text-text-secondary">决策数</div>
                  <div class="font-heading text-[20px] font-bold text-text-primary mt-0.5">{session.movesCount}</div>
                </div>
                <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
                  <div class="text-[11px] text-text-secondary">错误数</div>
                  <div class="font-heading text-[20px] font-bold text-error-main mt-0.5">{session.mistakesCount}</div>
                </div>
                <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
                  <div class="text-[11px] text-text-secondary">GTO 得分%</div>
                  <div class="font-heading text-[20px] font-bold text-primary-main mt-0.5">
                    {session.gtoScoreAvg.toFixed(1)}%
                  </div>
                </div>
                <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
                  <div class="text-[11px] text-text-secondary">总 EV 损失</div>
                  <div class="font-heading text-[20px] font-bold text-error-main mt-0.5">
                    {session.evLossTotal.toFixed(2)} bb
                  </div>
                </div>
                <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
                  <div class="text-[11px] text-text-secondary">平均 EV 损失</div>
                  <div class="font-heading text-[20px] font-bold text-text-primary mt-0.5">
                    {session.evLossAvg.toFixed(2)} bb
                  </div>
                </div>
                <div class="rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5">
                  <div class="text-[11px] text-text-secondary">频率差异%</div>
                  <div class="font-heading text-[20px] font-bold text-text-primary mt-0.5">
                    {session.freqDiffAvg.toFixed(1)}%
                  </div>
                </div>
              </div>

              <div class="flex flex-col gap-2.5">
                <div class="flex items-center justify-between text-[12px]">
                  <span class="font-semibold text-text-primary">5 级决策评分分布</span>
                  <span class="text-text-secondary tabular-nums">共 {session.movesCount} 次决策</span>
                </div>
                <div
                  class="rw-grade-bar h-3 rounded-full overflow-hidden flex gap-0.5 bg-paper-elevation4"
                  aria-label="5 级评分进度条"
                >
                  {hasMoves ? (
                    <>
                      <span
                        style={{ width: `${pct(counts.best ?? 0)}%`, background: 'var(--app-clr-best_move)' }}
                        title={`最佳移动 ${counts.best ?? 0}`}
                      />
                      <span
                        style={{ width: `${pct(counts.correct ?? 0)}%`, background: 'var(--app-clr-correct_move)' }}
                        title={`正确 ${counts.correct ?? 0}`}
                      />
                      <span
                        style={{ width: `${pct(counts.inaccuracy ?? 0)}%`, background: 'var(--app-clr-inaccuracy)' }}
                        title={`不准确 ${counts.inaccuracy ?? 0}`}
                      />
                      <span
                        style={{ width: `${pct(counts.mistake ?? 0)}%`, background: 'var(--app-clr-mistake)' }}
                        title={`错误 ${counts.mistake ?? 0}`}
                      />
                      <span
                        style={{ width: `${pct(counts.blunder ?? 0)}%`, background: 'var(--app-clr-blunder)' }}
                        title={`巨大错误 ${counts.blunder ?? 0}`}
                      />
                    </>
                  ) : (
                    <span class="w-full bg-white/[0.06]" />
                  )}
                </div>
                <div class="grid grid-cols-2 sm:grid-cols-5 gap-2 tabular-nums">
                  {GRADE_ORDER.map((g) => (
                    <div key={g} class="rw-surface-2 rounded-lg p-2.5 flex items-center justify-between gap-2 text-[12px]">
                      <span class="inline-flex items-center gap-1.5">
                        <GradeBadgeIcon grade={g} />
                        <span>{GRADE_META[g].label}</span>
                      </span>
                      <strong class={GRADE_TEXT_CLASSES[g]}>
                        {counts[g] ?? 0} ({hasMoves ? pct(counts[g] ?? 0) : '0.0'}%)
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* In-Session Filter Controls */}
            <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-3 flex flex-wrap items-center justify-between gap-2.5">
              <div class="flex flex-wrap items-center gap-2.5">
                <select
                  aria-label="评分等级筛选"
                  data-tst="session-detail-grade-filter"
                  value={gradeFilter}
                  class="rounded-md border border-white/15 bg-paper-elevation3 px-2.5 py-1.5 text-[12px] text-text-primary"
                  mix={on('change', (e) => {
                    gradeFilter = e.currentTarget.value
                    void handle.update()
                  })}
                >
                  <option value="any">评分: 全部</option>
                  <option value="best">最佳移动</option>
                  <option value="correct">正确</option>
                  <option value="inaccuracy">不准确</option>
                  <option value="mistake">错误</option>
                  <option value="blunder">巨大错误</option>
                </select>

                <select
                  aria-label="Hero 位置筛选"
                  data-tst="session-detail-pos-filter"
                  value={heroPosFilter}
                  class="rounded-md border border-white/15 bg-paper-elevation3 px-2.5 py-1.5 text-[12px] text-text-primary"
                  mix={on('change', (e) => {
                    heroPosFilter = e.currentTarget.value
                    void handle.update()
                  })}
                >
                  <option value="any">位置: 全部</option>
                  {SEAT_POSITIONS.map((pos) => (
                    <option key={pos} value={pos}>
                      {pos}
                    </option>
                  ))}
                </select>

                <input
                  type="search"
                  aria-label="搜索手牌"
                  data-tst="session-detail-hand-search"
                  placeholder="搜索底牌如 AsKd / AK…"
                  value={handSearch}
                  class="rounded-md border border-white/15 bg-paper-elevation3 px-3 py-1.5 text-[12px] text-text-primary min-w-[165px]"
                  mix={on('input', (e) => {
                    handSearch = e.currentTarget.value
                    void handle.update()
                  })}
                />

                <button
                  type="button"
                  data-tst="session-detail-starred-only"
                  class={`rw-filter-pill ${starredOnly ? 'border-[var(--clr-yellow)] text-[var(--clr-yellow)]' : ''}`}
                  aria-pressed={starredOnly}
                  mix={on('click', () => {
                    starredOnly = !starredOnly
                    void handle.update()
                  })}
                >
                  <span>{starredOnly ? '★' : '☆'}</span>
                  <span>仅收藏</span>
                </button>

                {hasActiveFilter ? (
                  <button
                    type="button"
                    data-tst="session-detail-clear-filters"
                    class="rw-btn rw-btn-sm rw-btn-outline"
                    mix={on('click', () => {
                      gradeFilter = 'any'
                      heroPosFilter = 'any'
                      handSearch = ''
                      starredOnly = false
                      void handle.update()
                    })}
                  >
                    清除筛选
                  </button>
                ) : null}
              </div>

              <span class="text-[12px] text-text-secondary tabular-nums">
                显示 {filteredHands.length} / {hands.length} 手
              </span>
            </div>

            {/* Complete Session Hands Table */}
            <div class="rw-data-table-wrap rounded-xl border border-white/10 bg-paper-elevation1 overflow-x-auto">
              <table class="rw-data-table w-full text-left text-[12px] tabular-nums">
                <thead>
                  <tr>
                    <th>收藏</th>
                    <th>时间</th>
                    <th>结果</th>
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
                  {filteredHands.length === 0 ? (
                    <tr>
                      <td colSpan={11} class="py-10 text-center text-text-secondary">
                        {hands.length === 0 ? (
                          <>
                            本 Session 暂无关联逐手记录。前往{' '}
                            <a href="/practice/trainer" class="text-primary-main underline">
                              GTO 训练器
                            </a>{' '}
                            继续训练即可自动归档每手回放。
                          </>
                        ) : (
                          '没有符合当前筛选条件的本场手牌。'
                        )}
                      </td>
                    </tr>
                  ) : (
                    filteredHands.map((h, idx) => {
                      const hole = splitSessionCards(h.holeCards)
                      const board = splitSessionCards(h.board)
                      const gMeta = GRADE_META[h.grade] ?? GRADE_META.correct
                      const gradeCls = GRADE_TEXT_CLASSES[h.grade] ?? 'text-text-primary'
                      return (
                        <tr
                          key={h.id}
                          data-tst={`session_detail_hand_row_${idx}`}
                          class="cursor-pointer transition-colors"
                          mix={on('click', () => openHandModal(h))}
                        >
                          <td>
                            <button
                              type="button"
                              aria-label={h.starred ? '取消收藏' : '收藏手牌'}
                              class={`text-[15px] ${h.starred ? 'text-[var(--clr-yellow)]' : 'text-text-secondary'}`}
                              mix={on('click', (e) => {
                                e.stopPropagation()
                                void toggleHandStar(h)
                              })}
                            >
                              {h.starred ? '★' : '☆'}
                            </button>
                          </td>
                          <td class="text-text-secondary">{new Date(h.createdAt).toLocaleString('zh-CN')}</td>
                          <td>
                            <span class="inline-flex items-center gap-1.5">
                              <GradeBadgeIcon grade={h.grade} />
                              <span class={gradeCls}>{gMeta.label}</span>
                            </span>
                          </td>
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
                            {board.length > 0 ? (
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
                                mix={on('click', (e) => {
                                  e.stopPropagation()
                                  openHandModal(h)
                                })}
                              >
                                详情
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
          </>
        )}

        {/* Hand Replay Modal */}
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
                  {splitSessionCards(selectedHand.holeCards).map((c, i) => (
                    <CardMini key={i} rank={c.rank} suit={c.suit} tall />
                  ))}
                </div>
                <div class="flex items-center gap-2">
                  <span class="text-[12px] text-text-secondary">公共牌</span>
                  {splitSessionCards(selectedHand.board).length > 0 ? (
                    splitSessionCards(selectedHand.board).map((c, i) => <CardMini key={i} rank={c.rank} suit={c.suit} tall />)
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
                  <strong class="text-[16px] text-error-main">
                    {selectedHand.evLossBb.toFixed(2)} bb ({selectedHand.evLossPotPct.toFixed(1)}%)
                  </strong>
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
                    let parsed: Array<{
                      street?: string
                      actor?: string
                      label?: string
                      code?: string
                      potBb?: number
                      isHero?: boolean
                      grade?: GradeKind
                      evLossBb?: number
                    }> = []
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

              <div class="flex items-center justify-between flex-wrap gap-2 pt-2 border-t border-white/10">
                <div class="flex items-center gap-1.5">
                  <button
                    type="button"
                    class="rw-btn rw-btn-sm rw-btn-outline"
                    disabled={selectedIdx <= 0}
                    mix={on('click', () => {
                      if (selectedIdx > 0) {
                        selectedHand = filteredHands[selectedIdx - 1]!
                        void handle.update()
                      }
                    })}
                  >
                    ← 上一手
                  </button>
                  <button
                    type="button"
                    class="rw-btn rw-btn-sm rw-btn-outline"
                    disabled={selectedIdx < 0 || selectedIdx >= filteredHands.length - 1}
                    mix={on('click', () => {
                      if (selectedIdx >= 0 && selectedIdx < filteredHands.length - 1) {
                        selectedHand = filteredHands[selectedIdx + 1]!
                        void handle.update()
                      }
                    })}
                  >
                    下一手 →
                  </button>
                </div>
                <div class="flex items-center gap-2">
                  <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', () => closeTopLayerDialog(detailDialog))}>
                    关闭
                  </button>
                  <a href={selectedHand.spotUrl || '/solutions?strategy_view=strategy'} class="rw-btn rw-btn-md rw-btn-primary">
                    在 Study 查看
                  </a>
                </div>
              </div>
            </div>
          ) : null}
        </dialog>
      </section>
    )
  }
}
