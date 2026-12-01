import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { routes } from '../../../routes.ts'
import { GradeBadgeIcon, type GradeKind } from '../../../ui/public/icons.tsx'
import { PracticeHandStrategyCells } from './practice-hand-strategy-cells.tsx'
import { GRADE_META, type PracticeHandItem } from './practice-types.ts'
import { practiceCopy } from './practice-copy.ts'

type PracticeSessionHandsTableProps = {
  filteredHands: PracticeHandItem[]
  hands: PracticeHandItem[]
  GRADE_TEXT_CLASSES: Record<GradeKind, string>
  openHandModal: (hand: PracticeHandItem, turnIdx?: number) => void
  toggleHandStar: (item: PracticeHandItem) => Promise<void>
}

export function PracticeSessionHandsTable(handle: Handle<PracticeSessionHandsTableProps>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const {
      filteredHands,
      hands,
      GRADE_TEXT_CLASSES,
      openHandModal,
      toggleHandStar,
    } = handle.props

    return (
      <div class="rw-data-table-wrap rounded-xl border border-white/10 bg-paper-elevation1 overflow-x-auto">
        <table class="rw-data-table w-full text-left text-[12px] tabular-nums">
          <thead>
            <tr>
              <th>{text('收藏', 'Star')}</th>
              <th>{text('时间', 'Time')}</th>
              <th>{text('结果', 'Result')}</th>
              <th>{text('底池类型', 'Pot type')}</th>
              <th>{text('位置', 'Position')}</th>
              <th>{text('底牌', 'Hole cards')}</th>
              <th>{text('牌面', 'Board')}</th>
              <th>{text('决策', 'Decisions')}</th>
              <th>{text('GTO 得分%', 'GTO score (%)')}</th>
              <th>{text('EV 损失', 'EV loss')}</th>
              <th>{text('频率差异%', 'Frequency difference (%)')}</th>
              <th>{text('操作', 'Actions')}</th>
            </tr>
          </thead>
          <tbody>
            {filteredHands.length === 0 ? (
              <tr>
                <td colSpan={12} class="py-10 text-center text-text-secondary">
                  {hands.length === 0 ? (
                    <>
                      {text('本对局集暂无关联对局记录。前往', 'No hands have been recorded for this session. Open the')}{' '}
                      <a href="/practice/trainer" class="text-primary-main underline">
                        {text('GTO 训练器', 'GTO Trainer')}
                      </a>{' '}
                      {text('继续训练即可自动归档每局回放。', 'to record replays for future hands.')}
                    </>
                  ) : (
                    text('没有符合当前筛选条件的对局。', 'No hands match these filters.')
                  )}
                </td>
              </tr>
            ) : (
              filteredHands.map((h, idx) => {
                const gMeta = GRADE_META[h.grade] ?? GRADE_META.correct
                const gradeCls = GRADE_TEXT_CLASSES[h.grade] ?? 'text-text-primary'
                return (
                  <tr
                    key={h.id}
                    data-tst={`session_detail_hand_row_${idx}`}
                    class="cursor-pointer transition-colors"
                    mix={on('click', () => openHandModal(h, 0))}
                  >
                    <td>
                      <button
                        type="button"
                        aria-label={h.starred ? text('取消收藏', 'Unstar hand') : text('收藏对局', 'Star hand')}
                        class={`text-[15px] ${h.starred ? 'text-[var(--clr-yellow)]' : 'text-text-secondary'}`}
                        mix={on('click', (e) => {
                          e.stopPropagation()
                          void toggleHandStar(h)
                        })}
                      >
                        {h.starred ? '★' : '☆'}
                      </button>
                    </td>
                    <td class="text-text-secondary">{new Date(h.createdAt).toLocaleString(copy.dateLocale)}</td>
                    <td>
                      <span class="inline-flex items-center gap-1.5">
                        <GradeBadgeIcon grade={h.grade} />
                        <span class={gradeCls}>{copy.grade(h.grade)}</span>
                      </span>
                    </td>
                    <td>{copy.pot(h.potType)}</td>
                    <td class="font-semibold">{h.heroPos}</td>
                    <PracticeHandStrategyCells
                      hand={h}
                      rowIndex={idx}
                      source="session"
                      onOpenTurn={(turnIndex) => openHandModal(h, turnIndex)}
                    />
                    <td>{h.freqDiffPct.toFixed(1)}%</td>
                    <td>
                      <div class="flex items-center gap-1.5">
                        <a
                          href={h.spotUrl || routes.study.strategy.href()}
                          class="rw-btn rw-btn-sm rw-btn-secondary"
                          mix={on('click', (e) => {
                            e.stopPropagation()
                          })}
                        >
                          {text('在学习页查看', 'Open in Study')}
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
