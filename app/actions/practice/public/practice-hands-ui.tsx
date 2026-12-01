import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { GradeBadgeIcon } from '../../../ui/public/icons.tsx'
import { formatShortId } from './practice-hand-detail.tsx'
import { PracticeHandStrategyCells } from './practice-hand-strategy-cells.tsx'
import { GRADE_META, recordedStudyHref, SEAT_POSITIONS, type PracticeHandItem, type PracticeSessionItem } from './practice-types.ts'
import { practiceCopy } from './practice-copy.ts'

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
    const copy = practiceCopy(handle)
    const { text } = copy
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
          aria-label={text('底池类型筛选', 'Filter by pot type')}
          data-tst="spot_type_opener"
          value={potType}
          class="rounded-md border border-white/15 bg-paper-elevation3 px-2.5 py-1.5 text-[12px]"
          mix={on('change', onPotTypeChange)}
        >
          <option value="any">{text('底池类型：全部', 'Pot type: All')}</option>
          <option value="SRP">{text('单次加注底池（SRP）', 'Single-raised pot (SRP)')}</option>
          <option value="3bet">{text('3-bet 底池', '3-bet')}</option>
          <option value="4bet">{text('4-bet 底池', '4-bet')}</option>
          <option value="5bet">{text('5-bet 底池', '5-bet')}</option>
          <option value="iso">{text('隔离加注', 'Isolation raise')}</option>
          <option value="limp">{text('平跟入池', 'Limped pot')}</option>
        </select>

        <select
          aria-label={text('赛制格式筛选', 'Filter by game format')}
          data-tst="gameformat_opener"
          value={format}
          class="rounded-md border border-white/15 bg-paper-elevation3 px-2.5 py-1.5 text-[12px]"
          mix={on('change', onFormatChange)}
        >
          <option value="any">{text('格式：全部', 'Format: All')}</option>
          <option value="Cash">{text('现金桌', 'Cash')}</option>
          <option value="Mtt">{text('多桌锦标赛（MTT）', 'MTT')}</option>
          <option value="Spins">Spin & Go</option>
          <option value="HuSng">{text('单挑 Sit & Go', 'Heads-up Sit & Go')}</option>
        </select>

        <select
          aria-label={text('Hero 位置筛选', 'Filter by hero position')}
          data-tst="hero_opener"
          value={heroPos}
          class="rounded-md border border-white/15 bg-paper-elevation3 px-2.5 py-1.5 text-[12px]"
          mix={on('change', onHeroPosChange)}
        >
          <option value="any">{text('位置：全部', 'Position: All')}</option>
          {SEAT_POSITIONS.map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>

        <select
          aria-label={text('评分等级筛选', 'Filter by grade')}
          value={gradeFilter}
          class="rounded-md border border-white/15 bg-paper-elevation3 px-2.5 py-1.5 text-[12px]"
          mix={on('change', onGradeFilterChange)}
        >
          <option value="any">{text('评分：全部', 'Grade: All')}</option>
          <option value="best">{text('最佳移动', 'Best move')}</option>
          <option value="correct">{text('正确', 'Correct')}</option>
          <option value="inaccuracy">{text('不准确', 'Inaccuracy')}</option>
          <option value="mistake">{text('错误', 'Mistake')}</option>
          <option value="blunder">{text('巨大错误', 'Blunder')}</option>
        </select>

        <input
          type="search"
          aria-label={text('搜索对局底牌', 'Search hole cards')}
          data-tst="hand_opener"
          placeholder={text('搜索底牌如 AsKd / AK…', 'Search hole cards, e.g. AsKd or AK…')}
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
          <span>{text('仅收藏', 'Starred only')}</span>
        </button>

        <button
          type="button"
          class="rw-btn rw-btn-sm rw-btn-outline"
          mix={on('click', onResetFilters)}
        >
          {text('清除筛选', 'Clear filters')}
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
              {text('所属对局集：', 'Session: ')}{activeFilterSession?.name ?? formatShortId(sessionIdFilter)} ↗
            </a>
            <button
              type="button"
              class="underline hover:text-text-primary"
              mix={on('click', onClearSessionFilter)}
            >
              {text('显示全部', 'Show all')}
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
    const copy = practiceCopy(handle)
    const { text } = copy
    const { loading, hands, sessionsById, openHandModal, toggleStar, onOpenHandSession } = handle.props

    return (
      <div class="rw-data-table-wrap rounded-xl border border-white/10 bg-paper-elevation1 overflow-x-auto">
        <table class="rw-data-table w-full text-left text-[12px] tabular-nums">
          <thead>
            <tr>
              <th>{text('收藏', 'Star')}</th>
              <th>{text('日期', 'Date')}</th>
              <th scope="col" data-tst="practice-hand-id-header">{text('对局 ID', 'Hand ID')}</th>
              <th>{text('所属对局集', 'Session')}</th>
              <th>{text('状态 / 最近评分', 'Status / Latest grade')}</th>
              <th>{text('格式', 'Format')}</th>
              <th>{text('底池类型', 'Pot type')}</th>
              <th>{text('位置', 'Position')}</th>
              <th>{text('底牌', 'Hole cards')}</th>
              <th>{text('牌面', 'Board')}</th>
              <th>{text('决策', 'Decisions')}</th>
              <th>{text('最近 GTO 得分', 'Latest GTO score')}</th>
              <th>{text('最近 EV 损失', 'Latest EV loss')}</th>
              <th>{text('操作', 'Actions')}</th>
            </tr>
          </thead>
          <tbody>
            {loading && hands.length === 0 ? (
              <tr>
                <td colSpan={14} class="py-10 text-center text-text-secondary">{text('正在加载对局记录…', 'Loading hands…')}</td>
              </tr>
            ) : hands.length === 0 ? (
              <tr>
                <td colSpan={14} class="py-10 text-center text-text-secondary">
                  {text('暂无符合条件的对局记录。', 'No hands match these filters.')}
                </td>
              </tr>
            ) : (
              hands.map((h, idx) => {
                const gMeta = h.grade ? GRADE_META[h.grade] : undefined
                const studyHref = recordedStudyHref(h.spotUrl)
                const parentSession = sessionsById[h.sessionId]
                const sessionHref = `/practice/sessions/${encodeURIComponent(h.sessionId)}?handId=${encodeURIComponent(h.id)}`
                return (
                  <tr
                    key={h.id}
                    data-tst={`practice_hands_table_row_${idx}`}
                    data-hand-id={h.id}
                    data-hand-status={h.status}
                    class="cursor-pointer transition-colors"
                    mix={on('click', () => openHandModal(h))}
                  >
                    <td>
                      <button
                        type="button"
                        aria-label={h.starred ? text('取消收藏', 'Unstar hand') : text('收藏对局', 'Star hand')}
                        aria-pressed={h.starred}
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
                    <td class="text-text-secondary">{new Date(h.createdAt).toLocaleString(copy.dateLocale)}</td>
                    <td data-tst="practice-hand-id">
                      <code class="block font-mono text-[11px] text-text-secondary" style={{
                        inlineSize: '20ch',
                        overflowWrap: 'anywhere',
                        whiteSpace: 'normal',
                      }}>{h.id}</code>
                    </td>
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
                      <div class="flex flex-col gap-1">
                        <span class="text-text-secondary">{copy.handStatus(h.status)}</span>
                        {h.grade ? <span class="inline-flex items-center gap-1.5">
                          <GradeBadgeIcon grade={h.grade} />
                          <span style={{ color: gMeta?.textHex }}>{copy.grade(h.grade)}</span>
                        </span> : null}
                      </div>
                    </td>
                    <td>{copy.format(h.format)}</td>
                    <td>{copy.pot(h.potType)}</td>
                    <td class="font-semibold">{h.heroPos}</td>
                    <PracticeHandStrategyCells
                      hand={h}
                      rowIndex={idx}
                      source="history"
                      onOpenTurn={(turnIndex) => openHandModal(h, turnIndex)}
                    />
                    <td>
                      <div class="flex items-center gap-1.5">
                        {studyHref ? <a
                          href={studyHref}
                          class="rw-btn rw-btn-sm rw-btn-secondary"
                          mix={on('click', (e) => {
                            e.stopPropagation()
                          })}
                        >
                          {text('在学习页查看', 'Open in Study')}
                        </a> : null}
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
