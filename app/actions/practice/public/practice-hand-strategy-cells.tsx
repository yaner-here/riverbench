import { on, type Handle } from 'remix/component'
import { CardMini, parseCards } from '../../../ui/public/icons.tsx'
import { parseHandTurns } from './practice-hand-detail.tsx'
import type { PracticeHandItem } from './practice-types.ts'
import { practiceCopy } from './practice-copy.ts'

type PracticeHandStrategyCellsProps = {
  hand: PracticeHandItem
  rowIndex: number
  source: 'history' | 'session'
  onOpenTurn: (turnIndex: number) => void
}

export function PracticeHandStrategyCells(handle: Handle<PracticeHandStrategyCellsProps>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const { hand, rowIndex, source, onOpenTurn } = handle.props
    const hole = parseCards(hand.holeCards)
    const board = parseCards(hand.board)
    const turns = parseHandTurns(hand).filter((step) => step.decision)
    const session = source === 'session'
    const pillPrefix = session ? 'session_hand_turn_pill' : 'hand_row_turn_pill'

    return (
      <>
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
            <span class="text-text-secondary">{text('翻前', 'Preflop')}</span>
          )}
        </td>
        <td>
          {turns.length > 0 ? (
            <div class={`flex items-center gap-1 flex-wrap ${session ? 'max-w-[200px]' : 'max-w-[180px]'}`}>
              {turns.slice(0, 3).map((t) => (
                <button
                  key={t.index}
                  type="button"
                  data-tst={`${pillPrefix}_${rowIndex}_${t.index}`}
                  class="rounded bg-paper-elevation4 px-1.5 py-0.5 text-[10px] text-text-secondary hover:text-primary-main border border-white/10"
                  mix={on('click', (e) => {
                    e.stopPropagation()
                    onOpenTurn(t.index)
                  })}
                >
                  {text(`决策 ${t.decisionNumber}`, `D${t.decisionNumber}`)} {copy.recordedAction(t)}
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
        <td class="font-semibold text-primary-main">{hand.grade ? `${hand.gtoScore.toFixed(1)}%` : '—'}</td>
        <td>
          {hand.grade ? (
            <>
              <span class={hand.evLossBb > 0.1 ? 'text-error-main' : 'text-text-primary'}>
                {hand.evLossBb.toFixed(2)} BB
              </span>
              <span class="text-text-secondary ml-1">({hand.evLossPotPct.toFixed(1)}%)</span>
            </>
          ) : '—'}
        </td>
      </>
    )
  }
}
