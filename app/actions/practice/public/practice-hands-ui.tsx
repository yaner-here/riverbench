import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { CardMini, GradeBadgeIcon, parseCards } from '../../../ui/public/icons.tsx'
import { formatShortId, parseHandTurns } from './practice-hand-detail.tsx'
import { GRADE_META, SEAT_POSITIONS, type PracticeHandItem, type PracticeSessionItem } from './practice-types.ts'

type PracticeHandFiltersProps = {
  potType: string
  format: string
  heroPos: string
  gradeFilter: string
  handSearch: string
  starredOnly: boolean
  sessionIdFilter: string
  activeFilterSession: PracticeSessionItem | undefined
  onPotTypeChange: (e: Dispatched<Event, HTMLSelectElement>) => void
  onFormatChange: (e: Dispatched<Event, HTMLSelectElement>) => void
  onHeroPosChange: (e: Dispatched<Event, HTMLSelectElement>) => void
  onGradeFilterChange: (e: Dispatched<Event, HTMLSelectElement>) => void
  onHandSearchInput: (e: Dispatched<Event, HTMLInputElement>) => void
  onStarredOnlyClick: () => void
  onResetFilters: () => void
  onOpenFilteredSession: (e: Dispatched<PointerEvent, HTMLAnchorElement>) => void
  onClearSessionFilter: () => void
}

export function PracticeHandFilters(handle: Handle<PracticeHandFiltersProps>) {
  return () => {
    const {
      potType,
      format,
      heroPos,
      gradeFilter,
      handSearch,
      starredOnly,
      sessionIdFilter,
      activeFilterSession,
      onPotTypeChange,
      onFormatChange,
      onHeroPosChange,
      onGradeFilterChange,
      onHandSearchInput,
      onStarredOnlyClick,
      onResetFilters,
      onOpenFilteredSession,
      onClearSessionFilter,
    } = handle.props

    return (
      <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-3 flex flex-wrap items-center gap-2.5">
        <select
          aria-label="底池类型筛选"
          data-tst="spot_type_opener"
          value={potType}
          class="rounded-md border border-white/15 bg-paper-elevation3 px-2.5 py-1.5 text-[12px]"
          mix={on('change', onPotTypeChange)}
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
          mix={on('change', onFormatChange)}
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
          mix={on('change', onHeroPosChange)}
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
          mix={on('change', onGradeFilterChange)}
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
          mix={on('input', onHandSearchInput)}
        />

        <button
          type="button"
          class="rw-filter-pill"
          aria-pressed={starredOnly}
          style={starredOnly ? { borderColor: 'var(--clr-yellow)', color: 'var(--clr-yellow)' } : undefined}
          mix={on('click', onStarredOnlyClick)}
        >
          <span>{starredOnly ? '★' : '☆'}</span>
          <span>仅收藏</span>
        </button>

        <button
          type="button"
          class="rw-btn rw-btn-sm rw-btn-outline"
          mix={on('click', onResetFilters)}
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
              mix={on('click', onOpenFilteredSession)}
            >
              所属对局集：{activeFilterSession?.name ?? formatShortId(sessionIdFilter)} ↗
            </a>
            <button
              type="button"
              class="underline hover:text-text-primary"
              mix={on('click', onClearSessionFilter)}
            >
              显示全部
            </button>
          </span>
        ) : null}
      </div>
    )
  }
}

type PracticeHandsTableProps = {
  loading: boolean
  hands: PracticeHandItem[]
  sessionsById: Record<string, PracticeSessionItem>
  openHandModal: (hand: PracticeHandItem, turnIdx?: number) => void
  toggleStar: (item: PracticeHandItem) => Promise<void>
  onOpenHandSession: (h: PracticeHandItem, e: Dispatched<PointerEvent, HTMLAnchorElement>) => void
}

export function PracticeHandsTable(handle: Handle<PracticeHandsTableProps>) {
  return () => {
    const { loading, hands, sessionsById, openHandModal, toggleStar, onOpenHandSession } = handle.props

    return (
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
                          mix={on('click', (e) => onOpenHandSession(h, e))}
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
    )
  }
}
