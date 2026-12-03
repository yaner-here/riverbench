import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import type { LocaleCode } from '../../../../ui/public/i18n/i18n.ts'
import { parseCardCode } from '../../../../ui/public/icons.tsx'
import type { PokerTableSeat } from '../../../../ui/public/poker/poker-table.tsx'
import {
  BIG_BLIND, sparringOptions, type SparringAction, type SparringEvent, type SparringHand,
} from './sparring-hand.ts'
import { practiceCopy } from '../copy.ts'

const ACTIONS: Record<SparringEvent['kind'], [string, string]> = {
  smallBlind: ['下小盲', 'Posts small blind'], bigBlind: ['下大盲', 'Posts big blind'],
  fold: ['弃牌', 'Fold'], check: ['过牌', 'Check'], call: ['跟注', 'Call'],
  bet: ['下注', 'Bet'], raise: ['加注至', 'Raise to'],
}
const SIX_SEAT_COORDS = [
  { x: 50, y: 85 }, { x: 17, y: 72 }, { x: 17, y: 26 },
  { x: 50, y: 15 }, { x: 83, y: 26 }, { x: 83, y: 72 },
]

export function simulationSeats(hand: SparringHand, locale: LocaleCode): PokerTableSeat[] {
  const zh = locale === 'zh'
  return hand.seats.map((seat, index) => {
    const isHero = index === 0
    const revealCards = isHero || (hand.result?.showdown && !seat.folded)
    const waiting = !revealCards && !hand.result && !seat.folded
    return {
      pos: seat.pos,
      remainingBb: seat.stack / BIG_BLIND,
      committedBb: hand.result ? 0 : seat.streetChips / BIG_BLIND,
      isDealer: hand.button === index,
      isHero,
      isFolded: seat.folded,
      coords: hand.seats.length === 6 ? SIX_SEAT_COORDS[index] : undefined,
      holeCards: revealCards ? seat.hole.map((code) => ({ code, ...parseCardCode(code) })) : undefined,
      holeCardsTestId: isHero ? 'simulation-hero-cards' : 'simulation-revealed-cards',
      statusText: waiting ? (seat.stack ? (zh ? '底牌隐藏' : 'Cards hidden') : (zh ? '全下' : 'All-in')) : undefined,
    }
  })
}

