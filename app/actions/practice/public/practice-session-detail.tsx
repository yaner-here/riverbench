import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'

import type { GradeKind } from '../../../ui/public/icons.tsx'
import {
  apiGetPracticeHand,
  apiGetPracticeSession,
  apiListPracticeHands,
  apiPatchSession,
  apiTogglePracticeHandStar,
  apiToggleSessionStar,
} from './practice-api.ts'
import { PracticeHandDetailDialog } from './practice-hand-detail.tsx'
import {
  type PracticeHandItem,
  type PracticeSessionItem,
  type PracticeSub,
} from './practice-types.ts'
import { PracticeSessionSummary, PracticeSessionFilters } from './practice-session-summary.tsx'
import { PracticeSessionHandsTable } from './practice-session-hands-table.tsx'
import { practiceCopy } from './practice-copy.ts'

const GRADE_TEXT_CLASSES: Record<GradeKind, string> = {
  best: 'text-[var(--app-clr-best_move)]',
  correct: 'text-[var(--app-clr-correct_move)]',
  inaccuracy: 'text-[var(--app-clr-inaccuracy)]',
  mistake: 'text-[var(--app-clr-mistake)]',
  blunder: 'text-[var(--app-clr-blunder)]',
}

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
  initialQuery?: string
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
  let selectedTurnIdx = 0
  let detailDialog: HTMLDialogElement | undefined
  let pendingDeepLinkHandId = ''
  let pendingDeepLinkTurn: number | undefined
  let lastQueryApplied = ''
  let loadSeq = 0

  const readDeepLinkParams = (rawSearch?: string) => {
    const src = rawSearch ?? (handle.props.initialQuery || (typeof window !== 'undefined' ? window.location.search : ''))
    lastQueryApplied = src.replace(/^\?/, '')
    const q = new URLSearchParams(lastQueryApplied)
    pendingDeepLinkHandId = q.get('handId') ?? ''
    const t = q.get('turn')
    const index = t === null ? NaN : Number(t)
    pendingDeepLinkTurn = Number.isInteger(index) && index >= 0 ? index : undefined
  }

  const openHandModal = (hand: PracticeHandItem, turnIdx = hand.decisions[0]?.actionIndex ?? 0) => {
    selectedHand = hand
    selectedTurnIdx = Math.max(0, turnIdx)
    void handle.update().then(() => {
      if (detailDialog && !detailDialog.open) detailDialog.showModal()
    })
  }

  const loadDetail = async (targetId: string, signal?: AbortSignal) => {
    const seq = ++loadSeq
    const linkedHandId = pendingDeepLinkHandId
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
      const [found, handsRes, linkedHand] = await Promise.all([
        apiGetPracticeSession(targetId, signal),
        apiListPracticeHands({ sessionId: targetId, limit: 500 }, signal),
        linkedHandId ? apiGetPracticeHand(linkedHandId, signal) : Promise.resolve(null),
      ])
      if (seq !== loadSeq || signal?.aborted || handle.signal.aborted) return
      const prevId = session?.id ?? ''
      const prevName = session?.name ?? ''
      session = found
      hands = handsRes.rows ?? []
      notFound = !found
      if (found && (prevId !== found.id || !titleDraft || titleDraft === prevName)) {
        titleDraft = found.name
      }
      if (linkedHandId) {
        const targetTurn = pendingDeepLinkTurn
        pendingDeepLinkHandId = ''
        pendingDeepLinkTurn = undefined
        if (found && linkedHand?.sessionId === targetId) openHandModal(linkedHand, targetTurn)
        else if (found) error = practiceCopy(handle).text('该对局不在此对局集中。', 'This hand is not part of this session.')
      }
    } catch (err) {
      if (seq !== loadSeq || signal?.aborted || handle.signal.aborted) return
      error = err instanceof Error ? err.message : practiceCopy(handle).text('加载对局集详情失败', 'Could not load the session')
    } finally {
      if (seq === loadSeq && !signal?.aborted && !handle.signal.aborted) {
        loading = false
        void handle.update()
      }
    }
  }

  handle.queueTask(() => {
    readDeepLinkParams()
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
      statusMsg = practiceCopy(handle).text(`已重命名为「${session.name}」`, `Renamed to “${session.name}”`)
    } catch (err) {
      if (handle.signal.aborted) return
      error = err instanceof Error ? err.message : practiceCopy(handle).text('保存名称失败', 'Could not save the name')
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

  const navigateBackToSessions = (e: MouseEvent) => {
    if (handle.props.onNavigate) {
      e.preventDefault()
      handle.props.onNavigate('sessions')
    }
  }

  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const currentId = handle.props.sessionId
    const liveQuery = typeof window === 'undefined' ? '' : window.location.search
    const currentQuery = (handle.props.initialQuery || liveQuery).replace(/^\?/, '')
    if (currentId !== lastLoadedSessionId) {
      lastLoadedSessionId = currentId
      session = null
      hands = []
      notFound = false
      error = ''
      statusMsg = ''
      titleDraft = ''
      selectedHand = null
      selectedTurnIdx = 0
      gradeFilter = 'any'
      heroPosFilter = 'any'
      handSearch = ''
      starredOnly = false
      readDeepLinkParams(currentQuery)
      handle.queueTask(() => {
        void loadDetail(currentId, handle.signal)
      })
    } else if (currentQuery !== lastQueryApplied) {
      readDeepLinkParams(currentQuery)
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

    const onGradeFilterChange = (e: Dispatched<Event, HTMLSelectElement>) => {
      gradeFilter = e.currentTarget.value
      void handle.update()
    }
    const onHeroPosFilterChange = (e: Dispatched<Event, HTMLSelectElement>) => {
      heroPosFilter = e.currentTarget.value
      void handle.update()
    }
    const onHandSearchInput = (e: Dispatched<Event, HTMLInputElement>) => {
      handSearch = e.currentTarget.value
      void handle.update()
    }
    const onStarredOnlyClick = () => {
      starredOnly = !starredOnly
      void handle.update()
    }
    const onGradeFilterClick = () => {
      gradeFilter = 'any'
      heroPosFilter = 'any'
      handSearch = ''
      starredOnly = false
      void handle.update()
    }

    return (
      <section
        id="practice"
        data-view="practice"
        data-tst="session-detail-view"
        data-session-id={currentId}
        class="rw-study-container mx-auto max-w-[1280px] px-5 py-6 flex flex-col gap-4"
        aria-label={text('对局集详情', 'Session details')}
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
              {text('← 对局集', '← Sessions')}
            </a>
            {session ? (
              <>
                <span class="inline-flex items-center rounded px-2 py-0.5 text-[11px] bg-paper-elevation4 border border-white/10 text-text-primary">
                  {copy.format(session.format)}
                </span>
                <span class="text-[12px] text-text-secondary tabular-nums">
                  {new Date(session.createdAt).toLocaleString(copy.dateLocale)}
                </span>
                <button
                  type="button"
                  data-tst="session-detail-star-btn"
                  aria-label={session.starred ? text(`取消收藏 ${session.name}`, `Unstar ${session.name}`) : text(`收藏 ${session.name}`, `Star ${session.name}`)}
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
              {text('在全部对局中查看', 'View in All hands')}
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
              {text('进入训练器', 'Open Trainer')}
            </a>
          </div>
        </div>

        {/* Editable Session Header */}
        <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-4 flex flex-col gap-3">
          {session ? (
            <div class="flex items-center justify-between flex-wrap gap-3">
              <div class="flex flex-col gap-1 min-w-0">
                <span class="text-[11px] font-medium text-primary-main">{text('对局集详情', 'Session details')}</span>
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
                  aria-label={text('编辑对局集名称', 'Edit session name')}
                  data-tst="session-rename-input"
                  value={titleDraft}
                  placeholder={text('输入新的对局集名称…', 'Enter a new session name…')}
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
                  {savingRename ? text('保存中…', 'Saving…') : text('保存名称', 'Save name')}
                </button>
              </form>
            </div>
          ) : (
            <div class="flex items-center justify-between flex-wrap gap-3">
              <div>
                <span class="text-[11px] font-medium text-primary-main">{text('对局集详情', 'Session details')}</span>
                <h1 class="font-heading text-[22px] font-bold text-text-primary" data-tst="session-detail-title">
                  {loading ? text(`正在加载对局集 ${currentId}…`, `Loading session ${currentId}…`) : text(`对局集未找到（${currentId}）`, `Session not found (${currentId})`)}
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
            {text('正在加载对局集与逐步决策…', 'Loading this session and its decisions…')}
          </div>
        ) : notFound || !session ? (
          <div
            data-tst="session-detail-not-found"
            class="rw-surface rounded-xl border border-dashed border-white/15 bg-paper-elevation1 p-8 flex flex-col items-center gap-3 text-center"
          >
            <h2 class="font-heading text-[18px] font-semibold text-text-primary">{text('未找到该对局集', 'Session not found')}</h2>
            <p class="text-[13px] text-text-secondary max-w-[460px]">
              {text(`对局集 ${currentId} 不在当前账户中。你可以返回对局集列表，或开始新练习。`, `Session ${currentId} is unavailable in this account. Return to the session list or start a new session.`)}
            </p>
            <div class="flex items-center gap-2.5 pt-2">
              <a
                href="/practice/sessions"
                class="rw-btn rw-btn-md rw-btn-primary"
                mix={on('click', (e) => navigateBackToSessions(e))}
              >
                {text('← 返回对局集列表', '← Back to sessions')}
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
                {text('前往训练器', 'Open Trainer')}
              </a>
            </div>
          </div>
        ) : (
          <>
            {/* 7 KPI Summary Cards + 5-Level Grading Bar */}
            <PracticeSessionSummary
              session={session}
              hasMoves={hasMoves}
              pct={pct}
              counts={counts}
              GRADE_TEXT_CLASSES={GRADE_TEXT_CLASSES}
            />

            {/* In-Session Filter Controls */}
            <PracticeSessionFilters
              gradeFilter={gradeFilter}
              heroPosFilter={heroPosFilter}
              handSearch={handSearch}
              starredOnly={starredOnly}
              hasActiveFilter={hasActiveFilter}
              filteredHands={filteredHands}
              hands={hands}
              onGradeFilterChange={onGradeFilterChange}
              onHeroPosFilterChange={onHeroPosFilterChange}
              onHandSearchInput={onHandSearchInput}
              onStarredOnlyClick={onStarredOnlyClick}
              onGradeFilterClick={onGradeFilterClick}
            />

            {/* Complete Session Hands Table (with clickable Turn pills) */}
            <PracticeSessionHandsTable
              filteredHands={filteredHands}
              hands={hands}
              GRADE_TEXT_CLASSES={GRADE_TEXT_CLASSES}
              openHandModal={openHandModal}
              toggleHandStar={toggleHandStar}
            />
          </>
        )}

        {/* Shared Hand & Turn Cross-Reference Modal */}
        <PracticeHandDetailDialog
          hand={selectedHand}
          sessionName={session?.name}
          contextView="session-detail"
          selectedTurnIdx={selectedTurnIdx}
          canPrevHand={selectedIdx > 0}
          canNextHand={selectedIdx >= 0 && selectedIdx < filteredHands.length - 1}
          dialogRef={(el) => {
            detailDialog = el
          }}
          onSelectTurn={(idx) => {
            selectedTurnIdx = idx
            void handle.update()
          }}
          onPrevHand={() => {
            if (selectedIdx > 0) {
              selectedHand = filteredHands[selectedIdx - 1]!
              selectedTurnIdx = selectedHand.decisions[0]?.actionIndex ?? 0
              void handle.update()
            }
          }}
          onNextHand={() => {
            if (selectedIdx >= 0 && selectedIdx < filteredHands.length - 1) {
              selectedHand = filteredHands[selectedIdx + 1]!
              selectedTurnIdx = selectedHand.decisions[0]?.actionIndex ?? 0
              void handle.update()
            }
          }}
          onClose={() => {
            if (selectedHand !== null) {
              selectedHand = null
              void handle.update()
            }
          }}
          onOpenSession={(sid) => {
            if (sid !== currentId && handle.props.onNavigate) {
              handle.props.onNavigate('sessions', '', sid)
            }
          }}
          onOpenHandInList={(hand, turnIdx) => {
            if (handle.props.onNavigate) {
              const q = `sessionId=${encodeURIComponent(hand.sessionId)}&handId=${encodeURIComponent(hand.id)}${turnIdx !== undefined ? `&turn=${turnIdx}` : ''}`
              handle.props.onNavigate('hands', q)
            }
          }}
          onNavigate={handle.props.onNavigate}
        />
      </section>
    )
  }
}
