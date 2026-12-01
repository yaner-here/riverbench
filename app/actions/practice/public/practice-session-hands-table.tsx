import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { routes } from '../../../routes.ts'
import { GradeBadgeIcon, type GradeKind } from '../../../ui/public/icons.tsx'
import { PracticeHandStrategyCells } from './practice-hand-strategy-cells.tsx'
import { GRADE_META, type PracticeHandItem } from './practice-types.ts'

type PracticeSessionHandsTableProps = {
  filteredHands: PracticeHandItem[]
  hands: PracticeHandItem[]
  GRADE_TEXT_CLASSES: Record<GradeKind, string>
  openHandModal: (hand: PracticeHandItem, turnIdx?: number) => void
  toggleHandStar: (item: PracticeHandItem) => Promise<void>
}

export function PracticeSessionHandsTable(handle: Handle<PracticeSessionHandsTableProps>) {
  return () => {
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
              <th>收藏</th>
              <th>时间</th>
              <th>结果</th>
              <th>底池类型</th>
              <th>位置</th>
              <th>底牌</th>
              <th>牌面</th>
              <th>Turns</th>
              <th>GTO 得分%</th>
              <th>EV 损失</th>
              <th>频率差异%</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {filteredHands.length === 0 ? (
              <tr>
                <td colSpan={12} class="py-10 text-center text-text-secondary">
                  {hands.length === 0 ? (
                    <>
                      本对局集暂无关联对局记录。前往{' '}
                      <a href="/practice/trainer" class="text-primary-main underline">
                        GTO 训练器
                      </a>{' '}
                      继续训练即可自动归档每局回放。
                    </>
                  ) : (
                    '没有符合当前筛选条件的对局。'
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
                        aria-label={h.starred ? '取消收藏' : '收藏对局'}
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