export function TrainerSimulationActions(handle: Handle<{
  hand: SparringHand
  tableIndex: number
  onAction: (index: number, hand: SparringHand, turn: number, action: SparringAction) => void
  onNext: (index: number) => Promise<void>
}>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const { hand, tableIndex, onAction, onNext } = handle.props
    const turn = hand.history.length
    const result = hand.result
    const actor = hand.actor
    const options = actor === 0 ? sparringOptions(hand) : null
    const wager = options?.wager
    const wagerLabel = wager?.kind === 'bet' ? text('下注', 'Bet') : text('加注', 'Raise')
    const wagerId = `trainer-wager-${tableIndex}`
    const act = (action: SparringAction) => onAction(tableIndex, hand, turn, action)
    const heroProfit = (hand.seats[0].stack - hand.seats[0].start) / BIG_BLIND
    const actorLabel = (index: number) => index === 0 ? text('你', 'You') : hand.seats[index].pos
    const status = result
      ? `${result.showdown ? text('摊牌结束', 'Showdown') : text('弃牌结束', 'Hand ended by folds')} · ${text('你本手', 'Your result')} ${heroProfit > 0 ? '+' : ''}${heroProfit} BB`
      : options ? text('轮到你行动', 'Your turn') : text('对手行动中', 'Opponent acting')

    return (
      <div class="flex flex-col gap-2 pt-2">
        <div class="text-center text-[12px]">
          <strong role="status" data-tst="trainer-simulation-status">{status}</strong>
          {actor !== null && actor !== 0 ? <span class="text-text-secondary"> · {actorLabel(actor)}</span> : null}
        </div>
        {options ? (
          <div class="flex flex-wrap justify-center gap-2" role="group" aria-label={text(`牌桌 ${tableIndex + 1} 行动按钮`, `Table ${tableIndex + 1} actions`)}>
            {options.call ? (
              <>
                <button type="button" class="rw-btn rw-btn-md rw-btn-outline" data-tst="trainer-action-F" mix={on('click', () => act({ kind: 'fold' }))}>{text('弃牌', 'Fold')}</button>
                <button type="button" class="rw-btn rw-btn-md rw-btn-secondary" data-tst="trainer-action-C" mix={on('click', () => act({ kind: 'call' }))}>
                  {options.call === hand.seats[0].stack ? text('全下跟注', 'Call all-in') : text('跟注', 'Call')} {options.call / BIG_BLIND} BB
                </button>
              </>
            ) : (
              <button type="button" class="rw-btn rw-btn-md rw-btn-secondary" data-tst="trainer-action-X" mix={on('click', () => act({ kind: 'check' }))}>{text('过牌', 'Check')}</button>
            )}
            {wager ? (
              <button type="button" class="rw-btn rw-btn-md rw-btn-outline" data-tst="trainer-action-all-in" mix={on('click', () => act({ kind: 'wager', to: wager.max }))}>
                {text('全下至', 'All-in to')} {wager.max / BIG_BLIND} BB
              </button>
            ) : null}
          </div>
        ) : null}
        {wager && wager.min < wager.max ? (
          <form key={turn} class="flex flex-wrap justify-center items-end gap-2" aria-label={text(`牌桌 ${tableIndex + 1} ${wagerLabel}金额`, `Table ${tableIndex + 1} ${wagerLabel.toLowerCase()} amount`)}
            mix={on('submit', (event) => {
              event.preventDefault()
              const amount = new FormData(event.currentTarget).get('amount')
              act({ kind: 'wager', to: Math.round(Number(amount) * BIG_BLIND) })
            })}>
            <div class="flex flex-col gap-1">
              <label for={wagerId} class="text-[12px] text-text-secondary">{wagerLabel}{text('至（BB）', ' to (BB)')}</label>
              <input id={wagerId} name="amount" type="number" required min={wager.min / BIG_BLIND} max={wager.max / BIG_BLIND}
                step="0.01" defaultValue={wager.min / BIG_BLIND} class="rounded border border-white/15 bg-paper-elevation3 px-2 py-1 w-28" />
            </div>
            <button type="submit" data-tst="trainer-wager-submit" class="rw-btn rw-btn-md rw-btn-primary">{wagerLabel}</button>
          </form>
        ) : null}
        {result ? (
          <>
            <ul class="text-center text-[12px] text-text-secondary" data-tst="trainer-simulation-result">
              {result.pots.map((pot, index) => (
                <li key={index}>{index ? text(`边池 ${index}`, `Side pot ${index}`) : text('主池', 'Main pot')} {pot.amount / BIG_BLIND} BB · {pot.winners.map(actorLabel).join(text('、', ', '))} {pot.winners.length > 1 ? text('分池', 'split the pot') : text('获得', 'won')}</li>
              ))}
              {result.refunds.map((amount, index) => amount > 0 ? (
                <li key={`refund-${index}`}>{text(`${actorLabel(index)} 收回未跟注筹码 ${amount / BIG_BLIND} BB`, `${actorLabel(index)} got ${amount / BIG_BLIND} BB back uncalled`)}</li>
              ) : null)}
            </ul>
            <button type="button" data-tst={`btn-next-hand-${tableIndex}`} class="rw-btn rw-btn-md rw-btn-primary self-center"
              mix={on('click', () => { void onNext(tableIndex) })}>
              {text('下一手牌 (E)', 'Next hand (E)')}
            </button>
          </>
        ) : null}
      </div>
    )
  }
}

export function TrainerSimulationHistory(handle: Handle<{ hand?: SparringHand; completed: number; profit: number }>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const { hand, completed, profit } = handle.props
    return (
      <aside class="rw-trainer-inspector" aria-label={text('行动记录', 'Action history')}>
        <strong>{text('行动记录', 'Action history')}</strong>
        <p class="text-[12px] text-text-secondary" data-tst="trainer-simulation-totals">
          {text(`完成 ${completed} 手`, `${completed} ${completed === 1 ? 'hand' : 'hands'} completed`)} · {text('净收益', 'Net')} {profit > 0 ? '+' : ''}{profit / BIG_BLIND} BB
        </p>
        {hand ? (
          <ol class="flex flex-col gap-1 text-[12px] overflow-y-auto" data-tst="trainer-simulation-history" reversed>
            {hand.history.map((event, index) => (
              <li key={index} data-action={event.kind} data-seat={event.seat} data-street={event.street}
                class="rw-surface-2 px-2 py-1 flex flex-wrap gap-2">
                <span class="text-text-secondary">{copy.street(event.street)}</span>
                <strong>{event.seat === 0 ? text('你', 'You') : hand.seats[event.seat].pos}</strong>
                <span>{text(...ACTIONS[event.kind])}{event.amount ? ` ${event.amount / BIG_BLIND} BB` : ''}{event.allIn ? text('（全下）', ' (all-in)') : ''}</span>
              </li>
            )).reverse()}
          </ol>
        ) : null}
      </aside>
    )
  }
}
