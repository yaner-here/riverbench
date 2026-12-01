import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'

import { apiGetPracticeHand, apiListPracticeHands, apiListSessions, apiTogglePracticeHandStar } from './practice-api.ts'
import { PracticeHandDetailDialog } from './practice-hand-detail.tsx'
import { type PracticeHandItem, type PracticeSessionItem, type PracticeSub } from './practice-types.ts'
import { PracticeHandFilters, PracticeHandsTable } from './practice-hands-ui.tsx'
import { practiceCopy } from './practice-copy.ts'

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
  let pendingDeepLinkTurn: number | undefined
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
    const t = q.get('turn')
    const index = t === null ? NaN : Number(t)
    pendingDeepLinkTurn = Number.isInteger(index) && index >= 0 ? index : undefined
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

  const openHandModal = (hand: PracticeHandItem, turnIdx = hand.decisions[0]?.actionIndex ?? 0) => {
    selectedHand = hand
    selectedTurnIdx = Math.max(0, turnIdx)
    void handle.update().then(() => {
      if (detailDialog && !detailDialog.open) detailDialog.showModal()
    })
  }

  const loadHands = async (signal?: AbortSignal) => {
    const seq = ++loadSeq
    const linkedHandId = pendingDeepLinkHandId
    loading = true
    void handle.update()
    try {
      const [res, sessionsRes, linkedHand] = await Promise.all([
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
        }, signal),
        apiListSessions({ limit: 500 }).catch(() => ({ results: [] as PracticeSessionItem[] })),
        linkedHandId ? apiGetPracticeHand(linkedHandId, signal) : Promise.resolve(null),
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
      if (linkedHandId) {
        const targetTurn = pendingDeepLinkTurn
        pendingDeepLinkHandId = ''
        pendingDeepLinkTurn = undefined
        if (linkedHand && (!sessionIdFilter || linkedHand.sessionId === sessionIdFilter)) openHandModal(linkedHand, targetTurn)
        else error = practiceCopy(handle).text('未找到该对局。', 'Could not find that hand.')
      }
    } catch (err) {
      if (seq !== loadSeq || signal?.aborted || handle.signal.aborted) return
      error = err instanceof Error ? err.message : practiceCopy(handle).text('加载对局记录失败', 'Could not load hands')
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
    const copy = practiceCopy(handle)
    const { text } = copy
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

    const onPotTypeChange = (e: Dispatched<Event, HTMLSelectElement>) => {
      potType = e.currentTarget.value
      offset = 0
      void loadHands()
    }
    const onFormatChange = (e: Dispatched<Event, HTMLSelectElement>) => {
      format = e.currentTarget.value
      offset = 0
      void loadHands()
    }
    const onHeroPosChange = (e: Dispatched<Event, HTMLSelectElement>) => {
      heroPos = e.currentTarget.value
      offset = 0
      void loadHands()
    }
    const onGradeFilterChange = (e: Dispatched<Event, HTMLSelectElement>) => {
      gradeFilter = e.currentTarget.value
      offset = 0
      void loadHands()
    }
    const onHandSearchInput = (e: Dispatched<Event, HTMLInputElement>) => {
      handSearch = e.currentTarget.value
      offset = 0
      void loadHands()
    }
    const onStarredOnlyClick = () => {
      starredOnly = !starredOnly
      offset = 0
      void loadHands()
    }
    const onResetFilters = () => {
      potType = 'any'
      format = 'any'
      heroPos = 'any'
      gradeFilter = 'any'
      starredOnly = false
      handSearch = ''
      sessionIdFilter = ''
      offset = 0
      void loadHands()
    }
    const onOpenFilteredSession = (e: Dispatched<PointerEvent, HTMLAnchorElement>) => {
      if (handle.props.onNavigate) {
        e.preventDefault()
        openSessionDetail(sessionIdFilter)
      }
    }
    const onClearSessionFilter = () => {
      sessionIdFilter = ''
      offset = 0
      if (typeof window !== 'undefined') {
        const u = new URL(window.location.href)
        u.searchParams.delete('sessionId')
        window.history.replaceState(null, '', u.pathname + u.search)
      }
      void loadHands()
    }
    const onOpenHandSession = (h: PracticeHandItem, e: Dispatched<PointerEvent, HTMLAnchorElement>) => {
      e.stopPropagation()
      if (handle.props.onNavigate) {
        e.preventDefault()
        openSessionDetail(h.sessionId, h.id, 0)
      }
    }

    return (
      <section id="practice" data-view="practice" class="rw-study-container mx-auto max-w-[1280px] px-5 py-6 flex flex-col gap-4" aria-label={text('对局记录', 'Practiced hands')}>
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
              {text('← 练习中心', '← Practice')}
            </a>
            <div>
              <h1 class="font-heading text-[22px] font-bold text-text-primary">{text('练习对局', 'Practiced hands')}</h1>
              <p class="text-[12px] text-text-secondary">
                {text(`共 ${total} 局 · 可回顾每局的逐步决策或跳转至所属对局集。`, `${total} hands recorded. Review their decisions or open the associated session.`)}
              </p>
            </div>
          </div>

          <div class="flex items-center gap-2 flex-wrap">
            <div class="rw-toggle-group" role="tablist" aria-label={text('对局集与对局视图切换', 'Toggle between sessions and hands')} data-tst="practice-records-switcher">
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
                {text('对局集', 'Sessions')}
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
                {text('全部对局', 'All hands')}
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
              {text('统计总览', 'Stats overview')}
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
              {text('进入训练器', 'Open Trainer')}
            </a>
          </div>
        </div>

        {/* Multi-Filter Toolbar */}
        <PracticeHandFilters
          potType={potType}
          format={format}
          heroPos={heroPos}
          gradeFilter={gradeFilter}
          handSearch={handSearch}
          starredOnly={starredOnly}
          sessionIdFilter={sessionIdFilter}
          activeFilterSession={activeFilterSession}
          onPotTypeChange={onPotTypeChange}
          onFormatChange={onFormatChange}
          onHeroPosChange={onHeroPosChange}
          onGradeFilterChange={onGradeFilterChange}
          onHandSearchInput={onHandSearchInput}
          onStarredOnlyClick={onStarredOnlyClick}
          onResetFilters={onResetFilters}
          onOpenFilteredSession={onOpenFilteredSession}
          onClearSessionFilter={onClearSessionFilter}
        />

        {error ? (
          <div role="alert" class="rounded-lg border border-error-main/40 bg-paper-elevation2 px-4 py-2 text-[12px] text-error-main">
            {error}
          </div>
        ) : null}

        {/* Practiced Hands Table (with Session & Turn cross-references) */}
        <PracticeHandsTable
          loading={loading}
          hands={hands}
          sessionsById={sessionsById}
          openHandModal={openHandModal}
          toggleStar={toggleStar}
          onOpenHandSession={onOpenHandSession}
        />

        {/* Pagination */}
        <div class="flex items-center justify-between text-[12px] text-text-secondary">
          <span>{text(`第 ${currentPage} / ${totalPages} 页（共 ${total} 局）`, `Page ${currentPage} of ${totalPages} (${total} hands)`)}</span>
          <div class="flex items-center gap-2">
            <select
              aria-label={text('每页数量', 'Hands per page')}
              value={String(limit)}
              class="rounded border border-white/15 bg-paper-elevation3 px-2 py-1 text-[12px] text-text-primary"
              mix={on('change', (e) => {
                limit = Number(e.currentTarget.value) || 50
                offset = 0
                void loadHands()
              })}
            >
              <option value="50">{text('50 / 页', '50 per page')}</option>
              <option value="100">{text('100 / 页', '100 per page')}</option>
              <option value="200">{text('200 / 页', '200 per page')}</option>
              <option value="500">{text('500 / 页', '500 per page')}</option>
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
              {text('上一页', 'Previous page')}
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
              {text('下一页', 'Next page')}
            </button>
          </div>
        </div>

        {/* Shared Hand & Turn Cross-Reference Modal */}
        <PracticeHandDetailDialog
          hand={selectedHand}
          sessionName={selectedHand ? sessionsById[selectedHand.sessionId]?.name : undefined}
          contextView="hands"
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
              selectedTurnIdx = selectedHand.decisions[0]?.actionIndex ?? 0
              void handle.update()
            }
          }}
          onNextHand={() => {
            if (selectedIdx >= 0 && selectedIdx < hands.length - 1) {
              selectedHand = hands[selectedIdx + 1]!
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
          onOpenSession={(sid, hid, turnIdx) => {
            openSessionDetail(sid, hid, turnIdx)
          }}
          onOpenHandInList={(hand, turnIdx) => {
            sessionIdFilter = hand.sessionId
            offset = 0
            selectedHand = hand
            selectedTurnIdx = turnIdx ?? hand.decisions[0]?.actionIndex ?? 0
            void loadHands()
          }}
          onNavigate={handle.props.onNavigate}
        />
      </section>
    )
  }
}
